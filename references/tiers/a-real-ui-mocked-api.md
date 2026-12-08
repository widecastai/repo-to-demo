# Tier A: real frontend, mocked API

The app's own frontend code renders the screen; only the network is fake. This is the default tier because the result is the real UI and it updates itself when the code changes.

## 0. Reuse the repo's own test harness

If phase 2 found a harness (`map.json.harness`), use it: it already serves the built app, answers the API, fakes the
session and blocks the network. The stage script imports it, mounts the scenario that matches each state, and
snapshots. Skip steps 1 to 3 below. (Dogfood result: 7 real screens of a React app staged in 39 seconds this way.)

## 1. Run the frontend

From `stack.json`, take the app's dev or build command.

- **Prefer a production build served statically** (`vite build`, `next build && next export`, `ng build`...) then `python3 -m http.server` on the output folder. Builds are deterministic; dev servers inject overlays and hot-reload clients.
- If only a dev server works, use it and hide its overlay (Vite: `server.hmr.overlay=false` via env or a CSS rule `vite-error-overlay{display:none}`).
- Install dependencies with the repo's own lockfile manager (`npm ci`, `pnpm i --frozen-lockfile`, `yarn --immutable`). Never upgrade packages.
- Missing env vars: give placeholder values (`VITE_API_URL=http://mock.local`), never real keys. If the app refuses to boot without a real third-party key (maps, analytics), stub that module's network calls in step 2; do not edit app source.
- **Budget:** 2 attempts, 10 minutes per app. Then fall back to tier B and record the last error.

## 2. Mock the network (no app changes)

Default: intercept every request in the browser with Playwright `page.route()` (Apache-2.0, zero changes to the app):

- Requests matching an `api` entry in `map.json` get the fixture for the current state.
- Static assets of the app pass through.
- Everything else (analytics, chat widgets, fonts from CDNs, error reporting) is answered with an empty 204, or with a local copy for fonts. Log each blocked host in `scene.json.blocked`.
- Unknown API calls get `{}` with status 200 and are logged as `unmapped`; if the screen looks broken, add a fixture and re-render.

Use MSW instead only when the repo already ships MSW handlers (look for `msw` in `package.json` and a `mocks/` folder): reuse them and override with our fixtures.

## 3. Auth

The persona is always signed in. In order of preference:
1. Answer the "current user" API call (for example `GET /me`, `/api/session`) with the persona.
2. Set the cookie or `localStorage` key the app checks (find it in the auth code during phase 2) before navigation with `context.addInitScript`.
3. If the route guard reads something you cannot fake from outside, fall back to tier B for guarded screens.

Never run a real sign-in, never call a real identity provider.

## 4. Make it deterministic

Add an init script before any app code runs:
- Freeze `Date` and `performance.now()` at the topic's frozen "now".
- Seed `Math.random`.
- Disable CSS animations and transitions once the page has settled (`*{animation:none!important;transition:none!important;caret-color:transparent}`) so the snapshot is not caught mid-transition.
- Wait for network idle, fonts (`document.fonts.ready`), and no element with `aria-busy=true` or a known spinner class.

## 5. Reach each state

A state is reached by **fixtures + navigation**, not by clicking through the app: load the route with the fixture set for that state. Click only when a state exists purely in the browser (an open menu, a modal, a filled form); then perform the click or fill with Playwright, and record those steps in `scene.json.setup`.

## 6. Snapshot

Run `scripts/snapshot_scene.mjs` on the settled page. It writes a static `index.html`: computed DOM with scripts removed, all stylesheets inlined, images and fonts copied to `assets/`, form values written into attributes, plus `still.png` and the target boxes. The renderer animates on top of this static page, so the video never depends on the app's JavaScript at render time.

## Gotchas

- Single-page apps with client routing: navigate to the deep URL directly; if the static server returns 404, serve `index.html` for unknown paths (`scripts/spa_server.py`).
- Service workers in the app can cache old bundles: block `serviceWorker.register` in the init script.
- Iframes from the same app (editors, previews) must be snapshotted separately and inlined as `srcdoc`.
