// Run with: npm test
// Reading: paragraphs and reading time (public/reading.js, shared by the server and the app), "New since your last visit",
// and Saved on all devices (saved.js) against an in-memory copy of the real database (every migration applied).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {paragraphList, readMinutes, readTimeText, visitCutoff, VISIT_GAP} from '../public/reading.js';
import {savedStories, savedChange, savedApi, SAVED_LIMIT} from '../saved.js';

const ROOT = new URL('../', import.meta.url);
function database() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec(`INSERT INTO users(id,username,salt,verifier) VALUES('u1','reader1','00','00'),('u2','reader2','00','00');
    INSERT INTO stories(id,title,category,date,summary,unclear,sources,status,removed,expires_at) VALUES
      (1009001,'Public one','Tech','2026-12-05','First line.\nSecond line.','Open question.','[{"name":"A","url":"https://a.example/"}]','published',0,unixepoch()+86400),
      (1009002,'Public two','Tech','2026-12-05','Two.','None.','[]','published',0,unixepoch()+86400),
      (1009003,'Still a draft','Tech','2026-12-05','Draft.','None.','[]','pending',0,unixepoch()+86400),
      (1009004,'Taken down','Tech','2026-12-05','Gone.','None.','[]','published',1,unixepoch()+86400),
      (1009005,'Expired','Tech','2026-12-05','Old.','None.','[]','published',0,unixepoch()-60);`);
  return db;
}
// The small part of D1 that saved.js uses.
function d1(db) {
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}}),
    all: async () => ({results: db.prepare(sql).all(...args)}),
    first: async () => db.prepare(sql).get(...args) ?? null,
  });
  return {
    prepare: sql => statement(sql),
    batch: async list => {
      db.exec('BEGIN');
      try { const out = []; for (const s of list) out.push(await s.run()); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}
const ids = async (DB, user) => (await savedStories(DB, user)).map(s => s.id);

test('reading: paragraphs split like the server page', () => {
  assert.deepEqual(paragraphList('One.\n\nTwo.\nThree.\r\nFour.\n\n\n  '), ['One.', 'Two.', 'Three.', 'Four.']);
  assert.deepEqual(paragraphList(''), []);
  assert.deepEqual(paragraphList(null), []);
  assert.deepEqual(paragraphList('Just one paragraph.'), ['Just one paragraph.']);
});

test('reading: reading time is words at 200 a minute, rounded up, at least 1', () => {
  const words = n => Array.from({length: n}, () => 'word').join(' ');
  assert.equal(readMinutes(''), 1);
  assert.equal(readMinutes(words(200)), 1);
  assert.equal(readMinutes(words(201)), 2);
  assert.equal(readMinutes(words(150), words(150), words(150)), 3, 'title, summary and unclear together');
  assert.equal(readMinutes('Title', null, undefined), 1);
  assert.equal(readTimeText(2), '2 min read');
});

test('reading: new since your last visit', () => {
  const now = 2_000_000_000;
  assert.equal(visitCutoff(null, now), now, 'the first visit marks nothing');
  assert.equal(visitCutoff({seen: now - 100, last: now - 60}, now), now - 100, 'same visit: the cutoff stays put');
  assert.equal(visitCutoff({seen: now - 9000, last: now - VISIT_GAP - 1}, now), now - VISIT_GAP - 1, 'a new visit: since the last one');
  for (const bad of [{seen: 'x', last: now}, {seen: now, last: now - 5}, {seen: now - 5, last: now + 3600}, {}, 'text', 7])
    assert.equal(visitCutoff(bad, now), now, JSON.stringify(bad));
});

test('saved: save, list, remove; only public stories', async () => {
  const DB = d1(database());
  assert.deepEqual(await savedChange(DB, 'u1', {id: 1009001, saved: true}, 100), {ok: true, saved: true, dropped: 0});
  assert.deepEqual(await savedChange(DB, 'u1', {id: 1009002, saved: true}, 200), {ok: true, saved: true, dropped: 0});
  assert.deepEqual(await ids(DB, 'u1'), [1009002, 1009001], 'newest saved first');
  const [, first] = await savedStories(DB, 'u1');
  assert.deepEqual(Object.keys(first).sort(), ['category', 'date', 'id', 'minutes', 'savedAt', 'source_count', 'summary', 'title'], 'no user ID or other fields');
  assert.equal(first.source_count, 1);
  assert.equal(first.minutes, 1);
  assert.equal(first.savedAt, 100);
  for (const id of [1009003, 1009004, 1009005, 123456]) assert.equal((await savedChange(DB, 'u1', {id, saved: true})).status, 404, `story ${id}`);
  assert.deepEqual(await ids(DB, 'u2'), [], 'each reader sees only their own');
  assert.deepEqual(await savedChange(DB, 'u1', {id: 1009001, saved: false}), {ok: true, saved: false});
  assert.deepEqual(await ids(DB, 'u1'), [1009002]);
  for (const bad of [{}, {id: '1009001', saved: true}, {id: 1009001}, {id: -1, saved: true}, {id: 1.5, saved: false}])
    assert.equal((await savedChange(DB, 'u1', bad)).status, 400, JSON.stringify(bad));
  assert.deepEqual(await savedChange(DB, 'u1', {clear: true}), {ok: true});
  assert.deepEqual(await ids(DB, 'u1'), []);
});

test('saved: a browser\'s list moves to the account once, in its order', async () => {
  const DB = d1(database());
  await savedChange(DB, 'u1', {id: 1009002, saved: true}, 100);
  // Newest first, with a draft, a removed story, an unknown one and a repeat, which are left out.
  assert.deepEqual(await savedChange(DB, 'u1', {merge: [1009001, 1009003, 1009004, 777, 1009002, 1009001]}, 1000), {ok: true, added: 1});
  assert.deepEqual(await ids(DB, 'u1'), [1009001, 1009002], 'already-saved stories keep their place');
  assert.deepEqual(await savedChange(DB, 'u1', {merge: []}), {ok: true, added: 0});
  for (const bad of [{merge: 'x'}, {merge: [1, 'x']}, {merge: Array.from({length: SAVED_LIMIT + 1}, (_, i) => i + 1)}])
    assert.equal((await savedChange(DB, 'u1', bad)).status, 400);
});

test('saved: an account keeps its newest 100, and deleting the account deletes them', async () => {
  const db = database(), DB = d1(db);
  const stmt = db.prepare("INSERT INTO stories(id,title,category,date,summary,unclear,sources,status,removed,expires_at) VALUES(?,?,'Tech','2026-12-05','S.','U.','[]','published',0,unixepoch()+86400)");
  for (let i = 0; i < SAVED_LIMIT + 1; i++) stmt.run(1010000 + i, 'Story ' + i);
  for (let i = 0; i < SAVED_LIMIT; i++) await savedChange(DB, 'u1', {id: 1010000 + i, saved: true}, 1000 + i);
  const last = await savedChange(DB, 'u1', {id: 1010000 + SAVED_LIMIT, saved: true}, 5000);
  assert.equal(last.dropped, 1, 'the oldest one is dropped');
  const list = await ids(DB, 'u1');
  assert.equal(list.length, SAVED_LIMIT);
  assert.equal(list[0], 1010000 + SAVED_LIMIT);
  assert.ok(!list.includes(1010000), 'the oldest is gone');
  await savedChange(DB, 'u2', {id: 1009001, saved: true});
  db.prepare("DELETE FROM users WHERE id='u1'").run();
  assert.equal(db.prepare("SELECT count(*) AS n FROM saved_stories WHERE user_id='u1'").get().n, 0);
  assert.deepEqual(await ids(DB, 'u2'), [1009001], 'other accounts keep theirs');
  assert.deepEqual(db.prepare('PRAGMA table_info(saved_stories)').all().map(c => c.name), ['user_id', 'story_id', 'saved_at']);
});

test('saved: the endpoint needs a session, checks its input and never sends a user ID', async () => {
  const DB = d1(database()), env = {DB};
  const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
  const error = (message, status) => json({error: message}, status);
  let allowed = true;
  const deps = {json, error, rateLimit: async () => allowed};
  const session = {userId: 'u1', username: 'reader1'};
  const post = body => new Request('https://larkpoint.test/api/saved', {method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body)});
  assert.equal((await savedApi(new Request('https://larkpoint.test/api/saved'), env, null, deps)).status, 401);
  assert.equal((await savedApi(post({id: 1009001, saved: true}), env, null, deps)).status, 401);
  assert.equal((await savedApi(post('{not json'), env, session, deps)).status, 400);
  assert.equal((await savedApi(post([1, 2]), env, session, deps)).status, 400);
  assert.equal((await savedApi(post({id: 1009001, saved: true}), env, session, deps)).status, 200);
  const got = await savedApi(new Request('https://larkpoint.test/api/saved'), env, session, deps);
  const text = await got.text();
  assert.equal(got.status, 200);
  assert.equal(JSON.parse(text).stories[0].id, 1009001);
  assert.ok(!text.includes('u1') && !text.includes('reader1'), 'no user ID or username in the answer');
  allowed = false;
  assert.equal((await savedApi(post({id: 1009002, saved: true}), env, session, deps)).status, 429);
  allowed = true;
  assert.equal((await savedApi(post('x'.repeat(5000)), env, session, deps)).status, 413);
});
