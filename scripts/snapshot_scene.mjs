// snapshot_scene.mjs: freeze a settled Playwright page into a static scene folder the renderer can load offline.
//
//   import { snapshotScene } from "./snapshot_scene.mjs";
//   await snapshotScene(page, outDir, { targets: { send: "#lg-send" }, meta: { tier: "A", sources: [...] } });
//
// Writes outDir/index.html (DOM as rendered, scripts removed, CSS inlined, fonts/images copied to assets/, form
// values kept), outDir/still.png and outDir/scene.json ({viewport, targets: {name: {selector, box}}, ...meta}).
// The page keeps answering requests through whatever routes the caller set up, so assets are fetched from inside it.
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const FREEZE_CSS = "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}";

export async function settle(page, { timeout = 15000 } = {}) {
  await page.waitForLoadState("networkidle", { timeout }).catch(() => {});
  await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 5000 }).catch(() => {});
  await page.addStyleTag({ content: FREEZE_CSS });
  await page.waitForTimeout(150);
}

export async function snapshotScene(page, outDir, { targets = {}, meta = {}, settleFirst = true } = {}) {
  if (settleFirst) await settle(page);
  mkdirSync(join(outDir, "assets"), { recursive: true });

  // 1. Collect CSS text and every url() / <img> the page uses, inside the page (same origin as the app).
  const grab = await page.evaluate(async () => {
    const abs = (u, base) => { try { return new URL(u, base).href; } catch { return null; } };
    const cssParts = [];
    const urls = new Set();
    // Bake media and supports queries to the state they have now (phone width, pointer: coarse, hover: none,
    // prefers-color-scheme...), so the scene looks the same inside a desktop renderer's iframe.
    const bake = (rules) => Array.from(rules).map((r) => {
      if (r instanceof CSSMediaRule) return window.matchMedia(r.media.mediaText).matches ? bake(r.cssRules) : "";
      if (typeof CSSSupportsRule !== "undefined" && r instanceof CSSSupportsRule) return CSS.supports(r.conditionText) ? bake(r.cssRules) : "";
      // @layer, @container, nested style rules: keep the wrapper, bake what is inside
      if (r.cssRules && r.cssRules.length) {
        if (r instanceof CSSStyleRule) return `${r.selectorText}{${r.style.cssText}${bake(r.cssRules)}}`;
        return `${r.cssText.slice(0, r.cssText.indexOf("{"))}{${bake(r.cssRules)}}`;
      }
      return r.cssText;
    }).join("\n");
    const ruleText = (sheet) => {
      try { return bake(sheet.cssRules); } catch { return null; }
    };
    const sheets = [...document.styleSheets, ...(document.adoptedStyleSheets || [])];
    for (const s of sheets) {
      let text = ruleText(s);
      if (text == null && s.href) { try { text = await (await fetch(s.href)).text(); } catch { text = ""; } }
      const base = s.href || location.href;
      text = (text || "").replace(/url\((['"]?)([^'")]+)\1\)/g, (m, q, u) => {
        if (u.startsWith("data:") || u.startsWith("#")) return m;
        const a = abs(u, base); if (!a) return m; urls.add(a); return `url("${a}")`;
      });
      cssParts.push(text);
    }
    for (const img of document.querySelectorAll("img[src], image[href], source[srcset], img[srcset]")) {
      const src = img.getAttribute("src") || img.getAttribute("href");
      if (src && !src.startsWith("data:")) urls.add(abs(src, location.href));
    }
    // inline style="background:url(...)"
    for (const el of document.querySelectorAll("[style*='url(']")) {
      el.getAttribute("style").replace(/url\((['"]?)([^'")]+)\1\)/g, (m, q, u) => { if (!u.startsWith("data:")) urls.add(abs(u, location.href)); return m; });
    }
    // fetch every asset now, as base64, while the app's routes still answer
    const assets = {};
    for (const u of urls) {
      if (!u) continue;
      try {
        const r = await fetch(u);
        if (!r.ok) continue;
        const b = new Uint8Array(await r.arrayBuffer());
        let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
        assets[u] = { type: r.headers.get("content-type") || "", b64: btoa(s) };
      } catch {}
    }
    return { css: cssParts.join("\n"), assets, base: location.href };
  });

  // 2. Write assets with content-hash names and build the URL map.
  const map = {};
  for (const [url, a] of Object.entries(grab.assets)) {
    const buf = Buffer.from(a.b64, "base64");
    const ext = (url.split("?")[0].match(/\.(woff2?|ttf|otf|png|jpe?g|gif|svg|webp|avif|ico)$/i) || [, guessExt(a.type)])[1];
    const name = createHash("sha1").update(buf).digest("hex").slice(0, 16) + "." + ext;
    writeFileSync(join(outDir, "assets", name), buf);
    map[url] = "assets/" + name;
  }
  let css = grab.css;
  for (const [u, local] of Object.entries(map)) css = css.split(`url("${u}")`).join(`url("${local}")`);
  css = css.replace(/url\("https?:[^"]*"\)/g, "none");   // a remote asset that could not be copied

  // 3. Serialize the DOM: form values into attributes, canvases into images, scripts and stylesheet links out.
  const html = await page.evaluate(({ map, css, FREEZE_CSS }) => {
    const abs = (u) => { try { return new URL(u, location.href).href; } catch { return u; } };
    for (const el of document.querySelectorAll("input, textarea, select")) {
      if (el.tagName === "TEXTAREA") el.textContent = el.value;
      else if (el.tagName === "SELECT") for (const o of el.options) o.toggleAttribute("selected", o.selected);
      else if (el.type === "checkbox" || el.type === "radio") el.toggleAttribute("checked", el.checked);
      else el.setAttribute("value", el.value);
    }
    const doc = document.documentElement.cloneNode(true);
    // canvases: copy pixels from the live page (the clone loses them)
    const live = document.querySelectorAll("canvas"), cloned = doc.querySelectorAll("canvas");
    live.forEach((c, i) => { try { const img = document.createElement("img"); img.src = c.toDataURL(); img.width = c.width; img.height = c.height;
      img.style.cssText = getComputedStyle(c).cssText; cloned[i].replaceWith(img); } catch {} });
    doc.querySelectorAll("script, noscript, link[rel=stylesheet], link[rel=modulepreload], link[rel=preload], link[rel=prefetch], style, iframe[src^='http']").forEach((n) => n.remove());
    // anything not copied (a blocked host, a lazy image) becomes a transparent pixel, so the scene never reaches out
    const PIXEL = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
    doc.querySelectorAll("[src]").forEach((n) => { const a = abs(n.getAttribute("src")); n.setAttribute("src", map[a] || (a.startsWith("data:") ? a : PIXEL)); });
    doc.querySelectorAll("[poster]").forEach((n) => { const a = abs(n.getAttribute("poster")); n.setAttribute("poster", map[a] || PIXEL); });
    doc.querySelectorAll("video, audio").forEach((n) => { n.removeAttribute("autoplay"); n.querySelectorAll("source").forEach((s) => s.remove()); });
    doc.querySelectorAll("[href]").forEach((n) => { if (n.tagName === "A") n.setAttribute("href", "#"); else { const a = abs(n.getAttribute("href")); if (map[a]) n.setAttribute("href", map[a]); } });
    doc.querySelectorAll("[srcset]").forEach((n) => n.removeAttribute("srcset"));
    doc.querySelectorAll("[style*='url(']").forEach((n) => n.setAttribute("style", n.getAttribute("style").replace(/url\((['"]?)([^'")]+)\1\)/g, (m, q, u) => (map[abs(u)] ? `url("${map[abs(u)]}")` : m))));
    const head = doc.querySelector("head");
    const st = document.createElement("style"); st.setAttribute("data-r2d", "app-css"); st.textContent = css; head.appendChild(st);
    const fz = document.createElement("style"); fz.setAttribute("data-r2d", "freeze"); fz.textContent = FREEZE_CSS; head.appendChild(fz);
    const meta = document.createElement("meta"); meta.setAttribute("name", "repo-to-demo"); meta.setAttribute("content", "static scene"); head.prepend(meta);
    return "<!DOCTYPE html>\n" + doc.outerHTML;
  }, { map, css, FREEZE_CSS });
  writeFileSync(join(outDir, "index.html"), html);

  // 4. Targets: stable selectors and their boxes in CSS pixels.
  const tgt = {};
  for (const [name, selector] of Object.entries(targets)) {
    const box = await page.locator(selector).first().boundingBox().catch(() => null);
    tgt[name] = { selector, box };
  }
  await page.screenshot({ path: join(outDir, "still.png") });
  const viewport = page.viewportSize();
  const scene = { ...meta, viewport, scale: meta.scale || 2, url: grab.base, assets: Object.keys(map).length, targets: tgt,
    missing_targets: Object.entries(tgt).filter(([, v]) => !v.box).map(([k]) => k) };
  writeFileSync(join(outDir, "scene.json"), JSON.stringify(scene, null, 1));
  return scene;
}

function guessExt(type) {
  return ({ "font/woff2": "woff2", "font/woff": "woff", "image/png": "png", "image/jpeg": "jpg", "image/svg+xml": "svg",
    "image/webp": "webp", "image/gif": "gif" })[(type || "").split(";")[0]] || "bin";
}
