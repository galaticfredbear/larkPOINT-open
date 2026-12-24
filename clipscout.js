// The clip scout and the video guard: source videos for Shorts (videos.js) without a drafts run. Both run every 3 hours
// on their own cron (CLIPS_CRON in worker.js), so their requests to YouTube never share a run's budget with the rest.
//
// The scout finds more licensed clips: YouTube Shorts that YouTube's own player may play on other sites. It reads the
// public Shorts feed of each channel in SCOUT_CHANNELS (YouTube's feed of a channel's 15 newest Shorts: no key, and
// nothing about readers), matches each Short's title to the public stories of the last SCOUT_DAYS days that have no
// video and no waiting offer, asks YouTube's oEmbed answer about the best matches with the drafts tool's own check
// (judgeVideo: it exists, may be played on other sites, is vertical, is on that channel, and its title doesn't ask,
// interview or react), and offers at most SCOUT_MAX of them in Review > Videos. Nothing reaches readers until the owner
// watches one and adds it. An outlet's Short is offered for a story that cites that outlet, or, marked uncited (Shorts
// says "No cite found"), for one that doesn't; an official channel's (NASA, the White House) only for a story citing it.
//
// The guard keeps only clips LarkPoint may still use. A video's owner can stop other sites playing it, or take it down,
// at any time, and YouTube asks sites to refresh or delete what they keep about its videos within 30 days. Each run asks
// oEmbed again about up to GUARD_BATCH videos on public stories (those checked longest ago first, each at most every
// GUARD_EVERY): one that's gone, or that may no longer be played elsewhere, comes off its story at once and is listed in
// Review > Videos; the others get their title and channel name refreshed.
//
// Made for Kids: YouTube also asks sites to look up each embedded video's Made for Kids status, which needs a YouTube
// Data API key. With the optional YOUTUBE_API_KEY secret, the scout never offers such a video and the guard takes one
// off; without it, Review > Videos says the status isn't checked. The key is only ever sent to Google's API.
import {PUBLIC} from './readers.js';
import {youtubeId, oembedAddress, judgeVideo, parseVideo, videoJson, sameChannel, titleProblems} from './videos.js';

export const SCOUT_DAYS = 3;               // stories published in the last 3 days
export const SHORT_HOURS = 72;             // Shorts posted in the last 72 hours
export const SCOUT_MAX = 8;                // offers per run at most
export const SCOUT_CHECKS = 12;            // oEmbed checks per run at most
export const GUARD_BATCH = 10;             // videos the guard asks about per run
export const GUARD_EVERY = 20 * 3600;      // each video at most every 20 hours
export const CHECKS_KEPT = 90 * 86400;     // the guard's notes are deleted after 90 days
export const CLIPS_KEY = 'clips:last';     // app_state: what the last run did, for Review > Videos
const TIMEOUT = 15000;
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const now = () => Math.floor(Date.now() / 1000);
const PUBLISHED = 'CASE WHEN s.reviewed_at>0 THEN s.reviewed_at ELSE s.created_at END';

// Each channel's id was checked against its own feed (its title is the name here). kind 'outlet': an established news
// outlet, offered cited or uncited; 'official': a public body's own channel, offered only to stories that cite it.
// To add one: its channel id (UC…) from the channel's page, then the Shorts feed below must answer with its Shorts.
export const SCOUT_CHANNELS = [
  {name: 'ABC News', id: 'UCBi2mrWuNuyYy4gbM6fU18Q', kind: 'outlet'},
  {name: 'CBS News', id: 'UC8p1vwvWtl6T73JiExfWs1g', kind: 'outlet'},
  {name: 'NBC News', id: 'UCeY0bbntWzzVIaj2z3QigXg', kind: 'outlet'},
  {name: 'Associated Press', id: 'UC52X5wxOL_s5yw0dQk7NtgA', kind: 'outlet'},
  {name: 'Reuters', id: 'UChqUTb7kYRX8-EiaN3XFrSQ', kind: 'outlet'},
  {name: 'PBS NewsHour', id: 'UC6ZFN9Tx6xh-skXCuRHCDpQ', kind: 'outlet'},
  {name: 'C-SPAN', id: 'UCb--64Gl51jIEVE-GLDAVTg', kind: 'outlet'},
  {name: 'CNN', id: 'UCupvZG-5ko_eiXAupbDfxWw', kind: 'outlet'},
  {name: 'Fox News', id: 'UCXIJgqnII2ZOINSWNOGFThA', kind: 'outlet'},
  {name: 'BBC News', id: 'UC16niRr50-MSBwiO3YDb3RA', kind: 'outlet'},
  {name: 'Sky News', id: 'UCoMdktPbSTixAyNGwb-UYkQ', kind: 'outlet'},
  {name: 'Bloomberg Television', id: 'UCIALMKvObZNtJ6AmdCLP7Lg', kind: 'outlet'},
  {name: 'CNBC Television', id: 'UCrp_UI8XtuYfpiqluWLD7Lw', kind: 'outlet'},
  {name: 'Al Jazeera English', id: 'UCNye-wNBqNL5ZzHSJj3l8Bg', kind: 'outlet'},
  {name: 'The Wall Street Journal', id: 'UCK7tptUDHh-RYDsdxO1-5QQ', kind: 'outlet'},
  {name: 'The New York Times', id: 'UCqnbDFdCpuN8CMEg0VuEBqA', kind: 'outlet'},
  {name: 'Washington Post', id: 'UCHd62-u_v4DvJ8TCFtpi4GA', kind: 'outlet'},
  {name: 'Guardian News', id: 'UCIRYBXDze5krPDzAEOxFGVA', kind: 'outlet'},
  {name: 'KTLA 5', id: 'UCinjnmQEwCddOudyCC1v7qA', kind: 'outlet'},
  {name: 'NASA', id: 'UCLA_DiR1FfKNvjuUpBHmylQ', kind: 'official'},
  {name: 'The White House', id: 'UCYxRlFDqcWM4y7FfpiAN3KQ', kind: 'official'},
];
// A channel's Shorts: YouTube's public feed of the playlist of its Shorts (UUSH and the channel id after its UC).
export const shortsFeed = channelId => `https://www.youtube.com/feeds/videos.xml?playlist_id=UUSH${channelId.slice(2)}`;

// ---- Reading a feed. Only entries whose link is a Short (/shorts/<id>) count; titles keep YouTube's own words.
const decodeXml = s => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (m, dec, hex, name) => {
  if (name) return {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"}[name.toLowerCase()];
  const code = dec ? Number(dec) : parseInt(hex, 16);
  return code > 31 && code < 0x110000 && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : ' ';
});
export function feedShorts(xml) {
  const out = [];
  for (const [, entry] of String(xml ?? '').matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const id = /<yt:videoId>([A-Za-z0-9_-]{11})<\/yt:videoId>/.exec(entry)?.[1];
    const link = /<link rel="alternate" href="([^"]+)"/.exec(entry)?.[1] || '';
    const title = decodeXml(/<title>([\s\S]*?)<\/title>/.exec(entry)?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const published = Math.floor(Date.parse(/<published>([^<]+)<\/published>/.exec(entry)?.[1] || '') / 1000);
    if (id && /^https:\/\/www\.youtube\.com\/shorts\//.test(link) && youtubeId(link) === id && title && published > 0) out.push({id, title, published});
  }
  return out;
}

// ---- Matching a Short to a story, by the words of their titles (and the story's key facts: who and where).
// Names (capitalized words, and acronyms like AI or JFK) count double; a match needs two shared names, or one name and
// three shared words, or four shared words. Common words and words like "says" or "video" never count.
const STOP = new Set(('the and but for nor yet with from into onto over under about amid after before since until while than then that this these those ' +
  'there here their they them his her him she its our you your who whom whose what when where why how which will would could should can may might must ' +
  'are was were been being has have had not all any each more most less many much some such very also just now out off back new news video videos watch ' +
  'live shorts short update updates latest breaking report reports reported say says said official officials people year years day days week weeks month ' +
  'months first last two three four five six one ten dozens hundreds thousands million millions billion billions get gets got make makes made take takes ' +
  'took see sees seen show shows shown look looks here amp via').split(' '));
const norm = s => String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '');
// Plural and verb endings, so "skies" meets "sky" and "launches" meets "launch" ("Artemis" and "bus" stay as they are).
const stem = w => w.length <= 4 ? w : w.endsWith('ies') ? w.slice(0, -3) + 'y' : /(ch|sh|x|z|ss)es$/.test(w) ? w.slice(0, -2)
  : w.endsWith('s') && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w;
export function titleWords(text) {
  const words = new Set(), names = new Set();
  const raw = norm(text).split(/[^A-Za-z0-9]+/).filter(Boolean);
  raw.forEach((w, i) => {
    const acronym = /^[A-Z]{2,6}$/.test(w);
    const lower = w.toLowerCase();
    if ((lower.length < 3 && !acronym) || STOP.has(lower) || /^\d+$/.test(w)) return;
    const word = stem(lower);
    words.add(word);
    if (acronym || (i > 0 && /^[A-Z][a-z]/.test(w))) names.add(word);
  });
  return {words, names};
}
export function matchScore(story, short) {
  const a = titleWords(story), b = titleWords(short);
  const shared = [...a.words].filter(w => b.words.has(w));
  const names = shared.filter(w => a.names.has(w) || b.names.has(w));
  const ok = names.length >= 2 || (names.length >= 1 && shared.length >= 3) || shared.length >= 4;
  return {ok, score: ok ? shared.length + names.length : 0, words: shared};
}
// An outlet talking about the news, not the moment itself: never offered.
const TALKING = /\b(explain(s|ed|er|ers|ing)?|analysis|what (to|we) know|breakdown|opinion|op-ed|recap|takeaways?|here'?s (what|how|why)|everything you need|podcast|full (speech|interview|episode|show)|livestream|watch live|tonight|this morning|this week)\b/i;
export const scoutTitleOk = title => !titleProblems(title).length && !TALKING.test(title);

// ---- Asking YouTube.
async function ask(fetchFn, url, accept) {
  try {
    const r = await fetchFn(url, {headers: {'User-Agent': UA, Accept: accept}, signal: AbortSignal.timeout(TIMEOUT)});
    return {status: r.status, text: r.status === 200 ? await r.text() : ''};
  } catch { return {status: 0, text: ''}; }
}
async function oembed(fetchFn, id) {
  const r = await ask(fetchFn, oembedAddress(id), 'application/json');
  if (r.status !== 200) return {status: r.status};
  try { return {...JSON.parse(r.text), status: 200}; } catch { return {status: 0}; }
}
// Made for Kids, for up to 50 videos: a Map id → true/false, or null when there's no key or Google didn't answer.
export async function madeForKids(env, fetchFn, ids) {
  const key = String(env.YOUTUBE_API_KEY ?? '').trim();
  if (!key || !ids.length) return null;
  try {
    const r = await fetchFn(`https://www.googleapis.com/youtube/v3/videos?part=status&id=${ids.slice(0, 50).join(',')}&key=${encodeURIComponent(key)}`,
      {signal: AbortSignal.timeout(TIMEOUT)});
    if (!r.ok) return null;
    const items = (await r.json())?.items;
    return Array.isArray(items) ? new Map(items.map(v => [String(v.id), v.status?.madeForKids === true])) : null;
  } catch { return null; }
}

// ---- The scout.
const sourceNames = text => { try { const list = JSON.parse(text || '[]'); return Array.isArray(list) ? list.map(s => String(s?.name || '')).filter(Boolean) : []; } catch { return []; } };
const factWords = text => { try { const f = JSON.parse(text || 'null'); return f ? [f.who, f.where].flat().filter(v => typeof v === 'string').join(' ') : ''; } catch { return ''; } };
export async function scoutRun(env, {t = now(), fetchFn = fetch} = {}) {
  const db = env.DB;
  const stories = (await db.prepare(`SELECT s.id,s.title,s.date,s.sources,s.facts FROM stories s
    WHERE ${PUBLIC} AND s.video IS NULL AND ${PUBLISHED}>?
      AND NOT EXISTS (SELECT 1 FROM video_offers o WHERE o.story_id=s.id AND o.status='pending')
    ORDER BY s.id DESC LIMIT 400`).bind(t - SCOUT_DAYS * 86400).all()).results || [];
  if (!stories.length) return {offers: 0, feeds: 0, why: 'no stories without a video'};
  // A video is offered once at most, and never one a story already has.
  const taken = new Set([...((await db.prepare('SELECT youtube FROM video_offers').all()).results || []).map(r => r.youtube),
    ...((await db.prepare("SELECT json_extract(video,'$.id') AS id FROM stories WHERE video IS NOT NULL").all()).results || []).map(r => r.id)]);
  let feeds = 0;
  const shorts = [];
  for (let i = 0; i < SCOUT_CHANNELS.length; i += 4) {
    const answers = await Promise.all(SCOUT_CHANNELS.slice(i, i + 4).map(async channel => ({channel, r: await ask(fetchFn, shortsFeed(channel.id), 'application/atom+xml')})));
    for (const {channel, r} of answers) {
      if (r.status !== 200) continue;
      feeds++;
      for (const short of feedShorts(r.text))
        if (short.published > t - SHORT_HOURS * 3600 && !taken.has(short.id) && scoutTitleOk(short.title)) shorts.push({...short, channel});
    }
  }
  // Every pair that matches, best first; each story and each Short is used once.
  const pairs = [];
  for (const story of stories) {
    const names = sourceNames(story.sources);
    const day = Date.parse(String(story.date) + 'T00:00:00Z') / 1000 || 0;
    const text = `${story.title} ${factWords(story.facts)}`;
    for (const short of shorts) {
      if (short.published < day - 86400) continue;   // posted well before the story's news
      const cited = names.find(name => sameChannel(name, short.channel.name));
      if (!cited && short.channel.kind !== 'outlet') continue;
      const m = matchScore(text, short.title);
      if (m.ok) pairs.push({story, short, cited, ...m});
    }
  }
  pairs.sort((a, b) => b.score - a.score || b.story.id - a.story.id);
  const usedStories = new Set(), usedShorts = new Set(), picked = [];
  for (const p of pairs) {
    if (picked.length >= SCOUT_CHECKS) break;
    if (usedStories.has(p.story.id) || usedShorts.has(p.short.id)) continue;
    usedStories.add(p.story.id); usedShorts.add(p.short.id);
    picked.push(p);
  }
  const kids = await madeForKids(env, fetchFn, picked.map(p => p.short.id));
  let offers = 0;
  for (const p of picked) {
    if (offers >= SCOUT_MAX) break;
    if (kids?.get(p.short.id)) continue;
    const video = p.cited ? {id: p.short.id, source: p.cited} : {id: p.short.id, source: p.short.channel.name, uncited: true};
    const facts = await oembed(fetchFn, p.short.id);
    if (facts.status === 429) break;                 // YouTube asked to slow down: the next run goes on
    const {errors, video: checked} = judgeVideo(video, facts);
    if (errors.length || !checked) continue;
    const note = `Matched ${p.words.slice(0, 6).map(w => `“${w}”`).join(', ')}.`;
    const r = await db.prepare(`INSERT OR IGNORE INTO video_offers(story_id,youtube,source,channel,title,uncited,found_by,note,created_at)
      VALUES (?,?,?,?,?,?,'scout',?,?)`).bind(p.story.id, checked.id, checked.source, checked.channel, checked.title, checked.uncited ? 1 : 0, note, t).run();
    offers += r.meta?.changes ? 1 : 0;
  }
  return {offers, feeds, shorts: shorts.length, matched: picked.length};
}

// ---- The guard.
const REMOVE = {400: 'gone', 404: 'gone', 401: 'blocked', 403: 'blocked'};
export async function guardRun(env, {t = now(), fetchFn = fetch} = {}) {
  const db = env.DB;
  const rows = (await db.prepare(`SELECT s.id,s.video FROM stories s LEFT JOIN video_checks c ON c.story_id=s.id
    WHERE ${PUBLIC} AND s.video IS NOT NULL AND (c.story_id IS NULL OR c.checked_at<? OR c.youtube IS NOT json_extract(s.video,'$.id'))
    ORDER BY COALESCE(c.checked_at,0),s.id DESC LIMIT ?`).bind(t - GUARD_EVERY, GUARD_BATCH).all()).results || [];
  const note = (story, v, status, removed) => db.prepare(`INSERT INTO video_checks(story_id,youtube,title,checked_at,status,removed_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(story_id) DO UPDATE SET youtube=excluded.youtube,title=excluded.title,checked_at=excluded.checked_at,status=excluded.status,removed_at=excluded.removed_at`)
    .bind(story, v.id, v.title, t, status, removed ? t : 0).run();
  const takeOff = (row, v, status) => db.batch([db.prepare('UPDATE stories SET video=NULL WHERE id=? AND video=?').bind(row.id, row.video),
    db.prepare(`INSERT INTO video_checks(story_id,youtube,title,checked_at,status,removed_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT(story_id) DO UPDATE SET youtube=excluded.youtube,title=excluded.title,checked_at=excluded.checked_at,status=excluded.status,removed_at=excluded.removed_at`)
      .bind(row.id, v.id, v.title, t, status, t)]);
  let checked = 0, removed = 0;
  const playable = [];
  for (const row of rows) {
    const v = parseVideo(row.video);
    if (!v) continue;
    const facts = await oembed(fetchFn, v.id);
    if (facts.status === 429) break;
    checked++;
    if (REMOVE[facts.status]) { await takeOff(row, v, REMOVE[facts.status]); removed++; continue; }
    if (facts.status !== 200) continue;              // no answer: asked again next run
    // YouTube's own title and channel name, as they are now.
    const fresh = {...v, title: String(facts.title || v.title).replace(/\s+/g, ' ').trim().slice(0, 200) || v.title,
      channel: String(facts.author_name || v.channel).replace(/\s+/g, ' ').trim().slice(0, 120) || v.channel};
    const json = videoJson(fresh);
    if (json !== row.video) await db.prepare('UPDATE stories SET video=? WHERE id=? AND video=?').bind(json, row.id, row.video).run();
    await note(row.id, fresh, 'ok', false);
    playable.push({row: {...row, video: json}, v: fresh});
  }
  const kids = await madeForKids(env, fetchFn, playable.map(p => p.v.id));
  for (const p of playable) if (kids?.get(p.v.id)) { await takeOff(p.row, p.v, 'kids'); removed++; }
  return {checked, removed};
}

// The 3-hourly run: the guard first (keeping only usable clips matters most), then the scout. What it did is kept for
// Review > Videos, and the guard's notes older than 90 days are deleted.
export async function clipsRun(env, {t = now(), fetchFn = fetch} = {}) {
  const guard = await guardRun(env, {t, fetchFn}).catch(e => ({checked: 0, removed: 0, error: String(e?.message || e).slice(0, 200)}));
  const scout = await scoutRun(env, {t, fetchFn}).catch(e => ({offers: 0, feeds: 0, error: String(e?.message || e).slice(0, 200)}));
  const last = {at: t, offers: scout.offers || 0, feeds: scout.feeds || 0, channels: SCOUT_CHANNELS.length, checked: guard.checked || 0,
    removed: guard.removed || 0, kids: Boolean(String(env.YOUTUBE_API_KEY ?? '').trim()), ...(guard.error || scout.error ? {error: guard.error || scout.error} : {})};
  await env.DB.batch([
    env.DB.prepare('INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(CLIPS_KEY, JSON.stringify(last)),
    env.DB.prepare('DELETE FROM video_checks WHERE checked_at<?').bind(t - CHECKS_KEPT)]);
  return {guard, scout};
}

// Review > Videos: what the last run did, and the videos the guard took off in the last 30 days.
export async function clipsView(env, t = now()) {
  const last = (await env.DB.prepare('SELECT value FROM app_state WHERE key=?').bind(CLIPS_KEY).first())?.value;
  let run = null;
  try { run = last ? JSON.parse(last) : null; } catch { run = null; }
  const removed = (await env.DB.prepare(`SELECT c.story_id,c.youtube,c.title,c.status,c.removed_at,s.title AS story_title FROM video_checks c
    LEFT JOIN stories s ON s.id=c.story_id WHERE c.removed_at>? ORDER BY c.removed_at DESC LIMIT 30`).bind(t - 30 * 86400).all()).results || [];
  return {run, removed, kids: Boolean(String(env.YOUTUBE_API_KEY ?? '').trim())};
}
