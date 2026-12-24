// The Flight Log on the server (flightlog.js, migrations/*_flight_log.sql, worker.js): the editor's entries for
// Falcon-15 supporters and up, the questions they send, and what everyone else gets (titles only). Against an in-memory
// copy of the real database, and through the real Worker.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {LOG_KINDS, LOG_SIZES, QUESTION_DAYS, canRead, logView, logAction, logReview, logDecide, logNightly, logNews} from '../flightlog.js';
import {READY, site, OWNER} from './helpers/worker.mjs';

const live = {skip: READY ? false : 'needs Node 22.15 or newer'};
const DAY = 86400, NOW = Math.floor(Date.now() / 1000), TEXT = 'We rebuilt the engine room this month, and nothing fell off.';
let paid = 0;
async function logSite() {
  const s = await site(), db = s.env.DB, captainSession = s.signIn(OWNER, {admin: true}), owner = s.userId(OWNER);
  const member = (name, tier = 'falcon15', {ago = 5} = {}) => {
    const session = s.signIn(name), id = s.userId(name);
    if (tier) {
      s.db.prepare("INSERT INTO kofi_payments(message_id,kind,tier,amount_cents,currency,paid_at,email_key) VALUES(?,'membership',?,1500,'USD',?,?)").run(`log${++paid}`, tier, NOW - ago * DAY, 'key-' + name);
      s.db.prepare('INSERT OR IGNORE INTO kofi_links(email_key,user_id) VALUES(?,?)').run('key-' + name, id);
    }
    const as = {userId: id, tier, owner};
    return {session, id, act: (data, t = NOW) => logAction(db, {...as, data, now: t}), view: () => logView(db, as), get: async () => (await s.ask('/api/flight-log', {session})).body, post: body => s.ask('/api/flight-log', {session, body})};
  };
  const decide = (data, t = NOW) => logDecide(db, data, t), review = () => logReview(db);
  const save = async (over = {}, t = NOW) => decide({action: 'logsave', kind: 'note', title: 'December in the hangar', text: TEXT, publish: true, ...over}, t);
  return {...s, d1: db, owner, captainSession, member, decide, review, save, count: table => s.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n};
}

test('the Flight Log is for Falcon-15 and up, and the editor', () => {
  assert.deepEqual([null, 'duck', 'lark5', 'swift10', 'falcon15', 'eagle20', 'macaw50', 'phoenix', 'nonsense'].map(canRead), [false, false, false, false, true, true, true, true, false]);
  assert.deepEqual(LOG_KINDS, ['note', 'opinion', 'blackbox', 'captain']);
});

test('flight log: supporters read the entries, newest first; everyone else gets the kind, title and date, and nothing of the text', async () => {
  const s = await logSite(), first = await s.save({}, NOW - 3 * DAY), second = await s.save({kind: 'opinion', title: 'Why I like slow news', text: 'Slow news is kinder.\n\nThat\'s my view.'}, NOW - DAY);
  assert.ok(first.ok && second.id > first.id);
  const falcon = await s.member('falcon').view();
  assert.equal(falcon.open, true);
  assert.deepEqual(falcon.entries.map(e => [e.id, e.kind, e.title, e.at]), [[second.id, 'opinion', 'Why I like slow news', NOW - DAY], [first.id, 'note', 'December in the hangar', NOW - 3 * DAY]]);
  assert.equal(falcon.entries[0].text, 'Slow news is kinder.\n\nThat\'s my view.', 'paragraphs stay');
  for (const view of [await logView(s.d1, {}), await s.member('lark', 'lark5').view(), await s.member('swift', 'swift10').view(), await s.member('nobody', null).view()]) {
    assert.equal(view.open, false);
    assert.deepEqual(view.entries.map(e => Object.keys(e).sort()), [['at', 'id', 'kind', 'title'], ['at', 'id', 'kind', 'title']]);
    assert.doesNotMatch(JSON.stringify(view), /engine room|kinder/);
  }
});

test('flight log: a draft is only the editor\'s, until it\'s published; a published one can be changed, taken down and deleted', async () => {
  const s = await logSite(), falcon = s.member('falcon'), {id} = await s.save({publish: false, text: 'Half a thought'}, NOW - 5 * DAY);
  assert.deepEqual((await falcon.view()).entries, []);
  assert.deepEqual((await s.review()).entries.map(e => [e.id, e.published, e.text]), [[id, null, 'Half a thought']]);
  assert.deepEqual(await s.save({id, text: TEXT}, NOW - 4 * DAY), {ok: true, id});
  assert.equal((await falcon.view()).entries[0].at, NOW - 4 * DAY);
  assert.equal((await falcon.view()).entries[0].changed, undefined);
  await s.save({id, text: TEXT + ' Almost.'}, NOW - DAY);
  const [entry] = (await falcon.view()).entries;
  assert.deepEqual([entry.at, entry.changed, entry.text], [NOW - 4 * DAY, NOW - DAY, TEXT + ' Almost.'], 'it keeps its place, and says when it changed');
  assert.match((await s.decide({action: 'logdelete', id})).problem, /Take it down first/);
  assert.deepEqual(await s.decide({action: 'logdown', id}), {ok: true});
  assert.deepEqual((await falcon.view()).entries, []);
  assert.equal((await s.decide({action: 'logdown', id})).status, 409);
  assert.deepEqual(await s.decide({action: 'logdelete', id}), {ok: true});
  assert.equal(s.count('flight_log'), 0);
  assert.equal((await s.save({id: 999})).status, 409, 'an entry that isn\'t there any more isn\'t made again by accident');
});

test('flight log: what an entry needs', async () => {
  const s = await logSite();
  for (const [over, why] of [[{kind: 'news'}, /kind/], [{title: ' '}, /title/], [{title: 'x'.repeat(LOG_SIZES.title + 1)}, /100/], [{text: 'Too short'}, /at least 20/], [{text: 'x'.repeat(LOG_SIZES.text + 1)}, /8,000/],
    [{title: 5}, /title/], [{publish: 'yes'}, /Publish or keep/]]) assert.match((await s.save(over)).problem || '', why, JSON.stringify(over).slice(0, 60));
  assert.ok((await s.save({publish: false, text: ''})).ok, 'a draft can be empty');
  assert.match((await s.save({publish: false, title: ''})).problem, /title/);
  const turn = String.fromCodePoint(0x202e), bell = String.fromCodePoint(7);
  await s.save({title: `  Two   spaces${turn} `, text: `One line.\r\nTwo line.\n\n\n\nA paragraph${bell} after it.   \n`});
  const e = (await s.review()).entries.find(x => x.title === 'Two spaces');
  assert.equal(e.text, 'One line.\nTwo line.\n\nA paragraph after it.', 'tidied: no control characters, no stray spaces, at most one empty line');
});

test('black box: carries the story\'s own record, which stays after the story has left the site', async () => {
  const s = await logSite(), falcon = s.member('falcon'), box = over => s.save({kind: 'blackbox', title: 'How we checked the dam story', ...over});
  s.db.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,created_at,reviewed_at,expires_at,correction,corrected_at) VALUES(9000001,'Weather & Disasters','Dam gate fails','2026-12-20','S.','U.',?,'published',?,?,?,?,?)`)
    .run(JSON.stringify([{name: 'KQED', url: 'https://kqed.example/dam', note: 'n'}, {name: 'State water agency', url: 'https://water.example/dam', note: 'n'}]), NOW - 9 * DAY, NOW - 8 * DAY, NOW + DAY, 'The gate is 40 feet, not 14.', NOW - 7 * DAY);
  s.db.prepare("INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,created_at,expires_at) VALUES(9000002,'Tech','Only a draft','2026-12-20','S.','U.','[]','pending',?,?)").run(NOW, NOW + DAY);
  for (const [story, why] of [[undefined, /story/], [null, /story/], ['9000001', /story/], [9000009, /no published story/i], [9000002, /no published story/i]]) assert.match((await box({story})).problem, why, String(story));
  assert.ok((await box({story: null, publish: false})).ok, 'a draft can wait for its story');
  const {id} = await box({story: 9000001});
  const record = {id: 9000001, title: 'Dam gate fails', tag: 'Weather & Disasters', drafted: NOW - 9 * DAY, approved: NOW - 8 * DAY, corrected: NOW - 7 * DAY,
    sources: [{name: 'KQED', url: 'https://kqed.example/dam'}, {name: 'State water agency', url: 'https://water.example/dam'}]};
  assert.deepEqual((await falcon.view()).entries[0].story, {...record, live: true});
  s.db.prepare('UPDATE stories SET expires_at=1 WHERE id=9000001').run();
  assert.deepEqual((await falcon.view()).entries[0].story, {...record, live: false});
  s.db.prepare('DELETE FROM stories WHERE id=9000001').run();
  assert.ok((await box({id, story: 9000001, text: TEXT + ' More.'})).ok, 'the entry can still be changed');
  assert.deepEqual((await falcon.view()).entries[0].story, {...record, live: false});
  assert.equal((await logView(s.d1, {})).entries[0].story, undefined);
});

test('ask the captain: one question at a time, which can change or be taken back; only for those who can read the log', async () => {
  const s = await logSite(), falcon = s.member('falcon'), macaw = s.member('macaw', 'macaw50');
  assert.deepEqual(await falcon.act({action: 'ask', question: '  Who picks   the bird names?\n'}), {ok: true});
  assert.deepEqual((await falcon.view()).you, {captain: false, question: {text: 'Who picks the bird names?', at: NOW}});
  assert.deepEqual(await falcon.act({action: 'ask', question: 'Do you ever sleep?'}, NOW + 5), {ok: true});
  await macaw.act({action: 'ask', question: 'Which story was hardest?'}, NOW + 9);
  assert.deepEqual((await s.review()).questions.map(q => [q.username, q.text]), [['falcon', 'Do you ever sleep?'], ['macaw', 'Which story was hardest?']], 'oldest first, one each');
  assert.deepEqual(await falcon.act({action: 'unask'}), {ok: true});
  assert.equal((await falcon.view()).you.question, null);
  for (const [question, why] of [['Hm?', /5 to 280/], ['x'.repeat(281), /5 to 280/], ['See https://spam.example now', /links/], ['Go to www.spam.example', /links/], [7, /5 to 280/]]) assert.match((await falcon.act({action: 'ask', question})).problem, why);
  assert.equal((await s.member('lark', 'lark5').act({action: 'ask', question: 'Can I ask too?'})).status, 403);
  assert.equal((await logAction(s.d1, {userId: '', tier: null, owner: s.owner, data: {action: 'ask', question: 'Anyone there?'}, now: NOW})).status, 401);
  assert.match((await logAction(s.d1, {userId: s.owner, tier: 'phoenix', owner: s.owner, data: {action: 'ask', question: 'Talking to myself?'}, now: NOW})).problem, /captain/);
  assert.equal((await falcon.act({action: 'dance'})).status, 400);
  assert.deepEqual((await logView(s.d1, {userId: s.owner, tier: 'phoenix', owner: s.owner})).you, {captain: true, question: null});
});

test('ask the captain: publishing the answers clears the questions they used, not one that changed since, nor on a draft', async () => {
  const s = await logSite(), falcon = s.member('falcon'), macaw = s.member('macaw', 'macaw50'), eagle = s.member('eagle', 'eagle20');
  await falcon.act({action: 'ask', question: 'Who picks the bird names?'}); await macaw.act({action: 'ask', question: 'Which story was hardest?'}); await eagle.act({action: 'ask', question: 'Is the raccoon real?'});
  const ids = (await s.review()).questions.map(q => q.id), answers = {kind: 'captain', title: 'You asked, December', text: 'Q: Who picks the bird names?\nA: The birds do, honestly.', questions: ids.slice(0, 2)};
  const {id} = await s.save({...answers, publish: false});
  assert.equal(s.count('captain_questions'), 3, 'a draft uses nothing up');
  await macaw.act({action: 'ask', question: 'Which story was the easiest?'}, NOW + 9);
  await s.save({...answers, id});
  assert.deepEqual((await s.review()).questions.map(q => q.text), ['Is the raccoon real?', 'Which story was the easiest?']);
  assert.equal((await falcon.view()).you.question, null, 'so a new one can be asked');
  assert.doesNotMatch(JSON.stringify((await eagle.view()).entries), /falcon|macaw/, 'no names');
  const [q] = (await s.review()).questions;
  assert.deepEqual(await s.decide({action: 'logskip', question: q.id}), {ok: true});
  assert.equal((await s.decide({action: 'logskip', question: q.id})).status, 409);
  assert.equal((await eagle.view()).you.question, null);
});

test('ask the captain: a question goes after 90 days, and with the account', async () => {
  const s = await logSite(), falcon = s.member('falcon'), macaw = s.member('macaw', 'macaw50');
  await falcon.act({action: 'ask', question: 'Who picks the bird names?'}, NOW - (QUESTION_DAYS + 1) * DAY);
  await macaw.act({action: 'ask', question: 'Which story was hardest?'}, NOW - (QUESTION_DAYS - 1) * DAY);
  await logNightly(s.d1, NOW);
  assert.deepEqual((await s.review()).questions.map(q => q.username), ['macaw']);
  s.db.prepare('DELETE FROM users WHERE id=?').run(macaw.id);
  assert.equal(s.count('captain_questions'), 0);
});

test('flight log: the newest entry of the last 30 days is news for the desk', async () => {
  const s = await logSite();
  assert.equal(await logNews(s.d1, NOW), null);
  await s.save({title: 'An old one'}, NOW - 31 * DAY);
  assert.equal(await logNews(s.d1, NOW), null);
  const {id} = await s.save({kind: 'opinion', title: 'Fresh'}, NOW - DAY);
  await s.save({title: 'Not out yet', publish: false});
  assert.deepEqual(await logNews(s.d1, NOW), {id, kind: 'opinion', title: 'Fresh'});
});

// ---- Through the Worker.
test('/api/flight-log: titles for everyone, the text for supporters whose membership runs, questions with their name only for the editor', live, async () => {
  const s = await logSite(), falcon = s.member('falcon'), lapsed = s.member('lapsed', 'falcon15', {ago: 40}), {id} = await s.save();
  assert.equal((await s.ask('/api/flight-log')).body.open, false);
  assert.doesNotMatch((await s.ask('/api/flight-log')).text, /engine room/);
  assert.equal((await falcon.get()).entries[0].text, TEXT);
  assert.deepEqual([(await lapsed.get()).open, (await lapsed.get()).entries[0].text], [false, undefined], 'their membership ended');
  assert.equal((await s.ask('/api/flight-log', {session: s.captainSession})).body.you.captain, true);
  assert.equal((await s.ask('/api/flight-log', {session: null, body: {action: 'ask', question: 'Anyone there?'}})).status, 401);
  const asked = await falcon.post({action: 'ask', question: 'Who picks the bird names?'});
  assert.deepEqual([asked.status, asked.body.you.question.text, asked.body.entries[0].id], [200, 'Who picks the bird names?', id], 'the answer is the page\'s new data');
  assert.equal((await lapsed.post({action: 'ask', question: 'And me?!'})).status, 403);
  assert.doesNotMatch(JSON.stringify([(await falcon.get()), (await s.ask('/api/flight-log')).body]), /"username"/);
  const support = async who => (await s.ask('/api/kofi-link', {session: who.session})).body;
  assert.deepEqual((await support(falcon)).log, {id, kind: 'note', title: 'December in the hangar'}, 'for the line on their news desk');
  assert.equal((await support(lapsed)).log, undefined);
  assert.equal((await support(s.member('lark', 'lark5'))).log, undefined);
});

test('Review: only the editor, with admin access unlocked, writes the log; every write checks that again', live, async () => {
  const s = await logSite(), falcon = s.member('falcon'), entry = {action: 'logsave', kind: 'note', title: 'T one', text: TEXT, publish: true};
  await falcon.act({action: 'ask', question: 'Who picks the bird names?'});
  const locked = s.signIn(OWNER);
  for (const [session, status] of [[null, 401], [falcon.session, 403], [locked, 403]]) for (const body of [entry, {action: 'logdown', id: 1}, {action: 'logdelete', id: 1}, {action: 'logskip', question: 1}])
    assert.equal((await s.ask('/api/review', {session, body})).status, status, body.action);
  assert.equal(s.count('flight_log') + s.count('captain_questions'), 1);
  const stale = {sql: ' AND EXISTS (SELECT 1 FROM sessions WHERE id=?)', args: ['locked-since']};
  const id = (await s.save()).id, [q] = (await s.review()).questions;
  for (const body of [entry, {...entry, id, title: 'Changed'}, {action: 'logdown', id}, {action: 'logskip', question: q.id}]) assert.equal((await logDecide(s.d1, body, NOW, stale)).status, 409, body.action);
  assert.deepEqual([(await s.review()).entries.length, (await s.review()).entries[0].title, s.count('captain_questions')], [1, 'December in the hangar', 1]);
  const done = await s.ask('/api/review', {session: s.captainSession, body: {...entry, kind: 'captain', questions: [q.id]}});
  assert.deepEqual([done.status, done.body.ok, s.count('captain_questions')], [200, true, 0]);
  const area = (await s.ask('/api/review?area=supporters', {session: s.captainSession})).body;
  assert.equal(area.log.entries.length, 2);
});

test('Review counts one more when something monthly is due: a supporter who pays for it, and nothing in 30 days', live, async () => {
  const s = await logSite(), counts = async () => { const {body} = await s.ask('/api/review?area=supporters', {session: s.captainSession}); return [body.counts.supporters, body.due.log, body.due.vote]; };
  assert.deepEqual(await counts(), [0, false, false], 'nobody is waiting for it');
  s.member('lark', 'lark5');
  assert.deepEqual(await counts(), [0, false, false]);
  s.member('falcon');
  assert.deepEqual(await counts(), [1, true, false]);
  s.member('eagle', 'eagle20');
  assert.deepEqual(await counts(), [2, true, true]);
  await s.save();
  assert.deepEqual(await counts(), [1, false, true]);
  await s.ask('/api/review', {session: s.captainSession, body: {action: 'crewopen', kind: 'topic', choices: ['One thing', 'Another'], days: 3}});
  assert.deepEqual(await counts(), [0, false, false]);
  s.db.prepare('UPDATE crew_polls SET opened_at=opened_at-31*86400,closes_at=closes_at-31*86400').run();
  assert.deepEqual(await counts(), [1, false, true], 'a month later the next vote is due');
  s.db.prepare("UPDATE kofi_payments SET paid_at=paid_at-60*86400").run();
  assert.deepEqual(await counts(), [0, false, false], 'every membership ended');
});

test('Download my data has the question; the nightly job clears old ones', live, async () => {
  const s = await logSite(), falcon = s.member('falcon');
  await falcon.act({action: 'ask', question: 'Who picks the bird names?'});
  const data = (await s.ask('/api/account/export', {session: falcon.session})).body;
  assert.deepEqual(data.flightLog, {question: {text: 'Who picks the bird names?', asked: new Date(NOW * 1000).toISOString()}});
  assert.match(readFileSync(new URL('../worker.js', import.meta.url), 'utf8'), /crewNightly\(env\.DB,now\(\)\),logNightly\(env\.DB,now\(\)\)/);
});
