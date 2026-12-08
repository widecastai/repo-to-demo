// stage3d.js: the film's 3D layer (three.js, MIT). Opening shots, device fly-in to the tutorial, device fly-out to
// the recap. Everything is a pure function of t, rendered on demand by apply(t), so renders are frame-exact.
//
// Contract with film.html: window.R2D3 = { ready: Promise, apply(t) }. film.html passes window.R2D3_DATA:
//   { W, H, G: {x,y,w,h,bez,sb}, intro: {start,end,handoff}, outro: {start,end,handback}, textures: {key: url},
//     heroKey, showcase: [keys], firstKey, lastKey }
// G is the 2D device rect on the 1920x1080 stage: at handoff the 3D phone sits exactly on it, so the cut to the live
// DOM phone is invisible.
import * as THREE from "three";
import { RoundedBoxGeometry } from "./RoundedBoxGeometry.js";
import { RoomEnvironment } from "./RoomEnvironment.js";

const D = window.R2D3_DATA;
const P = window.PUM;
const canvas = document.getElementById("gl");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(D.W, D.H, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
// neutral tone mapping keeps near-white UI white (ACES greys it and bloom would blow it out)
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
// studio rig: one warm key, a soft sky fill, the room as reflections; no coloured lights
scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2aa, 0.5));
const key = new THREE.DirectionalLight(0xfffaf3, 2.0); key.position.set(-500, 900, 1200); scene.add(key);

// camera: fixed lens; world units = stage pixels at z = 0 (k px per unit = 1), so 2D and 3D line up exactly
const FOV = 30, DIST = (D.H / 2) / Math.tan((FOV / 2) * Math.PI / 180);
const camera = new THREE.PerspectiveCamera(FOV, D.W / D.H, 10, DIST * 4);
const toWorld = (px, py) => ({ x: px - D.W / 2, y: D.H / 2 - py });

// ---------- textures: each screen still drawn as a phone screen (status bar + rounded corners) ----------
function loadImg(url) { return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; }); }
async function screenTexture(url) {
  const img = await loadImg(url);
  const G = D.G, s = 3, w = Math.round(G.w * s), h = Math.round(G.h * s);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d");
  g.save(); g.beginPath(); g.roundRect(0, 0, w, h, 46 * s); g.clip();
  g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
  const sb = G.sb * s, iw = w, ih = img.height * (w / img.width);
  g.drawImage(img, 0, sb, iw, ih);
  g.fillStyle = "#fff"; g.fillRect(0, 0, w, sb);
  g.fillStyle = "#111"; g.font = `600 ${17 * s}px -apple-system, Segoe UI, Roboto, Arial`; g.textBaseline = "middle";
  g.fillText("9:41", 34 * s, sb / 2); g.textAlign = "right"; g.fillText("●●● ▮", w - 34 * s, sb / 2);
  g.fillStyle = "#0d0f12"; g.beginPath(); g.roundRect(w / 2 - 60 * s, 14 * s, 120 * s, 34 * s, 17 * s); g.fill();
  g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// ---------- a phone: rounded body + two stacked screen planes (cross-fade between screens) ----------
const BODY = new THREE.MeshPhysicalMaterial({ color: 0x15171b, metalness: 0.55, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.15 });
function makePhone() {
  const G = D.G, bw = G.w + 2 * G.bez, bh = G.h + 2 * G.bez, depth = 34;
  const grp = new THREE.Group();
  const body = new THREE.Mesh(new RoundedBoxGeometry(bw, bh, depth, 8, 60), BODY);
  grp.add(body);
  const planes = [0, 1].map((i) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(G.w, G.h), new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false }));
    m.position.z = depth / 2 + 0.6 + i * 0.3; grp.add(m); return m;
  });
  scene.add(grp);
  return { grp, planes, set(texA, texB, mix) {
    planes[0].material.map = texA; planes[0].material.opacity = 1; planes[0].material.needsUpdate = true;
    planes[1].material.map = texB || texA; planes[1].material.opacity = texB ? mix : 0; planes[1].material.needsUpdate = true;
  } };
}

// soft contact shadow under the hero
function shadow() {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d"), r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  r.addColorStop(0, "rgba(0,0,0,.35)"); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(700, 160), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; scene.add(m); return m;
}

const tex = {};
let hero, fan = [], floor;
const ready = (async () => {
  for (const [k, url] of Object.entries(D.textures)) tex[k] = await screenTexture(url);
  hero = makePhone();
  fan = (D.showcase || []).slice(0, 3).map(() => makePhone());
  floor = shadow();
})();

// pose helpers: the pose that puts a phone exactly on the 2D device rect
const G = D.G, flat = (() => { const c = toWorld(G.x + G.w / 2, G.y + G.h / 2); return { x: c.x, y: c.y, z: 0, rx: 0, ry: 0, rz: 0, s: 1 }; })();
const mix = (a, b, p) => { const o = {}; for (const k in a) o[k] = a[k] + (b[k] - a[k]) * p; return o; };
const put = (ph, q) => { ph.grp.position.set(q.x, q.y, q.z); ph.grp.rotation.set(q.rx, q.ry, q.rz); ph.grp.scale.setScalar(q.s); };

function apply(t) {
  if (!hero) return;
  const I = D.intro, O = D.outro, E = P.E;
  let any = false;
  camera.position.set(0, 0, DIST); camera.lookAt(0, 0, 0);
  hero.grp.visible = false; fan.forEach((f) => (f.grp.visible = false)); floor.visible = false;

  // 9:16: the hero stands in the upper half, the text column sits under it (film.html .portrait .ov)
  const PT = !!D.portrait;
  if (I && t < I.end) {
    any = true;
    const heroPose = PT ? { x: 0, y: 390, z: -80, rx: -0.08, ry: 0.32, rz: 0.03, s: 0.74 } : { x: -360, y: 0, z: -80, rx: -0.1, ry: 0.38, rz: 0.03, s: 0.94 };
    // shot 1, hook: the result screen dollies in on the hero phone
    const inP = P.prog(t, 0, 1.4, E.out);
    const q1 = mix(PT ? { x: 0, y: -500, z: -1100, rx: 0.55, ry: 1.2, rz: 0.2, s: 0.8 } : { x: -380, y: -320, z: -1100, rx: 0.55, ry: 1.2, rz: 0.2, s: 1.0 }, heroPose, inP);
    q1.z += 60 * P.prog(t, 1.4, I.handoff - 1.4);   // slow push-in while it holds
    // slow orbit while it holds
    q1.ry += -0.18 * P.prog(t, 1.2, I.values - 1.2, E.inOut);
    // shot 2, values: a fan of screens rises behind the hero
    const fanP = P.prog(t, I.values, 1.0, E.out);
    // handoff: everything collapses into the 2D device pose
    const hP = P.prog(t, I.handoff, I.end - I.handoff, E.inOut);
    put(hero, mix(q1, flat, hP));
    hero.grp.visible = true;
    hero.set(tex[D.heroKey], tex[D.firstKey], P.prog(t, I.handoff + (I.end - I.handoff) * 0.35, 0.22));
    fan.forEach((f, i) => {
      const side = i - (fan.length - 1) / 2;
      // behind the hero, stepping back to the left, so the text column on the right stays clear
      const k = i + 1;
      // 9:16: behind the hero, alternating left and right, above the text column
      const q = PT ? { x: (i % 2 ? 1 : -1) * (300 + 60 * i), y: 430 + 50 * k, z: -380 - k * 260, rx: -0.08, ry: (i % 2 ? -1 : 1) * (0.45 + k * 0.06), rz: (i % 2 ? -1 : 1) * 0.02 * k, s: 0.74 }
        : { x: -360 - k * 250, y: 40 + k * 70, z: -380 - k * 300, rx: -0.08, ry: 0.5 + k * 0.08, rz: 0.02 * k, s: 0.95 };
      const from = { ...q, y: q.y - 900, rx: 0.7 };
      const out = { ...q, x: q.x - 700, y: q.y - 300, z: q.z - 900 };
      put(f, mix(mix(from, q, fanP), out, hP));
      f.grp.visible = fanP > 0.001 && hP < 0.999;
      f.set(tex[D.showcase[i]], null, 0);
    });
    floor.visible = hP < 0.95;
    if (PT) floor.position.set(0, -110 + 40 * hP, 0); else floor.position.set(-420, -560 + 40 * hP, 0);
    floor.material.opacity = (1 - hP) * Math.min(1, inP * 2);
  } else if (O && t >= O.start) {
    any = true;
    // fly-out: from the 2D device pose back into a hero pose for the recap
    const oP = P.prog(t, O.start, O.handback, E.inOut);
    const recap = PT ? { x: 0, y: 400, z: 60, rx: -0.08, ry: 0.42, rz: 0.03, s: 0.7 } : { x: -360, y: 0, z: 80, rx: -0.1, ry: 0.5, rz: 0.03, s: 0.9 };
    const q = mix(flat, recap, oP);
    q.ry += 0.12 * P.prog(t, O.start + O.handback, O.end - O.start - O.handback, E.inOut);
    put(hero, q); hero.grp.visible = true;
    hero.set(tex[D.lastKey], tex[D.heroKey], P.prog(t, O.start + O.handback * 0.45, 0.22));
    floor.visible = true; if (PT) floor.position.set(0, -100, 0); else floor.position.set(-360, -560, 0); floor.material.opacity = oP;
  }
  canvas.style.visibility = any ? "visible" : "hidden";
  if (any) renderer.render(scene, camera);
}

window.R2D3 = { ready, apply };
