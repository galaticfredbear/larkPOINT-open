// Run with: npm test
// Admin tools: a story's stats (storystats.js), the one-quote check (quotes.js) and the weekly email report (weekly.js),
// against an in-memory copy of the real database (every migration applied).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {storyStats, adminStoryStats} from '../storystats.js';
import {storyQuotes, quotesArea} from '../quotes.js';
import {reportWeek, weekDays, dayStart, weeklyDue, weeklyStatus, weekUptime, weeklyData, weeklyMessage, weeklyRun, WEEKLY_KEY, WEEKLY_TRIES} from '../weekly.js';
import {viewWrites} from '../views.js';

const ROOT = new URL('../', import.meta.url);
const DAY = 86400;
function database() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  // Only this test's own stories are public.
  db.exec('UPDATE stories SET removed=1');
  return db;
}
// The part of D1 these modules use.
function d1(db) {
  const plain = r => r ? {...r} : null;
  const stmt = (sql, args = []) => ({sql, args, bind: (...a) => stmt(sql, a),
    first: async () => plain(db.prepare(sql).get(...args)),
    all: async () => ({results: db.prepare(sql).all(...args).map(plain)}),
    run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  return {prepare: sql => stmt(sql), batch: async list => list.map(s => ({results: db.prepare(s.sql).all(...s.args).map(plain)}))};
}
const story = (db, id, {title = `Story ${id}`, summary = 'A plain summary.', unclear = 'Nothing yet.', status = 'published', date = '2026-12-01', expires = 4102444800} = {}) =>
  db.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,expires_at) VALUES(?,?,?,?,?,?,'[]',?,?)`)
    .run(id, 'Tech', title, date, summary, unclear, status, expires);
const users = (db, ...ids) => { for (const id of ids) db.prepare("INSERT INTO users(id,username,salt,verifier) VALUES(?,?,'00','00')").run(id, 'name-' + id); };

// ---- Stats on each story
test('stats: views today and over 7 days, reactions, comments and the score', async () => {
  const db = database(), DB = d1(db), t = Date.parse('2026-12-05T18:00:00Z') / 1000;   // Sat 10 AM Pacific
  story(db, 1009001); story(db, 1009002);
  users(db, 'u1', 'u2');
  const view = (day, id, times) => { for (let i = 0; i < times; i++) for (const s of viewWrites({prepare: sql => ({bind: (...a) => ({run: () => db.prepare(sql).run(...a)})})}, {day, story: id, n: 1})) s.run(); };
  view('2026-12-05', 1009001, 4); view('2026-12-01', 1009001, 3); view('2026-11-28', 1009001, 50);   // the 28th is 8 days back
  view('2026-12-05', 1009002, 1);
  const log = db.prepare('INSERT INTO reaction_log(user_id,story_id,reaction,created_at) VALUES(?,?,?,?)');
  log.run('u1', 1009001, 'liked', t - DAY); log.run('u1', 1009001, 'loved', t - 600);   // one reader, counted once
  log.run('u2', 1009001, 'hidden', t - 60);                                         // hiding isn't a reaction
  log.run('u2', 1009001, 'hated', t - 8 * DAY);                                     // too old
  db.prepare("INSERT INTO guest_reactions VALUES('g1','LARKHIDED-bot-AAAAAA',1009001,'liked',?)").run(t - 3600);
  const say = db.prepare('INSERT INTO comments(story_id,user_id,body,status,created_at) VALUES(?,?,?,?,?)');
  say.run(1009001, 'u1', 'Good read', 'shown', t - 100); say.run(1009001, 'u2', 'Held one', 'held', t - 100); say.run(1009001, 'u2', 'Old one', 'shown', t - 9 * DAY);
  assert.deepEqual(await storyStats(DB, 1009001, t), {today: 4, views: 7, reactions: 2, comments: 1, score: 7 + 2 * 3 + 5, days: 7});
  assert.deepEqual(await storyStats(DB, 1009002, t), {today: 1, views: 1, reactions: 0, comments: 0, score: 1, days: 7});
  assert.deepEqual(await storyStats(DB, 424242, t), {today: 0, views: 0, reactions: 0, comments: 0, score: 0, days: 7});
});

test('stats: only an unlocked admin gets them; guests and signed-in readers never do', async () => {
  const db = database(), DB = d1(db), t = Date.parse('2026-12-05T18:00:00Z') / 1000;
  story(db, 1009001);
  assert.deepEqual(await adminStoryStats(DB, null, 1009001, t), {}, 'guest');
  assert.deepEqual(await adminStoryStats(DB, {userId: 'u1', admin: false}, 1009001, t), {}, 'signed-in reader');
  assert.deepEqual(await adminStoryStats(DB, {userId: 'owner'}, 1009001, t), {}, 'the owner account before unlocking admin access');
  assert.deepEqual(Object.keys(await adminStoryStats(DB, {userId: 'owner', admin: true}, 1009001, t)), ['stats']);
  // /api/story adds them only through adminStoryStats, with the request's own session.
  const worker = readFileSync(new URL('worker.js', ROOT), 'utf8');
  const start = worker.indexOf('async function story(');
  const handler = worker.slice(start, worker.indexOf('\n}\n', start)).replace(/\/\/.*$/gm, '');   // without comments
  assert.match(handler, /adminStoryStats\(env\.DB,session,id,now\(\)\)/);
  assert.doesNotMatch(handler, /storyStats\(|stats:/);
});

// ---- The one-quote check
const MI6 = 'Britain\'s spending is "just 0.3%" of GDP, the minister said, warning of "a ballooning budget deficit."';
const NVIDIA = 'Nvidia said it "identified material weaknesses in its internal control" and needs a better "tone at the top." ' +
  'The review "did not result in a misstatement of NVIDIA\'s previously issued financial statements," it said. ' +
  'One director is "a former sales leader at Super Micro Computer." He "has not been charged or accused of wrongdoing by authorities."';
test('quotes: counts direct quotes, not apostrophes', () => {
  assert.equal(storyQuotes({title: 'MI6 chief speaks', summary: MI6, unclear: 'When the next figures come out.'}).length, 2);
  assert.equal(storyQuotes({title: 'Nvidia delays its report', summary: NVIDIA, unclear: ''}).length, 5);
  assert.equal(storyQuotes({title: "It's the team's best start since '98", summary: "The players' union didn't comment. Fans' tickets aren't refundable, and it's Utah's title.",
    unclear: "What's next isn't clear."}).length, 0);
  assert.equal(storyQuotes({title: 'A plain title', summary: '“Curly quotes count,” she said, and so does ‘a single-quoted phrase’ here.', unclear: ''}).length, 2);
  assert.equal(storyQuotes({title: 'One quote', summary: 'He called it "a fair deal."', unclear: 'Nothing yet.'}).length, 1);
});

test('quotes: Review lists public stories with more than one quote, most first, and changes nothing', async () => {
  const db = database(), DB = d1(db);
  story(db, 1009292, {title: 'MI6 chief says more than 600,000 Russian troops have been killed', summary: MI6});
  story(db, 1009296, {title: 'Nvidia delays its quarterly report', summary: NVIDIA});
  story(db, 1009301, {title: 'One quote is fine', summary: 'It was "a fair deal," he said.'});
  story(db, 1009400, {title: 'A draft', summary: NVIDIA, status: 'pending'});                // not public
  story(db, 1009401, {title: 'Waiting in Auto-removal', summary: NVIDIA, expires: 1000});     // not public
  const before = db.prepare('SELECT id,title,summary,unclear FROM stories ORDER BY id').all();
  const area = await quotesArea(DB);
  assert.equal(area.checked, 3);
  assert.deepEqual(area.stories.map(s => [s.id, s.quotes]), [[1009296, 5], [1009292, 2]]);
  assert.deepEqual(Object.keys(area.stories[0]).sort(), ['category', 'date', 'examples', 'id', 'quotes', 'title']);
  assert.equal(area.stories[0].examples.length, 3);
  assert.ok(area.stories[0].examples.every(q => q.length <= 80));
  assert.deepEqual(db.prepare('SELECT id,title,summary,unclear FROM stories ORDER BY id').all(), before, 'read-only');
});

// ---- Weekly email report
const at = iso => Date.parse(iso) / 1000;
test('weekly: due on Mondays from 8 AM Pacific, in both standard and daylight time', () => {
  assert.equal(reportWeek(at('2026-12-07T15:59:00Z')), null, 'Mon 7:59 AM PST');
  assert.equal(reportWeek(at('2026-12-07T16:00:00Z')), '2026-12-07', 'Mon 8:00 AM PST');
  assert.equal(reportWeek(at('2026-12-08T07:59:00Z')), '2026-12-07', 'Mon 11:59 PM PST');
  assert.equal(reportWeek(at('2026-12-08T08:00:00Z')), null, 'Tuesday');
  assert.equal(reportWeek(at('2026-12-06T18:00:00Z')), null, 'Sunday');
  // Daylight saving time started Sunday Mar 8, 2026 and ended Sunday Nov 1, 2026.
  assert.equal(reportWeek(at('2026-03-09T14:59:00Z')), null, 'Mon 7:59 AM PDT');
  assert.equal(reportWeek(at('2026-03-09T15:00:00Z')), '2026-03-09', 'Mon 8:00 AM PDT');
  assert.equal(reportWeek(at('2026-11-02T15:59:00Z')), null, 'Mon 7:59 AM PST, the day after it ended');
  assert.equal(reportWeek(at('2026-11-02T16:00:00Z')), '2026-11-02');
  assert.deepEqual(weekDays('2026-12-07'), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assert.deepEqual(weekDays('2027-01-04').slice(0, 2), ['2026-12-28', '2026-12-29'], 'across a year');
  // A week that ends on the 25-hour day still covers 7 calendar days, midnight to midnight.
  assert.deepEqual(weekDays('2026-11-02'), ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
  assert.equal(dayStart('2026-10-26'), at('2026-10-26T07:00:00Z'));
  assert.equal(dayStart('2026-11-01'), at('2026-11-01T07:00:00Z'));
  assert.equal(dayStart('2026-11-02'), at('2026-11-02T08:00:00Z'));
  assert.equal(dayStart('2026-03-08'), at('2026-03-08T08:00:00Z'));
  assert.equal(dayStart('2026-03-09'), at('2026-03-09T07:00:00Z'));
});

test('weekly: sent once a week, retried up to 3 times when sending fails', () => {
  const t = at('2026-12-07T16:20:00Z');
  assert.deepEqual(weeklyDue(t, null), {week: '2026-12-07', tries: 0});
  assert.deepEqual(weeklyDue(t, 'not json'), {week: '2026-12-07', tries: 0});
  assert.equal(weeklyDue(t, JSON.stringify({week: '2026-12-07', sent: true})), null);
  assert.deepEqual(weeklyDue(t, JSON.stringify({week: '2026-12-07', sent: false, tries: 2})), {week: '2026-12-07', tries: 2});
  assert.equal(weeklyDue(t, JSON.stringify({week: '2026-12-07', sent: false, tries: WEEKLY_TRIES})), null);
  assert.deepEqual(weeklyDue(t, JSON.stringify({week: '2026-11-30', sent: true})), {week: '2026-12-07', tries: 0}, 'a new week');
  assert.equal(weeklyDue(at('2026-12-08T16:20:00Z'), null), null, 'a missed Monday waits for the next one');
  assert.deepEqual(weeklyStatus(null), {sent: null});
  assert.deepEqual(weeklyStatus(JSON.stringify({week: '2026-12-07', sent: true, at: t})), {sent: t, week: '2026-12-07'});
  assert.equal(weeklyStatus(JSON.stringify({week: '2026-12-07', sent: false, tries: 1, why: 'Resend answered 500'})).problem, 'Resend answered 500');
});

test('weekly: uptime for the week from the uptime check\'s record', () => {
  const days = weekDays('2026-12-07'), from = dayStart(days[0]), to = dayStart('2026-12-07');
  const state = {days: {'2026-12-07': {n: 5, ok: 5}, '2026-12-06': {n: 288, ok: 286}, '2026-11-30': {n: 288, ok: 288}, '2026-11-29': {n: 288, ok: 0}},
    outages: [{from: (to + 3600) * 1000, to: 0, why: 'after the week'}, {from: (from + 2 * DAY) * 1000, to: (from + 2 * DAY + 600) * 1000, why: 'home page answered 503'},
      {from: (from - 3 * DAY) * 1000, to: (from - 2 * DAY) * 1000, why: 'before the week'}]};
  const u = weekUptime(state, days, from, to);
  assert.equal(u.checks, 576);
  assert.equal(u.up, 574);
  assert.equal(u.percent, 99.6);
  assert.deepEqual(u.outages.map(o => o.why), ['home page answered 503']);
  assert.equal(weekUptime(null, days, from, to), null);
  assert.equal(weekUptime({days: {}}, days, from, to), null);
});

function weekSeed() {
  const db = database(), DB = d1(db);
  users(db, 'u1', 'u2');
  story(db, 1009001, {title: 'Storm closes the pass'}); story(db, 1009002, {title: 'Chip rules change'}); story(db, 1009003, {title: 'Quiet story'});
  const days = weekDays('2026-12-07');
  const write = w => { for (const s of viewWrites({prepare: sql => ({bind: (...a) => ({run: () => db.prepare(sql).run(...a)})})}, w)) s.run(); };
  write({day: days[0], story: 1009001, n: 1}); write({day: days[0], story: 1009002, n: 2}); write({day: days[0], story: 1009001, n: 1});
  write({day: days[3], story: 1009002, n: 1, userId: 'u1'}); write({day: days[3], story: 1009001, n: 1, userId: 'u2'}); write({day: days[3], story: 1009001, n: 1});
  write({day: '2026-12-07', story: 1009003, n: 1});                  // this Monday: not last week
  write({day: '2026-11-29', story: 1009003, n: 1});                  // the week before
  const start = dayStart(days[0]);
  db.prepare('INSERT INTO reaction_log(user_id,story_id,reaction,created_at) VALUES(?,?,?,?)').run('u1', 1009002, 'loved', start + 3 * DAY);
  db.prepare("INSERT INTO comments(story_id,user_id,body,status,created_at) VALUES(1009002,'u2','Nice','shown',?)").run(start + 4 * DAY);
  return {db, DB};
}

test('weekly: the email has last week\'s readers, the most active stories with links, and uptime, and nothing about who', async () => {
  const {DB} = weekSeed();
  const uptime = {days: {'2026-12-01': {n: 288, ok: 288}}, outages: []};
  const env = {DB, SITE_HOST: 'larkpointnews.com', UPTIME: {get: async () => uptime}};
  const data = await weeklyData(env, '2026-12-07');
  assert.deepEqual(data.days.map(d => [d.readers, d.views]), [[2, 3], [0, 0], [0, 0], [3, 3], [0, 0], [0, 0], [0, 0]]);
  assert.equal(data.accounts, 2);
  assert.deepEqual(data.active.map(s => [s.id, s.score]), [[1009002, 2 + 3 + 5], [1009001, 4]]);
  const {subject, text} = weeklyMessage(data);
  assert.equal(subject, 'LarkPoint weekly report: Nov 30 – Dec 6');
  for (const part of ['Mon, Nov 30 to Sun, Dec 6', 'Mon, Nov 30', '2 readers', '3 story views', 'Week: 6 story views', 'busiest day was Thu, Dec 3 (3)',
    'Signed-in readers: 2 accounts opened stories.', '1. Chip rules change (Tech): score 10 (2 views, 1 reaction, 1 comment)',
    'https://larkpointnews.com/story/1009002', '100% of 288 checks passed. No outages.', 'https://larkpointnews.com/#readers'])
    assert.ok(text.includes(part), part);
  for (const secret of ['u1', 'u2', 'name-u1', 'name-u2', '@']) assert.ok(!text.includes(secret), secret);
  assert.ok(text.length < 4000);
  // No uptime record, no site address yet, and a week with nothing in it.
  const empty = weeklyMessage(await weeklyData({DB: d1(database())}, '2026-12-07'));
  assert.ok(empty.text.includes('No story had views, reactions or comments last week.'));
  assert.ok(empty.text.includes('No uptime record for last week.'));
  assert.ok(!empty.text.includes('http'));
});

test('weekly: the cron sends it once on Monday morning and retries a failed send 3 times', async () => {
  const {db, DB} = weekSeed();
  const sent = [];
  const ok = async (env, subject, text) => { sent.push({subject, text}); return {ok: true}; };
  const env = {DB, SITE_HOST: 'larkpointnews.com'};
  assert.deepEqual(await weeklyRun(env, {t: at('2026-12-07T15:40:00Z'), send: ok}), {skipped: 'not Monday morning'});
  assert.deepEqual(await weeklyRun(env, {t: at('2026-12-07T16:00:00Z'), send: ok}), {sent: true});
  assert.deepEqual(await weeklyRun(env, {t: at('2026-12-07T16:20:00Z'), send: ok}), {skipped: 'already sent'});
  assert.equal(sent.length, 1);
  assert.equal(JSON.parse(db.prepare('SELECT value FROM app_state WHERE key=?').get(WEEKLY_KEY).value).week, '2026-12-07');
  // The next Monday it fails three times, then waits for the week after.
  const fail = async () => ({ok: false, why: 'Resend answered 500'});
  for (let i = 0; i < 3; i++) assert.deepEqual(await weeklyRun(env, {t: at('2026-12-14T16:00:00Z') + i * 1200, send: fail}), {sent: false, why: 'Resend answered 500'});
  assert.deepEqual(await weeklyRun(env, {t: at('2026-12-14T17:00:00Z'), send: ok}), {skipped: 'already sent'});
  assert.equal(weeklyStatus(db.prepare('SELECT value FROM app_state WHERE key=?').get(WEEKLY_KEY).value).tries, 3);
});

test('weekly: two runs at once send one email', async () => {
  const {DB} = weekSeed();
  let calls = 0;
  const send = async () => { calls++; return {ok: true}; };
  const t = at('2026-12-07T16:00:00Z');
  const results = await Promise.all([weeklyRun({DB}, {t, send}), weeklyRun({DB}, {t, send})]);
  assert.equal(calls, 1);
  assert.deepEqual(results.map(r => r.sent ?? r.skipped).sort(), [true, 'another run has it'].sort());
});
