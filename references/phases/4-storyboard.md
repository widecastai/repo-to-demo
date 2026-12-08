# Phase 4: Storyboard

**Input:** `topic.json`, `map.json`, `scenes.json`, the format file. **Output:** `<slug>/storyboard.json`.
You write it yourself; it is short. Every target you use must exist in that scene's `scene.json.targets`
(`build_film.mjs` refuses unknown targets and lists the ones that exist).

## Shape

```json
{
  "topic": "sign-up-first-invoice",
  "title": "Send your first invoice",
  "subtitle": "Ledgerly in 2 minutes",
  "device": "phone",
  "brand": { "name": "Ledgerly", "primary": "#2456d6" },
  "steps": [
    { "scene": "web/signup@empty", "action": "type", "target": "email", "text": "maya@northwind.example",
      "caption": "Enter your work email", "callout": "Your email",
      "narration": "Type your work email." },
    { "scene": "web/signup@filled", "action": "tap", "target": "continue",
      "caption": "Tap Continue", "callout": "Tap Continue", "narration": "Then tap Continue." },
    { "scene": "web/report@running", "action": "time_skip", "label": "About 20 minutes",
      "caption": "Ledgerly builds your report", "narration": "Your report takes about 20 minutes." },
    { "scene": "web/report@done", "action": "highlight", "target": ["total", "due"],
      "caption": "Your first report", "callout": "Totals and due dates", "narration": "Here is your report." }
  ],
  "end": { "title": "Start free at ledgerly.example", "line": "Next: send reminders automatically" }
}
```

## Studio film: intro and outro (owner rule, 2026-12-07)

The video is also a marketing piece, so by default it is built like a studio product film: **hook on the result,
value beats, the device flies into the tutorial, the tutorial, the device flies out, recap and call to action.**
Add `intro` and `outro` (they replace `title` and `end`, which stay as the plain fallback):

```json
"intro": {
  "headline": "Get paid *twice as fast*",
  "sub": "Send a branded invoice from your phone in under a minute.",
  "values": ["No setup", "Card and bank payments", "Automatic reminders"],
  "hero_scene": "web/report@done",
  "showcase": ["web/home@empty", "web/signup@filled", "web/report@running"],
  "narration": "What if every invoice paid itself? With Ledgerly, it takes a minute. Let's do it together."
},
"outro": {
  "title": "Your first invoice, *in 1 minute*",
  "recap": ["Sign up with your email", "Fill in one form", "Send and get paid"],
  "cta": "Start free: ledgerly.example",
  "narration": "That's it. Three steps, one minute. Start free at ledgerly dot example."
},
"music": "../assets/bed.mp3",
"lang": "en",
"voice": { "lang": "en", "speed": 1.2 }
```

- `headline`: the result the feature gives, not the feature's name, under 8 words; `*words*` are drawn in the brand
  colour (one emphasis per headline). `values`: three short benefits, under 6 words each.
- `hero_scene`: the result screen (usually the last step's scene). `showcase`: up to 3 other scenes for the fan of
  phones behind it. Any scene in `cache/scenes/` can be used, not only the topic's.
- Intro narration: a question or a pain, the promise, "let's do it", 20 to 30 words. Outro: recap in one breath, then
  the call to action with the address spelled for the ear.
- `music`: optional bed, path from the topic folder; it is faded and ducked under the voice. Use only music you may
  use commercially (public domain / CC0, or licensed by the team). `sfx: false` turns off the tap ticks and whooshes.
- `lang` + `voice`: language of captions and narration, voice name and speed for the TTS provider (phase 5).

`device`: `phone` (mobile-first apps, staged at phone size) or `browser` (desktop apps).

## Actions

| Action | Shows | Needs |
|---|---|---|
| `tap` | pointer moves to the target and taps | `target` |
| `type` | pointer taps the field, steps aside, text appears letter by letter | `target`, `text` |
| `highlight` | rings around one to three targets, one after another | `target` (string or list, max 3) |
| `time_skip` | the waiting screen with a fast-forward card | `label` ("About 15 seconds") |
| `show` | the screen with no pointer (context, results) | nothing |

## Emphasis rules (owner rule, 2026-12-07)

The viewer must never hunt for where to look.

1. **Zoom to every input and every place that needs attention.** `type` zooms to 2x so the typed text is readable on a phone screen; `tap` zooms to 1.7x; `highlight` frames its targets at 1.4x. Between scenes the camera returns to the whole screen so the viewer keeps context. Override per step with `"zoom": <number>` (1 = whole screen).
2. **A callout on every step that has a target.** `callout`: at most 5 words, the button's exact label or what to notice ("Tap Send code", "Code in the subject", "3 pains, ready to post"). It points at the target with an arrow and sits below it, or above when there is no room.
3. **Every click is visible.** The renderer always draws the pointer press, two expanding rings and a short flash on the control. Never fake a tap with a cut.
4. **Typing is shown, never pasted.** Long text is typed faster (the renderer caps typing at about 3 seconds), but always letter by letter.
5. **Results get a highlight.** The step where the user gets the value (the "aha" screen) is a `highlight` with a callout, before any further tap.

## Writing the steps

- One action per step. One idea per caption.
- `caption`: on-screen title for the step, imperative, under 8 words, the button label exactly as in the app.
- In another language than the app, quote the button label as it is in the app ("Bấm Send code").
- `narration`: one or two short spoken sentences. Write for the ear: spell out what TTS misreads ("widecast dot A I", "6 digit"), no symbols.
- Typed data and names come from the persona and the fixtures, so the typed value matches what the next screen shows.
- A typing step usually happens on the "empty" state of a screen; the next tap step uses the "filled" state of the same screen (the enabled button), so the cut between them is invisible.
- Long jobs are always `time_skip`. Never show more than 3 seconds of a spinner.
- Pacing comes from the format file. The picture follows the voice: each step lasts as long as its narration plus a short hold (phase 6 computes it).

## Done when

`storyboard.json` exists, every step's scene and targets exist, and the first and last steps match `topic.json` start and end.
