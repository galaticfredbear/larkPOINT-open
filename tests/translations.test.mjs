// Run with: npm test
// Translated stories (translations.js, tools/translations.mjs): the checks, the story page's lookup, Review's area and
// actions, against an in-memory copy of the real database (every migration applied), and the Worker's and app's wiring.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {factsJson} from '../draftrules.js';
import {englishKey, numbersIn, checkTranslation, storyTranslation, translationsArea, TRANSLATION_ACTIONS, TRANSLATIONS_WAITING,
  translationInsert, TRANSLATION_LANGS} from '../translations.js';

const ROOT = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, ROOT), 'utf8');
function database() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec('UPDATE stories SET removed=1');
  return db;
}
function d1(db) {
  const plain = r => r ? {...r} : null;
  const stmt = (sql, args = []) => ({sql, args, bind: (...a) => stmt(sql, a),
    first: async () => plain(db.prepare(sql).get(...args)),
    all: async () => ({results: db.prepare(sql).all(...args).map(plain)}),
    run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  return {prepare: sql => stmt(sql)};
}
const S = 1_009_100;
const FACTS = factsJson({who: ['Gov. Gavin Newsom', 'CAL FIRE'], what: 'A 1,200-acre fire forced 3 evacuations', when: 'Dec. 18, 2026', where: ['Ventura County, California']});
const STORY = {id: S + 1, title: 'Fire near Ojai grows to 1,200 acres', summary: 'The fire grew to 1,200 acres overnight and 3 towns were told to leave.',
  unclear: 'What started the fire is not known yet.', facts: FACTS};
const addStory = (db, s = STORY, status = 'published') => db.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,expires_at,facts)
  VALUES(?,?,?,?,?,?,'[]',?,4102444800,?)`).run(s.id, 'CA Fire & Disasters', s.title, '2026-12-18', s.summary, s.unclear, status, s.facts);
const ES = {lang: 'es', title: 'El incendio cerca de Ojai crece a 1.200 acres', summary: 'El incendio creció a 1.200 acres durante la noche y se pidió a 3 pueblos que se fueran.',
  unclear: 'Aún no se sabe qué causó el incendio.', facts: {who: ['Gob. Gavin Newsom', 'CAL FIRE'], what: 'Un incendio de 1.200 acres obligó a 3 evacuaciones',
    when: '18 de dic. de 2026', where: ['Condado de Ventura, California']}};
const ZH = {lang: 'zh', title: '奥海附近的火灾扩大到1,200英亩', summary: '火灾一夜之间扩大到1,200英亩，3个镇被要求撤离。', unclear: '起火原因尚不清楚。',
  facts: {who: ['州长加文·纽森', 'CAL FIRE'], what: '一场1,200英亩的火灾导致3次疏散', when: '2026年12月18日', where: ['加州文图拉县']}};
const add = (db, story, tr, status = 'pending', reviewed = null) => {
  db.exec(translationInsert(story, tr));
  const id = Number(db.prepare('SELECT max(id) AS id FROM story_translations').get().id);
  db.prepare('UPDATE story_translations SET status=?,reviewed_at=? WHERE id=?').run(status, reviewed, id);
  return id;
};

test('translations: the English key changes when the story does, and reads stored or parsed facts the same', () => {
  const key = englishKey(STORY);
  assert.match(key, /^[0-9a-f]{16}$/);
  assert.equal(englishKey({...STORY, facts: JSON.parse(FACTS)}), key, 'facts as stored or as an object');
  const shuffled = JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(FACTS)).reverse()), null, 1);
  assert.equal(englishKey({...STORY, facts: shuffled}), key, 'facts stored in another key order or spacing (added straight to the database)');
  assert.notEqual(englishKey({...STORY, summary: STORY.summary + ' More.'}), key, 'an edit');
  assert.notEqual(englishKey({...STORY, facts: null}), key);
  assert.deepEqual(numbersIn('1,200 acres, 1.5 million, 2026'), ['1200', '1.5', '2026']);
  assert.deepEqual(numbersIn('1.200 acres, 1,5 millones, 2026'), ['1200', '1.5', '2026'], 'Spanish and Portuguese separators');
  assert.deepEqual(Object.keys(TRANSLATION_LANGS), ['es', 'pt', 'zh'], 'the interface\'s languages (public/i18n.js)');
});

test('translations: the checks catch missing, untranslated and mismatched text, and flag missing numbers', () => {
  assert.deepEqual(checkTranslation(STORY, ES), {errors: [], warnings: []});
  assert.deepEqual(checkTranslation(STORY, ZH), {errors: [], warnings: []}, '1,200 written the English way is fine');
  const errs = tr => checkTranslation(STORY, tr).errors;
  assert.match(errs({...ES, lang: 'fr'})[0], /^lang: must be one of es, pt, zh/);
  assert.match(errs({...ES, summary: ' '})[0], /^summary: missing/);
  assert.match(errs({...ES, title: STORY.title})[0], /^title: the same as the English/);
  assert.match(errs({...ZH, unclear: 'Not known yet.'})[0], /^unclear: has no Chinese characters/);
  assert.match(errs({...ES, facts: null})[0], /^facts: the story has key facts/);
  assert.match(errs({...ES, facts: {...ES.facts, who: ['CAL FIRE']}})[0], /^facts\.who: the English lists 2/);
  assert.match(errs({...ES, facts: {who: ES.facts.who, what: ES.facts.what, when: ES.facts.when}})[0], /^facts: the English has /);
  assert.match(errs({...ES, title: 'x'.repeat(301)})[0], /^title: 301 characters/);
  const {errors, warnings} = checkTranslation(STORY, {...ES, summary: 'El incendio creció durante la noche y se pidió a tres pueblos que se fueran.'});
  assert.deepEqual(errors, []);
  assert.match(warnings[0], /^numbers: 1200, 3 are in the English but not the translation/);
});

test('translations: readers see the newest approved translation in their language, only while it matches the English', async () => {
  const db = database(), DB = d1(db);
  addStory(db);
  const pending = add(db, STORY, ES);
  assert.equal(await storyTranslation(DB, STORY, 'es'), null, 'a pending translation stays hidden');
  db.prepare("UPDATE story_translations SET status='published',reviewed_at=100 WHERE id=?").run(pending);
  const shown = await storyTranslation(DB, STORY, 'es');
  assert.deepEqual([shown.id, shown.lang, shown.html, shown.title], [pending, 'es', 'es-US', ES.title]);
  assert.deepEqual(shown.facts.where, ['Condado de Ventura, California']);
  assert.equal(await storyTranslation(DB, STORY, 'zh'), null, 'another language has none yet');
  assert.equal(await storyTranslation(DB, STORY, 'fr'), null);
  const newer = add(db, STORY, {...ES, title: 'El incendio de Ojai llega a 1.200 acres'}, 'published', 200);
  assert.equal((await storyTranslation(DB, STORY, 'es')).id, newer, 'the newest approved one wins');
  add(db, STORY, {...ES, title: 'Rechazado 1.200'}, 'rejected', 300);
  assert.equal((await storyTranslation(DB, STORY, 'es')).id, newer, 'a rejected one never shows');
  // The English changes (an edit or a correction): readers get the English until a new translation is approved.
  const edited = {...STORY, summary: STORY.summary + ' Crews held the line by morning.'};
  assert.equal(await storyTranslation(DB, edited, 'es'), null);
});

test('translations: Review lists what waits with the English beside it, and approve and reject need an unlocked admin', async () => {
  const db = database(), DB = d1(db), t = 1_800_000_000;
  addStory(db);
  db.exec(`INSERT INTO users(id,username,salt,verifier) VALUES('owner-0123456789','owner','00','00');
    INSERT INTO sessions(id,user_id,expires,admin_until) VALUES('admin-session','owner-0123456789',unixepoch()+3600,unixepoch()+600),
      ('reader-session','owner-0123456789',unixepoch()+3600,0);`);
  const es = add(db, STORY, ES), zh = add(db, STORY, ZH), old = add(db, STORY, {...ES, title: 'Viejo 1.200'}, 'rejected', t - 8 * 86400);
  assert.equal(db.prepare(TRANSLATIONS_WAITING).get().n, 2);
  const {items} = await translationsArea(DB, t);
  assert.deepEqual(items.map(x => x.id).sort(), [es, zh].sort(), 'decided more than 7 days ago isn\'t listed');
  const first = items.find(x => x.id === es);
  assert.deepEqual([first.language, first.status, first.live, first.current, first.english.title], ['Spanish (U.S.)', 'pending', true, true, STORY.title]);
  assert.deepEqual(first.english.facts.who, ['Gov. Gavin Newsom', 'CAL FIRE']);
  db.prepare('UPDATE stories SET title=? WHERE id=?').run(STORY.title + ' (updated)', STORY.id);
  assert.equal((await translationsArea(DB, t)).items.find(x => x.id === es).current, false, 'the English changed since');
  // Worker: REVIEW_ACTIONS[action] + " AND id IN (...)" + ADMIN_CHECK, bound to the ids, the session id and the user id.
  const ADMIN_CHECK = /const ADMIN_CHECK = '([^']+)'/.exec(read('worker.js'))[1];
  const act = (action, ids, session) => Number(db.prepare(`${TRANSLATION_ACTIONS[action]} AND id IN (${ids.map(() => '?').join(',')})` + ADMIN_CHECK)
    .run(...ids, session, 'owner-0123456789').changes);
  assert.equal(act('trapprove', [es], 'reader-session'), 0, 'not without admin access unlocked');
  assert.equal(act('trapprove', [es], 'admin-session'), 1);
  assert.equal(act('trreject', [zh, old], 'admin-session'), 1, 'already rejected stays as it is');
  assert.deepEqual(db.prepare('SELECT id,status FROM story_translations ORDER BY id').all().map(r => [r.id, r.status]),
    [[es, 'published'], [zh, 'rejected'], [old, 'rejected']]);
  assert.equal(db.prepare(TRANSLATIONS_WAITING).get().n, 0);
});

test('translations tool: check reports each translation, and sql prints inserts only when every one passes', async () => {
  const dir = mkdtempSync(tmpdir() + '/lark-tr-');
  try {
    const tool = new URL('tools/translations.mjs', ROOT).pathname, file = dir + '/batch.json';
    const run = (cmd, doc) => {
      writeFileSync(file, JSON.stringify(doc));
      try { return {code: 0, out: execFileSync('node', [tool, cmd, file], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']})}; }
      catch (e) { return {code: e.status, out: e.stdout + e.stderr}; }
    };
    const good = {translations: [{story: STORY, ...ES}, {story: STORY, ...ZH}]};
    const checked = run('check', good);
    assert.equal(checked.code, 0);
    assert.match(checked.out, /1\. story 1009101 → es: OK\n2\. story 1009101 → zh: OK\nAll 2 checked\./);
    const sql = run('sql', good);
    assert.equal(sql.code, 0);
    assert.equal(sql.out.trim().split('\n').length, 2, 'one INSERT per translation, and nothing else on the standard output');
    const db = database();
    addStory(db);
    db.exec(sql.out);
    db.exec("UPDATE story_translations SET status='published',reviewed_at=1");
    assert.equal((await storyTranslation(d1(db), STORY, 'zh')).title, ZH.title, 'the printed SQL makes a working translation');
    const bad = run('sql', {translations: [{story: STORY, ...ES}, {story: STORY, ...ES, facts: null}]});
    assert.equal(bad.code, 1);
    assert.match(bad.out, /2\. story 1009101 → es: ERROR\n {3}ERROR facts: the story has key facts/);
    assert.match(bad.out, /1 of 2 translations have errors\. No SQL printed\./);
    assert.doesNotMatch(bad.out, /INSERT INTO/);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('translations: the Worker and the app are wired in', () => {
  const worker = read('worker.js'), app = read('public/app.js');
  assert.match(worker, /import \{TRANSLATION_LANGS,storyTranslation,translationsArea,TRANSLATIONS_WAITING,TRANSLATION_ACTIONS\} from '\.\/translations\.js';/);
  assert.match(worker, /const translation=Object\.hasOwn\(TRANSLATION_LANGS,lang \?\? ''\) \? await storyTranslation\(env\.DB,row,lang\) : null;/);
  assert.match(worker, /\.\.\.\(translation \? \{translation\} : \{\}\)/);
  assert.match(worker, /if\(area==='translations'\) return json\(\{area,counts,total:counts\.translations,\.\.\.await translationsArea\(env\.DB,now\(\)\)\}\);/);
  assert.match(worker, /\.\.\.TRANSLATION_ACTIONS\};/);
  assert.match(worker, /translations:n\(translations\)/);
  assert.match(worker, /\+\(c\.translations\|\|0\)/);
  // The app asks for the reader's language and shows the translation labeled, with the English one tap away.
  assert.match(app, /api\('story\?id='\+path\(id\)\+\(language\(\) !== 'en' \? '&lang='\+language\(\) : ''\)\)/);
  assert.match(app, /t\('Translated by Claude \(an AI\) from the English original\.'\)/);
  assert.match(app, /t\('Read the original in English'\) : t\('Read the translation'\)/);
  assert.match(app, /\['translations','Translations'\]/);
  assert.match(app, /trapprove:\['Approve','approved','review\/translations'\],trreject:\['Reject','rejected','review\/translations'\]/);
  assert.match(app, /'fixes','translations',[^\]]*'videos'\]\.reduce/);
});
