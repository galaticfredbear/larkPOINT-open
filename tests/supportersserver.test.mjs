// Run with: npm test
// Ko-fi supporters on the server (supporters.js, migrations/0573_supporters.sql, worker.js): Ko-fi's notices stored
// once, an email linked to one account, what the account gets and for how long, the cleanup, and the Worker's wiring.
// Against an in-memory copy of the real database (every migration applied), with foreign keys on, as D1 has them.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {noteRefused, recordPayment, linkSupporter, unlinkSupporter, supportFor, setShowBird, birdsFor, supportersArea, sameSecret, readSmall, SUPPORTERS_CLEANUP} from '../supporters.js';
import {PRIVACY_SECTIONS} from '../public/pages.js';
import {adsAllowed} from '../ads.js';
import {exportQueries, exportData} from '../mydata.js';

const ROOT = new URL('../', import.meta.url);
const DAY = 86400, NOW = Math.floor(Date.now() / 1000);
function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec(`INSERT INTO users(id,username,salt,verifier) VALUES('u1','robin','s','v'),('u2','wren','s','v'),('u3','kestrel','s','v')`);
  const plain = r => r ? {...r} : null;
  const stmt = (sql, args = []) => ({sql, args, bind: (...a) => stmt(sql, a),
    first: async () => plain(db.prepare(sql).get(...args)),
    all: async () => ({results: db.prepare(sql).all(...args).map(plain)}),
    run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  return {prepare: sql => stmt(sql), batch: async list => Promise.all(list.map(s => /^\s*select/i.test(s.sql) ? s.all() : s.run())), raw: db};
}
const pay = (over = {}) => ({messageId: 'm-' + Math.random().toString(36).slice(2), txnId: 't', kind: 'membership', tier: 'eagle20', amountCents: 2000,
  currency: 'USD', paidAt: NOW - 10 * DAY, ...over});

test('recordPayment: a repeated Ko-fi notice counts once', async () => {
  const db = d1(), p = pay({messageId: 'same-1'});
  assert.equal(await recordPayment(db, p, 'key-1'), 1);
  assert.equal(await recordPayment(db, p, 'key-1'), 0);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM kofi_payments').get().n, 1);
  assert.deepEqual(Object.keys(db.raw.prepare('SELECT * FROM kofi_payments').get()).sort(),
    ['amount_cents', 'created_at', 'currency', 'email_key', 'kind', 'message_id', 'paid_at', 'tier', 'txn_id'], 'no email, name or message column');
});

test('birdsFor: a story with more commenters than D1 takes values in one query (100) still gets everyone\'s bird', async () => {
  const db = d1(), ids = Array.from({length: 150}, (_, i) => `many-${i}`), most = [];
  for (const id of ids) db.raw.prepare("INSERT INTO users(id,username,salt,verifier) VALUES(?,?,'s','v')").run(id, id);
  await recordPayment(db, pay(), 'key-140');
  await linkSupporter(db, 'many-140', 'key-140');
  const counted = {prepare: sql => { const q = db.prepare(sql); return {...q, bind: (...args) => { most.push(args.length); return q.bind(...args); }}; }};
  assert.deepEqual([...await birdsFor(counted, ids, NOW)], [['many-140', {bird: 'eagle', feathers: 0}]]);
  assert.ok(Math.max(...most) <= 100, `${Math.max(...most)} values in one query`);
});

test('linkSupporter: a paid email links to one account; another account can\'t take it; an email Ko-fi never sent isn\'t linked', async () => {
  const db = d1();
  await recordPayment(db, pay(), 'key-1');
  assert.equal(await linkSupporter(db, 'u1', 'key-1'), 'linked');
  assert.equal(await linkSupporter(db, 'u1', 'key-1'), 'linked', 'again: still linked');
  assert.equal(await linkSupporter(db, 'u2', 'key-1'), 'taken');
  assert.equal(await linkSupporter(db, 'u1', 'key-unknown'), 'unknown');
  assert.equal(await unlinkSupporter(db, 'u1'), 1);
  assert.equal(await linkSupporter(db, 'u2', 'key-1'), 'linked', 'once unlinked, it can move');
});

test('supportFor: the linked account\'s tier and bird; a lapsed member keeps a Bronze Duck; a stranger gets nothing', async () => {
  const db = d1();
  await recordPayment(db, pay(), 'key-1');
  await recordPayment(db, pay({kind: 'donation', tier: 'duck', amountCents: 500, paidAt: NOW - 400 * DAY}), 'key-2');
  await linkSupporter(db, 'u1', 'key-1');
  await linkSupporter(db, 'u1', 'key-2');
  assert.deepEqual(core(await supportFor(db, 'u1', NOW)), {tier: 'eagle20', bird: 'eagle', bronze: true, until: NOW + 25 * DAY, cardHidden: true, linked: true});
  assert.deepEqual(core(await supportFor(db, 'u1', NOW + 40 * DAY)), {tier: null, bird: 'duck', bronze: true, until: 0, cardHidden: false, linked: true});
  assert.deepEqual(core(await supportFor(db, 'u3', NOW)), {tier: null, bird: null, bronze: false, until: 0, cardHidden: false, linked: false});
});

test('birdsFor: each commenter\'s bird, and nothing for readers who never gave', async () => {
  const db = d1();
  await recordPayment(db, pay({tier: 'macaw50', amountCents: 5000}), 'key-1');
  await recordPayment(db, pay({kind: 'donation', tier: 'duck', amountCents: 300}), 'key-2');
  await linkSupporter(db, 'u1', 'key-1');
  await linkSupporter(db, 'u2', 'key-2');
  assert.deepEqual([...(await birdsFor(db, ['u1', 'u2', 'u3'], NOW))].sort(), [['u1', {bird: 'macaw', feathers: 0}], ['u2', {bird: 'duck', feathers: 0}]]);
  assert.equal((await birdsFor(db, [], NOW)).size, 0);
});

test('deleting an account removes its link; the cleanup removes unlinked notices after 90 days and keeps linked ones', async () => {
  const db = d1();
  await recordPayment(db, pay({paidAt: NOW - 100 * DAY}), 'key-old-linked');
  await recordPayment(db, pay({paidAt: NOW - 100 * DAY}), 'key-old-unlinked');
  await recordPayment(db, pay({paidAt: NOW - 10 * DAY}), 'key-new-unlinked');
  await linkSupporter(db, 'u1', 'key-old-linked');
  await db.prepare(SUPPORTERS_CLEANUP).run();
  assert.deepEqual(db.raw.prepare('SELECT email_key FROM kofi_payments ORDER BY email_key').all().map(r => r.email_key), ['key-new-unlinked', 'key-old-linked']);
  db.raw.exec("DELETE FROM users WHERE id='u1'");
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM kofi_links').get().n, 0);
});

test('Review > Supporters: counts by tier, recent notices without emails, and the linked accounts', async () => {
  const db = d1();
  await recordPayment(db, pay({tier: 'lark5', amountCents: 500}), 'key-1');
  await recordPayment(db, pay({tier: 'eagle20'}), 'key-2');
  await recordPayment(db, pay({kind: 'donation', tier: 'duck', amountCents: 300}), 'key-3');
  await linkSupporter(db, 'u1', 'key-1');
  await linkSupporter(db, 'u2', 'key-2');
  const area = await supportersArea(db, NOW);
  assert.deepEqual(area.members, {duck: 0, lark5: 1, swift10: 0, falcon15: 0, eagle20: 1, macaw50: 0});
  assert.deepEqual(area.linked.map(x => [x.username, x.tier, x.bird]).sort(), [['robin', 'lark5', 'lark'], ['wren', 'eagle20', 'eagle']]);
  assert.equal(area.recent.length, 3);
  assert.deepEqual(Object.keys(area.recent[0]).sort(), ['amount', 'currency', 'kind', 'linked', 'paid_at', 'tier']);
  assert.equal(area.recent.filter(r => r.linked).length, 2);
});

test('sameSecret: Ko-fi\'s token checked in constant time', () => {
  assert.equal(sameSecret('tok-123', 'tok-123'), true);
  assert.equal(sameSecret('tok-123', 'tok-124'), false);
  assert.equal(sameSecret('', ''), false);
  assert.equal(sameSecret('tok', undefined), false);
});

test('no ads for a monthly supporter; everyone else as before', () => {
  const base = {consent: 'yes', gpc: false, noTrack: false, admin: false, owner: false, status: 200};
  assert.equal(adsAllowed(base), true);
  assert.equal(adsAllowed({...base, supporter: true}), false);
  assert.equal(adsAllowed({...base, supporter: false}), true);
});

test('Download my data: the account\'s Ko-fi payments, without the email', async () => {
  const db = d1();
  await recordPayment(db, pay(), 'key-1');
  await linkSupporter(db, 'u1', 'key-1');
  const data = exportData(await db.batch(exportQueries(db, 'u1')), NOW);
  assert.deepEqual(data.kofiSupport.map(p => [p.kind, p.tier, p.amount, p.currency]), [['membership', 'eagle20', 20, 'USD']]);
  assert.deepEqual(exportData(await db.batch(exportQueries(db, 'u3')), NOW).kofiSupport, []);
});

test('the Worker: Ko-fi\'s notices before the same-origin guard; /api/support; no ads, birds on comments, the cleanup and Review', () => {
  const worker = readFileSync(new URL('worker.js', ROOT), 'utf8');
  const kofi = worker.indexOf("if(path==='/api/kofi') return kofiNotice(req,env);"), guard = worker.indexOf("if(write && (!sameOrigin(req)");
  assert.ok(kofi > 0 && kofi < guard, 'Ko-fi posts from its own servers, so it comes before the same-origin guard');
  assert.match(worker, /'\/api\/kofi-link':'GET POST'/);
  assert.match(worker, /adsAllowed\(\{consent,gpc,noTrack,admin:Boolean\(session\?\.admin\),owner:ownerAccount,supporter,status:200\}\)/);
  assert.match(worker, /env\.DB\.prepare\(SUPPORTERS_CLEANUP\)\.run\(\)/);
  assert.match(worker, /area==='supporters'\) return json\(\{area,counts,total:0,\.\.\.await supportersArea\(env\.DB,now\(\)\),ready:Boolean\(cleanSecret\(env\.KOFI_VERIFICATION_TOKEN/);
});

// The final review: a notice sent without a Content-Length (chunked) must not be read whole; a supporter's public bird
// must be on the privacy page.
test('readSmall: at most 16 KB of a request, whatever its headers say', async () => {
  const post = body => new Request('https://larkpoint.test/api/kofi', {method: 'POST', body, duplex: 'half'});
  assert.equal(await readSmall(post('data=' + 'x'.repeat(100))), 'data=' + 'x'.repeat(100));
  assert.equal(await readSmall(post('x'.repeat(20000))), null);
  const chunked = new ReadableStream({start(c) { for (let i = 0; i < 5; i++) c.enqueue(new TextEncoder().encode('y'.repeat(5000))); c.close(); }});
  assert.equal(await readSmall(post(chunked)), null, 'a chunked body, with no Content-Length');
  assert.match(readFileSync(new URL('worker.js', ROOT), 'utf8'), /const text=await readSmall\(req,16384\);/);
});
test('the privacy page says a supporter\'s bird shows by their name on comments', () => {
  assert.match(JSON.stringify(PRIVACY_SECTIONS.find(x => /Ko-fi/.test(x.title))), /bird shows next to your name on your comments and replies/);
});

// Ko-fi's own test notices use an example.com address (reserved for examples, so nobody has it). A reader who typed it
// after the owner's test would otherwise get that test's perks.
test('kofi-link: an example.com address is never linked', () => {
  const worker = readFileSync(new URL('worker.js', ROOT), 'utf8');
  const action = worker.slice(worker.indexOf('async function supportAction('), worker.indexOf('async function talk('));
  const rule = /if\((\/[^\n]*?\/i?)\.test\(email\)\) return error\('No Ko-fi payment from that email/.exec(action);
  assert.ok(rule, 'checked before the payment lookup');
  const re = new Function('return ' + rule[1])();
  assert.deepEqual(['jo.example@example.com', 'a@example.org', 'b@mail.example.net', 'robin@example.community', 'robin@myexample.com', 'robin@gmail.com'].map(e => re.test(e)), [true, true, true, false, false, false]);
  assert.ok(action.indexOf(rule[0]) < action.indexOf('await linkSupporter('));
});

// Months, feathers and the bird switch are checked on their own below (and in supporters.test.mjs).
function core({months, since, feathers, showBird, ...rest}) { return rest; }
test('Show my bird: on by default; off, nobody sees the bird or its feathers on comments; it goes with the account', async () => {
  const db = d1();
  for (const [i, user] of [[1, 'u1'], [2, 'u2']]) {
    for (const days of [5, 40, 75]) await recordPayment(db, pay({tier: 'lark5', paidAt: NOW - days * DAY}), 'key-' + i);
    await linkSupporter(db, user, 'key-' + i);
  }
  assert.equal((await supportFor(db, 'u1', NOW)).showBird, true);
  assert.deepEqual((await birdsFor(db, ['u1', 'u2'], NOW)).get('u1'), {bird: 'lark', feathers: 1});
  await setShowBird(db, 'u1', false);
  assert.equal((await supportFor(db, 'u1', NOW)).showBird, false);
  assert.deepEqual([...(await birdsFor(db, ['u1', 'u2'], NOW)).keys()], ['u2'], 'only the one who turned it off');
  assert.equal(exportData(await db.batch(exportQueries(db, 'u1')), NOW).kofiSettings.showBirdOnComments, false, 'in Download my data');
  assert.equal(exportData(await db.batch(exportQueries(db, 'u2')), NOW).kofiSettings.showBirdOnComments, true);
  await setShowBird(db, 'u1', true);
  assert.equal((await birdsFor(db, ['u1'], NOW)).size, 1, 'and back on');
  db.raw.prepare("DELETE FROM users WHERE id='u1'").run();
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM supporter_settings').get().n, 0);
  // A lapsed member's feathers stay off their duck, and come back with the membership.
  assert.deepEqual((await birdsFor(db, ['u2'], NOW + 60 * DAY)).get('u2'), {bird: 'duck', feathers: 0});
});
test('Show my bird: the account\'s own switch, signed in only, with its own hourly limit; comments carry the bird and its feathers', () => {
  const worker = readFileSync(new URL('worker.js', ROOT), 'utf8');
  const action = worker.slice(worker.indexOf('async function supportAction('), worker.indexOf('async function talk('));
  assert.ok(action.indexOf("error('Please sign in.',401)") < action.indexOf("data?.action==='showbird'"));
  assert.match(action, /if\(data\?\.action==='showbird'\) \{\n\s+if\(typeof data\.show!=='boolean'\) return error\('Choose on or off\.',400\);\n\s+if\(!await rateLimit\(env,'kofi-bird:'\+session\.userId,30,3600\)\)/);
  assert.match(action, /await setShowBird\(env\.DB,session\.userId,data\.show\);/);
  assert.match(worker, /bird:birds\.get\(c\.user_id\)\?\.bird \?\? null,\.\.\.\(birds\.get\(c\.user_id\)\?\.feathers \? \{feathers:birds\.get\(c\.user_id\)\.feathers\} : \{\}\),/);
});

test('a notice with the wrong token: Review learns when, at most once a minute, until a right one is saved after it', async () => {
  const db = d1();
  assert.equal((await supportersArea(db, NOW)).refused, null, 'nothing has come');
  await noteRefused(db, NOW - 500);
  await noteRefused(db, NOW - 470);
  assert.equal((await supportersArea(db, NOW)).refused, NOW - 500, 'a flood of them writes once a minute');
  await noteRefused(db, NOW - 400);
  assert.equal((await supportersArea(db, NOW)).refused, NOW - 400);
  assert.deepEqual({...db.raw.prepare("SELECT * FROM app_state WHERE key='kofi:refused'").get()}, {key: 'kofi:refused', value: String(NOW - 400)}, 'only the time: nothing from the notice');
  await recordPayment(db, pay(), 'key-1');
  assert.equal((await supportersArea(db, NOW)).refused, null, 'one was saved since');
  // The Worker notes it only for a real-looking notice whose token is wrong, and still answers 403 if that fails.
  const worker = readFileSync(new URL('worker.js', ROOT), 'utf8');
  assert.match(worker, /const p=parseKofi\(text\), ours=Boolean\(p\) && sameSecret\(p\.token,secret\);\n\s+if\(p && !ours\) await noteRefused\(env\.DB,now\(\)\)\.catch\(\(\)=>\{\}\);.*\n\s+if\(!ours\) return error\('Not a Ko-fi notice\.',403\);/);
});
