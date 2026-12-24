// Shorts (shorts.js and #shorts in public/app.js): the parts the news desk list leaves out, for public stories only.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {shortsIds, shortsSources, shortsDetails, SHORTS_BATCH} from '../shorts.js';
import {PRIVACY_SECTIONS, ABOUT_SECTIONS, TERMS_SECTIONS} from '../public/pages.js';

const ROOT = new URL('../', import.meta.url);
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const rows = (sql, args) => db.prepare(sql).all(...args).map(r => ({...r}));
  const statement = (sql, args = []) => ({sql, args, bind: (...v) => statement(sql, v),
    first: async () => rows(sql, args)[0] ?? null, all: async () => ({results: rows(sql, args), meta: {}}),
    run: async () => ({results: [], meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  return {db, prepare: sql => statement(sql)};
}
const T = Math.floor(Date.now() / 1000);
function addStory(db, s) {
  db.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,batch,created_at,reviewed_at,expires_at,removed,dedupe_key,video)
    VALUES(?,'Tech',?,?,'A summary.',?,?,?,'test',?,?,?,?,?,?)`)
    .run(s.id, 'Story ' + s.id, s.date || '2026-12-06', s.unclear ?? 'Still unknown.', JSON.stringify(s.sources ?? [{name: 'Example News', url: 'https://example.com/a', note: 'Details.'}]),
      s.status || 'published', T, T, s.expires ?? T + 86400 * 20, s.removed ? 1 : 0, 'shorts/' + s.id, s.video ?? null);
}

test('shorts ids: positive whole numbers, each once, at most one batch', () => {
  assert.deepEqual(shortsIds('12,11,abc,12,-3, 0,7.5,4e2, 9 '), [12, 11, 9]);
  assert.deepEqual(shortsIds(''), []);
  assert.deepEqual(shortsIds(null), []);
  assert.deepEqual(shortsIds('1234567890123'), []);   // longer than any story id
  const many = Array.from({length: 30}, (_, i) => i + 1).join(',');
  assert.equal(shortsIds(many).length, SHORTS_BATCH);
  assert.deepEqual(shortsIds(many), Array.from({length: SHORTS_BATCH}, (_, i) => i + 1));
});

test('shorts sources: https links only, names kept, nothing else passed on', () => {
  const list = shortsSources(JSON.stringify([
    {name: 'Good', url: 'https://example.com/story', note: 'A caption.', extra: 'not sent'},
    {name: 'Plain http', url: 'http://example.com/old'},
    {name: 'Script', url: 'javascript:alert(1)'},
    {name: '', url: ''},
    'not an object',
    {name: 'x'.repeat(400), url: 'https://example.com/long'},
  ]));
  assert.deepEqual(list[0], {name: 'Good', url: 'https://example.com/story', note: 'A caption.'});
  assert.deepEqual(list[1], {name: 'Plain http', url: '', note: ''});
  assert.deepEqual(list[2], {name: 'Script', url: '', note: ''});
  assert.equal(list.length, 4);
  assert.equal(list[3].name.length, 300);
  assert.deepEqual(shortsSources('not json'), []);
  assert.deepEqual(shortsSources('{"name":"not a list"}'), []);
  assert.deepEqual(shortsSources(null), []);
});

test('shorts details: public stories only, in the order asked, with only the two missing parts', async () => {
  const DB = fakeD1();
  addStory(DB.db, {id: 1900501, unclear: 'When it starts.\n\nWho pays.'});
  addStory(DB.db, {id: 1900502, sources: []});
  addStory(DB.db, {id: 1900503, status: 'pending'});
  addStory(DB.db, {id: 1900504, removed: true});
  addStory(DB.db, {id: 1900505, expires: T - 60});
  const rows = await shortsDetails(DB, [1900502, 1900503, 1900504, 1900505, 1900501, 900999]);
  assert.deepEqual(rows.map(r => r.id), [1900502, 1900501]);
  for (const r of rows) assert.deepEqual(Object.keys(r).sort(), ['id', 'sources', 'unclear']);
  assert.equal(rows[1].unclear, 'When it starts.\n\nWho pays.');
  assert.deepEqual(rows[1].sources, [{name: 'Example News', url: 'https://example.com/a', note: 'Details.'}]);
  assert.deepEqual(rows[0].sources, []);
  assert.deepEqual(await shortsDetails(DB, []), []);
});

test('shorts: a GET-only route that answers before any session is read, and the page records nothing new', () => {
  const worker = readFileSync(new URL('worker.js', ROOT), 'utf8');
  assert.match(worker, /'\/api\/shorts':'GET'/);
  const route = worker.indexOf("if(path==='/api/shorts')"), session = worker.indexOf('getSession(', route);
  assert.ok(route > 0 && session > route, 'answered before the session lookup');
  const app = readFileSync(new URL('public/app.js', ROOT), 'utf8');
  const start = app.indexOf('// ---- Flybys (#flybys'), end = app.indexOf('async function render()', start);
  assert.ok(start > 0 && end > start);
  const code = app.slice(start, end);
  assert.doesNotMatch(code, /api\('view|sendBeacon|localStorage|sessionStorage|document\.cookie/);
  assert.match(code, /role','feed'/);
  assert.match(code, /aria-setsize/);
});

test('shorts: a feed of the stories with a source video, newest first, from every day and both desks, never ranked or kept offline', async () => {
  const worker = readFileSync(new URL('worker.js', ROOT), 'utf8');
  const feed = worker.slice(worker.indexOf('async function feed('), worker.indexOf('// Preferences: the reader'));
  assert.ok(feed.length > 1000);
  assert.match(feed, /const videos = url\.searchParams\.get\('video'\) === '1';/);
  assert.match(feed, /const sort = videos \? 'newest' : /);
  assert.match(feed, /const profile = session && !videos \? await loadProfile/);
  assert.match(feed, /const plain = [^;\n]*&& !videos;/);
  assert.match(feed, /const copy = !words\.length && !videos && !session\?\.admin \? OFFLINE_COPY : \{\};/);
  assert.match(feed, /const visible = rows\.filter\(s => s\.reaction !== 'hidden'\);/);
  // The same filter on the real tables: public stories that have a video, and nothing else.
  const DB = fakeD1();
  const clip = JSON.stringify({id: 'abcdefghijk', source: 'Example News', channel: 'Example News', title: 'A clip'});
  addStory(DB.db, {id: 1900601, video: clip, date: '2026-12-01'});
  addStory(DB.db, {id: 1900602});
  addStory(DB.db, {id: 1900603, video: clip, status: 'pending'});
  addStory(DB.db, {id: 1900604, video: clip, removed: true});
  addStory(DB.db, {id: 1900605, video: clip, date: '2026-12-08'});
  addStory(DB.db, {id: 1900606, video: clip, expires: T - 60});
  const {PUBLIC} = await import('../readers.js');
  const found = DB.db.prepare(`SELECT s.id FROM stories s WHERE ${PUBLIC} AND s.video IS NOT NULL ORDER BY s.date DESC,s.id DESC`).all().map(r => r.id);
  assert.deepEqual(found, [1900605, 1900601]);
  // The app asks for that list, keeps only stories with a video, and leaves the reader's hidden ones out.
  const app = readFileSync(new URL('public/app.js', ROOT), 'utf8');
  assert.match(app, /const \[data\] = await Promise\.all\(\[api\('feed\?video=1'\),loadCategories\(\)\]\);/);
  assert.match(app, /const stories = \(data\.stories \|\| \[\]\)\.filter\(s => s\.video && s\.reaction !== 'hidden'\);/);
});

test('shorts: the story waits to the left of its video, out of sight until a swipe right, ← or ‹ Story, and never covers it', () => {
  const app = readFileSync(new URL('public/app.js', ROOT), 'utf8');
  const css = readFileSync(new URL('public/style.css', ROOT), 'utf8');
  const code = app.slice(app.indexOf('// ---- Flybys (#flybys'), app.indexOf('async function render()'));
  // The two sides run right to left: the row opens on the video, and the story is to its left.
  assert.match(css, /\.sides\{[^}]*direction:rtl;[^}]*scroll-snap-type:x mandatory/);
  assert.match(css, /\.sides>\*\{direction:ltr;/);
  assert.match(css, /\.vside\{width:100%;scroll-snap-align:start;/);
  assert.match(css, /\.sside\{width:100%;scroll-snap-align:end;/);
  assert.match(code, /const sides = block\(el\('div',null,'sides'\),videoSide,storySide\);/);
  assert.match(code, /sides\.scrollTo\(\{left:open \? -\(sides\.scrollWidth - sides\.clientWidth\) : 0,/);
  // ← opens it, → closes it, and Escape closes it before it leaves Shorts.
  assert.match(code, /showStory\(item,event\.key === 'ArrowLeft',true\);/);
  assert.match(code, /if \(item && storyOpen\(item\)\) showStory\(item,false,true\);\n      else location\.hash = 'feed';/);
  assert.match(code, /button\(t\('‹ Story'\),\(\) => showStory\(item,!storyOpen\(item\),true\),'storybtn'\)/);
  assert.match(code, /button\(t\('Video ›'\),\(\) => showStory\(item,false,true\),'textbtn'\)/);
  // What the story side holds, with the video's source credited there too.
  for (const part of ["t('Key facts')", "t('What remains unclear')", "t('Sources')", "t('Read the full story →')", 'saveButton(story)', 'reactionButtons(story,swap)',
    "tf('Video from {source}',{source:v.source}) + ' · ' + tf('On YouTube: {channel}'"])
    assert.ok(code.includes(part), part);
  // On a wide screen it opens beside the video, only as wide as the room next to the video, so all of the video stays on screen.
  assert.match(code, /const room = box \? Math\.floor\(\(list\.clientWidth - box\.offsetWidth\) \/ 2\) : 0;/);
  assert.match(code, /page\.classList\.toggle\('side',room >= SIDE_ROOM\);/);
  assert.match(code, /page\.style\.setProperty\('--story-w',Math\.min\(room - 16,440\) \+ 'px'\);/);
  assert.match(css, /\.shorts\.side \.sside\{width:var\(--story-w,26rem\)/);
  // ↑ ↓ and the wheel move between videos, after a long story under the pointer or the focus has scrolled to its end.
  assert.match(code, /if \(step && side && canScroll\(side,step\)\) return;/);
  assert.match(code, /if \(side && canScroll\(side,Math\.sign\(event\.deltaY\)\)\) return;/);
  // Shorts is always in the dark space colors, in both themes.
  assert.match(css, /\.shorts\{color-scheme:dark;--bg:#101222;/);
});

test('shorts: a swipe the other way opens or closes the story too, from touches on LarkPoint\'s own parts only, never the player', () => {
  const app = readFileSync(new URL('public/app.js', ROOT), 'utf8');
  const item = app.slice(app.indexOf('function shortItem('), app.indexOf('function fillShort('));
  assert.match(item, /sides\.addEventListener\('touchstart',event => \{/);
  // Only a clearly sideways swipe that the row didn't follow.
  assert.match(item, /if \(Math\.abs\(dx\) < 60 \|\| Math\.abs\(dx\) < 1\.5 \* Math\.abs\(dy\) \|\| Math\.abs\(sides\.scrollLeft - from\.left\) >= 4\) return;/);
  assert.match(item, /if \(!from\.open && dx < 0\) showStory\(item,true\);\n    else if \(from\.open && dx > 0\) showStory\(item,false\);/);
  // Passive listeners on the row: they never stop a scroll, and the player's own touches stay inside its frame.
  assert.equal((item.match(/\},\{passive:true\}\);/g) || []).length, 3);
  assert.doesNotMatch(item, /iframe|vbox'\)\.addEventListener/);
});

// Headline Halo: each screen shows LarkPoint's own headline, so it can't be mistaken for a copy of YouTube.
// headlineHalo() runs here with small stand-ins for the page's helpers.
test('Headline Halo: LarkPoint\'s own headline in one button that opens the story', () => {
  const app = readFileSync(new URL('public/app.js', ROOT), 'utf8');
  const source = /\nfunction headlineHalo\([^)]*\) \{[\s\S]*?\n\}\n/.exec(app)?.[0];
  assert.ok(source, 'headlineHalo() in public/app.js');
  const node = (tag, text, cls) => ({tag, text: text ?? '', cls: cls || '', attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); }});
  const all = n => [n, ...n.children.flatMap(all)];
  let opened = 0;
  const helpers = {el: node, block: (parent, ...c) => { parent.append(...c.filter(Boolean)); return parent; }, storyLang: n => Object.assign(n, {lang: 'en'}),
    button: (label, action, cls) => Object.assign(node('button', label, cls), {action})};
  const halo = new Function(...Object.keys(helpers), source + 'return headlineHalo;')(...Object.values(helpers))({id: 90000964, title: 'A launch is called off'}, () => { opened++; });
  assert.equal(halo.tag, 'button');
  assert.match(halo.cls, /\bhalo\b/);
  const parts = all(halo), heard = parts.filter(n => n.attrs['aria-hidden'] !== 'true').map(n => n.text).filter(Boolean);
  assert.deepEqual(heard, ['LarkPoint', 'A launch is called off'], 'a screen reader hears whose headline it is, and all of it');
  assert.equal(parts.find(n => n.text === 'A launch is called off').lang, 'en', 'stories are in English on a translated page');
  assert.ok(parts.some(n => /\bbird\b/.test(n.cls) && n.attrs['aria-hidden'] === 'true'), 'LarkPoint\'s bird');
  assert.equal(halo.title, 'A launch is called off', 'the whole headline on hover, when the line is cut');
  assert.equal(halo.attrs['aria-controls'], 'story-90000964');
  assert.equal(halo.attrs['aria-expanded'], 'false');
  halo.action();
  assert.equal(opened, 1);
});
test('Headline Halo: first under the player and never over it, one line on wide screens and two on phones', () => {
  const app = readFileSync(new URL('public/app.js', ROOT), 'utf8');
  const css = readFileSync(new URL('public/style.css', ROOT), 'utf8');
  // Outside the player's box and before YouTube's own lines; it opens and closes the story just as ‹ Story does.
  assert.match(app, /block\(el\('div',null,'vstage'\),block\(el\('div',null,'vbox'\),cover\)\),\n\s+block\(el\('div',null,'vcredit'\),headlineHalo\(story,\(\) => showStory\(item,!storyOpen\(item\),true\)\),\n/);
  assert.match(app, /for \(const b of item\.querySelectorAll\('\.halo,\.storybtn'\)\) b\.setAttribute\('aria-expanded',String\(open\)\);/);
  const rules = [...css.matchAll(/\.halo[a-z]*(?: \.bird)?\{([^}]*)\}/g)].map(m => m[1]);
  assert.ok(rules.length >= 4);
  assert.ok(rules.every(r => !/position:|z-index|(?<!text-)transform/.test(r)), 'nothing lifts it off its row');
  assert.match(css, /\.halotext\{[^}]*overflow:hidden;text-overflow:ellipsis;white-space:nowrap/);
  assert.match(css, /@media\(max-width:620px\),\(max-height:480px\) and \(orientation:landscape\)\{[^@]*\.halotext\{[^}]*-webkit-line-clamp:2/);
  // With the story open beside the video, everything under the video lines up with its right side, so the screen's edge
  // cuts nothing off. The widths follow the video's own box, which changes size when the page's fonts arrive.
  assert.match(app, /page\.style\.setProperty\('--video-w',\(box\?\.offsetWidth \|\| 0\) \+ 'px'\);/);
  assert.match(app, /const box = list\.querySelector\('\.vbox'\);\n  if \(box\) resized\.observe\(box\);\n  fit\(\);/);
  assert.match(css, /\.shorts\.side \.storyopen \.vcredit\{align-items:flex-end;padding-right:calc\(\(100% - var\(--video-w\)\) \/ 2\)\}/);
});

// The tab's name: "Shorts" is YouTube's own product name.
test('Flybys: the name wherever people read it, in every language, and old #shorts links still open it', () => {
  const app = readFileSync(new URL('public/app.js', ROOT), 'utf8');
  // The address: an old link, with or without a story, is read as the new one. Nothing else that starts the same is.
  const at = hash => new Function('location', /\nconst PAGE_ADDRESS = [^\n]+/.exec(app)[0] + /\nfunction currentRoute\(\) \{[\s\S]*?\n\}\n/.exec(app)[0] + 'return currentRoute();')({hash, pathname: '/'});
  assert.deepEqual(['#flybys', '#flybys/964', '#shorts', '#shorts/964', '#shortsale', '#feed'].map(at), ['flybys', 'flybys/964', 'flybys', 'flybys/964', 'shortsale', 'feed']);
  assert.match(app, /link\(t\('▶ Flybys'\),'#flybys','shortslink'\)/);
  assert.match(app, /history\.replaceState\(null,'','#flybys\/' \+ stories\[i\]\.id\);/);
  assert.match(app, /document\.title = t\('Flybys'\) \+ ' \| LarkPoint';/);
  // Nothing readers or the admin see says "Shorts", except "YouTube Shorts" for YouTube's own videos.
  const old = /(?<!YouTube )\bShorts\b/;
  const code = app.split('\n').map(line => line.replace(/^\s*\/\/.*$|\s\/\/\s.*$/, '')).join('\n');
  assert.deepEqual(code.split('\n').filter(line => old.test(line)).map(line => line.trim().slice(0, 120)), []);
  assert.doesNotMatch(JSON.stringify([PRIVACY_SECTIONS, ABOUT_SECTIONS, TERMS_SECTIONS]), old);
  for (const [lang, name] of [['es', 'Flybys'], ['pt-BR', 'Flybys'], ['zh-Hans', 'Flybys 短视频']]) {
    const strings = JSON.parse(readFileSync(new URL(`public/i18n/${lang}.json`, ROOT), 'utf8')).strings;
    assert.deepEqual([strings.Flybys, strings['▶ Flybys']], [name, '▶ ' + name], lang);
    assert.deepEqual(Object.entries(strings).filter(pair => old.test(pair.join(' '))), [], lang);
  }
});
// On a phone it took so much of the screen that a first-time visitor to Flybys saw nothing under the video, LarkPoint's
// headline included, until they answered it.
test('Flybys: on a phone, the privacy question is slimmer while it waits, with the same words and two equal buttons', () => {
  const app = readFileSync(new URL('public/app.js', ROOT), 'utf8');
  const css = readFileSync(new URL('public/style.css', ROOT), 'utf8');
  assert.match(app, /document\.documentElement\.classList\.toggle\('shorts-asking',Boolean\(asking\)\);/, 'only while the question is on the screen');
  assert.match(app, /document\.documentElement\.classList\.remove\('shorts-open','shorts-asking'\);/, 'and gone with Flybys');
  const slim = /\n@media\(max-width:620px\)\{html\.shorts-asking [\s\S]*?\n\}\n/.exec(css)?.[0];
  assert.ok(slim, 'phones only');
  assert.equal((css.match(/shorts-asking/g) || []).length, (slim.match(/shorts-asking/g) || []).length + (css.match(/@media\(max-width:620px\) and \(max-height:\d+px\)\{html\.shorts-asking [^\n]*/g) || []).join('').split('shorts-asking').length - 1, 'nothing outside the phone rules');
  // No is as easy as yes: nothing styles one button apart from the other.
  assert.doesNotMatch(css, /\.consent[^{]*button[^{]*(?::first|:last|:nth|\+)/);
  const consent = app.slice(app.indexOf('function drawConsent() {'), app.indexOf('async function choose('));
  assert.match(consent, /button\(t\('No trackers'\),\(\) => choose\('no'\)\),button\(privacy\.analytics \? t\('Allow ads and analytics'\) : t\('Allow ads'\),\(\) => choose\('yes'\)\)/, 'neither has a style of its own');
});
