// Run with: npm test
// Review → Add a story (manual.js) against an in-memory copy of the real database (every migration applied), with a
// small stand-in for D1, the same way as tests/bots.test.mjs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {today} from '../draftrules.js';
import {createManualStory, manualBasics, manualInput, MANUAL_BATCH} from '../manual.js';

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
  return {db, prepare: sql => statement(sql)};
}
const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
const error = (message, status) => json({error: message}, status);

function setup() {
  const DB = fakeD1();
  DB.db.exec(`INSERT INTO users(id,username,salt,verifier) VALUES('owner-0123456789','deskowner','s','v'),('reader-0123456789','reader1','s','v');
    INSERT INTO sessions(id,user_id,expires,admin_until) VALUES('admin-session','owner-0123456789',unixepoch()+3600,unixepoch()+600),
      ('reader-session','reader-0123456789',unixepoch()+3600,0);`);
  const approved = [];
  const deps = (session = {id: 'admin-session', userId: 'owner-0123456789', admin: true}) => ({json, error, adminCheck: ADMIN_CHECK, session,
    approve: async id => { approved.push(id); DB.db.prepare("UPDATE stories SET status='published',reviewed_at=unixepoch() WHERE id=?").run(id); return true; }});
  const count = () => DB.db.prepare("SELECT COUNT(*) AS n FROM stories WHERE batch='manual'").get().n;
  // The site's own static files, for the place names (maps.js).
  const ASSETS = {fetch: async req => { try { return new Response(readFileSync(new URL('public' + new URL(req.url).pathname, ROOT))); } catch { return new Response('', {status: 404}); } }};
  return {env: {DB, ASSETS}, DB, deps, approved, count};
}
const story = (extra = {}) => ({
  category: 'Tech',
  title: 'City library adds late-night hours at its three busiest branches',
  date: today(),
  summary: 'The city library said Monday that its three busiest branches will stay open until 11 p.m. on weekdays starting next month. The change follows a year of requests from students and night-shift workers, and the library said the extra hours are paid for by a state grant.',
  unclear: 'It is not yet clear whether the late hours will continue after the grant runs out next year.',
  sources: [
    {name: 'Example Daily', url: 'https://news.example.com/2026/12/library-late-hours', note: 'The library announcement and the new closing time.'},
    {name: 'Example Radio', url: 'https://radio.example.org/library-hours-grant', note: 'The state grant that pays for the extra hours.'}],
  ...extra});
const send = async (env, deps, data) => { const res = await createManualStory(env, data, deps); return {status: res.status, body: await res.json()}; };

test('a story that passes the checks is saved as a pending draft', async () => {
  const {env, DB, deps, count} = setup();
  const r = await send(env, deps(), {story: story()});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'pending');
  const row = DB.db.prepare('SELECT * FROM stories WHERE id=?').get(r.body.id);
  assert.equal(row.status, 'pending');
  assert.equal(row.batch, MANUAL_BATCH);
  assert.equal(row.category, 'Tech');
  assert.equal(row.dedupe_key, 'news.example.com/2026/12/library-late-hours');
  assert.equal(JSON.parse(row.sources).length, 2);
  assert.equal(count(), 1);
});

test('"Save and publish" approves it through the review path', async () => {
  const {env, DB, deps, approved} = setup();
  const r = await send(env, deps(), {story: story(), publish: true});
  assert.equal(r.body.status, 'published');
  assert.deepEqual(approved, [r.body.id]);
  assert.equal(DB.db.prepare('SELECT status FROM stories WHERE id=?').get(r.body.id).status, 'published');
});

test('problems the checks find are listed, and nothing is saved', async () => {
  const {env, deps, count} = setup();
  const r = await send(env, deps(), {story: story({sources: [story().sources[0]]})});
  assert.equal(r.status, 400);
  assert.equal(r.body.canSkip, true);
  assert.ok(r.body.problems.some(p => /2–5 sources/.test(p)), JSON.stringify(r.body.problems));
  assert.equal(count(), 0);
});

test('"Save anyway" skips the style checks but keeps the basics', async () => {
  const {env, deps, count} = setup();
  const one = {story: story({title: 'Short', sources: [{name: 'Example Daily', url: 'https://news.example.com/a', note: ''}]}), skipChecks: true};
  const ok = await send(env, deps(), one);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(count(), 1);
  const bad = await send(env, deps(), {story: story({title: '', sources: [{name: 'X', url: 'http://bit.ly/abc', note: ''}]}), skipChecks: true});
  assert.equal(bad.status, 400);
  assert.ok(bad.body.problems.some(p => /title/.test(p)));
  assert.ok(bad.body.problems.some(p => /https/.test(p)));
  assert.equal(count(), 1);
});

test('the same main article can\'t be used twice', async () => {
  const {env, deps} = setup();
  assert.equal((await send(env, deps(), {story: story(), skipChecks: true})).status, 200);
  const again = await send(env, deps(), {story: story({title: 'Another title about the library hours'}), skipChecks: true});
  assert.equal(again.status, 409);
  const checked = await send(env, deps(), {story: story({title: 'Another title about the library hours'})});
  assert.equal(checked.status, 400);
  assert.ok(checked.body.problems.some(p => /already covered/.test(p)));
});

test('only an unlocked admin session can save', async () => {
  const {env, DB, deps, count, approved} = setup();
  // Signed out, a reader, and a reader whose session object wrongly claims admin: the database's own check refuses it.
  for (const session of [null, {id: 'reader-session', userId: 'reader-0123456789', admin: false},
    {id: 'reader-session', userId: 'reader-0123456789', admin: true}, {id: 'admin-session', userId: 'owner-0123456789'}]) {
    for (const extra of [{}, {publish: true}, {skipChecks: true}]) {
      const r = await send(env, deps(session), {story: story(), ...extra});
      assert.equal(r.status, 403, JSON.stringify(session));
    }
  }
  // The owner's session after the admin unlock has run out (or was locked again).
  DB.db.exec("UPDATE sessions SET admin_until=unixepoch()-1 WHERE id='admin-session'");
  assert.equal((await send(env, deps(), {story: story(), publish: true})).status, 403);
  assert.equal(count(), 0);
  assert.deepEqual(approved, []);
});

test('form input is read strictly', () => {
  assert.ok(manualInput(null).error);
  assert.ok(manualInput({...story(), sources: 'x'}).error);
  assert.ok(manualInput({...story(), title: 5}).error);
  const blanks = manualInput(story({sources: [...story().sources, {name: ' ', url: '', note: ''}]}));
  assert.equal(blanks.story.sources.length, 2);
  assert.equal(manualBasics({...story(), date: '2999-01-01'}).problems[0], 'The date can\'t be in the future.');
  assert.equal(manualBasics({...story(), category: 'recalls'}).story.category, 'Recalls & Safety');
});

test('key facts: the owner\'s own are saved, and any of them can be left out', async () => {
  const {env, DB, deps} = setup();
  const r = await send(env, deps(), {story: story({facts: {who: ['City library (three branches)'], what: '', when: '', where: ['Fresno, California']}}), publish: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual({...DB.db.prepare('SELECT facts,facts_auto FROM stories WHERE id=?').get(r.body.id)}, {facts: '{"who":["City library (three branches)"],"where":["Fresno, California"]}', facts_auto: 0});
  assert.doesNotMatch(r.body.warnings.join(' '), /key facts/i);
});

test('key facts: a mistake in them is listed with the other problems, and "Save anyway" doesn\'t skip it', async () => {
  const {env, deps, count} = setup();
  const facts = {when: 'last night'};
  const r = await send(env, deps(), {story: story({facts, sources: [story().sources[0]]})});
  assert.equal(r.status, 400);
  assert.ok(r.body.problems.length > 1 && r.body.problems.some(p => /^Key facts: When: give the exact date/.test(p)), r.body.problems.join('\n'));
  const again = await send(env, deps(), {story: story({facts}), skipChecks: true});
  assert.equal(again.status, 400);
  assert.match(again.body.problems.join('\n'), /Key facts: When/);
  assert.equal(count(), 0);
});

test('key facts: a draft without any gets LarkPoint\'s, marked; "Save and publish" never adds what the owner hasn\'t seen', async () => {
  const {env, DB, deps} = setup(), saved = id => ({...DB.db.prepare('SELECT facts,facts_auto FROM stories WHERE id=?').get(id)});
  const text = {title: 'Nintendo opens a chip lab in Fresno', summary: story().summary.replace('The city library said Monday', 'Nintendo said in Fresno, California, on Monday')};
  for (const facts of [undefined, null, {who: [], what: '', when: '', where: []}]) {
    const {env, DB, deps} = setup();
    const r = await send(env, deps(), {story: story({...text, facts})});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const row = DB.db.prepare('SELECT facts,facts_auto FROM stories WHERE id=?').get(r.body.id);
    assert.deepEqual(JSON.parse(row.facts).who, ['Nintendo']);
    assert.equal(row.facts_auto, 1);
    assert.match(r.body.warnings.join(' '), /LarkPoint filled in the key facts from your story\. Check them on its page\./);
  }
  const r = await send(env, deps(), {story: story(text), publish: true});
  assert.equal(r.body.status, 'published');
  assert.deepEqual(saved(r.body.id), {facts: null, facts_auto: 0});
  assert.match(r.body.warnings.join(' '), /No key facts yet, so "In the news" can't show it\. Open it and choose Fill in from the story\./);
});
