# AI Bot for NodeBB

A floating assistant for **logged-in members only**: a usage guide the staff maintains in the ACP, backed by short knowledge entries and live forum data (categories, recent topics).

Built by [מעצבים טופ](https://meatsvim.top).

## Features

- Floating bubble (bottom-left, RTL-aware) that follows the active theme's Bootstrap variables.
- Answers are grounded in the guide + knowledge entries + optional forum snapshot; when something is not covered it says so and points to the staff.
- ACP page (`Extend → Plugins → AI Bot`) to configure: enable, titles/welcome, OpenAI-compatible API key/model/base URL, temperature, max tokens, hourly rate limit, extra instructions, forum-data toggle, and the full Markdown guide.
- Extra knowledge entries (title + content) managed from the ACP.
- User contributions: members of the selected groups (and admins) can suggest knowledge from the bubble; suggestions wait in **Contributions** for staff approval.
- Per-user rate limiting.

## Install

**From the ACP:** `Extend → Plugins → Find Plugins`, search `ai-bot`, install, activate, then `Rebuild & Restart`.

**From a Git URL:** in the ACP plugins page, install from `https://github.com/mh0774020798-droid/nodebb-plugin-meatsvim-ai-bot`.

## Configure

1. Open `ACP → Extend → Plugins → AI Bot`.
2. Paste your API key (kept on the server, never sent to the browser), base URL and model.
3. Edit the guide and add knowledge entries as needed.
4. Save, then `Rebuild & Restart`.

Without a key the bubble still opens but chat answers with a "not configured" message.

## Compatibility

NodeBB `^3.2.0 || ^4.0.0`.

## License

MIT
