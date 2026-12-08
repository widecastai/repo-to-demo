# Phase 1: Topics

**Input:** `topics.md` and the repo list. **Output:** `.repo-to-demo/brief.json` (shared), one `.repo-to-demo/<slug>/topic.json` per topic, plus `.repo-to-demo/persona.json` (shared).
**Next:** phase 2. Read nothing else in this phase except the one matching `formats/*.md`.

## 0a. Repos (once per workspace)

The product is often several repos: frontend, backend, a landing site, a mobile app. Build the list before anything
else.

1. **Declared:** `repo:` lines at the top of `topics.md`, a local path or a GitHub URL, with an optional role:
   ```
   repo: ../ledgerly-web | role: frontend
   repo: https://github.com/acme/ledgerly-api | role: backend
   repo: ../ledgerly-site | role: landing
   ```
2. **Found:** with no `repo:` line, start from the current project. Look for its siblings: monorepo workspaces
   (`package.json` workspaces, `pnpm-workspace.yaml`, `turbo.json`, `nx.json`), git submodules, `docker-compose`
   services that build from other folders, the API base URL the frontend calls and which folder serves it, and sibling
   folders of the same product name next to the project. Add each with its role and the reason you think it belongs.
3. **GitHub URLs:** clone read-only and shallow into `.repo-to-demo/repos/<name>` (`git clone --depth 1`; for a
   private repo use the developer's own `gh repo clone`, never ask for a token). Local paths are read in place, never
   modified.
4. Record each repo with its commit, so regenerate mode can tell what changed:
   ```json
   "repos": [
     { "path": "../ledgerly-web", "role": "frontend", "commit": "a1b2c3d", "from": "topics.md" },
     { "path": ".repo-to-demo/repos/ledgerly-api", "url": "https://github.com/acme/ledgerly-api", "role": "backend", "commit": "9f8e7d6", "from": "found: frontend calls /api, served by this repo" }
   ]
   ```

The repo list is the **first block of the brief** (step 0): the developer confirms it, adds a missing repo or removes
a wrong one. A repo you cannot open (missing path, no access) is listed with the reason, not silently skipped. Only a
frontend is required; without a backend, API shapes come from the frontend's types and calls.

## 0. Brief interview (once per workspace, short)

The films are also marketing, so a few facts must come from the developer: the code cannot say who the film is for,
what promise it makes or where it will be posted. Interview them **once**, before any other work, and only for what
you cannot infer.

**First, infer.** Read `topics.md`, the README, the landing page copy, `package.json`, i18n files and theme files
(colours, logo, fonts). Draft an answer for every question below from what you found.

**Then present the brief and wait.** Show the developer the whole brief in one message: every field below, filled
with what you inferred, each marked `(from <file>)` or `(my guess)`, plus at most 6 questions for what you could not
infer. The developer replies "ok" or corrects only what is wrong. **Do not start phase 2 or any other work until the
developer confirms the brief.** Write in the developer's language; one line per field. The fields, in this order:

1. **Audience and promise.** Who watches, and what result do they get from this feature? ("Salon owners; they learn
   what their customers worry about in 1 minute.") This becomes the hook headline and the three values.
2. **Where the video goes.** Landing page, onboarding email, help center, social ads, sales demo? Decides aspect
   (16:9, 9:16 or both), length, subtitles burned in or not, and how strong the call to action is.
3. **Call to action.** What should the viewer do at the end, and at which address? ("Start free at ...")
4. **Language and voice.** Narration language(s), voice (female / male / neutral narrator), pace (1.0 to 1.25),
   music on or off. A voice cloned from a real person is used only if that person agreed, and the developer must say so.
5. **Proof you may show.** Numbers or claims allowed in the intro ("used by 2,000 shops", "saves 3 hours a week").
   Never invent one: with no answer, the intro states the result in plain words without numbers.
6. **Off limits.** Anything that must not appear: features in beta, prices, competitor names, internal screens,
   plans the audience does not have.

**Ask a second round only when an answer opens a real gap** (at most 3 questions; for example "both 16:9 and 9:16?"
or a call-to-action address that the repo does not contain), then show the updated brief once more for the final
"ok". Never a third round of questions. If the developer says "decide yourself", that is the confirmation: use your
drafted answers and record each guess in `brief.json.assumptions`. The topic list (slug, type, target length per topic)
goes in the same message, so one "ok" confirms both.

**Never ask** what the code answers: the flow, screens, button labels, start and end of a topic, field values,
brand colours found in the theme. Those are phase 2 and 3 work.

Save the answers:

```json
{
  "repos": [ { "path": "../ledgerly-web", "role": "frontend", "commit": "a1b2c3d", "from": "topics.md" } ],
  "audience": "salon owners, not technical",
  "promise": "know what your customers worry about, in 1 minute",
  "channels": ["landing", "social"], "aspects": ["16:9", "9:16"],
  "cta": { "line": "Start free", "url": "ledgerly.example" },
  "lang": ["en"], "voice": { "style": "female", "speed": 1.2 }, "music": true,
  "proof": [], "off_limits": ["pricing page", "beta: AI replies"],
  "brand": { "name": "Ledgerly", "primary": "#2456d6", "logo": "public/logo.svg" },
  "assumptions": ["channels: defaulted to landing page (no answer)"]
}
```

Every later phase reads `brief.json`: phase 4 writes the intro and outro from `audience`, `promise`, `proof` and
`cta`; phase 5 takes `lang` and `voice`; phase 6 takes `aspects` and `music`. A topic line's hints override the brief
for that topic. When `brief.json` exists, do not interview again unless the developer asks or adds a topic for a
different audience.

## 1. Parse

One non-empty line = one topic. Lines starting with `#` are comments; `repo:` lines are repos (step 0a). Optional hints after `|`, comma or pipe separated:

```
Sign up and send your first invoice
Create, send and follow up on invoices every day | length: 45s each
Connect Slack and Stripe | lang: vi, audience: office managers
A 2-minute intro | type: intro
```

Known hints: `type`, `length`, `lang` (narration language, default English), `audience`, `aspect` (`16:9` default, `9:16`). Unknown hints go into `notes` unchanged.

Slug: short English kebab-case from the meaning, even when the topic is in another language (`dang-ky` becomes `sign-up-first-invoice`). Unique within the workspace.

## 2. Classify the video type

Never ask the developer. Decide from the wording, first match wins:

| Signal in the topic | Type |
|---|---|
| `type:` hint | that type |
| intro, overview, "best features", tour, promo, "what is" | `intro` |
| connect, set up, settings, integrate, notifications, configure, link, install | `setup` |
| every day, daily, routine, how to use X / Y / Z (several parallel tasks) | `habit` |
| from A to B, sign up, onboarding, first, get started, end to end | `journey` |
| anything else | `journey` |

A topic can need two types (for example "sign up, then connect Slack"). Keep one type for the video and note the secondary part in `notes`; the storyboard handles it as a chapter.

Then read `formats/<type>.md` for length and pacing defaults. `intro` is v1.1: if the type is `intro` and no tutorial for the same product is finished yet, still create `topic.json` with `"status": "deferred"` and say so in the final report.

## 3. Persona (once per workspace)

If `.repo-to-demo/persona.json` exists, reuse it. Otherwise create one fictional, neutral persona that fits the product's audience (read the README or landing copy only, not the code):

```json
{
  "company": "Northwind Bakery",
  "person": { "first_name": "Maya", "last_name": "Chen", "email": "maya@northwind.example" },
  "industry": "bakery", "city": "Portland", "locale": "en-US",
  "avatar": "initials"
}
```

Rules: `.example` email domain (RFC 2606), no real people or real customers, no data from the developer's database, initials instead of photos. Every topic and every fixture uses this persona so the series reads as one story.

## 4. Write topic.json

```json
{
  "slug": "sign-up-first-invoice",
  "raw": "Sign up and send your first invoice",
  "type": "journey",
  "goal": "A new user creates an account and sends a first invoice",
  "start": "landing page, signed out",
  "end": "to_resolve",
  "lang": "en", "aspect": "16:9", "target_seconds": 180,
  "audience": "small business owners",
  "notes": [],
  "assumptions": [],
  "status": "ready"
}
```

- `start` and `end` describe the first and last screen in plain words. If the topic does not make one clear (for example "first value"), write `"to_resolve"`. Phase 2 answers it from the code and moves the answer into `assumptions`.
- `target_seconds` comes from the hint, else from the format file.

## Done when

Every topic line has a `topic.json`, `persona.json` exists, and you have printed a one-line summary per topic: `slug, type, target length, open questions resolved in phase 2`.
