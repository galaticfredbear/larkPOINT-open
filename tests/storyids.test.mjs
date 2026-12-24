// A test that seeds its own stories into the migrated database (every migration applied, so the drafts' stories are
// in it too) has to use story ids far above the drafts, let SQLite pick the ids, or empty the table first. On Dec 15,
// 2026 the drafts reached id 800, and tests/clipscout.test.mjs, which used ids 801 to 810, failed with "UNIQUE
// constraint failed: stories.id". That blocked every drafts push until it was fixed. This check catches a low id when
// the test is written, instead of weeks later when the drafts reach it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';

const ROOT = new URL('../', import.meta.url);
export const FLOOR = 1_000_000;   // a test's own story ids start here; the drafts add a few hundred a day

// The story ids a test file puts into the migrated database by literal number: the rows of INSERT INTO stories(id, ...)
// VALUES (n, ...), objects {id: n} (also {id: n + i} and {id: BASE + n} with const BASE = ...), story(db, n) and story(n).
// Files that don't load every migration, or that empty the stories table first, can use any ids.
export function lowStoryIds(text) {
  if (!/INSERT INTO stories\b/.test(text)) return [];
  if (!/readdirSync\(\w+\)\.filter\(f => f\.endsWith\('\.sql'\)\)/.test(text)) return [];
  if (/DELETE FROM stories\b/.test(text)) return [];
  const consts = new Map([...text.matchAll(/\bconst (\w+) = (\d[\d_]*);/g)].map(m => [m[1], Number(m[2].replace(/_/g, ''))]));
  const value = expr => {
    const e = expr.replace(/\s+/g, '');
    let m;
    if ((m = /^(\d+)$/.exec(e))) return Number(m[1]);
    if ((m = /^(\d+)\+[A-Za-z_]\w*$/.exec(e))) return Number(m[1]);
    if ((m = /^([A-Za-z_]\w*)\+(\d+)(?:\+[A-Za-z_]\w*)?$/.exec(e)) && consts.has(m[1])) return consts.get(m[1]) + Number(m[2]);
    return null;
  };
  const ids = [];
  for (const m of text.matchAll(/INSERT INTO stories\s*\(\s*id\b[^)]*\)\s*VALUES([\s\S]*?)(?:`|"\)|;)/g))
    for (const row of m[1].matchAll(/\(\s*(\d+)\s*,/g)) ids.push(Number(row[1]));
  for (const m of text.matchAll(/\{\s*id:\s*([^,}]+)/g)) { const v = value(m[1]); if (v !== null) ids.push(v); }
  for (const m of text.matchAll(/\b\w*[Ss]tor(?:y|ies)\(\s*[\w.]+\s*,\s*(\d+)\s*[,)]/g)) ids.push(Number(m[1]));
  for (const m of text.matchAll(/\bstory\(\s*(\d+)\s*[,)]/g)) ids.push(Number(m[1]));
  return [...new Set(ids.filter(id => id < FLOOR))].sort((a, b) => a - b);
}

test('story ids: the check finds a low id in each way a test seeds stories, and passes the safe ways', () => {
  const migrated = "for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(x);\n";
  const insert = "db.prepare(`INSERT INTO stories(id,title) VALUES(?,?)`);\n";
  assert.deepEqual(lowStoryIds(migrated + insert + "addStory(DB, {id: 801, title: 'A'}); addStory(DB, {id: 802, title: 'B'});"), [801, 802]);
  assert.deepEqual(lowStoryIds(migrated + "db.exec(`INSERT INTO stories(id,title) VALUES\n  (9001,'A'),\n  (9002,'B');`);"), [9001, 9002]);
  assert.deepEqual(lowStoryIds(migrated + insert + 'story(901); story(902, {expires: 1000});'), [901, 902], 'a helper that only takes the number (tests/videos.test.mjs, Dec 22, 2026)');
  assert.deepEqual(lowStoryIds(migrated + insert + "[1, 2].map(i => ({id: 9000 + i}));"), [9000]);
  assert.deepEqual(lowStoryIds(migrated + insert + 'story(db, 9001); story(db, 9002);'), [9001, 9002]);
  assert.deepEqual(lowStoryIds(migrated + insert + "const S = 9000000;\naddStory(DB, {id: S + 801}); addStory(DB, {id: S + 900 + n});"), []);
  assert.deepEqual(lowStoryIds(migrated + insert + 'addStory(DB, {id: 1000801});'), []);
  assert.deepEqual(lowStoryIds(migrated + insert + "db.exec('DELETE FROM stories');\naddStory(DB, {id: 801});"), []);   // emptied first
  assert.deepEqual(lowStoryIds(insert + 'addStory(DB, {id: 801});'), []);                                              // its own schema
});

test('story ids: every test seeds its own stories above the drafts, and the drafts are far below that', () => {
  const dir = new URL('tests/', ROOT);
  const low = readdirSync(dir).filter(f => f.endsWith('.mjs') && f !== 'storyids.test.mjs')
    .map(f => [f, lowStoryIds(readFileSync(new URL(f, dir), 'utf8'))]).filter(([, ids]) => ids.length);
  assert.deepEqual(low, [], `These tests seed stories with ids under ${FLOOR} into the migrated database, where the drafts' ids `
    + 'will reach them: use ids of 1,000,000 or more (for example const S = 9000000 and S + n), let SQLite pick the ids, or empty the stories table first.');
  const mig = new URL('migrations/', ROOT), db = new DatabaseSync(':memory:');
  for (const f of readdirSync(mig).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, mig), 'utf8'));
  const {top} = db.prepare('SELECT max(id) AS top FROM stories').get();
  assert.ok(top < FLOOR / 10, `The drafts' story ids reached ${top}: raise FLOOR here and the tests' story ids above it.`);
});
