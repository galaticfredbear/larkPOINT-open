// The daily "join our Discord" post on Bluesky (inviteposts.js, blueskyauto.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ROOT, read, BASE, NOW, pacificDay, setup} from './helpers/bluesky.mjs';
import {READY, site} from './helpers/worker.mjs';
import {INVITE_KEY, INVITE_URL, INVITE_POOL, INVITE_EXTRAS, INVITE_CARD, INVITE_FROM, INVITE_UNTIL, invitePool, inviteText, inviteTime,
  inviteUrl, inviteSettings} from '../inviteposts.js';
import {KOFI_KEY, KOFI_WINDOWS, KOFI_NO_REPEAT_DAYS, planDay, pacific, pacificTime, clockText} from '../kofiposts.js';
import {MEMBER_KEY} from '../memberposts.js';
import {MAP_POST_KEY, MAP_POST_FROM} from '../mapposts.js';
import {PERCH_KEY, SIREN_KEY} from '../discord.js';
import {graphemes, BSKY_LIMIT} from '../bluesky.js';
import {blueskyAutoView, ON_KEY} from '../blueskyauto.js';
import {xLength, X_LIMIT} from '../xtext.js';

const KOFI = {mode: 'twice', windows: KOFI_WINDOWS};
const everyText = [...INVITE_POOL, ...INVITE_EXTRAS.map(x => x.text)];
// A database with automatic posting on for weeks, and what was asked for.
function ready({kofi = KOFI, members = false, map = false, invite = {on: true, url: INVITE_URL}} = {}) {
  const it = setup();
  it.set(ON_KEY, NOW - 30 * 86400);
  if (kofi) it.set(KOFI_KEY, JSON.stringify(kofi));
  if (members) it.set(MEMBER_KEY, JSON.stringify({on: true}));
  if (map) it.set(MAP_POST_KEY, JSON.stringify({on: true}));
  if (invite) it.set(INVITE_KEY, JSON.stringify(invite));
  // Runs through a whole day (every `step` minutes) and returns the posts about the site: [{why, minute, post}].
  it.day = async (day, {step = 10, from = 9 * 60, to = 21 * 60, random} = {}) => {
    const out = [];
    for (let minute = from; minute <= to; minute += step) {
      const before = it.sky.posts().length, {why} = await it.run(pacificTime(day, minute), random);
      if (it.sky.posts().length > before) out.push({why, minute, post: it.sky.posts().at(-1)});
    }
    return out;
  };
  return it;
}
const discordPost = (db, channel, at) => db.prepare(`INSERT INTO discord_posts(channel,ref,story_id,title,status,tried_at,created_at,posted_at)
  VALUES(?,?,1,'A story','posted',?,?,?)`).run(channel, `${channel}:${at}`, at, at, at);

// ---- The words.
test('discord invites: enough texts that none repeats within 2 weeks, each fitting Bluesky and X with the whole invite', () => {
  assert.ok(INVITE_POOL.length > KOFI_NO_REPEAT_DAYS, `${INVITE_POOL.length} texts`);
  assert.equal(new Set(everyText).size, everyText.length, 'no two alike');
  for (const body of everyText) {
    const text = inviteText(body, INVITE_URL);
    assert.ok(text.endsWith('\n\ndiscord.gg/yourinvite'), body);
    assert.ok(graphemes(text) <= BSKY_LIMIT, `${graphemes(text)} on Bluesky: ${body}`);
    assert.ok(xLength(`${body}\n\n${INVITE_URL}`) <= X_LIMIT, `${xLength(`${body}\n\n${INVITE_URL}`)} on X: ${body}`);
    assert.match(body, /Discord/);
    assert.doesNotMatch(body, /https?:|discord\.gg|!!|\bmust\b|\burgent|giveaway|\bmembers?\b|\d+ (?:birds|readers|people)|@\w/i, `calm and honest: ${body}`);
  }
});
test('discord invites: a text about what LarkPoint posts there is only used while it really does', () => {
  assert.deepEqual(invitePool([]), INVITE_POOL);
  for (const body of INVITE_POOL) assert.doesNotMatch(body, /#headlines|#corrections|new stor(?:y|ies) (?:land|show)|are posted/i, body);
  const heads = INVITE_EXTRAS.filter(x => x.channel === 'headlines').map(x => x.text), fixes = INVITE_EXTRAS.filter(x => x.channel === 'corrections').map(x => x.text);
  assert.ok(heads.length && fixes.length && heads.length + fixes.length === INVITE_EXTRAS.length);
  assert.deepEqual(invitePool(['headlines']), [...INVITE_POOL, ...heads]);
  assert.deepEqual(invitePool(['headlines', 'corrections']), [...INVITE_POOL, ...heads, ...fixes]);
});

// ---- The link.
test('discord invites: a link is a Discord invite, however it was copied, and nothing else', () => {
  for (const text of ['https://discord.gg/yourinvite', 'discord.gg/yourinvite', ' http://discord.gg/yourinvite/ ', 'https://discord.com/invite/yourinvite',
    'www.discord.com/invite/yourinvite', 'https://discordapp.com/invite/yourinvite?event=1', 'HTTPS://Discord.gg/yourinvite#x'])
    assert.equal(inviteUrl(text), INVITE_URL, text);
  assert.equal(inviteUrl('discord.gg/lark-point'), 'https://discord.gg/lark-point');
  for (const text of ['', null, undefined, 5, {}, 'yourinvite', 'https://discord.gg/', 'https://discord.gg/a b', 'https://discord.gg.example.com/yourinvite', 'https://example.com/discord.gg/yourinvite',
    'https://discord.com/channels/1585036454294458450', 'https://discord.com/api/webhooks/123456789012345678/abc', 'javascript:alert(1)', 'https://discord.gg/yourinvite and more'])
    assert.equal(inviteUrl(text), null, String(text));
});
test('discord invites: off until switched on, with the owner\'s link filled in', () => {
  assert.equal(INVITE_URL, 'https://discord.gg/yourinvite');
  for (const value of [null, undefined, {}, {on: 'yes'}, {on: 1}]) assert.deepEqual(inviteSettings(value), {on: false, url: INVITE_URL, dead: null}, JSON.stringify(value));
  assert.deepEqual(inviteSettings({on: true, url: 'https://discord.gg/other', dead: {day: '2026-12-23', at: 5}}), {on: true, url: 'https://discord.gg/other', dead: {day: '2026-12-23', at: 5}});
});

// ---- The day's time.
test('discord invites: a time from 10 AM to 7 PM, 2 hours or more from the day\'s Ko-fi and membership posts, not the same every day', () => {
  const times = new Set();
  for (let i = 0; i < 400; i++) {
    const day = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), busy = planDay(day, KOFI).map(p => p.minute), time = inviteTime(day, busy);
    assert.ok(time.minute >= INVITE_FROM && time.minute <= INVITE_UNTIL, `${day} at ${clockText(time.minute)}`);
    for (const b of busy) assert.ok(Math.abs(time.minute - b) >= 120, `${day}: ${clockText(time.minute)} and ${clockText(b)}`);
    const next = busy.filter(b => b > time.minute)[0];
    assert.ok(time.end >= time.minute && (next === undefined || time.end <= next - 60), `${day}: a late one still keeps an hour from ${next}`);
    assert.deepEqual(inviteTime(day, [...busy].reverse()), time, 'the same all day');
    times.add(time.minute);
  }
  assert.ok(times.size > 100, `${times.size} different times`);
  assert.deepEqual([INVITE_FROM, INVITE_UNTIL], [10 * 60, 19 * 60], 'never in the morning or at night, like Ko-fi posts');
});
test('discord invites: with no other post that day any time will do; in a full day it takes the widest gap, never closer than an hour', () => {
  const times = Array.from({length: 60}, (_, i) => inviteTime(`2027-03-${i}`, []).minute);
  assert.ok(new Set(times).size > 30 && times.every(m => m >= INVITE_FROM && m <= INVITE_UNTIL));
  // Sunday's map post at 2 PM, right between the two Ko-fi posts.
  const time = inviteTime('2026-12-27', [12 * 60, 14 * 60, 16 * 60 + 30]);
  assert.ok(time.minute === 10 * 60 || time.minute >= 18 * 60 + 30, `${clockText(time.minute)}: before the first or after the last, where there's 2 hours`);
  assert.equal(inviteTime('2026-12-27', [11 * 60, 13 * 60, 15 * 60, 17 * 60, 18 * 60 + 30]).minute % 60, 0);
  assert.equal(inviteTime('2026-12-27', [600, 700, 800, 900, 1000, 1100]), null, 'no room: none that day');
});

// ---- The run.
test('discord invite run: off until it\'s turned on, then one a day between the Ko-fi posts, a new text each day for 2 weeks', async () => {
  const it = ready({invite: null}), seen = [];
  assert.deepEqual((await it.day(pacificDay(16))).map(p => p.why), ['ko-fi', 'ko-fi'], 'off by default');
  it.set(INVITE_KEY, JSON.stringify({on: true, url: INVITE_URL}));
  for (let back = 15; back >= 1; back--) {
    const day = pacificDay(back), out = await it.day(day), at = out.findIndex(p => p.why === 'discord');
    assert.deepEqual(out.map(p => p.why).sort(), ['discord', 'ko-fi', 'ko-fi'], day);
    const planned = inviteTime(day, planDay(day, KOFI).map(p => p.minute)).minute;
    assert.ok(out[at].minute >= planned && out[at].minute < planned + 10, `${day}: at its time`);
    for (const p of out) if (p.why === 'ko-fi') assert.ok(Math.abs(p.minute - out[at].minute) >= 110, `${day}: well away from the Ko-fi posts`);
    seen.push(out[at].post.text);
  }
  // The first and the last are 14 days apart, when a text may come back, so any 14 days in a row are what counts.
  for (const fortnight of [seen.slice(0, 14), seen.slice(1)]) assert.equal(new Set(fortnight).size, 14, 'none repeated within 2 weeks');
  assert.ok(seen.every(text => INVITE_POOL.includes(text.replace('\n\ndiscord.gg/yourinvite', ''))));
  assert.equal(it.rows("SELECT COUNT(*) AS n FROM bluesky_posts WHERE ref LIKE 'discord:%' AND kind='about' AND status='posted'")[0].n, 15);
});
test('discord invite run: the invite itself is the link, with nothing added, and a card with the site\'s picture', async () => {
  const it = ready(), out = await it.day(pacificDay(2)), {post} = out.find(p => p.why === 'discord');
  assert.equal(post.facets.length, 1);
  assert.equal(post.facets[0].features[0].uri, INVITE_URL, 'no ?via= on an invite');
  assert.equal(Buffer.from(post.text).subarray(post.facets[0].index.byteStart, post.facets[0].index.byteEnd).toString(), 'discord.gg/yourinvite');
  assert.deepEqual(post.embed.external, {uri: INVITE_URL, ...INVITE_CARD, thumb: post.embed.external.thumb});
  assert.equal(post.embed.external.thumb.ref.$link, 'bafkreithumb');
  assert.deepEqual(post.langs, ['en']);
  assert.ok(post.text.split('\n\n')[0].length > 20);
});
test('discord invite run: on a membership day it keeps away from that post too, and from Sunday\'s map post', async () => {
  const it = ready({members: true}), day = pacificDay(3), out = await it.day(day);
  assert.deepEqual(out.map(p => p.why).sort(), ['discord', 'ko-fi', 'membership']);
  for (let i = 1; i < out.length; i++) assert.ok(out[i].minute - out[i - 1].minute >= 110, out.map(p => `${p.why} ${clockText(p.minute)}`).join());
  // With Ko-fi posts off, a membership post has a time of its own, and the invite still keeps away from it.
  const alone = ready({kofi: null, members: true}), two = await alone.day(day);
  assert.deepEqual(two.map(p => p.why).sort(), ['discord', 'membership']);
  assert.ok(Math.abs(two[0].minute - two[1].minute) >= 110);
  // A Sunday whose time would be right around the map post's, if it didn't keep away from it.
  const usual = sunday => inviteTime(sunday, planDay(sunday, KOFI).map(p => p.minute)).minute;
  let back = 1;
  while (new Date(pacificDay(back) + 'T12:00:00Z').getUTCDay() !== 0 || Math.abs(usual(pacificDay(back)) - MAP_POST_FROM) >= 50) back++;
  const sunday = pacificDay(back), time = async options => (await ready(options).day(sunday)).find(p => p.why === 'discord').minute;
  assert.ok(Math.abs(await time({}) - MAP_POST_FROM) < 60, 'without a map post that time is free');
  assert.ok(Math.abs(await time({map: true}) - MAP_POST_FROM) >= 60);
});
test('discord invite run: another post about the site in the last hour makes it wait', async () => {
  const it = ready({kofi: null}), day = pacificDay(2), {minute} = inviteTime(day, []);
  it.db.prepare(`INSERT INTO bluesky_posts(kind,ref,lang,title,text,status,how,created_at,posted_at) VALUES('about','kofi:late','en','Ko-fi','x','posted','auto',?,?)`)
    .run(pacificTime(day, minute - 20), pacificTime(day, minute - 20));
  assert.equal((await it.run(pacificTime(day, minute + 1))).why, 'nothing new', '20 minutes after a late Ko-fi post');
  assert.equal((await it.run(pacificTime(day, minute + 30))).why, 'nothing new');
  assert.equal((await it.run(pacificTime(day, minute + 41))).why, 'discord', 'an hour after it');
});
test('discord invite run: a text about LarkPoint\'s own posts there needs them on, and one in the last week', async () => {
  const day = pacificDay(2), last = () => 0.999999, go = async (...posts) => {
    const it = ready({kofi: null});
    for (const [channel, back, key] of posts) { discordPost(it.db, channel, pacificTime(day, 0) - back * 86400); if (key) it.set(key, 5); }
    return (await it.day(day, {random: last}))[0].post.text.split('\n\n')[0];
  };
  const heads = INVITE_EXTRAS.filter(x => x.channel === 'headlines').map(x => x.text), fixes = INVITE_EXTRAS.filter(x => x.channel === 'corrections').map(x => x.text);
  assert.equal(await go(), INVITE_POOL.at(-1));
  assert.equal(await go(['headlines', 1, PERCH_KEY]), heads.at(-1));
  assert.equal(await go(['headlines', 1, PERCH_KEY], ['corrections', 3, SIREN_KEY]), fixes.at(-1));
  assert.equal(await go(['headlines', 1, null], ['corrections', 3, null]), INVITE_POOL.at(-1), 'switched off since');
  assert.equal(await go(['headlines', 9, PERCH_KEY], ['corrections', 9, SIREN_KEY]), INVITE_POOL.at(-1), 'nothing posted there for a week');
});

// ---- A dead invite.
test('discord invite run: it asks Discord once before posting; a dead invite is never posted, and Review hears about it', async () => {
  const it = ready({kofi: null}), day = pacificDay(2);
  it.sky.invite = 'dead';
  assert.deepEqual(await it.day(day), []);
  assert.equal(it.sky.calls.filter(c => c.nsid === 'invite').length, 1, 'asked once that day, not every minute');
  assert.equal(it.sky.calls.find(c => c.nsid === 'invite').code, 'yourinvite');
  assert.match(it.sky.calls.find(c => c.nsid === 'invite').agent, /^DiscordBot \(https:\/\/larkpointnews\.com, /);
  assert.equal(it.rows("SELECT COUNT(*) AS n FROM bluesky_posts WHERE ref LIKE 'discord:%'")[0].n, 0);
  const saved = JSON.parse(it.rows(`SELECT value FROM app_state WHERE key='${INVITE_KEY}'`)[0].value);
  assert.deepEqual([saved.on, saved.url, saved.dead.day], [true, INVITE_URL, day], 'still on, with a note');
  assert.equal((await blueskyAutoView(it.env, pacificTime(day, 20 * 60), {fetchFn: it.sky.fetchFn})).discord.dead, saved.dead.at);
  // The next day it asks again, in case Discord was wrong or the invite was fixed; a post takes the note away.
  it.sky.invite = 'ok';
  assert.deepEqual((await it.day(pacificDay(1))).map(p => p.why), ['discord']);
  assert.equal((await blueskyAutoView(it.env, NOW, {fetchFn: it.sky.fetchFn})).discord.dead, null);
});
test('discord invite run: when Discord gives no clear answer the post still goes out', async () => {
  for (const answer of ['down', 'busy']) {
    const it = ready({kofi: null});
    it.sky.invite = answer;
    assert.deepEqual((await it.day(pacificDay(2))).map(p => p.why), ['discord'], answer);
  }
});
test('discord invite run: a try that failed goes again at its time with the same text and link, and only once', async () => {
  // A day whose time leaves room for another try.
  let back = 1;
  while (inviteTime(pacificDay(back), []).minute > 17 * 60) back++;
  const it = ready({kofi: null}), day = pacificDay(back), {minute} = inviteTime(day, []), real = it.sky.fetchFn;
  let broken = true;
  it.sky.fetchFn = (url, init) => (broken && String(url).includes('createRecord') ? Promise.resolve(new Response('{}', {status: 503})) : real(url, init));
  const go = async m => (await it.run(pacificTime(day, m))).why;
  await go(minute + 1);
  const [row] = it.rows("SELECT text,status,rkey FROM bluesky_posts WHERE ref LIKE 'discord:%'");
  assert.equal(row.status, 'failed');
  broken = false;
  it.set(INVITE_KEY, JSON.stringify({on: true, url: 'https://discord.gg/newer-one'}));
  assert.equal(await go(minute + 5), 'nothing new', 'not before its next try');
  assert.equal(await go(minute + 25), 'discord');
  const post = it.sky.posts().at(-1);
  assert.deepEqual([post.text, post.facets[0].features[0].uri, post.embed.external.uri], [row.text, INVITE_URL, INVITE_URL]);
  assert.equal(await go(minute + 60 * 2), 'nothing new');
  assert.equal(it.rows("SELECT COUNT(*) AS n FROM bluesky_posts WHERE ref LIKE 'discord:%'")[0].n, 1);
});

// ---- Review.
test('discord invite review: the switch and the link need unlocked admin access; the link is checked before it\'s saved', async () => {
  const it = setup(), {act, sky} = it, saved = () => JSON.parse(it.rows(`SELECT value FROM app_state WHERE key='${INVITE_KEY}'`)[0]?.value || 'null');
  const post = data => act({action: 'discord', on: true, url: INVITE_URL, ...data});
  assert.equal((await act({action: 'discord', on: true, url: INVITE_URL}, {id: 'admin-session', userId: 'owner-0123456789', admin: false})).status, 403);
  assert.equal((await post({on: 'yes'})).status, 400);
  const bad = await post({url: 'https://discord.com/api/webhooks/123456789012345678/secret-secret'});
  assert.equal(bad.status, 400);
  assert.match(bad.error, /discord\.gg\//);
  assert.doesNotMatch(bad.error, /secret|webhook/i, 'what was pasted is never said back');
  assert.equal(saved(), null, 'nothing saved so far');
  const good = await post({url: ' discord.com/invite/yourinvite '});
  assert.deepEqual([good.status, good.server, good.expires], [200, 'Larkpoint NewsRoom', null]);
  assert.deepEqual(saved(), {on: true, url: INVITE_URL});
  // An invite that Discord doesn't know isn't saved.
  sky.invite = 'dead';
  const dead = await post({url: 'https://discord.gg/oldone'});
  assert.equal(dead.status, 409);
  assert.match(dead.error, /Discord doesn't know that invite/);
  assert.deepEqual(saved(), {on: true, url: INVITE_URL});
  // Turning it off always works.
  assert.equal((await post({on: false, url: 'https://discord.gg/oldone'})).status, 200);
  assert.deepEqual(saved(), {on: false, url: 'https://discord.gg/oldone'});
  sky.invite = 'ok';
  // Even with an empty or broken link in the box: the last good one is kept.
  for (const url of ['', '   ', 'https://example.com', undefined]) {
    await post();
    sky.invite = 'dead';
    assert.equal((await post({on: false, url})).status, 200, `off with ${JSON.stringify(url)}`);
    assert.deepEqual(saved(), {on: false, url: INVITE_URL});
    sky.invite = 'ok';
  }
  // One that runs out is saved, and Review says when; so is one that can't be checked right now.
  Object.assign(sky, {invite: 'ok', expires: '2027-01-05T10:00:00+00:00'});
  assert.equal((await post()).expires, Date.parse('2027-01-05T10:00:00Z') / 1000);
  sky.invite = 'down';
  const unsure = await post();
  assert.deepEqual([unsure.status, unsure.server], [200, null]);
  // An ended admin session saves nothing.
  sky.invite = 'ok';
  it.db.exec('UPDATE sessions SET admin_until=1');
  assert.equal((await post({on: false})).status, 403);
  assert.equal(saved().on, true);
});
test('discord invite review: today\'s time, how it went, the texts and the latest ones', async () => {
  const it = ready(), day = pacificDay(1), view = async minute => (await blueskyAutoView(it.env, pacificTime(day, minute), {fetchFn: it.sky.fetchFn})).discord;
  const time = inviteTime(day, planDay(day, KOFI).map(p => p.minute));
  const morning = await view(9 * 60);
  assert.deepEqual([morning.on, morning.url, morning.dead, morning.today.time, morning.today.status], [true, INVITE_URL, null, clockText(time.minute), null]);
  assert.deepEqual([morning.posts, morning.recent], [INVITE_POOL, []]);
  await it.day(day);
  const evening = await view(20 * 60);
  assert.equal(evening.today.status, 'posted');
  assert.equal((await blueskyAutoView(ready().env, pacificTime(day, 20 * 60), {fetchFn: it.sky.fetchFn})).discord.today.status, 'late', 'turned on after today\'s time');
  assert.equal(evening.recent.length, 1);
  assert.deepEqual([evening.recent[0].day, evening.recent[0].status], [day, 'posted']);
  assert.match(evening.recent[0].link, /^https:\/\/bsky\.app\//);
  it.set(INVITE_KEY, JSON.stringify({on: false, url: INVITE_URL}));
  assert.equal((await view(20 * 60)).today, null, 'off: no time');
});
test('discord invite review page: the switch, the link box, today\'s time and a warning when the invite is dead', async () => {
  const source = /\nfunction bskyDiscord\([a-z]\) \{[\s\S]*?\n\}\n/.exec(read('public/app.js'))?.[0];
  assert.ok(source, 'bskyDiscord()');
  const node = (tag, text, cls) => ({tag, text, cls, children: [], listeners: {}, append(...c) { this.children.push(...c.filter(Boolean)); return this; }, setAttribute(k, v) { this[k] = v; }, addEventListener() {}});
  const sent = [], notes = [], answer = {server: 'Larkpoint NewsRoom', expires: null}, helpers = {el: node, block: (p, ...c) => p.append(...c.filter(Boolean)),
    outLink: (l, h) => Object.assign(node('a', l), {href: h}), button: (l, a, c) => Object.assign(node('button', l, c), {action: a}),
    api: async (p, b) => { sent.push([p, b]); return answer; }, notify: text => notes.push(text), render: async () => {}, caTime: t => `time ${t}`};
  const draw = data => {
    const panel = new Function(...Object.keys(helpers), source + 'return bskyDiscord;')(...Object.values(helpers))({on: true, url: INVITE_URL, dead: null, today: {time: '2:10 PM', status: null},
      posts: ['First one', 'Second one'], recent: [], ...data});
    const all = [], walk = n => { if (n && typeof n === 'object') { all.push(n); (n.children || []).forEach(walk); } };
    walk(panel);
    return {all, words: all.map(n => (typeof n.text === 'string' ? n.text : '')).join(' | ')};
  };
  assert.match(draw({}).words, /On\. Today: 2:10 PM\./);
  assert.match(draw({today: {time: '2:10 PM', status: 'posted'}}).words, /Today: 2:10 PM \(posted\)/);
  assert.match(draw({today: {time: '2:10 PM', status: 'late'}}).words, /Today: 2:10 PM \(that's over, so the next one is tomorrow\)/);
  assert.match(draw({today: {time: '2:10 PM', status: 'failed'}}).words, /didn't go out/);
  assert.match(draw({today: null, on: false}).words, /Off for now/);
  assert.match(draw({today: null}).words, /On\. No room for one today/);
  assert.match(draw({dead: 5}).words, /Discord doesn't know this invite any more \(checked time 5\)/);
  const {all, words} = draw({on: false, today: null});
  assert.ok(words.includes('First one') && words.includes('Second one'));
  const box = all.find(n => n.tag === 'input'), pick = all.find(n => n.tag === 'select'), save = all.find(n => n.tag === 'button');
  assert.equal(box.value, INVITE_URL);
  Object.assign(box, {value: 'discord.gg/abc'});
  pick.value = 'on';
  await save.action();
  assert.deepEqual(sent, [['bluesky', {action: 'discord', on: true, url: 'discord.gg/abc'}]]);
  assert.match(notes[0], /on.*Larkpoint NewsRoom/i);
  answer.expires = 77;
  await save.action();
  assert.match(notes[1], /stops working time 77/);
  Object.assign(answer, {expires: null, server: null});
  await save.action();
  assert.match(notes[2], /couldn't check/i);
  // It's in the page's data and drawn with the others.
  assert.match(read('public/app.js'), /data\.auto\.discord \? \[bskyDiscord\(data\.auto\.discord\)\]/);
});
test('discord invites: the invite is public, but no webhook address is ever in the code', () => {
  assert.doesNotMatch(read('inviteposts.js') + read('discordapi.js') + read('blueskyauto.js'), /webhooks\/\d/);
  assert.ok(ROOT);
  assert.equal(BASE, 'https://larkpointnews.com');
});

// ---- larkpointnews.com/discord: the short address of the Discord server, which the site's menu links to. It follows the
// invite chosen in Review, so a new one there never leaves an old one in the menu.
test('/discord opens the invite chosen in Review, the first one until then, for anyone', {skip: READY ? false : 'needs Node 22.15 or newer'}, async () => {
  const s = await site(), go = async path => { const r = await s.ask(path); return [r.status, r.headers.get('Location')]; };
  const save = value => s.db.prepare('INSERT OR REPLACE INTO app_state(key,value) VALUES(?,?)').run(INVITE_KEY, value);
  assert.deepEqual(await go('/discord'), [302, INVITE_URL]);
  assert.deepEqual(await go('/discord/'), [302, INVITE_URL]);
  assert.equal((await s.ask('/discord')).headers.get('Cache-Control'), 'public, max-age=300', 'a new invite shows within 5 minutes');
  save(JSON.stringify({on: false, url: 'https://discord.gg/NewPerch42'}));
  assert.deepEqual(await go('/discord'), [302, 'https://discord.gg/NewPerch42'], 'also while the daily posts are off');
  for (const value of ['not json', JSON.stringify({url: 'https://evil.example/x'})]) {
    save(value);
    assert.deepEqual(await go('/discord'), [302, INVITE_URL], 'only ever an invite to Discord');
  }
  s.env.DB = {prepare() { throw new Error('D1 is down'); }};
  assert.deepEqual(await go('/discord'), [302, INVITE_URL], 'the database is no reason to lose a reader');
  const first = JSON.parse(read('wrangler.json')).assets.run_worker_first;
  assert.ok(first.includes('/discord') && first.includes('/discord/') && !first.includes('/discord/*'), 'or a tap on it gets the "not found" page');
});
