// Google Search Console's ownership file (worker.js). The owner verified LarkPoint for Google News and Discover with it on
// 2026-12-15. If it ever stops answering 200 with exactly Google's line at exactly this address, Google un-verifies the site.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, ROOT), 'utf8');

test('google verification: the Worker answers the ownership file with exactly Google\'s line, never a redirect', () => {
  const worker = read('worker.js');
  assert.match(worker, /^const GOOGLE_SITE_FILE = '\/google0000000000000000\.html';/m);
  assert.match(worker, /^const GOOGLE_SITE_LINE = 'google-site-verification: google0000000000000000\.html';/m);
  const route = worker.slice(worker.indexOf('async function route('), worker.indexOf("if(!path.startsWith('/api/')) return env.ASSETS.fetch(req);"));
  assert.match(route, /if\(path===GOOGLE_SITE_FILE && getting\) return new Response\(GOOGLE_SITE_LINE,\{headers:\{'Content-Type':'text\/html; charset=utf-8'/);
  // Before any page or static file: the static files would answer /x.html with a redirect to /x.
  assert.ok(route.indexOf('path===GOOGLE_SITE_FILE') > 0 && route.indexOf('path===GOOGLE_SITE_FILE') < route.indexOf('pageView(path)'));
  // The Worker sees the address first, not the static files.
  assert.ok(JSON.parse(read('wrangler.json')).assets.run_worker_first.includes('/google0000000000000000.html'));
});

test('google verification: worker.js exports only its handler and entry-point classes, never a plain value', () => {
  // The Workers runtime treats every named export of the main module as an entry point: exporting a string, as a first
  // draft of this file did, stops the Worker from starting at all ("Incorrect type for map entry").
  const worker = read('worker.js');
  assert.deepEqual(worker.match(/^export (?!default\b|class \w+ extends (?:WorkerEntrypoint|DurableObject|WorkflowEntrypoint)\b).*$/gm) || [], []);
});
