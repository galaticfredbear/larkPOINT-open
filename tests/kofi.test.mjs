// Reader support through Ko-fi: the Wanna support? page shows every visitor a "Support LarkPoint" button that opens
// LarkPoint's Ko-fi page in a new tab. The Stripe donations it replaces are gone: no checkout, no webhook, no
// thank-yous.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {KOFI_URL, KOFI_PRIVACY, PRIVACY_SECTIONS} from '../public/pages.js';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const app = read('public/app.js'), worker = read('worker.js'), html = read('public/index.html');

test('ko-fi: the button goes to exactly LarkPoint\'s Ko-fi page', () => {
  assert.equal(KOFI_URL, 'https://ko-fi.com/yourpage');
  assert.equal(KOFI_PRIVACY, 'https://more.ko-fi.com/privacy');
});

test('ko-fi: the Wanna support? page shows the button to everyone and opens Ko-fi in a new tab', () => {
  // The page's own code from public/app.js (and outLink, which it uses), run with stand-ins for the DOM helpers.
  const source = ['outLink', 'supportPage'].map(name => new RegExp(`\\nfunction ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}\\n`).exec(app)[0]).join('');
  const node = (tag, text, cls) => ({tag, text, cls, children: [], append(...c) { this.children.push(...c); return this; }});
  const helpers = {
    el: (tag, text, cls) => node(tag, text, cls),
    block: (parent, ...c) => parent.append(...c.filter(Boolean)),
    link: (label, href, cls) => Object.assign(node('a', label, cls), {href}),
    newPanel: (title, body) => { const panel = node('section', title); if (body) panel.append(node('p', body)); return panel; },
    bullets: items => node('ul', null, null).append(...items.map(i => node('li', i))),
    t: text => text, KOFI_URL};
  const supportPage = new Function(...Object.keys(helpers), source + 'return supportPage;')(...Object.values(helpers));
  assert.equal(supportPage.length, 0, 'no data from the server decides who sees it');
  const all = [];
  const walk = n => { if (n && typeof n === 'object') { all.push(n); (n.children || []).forEach(walk); } };
  walk(supportPage());
  const buttons = all.filter(n => n.tag === 'a' && n.href === KOFI_URL);
  assert.equal(buttons.length, 1, 'one Ko-fi button');
  assert.equal(buttons[0].text, 'Support LarkPoint');
  assert.equal(buttons[0].target, '_blank');
  assert.equal(buttons[0].rel, 'noopener noreferrer');
  assert.match(buttons[0].cls, /\bbtn\b/);
  const words = all.map(n => typeof n.text === 'string' ? n.text : '').join(' ');
  assert.match(words, /completely optional/);
  assert.match(words, /18 or older/);
  assert.match(words, /never sees your card or payment details/);
  assert.doesNotMatch(words, /Stripe|checkout|Tier \d|thank-you/i);
});

test('ko-fi: every visitor gets the page and its footer link, with nothing asked of the server', () => {
  assert.match(app, /\} else if \(route === 'support'\) \{\n\s+document\.title = t\('Wanna support\?'\) \+ ' \| LarkPoint';\n\s+main\.replaceChildren\(supportPage\(\)\);/);
  assert.doesNotMatch(app, /api\('support'/);
  assert.doesNotMatch(app, /footer a\[href="#support"\]/, 'the app never hides the link');
  assert.doesNotMatch(worker, /a\[href="#support"\]/, 'the server never removes the link');
  assert.match(html, /<a class="textbtn sm" href="#support">Wanna support\?<\/a>/);
  assert.match(app, /^import \{[^}]*\bKOFI_URL\b[^}]*\} from '\.\/pages\.js';/m);
});

test('ko-fi: the Stripe donations and their thank-yous are gone', () => {
  assert.ok(!existsSync(new URL('../support.js', import.meta.url)), 'support.js is deleted');
  for (const file of ['worker.js', 'public/app.js', 'public/pages.js', 'readers.js', 'auth.js', 'logs.js']) {
    const text = read(file);
    assert.doesNotMatch(text, /\bstripe(?![ds])/i, `${file}: no Stripe`);
    // The old tables by their SQL use (Ko-fi's supporters.js since Dec 22 shares a word, not a table).
    assert.doesNotMatch(text, /(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+(?:supporters|support_checkouts|stripe_events)\b|FROM suggestions|UPDATE suggestions/, `${file}: no donation tables`);
  }
  assert.doesNotMatch(worker, /'\/api\/support/, 'no donation API or webhook');
  assert.doesNotMatch(app, /\['suggestions','Suggestions'\]/, 'no Suggestions area in Review');
  assert.doesNotMatch(app, /★ Supporter|monthly supporter/);
});

test('ko-fi: the privacy page says Ko-fi handles any payment, and nothing about Stripe', () => {
  const text = JSON.stringify(PRIVACY_SECTIONS);
  assert.doesNotMatch(text, /stripe|"slot"|donation record/i);
  const section = PRIVACY_SECTIONS.find(s => /Ko-fi/.test(s.title));
  assert.ok(section, 'a Ko-fi section');
  assert.ok(section.items.some(i => i.parts?.some(p => p.href === KOFI_PRIVACY)), 'links Ko-fi\'s privacy policy');
  assert.match(JSON.stringify(section), /never sees your card or payment details/);
  assert.equal(PRIVACY_SECTIONS.at(-1).title, 'Security and technical data', 'it goes before the last section');
});

test('ko-fi: migration 0570 drops the old donation tables, and the migrations still run from scratch', () => {
  const sql = read('migrations/0570_drop_donation_tables.sql');
  for (const table of ['supporters', 'support_checkouts', 'stripe_events', 'suggestions'])
    assert.match(sql, new RegExp(`^DROP TABLE IF EXISTS ${table};$`, 'm'), table);
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const left = db.prepare("SELECT name FROM sqlite_master WHERE tbl_name IN ('supporters','support_checkouts','stripe_events','suggestions')").all();
  assert.deepEqual(left, [], 'no tables or indexes left');
  // The account table they pointed at is untouched.
  assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").get());
  // Nothing else in the repository reads or writes them (old migrations and this test aside).
  const code = ['worker.js', 'auth.js', 'readers.js', 'logs.js', 'blueskyauto.js', 'kofiposts.js', 'public/app.js', 'public/pages.js'];
  for (const file of code) assert.doesNotMatch(read(file), /(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+(?:supporters|support_checkouts|stripe_events)\b|(?:FROM|INTO|UPDATE|JOIN) suggestions\b/, file);
});
