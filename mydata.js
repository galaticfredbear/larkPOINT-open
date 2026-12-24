// Account → Download my data (GET /api/account/export): everything LarkPoint stores about the signed-in account, as a
// JSON file, for that account only. Left out on purpose: the password check (salt and verifier), session IDs, the
// account's internal ID, push encryption keys, anything about donations or payments, and moderation details that would
// help get around the comment filters. Story titles are included only while the story is still on the site.
import {rateLimit} from './auth.js';
import {PUBLIC} from './readers.js';
import {CREW_EXPORT} from './crew.js';
import {LOG_EXPORT} from './flightlog.js';

export const EXPORT_LIMIT = 5;   // downloads per account each hour
const iso = t => Number.isFinite(t) && t > 0 ? new Date(t * 1000).toISOString() : null;
// Only the push service's host ("fcm.googleapis.com"): the rest of the address works like a key for sending to you.
const pushHost = endpoint => { try { return new URL(endpoint).host; } catch { return null; } };
const title = `CASE WHEN ${PUBLIC} THEN s.title END AS title`;

// The queries, in the order exportData reads them. Every one is limited to this account.
export function exportQueries(db, userId) {
  const q = (sql, ...extra) => db.prepare(sql).bind(userId, ...extra);
  return [
    q('SELECT username,no_track,sort_pref,brief_bell,brief_sent_at,interests_built,comment_block FROM users WHERE id=?'),
    q('SELECT category AS tag,level FROM tag_prefs WHERE user_id=? ORDER BY category'),
    q(`SELECT r.story_id AS story,${title},r.reaction FROM reactions r LEFT JOIN stories s ON s.id=r.story_id WHERE r.user_id=? ORDER BY r.story_id DESC`),
    q('SELECT story_id AS story,reaction,created_at AS at FROM reaction_log WHERE user_id=? ORDER BY created_at DESC,id DESC'),
    q('SELECT term,weight,updated_at AS updated FROM interests WHERE user_id=? ORDER BY weight DESC,term'),
    q('SELECT at FROM sign_ins WHERE user_id=? ORDER BY at DESC'),
    q('SELECT endpoint,created_at AS added FROM push_subscriptions WHERE user_id=? ORDER BY created_at'),
    q('SELECT story_id AS story,sent_at AS at FROM notifications_sent WHERE user_id=? ORDER BY sent_at DESC'),
    q(`SELECT c.story_id AS story,${title},c.body AS text,c.status,c.created_at AS at,c.parent_id AS parent FROM comments c LEFT JOIN stories s ON s.id=c.story_id
      WHERE c.user_id=? ORDER BY c.created_at DESC,c.id DESC`),
    db.prepare(`SELECT c.story_id AS story,r.created_at AS at FROM comment_reports r JOIN comments c ON c.id=r.comment_id
      WHERE r.reporter=? ORDER BY r.created_at DESC`).bind('u:' + userId),
    q(`SELECT n.story_id AS story,${title},n.text,n.source,n.status,n.created_at AS at FROM notes n LEFT JOIN stories s ON s.id=n.story_id
      WHERE n.user_id=? ORDER BY n.created_at DESC,n.id DESC`),
    q('SELECT title,message,created_at AS at FROM feedback WHERE user_id=? ORDER BY created_at DESC,id DESC'),
    q('SELECT story_id AS story,reason,message,created_at AS at FROM reports WHERE user_id=? ORDER BY created_at DESC,id DESC'),
    q('SELECT day,opened FROM account_views WHERE user_id=? ORDER BY day DESC'),
    q(`SELECT v.story_id AS story,${title},v.saved_at AS at FROM saved_stories v LEFT JOIN stories s ON s.id=v.story_id
      WHERE v.user_id=? ORDER BY v.saved_at DESC,v.story_id DESC`),
    // Ko-fi support (supporters.js): the linked payments. The email itself is never stored, so it isn't here.
    q(`SELECT p.paid_at AS at,p.kind,p.tier,p.amount_cents,p.currency FROM kofi_links l JOIN kofi_payments p ON p.email_key=l.email_key
      WHERE l.user_id=? ORDER BY p.paid_at DESC`),
    // Show my bird (supporters.js): on unless they turned it off.
    q('SELECT show_bird FROM supporter_settings WHERE user_id=?'),
    // The Flight Crew (crew.js): their star, and their vote while it's still open.
    q(CREW_EXPORT.star),
    q(CREW_EXPORT.vote),
    // The Flight Log (flightlog.js): their question for the captain, while it waits.
    q(LOG_EXPORT),
    q(CREW_EXPORT.idea),
  ];
}

// The file's contents, from the query results above.
export function exportData(results, t = Math.floor(Date.now() / 1000)) {
  const rows = i => results[i]?.results ?? [];
  const user = rows(0)[0];
  if (!user) return null;
  return {
    about: 'Everything LarkPoint stores about your account, downloaded from Account → Download my data. Times are UTC. ' +
      'Your password is never stored (only a check value that can\'t be turned back into it), so it isn\'t here.',
    downloaded: iso(t),
    account: {username: user.username},
    settings: {
      newsDeskOrder: user.sort_pref || 'recommended',
      tags: Object.fromEntries(rows(1).map(r => [r.tag, r.level > 0 ? 'more' : 'less'])),
      morningBrief: Boolean(user.brief_bell),
      lastMorningBrief: iso(user.brief_sent_at),
      neverTrackMyAccount: Boolean(user.no_track),
      commentsBlocked: Boolean(user.comment_block),
    },
    reactions: rows(2).map(r => ({story: r.story, title: r.title ?? null, reaction: r.reaction})),
    reactionHistory: rows(3).map(r => ({story: r.story, reaction: r.reaction ?? null, at: iso(r.at)})),
    learnedInterests: {built: Boolean(user.interests_built), words: rows(4).map(r => ({word: r.term, weight: r.weight, updated: iso(r.updated)}))},
    signIns: rows(5).map(r => iso(r.at)),
    notifications: {
      devices: rows(6).map(r => ({added: iso(r.added), pushService: pushHost(r.endpoint)})),
      sent: rows(7).map(r => ({story: r.story, at: iso(r.at)})),
    },
    comments: rows(8).map(r => ({story: r.story, title: r.title ?? null, text: r.text, status: r.status, at: iso(r.at),
      ...(r.parent ? {replyTo: r.parent} : {})})),
    commentsYouReported: rows(9).map(r => ({story: r.story, at: iso(r.at)})),
    readerNotes: rows(10).map(r => ({story: r.story, title: r.title ?? null, text: r.text, source: r.source, status: r.status, at: iso(r.at)})),
    feedbackSent: rows(11).map(r => ({title: r.title, message: r.message, at: iso(r.at)})),
    problemsReported: rows(12).map(r => ({story: r.story, reason: r.reason, message: r.message, at: iso(r.at)})),
    storiesOpenedPerDay: rows(13).map(r => ({day: r.day, opened: r.opened})),
    savedStories: rows(14).map(r => ({story: r.story, title: r.title ?? null, saved: iso(r.at)})),
    kofiSupport: rows(15).map(r => ({at: iso(r.at), kind: r.kind, tier: r.tier, amount: r.amount_cents / 100, currency: r.currency})),
    kofiSettings: {showBirdOnComments: rows(16)[0]?.show_bird !== 0},
    flightCrew: {
      star: rows(17).map(r => ({shown: JSON.parse(r.shown), waiting: JSON.parse(r.waiting), sent: iso(r.at), onTheWallSince: iso(r.since)}))[0] ?? null,
      openVote: rows(18).map(r => ({choice: JSON.parse(r.choices)[r.choice], at: iso(r.at)}))[0] ?? null,
      topicSuggested: rows(20).map(r => ({topic: r.topic, sent: iso(r.at)}))[0] ?? null,
    },
    flightLog: {question: rows(19).map(r => ({text: r.question, asked: iso(r.at)}))[0] ?? null},
  };
}

// GET /api/account/export. Only from a LarkPoint page or the address bar, never from another site.
export async function accountExport(req, env, session, {json, error}) {
  if (!session) return error('Please sign in.', 401);
  const site = req.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'none') return error('Invalid request.', 403);
  if (!await rateLimit(env, 'export:' + session.userId, EXPORT_LIMIT, 3600))
    return error('You\'ve downloaded your data a few times in the last hour. Try again later.', 429);
  const t = Math.floor(Date.now() / 1000);
  const data = exportData(await env.DB.batch(exportQueries(env.DB, session.userId)), t);
  if (!data) return error('Please sign in.', 401);
  const day = new Date(t * 1000).toISOString().slice(0, 10);
  return json(data, 200, {'Content-Disposition': `attachment; filename="larkpoint-my-data-${day}.json"`});
}
