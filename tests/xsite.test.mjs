// Ko-fi, membership and Discord posts for X, as cards in Review → Post to X (xsite.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ADMIN_CHECK, BASE, read, setup} from './helpers/bluesky.mjs';
import {site, OWNER, READY} from './helpers/worker.mjs';
import {xSiteCard, xSiteMark, xSitePools, X_SITE_APART} from '../xsite.js';
import {KOFI_KEY, KOFI_POOL, KOFI_WINDOWS, kofiText, pacificTime} from '../kofiposts.js';
import {MEMBER_KEY, MEMBER_POSTS, MEMBER_EVERY} from '../memberposts.js';
import {INVITE_KEY, INVITE_URL, INVITE_POOL, INVITE_EXTRAS} from '../inviteposts.js';
import {KOFI_URL} from '../public/pages.js';
import {xLength, X_LIMIT} from '../xtext.js';

const HOUR = 3600, at = (day, hour) => pacificTime(`2027-01-${String(day).padStart(2, '0')}`, hour * 60);
const settings = {kofi: [KOFI_KEY, {mode: 'twice', windows: KOFI_WINDOWS}], members: [MEMBER_KEY, {on: true}], discord: [INVITE_KEY, {on: true, url: INVITE_URL}]};
// The site with some of the three switched on for Bluesky. card(t) is what Review shows at t; mark(t, action) handles it.
function ready(...on) {
  const it = setup(), env = {...it.env};
  for (const name of on) it.set(settings[name][0], JSON.stringify(settings[name][1]));
  it.card = t => xSiteCard(env, t);
  it.send = async (t, data, session = {id: 'admin-session', userId: 'owner-0123456789', admin: true}) => {
    const res = await xSiteMark(env, session, data, {json: (body, status = 200) => Response.json(body, {status}), error: (message, status) => Response.json({error: message}, {status}), ADMIN_CHECK, now: () => t});
    return {status: res.status, ...await res.json()};
  };
  it.mark = async (t, action = 'posted') => { const card = await it.card(t); assert.equal((await it.send(t, {action, key: card.key, text: card.text})).status, 200); return card; };
  it.tags = async (...times) => { const out = []; for (const t of times) out.push((await it.card(t))?.tag || null); return out; };
  return it;
}

test('x site cards: whatever is on for Bluesky gets a card for X, in the shape of a story\'s card', async () => {
  assert.equal(await ready().card(at(4, 12)), null, 'nothing on, no card');
  const kofi = await ready('kofi').card(at(4, 12));
  assert.deepEqual(kofi, {key: 'site:kofi:2027-01-04', url: KOFI_URL, title: 'Support LarkPoint on Ko-fi', tag: 'Ko-fi', text: kofiText(KOFI_POOL[0]), at: 0, by: 'template', failed: false});
  const discord = await ready('discord').card(at(4, 12));
  assert.deepEqual(discord, {key: 'site:discord:2027-01-04', url: INVITE_URL, title: 'LarkPoint on Discord', tag: 'Discord', text: `${INVITE_POOL[0]}\n\n${INVITE_URL}`, at: 0, by: 'template', failed: false});
  const member = await ready('members').card(at(4, 12));
  assert.deepEqual([member.key, member.url, member.tag, member.text], ['site:member:2027-01-04', `${BASE}/#support`, 'Memberships', xSitePools({base: BASE, invite: INVITE_URL, channels: []}).member[0]]);
  // The owner's own invite, when they changed it.
  const it = ready();
  it.set(INVITE_KEY, JSON.stringify({on: true, url: 'https://discord.gg/lark-point'}));
  const own = await it.card(at(4, 12));
  assert.deepEqual([own.url, own.text.endsWith('\n\nhttps://discord.gg/lark-point')], ['https://discord.gg/lark-point', true]);
  // An invite Discord doesn't know any more (the Bluesky run found out) isn't offered for X either.
  it.set(INVITE_KEY, JSON.stringify({on: true, url: INVITE_URL, dead: {day: '2027-01-03', at: at(3, 12)}}));
  assert.equal(await it.card(at(4, 12)), null);
});
test('x site cards: every text fits X with its whole link', () => {
  const pools = xSitePools({base: BASE, invite: INVITE_URL, channels: ['headlines', 'corrections']});
  assert.deepEqual([pools.kofi.length, pools.discord.length], [KOFI_POOL.length, INVITE_POOL.length + INVITE_EXTRAS.length]);
  assert.equal(pools.member.length, MEMBER_POSTS.length, 'all five fit, the tier list too since Eagle-20\'s vote is built');
  for (const text of [...pools.kofi, ...pools.discord, ...pools.member]) {
    assert.ok(xLength(text) <= X_LIMIT, `${xLength(text)}: ${text}`);
    assert.match(text.split('\n\n').at(-1), /^https:\/\/\S+$/, 'a full link, so X counts and shows it as one');
  }
});
test('x site cards: one at a time, one of each a day, 2 hours apart, a new text each day', async () => {
  const it = ready('kofi', 'discord'), first = await it.mark(at(4, 9));
  assert.equal(first.tag, 'Ko-fi');
  assert.deepEqual(await it.tags(at(4, 9) + 60, at(4, 11) - 60, at(4, 11), at(4, 15)), [null, null, 'Discord', 'Discord']);
  await it.mark(at(4, 15));
  assert.deepEqual(await it.tags(at(4, 17), at(4, 23)), [null, null], 'both done for the day');
  const next = await it.card(at(5, 0));
  assert.deepEqual([next.key, next.text], ['site:kofi:2027-01-05', kofiText(KOFI_POOL[1])]);
  assert.equal(X_SITE_APART, 2 * HOUR);
});
test('x site cards: someone who looks once a day gets them in turn', async () => {
  const it = ready('kofi', 'discord'), seen = [];
  for (let day = 4; day < 10; day++) seen.push((await it.mark(at(day, 21))).tag);
  assert.deepEqual(seen, ['Ko-fi', 'Discord', 'Ko-fi', 'Discord', 'Ko-fi', 'Discord']);
});
test('x site cards: the texts go round in order, so none comes back before all the others had their turn', async () => {
  const it = ready('discord'), seen = [];
  for (let i = 0; i < INVITE_POOL.length + 1; i++) seen.push((await it.mark(at(1, 12) + i * 86400)).text);
  assert.equal(new Set(seen.slice(0, -1)).size, INVITE_POOL.length);
  assert.equal(seen.at(-1), seen[0]);
});
test('x site cards: Skip moves on to the next one right away, and that text isn\'t next in line again', async () => {
  const it = ready('kofi', 'discord');
  await it.mark(at(4, 9), 'skip');
  assert.deepEqual(await it.tags(at(4, 9) + 60), ['Discord'], 'nothing was posted, so there\'s no wait');
  assert.equal((await it.card(at(5, 9))).tag, 'Discord', 'the one that has waited longest');
  await it.mark(at(5, 9));
  assert.equal((await it.card(at(5, 12))).text, kofiText(KOFI_POOL[1]));
});
test('x site cards: Undo puts the same card back, and gives the wait back too', async () => {
  const it = ready('kofi', 'discord');
  await it.mark(at(3, 12));
  await it.mark(at(3, 15));
  const card = await it.mark(at(4, 9));
  assert.equal(await it.card(at(4, 9) + 60), null);
  assert.equal((await it.send(at(4, 9) + 60, {action: 'undo', key: card.key})).status, 200);
  assert.deepEqual(await it.card(at(4, 9) + 60), card);
  assert.equal((await it.send(at(4, 9) + 60, {action: 'undo', key: card.key})).status, 409, 'nothing left to put back');
  // The very first one, too.
  const fresh = ready('kofi'), one = await fresh.mark(at(4, 9));
  await fresh.send(at(4, 10), {action: 'undo', key: one.key});
  assert.deepEqual(await fresh.card(at(4, 10)), one);
  assert.deepEqual(fresh.rows("SELECT key FROM app_state WHERE key LIKE 'xsite:%'"), []);
});
test('x site cards: a membership post takes the Ko-fi card\'s place every 3 days, like on Bluesky', async () => {
  const it = ready('kofi', 'members', 'discord'), asks = [], {member} = xSitePools({base: BASE, invite: INVITE_URL, channels: []});
  for (let day = 4; day < 21; day++) {
    const two = [await it.mark(at(day, 10)), await it.mark(at(day, 13))];
    assert.equal(await it.card(at(day, 16)), null);
    assert.equal(two.filter(c => c.tag === 'Discord').length, 1, `day ${day}`);
    asks.push(two.find(c => c.tag !== 'Discord'));
  }
  assert.deepEqual(asks.map(c => c.tag === 'Memberships'), asks.map((_, i) => i % MEMBER_EVERY === 0));
  assert.deepEqual(asks.filter(c => c.tag === 'Memberships').map(c => c.text), [...member, member[0]], 'in order, then round again');
  // Skipped: the Ko-fi card doesn't come in its place that day, so it's never an extra ask.
  const skipped = ready('kofi', 'members');
  await skipped.mark(at(4, 10), 'skip');
  assert.equal(await skipped.card(at(4, 11)), null);
  assert.equal((await skipped.card(at(5, 10))).tag, 'Ko-fi');
  // Turned on after that day's Ko-fi card: from the next day.
  const later = ready('kofi');
  await later.mark(at(4, 10));
  later.set(MEMBER_KEY, JSON.stringify({on: true}));
  assert.equal(await later.card(at(4, 14)), null);
  assert.equal((await later.card(at(5, 10))).tag, 'Memberships');
});
test('x site cards: marks need unlocked admin access and a card that\'s really waiting', async () => {
  const it = ready('kofi', 'discord'), t = at(4, 9), {key} = await it.card(t), none = () => it.rows("SELECT key FROM app_state WHERE key LIKE 'xsite:%'").length;
  assert.equal((await it.send(t, {action: 'posted', key}, {id: 'admin-session', userId: 'owner-0123456789', admin: false})).status, 403);
  for (const data of [{action: 'resume', key}, {action: 'posted', key: 'site:other:2027-01-04'}, {action: 'posted', key: 'site:kofi:'}, {action: 'posted', key: 'site:kofi:2027-01-04x'}, {key}])
    assert.equal((await it.send(t, data)).status, 400, JSON.stringify(data));
  assert.equal((await it.send(t, {action: 'posted', key: 'site:kofi:2027-01-02'})).status, 409, 'a page left open for days');
  assert.equal((await it.send(t, {action: 'posted', key: 'site:kofi:2027-01-05'})).status, 409);
  assert.equal(none(), 0);
  // A page left open over midnight still counts, for its own day.
  const late = at(5, 0) + 300;
  assert.equal((await it.send(late, {action: 'posted', key})).status, 200);
  assert.equal((await it.send(late, {action: 'posted', key})).status, 409, 'once');
  assert.equal((await it.card(at(5, 3))).tag, 'Discord');
  // An ended admin session saves nothing.
  it.db.exec('UPDATE sessions SET admin_until=1');
  const before = JSON.stringify(it.rows("SELECT * FROM app_state WHERE key LIKE 'xsite:%'"));
  assert.equal((await it.send(at(5, 3), {action: 'posted', key: 'site:discord:2027-01-05'})).status, 403);
  assert.equal((await it.send(at(5, 3), {action: 'undo', key})).status, 403);
  assert.equal(JSON.stringify(it.rows("SELECT * FROM app_state WHERE key LIKE 'xsite:%'")), before);
});

// ---- The real Worker, with a stand-in for the X poster's KV namespace.
function fakeKV(entries = []) {
  const m = new Map(entries), writes = [];
  return {writes, get: async (k, type) => { const v = m.get(k); return v === undefined ? null : type === 'json' ? JSON.parse(v) : v; }, put: async (k, v) => { writes.push(k); m.set(k, String(v)); },
    delete: async k => { writes.push(k); m.delete(k); }, list: async ({prefix = ''} = {}) => ({keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({name}))})};
}
test('x site cards: Review shows it on top of the stories\' cards, and the same buttons handle it', {skip: !READY}, async () => {
  const it = await site(), story = {url: `${BASE}/story/5`, title: 'A story', tag: 'Tech', text: `A story\n\n${BASE}/story/5`, at: 1767000000000, by: 'template'};
  it.env.SITE_HOST = 'larkpointnews.com';
  it.env.XPOST = fakeKV([[`q:1767000000000:${story.url}`, JSON.stringify(story)]]);
  const session = it.signIn(OWNER, {admin: true}), look = async () => (await it.ask('/api/review?area=x', {session})).body;
  assert.deepEqual((await look()).items.map(i => i.tag), ['Tech'], 'nothing on yet');
  it.db.prepare('INSERT INTO app_state(key,value) VALUES(?,?)').run(INVITE_KEY, JSON.stringify({on: true, url: INVITE_URL}));
  const {items} = await look();
  assert.deepEqual(items.map(i => i.tag), ['Discord', 'Tech']);
  assert.deepEqual(Object.keys(items[0]).sort(), Object.keys(items[1]).sort(), 'the same fields as a story\'s card');
  assert.equal((await it.ask('/api/xpost', {session, body: {action: 'posted', key: items[0].key, text: items[0].text}})).status, 200);
  assert.deepEqual((await look()).items.map(i => i.tag), ['Tech']);
  assert.equal((await it.ask('/api/xpost', {session, body: {action: 'undo', key: items[0].key}})).status, 200);
  assert.deepEqual((await look()).items.map(i => i.tag), ['Discord', 'Tech']);
  assert.deepEqual(it.env.XPOST.writes, [], 'the poster\'s own list isn\'t touched');
  // Locked, or somebody else: nothing.
  assert.equal((await it.ask('/api/xpost', {session: it.signIn(OWNER), body: {action: 'posted', key: items[0].key}})).status, 403);
  // Without the X poster, the page says so and shows no cards, so there's none here either.
  delete it.env.XPOST;
  assert.deepEqual((await look()).items, []);
});
test('x site cards: a problem with them never takes the stories\' cards away', {skip: !READY}, async () => {
  const it = await site(), story = {url: `${BASE}/story/5`, title: 'A story', tag: 'Tech', text: 'x', at: 1, by: 'template'};
  it.env.XPOST = fakeKV([[`q:1767000000000:${story.url}`, JSON.stringify(story)]]);
  it.env.SITE_HOST = 'larkpointnews.com';
  const session = it.signIn(OWNER, {admin: true}), real = it.env.DB.prepare;
  it.db.prepare('INSERT INTO app_state(key,value) VALUES(?,?)').run(INVITE_KEY, JSON.stringify({on: true, url: INVITE_URL}));
  it.env.DB.prepare = sql => { if (/xsite/.test(sql)) throw new Error('D1 hiccup'); return real(sql); };
  const said = [], usual = console.error;
  console.error = line => said.push(line);
  const res = await it.ask('/api/review?area=x', {session});
  console.error = usual;
  assert.match(said.join(), /x site card failed.*D1 hiccup/);
  assert.deepEqual([res.status, res.body.items.map(i => i.tag)], [200, ['Tech']]);
});
test('x site cards: the page itself is unchanged, and nothing here signs in to X or posts', () => {
  assert.doesNotMatch(read('xsite.js').replace(/^\s*\/\/.*$/gm, ''), /fetch\(|x\.com|twitter/i);
  const app = read('public/app.js');
  // The Ko-fi, membership and Discord panels say where else their posts show up.
  for (const name of ['bskyKofi', 'bskyMembers', 'bskyDiscord'])
    assert.match(new RegExp(`\\nfunction ${name}\\([a-z]\\) \\{[\\s\\S]*?\\n\\}\\n`).exec(app)[0], /Post to X/, name);
});

// The owner's script (Tampermonkey, not in this repository) checks X's post box by a post's first 30 characters and, when
// X shows no "sent" message, finds the post on the profile by its first 45. X shows a post's emoji as pictures there.
test('x site cards: no emoji in the first 45 characters, so the owner\'s script recognizes its own post on X', () => {
  const pools = xSitePools({base: 'https://larkpointnews.com', invite: INVITE_URL, channels: INVITE_EXTRAS.map(x => x.channel)});
  for (const text of Object.values(pools).flat()) {
    const start = text.split(/https?:/)[0].replace(/\s+/g, ' ').trim();
    assert.doesNotMatch(start.slice(0, 45), /\p{Extended_Pictographic}/u, text);
    assert.ok(start.length >= 12, text);
  }
});

test('x site cards: the owner\'s membership posts keep their words on X, and an early emoji only moves to the end', () => {
  const {member} = xSitePools({base: 'https://larkpointnews.com', invite: INVITE_URL, channels: []}), bare = text => text.replace(/[^\p{L}\p{N}\p{P}]+/gu, ' ').trim();
  const mine = MEMBER_POSTS.map(text => `${text}\n\nhttps://larkpointnews.com/#support`);
  for (const text of member) assert.ok(mine.some(m => bare(m) === bare(text)), text);
  assert.equal(member[0], 'LarkPoint memberships are here\n\nEvery story stays free and the same for everyone. Memberships just help keep it that way, with fun extras like bird badges and no ads. 🐦🚀\n\nhttps://larkpointnews.com/#support');
  assert.match(member[1], /^Pick your craft\n\n[\s\S]* 🦜 ✈️\n\nhttps/);
  assert.ok(member.slice(2).every(text => mine.includes(text)), 'the others are the owner\'s, to the letter');
});
