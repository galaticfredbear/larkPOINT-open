// The owner's phoenix: their own account gets an admin badge on comments and every tier's perks without Ko-fi. Through
// the real Worker; the drawing and the account section are in tests/supporterspage.test.mjs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {site, READY, OWNER} from './helpers/worker.mjs';

async function chat() {
  const s = await site();
  const story = Number(s.db.prepare(`INSERT INTO stories(category,title,date,summary,unclear,sources,status,batch,created_at,reviewed_at,expires_at,dedupe_key)
    VALUES('Tech','A lab opens',date('now'),'A lab opened.','Why now is not clear.','[{"name":"Example","url":"https://example.org/a","note":"The lab."}]','published','bot:writer',unixepoch(),unixepoch(),unixepoch()+86400,'a-lab') RETURNING id`).get().id);
  const say = (name, body) => { s.signIn(name); s.db.prepare("INSERT INTO comments(story_id,user_id,body,status,created_at) VALUES(?,?,?,'shown',unixepoch())").run(story, s.userId(name), body); };
  const birds = async session => Object.fromEntries((await s.ask('/api/story?id=' + story, {session})).body.story.comments.map(c => [c.username, c.bird]));
  const give = (name, tier) => { s.signIn(name); s.db.prepare("INSERT INTO kofi_payments(message_id,kind,tier,amount_cents,currency,paid_at,email_key,created_at) VALUES(?,'membership',?,500,'USD',unixepoch()-86400,?,unixepoch())").run('m-' + name, tier, 'k-' + name);
    s.db.prepare('INSERT INTO kofi_links(email_key,user_id,linked_at) VALUES(?,?,unixepoch())').run('k-' + name, s.userId(name)); };
  return {...s, story, say, birds, give};
}

test('the owner\'s comments carry the phoenix, for everyone who reads them; nobody else can get it', {skip: !READY}, async () => {
  const {say, birds, give, signIn, ask} = await chat();
  give('robin', 'lark5');
  for (const name of [OWNER, 'robin', 'sparrow']) say(name, 'Hello.');
  const expected = {[OWNER]: 'phoenix', robin: 'lark', sparrow: null};
  assert.deepEqual(await birds(undefined), expected);
  assert.deepEqual(await birds(signIn('sparrow')), expected);
  // Turned off with "Show my bird", the owner comments like any reader.
  const locked = signIn(OWNER), off = await ask('/api/kofi-link', {session: locked, body: {action: 'showbird', show: false}});
  assert.deepEqual([off.status, off.body.tier, off.body.showBird], [200, 'phoenix', false]);
  assert.equal((await birds(undefined))[OWNER], null);
  await ask('/api/kofi-link', {session: locked, body: {action: 'showbird', show: true}});
  // A Ko-fi membership of their own changes nothing: it's still the phoenix.
  give(OWNER, 'macaw50');
  assert.equal((await birds(undefined))[OWNER], 'phoenix');
});

test('the owner\'s account has every perk without Ko-fi, locked or unlocked, since LarkPoint\'s first story', {skip: !READY}, async () => {
  const {db, ask, signIn, give} = await chat();
  // The first stories have no created_at (0), so it's the day of the first one.
  db.exec("UPDATE stories SET date=date('now','-200 days') WHERE id=(SELECT MIN(id) FROM stories)");
  const months = (() => { const a = new Date(Date.now() - 200 * 864e5), b = new Date(); return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() + 1; })();
  for (const session of [signIn(OWNER), signIn(OWNER, {admin: true})]) {
    const {since, ...mine} = (await ask('/api/kofi-link', {session})).body;
    assert.deepEqual(mine, {signedIn: true, tier: 'phoenix', bird: 'phoenix', bronze: false, until: 0, cardHidden: true, months, feathers: Math.floor(months / 3), linked: false, showBird: true, owner: true});
    assert.equal(new Date(since * 1000).toISOString().slice(0, 10), new Date(Date.now() - 200 * 864e5).toISOString().slice(0, 10));
  }
  give('robin', 'swift10');
  const robin = (await ask('/api/kofi-link', {session: signIn('robin')})).body;
  assert.deepEqual([robin.tier, robin.bird, robin.owner], ['swift10', 'swift', undefined]);
  assert.deepEqual((await ask('/api/kofi-link')).body, {signedIn: false});
});
test('the test site answers several requests at once, like the real one', {skip: !READY}, async () => {
  const {ask, story, signIn} = await chat(), session = signIn('robin'), log = console.log;
  const answers = await Promise.all(Array.from({length: 6}, (_, i) => ask('/api/story?id=' + story, i % 2 ? {session} : {})));
  assert.deepEqual(answers.map(a => a.status), Array(6).fill(200));
  assert.equal(console.log, log, 'and it stops hiding what a test logs');
});
