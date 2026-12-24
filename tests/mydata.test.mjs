// Run with: npm test
// Account → Download my data (mydata.js): the file has everything stored about the signed-in account, nothing about
// any other account, and none of the secrets (password check, session IDs, internal IDs, push keys). Runs against an
// in-memory copy of the real database with every migration applied.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {exportQueries, exportData, accountExport, EXPORT_LIMIT} from '../mydata.js';

const ROOT = new URL('../', import.meta.url);
function database() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  return db;
}
function d1(db) {
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    first: async () => { const row = db.prepare(sql).get(...args); return row ? {...row} : null; },
    all: async () => ({results: db.prepare(sql).all(...args).map(row => ({...row}))}),
    run: async () => ({meta: {changes: db.prepare(sql).run(...args).changes}}),
  });
  return {prepare: sql => statement(sql), batch: async list => Promise.all(list.map(s => s.all()))};
}
const json = (body, status = 200, extra = {}) => Response.json(body, {status, headers: {'Cache-Control': 'private, no-store', ...extra}});
const error = (message, status) => json({error: message}, status);
const T = 1796500000;

// Two readers with something in every table that holds account data.
function seeded() {
  const db = database();
  const category = db.prepare('SELECT name FROM categories ORDER BY position LIMIT 1').get().name;
  const story = (title, status, removed = 0) => Number(db.prepare(`INSERT INTO stories(category,title,date,summary,unclear,sources,status,removed,expires_at,created_at)
    VALUES(?,?,'2026-12-05','Summary.','Unclear.','[]',?,?,?,?)`).run(category, title, status, removed, T + 86400 * 20, T - 3600).lastInsertRowid);
  const pub = story('A public story', 'published'), gone = story('A removed story', 'published', 1);
  for (const [id, name] of [['user-one-0000', 'reader_one'], ['user-two-0000', 'reader_two']]) {
    db.prepare("INSERT INTO users(id,username,salt,verifier,no_track,sort_pref,brief_bell,brief_sent_at,interests_built) VALUES(?,?,'aa11salt','bb22verifier',1,'newest',1,?,1)")
      .run(id, name, T - 7200);
    db.prepare("INSERT INTO sessions(id,user_id,expires) VALUES(?,?,?)").run(`session-of-${name}`, id, T + 9999);
    db.prepare("INSERT INTO tag_prefs(user_id,category,level) VALUES(?,?,1)").run(id, category);
    db.prepare("INSERT INTO reactions(user_id,story_id,reaction) VALUES(?,?,'liked'),(?,?,'loved')").run(id, pub, id, gone);
    db.prepare("INSERT INTO reaction_log(user_id,story_id,reaction,created_at) VALUES(?,?,'liked',?)").run(id, pub, T - 100);
    db.prepare("INSERT INTO interests(user_id,term,weight,updated_at) VALUES(?,?,2.5,?)").run(id, `${name}-word`, T - 50);
    db.prepare("INSERT INTO sign_ins(user_id,at) VALUES(?,?)").run(id, T - 30);
    db.prepare("INSERT INTO push_subscriptions(endpoint,user_id,p256dh,auth,created_at) VALUES(?,?,'p256dh-key-of-'||?,'auth-key-of-'||?,?)")
      .run(`https://fcm.googleapis.com/fcm/send/secret-endpoint-of-${name}`, id, name, name, T - 20);
    db.prepare("INSERT INTO notifications_sent(user_id,story_id,sent_at) VALUES(?,?,?)").run(id, pub, T - 10);
    const comment = db.prepare("INSERT INTO comments(story_id,user_id,body,status,reason,created_at) VALUES(?,?,?,'shown','filter-detail-of-'||?,?)")
      .run(pub, id, `Comment by ${name}`, name, T - 5).lastInsertRowid;
    db.prepare("INSERT INTO notes(story_id,user_id,text,source,flags,status,created_at) VALUES(?,?,?,'https://example.org/source',json_array('bias-flags-of-'||?),'pending',?)")
      .run(pub, id, `A reader note written by ${name}.`, name, T - 4);
    db.prepare("INSERT INTO feedback(title,message,user_id,created_at) VALUES(?,?,?,?)").run(`Feedback title ${name}`, `Feedback by ${name}`, id, T - 3);
    db.prepare("INSERT INTO reports(story_id,reason,message,user_id,created_at) VALUES(?,'wrong',?,?,?)").run(pub, `Report by ${name}`, id, T - 2);
    db.prepare("INSERT INTO account_views(user_id,day,opened) VALUES(?,'2026-12-05',3)").run(id);
    db.prepare("INSERT INTO saved_stories(user_id,story_id,saved_at) VALUES(?,?,?),(?,?,?)").run(id, pub, T - 20, id, gone, T - 40);
    // Each reports the other's comment.
    db.prepare("INSERT INTO comment_reports(comment_id,reporter,created_at) VALUES(?,?,?)").run(comment, 'u:' + (id === 'user-one-0000' ? 'user-two-0000' : 'user-one-0000'), T - 1);
  }
  return {db, pub, gone};
}

test('my data: everything stored about the account, and only that account', async () => {
  const {db, pub, gone} = seeded();
  const data = exportData(await d1(db).batch(exportQueries(d1(db), 'user-one-0000')), T);
  assert.equal(data.account.username, 'reader_one');
  assert.deepEqual(data.settings, {newsDeskOrder: 'newest', tags: {[Object.keys(data.settings.tags)[0]]: 'more'}, morningBrief: true,
    lastMorningBrief: new Date((T - 7200) * 1000).toISOString(), neverTrackMyAccount: true, commentsBlocked: false});
  assert.deepEqual(data.reactions.map(r => [r.story, r.title, r.reaction]).sort(), [[pub, 'A public story', 'liked'], [gone, null, 'loved']].sort(),
    'a story that is no longer on the site has no title');
  assert.equal(data.reactionHistory.length, 1);
  assert.deepEqual(data.learnedInterests.words.map(w => w.word), ['reader_one-word']);
  assert.equal(data.signIns.length, 1);
  assert.deepEqual(data.notifications.devices.map(d => d.pushService), ['fcm.googleapis.com']);
  assert.equal(data.notifications.sent.length, 1);
  assert.deepEqual(data.comments.map(c => c.text), ['Comment by reader_one']);
  assert.equal(data.commentsYouReported.length, 1);
  assert.deepEqual(data.readerNotes.map(n => [n.text, n.source, n.status]), [['A reader note written by reader_one.', 'https://example.org/source', 'pending']]);
  assert.deepEqual(data.feedbackSent.map(f => f.message), ['Feedback by reader_one']);
  assert.deepEqual(data.problemsReported.map(r => r.message), ['Report by reader_one']);
  assert.deepEqual(data.storiesOpenedPerDay, [{day: '2026-12-05', opened: 3}]);
  assert.deepEqual(data.savedStories.map(r => [r.story, r.saved]), [[pub, new Date((T - 20) * 1000).toISOString()], [gone, new Date((T - 40) * 1000).toISOString()]]);
  assert.equal(data.savedStories[1].title, null, 'no title once a story is off the site');
  const text = JSON.stringify(data);
  for (const leak of ['reader_two', 'user-two', 'user-one', 'aa11salt', 'bb22verifier', 'session-of', 'p256dh-key', 'auth-key',
    'secret-endpoint', 'filter-detail', 'bias-flags'])
    assert.ok(!text.includes(leak), `the file must not include ${leak}`);
});

test('my data: a missing account gets nothing', async () => {
  const {db} = seeded();
  assert.equal(exportData(await d1(db).batch(exportQueries(d1(db), 'nobody')), T), null);
});

test('my data: the download needs a session, comes from the site itself, is limited and never cached', async () => {
  const {db} = seeded();
  const env = {DB: d1(db)};
  const session = {userId: 'user-one-0000', username: 'reader_one'};
  const get = (headers = {}) => new Request('https://larkpointnews.com/api/account/export', {headers});
  assert.equal((await accountExport(get(), env, null, {json, error})).status, 401);
  assert.equal((await accountExport(get({'Sec-Fetch-Site': 'cross-site'}), env, session, {json, error})).status, 403);
  assert.equal((await accountExport(get({'Sec-Fetch-Site': 'same-site'}), env, session, {json, error})).status, 403);
  const res = await accountExport(get({'Sec-Fetch-Site': 'same-origin'}), env, session, {json, error});
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Content-Disposition'), /^attachment; filename="larkpoint-my-data-\d{4}-\d{2}-\d{2}\.json"$/);
  assert.match(res.headers.get('Cache-Control'), /no-store/);
  assert.equal((await res.json()).account.username, 'reader_one');
  for (let i = 1; i < EXPORT_LIMIT; i++) assert.equal((await accountExport(get(), env, session, {json, error})).status, 200);
  assert.equal((await accountExport(get(), env, session, {json, error})).status, 429);
  // Deleting the account leaves nothing to download.
  db.prepare("DELETE FROM users WHERE id='user-one-0000'").run();
  assert.equal(exportData(await d1(db).batch(exportQueries(d1(db), 'user-one-0000')), T), null);
});
