// Run with: npm test
// History on the server (history.js): the owner's decisions in D1 (migrations/0572_history.sql), what readers get from
// /api/history, Review > History's list, counts and actions, and a story's Roots. Against an in-memory copy of the real
// database (every migration applied), like translations.test.mjs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {historyData, historyArea, historyWaiting, historyDecide, historyKeys, historyRoots, HISTORY_ACTIONS} from '../history.js';

const ROOT = new URL('../', import.meta.url);
function d1() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const plain = r => r ? {...r} : null;
  const stmt = (sql, args = []) => ({sql, args, bind: (...a) => stmt(sql, a),
    first: async () => plain(db.prepare(sql).get(...args)),
    all: async () => ({results: db.prepare(sql).all(...args).map(plain)}),
    run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  return {prepare: sql => stmt(sql), raw: db};
}
const tr = lang => ({title: `Title ${lang}`, body: `Body ${lang} 1930.`, place: `Place ${lang}`});
const A = {id: 'usa-1930-tariff', date: '1930', place: 'Washington, D.C.', at: [38.9, -77], title: 'The tariff', body: 'The Tariff Act of 1930.',
  sources: [{name: 'Office of the Historian', url: 'https://history.state.gov/x'}], roots: ['tariff', 'tariffs'], tr: {es: tr('es'), pt: tr('pt'), zh: tr('zh')}};
const B = {...A, id: 'usa-1935-social-security', date: '1935-08-14', title: 'Social Security', body: 'The Social Security Act of 1935.', roots: ['social security']};
const MOMENTS = [A, B];
const approve = (db, keys, moments = MOMENTS) => historyDecide(db, historyKeys(keys, moments), 'hiapprove', moments);
const reject = (db, keys, moments = MOMENTS) => historyDecide(db, historyKeys(keys, moments), 'hireject', moments);

test('public history: approved moments only, in the reader\'s language when its translation is approved', async () => {
  const db = d1();
  assert.deepEqual((await historyData(db, {lang: 'en', moments: MOMENTS})).moments, []);
  assert.equal(await approve(db, ['usa-1930-tariff:en']), 1);
  let data = await historyData(db, {lang: 'en', moments: MOMENTS});
  assert.deepEqual(data.countries, [{id: 'usa', label: 'USA', live: true}, {id: 'europe', label: 'Europe', live: false}, {id: 'uk', label: 'The UK', live: false}, {id: 'more', label: 'More countries', live: false}]);
  assert.equal(data.moments[0].country, 'usa');
  assert.deepEqual(data.moments.map(m => [m.id, m.year, m.title, m.translated]), [['usa-1930-tariff', 1930, 'The tariff', false]]);
  assert.equal('tr' in data.moments[0] || 'roots' in data.moments[0], false, 'readers get one language, not the rest');
  data = await historyData(db, {lang: 'es', moments: MOMENTS});
  assert.deepEqual(data.moments.map(m => [m.title, m.translated]), [['The tariff', false]], 'no approved Spanish yet: English, unlabeled');
  await approve(db, ['usa-1930-tariff:es']);
  data = await historyData(db, {lang: 'es', moments: MOMENTS});
  assert.deepEqual(data.moments.map(m => [m.title, m.body, m.place, m.translated]), [['Title es', 'Body es 1930.', 'Place es', true]]);
  assert.deepEqual(data.moments[0].en, {title: 'The tariff', body: 'The Tariff Act of 1930.', place: 'Washington, D.C.'}, 'the English, one tap away');
  assert.equal((await historyData(db, {lang: 'pt', moments: MOMENTS})).moments[0].translated, false);
  assert.equal((await historyData(db, {lang: 'xx', moments: MOMENTS})).moments[0].title, 'The tariff');
});

test('an approved moment whose English changes goes back to waiting', async () => {
  const db = d1();
  await approve(db, ['usa-1930-tariff:en', 'usa-1930-tariff:es']);
  const edited = [{...A, body: A.body + ' More.'}, B];
  assert.deepEqual((await historyData(db, {lang: 'en', moments: edited})).moments, []);
  const item = (await historyArea(db, edited)).items.find(i => i.id === A.id);
  assert.equal(item.langs.en, 'changed');
  assert.equal(item.langs.es, 'changed', 'its translations were approved against the old English');
  // A changed translation goes back too, while the English stays approved.
  const retranslated = [{...A, tr: {...A.tr, es: {...A.tr.es, body: 'Otro 1930.'}}}, B];
  const again = (await historyArea(db, retranslated)).items.find(i => i.id === A.id);
  assert.deepEqual([again.langs.en, again.langs.es], ['approved', 'changed']);
});

test('a translation shows only once its English is approved', async () => {
  const db = d1();
  await approve(db, ['usa-1930-tariff:es']);
  assert.deepEqual((await historyData(db, {lang: 'es', moments: MOMENTS})).moments, []);
  await approve(db, ['usa-1930-tariff:en']);
  assert.equal((await historyData(db, {lang: 'es', moments: MOMENTS})).moments[0].translated, true);
  await reject(db, ['usa-1930-tariff:en']);
  assert.deepEqual((await historyData(db, {lang: 'es', moments: MOMENTS})).moments, [], 'taking the English down takes its translations down');
});

test('a place opens on the timeline with its first approved moment', async () => {
  const db = d1(), uk = {...B, id: 'uk-1948-nhs', date: '1948-07-05', title: 'The NHS opens'}, all = [...MOMENTS, uk];
  assert.equal(await approve(db, ['usa-1930-tariff:en'], all), 1);
  const open = async () => (await historyData(db, {lang: 'en', moments: all})).countries.filter(c => c.live).map(c => c.id);
  assert.deepEqual(await open(), ['usa']);
  assert.equal(await approve(db, ['uk-1948-nhs:en'], all), 1);
  assert.deepEqual(await open(), ['usa', 'uk']);
  assert.deepEqual((await historyArea(db, all)).items.map(i => i.country), ['usa', 'usa', 'uk'], 'Review can group them');
});
test('Review\'s history area and actions; unknown keys are refused', async () => {
  const db = d1();
  let items = (await historyArea(db, MOMENTS)).items;
  assert.deepEqual(items.map(i => [i.id, i.langs]), [[A.id, {en: 'waiting', es: 'waiting', pt: 'waiting', zh: 'waiting'}], [B.id, {en: 'waiting', es: 'waiting', pt: 'waiting', zh: 'waiting'}]]);
  assert.equal(items[0].tr.es.title, 'Title es', 'the admin sees every translation beside the English');
  await approve(db, [`${A.id}:en`]);
  await reject(db, [`${A.id}:pt`]);
  items = (await historyArea(db, MOMENTS)).items;
  assert.deepEqual(items[0].langs, {en: 'approved', es: 'waiting', pt: 'rejected', zh: 'waiting'});
  assert.deepEqual(HISTORY_ACTIONS, ['hiapprove', 'hireject']);
  assert.equal(historyKeys(['usa-1600-nothing:en'], MOMENTS), null);
  assert.equal(historyKeys([`${A.id}:fr`], MOMENTS), null);
  assert.equal(historyKeys([], MOMENTS), null);
  assert.equal(historyKeys('usa-1930-tariff:en', MOMENTS), null);
  assert.deepEqual(historyKeys([`${A.id}:en`, `${A.id}:en`, `${B.id}:zh`], MOMENTS), [[A.id, 'en'], [B.id, 'zh']]);
  // The admin check rides along: without a matching unlocked admin session nothing is recorded.
  const guarded = await historyDecide(db, [[B.id, 'en']], 'hiapprove', MOMENTS, {sql: ' AND EXISTS (SELECT 1 FROM sessions WHERE id=?)', args: ['no-such-session']});
  assert.equal(guarded, 0);
  assert.equal((await historyArea(db, MOMENTS)).items[1].langs.en, 'waiting');
});

test('counts: every moment and translation waiting for a decision', async () => {
  const db = d1();
  assert.equal(await historyWaiting(db, MOMENTS), 8);
  await approve(db, [`${A.id}:en`]);
  await reject(db, [`${A.id}:es`]);
  assert.equal(await historyWaiting(db, MOMENTS), 6);
  assert.equal(await historyWaiting(db, [{...A, title: 'Edited'}, B]), 8, 'an edited English waits again, with its translations');
});

test('Roots: approved moments whose words appear in the English story, titled in the reader\'s language', async () => {
  const db = d1();
  const story = {title: 'New tariffs on steel', summary: 'Social Security checks rise.'};
  assert.deepEqual(await historyRoots(db, story, 'en', MOMENTS), []);
  await approve(db, [`${A.id}:en`, `${B.id}:en`, `${A.id}:es`]);
  assert.deepEqual(await historyRoots(db, story, 'en', MOMENTS), [{id: A.id, year: 1930, title: 'The tariff'}, {id: B.id, year: 1935, title: 'Social Security'}]);
  assert.deepEqual((await historyRoots(db, story, 'es', MOMENTS)).map(r => r.title), ['Title es', 'Social Security']);
  assert.deepEqual(await historyRoots(db, {title: 'A royal courtship', summary: ''}, 'en', MOMENTS), []);
});

test('the Worker serves /api/history, Review > History and a story\'s roots', () => {
  const worker = readFileSync(new URL('worker.js', ROOT), 'utf8');
  assert.match(worker, /'\/api\/history':'GET'/);
  assert.match(worker, /path==='\/api\/history'\) return json\(await historyData\(/);
  assert.match(worker, /area==='history'\) return json\(\{area,counts,total:counts\.history,\.\.\.await historyArea\(/);
  assert.match(worker, /HISTORY_ACTIONS\.includes\(data\?\.action\)/);
  assert.match(worker, /historyRoots\(env\.DB,row,lang,MOMENTS\)\]\);/);
  assert.doesNotMatch(worker, /\bUSA\b/, 'every place, everywhere');
  assert.match(worker, /\{translation\} : \{\}\),roots,/);
  assert.match(worker, /history:await historyWaiting\(env\.DB,MOMENTS\)/);
  assert.match(worker, /\(c\.history\|\|0\)/);
});

// Approve all sends up to 50 decisions at a time: with D1's batch they go to the database in one round trip.
test('historyDecide: one batch when the database offers it', async () => {
  const db = d1(), batches = [];
  db.batch = async stmts => { batches.push(stmts.length); return Promise.all(stmts.map(st => st.run())); };
  assert.equal(await historyDecide(db, [[A.id, 'en'], [A.id, 'es'], [B.id, 'en']], 'hiapprove', MOMENTS), 3);
  assert.deepEqual(batches, [3]);
  assert.deepEqual((await historyArea(db, MOMENTS)).items.map(i => [i.langs.en, i.langs.es]), [['approved', 'approved'], ['approved', 'waiting']]);
});
