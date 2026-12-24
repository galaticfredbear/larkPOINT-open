# LarkPoint share pictures

A small, separate Worker (`larkpoint-cards`) that draws each story's link-preview picture. When someone shares
`https://your-site.example/story/123` on X, Facebook, Bluesky, Discord, iMessage and the like, the preview shows a
1200 × 630 picture with the LarkPoint name, the story's tag and its headline, in the same look as the site-wide
picture (`public/og-card.jpg`).

## How it works

- Story pages point their preview picture (`og:image`) at `/og/story/<id>.png?v=<code>`. The code changes when the
  headline or tag changes, so apps that keep old previews fetch the new picture.
- This Worker answers every address under `https://your-site.example/og/` (its route, in `wrangler.jsonc`). It reads
  the story's title and tag from the site's database, but only for a public story: drafts, removed and expired stories
  get the site-wide picture instead (a redirect to `/og-card.jpg`), so a preview never shows anything that isn't
  public. No reader data is read.
- A picture is drawn once per headline and kept in Cloudflare's cache, so most requests just send the saved copy.
  Drawing one takes well under a second.
- If anything goes wrong (the database, the drawing), the site-wide picture is sent instead. If this Worker isn't
  deployed or its route is missing, the website's own Worker sends the site-wide picture for `/og/` addresses.
- Year in Feathers (`/year/2026`) has its own picture at `/og/year/2026.png`: three of the year's totals (stories,
  sources, languages), read from the copy of the year's numbers the website keeps (`yearinfeathers.js`). Before the
  page appears (`YEAR_REVEAL` in `public/pages.js`), or while there's no kept copy, it's the site-wide picture. Until
  the year's numbers are final, each picture is cached for an hour, so new numbers show within the hour. English only:
  the fonts have no Chinese characters.
- Story slides (`/og/slides/<id>-<1 to 3>.png`): three 1080 × 1350 pictures per story for Instagram, Threads, TikTok
  photo posts and Facebook, listed in the website's **Review → Slides** (`carousel.js`) for the owner to post by hand:
  1 What happened (the tag, the date, the headline and as many whole sentences of "What happened" as fit), 2 What
  remains unclear, and 3 Sources (each one's name and the site its link is on). The same rule as the previews: public
  stories only, and anything else gets the site-wide picture, which Review never saves as a slide. Each slide is drawn
  once per version of the story's text (`?v=` from `slidesVersion`) and cached for 30 days. English only, like the rest.

## Cost

It needs **Workers Paid**: drawing a picture takes more processing time than the free plan allows (10 ms per request).
Without it, previews use the site-wide picture.

## Deploying

`npm run deploy -- --extras` deploys it with the website. If its deploy fails (for example, if the
Workers Builds token can't add the route), the build log shows a warning and the website deploy still goes through.

Put your own domain in the route (`routes` in `wrangler.jsonc`) first. To let **Review → Slides** draw through it too, add
`"services": [{"binding": "CARDS", "service": "larkpoint-cards"}]` to the website's `wrangler.json` once it's deployed.

## Fonts

The pictures use Liberation Serif Regular and Liberation Sans Bold (version 2.1.5), bundled unmodified from the
Liberation Fonts project under the SIL Open Font License 1.1. The license and copyright notices are in
[fonts/OFL.txt](fonts/OFL.txt). The drawing is done by [resvg](https://github.com/linebender/resvg) (the
`@resvg/resvg-wasm` package, Mozilla Public License 2.0).

## Files

- `src/card.js`: the picture's layout and the night sky every picture shares (pure code, tested in `tests/cards.test.mjs`)
- `src/yearcard.js`: Year in Feathers' picture, in the same frame (also tested there)
- `src/slides.js`: the three tall story slides, in the same sky (tested in `tests/carousel.test.mjs`)
- `src/metrics.js`: reads character widths from the font files, so headlines can be wrapped into lines
- `src/index.js`: the Worker (database lookup, cache, drawing, fallbacks)
