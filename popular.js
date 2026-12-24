// "Popular right now": every 4 hours the Worker takes a snapshot of reader interest (pulse.js). That covers Google's
// trending searches, Google News' top stories and how many outlets carry each, and what news outlets and big YouTubers
// post and get views on. It adds Wikipedia's most-read pages, Bluesky's trending topics, Hacker News, and what
// LarkPoint's own readers opened and liked most (orders only, never numbers). Snapshots are kept 14 days, so Review >
// Popular now and the drafts runs (/api/pulse, the drafts tool) can see what's rising. Signals for
// choosing what to cover, never sources.
import {YOUTUBE_CHANNELS, TRENDS_FEED, TRENDS_FEED_CA, mergeTrends, NEWS_FEEDS, BLUESKY_TRENDS, HN_FRONT, PULSE_AGENT, youtubeFeed, wikiTop,
  parseTrendsRss, parseYouTubeFeed, parseNewsRss, parseWikiTop, parseBluesky, parseHn, buildPulse, OUTLET_FEEDS, NEWS_FEEDS_ENOUGH,
  parseOutletRss, groupOutletStories} from './pulse.js';
import {PUBLIC} from './readers.js';
import {lastDays} from './views.js';

export const SNAPSHOT_EVERY = 4 * 3600;       // seconds: one snapshot in each 4-hour slot (00:00, 04:00... UTC)
export const SNAPSHOT_KEPT_DAYS = 14;
export const SNAPSHOT_HOURS = 24;             // how far back each snapshot looks
export const READ_MIN = 3;                    // a story needs this many views (or likes) to be listed, like "Most read"
export const LIKED_MIN = 2;
export const slotOf = t => Math.floor(t / SNAPSHOT_EVERY);
const KEEP = {wanted: 15, covered: 10, stories: 20, keywords: 40, videos: 10, wiki: 10, social: 10};

// One page's text, or null; a source that is slow or refuses is simply missing from that snapshot.
// When `why` is given, a refusal adds its reason to it: the HTTP status ("503"), or the error's name ("TimeoutError").
async function getText(fetchFn, url, why) {
  try {
    const res = await fetchFn(url, {headers: {'User-Agent': PULSE_AGENT, Accept: 'application/rss+xml, application/xml, application/json, text/xml, */*'},
      redirect: 'follow', signal: AbortSignal.timeout(10000)});
    if (res.ok) return await res.text();
    why?.push(String(res.status));
    return null;
  } catch (e) { why?.push(e?.name || 'Error'); return null; }
}
const getJson = async (fetchFn, url) => { const text = await getText(fetchFn, url); try { return text ? JSON.parse(text) : null; } catch { return null; } };

// LarkPoint's own readers: the public stories opened most since yesterday (Pacific), and liked most this week.
export async function readerSignals(db, t) {
  const [read, liked] = await db.batch([
    db.prepare(`SELECT s.id,s.title,s.category FROM story_views v JOIN stories s ON s.id=v.story_id WHERE v.day>=? AND ${PUBLIC}
      GROUP BY v.story_id HAVING sum(v.views)>=${READ_MIN} ORDER BY sum(v.views) DESC,s.id DESC LIMIT 10`).bind(lastDays(t, 2).at(-1)),
    db.prepare(`SELECT s.id,s.title,s.category FROM reactions r JOIN stories s ON s.id=r.story_id
      WHERE r.reaction IN ('liked','loved') AND s.date>=? AND ${PUBLIC} GROUP BY r.story_id HAVING count(*)>=${LIKED_MIN}
      ORDER BY count(*) DESC,s.id DESC LIMIT 10`).bind(lastDays(t, 7).at(-1))]);
  return {site: read.results, liked: liked.results};
}

// Takes one snapshot: reads every source (about 45 requests, a few at a time, and 12 more when Google News refuses) and
// works out the pulse.
export async function takeSnapshot(env, {t, fetchFn = fetch}) {
  const get = url => getText(fetchFn, url);
  // Wikipedia publishes a day's most-read list a few hours after the day ends (UTC): yesterday's, or the day before's.
  const utcDay = back => new Date((t - back * 86400) * 1000).toISOString().slice(0, 10);
  const wikiDay = async () => await getJson(fetchFn, wikiTop(utcDay(1))) ?? await getJson(fetchFn, wikiTop(utcDay(2)));
  // Why Google News feeds weren't read, kept in the snapshot so a run of failures shows its cause ({"503": 9}).
  const newsWhy = [];
  const newsFeeds = async () => { const out = []; for (let i = 0; i < NEWS_FEEDS.length; i += 3) out.push(...await Promise.all(NEWS_FEEDS.slice(i, i + 3).map(u => getText(fetchFn, u, newsWhy)))); return out; };
  const [trendsXml, trendsCaXml, newsXml, wikiJson, skyJson, hnJson] = await Promise.all([get(TRENDS_FEED), get(TRENDS_FEED_CA), newsFeeds(),
    wikiDay(), getJson(fetchFn, BLUESKY_TRENDS), getJson(fetchFn, HN_FRONT)]);
  // When Google News turns most of its feeds away, the outlets' own feeds (4 at a time) stand in: their headlines,
  // grouped into stories with every outlet that ran them. The snapshot says how many answered and which didn't.
  let outlets = null;
  if (newsXml.filter(Boolean).length < NEWS_FEEDS_ENOUGH) {
    const feeds = [];
    for (let i = 0; i < OUTLET_FEEDS.length; i += 4) feeds.push(...await Promise.all(OUTLET_FEEDS.slice(i, i + 4).map(o => get(o.url))));
    const parsed = feeds.map((xml, k) => parseOutletRss(xml, OUTLET_FEEDS[k].name));
    outlets = {news: groupOutletStories(parsed.flat()), missing: OUTLET_FEEDS.filter((o, k) => !parsed[k].length).map(o => o.name)};
  }
  const youtube = [];
  for (let i = 0; i < YOUTUBE_CHANNELS.length; i += 8) {
    const batch = YOUTUBE_CHANNELS.slice(i, i + 8);
    const feeds = await Promise.all(batch.map(c => get(youtubeFeed(c.id))));
    feeds.forEach((xml, k) => { if (xml) youtube.push({channel: batch[k], videos: parseYouTubeFeed(xml).videos}); });
  }
  const [{site, liked}, known] = await Promise.all([readerSignals(env.DB, t),
    env.DB.prepare(`SELECT s.title,s.date FROM stories s WHERE ${PUBLIC} AND s.date>=?`).bind(lastDays(t, 4).at(-1)).all().then(r => r.results)]);
  const pulse = buildPulse({trends: mergeTrends(parseTrendsRss(trendsXml), parseTrendsRss(trendsCaXml)), youtube, news: [...newsXml.filter(Boolean).flatMap(parseNewsRss), ...(outlets?.news ?? [])],
    wiki: parseWikiTop(wikiJson), social: parseBluesky(skyJson), hn: parseHn(hnJson), site, liked, known, now: t * 1000, hours: SNAPSHOT_HOURS});
  const read = {trends: Boolean(trendsXml), news: newsXml.filter(Boolean).length, newsOf: NEWS_FEEDS.length, youtube: youtube.length,
    youtubeOf: YOUTUBE_CHANNELS.length, wiki: Boolean(wikiJson), bluesky: Boolean(skyJson), hn: Boolean(hnJson)};
  if (newsWhy.length) read.newsWhy = newsWhy.reduce((n, r) => ({...n, [r]: (n[r] || 0) + 1}), {});
  if (outlets) Object.assign(read, {outlets: OUTLET_FEEDS.length - outlets.missing.length, outletsOf: OUTLET_FEEDS.length},
    outlets.missing.length ? {outletsMissing: outlets.missing} : {});
  const trimmed = Object.fromEntries(Object.entries(pulse).map(([k, v]) => [k, Array.isArray(v) && KEEP[k] ? v.slice(0, KEEP[k]) : v]));
  return {...trimmed, read, taken_at: t};
}

// From the 20-minute job: one snapshot per 4-hour slot, and snapshots older than 14 days are deleted. Returns
// {taken: true} when it took one.
export async function popularRun(env, {t, fetchFn = fetch}) {
  const slot = slotOf(t);
  if (await env.DB.prepare('SELECT 1 FROM popular_snapshots WHERE slot=?').bind(slot).first()) return {taken: false};
  const snap = await takeSnapshot(env, {t, fetchFn});
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO popular_snapshots(slot,taken_at,data) VALUES(?,?,?)').bind(slot, t, JSON.stringify(snap)),
    env.DB.prepare('DELETE FROM popular_snapshots WHERE taken_at<?').bind(t - SNAPSHOT_KEPT_DAYS * 86400)]);
  return {taken: true, slot};
}

// What changed: keywords in the newest snapshot that weren't in the top list a day earlier ("new"), or moved up at
// least 10 places ("up"), most interest first.
export function rising(latest, dayBefore) {
  if (!latest?.keywords?.length || !dayBefore?.keywords) return [];
  const before = new Map(dayBefore.keywords.map((k, i) => [k.word, i]));
  return latest.keywords.map((k, i) => ({...k, place: i + 1, was: before.has(k.word) ? before.get(k.word) + 1 : null}))
    .filter(k => k.was === null || k.was - k.place >= 10).slice(0, 12);
}
const parse = row => { try { return row ? {...JSON.parse(row.data), slot: row.slot} : null; } catch { return null; } };
async function recent(db, n) {
  return (await db.prepare(`SELECT slot,data FROM popular_snapshots ORDER BY slot DESC LIMIT ${n}`).all()).results.map(parse).filter(Boolean);
}
// The snapshot from about a day before the newest one (6 slots earlier, or the oldest kept if there's no exact match).
const dayBefore = (list, latest) => list.find(s => s.slot <= latest.slot - 6) ?? null;

// Review > Popular now: the newest snapshot, what's rising, and the top keywords of the last 3 days of snapshots.
export async function popularArea(env, t) {
  const list = await recent(env.DB, 19);
  const latest = list[0] ?? null;
  return {latest, rising: latest ? rising(latest, dayBefore(list, latest)) : [], next_at: (slotOf(t) + 1) * SNAPSHOT_EVERY,
    history: list.map(s => ({slot: s.slot, taken_at: s.taken_at, top: (s.keywords || []).slice(0, 6).map(k => k.word)}))};
}

// /api/pulse, for the drafts runs: the newest snapshot without readers' likes per story (only the tags of the most liked
// stories, most first), plus what's rising and the last day of snapshots' top keywords. Same for everyone.
export async function publicPulse(env) {
  const list = await recent(env.DB, 7);
  const latest = list[0];
  if (!latest) return {latest: null, rising: [], history: []};
  const tags = {};
  for (const s of latest.liked || []) tags[s.category] = (tags[s.category] || 0) + 1;
  const {liked, ...shared} = latest;
  return {latest: {...shared, likedTags: Object.keys(tags).sort((a, b) => tags[b] - tags[a])}, rising: rising(latest, dayBefore(list, latest)),
    history: list.map(s => ({taken_at: s.taken_at, top: (s.keywords || []).slice(0, 10).map(k => k.word)}))};
}
