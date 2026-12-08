# Phase 7: QC

**Input:** the MP4 and the workspace. **Output:** `<slug>/report.md`. Fix and re-render until every check passes.

## Automatic

```
python3 scripts/qc/qc_slideshow.py .repo-to-demo/out/<slug>.mp4      # motion share, longest hold, variety
node scripts/scene_check.mjs .repo-to-demo/cache/scenes/*/*          # every scene opens offline
ffprobe -v error -show_entries format=duration:stream=codec_name,width,height .repo-to-demo/out/<slug>.mp4
```

## By eye, on 6 to 8 stills (render.mjs --stills)

- Every step: the pointer is on the control named in the caption, and the callout names the same control.
- Typed text is readable at the zoom used.
- No error toast, empty state or spinner that the storyboard did not plan.
- Third-party screens (tier D) carry the "Illustration" tag and the exact values from code.
- Captions match the app's labels exactly.

## report.md

Duration, steps, tier count (A, B, C, D), every assumption from `topic.json` and `map.json`, every mocked item the
developer should double-check, and the QC results. This is what the final delivery message summarises.
