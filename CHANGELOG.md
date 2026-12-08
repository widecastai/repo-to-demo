# Changelog

Newest first. The version is in `VERSION`; `node scripts/doctor.mjs` prints it.

## 0.4.0 (2026-12-07)
- Phase 1 starts with a short brief interview (at most 6 questions, each with an inferred default; one follow-up round of at most 3 for real gaps), saved to `brief.json` and used by the intro, outro, voice and formats.
- Local voice: `setup-tts.mjs` installs VoxCPM2 into `~/.cache/repo-to-demo/tts` and starts `tts_server.py` on first narration. Synthetic voices only (designed once per language, then kept as the anchor), no clips of real people.
- `doctor.mjs` reports the voice.

## 0.3.0 (2026-12-07)
- Studio film: storyboard `intro` (hook headline, 3 values, 3D hero phone, fan of screens) and `outro` (device flies out, recap, call to action). three.js layer `engine/stage3d.js`; invisible handoff to the 2D device.
- Sound: synthesized tap ticks and whooshes, optional music bed ducked under the voice.
- `narrate.mjs`: `http` TTS provider (`REPO_TO_DEMO_TTS_URL`, cloned voices, any language), `--speed` applied after synthesis, `--lang`, `--seed`, storyboard `voice` and `lang`.
- Light backdrop with drifting brand blobs and a floor glow; WebGL via SwiftShader in headless Chrome.

## 0.2.0 (2026-12-07)
- Phases 4 to 7 written: storyboard, narration, render, QC.
- Renderer: `build_film.mjs` + `render.mjs` on `engine/pum.js` (Chrome + ffmpeg only). HyperFrames optional.
- Emphasis rules: zoom on every input (2x) and tap (1.7x), callouts with arrows, click rings and flash, typing letter by letter.
- `narrate.mjs`: draft voices (macOS `say`, espeak-ng) or `silent` timing.
- `snapshot_scene.mjs`: media queries baked at snapshot time (phone layouts stay phone layouts in the renderer).
- `doctor.mjs`, install steps, bug report template.

## 0.1.0 (2026-12-07)
- Skeleton, phases 1 to 3, stack detection, scene snapshot and offline check.
