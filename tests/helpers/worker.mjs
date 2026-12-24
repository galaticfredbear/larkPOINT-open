// The real Worker (worker.js) for tests: an in-memory copy of the database with every migration applied, the static files
// from public/, and stand-ins for the few things only Cloudflare has. READY is false on a Node without module hooks
// (before 22.15), where tests using this are skipped.
import * as modules from 'node:module';
import {createHash, randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

export const READY = typeof modules.registerHooks === 'function' && typeof modules.stripTypeScriptTypes === 'function';
const ROOT = new URL('../../', import.meta.url), HOME = 'https://larkpointnews.com';
const now = () => Math.floor(Date.now() / 1000);

let worker = null, asking = 0, log = null;
async function load() {
  if (worker) return worker;
  modules.registerHooks({
    resolve: (name, context, next) => (name === 'cloudflare:workers'
      ? {url: 'data:text/javascript,export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }', shortCircuit: true} : next(name, context)),
    load(url, context, next) {
      const text = () => readFileSync(fileURLToPath(url), 'utf8'), as = source => ({format: 'module', shortCircuit: true, source});
      if (/\.ts$/.test(url)) return as(modules.stripTypeScriptTypes(text()));
      if (/\.json$/.test(url)) return as('export default ' + text());
      if (/\.(?:html|css|txt|svg|py|ino|sh)$/.test(url)) return as('export default ' + JSON.stringify(text()));
      return next(url, context);
    }
  });
  return worker = (await import('../../worker.js')).default;
}
function d1(db) {
  const plain = r => (r ? {...r} : null);
  const statement = (sql, args = []) => {
    const all = () => ({results: db.prepare(sql).all(...args).map(plain), meta: {}});
    const run = () => ({results: [], meta: {changes: Number(db.prepare(sql).run(...args).changes)}});
    return {bind: (...a) => statement(sql, a), first: async () => plain(db.prepare(sql).get(...args)), all: async () => all(), run: async () => run(),
      now: () => (/^\s*(?:SELECT|WITH)\b|\bRETURNING\b/i.test(sql) ? all() : run())};
  };
  // A batch is one transaction, run in one go, so requests answered at the same time never meet inside one.
  return {prepare: sql => statement(sql), batch: async list => {
    db.exec('BEGIN');
    try {
      const out = list.map(s => s.now());
      db.exec('COMMIT');
      return out;
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }};
}

// A fresh site. ask(path, {session, body}) is one request to it (a POST when there's a body); signIn(name) makes the
// account if it's new and returns its session; the owner's account is OWNER, and {admin: true} unlocks its admin access.
export const OWNER = 'deskowner';
export async function site() {
  const {fetch} = await load();
  const db = new DatabaseSync(':memory:'), migrations = new URL('migrations/', ROOT);
  db.exec('PRAGMA foreign_keys=ON');
  for (const f of readdirSync(migrations).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, migrations), 'utf8'));
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, ids = new Map([[OWNER, id(1)]]), hex = n => 'a'.repeat(n);
  const ASSETS = {fetch: async req => { try { return new Response(readFileSync(new URL('public' + new URL(req.url).pathname, ROOT))); } catch { return new Response('Not found', {status: 404}); } }};
  const env = {DB: d1(db), ASSETS, ADMIN_CREDENTIAL: {ownerId: id(1), adminId: id(2), ownerName: OWNER, key: hex(64), mainSalt: hex(32), adminSalt: hex(32), mainVerifier: hex(64), adminVerifier: hex(64)}};
  const signIn = (name, {admin = false} = {}) => {
    if (!ids.has(name)) ids.set(name, id(ids.size + 10));
    db.prepare("INSERT OR IGNORE INTO users(id,username,salt,verifier) VALUES(?,?,'s','v')").run(ids.get(name), name);
    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions(id,user_id,expires,admin_until,admin_id) VALUES(?,?,?,?,?)').run(createHash('sha256').update(token).digest('hex'), ids.get(name), now() + 3600,
      admin ? now() + 600 : 0, admin ? id(2) : null);
    return token;
  };
  const ask = async (path, {session, body, headers = {}} = {}) => {
    const req = new Request(HOME + path, {method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body),
      headers: {...(session ? {Cookie: '__Host-lark_session=' + session} : {}), ...(body === undefined ? {} : {'Content-Type': 'application/json', Origin: HOME}), ...headers}});
    const later = [];
    if (!asking++) { log = console.log; console.log = () => {}; }   // the request log (Workers Logs)
    try {
      const res = await fetch(req, env, {waitUntil: p => later.push(p), passThroughOnException() {}}), text = await res.text();
      await Promise.allSettled(later);
      let answer = null;
      try { answer = JSON.parse(text); } catch {}
      return {status: res.status, headers: res.headers, text, body: answer};
    } finally { if (!--asking) console.log = log; }
  };
  return {db, env, ask, signIn, userId: name => ids.get(name)};
}
