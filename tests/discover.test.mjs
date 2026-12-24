// Run with: npm test
// Most read this week (trending.js), search help (search.js) and comment replies (replies.js), against an in-memory copy
// of the real database (every migration applied) with a small stand-in for D1.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {pacificDay, lastDays} from '../views.js';
import {trending, trendingIds, forgetTrending, TRENDING_SHOWN, TRENDING_MIN_VIEWS} from '../trending.js';
import {whenFrom, distance, closeWords, vocabulary, helpFor, searchHelp, forgetSearch, allowedEdits} from '../search.js';
import {replyParent, replyTarget, threadComments, replyCleanup, REPLY_VISIBLE, REPLY_CONTEXT} from '../replies.js';
import {keepOutOfLogs} from '../logs.js';

const ROOT = new URL('../', import.meta.url);
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const rows = (sql, args) => db.prepare(sql).all(...args).map(r => ({...r}));
  const statement = (sql, args = []) => ({sql, args, bind: (...v) => statement(sql, v),
    first: async () => rows(sql, args)[0] ?? null, all: async () => ({results: rows(sql, args), meta: {}}),
    run: async () => ({results: [], meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  return {db, prepare: sql => statement(sql), batch: async list => Promise.all(list.map(s => /^\s*SELECT/i.test(s.sql) ? s.all() : s.run()))};
}
const T = Math.floor(Date.now() / 1000);
// Public test stories 9001..: published, not removed, inside their 30 days.
function addStories(db, list) {
  const add = db.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,batch,created_at,reviewed_at,expires_at,dedupe_key)
    VALUES(?,?,?,?,?,'','[]',?,'test',?,?,?,?)`);
  for (const s of list) add.run(s.id, s.category || 'Tech', s.title, s.date || pacificDay(T), s.summary || 'A summary.', s.status || 'published',
    T, T, s.expires ?? T + 86400 * 20, 'test/' + s.id);
}
const views = (db, story, n, day = pacificDay(T)) =>
  db.prepare('INSERT INTO story_views(day,story_id,views) VALUES(?,?,?) ON CONFLICT(day,story_id) DO UPDATE SET views=views+excluded.views').run(day, story, n);

test('trending: the week\'s most read public stories, in order, with no numbers', async () => {
  forgetTrending();
  const DB = fakeD1(), env = {DB};
  addStories(DB.db, [1, 2, 3, 4, 5, 6, 7, 8].map(i => ({id: 1009000 + i, title: `Story ${i}`})));
  addStories(DB.db, [{id: 1009020, title: 'Removed later', status: 'published', expires: T - 10}]);
  const [old] = lastDays(T, 8).slice(-1);
  views(DB.db, 1009001, 9); views(DB.db, 1009002, 5); views(DB.db, 1009003, 7); views(DB.db, 1009004, 4); views(DB.db, 1009005, 3);
  views(DB.db, 1009006, 3); views(DB.db, 1009006, 1, lastDays(T, 3).at(-1));   // 4 over two days
  views(DB.db, 1009007, 2);                                                  // too few to list
  views(DB.db, 1009008, 50, old);                                            // 8 days ago: outside the week
  views(DB.db, 1009020, 40);                                                 // no longer public
  const list = await trending(env, {t: T});
  assert.deepEqual(list.map(s => s.id), [1009001, 1009003, 1009002, 1009006, 1009004].slice(0, TRENDING_SHOWN));
  for (const s of list) assert.deepEqual(Object.keys(s).sort(), ['category', 'id', 'title'], 'never a count');
  // Stories a signed-in reader hid, and a browser's temporary hides, are left out.
  DB.db.exec(`INSERT INTO users(id,username,salt,verifier) VALUES('u1','reader1','00','00');
    INSERT INTO reactions(user_id,story_id,reaction) VALUES('u1',1009001,'hidden')`);
  assert.deepEqual((await trending(env, {t: T, userId: 'u1'})).map(s => s.id), [1009003, 1009002, 1009006, 1009004, 1009005]);
  assert.deepEqual((await trending(env, {t: T, hidden: new Map([[1009003, 'hidden'], [1009002, 'liked']])})).map(s => s.id), [1009001, 1009002, 1009006, 1009004, 1009005]);
});

test('trending: nothing shows until 3 stories have 3 or more views, and the list is kept 10 minutes', async () => {
  forgetTrending();
  const DB = fakeD1(), env = {DB};
  addStories(DB.db, [1, 2, 3].map(i => ({id: 1009100 + i, title: `Story ${i}`})));
  views(DB.db, 1009101, 10); views(DB.db, 1009102, TRENDING_MIN_VIEWS); views(DB.db, 1009103, TRENDING_MIN_VIEWS - 1);
  assert.deepEqual(await trending(env, {t: T}), []);
  views(DB.db, 1009103, 1);
  assert.deepEqual(await trendingIds(env, T + 60), [], 'kept for 10 minutes');
  assert.deepEqual(await trendingIds(env, T + 601), [1009101, 1009103, 1009102], 'a tie puts the newer story first');
  // A story taken off the site disappears at once, even from a kept list.
  DB.db.exec('UPDATE stories SET removed=1 WHERE id=1009102');
  assert.deepEqual((await trending(env, {t: T + 602})).map(s => s.id), [1009101, 1009103]);
});

test('search: time filters are Pacific days counting today', () => {
  const t = Date.parse('2026-12-05T18:00:00Z') / 1000;
  assert.equal(whenFrom('today', t), '2026-12-05');
  assert.equal(whenFrom('week', t), '2026-11-29');
  assert.equal(whenFrom('month', t), '2026-11-06');
  for (const v of [null, '', 'year', 'constructor', '__proto__']) assert.equal(whenFrom(v, t), null, String(v));
});

test('search: typing mistakes', () => {
  assert.equal(distance('election', 'election'), 0);
  assert.equal(distance('electoin', 'election'), 1, 'two letters swapped');
  assert.equal(distance('elction', 'election'), 1);
  assert.equal(distance('goverment', 'government'), 1);
  assert.equal(distance('trmp', 'trump'), 1);
  assert.equal(distance('kitten', 'sitting', 2), 3, 'past the limit');
  assert.equal(distance('abc', 'abcdef', 2), 3);
  assert.deepEqual([allowedEdits('nfl'), allowedEdits('trmp'), allowedEdits('senate'), allowedEdits('electoin')], [0, 1, 1, 2]);
  const words = vocabulary([{title: 'Election night: the election results', summary: 'Elections officials count votes.', category: 'Presidency'},
    {title: 'Senate passes the budget', summary: 'Selection of senators.', category: 'Congress'}]);
  assert.equal(words.get('election'), 2);
  assert.deepEqual(closeWords('electoin', words), ['election', 'elections', 'selection']);
  assert.deepEqual(closeWords('senat', words), ['senate']);
  assert.deepEqual(closeWords('nfl', words), [], 'short words get no guesses');
});

test('search: help when nothing matches', () => {
  const rows = [
    {title: 'Senate passes the budget', summary: 'The vote was 52-48.', category: 'Congress', date: '2026-12-05'},
    {title: 'Election results certified', summary: 'Officials finished the count.', category: 'Presidency', date: '2026-11-10'}];
  const stories = rows.map(r => ({date: r.date, text: `${r.title}\n${r.summary}\n${r.category}`.toLowerCase()}));
  const vocab = vocabulary(rows);
  assert.deepEqual(helpFor(stories, ['electoin'], vocab, null), {queries: ['election']});
  // "senat" already finds "Senate" (searches match parts of words), so only "budgte" needs a guess.
  assert.deepEqual(helpFor(stories, ['senat', 'budgte'], vocab, null), {queries: ['senat budget']});
  assert.deepEqual(helpFor(stories, ['senaet', 'budgte'], vocab, null), {queries: ['senate budget']});
  // The words are right, but the time filter hides the story.
  assert.deepEqual(helpFor(stories, ['election'], vocab, '2026-11-29'), {anyTime: true});
  // A guess that finds nothing together with the other words isn't offered.
  assert.deepEqual(helpFor(stories, ['senate', 'electoin'], vocab, null), {});
  assert.deepEqual(helpFor(stories, ['zzzzzz'], vocab, null), {});
});

test('search: help reads only public stories, and searches stay out of the logs', async () => {
  forgetSearch();
  const DB = fakeD1();
  addStories(DB.db, [{id: 1009201, title: 'Volcano erupts in Iceland'}, {id: 1009202, title: 'Volcanic ash warning', status: 'pending'}]);
  const help = await searchHelp({DB}, {words: ['vulcano'], from: null, t: T});
  assert.deepEqual(help, {queries: ['volcano']});
  const quiet = path => keepOutOfLogs(new URL('https://larkpoint.test' + path));
  assert.equal(quiet('/api/feed?q=vulcano&when=week'), true);
  assert.equal(quiet('/api/feed?when=week'), false, 'a time filter alone holds no search words');
});

test('replies: one level deep, under a shown comment on the same story', async () => {
  const DB = fakeD1();
  addStories(DB.db, [{id: 1009301, title: 'One'}, {id: 1009302, title: 'Two'}]);
  DB.db.exec("INSERT INTO users(id,username,salt,verifier) VALUES('u1','reader1','00','00'),('u2','reader2','00','00')");
  const add = (story, user, status = 'shown', parent = null) => Number(DB.db.prepare(`INSERT INTO comments(story_id,user_id,body,status,created_at,parent_id)
    VALUES(?,?,'A comment.',?,unixepoch(),?) RETURNING id`).get(story, user, status, parent).id);
  const top = add(1009301, 'u1'), held = add(1009301, 'u1', 'held'), other = add(1009302, 'u1'), reply = add(1009301, 'u2', 'shown', top);
  const ok = async (story, parent) => (await replyTarget(DB, story, parent).all()).results.length === 1;
  assert.equal(await ok(1009301, top), true);
  assert.equal(await ok(1009301, held), false, 'not a held comment');
  assert.equal(await ok(1009301, other), false, 'not a comment on another story');
  assert.equal(await ok(1009301, reply), false, 'not a reply: one level only');
  assert.equal(await ok(1009301, 999999), false);
  assert.deepEqual([undefined, null, 5, '12'].map(replyParent), [null, null, 5, 12]);
  for (const bad of [0, -1, 1.5, 'x', '1e3', [], {}, true, '9'.repeat(20)]) assert.equal(replyParent(bad), false, JSON.stringify(bad));
});

test('replies: shown under their comment, hidden when it goes, deleted the next day', async () => {
  const DB = fakeD1();
  addStories(DB.db, [{id: 1009401, title: 'One'}]);
  DB.db.exec("INSERT INTO users(id,username,salt,verifier) VALUES('u1','reader1','00','00'),('u2','reader2','00','00')");
  let at = 1000;
  const add = (user, status = 'shown', parent = null) => Number(DB.db.prepare(`INSERT INTO comments(story_id,user_id,body,status,created_at,parent_id)
    VALUES(1009401,?,'A comment.',?,?,?) RETURNING id`).get(user, status, at++, parent).id);
  const a = add('u1'), b = add('u2'), a1 = add('u2', 'shown', a), b1 = add('u1', 'shown', b), a2 = add('u1', 'held', a), c = add('u2');
  // What a story shows (the same SQL as worker.js talk, for reader u1).
  const shown = () => threadComments(DB.db.prepare(`SELECT c.id,c.status,c.parent_id FROM comments c
    WHERE c.story_id=1009401 AND (c.status='shown' OR (c.status='held' AND c.user_id='u1')) AND ${REPLY_VISIBLE} ORDER BY c.created_at,c.id`).all()).map(r => r.id);
  assert.deepEqual(shown(), [a, a1, a2, b, b1, c]);
  // The admin holds comment a: its replies are hidden (only its writer still sees a, as held).
  DB.db.exec(`UPDATE comments SET status='held' WHERE id=${a}`);
  assert.deepEqual(shown(), [a, b, b1, c]);
  DB.db.exec(`UPDATE comments SET status='shown' WHERE id=${a}`);
  assert.deepEqual(shown(), [a, a1, a2, b, b1, c]);
  // reader1 deletes their account: their comments and replies go, other readers' replies under them are hidden, and the
  // daily housekeeping deletes those. Nothing blocks the delete.
  DB.db.exec("DELETE FROM comments WHERE user_id='u1'; DELETE FROM users WHERE id='u1'");
  assert.deepEqual(shown(), [b, c]);
  assert.equal(DB.db.prepare('SELECT count(*) AS n FROM comments WHERE id=?').get(a1).n, 1, 'kept until the housekeeping');
  await replyCleanup(DB).run();
  assert.deepEqual(DB.db.prepare('SELECT id FROM comments ORDER BY id').all().map(r => r.id), [b, c]);
});

test('replies: Review → Comments shows what a reply answers; nothing private', () => {
  const DB = fakeD1();
  addStories(DB.db, [{id: 1009501, title: 'One'}]);
  DB.db.exec("INSERT INTO users(id,username,salt,verifier) VALUES('u1','reader1','00','00'),('u2','reader2','00','00')");
  const top = Number(DB.db.prepare("INSERT INTO comments(story_id,user_id,body,status,created_at) VALUES(1009501,'u1','The first one.','shown',1) RETURNING id").get().id);
  DB.db.prepare("INSERT INTO comments(story_id,user_id,body,status,created_at,parent_id) VALUES(1009501,'u2','An answer.','held',2,?)").run(top);
  const rows = DB.db.prepare(`SELECT c.id,c.body,u.username,${REPLY_CONTEXT.columns} FROM comments c JOIN users u ON u.id=c.user_id ${REPLY_CONTEXT.joins}
    ORDER BY c.id`).all().map(r => ({...r}));
  assert.deepEqual(rows.map(r => [r.parent_id, r.parent_username, r.parent_body]), [[null, null, null], [top, 'reader1', 'The first one.']]);
  assert.ok(!JSON.stringify(rows).includes('u1"') && !JSON.stringify(rows).includes('"u2'), 'usernames only, never account IDs');
});
