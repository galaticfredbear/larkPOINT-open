// Run with: npm test
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {readersReport} from '../readers.js';

const T = Date.parse('2026-12-05T18:00:00Z') / 1000;
const DAY = 86400;

// A small in-memory stand-in for D1 with just the columns the Readers page reads.
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, salt TEXT NOT NULL DEFAULT 's', verifier TEXT NOT NULL DEFAULT 'v',
      no_track INTEGER NOT NULL DEFAULT 0, sort_pref TEXT NOT NULL DEFAULT 'recommended', comment_block INTEGER NOT NULL DEFAULT 0,
      brief_bell INTEGER NOT NULL DEFAULT 0, brief_sent_at INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE categories(name TEXT PRIMARY KEY, slug TEXT, position INTEGER);
    CREATE TABLE stories(id INTEGER PRIMARY KEY, title TEXT, category TEXT, status TEXT NOT NULL DEFAULT 'published',
      removed INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL DEFAULT 4102444800, reviewed_at INTEGER);
    CREATE TABLE reactions(user_id TEXT, story_id INTEGER, reaction TEXT);
    CREATE TABLE reaction_log(id INTEGER PRIMARY KEY, user_id TEXT, story_id INTEGER, reaction TEXT, created_at INTEGER);
    CREATE TABLE guest_reactions(guest_id TEXT, label TEXT, story_id INTEGER, reaction TEXT, created_at INTEGER);
    CREATE TABLE interests(user_id TEXT, term TEXT, weight REAL, updated_at INTEGER);
    CREATE TABLE sign_ins(user_id TEXT, at INTEGER);
    CREATE TABLE push_subscriptions(endpoint TEXT PRIMARY KEY, user_id TEXT, p256dh TEXT, auth TEXT, created_at INTEGER);
    CREATE TABLE tag_prefs(user_id TEXT, category TEXT, level INTEGER, PRIMARY KEY(user_id, category));
    CREATE TABLE comments(id INTEGER PRIMARY KEY, story_id INTEGER, user_id TEXT, body TEXT, status TEXT, created_at INTEGER);
    CREATE TABLE notes(id INTEGER PRIMARY KEY, story_id INTEGER, user_id TEXT, text TEXT, source TEXT, status TEXT, created_at INTEGER);`);
  // Story views and real readers: the real tables.
  db.exec(readFileSync(new URL('../migrations/0158_reader_counts.sql', import.meta.url), 'utf8'));
  const plain = row => row ? {...row} : null;
  const statement = (sql, args = []) => ({sql, args, bind: (...values) => statement(sql, values)});
  return {
    db,
    prepare: sql => statement(sql),
    batch: async list => list.map(s => ({results: db.prepare(s.sql).all(...s.args).map(plain), meta: {}}))
  };
}

function seed() {
  const DB = fakeD1();
  DB.db.exec(`
    INSERT INTO users(id,username,sort_pref,comment_block,brief_bell,no_track) VALUES
      ('owner','deskowner','recommended',0,0,0),('u1','reader1','newest',0,1,1),('u2','reader2','recommended',1,1,0),('u3','quiet3','oldest',0,0,0);
    INSERT INTO categories VALUES('Presidency','presidency',10),('Tech','tech',20),('Sports','sports',30),('Weather','weather',40);
    INSERT INTO stories(id,title,category) VALUES(1,'Chip rules','Tech'),(2,'Big game','Sports'),(3,'Storm','Weather');
    INSERT INTO reactions VALUES('u1',1,'loved'),('u1',2,'liked'),('u1',3,'hated'),('u2',2,'hidden');`);
  const add = (sql, ...rows) => { for (const r of rows) DB.db.prepare(sql).run(...r); };
  add('INSERT INTO reaction_log(user_id,story_id,reaction,created_at) VALUES(?,?,?,?)', ['u1', 1, 'loved', T - 3600], ['u1', 2, null, T - 60]);
  add('INSERT INTO guest_reactions VALUES(?,?,?,?,?)', ['g1', 'LARKHIDED-bot-AAAAAA', 1, 'liked', T - 600], ['g2', 'LARKHIDED-bot-BBBBBB', 2, 'liked', T - 5 * DAY]);
  add('INSERT INTO interests VALUES(?,?,?,?)', ['u1', 'nvidia', 3, T - DAY], ['u1', 'chip', 1.5, T - DAY]);
  // Tag settings are stored in any order; the page lists them in the site's tag order.
  add('INSERT INTO tag_prefs VALUES(?,?,?)', ['u1', 'Weather', 1], ['u1', 'Tech', 1], ['u1', 'Sports', -1], ['u2', 'Presidency', -1]);
  add('INSERT INTO sign_ins VALUES(?,?)', ['owner', T - 100], ['u1', T - 2 * DAY], ['u1', T - DAY], ['u2', T - 40 * DAY]);
  // reader2 chose the morning brief, but no browser has notifications on, so it isn't counted.
  add('INSERT INTO push_subscriptions(endpoint,user_id,created_at) VALUES(?,?,?)', ['https://push.example/a', 'u1', T], ['https://push.example/b', 'u1', T]);
  add('INSERT INTO comments(story_id,user_id,body,status,created_at) VALUES(?,?,?,?,?)',
    [1, 'u1', 'Good one', 'shown', T], [2, 'u1', 'Nice', 'shown', T], [2, 'u1', 'Hmm', 'held', T], [1, 'u2', 'Spam', 'removed', T]);
  add('INSERT INTO notes(story_id,user_id,text,source,status,created_at) VALUES(?,?,?,?,?,?)',
    [1, 'u1', 'x'.repeat(30), 'https://example.com/a', 'pending', T], [2, 'u1', 'y'.repeat(30), 'https://example.com/b', 'shown', T],
    [3, null, 'z'.repeat(30), 'https://example.com/c', 'shown', T]);
  return {DB};
}

test('Readers: settings, morning brief, comments, notes and totals for each account', async () => {
  const report = await readersReport(seed(), T, 'owner');
  const by = Object.fromEntries(report.readers.map(r => [r.username, r]));
  // Newest sign-in first; accounts with no sign-in on record go last, by name.
  assert.deepEqual(report.readers.map(r => r.username), ['deskowner', 'reader1', 'reader2', 'quiet3']);
  assert.equal(by.deskowner.you, true);
  assert.equal(by.reader1.you, false);

  const r1 = by.reader1;
  assert.deepEqual([r1.liked, r1.loved, r1.hated, r1.hidden], [1, 1, 1, 0]);
  assert.equal(r1.sort, 'newest');
  assert.deepEqual(r1.more, ['Tech', 'Weather']);
  assert.deepEqual(r1.less, ['Sports']);
  assert.equal(r1.notifications, 2);
  assert.equal(r1.brief, true);
  assert.deepEqual(r1.comments, {shown: 2, held: 1, removed: 0});
  assert.deepEqual(r1.notes, {waiting: 1, shown: 1, rejected: 0});
  assert.equal(r1.commentBlocked, false);
  assert.deepEqual(r1.interests, ['nvidia', 'chip']);
  assert.equal(r1.signIns, 2);

  const r2 = by.reader2;
  assert.equal(r2.commentBlocked, true);
  assert.deepEqual(r2.comments, {shown: 0, held: 0, removed: 1});
  assert.deepEqual(r2.less, ['Presidency']);
  assert.deepEqual(r2.more, []);
  assert.equal(r2.lastSignIn, T - 40 * DAY);   // sign-ins older than 30 days are deleted by the daily cleanup
  assert.equal(r2.signIns, 0);

  assert.deepEqual(by.quiet3.comments, {shown: 0, held: 0, removed: 0});
  assert.deepEqual(by.quiet3.notes, {waiting: 0, shown: 0, rejected: 0});
  assert.equal(by.quiet3.sort, 'oldest');

  assert.deepEqual(report.accounts, {total: 4, active: 2, notified: 1, brief: 1, shown: 300});
  assert.deepEqual(report.guests, {day: 1, month: 2});
  assert.equal(report.activity.length, 4);
  assert.equal(report.activity[0].who, 'reader1');
  assert.equal(report.activity[0].reaction, null);   // a cleared reaction
});

test('Readers: only the listed fields leave the database (no IDs, password data or tracking choice)', async () => {
  const report = await readersReport(seed(), T);
  assert.deepEqual(Object.keys(report.readers[0]).sort(), ['brief', 'commentBlocked', 'comments', 'hated', 'hidden', 'interests', 'lastSignIn', 'less',
    'liked', 'loved', 'more', 'notes', 'notifications', 'opened', 'signIns', 'sort', 'tags', 'username', 'you'].sort());
  const text = JSON.stringify(report);
  for (const secret of ['"owner"', '"u1"', 'salt', 'verifier', 'no_track', 'noTrack', 'supporter', 'monthly', 'push.example', 'endpoint'])
    assert.ok(!text.includes(secret), secret);
  // Without the admin's own ID nobody is marked as "your main account".
  assert.ok(report.readers.every(r => r.you === false));
});

test('Readers: real readers per day, the most active stories and stories opened per account', async () => {
  const env = seed();
  const add = (sql, ...rows) => { for (const r of rows) env.DB.db.prepare(sql).run(...r); };
  add('INSERT INTO story_views VALUES(?,?,?)', ['2026-12-05', 1, 10], ['2026-12-04', 1, 5], ['2026-12-05', 2, 3], ['2026-11-20', 3, 100]);
  add('INSERT INTO guest_days VALUES(?,?,?,?)', ['2026-12-05', 8, 4, 2], ['2026-12-03', 3, 1, 0], ['2026-11-01', 50, 40, 30]);
  add('INSERT INTO account_views VALUES(?,?,?)', ['u1', '2026-12-05', 4], ['u2', '2026-12-05', 1], ['u1', '2026-12-01', 2], ['u1', '2026-11-20', 9]);
  // A story that isn't public any more is left out of the most active list, whatever its views.
  env.DB.db.exec("INSERT INTO stories(id,title,category,removed) VALUES(4,'Taken down','Tech',1)");
  add('INSERT INTO story_views VALUES(?,?,?)', ['2026-12-05', 4, 500]);
  const report = await readersReport(env, T, 'owner');
  assert.deepEqual(report.reach.map(d => d.day), ['2026-12-05', '2026-12-04', '2026-12-03', '2026-12-02', '2026-12-01', '2026-11-30', '2026-11-29']);
  assert.deepEqual(report.reach[0], {day: '2026-12-05', opened1: 10, opened2: 5, opened3: 3, accounts: 2, views: 513});
  assert.deepEqual(report.reach[1], {day: '2026-12-04', opened1: 0, opened2: 0, opened3: 0, accounts: 0, views: 5});
  assert.deepEqual(report.reach[2], {day: '2026-12-03', opened1: 3, opened2: 1, opened3: 0, accounts: 0, views: 0});
  assert.deepEqual(report.reach[4], {day: '2026-12-01', opened1: 1, opened2: 1, opened3: 0, accounts: 1, views: 0});
  // The chart: all 30 days kept, oldest first: people who opened at least one story (guests and accounts) and story views.
  assert.equal(report.trend.length, 30);
  assert.equal(report.trend[0].day, '2026-11-06');
  assert.deepEqual(report.trend.at(-1), {day: '2026-12-05', readers: 10, views: 513});
  assert.deepEqual(report.trend.find(d => d.day === '2026-11-20'), {day: '2026-11-20', readers: 1, views: 100});
  assert.deepEqual(report.trend.find(d => d.day === '2026-11-21'), {day: '2026-11-21', readers: 0, views: 0});
  assert.equal(report.trend.find(d => d.day === '2026-11-01'), undefined, 'older than the 30 days kept');
  // Score: 1 a view, 3 a reaction (one per reader and story; clearing one doesn't count), 5 a shown comment.
  assert.deepEqual(report.active, [
    {id: 1, title: 'Chip rules', category: 'Tech', views: 15, today: 10, reactions: 2, comments: 1, score: 26},
    {id: 2, title: 'Big game', category: 'Sports', views: 3, today: 3, reactions: 1, comments: 1, score: 11}]);
  assert.deepEqual(report.score, {view: 1, reaction: 3, comment: 5});
  const opened = Object.fromEntries(report.readers.map(r => [r.username, r.opened]));
  assert.deepEqual(opened, {deskowner: {today: 0, week: 0}, reader1: {today: 4, week: 6}, reader2: {today: 1, week: 1}, quiet3: {today: 0, week: 0}});
  // Usernames only: no account IDs anywhere in the report.
  assert.doesNotMatch(JSON.stringify(report), /"u[123]"|"owner"/);
});
