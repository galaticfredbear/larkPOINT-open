import test from 'node:test';
import assert from 'node:assert/strict';
import {linkVerdict, probe, reportText, LINK_AGENT} from '../links.js';

// A pretend web: each URL answers with a status, an optional Location and body, or throws.
function fakeWeb(pages) {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({url, options});
    const page = pages[url];
    if (!page) throw new Error('Network connection lost.');
    if (page.throws) throw new Error(page.throws);
    return new Response(page.body ?? 'x', {status: page.status, headers: page.location ? {Location: page.location} : {}});
  };
  return {fetcher, calls};
}

test('only a clear "gone" counts as broken', () => {
  assert.equal(linkVerdict(404), 'missing');
  assert.equal(linkVerdict(410), 'missing');
  assert.equal(linkVerdict(530, 'error code: 1016'), 'nosite');
  for (const status of [200, 204, 401, 403, 429, 500, 502, 503, 520, 530]) assert.equal(linkVerdict(status), 'ok', String(status));
});

test('follows redirects by hand and judges the final page', async () => {
  const {fetcher, calls} = fakeWeb({
    'https://a.example/old': {status: 301, location: '/new'},
    'https://a.example/new': {status: 302, location: 'https://b.example/final'},
    'https://b.example/final': {status: 404}});
  assert.deepEqual(await probe('https://a.example/old', {left: 10}, fetcher), {status: 404, result: 'missing'});
  assert.deepEqual(calls.map(c => c.url), ['https://a.example/old', 'https://a.example/new', 'https://b.example/final']);
  assert.equal(calls[0].options.redirect, 'manual');
  assert.equal(calls[0].options.headers['User-Agent'], LINK_AGENT);
  assert.doesNotMatch(LINK_AGENT, /larkpoint|@|http/i);
});

test('counts every request against the run, and stops when it runs out', async () => {
  const {fetcher} = fakeWeb({'https://a.example/1': {status: 301, location: '/2'}, 'https://a.example/2': {status: 200}});
  const budget = {left: 1};
  assert.equal(await probe('https://a.example/1', budget, fetcher), null);
  assert.equal(budget.left, 0);
  assert.equal(await probe('https://a.example/2', budget, fetcher), null);
});

test('endless redirects, odd redirects and dropped connections get no verdict', async () => {
  const {fetcher} = fakeWeb({
    'https://loop.example/': {status: 302, location: '/'},
    'https://odd.example/': {status: 301, location: 'mailto:someone@example.com'},
    'https://slow.example/': {throws: 'The operation was aborted due to timeout'},
    'https://gone.example/': {throws: 'DNS lookup failed: ENOTFOUND gone.example'}});
  assert.deepEqual(await probe('https://loop.example/', {left: 20}, fetcher), {status: 0, result: 'unsure'});
  assert.deepEqual(await probe('https://odd.example/', {left: 20}, fetcher), {status: 301, result: 'unsure'});
  assert.deepEqual(await probe('https://slow.example/', {left: 20}, fetcher), {status: 0, result: 'unsure'});
  assert.deepEqual(await probe('https://nobody.example/', {left: 20}, fetcher), {status: 0, result: 'unsure'});
  assert.deepEqual(await probe('https://gone.example/', {left: 20}, fetcher), {status: 0, result: 'nosite'});
});

test('Cloudflare\'s "no such website" answer counts as a missing site', async () => {
  const {fetcher} = fakeWeb({'https://x.example/': {status: 530, body: '<html>error code: 1016</html>'}, 'https://y.example/': {status: 530, body: 'error code: 1033'}});
  assert.deepEqual(await probe('https://x.example/', {left: 5}, fetcher), {status: 530, result: 'nosite'});
  assert.deepEqual(await probe('https://y.example/', {left: 5}, fetcher), {status: 530, result: 'ok'});
});

test('the report says what happened and links the source', () => {
  assert.equal(reportText('Reuters', 'https://r.example/a', 404, 'missing'),
    'The automatic link check couldn\'t open "Reuters": the page is gone (404 Not Found), on two checks at least 20 hours apart. Link: https://r.example/a');
  assert.match(reportText('', 'https://r.example/a', 530, 'nosite'), /^The automatic link check couldn't open a source: the website no longer exists/);
  assert.ok(reportText('x', 'https://r.example/' + 'a'.repeat(2000), 410, 'missing').length <= 1000);
});
