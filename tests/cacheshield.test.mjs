import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SHIELD_SECONDS, SHIELD_HEADER, shieldable, shieldKey, shielded} from '../cacheshield.js';

// A stand-in for caches.default: keeps copies by URL and honors only "public, max-age".
function fakeCache() {
  const kept = new Map();
  return {
    kept,
    async match(key) { const r = kept.get(key.url); return r ? new Response(r.body, r) : undefined; },
    async put(key, res) {
      assert.match(res.headers.get('Cache-Control'), /^public, max-age=\d+$/);
      const body = await res.text();
      kept.set(key.url, {body, status: res.status, headers: res.headers});
    },
  };
}
const ctx = () => { const jobs = []; return {jobs, waitUntil: p => jobs.push(p)}; };
const page = (status = 200, extra = {}) => () => new Response(`<html>page ${status}</html>`, {status, headers: {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', Vary: 'Cookie, Sec-GPC', ...extra}});
const get = (headers = {}, method = 'GET') => new Request('https://larkpointnews.com/story/905', {method, headers});
const story = {kind: 'story', id: 905};

test('cache shield: only cookie-less GET and HEAD story pages are shielded', () => {
  assert.ok(SHIELD_SECONDS > 0 && SHIELD_SECONDS <= 600);
  assert.equal(shieldable(get(), story), true);
  assert.equal(shieldable(get({}, 'HEAD'), story), true);
  assert.equal(shieldable(get({Cookie: '__Host-lark_consent=yes'}), story), false);
  assert.equal(shieldable(get({Cookie: '__Host-lark_session=' + 'a'.repeat(64)}), story), false);
  assert.equal(shieldable(get({Authorization: 'Bearer x'}), story), false);
  assert.equal(shieldable(new Request('https://larkpointnews.com/story/905', {method: 'POST', body: 'x'}), story), false);
  for (const kind of ['home', 'tag', 'brief', 'about', 'year', 'area']) assert.equal(shieldable(get(), {kind}), false, kind);
  assert.equal(shieldable(get(), null), false);
});

test('cache shield: one key per story, whatever the query string', () => {
  assert.equal(shieldKey('https://larkpointnews.com', 905).url, 'https://larkpointnews.com/__cache-shield/story/905');
});

test('cache shield: a miss builds the page once and keeps a copy; the next visit is a hit without building it', async () => {
  const cache = fakeCache(), c = ctx(), key = shieldKey('https://larkpointnews.com', 905);
  let built = 0;
  const make = () => { built++; return page()(); };
  const first = await shielded(get(), c, cache, key, make);
  assert.equal(first.headers.get(SHIELD_HEADER), 'MISS');
  assert.equal(await first.text(), '<html>page 200</html>');
  await Promise.all(c.jobs);
  assert.equal(cache.kept.size, 1);
  const second = await shielded(get(), ctx(), cache, key, make);
  assert.equal(second.headers.get(SHIELD_HEADER), 'HIT');
  assert.equal(await second.text(), '<html>page 200</html>');
  assert.equal(built, 1);
  // Browsers are still told not to keep it, exactly as before.
  for (const res of [first, second]) {
    assert.equal(res.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(res.headers.get('Vary'), 'Cookie, Sec-GPC');
  }
  // The kept copy is public for Cloudflare's cache only, for SHIELD_SECONDS.
  assert.equal(cache.kept.get(key.url).headers.get('Cache-Control'), `public, max-age=${SHIELD_SECONDS}`);
  // A HEAD visit gets the kept headers and no body.
  const head = await shielded(get({}, 'HEAD'), ctx(), cache, key, make);
  assert.equal(head.headers.get(SHIELD_HEADER), 'HIT');
  assert.equal(await head.text(), '');
});

test('cache shield: 404s, redirects, HEAD misses and pages that set a cookie are never kept', async () => {
  const key = shieldKey('https://larkpointnews.com', 905);
  for (const [req, make] of [[get(), page(404)], [get(), page(301)], [get({}, 'HEAD'), () => new Response(null, {status: 200})],
    [get(), page(200, {'Set-Cookie': 'a=b'})]]) {
    const cache = fakeCache(), c = ctx();
    const res = await shielded(req, c, cache, key, make);
    await Promise.all(c.jobs);
    assert.equal(res.headers.get(SHIELD_HEADER), 'BYPASS');
    assert.equal(cache.kept.size, 0);
  }
});

test('cache shield: with no cache, or a cache that fails, the page is built as before', async () => {
  const key = shieldKey('https://larkpointnews.com', 905);
  const plain = await shielded(get(), ctx(), null, key, page());
  assert.equal(plain.headers.get(SHIELD_HEADER), null);
  const broken = {match: async () => { throw new Error('down'); }, put: async () => { throw new Error('down'); }};
  const c = ctx();
  const res = await shielded(get(), c, broken, key, page());
  await Promise.all(c.jobs);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '<html>page 200</html>');
});

test('cache shield: worker.js sends cookie-less story pages through the shield before mainPage', () => {
  const src = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
  const shield = src.indexOf('if(view && shieldable(req,view)) return shielded(');
  const plain = src.indexOf("if(view && (getting || view.kind==='home')) return mainPage(req,env,view);");
  assert.ok(shield > 0 && plain > shield);
});

test('cache shield: the share-picture Worker has Workers Cache on, and keeps current pictures an hour, others 5 minutes', async () => {
  const config = readFileSync(new URL('../cards/wrangler.jsonc', import.meta.url), 'utf8');
  assert.match(config, /^\s*"cache": \{"enabled": true\},$/m);
  // cardCacheControl is copied out of cards/src/index.js (which imports wasm and fonts that node can't load) and run here.
  const src = readFileSync(new URL('../cards/src/index.js', import.meta.url), 'utf8');
  const keep = src.match(/export const CARD_KEEP = (\d+), OTHER_KEEP = (\d+);/);
  assert.deepEqual([keep[1], keep[2]], ['3600', '300']);
  const body = src.match(/export const cardCacheControl = \(url, key\) =>\n(.*);\n/)[1];
  const cardCacheControl = new Function('url', 'key', 'CARD_KEEP', 'OTHER_KEEP', `return ${body};`);
  const key = new Request('https://larkpointnews.com/og/story/905.png?v=abc');
  const cc = u => cardCacheControl(new URL(u), key, 3600, 300);
  assert.equal(cc('https://larkpointnews.com/og/story/905.png?v=abc'), 'public, max-age=3600');
  assert.equal(cc('https://larkpointnews.com/og/story/905.png?v=old'), 'public, max-age=300');
  assert.equal(cc('https://larkpointnews.com/og/story/905.png'), 'public, max-age=300');
  assert.match(src, /headers\.set\('Cache-Control', cardCacheControl\(url, card\.key\)\);/);
});
