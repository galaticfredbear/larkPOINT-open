// The uptime check (uptime/): one check of the site, the up/down decision, the alert emails and Review's summary.
import test from 'node:test';
import assert from 'node:assert/strict';
import {checkSite, checkPicture, nextPicture, nextState, email, summary, dayKey, duration, DOWN_AFTER, MAX_EMAILS_PER_DAY, STATE, AGENT, PICTURE_EVERY_MS} from '../uptime/src/check.js';
import {run, deliver} from '../uptime/src/index.js';
import {sendOwnerEmail, ownerMailReady} from '../mail.js';

const MIN = 60_000;
const NOW = Date.UTC(2026, 11, 4, 18, 0, 0); // Dec 4, 10:00 AM Pacific
const HOME = '<!doctype html><html><head><title>LarkPoint</title></head><body></body></html>';
const CATS = JSON.stringify({categories: [{name: 'Tech'}]});

// A stand-in site: each path answers from a list of responses (the last one repeats).
function site(answers) {
  const calls = [];
  const fetcher = async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({path, agent: init?.headers?.['User-Agent'], method: init?.method || 'GET', redirect: init?.redirect || 'follow'});
    const list = answers[path];
    const a = list.length > 1 ? list.shift() : list[0];
    if (a === 'throw') throw new TypeError('network down');
    return new Response(a.body ?? null, {status: a.status || 200, headers: a.headers});
  };
  return {fetcher, calls};
}
const good = {'/': [{body: HOME}], '/api/categories': [{body: CATS}]};
const noWait = async () => {};
function fakeKV() {
  const m = new Map();
  return {m, async get(k, type) { const v = m.get(k); return v === undefined ? null : type === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { m.set(k, String(v)); }};
}

test('checkSite passes when the page and the story list both answer', async () => {
  const {fetcher, calls} = site(structuredClone(good));
  const r = await checkSite('https://example.com/some/page', {fetcher, wait: noWait});
  assert.equal(r.ok, true);
  assert.equal(r.why, '');
  assert.deepEqual(calls.map(c => c.path).sort(), ['/', '/api/categories']);
  assert.ok(calls.every(c => c.agent === AGENT));
});

test('checkSite retries a failure once and only fails if the retry fails too', async () => {
  let waited = 0;
  const wait = async () => { waited++; };
  const flaky = site({'/': [{body: 'oops', status: 502}, {body: HOME}], '/api/categories': [{body: CATS}]});
  assert.equal((await checkSite('https://example.com', {fetcher: flaky.fetcher, wait})).ok, true);
  assert.equal(waited, 1);
  assert.equal(flaky.calls.filter(c => c.path === '/api/categories').length, 1, 'a passing part is not asked again');

  const broken = site({'/': [{body: HOME}], '/api/categories': [{body: 'not json'}]});
  const r = await checkSite('https://example.com', {fetcher: broken.fetcher, wait});
  assert.equal(r.ok, false);
  assert.match(r.why, /story database answered with the wrong content/);

  const down = site({'/': ['throw'], '/api/categories': [{body: CATS}]});
  assert.match((await checkSite('https://example.com', {fetcher: down.fetcher, wait})).why, /home page couldn't be reached/);

  const wrong = site({'/': [{body: '<title>Parked domain</title>'}], '/api/categories': [{body: CATS}]});
  assert.match((await checkSite('https://example.com', {fetcher: wrong.fetcher, wait})).why, /home page answered with the wrong content/);

  const error = site({'/': [{body: HOME}], '/api/categories': [{body: '{}', status: 500}]});
  assert.match((await checkSite('https://example.com', {fetcher: error.fetcher, wait})).why, /error 500/);
});

test('nextState says hello first, goes down after 2 failures in a row and back up after 1 pass', () => {
  const pass = {ok: true, ms: 120}, fail = {ok: false, ms: 10_000, why: 'The home page took more than 10 seconds'};
  let {state, change} = nextState(null, pass, NOW);
  assert.equal(change, null);
  assert.equal(state.status, 'up');
  assert.equal(state.owed, 'hello');
  state.owed = null;

  ({state, change} = nextState(state, fail, NOW + 5 * MIN));
  assert.equal(change, null, 'one failure is not an outage');
  assert.equal(state.status, 'up');
  ({state, change} = nextState(state, pass, NOW + 10 * MIN));
  assert.equal(state.fails, 0, 'a pass clears the count');

  ({state} = nextState(state, fail, NOW + 15 * MIN));
  for (let i = 1; i < DOWN_AFTER; i++) ({state, change} = nextState(state, fail, NOW + (15 + 5 * i) * MIN));
  assert.equal(change, 'down');
  assert.equal(state.status, 'down');
  assert.equal(state.since, NOW + 15 * MIN, 'down since the first failed check');
  assert.deepEqual(state.outages[0], {from: NOW + 15 * MIN, to: 0, why: fail.why});
  assert.equal(state.owed, 'down');

  ({state, change} = nextState(state, fail, NOW + 25 * MIN));
  assert.equal(change, null, 'still down is not a new change');

  ({state, change} = nextState(state, pass, NOW + 30 * MIN));
  assert.equal(change, 'up');
  assert.equal(state.outages[0].to, NOW + 30 * MIN);
  assert.equal(state.owed, 'up', 'an unsent "down" is replaced by the "up", which says when it was down');

  const today = state.days[dayKey(NOW)];
  assert.equal(today.n, 7);
  assert.equal(today.ok, 3);
  assert.equal(today.max, 120);
});

test('nextState keeps 8 days and 20 outages', () => {
  let state = null;
  for (let i = 0; i < 30; i++) {
    const t = NOW + i * 86_400_000;
    ({state} = nextState(state, {ok: false, ms: 1, why: 'x'}, t));
    ({state} = nextState(state, {ok: false, ms: 1, why: 'x'}, t + MIN));
    ({state} = nextState(state, {ok: true, ms: 1}, t + 2 * MIN));
  }
  assert.equal(Object.keys(state.days).length, 8);
  assert.equal(state.outages.length, 20);
  assert.ok(state.outages[0].from > state.outages[1].from, 'newest first');
});

test('the emails say what happened and when, in Pacific time', () => {
  const s = {outages: [{from: NOW, to: NOW + 75 * MIN, why: 'The home page answered with error 522'}]};
  const down = email('down', s), up = email('up', s), hello = email('hello', s);
  assert.equal(down.subject, 'LarkPoint is down');
  assert.match(down.text, /since Dec 4, 10:00 AM Pacific.*error 522/s);
  assert.equal(up.subject, 'LarkPoint is back up');
  assert.match(up.text, /about 75 minutes/);
  assert.match(hello.text, /every 5 minutes/);
  assert.equal(duration(30_000), '1 minute');
  assert.equal(duration(3 * 3_600_000), '3 hours');
  assert.equal(duration(3 * 86_400_000), '3 days');
});

test('run sends each email once, retries a failed send, and stops at the daily cap', async () => {
  const kv = fakeKV(), sent = [];
  let working = false;
  const deliverStub = async (env, mail) => { if (!working) return {ok: false, why: 'Resend answered 500'}; sent.push(mail.subject); return {ok: true}; };
  const up = site(structuredClone(good)), down = site({'/': [{body: '', status: 522}], '/api/categories': [{body: CATS}]});
  const env = {UPTIME: kv, SITE_URL: 'https://example.com'};
  const go = (t, s) => run(env, t, {fetcher: s.fetcher, wait: noWait, deliver: deliverStub});

  await go(NOW, up);
  let state = JSON.parse(kv.m.get(STATE));
  assert.equal(state.owed, 'hello', 'kept for the next check when sending fails');
  assert.equal(state.mailProblem, 'Resend answered 500');
  working = true;
  await go(NOW + 5 * MIN, up);
  state = JSON.parse(kv.m.get(STATE));
  assert.deepEqual(sent, ['LarkPoint uptime check is on']);
  assert.equal(state.owed, null);
  assert.equal(state.mailProblem, '');
  assert.equal(state.lastEmail.kind, 'hello');
  assert.equal(state.delivery, 'site');

  await go(NOW + 10 * MIN, down);
  await go(NOW + 15 * MIN, down);
  await go(NOW + 20 * MIN, up);
  assert.deepEqual(sent.slice(1), ['LarkPoint is down', 'LarkPoint is back up']);

  // A site that keeps going down and up: no more than MAX_EMAILS_PER_DAY a day.
  let t = NOW + 25 * MIN;
  for (let i = 0; i < 10; i++) { await go(t, down); await go(t + 5 * MIN, down); await go(t + 10 * MIN, up); t += 15 * MIN; }
  assert.equal(sent.length, MAX_EMAILS_PER_DAY);
  assert.match(JSON.parse(kv.m.get(STATE)).mailProblem, /more than 8 emails today/);
});

test('run skips quietly without its KV namespace or the site address', async () => {
  assert.match((await run({SITE_URL: 'https://example.com'})).skipped, /UPTIME/);
  assert.match((await run({UPTIME: fakeKV()})).skipped, /SITE_URL/);
});

test('deliver uses its own Resend secrets first, then the site, and never leaks the address', async () => {
  const viaSite = [];
  const SITE = {async send(subject, text) { viaSite.push(subject); return {ok: true}; }};
  assert.deepEqual(await deliver({SITE}, {subject: 'S', text: 'T'}), {ok: true});
  assert.deepEqual(viaSite, ['S']);

  const broken = {async send() { throw new Error('no such entrypoint'); }};
  assert.deepEqual(await deliver({SITE: broken}, {subject: 'S', text: 'T'}), {ok: false, why: 'the site\'s Worker did not answer'});
  assert.deepEqual(await deliver({}, {subject: 'S', text: 'T'}), {ok: false, why: 'no way to send email is set up'});
});

test('sendOwnerEmail checks the secrets and reports failures without the address or key', async () => {
  const requests = [];
  const fetcher = async (url, init) => { requests.push({url, body: JSON.parse(init.body), auth: init.headers.Authorization}); return new Response('{}', {status: 200}); };
  const env = {RESEND_API_KEY: ' "re_test_12345678" ', ADMIN_EMAIL_TO: 'Owner <owner@example.com>'};
  assert.deepEqual(await sendOwnerEmail(env, 'Line\none', 'Body', fetcher), {ok: true});
  assert.equal(requests[0].url, 'https://api.resend.com/emails');
  assert.deepEqual(requests[0].body.to, ['owner@example.com']);
  assert.equal(requests[0].body.subject, 'Line one');
  assert.equal(requests[0].auth, 'Bearer re_test_12345678');

  const r = await sendOwnerEmail(env, 's', 't', async () => new Response('no', {status: 403}));
  assert.deepEqual(r, {ok: false, why: 'Resend answered 403'});
  const bad = await sendOwnerEmail({RESEND_API_KEY: 'nope', ADMIN_EMAIL_TO: 'owner@example.com'}, 's', 't', fetcher);
  assert.equal(bad.ok, false);
  assert.ok(!JSON.stringify(bad).includes('owner@example.com'));
});

test('ownerMailReady says whether owner emails can go out, without sending anything', () => {
  assert.equal(ownerMailReady({RESEND_API_KEY: ' "re_test_12345678" ', ADMIN_EMAIL_TO: 'Owner <owner@example.com>'}), true);
  for (const env of [undefined, {}, {RESEND_API_KEY: 'nope', ADMIN_EMAIL_TO: 'owner@example.com'}, {RESEND_API_KEY: 're_test_12345678', ADMIN_EMAIL_TO: 'not an address'}])
    assert.equal(ownerMailReady(env), false);
});

test('summary gives Review the last 7 days, the week\'s pass rate and a stale warning', () => {
  assert.deepEqual(summary(null), {ran: false});
  let state = null;
  for (let i = 0; i < 9; i++) ({state} = nextState(state, {ok: i % 3 !== 0, ms: 100 + i, why: i % 3 ? '' : 'x'}, NOW + i * 86_400_000));
  const s = summary(state, NOW + 8 * 86_400_000 + 5 * MIN);
  assert.equal(s.days.length, 7);
  assert.equal(s.days[0].day, dayKey(NOW + 8 * 86_400_000));
  assert.equal(s.week, Math.round(1000 * 5 / 7) / 10);
  assert.equal(s.stale, false);
  assert.equal(summary(state, NOW + 8 * 86_400_000 + 25 * MIN).stale, true);
  assert.ok(!('sent' in s) && !('owed' in s), 'only what Review shows');
});

const STORY_HOME = HOME.replace('<body></body>', '<body><ul><li><a href="https://example.com/story/289">A story</a></li></ul></body>');
const PNG = {status: 200, headers: {'Content-Type': 'image/png'}};

test('checkPicture asks for a home-page story\'s share picture and tells a real picture from the fallback', async () => {
  let {fetcher, calls} = site({'/': [{body: STORY_HOME}], '/og/story/289.png': [PNG]});
  assert.deepEqual(await checkPicture('https://example.com/x', {fetcher, clock: () => NOW}), {ok: true, ms: 0, story: 289});
  assert.deepEqual(calls.map(c => [c.path, c.method, c.redirect, c.agent]),
    [['/', 'GET', 'follow', AGENT], ['/og/story/289.png', 'HEAD', 'manual', AGENT]]);
  for (const [answer, why] of [
    [{status: 302, headers: {Location: 'https://example.com/og-card.jpg'}}, /site-wide picture instead/],
    [{status: 200, headers: {'Content-Type': 'text/html'}}, /wasn't a PNG/],
    [{status: 500}, /error 500/],
    ['throw', /couldn't be reached/]]) {
    ({fetcher} = site({'/': [{body: STORY_HOME}], '/og/story/289.png': [answer]}));
    const r = await checkPicture('https://example.com', {fetcher});
    assert.equal(r.ok, false);
    assert.match(r.why, why);
  }
  // Nothing public on the home page: nothing to check.
  ({fetcher, calls} = site({'/': [{body: HOME}]}));
  assert.deepEqual(await checkPicture('https://example.com', {fetcher}), {ok: null, why: 'no public story to check'});
  assert.deepEqual(calls.map(c => c.path), ['/']);
});

test('nextPicture keeps since when the picture started working or failing', () => {
  let p = nextPicture(null, {ok: true, ms: 40, story: 289}, NOW);
  assert.deepEqual(p, {at: NOW, ok: true, ms: 40, story: 289, why: '', since: NOW});
  p = nextPicture(p, {ok: true, ms: 50, story: 290}, NOW + 60 * MIN);
  assert.equal(p.since, NOW);
  p = nextPicture(p, {ok: false, ms: 60, story: 290, why: 'x'}, NOW + 120 * MIN);
  assert.deepEqual([p.ok, p.since, p.why], [false, NOW + 120 * MIN, 'x']);
  p = nextPicture(p, {ok: null, why: 'no public story to check'}, NOW + 180 * MIN);
  assert.deepEqual([p.ok, p.since, p.at, p.skipped], [false, NOW + 120 * MIN, NOW + 180 * MIN, 'no public story to check']);
  p = nextPicture(p, {ok: true, ms: 30, story: 291}, NOW + 240 * MIN);
  assert.deepEqual([p.ok, p.since, 'skipped' in p], [true, NOW + 240 * MIN, false]);
});

test('run checks share pictures once an hour while the site is up, and never emails about them', async () => {
  const kv = fakeKV(), sent = [];
  const deliverStub = async (env, mail) => { sent.push(mail.subject); return {ok: true}; };
  const env = {UPTIME: kv, SITE_URL: 'https://example.com'};
  const pictureCalls = s => s.calls.filter(c => c.path.startsWith('/og/')).length;
  const fallback = () => site({'/': [{body: STORY_HOME}], '/api/categories': [{body: CATS}], '/og/story/289.png': [{status: 302}]});
  let s = fallback();
  await run(env, NOW, {fetcher: s.fetcher, wait: noWait, deliver: deliverStub});
  assert.equal(pictureCalls(s), 1);
  let state = JSON.parse(kv.m.get(STATE));
  assert.deepEqual([state.picture.ok, state.picture.since, state.status], [false, NOW, 'up']);
  assert.match(summary(state, NOW).picture.why, /site-wide picture/);
  // 5 minutes later: not due yet.
  s = fallback();
  await run(env, NOW + 5 * MIN, {fetcher: s.fetcher, wait: noWait, deliver: deliverStub});
  assert.equal(pictureCalls(s), 0);
  // An hour later it's checked again; it works now.
  s = site({'/': [{body: STORY_HOME}], '/api/categories': [{body: CATS}], '/og/story/289.png': [PNG]});
  await run(env, NOW + PICTURE_EVERY_MS, {fetcher: s.fetcher, wait: noWait, deliver: deliverStub});
  assert.equal(pictureCalls(s), 1);
  state = JSON.parse(kv.m.get(STATE));
  assert.deepEqual([state.picture.ok, state.picture.since], [true, NOW + PICTURE_EVERY_MS]);
  // While the site is down, pictures aren't checked.
  s = site({'/': [{body: '', status: 522}], '/api/categories': [{body: CATS}], '/og/story/289.png': [PNG]});
  await run(env, NOW + 2 * PICTURE_EVERY_MS, {fetcher: s.fetcher, wait: noWait, deliver: deliverStub});
  assert.equal(pictureCalls(s), 0);
  assert.deepEqual(sent, ['LarkPoint uptime check is on'], 'picture failures send no email');
});
