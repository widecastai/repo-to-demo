// narrate.mjs: phase 5. Turn storyboard narration lines into audio and step timings.
//
//   node scripts/narrate.mjs <topic-dir> [--provider auto|http|say|espeak|silent] [--voice NAME] [--lang vi|en]
//                                        [--speed 1.2] [--seed N] [--rate WPM] [--tts-url URL]
//
// Writes <topic-dir>/narration/: step-<i>.wav (one per step with narration), intro.wav, outro.wav and timing.json
// { provider, steps: [{ i, file, seconds, words }], intro, outro }. Step order and timing are decided in phase 6
// from these durations, so the picture follows the voice.
//
// Providers (pluggable; "auto" takes the first that works):
//   auto    REPO_TO_DEMO_TTS_URL if set; else the local voice (scripts/setup-tts.mjs: VoxCPM2, installed into
//           ~/.cache on first use, synthetic voices only; --no-local skips it); else say / espeak / silent
//   http    a TTS server you run (cloned voices, any language). POST <url>/tts {text, voice, lang, seed, format:"wav"}
//           returns audio. URL from --tts-url or REPO_TO_DEMO_TTS_URL. With --speed, the server's <url>/audio/adjust
//           speeds the voice up without changing pitch when it exists; otherwise ffmpeg atempo does it.
//   say     macOS built-in voice, offline, draft quality
//   espeak  espeak-ng on Linux, offline, draft quality
//   silent  no audio, duration estimated at --rate words per minute (CI and quick previews)
// Every voice is rendered at 1x and then sped up, so pace changes never re-roll the take.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";

const args = process.argv.slice(2);
const dir = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")));
const opt = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
if (!dir) { console.error("usage: node scripts/narrate.mjs <topic-dir> [--provider auto|http|say|espeak|silent] [--voice NAME] [--lang vi|en] [--speed 1.2]"); process.exit(2); }

const sb = JSON.parse(readFileSync(join(dir, "storyboard.json"), "utf8"));
const out = join(dir, "narration");
mkdirSync(out, { recursive: true });
const rate = +opt("rate", 165), speed = +opt("speed", sb.voice?.speed || 1), seed = +opt("seed", 0);
const voice = opt("voice", sb.voice?.name), lang = opt("lang", sb.lang || sb.voice?.lang);
let ttsUrl = (opt("tts-url", process.env.REPO_TO_DEMO_TTS_URL || "") || "").replace(/\/$/, "");
const has = (cmd) => spawnSync(process.platform === "win32" ? "where" : "which", [cmd]).status === 0;
let provider = opt("provider", "auto");
// auto: a configured server, else the local voice (installed and started on first use), else the system voice
if (provider === "auto" && !ttsUrl && !args.includes("--no-local")) {
  const L = await import("./setup-tts.mjs");
  if (L.supported()) {
    try { ttsUrl = await L.start(); } catch (e) { console.error(`local voice unavailable (${e.message}); using the system voice`); }
  }
}
if (provider === "auto") provider = ttsUrl ? "http" : has("say") ? "say" : has("espeak-ng") ? "espeak" : "silent";
if (provider === "http" && !ttsUrl) { console.error("provider http needs --tts-url or REPO_TO_DEMO_TTS_URL"); process.exit(2); }
if (!has("ffmpeg") && provider !== "silent") { console.error("ffmpeg is required for audio (or use --provider silent)"); process.exit(2); }

async function post(url, body, headers) {
  const r = await fetch(url, { method: "POST", body, headers });
  if (!r.ok) throw new Error(`${url}: ${r.status} ${(await r.text()).slice(0, 300)}`);
  return Buffer.from(await r.arrayBuffer());
}
// one line of text -> a raw audio file at 1x; returns its path
async function synth(text, tag) {
  const base = join(tmpdir(), `r2d-${process.pid}-${tag}`);
  if (provider === "http") {
    const buf = await post(ttsUrl + "/tts", JSON.stringify({ text, voice, lang, seed, format: "wav" }), { "Content-Type": "application/json" });
    writeFileSync(base + ".wav", buf); return base + ".wav";
  }
  const r = provider === "say"
    ? spawnSync("say", [...(voice ? ["-v", voice] : []), "-r", String(rate), "-o", base + ".aiff", text])
    : spawnSync("espeak-ng", [...(voice ? ["-v", voice] : []), "-s", String(rate), "-w", base + ".aiff", text]);
  if (r.status !== 0) throw new Error(`${provider} failed on ${tag}: ${r.stderr}`);
  return base + ".aiff";
}
// speed up without changing pitch: the server's adjust service when there is one, else ffmpeg atempo
let adjustOk = provider === "http" && speed !== 1 ? (await fetch(ttsUrl + "/audio/health").then((r) => r.ok).catch(() => false)) : false;
async function finish(src, dst) {
  let input = src, af = "loudnorm=I=-16:TP=-1.5:LRA=11";
  if (speed !== 1 && adjustOk) {
    const fd = new FormData();
    fd.append("speed", String(speed)); fd.append("file", new Blob([readFileSync(src)]), "voice.wav");
    try { const mp3 = await post(ttsUrl + "/audio/adjust", fd); input = src + ".fast.mp3"; writeFileSync(input, mp3); }
    catch (e) { console.error(`adjust service failed (${e.message}); using ffmpeg atempo`); adjustOk = false; }
  }
  if (speed !== 1 && input === src) af = `atempo=${speed},` + af;
  const c = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", input, "-ar", "48000", "-ac", "1", "-af", af, dst]);
  if (c.status !== 0) throw new Error(`ffmpeg failed: ${c.stderr}`);
}
const seconds = (f) => {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], { encoding: "utf8" });
  return +r.stdout.trim();
};
const steps = [];
for (const [i, s] of sb.steps.entries()) {
  const text = (s.narration || "").trim();
  const words = text ? text.split(/\s+/).length : 0;
  if (!text) { steps.push({ i, file: null, seconds: 0, words }); continue; }
  const file = `step-${String(i).padStart(2, "0")}.wav`;
  const dst = join(out, file);
  if (provider === "silent") { steps.push({ i, file: null, seconds: +(words / rate * 60 / speed + 0.3).toFixed(2), words }); continue; }
  await finish(await synth(text, "s" + i), dst);
  steps.push({ i, file, seconds: +seconds(dst).toFixed(3), words });
  process.stdout.write(".");
}
// the film's opening and closing lines (storyboard intro.narration / outro.narration)
const extra = {};
for (const part of ["intro", "outro"]) {
  const text = ((sb[part] || {}).narration || "").trim();
  if (!text) continue;
  const words = text.split(/\s+/).length, file = `${part}.wav`, dst = join(out, file);
  if (provider === "silent") { extra[part] = { file: null, seconds: +(words / rate * 60 / speed + 0.3).toFixed(2), words }; continue; }
  await finish(await synth(text, part), dst);
  extra[part] = { file, seconds: +seconds(dst).toFixed(3), words };
}
const timing = { provider, voice: voice || null, lang: lang || null, speed, rate, steps, ...extra, total: +(steps.reduce((a, s) => a + s.seconds, 0) + (extra.intro?.seconds || 0) + (extra.outro?.seconds || 0)).toFixed(2) };
writeFileSync(join(out, "timing.json"), JSON.stringify(timing, null, 1));
console.log(`\nnarration: ${provider}, ${steps.filter((s) => s.file || s.seconds).length} lines, ${timing.total}s -> ${join(out, "timing.json")}`);
