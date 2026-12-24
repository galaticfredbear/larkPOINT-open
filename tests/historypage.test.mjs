// History's pages in the app (the History block in public/app.js): the /history timeline, drawn on a small stand-in for
// the page's DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {HISTORY_TITLE, HISTORY_DECK} from '../public/pages.js';
import {historyMarkup} from '../history.js';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const app = read('public/app.js');

class FakeNode {
  constructor(tag, text = '', cls = '') { Object.assign(this, {tag, textContent: text, className: cls, kids: [], attrs: {}, on: {}, hidden: false}); }
  append(...kids) { for (const k of kids) this.kids.push(typeof k === 'string' ? new FakeNode('#text', k) : k); }
  replaceChildren(...kids) { this.kids = []; this.append(...kids); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  getAttribute(name) { return this.attrs[name] ?? null; }
  removeAttribute(name) { delete this.attrs[name]; }
  addEventListener(type, fn) { (this.on[type] ||= []).push(fn); }
  fire(type) { for (const fn of this.on[type] || []) fn({target: this, preventDefault() {}}); }
  scrollIntoView() { this.scrolled = true; }
  get text() { return [this.textContent, ...this.kids.map(k => k.text)].filter(Boolean).join(' '); }
  find(test) { return [...(test(this) ? [this] : []), ...this.kids.flatMap(k => k.find(test))]; }
}
const helpers = {
  el: (tag, text, cls) => new FakeNode(tag, text ?? '', cls || ''),
  block: (parent, ...kids) => { parent.append(...kids.filter(Boolean)); return parent; },
  link: (label, href, cls) => Object.assign(new FakeNode('a', label, cls || ''), {href}),
  outLink: (label, href, cls) => Object.assign(new FakeNode('a', label, cls || ''), {href, target: '_blank'}),
  button: (label, action, cls) => { const b = new FakeNode('button', label, cls || ''); b.addEventListener('click', action); return b; },
};
const lang = {t: text => text, tf: (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]), storyLang: node => Object.assign(node, {lang: 'en'}), locale: () => 'en-US'};
export function historyCode(overrides = {}) {
  const code = app.match(/\/\/ ---- History \(\/history[\s\S]*?\/\/ ---- End of history\n/);
  assert.ok(code, 'the History block is in app.js');
  const use = {...helpers, ...lang, ...overrides};
  return new Function(...Object.keys(use), `${code[0]}; return {historyPage, historyDate, historyMoment, historyReview, rootsPanel};`)(...Object.values(use));
}
export const COUNTRIES = [{id: 'usa', label: 'USA', live: true}, {id: 'europe', label: 'Europe', live: false}, {id: 'uk', label: 'The UK', live: false},
  {id: 'more', label: 'More countries', live: false}];
const src = {name: 'National Archives', url: 'https://www.archives.gov/founding-docs/declaration-history'};
export const DATA = {countries: COUNTRIES, moments: [
  {id: 'usa-1776-declaration', date: '1776-07-04', year: 1776, place: 'Philadelphia, Pennsylvania', at: [39.9, -75.1], title: 'The Declaration of Independence',
    body: 'On July 4, 1776, the Continental Congress adopted the Declaration.', sources: [src, {name: 'Office of the Historian', url: 'https://history.state.gov/x'}],
    picture: {file: 'usa-1776-declaration.webp', w: 640, h: 420, alt: 'A painting of the Congress', credit: 'John Trumbull, U.S. Capitol', license: 'Public domain', page: 'https://commons.wikimedia.org/wiki/File:X.jpg'},
    translated: false},
  {id: 'usa-1787-constitution', date: '1787-09-17', year: 1787, place: 'Philadelphia, Pennsylvania', at: [39.9, -75.1], title: 'The Constitution is signed',
    body: 'On September 17, 1787, delegates signed the Constitution.', sources: [src], translated: false},
  {id: 'usa-1930-tariff', date: '1930', year: 1930, place: 'Washington, D.C. (es)', at: [38.9, -77], title: 'El arancel', body: 'Cuerpo en español.',
    sources: [src], translated: true, en: {title: 'The Smoot–Hawley tariff', body: 'English body.', place: 'Washington, D.C.'}},
]};

test('historyPage: country chips, century jumps, one card per moment with its year, date, picture, place, sources', () => {
  const {historyPage} = historyCode();
  const page = historyPage(DATA);
  assert.equal(page.find(n => n.tag === 'h1')[0].textContent, 'How we got here');
  assert.deepEqual(page.find(n => /\bcountry\b/.test(n.className)).map(c => [c.text, c.getAttribute('aria-current')]),
    [['USA', 'page'], ['Europe · coming later', null], ['The UK · coming later', null], ['More countries · coming later', null]]);
  const jumps = page.find(n => n.className === 'chip jump');
  assert.deepEqual(jumps.map(j => j.textContent), ['1700s', '1900s']);
  const cards = page.find(n => /^moment\b/.test(n.className));
  assert.deepEqual(cards.map(c => c.attrs.id), ['moment-usa-1776-declaration', 'moment-usa-1787-constitution', 'moment-usa-1930-tariff']);
  const [first, second] = cards;
  assert.ok(first.find(n => n.className === 'myear' && n.textContent === '1776').length);
  assert.ok(first.text.includes('July 4, 1776'));
  const img = first.find(n => n.tag === 'img')[0];
  assert.deepEqual([img.src, img.alt, img.loading, img.width, img.height], ['/history/img/usa-1776-declaration.webp', 'A painting of the Congress', 'lazy', 640, 420]);
  assert.ok(first.text.includes('John Trumbull, U.S. Capitol'));
  assert.equal(first.find(n => n.tag === 'a' && n.href === 'https://commons.wikimedia.org/wiki/File:X.jpg')[0].textContent, 'Public domain');
  assert.equal(first.find(n => n.className === 'mplace')[0].href, '/map?mode=owl&moment=usa-1776-declaration');
  assert.deepEqual(first.find(n => n.target === '_blank' && !/commons/.test(n.href)).map(a => a.textContent), ['National Archives', 'Office of the Historian']);
  assert.equal(second.find(n => n.tag === 'img').length, 0, 'a moment without a picture has none');
  // Jumping to a century scrolls to its heading.
  jumps[1].fire('click');
  assert.ok(page.find(n => n.attrs.id === 'century-1900')[0].scrolled);
});

// Several places on the timeline: each open one is a link, and one is shown at a time.
const SEVERAL = {countries: COUNTRIES.map(c => ({...c, live: c.id !== 'more'})), moments: [...DATA.moments.map(m => ({...m, country: 'usa'})),
  {...DATA.moments[1], id: 'europe-1789-rights', country: 'europe', date: '1789-08-26', year: 1789, title: 'The Rights of Man'},
  {...DATA.moments[1], id: 'uk-1215-magna-carta', country: 'uk', date: '1215-06-15', year: 1215, title: 'Magna Carta'}, {...DATA.moments[1], id: 'uk-1948-nhs', country: 'uk', date: '1948-07-05', year: 1948, title: 'The NHS opens'}]};
test('historyPage: with more places open, the chips switch between them, and a link to one moment opens its place', () => {
  const {historyPage} = historyCode(), ids = page => page.find(n => /^moment\b/.test(n.className)).map(c => c.attrs.id.slice(7)), chips = page => page.find(n => /\bcountry\b/.test(n.className));
  const usa = historyPage(SEVERAL);
  assert.deepEqual(ids(usa), ['usa-1776-declaration', 'usa-1787-constitution', 'usa-1930-tariff'], 'the USA first');
  assert.deepEqual(chips(usa).map(c => [c.text, c.href, c.getAttribute('aria-current')]), [['USA', '/history', 'page'], ['Europe', '/history?country=europe', null], ['The UK', '/history?country=uk', null], ['More countries · coming later', undefined, null]]);
  const uk = historyPage(SEVERAL, {country: 'uk'});
  assert.deepEqual([ids(uk), chips(uk).filter(c => c.getAttribute('aria-current')).map(c => c.text)], [['uk-1215-magna-carta', 'uk-1948-nhs'], ['The UK']]);
  assert.deepEqual(uk.find(n => n.className === 'chip jump').map(j => j.textContent), ['1200s', '1900s'], 'only its own centuries');
  const named = historyPage(SEVERAL, {moment: 'europe-1789-rights', country: 'uk'});
  assert.deepEqual([ids(named), named.find(n => /\bon\b/.test(n.className)).length], [['europe-1789-rights'], 1]);
  for (const odd of ['more', 'xx', '<b>']) assert.deepEqual(ids(historyPage(SEVERAL, {country: odd})), ids(usa), odd);
  assert.doesNotMatch(HISTORY_DECK, /come later|comes first/, 'the chips say what is open');
});

test('historyPage: a translated moment says so, with the English one tap away; English shown in another language is marked English', () => {
  const {historyPage} = historyCode();
  const card = historyPage(DATA).find(n => n.attrs.id === 'moment-usa-1930-tariff')[0];
  assert.ok(card.text.includes('Translated by Claude (an AI) from the English original.'));
  assert.ok(card.text.includes('El arancel') && !card.text.includes('English body.'));
  const toggle = card.find(n => n.tag === 'button' && n.textContent === 'Show the English')[0];
  toggle.fire('click');
  assert.ok(card.text.includes('The Smoot–Hawley tariff') && card.text.includes('English body.') && card.text.includes('Washington, D.C.'));
  assert.equal(toggle.textContent, 'Show the translation');
  toggle.fire('click');
  assert.ok(card.text.includes('Cuerpo en español.'));
  // An untranslated moment is English text: storyLang marks it so screen readers read it as English.
  const english = historyPage(DATA).find(n => n.attrs.id === 'moment-usa-1787-constitution')[0];
  assert.equal(english.find(n => n.tag === 'h3')[0].lang, 'en');
  assert.equal(card.find(n => n.tag === 'h3')[0].lang, undefined, 'the translation is in the page\'s own language');
});

test('historyPage: /history?moment=<id> marks that moment; with none approved yet, it says so', () => {
  const {historyPage} = historyCode();
  assert.deepEqual(historyPage(DATA, {moment: 'usa-1787-constitution'}).find(n => /^moment\b.*\bon\b/.test(n.className)).map(n => n.attrs.id), ['moment-usa-1787-constitution']);
  const empty = historyPage({countries: COUNTRIES, moments: []});
  assert.ok(empty.text.includes('The first moments are being checked. Come back soon.'));
  assert.equal(empty.find(n => /^moment\b/.test(n.className)).length, 0);
});

test('historyDate: full dates, months and years, in the reader\'s language', () => {
  const {historyDate} = historyCode();
  assert.equal(historyDate('1776-07-04'), 'July 4, 1776');
  assert.equal(historyDate('1619-08'), 'August 1619');
  assert.equal(historyDate('1930'), '1930');
  assert.equal(historyCode({locale: () => 'es-US'}).historyDate('1776-07-04'), '4 de julio de 1776');
});

test('/history: the app, the server, the offline copy, the sitemap and the server\'s page for search engines', () => {
  assert.match(app, /\|connections\|map\|history\)/);
  assert.match(app, /PAGE_VIEWS = \[[^\]]*'history'\]/);
  assert.match(app, /route === 'history'/);
  assert.ok(app.includes("t('History')") && HISTORY_TITLE === 'History' && app.includes(`t('${HISTORY_DECK.replace(/'/g, "\\'")}')`), 'the same words as the server\'s page');
  const worker = read('worker.js');
  assert.match(worker, /'\/history':'history'/);
  assert.match(worker, /view\.kind==='history'/);
  assert.match(worker, /'\/map','\/history'/);
  assert.match(read('public/sw.js'), /\|connections\|map\|history\|/);
  const markup = historyMarkup(DATA);
  assert.match(markup, /<h2>USA<\/h2><ol><li id="moment-usa-1776-declaration"><h3>1776 · The Declaration of Independence<\/h3>/);
  const all = historyMarkup(SEVERAL);
  assert.deepEqual([...all.matchAll(/<h2>([^<]+)<\/h2>/g)].map(m => m[1]), ['USA', 'Europe', 'The UK'], 'every open place on the one page search engines read');
  assert.equal(all.match(/<li id="moment-/g).length, 6);
  assert.match(markup, /<a href="https:\/\/www\.archives\.gov\/founding-docs\/declaration-history">National Archives<\/a>/);
  assert.match(historyMarkup({moments: []}), /The first moments are being checked/);
  assert.equal(historyMarkup({moments: [{...DATA.moments[0], title: '<b>x</b>'}]}).includes('<b>x</b>'), false, 'escaped');
});

// Review > History (historyReview, admin only, plain English like the rest of Review): what waits first, an Approve all
// that sends every waiting English before the translations, and each moment's translations beside it.
const trs = {es: {title: 'T es', body: 'B es', place: 'P es'}, pt: {title: 'T pt', body: 'B pt', place: 'P pt'}, zh: {title: 'T zh', body: 'B zh', place: 'P zh'}};
const item = (id, langs) => ({id, date: '1930', year: 1930, place: 'Washington, D.C.', title: 'Title ' + id, body: 'Body ' + id, sources: [src], roots: ['tariff'], tr: trs, langs});
test('historyReview: waiting first; Approve all sends the waiting English first, then translations; each translation has its own buttons', async () => {
  const calls = [];
  const {historyReview} = historyCode({decide: async (ids, action) => { calls.push([ids, action]); }, confirm: () => true});
  const page = new FakeNode('section');
  historyReview(page, {items: [
    item('usa-1930-done', {en: 'approved', es: 'approved', pt: 'rejected', zh: 'approved'}),
    item('usa-1931-new', {en: 'waiting', es: 'waiting', pt: 'waiting', zh: 'waiting'}),
    item('usa-1932-edited', {en: 'approved', es: 'changed', pt: 'approved', zh: 'waiting'})]});
  assert.ok(page.text.includes('Waiting for you (2)'));
  const rows = page.find(n => /\bhistoryrow\b/.test(n.className));
  assert.deepEqual(rows.map(r => r.attrs['data-moment']), ['usa-1931-new', 'usa-1932-edited', 'usa-1930-done']);
  const all = page.find(n => n.tag === 'button' && n.textContent === 'Approve all 6')[0];
  await all.on.click[0]();
  assert.deepEqual(calls.pop(), [['usa-1931-new:en', 'usa-1931-new:es', 'usa-1931-new:pt', 'usa-1931-new:zh', 'usa-1932-edited:es', 'usa-1932-edited:zh'], 'hiapprove']);
  const edited = rows[1];
  assert.ok(edited.text.includes('Changed since you decided') && edited.text.includes('T es') && edited.text.includes('Spanish (U.S.)'));
  const es = edited.find(n => n.attrs['data-key'] === 'usa-1932-edited:es')[0];
  await es.find(n => n.tag === 'button' && n.textContent === 'Approve')[0].on.click[0]();
  assert.deepEqual(calls.pop(), [['usa-1932-edited:es'], 'hiapprove']);
  const done = rows[2];
  await done.find(n => n.attrs['data-key'] === 'usa-1930-done:en')[0].find(n => n.tag === 'button' && n.textContent === 'Take it down')[0].on.click[0]();
  assert.deepEqual(calls.pop(), [['usa-1930-done:en'], 'hireject']);
  const empty = new FakeNode('section');
  historyReview(empty, {items: []});
  assert.ok(empty.text.includes('No history moments yet'));
});
test('historyReview: with several places waiting, each can be approved on its own', async () => {
  const calls = [], {historyReview} = historyCode({decide: async (ids, action) => { calls.push([ids, action]); }, confirm: () => true}), page = new FakeNode('section'), all = {en: 'waiting', es: 'waiting', pt: 'waiting', zh: 'waiting'};
  historyReview(page, {countries: COUNTRIES, items: [{...item('europe-1789-rights', all), country: 'europe'}, {...item('uk-1215-magna-carta', all), country: 'uk'}, {...item('uk-1948-nhs', {...all, en: 'approved'}), country: 'uk'}]});
  const buttons = page.find(n => n.tag === 'button' && /^Approve all/.test(n.textContent)).map(b => b.textContent);
  assert.deepEqual(buttons, ['Approve all 11', 'Approve all 4 for Europe', 'Approve all 7 for The UK']);
  await page.find(n => n.textContent === 'Approve all 7 for The UK')[0].on.click[0]();
  assert.deepEqual(calls.pop()[0], ['uk-1215-magna-carta:en', 'uk-1215-magna-carta:es', 'uk-1215-magna-carta:pt', 'uk-1215-magna-carta:zh', 'uk-1948-nhs:es', 'uk-1948-nhs:pt', 'uk-1948-nhs:zh']);
  assert.ok(page.text.includes('The UK (2)') && page.text.includes('Europe (1)'));
});
test('Review knows History: its area, its words for the actions, and the server\'s keys', () => {
  assert.ok(app.includes("['history','History']") && app.includes("else if (area === 'history') historyReview(page,data);"));
  assert.match(app, /hiapprove:\['Approve','approved','review\/history'\],hireject:\['Reject','rejected','review\/history'\]/);
});

// Roots on a story page (rootsPanel, history.js historyRoots): up to 2 history moments the story's words point to.
test('rootsPanel: up to 2 links to /history?moment=<id>, each with its year; nothing when there are none', () => {
  const {rootsPanel} = historyCode();
  assert.equal(rootsPanel([]), null);
  assert.equal(rootsPanel(undefined), null);
  const panel = rootsPanel([{id: 'usa-1930-tariff', year: 1930, title: 'The tariff'}, {id: 'usa-1935-social-security', year: 1935, title: 'Social Security'},
    {id: 'usa-2008-financial-crisis', year: 2008, title: 'A third'}]);
  assert.equal(panel.find(n => n.tag === 'h2')[0].textContent, 'Roots');
  assert.deepEqual(panel.find(n => n.tag === 'a').map(a => [a.text, a.href]),
    [['1930 · The tariff', '/history?moment=usa-1930-tariff'], ['1935 · Social Security', '/history?moment=usa-1935-social-security']]);
  assert.match(app, /const roots = !draft && !expired && rootsPanel\(story\.roots\);/);
});
