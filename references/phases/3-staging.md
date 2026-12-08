# Phase 3: Staging

**Input:** `map.json`, `persona.json`, `stack.json`. **Output:** `<slug>/scenes.json`, fixtures in `<slug>/fixtures/`, rendered scenes in `.repo-to-demo/cache/scenes/`.
**Runs in:** `scene-builder` subagents (one per app or per group of screens) and `third-party-researcher` for tier D. Read only the tier files you will use.

## 1. Cache first

A scene key is `<app>/<screen-id>@<state-id>`. Its cache entry is valid when the hash of its `source` + `styles` files (from `map.json`) is unchanged and the fixture is the same. Compute with `scripts/scene_hash.py`. Valid entries are reused as they are; list them as `"cached": true`.

## 2. Pick a tier per screen

Decide per **app** first (one build attempt per frontend app), then per screen:

```
third-party screen?                      -> D   (read tiers/d-third-party.md)
app frontend builds and runs (tier A)?   -> A   (read tiers/a-real-ui-mocked-api.md)
templates/components render alone?       -> B   (read tiers/b-templates.md)
otherwise                                -> C   (read tiers/c-html-rebuild.md)
```

- Try A once per app with a hard budget: 2 build attempts, 10 minutes. Record the exact failure if it falls back.
- A screen in an A app can still drop to B or C on its own (for example a page that needs a native SDK). Record why.
- Never pick C to save time when A works: A is what keeps videos in sync with releases.

## 3. Fixtures

Build fixtures from `map.json` response shapes and `persona.json`:
- One file per API call: `fixtures/<METHOD>_<path-slug>@<state>.json`.
- Values are plausible for the persona's industry and city, short enough to read on screen, and consistent across screens (the invoice number on the list is the same on the detail page).
- Dates relative to a frozen "now" (`2026-03-10T09:30:00` local by default, override in `topic.json`), so renders are deterministic.
- Never copy rows from a real database, logs or analytics. Never put real emails, phone numbers or names.
- Long jobs: one fixture per status value (`queued`, `running`, `done`) so phase 4 can show progress, then skip.

## 4. The stage script

Staging is code, not clicks: the `scene-builder` writes one script per product, `.repo-to-demo/stage.mjs`, that opens
each state and calls `scripts/snapshot_scene.mjs`. Rerunning it rebuilds every scene, which is what keeps videos in
step with releases. When the repo has a test harness (phase 2), the script imports the harness's own mount function
and only adds what the video needs; it never edits the developer's repo.

Proven patterns:
- **Typed and clicked states**: reach them with `page.fill` / `page.click` after mounting, then snapshot.
- **A long job's waiting state**: hold the status request with a route that waits on a promise, snapshot the waiting
  screen, then release it and wait for the finished screen. No real waiting, no timers.
- **Static marketing pages**: serve the repo file with every external host answered empty; remote images become a
  transparent pixel in the snapshot.

## 5. Build scenes

Each scene is a folder the renderer can load as a static page:

```
cache/scenes/<app>/<screen>@<state>/
  index.html        the screen, fully rendered, fonts and CSS local
  scene.json        { tier, sources, fixture, viewport, targets }
  still.png         1920x1080 screenshot for QC and the written guide
```

- **Viewport:** 1440x900 CSS pixels at deviceScaleFactor 2 for desktop topics; 390x844 for `aspect: 9:16` topics that show a phone layout.
- **Mobile-first apps** look empty at 1440 wide (narrow column, big margins). Snapshot them at their main breakpoint
  (for example 430x932) and let the renderer place them in a phone or browser frame on the 16:9 canvas, or plan zooms
  in phase 4. Decide from the app's CSS breakpoints and its own test projects (which devices its e2e tests use).
- **Targets:** for every `actions[]` entry in `map.json` on this screen, store a stable CSS selector and its bounding box in `scene.json.targets`. Prefer `data-testid`, `aria-label`, role + name, then visible text. The storyboard binds to these names, never to raw coordinates.
- **Freeze:** no running timers, spinners or random content in the saved HTML (see tier A for how).
- Each scene must open from disk over a local static server with no network access. Check with `node scripts/scene_check.mjs <scene-dir>`: fails on external requests, missing fonts, console errors, or a blank page.

## 6. Write scenes.json

```json
{
  "topic": "sign-up-first-invoice",
  "scenes": [
    { "key": "web/signup@filled", "tier": "A", "cached": false,
      "path": ".repo-to-demo/cache/scenes/web/signup@filled",
      "targets": ["email", "password", "continue"],
      "fallback_reason": null }
  ],
  "tiers": { "A": 7, "B": 0, "C": 1, "D": 2 },
  "notes": ["web: A build ok in 1 attempt (vite)"]
}
```

## Done when

Every screen + state in `map.json` has a scene that passes `scene_check.mjs`, and `scenes.json.tiers` is filled. If A + B are under 40% of the app's own screens, say so in the final report: below that bar, make tier C the default and strengthen the source audit.
