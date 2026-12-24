// The owner's side of key facts (worker.js, autofacts.js), through the real Worker: editing them, filling them in from the
// story, and Review's mark on the ones LarkPoint filled in.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {site, READY, OWNER} from './helpers/worker.mjs';

const TEXT = 'Nintendo opened a chip lab in Fresno, California, on Dec. 21. It will employ 90 people.';
async function desk() {
  const s = await site();
  const add = (title, facts = null, {status = 'pending', auto = 0} = {}) => Number(s.db.prepare(`INSERT INTO stories(category,title,date,summary,unclear,sources,status,batch,created_at,reviewed_at,expires_at,dedupe_key,facts,facts_auto)
    VALUES('Tech',?,'2026-12-22',?,'It is not clear when.','[{"name":"Example","url":"https://example.org/a","note":"The lab."}]',?,'bot:writer',unixepoch(),unixepoch(),unixepoch()+86400,?,?,?) RETURNING id`)
    .get(title, TEXT, status, title, facts && JSON.stringify(facts), auto).id);
  const row = id => ({...s.db.prepare('SELECT facts,facts_auto FROM stories WHERE id=?').get(id)});
  return {...s, add, row, admin: s.signIn(OWNER, {admin: true}), locked: s.signIn(OWNER), reader: s.signIn('robin')};
}

test('the owner edits a story\'s key facts, and readers see them', {skip: !READY}, async () => {
  const {ask, add, row, admin, locked, reader} = await desk();
  const id = add('Nintendo opens a lab', {who: ['Nintendo'], what: 'Filled in.'}, {status: 'published', auto: 1});
  const save = (session, facts) => ask('/api/moderate', {session, body: {id, facts}});
  for (const session of [reader, locked]) assert.equal((await save(session, null)).status, 403);
  assert.equal((await save(undefined, null)).status, 401);
  const wrong = await save(admin, {who: ['Nintendo', 'nintendo'], when: 'last night'});
  assert.equal(wrong.status, 400);
  assert.match(wrong.body.error, /^Key facts: Who: "nintendo" is listed twice\. When: give the exact date/);
  assert.deepEqual(row(id), {facts: '{"who":["Nintendo"],"what":"Filled in."}', facts_auto: 1});
  const r = await save(admin, {who: ['Nintendo (chipmaker)'], what: '', when: 'Dec. 21, 2026', where: ['Fresno, California']});
  assert.equal(r.status, 200, r.text);
  assert.deepEqual((await ask('/api/story?id=' + id)).body.story.facts, {who: ['Nintendo (chipmaker)'], when: 'Dec. 21, 2026', where: ['Fresno, California']});
  assert.equal(row(id).facts_auto, 0, 'the owner has seen these');
  // Other edits leave them alone; clearing them all takes them off.
  assert.equal((await ask('/api/moderate', {session: admin, body: {id, title: 'Nintendo opens a chip lab'}})).status, 200);
  assert.ok(row(id).facts);
  assert.equal((await save(admin, {who: [], what: '', when: '', where: []})).status, 200);
  assert.deepEqual(row(id), {facts: null, facts_auto: 0});
});

test('"Fill in from the story" suggests facts for the text in the form, and saves nothing', {skip: !READY}, async () => {
  const {ask, add, row, admin, locked, reader} = await desk();
  const id = add('Nintendo opens a lab'), fill = (session, story) => ask('/api/review', {session, body: {action: 'fillfacts', story}});
  for (const session of [reader, locked]) assert.equal((await fill(session, {})).status, 403);
  const r = await fill(admin, {category: 'Tech', title: 'Nintendo opens a lab', date: '2026-12-22', summary: TEXT});
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body, {ok: true, facts: {who: ['Nintendo'], what: 'Nintendo opened a chip lab in Fresno, California, on Dec. 21.', when: 'Dec. 21, 2026', where: ['Fresno, California']}});
  assert.deepEqual(row(id), {facts: null, facts_auto: 0});
  for (const odd of [{}, null, 5, {title: 7, summary: ['x'], date: {}}]) assert.deepEqual((await fill(admin, odd)).body, {ok: true, facts: null}, JSON.stringify(odd));
});

test('Review marks the drafts whose facts LarkPoint filled in, and fills in the ones that still have none', {skip: !READY}, async () => {
  const {db, ask, add, row, admin, locked} = await desk();
  db.exec("UPDATE stories SET status='rejected' WHERE status='pending'");
  const own = add('Written', {who: ['Nintendo'], what: 'By hand.'}), filled = add('Filled', {who: ['Nintendo'], what: 'By LarkPoint.'}, {auto: 1}), bare = add('Bare');
  const drafts = async () => Object.fromEntries((await ask('/api/review?area=drafts', {session: admin})).body.stories.map(s => [s.id, [Boolean(s.facts), s.factsAuto]]));
  assert.deepEqual(await drafts(), {[own]: [true, false], [filled]: [true, true], [bare]: [false, false]});
  assert.equal((await ask('/api/review', {session: locked, body: {action: 'fillfacts'}})).status, 403);
  assert.deepEqual((await ask('/api/review', {session: admin, body: {action: 'fillfacts'}})).body, {ok: true, changed: 1, more: false});
  assert.deepEqual(await drafts(), {[own]: [true, false], [filled]: [true, true], [bare]: [true, true]});
  assert.deepEqual(JSON.parse(row(bare).facts).who, ['Nintendo']);
});
