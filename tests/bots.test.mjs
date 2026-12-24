// Run with: npm test
// The bot API (bot.js) against an in-memory copy of the real database (every migration applied), with a small stand-in
// for D1. Tokens here are made up for the test and only live in memory.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {rateLimit} from '../auth.js';
import {maintenanceOn, forgetNotice, noticeOn, noticeOff} from '../maintenance.js';
import {today} from '../draftrules.js';
import {botApi, botsAdmin, botsArea, fixesArea, bearer, tokenHash, newToken, validName, parseScopes, plain, heldBy, flaggedBy, botLogPath, writtenBy,
  SCOPES, LIMITS, MAX_TOKENS} from '../bot.js';

const ROOT = new URL('../', import.meta.url);
const ADMIN_CHECK = /const ADMIN_CHECK = '([^']+)'/.exec(readFileSync(new URL('worker.js', ROOT), 'utf8'))[1];

function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const rows = (sql, args) => db.prepare(sql).all(...args).map(r => ({...r}));
  const run = (sql, args) => ({results: [], meta: {changes: Number(db.prepare(sql).run(...args).changes)}});
  const statement = (sql, args = []) => ({sql, args, bind: (...v) => statement(sql, v),
    first: async () => rows(sql, args)[0] ?? null, all: async () => ({results: rows(sql, args), meta: {}}), run: async () => run(sql, args)});
  return {db, prepare: sql => statement(sql), batch: async list => {
    db.exec('BEGIN');
    try {
      const out = list.map(s => /^\s*(SELECT|WITH)\b/i.test(s.sql) || /\bRETURNING\b/i.test(s.sql) ? {results: rows(s.sql, s.args), meta: {}} : run(s.sql, s.args));
      db.exec('COMMIT');
      return out;
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }};
}
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', ...headers}});
const deps = {json, error: (message, status) => json({error: message}, status), rateLimit, ADMIN_CHECK, network: () => 'test-network',
  indexNow: async () => {}, reviewCounts: async () => ({drafts: 1, fixes: 0}), versionInfo: () => ({version: 'test', deployed: ''}),
  uptimeSummary: () => ({ran: false}), UPTIME_STATE: 'state', maintenanceOn: async env => maintenanceOn(env)};

function setup() {
  const DB = fakeD1();
  DB.db.exec(`INSERT INTO users(id,username,salt,verifier) VALUES('owner-0123456789','deskowner','s','v'),('reader-0123456789','reader1','s','v');
    INSERT INTO sessions(id,user_id,expires,admin_until) VALUES('admin-session','owner-0123456789',unixepoch()+3600,unixepoch()+600),
      ('reader-session','reader-0123456789',unixepoch()+3600,0);`);
  // The site's own static files, for the place names (maps.js).
  const env = {DB, ASSETS: {fetch: async req => { try { return new Response(readFileSync(new URL('public' + new URL(req.url).pathname, ROOT))); } catch { return new Response('', {status: 404}); } }}};
  const admin = {id: 'admin-session', userId: 'owner-0123456789', admin: true};
  const story = DB.db.prepare("SELECT id,correction FROM stories WHERE status='published' AND removed=0 AND expires_at>unixepoch() ORDER BY id DESC LIMIT 1").get();
  const make = async (name, scopes, days = 90) => (await (await botsAdmin(env, admin, {action: 'create', name, scopes, days}, deps)).json()).token;
  const call = async (path, token, {method = 'GET', body, headers = {}} = {}) => {
    const h = {...headers};
    if (token) h.Authorization = 'Bearer ' + token;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const res = await botApi(new Request('https://larkpoint.test' + path, {method, headers: h, body: body === undefined ? undefined : JSON.stringify(body)}), env, deps);
    const text = await res.text();
    return {status: res.status, headers: res.headers, text, body: JSON.parse(text)};
  };
  const comment = (status = 'shown', reason = '') => Number(DB.db.prepare(`INSERT INTO comments(story_id,user_id,body,status,reason,created_at)
    VALUES(?,'reader-0123456789','A test comment from a reader.',?,?,unixepoch()) RETURNING id`).get(story.id, status, reason).id);
  return {DB, env, admin, story, make, call, comment};
}

test('bots: health says whether the maintenance notice is showing', async () => {
  const {DB, make, call} = setup();
  const token = await make('sentinel', ['read']);
  forgetNotice();
  assert.equal((await call('/api/bot/health', token)).body.maintenance, false);
  const on = noticeOn('build-1');
  DB.db.exec(on.sql);
  forgetNotice();
  assert.equal((await call('/api/bot/health', token)).body.maintenance, true);
  DB.db.exec(noticeOff(on.until));
  forgetNotice();
  assert.equal((await call('/api/bot/health', token)).body.maintenance, false);
});

test('bots: token helpers', () => {
  const t = newToken();
  assert.match(t, /^lpk_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(t, newToken());
  assert.equal(tokenHash('abc'), createHash('sha256').update('abc').digest('hex'));
  assert.equal(bearer('Bearer ' + t), t);
  assert.equal(bearer('bearer   ' + t), t);
  for (const bad of [undefined, '', t, 'Basic ' + t, 'Bearer ' + t + 'x', 'Bearer lpk_short', `Bearer ${t} extra`]) assert.equal(bearer(bad), null, String(bad));
  assert.ok(validName('fact-check') && validName('assistant') && validName('a1'));
  for (const bad of ['a', '1bot', 'Assistant', 'has space', 'x'.repeat(31), 'bad_name', '', null]) assert.equal(validName(bad), false, String(bad));
  assert.deepEqual(parseScopes('["read","moderate","admin"]'), ['read', 'moderate']);
  assert.deepEqual(parseScopes('nope'), []);
  assert.deepEqual(Object.keys(SCOPES), ['read', 'moderate', 'drafts', 'corrections']);
});

test('bots: text, reasons, log paths and authors', () => {
  assert.equal(plain('  One‮ line\r\n\r\n\r\n\r\nTwo\u0007  words  '), 'One line\n\nTwo words');
  assert.equal(heldBy('moderation', 'spam'), 'Held by the moderation bot: spam');
  assert.equal(heldBy('moderation', 'x'.repeat(400)).length, 300);
  assert.equal(flaggedBy('moderation', 'spam'), 'Account flagged by the moderation bot: spam');
  assert.equal(botLogPath('/api/bot/stories/123'), '/api/bot/stories/:id');
  assert.equal(botLogPath('/api/bot/comments/45/hold'), '/api/bot/comments/:id/hold');
  assert.equal(botLogPath('/api/bot/me'), '/api/bot/me');
  assert.equal(botLogPath('/api/bot/lpk_secret/x'), '/api/bot/(other)');
  assert.equal(writtenBy('bot:writer'), 'writer bot');
  assert.equal(writtenBy('2026-12-05-tech'), 'drafts run');
});

test('bots: a story says when it came in, waiting or public, so a checkup can count a round\'s drafts', async () => {
  const {DB, make, call} = setup();
  const token = await make('checkup', ['read']);
  DB.db.exec("INSERT INTO stories(category,title,date,summary,unclear,sources,status,batch,created_at,dedupe_key) VALUES('Tech','Just in','2026-12-23','s','u','[]','pending','bot:duet',1798060000,'just-in')");
  const waiting = (await call('/api/bot/stories?status=pending&limit=1', token)).body.items[0];
  assert.deepEqual([waiting.title, waiting.created_at, waiting.published_at], ['Just in', 1798060000, null]);
  assert.equal(typeof (await call('/api/bot/stories?limit=1', token)).body.items[0].created_at, 'number');
});

test('bots: only an unlocked admin makes tokens, shown once and stored as a hash', async () => {
  const {DB, env, admin} = setup();
  const res = await botsAdmin(env, admin, {action: 'create', name: 'Assistant', scopes: ['read', 'read'], days: 30}, deps);
  const out = await res.json();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(out.name, 'assistant');
  const row = DB.db.prepare('SELECT * FROM bot_tokens').get();
  assert.equal(row.hash, tokenHash(out.token));
  assert.equal(row.hint, out.token.slice(-4));
  assert.equal(row.scopes, '["read"]');
  assert.equal(row.expires_at - row.created_at, 30 * 86400);
  assert.ok(!JSON.stringify(DB.db.prepare('SELECT * FROM bot_tokens').all()).includes(out.token));
  const area = await botsArea(env);
  assert.ok(!JSON.stringify(area).includes(out.token) && !JSON.stringify(area).includes(row.hash));
  assert.equal(area.log[0].action, 'admin.create');
  const status = async (session, data) => (await botsAdmin(env, session, data, deps)).status;
  assert.equal(await status(null, {action: 'create', name: 'x1', scopes: ['read'], days: 30}), 401);
  assert.equal(await status({id: 'reader-session', userId: 'reader-0123456789', admin: false}, {action: 'create', name: 'x1', scopes: ['read'], days: 30}), 403);
  // admin:true on a session that isn't unlocked in the database is still refused.
  assert.equal(await status({id: 'reader-session', userId: 'reader-0123456789', admin: true}, {action: 'create', name: 'x1', scopes: ['read'], days: 30}), 403);
  assert.equal(await status(admin, {action: 'create', name: '1bad', scopes: ['read'], days: 30}), 400);
  assert.equal(await status(admin, {action: 'create', name: 'x1', scopes: ['admin'], days: 30}), 400);
  assert.equal(await status(admin, {action: 'create', name: 'x1', scopes: [], days: 30}), 400);
  assert.equal(await status(admin, {action: 'create', name: 'x1', scopes: ['read'], days: 3650}), 400);
  for (let i = 1; i < MAX_TOKENS; i++) assert.equal(await status(admin, {action: 'create', name: 'bot' + i, scopes: ['read'], days: 7}), 200);
  assert.equal(await status(admin, {action: 'create', name: 'one-too-many', scopes: ['read'], days: 7}), 409);
});

test('bots: refusals come before anything is read or changed', async () => {
  const {DB, make, call} = setup();
  const assistant = await make('assistant', ['read']);
  let r = await call('/api/bot/me');
  assert.equal(r.status, 401);
  assert.match(r.headers.get('www-authenticate'), /^Bearer /);
  assert.equal((await call('/api/bot/me', 'lpk_' + 'x'.repeat(43))).status, 401);
  assert.equal((await call('/api/bot/me?token=abc', assistant)).status, 400);
  assert.equal((await call('/api/bot/me?q=lpk_abc', assistant)).status, 400);
  r = await call('/api/bot/me', assistant, {method: 'DELETE'});
  assert.equal(r.status, 405);
  assert.equal(r.headers.get('allow'), 'GET');
  assert.equal((await call('/api/bot/nothing-here', assistant)).status, 404);
  assert.equal((await call('/api/bot/drafts', assistant)).status, 403);
  assert.equal((await call('/api/bot/comments/1/hold', assistant, {method: 'POST', body: {reason: 'no scope'}})).status, 403);
  r = await call('/api/bot/me', assistant);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual([r.body.name, r.body.scopes, r.body.limits.calls], ['assistant', ['read'], {max: 60, seconds: 60}]);
  // Unknown tokens aren't audited; known ones are, refusals at most once a minute.
  const audit = DB.db.prepare("SELECT action,status FROM bot_audit WHERE action<>'admin.create' ORDER BY id").all().map(a => `${a.action} ${a.status}`);
  assert.deepEqual(audit, ['drafts.list 403', 'me 200']);
});

test('bots: a real token sent in an address is revoked at once', async () => {
  const {DB, make, call} = setup();
  const leaky = await make('leaky', ['read']), other = await make('other', ['read']);
  // Made-up tokens and token-like names are refused without changing anything.
  for (const path of ['/api/bot/me?access_token=abc', '/api/bot/me?q=lpk_short', '/api/bot/me?x=lpk_' + 'x'.repeat(43), '/api/bot/me?x=' + leaky + 'x']) {
    const r = await call(path);
    assert.equal(r.status, 400, path);
    assert.match(r.body.error, /never in the address/, path);
  }
  assert.equal((await call('/api/bot/me', leaky)).status, 200);
  // The real one is revoked, even next to the right header.
  let r = await call('/api/bot/stories?key=' + encodeURIComponent(leaky), leaky);
  assert.equal(r.status, 400);
  assert.match(r.body.error, /has been revoked/);
  assert.doesNotMatch(r.text, /lpk_/);
  r = await call('/api/bot/me', leaky);
  assert.equal(r.status, 401);
  assert.match(r.body.error, /revoked/);
  // Already revoked: the plain answer, and no second Activity row. Other tokens keep working.
  r = await call('/api/bot/me?' + leaky, other);
  assert.equal(r.status, 400);
  assert.match(r.body.error, /never in the address/);
  assert.equal((await call('/api/bot/me', other)).status, 200);
  const rows = DB.db.prepare("SELECT t.name,a.action,a.target,a.status FROM bot_audit a JOIN bot_tokens t ON t.id=a.token_id WHERE a.action='token.sent-in-address'").all().map(x => ({...x}));
  assert.deepEqual(rows, [{name: 'leaky', action: 'token.sent-in-address', target: '', status: 400}]);
  assert.ok(DB.db.prepare("SELECT revoked_at FROM bot_tokens WHERE name='leaky'").get().revoked_at > 0);
  assert.equal(DB.db.prepare("SELECT revoked_at FROM bot_tokens WHERE name='other'").get().revoked_at, 0);
});

test('bots: revoke, expiry and the call limit', async () => {
  const {DB, env, admin, make, call} = setup();
  const a = await make('alpha', ['read']), b = await make('beta', ['read'], 7);
  const id = DB.db.prepare("SELECT id FROM bot_tokens WHERE name='alpha'").get().id;
  assert.equal((await botsAdmin(env, admin, {action: 'revoke', id}, deps)).status, 200);
  assert.equal((await botsAdmin(env, admin, {action: 'revoke', id}, deps)).status, 404);
  let r = await call('/api/bot/me', a);
  assert.equal(r.status, 401);
  assert.match(r.body.error, /revoked/);
  for (let i = 0; i < LIMITS.calls[0]; i++) assert.equal((await call('/api/bot/me', b)).status, 200);
  r = await call('/api/bot/me', b);
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('retry-after'), '60');
  DB.db.exec("UPDATE bot_tokens SET expires_at=unixepoch()-1 WHERE name='beta'; DELETE FROM auth_limits;");
  r = await call('/api/bot/me', b);
  assert.equal(r.status, 401);
  assert.match(r.body.error, /expired/);
});

test('bots: hold, release and flag comments', async () => {
  const {DB, make, call, comment} = setup();
  const mod = await make('moderation', ['read', 'moderate']);
  const shown = comment(), site = comment('held', 'First comment from this account'), other = comment();
  const reason = id => DB.db.prepare('SELECT status,reason FROM comments WHERE id=?').get(id);
  assert.equal((await call(`/api/bot/comments/${shown}/hold`, mod, {method: 'POST', body: {}})).status, 400);
  assert.equal((await call(`/api/bot/comments/${shown}/hold`, mod, {method: 'POST', body: {reason: 'Advertising'}})).status, 200);
  assert.deepEqual({...reason(shown)}, {status: 'held', reason: 'Held by the moderation bot: Advertising'});
  assert.equal((await call(`/api/bot/comments/${shown}/hold`, mod, {method: 'POST', body: {reason: 'Again'}})).status, 409);
  assert.equal((await call(`/api/bot/comments/${shown}/release`, mod, {method: 'POST'})).status, 200);
  assert.deepEqual({...reason(shown)}, {status: 'shown', reason: ''});
  assert.equal((await call(`/api/bot/comments/${site}/release`, mod, {method: 'POST'})).status, 409);
  assert.equal(reason(site).status, 'held');
  assert.equal((await call(`/api/bot/comments/${other}/flag`, mod, {method: 'POST', body: {reason: 'Spam on many stories'}})).status, 200);
  assert.deepEqual({...reason(other)}, {status: 'held', reason: 'Account flagged by the moderation bot: Spam on many stories'});
  assert.equal((await call(`/api/bot/comments/${other}/release`, mod, {method: 'POST'})).status, 409);
  assert.equal(DB.db.prepare("SELECT comment_block FROM users WHERE id='reader-0123456789'").get().comment_block, 0);
  assert.equal((await call(`/api/bot/comments/${site}/flag`, mod, {method: 'POST', body: {reason: 'Throwaway'}})).status, 200);
  assert.match(reason(site).reason, /^First comment from this account · Account flagged by the moderation bot: Throwaway$/);
  // Lists show usernames only, never account IDs.
  const r = await call('/api/bot/comments?status=held', mod);
  assert.equal(r.status, 200);
  assert.ok(r.body.items.every(c => c.username === 'reader1' && !('user_id' in c)));
  assert.ok(!r.text.includes('reader-0123456789'));
  // Over the hourly limit nothing changes.
  DB.db.exec(`INSERT OR REPLACE INTO auth_limits(id,uses,expires) SELECT 'bot-mod:'||id,${LIMITS.moderate[0]},unixepoch()+3600 FROM bot_tokens WHERE name='moderation'`);
  assert.equal((await call(`/api/bot/comments/${shown}/hold`, mod, {method: 'POST', body: {reason: 'Over the limit'}})).status, 429);
  assert.equal(reason(shown).status, 'shown');
});

test('bots: a draft without key facts gets them from its own words, marked, and the writer is told', async () => {
  const {DB, make, call} = setup();
  const writer = await make('writer', ['drafts']);
  const saved = id => { const r = DB.db.prepare('SELECT facts,facts_auto FROM stories WHERE id=?').get(id); return {facts: JSON.parse(r.facts), auto: r.facts_auto}; };
  const date = `${today()}`.replace(/^(\d{4})-(\d{2})-(\d{2})$/, (_, y, m, d) => `${['Jan.', 'Feb.', 'March', 'April', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'][m - 1]} ${Number(d)}, ${y}`);
  const draft = {category: 'Tech', title: 'Nintendo opens a chip lab in Fresno', date: today(),
    summary: 'Nintendo opened a chip lab in Fresno, California, this week. The company said the lab will test new graphics chips and train local students, and that it plans to hire about 90 people for it over the next two years.',
    unclear: 'Nintendo hasn\'t said how much the lab cost or when the first group of students will start.',
    sources: [{name: 'Nintendo', url: 'https://nintendonews.example.org/news/fresno-lab', note: 'The announcement of the lab and its hiring plan.'},
      {name: 'Example News', url: 'https://news.example.com/2026/12/22/nintendo-fresno-lab', note: 'Coverage confirming the opening.'}]};
  for (const [n, facts] of [undefined, null].entries()) {
    const r = await call('/api/bot/drafts', writer, {method: 'POST', body: {...draft, title: draft.title + ' '.repeat(n) + (n ? 'again' : ''), facts,
      sources: draft.sources.map(s => ({...s, url: s.url + (n || '')}))}});
    assert.equal(r.status, 201, r.text);
    assert.deepEqual(r.body.facts, {who: ['Nintendo'], what: 'Nintendo opened a chip lab in Fresno, California, this week.', when: date, where: ['Fresno, California']});
    assert.deepEqual(saved(r.body.id), {facts: r.body.facts, auto: 1});
    assert.match(r.body.warnings.join('\n'), new RegExp(`^facts: none sent, so LarkPoint filled in who, what, when and where from the draft's own words\\. Check them, or send your own: PATCH /api/bot/drafts/${r.body.id} with`, 'm'));
  }
  const {id} = DB.db.prepare('SELECT MAX(id) AS id FROM stories').get(), patch = body => call(`/api/bot/drafts/${id}`, writer, {method: 'PATCH', body});
  // They come from the text, so they follow it.
  let r = await patch({title: 'Google opens a chip lab in Oakland', summary: draft.summary.replaceAll('Nintendo', 'Google').replace('Fresno', 'Oakland')});
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.facts.who, ['Google']);
  assert.deepEqual(saved(id), {facts: r.body.facts, auto: 1});
  assert.deepEqual(r.body.facts.where, ['Oakland, California']);
  // The writer's own facts replace them and stay.
  const own = {who: ['Google (chipmaker)'], what: 'Google opened a chip lab in Oakland.', when: date, where: ['Oakland, California']};
  r = await patch({facts: own});
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.facts, undefined);
  assert.doesNotMatch(r.body.warnings.join('\n'), /none sent/);
  await patch({title: 'Google opens its new chip lab in Oakland'});
  assert.deepEqual(saved(id), {facts: own, auto: 0});
  // null takes the writer's back out: LarkPoint's are used again.
  r = await patch({facts: null});
  assert.deepEqual(saved(id), {facts: r.body.facts, auto: 1});
  assert.deepEqual(r.body.facts.who, ['Google']);
  // What it can't tell is left out, and the writer is told.
  r = await patch({title: 'A new lab for testing chips opens its doors', summary: draft.summary.replaceAll('Nintendo', 'The company').replace(' in Fresno, California,', '')});
  assert.deepEqual(Object.keys(r.body.facts), ['what', 'when']);
  assert.match(r.body.warnings.join('\n'), /filled in what and when from the draft's own words; who and where are missing\./);
});

test('bots: writers send and edit their own drafts, which the drafts rules check', async () => {
  const {DB, make, call, story} = setup();
  const writer = await make('writer', ['read', 'drafts']), other = await make('other-writer', ['drafts']);
  const draft = {category: 'Tech', title: 'Example agency publishes new guidance on home router updates', date: today(),
    summary: 'An example agency published new guidance on Friday telling people to turn on automatic updates for home routers and to replace models that no longer get security fixes. The guidance lists the settings to check and says older devices are a common way into home networks.',
    unclear: 'It isn\'t clear yet how many routers in use no longer get security updates.',
    sources: [{name: 'Example Agency', url: 'https://www.example.gov/news/router-guidance', note: 'The guidance itself.'},
      {name: 'Example News', url: 'https://news.example.com/2026/12/05/router-guidance', note: 'Coverage confirming the date.'}]};
  let r = await call('/api/bot/drafts', writer, {method: 'POST', body: {...draft, sources: draft.sources.slice(0, 1)}});
  assert.equal(r.status, 400);
  assert.ok(r.body.problems.length > 0);
  r = await call('/api/bot/drafts', writer, {method: 'POST', body: draft});
  assert.equal(r.status, 201, r.text);
  const id = r.body.id;
  assert.deepEqual({...DB.db.prepare('SELECT status,batch FROM stories WHERE id=?').get(id)}, {status: 'pending', batch: 'bot:writer'});
  assert.ok([400, 409].includes((await call('/api/bot/drafts', writer, {method: 'POST', body: draft})).status));
  r = await call(`/api/bot/drafts/${id}`, writer, {method: 'PATCH', body: {title: 'Example agency updates its guidance on home router security'}});
  assert.equal(r.status, 200, r.text);
  // Key facts are optional for bots, checked like the drafts runs' when sent, and kept through other edits.
  const facts = {who: ['Example Agency'], what: 'The agency told people to turn on automatic router updates.', when: `${today()}`.replace(/^(\d{4})-(\d{2})-(\d{2})$/, (_, y, m, d) => `${['Jan.', 'Feb.', 'March', 'April', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'][m - 1]} ${Number(d)}, ${y}`), where: ['Nationwide (US)']};
  assert.equal((await call(`/api/bot/drafts/${id}`, writer, {method: 'PATCH', body: {facts: {...facts, when: 'today'}}})).status, 400);
  assert.equal((await call(`/api/bot/drafts/${id}`, writer, {method: 'PATCH', body: {facts: ['who']}})).status, 400);
  r = await call(`/api/bot/drafts/${id}`, writer, {method: 'PATCH', body: {facts}});
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(JSON.parse(DB.db.prepare('SELECT facts FROM stories WHERE id=?').get(id).facts), facts);
  r = await call(`/api/bot/drafts/${id}`, writer, {method: 'PATCH', body: {title: 'Example agency updates its guidance on home router safety'}});
  assert.equal(r.status, 200, r.text);
  assert.ok(DB.db.prepare('SELECT facts FROM stories WHERE id=?').get(id).facts, 'an edit to another field keeps the facts');
  assert.equal(r.body.facts, undefined, 'the writer\'s own facts aren\'t sent back');
  assert.equal((await call(`/api/bot/drafts/${id}`, other, {method: 'PATCH', body: {title: 'Another bot tries to change this draft'}})).status, 403);
  assert.equal((await call(`/api/bot/drafts/${story.id}`, writer, {method: 'PATCH', body: {title: 'A bot tries to change a published story'}})).status, 404);
  DB.db.prepare("UPDATE stories SET status='published',reviewed_at=unixepoch(),expires_at=unixepoch()+86400 WHERE id=?").run(id);
  assert.equal((await call(`/api/bot/drafts/${id}`, writer, {method: 'PATCH', body: {title: 'Changing it after it was published'}})).status, 409);
  r = await call(`/api/bot/stories/${id}`, writer);
  assert.equal(r.body.written_by, 'writer bot');
});

test('bots: corrections wait for the admin, who applies or dismisses them', async () => {
  const {DB, env, admin, make, call, story} = setup();
  const fc = await make('fact-check', ['read', 'corrections']);
  const fix = {story: story.id, correction: 'An earlier version gave the wrong day. The announcement was on Thursday.',
    sources: [{name: 'Example Agency', url: 'https://www.example.gov/news/announcement'}], reason: 'The agency page is dated Thursday.'};
  assert.equal((await call('/api/bot/corrections', fc, {method: 'POST', body: {...fix, sources: []}})).status, 400);
  assert.equal((await call('/api/bot/corrections', fc, {method: 'POST', body: {...fix, correction: 'Wrong, see https://example.com for the right day.'}})).status, 400);
  assert.equal((await call('/api/bot/corrections', fc, {method: 'POST', body: {...fix, story: 999999}})).status, 404);
  let r = await call('/api/bot/corrections', fc, {method: 'POST', body: fix});
  assert.equal(r.status, 201, r.text);
  const first = r.body.id;
  const summary = 'A rewritten summary that is long enough to pass the length check, with plain and neutral wording about what the agency announced on Thursday.';
  r = await call('/api/bot/corrections', fc, {method: 'POST', body: {...fix, summary, correction: 'The story misnamed the agency. Its name is the Example Agency.'}});
  assert.equal(r.status, 201, r.text);
  const second = r.body.id;
  assert.equal(DB.db.prepare('SELECT correction FROM stories WHERE id=?').get(story.id).correction, story.correction);
  const area = await fixesArea(env);
  assert.equal(area.items.filter(i => i.status === 'pending').length, 2);
  assert.equal((await botsAdmin(env, {id: 'reader-session', userId: 'reader-0123456789', admin: true}, {action: 'apply', id: first}, deps)).status, 403);
  assert.equal((await botsAdmin(env, admin, {action: 'apply', id: first}, deps)).status, 200);
  let s = DB.db.prepare('SELECT correction,corrected_at,summary,terms FROM stories WHERE id=?').get(story.id);
  assert.equal(s.correction, fix.correction);
  assert.ok(s.corrected_at > Date.now() / 1000 - 60);
  assert.equal((await botsAdmin(env, admin, {action: 'apply', id: first}, deps)).status, 409);
  assert.equal((await botsAdmin(env, admin, {action: 'apply', id: second}, deps)).status, 200);
  s = DB.db.prepare('SELECT summary,terms FROM stories WHERE id=?').get(story.id);
  assert.deepEqual({...s}, {summary, terms: null});
  r = await call('/api/bot/corrections', fc, {method: 'POST', body: {...fix, correction: 'A third proposal that the site owner will dismiss.'}});
  assert.equal((await botsAdmin(env, admin, {action: 'dismiss', id: r.body.id}, deps)).status, 200);
  r = await call('/api/bot/corrections', fc);
  assert.deepEqual(r.body.items.map(i => i.status), ['dismissed', 'applied', 'applied']);
  const audit = DB.db.prepare("SELECT action FROM bot_audit WHERE action LIKE 'admin.%' ORDER BY id").all().map(a => a.action);
  assert.deepEqual(audit, ['admin.create', 'admin.apply', 'admin.apply', 'admin.dismiss']);
});
