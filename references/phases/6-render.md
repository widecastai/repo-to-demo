# Phase 6: Render

**Input:** `storyboard.json`, `narration/timing.json`, scenes. **Output:** `.repo-to-demo/out/<slug>.mp4`.

```
node scripts/build_film.mjs .repo-to-demo/<slug>                 # film page, timeline, mixed audio
node scripts/render.mjs .repo-to-demo/<slug> --stills 3,10,20     # look at a few frames first
node scripts/render.mjs .repo-to-demo/<slug>                      # 1920x1080, 30 fps, H.264 + AAC
```

## How it works

`build_film.mjs` writes `render/film.html`: a 1920x1080 stage with the device on the left (phone frame with a status
bar, or a browser window) and the step panel on the right (step count, caption, progress bar), plus a title card and
an end card. Each scene is loaded as a same-origin iframe inside the device. Everything that moves is a pure function
of time from `engine/pum.js`: camera zoom (log-space springs), pointer (springs, press, rings), typing, highlights,
callouts, time-skip cards. `render.mjs` serves the workspace, seeks every frame over CDP and pipes the screenshots to
ffmpeg. Same input, same video, every time.

Timeline: title 3 s; each step lasts max(its narration + 0.7 s, a minimum per action); the voice starts 0.25 s after
the cut; a tap lands at about 60% of its line; end card 3.5 s.

## Studio layer (intro and outro)

With `intro`/`outro` in the storyboard, the film gets a three.js layer (`engine/stage3d.js`, three.js MIT, from
`node_modules`): a 3D phone built from the scene stills (rounded metal body, studio light, neutral tone mapping so
white UI stays white). Shots: the result screen dollies in, the headline and value chips rise word group by group, a
fan of other screens rises behind it, then everything collapses onto the exact 2D device rect and the screen swaps to
the first step. The cut to the live 2D phone is invisible because 3D world units equal stage pixels at z = 0. The
outro reverses it: the device lifts out of the tutorial into a hero pose next to the recap and call to action.

- Intro lasts max(9 s, narration + 2.7 s); outro max(7 s, narration + 2.4 s).
- Audio: voice, a tick on every tap and a whoosh on each device move (both synthesized by ffmpeg, no files to
  license), and the optional music bed ducked under the voice (sidechain compression), faded in and out.
- WebGL renders through SwiftShader in headless Chrome (`cdp.mjs` sets the flags), so it works on any machine.
- Backdrop: two slow brand-tinted blobs and a floor glow instead of a flat colour.

## Emphasis (built in, see phase 4 rules)

- Zoom: `type` 2x, `tap` 1.7x, `highlight` 1.4x, other steps 1x; the zoomed device stays inside the left column.
- Callout: dark label with an arrow, sized to stay the same on screen at any zoom.
- Click: pointer press, two rings, a flash on the control.
- Typing: focus ring on the field, pointer steps aside, letters appear one by one (at most about 3 s per field).

## Check before the full render

Render 4 to 8 stills across the video and look at them (include one in the intro fan, one at the handoff and one in
the recap): the pointer is on its target, callouts do not cover the thing
they point at, nothing overlaps the step panel, text is readable. A full render runs at about 6 frames per second on a
laptop (a 50 s video takes about 4 minutes); run it in the background.

## Optional renderer: HyperFrames

The film page follows the common seek contract (`window.__seek(t)`, `window.__duration`, `window.__ready`). Teams that
already use HyperFrames can wrap it in a HyperFrames composition instead of `render.mjs`; the default stays
`render.mjs` because it needs only Chrome and ffmpeg.
