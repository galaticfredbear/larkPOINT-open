// Ko-fi supporters in the app (the Supporters block in public/app.js): the tier birds, the rainbow macaw, the account's
// Ko-fi section, the Ko-fi card and the support page, drawn on a small stand-in for the page's DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {TIERS} from '../supporters.js';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
class FakeNode {
  constructor(tag, text = '', cls = '') { Object.assign(this, {tag, textContent: text, className: cls, kids: [], attrs: {}, on: {}, hidden: false, value: ''}); }
  append(...kids) { for (const k of kids) this.kids.push(typeof k === 'string' ? new FakeNode('#text', k) : k); }
  replaceChildren(...kids) { this.kids = []; this.append(...kids); }
  remove() { this.removed = true; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  getAttribute(name) { return this.attrs[name] ?? null; }
  addEventListener(type, fn) { (this.on[type] ||= []).push(fn); }
  get text() { return [this.textContent, ...this.kids.map(k => k.text)].filter(Boolean).join(' '); }
  find(test) { return [...(test(this) ? [this] : []), ...this.kids.flatMap(k => k.find(test))]; }
}
const helpers = {
  el: (tag, text, cls) => new FakeNode(tag, text ?? '', cls || ''),
  block: (parent, ...kids) => { parent.append(...kids.filter(Boolean)); return parent; },
  link: (label, href, cls) => Object.assign(new FakeNode('a', label, cls || ''), {href}),
  outLink: (label, href, cls) => Object.assign(new FakeNode('a', label, cls || ''), {href, target: '_blank'}),
  button: (label, action, cls) => { const b = new FakeNode('button', label, cls || ''); b.addEventListener('click', action); return b; },
  svgEl: (tag, attrs) => Object.assign(new FakeNode(tag), {attrs: {...attrs}}),
  newPanel: (title, body) => { const p = new FakeNode('section', '', 'panel'); p.append(new FakeNode('h2', title), new FakeNode('p', body || '')); return p; },
  dialog: {open: false, close() {}},
  notify: () => {}, KOFI_URL: 'https://ko-fi.com/example', window: {}, identity: {user: {username: 'robin'}}, support: null,
  localStorage: {getItem: () => null, setItem() {}, removeItem() {}},
};
const lang = {t: text => text, tf: (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]), locale: () => 'en-US'};
export function supportCode(overrides = {}) {
  const code = app.match(/\/\/ ---- Supporters \(Ko-fi tiers[\s\S]*?\/\/ ---- End of supporters\n/);
  assert.ok(code, 'the Supporters block is in app.js');
  const use = {...helpers, ...lang, ...overrides};
  return new Function(...Object.keys(use), `${code[0]}; return {SUPPORT_TIERS, birdBadge, supporterSection, birdDance, kofiCard, supportTiers, supportersReview, SKINS, savedSkin, setSkin, keepSkin, boardingPass, previewed, OUTFITS, outfitNow, birdShapes};`)(...Object.values(use));
}

test('the app\'s tiers are the server\'s (supporters.js TIERS): names, prices and birds', () => {
  const {SUPPORT_TIERS} = supportCode();
  assert.deepEqual(SUPPORT_TIERS.map(t => [t.id, t.name, t.price, t.bird]), TIERS.map(t => [t.id, t.name, t.price, t.bird]));
});

test('birdBadge: each tier\'s own bird, named for screen readers; the macaw dances; an unknown bird is nothing', () => {
  const {birdBadge} = supportCode();
  for (const t of TIERS) {
    const b = birdBadge(t.bird);
    assert.match(b.className, new RegExp(`\\bbirdbadge\\b.*\\bbird-${t.bird}\\b`));
    assert.equal(b.getAttribute('role'), 'img');
    assert.equal(b.getAttribute('aria-label'), `${t.name} supporter`);
    const [drawing, ...more] = b.find(n => n.tag === 'path');
    assert.equal(more.length > 0, t.bird === 'macaw', 'one drawing, plus the macaw\'s outfit');
    // A filled shape that reads as a bird at the size of a letter (it was a thin outline).
    assert.equal(drawing.attrs['fill-rule'], 'evenodd');
    assert.match(drawing.attrs.d, /^M[-\d. ,MLQCAHVcalqhvsSZzm]+$/);
  }
  assert.match(birdBadge('macaw').className, /\bdance\b/);
  assert.doesNotMatch(birdBadge('eagle').className, /\bdance\b/);
  assert.equal(birdBadge('penguin'), null);
  assert.equal(birdBadge(null), null);
});

test('supporterSection: a linked member sees their bird, tier and date, and can unlink; others can link the email they used on Ko-fi', async () => {
  const calls = [];
  const {supporterSection} = supportCode({api: async (path, body) => { calls.push([path, body]); return {signedIn: true, linked: !body?.action || body.action === 'link', tier: null, bird: 'duck', bronze: true, until: 0}; }});
  let changed = null;
  const linked = supporterSection({linked: true, tier: 'eagle20', bird: 'eagle', bronze: true, until: Date.UTC(2027, 0, 26) / 1000}, {onChange: s => { changed = s; }});
  assert.ok(linked.text.includes('Eagle-20 Starship') && linked.text.includes('Jan 26, 2027'));
  assert.equal(linked.find(n => /\bbird-eagle\b/.test(n.className)).length, 1);
  await linked.find(n => n.tag === 'button' && n.textContent === 'Unlink Ko-fi')[0].on.click[0]();
  assert.deepEqual(calls.pop(), ['kofi-link', {action: 'unlink'}]);
  assert.ok(changed);
  const duck = supporterSection({linked: true, tier: null, bird: 'duck', bronze: true, until: 0}, {onChange() {}});
  assert.ok(duck.text.includes('Bronze Duck'));
  const open = supporterSection({linked: false, tier: null, bird: null, bronze: false, until: 0}, {onChange: s => { changed = s; }});
  const input = open.find(n => n.tag === 'input')[0];
  assert.deepEqual([input.type, input.autocomplete], ['email', 'email']);
  input.value = 'jo@example.com';
  await open.find(n => n.tag === 'button' && n.textContent === 'Link Ko-fi')[0].on.click[0]();
  assert.deepEqual(calls.pop(), ['kofi-link', {action: 'link', email: 'jo@example.com'}]);
  assert.ok(open.text.includes('only a scrambled fingerprint'), 'it says what is kept');
});

test('the rainbow macaw dances by the reactions after a Macaw-50 supporter reacts, then leaves; comments show their authors\' birds', () => {
  const {birdDance} = supportCode({setTimeout: fn => fn()});
  const bar = new FakeNode('div');
  const dancer = birdDance(bar, 'macaw');
  assert.match(dancer.className, /\bbird-macaw\b.*\bdance\b/);
  assert.equal(dancer.removed, true, 'it leaves after its dance');
  // Every place that shows reactions redraws them after one (a card even redraws itself) and puts focus back on the
  // same button, so the macaw dances by the focused, redrawn bar; only when a reaction is added, not removed or hidden.
  assert.match(app, /await react\(story,selected \? null : value\);\n\s+after\(label\);\n(?:\s*\/\/.*\n)*\s+if \(\['macaw','phoenix'\]\.includes\(support\?\.bird\) && !selected && value !== 'hidden'\) birdDance\(document\.activeElement\?\.closest\('\.reactbar'\) \|\| group,support\.bird\);/);
  assert.match(app, /el\('strong',c\.username\),c\.bird && birdBadge\(c\.bird,/);
});

// The Ko-fi card (kofiCard): beside the news on wide screens, after the story list on phones; never for a member, nor
// for 30 days after a linked gift or after "Hide for now" (this browser only).
const store = () => { const m = new Map(); return {getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m}; };
test('kofiCard: Ko-fi\'s link, the birds, a way to link and a way to hide it; never for supporters or after Hide for now', () => {
  const localStorage = store();
  const opened = [];
  const {kofiCard} = supportCode({support: null, localStorage, showAccount: mode => opened.push(mode), identity: {user: null}});
  const card = kofiCard();
  assert.equal(card.tag, 'aside');
  assert.equal(card.find(n => n.tag === 'a' && n.href === 'https://ko-fi.com/example' && n.target === '_blank').length, 1);
  assert.deepEqual(card.find(n => /\bbirdbadge\b/.test(n.className)).map(b => b.className.match(/bird-(\w+)/)[1]), ['lark', 'swift', 'falcon', 'eagle', 'macaw']);
  card.find(n => n.tag === 'button' && n.textContent === 'Already a supporter? Link your account')[0].on.click[0]();
  assert.deepEqual(opened, ['login'], 'a guest signs in first');
  card.find(n => n.tag === 'button' && n.textContent === 'Hide for now')[0].on.click[0]();
  assert.equal(card.removed, true);
  const until = Number(localStorage.m.get('lark-kofi-hide'));
  assert.ok(until > Date.now() + 29 * 86400e3 && until < Date.now() + 31 * 86400e3, 'hidden for 30 days');
  assert.equal(kofiCard(), null, 'and stays hidden');
  assert.equal(supportCode({support: {cardHidden: true}, localStorage: store(), showAccount() {}, identity: {user: {}}}).kofiCard(), null, 'never for a member or a recent gift');
  assert.ok(supportCode({support: {cardHidden: false}, localStorage: store(), showAccount() {}, identity: {user: {}}}).kofiCard(), 'a lapsed member sees it again');
  assert.match(app, /factFilter \? null : deskSwitch\(results\),chips,viewToggle\(results\),grid,kofiCard\(\)\]/, 'on the news desk, after the stories');
  assert.match(app, /if \(!draft && !expired\) article\.append\(\.\.\.\[kofiCard\(\)\]\.filter\(Boolean\)\);/, 'and after a story');
});

// The support page's tiers (supportTiers, under the Wanna support? page): every tier with its bird, price and perks;
// perks not built yet say so; a guest signs in to link, a signed-in reader gets the link form.
import {PRIVACY_SECTIONS} from '../public/pages.js';
test('supportTiers: each tier\'s bird, price and perks, honest about what\'s coming; a way to link for guests and readers', () => {
  const opened = [];
  const guest = supportCode({support: null, identity: {user: null}, showAccount: mode => opened.push(mode), render() {}, localStorage: store()}).supportTiers();
  const rows = guest.find(n => /\btierrow\b/.test(n.className));
  assert.deepEqual(rows.map(r => r.find(n => n.tag === 'h3')[0].textContent),
    ['Bronze Duck', 'Lark-5 Starglider', 'Swift-10 Comet Jet', 'Falcon-15 Orbiter', 'Eagle-20 Starship', 'Macaw-50 Aurora']);
  assert.deepEqual(rows.map(r => r.find(n => n.className === 'tierprice')[0].textContent), ['One-time gift', '$5 a month', '$10 a month', '$15 a month', '$20 a month', '$50 a month']);
  assert.ok(rows.every(r => r.find(n => /\bbirdbadge\b/.test(n.className)).length === 1), 'each with its bird');
  // The same promises as Ko-fi's own tier forms. Everything in them is built (since the Flight Log, Dec 23, 2026).
  assert.doesNotMatch(guest.text, /coming soon/i);
  const now = rows.map(r => r.find(n => /\btierperk\b/.test(n.className))[0].text);
  for (const [i, bird] of [[1, 'Lark'], [2, 'Swift'], [3, 'Falcon'], [4, 'Eagle'], [5, 'rainbow macaw']]) assert.ok(now[i].includes(bird), `${bird}: something it has today`);
  for (const built of ['No ads', 'space skins', 'boarding pass', 'feather']) assert.ok(now[1].includes(built), built);
  for (const built of ['The Hangar', 'Flight Plans', 'Radar']) assert.ok(now[2].includes(built), built);
  for (const built of ['Flight Log', 'always labeled Opinion', 'Black Box', 'Ask the Captain']) assert.ok(now[3].includes(built), built);
  for (const [i, built] of [[4, 'monthly vote'], [4, 'Flight Crew wall'], [5, 'outfit']]) assert.ok(now[i].includes(built), built);
  assert.deepEqual(guest.find(n => n.tag === 'a' && n.href === '#crew').map(n => n.textContent), ['See the Flight Crew wall'], 'open to everyone');
  assert.deepEqual(guest.find(n => n.tag === 'a' && n.href === '#log').map(n => n.textContent), ['See the Flight Log'], 'its titles are for everyone');
  assert.equal(rows[5].find(n => /\bwardrobe\b/.test(n.className))[0].find(n => n.tag === 'svg').length, 6, 'the macaw in each outfit');
  guest.find(n => n.tag === 'button' && n.textContent === 'Sign in to link your Ko-fi')[0].on.click[0]();
  assert.deepEqual(opened, ['login']);
  const reader = supportCode({support: {linked: false}, identity: {user: {username: 'robin'}}, showAccount() {}, render() {}, localStorage: store()}).supportTiers();
  assert.equal(reader.find(n => n.tag === 'button' && n.textContent === 'Link Ko-fi').length, 1, 'a signed-in reader links right here');
  // The Wanna support? page around it says what memberships add, and the privacy page what LarkPoint keeps.
  assert.match(app, /main\.replaceChildren\(supportPage\(\)\);\n\s+main\.append\(supportTiers\(\)\);/);
  assert.ok(app.includes("t('Memberships add small extras, like no ads and a bird badge.')"));
  // A supporters' vote does pick topics, so the page can't say giving never changes what LarkPoint covers.
  assert.ok(app.includes("t('Giving never changes what a story says. A supporters\\' vote can pick a topic to dig into, but every topic still needs the same two independent sources.')"));
  assert.doesNotMatch(app, /Giving never changes what LarkPoint reports/);
  assert.ok(!app.includes("Giving doesn\\'t buy anything"));
  const kofi = JSON.stringify(PRIVACY_SECTIONS.find(x => /Ko-fi/.test(x.title)));
  assert.match(kofi, /scrambled fingerprint of the email/);
  assert.match(kofi, /deleted after 90 days/);
});

// Review > Supporters (admin only, plain English like the rest of Review).
test('supportersReview: whether Ko-fi is set up, members by tier, linked accounts with Unlink, and the latest notices', async () => {
  const calls = [];
  const {supportersReview} = supportCode({api: async (path, body) => { calls.push([path, body]); return {ok: true, changed: 1}; }, render: async () => {}, confirm: () => true, when: t => 'when:' + t});
  const page = new FakeNode('section');
  supportersReview(page, {ready: false, members: {duck: 0, lark5: 1, swift10: 0, falcon15: 0, eagle20: 1, macaw50: 0},
    linked: [{username: 'robin', tier: 'lark5', bird: 'lark', until: 1800000000}, {username: 'wren', tier: null, bird: 'duck', until: 0}],
    recent: [{paid_at: 1799000000, kind: 'membership', tier: 'lark5', amount: 5, currency: 'USD', linked: true}]});
  assert.ok(page.text.includes('KOFI_VERIFICATION_TOKEN') && !page.text.includes('/api/kofi'), 'first the secret: notices are refused without it');
  assert.ok(page.text.includes('Lark-5 Starglider: 1') && page.text.includes('Eagle-20 Starship: 1'));
  const robin = page.find(n => n.attrs?.['data-user'] === 'robin')[0];
  assert.ok(robin.text.includes('Lark-5 Starglider'));
  await robin.find(n => n.tag === 'button' && n.textContent === 'Unlink')[0].on.click[0]();
  assert.deepEqual(calls.pop(), ['review', {action: 'supunlink', username: 'robin'}]);
  assert.ok(page.text.includes('$5 USD') && page.text.includes('membership'));
  const ready = new FakeNode('section');
  supportersReview(ready, {ready: true, members: {}, linked: [], recent: []});
  assert.ok(ready.text.includes('https://larkpointnews.com/api/kofi') && /test/.test(ready.text) && ready.text.includes('Publish tier'), 'then the webhook address, a test, and publishing the tiers');
  assert.ok(ready.text.includes('No supporters linked yet'));
  // Nothing came, and "it came with the wrong token", read differently; and the page can be checked again in place.
  assert.ok(ready.text.includes('Nothing from Ko-fi has reached LarkPoint yet.') && !ready.text.includes('turned away'));
  let drawn = 0;
  const refused = new FakeNode('section');
  supportCode({when: t => 'when:' + t, render: async () => { drawn++; }}).supportersReview(refused, {ready: true, members: {}, linked: [], recent: [], refused: 1799000500});
  assert.match(refused.text, /turned away.*when:1799000500.*KOFI_VERIFICATION_TOKEN/);
  assert.ok(!refused.text.includes('Nothing from Ko-fi has reached'));
  await refused.find(n => n.tag === 'button' && n.textContent === 'Check again')[0].on.click[0]();
  assert.equal(drawn, 1);
  const working = new FakeNode('section');
  supportersReview(working, {ready: true, members: {}, linked: [], recent: [{paid_at: 1799000000, kind: 'donation', tier: 'duck', amount: 3, currency: 'USD', linked: false}]});
  assert.ok(working.text.includes('Ko-fi notices are arriving') && !working.text.includes('Publish tier'), 'nothing left to set up once one has come');
  assert.ok(app.includes("['supporters','Supporters']") && app.includes("else if (area === 'supporters') supportersReview(page,data);"));
});

// The owner's note (Dec 22, 2026): "kofi is linked under paypal stripe is no longer needed".
test('the support and privacy pages say Ko-fi takes payments through PayPal', () => {
  assert.ok(app.includes("t('Ko-fi is a separate website. It handles the payment through PayPal, and LarkPoint never sees your card or payment details.')"));
  assert.match(JSON.stringify(PRIVACY_SECTIONS.find(x => /Ko-fi/.test(x.title))), /Ko-fi takes payments through PayPal/);
  assert.doesNotMatch(JSON.stringify(PRIVACY_SECTIONS), /stripe/i);
});

// ---- Perks, part 1: feathers, Show my bird, space skins and the boarding pass.
const member = {linked: true, tier: 'lark5', bird: 'lark', bronze: true, until: Date.UTC(2027, 0, 26) / 1000, months: 7, feathers: 2, since: Date.UTC(2026, 5, 3, 12) / 1000, showBird: true};
test('birdBadge: feathers sit by the bird, four make a gold plume, and screen readers hear how many', () => {
  const {birdBadge} = supportCode();
  const marks = n => { const b = birdBadge('lark', {feathers: n}); return [b.find(x => /\bplume\b/.test(x.attrs.class || '')).length, b.find(x => x.attrs.class === 'feather').length, b.getAttribute('aria-label')]; };
  assert.deepEqual(marks(0), [0, 0, 'Lark-5 Starglider supporter']);
  assert.deepEqual(marks(1), [0, 1, 'Lark-5 Starglider supporter with 1 feather']);
  assert.deepEqual(marks(3), [0, 3, 'Lark-5 Starglider supporter with 3 feathers']);
  assert.deepEqual(marks(4), [1, 0, 'Lark-5 Starglider supporter with 4 feathers']);
  assert.deepEqual(marks(23), [3, 3, 'Lark-5 Starglider supporter with 23 feathers'], 'never more than 3 plumes and 3 feathers, however long it lasts');
  assert.match(app, /c\.bird && birdBadge\(c\.bird,\{feathers:c\.feathers \|\| 0\}\)/, 'on comments');
});
test('supporterSection: a member gets their months, the bird switch, space skins and a boarding pass; a Bronze Duck only the switch', async () => {
  const calls = [];
  let status = null;
  const {supporterSection} = supportCode({api: async (path, body) => { calls.push([path, body]); return {...member, showBird: body.show}; }});
  const box = supporterSection(member, {onChange: s => { status = s; }});
  assert.ok(box.text.includes('Months of support: 7 · Feathers: 2'));
  const bird = box.find(n => n.tag === 'input' && n.type === 'checkbox')[0];
  assert.equal(bird.checked, true);
  bird.checked = false;
  await bird.on.change[0]();
  assert.deepEqual(calls.pop(), ['kofi-link', {action: 'showbird', show: false}]);
  assert.equal(status.showBird, false);
  assert.equal(supporterSection({...member, showBird: false}, {onChange() {}}).find(n => n.type === 'checkbox')[0].checked, false);
  assert.deepEqual(box.find(n => n.getAttribute('role') === 'group')[0].kids.map(k => k.textContent), ['Original', 'Nebula', 'Aurora', 'Deep Orbit', 'Follow the sky']);
  assert.equal(box.find(n => n.tag === 'svg' && n.attrs.class === 'boardingpass').length, 1);
  const duck = supporterSection({linked: true, tier: null, bird: 'duck', bronze: true, until: 0, months: 0, feathers: 0, since: 0, showBird: true}, {onChange() {}});
  assert.equal(duck.find(n => n.type === 'checkbox').length, 1);
  assert.equal(duck.find(n => n.getAttribute('role') === 'group' || n.attrs.class === 'boardingpass').length, 0, 'no locked extras on show');
});
test('space skins: kept in this browser, and turned off when the membership or the sign-in ends, never by a failed check', () => {
  const kept = new Map(), shown = [];
  const code = over => supportCode({localStorage: {getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k)}, window: {larkSkin: id => shown.push(id)}, ...over});
  const {setSkin, savedSkin, SKINS} = code();
  assert.deepEqual(Object.keys(SKINS), ['none', 'nebula', 'aurora', 'deep', 'sky']);
  setSkin('nebula');
  assert.deepEqual([kept.get('lark-skin'), savedSkin(), shown.pop()], ['nebula', 'nebula', 'nebula']);
  code({identity: {user: {username: 'robin'}}, support: null}).keepSkin();
  assert.equal(savedSkin(), 'nebula', 'the check failed: it stays');
  code({identity: {user: {username: 'robin'}}, support: {tier: 'lark5'}}).keepSkin();
  assert.equal(savedSkin(), 'nebula');
  code({identity: {user: {username: 'robin'}}, support: {tier: null}}).keepSkin();
  assert.deepEqual([savedSkin(), kept.has('lark-skin'), shown.pop()], ['none', false, 'none'], 'the membership ended');
  setSkin('aurora');
  code({identity: {user: null}, support: null}).keepSkin();
  assert.equal(savedSkin(), 'none', 'signed out');
  kept.set('lark-skin', 'constructor');
  assert.equal(savedSkin(), 'none', 'only the listed ones');
  assert.match(app, /support = previewed\(identity\.user \? await api\('kofi-link'\)\.catch\(\(\) => null\) : null\);\n\s+keepSkin\(\);/);
  // Unlinking Ko-fi ends the perk at once, from the account and from the support page.
  assert.equal((app.match(/onChange:status => \{ support = status; keepSkin\(\); /g) || []).length, 2);
  assert.match(JSON.stringify(PRIVACY_SECTIONS), /a supporter's space skin, picked in Account: saved in this browser's storage/);
  assert.match(JSON.stringify(PRIVACY_SECTIONS), /Flight Plans and Radar, only if a supporter saves some in The Hangar: .*kept in this browser's storage \(not a cookie\)/);
});
test('space skins: theme.js puts one on before the page draws; Follow the sky changes with the clock', () => {
  const theme = readFileSync(new URL('../public/theme.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  const at = (saved, hour) => { const root = {dataset: {}}, window = {};
    new Function('localStorage', 'document', 'window', 'Date', theme)({getItem: k => k === 'lark-skin' ? saved : null}, {documentElement: root, querySelectorAll: () => []}, window, class { getHours() { return hour; } });
    return root.dataset.skin ?? ''; };
  assert.deepEqual([at(null, 12), at('nebula', 12), at('aurora', 3), at('deep', 12), at('<b>', 12), at('none', 12)], ['', 'nebula', 'aurora', 'deep', '', '']);
  assert.deepEqual([3, 7, 13, 19, 22].map(h => at('sky', h)), ['deep', 'aurora', '', 'nebula', 'deep']);
  // Each skin sets the same colors for dark, for light by choice and for light by device, so none of one leaks into another.
  const names = block => [...block.matchAll(/(--[a-z-]+):/g)].map(m => m[1]).sort();
  for (const skin of ['nebula', 'aurora', 'deep']) {
    const dark = new RegExp(`\\n:root\\[data-skin=${skin}\\]\\{([^}]*)\\}`).exec(css), light = new RegExp(`:root\\[data-skin=${skin}\\]\\[data-theme=light\\]\\{([^}]*)\\}`).exec(css), device = new RegExp(`:root\\[data-skin=${skin}\\]:not\\(\\[data-theme=dark\\]\\)\\{([^}]*)\\}`).exec(css);
    assert.ok(dark && light && device, skin);
    assert.equal(light[1], device[1], `${skin}: light is light, however it was chosen`);
    assert.deepEqual(names(light[1]), names(dark[1]), `${skin}: the same colors set in both`);
  }
});
// ---- The macaw's wardrobe: Macaw-50's outfits, which follow the calendar.
test('the macaw\'s outfit: a season\'s own, a witch\'s hat for Halloween and a party hat for New Year, by the reader\'s calendar', () => {
  const {OUTFITS, outfitNow} = supportCode(), on = (month, day) => outfitNow(new Date(2027, month - 1, day, 12));
  for (const [outfit, ...days] of [['scarf', [12, 1], [12, 30], [1, 2], [2, 28]], ['flower', [3, 1], [5, 31]], ['shades', [6, 1], [8, 31]], ['goggles', [9, 1], [10, 24], [11, 1], [11, 30]], ['witch', [10, 25], [10, 31]], ['party', [12, 31], [1, 1]]])
    for (const [m, d] of days) assert.equal(on(m, d), outfit, `${m}/${d}`);
  for (let i = 0; i < 366; i++) assert.ok(OUTFITS[outfitNow(new Date(2028, 0, 1 + i))], `day ${i} has something to wear`);
  for (const [name, parts] of Object.entries(OUTFITS)) for (const [d, color] of parts) {
    assert.match(d, /^M[-\d. MLQaZ]+Z$/, name);
    assert.match(color, /^#[0-9a-f]{3,6}$/, name);
    assert.ok(!/\d\.\d{3}/.test(d), `${name}: no long decimals`);
  }
});
test('the macaw wears it everywhere it shows, in its own colors; no other tier\'s bird does', () => {
  const {birdBadge, boardingPass, birdShapes, OUTFITS, outfitNow} = supportCode(), today = OUTFITS[outfitNow()].map(([d, fill]) => [d, fill]), worn = node => node.find(n => n.tag === 'path').map(n => [n.attrs.d, n.attrs.fill]).filter(([d]) => today.some(([x]) => x === d));
  assert.deepEqual(worn(birdBadge('macaw')), today);
  assert.deepEqual(worn(boardingPass({...member, tier: 'macaw50', bird: 'macaw'}, 'robin')), today);
  for (const bird of ['duck', 'lark', 'swift', 'falcon', 'eagle']) assert.deepEqual(worn(birdBadge(bird)), [], bird);
  // In The Hangar's picture the outfit dances along, with the same class as the bird.
  assert.deepEqual([...new Set(birdShapes('macaw', 'currentColor', {class: 'parked dance'}).map(n => n.attrs.class))], ['parked dance']);
});

test('the owner\'s phoenix wears the same outfits, fitted to its own head, in colors that show on a purple bird', () => {
  const {birdBadge, boardingPass, birdShapes, OUTFITS, outfitNow} = supportCode(), outfit = nodes => nodes.filter(n => !/^ph-/.test(n.attrs.class || ''));
  for (const [name, parts] of Object.entries(OUTFITS)) {
    const worn = outfit(birdShapes('phoenix', undefined, undefined, name)), fits = new Set(worn.map(n => n.attrs.transform));
    assert.deepEqual(worn.map(n => n.attrs.d), parts.map(([d]) => d), name);
    assert.equal(fits.size, 1, `${name}: moved in one piece`);
    const [, x, y, size] = /^translate\((-?[\d.]+) (-?[\d.]+)\) scale\(([\d.]+)\)$/.exec([...fits][0]).map(Number);
    for (const [d] of parts) for (const [, px, py] of d.matchAll(/M(-?[\d.]+) (-?[\d.]+)/g))
      assert.ok(x + size * px > 8 && x + size * px < 22 && y + size * py > 1 && y + size * py < 14, `${name}: by its head or neck, inside the picture`);
    for (const n of worn) assert.ok(!['#8a5cf0', '#b48cff'].includes(n.attrs.fill), `${name}: no purple on purple`);
  }
  const today = OUTFITS[outfitNow()].length;
  assert.equal(outfit(birdBadge('phoenix').find(n => n.tag === 'path')).length, today, 'by the owner\'s name');
  assert.equal(boardingPass({...member, tier: 'phoenix', bird: 'phoenix'}, 'robin').find(n => n.tag === 'path' && n.attrs.transform).length, today, 'on the boarding pass');
});

test('boardingPass: the bird, the username, the craft, the first month, months and feathers, in words for screen readers too', () => {
  const {boardingPass} = supportCode();
  const pass = boardingPass(member, 'robin');
  assert.equal(pass.getAttribute('role'), 'img');
  assert.equal(pass.getAttribute('aria-label'), 'Boarding pass for robin: Lark-5 Starglider, flying since June 2026. Months: 7. Feathers: 2.');
  for (const words of ['Boarding pass', 'robin', 'Lark-5 Starglider', 'June 2026', '7', '2']) assert.ok(pass.text.includes(words), words);
  assert.doesNotMatch(pass.text, /@|\$/, 'no email and no money on it');
  assert.ok(boardingPass({...member, tier: 'macaw50', bird: 'macaw'}, 'a_very_long_username_here').text.includes('a_very_long_username_here'));
});

// The Hangar's way in from the account, and the owner's preview of a tier.
test('supporterSection: Swift-10 and up can open The Hangar from their account; Lark-5 isn\'t told about it there', () => {
  let closed = 0;
  const {supporterSection} = supportCode({dialog: {close: () => { closed++; }}}), opens = tier => supporterSection({linked: true, tier, bird: 'swift', bronze: true, until: 1800000000, months: 1, feathers: 0}, {onChange() {}}).find(n => n.tag === 'a' && n.href === '#hangar');
  assert.deepEqual(['lark5', 'swift10', 'macaw50'].map(t => opens(t).length), [0, 1, 1]);
  opens('swift10')[0].on.click[0]();
  assert.equal(closed, 1, 'the account window makes way for it');
});
test('the owner\'s preview: picked in Review, kept in this tab, changes nothing real, and easy to stop', async () => {
  const kept = new Map(), calls = [], said = [];
  const sessionStorage = {getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k)};
  const use = {sessionStorage, identity: {admin: true, user: {username: 'robin'}}, render: async () => calls.push('render'), notify: s => said.push(s), when: String,
    api: async (path, body) => { calls.push(body ? [path, body] : path); return {tier: null, bird: null, linked: false}; }};
  const code = supportCode(use), page = new FakeNode('section');
  code.supportersReview(page, {ready: true, members: {}, linked: [], recent: []});
  const pick = page.find(n => n.tag === 'select')[0];
  assert.deepEqual(pick.kids.map(o => o.textContent), ['Off', 'A reader without a tier', 'Lark-5 Starglider', 'Swift-10 Comet Jet', 'Falcon-15 Orbiter', 'Eagle-20 Starship', 'Macaw-50 Aurora']);
  pick.value = 'swift10';
  const save = page.find(n => n.tag === 'button' && n.textContent === 'Save the preview')[0];
  await save.on.click[0]();
  assert.deepEqual([...kept], [['lark-preview-tier', 'swift10']]);
  assert.deepEqual(calls, ['kofi-link', 'render'], 'only reads; nothing is sent');
  assert.match(said.pop(), /as a Swift-10 Comet Jet supporter, in this tab/);
  // Its boarding pass has a real first month: 7 months of support, this one included.
  const first = new Date(); first.setUTCDate(15); first.setUTCMonth(first.getUTCMonth() - 6);
  assert.ok(code.boardingPass(code.previewed(null), 'robin').text.includes(new Intl.DateTimeFormat('en-US', {month: 'long', year: 'numeric', timeZone: 'America/Los_Angeles'}).format(first)));
  const section = code.supporterSection(code.previewed(null), {onChange() {}});
  assert.match(section.text, /Preview of Swift-10 Comet Jet: only you see it, in this tab\./);
  assert.equal(section.find(n => n.tag === 'button' && n.textContent === 'Unlink Ko-fi').length, 0, 'it would unlink the real one');
  assert.equal(section.find(n => n.tag === 'input' && n.type === 'checkbox')[0].disabled, true, 'so would the bird switch change the real one');
  await section.find(n => n.tag === 'button' && n.textContent === 'Stop the preview')[0].on.click[0]();
  assert.equal(kept.size, 0);
  // It ends with admin access, and a skin picked in it goes too (keepSkin, in setPreview).
  assert.match(app, /identity\.admin = false;\n\s+if \(support\?\.preview\) await setPreview\(''\);/);
});

// The owner's own account (supporters.js ownerSupport): a phoenix with a rainbow tail.
const owner = {signedIn: true, tier: 'phoenix', bird: 'phoenix', bronze: false, until: 0, cardHidden: true, months: 2, since: Date.UTC(2026, 10, 23) / 1000, feathers: 0, linked: false, showBird: true, owner: true};
test('the owner\'s phoenix: a purple body and five rainbow plumes, named as the admin\'s, with the word on it; never for sale', () => {
  const {birdBadge, birdDance, SUPPORT_TIERS, supportTiers, kofiCard} = supportCode({setTimeout: fn => fn(), support: null, showAccount() {}});
  const badge = birdBadge('phoenix'), parts = badge.find(n => n.tag === 'path' && /^ph-/.test(n.attrs.class || ''));
  assert.deepEqual([badge.getAttribute('role'), badge.getAttribute('aria-label'), badge.title], ['img', 'LarkPoint\'s admin', 'LarkPoint\'s admin']);
  assert.match(badge.className, /\bbirdbadge\b.*\bbird-phoenix\b/);
  assert.doesNotMatch(badge.className, /\bdance\b/, 'it shimmers for a moment, then rests');
  assert.equal(new Set(parts.map(p => p.attrs.fill)).size, 6, 'each part has its own color');
  for (const p of parts) assert.match(p.attrs.d, /^M[-\d. MLQZ]+$/);
  assert.equal(badge.text, 'Admin', 'phones show nothing on hover, so it says so');
  assert.equal(birdBadge('phoenix', {big: true}).text, '', 'beside words that already say it');
  const dancer = birdDance(new FakeNode('div'), 'phoenix');
  assert.match(dancer.className, /\bbird-phoenix\b.*\bdance\b/);
  assert.equal(dancer.removed, true);
  assert.ok(!SUPPORT_TIERS.some(t => t.bird === 'phoenix'));
  for (const shown of [supportTiers(), kofiCard()]) assert.equal(shown.find(n => /phoenix/.test(n.className)).length, 0);
});
test('the owner\'s account: their phoenix and every perk, with nothing about Ko-fi, a date or unlinking', async () => {
  const calls = [];
  let status = null;
  const {supporterSection, boardingPass} = supportCode({api: async (path, body) => { calls.push([path, body]); return {...owner, showBird: body.show}; }});
  const box = supporterSection(owner, {onChange: s => { status = s; }});
  assert.match(box.text, /Phoenix One Mothership: every perk is on/);
  assert.doesNotMatch(box.text, /Ko-fi supporter|until|Unlink|email|1970/);
  assert.equal(box.find(n => n.tag === 'input' && n.type === 'email').length, 0);
  assert.equal(box.find(n => /\bskins\b/.test(n.className)).length, 1);
  assert.equal(box.find(n => n.tag === 'a' && n.href === '#hangar').length, 1);
  const bird = box.find(n => n.tag === 'input' && n.type === 'checkbox')[0];
  bird.checked = false;
  await bird.on.change[0]();
  assert.deepEqual([calls.pop(), status.showBird], [['kofi-link', {action: 'showbird', show: false}], false]);
  const pass = boardingPass(owner, 'galactic');
  assert.equal(pass.getAttribute('aria-label'), 'Boarding pass for galactic: Phoenix One Mothership, flying since November 2026. Months: 2. Feathers: 0.');
  assert.ok(pass.text.includes('The captain\'s perch') && !pass.text.includes('Window, of course'));
  // The saved picture has no style sheet, so each part carries its color.
  assert.equal(pass.find(n => n.tag === 'path' && /^ph-/.test(n.attrs.class || '') && /^#/.test(n.attrs.fill)).length, 6);
});
test('the owner\'s preview of a reader without a tier: the Ko-fi card and the link form, sending nothing; their skin comes back after', async () => {
  const kept = new Map([['lark-preview-tier', 'reader']]), saved = new Map([['lark-skin', 'aurora']]), shown = [];
  const use = {identity: {admin: true, user: {username: 'robin'}}, window: {larkSkin: id => shown.push(id)}, showAccount() {}, render: async () => {}, api: async () => ({...owner}),
    sessionStorage: {getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k)},
    localStorage: {getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: k => saved.delete(k)}};
  const seen = supportCode(use).previewed(owner);
  assert.deepEqual([seen.tier, seen.bird, seen.cardHidden, seen.linked, seen.preview, seen.owner], [null, null, false, false, true, undefined]);
  const code = supportCode({...use, support: seen});
  assert.ok(code.kofiCard(), 'the Ko-fi card shows');
  code.keepSkin();
  assert.deepEqual([shown.pop(), saved.get('lark-skin')], ['none', 'aurora']);
  const section = code.supporterSection(seen, {onChange() {}});
  assert.match(section.text, /Preview of a reader without a tier: only you see it, in this tab\./);
  assert.equal(section.find(n => n.tag === 'button' && n.textContent === 'Link Ko-fi')[0].disabled, true, 'it would link the real account');
  await section.find(n => n.tag === 'button' && n.textContent === 'Stop the preview')[0].on.click[0]();
  assert.deepEqual([kept.size, shown.pop()], [0, 'aurora']);
});
test('the phoenix in the styles: its own colors in both themes, a shimmer that ends within 5 seconds, still with reduced motion', () => {
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  for (const [part, color] of [['p1', 1], ['p2', 2], ['p3', 3], ['p4', 4], ['p5', 5], ['body', 6]]) assert.match(css, new RegExp(`\\.bird-phoenix \\.ph-${part}\\{color:var\\(--m${color}\\)`), part);
  const runs = [...css.matchAll(/\.bird-phoenix \.ph-p\d\{[^}]*animation:macawhue ([\d.]+)s linear (-?[\d.]+)s ([\d.]+)\}/g)];
  assert.equal(runs.length, 5);
  for (const [, cycle, delay, times] of runs) assert.ok(cycle * times + Number(delay) <= 5, 'WCAG 2.2.2: nothing moves by itself for longer');
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{[^@]*\.bird-phoenix \[class\^=ph-\]\{animation:none\}/);
});
