// The Flight Log (a Ko-fi perk for Falcon-15 and up): the editor's notes from behind the scenes, opinion pieces, Black
// Box looks at how one story was checked, and Ask the Captain, the monthly answers to supporters' questions. The page
// (#log, public/flightlog.js) is open to everyone, but only shows readers without the tier what each entry is called:
// its text never leaves the Worker for them. Entries are a table of their own, never stories, so none can end up on the
// news desk, in a feed or in a post. Tables: migrations/*_flight_log.sql. The two ways in, logAction (supporters) and
// logDecide (the editor, in Review → Supporters), answer {ok: true} or {problem, status}.
import {PUBLIC} from './readers.js';
import {OWNER_BIRD, TIERS, memberNow} from './supporters.js';

export const LOG_PRICE = 15;
export const LOG_KINDS = ['note', 'opinion', 'blackbox', 'captain'];
export const LOG_SIZES = {title: 100, text: 8000, least: 20, question: 280};
export const QUESTION_DAYS = 90;
const SHOWN = 100, NEWS_DAYS = 30, DAY = 86400;
const problem = (text, status = 400) => ({problem: text, status});
export const canRead = tier => tier === OWNER_BIRD || (TIERS.find(t => t.id === tier)?.price ?? 0) >= LOG_PRICE;
const size = text => [...text].length;
// One line, or the editor's text with its paragraphs: no control characters or stray spaces, and at most one empty line.
const clean = text => text.normalize('NFC').replace(/[^\P{Cc}\n]|\p{Bidi_Control}/gu, ' ');
const tidy = text => (typeof text === 'string' ? clean(text).replace(/\s+/g, ' ').trim() : '');
const tidyText = text => (typeof text === 'string' ? clean(text.replace(/\r\n?/g, '\n')).replace(/ +/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : '');

// ---- The page: GET /api/flight-log. Without the tier, the text isn't even read from the database.
export async function logView(db, {userId = '', tier = null, owner = ''}) {
  const open = canRead(tier);
  const [{results}, question] = await Promise.all([
    db.prepare(`SELECT l.id,l.kind,l.title,l.published_at AS at${open ? ',l.body,l.changed_at AS changed,l.story,s.id IS NOT NULL AS live' : ''} FROM flight_log l
      ${open ? `LEFT JOIN stories s ON s.id=json_extract(l.story,'$.id') AND ${PUBLIC} ` : ''}WHERE l.published_at IS NOT NULL ORDER BY l.published_at DESC,l.id DESC LIMIT ${SHOWN}`).all(),
    userId ? db.prepare('SELECT question,asked_at AS at FROM captain_questions WHERE user_id=?').bind(userId).first() : null]);
  return {open, entries: results.map(({id, kind, title, at, body, changed, story, live}) => ({id, kind, title, at,
    ...(open ? {text: body, ...(changed > at ? {changed} : {}), ...(story ? {story: {...JSON.parse(story), live: Boolean(live)}} : {})} : {})})),
    you: userId ? {captain: userId === owner, question: question ? {text: question.question, at: question.at} : null} : null};
}
// The newest entry of the last month ({id, kind, title}), for the line on a supporter's news desk.
export const logNews = async (db, now) => (await db.prepare('SELECT id,kind,title FROM flight_log WHERE published_at>? ORDER BY published_at DESC,id DESC LIMIT 1').bind(now - NEWS_DAYS * DAY).first()) ?? null;

// POST /api/flight-log: a question for the captain (new or changed), or taking it back.
export async function logAction(db, {userId, tier, owner, data, now}) {
  if (!userId) return problem('Please sign in.', 401);
  if (data?.action === 'unask') { await db.prepare('DELETE FROM captain_questions WHERE user_id=?').bind(userId).run(); return {ok: true}; }
  if (data?.action !== 'ask') return problem('Choose a listed action.');
  if (userId === owner) return problem('You\'re the captain: the questions come to you.', 403);
  if (!canRead(tier)) return problem('That\'s for Falcon-15 supporters and up.', 403);
  const question = tidy(data.question);
  if (size(question) < 5 || size(question) > LOG_SIZES.question) return problem(`A question needs 5 to ${LOG_SIZES.question} characters.`);
  if (/https?:|www\./i.test(question)) return problem('Plain words only, please: no links.');
  // Replaced, never changed in place: the new row's number means the new words.
  await db.prepare('INSERT OR REPLACE INTO captain_questions(user_id,question,asked_at) VALUES(?,?,?)').bind(userId, question, now).run();
  return {ok: true};
}
export const logNightly = (db, now) => db.prepare('DELETE FROM captain_questions WHERE asked_at<?').bind(now - QUESTION_DAYS * DAY).run();

// ---- Review → Supporters (the editor only): the entries, drafts first, and the questions, oldest first.
export async function logReview(db) {
  const [entries, questions] = await Promise.all([
    db.prepare('SELECT id,kind,title,body AS text,story,changed_at AS changed,published_at AS published FROM flight_log ORDER BY published_at IS NOT NULL,COALESCE(published_at,changed_at) DESC,id DESC').all(),
    db.prepare('SELECT q.id,u.username,q.question AS text,q.asked_at AS asked FROM captain_questions q JOIN users u ON u.id=q.user_id ORDER BY q.asked_at,q.id').all()]);
  return {entries: entries.results.map(e => ({...e, story: JSON.parse(e.story)})), questions: questions.results};
}
// Something monthly is due: somebody's membership has it, and there was nothing in the last 30 days (for the tab's number).
export const LOG_DUE = `SELECT EXISTS(${memberNow(LOG_PRICE)}) AND NOT EXISTS(SELECT 1 FROM flight_log WHERE published_at>unixepoch()-${NEWS_DAYS * DAY}) AS n`;

// A story's own record, for a Black Box: when it was drafted and approved, its sources, and when it was corrected.
async function recordOf(db, id) {
  const s = await db.prepare("SELECT id,title,category,created_at,reviewed_at,corrected_at,correction,sources FROM stories WHERE id=? AND status='published' AND removed=0").bind(id).first();
  if (!s) return null;
  let sources = [];
  try { sources = JSON.parse(s.sources).filter(x => typeof x?.name === 'string' && /^https:/.test(x.url)).map(({name, url}) => ({name, url})); } catch { /* none listed */ }
  return {id: s.id, title: s.title, tag: s.category, drafted: s.created_at, approved: s.reviewed_at || null, ...(s.correction && s.corrected_at ? {corrected: s.corrected_at} : {}), sources};
}
export const LOG_ACTIONS = ['logsave', 'logdown', 'logdelete', 'logskip'];
// check: worker.js ADMIN_CHECK, added to every write.
export async function logDecide(db, data, now, check = {sql: '', args: []}) {
  const write = async (sql, ...args) => (await db.prepare(sql + check.sql).bind(...args, ...check.args).run()).meta.changes;
  const gone = problem('That entry isn\'t there any more. Reload the page.', 409), whole = n => Number.isSafeInteger(n) && n > 0;
  if (data.action === 'logskip') return whole(data.question) && await write('DELETE FROM captain_questions WHERE id=?', data.question) ? {ok: true} : problem('That question was changed or taken back. Reload the page.', 409);
  if (data.action !== 'logsave') {
    const row = whole(data.id) ? await db.prepare('SELECT published_at FROM flight_log WHERE id=?').bind(data.id).first() : null;
    if (!row) return gone;
    if (data.action === 'logdown') return await write('UPDATE flight_log SET published_at=NULL WHERE id=? AND published_at IS NOT NULL', data.id) ? {ok: true} : problem('It isn\'t published.', 409);
    if (row.published_at) return problem('Take it down first, then delete it.', 409);
    return await write('DELETE FROM flight_log WHERE id=? AND published_at IS NULL', data.id) ? {ok: true} : gone;
  }
  const {kind, publish} = data, title = tidy(data.title), text = tidyText(data.text), old = data.id === undefined || data.id === null ? null
    : whole(data.id) ? await db.prepare('SELECT story,published_at FROM flight_log WHERE id=?').bind(data.id).first() : undefined;
  if (data.id !== undefined && data.id !== null && !old) return gone;
  if (!LOG_KINDS.includes(kind)) return problem('Choose what kind of entry it is.');
  if (typeof publish !== 'boolean') return problem('Publish or keep it as a draft?');
  if (!title || size(title) > LOG_SIZES.title) return problem(`It needs a title of up to ${LOG_SIZES.title} characters.`);
  if (size(text) > LOG_SIZES.text) return problem('Keep the text to 8,000 characters.');
  if (publish && size(text) < LOG_SIZES.least) return problem(`The text needs at least ${LOG_SIZES.least} characters.`);
  if (!publish && old?.published_at) return problem('It\'s published. Publish the changes, or take it down first.', 409);
  let story = null;
  if (kind === 'blackbox') {
    const kept = old?.story ? JSON.parse(old.story) : null;
    if (whole(data.story)) story = await recordOf(db, data.story) || (kept?.id === data.story ? kept : null);
    if (whole(data.story) && !story) return problem('There\'s no published story with that number.', 404);
    if (!story && publish) return problem('A Black Box is about one story: add the story\'s number.');
  }
  const kept = story && JSON.stringify(story), used = kind === 'captain' && publish && Array.isArray(data.questions) ? data.questions.filter(whole).slice(0, 200) : [];
  const [saved] = await db.batch([
    old ? db.prepare(`UPDATE flight_log SET kind=?,title=?,body=?,story=?,changed_at=?,published_at=CASE WHEN ? THEN COALESCE(published_at,?) END WHERE id=?${check.sql} RETURNING id`).bind(kind, title, text, kept, now, publish ? 1 : 0, now, data.id, ...check.args)
      : db.prepare(`INSERT INTO flight_log(kind,title,body,story,changed_at,published_at) SELECT ?,?,?,?,?,? WHERE 1=1${check.sql} RETURNING id`).bind(kind, title, text, kept, now, publish ? now : null, ...check.args),
    // The questions these answers used are done, each only if it's still the one the editor saw.
    db.prepare(`DELETE FROM captain_questions WHERE id IN (SELECT value FROM json_each(?))${check.sql}`).bind(JSON.stringify(used), ...check.args)]);
  return saved.results.length ? {ok: true, id: saved.results[0].id} : problem('Nothing was saved. Unlock admin access again, then retry.', 409);
}

// Account → Download my data (mydata.js): the question they have waiting.
export const LOG_EXPORT = 'SELECT question,asked_at AS at FROM captain_questions WHERE user_id=?';
