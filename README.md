# פורום בוט (AI Bot) for NodeBB

A forum bot for **logged-in members**: a side-navigation icon and a floating panel powered by **Google Gemini** (or any OpenAI-compatible API), grounded in a full Hebrew forum guide, staff knowledge and live forum data.

Built by [מעצבים טופ](https://meatsvim.top).

## Features

- **Side icon** — "פורום בוט" is added to the theme's navigation for every logged-in member and opens the chat panel. It is also offered as an optional item in `ACP → Appearance → Navigation`.
- **Chat panel** — wide panel (680px) that follows the active theme's Bootstrap variables, with greeting, typing indicator and history.
- **Avatar in the forum's own style** — the bot's picture is drawn like NodeBB's default profile picture (the core "user icon"): a round badge in white on one of the twenty colours of that same palette, picked by the same rule (sum of the name's character codes), so it never looks foreign next to members' default avatars.
- **Google Gemini** — model list per key, model picking from the ACP, automatic key rotation, and a one-click model test. OpenAI-compatible APIs still work.
- **API key management** — add, test, remove and re-check keys in the ACP. Each key shows its status and the models it can use; only masked values are sent to the browser.
- **Full forum guide** — default guide based on the guide by "מתחיל-מומחה" from [מתמחים טופ](https://mitmachim.top/topic/7036) and its updated version on [בינה טופ](https://bina.top/topic/5): navigation bar, topic/post tools, Markdown, profile, reputation, permissions and community rules. Fully editable in the ACP.
- **Member contributions** — every logged-in member (configurable groups) can add knowledge from the panel. Contributions are **accepted automatically** after a quality check (length, substance, spam, duplicates) and grant **1 reputation point** each.
- **Daily validity check** — once a day the plugin re-validates every contribution and raises or lowers the author's reputation accordingly, then re-checks every API key. It can also be run on demand from the ACP.
- **Staff control** — the ACP lists every entry with author, validity and points; removing an entry reverts the reputation it granted.
- Per-user hourly rate limit.

## Install

Install from npm (or, until the package is published, from this repository):

```bash
cd /path/to/nodebb
npm install nodebb-plugin-meatsvim-ai-bot
./nodebb activate nodebb-plugin-meatsvim-ai-bot
./nodebb build
./nodebb restart
```

After that the plugin is listed in `ACP → Extend → Plugins` with a **Settings** (🔧) button, its settings page sits at `/admin/plugins/ai-bot`, and "פורום בוט" appears in the ACP sidebar under *Plugins*.

### It does not appear?

- `./nodebb build` must run **after** install/activate — without it the client script, the SCSS and the ACP template are never compiled, so no icon and no settings page.
- The plugin has to be **active** in `ACP → Extend → Plugins` (the power button).
- The side icon and the floating 🤖 button appear only for **logged-in members** (`app.user.uid`), never for guests and never inside the ACP.
- If a theme hides `#main-nav`, the floating button stays available in the corner.

## Configure

1. Open `ACP → Extend → Plugins → פורום בוט` (or `/admin/plugins/ai-bot`).
2. In **מפתחות API ומודלים**, paste a Gemini API key (Google AI Studio) and press **הוסף מפתח** — the key is verified and its models are listed.
3. Pick a provider and a model in **מודל AI**, then press **בדוק מודל**.
4. Edit the guide and knowledge as needed, choose who may contribute and how many reputation points a contribution is worth.
5. Save, then `Rebuild & Restart`.

Without a key the panel still opens but answers with a "not configured" message.

## Reputation

Reputation is stored in NodeBB's `users:reputation` sorted set, so it is the same counter shown on profiles. It never drops below zero.

## Compatibility

NodeBB `^3.2.0 || ^4.0.0`.

## License

MIT
