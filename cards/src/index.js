// LarkPoint share images: a separate Worker that answers https://larkpointnews.com/og/story/<id>.png with a picture of
// that story's headline, for link previews on X, Facebook, Bluesky, chat apps and the like, /og/year/2026.png with
// Year in Feathers' numbers (yearcard.js) once that page has appeared, and /og/slides/<id>-<1 to 3>.png with a story's
// three tall slides (slides.js) for Review → Slides. Each picture is drawn once per headline (or set of numbers, or
// story text) and kept in Cloudflare's cache. Anything missing or failing sends the site-wide /og-card.jpg instead.
// tools/deploy.mjs deploys it with the website on every push to main. Details: README.md here.
import {initWasm, Resvg} from '@resvg/resvg-wasm';
import wasm from '@resvg/resvg-wasm/index_bg.wasm';
import serif from '../fonts/LiberationSerif-Regular.ttf';
import sans from '../fonts/LiberationSans-Bold.ttf';
import {PUBLIC_STORY, WIDTH, cardSvg, cardVersion} from './card.js';
import {YEAR_CARD_PATH, YEAR_KEY, yearCardReady, yearCardSvg, yearCardVersion} from './yearcard.js';
import {SLIDE_PATH, SLIDE_WIDTH, slidePath, slideSvg, slidesVersion} from './slides.js';
import {YEAR_REVEAL} from '../../public/pages.js';
import {fontMetrics} from './metrics.js';
import {encodePng, opaque} from './png.js';
import {logError} from '../../logs.js';

const CARD_PATH = /^\/og\/story\/([1-9]\d{0,11})\.png$/;

let ready = null;
function setup() {
  ready ??= initWasm(wasm).then(() => ({
    buffers: [new Uint8Array(serif), new Uint8Array(sans)],
    metrics: {serif: fontMetrics(serif), sans: fontMetrics(sans)},
  })).catch(error => { ready = null; throw error; });
  return ready;
}

export const render = story => draw(metrics => cardSvg(story, metrics));
// Draws a picture's SVG at its own width (the share pictures' 1200 unless told otherwise).
async function draw(svgOf, width = WIDTH) {
  const {buffers, metrics} = await setup();
  const resvg = new Resvg(svgOf(metrics), {
    fitTo: {mode: 'width', value: width},
    font: {fontBuffers: buffers, defaultFontFamily: 'Liberation Sans', serifFamily: 'Liberation Serif', sansSerifFamily: 'Liberation Sans'},
    shapeRendering: 2, textRendering: 1,
  });
  try {
    const image = resvg.render();
    // The smaller encoder for opaque pictures (all cards are); anything else keeps resvg's own PNG.
    try {
      const pixels = image.pixels;
      return opaque(pixels) ? encodePng(pixels, image.width, image.height) : image.asPng();
    } finally { image.free(); }
  } finally {
    resvg.free();
  }
}

const HEADERS = {
  'Content-Type': 'image/png',
  'Cache-Control': 'public, max-age=86400',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'",
};

// Cache Shield (Dec 19, 2026): this Worker has Workers Cache on (wrangler.jsonc "cache"), so Cloudflare keeps each answer
// in front of the Worker for as long as Cache-Control says and serves repeats without running it (no database read, no
// drawing). An address whose ?v= is the picture's current version can be kept for an hour (an edit makes a new ?v=, and
// a takedown is gone within the hour); any other address (no ?v=, or an old one) only for 5 minutes, so it catches up.
export const CARD_KEEP = 3600, OTHER_KEEP = 300;
export const cardCacheControl = (url, key) =>
  `public, max-age=${url.searchParams.get('v') === new URL(key.url).searchParams.get('v') ? CARD_KEEP : OTHER_KEEP}`;

// The site-wide picture, for anything this Worker can't draw.
const siteCard = url => new Response(null, {status: 302, headers: {Location: url.origin + '/og-card.jpg', 'Cache-Control': 'public, max-age=300'}});

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, {status: 405, headers: {Allow: 'GET, HEAD'}});
    const match = CARD_PATH.exec(url.pathname), year = url.pathname === YEAR_CARD_PATH, slide = SLIDE_PATH.exec(url.pathname);
    if (!match && !year && !slide) return new Response('Not found', {status: 404, headers: {'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=300'}});
    try {
      const card = year ? await yearCard(env, url) : slide ? await slideCard(env, url, Number(slide[1]), Number(slide[2]))
        : await storyCard(env, url, Number(match[1]));
      if (!card) return siteCard(url);
      let res = await caches.default.match(card.key);
      if (!res) {
        res = new Response(await draw(card.svg, card.width), {headers: {...HEADERS, 'Cache-Control': `public, max-age=${card.keep}`}});
        ctx.waitUntil(caches.default.put(card.key, res.clone()));
      }
      const headers = new Headers(res.headers);
      for (const [name, value] of Object.entries(HEADERS)) headers.set(name, value);
      headers.set('Cache-Control', cardCacheControl(url, card.key));
      return new Response(req.method === 'HEAD' ? null : res.body, {status: 200, headers});
    } catch (error) {
      console.error('Share image failed:', logError(error));
      return siteCard(url);
    }
  },
};

// Each card is cached by what it shows, whatever ?v= the visitor sent, so made-up addresses can't fill the cache.
async function storyCard(env, url, id) {
  const story = await env.DB.prepare(`SELECT s.id,s.title,s.category FROM stories s WHERE s.id=? AND ${PUBLIC_STORY}`).bind(id).first();
  return story && {key: new Request(`${url.origin}/og/story/${story.id}.png?v=${cardVersion(story)}`), keep: 2592000,
    svg: metrics => cardSvg(story, metrics)};
}
// One of a public story's three tall slides (slides.js), with the same rule as the share picture: anything that isn't
// public gets the site-wide picture, which Review never saves as a slide.
async function slideCard(env, url, id, n) {
  const story = await env.DB.prepare(`SELECT s.id,s.title,s.category,s.date,s.summary,s.unclear,s.sources FROM stories s WHERE s.id=? AND ${PUBLIC_STORY}`)
    .bind(id).first();
  return story && {key: new Request(`${url.origin}${slidePath(story.id, n)}?v=${slidesVersion(story)}`), keep: 2592000, width: SLIDE_WIDTH,
    svg: metrics => slideSvg(story, n, metrics)};
}
// Year in Feathers: nothing before the page appears, then the year's kept numbers (an hour's worth until they're final).
async function yearCard(env, url) {
  if (Date.now() / 1000 < YEAR_REVEAL) return null;
  const row = await env.DB.prepare('SELECT value FROM app_state WHERE key=?').bind(YEAR_KEY).first();
  let year = null;
  try { year = JSON.parse(row?.value ?? 'null'); } catch { /* the site-wide picture */ }
  return yearCardReady(year) && {key: new Request(`${url.origin}${YEAR_CARD_PATH}?v=${yearCardVersion(year)}`), keep: year.final ? 2592000 : 3600,
    svg: metrics => yearCardSvg(year, metrics)};
}
