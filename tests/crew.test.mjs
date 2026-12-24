// The Flight Crew on the server (crew.js, migrations/0603_flight_crew.sql, worker.js): the monthly vote with its sealed
// count, and the wall of stars. Against an in-memory copy of the real database.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isCrew, crewView, crewAction, crewReview, crewDecide, crewNightly, voteWaiting} from '../crew.js';
import {READY, site, OWNER} from './helpers/worker.mjs';

const DAY = 86400, NOW = Math.floor(Date.now() / 1000), CHOICES = ['Who owns the water', 'Where the chip money goes', 'Empty offices'];
let paid = 0;
// The whole site, with supporters: crew('robin', 'eagle20') is an account whose last payment was 5 days ago.
async function crewSite() {
  const s = await site(), db = s.env.DB, owner = s.userId(OWNER);
  s.signIn(OWNER);
  const crew = (name, tier = 'eagle20', {ago = 5, months = 1} = {}) => {
    const session = s.signIn(name), id = s.userId(name);
    for (let m = 0; m < months; m++) s.db.prepare("INSERT INTO kofi_payments(message_id,kind,tier,amount_cents,currency,paid_at,email_key) VALUES(?,'membership',?,2000,'USD',?,?)").run(`m${++paid}`, tier, NOW - (ago + m * 31) * DAY, 'key-' + name);
    s.db.prepare('INSERT OR IGNORE INTO kofi_links(email_key,user_id) VALUES(?,?)').run('key-' + name, id);
    return {session, id, act: (data, t = NOW) => crewAction(db, {userId: id, tier, owner, data, now: t}), view: (t = NOW) => crewView(db, {userId: id, tier, owner, now: t})};
  };
  const captain = {act: (data, t = NOW) => crewAction(db, {userId: owner, tier: 'phoenix', owner, data, now: t}), view: (t = NOW) => crewView(db, {userId: owner, tier: 'phoenix', owner, now: t}),
    decide: (data, t = NOW) => crewDecide(db, data, t), review: (t = NOW) => crewReview(db, t)};
  return {...s, d1: db, crew, captain, look: (t = NOW) => crewView(db, {owner, now: t}), count: table => s.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n};
}
const opened = async (s, over = {}, t = NOW) => (await s.captain.decide({action: 'crewopen', kind: 'topic', choices: CHOICES, days: 14, ...over}, t)).id;

test('the crew is Eagle-20 and up, and the editor', () => {
  assert.deepEqual([null, 'duck', 'lark5', 'swift10', 'falcon15', 'eagle20', 'macaw50', 'phoenix', 'nonsense'].map(isCrew), [false, false, false, false, false, true, true, true, false]);
});

test('crew vote: opens with 2 to 5 different choices for 3 to 28 days, one vote at a time', async () => {
  const s = await crewSite(), open = over => s.captain.decide({action: 'crewopen', kind: 'topic', choices: CHOICES, days: 14, ...over});
  for (const [over, why] of [[{choices: ['One']}, /2 to 5/], [{choices: ['a1', 'b2', 'c3', 'd4', 'e5', 'f6']}, /2 to 5/], [{choices: ['Same thing', ' same  THING ']}, /twice/], [{choices: ['ok then', 'x'.repeat(81)]}, /80/],
    [{choices: 'Tech'}, /2 to 5/], [{kind: 'president'}, /what the vote is about/], [{days: 90}, /days/], [{days: '7'}, /days/]]) assert.match((await open(over)).problem, why, JSON.stringify(over).slice(0, 60));
  assert.equal(s.count('crew_polls'), 0);
  const made = await open({choices: ['  Who owns   the water ', 'Empty offices', '', '   ']});
  assert.ok(made.ok && made.id > 0);
  assert.deepEqual((await s.look()).poll, {id: made.id, kind: 'topic', choices: ['Who owns the water', 'Empty offices'], closes: NOW + 14 * DAY});
  assert.match((await open({})).problem, /already open/);
  assert.ok((await s.captain.decide({action: 'crewopen', kind: 'tool', choices: CHOICES, days: 3}, NOW + 14 * DAY)).ok, 'the next one, once it has closed');
});

test('crew vote: Eagle-20 and Macaw-50 get one vote each, which can change; nobody else votes, and not the editor', async () => {
  const s = await crewSite(), id = await opened(s), robin = s.crew('robin'), mac = s.crew('mac', 'macaw50'), falcon = s.crew('falcon', 'falcon15');
  assert.deepEqual(await robin.act({action: 'vote', poll: id, choice: 1}), {ok: true});
  assert.deepEqual(await robin.act({action: 'vote', poll: id, choice: 2}), {ok: true});
  assert.deepEqual(await mac.act({action: 'vote', poll: id, choice: 0}), {ok: true});
  assert.equal((await falcon.act({action: 'vote', poll: id, choice: 0})).status, 403);
  assert.equal((await crewAction(s.d1, {userId: '', tier: null, owner: 'x', data: {action: 'vote', poll: id, choice: 0}, now: NOW})).status, 401);
  assert.match((await s.captain.act({action: 'vote', poll: id, choice: 0})).problem, /tie/);
  for (const choice of [3, -1, 1.5, '1', null]) assert.equal((await robin.act({action: 'vote', poll: id, choice})).status, 400, String(choice));
  assert.equal((await robin.act({action: 'vote', poll: id + 1, choice: 0})).status, 409);
  assert.equal((await robin.act({action: 'vote', poll: id, choice: 0}, NOW + 14 * DAY)).status, 409, 'closed');
  assert.deepEqual(s.db.prepare('SELECT user_id,choice FROM crew_votes ORDER BY choice').all().map(r => ({...r})), [{user_id: mac.id, choice: 0}, {user_id: robin.id, choice: 2}]);
});

test('crew vote: the count is sealed until it closes, for everyone; then the totals stay and the single votes go', async () => {
  const s = await crewSite(), id = await opened(s), voters = ['a', 'b', 'c', 'd'].map(n => s.crew('crew_' + n));
  for (const [i, choice] of [1, 1, 0, 1].entries()) await voters[i].act({action: 'vote', poll: id, choice});
  const mine = await voters[0].view();
  assert.deepEqual([mine.poll.mine, mine.past], [1, []]);
  assert.equal('mine' in (await s.look()).poll, false);
  for (const view of [mine, await s.look(), await s.captain.view()]) assert.doesNotMatch(JSON.stringify(view), /totals|votes/, 'no counts yet');
  assert.deepEqual([(await s.captain.review()).poll.voted, JSON.stringify((await s.captain.review()).poll).includes('totals')], [4, false], 'the editor sees how many voted, not for what');
  const later = NOW + 14 * DAY + 5, [one, two] = await Promise.all([s.look(later), voters[1].view(later)]);
  for (const view of [one, two, await s.look(later + DAY)]) assert.deepEqual([view.poll, view.past], [null, [{id, kind: 'topic', choices: CHOICES, closed: NOW + 14 * DAY, totals: [1, 3, 0], pick: 1, tied: [], story: null}]]);
  assert.equal(s.count('crew_votes'), 0, 'nobody can look up who voted for what');
});

test('crew vote: the nightly job counts it even if nobody looked; closing early counts it right away', async () => {
  const s = await crewSite(), id = await opened(s), robin = s.crew('robin');
  await robin.act({action: 'vote', poll: id, choice: 2});
  await crewNightly(s.d1, NOW + 13 * DAY);
  assert.equal(s.count('crew_votes'), 1, 'still open');
  await crewNightly(s.d1, NOW + 15 * DAY);
  assert.deepEqual([s.count('crew_votes'), JSON.parse(s.db.prepare('SELECT totals FROM crew_polls').get().totals)], [0, {2: 1}]);
  const next = await opened(s, {}, NOW + 16 * DAY);
  await robin.act({action: 'vote', poll: next, choice: 0}, NOW + 16 * DAY);
  assert.deepEqual(await s.captain.decide({action: 'crewclose', poll: next}, NOW + 17 * DAY), {ok: true});
  assert.deepEqual((await s.look(NOW + 17 * DAY)).past.map(p => [p.id, p.totals, p.pick, p.closed]), [[next, [1, 0, 0], 0, NOW + 17 * DAY], [id, [0, 0, 1], 2, NOW + 14 * DAY]]);
  assert.equal((await s.captain.decide({action: 'crewclose', poll: next}, NOW + 18 * DAY)).status, 409, 'closed already');
});

test('crew vote: a vote that arrives while it\'s being counted isn\'t kept, and says so', async () => {
  const s = await crewSite(), id = await opened(s), robin = s.crew('robin');
  // The clock runs out right after the vote was found open.
  let closing = false;
  const late = {...s.d1, prepare: sql => { const q = s.d1.prepare(sql); return /^SELECT json_array_length/.test(sql) ? {bind: (...a) => ({first: async () => { const row = await q.bind(...a).first(); closing = true; await s.captain.decide({action: 'crewclose', poll: id}, NOW); return row; }})} : q; }};
  assert.equal((await crewAction(late, {userId: robin.id, tier: 'eagle20', owner: 'x', data: {action: 'vote', poll: id, choice: 1}, now: NOW - 1})).status, 409);
  assert.deepEqual([closing, s.count('crew_votes'), (await s.look()).past[0].totals], [true, 0, [0, 0, 0]]);
});

test('crew review: nothing is written once admin access is locked, whatever was pressed', async () => {
  const s = await crewSite(), robin = s.crew('robin'), id = await opened(s), later = NOW + 15 * DAY, locked = {sql: ' AND EXISTS (SELECT 1 FROM sessions WHERE id=?)', args: ['no such session']};
  await robin.act({action: 'star', ...STAR});
  const all = () => JSON.stringify(['crew_polls', 'crew_votes', 'crew_stars'].map(t => s.db.prepare(`SELECT * FROM ${t}`).all())), press = (data, t = NOW) => crewDecide(s.d1, data, t, locked);
  let before = all();
  for (const data of [{action: 'crewclose', poll: id}, {action: 'crewdrop', poll: id}, {action: 'crewstar', username: 'robin', approve: true, text: STAR}, {action: 'crewstar', username: 'robin', approve: false, text: STAR}, {action: 'crewstardown', username: 'robin'}])
    assert.equal((await press(data)).status, 409, data.action);
  assert.equal(all(), before);
  await s.look(later);   // counts the vote nobody used, so it's the editor's to settle
  before = all();
  for (const data of [{action: 'crewpick', poll: id, choice: 1}, {action: 'crewstory', poll: id, story: null}, {action: 'crewopen', kind: 'topic', choices: CHOICES, days: 7}]) assert.equal((await press(data, later)).status, 409, data.action);
  assert.equal(all(), before);
});

test('crew vote: a tie is the editor\'s, from the choices that tied; so is a vote nobody used', async () => {
  const s = await crewSite(), id = await opened(s), [a, b, c] = ['a', 'b', 'c'].map(n => s.crew('crew_' + n)), later = NOW + 15 * DAY;
  await a.act({action: 'vote', poll: id, choice: 0});
  await b.act({action: 'vote', poll: id, choice: 2});
  assert.equal((await s.captain.decide({action: 'crewpick', poll: id, choice: 0})).status, 409, 'not while it\'s open');
  assert.deepEqual((await s.look(later)).past.map(p => [p.pick, p.tied]), [[null, [0, 2]]]);
  assert.equal((await s.captain.decide({action: 'crewpick', poll: id, choice: 1}, later)).status, 409, 'that one lost');
  assert.deepEqual(await s.captain.decide({action: 'crewpick', poll: id, choice: 2}, later), {ok: true});
  assert.deepEqual((await s.look(later)).past.map(p => [p.pick, p.tied]), [[2, []]]);
  assert.equal((await s.captain.decide({action: 'crewpick', poll: id, choice: 0}, later)).status, 409, 'settled');
  const quiet = await opened(s, {}, later), end = later + 20 * DAY;
  assert.deepEqual((await s.look(end)).past[0].tied, [0, 1, 2]);
  assert.deepEqual(await s.captain.decide({action: 'crewpick', poll: quiet, choice: 1}, end), {ok: true});
  // A clear winner can't be overruled.
  const clear = await opened(s, {}, end);
  await c.act({action: 'vote', poll: clear, choice: 1}, end);
  assert.equal((await s.captain.decide({action: 'crewpick', poll: clear, choice: 0}, end + 20 * DAY)).status, 409);
});

test('crew vote: the story that came of it shows under the result while it\'s public; a vote can be taken down', async () => {
  const s = await crewSite(), id = await opened(s), later = NOW + 15 * DAY;
  const story = (title, status = 'published', expires = NOW + 60 * DAY) => Number(s.db.prepare(`INSERT INTO stories(category,title,date,summary,unclear,sources,status,expires_at,reviewed_at) VALUES('Tech',?,'2026-12-22','S.','U.','[]',?,?,?)`).run(title, status, expires, NOW - DAY).lastInsertRowid);
  const open = story('Who owns the river'), draft = story('A draft', 'pending');
  assert.equal((await s.captain.decide({action: 'crewstory', poll: id, story: open})).status, 409, 'after the vote');
  await s.look(later);
  assert.equal((await s.captain.decide({action: 'crewstory', poll: id, story: 99999}, later)).status, 404);
  assert.deepEqual(await s.captain.decide({action: 'crewstory', poll: id, story: draft}, later), {ok: true});
  assert.equal((await s.look(later)).past[0].story, null, 'a draft shows nothing');
  assert.equal((await s.captain.review(later)).past[0].storyId, draft, 'but the editor sees which one is set');
  await s.captain.decide({action: 'crewstory', poll: id, story: open}, later);
  assert.deepEqual((await s.look(later)).past[0].story, {id: open, title: 'Who owns the river'});
  await s.captain.decide({action: 'crewstory', poll: id, story: null}, later);
  assert.equal((await s.captain.review(later)).past[0].storyId, null);
  const next = await opened(s, {}, later);
  await s.crew('robin').act({action: 'vote', poll: next, choice: 0}, later);
  assert.deepEqual(await s.captain.decide({action: 'crewdrop', poll: next}, later), {ok: true});
  assert.deepEqual([s.count('crew_polls'), s.count('crew_votes')], [1, 0]);
});

const STAR = {name: 'Robin', star: 'Peep', line: 'Hi from the nest'};
test('crew wall: a star waits for the editor, then shows its words and bird, never a username', async () => {
  const s = await crewSite(), robin = s.crew('robin_r', 'eagle20', {months: 4});
  assert.deepEqual(await robin.act({action: 'star', name: '  Robin ', star: 'Peep', line: 'Hi  from the nest'}), {ok: true});
  assert.deepEqual([(await s.look()).stars, (await robin.view()).you.star], [[], {shown: null, waiting: STAR, declined: false}]);
  const [waiting] = (await s.captain.review()).waiting;
  assert.deepEqual([waiting.username, waiting.text, waiting.shown], ['robin_r', STAR, null]);
  assert.deepEqual(await s.captain.decide({action: 'crewstar', username: 'robin_r', approve: true, text: waiting.text}), {ok: true});
  assert.deepEqual((await s.look()).stars, [{...STAR, bird: 'eagle', feathers: 1}]);
  assert.deepEqual((await robin.view()).stars, [{...STAR, bird: 'eagle', feathers: 1, mine: true}]);
  assert.doesNotMatch(JSON.stringify([await s.look(), await robin.view()]), /robin_r|user/i);
  // Their bird is off on comments: it stays off here too.
  s.db.prepare('INSERT INTO supporter_settings(user_id,show_bird) VALUES(?,0)').run(robin.id);
  assert.deepEqual((await s.look()).stars, [STAR]);
});

test('crew wall: while a change waits the old star stays; only the text the editor saw can be approved', async () => {
  const s = await crewSite(), robin = s.crew('robin');
  await robin.act({action: 'star', ...STAR});
  const seen = (await s.captain.review()).waiting[0].text;
  await robin.act({action: 'star', ...STAR, line: 'Buy my seeds'});
  assert.equal((await s.captain.decide({action: 'crewstar', username: 'robin', approve: true, text: seen})).status, 409, 'it changed since');
  await s.captain.decide({action: 'crewstar', username: 'robin', approve: true, text: {...STAR, line: 'Buy my seeds'}});
  await robin.act({action: 'star', ...STAR, star: 'Pip'});
  assert.deepEqual([(await s.look()).stars.map(x => x.star), (await robin.view()).you.star.waiting.star], [['Peep'], 'Pip']);
  await s.captain.decide({action: 'crewstar', username: 'robin', approve: false, text: {...STAR, star: 'Pip'}});
  assert.deepEqual([(await s.look()).stars.map(x => x.star), (await robin.view()).you.star], [['Peep'], {shown: {...STAR, line: 'Buy my seeds'}, waiting: null, declined: true}]);
  // Sending what's already up asks for nothing.
  await robin.act({action: 'star', ...STAR, line: 'Buy my seeds'});
  assert.deepEqual([(await s.captain.review()).waiting, (await robin.view()).you.star.declined], [[], false]);
  assert.deepEqual(await s.captain.decide({action: 'crewstardown', username: 'robin'}), {ok: true});
  assert.deepEqual([(await s.look()).stars, (await robin.view()).you.star], [[], {shown: null, waiting: null, declined: true}]);
  await robin.act({action: 'unstar'});
  assert.equal(s.count('crew_stars'), 0);
});

test('crew wall: plain words only, short ones, and no name that looks like LarkPoint\'s', async () => {
  const s = await crewSite(), robin = s.crew('robin'), send = over => robin.act({action: 'star', ...STAR, ...over});
  for (const [over, why] of [[{name: 'R'}, /2 to 16/], [{name: 'r'.repeat(17)}, /2 to 16/], [{star: ''}, /2 to 24/], [{star: 's'.repeat(25)}, /2 to 24/], [{line: 'l'.repeat(51)}, /50/], [{name: 'Admin'}, /LarkPoint/], [{star: 'LarkPoint HQ'}, /LarkPoint/],
    [{line: 'see https://seeds.example'}, /link/], [{line: 'seeds.example.com now'}, /link/], [{line: 'me@seeds.example'}, /link/], [{line: '<b>hi</b>'}, /link/], [{name: 7}, /2 to 16/]]) assert.match((await send(over)).problem ?? 'fine', why, JSON.stringify(over));
  assert.equal(s.count('crew_stars'), 0);
  assert.ok((await send({name: '小鸟 🐦', star: 'Étoile du nord', line: ''})).ok, 'any language, and no line is fine');
  assert.ok((await send({name: 'A b\ncd', line: 'Mr. Robin, Jr. was here. Twice.'})).ok);
  assert.deepEqual(JSON.parse(s.db.prepare('SELECT waiting FROM crew_stars').get().waiting), {name: 'A b cd', star: 'Peep', line: 'Mr. Robin, Jr. was here. Twice.'});
  assert.equal((await s.crew('falcon', 'falcon15').act({action: 'star', ...STAR})).status, 403);
});

test('crew wall: in the order they came aboard, only while the membership runs; the editor\'s own star needs no check', async () => {
  const s = await crewSite(), up = async (name, tier, t) => { const c = s.crew(name, tier); await c.act({action: 'star', ...STAR, name}, t); await s.captain.decide({action: 'crewstar', username: name, approve: true, text: {...STAR, name}}, t); return c; };
  await up('wren', 'macaw50', NOW - 3 * DAY);
  const robin = await up('robin', 'eagle20', NOW - 2 * DAY);
  await s.captain.act({action: 'star', ...STAR, name: 'LarkPoint Admin'}, NOW - DAY);
  assert.deepEqual((await s.look()).stars.map(x => [x.name, x.bird]), [['wren', 'macaw'], ['robin', 'eagle'], ['LarkPoint Admin', 'phoenix']]);
  await robin.act({action: 'star', ...STAR, name: 'robin 2'});
  await s.captain.decide({action: 'crewstar', username: 'robin', approve: true, text: {...STAR, name: 'robin 2'}});
  assert.deepEqual((await s.look()).stars.map(x => x.name), ['wren', 'robin 2', 'LarkPoint Admin'], 'a change keeps its place');
  assert.deepEqual((await s.look(NOW + 31 * DAY)).stars.map(x => x.name), ['LarkPoint Admin'], 'lapsed: off the wall');
  s.db.prepare("INSERT INTO kofi_payments(message_id,kind,tier,amount_cents,currency,paid_at,email_key) VALUES('back','membership','eagle20',2000,'USD',?,'key-robin')").run(NOW + 30 * DAY);
  assert.deepEqual((await s.look(NOW + 31 * DAY)).stars.map(x => x.name), ['robin 2', 'LarkPoint Admin'], 'and back with it');
  s.db.prepare("INSERT INTO kofi_payments(message_id,kind,tier,amount_cents,currency,paid_at,email_key) VALUES('down','membership','swift10',1000,'USD',?,'key-wren')").run(NOW + 30 * DAY);
  assert.equal((await s.look(NOW + 31 * DAY)).stars.length, 2, 'a cheaper tier isn\'t on it');
});

test('crew: what goes with the account goes with it', async () => {
  const s = await crewSite(), id = await opened(s), robin = s.crew('robin');
  await robin.act({action: 'vote', poll: id, choice: 0});
  await robin.act({action: 'star', ...STAR});
  s.db.prepare('DELETE FROM users WHERE id=?').run(robin.id);
  assert.deepEqual([s.count('crew_votes'), s.count('crew_stars')], [0, 0]);
});

test('crew vote waiting: said to a crew member until they vote, never to the editor or a cheaper tier', async () => {
  const s = await crewSite(), robin = s.crew('robin');
  assert.equal(await voteWaiting(s.d1, robin.id, NOW), null);
  const id = await opened(s);
  assert.equal(await voteWaiting(s.d1, robin.id, NOW), id);
  assert.equal(await voteWaiting(s.d1, robin.id, NOW + 14 * DAY), null, 'closed');
  await robin.act({action: 'vote', poll: id, choice: 0});
  assert.equal(await voteWaiting(s.d1, robin.id, NOW), null);
});

// ---- The ballot seat: a topic suggested for a later vote.
test('ballot seat: each crew member suggests one topic at a time, which can change or be taken back, and only the editor sees them', async () => {
  const s = await crewSite(), robin = s.crew('robin'), mac = s.crew('mac', 'macaw50'), falcon = s.crew('falcon', 'falcon15'), mine = async who => (await who.view()).you.idea;
  assert.equal(await mine(robin), null);
  assert.deepEqual(await robin.act({action: 'idea', topic: '  Where the   ferry money goes '}), {ok: true});
  assert.deepEqual(await mine(robin), 'Where the ferry money goes');
  await mac.act({action: 'idea', topic: 'Why eggs cost more'}, NOW + 5);
  await robin.act({action: 'idea', topic: 'Who fixes the potholes'}, NOW + 9);
  assert.deepEqual((await s.captain.review()).ideas.map(i => [i.username, i.topic]), [['mac', 'Why eggs cost more'], ['robin', 'Who fixes the potholes']], 'oldest first, one each');
  assert.doesNotMatch(JSON.stringify([await s.look(), await mac.view()]), /potholes/, 'nobody else sees it');
  assert.deepEqual(await robin.act({action: 'unidea'}), {ok: true});
  assert.equal(await mine(robin), null);
  for (const [topic, why] of [['Hm', /5 to 80/], ['x'.repeat(81), /5 to 80/], ['See https://spam.example', /no links/], [null, /5 to 80/]]) assert.match((await robin.act({action: 'idea', topic})).problem, why);
  assert.equal((await falcon.act({action: 'idea', topic: 'Can I too, please?'})).status, 403);
  assert.match((await s.captain.act({action: 'idea', topic: 'Talking to myself'})).problem, /captain/);
});
test('ballot seat: a vote uses up the suggestions it takes word for word; the editor can set one aside; the rest wait 90 days', async () => {
  const s = await crewSite(), robin = s.crew('robin'), mac = s.crew('mac', 'macaw50'), eve = s.crew('eve');
  await robin.act({action: 'idea', topic: 'Who fixes the potholes'}); await mac.act({action: 'idea', topic: 'Why eggs cost more'}); await eve.act({action: 'idea', topic: 'Night buses'}, NOW - 91 * DAY);
  await opened(s, {choices: ['who fixes the POTHOLES', 'Empty offices']});
  assert.deepEqual((await s.captain.review()).ideas.map(i => i.topic), ['Night buses', 'Why eggs cost more']);
  const id = (await s.captain.review()).ideas[1].id;
  assert.equal((await crewDecide(s.d1, {action: 'crewidea', idea: id}, NOW, {sql: ' AND EXISTS (SELECT 1 FROM sessions WHERE id=?)', args: ['locked-since']})).status, 409);
  assert.deepEqual(await s.captain.decide({action: 'crewidea', idea: id}), {ok: true});
  assert.equal((await s.captain.decide({action: 'crewidea', idea: id})).status, 409);
  await crewNightly(s.d1, NOW);
  assert.deepEqual((await s.captain.review()).ideas, []);
  await robin.act({action: 'idea', topic: 'Who runs the ports'});
  s.db.prepare('DELETE FROM users WHERE id=?').run(robin.id);
  assert.equal(s.count('crew_ideas'), 0, 'it goes with the account');
});

test('crew, over the site\'s own addresses: who may do what', {skip: !READY}, async () => {
  const s = await crewSite(), robin = s.crew('robin'), falcon = s.crew('falcon', 'falcon15'), admin = s.signIn(OWNER, {admin: true}), locked = s.signIn(OWNER);
  const review = (body, session = admin) => s.ask('/api/review', {session, body});
  // This month's Flight Log is out, so only the crew's own things count here.
  s.db.prepare("INSERT INTO flight_log(kind,title,body,changed_at,published_at) VALUES('note','Out','Out.',?,?)").run(NOW, NOW);
  assert.deepEqual((await s.ask('/api/crew')).body, {stars: [], poll: null, past: [], you: null});
  for (const session of [null, robin.session, locked]) assert.ok([401, 403].includes((await review({action: 'crewopen', kind: 'topic', choices: CHOICES, days: 7}, session)).status));
  assert.equal((await review({action: 'crewopen', kind: 'topic', choices: CHOICES, days: 91})).status, 400);
  const {body: {id}, status} = await review({action: 'crewopen', kind: 'topic', choices: CHOICES, days: 7});
  assert.equal(status, 200);
  assert.deepEqual([(await s.ask('/api/kofi-link', {session: robin.session})).body.vote, (await s.ask('/api/kofi-link', {session: falcon.session})).body.vote, (await s.ask('/api/kofi-link', {session: admin})).body.vote], [id, undefined, undefined]);
  assert.equal((await s.ask('/api/crew', {body: {action: 'vote', poll: id, choice: 1}})).status, 401);
  assert.equal((await s.ask('/api/crew', {session: falcon.session, body: {action: 'vote', poll: id, choice: 1}})).status, 403);
  assert.equal((await s.ask('/api/crew', {session: robin.session, body: {action: 'vote', poll: id, choice: 1}, headers: {Origin: 'https://elsewhere.example'}})).status, 403);
  const voted = await s.ask('/api/crew', {session: robin.session, body: {action: 'vote', poll: id, choice: 1}});
  assert.deepEqual([voted.status, voted.body.poll.mine, voted.body.you.crew], [200, 1, true], 'the answer is the page\'s new data');
  assert.equal((await s.ask('/api/kofi-link', {session: robin.session})).body.vote, null);
  assert.equal((await s.ask('/api/crew', {session: robin.session, body: {action: 'fly'}})).status, 400);
  const before = (await s.ask('/api/review?count=1', {session: admin})).body.total;
  await s.ask('/api/crew', {session: robin.session, body: {action: 'star', ...STAR}});
  const area = (await s.ask('/api/review?area=supporters', {session: admin})).body;
  assert.deepEqual([area.counts.supporters, area.crew.waiting.map(w => w.username), area.crew.poll.voted], [1, ['robin'], 1]);
  assert.deepEqual([area.counts.drafts, area.members.eagle20, area.members.falcon15], [s.db.prepare("SELECT COUNT(*) AS n FROM stories WHERE status='pending' AND removed=0").get().n, 1, 1], 'the tabs\' numbers and the members\' stay apart');
  assert.equal((await s.ask('/api/review?count=1', {session: admin})).body.total, before + 1, 'the number by Review counts it too');
  assert.equal((await review({action: 'crewstar', username: 'robin', approve: true, text: STAR})).status, 200);
  assert.deepEqual((await s.ask('/api/crew')).body.stars.map(x => x.name), ['Robin']);
  const mine = (await s.ask('/api/account/export', {session: robin.session})).body.flightCrew;
  assert.deepEqual([mine.star.shown, mine.star.waiting, mine.openVote.choice], [STAR, null, CHOICES[1]]);
  assert.deepEqual((await s.ask('/api/account/export', {session: falcon.session})).body.flightCrew, {star: null, openVote: null, topicSuggested: null});
  assert.match(readFileSync(new URL('../worker.js', import.meta.url), 'utf8'), /crewNightly\(env\.DB/);
});
