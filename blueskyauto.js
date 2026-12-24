// Bluesky automatic posting (Review → Post to Bluesky → Automatic posting). A run every minute (its own cron, BLUESKY_CRON
// in worker.js) sends the next story published since the owner pressed Resume on LarkPoint's Bluesky account: one post
// per run at most, oldest first, never closer together than the gap chosen in Review. The default gap (CATCH_UP, since
// Dec 16, 2026) is a random 2 to 3 minutes (3 to 5 until Dec 20, 2026), picked again after each post, so a backlog clears in hours, not a day. It's off until the owner presses Resume, and it never posts a story
// published before that moment, so nothing old is posted all at once.
//
// What keeps a story from going out twice:
// - bluesky_posts has one row per story and language (a unique index), and a post is claimed with its row before it's
//   sent, so two runs can't both send it, and one-tap marks count too.
// - Each automatic post gets its record key (rkey) before its first try. When a try stops partway (no answer, a server
//   error, the Worker cut off), the next try first asks Bluesky whether a post with that key exists, and only sends
//   one when it doesn't.
// - Every run reads the account's latest posts (public, no sign-in) and marks the stories already there as "found on
//   Bluesky", whoever posted them: by hand, with one tap, or with another tool.
//
// Bluesky's limits: a "slow down" answer (429) pauses posting until the time Bluesky gives (its ratelimit-reset
// header), and posting goes on by itself after that. A wrong or revoked app password stops automatic posting until the
// owner fixes the secret and presses Resume. The session is kept and refreshed instead of signing in for every post,
// and it's kept encrypted with a key made from the app password, so a copy of the database alone can't post.
//
// Setup: BLUESKY_IDENTIFIER (the account's DID) is in wrangler.json; BLUESKY_APP_PASSWORD is a secret the owner adds in
// Cloudflare: an app password from Bluesky (Settings → Privacy and security → App passwords), never the main password.
import {lead} from './brief.js';
import {PUBLIC} from './readers.js';
import {X_DRAFTS, X_DRAFT_LANGS} from './xdrafts.js';
import {storyUrl, shownUrl, storyPostText, graphemes, BSKY_LIMIT} from './bluesky.js';
import {rateLimit} from './auth.js';
import {storyTranslation} from './translations.js';
import {KOFI_KEY, KOFI_DAY_KEY, KOFI_POOL, KOFI_LATE, KOFI_APART, KOFI_NO_REPEAT_DAYS, kofiSettings, kofiProblem, pacific, pacificTime, planDay,
  engagementByHour, pickText, kofiText, kofiCard, kofiRecord, clockText, LANG_POSTS, langUrl, langPostText} from './kofiposts.js';
import {KOFI_URL} from './public/pages.js';
import {YEAR_POST_REF, YEAR_CARD_TEXT, yearDue, yearUrl, yearPostText, yearView} from './yearposts.js';
import {YEAR_CARD_PATH} from './cards/src/yearcard.js';
import {MEMBER_KEY, MEMBER_EVERY, MEMBER_POSTS, MEMBER_CARD, memberSettings, memberRef, memberUrl, memberText, memberDay, memberTime, memberNext} from './memberposts.js';
import {INVITE_KEY, INVITE_CARD, INVITE_NEAR, invitePool, inviteText, inviteBody, inviteRef, inviteChannels, inviteUrl, inviteSettings, inviteCheck, inviteTime} from './inviteposts.js';
import {MAP_POST_KEY, MAP_POST_FROM, MAP_CARD, isSunday, mapPostSettings, mapPostDay, mapPostNext, mapPostWeek, mapPostRef, mapPostUrl, mapPostText, busiestPlaces} from './mapposts.js';
import {mapData, assetShard} from './maps.js';

const SERVICE = 'https://bsky.social';              // where LarkPoint signs in (Bluesky's own sign-in service)
const PUBLIC_API = 'https://public.api.bsky.app';   // public reads, no sign-in
const POST = 'app.bsky.feed.post';
export const ON_KEY = 'bluesky:on';                 // app_state: when the owner pressed Resume (unix seconds); none = off
export const GAP_KEY = 'bluesky:gap';               // app_state: minutes between automatic posts
export const STATE_KEY = 'bluesky:state';           // app_state: {pause, halt, last, handle}, written by the runs
export const SESSION_KEY = 'bluesky:session';       // app_state: the kept session, encrypted
// Minutes between automatic posts. CATCH_UP (2) means a random 2 to 3 minutes, chosen again after every post. A gap of 3
// saved by an older version (when CATCH_UP meant 3 to 5 minutes) isn't in GAPS any more, so it reads as the default.
export const CATCH_UP = 2;
export const CATCH_UP_SECONDS = [120, 180];
export const GAPS = [CATCH_UP, 20, 40, 60, 120, 180];
export const DEFAULT_GAP = CATCH_UP;
export const FRESH_HOURS = 24;     // only stories published in the last day go out automatically
export const MAX_TRIES = 3;        // after that, a failed post waits for Retry in Review
export const STUCK_MINUTES = 15;   // a try still "sending" after this was cut off
export const THUMB_MAX = 1000000;  // Bluesky's limit for a link card's picture, in bytes
const RETRY_MINUTES = [20, 60];    // waits before the 2nd and 3rd tries
// The wait after a post, in seconds: a fixed gap, or for CATCH_UP a random one from 2 to 3 minutes. Runs come once a
// minute, so the check allows 30 seconds early: a wait up to 2.5 minutes posts at the 2nd run, a longer one at the 3rd.
export const pickWait = (gap, random = Math.random) => gap === CATCH_UP
  ? Math.round(CATCH_UP_SECONDS[0] + Math.min(0.999999, Math.max(0, random())) * (CATCH_UP_SECONDS[1] - CATCH_UP_SECONDS[0])) : gap * 60;
const EARLY = gap => gap === CATCH_UP ? 30 : 60;
const FIRST_WAIT = (CATCH_UP_SECONDS[0] + CATCH_UP_SECONDS[1]) / 2;   // the middle of the range, for a missing or bad saved wait
const TIMEOUT = 15000;
const FEED_LIMIT = 100;
export const AUTO_ACTIONS = ['resume', 'pause', 'gap', 'retry', 'check', 'kofi', 'members', 'mappost', 'discord'];
export const CHECK_LIMIT = 5;    // "Check sign-in" presses every 10 minutes
const enc = new TextEncoder();
const now = () => Math.floor(Date.now() / 1000);

// The sign-in service and the public reads can point to a stand-in server for local tests (BLUESKY_SERVICE and
// BLUESKY_PUBLIC_API, https only, or http on this computer). Nothing sets them on the live site.
const allowed = url => typeof url === 'string' && /^(https:\/\/[a-z0-9.-]+|http:\/\/(localhost|127\.0\.0\.1))(:\d+)?$/i.test(url);
const service = env => allowed(env.BLUESKY_SERVICE) ? env.BLUESKY_SERVICE : SERVICE;
const publicApi = env => allowed(env.BLUESKY_PUBLIC_API) ? env.BLUESKY_PUBLIC_API : PUBLIC_API;
// The secret and the account as the owner pasted them: spaces, a line break, quotes around it or a pasted
// "BLUESKY_APP_PASSWORD=" in front are dropped, so a copy-and-paste slip doesn't look like a wrong password.
const quotes = s => s.replace(/^(['"])(.*)\1$/, '$2').trim();
export const pasted = (value, name) => quotes(quotes(String(value ?? '').trim()).replace(new RegExp(`^${name}\\s*=\\s*`), ''));
export const appPassword = env => pasted(env.BLUESKY_APP_PASSWORD, 'BLUESKY_APP_PASSWORD');
export const account = env => pasted(env.BLUESKY_IDENTIFIER, 'BLUESKY_IDENTIFIER');
// Bluesky's app passwords are four groups of four letters and digits (abcd-efgh-ijkl-mnop). Anything else is most
// likely the account's main password, which Bluesky answers with an email sign-in code when two-step sign-in is on.
export const APP_PASSWORD_SHAPE = /^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/i;
export const autoReady = env => Boolean(account(env) && appPassword(env) && env.SITE_HOST);

// ---- Settings and state (app_state).
async function settings(db) {
  const rows = (await db.prepare('SELECT key,value FROM app_state WHERE key IN (?,?,?)').bind(ON_KEY, GAP_KEY, STATE_KEY).all()).results;
  const value = key => rows.find(r => r.key === key)?.value;
  let state = {};
  try { state = JSON.parse(value(STATE_KEY) || '{}') || {}; } catch { /* starts over */ }
  const gap = Number(value(GAP_KEY));
  return {since: Number(value(ON_KEY)) || 0, gap: GAPS.includes(gap) ? gap : DEFAULT_GAP, state};
}
// Merges into the runs' state in one statement (json_patch: a null removes a field).
const patchState = (db, patch) => db.prepare(`INSERT INTO app_state(key,value) VALUES(?,?)
  ON CONFLICT(key) DO UPDATE SET value=json_patch(value,excluded.value)`).bind(STATE_KEY, JSON.stringify(patch)).run();

// ---- The kept session, encrypted with AES-GCM under a key made from the app password (HKDF).
const base64 = bytes => btoa(String.fromCharCode(...bytes));
const unbase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
async function sessionCipher(env) {
  const raw = await crypto.subtle.importKey('raw', enc.encode(appPassword(env)), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'HKDF', hash: 'SHA-256', salt: enc.encode('LarkPoint Bluesky session'),
    info: enc.encode(account(env))}, raw, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
}
export async function sealSession(env, session) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({name: 'AES-GCM', iv}, await sessionCipher(env), enc.encode(JSON.stringify(session)));
  return `v1.${base64(iv)}.${base64(new Uint8Array(data))}`;
}
// The kept session, or null when there's none or it can't be read (another app password made it).
export async function openSession(env, sealed) {
  try {
    const [version, iv, data] = String(sealed || '').split('.');
    if (version !== 'v1') return null;
    const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: unbase64(iv)}, await sessionCipher(env), unbase64(data));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch { return null; }
}
// When a token stops working (its "exp", unix seconds), or 0 when it can't be read.
export function tokenExpiry(jwt) {
  try {
    const part = String(jwt).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return Number(JSON.parse(atob(part + '='.repeat((4 - part.length % 4) % 4))).exp) || 0;
  } catch { return 0; }
}
// The account's own server (PDS) from the sign-in answer, https only.
function pdsOf(doc) {
  const entry = Array.isArray(doc?.service) ? doc.service.find(s => String(s?.id).endsWith('#atproto_pds')) : null;
  const url = typeof entry?.serviceEndpoint === 'string' ? entry.serviceEndpoint.replace(/\/+$/, '') : '';
  return /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(url) ? url : null;
}
const sessionFrom = (data, old = {}) => ({accessJwt: data.accessJwt, refreshJwt: data.refreshJwt, did: data.did || old.did,
  handle: data.handle || old.handle || '', pds: pdsOf(data.didDoc) || old.pds || null});

// ---- Talking to Bluesky (XRPC). Never throws: no answer is status 0.
async function call(fetchFn, base, nsid, {method = 'GET', token, query, json, bytes, type} = {}) {
  const url = new URL('/xrpc/' + nsid, base);
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, String(v));
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  let body;
  if (bytes) { headers['Content-Type'] = type; body = bytes; }
  else if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  let res;
  try { res = await fetchFn(url.toString(), {method, headers, body, signal: AbortSignal.timeout(TIMEOUT)}); }
  catch { return {ok: false, status: 0, error: 'NoAnswer', message: 'Bluesky didn\'t answer.'}; }
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  return {ok: res.ok, status: res.status, data, error: String(data?.error || '').slice(0, 60), message: String(data?.message || '').slice(0, 240),
    reset: Number(res.headers.get('ratelimit-reset')) || 0, after: Number(res.headers.get('retry-after')) || 0};
}
const said = r => r.status ? `${r.status}${r.error ? ' ' + r.error : ''}${r.message ? ': ' + r.message : ''}` : r.message;

// A signed-in session: the kept one while its access token is good, a refreshed one after that, a new sign-in last
// (fresh: always a new sign-in, for "Check sign-in"). {session} or {fail, halt}: halt when the sign-in itself was
// refused (wrong or revoked app password, the main password, account off).
async function signIn(env, db, fetchFn, t, {fresh = false} = {}) {
  const sealed = fresh ? null : (await db.prepare('SELECT value FROM app_state WHERE key=?').bind(SESSION_KEY).first())?.value;
  const kept = await openSession(env, sealed);
  if (kept?.did && tokenExpiry(kept.accessJwt) > t + 300) return {session: kept};
  if (kept?.did && tokenExpiry(kept.refreshJwt) > t + 60) {
    const r = await call(fetchFn, service(env), 'com.atproto.server.refreshSession', {method: 'POST', token: kept.refreshJwt});
    if (r.ok && r.data?.accessJwt) return {session: await keep(env, db, sessionFrom(r.data, kept))};
    if (r.status === 0 || r.status === 429 || r.status >= 500) return {fail: r};
    // Expired or revoked: sign in again.
  }
  const r = await call(fetchFn, service(env), 'com.atproto.server.createSession', {method: 'POST',
    json: {identifier: account(env), password: appPassword(env)}});
  if (r.ok && r.data?.accessJwt && r.data?.did) {
    if (r.data.active === false) return {fail: {...r, ok: false, message: `The account is ${r.data.status || 'not active'}.`}, halt: true};
    return {session: await keep(env, db, sessionFrom(r.data))};
  }
  return {fail: r, halt: r.status === 400 || r.status === 401};
}
// What a refused sign-in means, in words the owner can act on.
export function signInProblem(r) {
  const fix = 'Make an app password in Bluesky (Settings → Privacy and security → App passwords), put it in BLUESKY_APP_PASSWORD in Cloudflare, then press Resume.';
  if (r.error === 'AuthFactorTokenRequired') return `Bluesky emailed a sign-in code instead of letting LarkPoint in (${said(r)}). That happens when BLUESKY_APP_PASSWORD is the account's main password. ${fix}`;
  if (r.status === 401) return `Bluesky said the account or the password is wrong (${said(r)}). BLUESKY_APP_PASSWORD may be mistyped, the main password, or an app password that was deleted. ${fix}`;
  return `Bluesky didn't accept the sign-in (${said(r)}). Check BLUESKY_APP_PASSWORD (an app password, not the account's main password) and BLUESKY_IDENTIFIER in Cloudflare, then press Resume.`;
}
async function keep(env, db, session) {
  await db.prepare(`INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`)
    .bind(SESSION_KEY, await sealSession(env, session)).run();
  await patchState(db, {handle: session.handle || null});
  return session;
}

// ---- The post itself.
// A record key Bluesky accepts (a TID): microseconds since 1970 and a 10-bit clock number, in base32-sortable letters.
const S32 = '234567abcdefghijklmnopqrstuvwxyz';
export function recordKey(micros = Date.now() * 1000, clock = Math.floor(Math.random() * 1024)) {
  let n = (BigInt(Math.floor(micros)) << 10n) | BigInt(clock & 1023), out = '';
  for (let i = 0; i < 13; i++) { out = S32[Number(n & 31n)] + out; n >>= 5n; }
  return out;
}
const bytes = text => enc.encode(text).length;
// The post: its text with the link marked as a link (Bluesky counts where it is in UTF-8 bytes), the language, and a
// link card with the headline, first sentence and share picture. The link and the card carry ?via= (bsky for automatic
// posts), so a visit from the Bluesky app counts as one from Bluesky (arrivals.js); the text shows the plain address.
// The address with where the reader came from (?via=, arrivals.js), before any #page.
function withVia(url, via) {
  const [page, hash] = url.split('#');
  return `${page}${page.includes('?') ? '&' : '?'}via=${encodeURIComponent(via)}${hash ? '#' + hash : ''}`;
}
export function postRecord({text, url, title, description, thumb, lang = 'en', createdAt, via}) {
  const shown = shownUrl(url), at = text.lastIndexOf(shown), link = via ? withVia(url, via) : url;
  const facets = at < 0 ? [] : [{index: {byteStart: bytes(text.slice(0, at)), byteEnd: bytes(text.slice(0, at + shown.length))},
    features: [{$type: 'app.bsky.richtext.facet#link', uri: link}]}];
  return {$type: POST, text, createdAt, langs: [lang], facets,
    embed: {$type: 'app.bsky.embed.external', external: {uri: link, title: String(title || '').slice(0, 300),
      description: String(description || '').slice(0, 600), ...(thumb ? {thumb} : {})}}};
}
// A link card's picture: a PNG or JPEG answer of up to THUMB_MAX bytes, or null.
async function picture(get) {
  try {
    const res = await get();
    const type = (res?.headers.get('Content-Type') || '').split(';')[0].trim();
    if (res?.status !== 200 || !['image/png', 'image/jpeg'].includes(type)) return null;
    const data = new Uint8Array(await res.arrayBuffer());
    return data.length > 0 && data.length <= THUMB_MAX ? {data, type} : null;
  } catch { return null; }
}
// The site-wide picture (public/og-card.jpg).
const siteImage = (env, base) => picture(() => env.ASSETS?.fetch(new Request(`${base}/og-card.jpg`)));
// A picture from the cards Worker (CARDS, a service binding: Cloudflare doesn't let one of the account's Workers fetch
// another by its address), or the site-wide picture. Null when neither works.
const cardsImage = async (env, base, path) => await picture(() => env.CARDS?.fetch(new Request(`${base}${path}`), {redirect: 'manual'})) || siteImage(env, base);
// The story's share picture.
const cardImage = (env, base, id) => cardsImage(env, base, `/og/story/${id}.png`);
const postLink = uri => {
  const m = /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/.exec(String(uri));
  return m ? `https://bsky.app/profile/${m[1]}/post/${m[2]}` : null;
};

// ---- Posts already on the account: every run, public, no sign-in.
// Marks the stories (and posts about LarkPoint, by their exact text) found among the account's latest 100 posts.
// A skipped, failed or unfinished row becomes posted; a posted one stays as it is.
export async function syncFound(env, {t = now(), fetchFn = fetch} = {}) {
  if (!account(env) || !env.SITE_HOST) return {ok: false, found: 0};
  const r = await call(fetchFn, publicApi(env), 'app.bsky.feed.getAuthorFeed',
    {query: {actor: account(env), limit: FEED_LIMIT, filter: 'posts_no_replies'}});
  if (!r.ok || !Array.isArray(r.data?.feed)) return {ok: false, found: 0};
  const host = String(env.SITE_HOST).replace(/^www\./, '').replace(/\./g, '\\.');
  const storyLink = new RegExp(`(?:^|[^\\w.-])(?:https?://)?(?:www\\.)?${host}/story/([1-9]\\d{0,11})(?![\\w/])`, 'i');
  const aboutText = new Map(X_DRAFTS.flatMap(p => X_DRAFT_LANGS.map(([lang]) => [p[lang].trim(), {ref: p.id, lang, title: p.topic}])));
  const posts = [];
  for (const item of r.data.feed) {
    const post = item?.post, record = post?.record;
    if (!post || !record || item.reason) continue;     // item.reason: a repost of someone else's post
    const text = typeof record.text === 'string' ? record.text : '';
    const links = [record.embed?.external?.uri, ...(Array.isArray(record.facets) ? record.facets : [])
      .flatMap(f => (Array.isArray(f?.features) ? f.features : []).map(x => x?.uri)), text].filter(x => typeof x === 'string');
    const hit = links.map(l => ({l, m: storyLink.exec(' ' + l)})).find(x => x.m), story = hit?.m[1];
    // A language post (sendLangs) links its language's page: ?lang=es, pt or zh.
    const lang = hit ? (/[?&]lang=(es|pt|zh)(?![\w-])/.exec(hit.l)?.[1] || 'en') : null;
    const about = story ? null : aboutText.get(text.trim());
    if (!story && !about) continue;
    const at = Math.min(t, Math.floor(Date.parse(record.createdAt) / 1000) || t);
    posts.push({kind: story ? 'story' : 'about', ref: story || about.ref, lang: story ? lang : about.lang, title: about?.title || '',
      text: text.slice(0, 3000), uri: String(post.uri || ''), rkey: String(post.uri || '').split('/').pop(), at});
  }
  if (!posts.length) return {ok: true, found: 0};
  // Only stories that are really LarkPoint's, with their own headline, and only posts not already logged as posted
  // (each list goes in as one JSON value, so there's no limit on how many).
  const ids = JSON.stringify([...new Set(posts.filter(p => p.kind === 'story').map(p => Number(p.ref)))]);
  const keys = JSON.stringify(posts.map(p => `${p.kind}:${p.ref}:${p.lang}`));
  const [stories, logged] = await env.DB.batch([
    env.DB.prepare('SELECT id,title FROM stories WHERE id IN (SELECT value FROM json_each(?))').bind(ids),
    env.DB.prepare("SELECT kind||':'||ref||':'||lang AS key FROM bluesky_posts WHERE status='posted' AND kind||':'||ref||':'||lang IN (SELECT value FROM json_each(?))").bind(keys)]);
  const titles = new Map(stories.results.map(s => [String(s.id), s.title])), done = new Set(logged.results.map(r => r.key));
  const fresh = posts.filter(p => (p.kind === 'about' || titles.has(p.ref)) && !done.has(`${p.kind}:${p.ref}:${p.lang}`));
  const rows = fresh.map(p => env.DB.prepare(`INSERT INTO bluesky_posts(kind,ref,lang,title,text,status,how,uri,link,rkey,created_at,posted_at)
    VALUES(?,?,?,?,?,'posted','found',?,?,?,?,?) ON CONFLICT(kind,ref,lang) DO UPDATE SET status='posted',
      how=CASE WHEN bluesky_posts.rkey=excluded.rkey THEN bluesky_posts.how ELSE 'found' END,
      text=excluded.text,uri=excluded.uri,link=excluded.link,rkey=excluded.rkey,posted_at=excluded.posted_at,error=NULL,next_try_at=NULL
    WHERE bluesky_posts.status IN ('skipped','failed','sending')`)
    .bind(p.kind, p.ref, p.lang, p.title || titles.get(p.ref) || '', p.text, p.uri, postLink(p.uri), p.rkey, t, p.at));
  if (rows.length) await env.DB.batch(rows);
  return {ok: true, found: rows.length};
}

// The stories waiting for an automatic post, next one first: published since Resume and in the last day, with no row
// yet (posted, skipped or found). The run sends the first; Review shows it and how many wait.
const NEXT_SQL = `SELECT s.id,s.title,s.summary FROM stories s WHERE ${PUBLIC} AND s.reviewed_at>? AND s.reviewed_at>?
  AND NOT EXISTS (SELECT 1 FROM bluesky_posts b WHERE b.kind='story' AND b.ref=CAST(s.id AS TEXT) AND b.lang='en')
  ORDER BY s.reviewed_at,s.id`;

// ---- The run (every minute).
// Returns what it did, for the tests and the logs: {posted, why}.
export async function blueskyRun(env, {t = now(), fetchFn = fetch, random = Math.random} = {}) {
  if (!account(env) || !env.SITE_HOST) return {posted: 0, why: 'not set up'};
  const db = env.DB, base = `https://${env.SITE_HOST}`;
  await syncFound(env, {t, fetchFn}).catch(() => null);
  if (!appPassword(env)) return {posted: 0, why: 'no app password'};
  const {since, gap, state} = await settings(db);
  if (!since) return {posted: 0, why: 'off'};
  if (state.halt) return {posted: 0, why: 'stopped'};
  if (state.pause?.until > t) return {posted: 0, why: 'slowed down'};
  // A try the Worker was cut off in the middle of: checked on Bluesky before anything else is sent for it.
  await db.prepare(`UPDATE bluesky_posts SET status='failed',error=?,next_try_at=? WHERE status='sending' AND how='auto' AND tried_at<?`)
    .bind('Stopped partway. The next try checks Bluesky first.', t, t - STUCK_MINUTES * 60).run();
  // The gap counts from the last post of any kind (automatic, one tap or the catch-up script, or found on the account).
  // With CATCH_UP the wait is the random one picked after the last automatic post (2.5 minutes before there was one).
  const last = (await db.prepare("SELECT max(posted_at) AS at FROM bluesky_posts WHERE status='posted'").first())?.at || 0;
  const wait = gap === CATCH_UP ? (Number(state.wait) >= CATCH_UP_SECONDS[0] && Number(state.wait) <= CATCH_UP_SECONDS[1] ? Number(state.wait) : FIRST_WAIT) : gap * 60;
  if (last > t - wait + EARLY(gap)) return {posted: 0, why: 'gap'};
  const next = pickWait(gap, random);
  // A Ko-fi post whose time has come (kofiposts.js), then an approved translation's language posts, before the next
  // story. All go through the gap above, so they never land close to a story post.
  const today = await kofiPlan(env, db, t, fetchFn), member = await memberToday(db, t, today.plan);
  const kofi = await kofiDue(db, t, today, member);
  if (kofi) return sendKofi(env, db, kofi, t, fetchFn, next);
  // A membership post (memberposts.js), in place of the day's later Ko-fi post every 3 days.
  const members = member && await memberDue(db, t, member, base);
  if (members) return sendSitePost(env, db, {...members, url: memberUrl(base), card: MEMBER_CARD, why: 'membership'}, t, fetchFn, next, base);
  // The daily Discord post (inviteposts.js), away from the others. A problem with it never holds up the story posts.
  const invite = await inviteDue(env, db, t, today, member, fetchFn, random).catch(() => null);
  if (invite) return sendSitePost(env, db, {...invite, card: INVITE_CARD, why: 'discord', via: null}, t, fetchFn, next, base);
  // A problem working out the map post never holds up the story posts.
  const mapPost = await mapPostDue(env, db, t, base).catch(() => null);
  if (mapPost) return sendMapPost(env, db, mapPost, t, fetchFn, next, base);
  const year = await yearDue(db, t);
  if (year) return sendYear(env, db, year, t, fetchFn, next, base);
  const langs = await langsDue(db, t);
  if (langs) return sendLangs(env, db, langs, t, fetchFn, next, base);
  // The next post: a failed one whose time has come, or else the oldest story published since Resume (and in the last
  // day) that has no row yet, whether posted, skipped or found.
  const retry = await db.prepare(`SELECT b.id,b.ref,b.text,b.rkey,b.attempts,s.id AS story,s.title,s.summary FROM bluesky_posts b
    LEFT JOIN stories s ON s.id=CAST(b.ref AS INTEGER) AND ${PUBLIC}
    WHERE b.how='auto' AND b.kind='story' AND b.lang='en' AND b.status='failed' AND b.next_try_at<=? ORDER BY b.next_try_at,b.id LIMIT 1`).bind(t).first();
  if (retry && !retry.story) {
    await db.prepare("UPDATE bluesky_posts SET error=?,next_try_at=NULL WHERE id=? AND status='failed'").bind('The story isn\'t on the site any more.', retry.id).run();
    return {posted: 0, why: 'gone'};
  }
  const story = retry ? null : await db.prepare(NEXT_SQL + ' LIMIT 1').bind(since, t - FRESH_HOURS * 3600).first();
  if (!retry && !story) return {posted: 0, why: 'nothing new'};

  const auth = await signIn(env, db, fetchFn, t);
  if (auth.fail) return stopped(db, auth, t);
  const session = auth.session, pds = session.pds || service(env);
  const item = retry ? {id: retry.id, story: {id: retry.story, title: retry.title, summary: retry.summary}, text: retry.text, rkey: retry.rkey}
    : {story, text: storyPostText(story, storyUrl(base, story.id)), rkey: recordKey(t * 1e6 + Math.floor(Math.random() * 1e6))};
  // Claim it: a row only one run can have (the unique index), or the failed row turned back to sending.
  const claimed = retry
    ? await db.prepare("UPDATE bluesky_posts SET status='sending',tried_at=? WHERE id=? AND status='failed' RETURNING id").bind(t, retry.id).first()
    : await db.prepare(`INSERT INTO bluesky_posts(kind,ref,lang,title,text,status,how,rkey,tried_at,created_at) VALUES('story',?,'en',?,?,'sending','auto',?,?,?)
        ON CONFLICT(kind,ref,lang) DO NOTHING RETURNING id`).bind(String(story.id), story.title, item.text, item.rkey, t, t).first();
  if (!claimed) return {posted: 0, why: 'taken'};
  const id = claimed.id, url = storyUrl(base, item.story.id);
  if (graphemes(item.text) > BSKY_LIMIT || bytes(item.text) > 3000) return failed(db, id, {status: 400, error: 'TooLong', message: 'The post text is too long for Bluesky.'}, t, 0);
  // A post tried before may have gone through: Bluesky is asked first, and nothing is sent when it has the post.
  if (retry) {
    const check = await call(fetchFn, pds, 'com.atproto.repo.getRecord', {query: {repo: session.did, collection: POST, rkey: item.rkey}});
    if (check.ok && check.data?.uri) return posted(db, id, check.data.uri, t, {found: true, wait: next});
    if (!(check.status === 404 || (check.status === 400 && check.error === 'RecordNotFound'))) return failed(db, id, check, t, retry.attempts);
  }
  const image = await cardImage(env, base, item.story.id);
  const blob = image && await call(fetchFn, pds, 'com.atproto.repo.uploadBlob', {method: 'POST', token: session.accessJwt, bytes: image.data, type: image.type});
  const record = postRecord({text: item.text, url, title: item.story.title, description: lead(item.story.summary || ''),
    thumb: blob?.ok ? blob.data?.blob : null, createdAt: new Date(t * 1000).toISOString(), via: 'bsky'});
  const r = await call(fetchFn, pds, 'com.atproto.repo.createRecord', {method: 'POST', token: session.accessJwt,
    json: {repo: session.did, collection: POST, rkey: item.rkey, record}});
  if (r.ok && r.data?.uri) return posted(db, id, r.data.uri, t, {wait: next});
  // An expired or revoked token: the next run signs in again (this doesn't count as a try).
  if (r.status === 401 || ['ExpiredToken', 'InvalidToken'].includes(r.error)) await db.prepare('DELETE FROM app_state WHERE key=?').bind(SESSION_KEY).run();
  return failed(db, id, r, t, retry ? retry.attempts : 0);
}
async function posted(db, id, uri, t, {found = false, wait = null} = {}) {
  await db.batch([db.prepare(`UPDATE bluesky_posts SET status='posted',uri=?,link=?,posted_at=?,error=NULL,next_try_at=NULL,
      attempts=attempts+? WHERE id=?`).bind(uri, postLink(uri), t, found ? 0 : 1, id),
    db.prepare(`INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=json_patch(value,excluded.value)`)
      .bind(STATE_KEY, JSON.stringify({last: {at: t, ok: true}, wait}))]);
  return {posted: 1, why: found ? 'already there' : 'posted', uri};
}
// A try that didn't work. "Slow down" (429) pauses all posting until Bluesky's reset time and doesn't count as a try;
// a refused token is retried at the next run; no answer or a server error waits 20, then 60 minutes; anything else
// (Bluesky refused the post itself) waits for Retry in Review.
async function failed(db, id, r, t, attempts) {
  const slow = r.status === 429, token = r.status === 401 || ['ExpiredToken', 'InvalidToken'].includes(r.error);
  const until = slow ? Math.max(t + 60, Math.min(t + 86400, r.reset || (r.after ? t + r.after : t + 900))) : 0;
  const tries = slow || token ? attempts : attempts + 1;
  const again = slow ? until : token ? t + 60 : (r.status === 0 || r.status >= 500) && tries < MAX_TRIES ? t + RETRY_MINUTES[tries - 1] * 60 : null;
  await db.prepare("UPDATE bluesky_posts SET status='failed',error=?,attempts=?,next_try_at=? WHERE id=?")
    .bind(`Bluesky said ${said(r)}`.slice(0, 300), tries, again, id).run();
  await patchState(db, slow ? {pause: {until, why: 'Bluesky asked LarkPoint to slow down.'}, last: {at: t, ok: false}} : {last: {at: t, ok: false}});
  return {posted: 0, why: slow ? 'slowed down' : 'failed'};
}
// The sign-in didn't work: a refused password stops automatic posting until Resume; "slow down" pauses it; anything
// else (no answer) is tried again at the next run. No row was claimed yet.
async function stopped(db, auth, t) {
  const r = auth.fail;
  if (r.status === 429) {
    const until = Math.max(t + 60, Math.min(t + 86400, r.reset || (r.after ? t + r.after : t + 900)));
    await patchState(db, {pause: {until, why: 'Bluesky asked LarkPoint to slow down signing in.'}, last: {at: t, ok: false}});
    return {posted: 0, why: 'slowed down'};
  }
  if (auth.halt) {
    await db.prepare('DELETE FROM app_state WHERE key=?').bind(SESSION_KEY).run();
    await patchState(db, {halt: {at: t, why: signInProblem(r)}, last: {at: t, ok: false}});
    return {posted: 0, why: 'stopped'};
  }
  await patchState(db, {last: {at: t, ok: false}});
  return {posted: 0, why: 'no answer'};
}

// ---- Ko-fi posts (kofiposts.js). Today's plan is picked at the day's first run (or the first look in Review), leaning on
// the account's engagement by hour from its public feed, and kept, so it never changes during the day. Each post is a
// row like any other ('about', ref kofi:<day>:<slot>), so it goes out once, and its gap counts for the next story.
const kept = async (db, key) => { try { return JSON.parse((await db.prepare('SELECT value FROM app_state WHERE key=?').bind(key).first())?.value || 'null'); } catch { return null; } };
async function kofiPlan(env, db, t, fetchFn) {
  const settings = kofiSettings(await kept(db, KOFI_KEY)), {day} = pacific(t);
  const today = await kept(db, KOFI_DAY_KEY);
  if (today?.day === day && today.mode === settings.mode && JSON.stringify(today.windows) === JSON.stringify(settings.windows))
    return {settings, day, plan: today.plan, weighted: Boolean(today.weighted)};
  if (settings.mode === 'off') return {settings, day, plan: [], weighted: false};
  const feed = fetchFn && account(env) ? await call(fetchFn, publicApi(env), 'app.bsky.feed.getAuthorFeed',
    {query: {actor: account(env), limit: FEED_LIMIT, filter: 'posts_no_replies'}}) : null;
  const weights = feed?.ok ? engagementByHour(feed.data?.feed) : null;
  const plan = planDay(day, settings, weights);
  await db.prepare('INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .bind(KOFI_DAY_KEY, JSON.stringify({day, mode: settings.mode, windows: settings.windows, plan, weighted: Boolean(weights)})).run();
  return {settings, day, plan, weighted: Boolean(weights)};
}
// The day's next Ko-fi post whose time has come (and whose window, give or take KOFI_LATE, hasn't passed), or a failed
// try of one whose next try is due. Null otherwise.
async function kofiDue(db, t, {day, plan}, member) {
  const {minute} = pacific(t);
  for (const p of plan) {
    if (p === member?.time) continue;   // today's membership post has this time
    if (minute < p.minute || minute > p.end + KOFI_LATE) continue;
    const ref = `kofi:${day}:${p.slot}`;
    const row = await db.prepare("SELECT id,status,next_try_at,text,rkey,attempts FROM bluesky_posts WHERE kind='about' AND ref=? AND lang='en'").bind(ref).first();
    if (!row || (row.status === 'failed' && row.next_try_at && row.next_try_at <= t)) return {ref, day, row};
  }
  return null;
}
const kofiBody = text => String(text).endsWith('\n\n' + KOFI_URL) ? String(text).slice(0, -(KOFI_URL.length + 2)) : String(text);
async function sendKofi(env, db, {ref, day, row}, t, fetchFn, next) {
  const auth = await signIn(env, db, fetchFn, t);
  if (auth.fail) return stopped(db, auth, t);
  const session = auth.session, pds = session.pds || service(env);
  let id, text = row?.text, rkey = row?.rkey;
  if (row) {
    id = (await db.prepare("UPDATE bluesky_posts SET status='sending',tried_at=? WHERE id=? AND status='failed' RETURNING id").bind(t, row.id).first())?.id;
  } else {
    // Wording not used in the last 2 weeks, and never the same as today's other post.
    const used = (await db.prepare("SELECT ref,text FROM bluesky_posts WHERE kind='about' AND ref LIKE 'kofi:%' AND created_at>?")
      .bind(t - KOFI_NO_REPEAT_DAYS * 86400).all()).results;
    text = kofiText(pickText(used.map(u => kofiBody(u.text)), used.filter(u => u.ref.startsWith(`kofi:${day}:`)).map(u => kofiBody(u.text))));
    rkey = recordKey(t * 1e6 + Math.floor(Math.random() * 1e6));
    id = (await db.prepare(`INSERT INTO bluesky_posts(kind,ref,lang,title,text,status,how,rkey,tried_at,created_at) VALUES('about',?,'en','Ko-fi',?,'sending','auto',?,?,?)
      ON CONFLICT(kind,ref,lang) DO NOTHING RETURNING id`).bind(ref, text, rkey, t, t).first())?.id;
  }
  if (!id) return {posted: 0, why: 'taken'};
  if (row) {
    const check = await call(fetchFn, pds, 'com.atproto.repo.getRecord', {query: {repo: session.did, collection: POST, rkey}});
    if (check.ok && check.data?.uri) return posted(db, id, check.data.uri, t, {found: true, wait: next});
    if (!(check.status === 404 || (check.status === 400 && check.error === 'RecordNotFound'))) return failed(db, id, check, t, row.attempts);
  }
  // The card: Ko-fi's own title, description and picture, as Bluesky's card service reads them (kofiposts.js).
  const card = await kofiCard(fetchFn);
  const blob = card.image && await call(fetchFn, pds, 'com.atproto.repo.uploadBlob', {method: 'POST', token: session.accessJwt, bytes: card.image.data, type: card.image.type});
  const record = kofiRecord({text, title: card.title, description: card.description, thumb: blob?.ok ? blob.data?.blob : null, createdAt: new Date(t * 1000).toISOString()});
  const r = await call(fetchFn, pds, 'com.atproto.repo.createRecord', {method: 'POST', token: session.accessJwt, json: {repo: session.did, collection: POST, rkey, record}});
  if (r.ok && r.data?.uri) return {...await posted(db, id, r.data.uri, t, {wait: next}), why: 'ko-fi'};
  if (r.status === 401 || ['ExpiredToken', 'InvalidToken'].includes(r.error)) await db.prepare('DELETE FROM app_state WHERE key=?').bind(SESSION_KEY).run();
  return failed(db, id, r, t, row ? row.attempts : 0);
}

// ---- Membership posts (memberposts.js). Today's {day, ref, time}, if they're on and today is one's day; null otherwise.
const lastMember = async db => (await db.prepare("SELECT ref FROM bluesky_posts WHERE kind='about' AND ref LIKE 'member:%' ORDER BY ref DESC LIMIT 1").first())?.ref.slice(7) || null;
async function memberToday(db, t, plan) {
  if (!memberSettings(await kept(db, MEMBER_KEY)).on) return null;
  const {day} = pacific(t);
  return memberDay(day, await lastMember(db)) ? {day, ref: memberRef(day), time: memberTime(day, plan)} : null;
}
// It, once its time has come (or a failed try's next one has), and never within 4 hours of a Ko-fi post, even on the day
// they're turned on. The next of the five: as many have gone out before it.
async function memberDue(db, t, {ref, time}, base) {
  const {minute} = pacific(t);
  if (minute < time.minute || minute > time.end + KOFI_LATE) return null;
  const row = await db.prepare("SELECT id,text,rkey,attempts,status,next_try_at FROM bluesky_posts WHERE kind='about' AND ref=? AND lang='en'").bind(ref).first();
  if (row) return row.status === 'failed' && row.next_try_at && row.next_try_at <= t ? {ref, row, text: row.text} : null;
  if (await db.prepare("SELECT 1 AS yes FROM bluesky_posts WHERE kind='about' AND ref LIKE 'kofi:%' AND posted_at>? LIMIT 1").bind(t - KOFI_APART * 60).first()) return null;
  const sent = (await db.prepare("SELECT COUNT(*) AS n FROM bluesky_posts WHERE kind='about' AND ref LIKE 'member:%' AND status='posted'").first()).n;
  return {ref, row: null, text: memberText(MEMBER_POSTS[sent % MEMBER_POSTS.length], base)};
}

// ---- The daily Discord post (inviteposts.js). Its time today, away from the Ko-fi, membership and map posts, or null.
async function inviteToday(db, {day, plan}, member) {
  const map = isSunday(day) && mapPostSettings(await kept(db, MAP_POST_KEY)).on;
  return inviteTime(day, [...plan.map(p => p.minute), ...(member ? [member.time.minute] : []), ...(map ? [MAP_POST_FROM] : [])]);
}
// It, once its time has come (or a failed try's next one has), and never within an hour of another post about the site,
// in case one of those was late. An invite Discord doesn't know any more isn't posted: Review says so, and the next day
// it's asked about again. No clear answer from Discord is no reason to hold the post back.
async function inviteDue(env, db, t, today, member, fetchFn, random) {
  const {on, url, dead} = inviteSettings(await kept(db, INVITE_KEY)), {day} = today;
  if (!on || dead?.day === day) return null;
  const time = await inviteToday(db, today, member), {minute} = pacific(t), ref = inviteRef(day);
  if (!time || minute < time.minute || minute > time.end) return null;
  const row = await db.prepare("SELECT id,text,rkey,attempts,status,next_try_at FROM bluesky_posts WHERE kind='about' AND ref=? AND lang='en'").bind(ref).first();
  // A failed try keeps its words, so it keeps the link in them too.
  if (row) return row.status === 'failed' && row.next_try_at && row.next_try_at <= t ? {ref, row, text: row.text, url: inviteUrl(row.text.split('\n\n').pop())} : null;
  if (await db.prepare("SELECT 1 AS yes FROM bluesky_posts WHERE kind='about' AND posted_at>? LIMIT 1").bind(t - INVITE_NEAR * 60).first()) return null;
  const gone = (await inviteCheck(env, url, fetchFn))?.dead;
  if (gone || dead) {
    await db.prepare("UPDATE app_state SET value=json_patch(value,?) WHERE key=? AND coalesce(json_extract(value,'$.url'),?)=?")
      .bind(JSON.stringify({dead: gone ? {day, at: t} : null}), INVITE_KEY, url, url).run();
  }
  if (gone) return null;
  const used = (await db.prepare("SELECT text FROM bluesky_posts WHERE kind='about' AND ref LIKE 'discord:%' AND created_at>?").bind(t - KOFI_NO_REPEAT_DAYS * 86400).all()).results;
  return {ref, row: null, url, text: inviteText(pickText(used.map(u => inviteBody(u.text)), [], random, invitePool(await inviteChannels(db, t))), url)};
}

// ---- The weekly map post (mapposts.js): on Sundays from 2 PM Pacific once the owner turns it on in Review, where the
// past week's stories happened (maps.js mapData for that week), linking the map at that week. One a week; a failed try
// goes again at its time, like the others.
async function mapPostDue(env, db, t, base) {
  const day = mapPostDay(t);
  if (!day || !mapPostSettings(await kept(db, MAP_POST_KEY)).on) return null;
  const ref = mapPostRef(day);
  const row = await db.prepare("SELECT id,text,rkey,attempts,status,next_try_at FROM bluesky_posts WHERE kind='about' AND ref=? AND lang='en'").bind(ref).first();
  if (row) return row.status === 'failed' && row.next_try_at && row.next_try_at <= t ? {ref, day, row} : null;
  const week = mapPostWeek(day), data = await mapData(env, {when: 'range', ...week, t, shard: assetShard(env)});
  const text = mapPostText({stories: data.counts.stories, placed: data.counts.placed, top: busiestPlaces(data)}, mapPostUrl(base, week));
  return text ? {ref, day, row: null, text} : null;
}
const sendMapPost = (env, db, {day, ...item}, t, fetchFn, next, base) =>
  sendSitePost(env, db, {...item, url: mapPostUrl(base, mapPostWeek(day)), card: MAP_CARD, why: 'map post'}, t, fetchFn, next, base);
// Sends a post about a page of the site (the map post, a membership post) or the Discord server: ref, its text, the
// address it links, and a card with a title, a line and the site-wide picture. why: what the run reports. via: what the
// link says about where the visitor came from (?via=); null leaves an address that isn't LarkPoint's alone.
async function sendSitePost(env, db, {ref, row, text, url, card, why, via = 'bsky'}, t, fetchFn, next, base) {
  const auth = await signIn(env, db, fetchFn, t);
  if (auth.fail) return stopped(db, auth, t);
  const session = auth.session, pds = session.pds || service(env);
  let id, rkey = row?.rkey;
  if (row) {
    text = row.text;
    id = (await db.prepare("UPDATE bluesky_posts SET status='sending',tried_at=? WHERE id=? AND status='failed' RETURNING id").bind(t, row.id).first())?.id;
  } else {
    rkey = recordKey(t * 1e6 + Math.floor(Math.random() * 1e6));
    id = (await db.prepare(`INSERT INTO bluesky_posts(kind,ref,lang,title,text,status,how,rkey,tried_at,created_at) VALUES('about',?,'en',?,?,'sending','auto',?,?,?)
      ON CONFLICT(kind,ref,lang) DO NOTHING RETURNING id`).bind(ref, card.title, text, rkey, t, t).first())?.id;
  }
  if (!id) return {posted: 0, why: 'taken'};
  if (row) {
    const check = await call(fetchFn, pds, 'com.atproto.repo.getRecord', {query: {repo: session.did, collection: POST, rkey}});
    if (check.ok && check.data?.uri) return posted(db, id, check.data.uri, t, {found: true, wait: next});
    if (!(check.status === 404 || (check.status === 400 && check.error === 'RecordNotFound'))) return failed(db, id, check, t, row.attempts);
  }
  const image = await siteImage(env, base);
  const blob = image && await call(fetchFn, pds, 'com.atproto.repo.uploadBlob', {method: 'POST', token: session.accessJwt, bytes: image.data, type: image.type});
  const record = postRecord({text, url, title: card.title, description: card.description, thumb: blob?.ok ? blob.data?.blob : null,
    createdAt: new Date(t * 1000).toISOString(), via});
  const r = await call(fetchFn, pds, 'com.atproto.repo.createRecord', {method: 'POST', token: session.accessJwt, json: {repo: session.did, collection: POST, rkey, record}});
  if (r.ok && r.data?.uri) return {...await posted(db, id, r.data.uri, t, {wait: next}), why};
  if (r.status === 401 || ['ExpiredToken', 'InvalidToken'].includes(r.error)) await db.prepare('DELETE FROM app_state WHERE key=?').bind(SESSION_KEY).run();
  return failed(db, id, r, t, row ? row.attempts : 0);
}

// ---- Language posts. Once a story's translations are approved (translations.js) and none of its translations still waits
// for a decision, its Spanish, Portuguese and Chinese versions go out in one run, one right after another, in that order:
// each says it's a Claude translation and links that language's page. LANG_START_KEY is when this began (the first run
// after it went live), so translations approved before then don't all go out at once.
export const LANG_START_KEY = 'bluesky:langs-since';
const LANG_DUE_SQL = `SELECT s.id,s.title,s.summary,s.unclear,s.facts FROM stories s WHERE ${PUBLIC}
  AND EXISTS (SELECT 1 FROM story_translations x WHERE x.story_id=s.id AND x.status='published' AND x.reviewed_at>?
    AND NOT EXISTS (SELECT 1 FROM bluesky_posts b WHERE b.kind='story' AND b.ref=CAST(s.id AS TEXT) AND b.lang=x.lang
      AND NOT (b.status='failed' AND b.next_try_at<=?)))
  AND NOT EXISTS (SELECT 1 FROM story_translations p WHERE p.story_id=s.id AND p.status='pending')
  ORDER BY (SELECT max(y.reviewed_at) FROM story_translations y WHERE y.story_id=s.id AND y.status='published') DESC,s.id DESC LIMIT 20`;
async function langsDue(db, t) {
  const since = Number((await db.prepare('SELECT value FROM app_state WHERE key=?').bind(LANG_START_KEY).first())?.value) || 0;
  if (!since) {
    await db.prepare('INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING').bind(LANG_START_KEY, String(t)).run();
    return null;
  }
  // The newest approvals first. A translation that no longer matches its English story (the story was edited) is left out.
  for (const story of (await db.prepare(LANG_DUE_SQL).bind(since, t).all()).results) {
    const langs = [];
    for (const lang of LANG_POSTS) {
      const row = await db.prepare("SELECT id,status,next_try_at,text,rkey,attempts FROM bluesky_posts WHERE kind='story' AND ref=? AND lang=?").bind(String(story.id), lang).first();
      if (row && !(row.status === 'failed' && row.next_try_at && row.next_try_at <= t)) continue;
      const tr = await storyTranslation(db, story, lang);
      if (tr) langs.push({lang, tr, row});
    }
    if (langs.length) return {story, langs};
  }
  return null;
}
// The language posts' cards use the site-wide picture (siteImage): the story's own share picture has its English headline on it.
async function sendLangs(env, db, {story, langs}, t, fetchFn, next, base) {
  const auth = await signIn(env, db, fetchFn, t);
  if (auth.fail) return stopped(db, auth, t);
  const session = auth.session, pds = session.pds || service(env);
  let thumb, sent = 0, last = {posted: 0, why: 'taken'};
  for (const {lang, tr, row} of langs) {
    const url = langUrl(base, story.id, lang), text = row?.text || langPostText(tr.title, url, lang);
    const rkey = row?.rkey || recordKey(t * 1e6 + Math.floor(Math.random() * 1e6));
    const id = (row
      ? await db.prepare("UPDATE bluesky_posts SET status='sending',tried_at=? WHERE id=? AND status='failed' RETURNING id").bind(t, row.id).first()
      : await db.prepare(`INSERT INTO bluesky_posts(kind,ref,lang,title,text,status,how,rkey,tried_at,created_at) VALUES('story',?,?,?,?,'sending','auto',?,?,?)
          ON CONFLICT(kind,ref,lang) DO NOTHING RETURNING id`).bind(String(story.id), lang, tr.title, text, rkey, t, t).first())?.id;
    if (!id) continue;
    if (row) {
      const check = await call(fetchFn, pds, 'com.atproto.repo.getRecord', {query: {repo: session.did, collection: POST, rkey}});
      if (check.ok && check.data?.uri) { await posted(db, id, check.data.uri, t, {found: true, wait: next}); sent++; continue; }
      if (!(check.status === 404 || (check.status === 400 && check.error === 'RecordNotFound'))) { last = await failed(db, id, check, t, row.attempts); break; }
    }
    if (thumb === undefined) {
      const image = await siteImage(env, base);
      const blob = image && await call(fetchFn, pds, 'com.atproto.repo.uploadBlob', {method: 'POST', token: session.accessJwt, bytes: image.data, type: image.type});
      thumb = blob?.ok ? blob.data?.blob : null;
    }
    const record = postRecord({text, url, title: tr.title, description: lead(tr.summary || ''), thumb, lang, createdAt: new Date(t * 1000).toISOString(), via: 'bsky'});
    const r = await call(fetchFn, pds, 'com.atproto.repo.createRecord', {method: 'POST', token: session.accessJwt, json: {repo: session.did, collection: POST, rkey, record}});
    if (r.ok && r.data?.uri) { await posted(db, id, r.data.uri, t, {wait: next}); sent++; continue; }
    if (r.status === 401 || ['ExpiredToken', 'InvalidToken'].includes(r.error)) await db.prepare('DELETE FROM app_state WHERE key=?').bind(SESSION_KEY).run();
    last = await failed(db, id, r, t, row ? row.attempts : 0);
    break;   // the rest go at a later run (a "slow down" pauses everything anyway)
  }
  return sent ? {posted: sent, why: 'languages'} : last;
}

// ---- Year in Feathers (yearposts.js): its English, Spanish, Portuguese and Chinese posts in one run, in that order,
// each linking its language's page. The English card has the year's own picture (its words are English, like the
// story pictures); the others have the site-wide one.
async function sendYear(env, db, langs, t, fetchFn, next, base) {
  const auth = await signIn(env, db, fetchFn, t);
  if (auth.fail) return stopped(db, auth, t);
  const session = auth.session, pds = session.pds || service(env), thumbs = {};
  let sent = 0, last = {posted: 0, why: 'taken'};
  for (const {lang, row} of langs) {
    const url = yearUrl(base, lang), text = row?.text || yearPostText(lang, url), {title, description} = YEAR_CARD_TEXT[lang];
    const rkey = row?.rkey || recordKey(t * 1e6 + Math.floor(Math.random() * 1e6));
    const id = (row
      ? await db.prepare("UPDATE bluesky_posts SET status='sending',tried_at=? WHERE id=? AND status='failed' RETURNING id").bind(t, row.id).first()
      : await db.prepare(`INSERT INTO bluesky_posts(kind,ref,lang,title,text,status,how,rkey,tried_at,created_at) VALUES('about',?,?,?,?,'sending','auto',?,?,?)
          ON CONFLICT(kind,ref,lang) DO NOTHING RETURNING id`).bind(YEAR_POST_REF, lang, title, text, rkey, t, t).first())?.id;
    if (!id) continue;
    if (row) {
      const check = await call(fetchFn, pds, 'com.atproto.repo.getRecord', {query: {repo: session.did, collection: POST, rkey}});
      if (check.ok && check.data?.uri) { await posted(db, id, check.data.uri, t, {found: true, wait: next}); sent++; continue; }
      if (!(check.status === 404 || (check.status === 400 && check.error === 'RecordNotFound'))) { last = await failed(db, id, check, t, row.attempts); break; }
    }
    const kind = lang === 'en' ? 'year' : 'site';
    if (!(kind in thumbs)) {
      const image = kind === 'year' ? await cardsImage(env, base, YEAR_CARD_PATH) : await siteImage(env, base);
      const blob = image && await call(fetchFn, pds, 'com.atproto.repo.uploadBlob', {method: 'POST', token: session.accessJwt, bytes: image.data, type: image.type});
      thumbs[kind] = blob?.ok ? blob.data?.blob : null;
    }
    const record = postRecord({text, url, title, description, thumb: thumbs[kind], lang, createdAt: new Date(t * 1000).toISOString(), via: 'bsky'});
    const r = await call(fetchFn, pds, 'com.atproto.repo.createRecord', {method: 'POST', token: session.accessJwt, json: {repo: session.did, collection: POST, rkey, record}});
    if (r.ok && r.data?.uri) { await posted(db, id, r.data.uri, t, {wait: next}); sent++; continue; }
    if (r.status === 401 || ['ExpiredToken', 'InvalidToken'].includes(r.error)) await db.prepare('DELETE FROM app_state WHERE key=?').bind(SESSION_KEY).run();
    last = await failed(db, id, r, t, row ? row.attempts : 0);
    break;   // the rest wait for this one, so they always go out in order
  }
  return sent ? {posted: sent, why: 'year in feathers'} : last;
}

// ---- Review: the switch, the gap and Retry.
export async function blueskyAutoView(env, t = now(), {fetchFn = fetch} = {}) {
  const {since, gap, state} = await settings(env.DB);
  const missing = [['BLUESKY_IDENTIFIER', account(env)], ['BLUESKY_APP_PASSWORD', appPassword(env)], ['SITE_HOST', env.SITE_HOST]]
    .filter(([, value]) => !value).map(([name]) => name);
  // next: the story the next run sends (none: waiting for a story published after Resume); waiting: how many are lined up.
  let next = null, waiting = 0;
  if (since) {
    const fresh = [since, t - FRESH_HOURS * 3600];
    next = await env.DB.prepare(NEXT_SQL + ' LIMIT 1').bind(...fresh).first();
    if (next) waiting = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM (${NEXT_SQL})`).bind(...fresh).first()).n;
  }
  const today = await kofiPlan(env, env.DB, t, fetchFn), member = await memberToday(env.DB, t, today.plan);
  // shape: whether the secret looks like an app password (never the secret itself).
  return {ready: !missing.length, missing, shape: APP_PASSWORD_SHAPE.test(appPassword(env)), on: since, gap, gaps: GAPS,
    pause: state.pause?.until > t ? state.pause : null,
    halt: state.halt || null, last: state.last || null, handle: state.handle || null,
    next: next ? {id: next.id, title: next.title} : null, waiting, kofi: await kofiView(env.DB, t, today, member), langs: await langsView(env.DB, t),
    year: await yearView(env.DB, t), mapPost: await mapPostView(env.DB, t), members: await memberView(env.DB, t),
    discord: await inviteView(env.DB, t, today, member)};
}
// Membership posts for Review: on or off, the next one's day, the five posts and the latest ones.
async function memberView(db, t) {
  const {on} = memberSettings(await kept(db, MEMBER_KEY)), last = await lastMember(db), today = pacific(t), plan = (await kept(db, KOFI_DAY_KEY)) || {};
  const rows = (await db.prepare(`SELECT ref,text,status,link,posted_at,error FROM bluesky_posts WHERE kind='about' AND ref LIKE 'member:%'
    ORDER BY created_at DESC,id DESC LIMIT 8`).all()).results;
  return {on, every: MEMBER_EVERY, next: on ? memberNext(today, last, memberTime(today.day, plan.day === today.day ? plan.plan || [] : [])) : null, posts: MEMBER_POSTS,
    recent: rows.map(r => ({day: r.ref.slice(7), text: r.text, status: r.status, link: r.link, at: r.posted_at, error: r.error}))};
}
// The daily Discord post for Review: on or off, the invite (dead: when Discord last said it knows no such invite), today's
// time and how it went ('late': it's over and nothing went out), the texts and the latest ones.
async function inviteView(db, t, today, member) {
  const {on, url, dead} = inviteSettings(await kept(db, INVITE_KEY)), time = on ? await inviteToday(db, today, member) : null;
  const rows = (await db.prepare(`SELECT ref,text,status,link,posted_at,error FROM bluesky_posts WHERE kind='about' AND ref LIKE 'discord:%'
    ORDER BY created_at DESC,id DESC LIMIT 8`).all()).results;
  return {on, url, dead: dead?.at || null, posts: invitePool(await inviteChannels(db, t)),
    today: time && {time: clockText(time.minute), status: rows.find(r => r.ref === inviteRef(today.day))?.status || (pacific(t).minute > time.end ? 'late' : null)},
    recent: rows.map(r => ({day: r.ref.slice(8), text: r.text, status: r.status, link: r.link, at: r.posted_at, error: r.error}))};
}
// The weekly map post for Review: on or off, when the next one may go out, and the latest ones.
async function mapPostView(db, t) {
  const rows = (await db.prepare(`SELECT ref,text,status,link,posted_at,error FROM bluesky_posts WHERE kind='about' AND ref LIKE 'map:%'
    ORDER BY created_at DESC,id DESC LIMIT 8`).all()).results;
  return {on: mapPostSettings(await kept(db, MAP_POST_KEY)).on, next: mapPostNext(t),
    recent: rows.map(r => ({day: r.ref.slice(4), text: r.text, status: r.status, link: r.link, at: r.posted_at, error: r.error}))};
}
// Ko-fi posts for Review: the settings, today's times (Pacific) with how each went, and the last 2 weeks of posts.
async function kofiView(db, t, {settings: s, day, plan, weighted}, member) {
  const rows = (await db.prepare(`SELECT ref,text,status,link,posted_at,error FROM bluesky_posts WHERE kind='about' AND ref LIKE 'kofi:%'
    AND created_at>? ORDER BY created_at DESC,id DESC`).bind(t - KOFI_NO_REPEAT_DAYS * 86400).all()).results;
  return {mode: s.mode, windows: s.windows, windowText: s.windows.map(([a, b]) => `${clockText(a)} to ${clockText(b)}`), pool: KOFI_POOL.length, weighted,
    today: plan.map(p => {
      const row = rows.find(r => r.ref === `kofi:${day}:${p.slot}`);
      return {slot: p.slot, time: clockText(p.minute), at: pacificTime(day, p.minute), status: row?.status || null, link: row?.link || null, error: row?.error || null,
        ...(p === member?.time ? {member: true} : {})};
    }),
    recent: rows.map(r => ({day: r.ref.split(':')[1], text: r.text, status: r.status, link: r.link, at: r.posted_at, error: r.error}))};
}
// Language posts for Review: how many stories wait for theirs, and the latest ones.
async function langsView(db, t) {
  const since = Number((await db.prepare('SELECT value FROM app_state WHERE key=?').bind(LANG_START_KEY).first())?.value) || 0;
  const waiting = since ? (await db.prepare(`SELECT COUNT(*) AS n FROM (${LANG_DUE_SQL})`).bind(since, t).first()).n : 0;
  const recent = (await db.prepare(`SELECT ref,lang,title,status,link,posted_at,error FROM bluesky_posts WHERE kind='story' AND lang<>'en'
    ORDER BY created_at DESC,id DESC LIMIT 12`).all()).results;
  return {since, waiting, recent};
}
// POST /api/bluesky {action: one of AUTO_ACTIONS}. deps: json, error, ADMIN_CHECK and now from
// worker.js. Resume turns automatic posting on from this moment (and clears a stop); Pause turns it off; gap is the
// minutes between posts; Retry sends a failed post again at the next run; Check signs in once, right now, and says what
// Bluesky answered (it posts nothing). Every write re-checks admin access in the same statement.
export async function blueskyAutoAction(env, session, data, {json, error, ADMIN_CHECK, now: clock, fetchFn = fetch}) {
  if (!session?.admin) return error('Unlock admin access first.', 403);
  const db = env.DB, t = clock(), admin = [session.id, session.userId];
  const ended = () => error('Admin access ended. Unlock it again and retry.', 403);
  const upsert = (key, value) => db.prepare(`INSERT INTO app_state(key,value) SELECT ?,? WHERE 1=1${ADMIN_CHECK}
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`).bind(key, value, ...admin).run();
  if (data.action === 'resume') {
    if (!autoReady(env)) return error('Add BLUESKY_APP_PASSWORD in Cloudflare first (Review → Post to Bluesky says how).', 409);
    if (!(await upsert(ON_KEY, String(t))).meta.changes) return ended();
    await db.prepare(`UPDATE app_state SET value=json_patch(value,'{"halt":null}') WHERE key=?${ADMIN_CHECK}`).bind(STATE_KEY, ...admin).run();
    return json({ok: true, since: t});
  }
  if (data.action === 'pause') {
    await db.prepare(`DELETE FROM app_state WHERE key=?${ADMIN_CHECK}`).bind(ON_KEY, ...admin).run();
    const still = await db.prepare('SELECT 1 AS on_ FROM app_state WHERE key=?').bind(ON_KEY).first();
    return still ? ended() : json({ok: true});
  }
  if (data.action === 'gap') {
    const minutes = Number(data.minutes);
    if (!GAPS.includes(minutes)) return error('Choose one of the listed times.', 400);
    return (await upsert(GAP_KEY, String(minutes))).meta.changes ? json({ok: true}) : ended();
  }
  if (data.action === 'retry') {
    const key = ['story', String(data.ref ?? ''), 'en'];
    if (data.kind !== 'story' || data.lang !== 'en' || !/^[1-9]\d{0,11}$/.test(key[1])) return error('Choose a listed post.', 400);
    const changes = (await db.prepare(`UPDATE bluesky_posts SET next_try_at=?,error=? WHERE kind=? AND ref=? AND lang=? AND how='auto' AND status='failed'${ADMIN_CHECK}`)
      .bind(t, 'Waiting for the next run (every minute, after the gap).', ...key, ...admin).run()).meta.changes;
    if (changes) return json({ok: true});
    const row = await db.prepare('SELECT status FROM bluesky_posts WHERE kind=? AND ref=? AND lang=?').bind(...key).first();
    return row?.status === 'failed' ? ended() : error('Only a failed automatic post can be retried. Reload the page.', 409);
  }
  // Ko-fi posts: off, once or twice a day, and the two windows (kofiposts.js checks them).
  if (data.action === 'kofi') {
    const value = {mode: data.mode, windows: data.windows};
    const problem = kofiProblem(value);
    if (problem) return error(problem, 400);
    return (await upsert(KOFI_KEY, JSON.stringify(value))).meta.changes ? json({ok: true}) : ended();
  }
  // Membership posts: on or off (memberposts.js).
  if (data.action === 'members') {
    if (typeof data.on !== 'boolean') return error('Choose on or off.', 400);
    return (await upsert(MEMBER_KEY, JSON.stringify({on: data.on}))).meta.changes ? json({ok: true}) : ended();
  }
  // The weekly map post: on or off (mapposts.js).
  if (data.action === 'mappost') {
    if (typeof data.on !== 'boolean') return error('Choose on or off.', 400);
    return (await upsert(MAP_POST_KEY, JSON.stringify({on: data.on}))).meta.changes ? json({ok: true}) : ended();
  }
  // The daily Discord post: on or off, and the invite it links (inviteposts.js). It isn't switched on with an invite
  // Discord doesn't know. The answer says which server the invite opens and when it runs out, so Review can say so.
  if (data.action === 'discord') {
    if (typeof data.on !== 'boolean') return error('Choose on or off.', 400);
    // Switching off always works: without a proper link in the box, the last good one stays.
    const url = inviteUrl(data.url) || (data.on ? null : inviteSettings(await kept(db, INVITE_KEY)).url);
    if (!url) return error('Paste a Discord invite link, like https://discord.gg/abcd1234.', 400);
    const found = data.on ? await inviteCheck(env, url, fetchFn) : null;
    if (found?.dead) return error('Discord doesn\'t know that invite. It may have run out or been deleted. Make a new one that never expires, then paste it here.', 409);
    return (await upsert(INVITE_KEY, JSON.stringify({on: data.on, url}))).meta.changes ? json({ok: true, server: found?.server || null, expires: found?.expires || null}) : ended();
  }
  if (data.action === 'check') {
    if (!autoReady(env)) return error('Add BLUESKY_APP_PASSWORD in Cloudflare first (Review → Post to Bluesky says how).', 409);
    if (!await db.prepare(`SELECT 1 AS ok WHERE 1=1${ADMIN_CHECK}`).bind(...admin).first()) return ended();
    if (!await rateLimit(env, 'bluesky-check', CHECK_LIMIT, 600)) return error('Sign-in was checked several times just now. Try again in 10 minutes.', 429);
    const auth = await signIn(env, db, fetchFn, t, {fresh: true});
    if (auth.fail) return json({ok: false, why: auth.halt ? signInProblem(auth.fail) : auth.fail.status === 429
      ? `Bluesky asked LarkPoint to slow down signing in (${said(auth.fail)}). Try again later.` : `Bluesky didn't answer the sign-in (${said(auth.fail)}). Try again in a few minutes.`});
    // The same token posts go out with, tried on the account's own server.
    const me = await call(fetchFn, auth.session.pds || service(env), 'com.atproto.server.getSession', {token: auth.session.accessJwt});
    if (!me.ok) return json({ok: false, why: `The sign-in worked, but Bluesky didn't accept its token for posting (${said(me)}).`});
    return json({ok: true, handle: me.data?.handle || auth.session.handle || ''});
  }
  return error('Choose a listed action.', 400);
}
