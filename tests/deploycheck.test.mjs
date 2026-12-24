// Run with: npm test
// The check after each deploy (deploycheck.js): finding the newest story, judging each answer, retries, the build log's
// summary and what's kept for Review → Site health. A fake fetch stands in for the live site.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newestStory, checkList, judge, runChecks, checkLines, storeCheck, readCheck, cleanCheck, CHECK_AGENT, CHECK_KEY, CHECK_TRIES} from '../deploycheck.js';
import {isBot} from '../views.js';

const HOST = 'larkpointnews.com';
const FEED = `<?xml version="1.0"?><rss><channel><title>LarkPoint</title><link>https://${HOST}/</link>
<item><title>Newest</title><link>https://${HOST}/story/303</link></item><item><title>Older</title><link>https://${HOST}/story/290</link></item></channel></rss>`;
const PAGE = '<!doctype html><html><head><title>A story | LarkPoint</title></head><body>…</body></html>';
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

// A pretend site. answers: path → function returning [status, contentType, body] (called once per request).
function site(answers) {
  const seen = [];
  const fetcher = async (url, options) => {
    const path = new URL(url).pathname;
    seen.push({path, agent: options?.headers?.['User-Agent'], redirect: options?.redirect});
    const answer = answers[path];
    if (!answer) throw Object.assign(new TypeError('fetch failed'), {cause: {code: 'ECONNREFUSED'}});
    const [status, type, body] = answer(seen.filter(s => s.path === path).length);
    return new Response(status === 204 || (status >= 300 && status < 400) ? null : body, {status, headers: type ? {'Content-Type': type} : {}});
  };
  return {fetcher, seen};
}
const healthy = () => ({
  '/feed.xml': () => [200, 'application/rss+xml', FEED],
  '/': () => [200, 'text/html; charset=utf-8', '<title>LarkPoint | Free news in plain language, with sources</title>'],
  '/story/303': () => [200, 'text/html; charset=utf-8', PAGE],
  '/og/story/303.png': () => [200, 'image/png', PNG_BYTES],
  '/api/health': () => [200, 'application/json', JSON.stringify({ok: true, version: '0123abcd-0000-4000-8000-000000000000', maintenance: false})],
});
const noWait = async () => {};

test('deploy check: finds the newest story in the RSS feed', () => {
  assert.equal(newestStory(FEED), 303);
  assert.equal(newestStory('<rss><channel><link>https://x/</link></channel></rss>'), 0);
  assert.equal(newestStory(null), 0);
  assert.deepEqual(checkList(HOST, 303).map(c => c.url), [`https://${HOST}/`, `https://${HOST}/story/303`,
    `https://${HOST}/og/story/303.png`, `https://${HOST}/api/health`]);
});

test('deploy check: judges each kind of answer', () => {
  assert.equal(judge('page', {status: 200, type: 'text/html', text: PAGE}), '');
  assert.match(judge('page', {status: 404, type: 'text/html', text: PAGE}), /404/);
  assert.match(judge('page', {status: 200, type: 'text/html', text: '<title>Error</title>'}), /no LarkPoint title/);
  assert.match(judge('page', {status: 200, type: 'application/json', text: '{}'}), /instead of a page/);
  assert.equal(judge('png', {status: 200, type: 'image/png', bytes: [...PNG_BYTES]}), '');
  assert.match(judge('png', {status: 302, type: ''}), /redirect/);
  assert.match(judge('png', {status: 200, type: 'image/jpeg', bytes: [0xff, 0xd8]}), /instead of a PNG/);
  assert.match(judge('png', {status: 200, type: 'image/png', bytes: [1, 2, 3, 4]}), /isn't a PNG/);
  assert.equal(judge('health', {status: 200, type: 'application/json', json: {ok: true, version: 'abc'}}), '');
  assert.match(judge('health', {status: 200, json: {ok: false, version: 'abc'}}), /database/);
  assert.match(judge('health', {status: 503, json: {ok: false}}), /503/);
});

test('deploy check: a healthy site passes, and every request says it is a tool', async () => {
  const {fetcher, seen} = site(healthy());
  const result = await runChecks({host: HOST, commit: 'abcdef1234567890', fetcher, wait: noWait});
  assert.equal(result.passed, true);
  assert.equal(result.story, 303);
  assert.equal(result.commit, 'abcdef1');
  assert.equal(result.version, '0123abcd-0000-4000-8000-000000000000');
  assert.deepEqual(result.checks.map(c => [c.name, c.ok, c.status]),
    [['Homepage', true, 200], ['Story 303', true, 200], ['Share picture', true, 200], ['Health', true, 200]]);
  assert.ok(seen.every(s => s.agent === CHECK_AGENT));
  assert.ok(isBot(CHECK_AGENT), 'never counted as a reader');
  assert.equal(seen.find(s => s.path === '/og/story/303.png').redirect, 'manual', 'a redirect to the site-wide picture fails');
  assert.match(checkLines(result, HOST)[0], /passed/);
});

test('deploy check: retries, then reports what failed', async () => {
  const answers = healthy();
  // The story page answers on the 2nd try; the share picture keeps redirecting; health can't be reached.
  answers['/story/303'] = n => n < 2 ? [503, 'text/html', 'busy'] : [200, 'text/html', PAGE];
  answers['/og/story/303.png'] = () => [302, '', ''];
  delete answers['/api/health'];
  const waits = [];
  const {fetcher, seen} = site(answers);
  const result = await runChecks({host: HOST, fetcher, wait: async ms => { waits.push(ms); }});
  assert.equal(result.passed, false);
  const by = Object.fromEntries(result.checks.map(c => [c.name, c]));
  assert.equal(by['Story 303'].ok, true);
  assert.equal(by['Share picture'].ok, false);
  assert.match(by['Share picture'].problem, /redirect/);
  assert.match(by.Health.problem, /couldn't connect \(ECONNREFUSED\)/);
  assert.equal(seen.filter(s => s.path === '/og/story/303.png').length, CHECK_TRIES);
  assert.ok(waits.length > 0 && waits.every(ms => ms > 0));
  const lines = checkLines(result, HOST);
  assert.match(lines[0], /FAILED/);
  assert.ok(lines.some(l => /FAIL Share picture: got 302/.test(l)));
  assert.match(lines.at(-1), /Warning/);
});

test('deploy check: no story in the feed fails the story checks without guessing one', async () => {
  const answers = healthy();
  answers['/feed.xml'] = () => [200, 'application/rss+xml', '<rss><channel></channel></rss>'];
  const {fetcher, seen} = site(answers);
  const result = await runChecks({host: HOST, fetcher, wait: noWait});
  assert.equal(result.passed, false);
  assert.equal(result.story, 0);
  assert.deepEqual(result.checks.filter(c => !c.ok).map(c => c.name), ['Newest story', 'Share picture']);
  assert.ok(!seen.some(s => s.path.startsWith('/story/') || s.path.startsWith('/og/')));
});

test('deploy check: what is kept is small, clean and safe to put in SQL', () => {
  const result = {at: 1796500000, passed: false, commit: 'abcdef1', story: 303, version: "v'1", extra: 'dropped',
    checks: [{name: 'Homepage', ok: true, status: 200, ms: 120}, {name: 'Health', ok: false, status: 0, ms: 15000,
      problem: "no answer within 15 seconds; it's \u0007 down " + 'x'.repeat(300)}]};
  const sql = storeCheck(result);
  assert.match(sql, new RegExp(`^INSERT INTO app_state\\(key,value\\) VALUES\\('${CHECK_KEY}','`));
  const value = sql.slice(sql.indexOf(",'") + 2, sql.lastIndexOf("') ON CONFLICT")).replace(/''/g, "'");
  assert.ok(!/[^']'[^']/.test(sql.slice(sql.indexOf(",'") + 2, sql.lastIndexOf("') ON CONFLICT"))), 'every quote is doubled');
  const back = readCheck(value);
  assert.equal(back.extra, undefined);
  assert.equal(back.checks[1].problem.length, 120);
  assert.ok(!/\u0007/.test(back.checks[1].problem));
  assert.equal(back.passed, false);
  assert.equal(back.version, "v'1");
  assert.equal(readCheck('not json'), null);
  assert.equal(readCheck(null), null);
  assert.equal(cleanCheck({checks: []}).passed, false, 'nothing checked never counts as passed');
  assert.equal(cleanCheck({passed: true, checks: [{ok: false}]}).passed, false);
});
