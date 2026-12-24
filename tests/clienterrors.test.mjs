// Run with: npm test
// Page error reports (public/errors.js in the browser, clienterrors.js on the server): what's taken out of a message,
// which reports are accepted, the daily counts against an in-memory copy of the real database (every migration
// applied), the limits, the 7-day summary for Site health and the 14-day cleanup.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {randomBytes, randomUUID} from 'node:crypto';
import {cleanErrorText, scriptPath, validScriptPath, networkNoise, ERROR_TEXT_MAX} from '../public/errors.js';
import {errorReport, errorWrite, clientError, errorSummary, errorCleanup, errorFixed, ERRORS_PER_DAY, ERROR_LIMIT} from '../clienterrors.js';

const ROOT = new URL('../', import.meta.url);
function database() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  return db;
}
// The part of D1 the code uses.
function d1(db) {
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    first: async () => { const row = db.prepare(sql).get(...args); return row ? {...row} : null; },
    all: async () => ({results: db.prepare(sql).all(...args).map(row => ({...row}))}),
    run: async () => ({meta: {changes: db.prepare(sql).run(...args).changes}}),
  });
  return {prepare: sql => statement(sql)};
}
const hex = n => randomBytes(n).toString('hex');
const CREDENTIAL = JSON.stringify({adminId: randomUUID(), ownerId: randomUUID(), ownerName: 'owner', key: hex(32), mainSalt: hex(16),
  adminSalt: hex(16), mainVerifier: hex(32), adminVerifier: hex(32)});
const BROWSER = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const request = (agent = BROWSER, ip = '203.0.113.9') => new Request('https://larkpointnews.com/api/client-error',
  {method: 'POST', headers: {'User-Agent': agent, 'CF-Connecting-IP': ip}});
const T = Date.parse('2026-12-05T18:00:00Z') / 1000;   // 10 AM Pacific
const NONE = () => new Response(null, {status: 204});

test('page errors: personal-looking parts are taken out of the message', () => {
  const text = cleanErrorText('Uncaught TypeError: failed for https://larkpointnews.com/api/feed?q=my+search at /api/story?id=12&x=1, ' +
    'mail jane.doe@example.com from 198.51.100.7, call +1 415-555-0123, token a3f9c2d4e5f60718293a4b5c6d7e8f90, id 1234567 and 42');
  assert.ok(!/larkpointnews\.com|my\+search|id=12|jane|example\.com|198\.51|415|555|a3f9|1234567/.test(text), text);
  assert.match(text, /^TypeError: failed for \(address\) at \/api\/story\?… mail \(email\) from \(number\), call \(number\), token \(id\), id \(number\) and 42$/);
  assert.equal(cleanErrorText('word '.repeat(200)).length, ERROR_TEXT_MAX);
  assert.equal(cleanErrorText('x'.repeat(1000)), '(id)', 'a long unbroken run of letters could be a token');
  assert.equal(cleanErrorText('a\u0000b\nc\td'), 'a b c d');
  assert.equal(cleanErrorText("Cannot read properties of undefined (reading 'title')"), "Cannot read properties of undefined (reading 'title')");
  assert.equal(cleanErrorText('chrome-extension://abcdefghijklmnop/content.js broke'), '(address) broke');
  assert.equal(cleanErrorText(null), '');
  assert.ok(networkNoise('TypeError: Failed to fetch') && networkNoise('Load failed') && networkNoise('AbortError: The user aborted a request.'));
  assert.ok(!networkNoise('TypeError: x is not a function'));
});

test('page errors: only the site\'s own scripts', () => {
  const origin = 'https://larkpointnews.com';
  assert.equal(scriptPath(`${origin}/app.js`, origin), '/app.js');
  assert.equal(scriptPath(`${origin}/app.js?v=3#x`, origin), '/app.js', 'no query or fragment');
  assert.equal(scriptPath('https://evil.example/app.js', origin), null);
  assert.equal(scriptPath('chrome-extension://abc/app.js', origin), null);
  assert.equal(scriptPath(`${origin}/`, origin), null, 'inline scripts report the page itself');
  assert.equal(scriptPath(`${origin}/style.css`, origin), null);
  assert.equal(scriptPath('', origin), null);
  for (const bad of ['/app.js?x=1', 'app.js', '/../app.js', '/a/../app.js', 'https://x/app.js', '/' + 'a'.repeat(120) + '.js', '/app js.js'])
    assert.equal(validScriptPath(bad), false, bad);
  assert.equal(validScriptPath('/cards/src/card.js'), true);
});

test('page errors: a report is checked and cleaned again on the server', () => {
  assert.deepEqual(errorReport({message: 'Uncaught TypeError: x is not a function', path: '/app.js', line: 120, column: 7}),
    {message: 'TypeError: x is not a function', path: '/app.js', line: 120, column: 7});
  assert.deepEqual(errorReport({message: 'Error at https://larkpointnews.com/?q=secret', path: '/app.js', line: 1}),
    {message: 'Error at (address)', path: '/app.js', line: 1, column: 0});
  for (const bad of [null, [], 'text', {message: '', path: '/app.js', line: 1}, {message: 'x', path: '/app.js?q=1', line: 1},
    {message: 'x', path: '/app.js', line: -1}, {message: 'x', path: '/app.js', line: 1.5}, {message: 'x', path: '/app.js'},
    {message: 'Failed to fetch', path: '/app.js', line: 3}, {message: 'x', path: '/app.js', line: 1, column: 'a'}])
    assert.equal(errorReport(bad), null, JSON.stringify(bad));
});

test('page errors: counted per day with nothing about who saw them', async () => {
  const db = database(), DB = d1(db), day = '2026-12-05';
  const report = {message: 'TypeError: x is not a function', path: '/app.js', line: 120, column: 7};
  for (let i = 0; i < 3; i++) await errorWrite(DB, {day, ...report}).run();
  await errorWrite(DB, {day, ...report, line: 121}).run();
  await errorWrite(DB, {day: '2026-12-04', ...report}).run();
  assert.deepEqual(db.prepare('SELECT day,line,count FROM client_errors ORDER BY day,line').all().map(r => ({...r})),
    [{day: '2026-12-04', line: 120, count: 1}, {day, line: 120, count: 3}, {day, line: 121, count: 1}]);
  assert.deepEqual(db.prepare('PRAGMA table_info(client_errors)').all().map(c => c.name), ['day', 'message', 'path', 'line', 'col', 'count']);
  // A day with ERRORS_PER_DAY different errors only counts the ones it has.
  for (let i = 0; i < ERRORS_PER_DAY; i++) await errorWrite(DB, {day: '2026-12-03', ...report, line: 1000 + i}).run();
  await errorWrite(DB, {day: '2026-12-03', ...report, line: 5}).run();
  await errorWrite(DB, {day: '2026-12-03', ...report, line: 1000}).run();
  assert.equal(db.prepare("SELECT count(*) AS n FROM client_errors WHERE day='2026-12-03'").get().n, ERRORS_PER_DAY);
  assert.equal(db.prepare("SELECT count FROM client_errors WHERE day='2026-12-03' AND line=1000").get().count, 2);
  assert.throws(() => db.prepare("INSERT INTO client_errors(day,message,path,line) VALUES('2026-12-05','x','/a.css',1)").run());
  assert.throws(() => db.prepare("INSERT INTO client_errors(day,message,path,line) VALUES('Dec 5','x','/a.js',1)").run());
});

test('page errors: the endpoint stores real browsers\' reports, within limits, and always answers 204', async () => {
  const db = database(), env = {DB: d1(db), ADMIN_CREDENTIAL: CREDENTIAL};
  const data = {message: 'TypeError: x is not a function', path: '/app.js', line: 9, column: 1};
  const count = () => db.prepare('SELECT coalesce(sum(count),0) AS n FROM client_errors').get().n;
  assert.equal((await clientError(request(), env, data, NONE, T)).status, 204);
  assert.equal(count(), 1);
  assert.equal(db.prepare('SELECT day FROM client_errors').get().day, '2026-12-05', 'a Pacific day');
  // Bots, scripts and bad reports: still 204, nothing stored.
  for (const agent of ['curl/8.5.0', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', ''])
    assert.equal((await clientError(request(agent), env, data, NONE, T)).status, 204);
  assert.equal((await clientError(request(), env, {...data, path: 'https://evil.example/x.js'}, NONE, T)).status, 204);
  assert.equal(count(), 1);
  // Without the owner credential (it scrambles network addresses for the limit), nothing is stored.
  assert.equal((await clientError(request(), {DB: env.DB}, data, NONE, T)).status, 204);
  assert.equal(count(), 1);
  // One network: ERROR_LIMIT in 10 minutes, then dropped. Another network still gets through.
  for (let i = 1; i < ERROR_LIMIT + 5; i++) await clientError(request(), env, data, NONE, T);
  assert.equal(count(), ERROR_LIMIT);
  await clientError(request(BROWSER, '198.51.100.1'), env, data, NONE, T);
  assert.equal(count(), ERROR_LIMIT + 1);
  // The limit is kept under a scrambled key, never the address itself.
  assert.ok(!db.prepare('SELECT id FROM auth_limits').all().some(r => /203\.0\.113|198\.51/.test(r.id)));
});

test('page errors: Site health shows the last 7 days, and 14 are kept', async () => {
  const db = database(), DB = d1(db);
  const write = (day, line, times = 1) => { for (let i = 0; i < times; i++) db.prepare(
    "INSERT INTO client_errors(day,message,path,line) VALUES(?,?,'/app.js',?) ON CONFLICT DO UPDATE SET count=count+1").run(day, 'E' + line, line); };
  write('2026-12-05', 1, 2); write('2026-12-04', 1, 3); write('2026-12-05', 2, 1); write('2026-11-28', 3, 9); write('2026-11-29', 4, 1);
  const shown = await errorSummary(DB, T);
  assert.deepEqual(shown.map(e => [e.message, e.count, e.days, e.last]), [['E1', 5, 2, '2026-12-05'], ['E2', 1, 1, '2026-12-05'], ['E4', 1, 1, '2026-11-29']],
    'Nov 29 is the 7th day back; Nov 28 is older');
  write('2026-11-21', 5); write('2026-11-22', 6);
  await errorCleanup(DB, T).run();
  assert.deepEqual(db.prepare('SELECT DISTINCT day FROM client_errors ORDER BY day').all().map(r => r.day),
    ['2026-11-22', '2026-11-28', '2026-11-29', '2026-12-04', '2026-12-05']);
});

test('page errors: "Fixed" clears one error (every day of it), only for an unlocked admin, and it comes back if it happens again', async () => {
  const db = database(), DB = d1(db);
  // The two reports that stayed in Site health after the TEXT_SIZES.at fix went live.
  const insert = db.prepare('INSERT INTO client_errors(day,message,path,line,col,count) VALUES(?,?,?,?,?,?)');
  insert.run('2026-12-06', 'TypeError: TEXT_SIZES.at is not a function', '/app.js', 3399, 72, 1);
  insert.run('2026-12-07', 'TypeError: TEXT_SIZES.at is not a function', '/app.js', 3492, 72, 1);
  insert.run('2026-12-07', 'TypeError: other is not a function', '/app.js', 10, 1, 4);
  // Sessions: one with admin access unlocked, one without.
  db.exec(`INSERT INTO users(id,username,salt,verifier) VALUES('u-owner','owner','00','00'),('u-reader','reader','00','00');
    INSERT INTO sessions(id,user_id,expires,admin_until) VALUES('s-admin','u-owner',unixepoch()+3600,unixepoch()+600),('s-reader','u-reader',unixepoch()+3600,0);`);
  const CHECK = ' AND EXISTS (SELECT 1 FROM sessions WHERE id=? AND user_id=? AND admin_until>unixepoch() AND expires>unixepoch())';
  const fixed = (data, ...admin) => errorFixed(DB, data, CHECK, ...admin);
  const left = () => db.prepare('SELECT day,line FROM client_errors ORDER BY day,line').all().map(r => `${r.day}:${r.line}`);
  const one = {message: 'TypeError: TEXT_SIZES.at is not a function', path: '/app.js', line: 3492};
  // Not a listed error: nothing to run.
  for (const bad of [{...one, message: ''}, {...one, message: 'x'.repeat(301)}, {...one, path: 'https://evil.example/app.js'}, {...one, line: -1}, {...one, line: '3492'}, null])
    assert.equal(fixed(bad, 's-admin', 'u-owner'), null);
  // Without admin access: nothing changes.
  assert.equal((await fixed(one, 's-reader', 'u-reader').run()).meta.changes, 0);
  assert.equal((await fixed(one, 's-admin', 'u-reader').run()).meta.changes, 0, 'a session id with someone else\'s account');
  assert.equal(left().length, 3);
  // The admin clears line 3492; line 3399 is its own entry (another line of an older app.js), and the other error stays.
  assert.equal((await fixed(one, 's-admin', 'u-owner').run()).meta.changes, 1);
  assert.equal((await fixed({...one, line: 3399}, 's-admin', 'u-owner').run()).meta.changes, 1);
  assert.deepEqual(left(), ['2026-12-07:10']);
  // If it happens again, it's counted again.
  await errorWrite(DB, {day: '2026-12-09', message: one.message, path: one.path, line: one.line, column: 72}).run();
  assert.deepEqual((await errorSummary(DB, Date.parse('2026-12-09T18:00:00Z') / 1000)).map(e => [e.message, e.count]),
    [['TypeError: other is not a function', 4], [one.message, 1]]);
  // The worker answers the Site health button with it, behind Review's admin check.
  const worker = readFileSync(new URL('worker.js', ROOT), 'utf8'), app = readFileSync(new URL('public/app.js', ROOT), 'utf8');
  assert.match(worker, /if\(data\?\.action==='errorfixed'\) \{\n    const stmt=errorFixed\(env\.DB,data,ADMIN_CHECK,session\.id,session\.userId\);/);
  assert.ok(worker.indexOf("if(data?.action==='errorfixed')") > worker.indexOf("if(!session.admin) return error('Unlock admin access first.',403);"));
  assert.match(app, /api\('review',\{action:'errorfixed',message:e\.message,path:e\.path,line:e\.line\}\)/);
});
