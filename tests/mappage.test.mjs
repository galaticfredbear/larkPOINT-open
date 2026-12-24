// The Map tab's page in the app (mapPage, mapList, mapCard and mapGroup in public/app.js), drawn on a small stand-in
// for the page's DOM, with the real view helpers (public/mapview.js) and a stand-in map.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as view from '../public/mapview.js';
import {MAP_TITLE, MAP_DECK} from '../public/pages.js';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

class FakeNode {
  constructor(tag, text = '', cls = '') { Object.assign(this, {tag, textContent: text, className: cls, kids: [], attrs: {}, on: {}, hidden: false, value: ''}); }
  append(...kids) { for (const k of kids) this.kids.push(typeof k === 'string' ? new FakeNode('#text', k) : k); }
  replaceChildren(...kids) { this.kids = []; this.append(...kids); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  getAttribute(name) { return this.attrs[name] ?? null; }
  removeAttribute(name) { delete this.attrs[name]; }
  addEventListener(type, fn) { (this.on[type] ||= []).push(fn); }
  fire(type, extra = {}) { for (const fn of this.on[type] || []) fn({target: this, preventDefault() {}, ...extra}); }
  get text() { return [this.textContent, ...this.kids.map(k => k.text)].filter(Boolean).join(' '); }
  find(test) { return [...(test(this) ? [this] : []), ...this.kids.flatMap(k => k.find(test))]; }
}
const helpers = {
  el: (tag, text, cls) => new FakeNode(tag, text ?? '', cls || ''),
  block: (parent, ...kids) => { parent.append(...kids.filter(Boolean)); return parent; },
  link: (label, href, cls) => Object.assign(new FakeNode('a', label, cls || ''), {href}),
  outLink: (label, href, cls) => Object.assign(new FakeNode('a', label, cls || ''), {href, target: '_blank'}),
  button: (label, action, cls) => { const b = new FakeNode('button', label, cls || ''); b.addEventListener('click', action); return b; },
  storyHref: id => '/story/' + id,
  api: async () => { throw new Error('no network in this test'); },
  notify: () => {},
};
const lang = {t: text => text, tf: (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]), storyLang: node => node, locale: () => 'en-US', language: () => 'en'};
function mapCode(overrides = {}) {
  const code = app.match(/\/\/ ---- Map \(Bird's-eye view\)[\s\S]*?\/\/ ---- End of map\n/);
  assert.ok(code, 'the map block is in app.js');
  const use = {...helpers, ...overrides};
  const make = new Function(...Object.keys(use), ...Object.keys(lang), `${code[0]}; return {mapPage, mapList, mapBreakdown, mapGroup, mapLevel, mapZoomFor, mapPower, storyArcs};`);
  return make(...Object.values(use), ...Object.values(lang));
}
const byText = (root, tag, text) => root.find(n => n.tag === tag && n.textContent === text);

const DATA = {when: 'week', from: '2026-12-15', to: '2026-12-21', counts: {stories: 9, placed: 6, noPlace: 2},
  places: [
    {name: 'Ohio', level: 'state', lat: 40.3, lon: -82.8, geo: 'US-OH', inside: 'USA'},
    {name: 'Doral, Florida', level: 'city', lat: 25.81, lon: -80.36, geo: '', inside: 'US-FL'},
    {name: 'White House', level: 'site', lat: 38.8977, lon: -77.0365, geo: '', inside: 'US-DC'},
    {name: 'United States', level: 'nation', lat: null, lon: null, geo: '', inside: ''},
    {name: 'Moon', level: 'space', lat: null, lon: null, geo: '', inside: ''},
    {name: 'California', level: 'state', lat: 37.2, lon: -119.5, geo: 'US-CA', inside: 'USA'},
  ],
  entries: [
    {id: 1, ids: [1], title: 'Ohio and Doral', date: '2026-12-20', tag: 'Money', area: 'us', n: 1, latest: null, places: [0, 1], fromTag: false},
    {id: 2, ids: [2, 5], title: 'White House story', date: '2026-12-19', tag: 'Presidency', area: 'us', n: 2,
      latest: {id: 5, title: 'White House update', date: '2026-12-19'}, places: [2], fromTag: false},
    {id: 3, ids: [3], title: 'Everywhere at once', date: '2026-12-18', tag: 'Money', area: 'us', n: 1, latest: null, places: [3], fromTag: false},
    {id: 4, ids: [4], title: 'Moon landing', date: '2026-12-17', tag: 'Science & Space', area: 'us', n: 1, latest: null, places: [4], fromTag: false},
    {id: 6, ids: [6], title: 'All of California', date: '2026-12-16', tag: 'CA Health', area: 'ca', n: 1, latest: null, places: [5], fromTag: true},
  ]};

test('map page: the precision labels are the same words as mapview.js\'s', () => {
  const {mapLevel} = mapCode();
  for (const [level, label] of Object.entries(view.LEVEL_LABELS)) assert.equal(mapLevel(level), label);
  assert.ok(app.includes("t('Bird\\'s-eye view')") && MAP_TITLE === "Bird's-eye view", 'the same title as the server\'s page');
  assert.ok(app.includes(`t('${MAP_DECK}')`), 'the same description as the server\'s page');
});

test('mapList: the stories in view once each, with their places and labels, then the wider area and the lists', () => {
  const {mapList} = mapCode();
  const shown = [];
  const list = mapList(DATA, new Set([0, 1, 2]), [], entry => shown.push(entry.id));
  assert.equal(list.find(n => n.tag === 'h2')[0].textContent, 'What happened here?');
  const items = list.find(n => n.tag === 'li' && /mapentry/.test(n.className));
  assert.deepEqual(items.map(li => li.find(n => n.tag === 'a')[0].textContent), ['Ohio and Doral', 'White House story', 'Everywhere at once', 'Moon landing'],
    'Ohio and Doral once, though both its places are in view; then the Nationwide and Off Earth lists');
  assert.match(items[0].text, /Ohio\s+·\s+State only/);
  assert.match(items[0].text, /Doral, Florida\s+·\s+City/);
  assert.match(items[1].text, /White House\s+·\s+Exact place/);
  const show = byText(items[0], 'button', 'Show on map')[0];
  show.fire('click');
  assert.deepEqual(shown, [1]);
  assert.equal(byText(items[2], 'button', 'Show on map').length, 0, 'nothing to show for a nationwide story');
  assert.ok(list.find(n => n.tag === 'summary' && n.textContent === 'Nationwide (1)').length);
  assert.ok(list.find(n => n.tag === 'summary' && n.textContent === 'Off Earth (1)').length);
  assert.match(list.text, /2 stories had no place/);
  assert.doesNotMatch(list.text, /No stories with a place here/);
});

test('mapList: the wider area under the middle of the map, and a plain message when nothing has a place there', () => {
  const {mapList} = mapCode();
  const wider = mapList(DATA, new Set(), ['US-CA', 'USA'], () => {});
  assert.ok(byText(wider, 'h3', 'Wider area').length);
  assert.match(wider.text, /All of California[\s\S]*California\s+·\s+State only/);
  assert.doesNotMatch(wider.text, /No stories with a place here/);
  const empty = mapList({...DATA, entries: [], counts: {stories: 0, placed: 0, noPlace: 0}}, new Set(), [], () => {});
  assert.match(empty.text, /No stories with a place here for these dates\. Try Past week, or zoom out\./);
  assert.doesNotMatch(empty.text, /had no place/);
});

// ---- The Location Breakdown (the space-web map, Task 6): one story's where, who, why and how ----
const NOW_MS = Date.parse('2026-12-20T20:00:00Z');
const FULL = {id: 2, title: 'White House story', summary: 'What happened, in plain words. Then more.', category: 'Presidency', date: '2026-12-19',
  published_at: NOW_MS / 1000 - 3600, unclear: 'Whether it lasts.',
  facts: {who: ['Jane Doe (senator)', 'Acme Corp'], what: 'Something happened.', when: 'Dec. 19, 2026', where: ['White House'], why: 'Because of a reason.', how: 'By a vote.'},
  sources: [{name: 'Reuters', url: 'https://www.reuters.com/a', note: 'x'}, {name: 'AP', url: 'https://apnews.com/b', note: 'y'}, {name: 'NPR', url: 'https://www.npr.org/c', note: 'z'}],
  updates: {earlier: [], later: []}};
const labelsOf = card => card.find(n => n.className === 'blabel').map(n => n.textContent);

test('mapBreakdown: the tag in its topic\'s color, sources, New, the headline, then where, who, why and how', () => {
  const {mapBreakdown} = mapCode();
  let shared = 0, reacted = null, opened = null;
  const card = mapBreakdown(DATA.entries[1], FULL, DATA, {share: () => shared++, topic: 'government', now: NOW_MS,
    reactions: story => { reacted = story; return Object.assign(helpers.el('div', 'reactions', 'reactbar')); }, open: e => { opened = e; }});
  assert.equal(card.find(n => n.tag === 'h2')[0].find(n => n.tag === 'a')[0].href, '/story/2');
  const tag = card.find(n => n.className.includes('btag'))[0];
  assert.equal(tag.textContent, 'Presidency');
  assert.match(tag.className, /t-government/);
  assert.match(card.text, /3 sources/);
  assert.ok(card.find(n => n.className === 'bnew' && n.textContent === 'New').length, 'New in its first day');
  assert.match(card.text, /Something happened\./, 'the key facts\' what under the headline');
  assert.deepEqual(labelsOf(card), ['Where', 'Who', 'Why', 'How']);
  assert.match(card.text, /White House\s+·\s+Exact place/);
  const chips = card.find(n => n.className === 'bchip');
  assert.deepEqual(chips.map(c => c.textContent), ['Jane Doe', 'Acme Corp']);
  assert.equal(chips[0].getAttribute('title'), 'senator');
  assert.match(card.text, /Because of a reason\./);
  assert.match(card.text, /By a vote\./);
  assert.equal(card.find(n => n.className === 'bunclear')[0]?.text.includes('Whether it lasts.'), true);
  assert.match(card.text, /First report Dec 19 · latest update Dec 19/);
  assert.equal(byText(card, 'a', 'White House update')[0].href, '/story/5');
  assert.deepEqual(card.find(n => n.tag === 'a' && n.target === '_blank').map(a => a.href), ['https://www.reuters.com/a', 'https://apnews.com/b', 'https://www.npr.org/c']);
  assert.equal(byText(card, 'a', 'Read summary →')[0].href, '/story/2');
  byText(card, 'button', 'Share this view')[0].fire('click');
  assert.equal(shared, 1);
  assert.equal(reacted, FULL, 'the private reactions');
  assert.ok(card.find(n => n.className === 'reactbar').length);
});

test('mapBreakdown: only the rows a story has; no key facts at all; many names; New only in the first day; still loading', () => {
  const {mapBreakdown} = mapCode();
  const opts = {share: () => {}, topic: 'economy', now: NOW_MS};
  const placeOnly = mapBreakdown(DATA.entries[0], {...FULL, facts: {where: ['Ohio']}, published_at: NOW_MS / 1000 - 3 * 86400}, DATA, opts);
  assert.deepEqual(labelsOf(placeOnly), ['Where']);
  assert.match(placeOnly.text, /What happened, in plain words\./, 'the summary\'s first sentence instead of what');
  assert.doesNotMatch(placeOnly.text, /Then more\./);
  assert.ok(!placeOnly.find(n => n.className === 'bnew').length, 'not New after its first day');
  const noFacts = mapBreakdown(DATA.entries[0], {...FULL, facts: null}, DATA, opts);
  assert.deepEqual(labelsOf(noFacts), ['Where']);
  const many = mapBreakdown(DATA.entries[0], {...FULL, facts: {...FULL.facts, who: Array.from({length: 10}, (_, i) => `Person ${i + 1}`)}}, DATA, opts);
  assert.equal(many.find(n => n.className === 'bchip').length, 8);
  assert.match(many.text, /\+2 more/);
  const loading = mapBreakdown(DATA.entries[0], null, DATA, opts);
  assert.equal(loading.find(n => n.tag === 'h2')[0].text, 'Ohio and Doral');
  assert.deepEqual(labelsOf(loading), ['Where']);
});

test('mapBreakdown: other stories at the same place, each opening its own breakdown', () => {
  const {mapBreakdown} = mapCode();
  const data = {...DATA, entries: [...DATA.entries, {id: 7, ids: [7], title: 'Another Ohio story', date: '2026-12-18', tag: 'Law', area: 'us', n: 1, latest: null, places: [0], fromTag: false}]};
  let opened = null;
  const card = mapBreakdown(data.entries[0], FULL, data, {share: () => {}, topic: 'economy', now: NOW_MS, open: e => { opened = e; }});
  const others = card.find(n => n.className === 'bothers')[0];
  assert.match(others.text, /Other stories here/);
  byText(others, 'button', 'Another Ohio story')[0].fire('click');
  assert.equal(opened.id, 7);
});

test('mapGroup: a busy place lists every story there', () => {
  const {mapGroup} = mapCode();
  const many = Array.from({length: 45}, (_, i) => ({...DATA.entries[1], id: 100 + i, title: 'Story ' + i}));
  const opened = [];
  const card = mapGroup(many, DATA, entry => opened.push(entry.id));
  assert.equal(card.find(n => n.tag === 'h2')[0].textContent, '45 stories here');
  const items = card.find(n => n.tag === 'li');
  assert.equal(items.length, 45);
  byText(items[3], 'button', 'Details')[0].fire('click');
  assert.deepEqual(opened, [103]);
});

// A stand-in map: records what the page asks of it.
function fakeDraw() {
  const calls = [];
  return {calls, createMap: (box, options) => {
    calls.push(['create', options.view]);
    calls.onPick = options.onPick;
    return {view: () => options.view, setStories: d => calls.push(['stories', d.entries.length]), setLabel: text => calls.push(['label', text]),
      setLayer: () => {}, highlight: () => {}, zoomBy: step => calls.push(['zoom', step]), fit: points => calls.push(['fit', points]), setView: v => calls.push(['view', v]),
      areasAtCenter: () => [], destroy() {}, setHistory: list => calls.push(['history', list.length]), pickOwl: id => calls.push(['owlpick', id]), setTopic: id => calls.push(['topic', id]), setArcs: list => calls.push(['arcs', list]), setGlow: points => calls.push(['glow', points]), setNumbers: list => calls.push(['numbers', list])};
  }};
}
const STATE = {lat: 30, lon: 0, zoom: 1, when: 'week', from: '', to: '', layers: [], story: null};

test('mapPage: title, search, the three date choices, layers, sharing, zoom buttons, the list and the credits', () => {
  const {mapPage} = mapCode();
  const draw = fakeDraw();
  const page = mapPage(DATA, view, draw, {state: STATE});
  assert.equal(page.find(n => n.tag === 'h1')[0].textContent, "Bird's-eye view");
  assert.match(page.text, new RegExp(MAP_DECK.replace(/\./g, '\\.')));
  assert.ok(page.find(n => n.tag === 'input' && n.type === 'search' && n.getAttribute('aria-label') === 'Find a place').length);
  const dates = ['Today', 'Past week', 'Pick dates'].map(label => byText(page, 'button', label)[0]);
  assert.ok(dates.every(Boolean), 'Today, Past week and Pick dates');
  assert.deepEqual(dates.map(b => b.getAttribute('aria-pressed')), ['false', 'true', 'false']);
  for (const label of ['Earthquakes', 'Weather alerts', 'Power & money']) assert.ok(byText(page, 'span', label).length, label);
  assert.ok(byText(page, 'button', 'Share this view').length);
  for (const label of ['Zoom in', 'Zoom out']) assert.ok(page.find(n => n.tag === 'button' && n.getAttribute('aria-label') === label).length, label);
  assert.ok(byText(page, 'button', 'Whole world').length);
  byText(page, 'button', 'Whole world')[0];
  page.find(n => n.tag === 'button' && n.getAttribute('aria-label') === 'Zoom in')[0].fire('click');
  assert.deepEqual(draw.calls.find(c => c[0] === 'zoom'), ['zoom', 1]);
  assert.deepEqual(draw.calls.find(c => c[0] === 'stories'), ['stories', 5]);
  assert.ok(page.find(n => n.tag === 'h2' && n.textContent === 'What happened here?').length);
  assert.match(page.text, /Map: Natural Earth, U\.S\. Census Bureau/);
  assert.doesNotMatch(page.text, /Places nobody could match/);
});

test('mapPage: an unlocked admin also sees the places nobody could match and the stories without key facts', () => {
  const {mapPage} = mapCode();
  const page = mapPage({...DATA, admin: {unknown: [{name: 'Middle Earth', n: 2}], noFacts: 3}}, view, fakeDraw(), {admin: true, state: STATE});
  assert.match(page.text, /Places nobody could match/);
  assert.match(page.text, /Middle Earth \(2\)/);
  assert.match(page.text, /3 stories in these dates have no key facts/);
});

test('the Map link: in the top bar after News desk, in the quick links and the footer; the story page links to the map', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /<a href="#feed">News desk<\/a><a href="\/map">Map<\/a>/);
  assert.match(html, /<a class="textbtn sm" href="\/map">Map<\/a>/);
  assert.match(app, /item\(t\('Map'\),'\/map'\)/);
  assert.match(app, /story\.map && !draft && !expired && .*link\(t\('View on map'\),'\/map\?story=' \+ story\.id/);
});

test('mapZoomFor: as close as there is something to see: a California city\'s outline, a county elsewhere in the U.S., a country abroad', () => {
  const {mapZoomFor} = mapCode();
  assert.equal(mapZoomFor('city', 'US-CA'), 11);
  assert.equal(mapZoomFor('city', 'US-NY'), 9);
  assert.equal(mapZoomFor('city', 'FRA'), 6);
  assert.equal(mapZoomFor('site', 'US-DC'), 9);
  assert.equal(mapZoomFor('county', 'US-IL'), 8);
  assert.equal(mapZoomFor('state', 'USA'), 6);
  assert.equal(mapZoomFor('country', ''), 4);
});

test('mapPage: once the page is gone, a late move doesn\'t touch the address or the map', () => {
  const {mapPage} = mapCode();
  let onMove = null, destroyed = 0;
  const draw = {createMap: (box, options) => { onMove = options.onMove; return {view: () => options.view, setStories() {}, setLabel() {}, setLayer() {},
    highlight() {}, zoomBy() {}, fit() {}, setView() {}, areasAtCenter: () => [], setArcs() {}, destroy: () => destroyed++}; }};
  const page = mapPage(DATA, view, draw, {state: STATE});
  const replaced = [];
  globalThis.location = {pathname: '/story/1', search: '', href: 'https://larkpointnews.com/story/1', origin: 'https://larkpointnews.com'};
  globalThis.history = {state: null, replaceState: (s, t2, address) => replaced.push(address)};
  page.isConnected = false;
  onMove({lat: 10, lon: 10, zoom: 3});
  assert.deepEqual(replaced, [], 'the story page keeps its address');
  assert.equal(destroyed, 1, 'the map stops');
  delete globalThis.location;
  delete globalThis.history;
});

// Dec 22: stories that came without key facts got places only (facts {"where": [...]}), so the map has them. On the news
// desk's Key facts view, a card shows the key facts only when they say what happened; otherwise it keeps the summary.
test('news desk: the Key facts view keeps the summary for a story whose key facts only name places', () => {
  assert.match(app, /const body = cardView === 'facts' && story\.facts\?\.what \? factList\(story\.facts,'cardfacts'\) : storyLang\(el\('p',story\.summary\)\);/);
});

// ---- Near me (Dec 22): the reader's location stays on their device ----
test('mapPage: Near me centers the map close to the reader and marks them, without putting their exact spot in the address', async () => {
  const {mapPage} = mapCode();
  const calls = [];
  const draw = {createMap: (box, options) => ({view: () => options.view, setStories() {}, setLabel() {}, setLayer() {}, highlight() {}, zoomBy() {},
    fit() {}, areasAtCenter: () => [], setArcs() {}, destroy() {}, setView: v => calls.push(['view', v]), setYou: (lat, lon) => calls.push(['you', lat, lon])})};
  const page = mapPage(DATA, view, draw, {state: STATE, locate: async () => ({lat: 37.334856, lon: -121.888113})});
  const near = page.find(n => n.tag === 'button' && n.textContent === 'Near me')[0];
  assert.ok(near, 'a Near me button');
  await near.on.click[0]({});
  assert.deepEqual(calls.find(c => c[0] === 'you'), ['you', 37.334856, -121.888113], 'the dot is exactly where they are, on their screen only');
  assert.deepEqual(calls.find(c => c[0] === 'view'), ['view', {lat: 37.33, lon: -121.89, zoom: 9}], 'the view (and the address) only to about a kilometer');
});

test('Near me: the site may ask for the location itself, and nothing else may', () => {
  const worker = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  for (const text of [worker, headers]) {
    assert.match(text, /geolocation=\(self\)/);
    assert.match(text, /camera=\(\), microphone=\(\)/);
  }
});

// ---- The Power & money layer (Dec 22): where the connections' links happened ----
const POWER = {name: 'Capitol Hill', level: 'site', lat: 38.89, lon: -77.009, geo: '', inside: 'US-DC', links: [
  {id: 'senate-nvidia-hearing', date: '2026-12-03', from: 'Senate Banking Committee', to: 'Jensen Huang', label: 'questioned at a hearing',
    type: 'Gavel Call', evidence: 'Testimony / Internal Docs', place: 'Senate Banking Committee hearing, Washington, D.C.',
    chain: {id: 'nvidia-china', title: 'Nvidia\'s chips and China'}}]};

test('mapPower: each place\'s links, with who, what, when and the evidence, and the way to its chain', () => {
  const {mapPower} = mapCode();
  const card = mapPower([POWER]);
  assert.equal(card.find(n => n.tag === 'h2')[0].textContent, 'Power & money');
  assert.equal(card.find(n => n.tag === 'h3')[0].textContent, 'Capitol Hill');
  assert.match(card.text, /Senate Banking Committee —questioned at a hearing→ Jensen Huang/);
  assert.match(card.text, /Testimony \/ Internal Docs/);
  const chain = card.find(n => n.tag === 'a' && n.href === '/connections?chain=nvidia-china')[0];
  assert.equal(chain?.textContent, 'Nvidia\'s chips and China');
  assert.ok(card.find(n => n.tag === 'a' && n.href === '/connections').length, 'and all the connections');
});

test('mapPage: Power & money from the address: the layer loads, is drawn, and a tapped diamond opens its card', async () => {
  let pick;
  const asked = [], set = [];
  const {mapPage} = mapCode({api: async path => { asked.push(path); return {name: 'power', updated: '2026-12-21', items: [POWER]}; }});
  const draw = {createMap: (box, options) => { pick = options.onPick; return {view: () => options.view, setStories() {}, setLabel() {},
    setLayer: (name, items) => set.push([name, items && items.length]), highlight() {}, zoomBy() {}, fit() {}, setView() {}, areasAtCenter: () => [], setArcs() {}, destroy() {}}; }};
  const page = mapPage(DATA, view, draw, {state: {...STATE, layers: ['power']}});
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(asked, ['maplayer?name=power']);
  assert.deepEqual(set.at(-1), ['power', 1]);
  assert.match(page.text, /Power & money: LarkPoint's Connections/);
  pick({kind: 'power', keys: [0]});
  assert.ok(page.find(n => n.tag === 'h3' && n.textContent === 'Capitol Hill').length, 'its card');
});

// ---- The space-web map, part 1: the chips, the region menu, the legend, the scale ----
const titlesIn = page => page.find(n => n.className === 'mapentry-title').map(n => n.text);

test('mapPage: the chips: Bird\'s-Eye View, the 4 topics one at a time, and the list following the topic', () => {
  const {mapPage} = mapCode();
  const draw = fakeDraw();
  const page = mapPage(DATA, view, draw, {state: STATE});
  const chips = page.find(n => n.className === 'mapchips')[0];
  assert.ok(chips, 'a chip bar');
  assert.equal(byText(chips, 'button', "Bird's-Eye View")[0].getAttribute('aria-pressed'), 'true');
  for (const label of ['World', 'Economy', 'Security', 'Transit']) assert.equal(byText(chips, 'button', label)[0]?.getAttribute('aria-pressed'), 'false', label);
  const economy = byText(chips, 'button', 'Economy')[0];
  economy.fire('click');
  assert.equal(economy.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(draw.calls.filter(c => c[0] === 'topic'), [['topic', 'economy']]);
  assert.ok(titlesIn(page).some(t => /Ohio and Doral/.test(t)), 'the Money story stays');
  assert.ok(!titlesIn(page).some(t => /White House/.test(t)), 'the Presidency story goes');
  economy.fire('click');
  assert.equal(economy.getAttribute('aria-pressed'), 'false', 'pressed again: every topic');
  assert.deepEqual(draw.calls.filter(c => c[0] === 'topic').at(-1), ['topic', '']);
  assert.ok(titlesIn(page).some(t => /White House/.test(t)));
  // A shared link with a topic opens on it.
  const draw2 = fakeDraw();
  const shared = mapPage(DATA, view, draw2, {state: {...STATE, topic: 'economy'}});
  assert.equal(byText(shared, 'button', 'Economy')[0].getAttribute('aria-pressed'), 'true');
  assert.deepEqual(draw2.calls.filter(c => c[0] === 'topic'), [['topic', 'economy']]);
});

test('mapPage: the region menu flies the map to a region and back to the whole world', () => {
  const {mapPage} = mapCode();
  const draw = fakeDraw();
  const page = mapPage(DATA, view, draw, {state: STATE});
  const region = page.find(n => n.tag === 'select' && n.getAttribute('aria-label') === 'Region')[0];
  assert.deepEqual(region.kids.map(o => o.textContent), ['All regions', 'California', 'United States', 'The Americas', 'Europe', 'Middle East', 'Africa', 'Asia & Pacific']);
  region.value = 'europe';
  region.fire('change');
  assert.deepEqual(draw.calls.find(c => c[0] === 'fit'), ['fit', [[35, -11], [71, 45]]]);
  region.value = '';
  region.fire('change');
  assert.deepEqual(draw.calls.filter(c => c[0] === 'view').at(-1), ['view', {lat: 30, lon: 0, zoom: 0}]);
});

test('mapPage: the legend (the topics in view, the pin shapes, the layers on) and the scale bar', () => {
  const {mapPage} = mapCode();
  const page = mapPage(DATA, view, fakeDraw(), {state: STATE});
  const legend = page.find(n => n.className === 'maplegend')[0];
  assert.equal(legend?.tag, 'details');
  assert.match(legend.text, /Map legend/);
  for (const topic of ['Economy', 'Government', 'Health & science']) assert.match(legend.text, new RegExp(topic), topic);
  assert.doesNotMatch(legend.text, /Transit|Disasters/, 'only topics with stories in view');
  for (const shape of ['Exact place', 'City', 'Area']) assert.match(legend.text, new RegExp(shape), shape);
  const scale = page.find(n => n.className === 'mapscale')[0];
  const s = view.scaleBar(STATE.zoom, STATE.lat);
  assert.match(scale.text, new RegExp(`${s.mi.n.toLocaleString('en-US')} mi`));
  assert.match(scale.text, new RegExp(`${s.km.n.toLocaleString('en-US')} km`));
});

test('mapPage: the Location breakdown panel, and on phones a sheet with a handle', () => {
  const {mapPage} = mapCode();
  const page = mapPage(DATA, view, fakeDraw(), {state: STATE});
  const side = page.find(n => n.className.split(' ').includes('mapside'))[0];
  assert.ok(side.find(n => n.tag === 'h2' && n.textContent === 'Location breakdown').length);
  assert.match(side.text, /Tap a pin to see where, who, why and how\./);
  const handle = side.find(n => n.className === 'maphandle')[0];
  assert.equal(handle.getAttribute('aria-expanded'), 'false');
  handle.fire('click');
  assert.equal(handle.getAttribute('aria-expanded'), 'true');
  assert.match(side.className, /\bopen\b/);
  handle.fire('click');
  assert.doesNotMatch(side.className, /\bopen\b/);
});

// ---- Arcs (space-web part 2, Task 8): only between the places one story names ----
test('storyArcs: one faint arc for each step between a story\'s places on the map, bright for the picked story', () => {
  const {storyArcs} = mapCode();
  const arcs = storyArcs(DATA, view.topicOf, null);
  assert.deepEqual(arcs, [{from: [40.3, -82.8], to: [25.81, -80.36], cls: 'arc story t-economy', dir: false, label: ''}],
    'Ohio and Doral; one-place stories, Nationwide and the Moon have none');
  assert.equal(storyArcs(DATA, view.topicOf, 1)[0].cls, 'arc story t-economy on');
});

test('mapPage: the story arcs are drawn, follow the topic chips and brighten for the picked story', async () => {
  const {mapPage} = mapCode({api: async () => ({story: null})});
  const draw = fakeDraw();
  const page = mapPage(DATA, view, draw, {state: STATE});
  assert.equal(draw.calls.filter(c => c[0] === 'arcs').at(-1)[1].length, 1);
  byText(page, 'button', 'Government')[0]?.fire('click');
  byText(page, 'button', 'Security')[0].fire('click');
  assert.equal(draw.calls.filter(c => c[0] === 'arcs').at(-1)[1].length, 0, 'no Security story has two places');
  byText(page, 'button', 'Security')[0].fire('click');
  page.find(n => n.tag === 'button' && n.textContent === 'Show on map')[0].fire('click');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.match(draw.calls.filter(c => c[0] === 'arcs').at(-1)[1][0].cls, / on$/);
});

// ---- Birds of a Feather (space-web part 2, Task 9): stories that name the same person or group ----
const FEATHER_DATA = {...DATA, entries: DATA.entries.map(e => (e.id === 1 ? {...e, who: ['Jane Doe', 'Acme']} : e.id === 2 ? {...e, who: ['Jane Doe']}
  : e.id === 6 ? {...e, who: ['Jane Doe', 'Acme']} : e))};

test('mapPage: Birds of a Feather lists the names stories in view share; a picked one links its stories oldest first and glows', () => {
  const {mapPage} = mapCode();
  const draw = fakeDraw();
  const page = mapPage(FEATHER_DATA, view, draw, {state: STATE});
  const mode = byText(page, 'button', 'Birds of a Feather')[0];
  mode.fire('click');
  assert.equal(mode.getAttribute('aria-pressed'), 'true');
  assert.equal(byText(page, 'button', "Bird's-Eye View")[0].getAttribute('aria-pressed'), 'false');
  const panel = page.find(n => n.className === 'panel mapcard feather')[0];
  assert.deepEqual(panel.find(n => n.className === 'bname').map(b => b.text), ['Jane Doe 3', 'Acme 2'], 'most shared first, with how many stories');
  assert.equal(draw.calls.filter(c => c[0] === 'arcs').at(-1)[1].length, 0, 'no arcs until a name is picked');
  panel.find(n => n.className === 'bname')[0].fire('click');
  const arcs = draw.calls.filter(c => c[0] === 'arcs').at(-1)[1];
  assert.equal(arcs.length, 2, 'three stories: two steps');
  assert.ok(arcs.every(a => a.dir && /\bfeather\b/.test(a.cls)));
  assert.deepEqual([arcs[0].from, arcs[0].to], [[37.2, -119.5], [38.8977, -77.0365]], 'from the oldest story (California) to the next (the White House)');
  assert.equal(draw.calls.filter(c => c[0] === 'glow').at(-1)[1].length, 3, 'the city web glows at each story\'s place');
  assert.equal(draw.calls.filter(c => c[0] === 'fit').at(-1)[1].length, 3, 'the map fits the name\'s stories');
  const named = page.find(n => n.className === 'panel mapcard feather')[0];
  assert.match(named.text, /Stories naming Jane Doe/);
  assert.deepEqual(named.find(n => n.className.includes('mapother')).map(b => b.textContent), ['All of California', 'White House story', 'Ohio and Doral']);
  byText(named, 'button', 'All names')[0].fire('click');
  assert.deepEqual(draw.calls.filter(c => c[0] === 'glow').at(-1)[1], [], 'back to every name: no glow');
  byText(page, 'button', "Bird's-Eye View")[0].fire('click');
  assert.equal(draw.calls.filter(c => c[0] === 'arcs').at(-1)[1].length, 1, 'back to the map: the story arcs again');
});

test('mapBreakdown: a WHO name other stories share opens Birds of a Feather for it; the rest stay plain chips', () => {
  const {mapBreakdown} = mapCode();
  let picked = null;
  const card = mapBreakdown(FEATHER_DATA.entries[1], {...FULL, facts: {...FULL.facts, who: ['Jane Doe (senator)', 'Someone Else']}}, FEATHER_DATA,
    {share: () => {}, topic: 'government', now: NOW_MS, pickName: name => { picked = name; }});
  const chips = card.find(n => n.className === 'bchip');
  assert.equal(chips[0].tag, 'button');
  chips[0].fire('click');
  assert.equal(picked, 'Jane Doe');
  assert.equal(chips[1].tag, 'span');
});

// ---- Feathering the Nest (space-web part 2, Task 10): a money chain's trail on the map and its card ----
const NEST_LAYER = {name: 'power', updated: '2026-12-21', items: [
  {name: 'Washington, D.C.', level: 'city', lat: 38.9, lon: -77.04, geo: '', inside: 'US-DC', links: []},
  {name: 'Taylor, Texas', level: 'city', lat: 30.57, lon: -97.43, geo: '', inside: 'US-TX', links: []},
  {name: 'Capitol Hill', level: 'site', lat: 38.89, lon: -77.009, geo: '', inside: 'US-DC', links: []}],
  chains: [{id: 'chain-a', title: 'Chain A', updated: '2026-12-21', summary: 'What the chain is.', unclear: ['What is not known.'], links: [
    {id: 'l0', date: '2016', from: 'Adviser', fromKind: 'government', to: 'Agency', toKind: 'government', label: 'advised', evidence: 'disputed', money: null, places: []},
    {id: 'l1', date: '2017-06-05', from: 'Agency', fromKind: 'government', to: 'Company', toKind: 'companies', label: 'chose', evidence: 'record', money: '1b-plus', places: [0]},
    {id: 'l2', date: '2026-12-10', from: 'Committee', fromKind: 'congress', to: 'Company', toKind: 'companies', label: 'questioned', evidence: 'testimony', money: null, places: [2]},
    {id: 'l3', date: '2026-12-16', from: 'Company', fromKind: 'companies', to: 'Factory', toKind: 'companies', label: 'pledged', evidence: 'disputed', money: '100m-1b', places: [1]}]}],
  scales: {evidence: [{id: 'record', label: 'Public Record / Confirmed'}, {id: 'testimony', label: 'Testimony / Internal Docs'}, {id: 'disputed', label: 'Alleged / Disputed'}],
    money: [{id: 'under-10k', label: 'Under $10K'}, {id: '10k-1m', label: '$10K–$1M'}, {id: '1m-100m', label: '$1M–$100M'}, {id: '100m-1b', label: '$100M–$1B'}, {id: '1b-plus', label: '$1B+'}]}};

test('mapPage: Feathering the Nest turns Power & money on and lists the chains; a picked one draws its trail and card', async () => {
  const asked = [];
  const {mapPage} = mapCode({api: async path => { asked.push(path); return NEST_LAYER; }});
  const draw = fakeDraw();
  const page = mapPage(DATA, view, draw, {state: STATE});
  byText(page, 'button', 'Feathering the Nest')[0].fire('click');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(asked, ['maplayer?name=power']);
  assert.equal(page.find(n => n.tag === 'input' && n.type === 'checkbox' && n.checked).length, 1, 'the Power & money box is ticked');
  const panel = page.find(n => n.className === 'panel mapcard nest')[0];
  const pick = panel.find(n => n.className === 'bchain')[0];
  assert.match(pick.text, /Chain A/);
  pick.fire('click');
  const arcs = draw.calls.filter(c => c[0] === 'arcs').at(-1)[1];
  assert.equal(arcs.length, 2, 'Washington, D.C. → Capitol Hill → Taylor, Texas (a link with no place is skipped)');
  assert.deepEqual([arcs[0].from, arcs[0].to, arcs[1].to], [[38.9, -77.04], [38.89, -77.009], [30.57, -97.43]]);
  assert.ok(arcs.every(a => a.dir && /\bnest\b/.test(a.cls)));
  assert.match(arcs[1].cls, /\bdisputed\b/, 'the step to an alleged or disputed link is dashed');
  assert.deepEqual(draw.calls.filter(c => c[0] === 'fit').at(-1)[1], [[38.9, -77.04], [38.89, -77.009], [30.57, -97.43]], 'the map fits the trail');
  assert.doesNotMatch(arcs[0].cls, /disputed/);
  const card = page.find(n => n.className === 'panel mapcard chaincard')[0];
  assert.match(card.text, /Connection chain/);
  assert.deepEqual(card.find(n => n.className.startsWith('cpill')).map(p => p.text),
    ['Adviser', 'Agency', 'Agency', 'Company', 'Committee', 'Company', 'Company', 'Factory'], 'each link: who —what→ who, oldest first');
  assert.match(card.find(n => n.className.startsWith('cpill'))[0].className, /k-government/);
  assert.match(card.text, /—chose→/);
  assert.match(card.text, /What the chain is\./);
  const evidence = card.find(n => n.className === 'escale')[0];
  assert.match(evidence.text, /Public Record \/ Confirmed 1/);
  assert.match(evidence.text, /Testimony \/ Internal Docs 1/);
  assert.match(evidence.text, /Alleged \/ Disputed 2/);
  assert.deepEqual(card.find(n => n.className === 'mseg on').map(n => n.textContent), ['$1B+'], 'its biggest amount marked');
  assert.match(card.text, /What is not known\./);
  assert.ok(card.find(n => n.tag === 'a' && n.href === '/connections?chain=chain-a').length, 'the way to the chain');
  byText(page, 'button', 'All chains')[0].fire('click');
  assert.ok(page.find(n => n.className === 'panel mapcard nest').length, 'back to the list');
});

// ---- Early Bird (space-web part 2, Task 11): a numbered timeline ----
test('mapPage: Early Bird lists the chains and the stories here newest first; a picked chain is numbered steps, on the map too', async () => {
  const {mapPage} = mapCode({api: async () => NEST_LAYER});
  const draw = fakeDraw();
  const page = mapPage(DATA, view, draw, {state: STATE});
  byText(page, 'button', 'Early Bird')[0].fire('click');
  await new Promise(resolve => setTimeout(resolve, 0));
  const panel = page.find(n => n.className === 'panel mapcard early')[0];
  assert.ok(panel.find(n => n.className === 'bchain').length, 'the chains to pick');
  const stories = panel.find(n => n.className.includes('mapother')).map(b => b.textContent);
  assert.deepEqual(stories, ['Ohio and Doral', 'White House story', 'All of California'], 'the stories in view, newest first');
  assert.deepEqual(panel.find(n => n.className === 'stepn').map(n => n.textContent), ['01', '02', '03']);
  assert.equal(draw.calls.filter(c => c[0] === 'arcs').at(-1)[1].length, 0, 'no arcs between stories that aren\'t linked');
  panel.find(n => n.className === 'bchain')[0].fire('click');
  const steps = page.find(n => n.className === 'panel mapcard early')[0];
  assert.deepEqual(steps.find(n => n.className === 'stepn').map(n => n.textContent), ['01', '02', '03', '04'], 'the chain\'s links, oldest first');
  assert.match(steps.text, /Agency —chose→ Company/);
  assert.match(steps.text, /2016 · Alleged \/ Disputed/, 'a bare year as written');
  assert.match(steps.text, /Jun 5, 2017 · Public Record \/ Confirmed/);
  assert.deepEqual(draw.calls.filter(c => c[0] === 'numbers').at(-1)[1], [{lat: 38.9, lon: -77.04, n: '2'}, {lat: 38.89, lon: -77.009, n: '3'}, {lat: 30.57, lon: -97.43, n: '4'}],
    'each step with a place is numbered there');
  assert.equal(draw.calls.filter(c => c[0] === 'arcs').at(-1)[1].length, 2, 'and its trail');
  byText(page, 'button', "Bird's-Eye View")[0].fire('click');
  assert.deepEqual(draw.calls.filter(c => c[0] === 'numbers').at(-1)[1], [], 'the numbers go with the mode');
});


// ---- Eagle-Eyed (space-web part 2, Task 12; idea 2): fades every link that isn't on the public record ----
test('mapPage: Eagle-Eyed fades what isn\'t on the public record, on the map, in the panel and in the legend', async () => {
  const {mapPage} = mapCode({api: async () => NEST_LAYER});
  const draw = fakeDraw();
  const page = mapPage(DATA, view, draw, {state: STATE});
  const eagle = byText(page, 'button', 'Eagle-Eyed')[0];
  assert.equal(eagle.getAttribute('aria-pressed'), 'false');
  eagle.fire('click');
  assert.equal(eagle.getAttribute('aria-pressed'), 'true');
  assert.match(page.className, /\beagle\b/);
  assert.match(page.find(n => n.className === 'maplegend')[0].text, /Faded: not on the public record/);
  byText(page, 'button', 'Feathering the Nest')[0].fire('click');
  await new Promise(resolve => setTimeout(resolve, 0));
  page.find(n => n.className === 'bchain')[0].fire('click');
  const arcs = draw.calls.filter(c => c[0] === 'arcs').at(-1)[1];
  assert.deepEqual(arcs.map(a => (/\be-(\w+)/.exec(a.cls) || [])[1]), ['testimony', 'disputed'], 'each step says how sure its link is');
  const links = page.find(n => /^chainlink /.test(n.className)).map(n => n.className);
  assert.deepEqual(links, ['chainlink e-disputed', 'chainlink e-record', 'chainlink e-testimony', 'chainlink e-disputed']);
  eagle.fire('click');
  assert.doesNotMatch(page.className, /\beagle\b/);
  assert.doesNotMatch(page.find(n => n.className === 'maplegend')[0].text, /Faded/);
  const shared = mapPage(DATA, view, fakeDraw(), {state: {...STATE, eagle: true}});
  assert.match(shared.className, /\beagle\b/, 'a shared link with Eagle-Eyed on');
  assert.equal(byText(shared, 'button', 'Eagle-Eyed')[0].getAttribute('aria-pressed'), 'true');
});

// ---- The Network graph (space-web part 3, Task 15): the Connections page's names and links as a graph ----
const CONN = {entities: [{id: 'a', name: 'Agency', kind: 'government', publicRole: 'A federal agency.'}, {id: 'c', name: 'Company', kind: 'companies', note: 'A company.'},
  {id: 'd', name: 'Donor', kind: 'donors'}],
  edges: [{id: 'e1', from: 'a', to: 'c', label: 'chose', evidence: 'record', money: '1b-plus', date: '2017-06-05'},
    {id: 'e2', from: 'd', to: 'a', label: 'gave to', evidence: 'disputed', money: '1m-100m', date: '2025-02'}],
  stories: [{id: 'chain-a', title: 'Chain A', edges: ['e1', 'e2']}], scales: NEST_LAYER.scales};

test('mapPage: a Geo map / Network graph switch; the graph from the Connections data; the names list and a picked name\'s drawer', async () => {
  let created = null;
  const graphModule = {createGraph: (box, options) => (created = {box, options, selected: [], destroy() { created.destroyed = true; }, select(id) { created.selected.push(id); }})};
  const {mapPage} = mapCode({api: async path => (path === 'connections' ? CONN : NEST_LAYER)});
  const page = mapPage(FEATHER_DATA, view, fakeDraw(), {state: STATE, loadGraph: async () => graphModule});
  byText(page, 'button', 'Birds of a Feather')[0].fire('click');
  assert.equal(byText(page, 'button', 'Geo map')[0].getAttribute('aria-pressed'), 'true');
  byText(page, 'button', 'Network graph')[0].fire('click');
  await new Promise(resolve => setTimeout(resolve, 0));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(byText(page, 'button', 'Network graph')[0].getAttribute('aria-pressed'), 'true');
  assert.deepEqual(created.options.nodes.map(n => [n.id, n.name, n.kind, n.money]), [['a', 'Agency', 'government', 4], ['c', 'Company', 'companies', 4], ['d', 'Donor', 'donors', 2]],
    'each name sized by the biggest amount among its links');
  assert.deepEqual(created.options.edges.map(e => [e.from, e.to, e.evidence]), [['a', 'c', 'record'], ['d', 'a', 'disputed']]);
  assert.equal(page.find(n => n.className === 'mapbox')[0].hidden, true, 'the graph takes the map\'s place');
  assert.equal(page.find(n => n.className === 'graphbox')[0].hidden, false);
  assert.deepEqual(page.find(n => n.className.split(' ')[0] === 'gname').map(b => b.textContent), ['Agency', 'Company', 'Donor'], 'every name, the most linked first: the keyboard way in');
  created.options.onPick('a');
  assert.deepEqual(created.selected, ['a']);
  const drawer = page.find(n => n.className === 'panel mapcard gdrawer')[0];
  assert.match(drawer.text, /Agency/);
  assert.match(drawer.text, /A federal agency\./);
  assert.match(drawer.text, /Agency —chose→ Company/);
  assert.match(drawer.text, /Donor —gave to→ Agency/);
  assert.ok(drawer.find(n => n.tag === 'a' && n.href === '/connections?chain=chain-a').length, 'its chains');
  byText(page, 'button', 'Company')[0]?.fire('click');
  byText(page, 'button', 'Geo map')[0].fire('click');
  assert.equal(page.find(n => n.className === 'mapbox')[0].hidden, false);
  assert.equal(created.destroyed, true);
});

// A chain picked in Feathering the Nest carries over to Early Bird (and back): the same chain as a timeline.
test('mapPage: a chain picked in Feathering the Nest is Early Bird\'s timeline when the reader switches', async () => {
  const {mapPage} = mapCode({api: async () => NEST_LAYER});
  const draw = fakeDraw();
  const page = mapPage(DATA, view, draw, {state: STATE});
  byText(page, 'button', 'Feathering the Nest')[0].fire('click');
  await new Promise(resolve => setTimeout(resolve, 0));
  page.find(n => n.className === 'bchain')[0].fire('click');
  byText(page, 'button', 'Early Bird')[0].fire('click');
  await new Promise(resolve => setTimeout(resolve, 0));
  const early = page.find(n => n.className === 'panel mapcard early')[0];
  assert.deepEqual(early.find(n => n.className === 'stepn').map(n => n.textContent), ['01', '02', '03', '04'], 'the chain\'s steps, not the list');
  assert.equal(draw.calls.filter(c => c[0] === 'numbers').at(-1)[1].length, 3);
  byText(page, 'button', 'Feathering the Nest')[0].fire('click');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(page.find(n => n.className === 'panel mapcard chaincard').length, 'and back: its card');
  byText(page, 'button', 'Birds of a Feather')[0].fire('click');
  byText(page, 'button', 'Early Bird')[0].fire('click');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(page.find(n => n.className === 'panel mapcard early')[0].find(n => n.className === 'bchain').length, 'another mode in between: a fresh start');
});

// Wise Old Owl (History on the map): the approved moments as owl pins, the story pins hidden.
const HISTORY = {countries: [], moments: [
  {id: 'usa-1776-declaration', date: '1776-07-04', year: 1776, place: 'Philadelphia, Pennsylvania', at: [39.9489, -75.15], title: 'The Declaration of Independence', body: 'Adopted.', sources: [], translated: false},
  {id: 'usa-1787-constitution', date: '1787-09-17', year: 1787, place: 'Philadelphia, Pennsylvania', at: [39.9489, -75.15], title: 'The Constitution is signed', body: 'Signed.', sources: [], translated: false},
  {id: 'usa-1869-railroad', date: '1869-05-10', year: 1869, place: 'Promontory Summit, Utah', at: [41.618, -112.551], title: 'The railroad', body: 'Finished.', sources: [], translated: false}]};
const owlCard = page => page.find(n => n.className === 'panel mapcard owl')[0];
test('mapPage: Wise Old Owl loads the moments, draws them and hides the stories; the panel lists them by year; picking one shows it and fits the map', async () => {
  const asked = [];
  const {mapPage} = mapCode({api: async path => { asked.push(path); return HISTORY; }});
  const draw = fakeDraw();
  const page = mapPage(DATA, view, draw, {state: STATE});
  byText(page, 'button', 'Wise Old Owl')[0].fire('click');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(asked, ['history']);
  assert.match(page.className, /\bowl\b/);
  assert.equal(draw.calls.filter(c => c[0] === 'history').at(-1)[1], 3);
  assert.equal(draw.calls.filter(c => c[0] === 'stories').at(-1)[1], 0, 'the story pins hide');
  assert.deepEqual(owlCard(page).find(n => n.className === 'owlmoment').map(b => b.textContent),
    ['1776 · The Declaration of Independence', '1787 · The Constitution is signed', '1869 · The railroad']);
  owlCard(page).find(n => n.className === 'owlmoment')[2].fire('click');
  assert.ok(owlCard(page).text.includes('Finished.'));
  assert.deepEqual(owlCard(page).find(n => n.className === 'meta').map(n => n.textContent), ['May 10, 1869']);
  assert.equal(owlCard(page).find(n => n.className === 'btag').length, 0, 'the date once, not the year jammed beside it');
  assert.equal(owlCard(page).find(n => n.tag === 'a' && n.href === '/history?moment=usa-1869-railroad').length, 1);
  assert.equal(draw.calls.filter(c => c[0] === 'owlpick').at(-1)[1], 'usa-1869-railroad');
  assert.deepEqual(draw.calls.filter(c => c[0] === 'fit').at(-1)[1], [[41.618, -112.551]]);
  // An owl pin with two moments at one place lists both.
  draw.calls.onPick({kind: 'owl', ids: ['usa-1776-declaration', 'usa-1787-constitution']});
  assert.deepEqual(owlCard(page).find(n => n.className === 'owlmoment').map(b => b.textContent), ['1776 · The Declaration of Independence', '1787 · The Constitution is signed']);
  // Back to Bird's-Eye View: the stories return, the owls go.
  byText(page, 'button', 'Bird\'s-Eye View')[0].fire('click');
  assert.equal(draw.calls.filter(c => c[0] === 'stories').at(-1)[1], DATA.entries.length);
  assert.equal(draw.calls.filter(c => c[0] === 'history').at(-1)[1], 0);
  assert.doesNotMatch(page.className, /\bowl\b/);
});
test('Wise Old Owl: with more than one place open, the list is grouped by place, in the timeline\'s order', () => {
  const source = /\nfunction mapOwl\(moments[\s\S]*?\n\}\n/.exec(app)[0], node = (tag, text = '', cls = '') => ({tag, text: text ?? '', cls, kids: [], append(...k) { this.kids.push(...k); }});
  const el = node, block = (p, ...k) => { p.append(...k.filter(Boolean)); return p; }, flat = n => [n, ...n.kids.flatMap(flat)];
  const mapOwl = new Function('el', 'block', 'button', 'link', 't', 'storyLang', 'mapDateText', source + 'return mapOwl;')(el, block, (label, fn, cls) => node('button', label, cls), (label, href) => node('a', label), s => s, n => n, d => d);
  const m = (country, year) => ({id: `${country}-${year}-x`, country, year, title: `T${year}`, translated: false}), countries = [{id: 'usa', label: 'USA'}, {id: 'europe', label: 'Europe'}, {id: 'uk', label: 'The UK'}];
  const seen = list => flat(mapOwl(list, '', null, {pick() {}, countries})).filter(n => ['h3', 'button'].includes(n.tag)).map(n => n.text);
  assert.deepEqual(seen([m('uk', 1215), m('usa', 1776), m('uk', 1948)]), ['USA', '1776 · T1776', 'The UK', '1215 · T1215', '1948 · T1948']);
  assert.deepEqual(seen([m('usa', 1776)]), ['1776 · T1776'], 'one place needs no heading');
});
test('mapPage: /map?mode=owl&moment=<id> opens Wise Old Owl on that moment', async () => {
  const {mapPage} = mapCode({api: async () => HISTORY});
  const draw = fakeDraw();
  const page = mapPage(DATA, view, draw, {state: {...STATE, mode: 'owl', moment: 'usa-1869-railroad'}});
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(owlCard(page).text.includes('The railroad') && owlCard(page).text.includes('Finished.'));
  assert.equal(draw.calls.filter(c => c[0] === 'owlpick').at(-1)[1], 'usa-1869-railroad');
});
