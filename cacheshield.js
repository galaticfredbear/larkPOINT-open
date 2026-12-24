// Cache Shield (Dec 19, 2026): a story page asked for with no cookies at all is the same page for everyone (no session,
// no tracking choice, so the same Content-Security-Policy and nothing personal; worker.js mainPage, privacyState). Link
// preview bots (Meta's, X's, chat apps) always come without cookies, and on Dec 18 one story got about 77,000 of those
// visits in a day. So that cookie-less page is kept for a few minutes in this Cloudflare location's cache (Cache API).
// The Worker still answers each visit, but a repeat visit is one cache read: no database reads, no page rewrite.
// - Anyone with any cookie (signed in, a tracking choice, admin) never gets a kept page and never fills one.
// - Only a 200 page is kept, so a story that becomes public (approved in Review) shows at once, and an edit or a
//   takedown shows within SHIELD_SECONDS.
// - Browsers are still told "private, no-store", exactly as before; only Cloudflare's cache keeps the copy.
// - The kept copy is per Cloudflare location (Cache API), and it sits under its own made-up address so nothing else in
//   caches.default can collide with it.
// To turn it off: set SHIELD_SECONDS to 0 (or revert the commit). Nothing is stored anywhere else.
export const SHIELD_SECONDS = 300;
export const SHIELD_HEADER = 'X-Cache-Shield';

// Only plain story pages (/story/123), only GET and HEAD, only with no Cookie and no Authorization header.
export const shieldable = (req, view) => SHIELD_SECONDS > 0 && view?.kind === 'story' &&
  (req.method === 'GET' || req.method === 'HEAD') && !req.headers.has('Cookie') && !req.headers.has('Authorization');

// One key per story whatever the address's query string (?fbclid=… and the like don't change the page).
export const shieldKey = (base, id) => new Request(`${base}/__cache-shield/story/${id}`);

function tagged(res, state, body = res.body) {
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'private, no-store');
  headers.set('Vary', 'Cookie, Sec-GPC');
  headers.set(SHIELD_HEADER, state);
  return new Response(body, {status: res.status, headers});
}

// cache: caches.default (null where there is none, as in tests without one); make: builds the page as before.
export async function shielded(req, ctx, cache, key, make) {
  if (!cache) return make();
  let hit = null;
  try { hit = await cache.match(key); } catch { hit = null; }
  if (hit) return tagged(hit, 'HIT', req.method === 'HEAD' ? null : hit.body);
  const res = await make();
  // HEAD has no body to keep; anything but a plain 200 page, or one that sets a cookie, is never kept.
  if (req.method !== 'GET' || res.status !== 200 || res.headers.has('Set-Cookie') || !res.body) return tagged(res, 'BYPASS');
  const [mine, kept] = res.body.tee();
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', `public, max-age=${SHIELD_SECONDS}`);
  headers.delete('Vary');
  headers.delete(SHIELD_HEADER);
  const save = cache.put(key, new Response(kept, {status: 200, headers})).catch(() => {});
  if (ctx?.waitUntil) ctx.waitUntil(save);
  return tagged(res, 'MISS', mine);
}
