// Year in Feathers on Bluesky (sent by blueskyauto.js). Once the page has appeared (YEAR_REVEAL in public/pages.js) and
// its numbers are counted (yearinfeathers.js keeps them in app_state), the first run from 10:00 AM Pacific on Dec 31
// sends one post in each language, one right after another: English, then Spanish, Portuguese and Chinese. The words
// are the X post's (xdrafts.js, 'year-in-feathers'), so the two accounts never say different things, and each post
// links its language's page (?lang=). If automatic posting is off then, they go out once it's back on, until Jan 8,
// when most of the year's most-read stories have left the site. Each language goes out once (bluesky_posts, kind
// 'about', ref 'year:2026').
import {YEAR, YEAR_PATH, YEAR_REVEAL} from './public/pages.js';
import {X_DRAFTS} from './xdrafts.js';
import {shownUrl} from './bluesky.js';
import {YEAR_KEY, yearCardReady} from './cards/src/yearcard.js';

export const YEAR_POST_REF = `year:${YEAR}`;
export const YEAR_POST_ID = 'year-in-feathers';                   // the X post (xdrafts.js) whose words these are
export const YEAR_POST_AT = YEAR_REVEAL + 4 * 3600;                // Dec 31 at 10:00 AM Pacific, 4 hours after the page appears
export const YEAR_POST_UNTIL = Date.UTC(YEAR + 1, 0, 8, 8) / 1000;  // Jan 8 at midnight Pacific, like the X post 'year-most-read'
export const YEAR_POST_LANGS = ['en', 'es', 'pt', 'zh'];
// The link card's title and line in each language. The titles are Year in Feathers' own (public/i18n, tests check).
export const YEAR_CARD_TEXT = {
  en: {title: `Year in Feathers ${YEAR}`, description: 'LarkPoint\'s year in numbers.'},
  es: {title: `El año en plumas ${YEAR}`, description: 'El año de LarkPoint en números.'},
  pt: {title: `O ano em penas ${YEAR}`, description: 'O ano do LarkPoint em números.'},
  zh: {title: `${YEAR} 羽毛年鉴`, description: 'LarkPoint 这一年的数字。'},
};

export const yearUrl = (base, lang) => `${base}${YEAR_PATH}${lang === 'en' ? '' : `?lang=${lang}`}`;
// The X post's words, ending with this language's link in place of the plain one.
const PLAIN_LINK = new RegExp(`larkpointnews\\.com${YEAR_PATH.replace(/\//g, '\\/')}$`);
export function yearPostText(lang, url) {
  const words = X_DRAFTS.find(p => p.id === YEAR_POST_ID)?.[lang];
  if (!words || !PLAIN_LINK.test(words)) throw new Error(`xdrafts.js has no ${lang} '${YEAR_POST_ID}' post ending with its link`);
  return words.replace(PLAIN_LINK, shownUrl(url));
}
// Whether the year's numbers are counted (the kept copy the page and its picture show).
async function counted(db) {
  try { return yearCardReady(JSON.parse((await db.prepare('SELECT value FROM app_state WHERE key=?').bind(YEAR_KEY).first())?.value || 'null')); }
  catch { return false; }
}
// Whether the posts may go out at t: between YEAR_POST_AT and YEAR_POST_UNTIL, and only once the numbers are counted.
export async function yearReady(db, t) {
  return t >= YEAR_POST_AT && t < YEAR_POST_UNTIL && await counted(db);
}
const ROWS_SQL = "SELECT id,lang,status,next_try_at,text,rkey,attempts,link,posted_at,error FROM bluesky_posts WHERE kind='about' AND ref=?";
// The languages to send now, in order, with their rows (a failed try whose time has come). A try waiting for its
// time holds back the languages after it, so they always go out in order; one Bluesky refused for good is passed over.
export async function yearDue(db, t) {
  if (!await yearReady(db, t)) return null;
  const rows = (await db.prepare(ROWS_SQL).bind(YEAR_POST_REF).all()).results, langs = [];
  for (const lang of YEAR_POST_LANGS) {
    const row = rows.find(r => r.lang === lang);
    if (!row) { langs.push({lang, row: null}); continue; }
    if (row.status !== 'failed') continue;
    if (row.next_try_at && row.next_try_at <= t) langs.push({lang, row});
    else if (row.next_try_at) break;
  }
  return langs.length ? langs : null;
}
// For Review: when they go out, whether the numbers are counted, and how each language went.
export async function yearView(db, t) {
  const rows = (await db.prepare(ROWS_SQL).bind(YEAR_POST_REF).all()).results;
  return {at: YEAR_POST_AT, until: YEAR_POST_UNTIL, counted: await counted(db), late: t >= YEAR_POST_UNTIL,
    posts: YEAR_POST_LANGS.map(lang => {
      const r = rows.find(x => x.lang === lang);
      return {lang, status: r?.status || null, link: r?.link || null, at: r?.posted_at || null, error: r?.error || null};
    })};
}
