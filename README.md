# repo-to-demo

**Your repo in, tutorial videos out.**

repo-to-demo is an agent skill that reads your app's code and turns a short list of topics into narrated, step-by-step tutorial videos. No screen recording. No test accounts. Re-render when your UI changes.

```
topics.md                         .repo-to-demo/out/
"Sign up and get your first        onboarding.mp4   (2:40, voice-over, captions)
 report"                    ──▶    daily-posting.mp4
"Post, reply and make a video      connect-apps.mp4
 every day"                        onboarding.md    (same steps as a written guide)
"Connect Telegram and Slack"
```

> Status: alpha. Expect rough edges and breaking changes. Issues and feedback are welcome.

## Why

Tutorial videos rot. Every release moves a button, and someone has to record the whole flow again, with a demo account, real data, OTP codes and third-party logins. Most teams stop updating them.

repo-to-demo never touches a live app:

- **Your real UI, rendered from source.** It runs your frontend with mocked API data, so the screens are your actual components, not a lookalike.
- **No accounts, no OTP, no waiting.** Sign-up, email codes and a 30-minute render job become a few seconds of video with a "30 minutes later" card.
- **Third-party screens included.** Telegram, Slack, OAuth consent screens and inboxes are drawn as clearly labeled mockups, with button labels checked against the vendor's own docs.
- **Regenerates.** Code changed? Run it again and only the changed screens are rebuilt.

## How it works

1. **You write topics** in plain words, one per line.
   For example, `topics.md` for an invoicing app:

   ```
   Sign up and send your first invoice
   Create, send and follow up on invoices every day | length: 45s each
   Connect Slack and Stripe, and choose your notifications
   ```

   One topic per line; options such as `length` go after a `|`. More options are in [examples/topics.md](examples/topics.md).
2. **It maps only the code those topics touch:** routes, screens, states, API calls, long-running jobs, third-party hand-offs.
3. **It builds each screen** using the most faithful option available: real frontend with mocked data, rendered templates, an HTML rebuild with source references, or a labeled mockup for third-party apps.
4. **It storyboards, narrates and renders:** synthetic cursor, click ripples, typing, zoom to the action, captions, MP4 plus a written guide.

You touch it twice: when you write the topics, and when you watch the result.

## Install

Needs Node.js 20+, Python 3.9+, ffmpeg, and Claude Code (or any agent that reads `SKILL.md` skills).

```bash
git clone https://github.com/widecastai/repo-to-demo ~/.claude/skills/repo-to-demo
cd ~/.claude/skills/repo-to-demo
npm install
npx playwright install chromium
node scripts/doctor.mjs
```

The narration voice installs itself the first time a video is narrated: VoxCPM2 (open source, synthetic voices) goes
into `~/.cache/repo-to-demo/tts`, about 6 GB, once. Nothing else to install. Intel Macs use the built-in macOS voice;
teams with their own TTS server set `REPO_TO_DEMO_TTS_URL`.

Update later with `git pull && npm install`. Then, in your project, ask the agent: *"Make tutorial videos for these topics"* and give it a `topics.md` (see `examples/topics.md`).

Found a bug? Open an issue with the template; paste the `doctor` output.

## Layout

```
SKILL.md            short router: what to load for each phase
references/
  phases/           one file per phase, read one at a time
  tiers/            how to build a screen (A real UI, B templates, C rebuild, D third-party)
  formats/          video types: journey, habit, setup, intro
  stacks/           framework notes, loaded only for the detected stack
agents/             subagents for heavy reading and scene building
scripts/            deterministic tools (run, never loaded into context)
examples/           sample topics
```

## Credits

See [CREDITS.md](CREDITS.md).

## License

MIT
