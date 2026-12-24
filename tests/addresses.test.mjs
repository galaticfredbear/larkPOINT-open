// Page addresses: once the app starts it keeps each public page's own address (/story/12, /tag/tech, /about ...), its
// title and its canonical link, so search engines see one page per address instead of copies of the home page.
// The server (worker.js), the offline copy (public/sw.js) and the app (public/app.js) must agree on which addresses are pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {tagTitle, tagDeck, tagPath as tagPathOf, AREA_PATHS, areaTitle, areaDeck} from '../public/pages.js';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const app = read('public/app.js'), worker = read('worker.js'), sw = read('public/sw.js');

// A regular expression literal given a name in a source file (const NAME = /^...$/;).
function pattern(source, name) {
  const found = source.match(new RegExp(`\\b${name} = (/\\^.*?\\$/)[;,]`));
  assert.ok(found, `${name} is defined`);
  return new RegExp(found[1].slice(1, -1));
}
const appAddress = pattern(app, 'PAGE_ADDRESS'), offlinePage = pattern(sw, 'PAGE');
const storyPath = pattern(worker, 'STORY_PATH'), tagPath = pattern(worker, 'TAG_PATH'), caTagPath = pattern(worker, 'CA_TAG_PATH');
const yearPath = pattern(worker, 'YEAR_ADDRESS');
const serverPages = [...worker.match(/\bPAGES = \{([^}]*)\}/)[1].matchAll(/'\/([a-z]+)':/g)].map(m => m[1]);
const areaPages = [...worker.match(/\bAREA_PAGES = \{([^}]*)\}/)[1].matchAll(/'(\/[a-z/]+)':/g)].map(m => m[1]);
const served = path => path === '/' || serverPages.includes(path.slice(1)) || areaPages.includes(path) || storyPath.test(path) || tagPath.test(path) || caTagPath.test(path) ||
  yearPath.test(path);

const PAGES = ['/story/1', '/story/123456789012', '/tag/tech', '/tag/recalls-safety', '/about', '/privacy', '/terms', '/brief', '/corrections', '/connections', '/map', '/history',
  '/us', '/california', '/california/legislature', '/california/governor', '/year/2026'];

test('addresses: every page address the app keeps is a page the server and the offline copy serve', () => {
  for (const path of ['/', ...PAGES]) {
    assert.ok(served(path), `the server sends a page for ${path}`);
    assert.ok(offlinePage.test(path), `the offline copy opens ${path}`);
  }
  for (const path of PAGES) assert.ok(appAddress.test(path), `the app opens ${path} at its own address`);
  // The app's page views are the server's pages, no more and no fewer.
  const views = JSON.parse(app.match(/\bPAGE_VIEWS = (\[[^\]]*\])/)[1].replaceAll("'", '"'));
  assert.deepEqual([...views].sort(), [...serverPages].sort());
  // Anything else loads normally: the app's own views, the API, share pictures and made-up story numbers.
  for (const path of ['/review', '/saved', '/api/feed', '/og/story/1.png', '/story/0', '/story/abc', '/story/1234567890123', '/tag/Tech', '/tag/',
    '/california/Legislature', '/california/1', '/usa', '/ca', '/year', '/year/26', '/year/1999', '/og/year/2026.png'])
    assert.doesNotMatch(path, appAddress, path);
  // Links inside the app drop a trailing slash, so it never moves to an address the server doesn't send.
  assert.match(app, /const to = url\.pathname\.replace\(\/\(\.\)\\\/\$\/,'\$1'\);/);
  // The map keeps its view in the address (?at=...), so its links keep their query string inside the app.
  assert.match(app, /const address = to \+ \(keeps \? url\.search : ''\);/);
  assert.ok(served('/map/') || worker.includes("'/map/':'map'"), 'the server sends the map at /map/ too');
  assert.ok(served('/history/') || worker.includes("'/history/':'history'"), 'the server sends History at /history/ too');
});

test('addresses: story links are real addresses, and Back and Forward redraw the page', () => {
  assert.doesNotMatch(app, /['"`]#story\//, 'no #story/ links');
  assert.match(app, /const storyHref = id => '\/story\/' \+ path\(id\);/);
  assert.doesNotMatch(app, /history\.replaceState\(null,'','\/' \+ opened\)/, 'the address is not reset to the home page');
  assert.match(app, /window\.addEventListener\('popstate',addressChanged\);/);
  assert.match(app, /window\.addEventListener\('hashchange',addressChanged\);/);
});

test('addresses: a tag page has its own title, heading and description, in the server page and in the app', () => {
  assert.equal(tagTitle('Tech'), 'Tech | LarkPoint');
  assert.equal(tagTitle('Recalls & Safety'), 'Recalls & Safety | LarkPoint');
  for (const name of ['Tech', 'Recalls & Safety', 'Presidency']) {
    const deck = tagDeck(name);
    assert.ok(deck.includes(name) && deck.length <= 160, deck);
    assert.doesNotMatch(deck, /<|>/);
  }
  assert.notEqual(tagDeck('Tech'), tagDeck('Science'));
  assert.match(worker, /import \{[^}]*\btagTitle,tagDeck\b[^}]*\} from '\.\/public\/pages\.js';/);
  assert.match(worker, /title:tagTitle\(tag\.name\)/);
  assert.match(app, /const deskTitle = \(\) => category === 'All' \? \(area === 'all' \? HOME_TITLE : areaTitle\(area\)\) : tagTitle\(category\);/);
  assert.match(app, /el\('h1',category\),el\('p',tagDeck\(category\)\)/);
});

test('addresses: each desk has a page, and a California tag lives at /california/<name>', () => {
  assert.equal(tagPathOf('calegislature', 'ca'), '/california/legislature');
  assert.equal(tagPathOf('cagovernor', 'ca'), '/california/governor');
  assert.equal(tagPathOf('tech', 'us'), '/tag/tech');
  assert.equal(tagPathOf('tech'), '/tag/tech');
  assert.equal(tagPathOf('', 'ca'), '');
  assert.deepEqual(AREA_PATHS, {us: '/us', ca: '/california'});
  for (const area of ['us', 'ca']) {
    assert.ok(areaTitle(area).endsWith('| LarkPoint'));
    assert.ok(areaDeck(area).length <= 200 && !/[<>]/.test(areaDeck(area)), areaDeck(area));
    assert.ok(served(AREA_PATHS[area]), `the server sends ${AREA_PATHS[area]}`);
  }
  // Every California tag's page address is one the server, the offline copy and the app all accept.
  for (const slug of ['cagovernor', 'calegislature', 'cacourts', 'caelections', 'cadisasters', 'catraffic', 'camoney', 'cahealth']) {
    const path = tagPathOf(slug, 'ca');
    assert.ok(served(path) && offlinePage.test(path) && appAddress.test(path), path);
  }
  // An old /tag/<California short id> link moves to the tag's own page.
  assert.match(worker, /if\(tag && tag\.area==='ca' && view\.area!=='ca'\) return \{redirect:tagPath\(tag\.slug,tag\.area\)\};/);
});

test('addresses: the Worker runs first for every page address, so none falls through to the 404 file', () => {
  const wrangler = JSON.parse(read('wrangler.json'));
  const first = wrangler.assets.run_worker_first;
  const covered = path => first.some(p => p === path || (p.endsWith('/*') && path.startsWith(p.slice(0, -1))));
  for (const path of ['/', ...PAGES, '/us/', '/california/', '/map/', '/history/']) assert.ok(covered(path), `run_worker_first covers ${path}`);
});
