# LarkPoint 🐦📰

A free news desk that chirps in plain words: what happened, what's still unclear, and a link to every source.

**See it fly:** [larkpointnews.com](https://larkpointnews.com)

It's plain JavaScript on Cloudflare Workers with a D1 database. No framework, no build step, no trackers unless a reader says yes.

## What's in the nest

- **The news desk:** short stories with their sources, corrections in the open, search, saved stories and a daily brief
- **Bird's-eye view:** a map LarkPoint draws itself, with no outside map company
- **History:** a timeline where each moment is checked against official records
- **Flybys:** source videos, one per screen, that load nothing from YouTube until you press Play
- **Four languages:** English, Spanish, Portuguese and Chinese
- **Review:** the editor's own page. AI can write drafts, but **a person approves every story before anyone sees it**
- **Bots welcome, claws trimmed:** a small API where each bot gets its own token, and none can publish ([BOTS.md](BOTS.md))

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.15 or newer.

```
npm install
npm run db:local
npm run dev
```

Open the address it prints (usually http://localhost:8787). `npm test` runs every test.

To try the editor's side, run `node tools/admin.mjs --local` first. It asks for a username and two passwords, and keeps them in `.dev.vars`, which Git ignores.

## Put it online with your own keys

1. Make a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and run `npx wrangler login`.
2. In `wrangler.json`, choose a `name`. If you have your own domain, put it in `SITE_HOST`.
3. Run `npm run deploy`. The first time, it makes the database too.
4. Open `/setup` on your new site to make the owner's sign-in, and save it as the secret `ADMIN_CREDENTIAL`.
5. Add any other secrets you want: `npx wrangler secret put NAME`.

| Name | What it's for | Needed? |
|---|---|---|
| `ADMIN_CREDENTIAL` | The owner's sign-in and every reader account | Yes |
| `ADMIN_EMAIL_TO`, `RESEND_API_KEY` | The emailed code that opens Review | Yes |
| `VAPID_KEY` | Browser notifications | No |
| `BLUESKY_APP_PASSWORD` | Posting to Bluesky (put the account in `BLUESKY_IDENTIFIER`) | No |
| `DISCORD_WEBHOOK_…` | Posting to Discord, one per channel | No |
| `KOFI_VERIFICATION_TOKEN` | Monthly supporters through Ko-fi | No |
| `YOUTUBE_API_KEY` | YouTube's Made for Kids check | No |

[.dev.vars.example](.dev.vars.example) lists them all. **Never put a real key in a file you commit.** How sign-in works: [AUTH.md](AUTH.md).

These have sample values, so change them to yours before you use them:

- **Ko-fi page:** `KOFI_URL` in `public/pages.js`
- **Discord invite:** `inviteposts.js`
- **Google ads:** `ads.js`, `public/ads.txt` and `public/index.html`
- **Google Search Console:** `worker.js` and `wrangler.json`

To have readers' feedback translated into English, add `"ai": {"binding": "AI"}` to `wrangler.json`. It uses Workers AI, so even a look on your own computer then needs a Cloudflare login.

Two small extra Workers are optional: share pictures ([cards](cards/README.md)) and an uptime check ([uptime](uptime/README.md)). `npm run deploy -- --extras` puts them up too.

## About this copy

This is a cleaned copy of the code behind larkpointnews.com. It has no keys, no waiting drafts and nothing about readers, and a few private corners of the site stay home. 🪺

A new copy starts with LarkPoint's first 30 stories as samples, for 30 days. The history timeline starts empty: its moments wait in **Review → History** for your OK.

## Who made what 🪶

**Galactic** runs LarkPoint and approves every story before it goes live. These parts started as Galactic's ideas:

- the map, and its see-through space-web look
- Power & money connections
- the History timeline
- the supporter tiers, with their space-bird theme, the Bronze Duck and the rainbow dancing bird
- the phoenix, the owner's own badge
- the publish queue, so stories don't all land at once, and "Approve all" in Review
- the daily posts for Ko-fi and Discord on Bluesky, and the same ones ready for X
- the quick-links menu, ads only at the side, and the name Flybys

**Claude**, an AI, wrote the code and the tests, and came up with other parts and many of the names. Some supporter perks were Gemini's suggestions.

## License

The code is free to use, change and share under the [MIT License](LICENSE). A few things in here aren't part of that:

- **LarkPoint's name, logo, bird and stories** stay LarkPoint's. Please give your own nest its own name and look.
- **Photos** keep their own licenses. Each one's credit is next to it, in `connections.js` and `history/`.
- **The map** is drawn from public-domain data (Natural Earth and the U.S. Census Bureau).
- **The fonts** in `cards/fonts` are under the SIL Open Font License.
