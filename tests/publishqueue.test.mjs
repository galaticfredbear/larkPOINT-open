// Run with: npm test
// The publish queue (publishqueue.js): approved drafts go live one at a time, a few seconds apart, never two in the same
// second; readers see a story only once it's live (readers.js PUBLIC); Bluesky and the X poster wait 2 minutes after.
// Against an in-memory copy of the real database (every migration applied).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {approveOne, goLiveSteps, liveBy, FIRST_STEP, NEXT_STEP, QUEUED, UNQUEUE} from '../publishqueue.js';
import {PUBLIC} from '../readers.js';
import {PUBLIC_STORY} from '../cards/src/card.js';

const ROOT = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, ROOT), 'utf8');
const ADMIN_CHECK = /const ADMIN_CHECK = '([^']+)'/.exec(read('worker.js'))[1];
function database() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec(`UPDATE stories SET removed=1;
    INSERT INTO users(id,username,salt,verifier) VALUES('owner-0123456789','owner','00','00');
    INSERT INTO sessions(id,user_id,expires,admin_until) VALUES('admin-session','owner-0123456789',unixepoch()+3600,unixepoch()+600),
      ('reader-session','owner-0123456789',unixepoch()+3600,0);`);
  return db;
}
const S = 1_009_200;
const draft = (db, id, status = 'pending') => db.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,expires_at)
  VALUES(?,'Tech',?,'2026-12-19','A summary.','Nothing yet.','[]',?,4102444800)`).run(id, 'Story ' + id, status);
// Review's approve, as worker.js runs it: one statement per draft, in order, each with its own two random steps.
const approve = (db, ids, session = 'admin-session', random = Math.random) =>
  ids.reduce((n, id) => n + Number(db.prepare(approveOne(30 * 86400) + ADMIN_CHECK).run(...goLiveSteps(random), id, session, 'owner-0123456789').changes), 0);
const times = (db, ids) => ids.map(id => db.prepare('SELECT reviewed_at FROM stories WHERE id=?').get(id).reviewed_at);
const now = db => db.prepare('SELECT unixepoch() AS t').get().t;

test('publish queue: the steps stay in their ranges', () => {
  assert.deepEqual(goLiveSteps(() => 0), [NEXT_STEP[0], FIRST_STEP[0]]);
  assert.deepEqual(goLiveSteps(() => 0.999), [NEXT_STEP[1], FIRST_STEP[1]]);
  assert.deepEqual([FIRST_STEP, NEXT_STEP], [[1, 3], [2, 3]], 'the owner\'s numbers: the first after 1 to 3 seconds, the next 3 to 6 seconds in, and so on');
  for (let i = 0; i < 200; i++) {
    const [gap, first] = goLiveSteps();
    assert.ok(gap >= 2 && gap <= 3 && first >= 1 && first <= 3);
  }
});

test('publish queue: approved drafts go live one at a time, in order, never two in the same second', () => {
  const db = database(), ids = [1, 2, 3, 4, 5, 6].map(n => S + n);
  for (const id of ids) draft(db, id);
  const start = now(db);
  assert.equal(approve(db, ids.slice(0, 4)), 4);
  const first = times(db, ids.slice(0, 4));
  assert.ok(first[0] >= start + 1 && first[0] <= start + 4, `the first goes live 1 to 3 seconds after approval: ${first[0] - start}`);
  for (let i = 1; i < first.length; i++) assert.ok(first[i] - first[i - 1] >= 2 && first[i] - first[i - 1] <= 3, `then 2 to 3 seconds apart: ${first}`);
  // A second approval while those still wait (another tab, the same moment) joins the end of the queue.
  approve(db, ids.slice(4));
  const all = times(db, ids);
  assert.equal(new Set(all).size, ids.length, 'no two in the same second');
  assert.deepEqual([...all].sort((a, b) => a - b), all, 'in the order they were approved');
  assert.equal(db.prepare(liveBy(ids)).get(...ids).at, all.at(-1));
  // Not on the public site until its time: still to come, it's hidden; once it has come (or from before the queue,
  // with no go-live time), it shows.
  const isPublic = id => Boolean(db.prepare(`SELECT 1 FROM stories s WHERE s.id=? AND ${PUBLIC}`).get(id));
  assert.equal(isPublic(ids[0]), false);
  db.prepare('UPDATE stories SET reviewed_at=unixepoch()-1 WHERE id=?').run(ids[0]);
  assert.equal(isPublic(ids[0]), true);
  draft(db, S + 9, 'published');
  assert.equal(isPublic(S + 9), true, 'a story published before the queue, with no reviewed_at');
  assert.equal(PUBLIC_STORY, PUBLIC, 'the share pictures use the same rule');
  // Once the queue has drained, the next approval starts over at 1 to 3 seconds.
  db.exec('UPDATE stories SET reviewed_at=unixepoch()-60 WHERE status=\'published\'');
  draft(db, S + 7);
  approve(db, [S + 7]);
  const [next] = times(db, [S + 7]);
  assert.ok(next >= now(db) && next <= now(db) + 4);
});

test('publish queue: only an unlocked admin approves, and an approved or removed draft isn\'t queued again', () => {
  const db = database();
  draft(db, S + 1); draft(db, S + 2);
  assert.equal(approve(db, [S + 1], 'reader-session'), 0);
  assert.equal(approve(db, [S + 1]), 1);
  const [at] = times(db, [S + 1]);
  assert.equal(approve(db, [S + 1]), 0, 'already approved: its go-live time stays');
  assert.deepEqual(times(db, [S + 1]), [at]);
  db.prepare('UPDATE stories SET removed=1 WHERE id=?').run(S + 2);
  assert.equal(approve(db, [S + 2]), 0);
});

test('publish queue: Review lists what waits to go live, and Cancel puts one back in New drafts before it goes live', () => {
  const db = database(), ids = [1, 2, 3].map(n => S + n);
  for (const id of ids) draft(db, id);
  approve(db, ids);
  assert.deepEqual(db.prepare(QUEUED).all().map(r => r.id), ids, 'next first');
  const cancel = (id, session = 'admin-session') => Number(db.prepare(UNQUEUE + ' AND id IN (?)' + ADMIN_CHECK).run(id, session, 'owner-0123456789').changes);
  assert.equal(cancel(ids[1], 'reader-session'), 0, 'not without admin access unlocked');
  assert.equal(cancel(ids[1]), 1);
  assert.deepEqual({...db.prepare('SELECT status,reviewed_at FROM stories WHERE id=?').get(ids[1])}, {status: 'pending', reviewed_at: 0}, 'back in New drafts, unreviewed again');
  assert.deepEqual(db.prepare(QUEUED).all().map(r => r.id), [ids[0], ids[2]]);
  db.prepare('UPDATE stories SET reviewed_at=unixepoch()-1 WHERE id=?').run(ids[0]);
  assert.equal(cancel(ids[0]), 0, 'already live: Cancel does nothing');
  assert.deepEqual(db.prepare(QUEUED).all().map(r => r.id), [ids[2]], 'a live story leaves the list');
});

test('publish queue: Bluesky and the RSS feed the X poster reads only ever see live stories', () => {
  assert.match(read('blueskyauto.js'), /const NEXT_SQL = `SELECT s\.id,s\.title,s\.summary FROM stories s WHERE \$\{PUBLIC\} AND /);
  assert.match(read('worker.js'), /FROM stories s WHERE \$\{PUBLIC\}\$\{tag\?' AND s\.category=\?'/);
});

test('publish queue: the Worker runs one approval per draft and says when the last goes live; Review says so', () => {
  const worker = read('worker.js'), app = read('public/app.js');
  assert.match(worker, /import \{approveOne,goLiveSteps,liveBy,QUEUED,UNQUEUE\} from '\.\/publishqueue\.js';/);
  assert.match(worker, /approve:approveOne\(LIFETIME\),/);
  assert.match(worker, /\? ids\.map\(id=>env\.DB\.prepare\(REVIEW_ACTIONS\.approve\+ADMIN_CHECK\)\.bind\(\.\.\.goLiveSteps\(\),id,session\.id,session\.userId\)\)/);
  assert.match(worker, /return json\(\{ok:true,changed:r\.meta\.changes,\.\.\.\(last \? \{liveBy:last\} : \{\}\)\}\);/);
  assert.match(app, /liveAt = Math\.max\(liveAt,result\.liveBy \|\| 0\);/);
  assert.match(app, /'They go live one at a time, the last in'/);
  assert.match(worker, /const queue=\(await env\.DB\.prepare\(QUEUED\)\.all\(\)\)\.results;/);
  assert.match(worker, /unqueue:UNQUEUE,/);
  assert.match(app, /if \(data\.queue\?\.length\) page\.append\(queuePanel\(data\.queue\)\);/);
  assert.match(app, /unqueue:\['Cancel','taken out of the queue and put back in New drafts','review'\]/);
});

test('publish queue: the Going live panel draws each waiting story with its time and a Cancel', () => {
  // The panel's own code from public/app.js, run with stand-ins for the page helpers it uses.
  const app = read('public/app.js');
  const source = /\nfunction queuePanel\(queue\) \{[\s\S]*?\n\}\n/.exec(app)[0];
  const node = (tag, text, cls) => ({tag, text, cls, children: [], append(...c) { this.children.push(...c); return this; }});
  const clicks = [];
  const helpers = {el: (tag, text, cls) => node(tag, text, cls), block: (parent, ...c) => parent.append(...c.filter(Boolean)),
    button: (label, action) => Object.assign(node('button', label), {action}), newPanel: (title, body) => node('section', title, body),
    decide: (ids, action) => clicks.push([ids, action])};
  const queuePanel = new Function(...Object.keys(helpers), source + 'return queuePanel;')(...Object.values(helpers));
  const now = Math.floor(Date.now() / 1000);
  const panel = queuePanel([{id: S + 7, title: 'First', category: 'Tech', reviewed_at: now + 5}, {id: S + 8, title: 'Second', category: 'Law', reviewed_at: now + 600}]);
  assert.equal(panel.text, 'Going live (2)');
  const rows = panel.children[0].children;
  assert.deepEqual(rows.map(r => r.children[0].text), ['First', 'Second']);
  assert.match(rows[0].children[1].text, /· Tech · in about [4-6] s/);
  assert.match(rows[1].children[1].text, /· Law · in about 10 min/);
  rows[1].children[2].action();
  assert.deepEqual(clicks, [[[S + 8], 'unqueue']]);
});

