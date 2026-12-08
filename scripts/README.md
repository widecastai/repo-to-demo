# Scripts

Run, never loaded into context.

| Script | Phase | What it does |
|---|---|---|
| `detect_stack.py <repo>... --out stack.json` | 2 | Frameworks, frontend apps with install/build commands, route folders, i18n files, existing fixtures and test harnesses |
| `snapshot_scene.mjs` (library) | 3 | Freeze a settled Playwright page into an offline scene: static HTML, inlined CSS, local assets, form values, targets, still |
| `scene_check.mjs <scene-dir>...` | 3, 7 | Open a scene offline; fail on external requests, console errors, empty page, missing targets, or PSNR < 22 dB vs its still |
| `scene_hash.py` | 3 | Cache key from source, style and fixture files |
| `narrate.mjs <topic-dir>` | 5 | Draft voice per step (say / espeak-ng / silent) + timing.json |
| `build_film.mjs <topic-dir>` | 6 | Storyboard + timing + scenes -> render/film.html, plan.json, audio.wav |
| `render.mjs <topic-dir> [--stills t,...]` | 6 | Seek every frame over CDP, pipe to ffmpeg, mux audio -> out/<slug>.mp4 |
| `cdp.mjs` | 6 | Zero-dependency Chrome DevTools client (open, seek, screenshot) |
| `doctor.mjs` | setup | Version + checks for Node, Playwright, Chromium, ffmpeg, Python, draft voice |
| `qc/qc_slideshow.py <video>` | 7 | Anti-slideshow gate: motion share, longest hold, held share |

Planned: studio TTS provider with timestamps (phase 5), one-command QC runner (phase 7), faster parallel render.

Setup: `npm install` (Playwright; browsers via `npx playwright install chromium` if none is cached), Python 3.9+, ffmpeg.
