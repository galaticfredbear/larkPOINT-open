// Reader signals in the database: story keywords, learned interests, notifications and the admin's reader report.
import {storyTerms, parseTerms, serializeTerms, TERMS_VERSION, interestChanges, mergeInterests, tagScores, withTagSettings, faded, relevance, MAX_INTERESTS, NOTIFY_MIN} from './signals.js';
import {vapidReady, sendPush} from './push.js';
import {bellText} from './brief.js';
import {viewCleanup, lastDays, VIEWS_SHOWN_DAYS, VIEWS_KEPT_DAYS, SCORE, ACTIVE_SHOWN} from './views.js';
import {replyCleanup} from './replies.js';

const now = () => Math.floor(Date.now() / 1000);
// What readers can see: published, not removed, inside its 30 days (or a 15-day republish), and live: its go-live time
// (reviewed_at) has come. Approving drafts queues them a few seconds apart (publishqueue.js); stories from before the
// queue went live at approval, or have none. Once expires_at passes, a story is hidden and waits in Review >
// Auto-removal (EXPIRED) for the admin to decide.
export const PUBLIC = "s.status='published' AND s.removed=0 AND s.expires_at>unixepoch() AND (s.reviewed_at IS NULL OR s.reviewed_at<=unixepoch())";
export const EXPIRED = "s.status='published' AND s.removed=0 AND s.expires_at<=unixepoch()";
const MONTH = 30 * 86400;
const FEEDBACK_KEPT = 90 * 86400;
export const DAILY_CAP = 3;
// Encrypting a notification costs CPU and the free plan allows 10 ms per scheduled run, so each run sends a few.
const MAX_PUSHES = 6;
const marks = n => Array(n).fill('?').join(',');

// Story keywords are worked out once and cached in stories.terms. Rows get a parsed `terms` list.
export async function ensureTerms(env, rows, max = 80) {
  const fill = [];
  for (const r of rows) {
    const cached = parseTerms(r.terms);
    if (cached) { r.terms = cached; continue; }
    // Missing or from older word rules: work them out now (a bounded number per request, to keep CPU low).
    if (fill.length < max) { r.terms = storyTerms(r); fill.push(r); } else r.terms = [];
  }
  if (fill.length) await env.DB.batch(fill.map(r => env.DB.prepare('UPDATE stories SET terms=? WHERE id=?').bind(serializeTerms(r.terms), r.id)));
}

// A reader's tag scores (reactions plus their More/Less tag settings), interests (faded to today) and the order their
// news desk opens with. The first time, interests are built from older reactions.
export async function loadProfile(env, userId, t = now()) {
  const [tagRows, interestRows, user, settingRows] = await env.DB.batch([
    env.DB.prepare(`SELECT s.category,r.reaction FROM reactions r JOIN stories s ON s.id=r.story_id WHERE r.user_id=? AND ${PUBLIC}`).bind(userId),
    env.DB.prepare('SELECT term,weight,updated_at FROM interests WHERE user_id=?').bind(userId),
    env.DB.prepare('SELECT interests_built,sort_pref FROM users WHERE id=?').bind(userId),
    env.DB.prepare('SELECT category,level FROM tag_prefs WHERE user_id=?').bind(userId)]);
  let rows = interestRows.results;
  if (!user.results[0]?.interests_built) rows = await rebuildInterests(env, userId, t);
  return {tags: withTagSettings(tagScores(tagRows.results), settingRows.results),
    interests: new Map(rows.map(r => [r.term, faded(r.weight, r.updated_at, t)])),
    sort: user.results[0]?.sort_pref || 'recommended',
    any: tagRows.results.length > 0 || rows.length > 0 || settingRows.results.length > 0};
}

// Learn from reactions made before keywords existed. Runs once per account.
export async function rebuildInterests(env, userId, t = now()) {
  const reacted = (await env.DB.prepare(`SELECT s.id,s.title,s.summary,s.terms,r.reaction FROM reactions r JOIN stories s ON s.id=r.story_id
    WHERE r.user_id=? AND s.removed=0 ORDER BY s.date DESC LIMIT 150`).bind(userId).all()).results;
  await ensureTerms(env, reacted, 150);
  const total = new Map();
  for (const s of reacted) for (const [w, c] of interestChanges(s.terms, null, s.reaction)) total.set(w, (total.get(w) || 0) + c);
  const top = [...total].filter(([, v]) => Math.abs(v) >= 0.2).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, MAX_INTERESTS);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM interests WHERE user_id=?').bind(userId),
    ...top.map(([w, v]) => env.DB.prepare('INSERT INTO interests(user_id,term,weight,updated_at) VALUES(?,?,?,?)').bind(userId, w, v, t)),
    env.DB.prepare('UPDATE users SET interests_built=1 WHERE id=?').bind(userId)]);
  return top.map(([term, weight]) => ({term, weight, updated_at: t}));
}

// Statements that move a reader's interests after a reaction change (to run in the same batch as the reaction).
export async function interestWrites(env, userId, story, before, after, t = now()) {
  const changes = interestChanges(story.terms, before, after);
  if (!changes.length) return [];
  const words = changes.map(c => c[0]);
  const rows = (await env.DB.prepare(`SELECT term,weight,updated_at FROM interests WHERE user_id=? AND term IN (${marks(words.length)})`)
    .bind(userId, ...words).all()).results;
  return [
    ...mergeInterests(rows, changes, t).map(([w, v]) => Math.abs(v) < 0.2
      ? env.DB.prepare('DELETE FROM interests WHERE user_id=? AND term=?').bind(userId, w)
      : env.DB.prepare(`INSERT INTO interests(user_id,term,weight,updated_at) VALUES(?,?,?,?)
          ON CONFLICT(user_id,term) DO UPDATE SET weight=excluded.weight,updated_at=excluded.updated_at`).bind(userId, w, v, t)),
    // Keep only the strongest interests: "a little info", not a profile of everything.
    env.DB.prepare(`DELETE FROM interests WHERE user_id=? AND term NOT IN
      (SELECT term FROM interests WHERE user_id=? ORDER BY abs(weight) DESC LIMIT ${MAX_INTERESTS})`).bind(userId, userId)];
}

// What the reader sees in Preferences: words they get more and less of.
export async function interestSummary(env, userId, t = now()) {
  const rows = (await env.DB.prepare('SELECT term,weight,updated_at FROM interests WHERE user_id=?').bind(userId).all()).results;
  const list = rows.map(r => [r.term, faded(r.weight, r.updated_at, t)]).filter(([, v]) => Math.abs(v) >= 0.2);
  return {
    more: list.filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x[0]),
    less: list.filter(x => x[1] < 0).sort((a, b) => a[1] - b[1]).slice(0, 8).map(x => x[0])};
}

// ---- Notifications ------------------------------------------------------------------------------
const setState = (env, key, value) => env.DB.prepare('INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
  .bind(key, String(value));
export const saveOrigin = (env, origin) => setState(env, 'site_origin', origin);
export const pacificHour = t => Number(new Intl.DateTimeFormat('en-US', {timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23'}).format(new Date(t * 1000)));
export function quietHours(t) {
  const hour = pacificHour(t);
  return hour >= 22 || hour < 7;
}

// The morning bell: readers who turned on the morning brief get one notification about the last day's new stories,
// from the first run after 7 AM Pacific (and the next runs until 11 AM if many readers want it), at most once a day.
// It shares each run's notification budget with notifyRun and returns what's left.
export const BRIEF_GAP = 20 * 3600;
export async function morningBell(env, {t = now(), maxPushes = MAX_PUSHES} = {}) {
  const hour = pacificHour(t);
  if (hour < 7 || hour >= 11) return {sent: 0, left: maxPushes};
  const due = (await env.DB.prepare(`SELECT u.id FROM users u WHERE u.brief_bell=1 AND u.brief_sent_at<?
    AND EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id=u.id) ORDER BY u.brief_sent_at,u.id LIMIT 40`).bind(t - BRIEF_GAP).all()).results;
  if (!due.length) return {sent: 0, left: maxPushes};
  const vapid = await vapidReady(env);
  const origin = (await env.DB.prepare("SELECT value FROM app_state WHERE key='site_origin'").first())?.value;
  if (!vapid || !origin) return {sent: 0, left: maxPushes};
  const ids = due.map(u => u.id);
  const [counts, subRows] = await env.DB.batch([
    env.DB.prepare(`SELECT s.category AS name,COUNT(*) AS n FROM stories s WHERE ${PUBLIC} AND s.reviewed_at>? AND s.reviewed_at<=?
      GROUP BY s.category ORDER BY n DESC,s.category`).bind(t - 86400, t),
    env.DB.prepare(`SELECT user_id,endpoint,p256dh,auth FROM push_subscriptions WHERE user_id IN (${marks(ids.length)}) ORDER BY created_at DESC`).bind(...ids)]);
  const total = counts.results.reduce((sum, c) => sum + c.n, 0);
  const done = [], writes = [];
  let pushes = 0;
  if (!total) done.push(...ids); // nothing new: no bell today
  else {
    const byUser = new Map();
    for (const sub of subRows.results) {
      if (!byUser.has(sub.user_id)) byUser.set(sub.user_id, []);
      if (byUser.get(sub.user_id).length < 3) byUser.get(sub.user_id).push(sub);
    }
    const message = {title: 'Your LarkPoint morning brief', body: bellText(total, counts.results.map(c => c.name)), url: '/#brief', tag: 'larkpoint-brief'};
    const cache = new Map();
    for (const id of ids) {
      const targets = byUser.get(id) || [];
      if (pushes + targets.length > maxPushes) break;
      for (const sub of targets) {
        const r = await sendPush(sub, message, {vapid, subject: origin, now: t, cache, env});
        pushes++;
        if (r.gone) writes.push(env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint=?').bind(sub.endpoint));
      }
      done.push(id);
    }
  }
  if (done.length) writes.push(env.DB.prepare(`UPDATE users SET brief_sent_at=? WHERE id IN (${marks(done.length)})`).bind(t, ...done));
  if (writes.length) await env.DB.batch(writes);
  return {sent: pushes, left: maxPushes - pushes};
}

// Every 20 minutes: for each reader with notifications on, the best newly published story that matches their
// interests, at most 3 a day, never twice for the same story, and not between 10 PM and 7 AM Pacific.
export async function notifyRun(env, {t = now(), force = false, maxPushes = MAX_PUSHES} = {}) {
  if (!force && quietHours(t)) return {sent: 0, skipped: 'quiet hours'};
  // The morning bell used this run's budget: the next run carries on from the same point.
  if (maxPushes < 1) return {sent: 0, skipped: 'busy'};
  const vapid = await vapidReady(env);
  if (!vapid) return {sent: 0, skipped: 'no key'};
  const state = Object.fromEntries((await env.DB.prepare("SELECT key,value FROM app_state WHERE key IN ('notify_since','site_origin')").all())
    .results.map(r => [r.key, r.value]));
  if (!state.site_origin) return {sent: 0, skipped: 'no subscribers yet'};
  // At most a day back, and never from a time ahead of this run.
  const since = Math.max(Math.min(Number(state.notify_since) || 0, t), t - 86400);
  const fresh = (await env.DB.prepare(`SELECT s.id,s.category,s.title,s.summary,s.date,s.terms,s.reviewed_at FROM stories s
    WHERE ${PUBLIC} AND s.reviewed_at>? AND s.reviewed_at<=? ORDER BY s.reviewed_at DESC LIMIT 50`).bind(since, t).all()).results;
  if (!fresh.length) { await setState(env, 'notify_since', t).run(); return {sent: 0}; }
  await ensureTerms(env, fresh, 50);
  const subs = (await env.DB.prepare(`SELECT p.user_id,p.endpoint,p.p256dh,p.auth FROM push_subscriptions p
    WHERE (SELECT count(*) FROM notifications_sent n WHERE n.user_id=p.user_id AND n.sent_at>?) < ${DAILY_CAP}
    ORDER BY random() LIMIT 300`).bind(t - 86400).all()).results;
  const byUser = new Map();
  for (const s of subs) {
    if (!byUser.has(s.user_id)) byUser.set(s.user_id, []);
    if (byUser.get(s.user_id).length < 3) byUser.get(s.user_id).push(s);
  }
  // D1 allows 100 bound values per statement: 40 readers and 50 stories per run.
  const users = [...byUser.keys()].slice(0, 40);
  if (!users.length) { await setState(env, 'notify_since', t).run(); return {sent: 0}; }
  const ids = fresh.map(s => s.id);
  const [interestRows, reactionRows, sentRows, settingRows, briefRows] = await env.DB.batch([
    env.DB.prepare(`SELECT user_id,term,weight,updated_at FROM interests WHERE user_id IN (${marks(users.length)})`).bind(...users),
    env.DB.prepare(`SELECT r.user_id,r.story_id,r.reaction,s.category FROM reactions r JOIN stories s ON s.id=r.story_id
      WHERE r.user_id IN (${marks(users.length)}) AND ${PUBLIC}`).bind(...users),
    env.DB.prepare(`SELECT user_id,story_id FROM notifications_sent WHERE user_id IN (${marks(users.length)}) AND story_id IN (${marks(ids.length)})`)
      .bind(...users, ...ids),
    env.DB.prepare(`SELECT user_id,category,level FROM tag_prefs WHERE user_id IN (${marks(users.length)})`).bind(...users),
    // Stories that were already in a reader's morning brief aren't notified again.
    env.DB.prepare(`SELECT id,brief_sent_at FROM users WHERE id IN (${marks(users.length)}) AND brief_sent_at>?`).bind(...users, t - 86400)]);
  const briefAt = new Map(briefRows.results.map(r => [r.id, r.brief_sent_at]));
  const group = (rows, key) => { const m = new Map(); for (const r of rows) { if (!m.has(r[key])) m.set(r[key], []); m.get(r[key]).push(r); } return m; };
  const interestsBy = group(interestRows.results, 'user_id'), reactionsBy = group(reactionRows.results, 'user_id'), sentBy = group(sentRows.results, 'user_id');
  const settingsBy = group(settingRows.results, 'user_id');
  const cache = new Map(), writes = [];
  let pushes = 0, finished = users.length === byUser.size;
  for (const userId of users) {
    const reactions = reactionsBy.get(userId) || [];
    const skip = new Set([...reactions.map(r => r.story_id), ...(sentBy.get(userId) || []).map(r => r.story_id),
      ...fresh.filter(s => s.reviewed_at <= (briefAt.get(userId) || 0)).map(s => s.id)]);
    const tags = withTagSettings(tagScores(reactions), settingsBy.get(userId) || []);
    const interests = new Map((interestsBy.get(userId) || []).map(r => [r.term, faded(r.weight, r.updated_at, t)]));
    let best = null;
    for (const s of fresh) {
      if (skip.has(s.id)) continue;
      const {match} = relevance(s, tags, interests);
      if (match >= NOTIFY_MIN && (!best || match > best.match)) best = {story: s, match};
    }
    if (!best) continue;
    const targets = byUser.get(userId);
    if (pushes + targets.length > maxPushes) { finished = false; break; }
    const message = {title: 'New for you · ' + best.story.category, body: best.story.title, url: '/#story/' + best.story.id, tag: 'story-' + best.story.id};
    for (const sub of targets) {
      const r = await sendPush(sub, message, {vapid, subject: state.site_origin, now: t, cache, env});
      pushes++;
      if (r.gone) writes.push(env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint=?').bind(sub.endpoint));
    }
    // Recorded even when a browser was unreachable, so a broken subscription can never cause repeats.
    writes.push(env.DB.prepare('INSERT OR IGNORE INTO notifications_sent(user_id,story_id,sent_at) VALUES(?,?,?)').bind(userId, best.story.id, t));
  }
  // Move the window on only when every reader was considered; otherwise the next run carries on.
  if (finished) writes.push(setState(env, 'notify_since', t));
  if (writes.length) await env.DB.batch(writes);
  return {sent: pushes};
}

// "Send a test" from the bell: proves the browser can receive LarkPoint notifications.
export async function sendTest(env, userId, origin, t = now()) {
  const vapid = await vapidReady(env);
  if (!vapid) return {sent: 0, tried: 0};
  const subs = (await env.DB.prepare('SELECT endpoint,p256dh,auth FROM push_subscriptions WHERE user_id=? ORDER BY created_at DESC LIMIT 3')
    .bind(userId).all()).results;
  const most = DAILY_CAP;
  const message = {title: 'LarkPoint notifications are on', body: `You'll get at most ${most} a day, only for new stories that match what you react to.`,
    url: '/#feed', tag: 'larkpoint-test'};
  const cache = new Map(), gone = [];
  let sent = 0;
  for (const sub of subs) {
    const r = await sendPush(sub, message, {vapid, subject: origin, now: t, cache, env});
    if (r.ok) sent++;
    if (r.gone) gone.push(env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint=?').bind(sub.endpoint));
  }
  if (gone.length) await env.DB.batch(gone);
  return {sent, tried: subs.length};
}

// Daily: logs and view counts are kept 30 days, feedback and reports 90 days, and stories from before this feature get their keywords.
export async function cleanupSignals(env, t = now()) {
  const old = t - MONTH;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM feedback WHERE created_at<?').bind(t - FEEDBACK_KEPT),
    env.DB.prepare('DELETE FROM reports WHERE created_at<?').bind(t - FEEDBACK_KEPT),
    env.DB.prepare('DELETE FROM runs WHERE created_at<?').bind(t - FEEDBACK_KEPT),
    // Notes the admin turned down, comment reports, and removed comments (after 30 days).
    env.DB.prepare("DELETE FROM notes WHERE status='rejected' AND decided_at<?").bind(t - FEEDBACK_KEPT),
    env.DB.prepare('DELETE FROM comment_reports WHERE created_at<?').bind(t - FEEDBACK_KEPT),
    env.DB.prepare("DELETE FROM comments WHERE status='removed' AND decided_at<?").bind(old),
    // Replies whose comment is gone (replies.js): hidden since it went, deleted now.
    replyCleanup(env.DB),
    env.DB.prepare('DELETE FROM reaction_log WHERE created_at<?').bind(old),
    env.DB.prepare('DELETE FROM guest_reactions WHERE created_at<?').bind(old),
    env.DB.prepare('DELETE FROM sign_ins WHERE at<?').bind(old),
    env.DB.prepare('DELETE FROM notifications_sent WHERE sent_at<?').bind(old),
    // Story views and real-reader counts (views.js), also 30 days.
    ...viewCleanup(env.DB, t)]);
  const missing = (await env.DB.prepare(`SELECT s.id,s.title,s.summary,s.terms FROM stories s WHERE ${PUBLIC} AND (s.terms IS NULL OR s.terms NOT LIKE ?) LIMIT 150`)
    .bind(`{"v":${TERMS_VERSION},%`).all()).results;
  if (missing.length) await ensureTerms(env, missing, 150);
}

// ---- Admin reader report: usernames only (and LARKHIDED bot names for readers without an account) ----
// Per account: reactions, top tags, settings (default order, More/Less tags), learned words, notifications (with the
// morning brief), how many comments and notes it sent, and sign-in times. Never a password, IP address or device,
// and nothing about the tracking choice. `me` marks the admin's own main account.
// Also real readers per day, story views and the most active stories (views.js), and how many stories each account opened.
export const READERS_SHOWN = 300;
export const REACTED = "reaction IN ('liked','loved','hated')";
export async function readersReport(env, t = now(), me = '') {
  const month = t - MONTH, week = t - VIEWS_SHOWN_DAYS * 86400;
  const days = lastDays(t, VIEWS_SHOWN_DAYS), today = days[0], first = days.at(-1);
  // The chart covers every day views.js keeps (30); the table and the rest of the page cover the last 7.
  const kept = lastDays(t, VIEWS_KEPT_DAYS), oldest = kept.at(-1);
  const [activity, people, interests, tags, guests, settings, comments, notes, totals, guestDays, accountDays, viewDays, active] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM (
        SELECT u.username AS who,0 AS guest,l.reaction,l.created_at AS at,s.id,s.title FROM reaction_log l
          JOIN users u ON u.id=l.user_id JOIN stories s ON s.id=l.story_id WHERE l.created_at>?
        UNION ALL
        SELECT g.label,1,g.reaction,g.created_at,s.id,s.title FROM guest_reactions g JOIN stories s ON s.id=g.story_id WHERE g.created_at>?)
      ORDER BY at DESC LIMIT 150`).bind(month, month),
    env.DB.prepare(`SELECT u.username,(u.id=?) AS you,u.sort_pref AS sort,u.brief_bell AS brief,u.comment_block AS blocked,
        (SELECT count(*) FROM reactions r WHERE r.user_id=u.id AND r.reaction='liked') AS liked,
        (SELECT count(*) FROM reactions r WHERE r.user_id=u.id AND r.reaction='loved') AS loved,
        (SELECT count(*) FROM reactions r WHERE r.user_id=u.id AND r.reaction='hated') AS hated,
        (SELECT count(*) FROM reactions r WHERE r.user_id=u.id AND r.reaction='hidden') AS hidden,
        (SELECT count(*) FROM push_subscriptions p WHERE p.user_id=u.id) AS notifications,
        (SELECT max(at) FROM sign_ins i WHERE i.user_id=u.id) AS lastSignIn,
        (SELECT count(*) FROM sign_ins i WHERE i.user_id=u.id AND i.at>?) AS signIns,
        (SELECT opened FROM account_views a WHERE a.user_id=u.id AND a.day=?) AS openedToday,
        (SELECT sum(opened) FROM account_views a WHERE a.user_id=u.id AND a.day>=?) AS openedWeek
      FROM users u ORDER BY lastSignIn DESC,u.username LIMIT ${READERS_SHOWN}`).bind(me, month, today, first),
    env.DB.prepare(`SELECT u.username,i.term,i.weight,i.updated_at FROM interests i JOIN users u ON u.id=i.user_id
      WHERE i.weight>0 ORDER BY u.username,i.weight DESC LIMIT 3000`),
    env.DB.prepare(`SELECT u.username,s.category,
        sum(CASE r.reaction WHEN 'loved' THEN 3 WHEN 'liked' THEN 1 WHEN 'hated' THEN -3 ELSE -1 END) AS score
      FROM reactions r JOIN users u ON u.id=r.user_id JOIN stories s ON s.id=r.story_id
      GROUP BY u.username,s.category HAVING score>0 ORDER BY u.username,score DESC`),
    env.DB.prepare(`SELECT count(DISTINCT CASE WHEN created_at>? THEN guest_id END) AS day,count(DISTINCT guest_id) AS month
      FROM guest_reactions WHERE created_at>?`).bind(t - 86400, month),
    // Settings from Preferences ("Normal" has no row), in the site's tag order.
    env.DB.prepare(`SELECT u.username,t.category,t.level FROM tag_prefs t JOIN users u ON u.id=t.user_id
      LEFT JOIN categories c ON c.name=t.category ORDER BY u.username,c.position,t.category`),
    env.DB.prepare('SELECT u.username,c.status,count(*) AS n FROM comments c JOIN users u ON u.id=c.user_id GROUP BY u.username,c.status'),
    env.DB.prepare('SELECT u.username,n.status,count(*) AS n FROM notes n JOIN users u ON u.id=n.user_id GROUP BY u.username,n.status'),
    env.DB.prepare(`SELECT count(*) AS accounts,
        sum(EXISTS (SELECT 1 FROM sign_ins i WHERE i.user_id=u.id AND i.at>?)) AS active,
        sum(EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id=u.id)) AS notified,
        sum(u.brief_bell=1 AND EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id=u.id)) AS brief
      FROM users u`).bind(month),
    env.DB.prepare('SELECT day,opened1,opened2,opened3 FROM guest_days WHERE day>=?').bind(oldest),
    env.DB.prepare('SELECT day,count(*) AS opened1,sum(opened>=2) AS opened2,sum(opened>=3) AS opened3 FROM account_views WHERE day>=? GROUP BY day').bind(oldest),
    env.DB.prepare('SELECT day,sum(views) AS views FROM story_views WHERE day>=? GROUP BY day').bind(oldest),
    // Most active public stories over the last 7 days: views, reactions (one per reader and story) and shown comments.
    env.DB.prepare(`SELECT * FROM (SELECT s.id,s.title,s.category,coalesce(v.views,0) AS views,coalesce(v.today,0) AS today,
        coalesce(r.n,0)+coalesce(g.n,0) AS reactions,coalesce(c.n,0) AS comments,
        coalesce(v.views,0)*${SCORE.view}+(coalesce(r.n,0)+coalesce(g.n,0))*${SCORE.reaction}+coalesce(c.n,0)*${SCORE.comment} AS score
      FROM stories s
      LEFT JOIN (SELECT story_id,sum(views) AS views,sum(CASE WHEN day=? THEN views ELSE 0 END) AS today FROM story_views WHERE day>=? GROUP BY story_id) v ON v.story_id=s.id
      LEFT JOIN (SELECT story_id,count(DISTINCT user_id) AS n FROM reaction_log WHERE created_at>? AND ${REACTED} GROUP BY story_id) r ON r.story_id=s.id
      LEFT JOIN (SELECT story_id,count(DISTINCT guest_id) AS n FROM guest_reactions WHERE created_at>? AND ${REACTED} GROUP BY story_id) g ON g.story_id=s.id
      LEFT JOIN (SELECT story_id,count(*) AS n FROM comments WHERE status='shown' AND created_at>? GROUP BY story_id) c ON c.story_id=s.id
      WHERE ${PUBLIC}) WHERE score>0 ORDER BY score DESC,views DESC,id DESC LIMIT ${ACTIVE_SHOWN}`).bind(today, first, week, week, week)]);
  const top = (rows, value, n) => {
    const m = new Map();
    for (const r of rows) { if (!m.has(r.username)) m.set(r.username, []); m.get(r.username).push(r); }
    for (const [k, list] of m) m.set(k, list.sort((a, b) => value(b) - value(a)).slice(0, n));
    return m;
  };
  const byName = (rows, add) => {
    const m = new Map();
    for (const r of rows) { if (!m.has(r.username)) m.set(r.username, {}); add(m.get(r.username), r); }
    return m;
  };
  const words = top(interests.results, r => faded(r.weight, r.updated_at, t), 5), likes = top(tags.results, r => r.score, 3);
  const prefs = byName(settings.results, (o, r) => (o[r.level > 0 ? 'more' : 'less'] ||= []).push(r.category));
  const statuses = rows => byName(rows, (o, r) => { o[r.status] = r.n; });
  const said = statuses(comments.results), noted = statuses(notes.results);
  const sum = totals.results[0] || {};
  return {
    activity: activity.results.map(a => ({who: a.who, guest: Boolean(a.guest), reaction: a.reaction, at: a.at, id: a.id, title: a.title})),
    readers: people.results.map(p => {
      const c = said.get(p.username) || {}, n = noted.get(p.username) || {}, s = prefs.get(p.username) || {};
      return {username: p.username, you: Boolean(p.you), liked: p.liked, loved: p.loved, hated: p.hated, hidden: p.hidden,
        notifications: p.notifications, brief: Boolean(p.brief), lastSignIn: p.lastSignIn, signIns: p.signIns,
        opened: {today: p.openedToday || 0, week: p.openedWeek || 0},
        sort: p.sort || 'recommended', more: s.more || [], less: s.less || [],
        comments: {shown: c.shown || 0, held: c.held || 0, removed: c.removed || 0}, commentBlocked: Boolean(p.blocked),
        notes: {waiting: n.pending || 0, shown: n.shown || 0, rejected: n.rejected || 0},
        tags: (likes.get(p.username) || []).map(r => r.category), interests: (words.get(p.username) || []).map(r => r.term)};
    }),
    accounts: {total: sum.accounts || 0, active: sum.active || 0, notified: sum.notified || 0, brief: sum.brief || 0, shown: READERS_SHOWN},
    guests: {day: guests.results[0]?.day || 0, month: guests.results[0]?.month || 0},
    // Real readers per Pacific day, newest first: people who opened at least 1, 2 and 3 different stories (guests and
    // accounts together), how many of them were signed in, and story views.
    reach: days.map(day => {
      const g = guestDays.results.find(r => r.day === day) || {}, a = accountDays.results.find(r => r.day === day) || {};
      return {day, opened1: (g.opened1 || 0) + (a.opened1 || 0), opened2: (g.opened2 || 0) + (a.opened2 || 0),
        opened3: (g.opened3 || 0) + (a.opened3 || 0), accounts: a.opened1 || 0, views: viewDays.results.find(r => r.day === day)?.views || 0};
    }),
    // The same per day for all 30 days kept, oldest first, for the chart: people who opened at least one story, and
    // story views.
    trend: kept.slice().reverse().map(day => ({day,
      readers: (guestDays.results.find(r => r.day === day)?.opened1 || 0) + (accountDays.results.find(r => r.day === day)?.opened1 || 0),
      views: viewDays.results.find(r => r.day === day)?.views || 0})),
    active: active.results.map(s => ({id: s.id, title: s.title, category: s.category, views: s.views, today: s.today,
      reactions: s.reactions, comments: s.comments, score: s.score})),
    score: SCORE};
}
