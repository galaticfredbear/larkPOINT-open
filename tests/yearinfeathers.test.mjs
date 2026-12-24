// Year in Feathers (yearinfeathers.js): what the year page counts, when it appears, and the copy the 20-minute job keeps.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {YEAR_KEY, YEAR_START, YEAR_END, LAUNCH_AT, SOURCE_COUNT, READ_SHOWN, countYear, savedYear, yearRun, yearPage} from '../yearinfeathers.js';
import {YEAR, YEAR_PATH, YEAR_REVEAL, YEAR_TEXT} from '../public/pages.js';
import {pacificDay} from '../views.js';

const ROOT = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, ROOT), 'utf8');
function database({keepLaunch = false} = {}) {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  if (!keepLaunch) db.exec('DELETE FROM stories');   // only this test's own stories
  return db;
}
function d1(db) {
  const plain = r => r ? {...r} : null;
  const stmt = (sql, args = []) => ({sql, args, bind: (...a) => stmt(sql, a),
    first: async () => plain(db.prepare(sql).get(...args)),
    all: async () => ({results: db.prepare(sql).all(...args).map(plain)}),
    run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  return {prepare: sql => stmt(sql), batch: async list => list.map(s => ({results: db.prepare(s.sql).all(...s.args).map(plain)}))};
}
// Unix seconds for a Pacific wall-clock time in December 2026 (PST, UTC-8).
const pst = (day, hour = 12, minute = 0) => Date.UTC(2026, 11, day, hour + 8, minute) / 1000;
const NOW = pst(31, 9);   // Dec 31, 9 AM: after the page appears, before the year ends
// "Still on the site" (PUBLIC) uses the database's own clock, so stories stay up or expire by the real time.
const REAL = Math.floor(Date.now() / 1000);
const src = (...names) => JSON.stringify(names.map(name => ({name, url: 'https://example.com/' + encodeURIComponent(name)})));
let nextId = 1;
function story(db, {category = 'Tech', status = 'published', reviewed = pst(10), created = 0, sources = src('AP'), correction = '',
  removed = 0, expires = REAL + 30 * 86400, title} = {}) {
  const id = nextId++;
  db.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,reviewed_at,created_at,correction,corrected_at,removed,expires_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, category, title || `Story ${id}`, '2026-12-10', 'Summary.', 'Unclear.', sources, status,
    reviewed, created, correction, correction ? reviewed + 3600 : 0, removed, expires);
  return id;
}
const views = (db, day, id, n) => db.prepare('INSERT INTO story_views(day,story_id,views) VALUES(?,?,?)').run(day, id, n);

test('year: the year is Pacific time, and the launch stories count from the day the site went up', () => {
  assert.equal(pacificDay(YEAR_START), `${YEAR}-01-01`);
  assert.equal(pacificDay(YEAR_START - 1), `${YEAR - 1}-12-31`);
  assert.equal(pacificDay(YEAR_END - 1), `${YEAR}-12-31`);
  assert.equal(pacificDay(YEAR_END), `${YEAR + 1}-01-01`);
  assert.ok(read('migrations/0060_auto_removal_settings_feedback.sql').includes(`ELSE ${LAUNCH_AT} END`));
  assert.equal(pacificDay(LAUNCH_AT), '2026-11-24');
  // Sources are counted the same way as on story cards.
  assert.ok(read('worker.js').includes(`const SOURCE_COUNT = "${SOURCE_COUNT}";`));
  // The page appears at 6 AM Pacific on Dec 31, and its address names the year.
  assert.equal(new Date(YEAR_REVEAL * 1000).toLocaleString('en-US', {timeZone: 'America/Los_Angeles'}), '12/31/2026, 6:00:00 AM');
  assert.equal(YEAR_PATH, '/year/2026');
});

test('year: the 30 launch stories are the first day', async () => {
  const year = await countYear(d1(database({keepLaunch: true})), NOW);
  assert.equal(year.stories, 30);
  assert.deepEqual(year.busiest, {day: '2026-11-24', stories: 30});
  assert.ok(year.sources >= 30 && year.outlets > 5 && year.outlets <= year.sources);
});

test('year: totals count every story published that year, and nothing about readers', async () => {
  const db = database();
  // Three on Dec 9 (Pacific), one of them at 11:30 PM, which is already Dec 10 in UTC.
  story(db, {reviewed: pst(9, 8), sources: src('AP', 'Reuters')});
  story(db, {reviewed: pst(9, 13), sources: src('ap ', 'NPR'), correction: 'The date was wrong.'});
  story(db, {reviewed: pst(9, 23, 30), category: 'CA Legislature', sources: JSON.stringify([{url: 'https://example.com/a'}, 'loose text', {name: 42}])});
  story(db, {reviewed: pst(12), category: 'CA Legislature', sources: src('CalMatters')});
  story(db, {reviewed: 0, created: pst(15), sources: src('Reuters')});            // a manual story with only a creation time
  story(db, {reviewed: 0, created: 0, sources: src('White House')});              // a launch story: Nov 24
  story(db, {reviewed: pst(20), removed: 1, sources: src('BBC')});                // taken down later: it was still published
  story(db, {reviewed: pst(2), expires: pst(2) + 30 * 86400 - 86400 * 3});        // expired: still counted
  story(db, {reviewed: YEAR_END - 1});                                              // the last second of the year
  story(db, {reviewed: YEAR_END});                                                  // next year
  story(db, {reviewed: YEAR_START - 1});                                            // last year
  story(db, {status: 'pending', reviewed: 0, created: pst(11)});                    // drafts never count
  story(db, {status: 'rejected', reviewed: pst(11)});
  const year = await countYear(d1(db), NOW);
  assert.equal(year.stories, 9);
  assert.equal(year.sources, 2 + 2 + 3 + 1 + 1 + 1 + 1 + 1 + 1);
  assert.equal(year.outlets, 6);                 // AP, Reuters, NPR, CalMatters, White House, BBC ("ap " is AP)
  assert.equal(year.corrections, 1);
  assert.equal(year.languages, 4);
  assert.deepEqual(year.desks, {us: 7, ca: 2});
  assert.deepEqual(year.busiest, {day: '2026-12-09', stories: 3});
  assert.deepEqual(year.top, {name: 'Tech', slug: 'tech', area: 'us', stories: 7});
  assert.equal(year.final, false);
  assert.equal((await countYear(d1(db), YEAR_END)).final, true);
  assert.deepEqual(Object.keys(year).sort(), ['at', 'busiest', 'corrections', 'desks', 'final', 'languages', 'outlets', 'read', 'readFrom',
    'sources', 'stories', 'top', 'year'].sort());
});

test('year: the most-read list is an order of stories, never a number of views', async () => {
  const db = database();
  const a = story(db), b = story(db), c = story(db), low = story(db), gone = story(db, {removed: 1}), draft = story(db, {status: 'pending', reviewed: 0});
  views(db, '2026-12-05', a, 4); views(db, '2026-12-06', a, 4);   // 8
  views(db, '2026-12-05', b, 9);                                   // 9
  views(db, '2026-12-07', c, 8);                                   // 8: ties go to the newer story
  views(db, '2026-12-07', low, 2);                                 // under Most read's minimum
  views(db, '2026-12-07', gone, 50);                               // taken down
  views(db, '2026-12-07', draft, 50);
  views(db, '2025-12-31', low, 40);                                // last year's views don't count
  const year = await countYear(d1(db), NOW);
  assert.deepEqual(year.read, [b, c, a]);
  assert.equal(year.readFrom, '2026-12-05');   // the first day of the year with views
  assert.ok(!/views|"n"/.test(JSON.stringify(year)), 'no view counts in the numbers');
});

test('year: hidden until it appears, except from an unlocked admin', async () => {
  const db = d1(database());
  assert.equal(await yearPage(db, YEAR_REVEAL - 1), null);
  assert.equal(await yearPage(db, YEAR_REVEAL - 1, {admin: false}), null);
  const preview = await yearPage(db, YEAR_REVEAL - 1, {admin: true});
  assert.equal(preview.shown, false);
  const page = await yearPage(db, YEAR_REVEAL);
  assert.equal(page.shown, true);
  assert.equal(page.hatched, '2026-11-24');
  assert.equal(page.next, YEAR + 1);
  assert.deepEqual(page.read, []);
  assert.equal(page.counted, false);
});

test('year: the page lists only most-read stories still on the site, with their tag pages', async () => {
  const raw = database(), db = d1(raw);
  const ids = [];
  for (let i = 0; i < 14; i++) ids.push(story(raw, {category: i % 2 ? 'CA Legislature' : 'Tech'}));
  ids.forEach((id, i) => views(raw, '2026-12-20', id, 100 - i));
  // The second most read has left the site since (30 days are up), and the fourth was taken down after counting.
  raw.prepare('UPDATE stories SET expires_at=? WHERE id=?').run(REAL - 60, ids[1]);
  const saved = await countYear(db, NOW);
  raw.prepare('UPDATE stories SET removed=1 WHERE id=?').run(ids[3]);
  raw.prepare('INSERT INTO app_state(key,value) VALUES(?,?)').run(YEAR_KEY, JSON.stringify(saved));
  const page = await yearPage(db, NOW);
  assert.equal(page.counted, true);
  assert.equal(page.read.length, READ_SHOWN);
  assert.deepEqual(page.read.map(s => s.id), ids.filter((_, i) => i !== 1 && i !== 3).slice(0, READ_SHOWN));
  assert.deepEqual(page.read[0], {id: ids[0], title: 'Story ' + ids[0], category: 'Tech', path: '/tag/tech'});
  assert.equal(page.read.find(s => s.category === 'CA Legislature').path, '/california/legislature');
  // 7 stories each: a tie goes to the tag that comes first from A to Z.
  assert.deepEqual(page.top, {name: 'CA Legislature', slug: 'calegislature', area: 'ca', stories: 7, path: '/california/legislature'});
  // Everything left out has left the site: when none is left, the page says so instead of listing nothing.
  raw.exec('UPDATE stories SET removed=1');
  const later = await yearPage(db, NOW);
  assert.deepEqual(later.read, []);
  assert.equal(later.counted, true);
});

test('year: the 20-minute job counts once an hour, then keeps a final copy for good', async () => {
  const raw = database(), env = {DB: d1(raw)};
  story(raw, {reviewed: pst(9)});
  const kept = () => JSON.parse(raw.prepare('SELECT value FROM app_state WHERE key=?').get(YEAR_KEY)?.value ?? 'null');
  // Nothing before an hour ahead of the page appearing.
  assert.deepEqual(await yearRun(env, {t: YEAR_REVEAL - 3601}), {counted: false});
  assert.equal(kept(), null);
  assert.deepEqual(await yearRun(env, {t: YEAR_REVEAL - 3600}), {counted: true, final: false});
  assert.equal(kept().stories, 1);
  story(raw, {reviewed: pst(31, 7)});
  // Twenty and forty minutes later: the hour's copy stands. An hour later: counted again.
  assert.deepEqual(await yearRun(env, {t: YEAR_REVEAL - 2400}), {counted: false});
  assert.deepEqual(await yearRun(env, {t: YEAR_REVEAL - 1200}), {counted: false});
  assert.equal(kept().stories, 1);
  assert.deepEqual(await yearRun(env, {t: YEAR_REVEAL}), {counted: true, final: false});
  assert.equal(kept().stories, 2);
  // The page shows the kept copy, not a fresh count.
  story(raw, {reviewed: pst(31, 10)});
  assert.equal((await yearPage(env.DB, YEAR_REVEAL + 60)).stories, 2);
  // Midnight Pacific: the final count, right away.
  assert.deepEqual(await yearRun(env, {t: YEAR_END}), {counted: true, final: true});
  assert.equal(kept().stories, 3);
  assert.equal(kept().final, true);
  assert.deepEqual(await yearRun(env, {t: YEAR_END + 3 * 3600}), {counted: false});
  // Even a stray count can't replace the final copy.
  const stray = await countYear(env.DB, YEAR_END - 60);
  await env.DB.prepare(`INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value
    WHERE CASE WHEN json_valid(app_state.value) THEN coalesce(json_extract(app_state.value,'$.final'),0)=0 ELSE 1 END`).bind(YEAR_KEY, JSON.stringify(stray)).run();
  assert.equal(kept().final, true);
  assert.ok(read('yearinfeathers.js').includes("WHERE CASE WHEN json_valid(app_state.value) THEN coalesce(json_extract(app_state.value,'$.final'),0)=0 ELSE 1 END"));
  assert.equal((await savedYear(env.DB)).final, true);
  // Two days after the year ends, the job stops looking.
  raw.exec(`DELETE FROM app_state WHERE key='${YEAR_KEY}'`);
  assert.deepEqual(await yearRun(env, {t: YEAR_END + 2 * 86400}), {counted: false});
  assert.equal(kept(), null);
});

test('year: the page words keep their slots', () => {
  for (const [key, slots] of Object.entries({title: ['year'], deck: ['date'], final: ['year'], preview: ['when'], busiestCount: ['n'],
    topTagCount: ['n'], readNote: ['date'], thanksLine: ['next']})) {
    assert.deepEqual([...YEAR_TEXT[key].matchAll(/\{(\w+)\}/g)].map(m => m[1]), slots, key);
  }
  assert.ok(YEAR_TEXT.aboutItems[0].includes('{year}'));
});
