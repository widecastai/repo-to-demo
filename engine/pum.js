/* pum.js: the product-ui-motion engine. Every value is a pure function of time t (seconds).
   No timers, no Date, no Math.random, no CSS transitions, no state carried between frames.
   Sources (MIT): easing/spring/press/prog/rect helpers from kaventro/motion-designer templates/shared/core.js;
   stepR, Track, vis, edge-split stretch, log-zoom camera, cursor lean/press/ripple/trail and the odometer digit
   formula from AbubakrChan/product-launch-motion references/technique.md. See UPSTREAM.md.

   Page contract (what scripts/render.py and scripts/check.mjs drive):
     window.__seek(t)   async, draws the frame at t          window.seek(t)  same function
     window.__duration  seconds                              window.__ready  a promise (fonts, layout)
     window.FILM_INFO   { W, H, FPS, frames }                 URL params: w, h, fps, duration, theme, copy, render
*/
(function () {
  "use strict";
  const P = new URLSearchParams(location.search);
  const num = (k, d) => (P.has(k) && isFinite(+P.get(k)) ? +P.get(k) : d);
  // ?k= JSON wins; else the page's own default (window.PUM_DEFAULTS[k], e.g. the storyboard's theme)
  const json = (k) => { try { return P.has(k) ? JSON.parse(P.get(k)) : (window.PUM_DEFAULTS && window.PUM_DEFAULTS[k]) || {}; } catch (e) { console.error(`bad ?${k}= JSON: ${e.message}`); return {}; } };

  // ---------- maths ----------
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, p) => a + (b - a) * p;
  function cubicBezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const sx = (t) => ((ax * t + bx) * t + cx) * t, sy = (t) => ((ay * t + by) * t + cy) * t;
    const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (x) => {
      if (x <= 0) return 0;          // exact ends: a bisection ease returns ~1e-9 at 0 and fires `> 0` guards early
      if (x >= 1) return 1;
      let t = x;
      for (let i = 0; i < 8; i++) { const e = sx(t) - x, d = dx(t); if (Math.abs(e) < 1e-7 || Math.abs(d) < 1e-7) break; t -= e / d; }
      let lo = 0, hi = 1;
      for (let i = 0; i < 24 && Math.abs(sx(t) - x) > 1e-6; i++) { if (sx(t) < x) lo = t; else hi = t; t = (lo + hi) / 2; }
      return sy(t);
    };
  }
  // E.out arrivals, E.in exits, E.smooth camera glides, E.inOut shape morphs, E.snappy UI state changes.
  const E = {
    linear: (x) => x,
    inOut: cubicBezier(0.65, 0, 0.35, 1), smooth: cubicBezier(0.45, 0, 0.2, 1),
    out: cubicBezier(0.16, 1, 0.3, 1), in: cubicBezier(0.55, 0, 0.85, 0.35), snappy: cubicBezier(0.2, 0.9, 0.3, 1),
    outQ: (x) => 1 - (1 - clamp(x)) * (1 - clamp(x)),
  };
  const prog = (t, t0, dur, ease = E.inOut) => ease(clamp((t - t0) / dur));

  // Closed-form damped step response 0 -> 1. w = angular frequency (rad/s), z = damping ratio.
  // z 0.72-0.9: a tiny overshoot (UI); z 1.0: camera and text (no overshoot).
  function stepR(tau, { w = 14, z = 0.9 } = {}) {
    if (tau <= 0) return 0;
    if (z >= 1) { const x = w * tau; return 1 - Math.exp(-x) * (1 + x); }
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * tau) * (Math.cos(wd * tau) + ((z * w) / wd) * Math.sin(wd * tau));
  }
  // motion-designer spring: response in seconds (period), damping ratio.
  function spring(t, t0, response = 0.32, damping = 0.86) { return stepR(t - t0, { w: (2 * Math.PI) / response, z: damping }); }

  // A value that changes target many times = the sum of one spring (or eased tween) per change: pure in t.
  // A target that must ARRIVE at time T is issued ~0.3 s early (depends on w).
  class Track {
    constructor(v0) { this.v0 = v0; this.cur = v0; this.ev = []; }
    to(t, v, sp = { w: 14, z: 0.9 }) { if (v !== this.cur) { this.ev.push([t, v - this.cur, sp]); this.cur = v; } return this; }
    at(t) {
      let v = this.v0;
      for (const [ti, d, sp] of this.ev) v += d * (sp.d ? prog(t, ti, sp.d, sp.e || E.inOut) : stepR(t - ti, sp));
      return v;
    }
    vel(t, h = 1 / 240) { return (this.at(t + h) - this.at(t - h)) / (2 * h); }
  }

  // Content swap with blur: enter on a spring, exit short and early. Returns opacity o, blur b (px), dy (px).
  function vis(t, tin, tout = null, dOut = 0.12) {
    const e = stepR(t - tin, { w: 26, z: 1 }), x = tout == null ? 0 : clamp((t - tout) / dOut), xo = x * x;
    return { o: e * (1 - xo), b: (1 - e) * 10 + xo * 10, dy: (1 - e) * 16 - xo * 10, e };
  }
  function applyVis(el, v, extra = "") {
    el.style.opacity = v.o.toFixed(3);
    el.style.filter = v.b > 0.05 ? `blur(${v.b.toFixed(2)}px)` : "none";
    el.style.transform = `translateY(${v.dy.toFixed(2)}px) ${extra}`;
    el.style.visibility = v.o < 0.002 ? "hidden" : "inherit";
  }

  // A tap on a control: dips to `depth`, springs back (motion-designer).
  function press(t, t0, depth = 0.94) {
    if (t < t0) return 1;
    return 1 - (1 - depth) * (prog(t, t0, 0.07, E.out) - spring(t, t0 + 0.1, 0.3, 0.7));
  }
  const pulse = (t, t0, dur = 0.35) => (t < t0 || t > t0 + dur ? 0 : Math.sin((Math.PI * (t - t0)) / dur));

  const mixRect = (a, b, p) => ({ x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p), w: lerp(a.w, b.w, p), h: lerp(a.h, b.h, p), r: lerp(a.r, b.r, p) });
  function rectCss(el, r) {
    el.style.left = r.x.toFixed(2) + "px"; el.style.top = r.y.toFixed(2) + "px";
    el.style.width = Math.max(0, r.w).toFixed(2) + "px"; el.style.height = Math.max(0, r.h).toFixed(2) + "px";
    el.style.borderRadius = Math.max(0, r.r).toFixed(2) + "px";
  }
  // A rect whose x, y, w, h, r each ride a Track: one shape morphing through states.
  class RectTrack {
    constructor(r) { this.k = ["x", "y", "w", "h", "r"]; this.t = {}; for (const k of this.k) this.t[k] = new Track(r[k]); }
    to(t, r, sp) { for (const k of this.k) this.t[k].to(t, r[k], sp); return this; }
    at(t) { const o = {}; for (const k of this.k) o[k] = this.t[k].at(t); return o; }
  }

  // ---------- colour ----------
  function hex(c) { c = String(c).replace("#", ""); if (c.length === 3) c = c.split("").map((x) => x + x).join(""); const n = parseInt(c.slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  const toHex = (a) => "#" + a.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");
  const mixHex = (a, b, p) => { const A = hex(a), B = hex(b); return toHex(A.map((v, i) => lerp(v, B[i], p))); };
  const rgba = (c, a) => { const [r, g, b] = hex(c); return `rgba(${r},${g},${b},${a})`; };
  const luma = (c) => { const [r, g, b] = hex(c).map((v) => v / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  // WCAG contrast, and a text shade of `c` pushed toward `ink` until it reads on `ground` (the palette stays the
  // video's; only the shade used for text is adjusted)
  const relLum = (c) => { const [r, g, b] = hex(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrastOf = (a, b) => { const [x, y] = [relLum(a), relLum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const readable = (c, ground, ink, min = TEXT_CONTRAST) => { for (let k = 0; k <= 1.0001; k += 0.05) { const m = mixHex(c, ink, k); if (contrastOf(m, ground) >= min) return m; } return ink; };

  // ---------- theme (style.json palette/fonts, passed as ?theme=) ----------
  const DEFAULT = { bg: "#F3F1EC", fg: "#15171A", primary: "#2F6BFF", accent: "#FF7A45", muted: "#8A8F98" };
  const TEXT_CONTRAST = 4.5;   // WCAG AA for small text: every text shade the engine derives reaches it on the card
  const SANS = '-apple-system, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const THEME = json("theme");
  const COPY = json("copy");
  function themeVars() {
    const p = Object.assign({}, DEFAULT, THEME.palette || {});
    const dark = luma(p.bg) < 0.45;
    const card = dark ? mixHex(p.bg, p.fg, 0.09) : mixHex(p.bg, "#ffffff", 0.75);
    return {
      dark, palette: p,
      vars: {
        "--bg": p.bg, "--ink": p.fg, "--ink2": readable(mixHex(p.fg, p.bg, 0.32), card, p.fg), "--ink3": readable(p.muted || mixHex(p.fg, p.bg, 0.5), card, p.fg),
        "--primaryInk": readable(p.primary, card, p.fg), "--accentInk": readable(p.accent || p.primary, card, p.fg),
        "--hair": rgba(p.fg, 0.09), "--card": card, "--appBg": dark ? mixHex(p.bg, p.fg, 0.04) : mixHex(p.bg, "#ffffff", 0.45),
        "--primary": p.primary, "--accent": p.accent || p.primary, "--primarySoft": mixHex(p.primary, card, 0.86),
        "--onPrimary": luma(p.primary) > 0.6 ? "#111111" : "#ffffff", "--shadow": dark ? "rgba(0,0,0,.45)" : rgba(p.fg, 0.14),
        "--display": "PUMDisplay, " + SANS, "--body": "PUMBody, PUMDisplay, " + SANS,
      },
    };
  }
  async function loadFonts() {
    const f = THEME.fonts || {};
    const one = async (family, src) => {
      if (!src) return;
      if (!/[\/.]/.test(src)) { // a family name, not a file: put it first in the stack
        document.documentElement.style.setProperty(family === "PUMDisplay" ? "--display" : "--body", `"${src}", ${SANS}`);
        return;
      }
      try { document.fonts.add(await new FontFace(family, `url("${src}")`).load()); } catch (e) { console.error(`font ${src}: ${e.message}`); }
    };
    await one("PUMDisplay", f.display);
    await one("PUMBody", f.body);
    await document.fonts.ready;
  }

  // ---------- camera: log-zoom, springs, a slow drift so a held frame never freezes ----------
  // World point (cx, cy) lands at the stage centre at zoom z. Zoom is interpolated in log space
  // (zooming linearly in z feels wrong).
  class Camera {
    constructor(cx, cy, z) { this.cx = new Track(cx); this.cy = new Track(cy); this.lz = new Track(Math.log(z)); }
    to(t, cx, cy, z, sp = { w: 7.5, z: 1 }) { this.cx.to(t, cx, sp); this.cy.to(t, cy, sp); this.lz.to(t, Math.log(z), sp); return this; }
    at(t, drift = 0.004) { return { cx: this.cx.at(t), cy: this.cy.at(t), z: Math.exp(this.lz.at(t)) * (1 + drift * t) }; }
  }
  const camCss = (c, W, H) => `translate(${(W / 2).toFixed(2)}px,${(H / 2).toFixed(2)}px) scale(${c.z.toFixed(5)}) translate(${(-c.cx).toFixed(3)}px,${(-c.cy).toFixed(3)}px)`;
  // The camera point that puts world point (wx, wy) at stage point (sx, sy) at zoom z.
  const aim = (wx, wy, sx, sy, z, W, H) => ({ cx: wx - (sx - W / 2) / z, cy: wy - (sy - H / 2) / z, z });

  // ---------- pointer: finger or cursor, world space (inside the camera rig, so clicks stay on target) ----------
  // Lean = clamp(-vx*0.0045, +-14 deg); press scale 1 - 0.16*exp(-((t-tc)/0.045)^2); ripple ring 0.4 s;
  // trail = the pointer's own position at t - k*9 ms (k <= 22), alpha ~ (speed - 500)/2500.
  class Pointer {
    constructor(x, y) { this.x = new Track(x); this.y = new Track(y); this.taps = []; this.holds = []; this.on = [-1e9, 1e9]; }
    move(t, x, y, sp = { w: 9, z: 1 }) { this.x.to(t, x, sp); this.y.to(t, y, sp); return this; }
    tap(t) { this.taps.push(t); return this; }
    hold(t0, t1) { this.holds.push([t0, t1]); return this; }
    pos(t) { return { x: this.x.at(t), y: this.y.at(t) }; }
    state(t) {
      const p = this.pos(t), vx = this.x.vel(t), vy = this.y.vel(t), speed = Math.hypot(vx, vy);
      let s = 1;
      for (const tc of this.taps) s *= 1 - 0.16 * Math.exp(-(((t - tc) / 0.045) ** 2));
      for (const [a, b] of this.holds) s *= 1 - 0.14 * prog(t, a, 0.06, E.out) * (1 - prog(t, b, 0.12, E.out));
      const rip = [];
      for (const tc of [...this.taps, ...this.holds.map((h) => h[1])]) if (t >= tc && t < tc + 0.4) rip.push((t - tc) / 0.4);
      return { ...p, vx, vy, speed, s, lean: clamp(-vx * 0.0045, -14, 14), rip, visible: t >= this.on[0] && t < this.on[1] };
    }
    trail(t, k = 22, step = 0.009) { const pts = []; for (let i = 0; i <= k; i++) pts.push(this.pos(Math.max(this.on[0], t - i * step))); return pts; }
  }

  // ---------- odometer: per-digit strips, a digit only moves while the one below carries ----------
  // digit p of a continuous value v: floor(v/10^p) % 10 + max(0, (v % 10^p) - (10^p - 1))
  function odometer(host, slots, { css = "", lh = 1.18 } = {}) {
    // slots: a pattern like "$#,###" where # is a digit slot; other characters stay static
    host.innerHTML = "";
    host.style.display = "inline-flex";
    host.style.whiteSpace = "nowrap";
    const digits = [];
    for (const ch of slots) {
      const s = document.createElement("span");
      s.style.cssText = `position:relative;display:inline-block;overflow:hidden;height:${lh}em;line-height:${lh}em;${css}`;
      if (ch === "#") {
        s.style.clipPath = "inset(0 -80px)";
        const strip = document.createElement("span");
        strip.style.cssText = "position:absolute;left:0;top:0;display:block;font-variant-numeric:tabular-nums";
        strip.innerHTML = "01234567890".split("").map((d) => `<span style="display:block;height:${lh}em">${d}</span>`).join("");
        const sizer = document.createElement("span"); sizer.textContent = "0"; sizer.style.cssText = "visibility:hidden;font-variant-numeric:tabular-nums";
        s.appendChild(sizer); s.appendChild(strip);
        digits.push({ slot: s, strip });
      } else s.textContent = ch;
      host.appendChild(s);
    }
    digits.reverse(); // index 0 = ones
    return {
      set(v) {
        v = Math.max(0, v);
        digits.forEach((d, p) => {
          const q = Math.pow(10, p);
          const val = (Math.floor(v / q) % 10) + Math.max(0, (v % q) - (q - 1));
          d.strip.style.transform = `translateY(${(-val * 100 / 11).toFixed(4)}%)`;
          // leading slots fade and scale in as log10(v) crosses p
          const lead = p === 0 ? 1 : clamp(Math.log10(Math.max(v, 1e-6)) - p + 1);
          d.slot.style.opacity = lead.toFixed(3);
          d.slot.style.maxWidth = lead < 1 ? (lead * 0.7).toFixed(3) + "em" : "";
        });
      },
    };
  }

  // ---------- stage: any size, layout re-composed per aspect ----------
  // Design frame: landscape 1080 px tall (1920x1080 at 16:9), else 1080 px wide (1080x1920 at 9:16, 1080x1350 at 4:5).
  function designSize(vw, vh) {
    const a = vw / vh;
    return a >= 1.2 ? { W: Math.round(1080 * a), H: 1080, kind: "landscape" } : { W: 1080, H: Math.round(1080 / a), kind: a > 0.9 ? "square" : "portrait" };
  }

  // film({ duration, build(stage, layout, theme), apply(t, layout) }): installs the seek contract.
  function film({ duration = 10, build, apply }) {
    const D = num("duration", duration), FPS = num("fps", 30);
    const W0 = num("w", 1920), H0 = num("h", 1080);
    window.__duration = D;
    window.FILM_INFO = { W: W0, H: H0, FPS, frames: Math.round(D * FPS), duration: D };
    let stage = null;
    const theme = themeVars();
    for (const [k, v] of Object.entries(theme.vars)) document.documentElement.style.setProperty(k, v);
    let built = null;
    const layoutFor = () => {
      const vw = window.innerWidth || W0, vh = window.innerHeight || H0;
      const key = vw + "x" + vh;
      if (built && built.key === key) return built.layout;
      const L = designSize(vw, vh);
      L.scale = vw / L.W; L.key = key; L.vw = vw; L.vh = vh;
      Object.assign(stage.style, { width: L.W + "px", height: L.H + "px", transform: `scale(${L.scale.toFixed(6)})`, transformOrigin: "0 0" });
      build(stage, L, theme);
      built = { key, layout: L };
      return L;
    };
    const ready = (async () => {
      if (document.readyState === "loading") await new Promise((r) => document.addEventListener("DOMContentLoaded", r, { once: true }));
      stage = document.getElementById("stage");
      if (!stage) throw new Error("the page needs a <div id=\"stage\">");
      await loadFonts();
      layoutFor();
    })();
    window.__ready = ready;
    window.seek = window.__seek = async (t) => {
      await ready;
      const L = layoutFor();
      apply(Math.min(Math.max(0, +t || 0), D), L);
      return true;
    };
    return { D, FPS };
  }

  window.PUM = { clamp, lerp, cubicBezier, E, prog, stepR, spring, Track, RectTrack, vis, applyVis, press, pulse, mixRect, rectCss,
    hex, toHex, mixHex, rgba, luma, contrastOf, readable, Camera, camCss, aim, Pointer, odometer, film, designSize, THEME, COPY, params: P };
})();
