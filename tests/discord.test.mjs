// Discord posts (discord.js) against a stand-in for Discord: Ping Perch (new stories to #headlines, one topic role each,
// big ones to #breaking, silent copies in topic channels) and Correction Siren (#corrections). Off until switched on,
// nothing from before that, nothing twice, every answer Discord can give, and a webhook's address that never leaks.
import test from 'node:test';
import assert from 'node:assert/strict';
import {READY} from './helpers/worker.mjs';
import {discordSite as setup, address, channelId, hookId, ROLES, TAGS, SECRET, GUILD, T0} from './helpers/discord.mjs';
import {webhook, hookState, discordCleanup, ROW_MINUTES, BIG_PER_DAY, BIG_HOURS, STUCK_MINUTES, FRESH_HOURS, SETTLE, LOG_DAYS} from '../discord.js';
import {storyMessage, correctionMessage, tagKey, SILENT} from '../discordtopics.js';
import {NAMES} from '../draftrules.js';

const live = {skip: READY ? false : 'needs Node 22.15 or newer'};
const BASE = 'https://larkpointnews.com', MIN = 60, HOUR = 3600, DAY = 86400;

const said = post => /story\/(\d+)\?via=discord/.exec(post.body.content)[1] * 1;
const pinged = post => post.body.allowed_mentions.roles ?? [];

// ---- The webhooks.
test('discord: a secret counts only when it is a webhook address on Discord itself', () => {
  const env = v => ({DISCORD_WEBHOOK_HEADLINES: v}), good = address('headlines');
  for (const v of [good, ` ${good}\n`, `"${good}"`, `DISCORD_WEBHOOK_HEADLINES=${good}`, `${good}/`, `${good}?wait=true`, good.replace('/api/', '/api/v10/'),
    address('headlines', 'discordapp.com'), address('headlines', 'ptb.discord.com'), address('headlines', 'canary.discord.com')]) {
    assert.deepEqual(webhook(env(v), 'headlines'), {id: hookId('headlines'), token: SECRET}, v);
    assert.equal(hookState(env(v), 'headlines'), 'saved');
  }
  for (const v of ['headlines', good.replace('https:', 'http:'), address('headlines', 'discord.com.evil.test'), address('headlines', 'notdiscord.com'), address('headlines', 'discord.com@evil.test'),
    `${good}/slack`, `${good}/github`, good.slice(0, good.lastIndexOf('/')), 'https://discord.gg/abcdef']) {
    assert.equal(webhook(env(v), 'headlines'), null, v);
    assert.equal(hookState(env(v), 'headlines'), 'wrong', v);
  }
  for (const v of [undefined, '', '  ']) assert.equal(hookState(env(v), 'headlines'), 'missing');
});

// ---- Ping Perch.
test('discord: without webhooks nothing is even looked up, and while both are off one setting is read a minute', live, async () => {
  const bare = await setup({hooks: []}), off = await setup({perch: 0, siren: 0});
  for (const [s, reads, why] of [[bare, 0, 'not set up'], [off, 1, 'off']]) {
    s.story(T0 + 30);
    const prepare = s.env.DB.prepare;
    let n = 0;
    s.env.DB.prepare = sql => { n++; return prepare(sql); };
    assert.deepEqual(await s.run(T0 + MIN), {posted: 0, why});
    assert.equal(n, reads, why);
    assert.equal(s.discord.calls.length, 0);
  }
});

test('discord: a story published after the switch goes to #headlines and pings its topic role', live, async () => {
  const {discord, story, run, rows} = await setup();
  story(T0 - 10, {title: 'Published before the switch'});
  const title = 'Senate passes the farm bill 88-9', summary = 'The Senate passed the farm bill on Thursday night. It goes to the president.', id = story(T0 + 30, {title, summary});
  assert.deepEqual(await run(T0 + MIN), {posted: 1, why: 'posted'});
  assert.deepEqual(discord.calls.map(c => [c.key, c.method]), [['headlines', 'GET'], ['headlines', 'POST']], 'a first read shows the webhook works');
  const [post] = discord.posts(), [row] = rows();
  assert.deepEqual(post.body, storyMessage({id, title, summary, category: 'Congress', reviewed_at: T0 + 30}, {base: BASE, topic: 'world', roles: [ROLES.world]}));
  assert.deepEqual([post.wait, post.type], [true, 'application/json']);
  assert.match(post.agent, /^DiscordBot \(https:\/\/larkpointnews\.com, [\d.]+\)$/);
  assert.deepEqual([row.channel, row.ref, row.story_id, row.title, row.status, row.how, row.pinged, row.posted_at], ['headlines', String(id), id, title, 'posted', 'auto', 'world', T0 + MIN]);
  assert.equal(row.link, `https://discord.com/channels/${GUILD}/${channelId('headlines')}/700000000000000001`);
  assert.deepEqual(await run(T0 + 10 * MIN), {posted: 0, why: 'nothing new'});
  assert.equal(discord.posts().length, 1, 'the older story never goes out');
});

test('discord: oldest first, one at a time, two minutes apart to start', live, async () => {
  const {discord, story, minutes, run, put} = await setup();
  const ids = [story(T0 + 10), story(T0 + 20), story(T0 + 30)];
  assert.deepEqual((await minutes(T0 + MIN, T0 + 5 * MIN)).map(r => r.why), ['posted', 'gap', 'posted', 'gap', 'posted']);
  assert.deepEqual(discord.posts('headlines').map(said), ids);
  put('discord:set', JSON.stringify({roles: ROLES, gap: 10}));
  story(T0 + 5 * MIN);
  assert.equal((await run(T0 + 9 * MIN)).why, 'gap', 'a new gap counts right away');
  assert.equal((await run(T0 + 15 * MIN)).why, 'posted');
});

test('discord: a story more than a day old is left out', live, async () => {
  const {discord, story, run} = await setup();
  story(T0 + 10);
  assert.equal(FRESH_HOURS, 24);
  assert.deepEqual(await run(T0 + DAY + MIN), {posted: 0, why: 'nothing new'});
  assert.equal(discord.calls.length, 0);
});

test('discord: two runs at once send a story once', live, async () => {
  const {discord, story, run, rows} = await setup();
  story(T0 + 10);
  const both = await Promise.all([run(T0 + MIN), run(T0 + MIN), run(T0 + MIN)]);
  assert.equal(discord.posts().length, 1);
  assert.equal(both.reduce((n, r) => n + r.posted, 0), 1);
  assert.equal(rows().length, 1);
});

test('discord: a topic channel gets a silent copy, only when its webhook is saved', live, async () => {
  const {discord, story, minutes, rows} = await setup({hooks: ['headlines', 'space']});
  const space = story(T0 + 10, {category: 'Science & Space', title: 'NASA releases the first images from the Roman Space Telescope'}), senate = story(T0 + 20);
  await minutes(T0 + MIN, T0 + 6 * MIN);
  assert.deepEqual(discord.posts().map(p => [p.key, said(p), pinged(p)]), [['headlines', space, [ROLES.space]], ['space', space, []], ['headlines', senate, [ROLES.world]]]);
  assert.equal(discord.posts('space')[0].body.flags, SILENT);
  assert.equal(discord.posts('headlines')[0].body.flags, undefined);
  assert.deepEqual(rows('space').map(r => [r.status, r.pinged]), [['posted', null]]);
});

test('discord: the role is pinged for every story, or less often when set that way', live, async () => {
  const every = await setup();
  for (let i = 0; i < 3; i++) every.story(T0 + 10 + i);
  await every.minutes(T0 + MIN, T0 + 5 * MIN);
  assert.deepEqual(every.discord.posts().map(pinged), [[ROLES.world], [ROLES.world], [ROLES.world]]);

  const hourly = await setup({set: {ping: 60}});
  hourly.story(T0 + 10); hourly.story(T0 + 20); hourly.story(T0 + 30, {category: 'Sports', title: 'Lakers win the NBA Cup'});
  await hourly.minutes(T0 + MIN, T0 + 5 * MIN);
  assert.deepEqual(hourly.discord.posts().map(pinged), [[ROLES.world], [], [ROLES.sports]], 'each topic has its own hour');
  hourly.story(T0 + HOUR);
  await hourly.run(T0 + HOUR + 2 * MIN);
  assert.deepEqual(pinged(hourly.discord.posts().at(-1)), [ROLES.world]);

  const never = await setup({set: {ping: -1}});
  never.story(T0 + 10);
  await never.run(T0 + MIN);
  assert.deepEqual(pinged(never.discord.posts()[0]), []);
});

test('discord: no role saved, or no topic, means no ping and no stray text', live, async () => {
  const {discord, story, minutes, rows} = await setup({roles: {sports: ROLES.sports}});
  story(T0 + 10); story(T0 + 20, {category: 'Entertainment', title: 'Dick Van Dyke turns 101'});
  await minutes(T0 + MIN, T0 + 3 * MIN);
  for (const p of discord.posts()) { assert.deepEqual(pinged(p), []); assert.ok(p.body.content.endsWith('?via=discord>')); }
  assert.deepEqual(rows().map(r => r.pinged), [null, null]);
});

test('discord: a role Discord does not count is noted until a ping works', live, async () => {
  const {discord, story, run, state} = await setup();
  discord.deaf.add(ROLES.world);
  story(T0 + 10);
  await run(T0 + MIN);
  assert.deepEqual(Object.keys(state().quiet), [ROLES.world]);
  discord.deaf.clear();
  story(T0 + 2 * MIN);
  await run(T0 + 3 * MIN);
  assert.deepEqual(state().quiet, {});
});

// ---- A role of its own for every tag, next to the topics' roles.
test('discord: a story pings its topic\'s role and its tag\'s role, in one post', live, async () => {
  const {discord, story, run, rows} = await setup({roles: {...ROLES, ...TAGS}});
  story(T0 + 10, {category: 'CA Health', title: 'Kaiser reaches a deal with nurses'});
  await run(T0 + MIN);
  assert.equal(discord.posts().length, 1);
  assert.deepEqual(pinged(discord.posts()[0]), [ROLES.california, TAGS['tag:cahealth']]);
  assert.equal(rows()[0].pinged, 'california,tag:cahealth');
});

test('discord: every one of the 26 tags pings its own role, also when no topic fits', live, async () => {
  const {discord, story, minutes} = await setup({roles: TAGS, set: {gap: 1}});
  NAMES.forEach((category, i) => story(T0 + 1 + i, {category, title: `Dick Van Dyke turns ${i}`}));
  await minutes(T0 + MIN, T0 + 27 * MIN);
  assert.deepEqual(discord.posts().map(pinged), NAMES.map(n => [TAGS[tagKey(n)]]));
});

test('discord: one Discord role can serve for a topic and a tag, and is pinged once', live, async () => {
  const {discord, story, minutes, rows} = await setup({roles: {sports: ROLES.sports, 'tag:sports': ROLES.sports}, set: {ping: 60}});
  story(T0 + 10, {category: 'Sports', title: 'Lakers win the NBA Cup'}); story(T0 + 20, {category: 'Sports', title: 'Giants sign a catcher'});
  await minutes(T0 + MIN, T0 + 4 * MIN);
  assert.deepEqual(discord.posts().map(pinged), [[ROLES.sports], []], 'and its hour counts for both');
  assert.equal(discord.posts()[0].body.content.split('<@&').length, 2);
  assert.deepEqual(rows().map(r => r.pinged), ['sports', null]);
});

test('discord: with fewer pings set, every role has its own clock', live, async () => {
  const {discord, story, minutes} = await setup({roles: {...ROLES, ...TAGS}, set: {ping: 60}});
  story(T0 + 10); story(T0 + 20, {category: 'Law', title: 'Judge blocks the new rule'}); story(T0 + 30);
  await minutes(T0 + MIN, T0 + 6 * MIN);
  assert.deepEqual(discord.posts().map(pinged), [[ROLES.world, TAGS['tag:congress']], [TAGS['tag:law']], []]);
});

test('discord: only the role Discord didn\'t count is noted when a post pings two', live, async () => {
  const {discord, story, run, state} = await setup({roles: {...ROLES, ...TAGS}});
  discord.deaf.add(TAGS['tag:congress']);
  story(T0 + 10);
  await run(T0 + MIN);
  assert.deepEqual(Object.keys(state().quiet), [TAGS['tag:congress']]);
});

test('discord: #breaking pings only Breaking Alerts, and copies in topic channels ping nobody, with every tag role saved', live, async () => {
  const {discord, story, popular, minutes} = await setup({hooks: ['headlines', 'breaking', 'corrections', 'world'], roles: {...ROLES, ...TAGS}});
  const title = 'Senate clears year-end health package by voice vote';
  popular(T0 + 5, [title, 9]);
  story(T0 + 10, {title});
  await minutes(T0 + MIN, T0 + 3 * MIN);
  assert.deepEqual(discord.posts().map(p => [p.key, pinged(p)]), [['breaking', [ROLES.breaking]], ['headlines', [ROLES.world, TAGS['tag:congress']]], ['world', []]]);
});

test('discord: Breaking Alerts rings once for #breaking posts in a row, whatever #headlines is set to', live, async () => {
  for (const ping of [-1, 0, 180]) {
    const {discord, story, popular, minutes} = await setup({set: {ping}}), titles = ['wildfire evacuation order covers Malibu canyon homes', 'Supreme Court strikes down tariff refunds program'];
    popular(T0 + 5, ...titles.map((title, i) => [title, 9 - i]));
    titles.forEach((title, i) => story(T0 + 10 + i, {title}));
    await minutes(T0 + MIN, T0 + 5 * MIN);
    assert.deepEqual(discord.posts('breaking').map(p => [pinged(p), p.body.flags]), [[[ROLES.breaking], undefined], [[], SILENT]], `ping setting ${ping}: the first rings, the next arrives quietly`);
    assert.doesNotMatch(discord.posts('breaking')[1].body.content, /<@&/);
  }
});

// Sends stories to #breaking by hand, as Review does, at these minutes after T0, and tells which ones rang.
async function sentAt(times, {roles, before = () => {}} = {}) {
  const s = await setup(roles ? {roles} : {}), rang = [];
  for (const at of times) {
    const t = T0 + at * MIN, id = s.story(t - 5);
    s.db.prepare("INSERT INTO discord_posts(channel,ref,story_id,title,status,how,next_try_at,created_at) VALUES('breaking',?,?,'x','waiting','tap',?,?)").run(String(id), id, t, t);
    before(s, at);
    await s.run(t);
    rang.push(pinged(s.discord.posts('breaking').at(-1)).length);
  }
  return {...s, rang};
}
test('discord: #breaking posts within 10 minutes of each other are a row and share its first ping; a later one rings again', live, async () => {
  assert.equal(ROW_MINUTES, 10);
  assert.deepEqual((await sentAt([1, 2, 3, 4, 5, 6])).rang, [1, 0, 0, 0, 0, 0], 'six in a row, one ping');
  assert.deepEqual((await sentAt([1, 11, 21])).rang, [1, 0, 0], 'each within 10 minutes of the one before');
  assert.deepEqual((await sentAt([1, 12, 40])).rang, [1, 1, 1], 'further apart, each is news of its own');
});
test('discord: a row that never ends still rings once an hour', live, async () => {
  const times = Array.from({length: 16}, (_, i) => 1 + i * 9), {rang} = await sentAt(times);
  assert.deepEqual(times.filter((_, i) => rang[i]), [1, 64, 127]);
});
test('discord: a ping nobody got doesn\'t count: after a refused or doubtful first post, the next one rings', live, async () => {
  for (const trouble of [[400, {message: 'Invalid Form Body', code: 50035}], 'cut']) {
    const {rang} = await sentAt([1, 2, 3], {before: (s, at) => { if (at === 1) s.discord.queue.push(trouble); }});
    assert.deepEqual(rang.slice(1), [1, 0], JSON.stringify(trouble));
  }
  // Nor does a try that failed join a new post to a row that ended long ago.
  const {rang} = await sentAt([1, 50, 51], {before: (s, at) => { if (at === 50) s.discord.queue.push([400, {message: 'Invalid Form Body', code: 50035}]); }});
  assert.deepEqual([rang[0], rang[2]], [1, 1]);
});
test('discord: the log knows which posts shared a ping, and a server without the role has nothing to share', live, async () => {
  const {rows} = await sentAt([1, 2]);
  assert.deepEqual(rows('breaking').map(r => r.pinged), ['breaking', 'shared']);
  const none = await sentAt([1, 2], {roles: {}});
  assert.deepEqual(none.rows('breaking').map(r => r.pinged), [null, null]);
  assert.deepEqual(none.discord.posts('breaking').map(p => p.body.flags), [undefined, undefined]);
});

// ---- What Discord answers.
test('discord: "slow down" holds everything until the time it gives, then the same story goes out once', live, async () => {
  for (const [answer, wait] of [[[429, {message: 'You are being rate limited.', retry_after: 300.4, global: false}], 301], [[429, {message: 'You are being rate limited.', retry_after: 0.3}], 60],
    [[429, '<html>slow down</html>', {'Retry-After': '600'}], 600], [[429, '<html>slow down</html>'], 900], [[429, {retry_after: 999999}], DAY]]) {
    const {discord, story, correct, run, rows, state} = await setup();
    const id = story(T0 + 10);
    correct(id, T0 + 20, 'The vote was 88-9, not 89-9.');
    discord.queue.push(answer);
    assert.deepEqual(await run(T0 + MIN), {posted: 0, why: 'slowed down'});
    assert.equal(state().pause.until, T0 + MIN + wait);
    assert.deepEqual(rows().map(r => r.status), ['waiting']);
    if (wait > MIN) assert.deepEqual(await run(T0 + 2 * MIN), {posted: 0, why: 'paused'});
    assert.equal(discord.posts().length, 1, 'corrections wait too');
    if (wait === DAY) continue;
    await run(T0 + MIN + Math.ceil(wait / MIN) * MIN);
    assert.equal(rows('headlines')[0].status, 'posted');
    assert.deepEqual(discord.posts('headlines').map(said), [id, id]);
    assert.equal(rows('headlines').length, 1);
  }
});

test('discord: a deleted webhook stops its channel only, and its story waits', live, async () => {
  const {discord, story, correct, run, rows, state} = await setup();
  const first = story(T0 + 10);
  await run(T0 + MIN);
  discord.gone.add('headlines');
  const second = story(T0 + 2 * MIN);
  correct(first, T0 + 2 * MIN, 'It was Thursday, not Friday.');
  await run(T0 + 5 * MIN);
  assert.match(state().stopped.headlines.why, /Unknown Webhook/);
  assert.deepEqual(rows('headlines').map(r => [r.story_id, r.status]), [[first, 'posted'], [second, 'waiting']]);
  assert.equal(rows('corrections')[0].status, 'posted', 'the other channels go on');
  discord.clear();
  await run(T0 + 10 * MIN);
  assert.equal(discord.calls.length, 0, 'it isn\'t asked again and again');
});

test('discord: a webhook that never worked stops before anything is claimed', live, async () => {
  const {discord, story, run, rows, state} = await setup();
  discord.gone.add('headlines');
  story(T0 + 10);
  assert.deepEqual(await run(T0 + MIN), {posted: 0, why: 'stopped'});
  assert.equal(discord.posts().length, 0);
  assert.deepEqual(rows(), []);
  assert.ok(state().stopped.headlines);
});

test('discord: a post Discord refuses is logged, and three in a row stop the channel', live, async () => {
  const {discord, story, minutes, rows, state} = await setup();
  const no = [400, {message: 'Invalid Form Body', code: 50035}];
  discord.queue.push(no, no);
  for (let i = 0; i < 5; i++) story(T0 + 10 + i);
  await minutes(T0 + MIN, T0 + 5 * MIN);
  assert.deepEqual(rows().map(r => r.status), ['failed', 'failed', 'posted']);
  assert.equal(rows()[0].error, 'Discord refused it (400, code 50035: Invalid Form Body).');
  assert.ok(!state().fails?.headlines, 'a post that works starts the count again');
  discord.queue.push(no, no, no);
  story(T0 + 6 * MIN); story(T0 + 6 * MIN);
  await minutes(T0 + 7 * MIN, T0 + 20 * MIN);
  assert.deepEqual(rows().map(r => r.status), ['failed', 'failed', 'posted', 'failed', 'failed', 'failed']);
  assert.match(state().stopped.headlines.why, /3 posts in a row/);
});

test('discord: no answer may mean it went out, so it is never sent again by itself', live, async () => {
  for (const answer of ['cut', [500, {message: 'Internal Server Error', code: 0}], [502, '<html>bad gateway</html>']]) {
    const {discord, story, minutes, run, rows} = await setup();
    const first = story(T0 + 10), second = story(T0 + 20);
    discord.queue.push(answer);
    assert.deepEqual(await run(T0 + MIN), {posted: 0, why: 'unsure'});
    assert.match(rows()[0].error, /may have gone out/i);
    discord.clear();
    await minutes(T0 + 2 * MIN, T0 + 30 * MIN);
    assert.deepEqual(discord.calls.map(c => [c.key, c.method]), [['headlines', 'GET'], ['headlines', 'POST']], 'Discord is asked first, without posting');
    assert.deepEqual(discord.posts().map(said), [second]);
    assert.deepEqual(rows().map(r => [r.story_id, r.status]), [[first, 'unsure'], [second, 'posted']]);
  }
});

test('discord: when Discord is down for an hour, one post is in doubt and the rest wait', live, async () => {
  const {discord, story, minutes, rows} = await setup();
  const ids = [];
  for (let i = 0; i < 20; i++) ids.push(story(T0 + 10 + i * 3 * MIN));
  await minutes(T0 + MIN, T0 + 3 * MIN);
  discord.down = true;
  discord.clear();
  await minutes(T0 + 4 * MIN, T0 + 64 * MIN);
  assert.equal(discord.posts().length, 1);
  assert.ok(discord.calls.length <= 9, `asked ${discord.calls.length} times in an hour`);
  discord.down = false;
  await minutes(T0 + 65 * MIN, T0 + 150 * MIN);
  assert.deepEqual(rows('headlines').map(r => r.status).filter(s => s !== 'posted'), ['unsure']);
  assert.equal(rows('headlines').length, 20);
  const sent = discord.posts('headlines').map(said);
  assert.equal(new Set(sent).size, sent.length, 'nothing twice');
});

test('discord: a run cut off partway leaves its post in doubt, not sent again', live, async () => {
  const {db, discord, story, run, rows} = await setup();
  const id = story(T0 + 10);
  db.prepare("INSERT INTO discord_posts(channel,ref,story_id,title,status,tried_at,created_at) VALUES('headlines',?,?,'x','sending',?,?)").run(String(id), id, T0 + MIN, T0 + MIN);
  await run(T0 + 2 * MIN);
  assert.equal(rows()[0].status, 'sending', 'it may still be running');
  await run(T0 + MIN + STUCK_MINUTES * MIN + MIN);
  assert.equal(rows()[0].status, 'unsure');
  assert.equal(discord.posts().length, 0);
});

test('discord: a story taken off the site while it waits is not sent', live, async () => {
  const {db, discord, story, run, rows} = await setup();
  const id = story(T0 + 10);
  discord.queue.push([429, {retry_after: 60}]);
  await run(T0 + MIN);
  db.prepare('UPDATE stories SET removed=1 WHERE id=?').run(id);
  await run(T0 + 5 * MIN);
  assert.equal(discord.posts().length, 1);
  assert.deepEqual([rows()[0].status, rows()[0].error], ['failed', 'The story isn\'t on the site any more.']);
});

test('discord: old news isn\'t sent once a broken webhook works again: 6 hours for #breaking, a day for stories, a week for corrections', live, async () => {
  const HOUR = 60 * MIN;
  for (const [channel, hours, goes] of [['breaking', 5, true], ['breaking', 7, false], ['headlines', 23, true], ['headlines', 25, false], ['corrections', 6 * 24, true], ['corrections', 8 * 24, false]]) {
    const {db, discord, story, correct, popular, run, rows} = await setup();
    const id = story(T0 + 10, {title: BIG});
    if (channel === 'breaking') popular(T0 + 5, [BIG, 9]);
    if (channel === 'corrections') correct(id, T0 + 20, 'The deal was signed Friday, not Thursday.');
    await run(T0 + MIN);                                  // one good minute, so the webhook is known to work
    db.prepare('DELETE FROM discord_posts').run();
    db.prepare("INSERT INTO discord_posts(channel,ref,story_id,title,status,next_try_at,created_at) VALUES(?,?,?,'x','waiting',?,?)").run(channel, channel === 'corrections' ? `${id}:${T0 + 20}` : String(id), id, T0 + MIN, T0 + MIN);
    discord.clear();
    await run(T0 + MIN + hours * HOUR);
    const name = `${channel} after ${hours} hours`;
    assert.equal(discord.posts(channel).length, goes ? 1 : 0, name);
    assert.equal(rows(channel)[0].status, goes ? 'posted' : 'failed', name);
    if (!goes) assert.match(rows(channel)[0].error, /waited too long.*Send again/, name);
  }
});

test('discord: a story in the publish queue goes out when it is on the site, not when it was approved', live, async () => {
  const {db, discord, story, run} = await setup(), real = Math.floor(Date.now() / 1000);
  const id = story(real + 3600);
  await run(real);
  await run(real + 2 * 3600);
  assert.equal(discord.posts().length, 0, 'it isn\'t on the site yet');
  db.prepare('UPDATE stories SET reviewed_at=? WHERE id=?').run(real - 5, id);
  await run(real + 60);
  assert.deepEqual(discord.posts('headlines').map(said), [id]);
});

// ---- Big stories.
const BIG = 'Trump confirms deal to sell historic building near White House to his library foundation';
test('discord: a story 5 newsrooms carry goes to #breaking first, pinging Breaking Alerts', live, async () => {
  const {discord, story, popular, run, rows} = await setup();
  popular(T0 - HOUR, [BIG, 7], ['White House names new communications director in Jarrod Agen', 4]);
  const other = story(T0 + 10), small = story(T0 + 20, {title: 'White House names Jarrod Agen as communications director'}), big = story(T0 + 30, {title: 'Trump library foundation to buy historic Red Cross building near the White House'});
  await run(T0 + MIN);
  assert.deepEqual(discord.posts().map(p => [p.key, said(p), pinged(p)]), [['breaking', big, [ROLES.breaking]], ['headlines', other, [ROLES.world]]]);
  assert.equal(discord.posts('breaking')[0].body.flags, undefined);
  for (let t = T0 + 2 * MIN; t < T0 + 9 * MIN; t += MIN) await run(t);
  assert.deepEqual(discord.posts('headlines').map(said), [other, small, big], 'it goes to #headlines in its turn');
  assert.equal(rows('breaking').length, 1);
});

test('discord: other outlets\' headlines for the same story count too', live, async () => {
  const {story, popular, run, rows} = await setup();
  popular(T0 - HOUR, ['A deal for the ages', 6, ['President\'s foundation will purchase Red Cross headquarters', BIG]]);
  story(T0 + 10, {title: 'Trump library foundation to buy historic Red Cross building near the White House'});
  await run(T0 + MIN);
  assert.equal(rows('breaking').length, 1);
});

test('discord: a newer list can make a story big later, within 6 hours, and an old list counts for nothing', live, async () => {
  const {story, popular, run, rows} = await setup(), title = 'Trump library foundation to buy historic Red Cross building near the White House';
  popular(T0 - 6 * HOUR, [BIG, 9]);
  story(T0 + 10, {title});
  await run(T0 + MIN);
  assert.equal(rows('breaking').length, 0, 'the list is from 6 hours ago');
  popular(T0 + HOUR, [BIG, 5]);
  await run(T0 + HOUR + MIN);
  assert.equal(rows('breaking').length, 1);

  const late = await setup();
  late.story(T0 + 10, {title});
  await late.run(T0 + MIN);
  late.popular(T0 + (BIG_HOURS + 1) * HOUR, [BIG, 9]);
  await late.run(T0 + (BIG_HOURS + 1) * HOUR + MIN);
  assert.equal(late.rows('breaking').length, 0, 'the story is too old by then');
});

test('discord: one event goes to #breaking once, and at most 3 stories a day by themselves', live, async () => {
  const same = await setup();
  same.popular(T0 - HOUR, [BIG, 7]);
  same.story(T0 + 10, {title: 'Trump library foundation to buy historic Red Cross building near the White House'});
  same.story(T0 + 20, {title: 'Trump confirms his library foundation is buying a historic building near the White House'});
  await same.minutes(T0 + MIN, T0 + 6 * MIN);
  assert.equal(same.rows('breaking').length, 1);
  same.story(T0 + HOUR, {title: 'Red Cross signs deal to sell historic White House neighbor building to Trump library foundation'});
  await same.minutes(T0 + HOUR + MIN, T0 + HOUR + 3 * MIN);
  assert.equal(same.rows('breaking').length, 1, 'nor an hour later');

  const busy = await setup(), names = ['wildfire evacuation order covers Malibu canyon homes', 'nationwide airline outage grounds thousands of flights', 'Supreme Court strikes down tariff refunds program', 'magnitude 7.1 earthquake hits northern Japan coast', 'Congress passes emergency rail strike settlement bill'];
  assert.equal(BIG_PER_DAY, 3);
  busy.popular(T0 - HOUR, ...names.map((n, i) => [n, 9 - i]));
  names.forEach((title, i) => busy.story(T0 + 10 + i, {title}));
  await busy.minutes(T0 + MIN, T0 + 20 * MIN);
  assert.deepEqual(busy.rows('breaking').map(r => r.title), names.slice(0, 3), 'the most covered ones');
});

test('discord: the rule can ask for 7 newsrooms or be off, and needs the #breaking webhook', live, async () => {
  for (const [options, outlets, n] of [[{set: {big: 7}}, 6, 0], [{set: {big: 7}}, 7, 1], [{set: {big: 0}}, 9, 0], [{hooks: ['headlines']}, 9, 0]]) {
    const {story, popular, run, rows} = await setup(options);
    popular(T0 - HOUR, [BIG, outlets]);
    story(T0 + 10, {title: 'Trump library foundation to buy historic Red Cross building near the White House'});
    await run(T0 + MIN);
    assert.equal(rows('breaking').length, n, JSON.stringify([options, outlets]));
  }
});

// ---- Correction Siren.
test('discord: a corrected story goes to #corrections once it has settled, and pings nobody', live, async () => {
  const {discord, story, correct, run, rows} = await setup({perch: 0});
  const old = story(T0 - 5 * DAY, {title: 'Avengers: Doomsday sets opening-day record'}), before = story(T0 - DAY);
  correct(before, T0 - 10, 'Corrected before the switch.');
  correct(old, T0 + 30, 'It opened Friday, Dec. 18, not Dec. 19.');
  assert.equal(SETTLE, 120);
  await run(T0 + MIN); await run(T0 + 2 * MIN);
  assert.equal(discord.posts().length, 0, 'the owner may still be fixing the text');
  correct(old, T0 + 100, 'It opened Friday, Dec. 18, not Saturday, Dec. 19.');
  await run(T0 + 4 * MIN);
  const [post] = discord.posts();
  assert.equal(post.key, 'corrections');
  assert.deepEqual(post.body, correctionMessage({id: old, title: 'Avengers: Doomsday sets opening-day record', correction: 'It opened Friday, Dec. 18, not Saturday, Dec. 19.'}, {base: BASE}));
  assert.deepEqual(rows().map(r => [r.channel, r.ref, r.status]), [['corrections', `${old}:${T0 + 100}`, 'posted']]);
  await run(T0 + 10 * MIN);
  assert.equal(discord.posts().length, 1);
  correct(old, T0 + HOUR, 'A second mistake: it opened in 4,200 theaters, not 4,300.');
  await run(T0 + HOUR + 5 * MIN);
  assert.equal(discord.posts().length, 2, 'a new correction is a new post');
});

test('discord: a correction taken back before it goes out is not posted, nor one on a removed story', live, async () => {
  const {db, discord, story, correct, run} = await setup({perch: 0});
  const a = story(T0 - DAY), b = story(T0 - DAY);
  correct(a, T0 + 10, 'A fix.'); correct(b, T0 + 10, 'A fix.');
  await run(T0 + MIN);
  correct(a, 0, '');
  db.prepare('UPDATE stories SET removed=1 WHERE id=?').run(b);
  await run(T0 + 5 * MIN);
  assert.equal(discord.calls.length, 0);
});

test('discord: each switch works without the other', live, async () => {
  const perch = await setup({siren: 0}), siren = await setup({perch: 0});
  for (const s of [perch, siren]) { const id = s.story(T0 + 10); s.correct(id, T0 + 20, 'A fix.'); await s.minutes(T0 + MIN, T0 + 6 * MIN); }
  assert.deepEqual([...new Set(perch.discord.posts().map(p => p.key))], ['headlines']);
  assert.deepEqual([...new Set(siren.discord.posts().map(p => p.key))], ['corrections']);
});

test('discord: old rows are deleted after 90 days', live, async () => {
  const {db, env, rows} = await setup();
  const add = db.prepare("INSERT INTO discord_posts(channel,ref,story_id,status,created_at) VALUES('headlines',?,1,'posted',unixepoch()-?)");
  add.run('1', (LOG_DAYS + 1) * DAY); add.run('2', (LOG_DAYS - 1) * DAY);
  await discordCleanup(env.DB).run();
  assert.equal(LOG_DAYS, 90);
  assert.deepEqual(rows().map(r => r.ref), ['2']);
});
