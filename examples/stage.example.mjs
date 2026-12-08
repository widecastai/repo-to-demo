// Example stage script (phase 3). The scene-builder writes one like this per product at .repo-to-demo/stage.mjs.
// Run: node .repo-to-demo/stage.mjs   (SKILL = the folder of repo-to-demo, e.g. ~/.claude/skills/repo-to-demo)
import { homedir } from "node:os";
import { join } from "node:path";
const SKILL = process.env.REPO_TO_DEMO || join(homedir(), ".claude/skills/repo-to-demo");
const { chromium } = await import(join(SKILL, "node_modules/playwright/index.mjs"));
const { snapshotScene } = await import(join(SKILL, "scripts/snapshot_scene.mjs"));

const OUT = new URL("./cache/scenes/", import.meta.url).pathname;
const APP = "http://app.test";                      // any origin: every request is answered below, nothing leaves the machine
const fixtures = {                                   // from map.json response shapes + persona.json
  "GET /api/me": { id: 1, name: "Maya Chen", email: "maya@northwind.example" },
  "GET /api/invoices": [{ id: "INV-1001", client: "Northwind Bakery", total: 1240, status: "draft" }],
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.route("**/*", async (route) => {
  const req = route.request(), url = new URL(req.url());
  const key = `${req.method()} ${url.pathname}`;
  if (fixtures[key]) return route.fulfill({ json: fixtures[key] });
  if (url.origin === APP) return route.fulfill({ path: join("dist", url.pathname === "/" ? "index.html" : url.pathname) }).catch(() => route.fulfill({ path: "dist/index.html" }));
  return route.fulfill({ status: 204, body: "" });   // analytics, CDNs, widgets
});

await page.goto(APP + "/invoices");
await snapshotScene(page, join(OUT, "web/invoices@list"), { targets: { create: "text=New invoice" }, meta: { tier: "A", sources: ["src/pages/Invoices.tsx:12"] } });

await page.click("text=New invoice");
await snapshotScene(page, join(OUT, "web/invoice-new@empty"), { targets: { client: "input[name=client]", save: "button[type=submit]" }, meta: { tier: "A" } });

await browser.close();
