// Run with: npm test
// Real readers and story views (views.js): who counts, Pacific days, the writes against an in-memory copy of the real
// database (every migration applied), the 30-day cleanup and deleting an account.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {isBot, pacificDay, lastDays, keptFrom, viewWrites, viewCleanup, VIEWS_KEPT_DAYS, MOST_OPENED, SCORE} from '../views.js';

const ROOT = new URL('../', import.meta.url);
function database() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  return db;
}
// The small part of D1 that viewWrites and viewCleanup use.
const d1 = db => ({prepare: sql => ({bind: (...args) => ({run: () => db.prepare(sql).run(...args)})})});
const run = list => { for (const s of list) s.run(); };
const T = Date.parse('2026-12-05T18:00:00Z') / 1000;   // 10 AM Pacific

test('views: real browsers count', () => {
  for (const agent of [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0',
    'Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Linux; Android 10; CUBOT X30) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230901.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.0;FBBV/1;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBCR/;FBID/phone;FBLC/en_US;FBOP/5]',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 340.0.0.0 (iPhone14,5; iOS 17_5; en_US; en; scale=3.00; 1170x2532; 123)',
  ]) assert.equal(isBot(agent), false, agent);
});

test('views: bots, link previews, monitors and scripts don\'t', () => {
  for (const agent of [
    'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.69 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.1 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.1; +https://openai.com/gptbot)',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
    'Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)',
    'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
    'Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)',
    'Mozilla/5.0 (compatible; Pingdom.com_bot_version_1.4_(http://www.pingdom.com/))',
    'Mozilla/5.0+(compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 Chrome-Lighthouse',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'Twitterbot/1.0',
    'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
    'curl/8.5.0', 'python-requests/2.32.3', 'Wget/1.21.4', 'node-fetch/1.0',
    'larkpoint-deploy-check/1.0', 'LarkPoint-uptime/1.0', 'LarkPoint-X-poster/1.0',
    'Mozilla/5.0 (Windows NT 10.0) ' + 'x'.repeat(600),
    '', null, undefined,
  ]) assert.equal(isBot(agent), true, String(agent));
});

test('views: days are Pacific calendar days', () => {
  assert.equal(pacificDay(T), '2026-12-05');
  assert.equal(pacificDay(Date.parse('2026-12-06T07:59:00Z') / 1000), '2026-12-05', '11:59 PM Pacific');
  assert.equal(pacificDay(Date.parse('2026-12-06T08:00:00Z') / 1000), '2026-12-06', 'midnight Pacific');
  assert.deepEqual(lastDays(T, 3), ['2026-12-05', '2026-12-04', '2026-12-03']);
  assert.equal(lastDays(T, 7).length, 7);
  assert.equal(lastDays(Date.parse('2027-01-02T20:00:00Z') / 1000, 3).at(-1), '2026-12-31', 'across a year');
  // 23- and 25-hour days (daylight saving time starts and ends) are each counted once, with none skipped.
  assert.deepEqual(lastDays(Date.parse('2026-03-09T07:30:00Z') / 1000, 3), ['2026-03-09', '2026-03-08', '2026-03-07']);
  assert.deepEqual(lastDays(Date.parse('2026-11-02T07:30:00Z') / 1000, 3), ['2026-11-01', '2026-10-31', '2026-10-30']);
  assert.equal(keptFrom(T), '2026-11-06');
  assert.equal(lastDays(T, VIEWS_KEPT_DAYS).length, 30);
  assert.deepEqual(SCORE, {view: 1, reaction: 3, comment: 5});
});

test('views: guests add to the day\'s totals with no row of their own', () => {
  const db = database(), DB = d1(db), day = '2026-12-05';
  // One browser opens 4 stories, another opens 1, a third opens 2.
  for (const [story, n] of [[290, 1], [291, 2], [292, 3], [293, 4], [290, 1], [291, 1], [292, 2]]) run(viewWrites(DB, {day, story, n}));
  assert.deepEqual({...db.prepare('SELECT opened1,opened2,opened3 FROM guest_days WHERE day=?').get(day)}, {opened1: 3, opened2: 2, opened3: 1});
  const views = Object.fromEntries(db.prepare('SELECT story_id,views FROM story_views WHERE day=?').all(day).map(r => [r.story_id, r.views]));
  assert.deepEqual(views, {290: 2, 291: 2, 292: 2, 293: 1});
  assert.equal(db.prepare('SELECT count(*) AS n FROM account_views').get().n, 0);
  // Every table it writes holds only days, story numbers and counts.
  for (const table of ['story_views', 'guest_days'])
    assert.deepEqual(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name).filter(c => !/^(day|story_id|views|opened[123])$/.test(c)), []);
});

test('views: an account keeps one row a day with how many stories it opened', () => {
  const db = database(), DB = d1(db), day = '2026-12-05';
  db.prepare("INSERT INTO users(id,username,salt,verifier) VALUES('u1','reader1','00','00'),('u2','reader2','00','00')").run();
  run(viewWrites(DB, {day, story: 290, n: 1, userId: 'u1'}));
  run(viewWrites(DB, {day, story: 291, n: 3, userId: 'u1'}));
  run(viewWrites(DB, {day, story: 292, n: 2, userId: 'u1'}));   // a second browser that opened fewer
  run(viewWrites(DB, {day, story: 290, n: 10000, userId: 'u2'}));
  assert.equal(db.prepare("SELECT opened FROM account_views WHERE user_id='u1' AND day=?").get(day).opened, 3);
  assert.equal(db.prepare("SELECT opened FROM account_views WHERE user_id='u2' AND day=?").get(day).opened, MOST_OPENED);
  assert.equal(db.prepare('SELECT count(*) AS n FROM guest_days').get().n, 0, 'accounts aren\'t in the guests\' totals');
  assert.equal(db.prepare('SELECT sum(views) AS n FROM story_views').get().n, 4);
  assert.deepEqual(db.prepare('PRAGMA table_info(account_views)').all().map(c => c.name), ['user_id', 'day', 'opened'], 'never which stories');
  // Deleting the account deletes its rows; story views stay as plain totals.
  db.prepare("DELETE FROM users WHERE id='u1'").run();
  assert.equal(db.prepare("SELECT count(*) AS n FROM account_views WHERE user_id='u1'").get().n, 0);
  assert.equal(db.prepare('SELECT sum(views) AS n FROM story_views').get().n, 4);
});

test('views: kept 30 days', () => {
  const db = database(), DB = d1(db);
  db.prepare("INSERT INTO users(id,username,salt,verifier) VALUES('u1','reader1','00','00')").run();
  for (const day of ['2026-11-05', '2026-11-06', '2026-12-05']) {
    run(viewWrites(DB, {day, story: 1, n: 1}));
    run(viewWrites(DB, {day, story: 1, n: 1, userId: 'u1'}));
  }
  run(viewCleanup(DB, T));
  for (const table of ['story_views', 'guest_days', 'account_views'])
    assert.deepEqual(db.prepare(`SELECT day FROM ${table} ORDER BY day`).all().map(r => r.day), ['2026-11-06', '2026-12-05'], table);
});

test('views: the database refuses bad rows', () => {
  const db = database();
  assert.throws(() => db.prepare("INSERT INTO story_views(day,story_id,views) VALUES('Dec 5',1,1)").run());
  assert.throws(() => db.prepare("INSERT INTO guest_days(day,opened1) VALUES('2026-12-05',-1)").run());
  assert.throws(() => db.prepare("INSERT INTO account_views(user_id,day,opened) VALUES('nobody','2026-12-05',1)").run(), /FOREIGN KEY/);
});
