// Google AdSense: Auto ads on the side of the page (side rails, and anchors along the bottom, set in AdSense), only for
// readers who said yes in the consent banner, like the analytics. Never with Global Privacy Control or "Never track my
// account", never for the owner or an unlocked admin, and only on real pages. Those pages get Google's supported
// security policy (support.google.com/adsense/answer/16283098): a fresh nonce on every script. Every other page keeps
// the strict policy and sends no referrer, exactly as before.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ADSENSE_CLIENT, ADSENSE_SCRIPT, ADS_TXT, adsAllowed, adPageCsp, adScriptTag, newNonce} from '../ads.js';
import {PRIVACY_DECK, PRIVACY_SECTIONS} from '../public/pages.js';
import {site, READY, OWNER} from './helpers/worker.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const worker = read('worker.js'), app = read('public/app.js'), html = read('public/index.html');

test('ads: the publisher ID, the loader and ads.txt are the owner\'s', () => {
  assert.equal(ADSENSE_CLIENT, 'ca-pub-0000000000000000');
  assert.equal(ADSENSE_SCRIPT, 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-0000000000000000');
  assert.equal(ADS_TXT, 'google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0\n');
  assert.equal(read('public/ads.txt'), ADS_TXT, 'the file sellers check matches');
  assert.match(html, /<meta name="google-adsense-account" content="ca-pub-0000000000000000">/, 'how AdSense checks the site');
  assert.doesNotMatch(html, /adsbygoogle|googlesyndication/, 'the page itself never loads ads: the server adds them only after a yes');
});

test('ads: only after a yes, and never with GPC, never track, the owner, an unlocked admin, a Ko-fi monthly supporter or a missing page', () => {
  const yes = {consent: 'yes', gpc: false, noTrack: false, admin: false, owner: false, status: 200};
  assert.equal(adsAllowed(yes), true);
  for (const [key, value] of [['consent', null], ['consent', 'no'], ['gpc', true], ['noTrack', true], ['admin', true], ['owner', true], ['supporter', true], ['status', 404], ['status', 503]])
    assert.equal(adsAllowed({...yes, [key]: value}), false, `${key}=${value}`);
  // The server works it out per visitor; the page is checked once it's known.
  assert.match(worker, /const ads=adsAllowed\(\{consent,gpc,noTrack,admin:Boolean\(session\?\.admin\),owner:ownerAccount,supporter,status:200\}\);/);
  assert.match(worker, /return \{analytics:Boolean\(token\),adsOffered:!ownerAccount && !supporter,ads,consent,gpc,/);
});

test('ads: a page with ads gets Google\'s policy, a fresh nonce on every script and the loader; every other page is unchanged', () => {
  const a = newNonce(), b = newNonce();
  assert.notEqual(a, b, 'a new nonce for every page');
  assert.match(a, /^[A-Za-z0-9+/]{22}==$/, '16 random bytes');
  assert.equal(adPageCsp(a), `script-src 'nonce-${a}' 'unsafe-inline' 'unsafe-eval' 'strict-dynamic' https: http:; ` +
    "object-src 'none'; base-uri 'none'; worker-src 'self' blob:; frame-ancestors 'none'; form-action 'self'");
  assert.equal(adScriptTag(a), `<script async src="${ADSENSE_SCRIPT}" crossorigin="anonymous" nonce="${a}"></script>`);
  assert.match(worker, /const ads=p\.ads && page\.status===200, nonce=ads \? newNonce\(\) : '';/);
  assert.match(worker, /headers\.set\('Content-Security-Policy',ads \? adPageCsp\(nonce\) : pageCsp\(p\.tracking\)\);/);
  // Google's consent messages need the referrer; pages without ads still send none.
  assert.match(worker, /if\(ads\) headers\.set\('Referrer-Policy','strict-origin-when-cross-origin'\);/);
  assert.match(worker, /'Referrer-Policy':'no-referrer'/);
  assert.match(worker, /if\(ads\) rewrite=rewrite\.on\('script',\{element\(e\)\{e\.setAttribute\('nonce',nonce\);\}\}\)\s*\.on\('head',\{element\(e\)\{e\.append\(adScriptTag\(nonce\),\{html:true\}\);\}\}\);/);
  // The strict policy for everyone else keeps Trusted Types and its own scripts only.
  assert.match(worker, /'script-src':"'self'"/);
  assert.match(worker, /'require-trusted-types-for':"'script'"/);
});

test('ads: the banner asks first, and each choice reloads the page so its security policy matches', () => {
  const banner = app.slice(app.indexOf('function drawConsent() {'), app.indexOf('function loadAnalytics() {'));
  assert.match(banner, /const show = Boolean\(privacy\?\.adsOffered && privacy\.consent === null && /, 'someone who never gets ads isn\'t asked about them');
  assert.match(banner, /t\('LarkPoint can show ads from Google at the side or bottom of the page to help pay for hosting\./);
  assert.match(banner, /privacy\.analytics \? t\('Allow ads and analytics'\) : t\('Allow ads'\)/);
  assert.match(banner, /if \(privacy\.ads \|\| privacy\.tracking\) \{ location\.reload\(\); return; \}/);
  assert.match(banner, /value === 'no' && document\.querySelector\('script\[data-lark-analytics\],script\[src\*="googlesyndication\.com"\]'\)/);
  assert.doesNotMatch(app, /no ads, no cookies from the analytics/, 'the old analytics-only wording is gone');
});

test('ads: the privacy page says what Google does with cookies and how to opt out', () => {
  assert.doesNotMatch(PRIVACY_DECK, /no ads/i);
  assert.match(PRIVACY_DECK, /ads and other third-party trackers load only if you say yes/);
  const section = PRIVACY_SECTIONS.find(s => s.title === 'Ads (Google AdSense)');
  assert.ok(section, 'an Ads section');
  const text = JSON.stringify(section);
  // Google's required disclosures (support.google.com/adsense/answer/1348695).
  assert.match(text, /Third-party vendors, including Google, use cookies/);
  for (const href of ['https://adssettings.google.com', 'https://www.aboutads.info', 'https://policies.google.com/technologies/partner-sites'])
    assert.ok(section.items.some(i => i.parts?.some(p => p.href === href)), href);
  assert.match(text, /Global Privacy Control/);
  assert.equal(PRIVACY_SECTIONS.indexOf(section), PRIVACY_SECTIONS.length - 3, 'before Ko-fi and the last section');
  assert.doesNotMatch(read('public/pages.js') + worker, /does not use analytics or any other trackers right now/);
});

test('ads: the loader is exactly Google\'s code for publisher ca-pub-0000000000000000 (async, crossorigin="anonymous")', () => {
  const tag = adScriptTag('n0nce');
  assert.match(tag, /^<script async src="https:\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js\?client=ca-pub-0000000000000000" crossorigin="anonymous" nonce="n0nce"><\/script>$/);
  assert.match(read('public/ads.txt'), /^google\.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0\n$/);
  // The only other publisher ID anywhere is none: one account, in one place.
  for (const file of ['worker.js', 'public/app.js', 'public/index.html', 'public/pages.js'])
    assert.doesNotMatch(read(file).replaceAll('ca-pub-0000000000000000', ''), /ca-pub-\d|pub-\d{16}/, file);
});

test('ads: never on admin or Review pages', () => {
  // Admin access only ever unlocks on the owner's own account, and that account never gets ads.
  assert.match(read('auth.js'), /const admin = Boolean\(config && !config\.invalid && s\.adminId && s\.adminId === config\.adminId && s\.adminUntil > now\(\) && s\.userId === config\.ownerId\);/);
  assert.equal(adsAllowed({consent: 'yes', gpc: false, noTrack: false, admin: false, owner: true, status: 200}), false);
  assert.equal(adsAllowed({consent: 'yes', gpc: false, noTrack: false, admin: true, owner: true, status: 200}), false);
  // Anyone else asking for Review or Readers (who might have ads on the page) gets the news desk, not a Review page.
  assert.match(app, /if \(\(route === 'review' \|\| route === 'readers'\) && !identity\.admin && !privacy\?\.ownerAccount\) route = 'feed';/);
  // The owner setup page has its own strict policy and is never one of the pages that can get ads.
  assert.match(worker, /const SETUP_CSP = "default-src 'none'; script-src 'self';/);
  assert.ok(!pageViewPaths().some(p => p.startsWith('/setup')), 'mainPage never serves /setup');
});

// worker.js's own pageView (which paths mainPage, the only place ads are added, serves), run on sample paths.
function pageViewPaths() {
  const lines = ['STORY_PATH', 'YEAR_ADDRESS', 'PAGES', 'AREA_PAGES'].map(name => new RegExp(`^const ${name} =.*;$`, 'm').exec(worker)[0]);
  const fn = /\nfunction pageView\(path\) \{[\s\S]*?\n\}\n/.exec(worker)[0];
  const pageView = new Function(lines.join('\n') + fn + 'return pageView;')();
  assert.deepEqual(pageView('/story/12'), {kind: 'story', id: 12}, 'the copy works');
  return ['/', '/story/12', '/about', '/privacy', '/setup', '/setup.html', '/setup.js'].filter(p => pageView(p));
}

test('ads: only the main page adds them', () => {
  // The ad loader and Google's policy are only ever added inside mainPage.
  const main = worker.slice(worker.indexOf('async function mainPage('), worker.indexOf('async function privacyUpdate('));
  for (const name of ['adScriptTag(', 'adPageCsp(', 'newNonce('])
    assert.equal(worker.split(name).length - 1, main.split(name).length - 1, `${name} only in mainPage`);
});

test('ads: the surge cache never keeps a page with ads', () => {
  // Cache Shield keeps only pages asked for with no cookies at all, and ads need the consent cookie.
  assert.match(read('cacheshield.js'), /!req\.headers\.has\('Cookie'\)/);
  assert.equal(adsAllowed({consent: null, gpc: false, noTrack: false, admin: false, owner: false, status: 200}), false);
});

test('ads: California readers get a Do Not Sell or Share link on every page, leading to the choice', () => {
  assert.match(html, /<a class="textbtn sm" href="\/privacy">Privacy &amp; cookies<\/a><a class="textbtn sm" href="\/privacy">Do Not Sell or Share My Personal Information<\/a>/);
  const section = PRIVACY_SECTIONS.find(s => s.title === 'Ads (Google AdSense)');
  assert.match(JSON.stringify(section), /California readers.*never sells your personal information.*No trackers.*Do Not Sell or Share My Personal Information.*Global Privacy Control counts as opting out/);
});

test('ads: a monthly supporter and the owner are never asked about ads, and their "yes" loads none; everyone else is asked', {skip: !READY}, async () => {
  const s = await site(), at = Math.floor(Date.now() / 1000);
  const answer = async (name, yes = '') => { const {body} = await s.ask('/api/privacy', {headers: {Cookie: [name && '__Host-lark_session=' + s.signIn(name), yes].filter(Boolean).join('; ')}}); return [body.adsOffered, body.ads]; };
  s.signIn('robin');
  s.db.prepare("INSERT INTO kofi_links(email_key,user_id,linked_at) VALUES('k-robin',?,?)").run(s.userId('robin'), at);
  s.db.prepare("INSERT INTO kofi_payments(message_id,kind,tier,amount_cents,currency,paid_at,email_key,created_at) VALUES('m-robin','membership','lark5',500,'USD',?,'k-robin',?)").run(at - 86400, at);
  for (const [who, before, yes] of [[null, [true, false], [true, true]], ['sparrow', [true, false], [true, true]], ['robin', [false, false], [false, false]], [OWNER, [false, false], [false, false]]])
    assert.deepEqual([await answer(who), await answer(who, '__Host-lark_consent=yes')], [before, yes], who ?? 'signed out');
  // The membership ends: asked like anyone else.
  s.db.prepare("UPDATE kofi_payments SET paid_at=? WHERE message_id='m-robin'").run(at - 86400 * 60);
  assert.deepEqual(await answer('robin'), [true, false]);
  const page = app.slice(app.indexOf('function privacyPage() {'), app.indexOf("const account = newPanel('Never track my account');"));
  assert.match(page, /if \(p\.adsOffered === false && !p\.ownerAccount\) choice\.append\(el\('p','With your Ko-fi membership, ads never show/);
});
