// Review → Post to Discord (discord.js: discordView and discordAction) through the real Worker, the every-minute job that
// sends the posts, and the promise that a webhook's address never shows up anywhere: not in answers, logs, the database
// or this repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {READY, OWNER} from './helpers/worker.mjs';
import {discordSite, address, channelId, hookId, secretName, ROLES, TAGS, SECRET, GUILD} from './helpers/discord.mjs';
import {CHANNELS, GAPS, PINGS, BIGS, discordAction} from '../discord.js';
import {TOPICS, TAG_ROLES, SILENT} from '../discordtopics.js';
import {CA_NAMES, NAMES} from '../draftrules.js';

const live = {skip: READY ? false : 'needs Node 22.15 or newer'}, realFetch = globalThis.fetch;
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const NOW = () => Math.floor(Date.now() / 1000), MIN = 60, HOUR = 3600;

// The owner in Review, with both switched off unless a test says otherwise. post(body) is one press of a button there.
async function desk(options = {}) {
  const s = await discordSite({perch: 0, siren: 0, ...options}), session = s.signIn(OWNER, {admin: true});
  globalThis.fetch = s.discord.fetchFn;   // what the Worker itself uses
  const post = body => s.ask('/api/discord', {session, body}), view = async () => (await s.ask('/api/review?area=discord', {session})).body;
  return {...s, session, post, view};
}
test.afterEach(() => { globalThis.fetch = realFetch; });

test('discord review: only the owner, with admin access unlocked, sees it or changes anything', live, async () => {
  const {ask, signIn, db, discord} = await desk();
  const locked = signIn(OWNER), reader = signIn('someoneelse');
  for (const [session, status] of [[undefined, 401], [reader, 403], [locked, 403]]) {
    assert.equal((await ask('/api/review?area=discord', {session})).status, status);
    for (const body of [{action: 'perch', on: true}, {action: 'settings', gap: 2, ping: 0, big: 5}, {action: 'roles', roles: {}}, {action: 'check'}, {action: 'test'}, {action: 'breaking', story: 1}, {action: 'again', id: 1}, {action: 'takeback', id: 1}])
      assert.equal((await ask('/api/discord', {session, body})).status, status, body.action);
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_state WHERE key IN ('discord:perch','discord:state')").get().n, 0);
  assert.equal(discord.calls.length, 0);
});

test('discord review: every write checks admin access again in the same statement', live, async () => {
  const {env, db, rows, story, discord} = await desk({perch: 0});
  const id = story(NOW() - HOUR), stale = {id: 'locked-since', userId: 'owner', admin: true}, before = JSON.stringify(db.prepare("SELECT * FROM app_state WHERE key LIKE 'discord:%'").all());
  db.prepare("INSERT INTO discord_posts(channel,ref,story_id,title,status,created_at) VALUES('headlines','7',7,'x','unsure',?)").run(NOW());
  const {ADMIN_CHECK} = {ADMIN_CHECK: / = (' AND EXISTS \(SELECT 1 FROM sessions[^']*');/.exec(read('worker.js'))[1].slice(1, -1)};
  const deps = {json: (body, status = 200) => ({status, body}), error: (message, status) => ({status, body: {error: message}}), ADMIN_CHECK, now: NOW, fetchFn: discord.fetchFn};
  for (const body of [{action: 'perch', on: true}, {action: 'siren', on: true}, {action: 'settings', gap: 10, ping: 60, big: 7}, {action: 'roles', roles: {sports: '300000000000000099'}}, {action: 'check'}, {action: 'test'}])
    assert.equal((await discordAction(env, stale, body, deps)).status, 403, body.action);
  assert.equal(JSON.stringify(db.prepare("SELECT * FROM app_state WHERE key LIKE 'discord:%'").all()), before);
  assert.equal(discord.calls.length, 0, 'not even a check');
  db.prepare("INSERT INTO app_state(key,value) VALUES('discord:perch','1')").run();
  for (const body of [{action: 'perch', on: false}, {action: 'breaking', story: id}, {action: 'again', id: rows()[0].id}])
    assert.equal((await discordAction(env, stale, body, deps)).status, 403, body.action);
  assert.deepEqual(rows().map(r => [r.channel, r.status]), [['headlines', 'unsure']]);
  assert.equal(db.prepare("SELECT value FROM app_state WHERE key='discord:perch'").get().value, '1');
  db.prepare("UPDATE discord_posts SET status='posted',link='https://discord.com/channels/900000000000000001/200000000000000000/700000000000000001'").run();
  assert.equal((await discordAction(env, stale, {action: 'takeback', id: rows()[0].id}, deps)).status, 403, 'takeback');
  assert.deepEqual([rows()[0].status, discord.calls.length], ['posted', 0], 'nothing is deleted on Discord either');
});

test('discord review: what it shows at the start, and never an address', live, async () => {
  const s = await desk({roles: {}}), {env, ask, session} = s;
  env.DISCORD_WEBHOOK_SPACE = 'https://discord.gg/some-invite';
  const res = await ask('/api/review?area=discord', {session}), v = res.body;
  assert.equal(res.status, 200);
  assert.deepEqual(v.channels.map(c => [c.key, c.channel, c.secret, c.state]), CHANNELS.map(c => [c.key, c.channel, c.secret,
    ['headlines', 'breaking', 'corrections'].includes(c.key) ? 'saved' : c.key === 'space' ? 'wrong' : 'missing']));
  assert.deepEqual([v.perch, v.siren, v.pause, v.next, v.waiting, v.log, v.stories], [0, 0, null, null, 0, [], []]);
  assert.deepEqual(v.set, {gap: 2, ping: 0, big: 5, roles: {}});
  assert.deepEqual([v.gaps, v.pings, v.bigs], [GAPS, PINGS, BIGS]);
  assert.deepEqual(v.roles.slice(0, 8), [...TOPICS.map(t => [t.key, t.role]), ['breaking', 'Breaking Alerts']].map(([key, role]) => ({key, role, group: 'topic'})));
  assert.deepEqual(v.roles.slice(8), TAG_ROLES, 'then one for every tag');
  assert.deepEqual(v.roles.filter(r => r.group === 'ca').map(r => r.role), CA_NAMES);
  for (const secret of [SECRET, hookId('headlines'), 'some-invite']) assert.ok(!res.text.includes(secret), secret);
});

test('discord review: switching on needs that side\'s webhook and starts from that moment', live, async () => {
  const {env, post, view, db, story} = await desk({hooks: []});
  for (const [action, name] of [['perch', 'DISCORD_WEBHOOK_HEADLINES'], ['siren', 'DISCORD_WEBHOOK_CORRECTIONS']]) {
    const no = await post({action, on: true});
    assert.equal(no.status, 409);
    assert.ok(no.body.error.includes(name));
    env[name] = 'not an address';
    assert.match((await post({action, on: true})).body.error, /doesn't look like a webhook address/);
    env[name] = address(action === 'perch' ? 'headlines' : 'corrections');
    const t = NOW();
    assert.equal((await post({action, on: true})).status, 200);
    const v = await view();
    assert.ok(v[action] >= t && v[action] <= NOW());
    db.prepare('UPDATE app_state SET value=? WHERE key=?').run(String(t - HOUR), 'discord:' + action);
    assert.equal((await post({action, on: true})).status, 200);
    assert.equal((await view())[action], t - HOUR, 'pressing it twice keeps the time');
  }
  story(NOW() - 2 * HOUR); const next = story(NOW() - 10 * MIN, {title: 'Governor signs the water bill'}); story(NOW() - 5 * MIN);
  const v = await view();
  assert.deepEqual([v.next, v.waiting], [{id: next, title: 'Governor signs the water bill'}, 2]);
  for (const body of [{action: 'perch'}, {action: 'perch', on: 'yes'}, {action: 'nonsense'}, {}]) assert.equal((await post(body)).status, 400);
});

test('discord review: switching off clears what waits on that side only, and nothing old goes out later', live, async () => {
  const {post, story, run, rows, db, discord} = await desk({perch: NOW() - HOUR, siren: NOW() - HOUR});
  const wait = db.prepare("INSERT INTO discord_posts(channel,ref,story_id,title,status,next_try_at,created_at) VALUES(?,?,?,'x','waiting',1,?)");
  const id = story(NOW() - 30 * MIN);
  for (const channel of ['headlines', 'breaking', 'space', 'corrections']) wait.run(channel, channel === 'corrections' ? `${id}:5` : String(id), id, NOW());
  assert.equal((await post({action: 'perch', on: false})).status, 200);
  assert.deepEqual(rows().map(r => r.channel), ['corrections']);
  assert.equal((await post({action: 'siren', on: false})).status, 200);
  assert.deepEqual(rows(), []);
  assert.equal((await post({action: 'siren', on: false})).status, 200, 'already off: fine');
  assert.equal((await post({action: 'perch', on: true})).status, 200);
  await run(NOW() + MIN);
  assert.equal(discord.posts().length, 0);
});

test('discord review: the settings take only the listed choices, and keep the role IDs', live, async () => {
  const {post, view} = await desk();
  for (const bad of [{gap: 3}, {ping: 15}, {big: 2}, {gap: '2'}, {big: undefined}]) assert.equal((await post({action: 'settings', gap: 2, ping: 0, big: 5, ...bad})).status, 400, JSON.stringify(bad));
  assert.equal((await post({action: 'settings', gap: 10, ping: 60, big: 7})).status, 200);
  assert.deepEqual((await view()).set, {gap: 10, ping: 60, big: 7, roles: ROLES});
});

test('discord review: role IDs, typed or copied as a mention; one typo saves nothing', live, async () => {
  const {post, view, db} = await desk({roles: {}}), id = n => '3'.repeat(17) + n;
  assert.equal((await post({action: 'roles', roles: {sports: id(1), space: ` <@&${id(2)}> `, breaking: id(3), tech: ''}})).status, 200);
  assert.deepEqual((await view()).set.roles, {sports: id(1), space: id(2), breaking: id(3)});
  for (const [roles, why] of [[{gaming: 'Gaming'}, /Gaming: that isn't a role ID/], [{gaming: '12345'}, /isn't a role ID/], [{gaming: id(1)}, /Gaming and Sports have the same ID/], [{nobody: id(4)}, /listed/], ['x', /listed/], [null, /listed/]]) {
    const no = await post({action: 'roles', roles});
    assert.equal(no.status, 400, JSON.stringify(roles));
    assert.match(no.body.error, why);
  }
  assert.equal((await post({action: 'roles', roles: {gaming: id(5), sports: ''}})).status, 200);
  assert.deepEqual((await view()).set.roles, {space: id(2), breaking: id(3), gaming: id(5)}, 'an empty box removes one, the others stay');
  // The tags' own roles, next to the topics'. Sports and Weather are a topic and a tag for the same stories, so one role
  // can serve for both; anywhere else the same ID twice is a slip.
  assert.equal((await post({action: 'roles', roles: {sports: id(1), 'tag:sports': id(1), weather: id(6), 'tag:weather': id(6), 'tag:congress': id(7)}})).status, 200);
  assert.equal((await view()).set.roles['tag:congress'], id(7));
  for (const [roles, why] of [[{'tag:law': id(7)}, /^Congress \(tag\) and Law \(tag\) have the same ID/], [{'tag:tech': id(1)}, /^Sports and Tech \(tag\) have the same ID/], [{'tag:cahealth': 'x'}, /^CA Health \(tag\): that isn't a role ID/], [{'tag:nobody': id(8)}, /listed/]]) {
    const no = await post({action: 'roles', roles});
    assert.equal(no.status, 400, JSON.stringify(roles));
    assert.match(no.body.error, why);
  }
  assert.equal((await post({action: 'roles', roles: {'tag:sports': '', 'tag:weather': '', weather: '', 'tag:congress': ''}})).status, 200);
  // Discord gives the @everyone role the server's own ID: pinging it would reach the whole server.
  db.prepare("INSERT OR REPLACE INTO app_state(key,value) VALUES('discord:state',?)").run(JSON.stringify({hooks: {headlines: {name: 'x', guild: GUILD}}}));
  const everyone = await post({action: 'roles', roles: {world: GUILD}});
  assert.equal(everyone.status, 400);
  assert.match(everyone.body.error, /everyone/);
});

test('discord review: a role ID that turns out to be the whole server is never pinged', live, async () => {
  const {story, run, discord} = await desk({perch: NOW() - HOUR, roles: {world: GUILD}});
  story(NOW() - 10 * MIN);
  await run(NOW());
  const [post] = discord.posts();
  assert.ok(!post.body.content.includes(GUILD));
  assert.deepEqual(post.body.allowed_mentions.roles ?? [], []);
});

// ---- Test role pings: one silent post in #headlines, edited to name every saved role, read back and removed again.
test('discord review: Test role pings asks Discord about every saved role, tells which can\'t be pinged, and leaves nothing behind', live, async () => {
  const {post, view, discord, state, rows} = await desk({roles: {...ROLES, ...TAGS}});
  discord.deaf.add(TAGS['tag:congress']).add(TAGS['tag:cahealth']);
  const r = await post({action: 'test'});
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, {ok: true, total: 34, pinged: 32, quiet: ['Congress', 'CA Health'], left: null});
  const [sent, edit, removal] = discord.calls;
  assert.deepEqual(discord.calls.map(c => [c.key, c.method, c.message]), [['headlines', 'POST', undefined], ['headlines', 'PATCH', '700000000000000001'], ['headlines', 'DELETE', '700000000000000001']]);
  assert.deepEqual([sent.body.flags, sent.body.allowed_mentions, sent.body.content.includes('<@')], [SILENT, {parse: []}, false], 'the post itself is silent and names nobody');
  assert.deepEqual(edit.body.allowed_mentions, {parse: [], roles: [...Object.values(ROLES), ...Object.values(TAGS)]});
  assert.ok(edit.body.content.length <= 2000);
  assert.equal(discord.there.size, 0, 'it\'s gone again');
  assert.deepEqual((await view()).quiet, ['tag:congress', 'tag:cahealth']);
  assert.deepEqual(rows(), [], 'and it isn\'t in the log');
  discord.deaf.clear();
  assert.deepEqual((await post({action: 'test'})).body.quiet, []);
  assert.deepEqual([(await view()).quiet, state().quiet], [[], {}], 'fixed roles are cleared');
  for (const secret of [SECRET, hookId('headlines')]) assert.ok(!r.text.includes(secret));
});

test('discord review: Test role pings needs the #headlines webhook, a role ID and admin access, and has a limit', live, async () => {
  const none = await desk({hooks: ['breaking']}), empty = await desk({roles: {}}), all = await desk();
  assert.match((await none.post({action: 'test'})).body.error, /DISCORD_WEBHOOK_HEADLINES/);
  assert.match((await empty.post({action: 'test'})).body.error, /role ID/);
  for (const s of [none, empty]) assert.equal(s.discord.calls.length, 0);
  for (let i = 0; i < 5; i++) assert.equal((await all.post({action: 'test'})).status, 200);
  assert.equal((await all.post({action: 'test'})).status, 429);
  assert.equal(all.discord.posts().length, 5);
});

test('discord review: Test role pings never names the whole server', live, async () => {
  const {post, discord} = await desk({roles: {world: GUILD, sports: ROLES.sports}});
  assert.equal((await post({action: 'check'})).status, 200);
  discord.clear();
  assert.deepEqual((await post({action: 'test'})).body, {ok: true, total: 1, pinged: 1, quiet: [], left: null});
  assert.ok(!JSON.stringify(discord.calls).includes(`&${GUILD}`));
});

test('discord review: Test role pings when Discord refuses, goes quiet or can\'t remove the post', live, async () => {
  const link = `https://discord.com/channels/${GUILD}/${channelId('headlines')}`;
  const tried = async (set, before) => { const s = await desk(); if (before) await s.post({action: 'check'}); set(s.discord); s.discord.clear(); return {...s, r: await s.post({action: 'test'})}; };
  const refused = await tried(d => d.gone.add('headlines'));
  assert.equal(refused.r.status, 409);
  assert.match(refused.r.body.error, /webhook doesn't work.*Unknown Webhook/);
  const busy = await tried(d => d.queue.push([429, {message: 'slow', retry_after: 9}]));
  assert.match(busy.r.body.error, /slow down/);
  const cut = await tried(d => d.queue.push('cut'));
  assert.equal(cut.r.status, 409);
  assert.match(cut.r.body.error, /may still be in #headlines/);
  // The edit fails: nothing is known about the roles, so nothing is said or saved about them, and the post still goes.
  const unread = await tried(d => { d.deaf.add(ROLES.world); d.edits.push([500, 'x']); });
  assert.equal(unread.r.status, 409);
  assert.equal(unread.discord.there.size, 0);
  assert.equal(unread.state().quiet, undefined);
  // The removal fails: the answer counts, with a link to the post to delete by hand.
  const stays = await tried(d => { d.deaf.add(ROLES.world); d.removals.push([500, 'x']); }, true);
  assert.deepEqual(stays.r.body, {ok: true, total: 8, pinged: 7, quiet: ['US & World'], left: `${link}/700000000000000001`});
  const both = await tried(d => { d.edits.push('cut'); d.removals.push('cut'); });
  assert.match(both.r.body.error, /may still be in #headlines/);
});

test('discord review: Check connections reads each webhook, posts nothing, and clears a stop', live, async () => {
  const {env, post, view, discord, db} = await desk({hooks: ['headlines', 'breaking', 'corrections', 'space']});
  db.prepare("INSERT OR REPLACE INTO app_state(key,value) VALUES('discord:state',?)").run(JSON.stringify({stopped: {headlines: {at: 5, why: 'Gone.'}, space: {at: 5, why: 'Gone.'}}, fails: {headlines: 3}}));
  env.DISCORD_WEBHOOK_WEATHER = 'oops';
  discord.gone.add('space');
  const r = await post({action: 'check'});
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.results.map(x => [x.key, x.ok]), [['headlines', true], ['breaking', true], ['corrections', true], ['space', false]]);
  assert.deepEqual([r.body.results[0].name, r.body.results[0].link], ['Ping Perch', `https://discord.com/channels/${GUILD}/${channelId('headlines')}`]);
  assert.match(r.body.results[3].why, /Unknown Webhook/);
  assert.deepEqual(r.body.warnings, []);
  assert.ok(discord.calls.every(c => c.method === 'GET'));
  for (const secret of [SECRET, hookId('headlines')]) assert.ok(!r.text.includes(secret));
  const v = await view(), at = key => v.channels.find(c => c.key === key);
  assert.equal(at('headlines').stopped, null);
  assert.equal(at('headlines').name, 'Ping Perch');
  assert.match(at('space').stopped.why, /Unknown Webhook/);
  assert.equal(at('weather').state, 'wrong');
});

test('discord review: Check connections warns when two secrets hold one channel\'s webhook, or another server\'s', live, async () => {
  const {env, post, discord} = await desk();
  env.DISCORD_WEBHOOK_BREAKING = address('headlines');
  assert.deepEqual((await post({action: 'check'})).body.warnings, ['DISCORD_WEBHOOK_HEADLINES and DISCORD_WEBHOOK_BREAKING post to the same channel. Each channel needs a webhook of its own.']);
  env.DISCORD_WEBHOOK_BREAKING = address('breaking');
  discord.elsewhere.add('breaking');
  assert.deepEqual((await post({action: 'check'})).body.warnings, ['These webhooks belong to 2 different Discord servers: #headlines and #corrections in one, #breaking in another.']);
});

test('discord review: Check connections when Discord is slow or silent, with nothing saved, and pressed too often', live, async () => {
  const {post, discord, view, state} = await desk();
  discord.down = true;
  const r = await post({action: 'check'});
  assert.deepEqual(r.body.results.map(x => x.ok), [false, false, false]);
  assert.match(r.body.results[0].why, /didn't answer/);
  assert.ok((await view()).channels.every(c => !c.stopped), 'silence stops nothing');
  assert.deepEqual(state().stopped ?? {}, {});
  discord.down = false;
  for (let i = 0; i < 4; i++) assert.equal((await post({action: 'check'})).status, 200);
  assert.equal((await post({action: 'check'})).status, 429);
  assert.equal((await (await desk({hooks: []})).post({action: 'check'})).status, 409);
});

test('discord review: Post to #breaking sends one story of the last day by hand', live, async () => {
  const {post, view, story, run, discord, rows, db} = await desk({perch: NOW() - 10 * MIN});
  const old = story(NOW() - 25 * HOUR), a = story(NOW() - 5 * HOUR, {title: 'Dam breach forces evacuations in Oroville'}), b = story(NOW() - HOUR, {title: 'Fed holds rates steady'}), gone = story(NOW() - HOUR);
  db.prepare('UPDATE stories SET removed=1 WHERE id=?').run(gone);
  assert.deepEqual((await view()).stories, [{id: b, title: 'Fed holds rates steady'}, {id: a, title: 'Dam breach forces evacuations in Oroville'}], 'newest first, also from before the switch');
  for (const id of [old, gone, 999999, 'x', null]) assert.equal((await post({action: 'breaking', story: id})).status, id === old || id === gone || id === 999999 ? 409 : 400, String(id));
  assert.equal((await post({action: 'breaking', story: a})).status, 200);
  assert.equal((await post({action: 'breaking', story: a})).status, 409, 'only once');
  await run(NOW());
  const [sent] = discord.posts('breaking');
  assert.match(sent.body.content, /Dam breach forces evacuations in Oroville/);
  assert.deepEqual(sent.body.allowed_mentions.roles, [ROLES.breaking]);
  assert.deepEqual(rows('breaking').map(r => [r.story_id, r.how, r.status]), [[a, 'tap', 'posted']]);
  assert.deepEqual((await view()).stories.map(s => s.id), [b]);
  await post({action: 'perch', on: false});
  assert.match((await post({action: 'breaking', story: b})).body.error, /Switch on/);
});

test('discord review: each story sent to #breaking hears how many are ahead of it, and only #breaking\'s own count', live, async () => {
  const {post, story, run, db} = await desk({perch: NOW() - 2 * HOUR}), ids = [1, 2, 3, 4].map(() => story(NOW() - 5 * HOUR));
  const send = async id => (await post({action: 'breaking', story: id})).body;
  db.prepare("INSERT INTO discord_posts(channel,ref,story_id,title,status,next_try_at,created_at) VALUES('world','9',9,'A silent copy','waiting',?,?)").run(NOW(), NOW() - HOUR);
  assert.deepEqual([await send(ids[0]), await send(ids[1]), await send(ids[2])], [{ok: true, ahead: 0}, {ok: true, ahead: 1}, {ok: true, ahead: 2}]);
  await run(NOW());
  assert.deepEqual(await send(ids[3]), {ok: true, ahead: 2}, 'the first one is out');
});

test('discord review: Post to #breaking needs that webhook', live, async () => {
  const {post, story} = await desk({hooks: ['headlines'], perch: 1}), id = story(NOW() - HOUR), no = await post({action: 'breaking', story: id});
  assert.equal(no.status, 409);
  assert.match(no.body.error, /DISCORD_WEBHOOK_BREAKING/);
});

test('discord review: Send again, for a post in doubt or refused, while its side is on', live, async () => {
  const {post, view, story, run, discord, rows} = await desk({perch: NOW() - HOUR});
  const id = story(NOW() - 30 * MIN);
  discord.queue.push('cut');
  await run(NOW() - 20 * MIN);
  const [row] = (await view()).log;
  assert.deepEqual([row.channel, row.story_id, row.status, row.how], ['headlines', id, 'unsure', 'auto']);
  assert.match(row.error, /may have gone out/);
  assert.equal((await post({action: 'again', id: row.id})).status, 200);
  assert.equal((await post({action: 'again', id: row.id})).status, 409, 'it waits already');
  await run(NOW());
  assert.deepEqual(rows().map(r => [r.status, r.error]), [['posted', null]]);
  assert.equal(discord.posts().length, 2);
  assert.equal((await post({action: 'again', id: row.id})).status, 409, 'posted');
  for (const bad of ['x', 0, null]) assert.equal((await post({action: 'again', id: bad})).status, 400);
  const [done] = (await view()).log;
  assert.equal(done.link, `https://discord.com/channels/${GUILD}/${channelId('headlines')}/700000000000000001`);
  assert.equal(done.pinged, 'world');
});

// One story posted to #headlines and its silent copy in #us-and-world.
async function posted(options = {}) {
  const s = await desk({perch: NOW() - HOUR, hooks: ['headlines', 'breaking', 'corrections', 'world'], ...options});
  s.story(NOW() - 30 * MIN);
  await s.run(NOW() - 20 * MIN); await s.run(NOW() - 19 * MIN);
  const log = async channel => (await s.view()).log.find(r => r.channel === channel);
  return {...s, log, id: (await log('headlines')).id};
}
test('discord review: Take back deletes one post on Discord, says so in the log, and Send again can bring it back', live, async () => {
  const {post, log, id, discord, run, rows} = await posted();
  assert.equal(discord.there.size, 2);
  assert.deepEqual((await post({action: 'takeback', id})).body, {ok: true, gone: true});
  assert.deepEqual([...discord.there.values()], ['world'], 'its copy in the topic channel stays');
  const {method, message, key} = discord.calls.at(-1);
  assert.deepEqual([method, message, key], ['DELETE', '700000000000000001', 'headlines']);
  const row = await log('headlines');
  assert.deepEqual([row.status, row.link], ['failed', null]);
  assert.match(row.error, /^Taken back/);
  assert.equal((await post({action: 'takeback', id})).status, 409, 'only once');
  await run(NOW() - 10 * MIN);
  assert.equal(discord.posts('headlines').length, 1, 'it never comes back by itself');
  assert.equal((await post({action: 'again', id})).status, 200);
  await run(NOW());
  assert.equal(discord.posts('headlines').length, 2);
  assert.equal(rows('headlines')[0].status, 'posted');
});
test('discord review: Take back when the post is gone already, or a replaced webhook posted it: the log says to look', live, async () => {
  const {post, log, id, discord} = await posted();
  discord.there.clear();
  assert.deepEqual((await post({action: 'takeback', id})).body, {ok: true, gone: false});
  assert.match((await log('headlines')).error, /^Taken back.*look in the channel/);
});
test('discord review: Take back that Discord doesn\'t do changes nothing, and says why', live, async () => {
  const {post, log, id, discord, db, env} = await posted(), still = async () => assert.deepEqual([(await log('headlines')).status, discord.there.size], ['posted', 2]);
  for (const [trouble, words] of [['cut', /isn't answering/], [[500, 'x'], /isn't answering/], [[429, {retry_after: 9}], /slow down/], [[404, {message: 'Unknown Webhook', code: 10015}], /doesn't work/], [[403, {message: 'Missing Access', code: 50001}], /doesn't work/]]) {
    discord.removals.push(trouble);
    const r = await post({action: 'takeback', id});
    assert.equal(r.status, 409, JSON.stringify(trouble));
    assert.match(r.body.error, words);
    await still();
  }
  delete env[secretName('headlines')];
  assert.match((await post({action: 'takeback', id})).body.error, /webhook/i);
  await still();
  db.prepare("UPDATE discord_posts SET link=NULL WHERE id=?").run(id);
  env[secretName('headlines')] = address('headlines');
  assert.match((await post({action: 'takeback', id})).body.error, /Delete it in Discord/);
  for (const bad of ['x', 0, null]) assert.equal((await post({action: 'takeback', id: bad})).status, 400);
  assert.equal((await post({action: 'takeback', id: 999999})).status, 409);
});
test('discord review: a post that waited too long says so, and Send again still sends it', live, async () => {
  const long = NOW() - 48 * HOUR, {db, post, view, story, run, discord, rows} = await desk({perch: long - HOUR});
  const id = story(long);
  db.prepare("INSERT INTO discord_posts(channel,ref,story_id,title,status,next_try_at,created_at) VALUES('headlines',?,?,'x','waiting',?,?)").run(String(id), id, long, long);
  await run(NOW());
  assert.equal(discord.posts().length, 0);
  const [row] = (await view()).log;
  assert.deepEqual([row.status, /waited too long/.test(row.error)], ['failed', true]);
  assert.equal((await post({action: 'again', id: row.id})).status, 200);
  await run(NOW());
  assert.deepEqual(rows().map(r => [r.story_id, r.status]), [[id, 'posted']]);
});

test('discord review: Send again needs its side switched on', live, async () => {
  const {post, db, rows} = await desk({siren: 1});
  const add = db.prepare("INSERT INTO discord_posts(channel,ref,story_id,title,status,created_at) VALUES(?,?,7,'x','failed',?)");
  add.run('headlines', '7', NOW()); add.run('corrections', '7:5', NOW());
  const [a, b] = rows().map(r => r.id);
  assert.match((await post({action: 'again', id: a})).body.error, /Switch on Ping Perch/);
  assert.equal((await post({action: 'again', id: b})).status, 200);
});

test('discord review: roles nobody may mention, a pause and a stopped channel all show', live, async () => {
  const {view, story, run, discord} = await desk({perch: NOW() - 2 * HOUR});
  discord.deaf.add(ROLES.world);
  story(NOW() - HOUR);
  await run(NOW() - 30 * MIN);
  assert.deepEqual((await view()).quiet, ['world']);
  discord.queue.push([429, {retry_after: 7200}]);
  story(NOW() - 25 * MIN);
  await run(NOW() - 20 * MIN);
  assert.match((await view()).pause.why, /slow down/);
});

// ---- The every-minute job and the promise about the addresses.
async function minute(env, at, lines) {
  const worker = (await import('../worker.js')).default, later = [], was = {log: console.log, error: console.error, warn: console.warn};
  for (const k of Object.keys(was)) console[k] = (...a) => lines.push(a.map(String).join(' '));
  try {
    await worker.scheduled({cron: '* * * * *', scheduledTime: at * 1000}, env, {waitUntil: p => later.push(p)});
    await Promise.allSettled(later);
  } finally { Object.assign(console, was); }
}

test('discord: the every-minute job sends them, next to Bluesky\'s, and says so in fixed words when it can\'t', live, async () => {
  const {env, story, discord, rows} = await desk({perch: NOW() - HOUR}), lines = [];
  const id = story(NOW() - 30 * MIN);
  await minute(env, NOW() - 20 * MIN, lines);
  assert.deepEqual(rows().map(r => [r.story_id, r.status]), [[id, 'posted']]);
  assert.equal(discord.posts().length, 1);
  assert.deepEqual(lines.filter(l => l.includes('discord')), []);
  story(NOW() - 15 * MIN);
  discord.queue.push('cut');
  await minute(env, NOW() - 10 * MIN, lines);
  assert.deepEqual(lines.filter(l => l.includes('discord')), ['{"event":"discord post not sent","why":"unsure"}']);
});

test('discord: a webhook\'s address never shows up in answers, logs or the database, whatever goes wrong', live, async () => {
  const s = await desk({perch: NOW() - 5 * HOUR, siren: NOW() - 5 * HOUR, hooks: CHANNELS.map(c => c.key)}), {env, story, correct, discord, post, view, db} = s, lines = [], answers = [];
  const secret = `${address('headlines')} `;
  // Discord's own words can repeat the address too: here they do.
  const echo = status => [status, {message: `Invalid webhook ${secret} token ${SECRET} id ${hookId('headlines')}`, code: 50027}];
  const troubles = ['cut', [500, `<html>${secret}</html>`], echo(400), echo(403), [429, {message: secret, retry_after: 1}], [200, '<html>ok</html>'], [204, null]];
  let at = NOW() - 4 * HOUR;
  for (const trouble of troubles) {
    const id = story(at - MIN);
    correct(id, at - 5 * MIN, 'A fix.');
    discord.queue.push(trouble);
    for (let i = 0; i < 12; i++) await minute(env, at + i * MIN, lines);
    answers.push(JSON.stringify(await view()));
    db.exec("DELETE FROM auth_limits WHERE id='discord-check'");
    const checked = await post({action: 'check'});
    assert.equal(checked.status, 200);
    answers.push(checked.text);
    const out = s.rows().filter(r => r.status === 'posted' && r.link).at(-1);
    if (out) { discord.removals.push(trouble); answers.push((await post({action: 'takeback', id: out.id})).text, JSON.stringify(await view())); discord.removals.length = 0; }
    at += 30 * MIN;
  }
  for (const trouble of ['down', 'gone', 'echo']) {
    discord.down = trouble === 'down';
    if (trouble === 'gone') discord.gone.add('headlines');
    if (trouble === 'echo') globalThis.fetch = async () => Response.json(echo(400)[1], {status: 400});
    db.exec("DELETE FROM auth_limits WHERE id='discord-check'");
    answers.push((await post({action: 'check'})).text, JSON.stringify(await view()));
  }
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t => t.name).filter(n => !n.startsWith('sqlite_'));
  const stored = tables.map(name => JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all())).join('\n');
  assert.ok(s.rows().length >= troubles.length, 'the troubles really happened');
  assert.ok(new Set(s.rows().map(r => r.status)).size >= 3);
  for (const [where, text] of [['answers', answers.join('\n')], ['logs', lines.join('\n')], ['database', stored]]) for (const bad of [SECRET, hookId('headlines'), 'api/webhooks']) assert.ok(!text.includes(bad), `${bad.slice(0, 12)}… in the ${where}`);
});

test('discord: no file here holds a webhook\'s address, and the settings file never names one', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], {cwd: new URL('..', import.meta.url), encoding: 'utf8', maxBuffer: 1 << 26}).split('\n').filter(f => /\.(?:m?js|ts|json|jsonc|md|sql|html|css|txt|ya?ml|sh|py|toml)$/.test(f) && f !== 'node_modules');
  assert.ok(files.length > 200);
  const shaped = files.filter(f => { try { return /webhooks\/\d{15,}\/[\w-]{40,}/.test(read(f)); } catch { return false; } });
  assert.deepEqual(shaped, []);
  assert.ok(!Object.keys(JSON.parse(read('wrangler.json')).vars).some(k => k.startsWith('DISCORD')));
});

test('discord: Cloudflare\'s automatic tracing, which writes down every address the site calls, is off for good', () => {
  assert.deepEqual(JSON.parse(read('wrangler.json')).observability.traces, {enabled: false});
});

test('discord: rows older than 90 days go in the daily cleanup', live, async () => {
  const {env, db, rows} = await desk();
  const add = db.prepare("INSERT INTO discord_posts(channel,ref,story_id,status,created_at) VALUES('headlines',?,1,'posted',unixepoch()-?)");
  add.run('1', 91 * 86400); add.run('2', 89 * 86400);
  const worker = (await import('../worker.js')).default, later = [], lines = [], was = console.error;
  console.error = (...a) => lines.push(a.join(' '));
  try { await worker.scheduled({cron: '17 10 * * *', scheduledTime: Date.now()}, env, {waitUntil: p => later.push(p)}); await Promise.allSettled(later); } finally { console.error = was; }
  assert.deepEqual(rows().map(r => r.ref), ['2'], lines.join('\n'));
});

test('discord: the sample secrets file names every webhook', () => {
  const sample = read('.dev.vars.example');
  for (const {secret} of CHANNELS) assert.ok(sample.includes(`\n${secret}=\n`), secret);
});
