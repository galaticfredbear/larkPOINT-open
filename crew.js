// The Flight Crew (a Ko-fi perk for Eagle-20 and up): the monthly vote on what LarkPoint digs into or builds next, the
// topics the crew suggests for it, and the wall, where a supporter can hang a star. The page (#crew, public/crew.js) is
// open to everyone. A vote picks a topic, never what a story says, and its count stays sealed until it closes. Tables:
// migrations/0603_flight_crew.sql and *_flight_log.sql (crew_ideas). The two ways in, crewAction (the crew) and
// crewDecide (the editor, in Review → Supporters), answer {ok: true} or {problem, status}.
import {PUBLIC} from './readers.js';
import {looksLikeStaff} from './staffnames.js';
import {OWNER_BIRD, TIERS, supportersAmong, memberNow} from './supporters.js';

export const CREW_PRICE = 20;
export const POLL_KINDS = ['topic', 'tool'];
export const POLL_DAYS = [3, 7, 14, 21, 28];
export const POLL_CHOICES = {least: 2, most: 5, length: 80};
export const STAR_SIZES = {name: 16, star: 24, line: 50};
export const IDEA_DAYS = 90;   // how long a suggested topic waits for a vote
const PAST = 12;   // how many closed votes the page shows
const STARS = 500;
const problem = (text, status = 400) => ({problem: text, status});
export const isCrew = tier => tier === OWNER_BIRD || (TIERS.find(t => t.id === tier)?.price ?? 0) >= CREW_PRICE;
const tidy = text => (typeof text === 'string' ? text.normalize('NFC').replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ').replace(/\s+/g, ' ').trim() : '');
const size = text => [...text].length;

// ---- The vote
// Counts what has closed, once, and deletes the single votes in the same step.
const settle = (db, now) => db.batch([
  db.prepare(`UPDATE crew_polls SET totals=(SELECT json_group_object(choice,n) FROM (SELECT choice,COUNT(*) AS n FROM crew_votes WHERE poll_id=crew_polls.id GROUP BY choice))
    WHERE closes_at<=? AND totals IS NULL`).bind(now),
  db.prepare('DELETE FROM crew_votes WHERE poll_id IN (SELECT id FROM crew_polls WHERE totals IS NOT NULL)')]);
// The newest votes, the open one first. A closed one has its totals, what won, and the choices that tied while the editor
// still has to settle it (all of them when nobody voted).
async function readPolls(db, now) {
  const read = async () => (await db.prepare(`SELECT p.id,p.kind,p.choices,p.closes_at,p.totals,p.pick,p.story_id,s.title FROM crew_polls p
    LEFT JOIN stories s ON s.id=p.story_id AND ${PUBLIC} ORDER BY p.id DESC LIMIT ${PAST + 1}`).all()).results;
  let rows = await read();
  if (rows.some(p => p.closes_at <= now && !p.totals)) { await settle(db, now); rows = await read(); }
  return rows.map(p => {
    const poll = {id: p.id, kind: p.kind, choices: JSON.parse(p.choices)};
    if (!p.totals) return {...poll, open: true, closes: p.closes_at};
    const counts = JSON.parse(p.totals), totals = poll.choices.map((_, i) => counts[i] ?? 0), top = Math.max(...totals);
    const first = totals.flatMap((n, i) => (n === top ? [i] : [])), pick = first.length === 1 ? first[0] : p.pick;
    return {...poll, closed: p.closes_at, totals, pick, tied: pick === null ? first : [], story: p.title ? {id: p.story_id, title: p.title} : null, storyId: p.story_id};
  });
}
// The open vote a crew member hasn't used yet, for the line on their news desk.
export async function voteWaiting(db, userId, now) {
  return (await db.prepare('SELECT id FROM crew_polls p WHERE closes_at>? AND NOT EXISTS (SELECT 1 FROM crew_votes v WHERE v.poll_id=p.id AND v.user_id=?) LIMIT 1').bind(now, userId).first())?.id ?? null;
}
// Every night, so a closed vote is counted, and its single votes gone, even if nobody opened the page. Suggestions no vote
// took go too.
export const crewNightly = (db, now) => Promise.all([settle(db, now), db.prepare('DELETE FROM crew_ideas WHERE sent_at<?').bind(now - IDEA_DAYS * 86400).run()]);

// ---- The wall
const starJson = ({name, star, line}) => JSON.stringify({name, star, line});
function readStar(data, owner) {
  const text = {name: tidy(data.name), star: tidy(data.star), line: tidy(data.line)};
  if (size(text.name) < 2 || size(text.name) > STAR_SIZES.name) return problem(`Your name on the wall needs 2 to ${STAR_SIZES.name} characters.`);
  if (size(text.star) < 2 || size(text.star) > STAR_SIZES.star) return problem(`Your star's name needs 2 to ${STAR_SIZES.star} characters.`);
  if (size(text.line) > STAR_SIZES.line) return problem(`Keep the line to ${STAR_SIZES.line} characters.`);
  if (Object.values(text).some(t => /[<>@]|https?:|www\./i.test(t) || /[a-z\d-]\.[a-z]{2,}/.test(t))) return problem('Plain words only, please: no links, and none of these: < > @');
  if (!owner && [text.name, text.star].some(looksLikeStaff)) return problem('That name looks like LarkPoint\'s own. Choose another one.');
  return {text};
}
// The stars of everyone who's crew right now, in the order they came aboard. No usernames, and no bird for someone who
// turned theirs off.
async function readStars(db, {userId, owner, now}) {
  const rows = (await db.prepare(`SELECT c.user_id,c.shown,COALESCE(s.show_bird,1) AS show_bird FROM crew_stars c LEFT JOIN supporter_settings s ON s.user_id=c.user_id
    WHERE c.shown IS NOT NULL ORDER BY c.since,c.user_id LIMIT ${STARS}`).all()).results;
  if (!rows.length) return [];
  const support = await supportersAmong(db, rows.map(r => r.user_id), now);
  return rows.flatMap(r => {
    const mine = r.user_id === owner ? {tier: OWNER_BIRD, bird: OWNER_BIRD, feathers: 0} : support.get(r.user_id);
    if (!isCrew(mine?.tier)) return [];
    return [{...JSON.parse(r.shown), ...(r.show_bird ? {bird: mine.bird, ...(mine.feathers ? {feathers: mine.feathers} : {})} : {}), ...(userId && r.user_id === userId ? {mine: true} : {})}];
  });
}

// ---- The page: GET /api/crew. you: null without an account.
export async function crewView(db, {userId = '', tier = null, owner = '', now}) {
  const mineIn = sql => (userId ? db.prepare(sql).bind(userId).first() : null);
  const [polls, stars, star, idea] = await Promise.all([readPolls(db, now), readStars(db, {userId, owner, now}),
    mineIn('SELECT shown,waiting,declined FROM crew_stars WHERE user_id=?'), mineIn('SELECT topic FROM crew_ideas WHERE user_id=?')]);
  const open = polls.find(p => p.open), mine = open && userId ? await db.prepare('SELECT choice FROM crew_votes WHERE poll_id=? AND user_id=?').bind(open.id, userId).first() : null;
  return {stars, poll: open ? {id: open.id, kind: open.kind, choices: open.choices, closes: open.closes, ...(mine ? {mine: mine.choice} : {})} : null,
    past: polls.filter(p => !p.open).slice(0, PAST).map(({storyId, ...p}) => p),
    you: userId ? {crew: isCrew(tier), owner: userId === owner, idea: idea?.topic ?? null, star: star ? {shown: JSON.parse(star.shown), waiting: JSON.parse(star.waiting), declined: Boolean(star.declined)} : null} : null};
}
// POST /api/crew: a vote, a topic for a later one, or a star (new or changed); or taking the star or the topic back, which
// works after a membership ends too.
export async function crewAction(db, {userId, tier, owner, data, now}) {
  if (!userId) return problem('Please sign in.', 401);
  const captain = userId === owner;
  if (data?.action === 'unstar') { await db.prepare('DELETE FROM crew_stars WHERE user_id=?').bind(userId).run(); return {ok: true}; }
  if (data?.action === 'unidea') { await db.prepare('DELETE FROM crew_ideas WHERE user_id=?').bind(userId).run(); return {ok: true}; }
  if (!['vote', 'star', 'idea'].includes(data?.action)) return problem('Choose a listed action.');
  if (!isCrew(tier)) return problem('That\'s for Eagle-20 supporters and up.', 403);
  if (data.action === 'vote') {
    if (captain) return problem('You opened this one, captain. Your say comes if it\'s a tie.', 403);
    if (!Number.isSafeInteger(data.choice) || data.choice < 0 || data.choice >= POLL_CHOICES.most || !Number.isSafeInteger(data.poll)) return problem('Choose one of the listed topics.');
    const poll = await db.prepare('SELECT json_array_length(choices) AS n FROM crew_polls WHERE id=? AND closes_at>?').bind(data.poll, now).first();
    if (!poll) return problem('That vote has closed.', 409);
    if (data.choice >= poll.n) return problem('Choose one of the listed topics.');
    // Checked again as it's written, so a vote that arrives while it's being counted never counts, or stays behind.
    const {meta} = await db.prepare(`INSERT INTO crew_votes(poll_id,user_id,choice,voted_at) SELECT id,?,?,? FROM crew_polls WHERE id=? AND closes_at>? AND totals IS NULL
      ON CONFLICT(poll_id,user_id) DO UPDATE SET choice=excluded.choice,voted_at=excluded.voted_at`).bind(userId, data.choice, now, data.poll, now).run();
    return meta.changes ? {ok: true} : problem('That vote has closed.', 409);
  }
  if (data.action === 'idea') {
    if (captain) return problem('You pick the choices, captain. Type yours in Review.', 403);
    const topic = tidy(data.topic);
    if (size(topic) < 5 || size(topic) > POLL_CHOICES.length) return problem(`A topic needs 5 to ${POLL_CHOICES.length} characters.`);
    if (/https?:|www\./i.test(topic)) return problem('Plain words only, please: no links.');
    // Replaced, never changed in place, so its number always means the words the editor saw.
    await db.prepare('INSERT OR REPLACE INTO crew_ideas(user_id,topic,sent_at) VALUES(?,?,?)').bind(userId, topic, now).run();
    return {ok: true};
  }
  const {text, ...refused} = readStar(data, captain);
  if (!text) return refused;
  // The editor's own star needs nobody's check. Anyone else's waits, while the old one stays up.
  await (captain ? db.prepare(`INSERT INTO crew_stars(user_id,shown,sent_at,since) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET shown=excluded.shown,waiting=NULL,declined=0,sent_at=excluded.sent_at`).bind(userId, starJson(text), now, now)
    : db.prepare(`INSERT INTO crew_stars(user_id,waiting,sent_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET
      waiting=CASE WHEN shown=excluded.waiting THEN NULL ELSE excluded.waiting END,declined=0,sent_at=excluded.sent_at`).bind(userId, starJson(text), now)).run();
  return {ok: true};
}

// ---- Review → Supporters (the editor only): the open vote with how many have voted (not for what), the closed ones, the
// topics the crew suggested, and the stars waiting for a look or already up.
export async function crewReview(db, now) {
  const polls = await readPolls(db, now), open = polls.find(p => p.open);
  const [voted, stars, ideas] = await Promise.all([open ? db.prepare('SELECT COUNT(*) AS n FROM crew_votes WHERE poll_id=?').bind(open.id).first() : null,
    db.prepare(`SELECT u.username,c.shown,c.waiting,c.sent_at AS sent FROM crew_stars c JOIN users u ON u.id=c.user_id WHERE c.waiting IS NOT NULL OR c.shown IS NOT NULL ORDER BY c.sent_at,u.username LIMIT ${STARS}`).all(),
    db.prepare('SELECT i.id,u.username,i.topic FROM crew_ideas i JOIN users u ON u.id=i.user_id ORDER BY i.sent_at,i.id').all()]);
  const rows = stars.results.map(r => ({username: r.username, sent: r.sent, shown: JSON.parse(r.shown), text: JSON.parse(r.waiting)}));
  return {poll: open ? {id: open.id, kind: open.kind, choices: open.choices, closes: open.closes, voted: voted.n} : null, past: polls.filter(p => !p.open).slice(0, PAST),
    ideas: ideas.results, waiting: rows.filter(r => r.text), up: rows.filter(r => !r.text).map(({text, ...r}) => r)};
}
// How many stars wait for a look, for the tab's number.
export const STARS_WAITING = 'SELECT COUNT(*) AS n FROM crew_stars WHERE waiting IS NOT NULL';
// The monthly vote is due: somebody's membership has it, none is open, and none was opened in the last 30 days.
export const VOTE_DUE = `SELECT EXISTS(${memberNow(CREW_PRICE)}) AND NOT EXISTS(SELECT 1 FROM crew_polls WHERE closes_at>unixepoch() OR opened_at>unixepoch()-30*86400) AS n`;
export const CREW_ACTIONS = ['crewopen', 'crewclose', 'crewdrop', 'crewpick', 'crewstory', 'crewstar', 'crewstardown', 'crewidea'];
// check: worker.js ADMIN_CHECK, added to every write.
export async function crewDecide(db, data, now, check = {sql: '', args: []}) {
  const write = async (sql, ...args) => (await db.prepare(sql + check.sql).bind(...args, ...check.args).run()).meta.changes;
  if (data.action === 'crewopen') {
    const choices = (Array.isArray(data.choices) ? data.choices : []).map(tidy).filter(Boolean), {least, most, length} = POLL_CHOICES;
    if (!POLL_KINDS.includes(data.kind)) return problem('Choose what the vote is about.');
    if (choices.length < least || choices.length > most) return problem(`A vote needs ${least} to ${most} choices.`);
    if (choices.some(c => size(c) < 2 || size(c) > length)) return problem(`Each choice needs 2 to ${length} characters.`);
    if (new Set(choices.map(c => c.toLowerCase())).size < choices.length) return problem('One of the choices is there twice.');
    if (!POLL_DAYS.includes(data.days)) return problem('Choose how many days it stays open.');
    const made = await db.prepare(`INSERT INTO crew_polls(kind,choices,opened_at,closes_at) SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM crew_polls WHERE closes_at>?)${check.sql} RETURNING id`)
      .bind(data.kind, JSON.stringify(choices), now, now + data.days * 86400, now, ...check.args).first();
    if (!made) return problem('A vote is already open. Close it first.', 409);
    // The suggestions this vote took, word for word, are done.
    await db.prepare('DELETE FROM crew_ideas WHERE lower(topic) IN (SELECT lower(value) FROM json_each(?))').bind(JSON.stringify(choices)).run();
    return {ok: true, id: made.id};
  }
  if (data.action === 'crewidea') return Number.isSafeInteger(data.idea) && await write('DELETE FROM crew_ideas WHERE id=?', data.idea) ? {ok: true} : problem('That suggestion was changed or taken back. Reload the page.', 409);
  if (data.action === 'crewstar' || data.action === 'crewstardown') {
    const whose = 'user_id=(SELECT id FROM users WHERE username=?)', who = typeof data.username === 'string' ? data.username : '';
    if (data.action === 'crewstardown') return await write(`UPDATE crew_stars SET shown=NULL,waiting=NULL,declined=1 WHERE ${whose}`, who) ? {ok: true} : problem('That star isn\'t there any more.', 409);
    const seen = data.text && typeof data.text === 'object' ? starJson(data.text) : '';
    const done = data.approve === true ? await write(`UPDATE crew_stars SET shown=waiting,waiting=NULL,declined=0,since=COALESCE(since,?) WHERE waiting=? AND ${whose}`, now, seen, who)
      : await write(`UPDATE crew_stars SET waiting=NULL,declined=1 WHERE waiting=? AND ${whose}`, seen, who);
    return done ? {ok: true} : problem('That star changed since you opened this page. Look at the new one first.', 409);
  }
  if (!Number.isSafeInteger(data.poll)) return problem('Choose a listed vote.');
  if (data.action === 'crewdrop') return await write('DELETE FROM crew_polls WHERE id=?', data.poll) ? {ok: true} : problem('That vote isn\'t there any more.', 409);
  if (data.action === 'crewclose') {
    if (!await write('UPDATE crew_polls SET closes_at=? WHERE id=? AND closes_at>?', now, data.poll, now)) return problem('That vote has closed already.', 409);
    await settle(db, now);
    return {ok: true};
  }
  const poll = (await readPolls(db, now)).find(p => p.id === data.poll && !p.open);
  if (!poll) return problem('That vote is still open.', 409);
  if (data.action === 'crewpick') {
    if (!poll.tied.includes(data.choice)) return problem('Only a tie needs you, and only one of the choices that tied.', 409);
    return await write('UPDATE crew_polls SET pick=? WHERE id=?', data.choice, data.poll) ? {ok: true} : problem('That vote isn\'t there any more.', 409);
  }
  // crewstory: the story that came of it, by number; none takes it off again.
  const story = data.story === null ? null : Number.isSafeInteger(data.story) ? data.story : 0;
  if (story !== null && !await db.prepare('SELECT 1 AS yes FROM stories WHERE id=?').bind(story).first()) return problem('There\'s no story with that number.', 404);
  return await write('UPDATE crew_polls SET story_id=? WHERE id=?', story, data.poll) ? {ok: true} : problem('That vote isn\'t there any more.', 409);
}

// Account → Download my data (mydata.js): the star, the topic they suggested, and the vote while it's still open (a closed
// vote keeps no names).
export const CREW_EXPORT = {idea: 'SELECT topic,sent_at AS at FROM crew_ideas WHERE user_id=?', star: 'SELECT shown,waiting,sent_at AS at,since FROM crew_stars WHERE user_id=?',
  vote: 'SELECT v.choice,v.voted_at AS at,p.choices FROM crew_votes v JOIN crew_polls p ON p.id=v.poll_id WHERE v.user_id=? ORDER BY v.poll_id DESC LIMIT 1'};
