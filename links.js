// Link check: opens the source links of public stories a few at a time and reports the ones that are gone.
// It runs inside the 20-minute job during quiet hours (10 PM to 7 AM Pacific, when no notifications go out), so it never
// shares a run with notifications. The free plan allows 50 outside requests per run (redirects count), so a run opens
// at most 10 links and makes at most 40 requests. Each link is opened about every 5 days.
import {PUBLIC} from './readers.js';

const now = () => Math.floor(Date.now() / 1000);
// A plain, generic name for the requests: nothing about the site's owner or readers.
export const LINK_AGENT = 'Mozilla/5.0 (compatible; link-checker/1.0)';
export const PER_RUN = 10;
export const REQUESTS = 40;
const HOPS = 4;
const TIMEOUT_MS = 10000;
export const RECHECK = 5 * 86400;   // a link that worked is opened again after 5 days
export const CONFIRM = 20 * 3600;   // a link that looked gone is opened again after 20 hours...
export const REPORT_AFTER = 2;      // ...and reported when it's gone both times

// What an answer means for the link. Only a clear "gone" counts: 404 Not Found, 410 Gone, or Cloudflare's 530 with
// error 1016 (the website's name no longer exists). Blocked (401/403), rate-limited (429) and server errors (5xx) say
// nothing about the link, so they count as fine.
export function linkVerdict(status, body = '') {
  if (status === 404 || status === 410) return 'missing';
  if (status === 530 && /\b1016\b/.test(body)) return 'nosite';
  return 'ok';
}

// Opens one link, following up to 4 redirects by hand so each one is counted against the run's requests.
// Returns {status, result} with result 'ok', 'missing', 'nosite' or 'unsure' (no answer), or null when the run is
// out of requests.
export async function probe(url, budget, fetcher = fetch) {
  let target = url;
  for (let hop = 0; hop <= HOPS; hop++) {
    if (budget.left < 1) return null;
    budget.left--;
    let res;
    try {
      res = await fetcher(target, {redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {'User-Agent': LINK_AGENT, Accept: 'text/html,application/xhtml+xml,*/*;q=0.8'}});
    } catch (e) {
      // A name that doesn't resolve means the website is gone; anything else (timeouts, dropped connections) is no answer.
      return {status: 0, result: /\b(dns|enotfound|nxdomain|name not resolved|could not resolve)\b/i.test(String(e?.message || e)) ? 'nosite' : 'unsure'};
    }
    const status = res.status;
    let body = '';
    if (status === 530) body = (await res.text().catch(() => '')).slice(0, 2000);
    else await res.body?.cancel().catch(() => {});
    const location = status >= 300 && status < 400 ? res.headers.get('Location') : null;
    if (!location) return {status, result: linkVerdict(status, body)};
    let next;
    try { next = new URL(location, target); } catch { return {status, result: 'unsure'}; }
    if (next.protocol !== 'https:' && next.protocol !== 'http:') return {status, result: 'unsure'};
    target = next.href;
  }
  return {status: 0, result: 'unsure'};
}

const WHAT = {404: 'the page is gone (404 Not Found)', 410: 'the page was removed (410 Gone)'};
export function reportText(name, url, status, result) {
  const what = result === 'nosite' ? 'the website no longer exists' : WHAT[status] || `the page is gone (${status})`;
  const label = typeof name === 'string' && name.trim() ? `"${name.trim().slice(0, 120)}"` : 'a source';
  return `The automatic link check couldn't open ${label}: ${what}, on two checks at least 20 hours apart. Link: ${url}`.slice(0, 1000);
}

// One run: the links that are due (never opened first, then the longest ago), up to `limit`.
export async function linkCheck(env, {t = now(), limit = PER_RUN, requests = REQUESTS, fetcher = fetch} = {}) {
  const due = (await env.DB.prepare(`SELECT s.id AS story_id,json_extract(j.value,'$.url') AS url,json_extract(j.value,'$.name') AS name,c.bad
      FROM stories s JOIN json_each(s.sources) j
      LEFT JOIN link_checks c ON c.story_id=s.id AND c.url=json_extract(j.value,'$.url')
      WHERE ${PUBLIC} AND json_type(j.value,'$.url')='text' AND length(json_extract(j.value,'$.url')) BETWEEN 8 AND 2000
        AND (c.story_id IS NULL OR (c.reported_at=0 AND c.checked_at<CASE WHEN c.bad>0 THEN ? ELSE ? END))
      ORDER BY coalesce(c.checked_at,0),s.id LIMIT ?`).bind(t - CONFIRM, t - RECHECK, limit).all()).results;
  const budget = {left: requests}, writes = [];
  let checked = 0, reported = 0;
  for (const link of due) {
    // Anything but a web link gets no verdict (and isn't opened), but is still marked as checked so it can't block the queue.
    const r = /^https?:\/\//i.test(link.url) ? await probe(link.url, budget, fetcher) : {status: 0, result: 'unsure'};
    if (!r) break;
    checked++;
    const gone = r.result === 'missing' || r.result === 'nosite';
    const bad = gone ? (link.bad || 0) + 1 : r.result === 'unsure' ? (link.bad || 0) : 0;
    const report = gone && bad >= REPORT_AFTER;
    writes.push(env.DB.prepare(`INSERT INTO link_checks(story_id,url,status,result,bad,checked_at,reported_at) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(story_id,url) DO UPDATE SET status=excluded.status,result=excluded.result,bad=excluded.bad,checked_at=excluded.checked_at,
        reported_at=excluded.reported_at`).bind(link.story_id, link.url, r.status, r.result, bad, t, report ? t : 0));
    if (report) {
      reported++;
      writes.push(env.DB.prepare("INSERT INTO reports(story_id,reason,message,user_id,created_at,auto) VALUES(?,'link',?,NULL,?,1)")
        .bind(link.story_id, reportText(link.name, link.url, r.status, r.result), t));
    }
  }
  if (writes.length) await env.DB.batch(writes);
  return {checked, reported, due: due.length};
}

// For Review > Reports: how the link check is doing.
export async function linkSummary(env, t = now()) {
  return env.DB.prepare(`SELECT
      (SELECT COUNT(*) FROM link_checks WHERE checked_at>?) AS week,
      (SELECT COUNT(*) FROM link_checks c JOIN stories s ON s.id=c.story_id WHERE ${PUBLIC} AND c.bad>0 AND c.reported_at=0) AS suspect,
      (SELECT COUNT(*) FROM link_checks WHERE reported_at>?) AS reported`).bind(t - 7 * 86400, t - 7 * 86400).first();
}

// Daily: forget links that are no longer on a public story.
export const LINK_CLEANUP = `DELETE FROM link_checks WHERE NOT EXISTS (SELECT 1 FROM stories s JOIN json_each(s.sources) j
  WHERE s.id=link_checks.story_id AND ${PUBLIC} AND json_extract(j.value,'$.url')=link_checks.url)`;
