// doctor.mjs: check that this machine can run repo-to-demo. Prints the version first (paste it into bug reports).
//   node scripts/doctor.mjs
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const version = readFileSync(join(ROOT, "VERSION"), "utf8").trim();
console.log(`repo-to-demo ${version}  (${ROOT})`);
let bad = 0;
const row = (ok, name, detail, fix) => { if (!ok && fix !== null) bad++; console.log(`${ok ? "ok  " : fix === null ? "opt " : "FAIL"} ${name.padEnd(12)} ${detail}${ok || !fix ? "" : "\n     fix: " + fix}`); };
const run = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: "utf8" }); return r.status === 0 ? (r.stdout || r.stderr).trim().split("\n")[0] : null; };

const node = process.versions.node.split(".").map(Number);
row(node[0] >= 20, "node", process.version, "install Node.js 20 or newer");
const pw = existsSync(join(ROOT, "node_modules/playwright/package.json"));
row(pw, "playwright", pw ? JSON.parse(readFileSync(join(ROOT, "node_modules/playwright/package.json"), "utf8")).version : "missing", `cd ${ROOT} && npm install`);
if (pw) {
  const { chromium } = await import(join(ROOT, "node_modules/playwright/index.mjs"));
  const exe = chromium.executablePath();
  row(existsSync(exe), "chromium", existsSync(exe) ? exe.split("/").slice(-4).join("/") : "not downloaded", `cd ${ROOT} && npx playwright install chromium`);
}
const ff = run("ffmpeg", ["-version"]);
row(!!ff, "ffmpeg", ff || "missing", "macOS: brew install ffmpeg; Linux: apt install ffmpeg");
row(!!run("ffprobe", ["-version"]), "ffprobe", run("ffprobe", ["-version"]) ? "ok" : "missing", "comes with ffmpeg");
const py = run("python3", ["--version"]);
row(!!py, "python3", py || "missing", "install Python 3.9+");
const say = spawnSync("which", ["say"]).status === 0, esp = spawnSync("which", ["espeak-ng"]).status === 0;
row(say || esp, "draft voice", say ? "say (macOS)" : esp ? "espeak-ng" : "none: narration falls back to --provider silent", null);
const L = await import("./setup-tts.mjs");
const url = process.env.REPO_TO_DEMO_TTS_URL;
row(!!url || (L.supported() && L.installed()), "voice", url ? `server ${url}` : !L.supported() ? "local voice not supported here (Intel Mac): system voice" : L.installed() ? (await L.healthy() ? "local VoxCPM2, running" : "local VoxCPM2, installed (starts on first narration)") : `local VoxCPM2 not installed yet: installs on first narration (or now: node ${join(ROOT, "scripts/setup-tts.mjs")})`, null);
console.log(bad ? `\n${bad} problem(s). Fix them, then run doctor again.` : "\nReady.");
process.exit(bad ? 1 : 0);
