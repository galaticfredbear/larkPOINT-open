// IndexNow (indexnow.org) tells Bing and the other IndexNow search engines (Yandex, Seznam, Naver, Yep; DuckDuckGo and
// Yahoo use Bing's results) about new, edited and removed pages, instead of waiting for their next crawl. Google
// doesn't use it; it reads the sitemaps. INDEXNOW_KEY (wrangler.json) isn't a secret: it's served at
// /indexnow-key.txt so the search engines can check that the pings come from this site.
//
// Changed pages wait in one small list (app_state 'indexnow_queue') and the 20-minute job sends them together in one
// request, so ten stories approved one by one make one ping, with the home page in it once. When IndexNow answers 429
// ("too many requests"), nothing goes out for an hour (longer if it asks), and the list keeps waiting instead of
// being lost. Review → Site health → Search engines shows the last answer, what's waiting and any pause.
import {PUBLIC} from './readers.js';

export const INDEXNOW = 'https://api.indexnow.org/indexnow';
export const INDEXNOW_STATE = 'indexnow', INDEXNOW_QUEUE = 'indexnow_queue';
export const INDEXNOW_PAUSE = 3600;      // seconds without pings after a 429, unless IndexNow asks for longer
export const INDEXNOW_PAUSE_MAX = 86400; // the longest pause a Retry-After answer can ask for
export const INDEXNOW_ALL_EVERY = 3600;  // "Send every story now", at most once an hour
export const INDEXNOW_MAX = 10000;       // addresses in one request (IndexNow's own limit)

const now = () => Math.floor(Date.now() / 1000);
export const indexNowKey = env => /^[A-Za-z0-9-]{8,128}$/.test(env.INDEXNOW_KEY || '') ? env.INDEXNOW_KEY : '';
export const indexNowReady = env => Boolean(env.SITE_HOST && indexNowKey(env));
// A page address on this site: "/" or "/story/12", nothing with a query, a fragment or spaces.
const sitePath = p => typeof p === 'string' && /^\/[A-Za-z0-9\-._~/%]{0,300}$/.test(p);
const read = text => { try { return JSON.parse(text || 'null'); } catch { return null; } };

const SAVE = 'INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value';
// Adds to the waiting list in one statement, so two changes at the same moment can't lose each other's pages.
const QUEUE_ADD = `INSERT INTO app_state(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=(
  SELECT json_group_array(value) FROM (
    SELECT value FROM json_each(CASE WHEN json_valid(app_state.value) THEN app_state.value ELSE '[]' END)
    UNION SELECT value FROM json_each(excluded.value) LIMIT ${INDEXNOW_MAX}))`;
// Takes the pages that went out off the list, and leaves anything added while they were on their way.
const QUEUE_DROP = `UPDATE app_state SET value=(
  SELECT json_group_array(value) FROM json_each(app_state.value) WHERE value NOT IN (SELECT value FROM json_each(?2)))
  WHERE key=?1 AND json_valid(value)`;

// The last request and its answer, {at, n, status, reason, until?, allAt?, okAt?}, or null when nothing was sent yet.
// allAt: when "Send every story now" last went out; okAt: when IndexNow last accepted a list.
async function lastSent(db) {
  const row = await db.prepare('SELECT value FROM app_state WHERE key=?').bind(INDEXNOW_STATE).first();
  const state = read(row?.value);
  return state && typeof state === 'object' && Number.isFinite(state.at) ? state : null;
}
async function waiting(db) {
  const row = await db.prepare('SELECT value FROM app_state WHERE key=?').bind(INDEXNOW_QUEUE).first();
  const list = read(row?.value);
  return Array.isArray(list) ? list.filter(sitePath) : [];
}
// Until when IndexNow asked for quiet (0: no pause). Answers saved before `until` existed pause for an hour.
const pausedUntil = (state, t) => {
  const until = state?.status === 429 ? (Number.isFinite(state.until) ? state.until : state.at + INDEXNOW_PAUSE) : 0;
  return until > t ? until : 0;
};
// Retry-After is a number of seconds or a date; the pause is at least an hour and at most a day.
const pauseFor = (header, t) => {
  const value = String(header || '').trim();
  const asked = /^\d{1,9}$/.test(value) ? Number(value) : (Date.parse(value) / 1000) - t;
  return Math.min(INDEXNOW_PAUSE_MAX, Math.max(INDEXNOW_PAUSE, Number.isFinite(asked) ? Math.ceil(asked) : 0));
};

// A page was published, edited or removed: it waits for the next 20-minute run. Same call as before the list existed.
export async function indexNow(env, paths) {
  const list = [...new Set((paths || []).filter(sitePath))];
  if (!indexNowReady(env) || !list.length) return {queued: 0};
  await env.DB.prepare(QUEUE_ADD).bind(INDEXNOW_QUEUE, JSON.stringify(list)).run();
  return {queued: list.length};
}

// One request with everything waiting, and `extra` pages ("Send every story now"). Returns {ok, status, n, until?, why?}.
export async function indexNowSend(env, {extra = [], reason = 'changes', t = now(), fetcher = fetch} = {}) {
  if (!indexNowReady(env)) return {ok: false, status: 0, n: 0, why: 'off'};
  const [state, queued] = await Promise.all([lastSent(env.DB), waiting(env.DB)]);
  const paused = pausedUntil(state, t);
  if (paused) return {ok: false, status: 429, n: 0, until: paused, why: 'paused'};
  const paths = [...new Set([...extra.filter(sitePath), ...queued])].slice(0, INDEXNOW_MAX);
  if (!paths.length) return {ok: false, status: 0, n: 0, why: 'nothing waiting'};
  const host = env.SITE_HOST, key = indexNowKey(env);
  let status = 0, retryAfter = '';
  try {
    const res = await fetcher(INDEXNOW, {method: 'POST', signal: AbortSignal.timeout(10000), headers: {'Content-Type': 'application/json; charset=utf-8'},
      body: JSON.stringify({host, key, keyLocation: `https://${host}/indexnow-key.txt`, urlList: paths.map(p => `https://${host}${p}`)})});
    status = res.status;
    retryAfter = res.headers?.get?.('Retry-After') || '';
    await res.body?.cancel().catch(() => {});
  } catch { /* status 0: not reached */ }
  const ok = status === 200 || status === 202;
  const next = {at: t, n: paths.length, status, reason};
  if (status === 429) next.until = t + pauseFor(retryAfter, t);
  const allAt = reason === 'all' && status ? t : state?.allAt, okAt = ok ? t : state?.okAt;
  if (Number.isFinite(allAt)) next.allAt = allAt;
  if (Number.isFinite(okAt)) next.okAt = okAt;
  const writes = [env.DB.prepare(SAVE).bind(INDEXNOW_STATE, JSON.stringify(next))];
  // Accepted, or refused for good (a bad list or key, which sending again won't fix: Site health shows it): off the
  // list. Not reached, too many requests or trouble on IndexNow's side (5xx): they wait for the next run.
  if (ok || (status >= 400 && status < 500 && status !== 429)) writes.push(env.DB.prepare(QUEUE_DROP).bind(INDEXNOW_QUEUE, JSON.stringify(paths)));
  await env.DB.batch(writes);
  return {ok, status, n: paths.length, ...(next.until ? {until: next.until} : {})};
}

// Review → Site health → "Send every story now": the home page and every public story, at most once an hour.
// Returns {ok, sent} or {ok: false, status, message} for the worker to answer with.
export async function indexNowAll(env, {t = now(), fetcher = fetch} = {}) {
  if (!indexNowReady(env)) return {ok: false, status: 503, message: 'IndexNow isn\'t set up (SITE_HOST and INDEXNOW_KEY in wrangler.json).'};
  const state = await lastSent(env.DB);
  const paused = pausedUntil(state, t);
  if (paused) return {ok: false, status: 429, message: `IndexNow asked for a pause after too many requests. Try again in about ${Math.ceil((paused - t) / 60)} minutes; changed pages go out by themselves after the pause.`};
  if (Number.isFinite(state?.allAt) && t - state.allAt < INDEXNOW_ALL_EVERY) return {ok: false, status: 429, message: 'Every story was sent less than an hour ago. Try again later.'};
  const rows = (await env.DB.prepare(`SELECT s.id FROM stories s WHERE ${PUBLIC} ORDER BY s.id DESC LIMIT ${INDEXNOW_MAX - 1}`).all()).results;
  const r = await indexNowSend(env, {extra: ['/', ...rows.map(x => `/story/${x.id}`)], reason: 'all', t, fetcher});
  return r.ok ? {ok: true, sent: r.n}
    : {ok: false, status: r.status === 429 ? 429 : 502, message: r.status === 429
      ? 'IndexNow answered "too many requests", so it gets an hour of quiet. Try again after that; changed pages go out by themselves.'
      : `IndexNow didn't accept the list (answer ${r.status || 'none'}). Try again later.`};
}

// Review → Site health → Search engines: the last answer, how many pages wait, and until when IndexNow asked for quiet.
export async function indexNowView(env, t = now()) {
  if (!indexNowReady(env)) return {host: env.SITE_HOST || '', indexnow: false, last: null, waiting: 0, pausedUntil: 0};
  const [last, queued] = await Promise.all([lastSent(env.DB), waiting(env.DB)]);
  return {host: env.SITE_HOST, indexnow: true, last, waiting: queued.length, pausedUntil: pausedUntil(last, t)};
}
