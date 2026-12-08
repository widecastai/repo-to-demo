# Phase 5: Narration

**Input:** `storyboard.json`. **Output:** `<slug>/narration/` with one audio file per step and `timing.json`.

```
node scripts/narrate.mjs .repo-to-demo/<slug> [--provider auto|http|say|espeak|silent] [--voice NAME] [--lang vi]
                         [--speed 1.2] [--seed N] [--tts-url URL] [--rate 165]
```

- `auto` picks the first that works: `http` when a TTS server is configured (`REPO_TO_DEMO_TTS_URL`), then the
  **local voice**, then `say` (macOS), `espeak` (espeak-ng on Linux), else `silent`.
- **Local voice** (`scripts/setup-tts.mjs` + `scripts/tts_server.py`): VoxCPM2 (OpenBMB, Apache-2.0) in its own venv
  under `~/.cache/repo-to-demo/tts`, installed and started by `narrate.mjs` on first use; the developer installs
  nothing by hand. About 6 GB of disk, 8 GB RAM or more; Apple Silicon, Linux, Windows. Not on Intel Macs (current
  PyTorch has no build for them): there narration uses `say`. Voices are synthetic: `voice` is `default`, `female`,
  `male` or a short description ("a calm older male voice"); the server designs it once per language, keeps it as an
  anchor clip and uses it for every line, so a whole film is one speaker. `--no-local` skips it.
  Manage it with `node scripts/setup-tts.mjs [--status|--stop]`.
- `http`: a TTS server the team runs (cloned voices, any language). Set `REPO_TO_DEMO_TTS_URL` or pass `--tts-url`.
  The script sends `POST <url>/tts` with JSON `{text, voice, lang, seed, format: "wav"}` and expects audio back. Any
  server with that endpoint works; wrap other APIs in a small proxy.
- Speed: every line is rendered at 1x and then sped up (`--speed` or `storyboard.voice.speed`), so a pace change never
  re-rolls the take. When the server also has `POST <url>/audio/adjust` (multipart `file`, `speed`), it is used;
  otherwise ffmpeg `atempo`. Both keep the pitch. 1.15 to 1.25 suits tutorials.
- Voices: leave `voice.name` empty to get the server's default voice. Never use a voice cloned from a real person
  unless that person agreed to it for this film, and never commit reference clips to the workspace or the skill.
- Voice, language and speed default to `storyboard.voice` and `storyboard.lang`; the intro and outro lines are
  narrated too (`intro.wav`, `outro.wav`).
- `silent` writes no audio and estimates each line at the speaking rate: use it for quick previews and CI.
- Lines are loudness-normalised (-16 LUFS) so steps sound even.
- Timings are measured from the audio; phase 6 makes each step last as long as its line, so the picture follows the voice.

## Voice quality

The built-in voices are draft quality, good for checking the cut. For a release video, use the `http` provider with a
cloned or studio voice. Also planned (port from the maintainer's explainer kit): one TTS call for the whole script with character timestamps,
split back into lines and words, with a chunk cache so a failed run does not pay twice, and a `--verify` pass that
re-transcribes the audio to catch misread words. Until it lands, generate the lines with any TTS you have, save them as
`narration/step-NN.wav` (NN = step index, two digits), and write `timing.json` in the same shape:

```json
{ "provider": "elevenlabs", "steps": [ { "i": 0, "file": "step-00.wav", "seconds": 2.98, "words": 10 } ] }
```

Keys come from environment variables only. Never write a key into the workspace.

## Writing for the ear

- Short sentences, one action each, the button label exactly as on screen.
- Spell what TTS misreads: domains ("widecast dot A I"), numbers with units, product names that are also words.
- Language comes from `topic.json.lang`.
