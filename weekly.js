// The weekly email report. Every Monday from 8 AM Pacific, the 20-minute cron (worker.js) emails the admin address
// (mail.js, the same one the uptime alerts use) a plain-text summary of last week, Monday to Sunday: real readers and
// story views per day (views.js), the most active stories with their scores and links, and the uptime check's record.
// Totals only: no usernames, emails or account IDs. It goes out once a week: app_state 'weekly_report' remembers the
// week it was sent for. If sending fails, the next runs that Monday try again, 3 tries in all.
import {pacificDay, SCORE} from './views.js';
import {PUBLIC, REACTED} from './readers.js';
import {STATE as UPTIME_STATE, when} from './uptime/src/check.js';
import {sendOwnerEmail} from './mail.js';

export const WEEKLY_KEY = 'weekly_report';
export const WEEKLY_HOUR = 8;       // Pacific, on Mondays
export const WEEKLY_TRIES = 3;
export const WEEKLY_TOP = 5;
const ZONE = 'America/Los_Angeles';
const now = () => Math.floor(Date.now() / 1000);

const CLOCK = new Intl.DateTimeFormat('en-US', {timeZone: ZONE, weekday: 'short', hour: 'numeric', hourCycle: 'h23'});
// The Monday (a Pacific date) whose report is due at t, or null outside Mondays from 8 AM to midnight Pacific.
export function reportWeek(t) {
  const p = Object.fromEntries(CLOCK.formatToParts(new Date(t * 1000)).map(x => [x.type, x.value]));
  return p.weekday === 'Mon' && Number(p.hour) >= WEEKLY_HOUR ? pacificDay(t) : null;
}
// The 7 Pacific days the report for `monday` covers, oldest first: the Monday before it through Sunday.
export function weekDays(monday) {
  const [y, m, d] = monday.split('-').map(Number);
  return Array.from({length: 7}, (_, i) => new Date(Date.UTC(y, m - 1, d - 7 + i)).toISOString().slice(0, 10));
}
// When a Pacific day starts, in seconds (midnight is 7 or 8 AM UTC, depending on daylight saving time).
export function dayStart(day) {
  const [y, m, d] = day.split('-').map(Number);
  for (const h of [7, 8]) {
    const t = Date.UTC(y, m - 1, d, h) / 1000;
    if (pacificDay(t) === day && pacificDay(t - 1) !== day) return t;
  }
  return Date.UTC(y, m - 1, d, 8) / 1000;
}
const read = value => { try { return JSON.parse(value || 'null'); } catch { return null; } };
// Whether a report is due at t, given what's stored: {week, tries} if it is, otherwise null.
export function weeklyDue(t, stored) {
  const week = reportWeek(t);
  if (!week) return null;
  const s = read(stored);
  if (s?.week === week && (s.sent || (s.tries || 0) >= WEEKLY_TRIES)) return null;
  return {week, tries: s?.week === week ? s.tries || 0 : 0};
}
// For the Readers page: when the last report went out, or why it didn't.
export function weeklyStatus(stored) {
  const s = read(stored);
  if (!s?.week) return {sent: null};
  return s.sent ? {sent: s.at || null, week: s.week} : {sent: null, week: s.week, problem: String(s.why || 'not sent yet').slice(0, 120), tries: s.tries || 0};
}

// The uptime check's record for the week: how many checks passed, and the outages that overlap it. The check keeps 8 days
// of totals (uptime/src/check.js), so on Monday last week is all there. Times in the uptime record are milliseconds.
export function weekUptime(state, days, from, to) {
  if (!state?.days) return null;
  let checks = 0, up = 0;
  for (const day of days) { checks += state.days[day]?.n || 0; up += state.days[day]?.ok || 0; }
  if (!checks) return null;
  const outages = (state.outages || []).filter(o => o.from < to * 1000 && (!o.to || o.to > from * 1000))
    .map(o => ({from: o.from, to: o.to || 0, why: String(o.why || '').slice(0, 80)}));
  return {checks, up, percent: Math.floor(1000 * up / checks) / 10, outages};
}

// Everything the report needs for the week of `monday`.
export async function weeklyData(env, monday, origin = '') {
  const days = weekDays(monday), first = days[0], last = days[6], from = dayStart(first), to = dayStart(monday);
  const [guests, accounts, views, signedIn, active, site] = await env.DB.batch([
    env.DB.prepare('SELECT day,opened1 FROM guest_days WHERE day BETWEEN ? AND ?').bind(first, last),
    env.DB.prepare('SELECT day,count(*) AS n FROM account_views WHERE day BETWEEN ? AND ? GROUP BY day').bind(first, last),
    env.DB.prepare('SELECT day,sum(views) AS views FROM story_views WHERE day BETWEEN ? AND ? GROUP BY day').bind(first, last),
    env.DB.prepare('SELECT count(DISTINCT user_id) AS n FROM account_views WHERE day BETWEEN ? AND ?').bind(first, last),
    // The Readers page's "most active" score (readers.js), for last week: views, reactions (one per reader and story) and
    // shown comments.
    env.DB.prepare(`SELECT * FROM (SELECT s.id,s.title,s.category,coalesce(v.views,0) AS views,
        coalesce(r.n,0)+coalesce(g.n,0) AS reactions,coalesce(c.n,0) AS comments,
        coalesce(v.views,0)*${SCORE.view}+(coalesce(r.n,0)+coalesce(g.n,0))*${SCORE.reaction}+coalesce(c.n,0)*${SCORE.comment} AS score
      FROM stories s
      LEFT JOIN (SELECT story_id,sum(views) AS views FROM story_views WHERE day BETWEEN ? AND ? GROUP BY story_id) v ON v.story_id=s.id
      LEFT JOIN (SELECT story_id,count(DISTINCT user_id) AS n FROM reaction_log WHERE created_at>=? AND created_at<? AND ${REACTED} GROUP BY story_id) r ON r.story_id=s.id
      LEFT JOIN (SELECT story_id,count(DISTINCT guest_id) AS n FROM guest_reactions WHERE created_at>=? AND created_at<? AND ${REACTED} GROUP BY story_id) g ON g.story_id=s.id
      LEFT JOIN (SELECT story_id,count(*) AS n FROM comments WHERE status='shown' AND created_at>=? AND created_at<? GROUP BY story_id) c ON c.story_id=s.id
      WHERE ${PUBLIC}) WHERE score>0 ORDER BY score DESC,views DESC,id DESC LIMIT ${WEEKLY_TOP}`).bind(first, last, from, to, from, to, from, to),
    env.DB.prepare("SELECT value FROM app_state WHERE key='site_origin'")]);
  const byDay = (rows, key) => Object.fromEntries(rows.results.map(r => [r.day, r[key] || 0]));
  const g = byDay(guests, 'opened1'), a = byDay(accounts, 'n'), v = byDay(views, 'views');
  let uptime = null;
  if (env.UPTIME) {
    try { uptime = weekUptime(await env.UPTIME.get(UPTIME_STATE, 'json'), days, from, to); } catch { /* left out of the email */ }
  }
  return {monday, days: days.map(day => ({day, readers: (g[day] || 0) + (a[day] || 0), views: v[day] || 0})),
    accounts: signedIn.results[0]?.n || 0, active: active.results, uptime,
    origin: origin || (env.SITE_HOST ? `https://${env.SITE_HOST}` : site.results[0]?.value || '')};
}

const DATE = new Intl.DateTimeFormat('en-US', {timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric'});
const dayName = day => DATE.format(new Date(day + 'T12:00:00Z'));
const n = x => Number(x || 0).toLocaleString('en-US');
const plural = (x, one, many = one + 's') => `${n(x)} ${x === 1 ? one : many}`;
function minutes(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  return m < 120 ? plural(m, 'minute') : `${Math.round(m / 6) / 10} hours`;
}

// The email itself: a subject and plain text (mail.js keeps it under 4,000 characters).
export function weeklyMessage(data) {
  const {days, active, uptime, origin} = data;
  const span = `${dayName(days[0].day).replace(/^\w+, /, '')} – ${dayName(days[6].day).replace(/^\w+, /, '')}`;
  const views = days.reduce((s, d) => s + d.views, 0), readers = days.reduce((s, d) => s + d.readers, 0);
  const busiest = days.reduce((best, d) => d.readers > best.readers ? d : best, days[0]);
  const lines = [`Here's last week on LarkPoint, ${dayName(days[0].day)} to ${dayName(days[6].day)} (Pacific time).`, '',
    'REAL READERS',
    'People who opened at least one story that day. Bots, link previews, monitors and the admin\'s own account aren\'t counted.', ''];
  for (const d of days) lines.push(`${dayName(d.day).padEnd(12)} ${plural(d.readers, 'reader').padEnd(12)} ${plural(d.views, 'story view')}`);
  lines.push('', `Week: ${plural(views, 'story view')}. ${n(Math.round(readers / 7))} readers a day on average` +
    (busiest.readers ? `; the busiest day was ${dayName(busiest.day)} (${n(busiest.readers)}).` : '.'),
  `Signed-in readers: ${plural(data.accounts, 'account')} opened stories.`, '',
  'MOST ACTIVE STORIES',
  `Score: ${SCORE.view} per view, ${SCORE.reaction} per reaction, ${SCORE.comment} per comment.`, '');
  if (!active.length) lines.push('No story had views, reactions or comments last week.');
  active.forEach((s, i) => {
    lines.push(`${i + 1}. ${s.title} (${s.category}): score ${n(s.score)} (${plural(s.views, 'view')}, ${plural(s.reactions, 'reaction')}, ${plural(s.comments, 'comment')})`);
    if (origin) lines.push(`   ${origin}/story/${s.id}`);
  });
  lines.push('', 'UPTIME');
  if (!uptime) lines.push('No uptime record for last week.');
  else {
    lines.push(`${uptime.percent}% of ${n(uptime.checks)} checks passed. ${uptime.outages.length ? plural(uptime.outages.length, 'outage') + ':' : 'No outages.'}`);
    for (const o of uptime.outages) lines.push(`- ${when(o.from)}, ${o.to ? 'for ' + minutes(o.to - o.from) : 'still down when the week ended'}${o.why ? ` (${o.why})` : ''}`);
  }
  lines.push('', origin ? `More on the Readers page: ${origin}/#readers` : 'More on the Readers page in LarkPoint.',
    'This report goes to the admin address every Monday morning.');
  return {subject: `LarkPoint weekly report: ${span}`, text: lines.join('\n')};
}

// Called by the 20-minute cron. Does nothing outside Monday mornings, or once the week's report has gone out.
const SAVE = `INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`;
export async function weeklyRun(env, {t = now(), send = sendOwnerEmail} = {}) {
  if (!reportWeek(t)) return {skipped: 'not Monday morning'};
  const stored = (await env.DB.prepare('SELECT value FROM app_state WHERE key=?').bind(WEEKLY_KEY).first())?.value ?? null;
  const due = weeklyDue(t, stored);
  if (!due) return {skipped: 'already sent'};
  // Claim this try first, so two runs at once can't both send: only the one that changes the stored value goes on.
  const claim = JSON.stringify({week: due.week, sent: false, tries: due.tries + 1, at: t});
  const won = await env.DB.prepare(`${SAVE} WHERE app_state.value=?`).bind(WEEKLY_KEY, claim, stored ?? '').run();
  if (!won?.meta?.changes) return {skipped: 'another run has it'};
  const {subject, text} = weeklyMessage(await weeklyData(env, due.week));
  const result = await send(env, subject, text);
  const done = result.ok ? {week: due.week, sent: true, at: t} : {week: due.week, sent: false, tries: due.tries + 1, at: t, why: result.why};
  await env.DB.prepare(SAVE).bind(WEEKLY_KEY, JSON.stringify(done)).run();
  return result.ok ? {sent: true} : {sent: false, why: result.why};
}
