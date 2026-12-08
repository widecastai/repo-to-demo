---
name: repo-to-demo
description: Turn a web app's source repos into narrated, step-by-step tutorial videos without screen recording or test accounts. The developer lists topics in plain words ("sign up to first value", "connect Slack and Telegram"); the agent maps only the code those topics touch, renders the real UI from source with mocked data (or rebuilds it with source references), draws third-party screens as labeled mockups, animates a synthetic cursor and typing, and renders MP4s with voice-over, captions and a matching written guide. Use when the user wants tutorial, how-to, onboarding, walkthrough, help-center or product demo videos made from a codebase, wants product videos that regenerate when the UI changes, or names this skill.
---

# repo-to-demo

Repos + a topic list in, tutorial videos out. You never drive a live app, never need credentials, and never screen-record.

## Setup (once per machine)

The skill's own folder (where this file is) is `$SKILL`. Run `node $SKILL/scripts/doctor.mjs`; if it reports a problem,
show the user its fix lines and stop. Scripts are always called with their full path (`$SKILL/scripts/...`), and stage
scripts import from `$SKILL` (see `examples/stage.example.mjs`).

## Inputs

- **Repos**: one or more local paths or GitHub URLs that make up the product (frontend, backend, landing site...).
  Declared as `repo:` lines at the top of `topics.md`, or found by you from the current project (phase 1, step 0a).
  You confirm the list in the brief; nothing is read before that.
- **topics.md**: one topic per line in plain words. Optional per-line hints: language, length, audience. See `examples/topics.md`.

If `topics.md` is missing, ask the developer for topics once. Do not invent topics from the repo.

## Hard rules

1. **No live app, no accounts.** Never log in, never use real credentials, never call production APIs. Everything on screen comes from source code plus fixtures.
2. **Every element has a source.** Each screen element traces to `file:line` in the repos, or belongs to a third-party mockup labeled with the app's name.
3. **Brief first, work after the "ok".** Before any work, present the brief: everything you can infer from the repo already filled in (with its source), plus at most 6 questions for the rest (audience and promise, where the video goes, call to action, language and voice, proof, off limits), and the topic list. Wait for the developer to confirm; a second round of at most 3 questions only for a real gap (phase 1, step 0). After the "ok", everything the code can answer, decide from the code and record the assumption.
4. **Three touches only.** The developer writes topics, answers the interview once, and reviews output. No approval gates in between unless a phase file says so.
5. **Lazy loading.** Read `references/phases/<n>-*.md` only when you enter that phase, and only the tier, format and stack files the current work needs. Never read the whole `references/` tree.
6. **Heavy reading goes to subagents.** Reading app code and building scene HTML happen in subagents (`agents/`). You receive file paths and short summaries, never code dumps.
7. **State lives on disk.** Every phase writes its output to the workspace before the next phase starts. After any interruption, resume from the first phase whose output is missing.
8. **Every film is also marketing.** Open on the result the feature gives (3D hero device, headline, three values), fly the device into the tutorial, fly it out to a recap and call to action. Details in phase 4 (`intro`, `outro`) and phase 6 (studio layer).

## Workspace

Inside the developer's project by default, or any folder the developer names (useful when a repo has no git or must stay untouched):

```
.repo-to-demo/
  cache/
    third-party/<app>.json     researched labels + flow, with source URL and date (valid 30 days)
    scenes/<screen>@<state>/   rendered screens reused across topics
  <topic-slug>/
    topic.json                 phase 1
    map.json                   phase 2
    scenes.json                phase 3 (tier chosen per screen + paths)
    storyboard.json            phase 4
    narration/                 phase 5
    render/                    phase 6
    report.md                  phase 7
  out/<topic-slug>.mp4, <topic-slug>.md
```

## Phases

| # | Phase | Read | Writes | Who |
|---|---|---|---|---|
| 1 | Topics: parse, classify video type, set length and persona | `phases/1-topics.md` + the matching `formats/*.md` | `topic.json` | you |
| 2 | Code map: screens, states, routes, API calls, strings, long jobs, third-party hand-offs for this topic only | `phases/2-code-map.md` + detected `stacks/*.md` | `map.json` | `agents/code-mapper` |
| 3 | Staging: pick a tier per screen, build fixtures, render scenes, reuse cache | `phases/3-staging.md` + only the tiers used | `scenes.json`, `cache/scenes/` | `agents/scene-builder`, `agents/third-party-researcher` |
| 4 | Storyboard: steps bound to DOM targets, actions, waits, time-skips, narration lines | `phases/4-storyboard.md` | `storyboard.json` | you |
| 5 | Narration: TTS per step, timing | `phases/5-narration.md` | `narration/` | `scripts/narrate.mjs` |
| 6 | Render: cursor, click ripple, typing, zoom, time-skip cards, captions, MP4 + written guide | `phases/6-render.md` | `render/`, `out/` | scripts |
| 7 | QC: frame checks, source audit, tier report | `phases/7-qc.md` | `report.md` | you + scripts |

Run phases 1 to 7 per topic. Topics share `cache/`, so later topics are faster.

## Screen tiers (chosen per screen in phase 3)

| Tier | Method | Use when |
|---|---|---|
| A | Run the real frontend, API mocked with fixtures (MSW) | Default, if the frontend builds |
| B | Render templates/components with fixture data | Full app will not build, parts render |
| C | Rebuild in HTML/CSS from reading the code, with `file:line` references | Last resort for the app's own screens |
| D | Labeled mockup of a third-party app; labels checked against official docs | Screens not in the repos (OAuth, chat apps, inboxes, payments) |

## Video types (chosen in phase 1)

`journey` (a path to a first result), `habit` (short repeated daily tasks), `setup` (configuration and connections), `intro` (a value-first overview, v1.1: assembled from scenes of finished tutorials).

## Regenerate mode

When the developer asks to update videos after a code change: rerun phase 2, diff `map.json` against the previous one, rebuild only the changed screens, then rerun phases 4 to 7 for affected topics. List what changed in `report.md`.

## Delivery

End with: the list of videos with durations, the tier count per video (how many screens were A, B, C, D), every assumption you made, and anything you mocked that the developer should double-check.
