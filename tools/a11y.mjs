// Accessibility scan of the running site with axe-core, in a real browser (Chromium through Playwright), in both the
// dark and the light theme, then the reader pages again in Spanish, Portuguese and Chinese at phone width. It only reads
// pages: it never signs in, reacts, comments or sends anything.
//
//   npm run a11y                                  scans the local dev server (start `npx wrangler dev` first)
//   npm run a11y -- https://larkpointnews.com     scans the live site
//
// Serious and critical problems make it fail (exit code 1); moderate and minor ones are listed. Needs Playwright with
// Chromium (`npm install -g playwright` and `npx playwright install chromium`); axe-core is a dev dependency.
// The quick checks that need no browser (contrast, labels, page basics) run with npm test: tests/a11y.test.mjs.
// In each other language it also fails on interface text its language file translates but the page still shows in
// English, on a page whose lang isn't that language, and on a page that scrolls sideways (longer words) at 390 px.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';

const require = createRequire(import.meta.url);
const base = (process.argv[2] || 'http://localhost:8787').replace(/\/+$/, '');
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
let chromium;
try { ({chromium} = require('playwright')); } catch {
  console.error('Playwright is needed: npm install -g playwright && npx playwright install chromium');
  process.exit(2);
}

// The interface languages (public/i18n.js): the lang the page should get, and each file's English texts that it
// translates into other words (a visible text or label that is exactly one of them was left in English).
const LANGUAGES = {es: ['es-US', 'es.json'], pt: ['pt-BR', 'pt-BR.json'], zh: ['zh-Hans', 'zh-Hans.json']};
const translated = Object.fromEntries(Object.entries(LANGUAGES).map(([code, [, file]]) => {
  const {strings} = JSON.parse(readFileSync(new URL('../public/i18n/' + file, import.meta.url), 'utf8'));
  return [code, Object.keys(strings).filter(k => strings[k] !== k && /[A-Za-z]{2}/.test(k) && !k.includes('{'))];
}));
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const FAIL = new Set(['serious', 'critical']);

const browser = await chromium.launch();
const problems = [];
let failed = 0;

async function scan(label, open, {scheme = 'dark', javaScript = true, lang = null} = {}) {
  // bypassCSP lets the scan add axe-core to the page; the site itself is unchanged.
  const context = await browser.newContext({colorScheme: scheme, bypassCSP: true, viewport: lang ? {width: 390, height: 844} : {width: 1200, height: 900}});
  // The reader's language pick, as the language menu saves it (public/i18n.js).
  if (lang) await context.addInitScript(code => { try { localStorage.setItem('lark-lang', code); } catch { /* English */ } }, lang);
  const page = await context.newPage();
  const where = `${label} (${scheme}${javaScript ? '' : ', no JavaScript'}${lang ? ', ' + lang + ', phone' : ''})`;
  try {
    // "No JavaScript": the page exactly as the server sends it, minus its scripts, so the app never replaces it.
    if (!javaScript) await page.route('**/*', async (route, request) => {
      if (request.resourceType() !== 'document') return route.continue();
      const res = await route.fetch();
      await route.fulfill({response: res, body: (await res.text()).replace(/<script\b[\s\S]*?<\/script>/gi, '')});
    });
    await open(page);
    const own = lang ? await languageProblems(page, lang) : [];
    await page.addScriptTag({content: axeSource});
    const {violations} = await Promise.race([
      page.evaluate(tags => window.axe.run(document, {runOnly: {type: 'tag', values: tags}, resultTypes: ['violations']}), TAGS),
      new Promise((_, reject) => setTimeout(() => reject(new Error('the scan took more than 60 seconds')), 60_000).unref())]);
    for (const v of violations) {
      if (FAIL.has(v.impact)) failed++;
      problems.push(`${FAIL.has(v.impact) ? '✗' : '·'} ${where}: ${v.impact} ${v.id}: ${v.help} — ${v.nodes.length}× e.g. ${v.nodes[0]?.target.join(' ')}`);
    }
    failed += own.length;
    problems.push(...own.map(p => `✗ ${where}: ${p}`));
    const count = violations.length + own.length;
    console.log(`${count ? (own.length || violations.some(v => FAIL.has(v.impact)) ? '✗' : '·') : '✓'} ${where}: ${count} problem${count === 1 ? '' : 's'}`);
  } catch (e) {
    failed++;
    problems.push(`✗ ${where}: couldn't scan: ${e.message.split('\n')[0]}`);
    console.log(`✗ ${where}: couldn't scan`);
  } finally {
    await context.close();
  }
}

// A page in another language: its lang, English its language file translates (visible text, and labels, placeholders and
// titles; story text is marked lang="en" and skipped), and sideways scrolling.
async function languageProblems(page, lang) {
  // The app draws the page once its language file has loaded; a slow file shouldn't count as English left over.
  await page.waitForFunction(code => document.documentElement.lang === code, LANGUAGES[lang][0], {timeout: 10000}).then(() => ready(page)).catch(() => {});
  const found = await page.evaluate(keys => {
    const known = new Set(keys), english = new Set();
    const look = (text, node) => {
      text = text.replace(/\s+/g, ' ').trim();
      if (known.has(text) && !node.closest('[lang="en"],script,style,noscript,[hidden]') && node.getClientRects().length) english.add(text);
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode());) if (n.parentElement) look(n.textContent, n.parentElement);
    for (const e of document.querySelectorAll('[aria-label],[placeholder],[title]'))
      for (const a of ['aria-label', 'placeholder', 'title']) if (e.hasAttribute(a)) look(e.getAttribute(a), e);
    return {lang: document.documentElement.lang, english: [...english], wide: document.documentElement.scrollWidth > innerWidth + 1};
  }, translated[lang]);
  return [
    ...(found.lang === LANGUAGES[lang][0] ? [] : [`the page's lang is "${found.lang}", not ${LANGUAGES[lang][0]} (did the language file load?)`]),
    ...found.english.slice(0, 10).map(text => `still in English: “${text.slice(0, 100)}”`),
    ...(found.wide ? ['the page scrolls sideways at phone width'] : [])];
}

// The app has finished drawing a page when <main> isn't busy and the server's copy of the page is gone.
const ready = page => page.waitForFunction(() => !document.querySelector('main')?.hasAttribute('aria-busy') && !document.querySelector('main .ssr'), null, {timeout: 20000});
const app = hash => async page => { await page.goto(base + '/' + hash); await ready(page); };
// The quick-links drawer (More, in the top bar), open.
const quickLinks = async page => { await app('')(page); await page.click('#more'); await page.waitForSelector('#more-menu[open] #more-title'); };

// A public story to look at: the first one on the news desk.
const probe = await browser.newPage();
await probe.goto(base + '/');
await ready(probe);
const story = (await probe.locator('main .card h3 a').first().getAttribute('href'))?.match(/\d+/)?.[0];
// A story with a source video (videos.js), for Flybys' player and story side, if there is one.
const withVideo = await probe.evaluate(async () => (await (await fetch('/api/feed?video=1')).json()).stories.find(s => s.video)?.id ?? null).catch(() => null);
await probe.close();

// Flybys, once the first story's other parts (what remains unclear and the sources) have loaded.
const shorts = async page => { await app('#flybys')(page); await page.waitForSelector('.short .sourcelist, .short .shortslot', {timeout: 10000}).catch(() => {}); await page.waitForFunction(() => !document.querySelector('.short')?.querySelector('.shortslot') || document.querySelectorAll('.short').length === 0, null, {timeout: 10000}).catch(() => {}); };
const signIn = async page => { await app('')(page); await page.click('#account'); await page.waitForSelector('dialog[open] form'); };

for (const scheme of ['dark', 'light']) {
  await scan('News desk', app(''), {scheme});
  // The California desk and one of its tags (the desk switch, California tags, and a desk with no stories yet).
  await scan('California desk', async page => { await page.goto(base + '/california'); await ready(page); }, {scheme});
  await scan('California tag page', async page => { await page.goto(base + '/california/legislature'); await ready(page); }, {scheme});
  await scan('Map', async page => { await page.goto(base + '/map'); await ready(page); await page.waitForSelector('svg.map g.land path', {timeout: 10000}).catch(() => {}); }, {scheme});
  if (story) await scan(`Story ${story}`, app('#story/' + story), {scheme});
  if (story) await scan(`Story ${story} sources`, app('#sources/' + story), {scheme});
  for (const [hash, label] of [['#brief', "Today's brief"], ['#corrections', 'Corrections'], ['#about', 'About'], ['#privacy', 'Privacy'], ['#terms', 'Terms of use'],
    ['#rss', 'RSS feeds'], ['#feedback', 'Send feedback'], ['#support', 'Wanna support?'], ['#saved', 'Saved stories'], ['#year', 'Year in Feathers']]) await scan(label, app(hash), {scheme});
  await scan('Flybys', shorts, {scheme});
  await scan('Quick links menu', quickLinks, {scheme});
  // A short's story side, opened with ← (nothing loads from YouTube until a tap, so this scan never loads a player).
  if (withVideo) await scan('Flybys story side', async page => { await app('#flybys/' + withVideo)(page); await page.waitForSelector('.short .videoplay'); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(800); }, {scheme});
  // The player after Play, with YouTube's player blocked, so the scan still loads nothing from YouTube.
  if (withVideo) await scan('Flybys video playing', async page => {
    await page.route('https://www.youtube-nocookie.com/**', route => route.abort());
    await app('#flybys/' + withVideo)(page);
    await page.click(`.short[data-id="${withVideo}"] .videoplay`);
    await page.waitForSelector('.short[data-playing] .vbox iframe');
  }, {scheme});
  await scan('Sign-in dialog', signIn, {scheme});
  await scan('Missing page (404)', page => page.goto(base + '/no-such-page'), {scheme});
}
// The reader pages in Spanish, Portuguese and Chinese, at phone width (Privacy, Terms and Support stay English for now).
for (const lang of Object.keys(LANGUAGES)) {
  await scan('News desk', app(''), {lang});
  await scan('California desk', async page => { await page.goto(base + '/california'); await ready(page); }, {lang});
  if (story) await scan(`Story ${story}`, app('#story/' + story), {lang});
  if (story) await scan(`Story ${story} sources`, app('#sources/' + story), {lang});
  for (const [hash, label] of [['#brief', "Today's brief"], ['#about', 'About'], ['#rss', 'RSS feeds'], ['#support', 'Wanna support?'], ['#saved', 'Saved stories'],
    ['#story/999999999', 'Story not found'], ['#year', 'Year in Feathers']]) await scan(label, app(hash), {lang});
  await scan('Flybys', shorts, {lang});
  await scan('Quick links menu', quickLinks, {lang});
  await scan('Sign-in dialog', signIn, {lang});
}
// What readers without JavaScript (and search engines) get from the server.
if (story) await scan(`Story ${story} page`, page => page.goto(`${base}/story/${story}`), {javaScript: false});
// Year in Feathers is a missing page until it appears (pages.js YEAR_REVEAL), so before then it scans that page.
for (const path of ['/', '/corrections', '/connections', '/map', '/about', '/brief', '/terms', '/us', '/california', '/california/legislature', '/year/2026']) await scan(`${path} page`, page => page.goto(base + path), {javaScript: false});

await browser.close();
if (problems.length) console.log('\n' + problems.join('\n'));
console.log(failed ? `\n${failed} serious or critical problem${failed === 1 ? '' : 's'}.` : '\nNo serious or critical problems.');
process.exit(failed ? 1 : 0);
