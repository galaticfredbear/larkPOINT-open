// Bluesky automatic posting (blueskyauto.js), against a stand-in for Bluesky: off until Resume and never older stories,
// one post per run with the gap, the session kept (encrypted) and refreshed, never the same story twice, a pause on
// "slow down" that lifts by itself, a stop on a refused password, stories already on the account found and skipped,
// and the Review switch. The database is an in-memory copy with every migration applied.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {blueskyRun, blueskyAutoView, blueskyAutoAction, syncFound, recordKey, postRecord, sealSession, openSession, tokenExpiry,
  ON_KEY, GAP_KEY, STATE_KEY, SESSION_KEY, GAPS, DEFAULT_GAP, CATCH_UP, CATCH_UP_SECONDS, pickWait, MAX_TRIES, STUCK_MINUTES, FRESH_HOURS, AUTO_ACTIONS, CHECK_LIMIT,
  appPassword, account, APP_PASSWORD_SHAPE} from '../blueskyauto.js';
import {blueskyView, graphemes, BSKY_LIMIT, shownUrl, storyPostText} from '../bluesky.js';
import {X_DRAFTS} from '../xdrafts.js';

const ROOT = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, ROOT), 'utf8');
const ADMIN_CHECK = /const ADMIN_CHECK = '([^']+)'/.exec(read('worker.js'))[1];
const DID = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const PASSWORD = 'abcd-efgh-ijkl-mnop';
// An hour ago: the stories these tests publish "later" are still in the past by the database's clock, which readers.js
// PUBLIC checks (a story is public once its go-live time has come, publishqueue.js).
const REAL = Math.floor(Date.now() / 1000) - 3600;
const BASE = 'https://larkpointnews.com';
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
const TID = /^[234567abcdefghij][234567abcdefghijklmnopqrstuvwxyz]{12}$/;

// ---- A stand-in for Bluesky: real tokens with an expiry, records kept by key, the account's feed, and answers that
// can be queued per method (a status, or a function for odd cases).
function fakeBluesky({password = PASSWORD} = {}) {
  const calls = [], records = new Map(), feed = [], queue = {}, access = new Set(), refresh = new Set();
  let clock = REAL, serial = 0;
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const token = (scope, life) => `${b64({alg: 'HS256', typ: 'at+jwt'})}.${b64({scope, sub: DID, exp: clock + life, n: ++serial})}.c2ln`;
  const session = () => {
    const s = {did: DID, handle: 'larkpointnews.com', accessJwt: token('access', 7200), refreshJwt: token('refresh', 90 * 86400), active: true,
      didDoc: {id: DID, service: [{id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example.test'}]}};
    access.add(s.accessJwt); refresh.add(s.refreshJwt);
    return s;
  };
  const reply = (status, body, headers = {}) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', ...headers}});
  const store = (rkey, record) => {
    records.set(rkey, record);
    feed.unshift({uri: `at://${DID}/app.bsky.feed.post/${rkey}`, author: {did: DID}, record});
  };
  async function fetchFn(url, init = {}) {
    const u = new URL(url), nsid = u.pathname.replace('/xrpc/', '');
    const auth = String(init.headers?.Authorization || '').replace(/^Bearer /, '');
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    calls.push({nsid, host: u.host, method: init.method || 'GET', auth, query: Object.fromEntries(u.searchParams), body,
      type: init.headers?.['Content-Type']});
    const queued = queue[nsid]?.shift();
    if (queued) return typeof queued === 'function' ? queued(body, {store, reply}) : reply(queued.status, queued.body || {}, queued.headers);
    if (nsid === 'com.atproto.server.createSession') return body.identifier === DID && body.password === password ? reply(200, session())
      : reply(401, {error: 'AuthenticationRequired', message: 'Invalid identifier or password'});
    if (nsid === 'com.atproto.server.refreshSession') {
      if (!refresh.delete(auth)) return reply(400, {error: 'ExpiredToken', message: 'Token has expired'});
      return reply(200, session());
    }
    const signedIn = access.has(auth) && tokenExpiry(auth) > clock;
    if (nsid === 'com.atproto.repo.uploadBlob') return signedIn ? reply(200, {blob: {$type: 'blob', ref: {$link: 'bafkreithumb'}, mimeType: init.headers['Content-Type'], size: body.length}})
      : reply(401, {error: 'InvalidToken', message: 'Bad token'});
    if (nsid === 'com.atproto.repo.createRecord') {
      if (!signedIn) return reply(401, {error: 'InvalidToken', message: 'Bad token'});
      if (records.has(body.rkey)) return reply(400, {error: 'InvalidRequest', message: 'Record already exists'});
      store(body.rkey, body.record);
      return reply(200, {uri: `at://${DID}/app.bsky.feed.post/${body.rkey}`, cid: 'bafyrei' + body.rkey});
    }
    if (nsid === 'com.atproto.repo.getRecord') {
      const rkey = u.searchParams.get('rkey');
      return records.has(rkey) ? reply(200, {uri: `at://${DID}/app.bsky.feed.post/${rkey}`, value: records.get(rkey)})
        : reply(400, {error: 'RecordNotFound', message: 'Could not locate record'});
    }
    if (nsid === 'app.bsky.feed.getAuthorFeed') return reply(200, {feed: feed.map(post => post.reason ? {post, reason: post.reason} : {post})});
    if (nsid === 'com.atproto.server.getSession') return signedIn ? reply(200, {did: DID, handle: 'larkpointnews.com', active: true})
      : reply(401, {error: 'InvalidToken', message: 'Bad token'});
    return reply(501, {error: 'MethodNotImplemented'});
  }
  return {fetchFn, calls, records, feed, queue, store, set now(t) { clock = t; },
    names: () => calls.map(c => c.nsid.split('.').pop()), clear: () => { calls.length = 0; }};
}

// ---- The database and the Worker's surroundings.
function database() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec('DELETE FROM stories');
  db.exec(`INSERT INTO users(id,username,salt,verifier) VALUES('owner-0123456789','deskowner','s','v');
    INSERT INTO sessions(id,user_id,expires,admin_until) VALUES('admin-session','owner-0123456789',unixepoch()+3600,unixepoch()+600),
      ('locked-session','owner-0123456789',unixepoch()+3600,0);`);
  return db;
}
function d1(db) {
  const plain = r => r ? {...r} : null;
  const stmt = (sql, args = []) => ({sql, args, bind: (...a) => stmt(sql, a),
    first: async () => plain(db.prepare(sql).get(...args)),
    all: async () => ({results: db.prepare(sql).all(...args).map(plain)}),
    run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  return {prepare: sql => stmt(sql), batch: async list => list.map(s => ({results: db.prepare(s.sql).all(...s.args).map(plain)}))};
}
const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
const error = (message, status) => json({error: message}, status);
const ADMIN = {id: 'admin-session', userId: 'owner-0123456789', admin: true};
let nextId = 500;
function setup({password = PASSWORD, bluesky = {}} = {}) {
  const db = database();
  const sky = fakeBluesky(bluesky);
  const cards = [];
  const env = {DB: d1(db), SITE_HOST: 'larkpointnews.com', BLUESKY_IDENTIFIER: DID, BLUESKY_APP_PASSWORD: password,
    CARDS: {fetch: async request => { cards.push(new URL(request.url).pathname); return new Response(PNG, {headers: {'Content-Type': 'image/png'}}); }},
    ASSETS: {fetch: async () => new Response(new Uint8Array([255, 216, 255]), {headers: {'Content-Type': 'image/jpeg'}})}};
  const story = ({reviewed, title, removed = 0} = {}) => {
    const id = nextId++;
    db.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,reviewed_at,created_at,removed,expires_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, 'Tech', title || `Story ${id} has a headline`, '2026-12-14',
      `The first sentence of story ${id} says what happened. Then more.`, 'Unclear.', '[]', 'published', reviewed, reviewed, removed, REAL + 30 * 86400);
    return id;
  };
  const run = (t, random) => { sky.now = t; return blueskyRun(env, {t, fetchFn: sky.fetchFn, ...(random ? {random} : {})}); };
  const act = async (data, session = ADMIN, t = REAL) => {
    sky.now = t;
    const res = await blueskyAutoAction(env, session, data, {json, error, ADMIN_CHECK, now: () => t, fetchFn: sky.fetchFn});
    return {status: res.status, body: await res.json()};
  };
  const row = ref => { const r = db.prepare("SELECT * FROM bluesky_posts WHERE kind='story' AND ref=?").get(String(ref)); return r ? {...r} : null; };
  const state = () => JSON.parse(db.prepare('SELECT value FROM app_state WHERE key=?').get(STATE_KEY)?.value || '{}');
  return {db, env, sky, cards, story, run, act, row, state};
}

test('bluesky auto: off until Resume, and while off it only reads the account\'s public posts', async () => {
  const {sky, story, run, env} = setup();
  story({reviewed: REAL - 60});
  assert.deepEqual(await run(REAL), {posted: 0, why: 'off'});
  assert.deepEqual(sky.names(), ['getAuthorFeed']);
  assert.equal(sky.calls[0].host, 'public.api.bsky.app');
  assert.equal(sky.calls[0].auth, '');
  assert.equal(sky.calls[0].query.actor, DID);
  const view = await blueskyAutoView(env, REAL);
  assert.equal(view.ready, true);
  assert.equal(view.on, 0);
  assert.equal(view.gap, DEFAULT_GAP);
  assert.deepEqual(view.gaps, GAPS);
});

test('bluesky auto: without the app password nothing signs in, and Review says what to add', async () => {
  const {sky, story, run, act, env} = setup({password: ''});
  story({reviewed: REAL - 60});
  assert.deepEqual(await run(REAL), {posted: 0, why: 'no app password'});
  assert.deepEqual(sky.names(), ['getAuthorFeed']);
  const view = await blueskyAutoView(env, REAL);
  assert.equal(view.ready, false);
  assert.deepEqual(view.missing, ['BLUESKY_APP_PASSWORD']);
  assert.equal((await act({action: 'resume'})).status, 409);
});

test('bluesky auto: after Resume, only stories published since then go out, oldest first, one per run, with the gap', async () => {
  const {db, sky, cards, story, run, act, row, state} = setup();
  const old = story({reviewed: REAL - 10, title: 'Published before Resume'});
  assert.equal((await act({action: 'resume'}, ADMIN, REAL)).status, 200);
  assert.equal((await act({action: 'gap', minutes: 20})).status, 200);
  assert.equal(db.prepare('SELECT value FROM app_state WHERE key=?').get(ON_KEY).value, String(REAL));
  const first = story({reviewed: REAL + 60, title: 'Café owners 🪶 say 加州 rules changed'});
  const second = story({reviewed: REAL + 120});
  const t1 = REAL + 300;
  assert.equal((await run(t1)).why, 'posted');
  assert.deepEqual(sky.names(), ['getAuthorFeed', 'createSession', 'uploadBlob', 'createRecord']);
  assert.deepEqual(cards, [`/og/story/${first}.png`]);
  const sent = sky.calls.at(-1).body, record = sent.record, url = `${BASE}/story/${first}`;
  assert.equal(sky.calls.at(-1).host, 'pds.example.test');   // the account's own server, from the sign-in answer
  assert.equal(sent.repo, DID);
  assert.equal(sent.collection, 'app.bsky.feed.post');
  assert.match(sent.rkey, TID);
  assert.equal(record.text, storyPostText({title: 'Café owners 🪶 say 加州 rules changed', summary: `The first sentence of story ${first} says what happened. Then more.`}, url));
  assert.ok(graphemes(record.text) <= BSKY_LIMIT);
  assert.deepEqual(record.langs, ['en']);
  assert.equal(record.createdAt, new Date(t1 * 1000).toISOString());
  // The link in the text is marked as a link, counted in UTF-8 bytes (the é, 🪶 and 加州 before it are several bytes each).
  const [facet] = record.facets;
  const utf8 = new TextEncoder().encode(record.text);
  assert.equal(new TextDecoder().decode(utf8.slice(facet.index.byteStart, facet.index.byteEnd)), shownUrl(url));
  // The link and the card carry ?via=bsky (arrivals.js counts the visit as Bluesky); the text shows the plain address.
  assert.deepEqual(facet.features, [{$type: 'app.bsky.richtext.facet#link', uri: url + '?via=bsky'}]);
  assert.equal(record.embed.external.uri, url + '?via=bsky');
  assert.ok(!record.text.includes('via='));
  assert.equal(record.embed.external.title, 'Café owners 🪶 say 加州 rules changed');
  assert.equal(record.embed.external.thumb.ref.$link, 'bafkreithumb');
  assert.equal(sky.calls[2].type, 'image/png');
  const posted = row(first);
  assert.equal(posted.status, 'posted');
  assert.equal(posted.how, 'auto');
  assert.equal(posted.attempts, 1);
  assert.equal(posted.uri, `at://${DID}/app.bsky.feed.post/${sent.rkey}`);
  assert.equal(posted.link, `https://bsky.app/profile/${DID}/post/${sent.rkey}`);
  assert.equal(posted.text, record.text);
  assert.deepEqual(state().last, {at: t1, ok: true});
  // The next run is inside the 20-minute gap; the one after that posts the second story.
  sky.clear();
  assert.equal((await run(t1 + 600)).why, 'gap');
  assert.deepEqual(sky.names(), ['getAuthorFeed']);
  assert.equal((await run(t1 + 1200)).why, 'posted');
  assert.equal(row(second).status, 'posted');
  assert.equal((await run(t1 + 2400)).why, 'nothing new');
  // The story from before Resume never goes out, and the session was signed in once for both posts.
  assert.equal(row(old), null);
  assert.equal(sky.calls.filter(c => c.nsid === 'com.atproto.server.createSession').length, 0);
  assert.equal(sky.records.size, 2);
});

test('bluesky auto: a longer gap from Review, and stories older than a day aren\'t posted automatically', async () => {
  const {story, run, act, row} = setup();
  await act({action: 'resume'}, ADMIN, REAL);
  assert.equal((await act({action: 'gap', minutes: 60})).status, 200);
  assert.equal((await act({action: 'gap', minutes: 25})).status, 400);
  const a = story({reviewed: REAL + 10}), b = story({reviewed: REAL + 20});
  assert.equal((await run(REAL + 60)).why, 'posted');
  assert.equal((await run(REAL + 60 + 1200)).why, 'gap');
  assert.equal((await run(REAL + 60 + 2400)).why, 'gap');
  assert.equal((await run(REAL + 60 + 3600)).why, 'posted');
  assert.equal(row(a).status, 'posted');
  assert.equal(row(b).status, 'posted');
  // A story published after Resume but more than a day ago (automatic posting was stopped meanwhile) stays for one tap.
  const stale = story({reviewed: REAL + 30});
  assert.equal((await run(REAL + 30 + FRESH_HOURS * 3600 + 60)).why, 'nothing new');
  assert.equal(row(stale), null);
});

test('bluesky auto: the session is kept encrypted, refreshed when its access token runs out, and signed in again only when needed', async () => {
  const {db, env, sky, story, run, act} = setup();
  await act({action: 'resume'}, ADMIN, REAL);
  story({reviewed: REAL + 10});
  await run(REAL + 60);
  const sealed = db.prepare('SELECT value FROM app_state WHERE key=?').get(SESSION_KEY).value;
  assert.match(sealed, /^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/);
  assert.doesNotMatch(sealed, /accessJwt|refreshJwt/);
  const kept = await openSession(env, sealed);
  assert.equal(kept.did, DID);
  assert.ok(!sealed.includes(kept.accessJwt) && !sealed.includes(kept.refreshJwt) && !sealed.includes(kept.accessJwt.split('.')[1]));
  assert.equal(kept.pds, 'https://pds.example.test');
  assert.equal(await openSession({...env, BLUESKY_APP_PASSWORD: 'another-app-pass'}, sealed), null);
  assert.equal(await openSession(env, 'v1.bad.data'), null);
  // Three hours later the access token (2 hours) has run out: the session is refreshed, not signed in again.
  story({reviewed: REAL + 20});
  sky.clear();
  assert.equal((await run(REAL + 3 * 3600)).why, 'posted');
  assert.deepEqual(sky.names(), ['getAuthorFeed', 'refreshSession', 'uploadBlob', 'createRecord']);
  // A refresh token that no longer works: a new sign-in.
  story({reviewed: REAL + 30});
  db.prepare('UPDATE app_state SET value=? WHERE key=?').run(await sealSession(env, {...kept, accessJwt: 'x.e30.y'}), SESSION_KEY);
  sky.clear();
  assert.equal((await run(REAL + 4 * 3600)).why, 'posted');
  assert.deepEqual(sky.names(), ['getAuthorFeed', 'refreshSession', 'createSession', 'uploadBlob', 'createRecord']);
});

test('bluesky auto: "slow down" pauses posting until Bluesky\'s reset time, then it goes on by itself', async () => {
  const {env, sky, story, run, act, row, state} = setup();
  await act({action: 'resume'}, ADMIN, REAL);
  const id = story({reviewed: REAL + 10});
  const t = REAL + 60, reset = t + 1800;
  sky.queue['com.atproto.repo.createRecord'] = [{status: 429, body: {error: 'RateLimitExceeded', message: 'Rate Limit Exceeded'}, headers: {'ratelimit-reset': String(reset)}}];
  assert.equal((await run(t)).why, 'slowed down');
  const waiting = row(id);
  assert.equal(waiting.status, 'failed');
  assert.equal(waiting.attempts, 0);              // "slow down" isn't counted as a try
  assert.equal(waiting.next_try_at, reset);
  assert.match(waiting.error, /429 RateLimitExceeded/);
  assert.equal(state().pause.until, reset);
  assert.equal((await blueskyAutoView(env, t + 60)).pause.until, reset);
  sky.clear();
  assert.equal((await run(t + 1200)).why, 'slowed down');
  assert.deepEqual(sky.names(), ['getAuthorFeed']);
  // After the reset: the same post, with the same record key, after checking it isn't there already.
  sky.clear();
  assert.equal((await run(reset + 60)).why, 'posted');
  assert.deepEqual(sky.names(), ['getAuthorFeed', 'getRecord', 'uploadBlob', 'createRecord']);
  assert.equal(sky.calls[3].body.rkey, waiting.rkey);
  assert.equal(row(id).status, 'posted');
  assert.equal((await blueskyAutoView(env, reset + 60)).pause, null);
});

test('bluesky auto: a try that may have gone through is checked first, so a story never goes out twice', async () => {
  const {db, sky, story, run, act, row} = setup();
  await act({action: 'resume'}, ADMIN, REAL);
  const id = story({reviewed: REAL + 10});
  // Bluesky keeps the post but the answer is lost (a 502 on the way back).
  sky.queue['com.atproto.repo.createRecord'] = [(body, {store, reply}) => { store(body.rkey, body.record); return reply(502, {error: 'UpstreamFailure'}); }];
  assert.equal((await run(REAL + 60)).why, 'failed');
  const failed = row(id);
  assert.equal(failed.attempts, 1);
  assert.equal(failed.next_try_at, REAL + 60 + 20 * 60);
  sky.clear();
  assert.equal((await run(REAL + 60 + 20 * 60)).why, 'nothing new');
  assert.deepEqual(sky.names(), ['getAuthorFeed']);   // the account's feed already shows it: marked posted, not sent again
  assert.deepEqual([row(id).status, row(id).how, row(id).attempts], ['posted', 'auto', 1]);
  assert.equal(sky.records.size, 1);
  // A try the Worker was cut off in the middle of, with the post not in the feed: checked on Bluesky, then marked posted.
  const cut = story({reviewed: REAL + 20}), rkey = recordKey((REAL + 30) * 1e6);
  db.prepare(`INSERT INTO bluesky_posts(kind,ref,lang,title,text,status,how,rkey,tried_at,created_at) VALUES('story',?,'en','t','x','sending','auto',?,?,?)`)
    .run(String(cut), rkey, REAL + 30, REAL + 30);
  sky.records.set(rkey, {text: 'x'});
  sky.clear();
  const later = REAL + 30 + STUCK_MINUTES * 60 + 2400;
  assert.equal((await run(later)).why, 'already there');
  assert.deepEqual(sky.names(), ['getAuthorFeed', 'getRecord']);   // the kept session is still good: no sign-in
  assert.deepEqual({status: row(cut).status, link: row(cut).link}, {status: 'posted', link: `https://bsky.app/profile/${DID}/post/${rkey}`});
  assert.equal(sky.records.size, 2);
});

test('bluesky auto: failures wait 20, then 60 minutes, stop after 3 tries, and Retry in Review sends one again', async () => {
  const {sky, story, run, act, row} = setup();
  await act({action: 'resume'}, ADMIN, REAL);
  const id = story({reviewed: REAL + 10});
  sky.queue['com.atproto.repo.createRecord'] = [{status: 503}, {status: 503}, {status: 503}];
  let t = REAL + 60;
  await run(t);
  assert.deepEqual([row(id).attempts, row(id).next_try_at], [1, t + 1200]);
  t += 1200; await run(t);
  assert.deepEqual([row(id).attempts, row(id).next_try_at], [2, t + 3600]);
  t += 3600; await run(t);
  assert.deepEqual([row(id).attempts, row(id).next_try_at, row(id).status], [MAX_TRIES, null, 'failed']);
  t += 7200;
  assert.equal((await run(t)).why, 'nothing new');
  // Retry: admin only, and only on a failed automatic post.
  assert.equal((await act({action: 'retry', kind: 'story', ref: String(id), lang: 'en'}, {...ADMIN, admin: false}, t)).status, 403);
  assert.equal((await act({action: 'retry', kind: 'story', ref: String(id), lang: 'en'}, {id: 'locked-session', userId: 'owner-0123456789', admin: true}, t)).status, 403);
  assert.equal((await act({action: 'retry', kind: 'story', ref: String(id), lang: 'en'}, ADMIN, t)).status, 200);
  assert.equal((await run(t + 60)).why, 'posted');
  assert.equal(row(id).status, 'posted');
  assert.equal(row(id).attempts, 4);
  assert.equal((await act({action: 'retry', kind: 'story', ref: String(id), lang: 'en'}, ADMIN, t)).status, 409);
  assert.equal((await act({action: 'retry', kind: 'about', ref: 'languages', lang: 'es'}, ADMIN, t)).status, 400);
});

test('bluesky auto: a refused app password stops automatic posting until Resume, without claiming a post', async () => {
  const {sky, story, run, act, row, state, env} = setup({bluesky: {password: 'the-right-one'}});
  await act({action: 'resume'}, ADMIN, REAL);
  const id = story({reviewed: REAL + 10});
  assert.equal((await run(REAL + 60)).why, 'stopped');
  assert.equal(row(id), null);
  assert.match(state().halt.why, /401 AuthenticationRequired: Invalid identifier or password.*BLUESKY_APP_PASSWORD/);
  const view = await blueskyAutoView(env, REAL + 60);
  assert.equal(view.halt.at, REAL + 60);
  sky.clear();
  assert.equal((await run(REAL + 1300)).why, 'stopped');
  assert.deepEqual(sky.names(), ['getAuthorFeed']);   // no new sign-in tries until the owner presses Resume
  assert.equal((await act({action: 'resume'}, ADMIN, REAL + 1400)).status, 200);
  assert.equal(state().halt, undefined);
  assert.equal((await blueskyAutoView(env, REAL + 1400)).on, REAL + 1400);
});

test('bluesky auto: stories already on the account are found, shown as found, and never posted again', async () => {
  const {db, env, sky, story, run, act, row} = setup();
  const byHand = story({reviewed: REAL - 600}), inText = story({reviewed: REAL - 500}), skipped = story({reviewed: REAL - 400});
  const elsewhere = story({reviewed: REAL - 300}), mine = story({reviewed: REAL - 200});
  db.prepare("INSERT INTO bluesky_posts(kind,ref,lang,status,how,created_at) VALUES('story',?,'en','skipped','tap',?)").run(String(skipped), REAL - 100);
  const zh = X_DRAFTS[0].zh;
  sky.feed.push(
    {uri: `at://${DID}/app.bsky.feed.post/3aaa`, record: {text: 'By hand', createdAt: new Date((REAL - 590) * 1000).toISOString(),
      embed: {$type: 'app.bsky.embed.external', external: {uri: `${BASE}/story/${byHand}`, title: 'x'}}}},
    {uri: `at://${DID}/app.bsky.feed.post/3aab`, record: {text: `Read it: larkpointnews.com/story/${inText}`, createdAt: new Date((REAL - 490) * 1000).toISOString()}},
    {uri: `at://${DID}/app.bsky.feed.post/3aac`, record: {text: 'x', createdAt: new Date((REAL - 390) * 1000).toISOString(),
      facets: [{features: [{$type: 'app.bsky.richtext.facet#link', uri: `https://larkpointnews.com/story/${skipped}`}]}]}},
    {uri: `at://${DID}/app.bsky.feed.post/3aad`, record: {text: zh, createdAt: new Date((REAL - 380) * 1000).toISOString()}},
    // Not LarkPoint's: another site's /story/ link, a story that doesn't exist, and a repost of someone else's post.
    {uri: `at://${DID}/app.bsky.feed.post/3aae`, record: {text: `example.com/story/${elsewhere} and notlarkpointnews.com/story/${elsewhere}`, createdAt: new Date().toISOString()}},
    {uri: `at://${DID}/app.bsky.feed.post/3aaf`, record: {text: 'larkpointnews.com/story/99999999', createdAt: new Date().toISOString()}},
    {uri: 'at://did:plc:someoneelse/app.bsky.feed.post/3aag', reason: {$type: 'app.bsky.feed.defs#reasonRepost'},
      record: {text: `larkpointnews.com/story/${mine}`, createdAt: new Date().toISOString()}});
  assert.deepEqual(await syncFound(env, {t: REAL, fetchFn: sky.fetchFn}), {ok: true, found: 4});
  assert.deepEqual(await syncFound(env, {t: REAL, fetchFn: sky.fetchFn}), {ok: true, found: 0});   // already logged: nothing written again
  for (const id of [byHand, inText, skipped]) assert.deepEqual([row(id).status, row(id).how], ['posted', 'found'], String(id));
  assert.equal(row(byHand).posted_at, REAL - 590);
  assert.equal(row(byHand).title, `Story ${byHand} has a headline`);
  assert.equal(row(byHand).link, `https://bsky.app/profile/${DID}/post/3aaa`);
  assert.equal(row(elsewhere), null);
  assert.equal(row(mine), null);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM bluesky_posts WHERE ref='99999999'").get().n, 0);
  // Review: found stories leave the one-tap list, and the Chinese post about LarkPoint shows as found.
  const view = await blueskyView(env, {base: BASE, t: REAL});
  assert.deepEqual(view.stories.map(s => s.id).sort(), [elsewhere, mine].sort());
  assert.deepEqual(view.about.posts.find(p => p.id === X_DRAFTS[0].id).marks.zh.how, 'found');
  // Automatic posting skips the found stories: the oldest story with no row goes out (after the gap from the found posts).
  await act({action: 'resume'}, ADMIN, REAL - 1000);
  await act({action: 'gap', minutes: 20});
  assert.equal((await run(REAL)).why, 'gap');
  sky.clear();
  assert.equal((await run(REAL + 1200)).why, 'posted');
  assert.deepEqual(sky.calls.filter(c => c.nsid === 'com.atproto.repo.createRecord').map(c => c.body.record.embed.external.uri), [`${BASE}/story/${elsewhere}?via=bsky`]);
});

test('bluesky auto: Resume, Pause and the gap need unlocked admin access, checked in the same statement', async () => {
  const {db, act, env} = setup();
  const stale = {id: 'locked-session', userId: 'owner-0123456789', admin: true};
  assert.equal((await act({action: 'resume'}, {...ADMIN, admin: false})).status, 403);
  assert.equal((await act({action: 'resume'}, stale)).status, 403);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM app_state WHERE key=?').get(ON_KEY).n, 0);
  assert.equal((await act({action: 'gap', minutes: 40}, stale)).status, 403);
  assert.equal((await act({action: 'gap', minutes: 40})).status, 200);
  assert.equal(db.prepare('SELECT value FROM app_state WHERE key=?').get(GAP_KEY).value, '40');
  assert.equal((await act({action: 'resume'})).status, 200);
  assert.equal((await act({action: 'pause'}, stale)).status, 403);
  assert.equal((await blueskyAutoView(env, REAL)).on, REAL);
  assert.equal((await act({action: 'pause'})).status, 200);
  assert.equal((await blueskyAutoView(env, REAL)).on, 0);
  assert.equal((await act({action: 'pause'})).status, 200);   // already off: fine
  assert.equal((await act({action: 'nonsense'})).status, 400);
  assert.deepEqual(AUTO_ACTIONS, ['resume', 'pause', 'gap', 'retry', 'check', 'kofi', 'members', 'mappost', 'discord']);
});

test('bluesky auto: Review shows the next story in line, or that it waits for one published after Resume', async () => {
  const {story, run, act, env} = setup();
  story({reviewed: REAL - 300, title: 'Approved five minutes before Resume'});
  assert.equal((await act({action: 'resume'}, ADMIN, REAL)).status, 200);
  // Dec 14, 2026: the owner pressed Resume 5 minutes after approving a batch, so nothing was in line and nothing went out.
  let view = await blueskyAutoView(env, REAL + 60);
  assert.equal(view.next, null);
  assert.equal(view.waiting, 0);
  assert.equal((await run(REAL + 60)).why, 'nothing new');
  const first = story({reviewed: REAL + 120, title: 'First after Resume'});
  const second = story({reviewed: REAL + 180});
  view = await blueskyAutoView(env, REAL + 240);
  assert.deepEqual(view.next, {id: first, title: 'First after Resume'});
  assert.equal(view.waiting, 2);
  assert.equal((await run(REAL + 300)).why, 'posted');
  view = await blueskyAutoView(env, REAL + 360);
  assert.equal(view.next.id, second);
  assert.equal(view.waiting, 1);
  assert.equal((await blueskyAutoView(env, REAL + 180 + FRESH_HOURS * 3600 + 60)).next, null);   // a day old: never by itself
  await act({action: 'pause'});
  assert.equal((await blueskyAutoView(env, REAL + 360)).next, null);   // off: nothing is in line
});

test('bluesky auto: record keys, link facets and token times', () => {
  assert.match(recordKey(), TID);
  assert.equal(recordKey(0, 0), '2222222222222');
  assert.ok(recordKey(1797224000e6, 5) < recordKey(1797224001e6, 0));   // later keys sort later
  const text = 'Ünïcödé 🪶 headline\n\nlarkpointnews.com/story/7';
  const record = postRecord({text, url: `${BASE}/story/7`, title: 'T', description: 'D', createdAt: '2026-12-14T00:00:00.000Z'});
  const utf8 = new TextEncoder().encode(text);
  const {byteStart, byteEnd} = record.facets[0].index;
  assert.equal(new TextDecoder().decode(utf8.slice(byteStart, byteEnd)), 'larkpointnews.com/story/7');
  assert.equal(record.embed.external.thumb, undefined);
  assert.deepEqual(postRecord({text: 'no link here', url: `${BASE}/story/7`, title: 'T', createdAt: 'x'}).facets, []);
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  assert.equal(tokenExpiry(`${b64({alg: 'HS256'})}.${b64({exp: 1797224000})}.sig`), 1797224000);
  assert.equal(tokenExpiry('not a token'), 0);
});

test('bluesky auto: wired into its own every-minute run and Review, within Workers Paid limits, with no secret in the code', () => {
  const worker = read('worker.js');
  assert.ok(worker.includes("const BLUESKY_CRON = '* * * * *';"));
  assert.match(worker, /if\(event\.cron===BLUESKY_CRON\) return ctx\.waitUntil\(blueskyRun\(env,\{t:Math\.floor\(\(event\.scheduledTime\|\|Date\.now\(\)\)\/1000\)\}\)/);
  // Only the every-minute run posts: the 20-minute run no longer calls it, so a minute where both fire can't post twice.
  assert.equal(worker.match(/blueskyRun\(env/g).length, 1);
  const notify = worker.slice(worker.indexOf('if(event.cron===NOTIFY_CRON)'), worker.indexOf('else ctx.waitUntil(Promise.all'));
  assert.ok(!notify.includes('blueskyRun'));
  assert.ok(worker.includes("if(path==='/api/bluesky') return (AUTO_ACTIONS.includes(data.action) ? blueskyAutoAction : blueskyAction)(env,session,data,{json,error,ADMIN_CHECK,now,base:siteBase(env,new URL(req.url))});"));
  assert.ok(worker.includes('auto:await blueskyAutoView(env,now())'));
  const config = JSON.parse(read('wrangler.json'));
  assert.equal(config.vars.BLUESKY_IDENTIFIER, '', 'no account of its own in this copy');
  assert.ok(config.triggers.crons.includes('*/20 * * * *'));
  assert.ok(config.triggers.crons.includes('* * * * *'));
  assert.ok(config.triggers.crons.length <= 5);   // Cloudflare's cron triggers per Worker
  assert.match(read('cards/wrangler.jsonc'), /"name": "larkpoint-cards"/);
  assert.ok(!('BLUESKY_APP_PASSWORD' in config.vars));
});

test('bluesky auto: a pasted secret with spaces, a line break, quotes or its name in front still signs in', async () => {
  for (const pasted of ['  abcd-efgh-ijkl-mnop\n', '"abcd-efgh-ijkl-mnop"', "BLUESKY_APP_PASSWORD='abcd-efgh-ijkl-mnop'", '"BLUESKY_APP_PASSWORD=abcd-efgh-ijkl-mnop"']) {
    const {sky, story, run, act, env} = setup({password: pasted, bluesky: {password: 'abcd-efgh-ijkl-mnop'}});
    assert.equal(appPassword(env), 'abcd-efgh-ijkl-mnop', JSON.stringify(pasted));
    await act({action: 'resume'}, ADMIN, REAL);
    story({reviewed: REAL + 10});
    assert.equal((await run(REAL + 60)).why, 'posted', JSON.stringify(pasted));
    assert.equal(sky.calls.find(c => c.nsid === 'com.atproto.server.createSession').body.password, 'abcd-efgh-ijkl-mnop');
  }
  assert.equal(account({BLUESKY_IDENTIFIER: ` ${DID}\n`}), DID);
  assert.ok(APP_PASSWORD_SHAPE.test('abcd-efgh-ijkl-mnop'));
  for (const wrong of ['my main password', 'abcd-efgh-ijkl', 'abcd efgh ijkl mnop']) assert.ok(!APP_PASSWORD_SHAPE.test(wrong), wrong);
});

test('bluesky auto: the main password (an emailed sign-in code) stops posting with a message that says so', async () => {
  const {sky, story, run, act, state, env} = setup({password: 'MyMainPassword1'});
  sky.queue['com.atproto.server.createSession'] = [{status: 401, body: {error: 'AuthFactorTokenRequired', message: 'A sign in code has been sent to your email address'}}];
  await act({action: 'resume'}, ADMIN, REAL);
  story({reviewed: REAL + 10});
  assert.equal((await run(REAL + 60)).why, 'stopped');
  assert.match(state().halt.why, /emailed a sign-in code.*main password.*Make an app password in Bluesky \(Settings → Privacy and security → App passwords\)/);
  // Review says the secret doesn't look like an app password, without ever showing it.
  const view = await blueskyAutoView(env, REAL + 60);
  assert.equal(view.shape, false);
  assert.ok(!JSON.stringify(view).includes('MyMainPassword1'));
  assert.equal((await blueskyAutoView(setup().env, REAL)).shape, true);
});

test('bluesky auto: Check sign-in signs in once, tries the posting token, and says what Bluesky answered', async () => {
  const {db, sky, act} = setup();
  const ok = await act({action: 'check'});
  assert.deepEqual(ok, {status: 200, body: {ok: true, handle: 'larkpointnews.com'}});
  assert.deepEqual(sky.names(), ['createSession', 'getSession']);
  assert.equal(sky.calls[1].host, 'pds.example.test');
  assert.ok(db.prepare('SELECT value FROM app_state WHERE key=?').get(SESSION_KEY).value.startsWith('v1.'));   // kept for the runs
  // A kept session doesn't count: the check always signs in again.
  sky.clear();
  await act({action: 'check'});
  assert.deepEqual(sky.names(), ['createSession', 'getSession']);
  // A wrong password, and a token the account's server turns down, each say what happened.
  const wrong = setup({bluesky: {password: 'something-else'}});
  assert.match((await wrong.act({action: 'check'})).body.why, /^Bluesky said the account or the password is wrong \(401 AuthenticationRequired/);
  const refused = setup();
  refused.sky.queue['com.atproto.server.getSession'] = [{status: 401, body: {error: 'InvalidToken', message: 'Token could not be verified'}}];
  assert.match((await refused.act({action: 'check'})).body.why, /The sign-in worked, but Bluesky didn't accept its token for posting \(401 InvalidToken/);
  // Admin only, with the secret set, and at most 5 checks every 10 minutes.
  assert.equal((await act({action: 'check'}, {...ADMIN, admin: false})).status, 403);
  assert.equal((await act({action: 'check'}, {id: 'locked-session', userId: 'owner-0123456789', admin: true})).status, 403);
  assert.equal((await setup({password: ''}).act({action: 'check'})).status, 409);
  const limited = setup();
  for (let i = 0; i < CHECK_LIMIT; i++) assert.equal((await limited.act({action: 'check'})).status, 200);
  assert.equal((await limited.act({action: 'check'})).status, 429);
  assert.match(read('public/app.js'), /const check = button\('Check sign-in',async \(\) => \{/);
});

test('bluesky auto: the default gap is a random 2 to 3 minutes, picked again after each post, and counts one-tap posts too', async () => {
  // Dec 20, 2026: the owner asked for 2 to 3 minutes instead of 3 to 5.
  assert.equal(DEFAULT_GAP, CATCH_UP);
  assert.equal(CATCH_UP, 2);
  assert.deepEqual(CATCH_UP_SECONDS, [120, 180]);
  assert.equal(GAPS[0], CATCH_UP);
  assert.deepEqual([pickWait(CATCH_UP, () => 0), pickWait(CATCH_UP, () => 0.5), pickWait(CATCH_UP, () => 1)], [120, 150, 180]);
  assert.equal(pickWait(20, () => 0.9), 1200);
  // Review's wording matches the range.
  assert.match(read('public/app.js'), /minutes === 2 \? '2 to 3 minutes'/);
  const {db, env, story, run, act, row, state} = setup();
  await act({action: 'resume'}, ADMIN, REAL);
  assert.equal((await blueskyAutoView(env, REAL)).gap, CATCH_UP);
  const ids = [1, 2, 3, 4, 5].map(n => story({reviewed: REAL + n}));
  // Runs every minute. The first post picks a 3-minute wait (random 1), the second a 2-minute one (random 0).
  let t = REAL + 60;
  assert.equal((await run(t, () => 1)).why, 'posted');
  assert.equal(state().wait, 180);
  for (const m of [1, 2]) assert.equal((await run(t + m * 60, () => 0)).why, 'gap', `minute ${m}`);
  assert.equal((await run(t + 180, () => 0)).why, 'posted');
  assert.equal(state().wait, 120);
  t += 180;
  assert.equal((await run(t + 60, () => 0.5)).why, 'gap');
  assert.equal((await run(t + 120, () => 0.5)).why, 'posted');
  // 2.5 minutes: within the 30 seconds allowed early, so it goes at the 2nd run.
  assert.equal(state().wait, 150);
  t += 120;
  assert.equal((await run(t + 60, () => 0.5)).why, 'gap');
  // A story marked posted in Review (one tap, or the catch-up script) restarts the wait, so the two never bunch up.
  db.prepare("INSERT INTO bluesky_posts(kind,ref,lang,title,text,status,how,created_at,posted_at) VALUES('story',?,'en','t','x','posted','tap',?,?)")
    .run(String(ids[3]), t + 90, t + 90);
  assert.equal((await run(t + 180, () => 0.5)).why, 'gap');
  assert.equal((await run(t + 240, () => 0.5)).why, 'posted');
  assert.deepEqual(ids.map(id => row(id)?.how), ['auto', 'auto', 'auto', 'tap', 'auto']);
  // An automatic post never goes out sooner than 2 minutes after the post before it, of any kind.
  const all = db.prepare("SELECT posted_at,how FROM bluesky_posts ORDER BY posted_at").all();
  for (let i = 1; i < all.length; i++) if (all[i].how === 'auto') assert.ok(all[i].posted_at - all[i - 1].posted_at >= 120, JSON.stringify(all));
  // A bad saved wait (from an older version, like 300 from the 3-to-5 days) falls back to 2.5 minutes.
  db.prepare("UPDATE app_state SET value=json_set(value,'$.wait',300) WHERE key=?").run(STATE_KEY);
  story({reviewed: REAL + 6});
  t += 240;
  assert.equal((await run(t + 60)).why, 'gap');
  assert.equal((await run(t + 120)).why, 'posted');
});

test('bluesky auto: a gap of 3 saved by the old 3-to-5-minute version reads as the new default', async () => {
  const {db, env, act} = setup();
  await act({action: 'resume'}, ADMIN, REAL);
  db.prepare("INSERT INTO app_state(key,value) VALUES(?,'3') ON CONFLICT(key) DO UPDATE SET value='3'").run(GAP_KEY);
  const view = await blueskyAutoView(env, REAL);
  assert.equal(view.gap, CATCH_UP);
  assert.ok(!view.gaps.includes(3), 'the old value is not offered');
  assert.equal((await act({action: 'gap', minutes: 3}, ADMIN, REAL)).status, 400);
  assert.equal((await act({action: 'gap', minutes: 20}, ADMIN, REAL)).status, 200);
  assert.equal((await blueskyAutoView(env, REAL)).gap, 20);
});
