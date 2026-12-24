// Review → Slides: the three tall slides the share-picture Worker draws for a public story (cards/src/slides.js), and the
// caption and "What we don't know yet" post that go with them (carousel.js). Checks that every line fits its slide, that
// only public stories are drawn or listed, that the posts fit X's 280 and Bluesky's 300, and that the page posts nothing.
// The database is an in-memory copy with every migration applied, like tests/bluesky.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {initWasm, Resvg} from '@resvg/resvg-wasm';
import {fontMetrics} from '../cards/src/metrics.js';
import {PUBLIC_STORY, cardFrame} from '../cards/src/card.js';
import {SLIDES, SLIDE_PATH, SLIDE_WIDTH, SLIDE_HEIGHT, LEFT, RIGHT, TOP, BOTTOM, TEXT_WIDTH, slidePath, slideDate, slideSources,
  slideSvg, slidesVersion, textBlock} from '../cards/src/slides.js';
import {encodePng} from '../cards/src/png.js';
import {CAPTION_LIMIT, POST_LIMIT, SLIDE_DAYS, SLIDES_SHOWN, UNKNOWN_LABEL, captionText, postCount, slidesView, unknownPostText} from '../carousel.js';
import {graphemes} from '../bluesky.js';
import {xLength} from '../xtext.js';
import {PUBLIC} from '../readers.js';

const ROOT = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, ROOT), 'utf8');
const serifBytes = readFileSync(new URL('cards/fonts/LiberationSerif-Regular.ttf', ROOT));
const sansBytes = readFileSync(new URL('cards/fonts/LiberationSans-Bold.ttf', ROOT));
const fonts = {serif: fontMetrics(serifBytes), sans: fontMetrics(sansBytes)};
const BASE = 'https://larkpointnews.com';
const REAL = Math.floor(Date.now() / 1000);
// Hidden characters, made from code points so this file has none of its own: a right-to-left override, a zero-width space.
const RLO = String.fromCodePoint(0x202e), ZWSP = String.fromCodePoint(0x200b);

const sources = list => JSON.stringify(list.map(([name, url, note = '']) => ({name, url, note})));
// A story like the real ones (Dec 14, 2026), and one with every field as long as the editor allows.
const REAL_STORY = {id: 685, category: 'Travel', date: '2026-12-14',
  title: 'Storms snarl flights in Orlando, Tampa and New York, with hundreds of delays and over 100 cancellations at MCO',
  summary: 'Thunderstorms and heavy rain made Monday a rough travel day in Florida and along the East Coast. At Orlando International Airport, the FAA issued a rare winter ground stop, and FlightAware counted more than 500 delays and more than 100 cancellations. A second ground stop for Orlando-bound flights came Monday night as more storms moved through. Tampa\'s airport also had a morning ground stop, and flights headed to JFK and LaGuardia were held into the night, with average delays of more than an hour and a half.',
  unclear: 'How quickly airlines will clear the backlog, and how many more flights Tuesday\'s lingering wind will affect, isn\'t known yet.',
  sources: sources([['Spectrum News 13', 'https://mynews13.com/fl/orlando/news/2026/12/14/severe-weather'], ['The Contrail', 'https://www.thecontrail.org/east-coast'],
    ['WFLA', 'https://wfla.com/news/ground-stop']])};
const sentence = i => `Officials in the county said on Tuesday that the review of contract number ${i} would take several more weeks to finish.`;
const LONG_STORY = {id: 999999999999, category: 'CA Governor & Agencies', date: '2026-12-15',
  title: ('Lawmakers in Sacramento weigh a sweeping overhaul of the state budget process after a year of record shortfalls, ' +
    'emergency loans, contested vetoes and a long string of very public disputes between the two houses').slice(0, 200),
  summary: Array.from({length: 15}, (_, i) => sentence(i + 1)).join(' ') + '\n\nA second paragraph.',
  unclear: Array.from({length: 9}, (_, i) => `Whether item ${i + 1} of the plan survives the committee vote, and when the Assembly takes it up, isn't known.`).join(' ').slice(0, 1000),
  sources: sources(Array.from({length: 9}, (_, i) => [i ? `Outlet number ${i + 1}` : 'The Extraordinarily Long-Named Public Broadcasting Service of Greater Northern California and Southern Oregon',
    `https://www.example${i}.com/a/very/long/path`]))};

// Every <text> in a slide, with what it says and how big it's drawn.
const unescape = s => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'"})[e]);
function texts(svg) {
  const found = [...svg.matchAll(/<text x="(\d+)" y="(\d+)" font-family="Liberation (Serif|Sans)"(?: font-weight="700")? font-size="(\d+)"(?: letter-spacing="(-?[\d.]+)")?(?: text-anchor="(end)")? fill="#[0-9a-f]{6}">([^<]*)<\/text>/g)]
    .map(([, x, y, family, size, spacing, anchor, words]) => ({x: +x, y: +y, font: family === 'Serif' ? fonts.serif : fonts.sans, size: +size,
      spacing: Number(spacing || 0), end: anchor === 'end', words: unescape(words)}));
  assert.equal(found.length, svg.split('<text ').length - 1, 'every text element was read');
  return found;
}
// The words between LarkPoint's name and the footer: inside the margins, and between TOP and BOTTOM.
function assertFits(story) {
  for (const n of [1, 2, 3]) {
    const svg = slideSvg(story, n, fonts), lines = texts(svg);
    assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>') && svg.includes(`width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}"`));
    for (const t of lines) {
      const width = t.font.width(t.words, t.size, t.spacing);
      if (t.end) assert.ok(t.x - width >= LEFT, `slide ${n}: "${t.words}" starts left of the margin`);
      else assert.ok(t.x + width <= RIGHT + 0.01, `slide ${n}: "${t.words}" is ${Math.round(t.x + width - RIGHT)} px too wide`);
      if (t.y !== 104 && t.y !== 1262) assert.ok(t.y > TOP && t.y <= BOTTOM, `slide ${n}: "${t.words}" at y=${t.y}`);
    }
    // The footer: the story's address and the slide's number.
    assert.ok(lines.some(t => t.y === 1262 && t.words === `larkpointnews.com/story/${story.id}`));
    assert.ok(lines.some(t => t.y === 1262 && t.end && t.words === `${n} / 3`));
    assert.ok(lines.some(t => t.words === SLIDES[n - 1][1]), `slide ${n} has its label`);
  }
}

test('slides: only public stories are drawn or listed, the same rule as the rest of the site', () => {
  assert.equal(PUBLIC_STORY, PUBLIC);
  const worker = read('cards/src/index.js');
  assert.match(worker, /async function slideCard\(env, url, id, n\) \{\n {2}const story = await env\.DB\.prepare\(`SELECT s\.id,s\.title,s\.category,s\.date,s\.summary,s\.unclear,s\.sources FROM stories s WHERE s\.id=\? AND \$\{PUBLIC_STORY\}`\)/);
  // Cached by what it shows, whatever ?v= a visitor sends, and drawn at the slide's own width.
  assert.match(worker, /key: new Request\(`\$\{url\.origin\}\$\{slidePath\(story\.id, n\)\}\?v=\$\{slidesVersion\(story\)\}`\), keep: 2592000, width: SLIDE_WIDTH/);
  assert.match(worker, /await draw\(card\.svg, card\.width\)/);
  assert.match(worker, /fitTo: \{mode: 'width', value: width\}/);
  assert.match(read('carousel.js'), /FROM stories s\n {4}WHERE \$\{PUBLIC\} AND s\.reviewed_at>\? ORDER BY s\.reviewed_at DESC,s\.id DESC LIMIT \$\{SLIDES_SHOWN\}/);
});

test('slides: addresses are /og/slides/<story>-<1 to 3>.png and nothing else', () => {
  assert.equal(slidePath(685, 2), '/og/slides/685-2.png');
  for (const ok of ['/og/slides/1-1.png', '/og/slides/685-3.png', '/og/slides/999999999999-2.png']) assert.ok(SLIDE_PATH.test(ok), ok);
  for (const bad of ['/og/slides/0-1.png', '/og/slides/685-0.png', '/og/slides/685-4.png', '/og/slides/685.png', '/og/slides/685-1.jpg',
    '/og/slides/0685-1.png', '/og/slides/1234567890123-1.png', '/og/slides/685-1.png/x', '/og/slides/-1-1.png']) assert.ok(!SLIDE_PATH.test(bad), bad);
  assert.deepEqual(SLIDES.map(s => s[0]), ['what-happened', 'what-remains-unclear', 'sources']);
});

test('slides: every line fits, for a real story, a long one and a short one', () => {
  assertFits(REAL_STORY);
  assertFits(LONG_STORY);
  assertFits({id: 1, category: '', date: '', title: 'Storm closes schools', summary: 'Schools closed.', unclear: '', sources: '[]'});
  // A word too long for a line is split rather than drawn past the edge.
  assertFits({...REAL_STORY, title: 'Supercalifragilisticexpialidocious'.repeat(4), unclear: 'Pneumonoultramicroscopicsilicovolcanoconiosis'.repeat(3)});
  // The real story fits whole: its headline, all of "What happened", what remains unclear and its three sources.
  const all = [1, 2, 3].map(n => texts(slideSvg(REAL_STORY, n, fonts)).map(t => t.words).join(' '));
  assert.ok(all[0].startsWith('LarkPoint TRAVEL · DEC 14, 2026 Storms snarl flights'));
  assert.ok(all[0].includes('with average delays of more than an hour and a half.'));
  assert.ok(all[1].includes('WHAT REMAINS UNCLEAR') && all[1].includes('lingering wind will affect, isn\'t known yet.'));
  for (const words of ['Spectrum News 13', 'mynews13.com', 'The Contrail', 'thecontrail.org', 'WFLA', 'wfla.com', 'Every source is linked on the story page.'])
    assert.ok(all[2].includes(words), words);
  // Slides 2 and 3 repeat the headline, so each one still says what it's about when it's seen alone.
  assert.ok(all[1].includes('Storms snarl flights') && all[2].includes('Storms snarl flights'));
});

test('slides: long text keeps whole sentences, and nine sources show as four and "And 5 more sources."', () => {
  const body = textBlock(LONG_STORY.summary, fonts.serif, {height: 500, sizes: [42, 32], leading: 1.42});
  assert.equal(body.cut, true);
  assert.equal(body.size, 32);
  const kept = body.rows.flat().join(' ');
  assert.match(kept, /^Officials in the county .* to finish\.$/);
  assert.ok(!kept.includes('second paragraph'));
  assert.ok(body.height <= 500);
  // Short text is drawn at the biggest size and isn't cut.
  const short = textBlock('One line.', fonts.serif, {height: 500, sizes: [42, 32], leading: 1.42});
  assert.deepEqual([short.size, short.cut, short.rows], [42, false, [['One line.']]]);
  // Paragraphs stay apart.
  assert.equal(textBlock('First.\n\nSecond.', fonts.serif, {height: 500, sizes: [42], leading: 1.42}).rows.length, 2);
  // A first sentence too long for the space is cut at a word, with "…".
  const one = textBlock('word '.repeat(400), fonts.serif, {height: 100, sizes: [32], leading: 1.42});
  assert.ok(one.cut && one.rows.flat().at(-1).endsWith('…') && one.height <= 100);
  const third = texts(slideSvg(LONG_STORY, 3, fonts)).map(t => t.words);
  assert.ok(third.includes('And 5 more sources.'), third.join(' | '));
  assert.ok(third.some(w => w.startsWith('The Extraordinarily Long-Named') && w.endsWith('…')));
  assert.equal(third.filter(w => /^Outlet number \d$/.test(w)).length, 3);
  // A story with nothing listed says so rather than leaving a blank slide.
  const bare = {...REAL_STORY, unclear: ' ', sources: 'not json'};
  const joined = n => texts(slideSvg(bare, n, fonts)).map(t => t.words).join(' ');
  assert.ok(joined(2).includes('Nothing is listed as unclear for this story.'), joined(2));
  assert.ok(joined(3).includes('No sources are listed for this story.'), joined(3));
});

test('slides: the text is escaped and hidden characters are removed', () => {
  const story = {...REAL_STORY, title: 'Q&A: <script>alert(1)</script> "quotes" ' + RLO + 'flipped', category: 'Recalls & Safety',
    unclear: 'Whether <b>this</b> & that ' + ZWSP + 'hold isn\'t known.', sources: sources([['A&B <News>', 'https://a.example/x']])};
  const svgs = [1, 2, 3].map(n => slideSvg(story, n, fonts)).join('');
  assert.ok(!svgs.includes('<script') && !svgs.includes('<b>') && !svgs.includes('<News>'));
  assert.ok(svgs.includes('Q&amp;A:') && svgs.includes('&lt;script&gt;alert(1)&lt;/script&gt;') && svgs.includes('&quot;quotes&quot;'));
  assert.ok(svgs.includes('RECALLS &amp; SAFETY') && svgs.includes('A&amp;B &lt;News&gt;'));
  assert.ok(!svgs.includes(RLO) && !svgs.includes(ZWSP));
});

test('slides: dates, sources and the version code', () => {
  assert.equal(slideDate('2026-12-14'), 'DEC 14, 2026');
  assert.equal(slideDate('2026-01-05'), 'JAN 5, 2026');
  for (const bad of ['', null, '2026-13-01', '2026-00-10', '2026-12-00', 'Dec 14', '2026-12-14T10:00']) assert.equal(slideDate(bad), '', String(bad));
  assert.deepEqual(slideSources(sources([['AP', 'https://apnews.com/article/x'], ['Reuters', 'https://www.reuters.com/world/'], ['Press release', ''],
    ['', 'https://example.org/only-a-link'], ['Odd', 'javascript:alert(1)'], ['', '']])),
  [{name: 'AP', site: 'apnews.com'}, {name: 'Reuters', site: 'reuters.com'}, {name: 'Press release', site: ''}, {name: '', site: 'example.org'}, {name: 'Odd', site: ''}]);
  for (const bad of ['', 'nope', '{}', '"text"', 'null', '[1,"a",null]']) assert.deepEqual(slideSources(bad), [], bad);
  // A new code whenever anything on the slides changes, and only then.
  const v = slidesVersion(REAL_STORY);
  assert.match(v, /^[0-9a-z]{1,8}$/);
  assert.equal(v, slidesVersion({...REAL_STORY, id: 1, reviewed_at: 5, note: 'internal'}));
  assert.equal(v, slidesVersion({...REAL_STORY, sources: sources([['Spectrum News 13', 'https://mynews13.com/other/page', 'a note'], ['The Contrail', 'https://thecontrail.org/'],
    ['WFLA', 'https://wfla.com/']])}), 'a source\'s note and the rest of its address are not on the slides');
  for (const change of [{title: 'x'}, {category: 'Weather'}, {date: '2026-12-15'}, {summary: 'x'}, {unclear: 'x'},
    {sources: sources([['Spectrum News', 'https://mynews13.com/']])}, {sources: sources([['Spectrum News 13', 'https://spectrumnews.com/']])}])
    assert.notEqual(v, slidesVersion({...REAL_STORY, ...change}), JSON.stringify(change));
});

test('slides: each draws as a 1080 x 1350 PNG under 1 MB', async () => {
  const require = createRequire(import.meta.url);
  await initWasm(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm'))).catch(() => {});   // maybe set up by another test file
  for (const n of [1, 2, 3]) {
    const image = new Resvg(slideSvg(LONG_STORY, n, fonts), {fitTo: {mode: 'width', value: SLIDE_WIDTH},
      font: {fontBuffers: [new Uint8Array(serifBytes), new Uint8Array(sansBytes)], defaultFontFamily: 'Liberation Sans'}}).render();
    assert.deepEqual([image.width, image.height], [SLIDE_WIDTH, SLIDE_HEIGHT]);
    const png = encodePng(image.pixels, image.width, image.height);
    const view = new DataView(png.buffer, png.byteOffset);
    assert.deepEqual([view.getUint32(16), view.getUint32(20)], [SLIDE_WIDTH, SLIDE_HEIGHT]);
    assert.ok(png.length < 1024 * 1024, `slide ${n} is ${png.length} bytes`);
  }
});

test('slides: the share picture keeps its sky, now drawn by the same code as the slides', () => {
  const frame = cardFrame('');
  for (const part of ['<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">',
    '<radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="984" cy="630" r="700">', 'gradientTransform="translate(980 217) scale(448 269)"',
    '<feGaussianBlur stdDeviation="16"/>', '<rect x="800" y="0" width="400" height="630" fill="url(#s0)"/>',
    '<ellipse cx="1050" cy="315" rx="300" ry="112" transform="rotate(-24 1050 315)" fill="none" stroke="#929eda" stroke-opacity="0.27"/>',
    '<circle cx="1047" cy="312" r="140" fill="#b4a3ff" fill-opacity="0.23" filter="url(#blur)"/>', '<circle cx="1050" cy="315" r="140" fill="url(#planet)"/>',
    '<ellipse cx="1050" cy="315" rx="243" ry="70" transform="rotate(-24 1050 315)" fill="none" stroke="#b4bcf4" stroke-opacity="0.65" stroke-width="1.5"/>',
    '<text x="84" y="584" font-family="Liberation Sans" font-weight="700" font-size="24" fill="#9fa2c9">larkpointnews.com</text></svg>'])
    assert.ok(frame.includes(part), part);
});

// ---- The posts and captions (carousel.js)
const URL_685 = `${BASE}/story/685`;
test('carousel: "What we don\'t know yet" posts fit X\'s 280 and Bluesky\'s 300', () => {
  assert.equal(POST_LIMIT, 280);
  assert.equal(UNKNOWN_LABEL, "What we don't know yet");
  // Too long whole, so the headline gives way and what remains unclear stays whole.
  assert.equal(unknownPostText(REAL_STORY, URL_685), 'Storms snarl flights in Orlando, Tampa and New York, with hundreds of delays and over 100…\n\n' +
    `What we don't know yet: ${REAL_STORY.unclear}\n\nlarkpointnews.com/story/685`);
  const cases = [REAL_STORY, LONG_STORY, {title: 'Short headline', unclear: 'Short.'},
    {title: '一'.repeat(200), unclear: '二'.repeat(1000)}, {title: '🪶'.repeat(200), unclear: '🦊 fox '.repeat(150)},
    {title: 'word '.repeat(40), unclear: 'x'.repeat(1000)}, {title: 'A headline that is exactly fine', unclear: 'y'.repeat(300)}];
  for (const story of cases) {
    const text = unknownPostText(story, `${BASE}/story/123456789012`);
    assert.ok(xLength(text) <= 280, `X counts ${xLength(text)}`);
    assert.ok(graphemes(text) <= 300, `Bluesky counts ${graphemes(text)}`);
    assert.ok(postCount(text) <= POST_LIMIT);
    assert.match(text, /\n\nWhat we don't know yet: .+\n\nlarkpointnews\.com\/story\/123456789012$/s);
    assert.ok(!text.includes('#'), 'no hashtags');
  }
  // What remains unclear stays whole when the headline can give way; a short post is left as it is.
  for (const story of [REAL_STORY, {...REAL_STORY, title: 'x '.repeat(100)}]) assert.ok(unknownPostText(story, URL_685).includes(REAL_STORY.unclear));
  assert.equal(unknownPostText({title: 'Short headline', unclear: 'Short.'}, URL_685), 'Short headline\n\nWhat we don\'t know yet: Short.\n\nlarkpointnews.com/story/685');
  // The headline keeps up to 70 characters (cut at a word, so a little less), then what remains unclear gives way.
  const long = unknownPostText(LONG_STORY, URL_685), head = long.split('\n\n')[0];
  assert.ok(head.length > 50 && head.length <= 70 && head.endsWith('…') && LONG_STORY.title.startsWith(head.slice(0, -1)), head);
  assert.ok(long.split('\n\n')[1].endsWith('…') && !long.split('\n\n')[1].endsWith(' …'));
  // Nothing listed as unclear: no post. Line breaks and hidden characters in the story text don't reach it.
  assert.equal(unknownPostText({...REAL_STORY, unclear: '  '}, URL_685), '');
  assert.equal(unknownPostText({title: 'Two\nlines ' + RLO + 'flip', unclear: 'One\n\ntwo'}, URL_685), 'Two lines flip\n\nWhat we don\'t know yet: One two\n\nlarkpointnews.com/story/685');
});

test('carousel: captions credit the sources and fit Threads\' 500', () => {
  assert.equal(CAPTION_LIMIT, 500);
  assert.equal(captionText(REAL_STORY, URL_685), `${REAL_STORY.title}\n\nWhat happened, what remains unclear and the sources, in three slides. ` +
    'Sources: Spectrum News 13, The Contrail and WFLA.\n\nThe full story, with a link to every source: larkpointnews.com/story/685');
  assert.ok(captionText({...REAL_STORY, sources: sources([['AP', 'https://apnews.com/']])}, URL_685).includes('Sources: AP.\n\n'));
  assert.ok(captionText({...REAL_STORY, sources: sources([['AP', 'https://apnews.com/'], ['AP', 'https://apnews.com/b'], ['CNN', 'https://cnn.com/']])}, URL_685)
    .includes('Sources: AP and CNN.'), 'each name once');
  assert.ok(captionText(LONG_STORY, URL_685).includes(', Outlet number 2, Outlet number 3 and 6 more.'));
  assert.ok(!captionText({...REAL_STORY, sources: '[]'}, URL_685).includes('Sources:'));
  for (const story of [REAL_STORY, LONG_STORY, {...LONG_STORY, sources: sources(Array.from({length: 4}, (_, i) => ['N'.repeat(120) + i, '']))},
    {...LONG_STORY, title: '🪶'.repeat(200)}]) {
    const caption = captionText(story, `${BASE}/story/123456789012`);
    assert.ok(graphemes(caption) <= CAPTION_LIMIT, `${graphemes(caption)} graphemes`);
    assert.ok(caption.endsWith('larkpointnews.com/story/123456789012') && !caption.includes('#'));
  }
});

// ---- Review → Slides (slidesView), on an in-memory database
function database() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec('DELETE FROM stories');
  return db;
}
function d1(db) {
  const plain = r => r ? {...r} : null;
  const stmt = (sql, args = []) => ({sql, args, bind: (...a) => stmt(sql, a),
    first: async () => plain(db.prepare(sql).get(...args)),
    all: async () => ({results: db.prepare(sql).all(...args).map(plain)})});
  return {prepare: sql => stmt(sql)};
}
test('carousel: Review → Slides lists public stories from the last 3 days, newest first, with their slides and posts', async () => {
  const db = database();
  const add = (id, {reviewed = REAL - 3600, status = 'published', removed = 0, expires = REAL + 86400, unclear = 'Unclear part.'} = {}) =>
    db.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,reviewed_at,created_at,removed,expires_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, 'Tech', `Story ${id} headline`, '2026-12-14', `What happened in ${id}.`, unclear,
      sources([['AP', 'https://apnews.com/x']]), status, reviewed, reviewed, removed, expires);
  add(1); add(2, {reviewed: REAL - 60}); add(3, {status: 'pending'}); add(4, {removed: 1}); add(5, {expires: REAL - 1});
  add(6, {reviewed: REAL - SLIDE_DAYS * 86400 - 60}); add(7, {status: 'rejected'}); add(8, {reviewed: REAL - 120, unclear: ''});
  const view = await slidesView({DB: d1(db)}, {base: BASE, t: REAL});
  assert.equal(view.days, 3);
  assert.deepEqual(view.stories.map(s => s.id), [2, 8, 1]);
  const s = view.stories[0], v = slidesVersion({...db.prepare('SELECT * FROM stories WHERE id=2').get()});
  assert.deepEqual(s.slides, [
    {src: `/og/slides/2-1.png?v=${v}`, file: 'larkpoint-2-1-what-happened.png'},
    {src: `/og/slides/2-2.png?v=${v}`, file: 'larkpoint-2-2-what-remains-unclear.png'},
    {src: `/og/slides/2-3.png?v=${v}`, file: 'larkpoint-2-3-sources.png'}]);
  assert.equal(s.url, `${BASE}/story/2`);
  assert.equal(s.unknown, 'Story 2 headline\n\nWhat we don\'t know yet: Unclear part.\n\nlarkpointnews.com/story/2');
  assert.ok(s.caption.startsWith('Story 2 headline\n\n') && s.caption.includes('Sources: AP.'));
  assert.equal(view.stories[1].unknown, '', 'nothing unclear, no post');
  // At most SLIDES_SHOWN, newest first.
  for (let i = 0; i < 30; i++) add(100 + i, {reviewed: REAL - 1000 - i});
  const many = await slidesView({DB: d1(db)}, {base: BASE, t: REAL});
  assert.equal(many.stories.length, SLIDES_SHOWN);
  assert.deepEqual(many.stories.slice(0, 4).map(s => s.id), [2, 8, 100, 101]);
});

test('carousel: Review → Slides is admin only, posts nothing and marks nothing', () => {
  const worker = read('worker.js');
  const queue = worker.slice(worker.indexOf('async function queue(env,session,url) {'));
  assert.match(queue, /^async function queue\(env,session,url\) \{\n {2}if\(!session\) return error\('Please sign in\.',401\);\n {2}if\(!session\.admin\) return error\('Unlock admin access first\.',403\);/);
  assert.ok(queue.includes("if(area==='slides') return json({area,counts,total:0,...await slidesView(env,{base:siteBase(env,url),t:now()})});"));
  const app = read('public/app.js');
  assert.ok(app.includes("['bluesky','Post to Bluesky'],['discord','Post to Discord'],['slides','Slides'],"));
  assert.match(app, /const UNCOUNTED_AREAS = \[[^\]]*'slides'/);
  assert.ok(app.includes("else if (area === 'slides') slidesArea(page,data);"));
  const start = app.indexOf('// Review → Slides'), end = app.indexOf('const FEEDBACK_LANG_NAMES');
  assert.ok(start > app.indexOf('// Review → Post to Bluesky') && end > start);
  const area = app.slice(start, end);
  // No marks and no writes: no API call at all, and nothing like the X cards' "Already posted".
  assert.doesNotMatch(area, /\bapi\(|Already posted|\bxpost\b|xdraft|Mark as posted/);
  // It fetches only the slides it lists, and opens only X's and Bluesky's own composers.
  assert.deepEqual([...area.matchAll(/fetch\(([^)]*)\)/g)].map(m => m[1]), ['slide.src']);
  assert.ok(area.includes('X_INTENT + encodeURIComponent(words)') && area.includes('BSKY_INTENT + encodeURIComponent(words)'));
});
