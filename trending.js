// "Most read this week" on the news desk: the public stories real readers opened most over the last 7 Pacific days,
// from the anonymous daily view totals (views.js). Only the order is ever sent, never a number. The strip shows once
// enough stories have been read for the order to mean something, and each copy of the Worker works the list out again
// at most every 10 minutes. Stories the reader hid are left out, and each story is checked as public on every request.
import {lastDays, VIEWS_SHOWN_DAYS} from './views.js';
import {PUBLIC} from './readers.js';

export const TRENDING_SHOWN = 5;
export const TRENDING_MIN_VIEWS = 3;     // a story needs this many views in the week to be listed
export const TRENDING_MIN_STORIES = 3;   // and the strip needs this many such stories to show at all
export const TRENDING_EVERY = 10 * 60;   // seconds between recounts in each copy of the Worker
const SPARE = 10;                         // extra stories kept, so hiding a few still leaves 5

// The week's most read public stories, most views first (the newer story first on a tie). Story numbers only.
export const TRENDING_SQL = `SELECT v.story_id AS id FROM story_views v JOIN stories s ON s.id=v.story_id
  WHERE v.day>=? AND ${PUBLIC} GROUP BY v.story_id HAVING sum(v.views)>=${TRENDING_MIN_VIEWS}
  ORDER BY sum(v.views) DESC,v.story_id DESC LIMIT ${TRENDING_SHOWN + SPARE}`;

let cache = {at: -Infinity, ids: []};
export const forgetTrending = () => { cache = {at: -Infinity, ids: []}; };

// The week's list for everyone (story numbers in order), or [] until there's enough to show.
export async function trendingIds(env, t) {
  if (t - cache.at < TRENDING_EVERY && t >= cache.at) return cache.ids;
  const rows = (await env.DB.prepare(TRENDING_SQL).bind(lastDays(t, VIEWS_SHOWN_DAYS).at(-1)).all()).results;
  cache = {at: t, ids: rows.length >= TRENDING_MIN_STORIES ? rows.map(r => r.id) : []};
  return cache.ids;
}

// The strip for one reader: id, title and tag of up to 5 stories, in order. userId leaves out what a signed-in reader
// hid; hidden (story id -> reaction) does the same for a browser's temporary reactions.
export async function trending(env, {t, userId = '', hidden = new Map()}) {
  const ids = await trendingIds(env, t);
  if (!ids.length) return [];
  const rows = (await env.DB.prepare(`SELECT s.id,s.title,s.category FROM stories s
    LEFT JOIN reactions r ON r.story_id=s.id AND r.user_id=?
    WHERE s.id IN (${ids.map(() => '?').join(',')}) AND ${PUBLIC} AND coalesce(r.reaction,'')<>'hidden'`).bind(userId, ...ids).all()).results;
  const found = new Map(rows.map(s => [s.id, s]));
  return ids.map(id => found.get(id)).filter(s => s && hidden.get(s.id) !== 'hidden').slice(0, TRENDING_SHOWN)
    .map(({id, title, category}) => ({id, title, category}));
}
