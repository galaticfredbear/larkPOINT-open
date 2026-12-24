// Run with: npm test
// IndexNow (indexnow.js): changed pages wait in one list and go out together with the 20-minute job, and a 429
// ("too many requests") pauses the pings for an hour instead of losing the pages. Against an in-memory copy of the
// real database (every migration applied) and a pretend IndexNow.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {indexNow, indexNowSend, indexNowAll, indexNowView, INDEXNOW, INDEXNOW_QUEUE, INDEXNOW_STATE, INDEXNOW_PAUSE} from '../indexnow.js';

const ROOT = new URL('../', import.meta.url);
const T = 1796837831;
function database() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec('UPDATE stories SET removed=1');   // only this test's own stories are public
  return db;
}
// The part of D1 indexnow.js uses.
function d1(db) {
  const plain = r => r ? {...r} : null;
  const stmt = (sql, args = []) => ({sql, args, bind: (...a) => stmt(sql, a),
    first: async () => plain(db.prepare(sql).get(...args)),
    all: async () => ({results: db.prepare(sql).all(...args).map(plain)}),
    run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  return {prepare: sql => stmt(sql), batch: async list => list.map(s => ({results: db.prepare(s.sql).all(...s.args).map(plain)}))};
}
const setup = () => {
  const raw = database();
  return {raw, env: {DB: d1(raw), SITE_HOST: 'larkpointnews.com', INDEXNOW_KEY: '00000000000000000000000000000000'}};
};
const queued = raw => JSON.parse(raw.prepare('SELECT value FROM app_state WHERE key=?').get(INDEXNOW_QUEUE)?.value ?? '[]').sort();
const state = raw => JSON.parse(raw.prepare('SELECT value FROM app_state WHERE key=?').get(INDEXNOW_STATE)?.value ?? 'null');
// A pretend IndexNow that answers `status` (and Retry-After, if given) and keeps every request.
function indexnow(status, retryAfter) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({url, body: JSON.parse(init.body)});
    if (fetcher.during) await fetcher.during();
    if (status === 0) throw new TypeError('fetch failed');
    return new Response(null, {status, headers: retryAfter ? {'Retry-After': retryAfter} : {}});
  };
  fetcher.calls = calls;
  return fetcher;
}
const story = (raw, id, extra = '') => raw.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,expires_at${extra ? ',removed' : ''})
  VALUES(?,'Tech','A story','2026-12-09','Summary.','Nothing.','[]','published',?${extra ? ',1' : ''})`).run(id, 4102444800);

test('indexnow: changed pages wait in one list, each once, and nothing is sent right away', async () => {
  const {raw, env} = setup();
  assert.deepEqual(await indexNow(env, ['/', '/story/387', '/story/388']), {queued: 3});
  assert.deepEqual(await indexNow(env, ['/', '/story/388', '/story/389']), {queued: 3});
  assert.deepEqual(queued(raw), ['/', '/story/387', '/story/388', '/story/389']);
  // Only addresses on this site: no other hosts, queries, fragments or spaces.
  assert.deepEqual(await indexNow(env, ['https://example.com/', 'story/1', '/?q=1', '/story/1#top', '/story 1', 42, null]), {queued: 0});
  assert.equal(queued(raw).length, 4);
  // Turned off (no SITE_HOST or INDEXNOW_KEY): nothing waits.
  const {raw: raw2, env: env2} = setup();
  assert.deepEqual(await indexNow({...env2, INDEXNOW_KEY: ''}, ['/story/1']), {queued: 0});
  assert.deepEqual(queued(raw2), []);
});

test('indexnow: the 20-minute run sends everything waiting in one request, and an accepted list leaves the queue', async () => {
  const {raw, env} = setup();
  await indexNow(env, ['/', ...Array.from({length: 15}, (_, i) => `/story/${387 + i}`)]);
  const ping = indexnow(200);
  assert.deepEqual(await indexNowSend(env, {t: T, fetcher: ping}), {ok: true, status: 200, n: 16});
  assert.equal(ping.calls.length, 1);
  const [{url, body}] = ping.calls;
  assert.equal(url, INDEXNOW);
  assert.equal(body.host, 'larkpointnews.com');
  assert.equal(body.key, '00000000000000000000000000000000');
  assert.equal(body.keyLocation, 'https://larkpointnews.com/indexnow-key.txt');
  assert.equal(body.urlList.length, 16);
  assert.ok(body.urlList.includes('https://larkpointnews.com/') && body.urlList.includes('https://larkpointnews.com/story/401'));
  assert.deepEqual(queued(raw), []);
  assert.deepEqual(state(raw), {at: T, n: 16, status: 200, reason: 'changes', okAt: T});
  // Nothing waiting: no request at all.
  assert.deepEqual(await indexNowSend(env, {t: T + 1200, fetcher: ping}), {ok: false, status: 0, n: 0, why: 'nothing waiting'});
  assert.equal(ping.calls.length, 1);
});

test('indexnow: "too many requests" pauses the pings for an hour, keeps the pages, and sends them after', async () => {
  const {raw, env} = setup();
  await indexNow(env, ['/', '/story/387']);
  const busy = indexnow(429);
  assert.deepEqual(await indexNowSend(env, {t: T, fetcher: busy}), {ok: false, status: 429, n: 2, until: T + INDEXNOW_PAUSE});
  assert.deepEqual(queued(raw), ['/', '/story/387'], 'nothing is lost');
  // More changes keep coming in; the runs during the pause send nothing.
  await indexNow(env, ['/story/388']);
  for (const t of [T + 1200, T + 2400, T + 3599]) {
    assert.deepEqual(await indexNowSend(env, {t, fetcher: busy}), {ok: false, status: 429, n: 0, until: T + INDEXNOW_PAUSE, why: 'paused'});
  }
  assert.equal(busy.calls.length, 1);
  // Site health says what's waiting and until when.
  assert.deepEqual(await indexNowView(env, T + 1200), {host: 'larkpointnews.com', indexnow: true, last: {at: T, n: 2, status: 429, reason: 'changes', until: T + 3600}, waiting: 3, pausedUntil: T + 3600});
  // After the hour, one request with all three.
  const ok = indexnow(202);
  assert.deepEqual(await indexNowSend(env, {t: T + 3600, fetcher: ok}), {ok: true, status: 202, n: 3});
  assert.deepEqual(ok.calls[0].body.urlList.sort(), ['https://larkpointnews.com/', 'https://larkpointnews.com/story/387', 'https://larkpointnews.com/story/388']);
  assert.deepEqual(queued(raw), []);
  assert.equal((await indexNowView(env, T + 3600)).pausedUntil, 0);
  // Site health keeps when IndexNow last accepted a list, through later refusals.
  await indexNow(env, ['/story/389']);
  await indexNowSend(env, {t: T + 4800, fetcher: indexnow(429)});
  assert.deepEqual(state(raw), {at: T + 4800, n: 1, status: 429, reason: 'changes', until: T + 4800 + INDEXNOW_PAUSE, okAt: T + 3600});
});

test('indexnow: a longer Retry-After is honored (up to a day); a shorter one still waits an hour', async () => {
  for (const [header, pause] of [['7200', 7200], ['30', 3600], ['999999', 86400], [new Date((T + 5400) * 1000).toUTCString(), 5400], ['soon', 3600]]) {
    const {env} = setup();
    await indexNow(env, ['/story/1']);
    assert.equal((await indexNowSend(env, {t: T, fetcher: indexnow(429, header)})).until, T + pause, header);
  }
  // An answer saved before pauses existed ({at, n, status: 429}) pauses for an hour from then.
  const {raw, env} = setup();
  raw.prepare('INSERT INTO app_state(key,value) VALUES(?,?)').run(INDEXNOW_STATE, JSON.stringify({at: T, n: 16, status: 429, reason: 'published'}));
  await indexNow(env, ['/story/1']);
  assert.equal((await indexNowSend(env, {t: T + 60, fetcher: indexnow(200)})).why, 'paused');
  assert.equal((await indexNowSend(env, {t: T + 3600, fetcher: indexnow(200)})).ok, true);
});

test('indexnow: unreachable or a 5xx keeps the pages for the next run; a refused list (400, 403, 422) leaves it', async () => {
  for (const [status, kept] of [[0, true], [500, true], [503, true], [400, false], [403, false], [422, false]]) {
    const {raw, env} = setup();
    await indexNow(env, ['/story/1']);
    const r = await indexNowSend(env, {t: T, fetcher: indexnow(status)});
    assert.equal(r.ok, false, String(status));
    assert.equal(r.status, status);
    assert.deepEqual(queued(raw), kept ? ['/story/1'] : [], String(status));
    assert.equal(state(raw).status, status);
    assert.equal(r.until, undefined, 'only a 429 pauses');
  }
});

test('indexnow: pages changed while a request is on its way wait for the next run', async () => {
  const {raw, env} = setup();
  await indexNow(env, ['/story/1', '/story/2']);
  const ping = indexnow(200);
  ping.during = () => indexNow(env, ['/story/2', '/story/3']);
  await indexNowSend(env, {t: T, fetcher: ping});
  // Story 2 was in the request (search engines read the page after the ping, so they see its newest version); story 3 waits.
  assert.deepEqual(queued(raw), ['/story/3']);
});

test('indexnow: "Send every story now" sends the home page, every public story and anything waiting, once an hour', async () => {
  const {raw, env} = setup();
  story(raw, 1009001); story(raw, 1009002); story(raw, 1009003, 'removed');
  await indexNow(env, ['/story/1009003']);   // a removed story waiting, so search engines see it's gone
  const ping = indexnow(200);
  assert.deepEqual(await indexNowAll(env, {t: T, fetcher: ping}), {ok: true, sent: 4});
  assert.deepEqual(ping.calls[0].body.urlList.sort(), ['/', '/story/1009001', '/story/1009002', '/story/1009003'].map(p => 'https://larkpointnews.com' + p));
  assert.deepEqual(queued(raw), []);
  assert.equal(state(raw).allAt, T);
  // Again within the hour: refused without a request, even after a 20-minute run sent other changes.
  await indexNow(env, ['/story/1009001']);
  await indexNowSend(env, {t: T + 1200, fetcher: ping});
  assert.equal(state(raw).allAt, T, 'the hour is still counted');
  const again = await indexNowAll(env, {t: T + 1800, fetcher: ping});
  assert.equal(again.ok, false);
  assert.equal(again.status, 429);
  assert.match(again.message, /less than an hour ago/);
  assert.equal(ping.calls.length, 2);
  // After the hour it works again.
  assert.equal((await indexNowAll(env, {t: T + 3600, fetcher: ping})).ok, true);
  // During a pause IndexNow asked for, the button says so and sends nothing.
  const {raw: raw2, env: env2} = setup();
  story(raw2, 1009001);
  const busy = indexnow(429);
  const r = await indexNowAll(env2, {t: T, fetcher: busy});
  assert.deepEqual([r.ok, r.status], [false, 429]);
  assert.match(r.message, /too many requests/);
  assert.equal(queued(raw2).length, 0, 'the button\'s own list isn\'t kept: it can be pressed again after the pause');
  const paused = await indexNowAll(env2, {t: T + 600, fetcher: busy});
  assert.match(paused.message, /pause after too many requests\. Try again in about 50 minutes/);
  assert.equal(busy.calls.length, 1);
  // Turned off: a clear answer, no request.
  assert.equal((await indexNowAll({...env2, SITE_HOST: ''}, {t: T, fetcher: busy})).status, 503);
  assert.deepEqual(await indexNowView({...env2, SITE_HOST: ''}), {host: '', indexnow: false, last: null, waiting: 0, pausedUntil: 0});
});

test('indexnow: the worker queues every change and the 20-minute job sends the list', () => {
  const worker = readFileSync(new URL('worker.js', ROOT), 'utf8'), bot = readFileSync(new URL('bot.js', ROOT), 'utf8');
  assert.match(worker, /import \{indexNow,indexNowAll,indexNowSend,indexNowView,indexNowKey\} from '\.\/indexnow\.js';/);
  assert.match(worker, /if\(event\.cron===NOTIFY_CRON\) \{[\s\S]*?ctx\.waitUntil\(indexNowSend\(env,\{t\}\)\.catch\(log\)\);[\s\S]*?\}\n    else /);
  assert.match(worker, /ctx\?\.waitUntil\(indexNow\(env,\['\/',\.\.\.ids\.map\(i=>`\/story\/\$\{i\}`\)\]\)\.catch\(\(\)=>\{\}\)\);/);
  assert.match(worker, /ctx\?\.waitUntil\(indexNow\(env,\[`\/story\/\$\{id\}`\]\)\.catch\(\(\)=>\{\}\)\);/);
  assert.match(bot, /deps\.indexNow\(env, \[`\/story\/\$\{fix\.story_id\}`\]\)/);
  // No request to IndexNow anywhere else.
  assert.doesNotMatch(worker, /api\.indexnow\.org/);
  assert.doesNotMatch(bot, /api\.indexnow\.org/);
});
