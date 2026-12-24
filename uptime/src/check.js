// The uptime check's logic: open the site, decide whether it's up or down, keep a short history, and write the alerts.
// The site counts as down after 2 failed checks in a row (5 to 10 minutes), so one slow moment never sends an email.

export const STATE = 'state';
export const DOWN_AFTER = 2;          // failed checks in a row before the "down" email
export const KEEP_DAYS = 8;           // daily totals kept for Review → Site health
export const KEEP_OUTAGES = 20;
export const MAX_EMAILS_PER_DAY = 8;  // in case the site keeps going down and up
export const RETRY_MS = 5000;         // a failed request is tried once more after 5 seconds
const TIMEOUT_MS = 10_000;
export const AGENT = 'LarkPoint-uptime/1.0';
const ZONE = 'America/Los_Angeles';

// What a reader needs: the page itself, and the story database behind it.
export const TARGETS = [
  {path: '/', label: 'The home page', expect: body => /<title>[^<]*LarkPoint/i.test(body)},
  {path: '/api/categories', label: 'The story database', expect: body => {
    try { return JSON.parse(body).categories?.length > 0; } catch { return false; }
  }},
];

// One request: {ok, ms} or {ok: false, ms, why}.
export async function probe(base, target, fetcher = fetch, clock = Date.now) {
  const start = clock();
  try {
    const res = await fetcher(new URL(base).origin + target.path,
      {signal: AbortSignal.timeout(TIMEOUT_MS), headers: {'User-Agent': AGENT, 'Cache-Control': 'no-cache'}});
    const body = await res.text();
    const ms = clock() - start;
    if (!res.ok) return {ok: false, ms, why: `${target.label} answered with error ${res.status}`};
    return target.expect(body) ? {ok: true, ms} : {ok: false, ms, why: `${target.label} answered with the wrong content`};
  } catch (e) {
    return {ok: false, ms: clock() - start,
      why: e?.name === 'TimeoutError' ? `${target.label} took more than 10 seconds` : `${target.label} couldn't be reached`};
  }
}

// One check of the whole site. Response time is the home page's.
export async function checkSite(base, {fetcher = fetch, clock = Date.now, wait = ms => new Promise(r => setTimeout(r, ms))} = {}) {
  let results = await Promise.all(TARGETS.map(t => probe(base, t, fetcher, clock)));
  if (results.some(r => !r.ok)) {
    await wait(RETRY_MS);
    results = await Promise.all(TARGETS.map((t, i) => results[i].ok ? results[i] : probe(base, t, fetcher, clock)));
  }
  const failed = results.find(r => !r.ok);
  return {ok: !failed, ms: results[0].ms, why: failed ? failed.why : ''};
}

// Share pictures: a story on the home page should get its own link-preview picture from the share-image Worker
// (cards/), not the site-wide fallback. Checked once an hour while the site is up. A failure shows in Review → Site
// health but sends no email: link previews still work, with the site-wide picture.
export const PICTURE_EVERY_MS = 60 * 60_000;
const STORY_LINK = /\/story\/([1-9]\d{0,11})["'?#]/;
export async function checkPicture(base, {fetcher = fetch, clock = Date.now} = {}) {
  const origin = new URL(base).origin;
  const init = () => ({signal: AbortSignal.timeout(TIMEOUT_MS), headers: {'User-Agent': AGENT, 'Cache-Control': 'no-cache'}});
  const start = clock();
  let story = null;
  try {
    const home = await fetcher(origin + '/', init());
    story = Number(STORY_LINK.exec(await home.text())?.[1]) || null;
    if (!story) return {ok: null, why: 'no public story to check'};
    // HEAD: the headers are enough, and a missing picture shows up as a redirect to the site-wide one.
    const res = await fetcher(`${origin}/og/story/${story}.png`, {...init(), method: 'HEAD', redirect: 'manual'});
    const ms = clock() - start;
    if (res.status === 200 && (res.headers.get('Content-Type') || '').startsWith('image/png')) return {ok: true, ms, story};
    if (res.status >= 300 && res.status < 400) return {ok: false, ms, story, why: 'the share-image Worker sent the site-wide picture instead'};
    return {ok: false, ms, story, why: res.status === 200 ? 'the share picture wasn\'t a PNG image' : `the share picture answered with error ${res.status}`};
  } catch (e) {
    return {ok: false, ms: clock() - start, story,
      why: e?.name === 'TimeoutError' ? 'the share picture took more than 10 seconds' : 'the share picture couldn\'t be reached'};
  }
}

// The picture check's record: the latest result and since when it has been working (or not).
export function nextPicture(prev, result, t) {
  if (result.ok === null) return {...(prev || {}), at: t, skipped: result.why};
  return {at: t, ok: result.ok, ms: result.ms, story: result.story, why: result.why || '', since: prev?.ok === result.ok ? prev.since : t};
}
export const pictureDue = (prev, t) => !prev || t - prev.at >= PICTURE_EVERY_MS - 60_000;

// The Pacific date, like "2026-12-04".
export const dayKey = t => new Intl.DateTimeFormat('en-CA', {timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit'}).format(t);
export const when = t => `${new Intl.DateTimeFormat('en-US', {timeZone: ZONE, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}).format(t)} Pacific`;
export function duration(ms) {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 120) return `${m} minute${m === 1 ? '' : 's'}`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} hours` : `${Math.round(h / 24)} days`;
}

// The new state after one check, and the change ('down', 'up' or null). `owed` is the email still to send: an "up"
// replaces an unsent "down", since the "up" email says when the site was down.
export function nextState(prev, check, t) {
  const s = {status: 'unknown', since: t, fails: 0, firstFail: 0, days: {}, outages: [], sent: {day: '', n: 0}, owed: null, ...(prev || {})};
  if (!prev) s.owed = 'hello';
  s.days = {...s.days};
  s.outages = [...s.outages];
  const day = dayKey(t);
  const d = s.days[day] = {n: 0, ok: 0, ms: 0, max: 0, ...s.days[day]};
  d.n++;
  let change = null;
  if (check.ok) {
    d.ok++;
    d.ms += check.ms;
    d.max = Math.max(d.max, check.ms);
    if (s.status === 'down') {
      if (s.outages[0] && !s.outages[0].to) s.outages[0] = {...s.outages[0], to: t};
      change = 'up';
    }
    if (s.status !== 'up') { s.status = 'up'; s.since = t; }
    s.fails = 0;
    s.firstFail = 0;
  } else {
    s.fails++;
    if (s.fails === 1) s.firstFail = t;
    if (s.status !== 'down' && s.fails >= DOWN_AFTER) {
      s.status = 'down';
      s.since = s.firstFail;
      s.outages.unshift({from: s.firstFail, to: 0, why: check.why});
      change = 'down';
    }
  }
  s.last = {at: t, ok: check.ok, ms: check.ms, why: check.why || ''};
  s.days = Object.fromEntries(Object.entries(s.days).sort(([a], [b]) => b.localeCompare(a)).slice(0, KEEP_DAYS));
  s.outages = s.outages.slice(0, KEEP_OUTAGES);
  if (change) s.owed = change;
  return {state: s, change};
}

export function email(kind, s) {
  const o = s.outages[0];
  if (kind === 'down') return {subject: 'LarkPoint is down',
    text: `LarkPoint hasn't been answering since ${when(o.from)}. What the check saw: ${o.why}.\n\n` +
      'The uptime check opens the site every 5 minutes. You\'ll get another email when it\'s back.\n\nDetails: LarkPoint → Review → Site health.'};
  if (kind === 'up') return {subject: 'LarkPoint is back up',
    text: `LarkPoint is answering again since ${when(o.to)}. It was down for about ${duration(o.to - o.from)}, from ${when(o.from)}. ` +
      `What the check saw: ${o.why}.\n\nDetails: LarkPoint → Review → Site health.`};
  return {subject: 'LarkPoint uptime check is on',
    text: 'The uptime check now opens LarkPoint every 5 minutes. If the site stops answering for two checks in a row, you\'ll get an ' +
      'email like this one, and another when it\'s back.\n\nResponse times and any outages: LarkPoint → Review → Site health.'};
}

// For Review → Site health.
export function summary(s, t = Date.now()) {
  if (!s) return {ran: false};
  const days = Object.entries(s.days || {}).sort(([a], [b]) => b.localeCompare(a)).slice(0, 7)
    .map(([day, d]) => ({day, checks: d.n, up: d.ok, avg: d.ok ? Math.round(d.ms / d.ok) : null, max: d.max || null}));
  const total = days.reduce((a, d) => ({n: a.n + d.checks, ok: a.ok + d.up}), {n: 0, ok: 0});
  return {ran: true, status: s.status, since: s.since, last: s.last || null, days, week: total.n ? Math.round(1000 * total.ok / total.n) / 10 : null,
    outages: (s.outages || []).slice(0, 10), lastEmail: s.lastEmail || null, mailProblem: s.mailProblem || '', delivery: s.delivery || 'site',
    stale: !s.last || t - s.last.at > 20 * 60_000, picture: s.picture || null};
}
