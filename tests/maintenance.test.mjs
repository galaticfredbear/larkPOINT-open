// Run with: npm test
// The "Short maintenance happening" notice (maintenance.js): the stored value, the SQL the deploy script runs against an
// in-memory copy of the real database (every migration applied), overlapping builds, and the lookup the Worker does.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {noticeUntil, maintenanceOn, forgetNotice, noticeOn, noticeOff, NOTICE_KEY, NOTICE_LONGEST, NOTICE_LEAD,
  CODE_KEY, offSite, quietMigration, noticeNeeded, storeCode} from '../maintenance.js';
import {MAINTENANCE_TEXT} from '../public/pages.js';

const ROOT = new URL('../', import.meta.url);
function database() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  return db;
}
const stored = db => db.prepare('SELECT value FROM app_state WHERE key=?').get(NOTICE_KEY)?.value;
// The small part of D1 that maintenanceOn uses, counting lookups.
function env(db) {
  const e = {lookups: 0, DB: {prepare: sql => ({bind: (...args) => ({first: async () => { e.lookups++; return db.prepare(sql).get(...args) ?? null; }})})}};
  return e;
}

test('maintenance: the text and the timing', () => {
  assert.match(MAINTENANCE_TEXT, /^Short maintenance happening: /);
  assert.ok(MAINTENANCE_TEXT.length < 160);
  assert.ok(NOTICE_LEAD >= 60 && NOTICE_LEAD <= 120, 'shown 1 to 2 minutes before going live');
  assert.equal(NOTICE_LONGEST, 600);
});

test('maintenance: a stored notice counts only while it lasts', () => {
  const t = 1_800_000_000;
  assert.equal(noticeUntil(`${t + 60}:build-1`, t), t + 60);
  assert.equal(noticeUntil(`${t}:build-1`, t), 0, 'over');
  assert.equal(noticeUntil(`${t - 5}:build-1`, t), 0, 'over');
  assert.equal(noticeUntil(`${t + NOTICE_LONGEST + 3600}:build-1`, t), 0, 'implausibly far ahead');
  for (const bad of ['', null, undefined, 'on', `${t + 60}`, `${t + 60}:`, `${t + 60}:bad id`, `x${t + 60}:a`, `${t + 60}:a:b`])
    assert.equal(noticeUntil(bad, t), 0, String(bad));
});

test('maintenance: the deploy script turns it on and off', () => {
  const db = database();
  const t = Math.floor(Date.now() / 1000);
  const on = noticeOn('6c1a2b3d-1111-2222-3333-444455556666', t);
  assert.equal(on.until, t + NOTICE_LONGEST);
  assert.equal(on.value, `${on.until}:6c1a2b3d-1111-2222-3333-444455556666`);
  db.exec(on.sql);
  assert.equal(stored(db), on.value);
  assert.equal(noticeUntil(stored(db), t), on.until);
  db.exec(noticeOff(on.until));
  assert.equal(stored(db), '');
  assert.equal(noticeUntil(stored(db), t), 0);
  // Turning it on again reuses the same row.
  db.exec(noticeOn('again', t).sql);
  assert.equal(db.prepare('SELECT count(*) AS n FROM app_state WHERE key=?').get(NOTICE_KEY).n, 1);
  // Off when it's already off changes nothing.
  db.exec(noticeOff(t + NOTICE_LONGEST));
  db.exec(noticeOff(t + NOTICE_LONGEST));
  assert.equal(stored(db), '');
});

test('maintenance: build names are cleaned, so the SQL stays plain', () => {
  const t = 1_800_000_000;
  assert.equal(noticeOn("x'); DROP TABLE stories; --", t).value, `${t + NOTICE_LONGEST}:xDROPTABLEstories--`);
  assert.equal(noticeOn('', t).value, `${t + NOTICE_LONGEST}:deploy`);
  assert.equal(noticeOn(undefined, t).value, `${t + NOTICE_LONGEST}:deploy`);
  assert.equal(noticeOn('a'.repeat(200), t).value.split(':')[1].length, 64);
  assert.match(noticeOff('12; DROP TABLE stories'), /<=0$/);
  const db = database();
  db.exec(noticeOn("x'); DROP TABLE stories; --", t).sql);
  assert.ok(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='stories'").get().n === 1);
});

test('maintenance: overlapping builds', () => {
  const db = database();
  const t = Math.floor(Date.now() / 1000);
  // A newer build turns it on while an older one is still going: the older one finishing leaves it on.
  const older = noticeOn('older', t), newer = noticeOn('newer', t + 30);
  db.exec(older.sql);
  db.exec(newer.sql);
  db.exec(noticeOff(older.until));
  assert.equal(stored(db), newer.value);
  db.exec(noticeOff(newer.until));
  assert.equal(stored(db), '');
  // A build that was stopped partway left its notice on: the next build to finish clears it.
  const stopped = noticeOn('stopped', t), next = noticeOn('next', t + 40);
  db.exec(next.sql);
  db.exec(stopped.sql);
  db.exec(noticeOff(next.until));
  assert.equal(stored(db), '');
});

test('maintenance: the Worker looks it up at most every 10 seconds, and expiry needs no lookup', async () => {
  const db = database();
  const e = env(db);
  const start = Date.now();
  forgetNotice();
  assert.equal(await maintenanceOn(e, start), false);
  assert.equal(e.lookups, 1);
  const on = noticeOn('build-1', Math.floor(start / 1000));
  db.exec(on.sql);
  assert.equal(await maintenanceOn(e, start + 5000), false, 'still the earlier answer');
  assert.equal(e.lookups, 1);
  assert.equal(await maintenanceOn(e, start + 10000), true);
  assert.equal(e.lookups, 2);
  assert.equal(await maintenanceOn(e, start + 15000), true);
  assert.equal(e.lookups, 2);
  db.exec(noticeOff(on.until));
  assert.equal(await maintenanceOn(e, start + 20000), false);
  assert.equal(e.lookups, 3);
  // A notice left on switches itself off when its time is up, even between lookups.
  db.exec(noticeOn('left-on', Math.floor(start / 1000) - NOTICE_LONGEST + 25).sql);
  assert.equal(await maintenanceOn(e, start + 30000), false);
  forgetNotice();
  assert.equal(await maintenanceOn(e, start + 20000), true);
  assert.equal(await maintenanceOn(e, start + 29000), false, 'over at its time, no new lookup');
  forgetNotice();
});

test('maintenance: a database problem leaves the notice off', async () => {
  forgetNotice();
  assert.equal(await maintenanceOn({DB: {prepare: () => { throw new Error('database unavailable'); }}}), false);
  forgetNotice();
  assert.equal(await maintenanceOn({}), false);
  forgetNotice();
});

// Deploys readers can't notice skip the notice: only drafts waiting for review, docs or tests changed.
test('maintenance: which files reach the site', () => {
  for (const f of ['migrations/0157_corrections_290_303.sql', 'tests/maintenance.test.mjs', 'tools/deploy.mjs',
    'README.md', 'cards/README.md'])
    assert.equal(offSite(f), true, f);
  for (const f of ['worker.js', 'maintenance.js', 'readers.js', 'public/app.js', 'public/pages.js', 'public/style.css', 'public/_headers',
    'wrangler.json', 'package.json', 'package-lock.json', 'cards/src/card.js', 'uptime/src/check.js',
    'cards/fonts/OFL.txt', '.gitignore', 'some-new-file.js'])
    assert.equal(offSite(f), false, f);
});

test('maintenance: every database change in this copy shows the notice', () => {
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql'))) assert.equal(quietMigration(f, readFileSync(new URL(f, dir), 'utf8')), false, f);
});

test('maintenance: a drafts run\'s name with anything else inside shows the notice', () => {
  const draft = "INSERT OR IGNORE INTO stories(category,title,status) VALUES ('Tech','A draft','pending');";
  const report = "INSERT INTO runs(date,slot,span,report,created_at) VALUES ('2026-12-05','morning','x','{}',1);";
  const name = '0200_drafts_20261206_tech.sql';
  assert.equal(quietMigration(name, `-- Drafts\n${draft}\n${draft}\n`), true);
  assert.equal(quietMigration('0201_run_20261206_morning.sql', `-- Report\n${report}\n`), true);
  for (const sql of [
    "INSERT OR IGNORE INTO stories(category,title) VALUES ('Tech','No status, so it would be published');",
    "INSERT OR IGNORE INTO stories(category,title,status) VALUES ('Tech','A story','published');",
    `${draft}\nUPDATE stories SET title='Changed' WHERE id=1;`,
    `${draft}\nDELETE FROM stories WHERE id=1;`,
    `${draft}\nINSERT INTO app_state(key,value) VALUES('a','b');`,
    "INSERT OR IGNORE INTO stories(category,title,summary,status) VALUES ('Tech','A draft','First line\nsecond line','pending');",
    `${draft} UPDATE stories SET status='published' WHERE id=1;`,
  ]) assert.equal(quietMigration(name, sql), false, sql);
  for (const bad of ['0200_drafts_tech.sql', '0200_corrections_20261206_tech.sql', 'drafts_20261206_tech.sql', '0200_drafts_20261206_tech.sql.bak'])
    assert.equal(quietMigration(bad, draft), false, bad);
});

test('maintenance: the notice shows unless nothing readers see changed', () => {
  const code = 'a'.repeat(64), other = 'b'.repeat(64);
  const drafts = {name: '0200_drafts_20261206_tech.sql', sql: "INSERT OR IGNORE INTO stories(title,status) VALUES ('A','pending');"};
  const change = {name: '0200_corrections_1_2.sql', sql: "UPDATE stories SET title='B' WHERE id=1;"};
  assert.equal(noticeNeeded({code, deployed: code, pending: []}), false, 'docs or tests only');
  assert.equal(noticeNeeded({code, deployed: code, pending: [drafts]}), false, 'a drafts run');
  assert.equal(noticeNeeded({code, deployed: code, pending: [drafts, change]}), true, 'a correction with the drafts');
  assert.equal(noticeNeeded({code, deployed: other, pending: [drafts]}), true, 'the site\'s files changed');
  assert.equal(noticeNeeded({code, deployed: null, pending: []}), true, 'first deploy with the check');
  assert.equal(noticeNeeded({code: null, deployed: null, pending: []}), true, 'no fingerprint');
  assert.equal(noticeNeeded({code: null, deployed: code, pending: []}), true, 'no fingerprint');
});

test('maintenance: the stored fingerprint', () => {
  const db = database();
  const code = 'c'.repeat(64);
  db.exec(storeCode(code));
  db.exec(storeCode(code));
  assert.equal(db.prepare('SELECT value FROM app_state WHERE key=?').get(CODE_KEY).value, code);
  db.exec(storeCode('d'.repeat(64)));
  assert.equal(db.prepare('SELECT value FROM app_state WHERE key=?').get(CODE_KEY).value, 'd'.repeat(64));
  for (const bad of ['', 'C'.repeat(64), 'c'.repeat(63), "'; DROP TABLE stories; --", null])
    assert.throws(() => storeCode(bad), /fingerprint/);
  // The query the deploy script runs answers with the stored value and every applied migration's name.
  const row = db.prepare(`SELECT (SELECT value FROM app_state WHERE key='${CODE_KEY}') AS code`).get();
  assert.equal(row.code, 'd'.repeat(64));
});
