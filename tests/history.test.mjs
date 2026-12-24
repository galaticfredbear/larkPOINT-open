// Run with: npm test
// History (history.js, history/usa.js): the checks every moment must pass, the key that ties an approval to its text,
// and Roots (which moments a story links to).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {historyProblems, momentKey, momentYear, rootsFor, countryOf, COUNTRIES, HISTORY_LANGS} from '../history.js';

const tr = {
  es: {title: 'La Declaración de Independencia', body: 'El 4 de julio de 1776, el Congreso Continental adoptó la Declaración de Independencia.', place: 'Filadelfia, Pensilvania'},
  pt: {title: 'A Declaração de Independência', body: 'Em 4 de julho de 1776, o Congresso Continental adotou a Declaração de Independência.', place: 'Filadélfia, Pensilvânia'},
  zh: {title: '《独立宣言》', body: '1776年7月4日，大陆会议通过了《独立宣言》。', place: '宾夕法尼亚州费城'},
};
const GOOD = {
  id: 'usa-1776-declaration', date: '1776-07-04', place: 'Philadelphia, Pennsylvania', at: [39.9489, -75.15],
  title: 'The Declaration of Independence',
  body: 'On July 4, 1776, the Continental Congress adopted the Declaration of Independence.',
  sources: [{name: 'National Archives', url: 'https://www.archives.gov/founding-docs/declaration'}],
  picture: {file: 'usa-1776-declaration.webp', w: 640, h: 420, alt: 'A painting of the Continental Congress', credit: 'John Trumbull, U.S. Capitol',
    license: 'Public domain', page: 'https://commons.wikimedia.org/wiki/File:Declaration_of_Independence_(1819),_by_John_Trumbull.jpg'},
  roots: ['declaration of independence'], tr,
};
const fileExists = file => file === 'usa-1776-declaration.webp' || file === 'usa-1787-constitution.webp';
const later = {...GOOD, id: 'usa-1787-constitution', date: '1787-09-17', title: 'The Constitution is signed',
  body: 'On September 17, 1787, delegates signed the Constitution.', picture: {...GOOD.picture, file: 'usa-1787-constitution.webp'},
  tr: {es: {...tr.es, body: 'El 17 de septiembre de 1787, los delegados firmaron la Constitución.'},
    pt: {...tr.pt, body: 'Em 17 de setembro de 1787, os delegados assinaram a Constituição.'},
    zh: {...tr.zh, body: '1787年9月17日，代表们签署了宪法。'}}};
const one = (moment, opts) => historyProblems([moment], {fileExists, ...opts});

test('historyProblems: a good moment passes, and each broken part is named', () => {
  assert.deepEqual(historyProblems([GOOD, later], {fileExists}), []);
  assert.match(one({...GOOD, date: '1776-13-01'}).join(' '), /date/);
  assert.match(historyProblems([later, GOOD], {fileExists}).join(' '), /order/);
  assert.match(one({...GOOD, sources: [{name: 'Archives', url: 'http://www.archives.gov/x'}]}).join(' '), /source/);
  assert.match(one({...GOOD, sources: [{name: 'A blog', url: 'https://example.com/history'}]}).join(' '), /source/);
  assert.match(one({...GOOD, picture: {...GOOD.picture, file: 'missing.webp'}}).join(' '), /picture/);
  assert.match(one({...GOOD, picture: {...GOOD.picture, credit: ''}}).join(' '), /picture/);
  // Its size, so the page saves its space before it loads (nothing jumps as pictures arrive).
  assert.match(one({...GOOD, picture: {...GOOD.picture, w: undefined}}).join(' '), /picture/);
  assert.match(one({...GOOD, picture: {...GOOD.picture, h: 0}}).join(' '), /picture/);
  assert.match(one({...GOOD, body: 'Delegates slammed the king and adopted the Declaration on July 4, 1776.'}).join(' '), /wording/);
  assert.match(one({...GOOD, tr: {...tr, pt: {...tr.pt, body: ''}}}).join(' '), /translation/);
  assert.match(one({...GOOD, tr: {...tr, es: {...tr.es, body: 'El 4 de julio de 1777, el Congreso adoptó la Declaración.'}}}).join(' '), /numbers/);
  assert.match(historyProblems([GOOD, {...later, id: GOOD.id}], {fileExists}).join(' '), /id/);
  assert.match(one({...GOOD, roots: ['Tariff']}).join(' '), /roots/);
  assert.deepEqual(one(GOOD, {country: 'usa'}), []);
  assert.match(one(GOOD, {country: 'uk'}).join(' '), /id must start with uk-/);
  // Without translations (the English batch first), a missing tr is fine.
  const {tr: _, ...english} = GOOD;
  assert.deepEqual(one(english, {translations: false}), []);
  assert.match(one(english).join(' '), /translation/);
});

test('momentKey: changes with the English, not with a translation', () => {
  const key = momentKey(GOOD);
  assert.match(key, /^[0-9a-f]{16}$/);
  assert.equal(momentKey({...GOOD, tr: {...tr, es: {...tr.es, title: 'Otra'}}}), key);
  assert.notEqual(momentKey({...GOOD, body: GOOD.body + ' More.'}), key);
  assert.notEqual(momentKey({...GOOD, date: '1776-07-02'}), key);
  assert.equal(momentYear('1776-07-04'), 1776);
  assert.equal(momentYear('1607'), 1607);
});

test('rootsFor: whole words, any case, the English title and summary only, at most 2, in timeline order', () => {
  const m = (id, date, roots) => ({...GOOD, id, date, roots});
  const moments = [m('a', '1800', ['tariffs', 'tariff']), m('b', '1900', ['court']), m('c', '1930', ['tariff act']), m('d', '1940', ['tariffs'])];
  assert.deepEqual(rootsFor({title: 'New TARIFFS on steel', summary: ''}, moments).map(x => x.id), ['a', 'd']);
  assert.deepEqual(rootsFor({title: 'A royal courtship', summary: 'The court of public opinion'}, moments).map(x => x.id), ['b']);
  assert.deepEqual(rootsFor({title: 'Courtship', summary: ''}, moments), []);
  assert.deepEqual(rootsFor({title: 'Tariffs', summary: 'The tariff act of 1930'}, moments, 3).map(x => x.id), ['a', 'c', 'd']);
  assert.deepEqual(rootsFor({title: 'Nothing here', summary: 'At all'}, moments), []);
});

test('the places: in the owner\'s order, each with a list of its own (history/all.js); three translation languages', () => {
  assert.deepEqual(COUNTRIES.map(c => c.id), ['usa', 'europe', 'uk', 'more']);
  assert.deepEqual(Object.keys(TIMELINES), ['usa', 'europe', 'uk'], 'more countries come later');
  assert.equal(countryOf({id: 'uk-1948-nhs'}), 'uk');
  assert.deepEqual(HISTORY_LANGS, ['es', 'pt', 'zh']);
});

// The real moments (history/usa.js): every one passes the checks, with its picture saved in public/history/img.
import {existsSync} from 'node:fs';
import {USA} from '../history/usa.js';
import {TIMELINES, MOMENTS} from '../history/all.js';
const saved = file => existsSync(new URL('../public/history/img/' + file, import.meta.url));
test('the USA moments pass the checks (English)', () => {
  assert.deepEqual(historyProblems(USA, {fileExists: saved, translations: false}), []);
  assert.ok(USA.length >= 25 && USA.length <= 35, `${USA.length} moments`);
  assert.equal(momentYear(USA[0].date), 1607);
  assert.equal(momentYear(USA[USA.length - 1].date), 2020);
  assert.ok(USA.every(m => m.id.startsWith('usa-')));
});

// Big amounts are written differently in each language: "$15 million" is "15 millones" in Spanish, "US$ 15 milhões" in
// Portuguese and "1500万美元" in Chinese; "828,000" is "828 mil" or "82.8万". Their digits still have to agree.
test('historyProblems: amounts in other languages\' number words still match; a wrong one doesn\'t', () => {
  const m = {...GOOD, body: 'In 1803, the United States bought about 828,000 square miles for $15 million.',
    tr: {es: {...tr.es, body: 'En 1803, Estados Unidos compró unas 828,000 millas cuadradas por 15 millones de dólares.'},
      pt: {...tr.pt, body: 'Em 1803, os Estados Unidos compraram cerca de 828 mil milhas quadradas por US$ 15 milhões.'},
      zh: {...tr.zh, body: '1803年，美国以1500万美元购买了约82.8万平方英里的土地。'}}};
  assert.deepEqual(one(m), []);
  assert.match(one({...m, tr: {...m.tr, zh: {...m.tr.zh, body: '1803年，美国以1600万美元购买了约82.8万平方英里的土地。'}}}).join(' '), /numbers/);
});

// Every moment, in every language (the pictures are checked on their own, in the pictures test).
test('the USA moments pass the checks in Spanish, Portuguese and Chinese', () => {
  assert.deepEqual(historyProblems(USA, {fileExists: () => true}), []);
  assert.ok(USA.every(m => HISTORY_LANGS.every(lang => m.tr?.[lang]?.title)));
});

// The pictures (history/usa-pictures.js): each one saved in public/history/img, credited and free to use; most moments
// have one.
test('the USA moments\' pictures are saved, credited and free to use, and most moments have one', () => {
  assert.deepEqual(historyProblems(USA, {fileExists: saved}), []);
  assert.ok(USA.filter(m => m.picture).length >= 20, `${USA.filter(m => m.picture).length} moments with a picture`);
});

// The other places (history/europe.js, history/uk.js): the same checks, each list in its own order.
for (const [country, moments] of Object.entries(TIMELINES)) test(`the ${country} list passes every check: sources, dates in order, wording, translations and pictures`, () => {
  assert.deepEqual(historyProblems(moments, {fileExists: saved, country}), []);
});
test('all the moments together: every place, oldest first, no id twice', () => {
  assert.equal(MOMENTS.length, Object.values(TIMELINES).reduce((n, list) => n + list.length, 0));
  assert.deepEqual(MOMENTS.map(m => m.date), MOMENTS.map(m => m.date).sort());
  assert.equal(new Set(MOMENTS.map(m => m.id)).size, MOMENTS.length);
});

// Europe and the UK (Dec 23, 2026): as complete as the USA, in the reader's languages, with pictures for most.
test('Europe and the UK: enough moments, each in all three languages, and most with a picture that says what it shows', async () => {
  const {TIMELINES} = await import('../history/all.js');
  for (const country of ['europe', 'uk']) {
    const moments = TIMELINES[country];
    assert.ok(moments.length >= 20 && moments.length <= 35, `${country}: ${moments.length} moments`);
    assert.deepEqual(moments.filter(m => HISTORY_LANGS.some(l => !m.tr?.[l]?.body)).map(m => m.id), [], `${country}: every one translated`);
    const pictures = moments.filter(m => m.picture);
    assert.ok(pictures.length >= 15, `${country}: ${pictures.length} pictures`);
    for (const m of pictures) assert.ok(m.picture.alt.length > 20 && m.picture.credit && /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(m.picture.page), m.id);
  }
});
