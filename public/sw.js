// LarkPoint's service worker: notifications, and offline reading.
// Notifications: it only shows the messages LarkPoint sends and opens the story when one is tapped.
// Offline reading: online, everything comes from the network exactly as before, and it keeps copies in this browser's
// storage of the site's own files, the news desk and the stories opened here (on a home-screen app, the newest stories
// too), so they open with no connection. It only keeps answers LarkPoint marks as safe to keep (LarkPoint-Offline: ok;
// never while admin access is unlocked), never a search, sign-in, Review, Readers, support or anything sent to
// LarkPoint, and it doesn't see other sites. The page deletes the copies when you sign out.
const SHELL = 'lark-shell-v1', DATA = 'lark-data-v1';
const SHELL_FILES = ['/', '/style.css', '/theme.js', '/app.js', '/pages.js', '/i18n.js', '/reading.js', '/errors.js', '/manifest.webmanifest', '/icon-192.png', '/favicon.ico'];
const FILES = new Set([...SHELL_FILES, '/icon-512.png', '/apple-touch-icon.png', '/team-800.webp']);
const PAGE = /^\/(?:index\.html|(?:story\/[1-9]\d{0,11}|tag\/[a-z0-9-]{1,60}|about|privacy|terms|brief|corrections|connections|map|history|year\/20\d\d|us|california(?:\/[a-z]{1,14})?)\/?)?$/;
const DATA_PATH = /^\/api\/(?:feed|story|categories)$/;
const DATA_KEPT = 80;                  // the newest answers kept: the news desk, stories and the tag list
const KEEP_EVERY = 6 * 3600 * 1000;    // a home-screen app saves the newest stories at most this often
const KEPT_AT = '/offline/kept-at';    // when it last did (a note in this browser's storage, never requested)
const MAINTENANCE = 'LarkPoint-Maintenance', OFFLINE = 'LarkPoint-Offline';

self.addEventListener('install', event => {
  self.skipWaiting();
  // Best effort: notifications depend on this worker, so a failed download never stops it from installing.
  event.waitUntil(caches.open(SHELL).then(cache => cache.addAll(SHELL_FILES)).catch(() => {}));
});
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('lark-') && name !== SHELL && name !== DATA) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') { if (PAGE.test(url.pathname)) event.respondWith(page(event, url)); return; }
  if (FILES.has(url.pathname)) event.respondWith(file(event, url));
  else if (DATA_PATH.test(url.pathname) && !url.searchParams.has('q')) event.respondWith(data(event, url));
});

// Pages: the network first; offline, the saved home page, which opens the right page from its address.
async function page(event, url) {
  try {
    const response = await fetch(event.request);
    if (response.ok && url.pathname === '/' && !url.search) {
      const copy = response.clone();
      event.waitUntil(caches.open(SHELL).then(cache => cache.put('/', copy)).catch(() => {}));
    }
    return response;
  } catch {
    return (await caches.match('/', {cacheName: SHELL, ignoreVary: true})) || offlinePage();
  }
}
// The site's own files: the network first, then the saved copy.
async function file(event, url) {
  try {
    const response = await fetch(event.request);
    if (response.ok && response.type === 'basic') {
      const copy = response.clone();
      event.waitUntil(caches.open(SHELL).then(cache => cache.put(url.pathname, copy)).catch(() => {}));
    }
    return response;
  } catch {
    return (await caches.match(event.request, {cacheName: SHELL, ignoreSearch: true, ignoreVary: true})) || Response.error();
  }
}
// The news desk, stories and the tag list: the network first; offline, the saved answer, marked so the page says so.
async function data(event, url) {
  try {
    const response = await fetch(event.request);
    if (response.ok && response.headers.get(OFFLINE) === 'ok') event.waitUntil(keep(url.pathname + url.search, response.clone()).catch(() => {}));
    return response;
  } catch {
    return (await (await caches.open(DATA)).match(url.pathname + url.search, {ignoreVary: true})) || offlineAnswer();
  }
}
async function keep(key, response) {
  const headers = new Headers(response.headers);
  headers.delete(MAINTENANCE);
  headers.set(OFFLINE, 'offline');
  const cache = await caches.open(DATA);
  await cache.put(key, new Response(await response.blob(), {status: 200, headers}));
  const keys = await cache.keys();
  for (const old of keys.slice(0, Math.max(0, keys.length - DATA_KEPT))) await cache.delete(old);
}
const offlineAnswer = () => new Response(JSON.stringify({error: 'You\'re offline, and this isn\'t saved on this device yet. It opens once you\'re back online.'}),
  {status: 503, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store', [OFFLINE]: 'offline'}});
const offlinePage = () => new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<title>Offline | LarkPoint</title><link rel="stylesheet" href="/style.css"></head><body><main id="main"><section class="article">' +
  '<h1 class="storytitle">You\'re offline</h1><p class="deck">LarkPoint opens again once you\'re back online.</p></section></main></body></html>',
  {status: 503, headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});

// A home-screen app sends the newest story numbers after the news desk loads; their stories are saved one at a time,
// half a second apart, at most every 6 hours, skipping ones already saved.
self.addEventListener('message', event => {
  const ids = event.data?.type === 'keep' && Array.isArray(event.data.ids)
    ? event.data.ids.filter(id => Number.isSafeInteger(id) && id > 0).slice(0, 20) : [];
  if (ids.length) event.waitUntil(keepLatest(ids).catch(() => {}));
});
async function keepLatest(ids) {
  const shell = await caches.open(SHELL), cache = await caches.open(DATA);
  const last = await shell.match(KEPT_AT);
  if (last && Date.now() - Number(await last.text()) < KEEP_EVERY) return;
  await shell.put(KEPT_AT, new Response(String(Date.now())));
  for (const id of ids) {
    const key = `/api/story?id=${id}`;
    if (await cache.match(key, {ignoreVary: true})) continue;
    const response = await fetch(key, {credentials: 'same-origin', cache: 'no-store'});
    if (response.ok && response.headers.get(OFFLINE) === 'ok') await keep(key, response);
    await new Promise(done => setTimeout(done, 500));
  }
}

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const text = (value, fallback, max) => typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback;
  // Only paths on this site, never another address.
  const url = typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//') ? data.url : '/#feed';
  event.waitUntil(self.registration.showNotification(text(data.title, 'LarkPoint', 120), {
    body: text(data.body, 'New stories you might like.', 240),
    tag: text(data.tag, 'larkpoint', 64),
    data: {url}
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/#feed', self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const client of windows) {
      if (new URL(client.url).origin !== target.origin) continue;
      await client.focus();
      if ('navigate' in client) await client.navigate(target.href).catch(() => {});
      return;
    }
    await self.clients.openWindow(target.href);
  })());
});
