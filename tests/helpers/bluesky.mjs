// The real tables and the automatic-posting run (blueskyauto.js), with a stand-in for Bluesky, its card service and
// Discord's public invite lookup. Used by kofiposts.test.mjs, inviteposts.test.mjs and xsite.test.mjs.
import {readFileSync, readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {Buffer} from 'node:buffer';
import {CARDYB, pacific} from '../../kofiposts.js';
import {blueskyRun, blueskyAutoAction, tokenExpiry} from '../../blueskyauto.js';

export const ROOT = new URL('../../', import.meta.url);
export const read = file => readFileSync(new URL(file, ROOT), 'utf8');
// The admin check every Review write carries, exactly as worker.js has it.
export const ADMIN_CHECK = /const ADMIN_CHECK = '([^']+)'/.exec(read('worker.js'))[1];
export const DID = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa', PASSWORD = 'abcd-efgh-ijkl-mnop', BASE = 'https://larkpointnews.com';
export const NOW = Math.floor(Date.now() / 1000);
export const pacificDay = back => pacific(NOW - back * 86400).day;

export function fakeBluesky() {
  const calls = [], records = new Map(), feed = [], access = new Set(), refresh = new Set();
  let clock = NOW, serial = 0;
  const it = {invite: 'ok', expires: null};
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const token = life => `${b64({alg: 'HS256'})}.${b64({sub: DID, exp: clock + life, n: ++serial})}.c2ln`;
  const reply = (status, body) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
  async function fetchFn(url, init = {}) {
    if (String(url).startsWith(CARDYB)) { calls.push({nsid: 'cardyb'}); return Response.json({title: 'Support YourPage ❤️',
      description: 'Become a supporter of YourPage today!', image: 'https://cardyb.bsky.app/v1/image?url=https%3A%2F%2Fstorage.ko-fi.com%2Fc.jpg'}); }
    // Discord's public lookup of an invite: known, unknown (dead), or no proper answer.
    if (String(url).startsWith('https://discord.com/api/v10/invites/')) {
      calls.push({nsid: 'invite', code: String(url).split('/').pop(), agent: init.headers?.['User-Agent'], at: clock});
      if (it.invite === 'down') throw new TypeError('fetch failed');
      return it.invite === 'dead' ? reply(404, {message: 'Unknown Invite', code: 10006}) : it.invite === 'busy' ? reply(429, {message: 'slow', retry_after: 5})
        : reply(200, {code: 'x', guild: {id: '1', name: 'Larkpoint NewsRoom'}, expires_at: it.expires || null});
    }
    if (String(url).startsWith('https://cardyb.bsky.app/v1/image')) return new Response(new Uint8Array([255, 216, 255, 224]), {headers: {'Content-Type': 'image/jpeg'}});
    const u = new URL(url), nsid = u.pathname.replace('/xrpc/', ''), auth = String(init.headers?.Authorization || '').replace(/^Bearer /, '');
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    calls.push({nsid, body, at: clock});
    const session = () => { const s = {did: DID, handle: 'larkpointnews.com', accessJwt: token(7200), refreshJwt: token(90 * 86400), active: true};
      access.add(s.accessJwt); refresh.add(s.refreshJwt); return s; };
    if (nsid === 'com.atproto.server.createSession') return body.password === PASSWORD ? reply(200, session()) : reply(401, {error: 'AuthenticationRequired'});
    // The kept session's access token lasts 2 hours; after that the run refreshes it.
    if (nsid === 'com.atproto.server.refreshSession') return refresh.delete(auth) ? reply(200, session()) : reply(400, {error: 'ExpiredToken'});
    const signedIn = access.has(auth) && tokenExpiry(auth) > clock;
    if (nsid === 'com.atproto.repo.uploadBlob') return signedIn ? reply(200, {blob: {$type: 'blob', ref: {$link: 'bafkreithumb'}, mimeType: init.headers['Content-Type'], size: body.length}}) : reply(401, {error: 'InvalidToken'});
    if (nsid === 'com.atproto.repo.createRecord') {
      if (!signedIn) return reply(401, {error: 'InvalidToken'});
      records.set(body.rkey, body.record);
      feed.unshift({post: {uri: `at://${DID}/app.bsky.feed.post/${body.rkey}`, record: body.record}});
      return reply(200, {uri: `at://${DID}/app.bsky.feed.post/${body.rkey}`, cid: 'bafyrei' + body.rkey});
    }
    if (nsid === 'com.atproto.repo.getRecord') {
      const rkey = u.searchParams.get('rkey');
      return records.has(rkey) ? reply(200, {uri: `at://${DID}/app.bsky.feed.post/${rkey}`, value: records.get(rkey)}) : reply(400, {error: 'RecordNotFound'});
    }
    if (nsid === 'app.bsky.feed.getAuthorFeed') return reply(200, {feed});
    return reply(501, {error: 'MethodNotImplemented'});
  }
  return Object.assign(it, {fetchFn, calls, records, feed, setClock(t) { clock = t; },
    posts: () => calls.filter(c => c.nsid === 'com.atproto.repo.createRecord').map(c => c.body.record)});
}
export function setup() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec(`DELETE FROM stories;
    INSERT INTO users(id,username,salt,verifier) VALUES('owner-0123456789','deskowner','s','v');
    INSERT INTO sessions(id,user_id,expires,admin_until) VALUES('admin-session','owner-0123456789',unixepoch()+3600,unixepoch()+600);`);
  const plain = r => r ? {...r} : null;
  const stmt = (sql, args = []) => ({sql, args, bind: (...a) => stmt(sql, a), first: async () => plain(db.prepare(sql).get(...args)),
    all: async () => ({results: db.prepare(sql).all(...args).map(plain)}), run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  const sky = fakeBluesky();
  const env = {DB: {prepare: sql => stmt(sql), batch: async list => list.map(s => ({results: db.prepare(s.sql).all(...s.args).map(plain)}))},
    SITE_HOST: 'larkpointnews.com', BLUESKY_IDENTIFIER: DID, BLUESKY_APP_PASSWORD: PASSWORD,
    CARDS: {fetch: async () => new Response(new Uint8Array([137, 80, 78, 71]), {headers: {'Content-Type': 'image/png'}})},
    ASSETS: {fetch: async () => new Response(new Uint8Array([255, 216, 255]), {headers: {'Content-Type': 'image/jpeg'}})}};
  const run = (t, random = () => 0) => { sky.setClock(t); return blueskyRun(env, {t, fetchFn: sky.fetchFn, random}); };
  const set = (key, value) => db.prepare('INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
  const story = (id, reviewed) => db.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,reviewed_at,created_at,removed,expires_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,0,?)`).run(id, 'Tech', `Story ${id} has a headline`, '2027-01-04', `The first sentence of story ${id}. Then more.`, 'Unclear.', '[]', 'published', reviewed, reviewed, NOW + 30 * 86400);
  const rows = sql => db.prepare(sql).all().map(plain);
  const json = (body, status = 200) => Response.json(body, {status}), error = (message, status) => json({error: message}, status);
  const act = async (data, session = {id: 'admin-session', userId: 'owner-0123456789', admin: true}) => {
    const res = await blueskyAutoAction(env, session, data, {json, error, ADMIN_CHECK, now: () => NOW, fetchFn: sky.fetchFn});
    return {status: res.status, ...await res.json()};
  };
  return {db, env, sky, run, set, story, rows, act};
}
