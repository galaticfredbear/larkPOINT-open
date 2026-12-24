// Where readers come from (Review → Site health → Where readers come from): one number per kind of site per Pacific day.
// The page works out the kind of site a visit came from in the reader's browser (public/arrivals.js) and sends only that
// name, once per visit, after someone clicked, touched, scrolled or typed. LarkPoint adds 1 to that kind's total for the
// day and keeps nothing else: no address, cookie, name or ID, and never the page someone came from.
// Not counted: bots, the owner's account, unlocked admin sessions, browsers sending Global Privacy Control and anyone who
// chose "No trackers". Kept 60 days as app_state rows (arrivals:<day> = {"bluesky": 3, ...}), so there's no table.
import {SOURCES, SOURCE_NAMES} from './public/arrivals.js';
import {isBot, pacificDay, lastDays} from './views.js';
import {configFor, mac, rateLimit} from './auth.js';

export const ARRIVALS_KEPT_DAYS = 60;
export const ARRIVALS_SHOWN_DAYS = 7;
export const ARRIVALS_TOTAL_DAYS = 30;
export const ARRIVAL_LIMIT = 100;      // counts per network every 10 minutes; past that they're dropped
export const ARRIVALS_PREFIX = 'arrivals:';
const now = () => Math.floor(Date.now() / 1000);
const NO_CONTENT = () => new Response(null, {status: 204, headers: {'Cache-Control': 'private, no-store'}});

// One more visit from `source` on `day`, in one statement (the name comes from SOURCES, never from the request as is).
export const arrivalWrite = (db, day, source) => db.prepare(`INSERT INTO app_state(key,value) VALUES(?,json_object(?,1))
  ON CONFLICT(key) DO UPDATE SET value=json_set(value,'$.'||?,coalesce(json_extract(value,'$.'||?),0)+1)`)
  .bind(ARRIVALS_PREFIX + day, source, source, source);

// POST /api/arrival {from}. Always answers 204 unless the name isn't one of SOURCES.
export async function countArrival(req, env, session, data, {error, t = now()}) {
  const from = SOURCES.find(s => s === data?.from);
  if (!from) return error('Choose a listed source.', 400);
  const c = configFor(env);
  const declined = req.headers.get('Sec-GPC') === '1' || /(?:^|; *)__Host-lark_consent=no(?:;|$)/.test(req.headers.get('Cookie') || '');
  if (!c || c.invalid || isBot(req.headers.get('User-Agent')) || session?.admin || session?.userId === c.ownerId || declined) return NO_CONTENT();
  if (!await rateLimit(env, 'arrive:' + mac(c, 'rate:' + (req.headers.get('CF-Connecting-IP') || 'local')), ARRIVAL_LIMIT, 600)) return NO_CONTENT();
  await arrivalWrite(env.DB, pacificDay(t), from).run();
  return NO_CONTENT();
}

// Review → Site health: each kind of site with any visits in the last 30 days, busiest first, with its count for each
// of the last 7 days (newest first) and its 30-day total.
export async function arrivalsView(db, t = now()) {
  const days = lastDays(t, ARRIVALS_TOTAL_DAYS);
  const rows = (await db.prepare('SELECT key,value FROM app_state WHERE key>=? AND key<=?')
    .bind(ARRIVALS_PREFIX + days.at(-1), ARRIVALS_PREFIX + days[0]).all()).results;
  const counts = new Map();
  for (const r of rows) { try { counts.set(r.key.slice(ARRIVALS_PREFIX.length), JSON.parse(r.value) || {}); } catch { /* skipped */ } }
  const count = (day, source) => Math.max(0, Math.floor(Number(counts.get(day)?.[source]) || 0));
  const shown = days.slice(0, ARRIVALS_SHOWN_DAYS);
  const sources = SOURCES.map(source => ({source, name: SOURCE_NAMES[source], days: shown.map(day => count(day, source)),
    total: days.reduce((sum, day) => sum + count(day, source), 0)}))
    .filter(s => s.total > 0).sort((a, b) => b.total - a.total || SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source));
  return {days: shown, sources, total: sources.reduce((sum, s) => sum + s.total, 0)};
}

// The daily cleanup: days older than 60.
export const arrivalsCleanup = (db, t = now()) => db.prepare("DELETE FROM app_state WHERE key LIKE 'arrivals:%' AND key<?")
  .bind(ARRIVALS_PREFIX + lastDays(t, ARRIVALS_KEPT_DAYS).at(-1));
