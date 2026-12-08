// build_film.mjs: phase 6, part 1. Storyboard + narration timing + scenes -> a seekable film page.
//
//   node scripts/build_film.mjs <topic-dir>
//
// Writes <topic-dir>/render/film.html, pum.js, plan.json (the timeline: when each step starts, when the pointer taps,
// when each narration line plays) and audio.wav (narration placed on that timeline). The page loads each scene as a
// same-origin iframe inside a phone or browser frame, and draws pointer, typing, highlights, zoom and time-skip cards
// as pure functions of t (engine/pum.js), so scripts/render.mjs can render it frame by frame.
// The workspace root (the folder holding cache/ and the topic folder) must be served over http: render.mjs does that.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const dir = resolve(process.argv[2] || "");
if (!process.argv[2] || !existsSync(join(dir, "storyboard.json"))) { console.error("usage: node scripts/build_film.mjs <topic-dir> (needs storyboard.json)"); process.exit(2); }
const root = dirname(dir);                       // the workspace (.repo-to-demo)
const sb = JSON.parse(readFileSync(join(dir, "storyboard.json"), "utf8"));
const timing = existsSync(join(dir, "narration/timing.json")) ? JSON.parse(readFileSync(join(dir, "narration/timing.json"), "utf8")) : { steps: [] };
const out = join(dir, "render");
mkdirSync(out, { recursive: true });

// ---- scenes used ----
const sceneKeys = [...new Set(sb.steps.map((s) => s.scene))];
const scenes = {};
for (const k of sceneKeys) {
  const sd = join(root, "cache/scenes", k);
  if (!existsSync(join(sd, "scene.json"))) { console.error(`scene ${k} is missing: run phase 3 first`); process.exit(1); }
  const meta = JSON.parse(readFileSync(join(sd, "scene.json"), "utf8"));
  scenes[k] = { src: relative(out, join(sd, "index.html")).split("\\").join("/"), viewport: meta.viewport, targets: meta.targets || {}, url: meta.url || "", tier: meta.tier };
  for (const s of sb.steps.filter((x) => x.scene === k)) for (const t of [].concat(s.target || [])) {
    if (!meta.targets?.[t]?.box) { console.error(`step on ${k} targets "${t}", which the scene does not have (scene.json targets): ${Object.keys(meta.targets || {}).join(", ")}`); process.exit(1); }
  }
}

// ---- timeline: the picture follows the voice ----
// Studio structure: intro (hook on the result, value beats, device flies into the tutorial), tutorial steps, outro
// (device flies out, recap, call to action). Without intro/outro the film falls back to plain title and end cards.
const vIntro = (timing.intro || {}).seconds || 0, vOutro = (timing.outro || {}).seconds || 0;
const INTRO = sb.intro ? +Math.max(9, 0.5 + vIntro + 2.2).toFixed(3) : 0;
const OUTRO = sb.outro ? +Math.max(7, 0.4 + vOutro + 2.0).toFixed(3) : 0;
const TITLE = sb.intro ? INTRO : sb.title ? 3.0 : 0, END = sb.outro ? OUTRO : sb.end ? 3.5 : 0;
const MIN = { tap: 1.8, type: 1.2, time_skip: 2.6, highlight: 2.6, show: 1.6 };
let t = TITLE;
const plan = [];
sb.steps.forEach((s, i) => {
  const voice = (timing.steps.find((x) => x.i === i) || {}).seconds || 0;
  const typeDur = s.action === "type" ? Math.min(3.2, Math.max(0.6, (s.text || "").length * 0.055)) : 0;
  const start = t;
  const lead = 0.25;                                   // the voice starts just after the cut
  const act = start + (s.action === "type" ? 0.55 : s.action === "tap" ? Math.max(0.75, Math.min(voice * 0.6, voice - 0.4)) : 0.4);
  const dur = Math.max(MIN[s.action] || 1.6, lead + voice + 0.45, (s.action === "type" ? 0.9 + typeDur + 0.6 : 0), act - start + 0.7);
  plan.push({ i, start: +start.toFixed(3), dur: +dur.toFixed(3), act: +act.toFixed(3), typeDur: +typeDur.toFixed(3), voiceAt: +(start + lead).toFixed(3), voice });
  t += dur;
});
const total = +(t + END).toFixed(3);
const intro = sb.intro ? { start: 0, values: Math.min(3.4, INTRO * 0.36), handoff: +(INTRO - 1.5).toFixed(3), end: INTRO, voiceAt: 0.5 } : null;
const outro = sb.outro ? { start: +(total - OUTRO).toFixed(3), handback: 1.4, end: total, voiceAt: +(total - OUTRO + 0.5).toFixed(3) } : null;
writeFileSync(join(out, "plan.json"), JSON.stringify({ total, title: TITLE, end: END, intro, outro, steps: plan }, null, 1));

// ---- audio: each line at its place ----
const lines = plan.filter((p) => (timing.steps.find((x) => x.i === p.i) || {}).file).map((p) => ({ file: timing.steps.find((x) => x.i === p.i).file, at: p.voiceAt }));
if (intro && timing.intro?.file) lines.unshift({ file: timing.intro.file, at: intro.voiceAt });
if (outro && timing.outro?.file) lines.push({ file: timing.outro.file, at: outro.voiceAt });
const music = sb.music ? resolve(dir, sb.music) : null;
if (music && !existsSync(music)) { console.error(`music file not found: ${music}`); process.exit(1); }
if (lines.length && spawnSync("which", ["ffmpeg"]).status === 0) {
  const inputs = [], filt = [];
  lines.forEach((l, k) => {
    inputs.push("-i", join(dir, "narration", l.file));
    filt.push(`[${k}]adelay=${Math.round(l.at * 1000)}|${Math.round(l.at * 1000)}[a${k}]`);
  });
  let n = lines.length;
  // sound design, synthesized here (no sound files to license): a soft tick on every tap, a whoosh when the device
  // flies in or out. One sound per event, about -12 dB under the voice.
  const sfx = [];
  if (sb.sfx !== false) {
    const tick = join(out, "sfx_tap.wav"), whoosh = join(out, "sfx_whoosh.wav");
    spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "aevalsrc=0.6*sin(2*PI*(900*t+3500*t*t))*exp(-t*45):s=48000:d=0.09", tick]);
    spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "anoisesrc=color=pink:d=0.9:a=0.5:r=48000", "-af", "highpass=f=350,lowpass=f=5000,afade=t=in:d=0.55:curve=exp,afade=t=out:st=0.55:d=0.35", whoosh]);
    plan.forEach((p) => { const a = sb.steps[p.i].action; if (a === "tap" || a === "type") sfx.push({ file: tick, at: p.act, vol: 0.5 }); });
    if (intro) sfx.push({ file: whoosh, at: 0.05, vol: 0.35 }, { file: whoosh, at: intro.handoff - 0.15, vol: 0.4 });
    if (outro) sfx.push({ file: whoosh, at: outro.start - 0.1, vol: 0.4 });
  }
  sfx.forEach((e) => { inputs.push("-i", e.file); filt.push(`[${n}]volume=${e.vol},adelay=${Math.round(e.at * 1000)}|${Math.round(e.at * 1000)}[a${n}]`); n++; });
  if (music) {   // a music bed under the voice, faded in and out, ducked by the narration
    inputs.push("-stream_loop", "-1", "-i", music);   // index n: after voice lines and sound effects
    filt.push(`[${n}]atrim=0:${total},asetpts=N/SR/TB,aformat=channel_layouts=mono,volume=${sb.music_volume || 0.22},afade=t=in:d=1.2,afade=t=out:st=${Math.max(0, total - 2.5)}:d=2.5[mus]`);
  }
  const voice = `${Array.from({ length: n }, (_, k) => `[a${k}]`).join("")}amix=inputs=${n}:normalize=0,apad=whole_dur=${total}`;
  const mix = music
    ? `${filt.join(";")};${voice},asplit=2[v1][v2];[mus][v2]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[duck];[v1][duck]amix=inputs=2:normalize=0[out]`
    : `${filt.join(";")};${voice}[out]`;
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", ...inputs, "-filter_complex", mix, "-map", "[out]", "-t", String(total), "-ar", "48000", join(out, "audio.wav")]);
  if (r.status !== 0) { console.error("audio mix failed: " + r.stderr); process.exit(1); }
}

// ---- page ----
copyFileSync(join(HERE, "..", "engine", "pum.js"), join(out, "pum.js"));
const has3d = !!(sb.intro || sb.outro);
if (has3d) {
  const T = join(HERE, "..", "node_modules", "three");
  if (!existsSync(T)) { console.error("three.js is missing: run npm install in the skill folder"); process.exit(1); }
  for (const f of ["build/three.module.js", "build/three.core.js", "examples/jsm/geometries/RoundedBoxGeometry.js", "examples/jsm/environments/RoomEnvironment.js"]) copyFileSync(join(T, f), join(out, basename(f)));
  copyFileSync(join(HERE, "..", "engine", "stage3d.js"), join(out, "stage3d.js"));
}
const texKeys = [...new Set([sb.intro?.hero_scene, ...(sb.intro?.showcase || []), sb.steps[0].scene, sb.steps.at(-1).scene].filter(Boolean))];
for (const k of texKeys) if (!scenes[k]) {
  const sd = join(root, "cache/scenes", k);
  if (!existsSync(join(sd, "still.png"))) { console.error(`intro scene ${k} is missing`); process.exit(1); }
  scenes[k] = { src: relative(out, join(sd, "index.html")).split("\\").join("/"), viewport: JSON.parse(readFileSync(join(sd, "scene.json"), "utf8")).viewport, targets: {}, still_only: true };
}
const textures = Object.fromEntries(texKeys.map((k) => [k, scenes[k].src.replace(/index\.html$/, "still.png")]));
const DATA = { sb, scenes, plan, total, title: TITLE, end: END, intro, outro, has3d, textures,
  heroKey: sb.intro?.hero_scene || sb.steps.at(-1).scene, showcase: sb.intro?.showcase || [], firstKey: sb.steps[0].scene, lastKey: sb.steps.at(-1).scene };
writeFileSync(join(out, "film.html"), page(DATA));
console.log(`film: ${sb.steps.length} steps, ${sceneKeys.length} scenes, ${total}s -> ${join(out, "film.html")}`);

function page(D) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(D.sb.title || D.sb.topic)}</title>
<style>
html,body{margin:0;background:#111;overflow:hidden}
#stage{position:absolute;left:0;top:0;overflow:hidden;background:var(--bg);font-family:var(--body);color:var(--ink)}
.bgwash{position:absolute;inset:0;background:radial-gradient(1200px 800px at 18% 40%, var(--primarySoft), transparent 70%)}
.blob{position:absolute;border-radius:50%;filter:blur(120px);opacity:.55;will-change:transform}
.blob.b1{width:820px;height:820px;left:-160px;top:120px;background:var(--primarySoft)}
.blob.b2{width:620px;height:620px;left:1260px;top:-220px;background:color-mix(in srgb, var(--primary) 22%, transparent)}
.floorglow{position:absolute;left:-15%;width:130%;top:62%;height:70%;border-radius:50%;background:radial-gradient(closest-side, color-mix(in srgb, var(--primary) 14%, transparent), transparent)}
#world{position:absolute;left:0;top:0;width:1920px;height:1080px;transform-origin:0 0}
.phone{position:absolute;border-radius:64px;background:#0d0f12;box-shadow:0 40px 90px var(--shadow),0 0 0 2px #2a2d33 inset}
.screen{position:absolute;overflow:hidden;background:#fff;border-radius:46px;isolation:isolate}
.sbar{position:absolute;left:0;top:0;right:0;height:var(--sb);display:flex;align-items:center;justify-content:space-between;padding:0 34px;font:600 17px/1 var(--body);color:#111;background:#fff;z-index:4}
.screen iframe{position:absolute;left:0;top:0;border:0;transform-origin:0 0;background:#fff;pointer-events:none}
.island{position:absolute;left:50%;top:14px;width:120px;height:34px;margin-left:-60px;background:#0d0f12;border-radius:20px;z-index:5}
.browser{position:absolute;border-radius:18px;background:#fff;box-shadow:0 40px 90px var(--shadow);overflow:hidden}
.browser .bar{height:44px;background:#eef0f3;display:flex;align-items:center;gap:8px;padding:0 16px}
.browser .dot{width:12px;height:12px;border-radius:50%;background:#d0d4da}
.browser .url{margin-left:18px;flex:1;height:28px;border-radius:14px;background:#fff;font:14px/28px var(--body);color:#555;padding:0 14px}
.hl{position:absolute;z-index:18;border:4px solid var(--accent);border-radius:16px;pointer-events:none;box-shadow:0 0 0 9999px rgba(10,12,16,.0)}
.callout{position:absolute;z-index:21;background:#14161a;color:#fff;font-family:var(--display);font-weight:700;border-radius:12px;white-space:nowrap;box-shadow:0 8px 24px rgba(0,0,0,.28)}
.callout:after{content:"";position:absolute;left:var(--ax);width:0;height:0;border:9px solid transparent}
.callout.below:after{top:-17px;border-bottom-color:#14161a}.callout.above:after{bottom:-17px;border-top-color:#14161a}
.flash{position:absolute;z-index:16;border-radius:10px;background:var(--primary);pointer-events:none}
.ptr{position:absolute;z-index:20;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;background:rgba(255,255,255,.55);border:3px solid rgba(20,22,26,.75);box-shadow:0 6px 18px rgba(0,0,0,.25)}
.rip{position:absolute;z-index:19;border-radius:50%;border:3px solid var(--primary);pointer-events:none}
.skip{position:absolute;z-index:17;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:rgba(12,14,18,.72);color:#fff;font:700 44px/1.15 var(--display);text-align:center;border-radius:46px}
.skip .ff{font-size:64px;letter-spacing:-8px}
.panel{position:absolute;left:1010px;top:0;width:800px;height:1080px;display:flex;flex-direction:column;justify-content:center}
.count{font:600 30px/1 var(--body);color:var(--primaryInk);letter-spacing:.02em;margin-bottom:26px}
.cap{font:700 64px/1.12 var(--display);letter-spacing:-.01em;max-width:780px}
.prog{position:absolute;left:1010px;bottom:120px;width:640px;height:8px;border-radius:4px;background:var(--hair);overflow:hidden}
.prog i{display:block;height:100%;background:var(--primary);border-radius:4px}
.card{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:var(--bg);text-align:center;gap:26px}
.card h1{margin:0;font:800 92px/1.05 var(--display);letter-spacing:-.02em;max-width:1500px}
.card p{margin:0;font:500 40px/1.3 var(--body);color:var(--ink2);max-width:1300px}
.brand{font:700 34px/1 var(--display);color:var(--primaryInk)}
#gl{position:absolute;left:0;top:0;width:1920px;height:1080px;z-index:30;pointer-events:none}
.ov{position:absolute;left:1010px;top:0;width:820px;height:1080px;z-index:31;display:flex;flex-direction:column;justify-content:center;gap:22px}
.ov .brand{margin-bottom:6px}
.ov h1{margin:0;font:800 84px/1.04 var(--display);letter-spacing:-.025em}
.ov h1 em{font-style:normal;color:var(--primary)}
.ov p{margin:0;font:500 36px/1.3 var(--body);color:var(--ink2);max-width:760px}
.chips{display:flex;flex-direction:column;gap:16px;margin-top:18px}
.chip{display:flex;align-items:center;gap:18px;font:700 38px/1.15 var(--display)}
.chip b{flex:none;width:54px;height:54px;border-radius:16px;background:var(--primary);color:var(--onPrimary);display:flex;align-items:center;justify-content:center;font:800 30px/1 var(--display)}
.cta{margin-top:26px;align-self:flex-start;background:var(--primary);color:var(--onPrimary);font:800 40px/1 var(--display);padding:26px 40px;border-radius:22px;box-shadow:0 18px 40px var(--shadow)}
/* 9:16 (storyboard "aspect": "9:16"): device on top, caption panel below, studio text under the hero phone */
#stage.portrait .panel{left:0;top:1440px;width:1080px;height:480px;box-sizing:border-box;padding:56px 60px 0;justify-content:flex-start;background:linear-gradient(to bottom, transparent, var(--bg) 46px)}
#stage.portrait .cap{font-size:58px;max-width:960px}
#stage.portrait .prog{left:60px;bottom:60px;width:960px}
#stage.portrait .ov{left:70px;top:1110px;width:940px;height:770px;justify-content:flex-start;gap:18px}
#stage.portrait .ov h1{font-size:74px}
#stage.portrait .ov p{font-size:34px;max-width:940px}
#stage.portrait .chip{font-size:36px}
#stage.portrait .card h1{font-size:78px;max-width:940px}
#stage.portrait .card p{max-width:940px}
#stage.portrait .blob.b2{left:520px;top:1250px}
</style>
<script type="importmap">{"imports":{"three":"./three.module.js"}}</script>
</head><body><div id="stage"></div>
<script>window.PUM_DEFAULTS = ${JSON.stringify(D.sb.theme ? { theme: D.sb.theme } : {})};</script>
<script src="pum.js"></script>
<script>
const D = ${JSON.stringify(D)};
const P = PUM, $ = (h) => { const t = document.createElement("template"); t.innerHTML = h.trim(); return t.content.firstChild; };
const SB = D.sb, PHONE = (SB.device || "phone") === "phone";
let els = null, frames = {}, cam = null, ptr = null, typed = {};
let LW = 1920, LH = 1080, PORT = false;   // stage size from the layout (1080x1920 when the viewport is 9:16)
const SB_H = PHONE ? 46 : 0;   // phone status bar: the app starts below it, as on a real phone
function geo(L) {
  // 9:16: the phone fills the top two thirds, the caption panel sits below it
  if (PORT) { const sh = PHONE ? 1300 : 1100, sw = PHONE ? Math.round(sh * 430 / 932) : 960; return PHONE ? { x: (LW - sw) / 2, y: 110, w: sw, h: sh, bez: 16 } : { x: (LW - sw) / 2, y: 180, w: sw, h: Math.round(sw * 900 / 1440) + 44, bar: 44 }; }
  // device frame on the left half, caption panel on the right
  if (PHONE) { const sh = 920, sw = Math.round(sh * 430 / 932), x = 600 - sw / 2, y = (1080 - sh) / 2; return { x, y, w: sw, h: sh, bez: 16 }; }
  const w = 1180, h = Math.round(w * 900 / 1440) + 44, x = 70, y = (1080 - h) / 2; return { x, y, w, h, bar: 44 };
}
function build(stage, L) {
  stage.innerHTML = "";
  LW = L.W; LH = L.H; PORT = L.kind === "portrait"; stage.classList.toggle("portrait", PORT);
  stage.appendChild($('<div class="bgwash"></div>'));
  // light-theme backdrop: two soft brand-tinted blobs drifting under a floor glow
  const b1 = $('<div class="blob b1"></div>'), b2 = $('<div class="blob b2"></div>'); stage.appendChild(b1); stage.appendChild(b2);
  stage.appendChild($('<div class="floorglow"></div>'));
  const world = $('<div id="world"></div>'); stage.appendChild(world);
  world.style.width = LW + "px"; world.style.height = LH + "px";
  const G = geo(L);
  let screen;
  if (PHONE) {
    const ph = $('<div class="phone"></div>');
    Object.assign(ph.style, { left: G.x - G.bez + "px", top: G.y - G.bez + "px", width: G.w + 2 * G.bez + "px", height: G.h + 2 * G.bez + "px" });
    world.appendChild(ph);
    screen = $('<div class="screen"></div>'); Object.assign(screen.style, { left: G.x + "px", top: G.y + "px", width: G.w + "px", height: G.h + "px" });
    world.appendChild(screen); screen.appendChild($('<div class="island"></div>')); screen.appendChild($('<div class="sbar"><span>9:41</span><span>&#9679;&#9679;&#9679; &#9646;</span></div>')); screen.style.setProperty('--sb', SB_H + 'px');
  } else {
    const br = $('<div class="browser"><div class="bar"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span class="url"></span></div></div>');
    Object.assign(br.style, { left: G.x + "px", top: G.y + "px", width: G.w + "px", height: G.h + "px" });
    world.appendChild(br);
    screen = $('<div class="screen" style="border-radius:0"></div>'); Object.assign(screen.style, { left: G.x + "px", top: G.y + G.bar + "px", width: G.w + "px", height: G.h - G.bar + "px" });
    world.appendChild(screen);
  }
  for (const [k, s] of Object.entries(D.scenes)) {
    const f = document.createElement("iframe");
    f.src = s.src; f.width = s.viewport.width; f.height = s.viewport.height;
    const sc = parseFloat(screen.style.width) / s.viewport.width;
    f.style.transform = "scale(" + sc + ")"; f.dataset.scale = sc; f.style.top = SB_H + "px";
    screen.appendChild(f); frames[k] = f;
  }
  const hl = []; for (let i = 0; i < 3; i++) { const h = $('<div class="hl"></div>'); world.appendChild(h); hl.push(h); }
  const rip = $('<div class="rip"></div>'); world.appendChild(rip);
  const rip2 = $('<div class="rip"></div>'); world.appendChild(rip2);
  const flash = $('<div class="flash"></div>'); world.appendChild(flash);
  const callout = $('<div class="callout"></div>'); world.appendChild(callout);
  const p = $('<div class="ptr"></div>'); world.appendChild(p);
  const skip = $('<div class="skip"><div class="ff">&#9654;&#9654;</div><div class="lbl"></div></div>');
  Object.assign(skip.style, { left: screen.style.left, top: screen.style.top, width: screen.style.width, height: screen.style.height }); world.appendChild(skip);
  const panel = $('<div class="panel"><div class="count"></div><div class="cap"></div></div>'); stage.appendChild(panel);
  const prog = $('<div class="prog"><i></i></div>'); stage.appendChild(prog);
  const title = $('<div class="card"><div class="brand"></div><h1></h1><p></p></div>'); stage.appendChild(title);
  title.querySelector(".brand").textContent = (SB.brand || {}).name || ""; title.querySelector("h1").textContent = SB.title || ""; title.querySelector("p").textContent = SB.subtitle || "";
  const end = $('<div class="card"><div class="brand"></div><h1></h1><p></p></div>'); stage.appendChild(end);
  end.querySelector(".brand").textContent = (SB.brand || {}).name || ""; end.querySelector("h1").textContent = (SB.end || {}).title || ""; end.querySelector("p").textContent = (SB.end || {}).line || "";
  // studio layer: 3D canvas over the 2D device, text overlays over the 3D
  let gl = null, ovIn = null, ovOut = null;
  if (D.has3d) {
    gl = window.__gl || (window.__gl = Object.assign(document.createElement("canvas"), { id: "gl", width: LW, height: LH }));
    gl.style.width = LW + "px"; gl.style.height = LH + "px";
    stage.appendChild(gl);
    window.R2D3_DATA = { W: LW, H: LH, portrait: PORT, G: { ...G, sb: SB_H }, intro: D.intro, outro: D.outro, textures: D.textures,
      heroKey: D.heroKey, showcase: D.showcase, firstKey: D.firstKey, lastKey: D.lastKey };
    if (!window.__r3) window.__r3 = import("./stage3d.js").then(() => window.R2D3.ready);
  }
  const brandName = (SB.brand || {}).name || "";
  if (D.intro) {
    const I = SB.intro;
    ovIn = $('<div class="ov"><div class="brand"></div><h1></h1><p></p><div class="chips"></div></div>'); stage.appendChild(ovIn);
    ovIn.querySelector(".brand").textContent = brandName;
    ovIn.querySelector("h1").innerHTML = hiLite(I.headline || SB.title || "");
    ovIn.querySelector("p").textContent = I.sub || SB.subtitle || "";
    (I.values || []).slice(0, 3).forEach((v, i) => { const c = $('<div class="chip"><b></b><span></span></div>'); c.querySelector("b").textContent = i + 1; c.querySelector("span").textContent = v; ovIn.querySelector(".chips").appendChild(c); });
  }
  if (D.outro) {
    const O = SB.outro;
    ovOut = $('<div class="ov"><div class="brand"></div><h1></h1><div class="chips"></div><div class="cta"></div></div>'); stage.appendChild(ovOut);
    ovOut.querySelector(".brand").textContent = brandName;
    ovOut.querySelector("h1").innerHTML = hiLite(O.title || "");
    (O.recap || []).slice(0, 3).forEach((v) => { const c = $('<div class="chip"><b>&#10003;</b><span></span></div>'); c.querySelector("span").textContent = v; ovOut.querySelector(".chips").appendChild(c); });
    const cta = ovOut.querySelector(".cta"); if (O.cta) cta.textContent = O.cta; else cta.remove();
  }
  els = { b1, b2, world, screen, G, hl, rip, rip2, flash, callout, p, skip, panel, prog, title, end, gl, ovIn, ovOut, url: stage.querySelector(".url") };
  plan();
}
// *word* in a headline is drawn in the brand colour
function hiLite(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]).replace(/\\*([^*]+)\\*/g, "<em>$1</em>"); }
// staggered entrance and exit for overlay pieces
function enter(el, t, at, out) {
  const a = P.prog(t, at, 0.45, P.E.out) * (out == null ? 1 : 1 - P.prog(t, out, 0.35, P.E.in));
  el.style.opacity = a.toFixed(3); el.style.transform = "translateY(" + ((1 - a) * 26).toFixed(1) + "px)";
}
// target centre and rect in world coordinates
function rectOf(sceneKey, name) {
  const s = D.scenes[sceneKey], b = s.targets[name].box, sc = parseFloat(frames[sceneKey].dataset.scale);
  const sx = parseFloat(els.screen.style.left), sy = parseFloat(els.screen.style.top);
  return { x: sx + b.x * sc, y: sy + SB_H + b.y * sc, w: b.width * sc, h: b.height * sc };
}
const centre = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
function plan() {
  const G = els.G, home = { cx: LW / 2, cy: LH / 2, z: 1 };
  cam = new P.Camera(home.cx, home.cy, 1);
  ptr = new P.Pointer(G.x + G.w * 0.75, G.y + G.h * 0.85);
  ptr.on = [D.title, D.total - D.end];
  D.plan.forEach((p) => {
    const s = SB.steps[p.i];
    const tgt = [].concat(s.target || [])[0];
    const z = zoomOf(s);
    if (tgt && (s.action === "tap" || s.action === "type")) {
      const c = centre(rectOf(s.scene, tgt));
      ptr.move(p.start, c.x, c.y);
      ptr.tap(p.act);
      // while typing, the pointer steps aside so the text being typed stays visible
      if (s.action === "type") { const r = rectOf(s.scene, tgt); ptr.move(p.act + 0.3, Math.min(r.x + r.w - 18, c.x + r.w * 0.38), r.y + r.h + 26); }
      const a = aimAt(c, z);
      cam.to(p.start - 0.15, a.cx, a.cy, z);
    } else if (tgt && s.action === "highlight") {
      const u = unionOf(s), c = centre(u), a = aimAt(c, z);
      cam.to(p.start - 0.15, a.cx, a.cy, z);
      ptr.move(p.start, u.x + u.w + 30, c.y);
    } else cam.to(p.start - 0.15, home.cx, home.cy, 1);
  });
  cam.to(D.total - D.end - 0.2, home.cx, home.cy, 1);
}
// Zoom rule: typing is always readable (2x), a tap zooms in so the control is obvious, a highlight frames its
// targets; a step can set "zoom" itself, and 1 means "show the whole screen".
function zoomOf(s) { return s.zoom || { type: 2.0, tap: 1.7, highlight: 1.4 }[s.action] || 1; }
function aimAt(c, z) {
  if (PORT) {
    // 9:16: the device area is the stage above the caption panel (y 0..1480); keep the zoomed screen on the device
    const G = els.G, sx = LW / 2, sy = 740, halfW = sx / z, halfH = sy / z;
    const loX = G.x + halfW - 20, hiX = G.x + G.w - halfW + 20, loY = G.y + halfH - 20, hiY = G.y + G.h - halfH + 20;
    const cx = loX <= hiX ? Math.min(Math.max(c.x, loX), hiX) : G.x + G.w / 2;
    const cy = loY <= hiY ? Math.min(Math.max(c.y, loY), hiY) : G.y + G.h / 2;
    return P.aim(cx, cy, sx, sy, z, LW, LH);
  }
  // keep the zoomed screen inside the left half: clamp the camera to the device
  const G = els.G, halfH = 540 / z, halfW = 400 / z;
  const cy = Math.min(Math.max(c.y, G.y + halfH - 20), G.y + G.h - halfH + 20);
  // the device column is x 40..980 on the stage (the caption panel starts at 1010): keep the zoomed screen inside it
  const lo = G.x + G.w - 380 / z, hi = G.x + 560 / z;
  const cx = lo <= hi ? Math.min(Math.max(c.x, lo), hi) : c.x;
  return P.aim(cx, cy, 600, 540, z, 1920, 1080);
}
function unionOf(s) {
  const rs = [].concat(s.target).map((n) => rectOf(s.scene, n));
  const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
}
function stepAt(t) { let k = -1; D.plan.forEach((p, i) => { if (t >= p.start) k = i; }); return k; }
function setTyped(doc, sel, text) {
  const els2 = [...doc.querySelectorAll(sel)].filter((e) => e.matches("input, textarea"));
  if (els2.length > 1) els2.forEach((e, i) => { e.value = text[i] || ""; e.setAttribute("value", e.value); });
  else if (els2[0]) { els2[0].value = text; if (els2[0].tagName === "TEXTAREA") els2[0].textContent = text; else els2[0].setAttribute("value", text); }
}
function apply(t) {
  const k = stepAt(t), p = k >= 0 ? D.plan[k] : null, s = p ? SB.steps[p.i] : null;
  // cards
  els.title.style.opacity = D.title && !D.intro ? (t < D.title ? 1 - P.prog(t, D.title - 0.4, 0.4) : 0) : 0;
  els.end.style.opacity = D.end && !D.outro ? P.prog(t, D.total - D.end, 0.45) : 0;
  els.b1.style.transform = "translate(" + (60 * Math.sin(t * 0.11)).toFixed(1) + "px," + (40 * Math.cos(t * 0.09)).toFixed(1) + "px)";
  els.b2.style.transform = "translate(" + (-50 * Math.sin(t * 0.08)).toFixed(1) + "px," + (45 * Math.sin(t * 0.12)).toFixed(1) + "px)";
  // studio shots: the 3D phone owns the screen before the handoff and after the fly-out starts
  const in3d = (D.intro && t < D.intro.end) || (D.outro && t >= D.outro.start);
  els.world.style.visibility = in3d ? "hidden" : "visible";
  if (window.R2D3) window.R2D3.apply(t);
  if (els.ovIn) {
    const I = D.intro, kids = [els.ovIn.querySelector(".brand"), els.ovIn.querySelector("h1"), els.ovIn.querySelector("p"), ...els.ovIn.querySelectorAll(".chip")];
    els.ovIn.style.display = t < I.end ? "flex" : "none";
    kids.forEach((el, i) => enter(el, t, i < 3 ? 0.5 + i * 0.25 : I.values + 0.2 + (i - 3) * 0.45, I.handoff - 0.2 + i * 0.04));
  }
  if (els.ovOut) {
    const O = D.outro, kids = [els.ovOut.querySelector(".brand"), els.ovOut.querySelector("h1"), ...els.ovOut.querySelectorAll(".chip"), els.ovOut.querySelector(".cta")].filter(Boolean);
    els.ovOut.style.display = t >= O.start ? "flex" : "none";
    kids.forEach((el, i) => enter(el, t, O.start + O.handback * 0.7 + i * 0.3, null));
  }
  // scenes: the current one fades in over the previous
  const cur = s ? s.scene : SB.steps[0].scene;
  for (const [key, f] of Object.entries(frames)) {
    let o = 0;
    if (key === cur) o = p ? P.prog(t, p.start - 0.05, 0.3) : 1;
    if (k > 0 && key === SB.steps[k - 1].scene && key !== cur) o = 1;
    if (key === cur && (k <= 0 || SB.steps[k - 1].scene === cur)) o = 1;
    // hidden while the 3D phone owns the screen (an iframe's own visibility would override the hidden world)
    f.style.opacity = o.toFixed(3); f.style.zIndex = key === cur ? 2 : 1; f.style.visibility = o > 0.001 && !in3d ? "visible" : "hidden";
  }
  // typing (pure in t): every type step up to now sets its field
  D.plan.forEach((q) => {
    const st = SB.steps[q.i]; if (st.action !== "type") return;
    const f = frames[st.scene], doc = f.contentDocument; if (!doc) return;
    const n = t < q.act + 0.15 ? 0 : Math.min(st.text.length, Math.floor((t - q.act - 0.15) / q.typeDur * st.text.length + 0.0001));
    if (t >= q.start - 0.5 || n > 0) setTyped(doc, D.scenes[st.scene].targets[[].concat(st.target)[0]].selector, st.text.slice(0, t >= q.act + 0.15 + q.typeDur ? st.text.length : n));
  });
  // camera
  const c = cam.at(t, 0.0015); els.world.style.transform = P.camCss(c, LW, LH);
  // pointer + ripple
  const ps = ptr.state(t), show = ps.visible && s && s.action !== "time_skip" && s.action !== "show";
  els.p.style.display = show ? "block" : "none";
  els.p.style.left = ps.x + "px"; els.p.style.top = ps.y + "px"; els.p.style.transform = "scale(" + ps.s.toFixed(3) + ")";
  // click effect: two rings and a flash on the control
  const ring = (el, r) => { if (r < 0 || r > 1) { el.style.display = "none"; return; } const d = 26 + r * 110;
    Object.assign(el.style, { display: "block", left: ps.x - d / 2 + "px", top: ps.y - d / 2 + "px", width: d + "px", height: d + "px", opacity: (1 - r).toFixed(3), borderWidth: (4 - 2.5 * r).toFixed(2) + "px" }); };
  const tapT = p && (s.action === "tap" || s.action === "type") ? p.act : null;
  ring(els.rip, show && tapT != null ? (t - tapT) / 0.5 : -1);
  ring(els.rip2, show && tapT != null ? (t - tapT - 0.14) / 0.5 : -1);
  if (show && tapT != null && t >= tapT && t < tapT + 0.5) {
    const r = rectOf(s.scene, [].concat(s.target)[0]);
    Object.assign(els.flash.style, { display: "block", left: r.x - 4 + "px", top: r.y - 4 + "px", width: r.w + 8 + "px", height: r.h + 8 + "px", opacity: (0.28 * P.pulse(t, tapT, 0.5)).toFixed(3) });
  } else els.flash.style.display = "none";
  // callout: a short label pointing at the control or the thing to notice
  const tg0 = s && [].concat(s.target || [])[0];
  if (s && s.callout && tg0) {
    const r = s.action === "highlight" ? unionOf(s) : rectOf(s.scene, tg0), z = zoomOf(s), fs = (PORT ? 34 : 30) / z;
    const co = els.callout; if (co.textContent !== s.callout) co.textContent = s.callout;
    co.style.fontSize = fs.toFixed(2) + "px"; co.style.padding = (fs * 0.45).toFixed(1) + "px " + (fs * 0.7).toFixed(1) + "px";
    const w = co.offsetWidth, h = co.offsetHeight, G = els.G;
    const below = r.y + r.h + h + 24 < G.y + G.h - 10 || s.action === "highlight" && false;
    const cx = Math.min(Math.max(r.x + r.w / 2, G.x + w / 2 + 8), G.x + G.w - w / 2 - 8);
    co.className = "callout " + (below ? "below" : "above");
    co.style.left = cx - w / 2 + "px"; co.style.top = (below ? r.y + r.h + 16 : r.y - h - 16) + "px";
    co.style.setProperty("--ax", Math.min(Math.max(r.x + r.w / 2 - (cx - w / 2) - 9, 12), w - 30) + "px");
    const a = P.prog(t, p.start + 0.35, 0.3, P.E.out) * (1 - P.prog(t, p.start + p.dur - 0.3, 0.25));
    co.style.opacity = a.toFixed(3); co.style.transform = "translateY(" + ((1 - a) * (below ? 8 : -8)).toFixed(1) + "px)"; co.style.display = a > 0.001 ? "block" : "none";
  } else els.callout.style.display = "none";
  // highlights
  els.hl.forEach((h, j) => {
    const tg = s && (s.action === "highlight" || (s.action === "type" && j === 0)) ? [].concat(s.target)[j] : null;
    if (!tg) { h.style.display = "none"; return; }
    const r = rectOf(s.scene, tg), pad = 6, a = P.prog(t, p.start + 0.35 + j * 0.45, 0.3, P.E.out);
    Object.assign(h.style, { display: "block", left: r.x - pad + "px", top: r.y - pad + "px", width: r.w + 2 * pad + "px", height: r.h + 2 * pad + "px", opacity: a.toFixed(3), transform: "scale(" + (1.06 - 0.06 * a).toFixed(3) + ")" });
  });
  // time skip
  const isSkip = s && s.action === "time_skip";
  els.skip.style.display = isSkip ? "flex" : "none";
  if (isSkip) { const a = P.prog(t, p.start + 0.5, 0.35, P.E.out) * (1 - P.prog(t, p.start + p.dur - 0.45, 0.35)); els.skip.style.opacity = a.toFixed(3); els.skip.querySelector(".lbl").textContent = s.label || "Later"; }
  // caption panel
  const steps = SB.steps.length;
  els.panel.style.opacity = s && !(D.outro && t >= D.outro.start) ? P.prog(t, D.plan[0].start - 0.2, 0.4) * (D.outro ? 1 - P.prog(t, D.outro.start - 0.4, 0.4) : 1) : 0;
  if (s) {
    els.panel.querySelector(".count").textContent = /^vi/.test(SB.lang || "") ? "Bước " + (k + 1) + "/" + steps : "Step " + (k + 1) + " of " + steps;
    const cap = els.panel.querySelector(".cap"); if (cap.textContent !== s.caption) cap.textContent = s.caption || "";
    const v = P.vis(t, p.start); cap.style.opacity = v.o.toFixed(3); cap.style.transform = "translateY(" + v.dy.toFixed(1) + "px)";
  }
  els.prog.style.opacity = els.panel.style.opacity;
  els.prog.querySelector("i").style.width = (100 * P.clamp((t - D.title) / (D.total - D.end - D.title))).toFixed(2) + "%";
}
P.film({ duration: D.total, build, apply });
// wait for the 3D layer, every scene iframe and its fonts before the first frame
window.__ready = window.__ready.then(() => window.__r3).then(() => Promise.all(Object.values(frames).map((f) => new Promise((r) => {
  const done = () => (f.contentDocument && f.contentDocument.fonts ? f.contentDocument.fonts.ready.then(r) : r());
  if (f.contentDocument && f.contentDocument.readyState === "complete" && f.contentDocument.body && f.contentDocument.body.childElementCount) done(); else f.addEventListener("load", done, { once: true });
}))));
</script></body></html>`;
}
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]); }
