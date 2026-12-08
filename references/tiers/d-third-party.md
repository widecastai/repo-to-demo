# Tier D: third-party mockups

For screens that are not in the repos: OAuth consent, chat apps (Telegram, Slack, WhatsApp), inboxes, payment pages, app stores, browser extensions, other SaaS (GitHub, ChatGPT, Claude, Photoshop...). The viewer needs to recognise the app, read the right button labels and see the right order of steps. Pixel accuracy is not a goal.

## 1. Research first (cached)

Look up `.repo-to-demo/cache/third-party/<app>.json`. If it is missing or older than 30 days, run the `third-party-researcher` subagent with the app name and the flow from `map.json.third_party` (for example "Slack OAuth install for a workspace app"). It reads **official sources only** (the vendor's help center, developer docs, changelog) and returns:

```json
{
  "app": "Slack",
  "checked": "2026-12-07",
  "flows": {
    "oauth-install": {
      "steps": ["Workspace picker (top right)", "Permission list", "Allow / Cancel"],
      "labels": { "allow": "Allow", "cancel": "Cancel" },
      "recent_changes": "none found since 2025",
      "sources": ["https://api.slack.com/authentication/oauth-v2"]
    }
  },
  "look": { "brand_color": "#4A154B", "layout": "centered card on light grey", "font": "system sans" }
}
```

If no official source mentions a label, keep the most common label and add it to the topic's assumptions.

## 2. Draw

Build a plain HTML/CSS mockup in a browser or phone frame:
- **Identify the app clearly:** app name in the title bar or header, brand colour, the layout people know (chat bubbles, consent card, inbox list). Logo from Simple Icons (`simple-icons` npm package, SVG), used only to identify the app.
- **Exact where the developer's app decides it:** bot name, `/start` payload, OAuth scopes, app name shown in the consent card, callback result. Take these from `map.json.third_party[].exact`.
- **Approximate everywhere else:** generic avatars (initials), persona data, no real usernames, no vendor UI copied from screenshots.
- Add a small "Illustration" tag in a corner of every tier D scene (configurable, on by default) so viewers know it is not a capture.
- Never imply the vendor endorses the product. No vendor marketing copy.

## 3. Common screens

| Screen | What matters |
|---|---|
| OAuth consent | App name, requested permissions (exact scopes in plain words), Allow/Cancel labels |
| Chat app with a bot | Bot name, the first message the bot sends (from code), the button or command the user taps |
| Email inbox | Sender name, subject line and the button in the email (from the app's email template) |
| Payment page | Plan name and price from the app's pricing code, test-mode look, never a real card number (use `4242 4242 4242 4242` only if a card field must appear) |
| AI assistant chat (ChatGPT, Claude, other) | Where the user pastes the line, the exact line from the app, the assistant's short confirmation |

## 4. Record in scene.json

`tier: "D"`, `third_party: "<app>"`, `research: "<cache file>"`, `exact_from: ["<file:line>", ...]`.
