// Year in Feathers: LarkPoint's year in review at /year/2026 (public/pages.js has the year, the address, the page's
// words and when it appears). Totals over the stories LarkPoint published that year, and the year's most-read stories
// in order. Like Most read, it never shows a view count, and nothing in it is about one reader: no usernames, accounts,
// reactions or comments.
//
// Counting it reads every story of the year and a month of view totals, so pages don't do it for each visitor: the
// 20-minute job (worker.js) counts it once an hour from an hour before the page appears, and keeps the result in
// app_state ("year:2026"). Just after midnight Pacific on January 1 it counts once more and keeps that copy for good,
// before the daily cleanup (3:41 AM Pacific) deletes the oldest view totals. The copy keeps the most-read stories' order,
// never their views. Until a copy exists (an admin's preview before then, or a local test), the page counts on the spot.
import {PUBLIC} from './readers.js';
import {pacificDay} from './views.js';
import {READ_MIN} from './popular.js';
import {LANGS} from './public/i18n.js';
import {YEAR, YEAR_REVEAL, tagPath} from './public/pages.js';

const HOUR = 3600, DAY = 86400;
export const YEAR_KEY = `year:${YEAR}`;
// A Pacific year: January 1 is always in standard time (UTC-8).
export const yearStart = year => Date.UTC(year, 0, 1, 8) / 1000;
export const YEAR_START = yearStart(YEAR), YEAR_END = yearStart(YEAR + 1);
// The 30 launch stories went up with the site on 2026-11-24 at 19:28:54 UTC, before publish times were stored
// (migrations/0060_auto_removal_settings_feedback.sql), so they count from then, not from their own news dates.
export const LAUNCH_AT = 1795548534;
const WHEN = `CASE WHEN s.reviewed_at>0 THEN s.reviewed_at WHEN s.created_at>0 THEN s.created_at ELSE ${LAUNCH_AT} END`;
// A story's sources, counted like the number on its card (worker.js SOURCE_COUNT).
export const SOURCE_COUNT = 'CASE WHEN json_valid(s.sources) THEN json_array_length(s.sources) ELSE 0 END';
// Every story LarkPoint published that year, including the ones that have since left the site. Pending and rejected
// drafts never count.
const IN_YEAR = `s.status='published' AND (${WHEN})>=?1 AND (${WHEN})<?2`;
// Each source's name once (whatever its capitals or the spaces around it), from the stories' source lists.
const SOURCE_NAME = `lower(trim(CASE WHEN j.type='object' THEN CASE WHEN json_type(j.value,'$.name')='text'
  THEN json_extract(j.value,'$.name') END END))`;
export const READ_KEPT = 20;    // the most-read stories kept, in order
export const READ_SHOWN = 10;   // the page lists the first ones of those still on the site
const SAVE = `INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value
  WHERE CASE WHEN json_valid(app_state.value) THEN coalesce(json_extract(app_state.value,'$.final'),0)=0 ELSE 1 END`;

// Everything the page shows, counted at t (unix seconds). After the year ends, the count is final.
export async function countYear(db, t) {
  const bounds = [YEAR_START, YEAR_END], days = [`${YEAR}-01-01`, `${YEAR}-12-31`];
  const [totals, names, tags, times, read, first] = await db.batch([
    db.prepare(`SELECT count(*) AS stories,coalesce(sum(${SOURCE_COUNT}),0) AS sources,
      coalesce(sum(coalesce(s.correction,'')<>''),0) AS corrections FROM stories s WHERE ${IN_YEAR}`).bind(...bounds),
    db.prepare(`SELECT count(DISTINCT ${SOURCE_NAME}) AS n FROM stories s
      JOIN json_each(CASE WHEN json_valid(s.sources) THEN s.sources ELSE '[]' END) j WHERE ${IN_YEAR}`).bind(...bounds),
    db.prepare(`SELECT s.category AS name,c.slug,coalesce(c.area,'us') AS area,count(*) AS n FROM stories s
      LEFT JOIN categories c ON c.name=s.category WHERE ${IN_YEAR} GROUP BY s.category ORDER BY n DESC,s.category`).bind(...bounds),
    db.prepare(`SELECT ${WHEN} AS at FROM stories s WHERE ${IN_YEAR}`).bind(...bounds),
    // The same rule as Most read (popular.js): at least READ_MIN views. Taken-down stories are left out.
    db.prepare(`SELECT v.story_id AS id FROM story_views v JOIN stories s ON s.id=v.story_id
      WHERE v.day>=?1 AND v.day<=?2 AND s.status='published' AND s.removed=0
      GROUP BY v.story_id HAVING sum(v.views)>=${READ_MIN} ORDER BY sum(v.views) DESC,v.story_id DESC LIMIT ${READ_KEPT}`).bind(...days),
    db.prepare('SELECT min(day) AS day FROM story_views WHERE day>=?1 AND day<=?2').bind(...days),
  ]);
  // The busiest news day: the Pacific day with the most new stories (the earlier one on a tie).
  const perDay = new Map();
  for (const {at} of times.results) perDay.set(pacificDay(at), (perDay.get(pacificDay(at)) || 0) + 1);
  let busiest = null;
  for (const [day, stories] of perDay) if (!busiest || stories > busiest.stories || (stories === busiest.stories && day < busiest.day)) busiest = {day, stories};
  const desks = {us: 0, ca: 0};
  for (const tag of tags.results) desks[tag.area === 'ca' ? 'ca' : 'us'] += tag.n;
  const top = tags.results[0], sum = totals.results[0] || {};
  return {year: YEAR, at: t, final: t >= YEAR_END,
    stories: sum.stories || 0, sources: sum.sources || 0, outlets: names.results[0]?.n || 0, corrections: sum.corrections || 0,
    languages: Object.keys(LANGS).length, desks, busiest,
    top: top ? {name: top.name, slug: top.slug || '', area: top.area, stories: top.n} : null,
    read: read.results.map(r => r.id), readFrom: first.results[0]?.day || null};
}

// The kept copy, or null.
export async function savedYear(db) {
  const row = await db.prepare('SELECT value FROM app_state WHERE key=?').bind(YEAR_KEY).first();
  try { const year = JSON.parse(row?.value ?? 'null'); return year?.year === YEAR ? year : null; } catch { return null; }
}

// The 20-minute job: counts the year once an hour from an hour before the page appears, and once more right after the
// year ends, which is kept for good (a later count never replaces it). Outside that time it does nothing.
export async function yearRun(env, {t}) {
  if (t < Math.min(YEAR_REVEAL - HOUR, YEAR_END) || t >= YEAR_END + 2 * DAY) return {counted: false};
  const saved = await savedYear(env.DB);
  if (saved?.final || (saved && t < YEAR_END && t - saved.at < HOUR - 300)) return {counted: false};
  const year = await countYear(env.DB, t);
  await env.DB.prepare(SAVE).bind(YEAR_KEY, JSON.stringify(year)).run();
  return {counted: true, final: year.final};
}

// What the page and /api/year show at t, or null while the page is hidden (before YEAR_REVEAL, from anyone but an
// unlocked admin). The most-read list keeps only stories still on the site, and each tag its page's address.
export async function yearPage(db, t, {admin = false} = {}) {
  const shown = t >= YEAR_REVEAL;
  if (!shown && !admin) return null;
  const {read, ...year} = await savedYear(db) ?? await countYear(db, t);
  const ids = Array.isArray(read) ? read.filter(Number.isInteger) : [];
  const rows = ids.length ? (await db.prepare(`SELECT s.id,s.title,s.category,c.slug,c.area FROM stories s
      LEFT JOIN categories c ON c.name=s.category WHERE s.id IN (SELECT value FROM json_each(?)) AND ${PUBLIC}`)
    .bind(JSON.stringify(ids)).all()).results : [];
  const byId = new Map(rows.map(r => [r.id, r]));
  return {...year, shown, hatched: pacificDay(LAUNCH_AT), next: YEAR + 1,
    top: year.top ? {...year.top, path: tagPath(year.top.slug, year.top.area)} : null,
    counted: ids.length > 0,
    read: ids.map(id => byId.get(id)).filter(Boolean).slice(0, READ_SHOWN)
      .map(r => ({id: r.id, title: r.title, category: r.category, path: tagPath(r.slug, r.area)}))};
}
