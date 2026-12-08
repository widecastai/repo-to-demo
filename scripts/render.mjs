// render.mjs: phase 6, part 2. Render a film page frame by frame into an MP4.
//
//   node scripts/render.mjs <topic-dir> [--fps 30] [--out file.mp4] [--stills 2,10.5] [--preview]
//
// Serves the workspace (the topic folder's parent) on 127.0.0.1, opens <topic-dir>/render/film.html in headless
// Chrome over CDP (scripts/cdp.mjs), calls window.__seek(t) for every frame, pipes PNG screenshots into ffmpeg
// (libx264, yuv420p) and muxes render/audio.wav. --stills writes PNGs at the given seconds instead of a video.
// --preview renders at 15 fps for a fast look.
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { openPage } from "./cdp.mjs";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
const dir = resolve(args.find((a) => !a.startsWith("--") && !/^[\d.,]+$/.test(a)) || "");
const film = join(dir, "render", "film.html");
if (!existsSync(film)) { console.error("usage: node scripts/render.mjs <topic-dir> (run build_film.mjs first)"); process.exit(2); }
const root = dirname(dir);
const fps = args.includes("--preview") ? 15 : +opt("fps", 30);
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".woff2": "font/woff2",
  ".woff": "font/woff", ".ttf": "font/ttf", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".gif": "image/gif" };

const srv = await new Promise((ok) => {
  const s = createServer((req, res) => {
    const p = join(root, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (!p.startsWith(root) || !existsSync(p) || statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream" });
    res.end(readFileSync(p));
  });
  s.listen(0, "127.0.0.1", () => ok(s));
});
// frame size from the storyboard's aspect: 9:16 renders 1080x1920, anything else 1920x1080
const sbFile = join(dir, "storyboard.json");
const aspect = existsSync(sbFile) ? JSON.parse(readFileSync(sbFile, "utf8")).aspect : null;
const [VW, VH] = aspect === "9:16" ? [1080, 1920] : [1920, 1080];
const url = `http://127.0.0.1:${srv.address().port}/${basename(dir)}/render/film.html?render=1&fps=${fps}&w=${VW}&h=${VH}`;
const page = await openPage(url, { width: VW, height: VH, scale: 1 });
try {
  await page.evaluate("window.__ready.then(() => seek(0)).then(() => true)");
  const info = await page.evaluate("window.FILM_INFO");
  const D = info.duration, N = Math.round(D * fps);
  if (page.errors.length) console.warn("page errors:", page.errors.slice(0, 3).join(" | "));

  const stills = opt("stills");
  if (stills) {
    const sd = join(dir, "render", "stills"); mkdirSync(sd, { recursive: true });
    for (const s of stills.split(",").map(Number)) {
      await page.evaluate(`seek(${s})`);
      writeFileSync(join(sd, `t${s.toFixed(2)}.png`), await page.screenshot());
    }
    console.log(`stills -> ${sd}`);
  } else {
    const outFile = resolve(opt("out", join(root, "out", basename(dir) + ".mp4")));
    mkdirSync(dirname(outFile), { recursive: true });
    const audio = join(dir, "render", "audio.wav");
    const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-framerate", String(fps), "-i", "-",
      ...(existsSync(audio) ? ["-i", audio, "-c:a", "aac", "-b:a", "160k", "-shortest"] : []),
      "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", outFile], { stdio: ["pipe", "inherit", "inherit"] });
    const t0 = Date.now();
    for (let i = 0; i < N; i++) {
      await page.evaluate(`seek(${(i / fps).toFixed(5)})`);
      const png = await page.screenshot();
      if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once("drain", r));
      if (i % (fps * 5) === 0) process.stdout.write(`\r${i}/${N} frames, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    }
    ff.stdin.end();
    const code = await new Promise((r) => ff.on("close", r));
    if (code !== 0) throw new Error("ffmpeg failed");
    console.log(`\n${N} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s -> ${outFile}`);
  }
} finally {
  await page.close();
  srv.close();
}
