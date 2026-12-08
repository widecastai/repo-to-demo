// scene_check.mjs: does a scene folder open offline and look like its still?
//
//   node scripts/scene_check.mjs <scene-dir> [<scene-dir> ...]
//
// Serves the folder on 127.0.0.1, opens index.html in Chromium at the scene's viewport with every non-local request
// blocked, then fails on: blocked requests, console errors, an empty page, missing targets, or a picture that differs
// from still.png (PSNR below 22 dB via ffmpeg, when ffmpeg is present). Writes check.png next to still.png.
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";

const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".png": "image/png", ".jpg": "image/jpeg",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".gif": "image/gif" };

function serve(dir) {
  return new Promise((ok) => {
    const srv = createServer((req, res) => {
      const p = join(dir, decodeURIComponent(new URL(req.url, "http://x").pathname));
      if (!p.startsWith(dir) || !existsSync(p) || statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream" });
      res.end(readFileSync(p));
    });
    srv.listen(0, "127.0.0.1", () => ok(srv));
  });
}

function psnr(a, b) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostdin", "-i", a, "-i", b, "-lavfi", "[0][1]scale2ref[x][y];[x][y]psnr", "-f", "null", "-"], { encoding: "utf8" });
  if (r.error) return null;
  const m = /average:([\d.]+|inf)/.exec(r.stderr || "");
  return m ? (m[1] === "inf" ? 99 : +m[1]) : null;
}

export async function checkScene(dir, browser) {
  dir = resolve(dir);
  const scene = JSON.parse(readFileSync(join(dir, "scene.json"), "utf8"));
  const srv = await serve(dir);
  const origin = `http://127.0.0.1:${srv.address().port}`;
  const ctx = await browser.newContext({ viewport: scene.viewport || { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const problems = [], blocked = [], errors = [];
  await page.route("**/*", (r) => (r.request().url().startsWith(origin) ? r.continue() : (blocked.push(r.request().url()), r.abort())));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(origin + "/index.html", { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const stats = await page.evaluate(() => ({ text: document.body.innerText.trim().length,
    visible: [...document.body.querySelectorAll("*")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4; }).length,
    fonts: [...document.fonts].filter((f) => f.status === "loaded").length }));
  for (const [name, t] of Object.entries(scene.targets || {})) {
    if (!(await page.locator(t.selector).count())) problems.push(`target "${name}" (${t.selector}) not in the static page`);
  }
  await page.screenshot({ path: join(dir, "check.png") });
  await ctx.close(); srv.close();
  if (blocked.length) problems.push(`${blocked.length} external request(s) blocked, e.g. ${blocked[0]}`);
  const errs = errors.filter((e) => !/Failed to load resource/.test(e));
  if (errs.length) problems.push(`console errors: ${errs.slice(0, 3).join(" | ")}`);
  if (stats.text < 1 || stats.visible < 3) problems.push("page looks empty");
  if (scene.missing_targets?.length) problems.push(`targets without a box at snapshot time: ${scene.missing_targets.join(", ")}`);
  const db = existsSync(join(dir, "still.png")) ? psnr(join(dir, "still.png"), join(dir, "check.png")) : null;
  if (db != null && db < 22) problems.push(`looks different from still.png (PSNR ${db.toFixed(1)} dB < 22)`);
  return { dir, ok: problems.length === 0, psnr: db, ...stats, problems };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dirs = process.argv.slice(2);
  if (!dirs.length) { console.error("usage: node scripts/scene_check.mjs <scene-dir> [...]"); process.exit(2); }
  const browser = await chromium.launch();
  let bad = 0;
  for (const d of dirs) {
    const r = await checkScene(d, browser);
    if (!r.ok) bad++;
    console.log(`${r.ok ? "PASS" : "FAIL"} ${d}  psnr=${r.psnr == null ? "n/a" : r.psnr.toFixed(1)}  fonts=${r.fonts}` + (r.ok ? "" : "\n  - " + r.problems.join("\n  - ")));
  }
  await browser.close();
  process.exit(bad ? 1 : 0);
}
