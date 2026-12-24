# LarkPoint uptime check

A small, separate Worker (`larkpoint-uptime`) that opens LarkPoint every 5 minutes and emails you when it stops
answering. It's free: it runs about 288 times a day and makes two small requests each time (plus two once an hour for the
share-picture check), well inside the free Workers and KV limits.

## What it checks

Each check opens two things a reader needs:

- **The home page** (`/`): it has to answer within 10 seconds, and the page has to be LarkPoint's (its title says
  LarkPoint). A parked-domain page or an error page counts as a failure.
- **The story list** (`/api/categories`): it has to answer with LarkPoint's tags, which means the story database works.

A failed request is tried once more after 5 seconds. The site only counts as **down** after 2 failed checks in a row
(5 to 10 minutes), so one slow moment never sends an email.

Once an hour, while the site is up, it also checks a **share picture**: it takes the newest story linked from the home
page and asks for its link-preview picture (`/og/story/<id>.png`, drawn by the `larkpoint-cards` Worker, see
[../cards/README.md](../cards/README.md)). A real PNG counts as working; a redirect to the site-wide picture means
the share-image Worker failed. This never sends an email (link previews still work, with the site-wide picture); it
shows in **Review → Site health** under **Share pictures**, with since when it has been working or failing.

## Emails

| When | Subject |
|---|---|
| The first check after it's deployed | LarkPoint uptime check is on |
| 2 failed checks in a row | LarkPoint is down |
| The first passing check after that | LarkPoint is back up (with how long it was down) |

At most 8 emails a day, in case the site keeps going down and up. A send that fails is tried again at the next check,
and **Review → Site health** says why it failed.

Emails go to the same address as the admin sign-in codes (`ADMIN_EMAIL_TO`), through the website's Worker (its
`OwnerAlert` entrypoint). Only other Workers in your Cloudflare account can use that entrypoint: it has no web address.

If the website's Worker itself is broken, it can't send the "down" email. To cover that too, give this Worker its own
copy of the two email secrets (optional):

```powershell
npx wrangler secret put RESEND_API_KEY --name larkpoint-uptime
```

```powershell
npx wrangler secret put ADMIN_EMAIL_TO --name larkpoint-uptime
```

With them set, it sends straight to Resend and only uses the website's Worker if that fails.

## Where to see it

LarkPoint → **Review → Site health**: up or down right now, the last check, the last 7 days (checks, how many passed,
average and slowest response time), the last 10 outages, the share-picture check and which version of the website's
Worker is running. If no check ran in the last 20 minutes, it warns that the uptime check itself may have stopped.

Other monitors can use `https://your-site.example/api/health`: it answers
`{"ok":true,"version":"…","deployed":"…","maintenance":false}` (status 200, never cached) when the site and its database
work, and `"ok":false` with status 503 when the database doesn't. `maintenance` is true while the "Short maintenance
happening" notice shows, from about 90 seconds before a deploy goes live until it's done. Nothing private is in it: the
version ID and deploy time are the ones Cloudflare lists under Deployments.

## Settings

- It writes to the website's own KV namespace, so **Review → Site health** can read it: put the `UPTIME` namespace's id in
  both `wrangler.json` and `uptime/wrangler.jsonc` (`npx wrangler kv namespace list` shows it).
- The address it checks is the `SITE_URL` secret. Set it to your site's address:

  ```powershell
  npx wrangler secret put SITE_URL --name larkpoint-uptime
  ```

- To pause it, change `"crons": ["*/5 * * * *"]` in `uptime/wrangler.jsonc` to `"crons": []` and commit to `main`.

## What's stored

Workers KV (`larkpoint-uptime`, one record): the current status, the last check, daily totals for 8 days, the last 20
outages and when the last email went out. No reader data, and not the email address.

## Files

- `src/check.js`: one check, the up/down decision, the email text and the summary for Review.
- `src/index.js`: the schedule, saving the record and sending the emails.
- `../mail.js`: the email sender shared with the website.
- Website side: `OwnerAlert` and the `uptime` part of `/api/queue` in `worker.js`, and **Review → Site health** in
  `public/app.js`.
- Tests: `tests/uptime.test.mjs`.
