// The Hangar (a Ko-fi perk for Swift-10 and up): Flight Plans, Radar and the page for them, run from public/app.js's
// own block on a small stand-in for the page, and the owner's tier preview.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
class Node {
  constructor(tag, text = '', cls = '') { Object.assign(this, {tag, textContent: text ?? '', className: cls || '', kids: [], attrs: {}, on: {}, value: '', dataset: {}}); }
  append(...kids) { for (const k of kids) this.kids.push(typeof k === 'string' ? new Node('#text', k) : k); }
  replaceChildren(...kids) { this.kids = []; this.append(...kids); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  getAttribute(name) { return this.attrs[name] ?? null; }
  addEventListener(type, fn) { (this.on[type] ||= []).push(fn); }
  focus() {}
  querySelector() { return null; }
  get text() { return [this.textContent, ...this.kids.map(k => k.text)].filter(Boolean).join(' '); }
  find(test) { return [...(test(this) ? [this] : []), ...this.kids.flatMap(k => k.find(test))]; }
}
const button = (label, action, cls) => { const b = new Node('button', label, cls); b.addEventListener('click', action); return b; };
const TIERS = [{id: 'lark5', name: 'Lark-5 Starglider', price: 5, bird: 'lark'}, {id: 'swift10', name: 'Swift-10 Comet Jet', price: 10, bird: 'swift'}, {id: 'macaw50', name: 'Macaw-50 Aurora', price: 50, bird: 'macaw'}];
// The desk's own state (area, category …) are outer variables in app.js, so the stand-in keeps them in one object, desk.
function hangar({tier = 'swift10', kept = null, desk = {}, feed = [], home = 'all', full = false, onDesk = true, ...over} = {}) {
  const code = app.match(/\/\/ ---- The Hangar \(#hangar[\s\S]*?\/\/ ---- End of the Hangar\n/);
  assert.ok(code, 'the Hangar block is in app.js');
  const store = new Map(kept === null ? [] : [['lark-hangar', typeof kept === 'string' ? kept : JSON.stringify(kept)]]), calls = [];
  const state = {area: 'all', category: 'All', sortChoice: null, whenChoice: '', searchText: '', factFilter: null, ...desk};
  const use = {el: (tag, text, cls) => new Node(tag, text, cls), block: (p, ...k) => { p.append(...k.filter(Boolean)); return p; }, button,
    link: (label, href, cls) => Object.assign(new Node('a', label, cls), {href}), newPanel: (title, body) => { const p = new Node('section', '', 'panel'); p.append(new Node('h2', title), new Node('p', body)); return p; },
    t: s => s, tf: (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]), notify: s => calls.push(['notify', s]), storyLang: n => n, svgEl: (tag, attrs) => Object.assign(new Node(tag), {attrs: {...attrs}}),
    PASS_COLORS: {lark: 'blue', swift: 'mint'}, birdShapes: (bird, fill, more) => [Object.assign(new Node('path'), {attrs: {d: 'a ' + bird, fill, ...more}})],
    tierOf: id => [...TIERS, {id: 'phoenix', name: 'Phoenix One Mothership', price: Infinity, bird: 'phoenix'}].find(x => x.id === id), HANGAR_PRICE: Number(/const HANGAR_PRICE = (\d+);/.exec(app)?.[1]), support: tier ? {tier} : {tier: null}, identity: {user: {username: 'robin'}}, savedArea: () => home,
    feedInfo: {used: 'newest', sort: 'newest'}, nowSeconds: () => 5000, api: async path => { calls.push(['api', path]); return {stories: feed}; }, DESKS: {all: 'All', us: 'U.S. & World', ca: 'California'}, AREA_NAMES: {us: 'U.S. & World', ca: 'California'},
    SORTS: {recommended: 'Recommended for you', newest: 'Newest first', oldest: 'Oldest first'}, WHEN_NAMES: {'': 'Any time', today: 'Today', week: 'This week'},
    localStorage: {getItem: k => store.get(k) ?? null, setItem: (k, v) => { if (full) throw new Error('full'); store.set(k, v); }}, isNew: s => s.at > 100, feed, location: {hash: ''},
    drawFeed: () => calls.push(['draw', {...state}]), refreshFeed: async () => calls.push(['refresh']), drawResults: () => calls.push(['results']), moveTo: () => {}, addressOf: () => '/', setCanonical: () => {}, deskTitle: () => 'x',
    document: {title: ''}, main: {querySelector: s => s === '.results' && onDesk ? {} : null}, ...over};
  // Reads and writes of the desk's variables go to state.
  const body = `with (desk) { return (function () { ${code[0]}; return {inHangar, readHangar, viewNow, sameView, planName, flyPlan, flightRow, radarRow, pinButton, hangarPage}; })(); }`;
  const made = new Function('desk', ...Object.keys(use), body)(state, ...Object.values(use));
  return {...made, calls, state, location: use.location, kept: () => JSON.parse(store.get('lark-hangar') || 'null')};
}
const view = (over = {}) => ({area: 'all', tag: 'All', sort: '', when: '', search: '', fact: null, ...over});

test('the Hangar opens at Swift-10; below it, or signed out, the news desk shows nothing of it', () => {
  assert.deepEqual([null, 'lark5', 'swift10', 'macaw50', 'phoenix'].map(tier => hangar({tier}).inHangar()), [false, false, true, true, true]);
  assert.equal(hangar({support: null}).inHangar(), false);
  const lark = hangar({tier: 'lark5', kept: {plans: [{name: 'Mine', ...view({tag: 'Tech'})}], radar: [{key: 'words', value: 'Nvidia'}]}});
  assert.deepEqual([lark.flightRow(new Node('div')), lark.radarRow(), lark.pinButton(new Node('div'))], [null, null, null], 'a lapsed tier hides them');
  const page = hangar({tier: 'lark5'}).hangarPage();
  assert.ok(page.text.includes('Swift-10') && page.find(n => n.tag === 'a' && n.href === '#support').length === 1);
  assert.equal(page.find(n => n.tag === 'input').length, 0);
  assert.match(hangar({support: null}).hangarPage().text, /couldn\'t check your membership/, 'a check that failed isn\'t "not a member"');
});
test('Flight Plans: saves the view as it is, names it, and opens it again just the same', async () => {
  const h = hangar({desk: {area: 'ca', category: 'CA Fire & Disasters', sortChoice: 'oldest', whenChoice: 'week'}});
  const row = h.flightRow(new Node('div'));
  await row.find(n => n.tag === 'button' && n.textContent === '＋ Save this view')[0].on.click[0]();
  assert.deepEqual(h.kept().plans, [{name: 'CA Fire & Disasters · This week · Oldest first', ...view({area: 'ca', tag: 'CA Fire & Disasters', sort: 'oldest', when: 'week'})}]);
  // From another view, one tap brings all of it back.
  Object.assign(h.state, {area: 'us', category: 'Tech', sortChoice: null, whenChoice: '', searchText: 'robots', factFilter: null});
  const chip = h.flightRow(new Node('div')).find(n => /\bplan\b/.test(n.className))[0];
  assert.equal(chip.getAttribute('aria-pressed'), 'false');
  await chip.on.click[0]();
  assert.deepEqual(h.state, {area: 'ca', category: 'CA Fire & Disasters', sortChoice: 'oldest', whenChoice: 'week', searchText: '', factFilter: null});
  assert.deepEqual(h.calls.slice(-2).map(c => c[0]), ['draw', 'refresh'], 'the desk is redrawn with it, then loads its stories');
  const again = h.flightRow(new Node('div'));
  assert.equal(again.find(n => /\bplan\b/.test(n.className))[0].getAttribute('aria-pressed'), 'true');
  assert.equal(again.find(n => n.textContent === '＋ Save this view').length, 0, 'already saved');
});
test('Flight Plans: named for what they show, nothing to save on the plain desk, and five at most', () => {
  const h = hangar();
  assert.equal(h.flightRow(new Node('div')).find(n => n.textContent === '＋ Save this view').length, 0);
  assert.ok(h.flightRow(new Node('div')).text.includes('Pick a desk, topic, time or order, then save it here.'));
  assert.equal(h.planName(view({fact: {key: 'who', value: 'Nvidia'}})), 'Nvidia');
  assert.equal(h.planName(view({search: 'wildfire smoke', when: 'today'})), '“wildfire smoke” · Today');
  assert.equal(h.planName(view({area: 'us'})), 'U.S. & World');
  assert.ok(h.sameView(view({search: 'nvidia'}), view({search: 'Nvidia'})) && !h.sameView(view({search: 'nvidia'}), view()), 'the search doesn\'t mind capitals, so neither does this');
  assert.equal(h.planName(view({sort: 'oldest'})), 'Oldest first');
  assert.ok(h.planName(view({search: 'x'.repeat(100), when: 'week'})).length <= 60);
  const full = hangar({desk: {category: 'Tech'}, kept: {plans: Array.from({length: 5}, (_, i) => ({name: 'Plan ' + i, ...view({search: 'w' + i})}))}});
  // A sixth: the button stays, and says why it can't rather than going missing.
  full.flightRow(new Node('div')).find(n => n.textContent === '＋ Save this view')[0].on.click[0]();
  assert.match(full.calls.pop()[1], /5 is the most/);
  assert.equal(full.kept().plans.length, 5);
});
test('Flight Plans: a second tap goes back to the reader\'s own desk; the same topic from either desk is the same plan', async () => {
  const kept = {plans: [{name: 'Tech this week', ...view({area: 'us', tag: 'Tech', when: 'week'})}]}, plan = h => h.flightRow(new Node('div')).find(n => /\bplan\b/.test(n.className))[0];
  const h = hangar({kept, home: 'ca', desk: {area: 'all', category: 'Tech', whenChoice: 'week'}});
  assert.equal(plan(h).getAttribute('aria-pressed'), 'true');
  await plan(h).on.click[0]();
  assert.deepEqual(h.state, {area: 'ca', category: 'All', sortChoice: null, whenChoice: '', searchText: '', factFilter: null});
  assert.equal(h.flightRow(new Node('div')).find(n => n.textContent === '＋ Save this view').length, 0, 'their own desk needs no saving');
  // Opened from The Hangar's own page: the news desk opens with it.
  const away = hangar({kept, onDesk: false});
  await away.flyPlan(away.readHangar().plans[0]);
  assert.deepEqual([away.location.hash, away.state.category, away.calls.length], ['feed', 'Tech', 0]);
});
test('the Hangar: a browser that won\'t save says so, and nothing pretends it worked', () => {
  const h = hangar({full: true, desk: {category: 'Tech'}});
  h.flightRow(new Node('div')).find(n => n.textContent === '＋ Save this view')[0].on.click[0]();
  assert.deepEqual(h.calls.map(c => c[0]), ['notify']);
  assert.match(h.calls[0][1], /couldn\'t save/);
});
test('the Hangar: whatever is in the browser\'s storage, only sound plans and pins are used', () => {
  assert.deepEqual(hangar({kept: '{not json'}).readHangar(), {plans: [], radar: [], off: []});
  const messy = hangar({kept: {plans: [{name: '  Mine  ', area: 'constructor', tag: 7, sort: 'toString', when: 'someday', search: 'a'.repeat(300), fact: {key: 'why', value: 'x'}}, {name: ''}, null, 'x'],
    radar: [{key: 'words', value: 'Nvidia'}, {key: 'words', value: 'nvidia'}, {key: 'what', value: 'x'}, {key: 'where', value: ''}, ...Array.from({length: 9}, (_, i) => ({key: 'where', value: 'Place ' + i}))], off: ['radar', 'constructor']}}).readHangar();
  assert.deepEqual(messy.plans, [{name: 'Mine', ...view({search: 'a'.repeat(100)})}]);
  assert.deepEqual(messy.radar.map(r => r.value), ['Nvidia', 'Place 0', 'Place 1', 'Place 2', 'Place 3']);
  assert.deepEqual(messy.off, ['radar']);
});
const story = (at, title, over = {}) => ({at, title, summary: '', category: 'Tech', ...over});
test('Radar: pins the name, the place or the search in view, and unpins it', async () => {
  const press = h => h.pinButton(new Node('div')).on.click[0]();
  // A name is kept as search words: new stories often come without a "who" in their key facts (0 of the newest 200, Dec 22).
  const who = hangar({desk: {factFilter: {key: 'who', value: 'Nvidia'}}});
  assert.equal(who.pinButton(new Node('div')).textContent, 'Pin to Radar');
  press(who);
  assert.deepEqual(who.kept().radar, [{key: 'words', value: 'Nvidia'}]);
  assert.equal(who.pinButton(new Node('div')).textContent, 'Unpin from Radar');
  const place = hangar({desk: {factFilter: {key: 'where', value: 'Ohio'}}});
  press(place);
  assert.deepEqual(place.kept().radar, [{key: 'where', value: 'Ohio'}]);
  const search = hangar({desk: {searchText: ' Wildfire  smoke '}, feedInfo: {used: 'newest', search: 'wildfire smoke'}, kept: {radar: [{key: 'words', value: 'wildfire smoke'}, {key: 'words', value: 'Nvidia'}]}});
  assert.equal(search.pinButton(new Node('div')).textContent, 'Unpin from Radar', 'the same words in other letters');
  press(search);
  assert.deepEqual(search.kept().radar, [{key: 'words', value: 'Nvidia'}]);
  press(search);
  assert.deepEqual(search.kept().radar[1], {key: 'words', value: 'Wildfire smoke'});
  assert.equal(hangar().pinButton(new Node('div')), null, 'nothing to pin on the plain desk');
  const full = hangar({desk: {factFilter: {key: 'who', value: 'New'}}, kept: {radar: Array.from({length: 5}, (_, i) => ({key: 'words', value: 'P' + i}))}});
  press(full);
  assert.match(full.calls.pop()[1], /5 is the most/);
  assert.equal(full.kept().radar.length, 5);
});
test('Radar: counts the new stories each pin would open, by the same rules as the search and the place filter', () => {
  const feed = [story(200, 'Nvidia ships a chip'), story(190, 'A chip', {summary: 'Made by nvidia.'}), story(180, 'A chip', {facts: {who: ['Nvidia (chipmaker)']}}), story(50, 'Nvidia, before the last visit'),
    story(170, 'Rain', {facts: {where: ['Columbus, Ohio']}}), story(160, 'Ohio in the headline only'), story(150, 'Trump signs a bill', {summary: 'Donald J. Trump signed it.'})];
  const h = hangar({feed, kept: {radar: [{key: 'words', value: 'Nvidia'}, {key: 'where', value: 'ohio'}, {key: 'words', value: 'Donald Trump'}, {key: 'words', value: 'who'}]}}), chips = h.radarRow().find(n => n.tag === 'button');
  // As a browser puts a button's name together: its label, or its text exactly as written, so the space has to be there.
  const written = n => n.textContent + n.kids.map(written).join(''), said = c => c.getAttribute('aria-label') ?? written(c);
  assert.deepEqual(chips.map(written), ['Nvidia 3 new', 'ohio 1 new', 'Donald Trump 1 new', 'who']);
  assert.deepEqual(chips.map(said), ['Nvidia 3 new', 'ohio 1 new', 'Donald Trump 1 new', 'Stories that name who'], 'with a count, it is read out as it looks, in every language');
  assert.equal(hangar({feed}).radarRow(), null, 'no row until something is pinned');
});
test('Radar: a place pin counts whole names only, like the filter it opens (facets.js): India isn\'t Indiana', () => {
  const feed = ['Asansol, India', 'Indianapolis, Indiana', 'Dallas-Fort Worth, Texas', 'Bucharest, Romania'].map((where, i) => ({id: i + 1, at: 200, title: 'T', summary: 'S', category: 'World', facts: {where: [where]}}));
  const count = value => { const row = hangar({kept: {plans: [], radar: [{key: 'where', value}]}, feed}).radarRow(); return Number(/(\d+) new/.exec(row.text)?.[1] || 0); };
  assert.deepEqual(['India', 'Fort Worth', 'Oman', 'indianapolis'].map(count), [1, 1, 0, 1]);
});
test('Radar: a tap opens those stories from every desk and any time; a second tap goes back', async () => {
  const h = hangar({home: 'ca', desk: {area: 'ca', category: 'CA Weather', whenChoice: 'today'}, kept: {radar: [{key: 'words', value: 'Nvidia'}, {key: 'where', value: 'Ohio'}]}}), chip = i => h.radarRow().find(n => n.tag === 'button')[i];
  assert.equal(chip(0).getAttribute('aria-pressed'), 'false');
  await chip(0).on.click[0]();
  assert.deepEqual(h.state, {area: 'all', category: 'All', sortChoice: null, whenChoice: '', searchText: 'Nvidia', factFilter: null});
  assert.deepEqual(h.calls.map(c => c[0]), ['draw', 'refresh']);
  assert.equal(chip(0).getAttribute('aria-pressed'), 'true');
  await chip(1).on.click[0]();
  assert.deepEqual([h.state.searchText, h.state.factFilter], ['', {key: 'where', value: 'Ohio'}]);
  await chip(1).on.click[0]();
  assert.deepEqual([h.state.area, h.state.factFilter], ['ca', null]);
});
test('Radar: when the list on screen isn\'t every desk\'s newest stories, it asks for that list, once in a while, and counts there', async () => {
  const feed = [story(200, 'Nvidia ships a chip')], kept = {radar: [{key: 'words', value: 'Nvidia'}]};
  for (const narrowed of [{area: 'ca'}, {search: 'x'}, {when: 'week'}, {who: 'Apple'}, {where: 'Ohio'}, {used: 'recommended'}, {used: 'oldest'}]) {
    const h = hangar({feed, kept, feedInfo: {used: 'newest', sort: 'newest', ...narrowed}}), first = h.radarRow();
    assert.ok(!first.text.includes('new'), 'never a count from part of the list: ' + JSON.stringify(narrowed));
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(h.radarRow().text.includes('1 new'), JSON.stringify(narrowed));
    assert.deepEqual(h.calls, [['api', 'feed?sort=newest']], 'asked once');
  }
  const none = hangar({feed, feedInfo: {used: 'newest', area: 'ca'}});
  none.radarRow();
  assert.deepEqual(none.calls, [], 'nothing pinned: nothing asked');
});
test('the Hangar page: rename, move up, remove, and turn each tool off without losing it', async () => {
  const h = hangar({kept: {plans: [{name: 'One', ...view({tag: 'Tech'})}, {name: 'Two', ...view({tag: 'Law'})}], radar: [{key: 'words', value: 'Nvidia'}]}});
  const page = h.hangarPage(), press = async label => { await page.find(n => n.tag === 'button' && n.getAttribute('aria-label') === label)[0].on.click[0](); };
  const name = page.find(n => n.tag === 'input' && n.value === 'Two')[0];
  name.value = '  Courts ';
  name.on.change[0]();
  assert.equal(h.kept().plans[1].name, 'Courts');
  await press('Move up: Courts');
  assert.deepEqual(h.kept().plans.map(p => p.name), ['Courts', 'One']);
  await press('Remove: One');
  assert.deepEqual(h.kept().plans.map(p => p.name), ['Courts']);
  const [plans] = page.find(n => n.tag === 'input' && n.type === 'checkbox');
  plans.checked = false;
  plans.on.change[0]();
  assert.deepEqual([h.kept().off, h.kept().plans.length], [['plans'], 1]);
  assert.equal(h.flightRow(new Node('div')), null);
  assert.notEqual(h.radarRow(), null);
  await press('Remove: Nvidia');
  assert.deepEqual(h.kept().radar, []);
});
test('the Hangar page: the reader\'s own bird is parked in the doorway, a Swift for anyone looking in', () => {
  const parked = page => page.find(n => /\bparked\b/.test(n.attrs.class || '')).map(n => [n.attrs.d, n.attrs.fill]);
  const macaw = hangar({tier: 'macaw50'}).hangarPage(), guest = hangar({tier: null}).hangarPage();
  assert.deepEqual([parked(macaw), parked(hangar().hangarPage()), parked(guest)], [[['a macaw', 'currentColor']], [['a swift', 'mint']], [['a swift', 'mint']]], 'the macaw is drawn in the text color, which style.css makes dance');
  assert.ok(macaw.text.includes('Macaw-50 Aurora: fueled, preened and cleared for takeoff.') && !guest.text.includes('cleared for takeoff'));
  for (const page of [macaw, guest]) assert.deepEqual(page.find(n => n.tag === 'svg').map(n => n.attrs['aria-hidden']), ['true'], 'only decoration: never read out');
  assert.ok(macaw.text.includes('No plans yet. The runway is clear.') && macaw.text.includes('Nothing pinned yet. All quiet on the radar.'));
});
test('the Hangar in the app: on the news desk, in the More menu, in Account and at its own address', () => {
  assert.match(app, /results\.replaceChildren\(\.\.\.\[flightRow\(results\),radarRow\(\),crewStrip\(\),logStrip\(\),trendingStrip\(\),/, 'right under the search box, whatever is below: one tap, no scrolling');
  assert.match(app, /const pin = pinButton\(results\);/);
  assert.match(app, /button\(t\('Show all stories'\),clearFact,'textbtn sm'\),pin\) : pin && block\(el\('p',null,'factfilter'\),pin\);/, 'beside a name in view, or on its own under a search');
  assert.match(app, /tier\.price >= HANGAR_PRICE && block\(el\('div',null,'actions'\),hangarLink,tier\.price >= LOG_PRICE && logLink,tier\.price >= CREW_PRICE && crewLink\)/, 'each from its own tier up');
  assert.match(app, /inHangar\(\) && item\(t\('The Hangar'\),'#hangar'\)/);
  assert.match(app, /\} else if \(route === 'hangar'\) \{\n\s+document\.title = t\('The Hangar'\) \+ ' \| LarkPoint';\n\s+main\.replaceChildren\(hangarPage\(\)\);/);
});
test('the owner\'s preview: any monthly tier, for an unlocked admin only, in this tab only', () => {
  const run = (admin, kept, real = null) => { const code = /\nconst PREVIEW_KEY = [\s\S]*?\nfunction previewed\(status\) \{[\s\S]*?\n\}\n/.exec(app)?.[0]; assert.ok(code, 'previewed()');
    return new Function('identity', 'sessionStorage', 'SUPPORT_TIERS', code + 'return previewed;')({admin}, {getItem: () => kept}, TIERS.map(x => ({...x, bird: x.id === 'macaw50' ? 'macaw' : 'swift'})))(real); };
  const seen = run(true, 'macaw50');
  assert.deepEqual([seen.tier, seen.bird, seen.preview, seen.linked, seen.cardHidden, seen.feathers], ['macaw50', 'macaw', true, true, true, 2]);
  assert.equal(run(false, 'macaw50', {tier: null}).tier, null, 'never without admin access');
  assert.deepEqual([run(true, 'reader').tier, run(true, 'reader').cardHidden, run(false, 'reader', {tier: 'lark5'}).tier], [null, false, 'lark5'], 'or a reader without one');
  assert.deepEqual([run(true, null, {tier: 'lark5'}), run(true, 'duck', null), run(true, 'constructor', null)], [{tier: 'lark5'}, null, null]);
  assert.match(app, /async function loadSupport\(\) \{\n\s+support = previewed\(identity\.user \? await api\('kofi-link'\)\.catch\(\(\) => null\) : null\);\n\s+keepSkin\(\);\n\}/);
  assert.equal(app.match(/await loadSupport\(\);/g)?.length, 2, 'signing in and changing the preview load it the same way');
});
test('the news desk: after a topic is picked, focus stays on that topic, not on a pressed desk or plan above it', () => {
  assert.match(app, /const chips = el\('div',null,'chips topics'\);/);
  assert.match(app, /tagChosen\(name,results\);\n\s+results\.querySelector\('\.topics \.chip\[aria-pressed="true"\]'\)\?\.focus\(\);/);
});
