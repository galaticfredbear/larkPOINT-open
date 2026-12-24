// Scheduled Ko-fi posts on Bluesky: an optional "support LarkPoint" post on LarkPoint's Bluesky account once or twice a
// day, around midday (11 AM to 1 PM Pacific) and in the late afternoon (4 to 6 PM), at least 4 hours apart and never in
// the morning or at night. Each day's times are picked once and vary a little from day to day, leaning toward the hours
// when the account's own posts get the most likes, reposts and replies (once there are enough to tell). The wording
// comes from KOFI_POOL: the day's two posts never match, and none repeats within 2 weeks. Every post ends with the full
// Ko-fi address, marked as a link, and has a link card with Ko-fi's own title, description and picture, read through
// Bluesky's card service (cardyb.bsky.app, the one the Bluesky app uses), since Ko-fi turns automated visitors away.
// Off until the owner turns it on in Review → Post to Bluesky. blueskyauto.js sends them, through the same gap as story
// posts, so the two never collide.
//
// The same module has the language posts' wording: once a story's translations are approved (translations.js), its
// Spanish, Portuguese and Chinese versions go out on Bluesky one after another, each saying it's a Claude translation
// and linking that language's page (?lang=es, read by public/i18n.js).
import {KOFI_URL} from './public/pages.js';
import {graphemes, BSKY_LIMIT, shownUrl} from './bluesky.js';

export const KOFI_KEY = 'bluesky:kofi';            // app_state: {mode, windows}, chosen in Review
export const KOFI_DAY_KEY = 'bluesky:kofi-day';    // app_state: {day, plan}, today's times, picked at the day's first run
export const KOFI_MODES = ['off', 'once', 'twice'];
export const KOFI_WINDOWS = [[11 * 60, 13 * 60], [16 * 60, 18 * 60]];   // minutes after midnight, Pacific time
export const KOFI_EARLIEST = 10 * 60, KOFI_LATEST = 19 * 60;          // never in the morning or at night
export const KOFI_APART = 4 * 60;                                     // minutes between the day's two posts, at least
export const KOFI_LATE = 30;            // minutes after its window a post may still go out (posting was paused, say)
export const KOFI_NO_REPEAT_DAYS = 14;
export const DEFAULT_KOFI = {mode: 'off', windows: KOFI_WINDOWS};

// The wording. Neutral and honest: support is optional, it helps pay for hosting, and the news stays free either way.
// The full Ko-fi address goes after each one (kofiText). Twice a day for 2 weeks needs at least 28.
export const KOFI_POOL = [
  'LarkPoint is free to read, with no paywall. If it helps you, you can chip in on Ko-fi to help pay for hosting. Completely optional: every story stays free either way.',
  'Running a news site costs money every month: hosting, tools and the database. If you\'d like to help cover it, LarkPoint has a Ko-fi page. Thank you for reading, whether you give or not.',
  'No paywall and no account needed: LarkPoint stays free for everyone. If you want to help keep it that way, here\'s our Ko-fi.',
  'Support is optional and never changes what a story says. If you\'d like to help with hosting costs, you can do it on Ko-fi.',
  'If LarkPoint saved you from a confusing headline today, you can say thanks on Ko-fi. It helps pay for hosting. Reading stays free either way.',
  'LarkPoint is a small, independent news site. Readers who want to help with server costs can chip in on Ko-fi. No pressure.',
  'Every LarkPoint story links to its sources and is free to read. If you\'d like to help keep the lights on, you can support us on Ko-fi.',
  'A quick note: LarkPoint has a Ko-fi page for anyone who wants to help pay for hosting. It\'s entirely optional, and the news stays free.',
  'Like plain-language news without a paywall? You can help keep LarkPoint running on Ko-fi. It helps pay for hosting.',
  'LarkPoint doesn\'t sell your data or lock stories behind a paywall. If you\'d like to support it, Ko-fi is the way. Thanks for reading!',
  'Chipping in on Ko-fi helps cover LarkPoint\'s hosting and tools. It\'s never required: everything on the site stays free to read.',
  'Free to read, sourced, and in plain language. If LarkPoint is useful to you, you can support it on Ko-fi. Optional, always.',
  'Hosting a news site isn\'t free, but reading LarkPoint is. If you want to help with the costs, there\'s a Ko-fi page.',
  'Thanks for reading LarkPoint. If you\'d like to help pay for the servers that keep it online, you can chip in on Ko-fi.',
  'LarkPoint is kept going by readers who choose to chip in. If you\'d like to be one of them, here\'s the Ko-fi page. No pressure at all.',
  'One small ask today: if LarkPoint has been useful, a Ko-fi tip helps with hosting. If not, keep reading for free!',
  'Want to support independent, plain-language news? LarkPoint\'s Ko-fi helps pay for hosting. Giving never changes what a story says.',
  'Ko-fi tips help keep LarkPoint online and free for everyone. Totally optional, always appreciated.',
  'Reading LarkPoint costs nothing and never will. Running it costs a little. If you\'d like to help, here\'s our Ko-fi.',
  'Shared a LarkPoint story this week? Thank you! If you\'d also like to help with hosting, you can do that on Ko-fi.',
  'LarkPoint keeps the news free: no paywall, no account required. A Ko-fi tip helps cover the hosting bill, if you\'d like.',
  'Support on Ko-fi goes toward LarkPoint\'s hosting and tools. It\'s optional, and the site stays free either way.',
  'A reminder that LarkPoint has a Ko-fi page. Any support helps with hosting. Thank you for reading!',
  'News without the paywall: that\'s the idea behind LarkPoint. If you\'d like to help keep it going, you can support it on Ko-fi.',
  'What happened, what\'s still unclear, and the sources: free on LarkPoint. If that\'s worth something to you, there\'s a Ko-fi.',
  'LarkPoint has no paywall. If you\'d like to help pay for hosting, you can leave a tip on Ko-fi.',
  'If you read LarkPoint often and want to give something back, a Ko-fi tip helps with hosting. Reading is free regardless.',
  'Every reader gets the same free news, whether they give or not. If you\'d like to help with costs, there\'s our Ko-fi.',
  'LarkPoint runs on a small budget. If you\'d like to help with hosting, Ko-fi is the place. Thanks for being here!',
  'Plain-language news, free for everyone. LarkPoint\'s Ko-fi is there if you want to help with the hosting bill.',
  'Thank you to everyone who reads, shares and sends corrections. If you\'d also like to help with hosting, there\'s a Ko-fi page.',
  'No ask is too small, and none is required: if you\'d like to help LarkPoint stay online, you can chip in on Ko-fi.',
];
export const kofiText = body => `${body}\n\n${KOFI_URL}`;

// The card when Bluesky's card service doesn't answer: plain words, no picture.
export const KOFI_CARD_FALLBACK = {title: 'Support LarkPoint on Ko-fi', description: 'LarkPoint is free to read. If you\'d like, you can help pay for its hosting on Ko-fi.'};
export const CARDYB = 'https://cardyb.bsky.app/v1/extract';
const CARD_IMAGE = /^https:\/\/cardyb\.bsky\.app\/v1\/image\?/;
export const THUMB_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const THUMB_MAX = 1000000;   // Bluesky's limit for a link card's picture, in bytes

// ---- The settings, as Review saves them. Null when they're fine; otherwise what's wrong, in plain words.
export function kofiProblem({mode, windows} = {}) {
  if (!KOFI_MODES.includes(mode)) return 'Choose off, once a day or twice a day.';
  if (!Array.isArray(windows) || windows.length !== 2) return 'Choose two time windows.';
  for (const w of windows) {
    if (!Array.isArray(w) || w.length !== 2 || !w.every(Number.isInteger)) return 'Choose a start and an end for each window.';
    if (w[0] < KOFI_EARLIEST || w[1] > KOFI_LATEST) return 'Keep the windows between 10 AM and 7 PM Pacific, never in the morning or at night.';
    if (w[1] - w[0] < 30) return 'Each window needs at least 30 minutes.';
  }
  if (mode === 'twice' && (windows[1][0] <= windows[0][0] || windows[1][1] - windows[0][0] <= KOFI_APART))
    return 'The second window has to come later, with room for the two posts to be at least 4 hours apart.';
  return null;
}
export function kofiSettings(value) {
  let s = null;
  try { s = typeof value === 'string' ? JSON.parse(value) : value; } catch { s = null; }
  return s && !kofiProblem(s) ? {mode: s.mode, windows: s.windows} : DEFAULT_KOFI;
}

// ---- Pacific time. {day: 'YYYY-MM-DD', minute: minutes after midnight} for a unix time, and back.
const PT = new Intl.DateTimeFormat('en-US', {timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
export function pacific(t) {
  const p = Object.fromEntries(PT.formatToParts(new Date(t * 1000)).map(x => [x.type, x.value]));
  return {day: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute)};
}
const dayNumber = day => Date.UTC(...day.split('-').map((v, i) => Number(v) - (i === 1 ? 1 : 0))) / 86400000;
export function pacificTime(day, minute) {
  let t = dayNumber(day) * 86400 + minute * 60 + 8 * 3600;   // a first guess at Pacific standard time, then corrected (daylight time)
  for (let i = 0; i < 2; i++) {
    const p = pacific(t);
    t -= ((dayNumber(p.day) - dayNumber(day)) * 1440 + p.minute - minute) * 60;
  }
  return t;
}
export const clockText = minute => {
  const h = Math.floor(minute / 60), m = minute % 60;
  return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`;
};

// A random number from 0 up to 1 that's the same every time for the same day (so a day's plan never changes during the day).
export function seeded(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}
// The day's times: one in each window (one only, once a day), at least 4 hours apart. weights (from engagementByHour)
// make the better hours likelier: at most three times as likely as the weakest, so the times still vary.
export function planDay(day, {mode, windows}, weights = null) {
  if (mode === 'off') return [];
  const random = seeded(day);
  const pick = ([from, to]) => {
    const hours = [];
    for (let h = Math.floor(from / 60); h * 60 < to; h++) hours.push(h);
    const w = hours.map(h => 1 + (weights?.[h] || 0));
    let r = random() * w.reduce((a, b) => a + b, 0), i = 0;
    while (i < hours.length - 1 && r >= w[i]) { r -= w[i]; i++; }
    const lo = Math.max(from, hours[i] * 60), hi = Math.min(to, hours[i] * 60 + 60);
    return lo + Math.floor(random() * (hi - lo));
  };
  const [w1, w2] = windows;
  if (mode === 'once') return [{slot: 'a', minute: pick(w1), end: w1[1]}];
  const a = pick([w1[0], Math.min(w1[1], w2[1] - KOFI_APART)]);
  const b = pick([Math.max(w2[0], a + KOFI_APART), w2[1]]);
  return [{slot: 'a', minute: a, end: w1[1]}, {slot: 'b', minute: b, end: w2[1]}];
}
// Engagement by hour of day (Pacific) from the account's latest posts (Bluesky's public feed): likes, replies and quotes,
// reposts twice. Null until at least 10 posts can tell; otherwise each hour's weight, 0 for the weakest up to 2.
export function engagementByHour(feed) {
  const sums = {}, counts = {};
  for (const item of Array.isArray(feed) ? feed : []) {
    const post = item?.post;
    if (!post || item.reason) continue;
    const at = Date.parse(post.record?.createdAt || post.indexedAt || '');
    if (!at) continue;
    const hour = Math.floor(pacific(at / 1000).minute / 60);
    sums[hour] = (sums[hour] || 0) + (post.likeCount || 0) + 2 * (post.repostCount || 0) + (post.replyCount || 0) + (post.quoteCount || 0);
    counts[hour] = (counts[hour] || 0) + 1;
  }
  const hours = Object.keys(counts);
  if (hours.reduce((n, h) => n + counts[h], 0) < 10) return null;
  const average = Object.fromEntries(hours.map(h => [h, sums[h] / counts[h]]));
  const best = Math.max(...Object.values(average));
  return best > 0 ? Object.fromEntries(hours.map(h => [h, Math.round(200 * average[h] / best) / 100])) : null;
}
// The wording for a post: one not used in the last 2 weeks and not today; if the pool ever ran out, any but today's.
export function pickText(recent = [], today = [], random = Math.random, pool = KOFI_POOL) {
  const fresh = pool.filter(p => !recent.includes(p) && !today.includes(p));
  const choices = fresh.length ? fresh : pool.filter(p => !today.includes(p));
  return choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))];
}

// ---- The card: Ko-fi's own title, description and picture, as Bluesky's card service reads the page.
export async function kofiCard(fetchFn) {
  try {
    const r = await fetchFn(`${CARDYB}?url=${encodeURIComponent(KOFI_URL)}`, {signal: AbortSignal.timeout(8000)});
    const c = r.ok ? await r.json() : null;
    if (!c || c.error || !c.title) return {...KOFI_CARD_FALLBACK, image: null};
    let image = null;
    if (CARD_IMAGE.test(String(c.image || ''))) {
      try {
        const i = await fetchFn(c.image, {signal: AbortSignal.timeout(8000)});
        const type = (i.headers.get('Content-Type') || '').split(';')[0].trim();
        const data = i.ok && THUMB_TYPES.includes(type) ? new Uint8Array(await i.arrayBuffer()) : null;
        if (data && data.length > 0 && data.length <= THUMB_MAX) image = {data, type};
      } catch { /* the card without its picture */ }
    }
    return {title: String(c.title).slice(0, 300), description: String(c.description || KOFI_CARD_FALLBACK.description).slice(0, 600), image};
  } catch { return {...KOFI_CARD_FALLBACK, image: null}; }
}
const enc = new TextEncoder();
const bytes = text => enc.encode(text).length;
// The post: the text with the full Ko-fi address marked as a link (Bluesky counts where it is in UTF-8 bytes), and
// the link card. English, like the site's own posts.
export function kofiRecord({text, title, description, thumb, createdAt}) {
  const at = text.lastIndexOf(KOFI_URL);
  const facets = at < 0 ? [] : [{index: {byteStart: bytes(text.slice(0, at)), byteEnd: bytes(text.slice(0, at)) + bytes(KOFI_URL)},
    features: [{$type: 'app.bsky.richtext.facet#link', uri: KOFI_URL}]}];
  return {$type: 'app.bsky.feed.post', text, createdAt, langs: ['en'], facets,
    embed: {$type: 'app.bsky.embed.external', external: {uri: KOFI_URL, title, description, ...(thumb ? {thumb} : {})}}};
}

// ---- Language posts: Spanish, Portuguese, then Chinese, each saying it's a Claude translation (the same words as
// the story page's note, public/i18n/*.json; a test keeps them equal) and linking that language's page.
export const LANG_POSTS = ['es', 'pt', 'zh'];
export const LANG_LABELS = {
  es: 'Traducido por Claude (una IA) del original en inglés.',
  pt: 'Traduzido por Claude (uma IA) do original em inglês.',
  zh: '由 Claude（人工智能）译自英文原文。'};
export const langUrl = (base, id, lang) => `${base}/story/${id}?lang=${lang}`;
export function langPostText(title, url, lang) {
  const tail = `\n\n${LANG_LABELS[lang]}\n${shownUrl(url)}`;
  let head = [...new Intl.Segmenter().segment(String(title).trim())].map(s => s.segment);
  while (head.length && graphemes(head.join('') + tail) > BSKY_LIMIT) head = [...head.slice(0, -2), '…'];
  return head.join('') + tail;
}
