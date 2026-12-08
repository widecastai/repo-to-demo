# Phase 2: Code map

**Input:** `topic.json`, `persona.json`, `brief.json.repos` (the confirmed repo list). **Output:** `<slug>/map.json`.
**Runs in:** the `code-mapper` subagent. You (the main agent) only start it and read its summary.

## Before starting the subagent

1. Run `scripts/detect_stack.py` on every path in `brief.json.repos`: `scripts/detect_stack.py <repo> [<repo>...] --out .repo-to-demo/stack.json` once per workspace (skip if `stack.json` exists and no repo has new commits). It lists, per repo: frameworks, frontend apps with their dev/build commands, route sources, template folders, i18n files and test/mock setups.
2. Pick the matching `references/stacks/<id>.md` files (only those named in `stack.json`) and pass their paths to the subagent. Missing stack file: the subagent works from first principles and writes its findings to `stacks/_learned/<id>.md` for the developer to review later.

## Look for existing test data first

Before mapping APIs by hand, check `stack.json` `fixtures` and `test_tools`. An end-to-end harness that already answers
every API call from recorded or hand-written data (Playwright or Cypress scenarios, MSW handlers, `api.json` files,
Storybook stories with mocked props) is tier A for free: record in `map.json.harness` its path, how a page is mounted
with it, and which scenarios cover this topic's path. Prefer its data over inventing fixtures: it is fictional, it
matches the real response shapes, and the developer already maintains it.

## What the subagent maps

Only what this topic's path touches. Walk the user's path from `start` to `end`. For each step, record a **screen** and the **states** the path visits.

```json
{
  "topic": "sign-up-first-invoice",
  "resolved": { "end": "Invoice detail with status Sent", "why": "first success state after sign-up, InvoiceDetail.tsx:88" },
  "screens": [
    {
      "id": "signup",
      "route": "/signup",
      "app": "web",
      "source": ["apps/web/src/pages/Signup.tsx:1", "apps/web/src/components/AuthForm.tsx:12"],
      "styles": ["apps/web/src/styles/auth.css"],
      "states": [
        { "id": "empty", "data": null },
        { "id": "filled", "data": "persona" },
        { "id": "code-sent", "data": "api:POST /auth/signup -> 200" }
      ],
      "strings": { "title": "Create your account", "submit": "Continue" },
      "fields": ["email", "password"],
      "api": [
        { "method": "POST", "path": "/auth/signup", "source": "apps/web/src/api/auth.ts:21",
          "response_shape": "server/routes/auth.py:40" }
      ],
      "actions": [ { "label": "Continue", "selector_hint": "button[type=submit]", "goes_to": "verify-email" } ],
      "visibility": { "flags": [], "roles": [] }
    }
  ],
  "long_jobs": [
    { "screen": "first-report", "status_field": "job.status",
      "values": ["queued", "running", "done"], "typical_duration": "about 20 minutes",
      "source": "server/jobs/report.py:12" }
  ],
  "third_party": [
    { "app": "Slack", "kind": "oauth", "entry": "screen:integrations action:Connect Slack",
      "exact": { "scopes": ["chat:write", "channels:read"], "redirect": "/integrations/slack/callback" },
      "source": "server/integrations/slack.py:30" }
  ],
  "assumptions": ["Email verification is shown as already done (code screen skipped)"]
}
```

### Rules for the subagent

- **Strings are user-facing truth.** Take labels from i18n files when they exist (use the topic's `lang`), else from the JSX/template literal. Never paraphrase a button label.
- **Every screen and every state cites `file:line`.** If something cannot be found, do not invent it: add it to `assumptions` with what you searched.
- **API response shapes** come from, in order: existing test fixtures or mocks, TypeScript types, server route code, observed usage in the component. Record where the shape came from.
- **Long jobs:** look for status enums, polling intervals, progress bars, "this may take" copy. These become time-skips in phase 4.
- **Third-party hand-offs:** deep links, OAuth URLs and scopes, bot usernames, webhook names, callback routes. Copy them exactly; phase 3 draws the third-party side as a tier D mockup around these exact values.
- **Hidden screens:** if a feature flag, plan or role hides a step, note it and assume the persona has access, unless the topic says otherwise.
- **Verification steps** (email codes, SMS, captcha): never rebuild a real inbox flow. Either skip the step with an assumption ("verification done") or plan a short tier D inbox mockup if the topic is about sign-up itself.
- **Context budget:** read files, do not dump them back. Return only: the path of `map.json`, the screen list (id + route), counts of states/api/long jobs/third-party, and the assumptions. Under 25 lines.

## After the subagent returns

- If `end` was `to_resolve`, copy `resolved.end` into `topic.json` and add the reason to `topic.json.assumptions`.
- Sanity check: the first screen matches `start`, the last matches `end`, and every `actions[].goes_to` points to a screen in the list. If not, send the subagent one follow-up with the exact gap.

## Done when

`map.json` exists, the path is connected from start to end, and every screen has at least one source reference.
