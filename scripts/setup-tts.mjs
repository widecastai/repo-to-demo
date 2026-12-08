// setup-tts.mjs: install, start and stop the local narration voice (VoxCPM2, Apache-2.0), so a developer only clones
// this skill. Nothing is installed inside the repo: everything goes to ~/.cache/repo-to-demo/tts.
//
//   node scripts/setup-tts.mjs            install if needed, then start (idempotent; prints the server URL)
//   node scripts/setup-tts.mjs --status   is it installed / running?
//   node scripts/setup-tts.mjs --stop     stop the server
//
// Needs: Python 3.10 to 3.12 (or uv, which fetches one), about 6 GB of disk for the venv and model, 8 GB RAM or more.
// Runs on Apple Silicon (MPS), Linux and Windows (CUDA or CPU). Intel Macs cannot run current PyTorch: there the
// skill keeps the built-in `say` voice. The first start downloads the model from Hugging Face (several GB, once).
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { homedir, platform, arch } from "node:os";
import { dirname, join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const TTS_HOME = process.env.REPO_TO_DEMO_TTS_HOME || join(homedir(), ".cache", "repo-to-demo", "tts");
export const TTS_PORT = +(process.env.REPO_TO_DEMO_TTS_PORT || 7317);
export const TTS_URL = `http://127.0.0.1:${TTS_PORT}`;
const VENV = join(TTS_HOME, "venv");
const PY = platform() === "win32" ? join(VENV, "Scripts", "python.exe") : join(VENV, "bin", "python");
const PIDF = join(TTS_HOME, "server.pid"), LOG = join(TTS_HOME, "server.log"), DONE = join(TTS_HOME, "installed.json");

export const supported = () => !(platform() === "darwin" && arch() === "x64");
export const installed = () => existsSync(DONE) && existsSync(PY);
export async function healthy(ms = 1500) {
  try { const r = await fetch(TTS_URL + "/tts/health", { signal: AbortSignal.timeout(ms) }); return r.ok; } catch { return false; }
}
const has = (c) => spawnSync(platform() === "win32" ? "where" : "which", [c]).status === 0;
const run = (cmd, args) => { const r = spawnSync(cmd, args, { stdio: "inherit" }); if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed`); };

export function install() {
  if (installed()) return;
  if (!supported()) throw new Error("this machine (Intel Mac) cannot run the local voice; narration uses the built-in say voice");
  mkdirSync(TTS_HOME, { recursive: true });
  console.log(`installing the local voice into ${TTS_HOME} (a few minutes, once)`);
  if (has("uv")) {
    run("uv", ["venv", "-q", "-p", "3.11", VENV]);
    run("uv", ["pip", "install", "-q", "-p", PY, "voxcpm", "soundfile"]);
  } else {
    const py = ["python3.12", "python3.11", "python3.10", "python3", "python"].find((p) => {
      const r = spawnSync(p, ["-c", "import sys; print(sys.version_info[:2] >= (3, 10) and sys.version_info[:2] <= (3, 12))"], { encoding: "utf8" });
      return r.status === 0 && r.stdout.trim() === "True";
    });
    if (!py) throw new Error("needs Python 3.10 to 3.12, or uv (https://docs.astral.sh/uv/)");
    run(py, ["-m", "venv", VENV]);
    run(PY, ["-m", "pip", "install", "-q", "--upgrade", "pip"]);
    run(PY, ["-m", "pip", "install", "-q", "voxcpm", "soundfile"]);
  }
  writeFileSync(DONE, JSON.stringify({ at: new Date().toISOString(), model: "openbmb/VoxCPM2" }));
}

export async function start({ waitSec = 1800 } = {}) {
  if (await healthy()) return TTS_URL;
  install();
  mkdirSync(TTS_HOME, { recursive: true });
  const out = openSync(LOG, "a");
  const child = spawn(PY, [join(HERE, "tts_server.py")], { detached: true, stdio: ["ignore", out, out], env: { ...process.env, PYTHONUNBUFFERED: "1" } });
  child.unref();
  writeFileSync(PIDF, String(child.pid));
  console.log(`starting the local voice (pid ${child.pid}, log ${LOG}); the first start downloads the model`);
  const t0 = Date.now();
  while (Date.now() - t0 < waitSec * 1000) {
    if (await healthy()) { console.log(`local voice ready: ${TTS_URL}`); return TTS_URL; }
    try { process.kill(child.pid, 0); } catch { throw new Error(`the voice server exited; see ${LOG}`); }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`the voice server did not answer within ${waitSec} s; see ${LOG}`);
}

export function stop() {
  if (!existsSync(PIDF)) return false;
  const pid = +readFileSync(PIDF, "utf8");
  try { process.kill(pid); } catch {}
  rmSync(PIDF, { force: true });
  return true;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const a = process.argv.slice(2);
  try {
    if (a.includes("--status")) {
      console.log(JSON.stringify({ supported: supported(), installed: installed(), running: await healthy(), url: TTS_URL, home: TTS_HOME }, null, 1));
    } else if (a.includes("--stop")) {
      console.log(stop() ? "stopped" : "not running");
    } else {
      await start();
    }
  } catch (e) { console.error(e.message); process.exit(1); }
}
