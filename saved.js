// Saved stories for signed-in readers: the Saved list on the news desk, kept with the account so it follows the reader to
// their other devices. Only which stories and when they were saved, at most SAVED_LIMIT, deleted with the account
// (ON DELETE CASCADE). Guests' Saved lists stay in their own browser's storage (public/app.js) and never reach LarkPoint.
//   GET  /api/saved                     the reader's saved stories that are still on the site, newest saved first
//   POST /api/saved {id, saved}         save (true) or remove (false) one story
//   POST /api/saved {merge: [ids]}      once, after signing in: add the stories this browser saved before (newest first)
//   POST /api/saved {clear: true}       remove them all
// Answers never include a user ID: only story details and when each was saved.
import {PUBLIC} from './readers.js';
import {sentencesUpTo} from './brief.js';
import {readMinutes} from './public/reading.js';

export const SAVED_LIMIT = 100;          // D1 takes at most 100 values per statement, which a merge needs
export const SAVED_CHANGES = 120;        // changes per account every 10 minutes
const SUMMARY = 300;                     // the start of each summary shown on the Saved page, in characters
const BODY_MAX = 4096;
const now = () => Math.floor(Date.now() / 1000);
const storyId = v => Number.isSafeInteger(v) && v > 0;
const SAVE = 'INSERT OR IGNORE INTO saved_stories(user_id,story_id,saved_at) VALUES(?,?,?)';
// Each account keeps its newest SAVED_LIMIT; older ones are dropped.
const trim = (db, userId) => db.prepare(`DELETE FROM saved_stories WHERE user_id=? AND story_id NOT IN
  (SELECT story_id FROM saved_stories WHERE user_id=? ORDER BY saved_at DESC,story_id DESC LIMIT ${SAVED_LIMIT})`).bind(userId, userId);

// What the Saved page shows for each story (the same as the list a browser keeps for guests), with its reading time.
export async function savedStories(db, userId) {
  const {results} = await db.prepare(`SELECT s.id,s.title,s.category,s.date,s.summary,s.unclear,
      CASE WHEN json_valid(s.sources) THEN json_array_length(s.sources) ELSE 0 END AS source_count,v.saved_at
    FROM saved_stories v JOIN stories s ON s.id=v.story_id WHERE v.user_id=? AND ${PUBLIC}
    ORDER BY v.saved_at DESC,v.story_id DESC LIMIT ${SAVED_LIMIT}`).bind(userId).all();
  return results.map(r => ({id: r.id, title: r.title, category: r.category, date: r.date, summary: sentencesUpTo(r.summary, SUMMARY),
    source_count: r.source_count, minutes: readMinutes(r.title, r.summary, r.unclear), savedAt: r.saved_at}));
}

// One change to the reader's list. Returns the answer, or {error, status}.
export async function savedChange(db, userId, data, t = now()) {
  if (data.clear === true) {
    await db.prepare('DELETE FROM saved_stories WHERE user_id=?').bind(userId).run();
    return {ok: true};
  }
  if (data.merge !== undefined) {
    if (!Array.isArray(data.merge) || data.merge.length > SAVED_LIMIT || !data.merge.every(storyId))
      return {error: `Send at most ${SAVED_LIMIT} story numbers.`, status: 400};
    const ids = [...new Set(data.merge)];
    if (!ids.length) return {ok: true, added: 0};
    // Only stories still on the site. They go on top, in this browser's order; ones already saved keep their place.
    const live = new Set((await db.prepare(`SELECT s.id FROM stories s WHERE s.id IN (${ids.map(() => '?').join(',')}) AND ${PUBLIC}`)
      .bind(...ids).all()).results.map(r => r.id));
    const keep = ids.filter(id => live.has(id));
    if (!keep.length) return {ok: true, added: 0};
    const out = await db.batch([...keep.map((id, i) => db.prepare(SAVE).bind(userId, id, t - i)), trim(db, userId)]);
    return {ok: true, added: out.slice(0, keep.length).reduce((n, r) => n + (r.meta?.changes || 0), 0)};
  }
  if (!storyId(data.id) || typeof data.saved !== 'boolean') return {error: 'Choose a story to save or remove.', status: 400};
  if (!data.saved) {
    await db.prepare('DELETE FROM saved_stories WHERE user_id=? AND story_id=?').bind(userId, data.id).run();
    return {ok: true, saved: false};
  }
  if (!await db.prepare(`SELECT 1 AS ok FROM stories s WHERE s.id=? AND ${PUBLIC}`).bind(data.id).first())
    return {error: 'This story isn\'t on LarkPoint anymore, so it can\'t be saved.', status: 404};
  const [, trimmed] = await db.batch([db.prepare(SAVE).bind(userId, data.id, t), trim(db, userId)]);
  return {ok: true, saved: true, dropped: trimmed.meta?.changes || 0};
}

// /api/saved. worker.js has already checked the method, and for POST that the request came from LarkPoint's own pages.
export async function savedApi(req, env, session, {json, error, rateLimit}) {
  if (!session) return error('Sign in to keep saved stories with your account.', 401);
  if (req.method !== 'POST') return json({stories: await savedStories(env.DB, session.userId)});
  if (Number(req.headers.get('Content-Length')) > BODY_MAX) return error('Request too large.', 413);
  const raw = await req.text();
  if (raw.length > BODY_MAX) return error('Request too large.', 413);
  let data;
  try { data = JSON.parse(raw); } catch { return error('Expected JSON.', 400); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return error('Expected an object.', 400);
  if (!await rateLimit(env, 'saved:' + session.userId, SAVED_CHANGES, 600)) return error('Too many changes in a short time. Wait a few minutes and try again.', 429);
  const result = await savedChange(env.DB, session.userId, data);
  return result.error ? error(result.error, result.status) : json(result);
}
