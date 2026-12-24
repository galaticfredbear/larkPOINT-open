// Quick links: "More" in the top bar opens a drawer with the footer's links and settings, grouped as Reading, About
// LarkPoint and Legal. The footer stays as it is. It's a modal <dialog>, so it works with a keyboard and screen
// readers: focus stays inside, Esc or a tap outside closes it, and focus goes back to More.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PRIVACY_SECTIONS} from '../public/pages.js';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const app = read('public/app.js'), html = read('public/index.html'), css = read('public/style.css');
const footer = html.slice(html.indexOf('<footer>'), html.indexOf('</footer>'));
const footerLinks = [...footer.matchAll(/<a class="textbtn sm" href="([^"]+)">([^<]+)<\/a>/g)].map(m => [m[2].replace(/&amp;/g, '&'), m[1]]);

test('quick links: More sits in the top bar and opens a labelled dialog', () => {
  const nav = html.slice(html.indexOf('<nav aria-label="Main navigation">'), html.indexOf('</nav>'));
  assert.match(nav, /<button id="more" class="quiet" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="more-menu" hidden>More<\/button><button id="account"/);
  assert.match(html, /<dialog id="more-menu" class="menu" aria-labelledby="more-title"><\/dialog>/);
  // Shown once the app runs (without JavaScript the footer has everything), and translated with the other header text.
  assert.match(app, /moreButton\.hidden = false;/);
  assert.match(app, /moreButton\.textContent = t\('More'\);/);
  // The footer's text-size group is named in the reader's language too.
  assert.match(app, /document\.querySelector\('footer \.textsize'\)\?\.setAttribute\('aria-label',t\('Text size'\)\);/);
});

test('quick links: the footer stays exactly as it was, plus the connections page, the map (Dec 21, 2026) and History (Dec 22)', () => {
  assert.deepEqual(footerLinks, [["Today's brief", '/brief'], ['Send feedback', '#feedback'], ['Wanna support?', '#support'], ['RSS feeds', '#rss'], ['Connections', '/connections'],
    ['Map', '/map'], ['History', '/history'],
    ['About', '/about'], ['Corrections', '/corrections'], ['Privacy & cookies', '/privacy'],
    ['Do Not Sell or Share My Personal Information', '/privacy'], ['Terms of use', '/terms']]);
  for (const id of ['theme', 'language-pick', 'text-smaller', 'text-larger', 'back-top']) assert.ok(footer.includes(`id="${id}"`), id);
});

// The menu's own code from public/app.js, run with stand-ins for the page helpers and the footer controls it uses.
function menu({languages = true, admin = false, hangar = false, log = false, crew = false} = {}) {
  const source = /\nfunction quickLinks\(\) \{[\s\S]*?\n\}\n/.exec(app)[0] + /\nfunction languageCopy\(\) \{[\s\S]*?\n\}\n/.exec(app)[0];
  const attrs = () => ({attributes: {}, setAttribute(k, v) { this.attributes[k] = String(v); }, getAttribute(k) { return this.attributes[k] ?? null; }});
  const node = (tag, text, cls) => ({tag, text, cls, children: [], ...attrs(), append(...c) { this.children.push(...c.filter(Boolean)); return this; },
    get textContent() { return this.text; }, set textContent(v) { this.text = v; }});
  const clicks = [];
  const footerButton = (id, label) => Object.assign(node('button', label), {click() { clicks.push(id); }});
  const themeButton = footerButton('theme', 'Theme: Auto'); themeButton.setAttribute('aria-label', 'Theme: Auto, following your device. Select to change.');
  const smallerButton = footerButton('smaller', 'A−'), largerButton = footerButton('larger', 'A+');
  largerButton.setAttribute('aria-disabled', 'true');
  const options = [['en', 'English', true], ['es', 'Español', false]].map(([value, text, selected]) => ({value, textContent: text, lang: value, selected}));
  const doc = {querySelector: sel => sel === '#language' ? {options} : sel === '#language-pick' ? {hidden: !languages} : null};
  const closed = [];
  const helpers = {
    el: (tag, text, cls) => node(tag, text, cls), block: (parent, ...c) => parent.append(...c.filter(Boolean)),
    link: (label, href) => Object.assign(node('a', label), {href}), outLink: (label, href) => Object.assign(node('a', label), {href, target: '_blank'}),
    button: (label, action, cls) => Object.assign(node('button', label, cls), {action}),
    t: text => text, themeButton, smallerButton, largerButton, document: doc,
    moreMenu: {close: () => closed.push(true)}, chooseLanguage: () => {}, location: {reload() {}}, identity: {admin}, inHangar: () => hangar, inFlight: () => log, inCrew: () => crew};
  const quickLinks = new Function(...Object.keys(helpers), source + 'return quickLinks;')(...Object.values(helpers));
  return {body: quickLinks(), clicks, closed};
}
const all = root => { const out = []; const walk = n => { if (n && typeof n === 'object') { out.push(n); (n.children || []).forEach(walk); } }; walk(root); return out; };

test('quick links: Reading, About LarkPoint and Legal, with every footer link in its group', () => {
  const {body} = menu();
  const groups = body.children.filter(c => c.cls === 'menugroup');
  assert.deepEqual(groups.map(g => g.children[0].text), ['Reading', 'About LarkPoint', 'Legal']);
  const linksOf = g => all(g).filter(n => n.tag === 'a').map(a => [a.text, a.href]);
  assert.deepEqual(linksOf(groups[0]), [["Today's brief", '/brief'], ['Map', '/map'], ['History', '/history'], ['RSS feeds', '#rss'], ['Connections', '/connections']]);
  assert.deepEqual(linksOf(groups[1]), [['About', '/about'], ['Corrections', '/corrections'], ['Wanna support?', '#support'], ['Join our Discord', '/discord'], ['Send feedback', '#feedback']]);
  assert.deepEqual(linksOf(groups[2]), [['Privacy & cookies', '/privacy'], ['Do Not Sell or Share My Personal Information', '/privacy'], ['Terms of use', '/terms']]);
  // Nothing in the footer is missing from the menu, and only the Discord server is added. It opens in a tab of its own,
  // like Ko-fi.
  assert.deepEqual(groups.flatMap(linksOf).sort(), [...footerLinks, ['Join our Discord', '/discord']].sort());
  assert.deepEqual(all(body).filter(n => n.target).map(n => [n.text, n.target]), [['Join our Discord', '_blank']]);
  // The dialog's title, and a labelled close button.
  const top = body.children[0];
  assert.equal(top.children[0].text, 'Quick links');
  assert.equal(top.children[0].id, 'more-title');
  assert.equal(top.children[1].getAttribute('aria-label'), 'Close menu');
});

test('quick links: the privacy page says that Discord is a service of its own', () => {
  const said = PRIVACY_SECTIONS.flatMap(s => s.items).find(i => JSON.stringify(i).includes('Join our Discord'));
  assert.match(JSON.stringify(said), /separate service/);
  assert.match(JSON.stringify(said), /https:\/\/discord\.com\/privacy/);
});

test('quick links: the settings are the footer\'s own controls at work, so the two never disagree', async () => {
  const {body, clicks, closed} = menu();
  const reading = body.children.find(c => c.cls === 'menugroup');
  const buttons = all(reading).filter(n => n.tag === 'button');
  const [theme, smaller, larger] = buttons;
  assert.equal(theme.text, 'Theme: Auto');
  assert.equal(theme.getAttribute('aria-label'), 'Theme: Auto, following your device. Select to change.');
  await theme.action(); await smaller.action();
  assert.deepEqual(clicks, ['theme', 'smaller'], 'each one presses the footer\'s own button');
  // The visible A− stays part of its name (WCAG "label in name"), with words for screen readers after it.
  assert.equal(smaller.text, 'A−');
  assert.equal(smaller.getAttribute('aria-label'), null);
  assert.deepEqual(smaller.children.map(c => [c.tag, c.text, c.cls]), [['span', ' Smaller text', 'visually-hidden']]);
  assert.equal(larger.getAttribute('aria-disabled'), 'true', 'at the largest size, like the footer');
  const sizes = all(reading).find(n => n.cls === 'textsize');
  assert.equal(sizes.getAttribute('role'), 'group');
  assert.equal(sizes.getAttribute('aria-label'), 'Text size');
  // The language picker copies the footer's choices, and is left out when there's only one language.
  const select = all(reading).find(n => n.tag === 'select');
  assert.deepEqual(select.children.map(o => [o.value, o.text, o.selected]), [['en', 'English', true], ['es', 'Español', false]]);
  assert.equal(all(menu({languages: false}).body).find(n => n.tag === 'select'), undefined);
  // The close button closes the dialog.
  await body.children[0].children[1].action();
  assert.equal(closed.length, 1);
});

test('quick links: opening, closing and focus', () => {
  // A modal dialog (focus stays inside, Esc closes it), built fresh each time so it shows the current settings.
  assert.match(app, /moreButton\.addEventListener\('click',\(\) => \{\n\s+moreMenu\.replaceChildren\(quickLinks\(\)\);\n\s+moreMenu\.showModal\(\);\n\s+moreButton\.setAttribute\('aria-expanded','true'\);/);
  // A tap outside it (on the backdrop) or on any of its links closes it.
  assert.match(app, /moreMenu\.addEventListener\('click',e => \{ if \(e\.target === moreMenu \|\| e\.target\.closest\('a'\)\) moreMenu\.close\(\); \}\);/);
  // Closed any way at all: More says so, and has the focus again.
  assert.match(app, /moreMenu\.addEventListener\('close',\(\) => \{ moreButton\.setAttribute\('aria-expanded','false'\); moreButton\.focus\(\); \}\);/);
});

test('quick links: a drawer on the right that fits a phone, a tablet and a computer', () => {
  // On a phone a strip of the page stays showing beside it, so there's always somewhere outside it to tap.
  assert.match(css, /dialog\.menu\{margin:0 0 0 auto;width:min\(24rem,calc\(100vw - 3rem\)\);max-width:calc\(100vw - 3rem\);height:100%;max-height:100%;padding:0;/);
  assert.match(css, /\.menubody\{box-sizing:border-box;height:100%;overflow-y:auto;/);
  // Links big enough to tap.
  assert.match(css, /\.menubody li a\{display:block;padding:\.65rem 0;/);
});

test('quick links: the power and money connections page, under Reading, for everyone (open since Dec 21, 2026)', () => {
  const linksOf = body => all(body.children.find(c => c.cls === 'menugroup')).filter(n => n.tag === 'a').map(a => [a.text, a.href]);
  for (const admin of [false, true]) assert.deepEqual(linksOf(menu({admin}).body), [["Today's brief", '/brief'], ['Map', '/map'], ['History', '/history'], ['RSS feeds', '#rss'], ['Connections', '/connections']]);
});
test('quick links: The Hangar, under Reading, only for supporters who have it', () => {
  const links = m => all(m.body).filter(n => n.tag === 'a').map(n => [n.text, n.href]);
  assert.ok(!links(menu()).some(([, href]) => href === '#hangar'));
  assert.deepEqual(links(menu({hangar: true})).find(([, href]) => href === '#hangar'), ['The Hangar', '#hangar']);
});
test('the top bar: the news desk, the Map and History for everyone, in that order (the owner couldn\'t find History, Dec 23, 2026)', () => {
  const nav = /<nav aria-label="Main navigation">([\s\S]*?)<\/nav>/.exec(html)[1], open = [...nav.matchAll(/<a href="([^"]+)"([^>]*)>([^<]+)<\/a>/g)].filter(m => !/hidden/.test(m[2])).map(m => [m[3], m[1]]);
  assert.deepEqual(open, [['News desk', '#feed'], ['Map', '/map'], ['History', '/history']]);
});
test('quick links: the Flight Log, under Reading, only for supporters who can read it', () => {
  const links = m => all(m.body).filter(n => n.tag === 'a').map(n => [n.text, n.href]);
  assert.ok(!links(menu({hangar: true})).some(([, href]) => href === '#log'));
  assert.deepEqual(links(menu({log: true})).find(([, href]) => href === '#log'), ['Flight Log', '#log']);
});
test('quick links: the Flight Crew, under Reading, only for the crew', () => {
  const links = m => all(m.body).filter(n => n.tag === 'a').map(n => [n.text, n.href]);
  assert.ok(!links(menu({hangar: true})).some(([, href]) => href === '#crew'));
  assert.deepEqual(links(menu({hangar: true, crew: true})).filter(([, href]) => /hangar|crew/.test(href)), [['The Hangar', '#hangar'], ['Flight Crew', '#crew']]);
});
