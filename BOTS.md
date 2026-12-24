# Bot API

LarkPoint has a small API for the site owner's own bots: moderation, fact-check, writer, newsletter, site health and the
assistant bot. Each bot gets its **own token**, with only the **scopes** it needs. Bots never sign in as the owner, and a
token only works on `/api/bot/…`.

Bots can read, hold and release comments, write drafts and propose corrections. **They can't publish, remove, block or
delete anything.** Those stay with the owner, in **Review**.

## Tokens (Review → Bots)

1. Unlock admin access, open **Review → Bots** and fill in **New token**: the bot's name (like `fact-check`), its scopes and
   when it expires (7, 30, 90, 180 or 365 days; 90 by default).
2. The token (`lpk_` and 43 more characters) is shown **once**. Press **Copy** and paste it straight into the bot's
   settings or secret store, then press **I've saved it, hide it**.
3. **Never** put a token in a chat, in code, in a commit or in a log. If one leaks, press **Revoke** next to it (it stops
   working at once) and make a new one.

Only a SHA-256 hash of each token is stored, plus its last 4 characters so you can tell tokens apart. Up to 20 tokens can
be active at once. Revoked and expired tokens stay listed so the activity log keeps saying which bot did what.

### Scopes

| Scope | What it allows |
|---|---|
| `read` | Read public stories, drafts waiting for review, comments (by username) and site health |
| `moderate` | Hold, release and flag comments |
| `drafts` | Write drafts and edit the drafts this bot wrote, while they wait for review |
| `corrections` | Propose corrections to published stories, for the owner to apply or dismiss |

Suggested: **assistant**, **newsletter** and **site health**: `read`. **Moderation**: `read` and `moderate`. **Fact-check**:
`read` and `corrections`. **Writer**: `read` and `drafts`.

No scope gives access to payments, donations, secrets, settings, tokens, the Readers page, reader emails or
account IDs, editor notes, or deleting anything.

## Making a request

```
GET https://your-site.example/api/bot/me
Authorization: Bearer lpk_…
User-Agent: larkpoint-fact-check/1.0
```

- Always use `https://`. A token sent to an `http://` address crosses the internet unencrypted before Cloudflare
  forwards the bot to https; treat it as leaked and revoke it.
- Send the token only in the `Authorization` header. A token (or anything that looks like one) in the address is refused
  with 400, because addresses end up in logs and histories. A **real** token sent in an address is also **revoked at
  once**; make a new one in Review → Bots.
- Send a `User-Agent` that names the bot. Cloudflare's Browser Integrity Check challenges requests without one.
- POST and PATCH bodies are JSON (`Content-Type: application/json`), at most 32 KB.
- Answers are JSON and never cached (`Cache-Control: no-store`). Times are Unix seconds.
- Lists take `limit` (1 to 100, default 50) and `before` (an id). They answer `{"items": [...], "next": id or null}`;
  pass `next` as `before` for the next page.

A bot that reads the token from an environment variable might call:

```
curl -H "Authorization: Bearer $LARKPOINT_BOT_TOKEN" -H "User-Agent: larkpoint-assistant/1.0" https://your-site.example/api/bot/me
```

### Errors

Errors answer `{"error": "…"}`, and checks that failed also list `problems` (and `warnings`).

| Status | Meaning |
|---|---|
| 400 | Bad input, or a token in the address (a real one is revoked) |
| 401 | No token, an unknown token, or a revoked or expired one (with `WWW-Authenticate: Bearer`) |
| 403 | The token doesn't have the scope this needs |
| 404 | Unknown address, or the story, draft or comment isn't available |
| 405 | Wrong method (the `Allow` header lists the right one) |
| 409 | Already in that state, or a repeat (a draft covering the same story, a comment already held) |
| 413 / 415 | Body over 32 KB / not JSON |
| 429 | Over a limit (see `Retry-After`) |

### Limits

Each token can make **60 calls a minute**, **60 moderation actions an hour**, **20 drafts**, **100 draft edits** and **20
proposed corrections a day**. Over a limit nothing changes. Calls with a token that doesn't exist are limited to 30 an
hour per network.

## Endpoints

### Any token

**`GET /api/bot/me`**: the token's name, scopes, `created_at`, `expires_at` and `limits`.

### read

**`GET /api/bot/stories`**: public stories, newest first. `status=pending` lists drafts waiting for review instead.
`tag=` takes a tag's name or short id (`tech`).

**`GET /api/bot/stories/{id}`**: one public story or waiting draft.

Stories have `id`, `status` (`published` or `pending`), `tag`, `title`, `date`, `summary`, `unclear`, `sources` (each
`name`, `url`, `note`), `correction` and `corrected_at` (or null), `created_at` (when it came in), `published_at`, `written_by` (`drafts run`, `launch` or
`<name> bot`) and `url` (public stories only). Never the editor's note.

**`GET /api/bot/comments`**: comments, newest first. `status=` is `needs-look` (default: held, or shown with reports),
`held`, `reported` or `shown`; `story=` limits it to one story. Each has `id`, `story_id`, `story_title`, `story_live`,
`body`, `status`, `reason`, `reports`, `created_at`, `username`, `parent_id`, `held_by_bot` and `flagged`. `parent_id` is
the comment a reply answers (replies go one level deep), or null for a comment on the story itself. Usernames only: never
account IDs or emails.

**`GET /api/bot/health`**: `ok`, the running `version` and when it was `deployed`, whether a deploy is about to go live
(`maintenance`: true from about 90 seconds before until it's done), the uptime check's results (`uptime`, or null before its
first check) and how many items wait in each Review area (`waiting`).

### moderate

**`POST /api/bot/comments/{id}/hold`** with `{"reason": "…"}` (3 to 200 characters): hides a shown comment until the
owner decides. Review → Comments shows "Held by the *name* bot: *reason*".

**`POST /api/bot/comments/{id}/release`** (no body): shows a comment again, **only** if a bot held it. Comments the site
held itself (first comments, threats, words on the hold list, 3 reader reports) and flagged ones wait for the owner (409).

**`POST /api/bot/comments/{id}/flag`** with `{"reason": "…"}`: points the owner at the account that wrote this comment.
The comment is held (if it was shown) and its reason says "Account flagged by the *name* bot: *reason*". Flags point at a
comment, never at an account ID. Blocking the account stays with the owner (Review → Comments → Block account).

### drafts

**`GET /api/bot/drafts`**: the drafts this bot wrote and what happened to them (`pending`, `published`, `rejected` or
`removed`).

**`POST /api/bot/drafts`** with `category` (or `tag`), `title`, `date` (`YYYY-MM-DD`), `summary`, `unclear` and `sources`
(2 to 5, each `{"name", "url", "note"}`): a new draft, waiting in Review → New drafts like the scheduled runs' drafts.
Answers 201 with its `id`, its `facts` and any `warnings`.

**Send `facts` with every draft:** the key facts readers see at the top of the story, which also
put it in "In the news" and on the map: `{"who": ["Name (role)"], "what": "...", "when": "Dec. 9, 2026", "where": ["Place"],
"why": "...", "how": "..."}`, with who, what, when and where required once `facts` is sent. `where` is 1 to 4 places a reader
would search, most specific first, such as `"Fresno, California"`, `"Los Angeles County, California"`, `"Washington, D.C."`,
`"Kyiv, Ukraine"` or `"Ohio"`, or `"Online"` or `"Nationwide (US)"` when there's no place.

A draft without `facts` isn't refused: LarkPoint fills in what the draft's own words say for sure (`autofacts.js`: names and
places earlier stories use, the date, the first sentence), and leaves out the rest. The answer shows what it filled in, with a
warning, and Review marks the card so the owner checks it. It follows later edits to the text until you send your own `facts`
with a `PATCH`; `"facts": null` goes back to LarkPoint's.

**`PATCH /api/bot/drafts/{id}`** with any of those fields: edits a draft this bot wrote, while it waits for review.

Drafts pass the same checks as the scheduled drafts runs (`draftrules.js`): 2 to 5 https sources from
at least 2 publishers, source 1 the article or document itself, each note saying which claim it supports, no shorteners
or search pages, a date no later than today and at most 14 days old, plain text with no links, at most one short quote,
neutral wording, and not a story the site covered in the last 90 days. A draft that fails gets 400 with the `problems`.

### corrections

**`GET /api/bot/corrections`**: this bot's proposals and what happened to them (`pending`, `applied` or `dismissed`).

**`POST /api/bot/corrections`** with:

- `story`: a public story's id
- `correction`: 20 to 600 characters for readers, saying what was wrong and what is right (no links)
- `sources`: 1 to 3 links that show it (`{"name", "url", "note"}`, https)
- `summary` (optional): the whole new summary, 80 to 2,000 characters, if the summary itself should change
- `reason` (optional): up to 500 characters for the owner

Nothing on the story changes until the owner presses **Apply** in **Review → Corrections**. Then the correction shows on
the story, dated that day, and on `/corrections`. At most 5 proposals can wait per story.

## What's logged

**Review → Bots → Activity** lists every call made with a known token, allowed or refused, and the owner's own changes
(tokens made or revoked, corrections applied or dismissed): when, which bot, what, on which story, draft, comment or
correction number, and the result. Calls turned away before they're read (a revoked or expired token, a missing scope,
over the call limit) are listed at most once a minute per token. A token revoked because it was sent in an address
shows as "Sent its token in an address, so the token was revoked". The log never holds a token, a request body or
an address.

The site's request log in Workers Logs (kept 7 days) has one line per call: the method, the
address without numbers (`/api/bot/stories/:id`), the status and the time taken. Cloudflare adds the full address
(numbers included) beside each line, but no headers, so never a token or an IP address. A call with a token in its
address writes no log line at all.

## If Cloudflare challenges a bot

If a bot gets an HTML page (status 403 or 503) instead of JSON, Cloudflare's security checks stopped it before it reached
the site. First check it sends a `User-Agent`. If it still happens (some cloud servers' addresses are treated as risky),
add one rule in the Cloudflare dashboard: **Security → WAF → Custom rules → Create rule**, when **URI Path** **starts
with** `/api/bot/`, action **Skip**, and skip **Browser Integrity Check** and **Security Level**. Tokens still protect
every bot address.

## For developers

`bot.js` (the API and the Review → Bots and Review → Corrections data), `migrations/0144_bots.sql` (tables `bot_tokens`,
`bot_audit` and `bot_corrections`), `draftrules.js` (the rules for drafts) and
`tests/bots.test.mjs`. The Worker sends `/api/bot/…` to `botApi` before any session or cookie is read.
