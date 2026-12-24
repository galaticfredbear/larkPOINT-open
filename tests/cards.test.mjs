import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {initWasm, Resvg} from '@resvg/resvg-wasm';
import {fontMetrics} from '../cards/src/metrics.js';
import {PUBLIC_STORY, WIDTH, HEIGHT, cardSvg, cardVersion, headlineLayout, shorten, wrap} from '../cards/src/card.js';
import {encodePng, opaque} from '../cards/src/png.js';
import {inflateSync} from 'node:zlib';
import {PUBLIC} from '../readers.js';
import {YEAR_CARD_PATH, YEAR_KEY, COLUMN, GAP, LABEL, LABEL_SPACING, yearCardReady, yearCardSvg, yearCardVersion} from '../cards/src/yearcard.js';
import {YEAR_KEY as KEPT_YEAR} from '../yearinfeathers.js';

const serifBytes = readFileSync(new URL('../cards/fonts/LiberationSerif-Regular.ttf', import.meta.url));
const sansBytes = readFileSync(new URL('../cards/fonts/LiberationSans-Bold.ttf', import.meta.url));
const fonts = {serif: fontMetrics(serifBytes), sans: fontMetrics(sansBytes)};

test('cards: only public stories get a picture, the same rule as the rest of the site', () => {
  assert.equal(PUBLIC_STORY, PUBLIC);
});

test('cards: character widths come from the font files', () => {
  assert.equal(fonts.serif.unitsPerEm, 2048);
  assert.equal(fonts.sans.unitsPerEm, 2048);
  assert.ok(fonts.serif.has('A') && fonts.serif.has('é') && fonts.serif.has('’'));
  assert.ok(!fonts.serif.has('😀'));
  // A capital M is wider than a lower-case i, and twice the text is twice as wide.
  assert.ok(fonts.serif.width('M', 100) > fonts.serif.width('i', 100) * 2);
  assert.equal(fonts.serif.width('abcabc', 50), fonts.serif.width('abc', 50) * 2);
  // Letter spacing adds a fixed amount per character.
  assert.equal(fonts.sans.width('LARK', 24, 4), fonts.sans.width('LARK', 24) + 16);
  // Characters the font lacks still take up room.
  assert.ok(fonts.serif.width('😀', 50) > 10);
});

test('cards: headlines wrap into lines that fit', () => {
  const measure = s => fonts.serif.width(s, 50);
  const lines = wrap('The Senate approved the bill 52-48 on Thursday after a long debate over road repairs', measure, 400);
  assert.ok(lines.length > 1);
  for (const line of lines) assert.ok(measure(line) <= 400, line);
  assert.equal(lines.join(' '), 'The Senate approved the bill 52-48 on Thursday after a long debate over road repairs');
  // A word too long for a line is split.
  const long = wrap('Supercalifragilisticexpialidocious'.repeat(3), measure, 300);
  assert.ok(long.length > 1);
  for (const line of long) assert.ok(measure(line) <= 300, line);
  assert.deepEqual(wrap('  ', measure, 300), []);
  assert.equal(shorten('Officials said the vote would happen,', s => s.length * 10, 200), 'Officials said the…');
});

test('cards: short headlines are big, long ones get smaller and end with …', () => {
  const short = headlineLayout('Storm closes schools', fonts.serif);
  assert.equal(short.size, 72);
  assert.equal(short.lines.length, 1);
  const medium = headlineLayout('FDA expands recall of frozen berries sold at Costco and Trader Joe’s over hepatitis A risk', fonts.serif);
  assert.ok(medium.size < 72 && medium.lines.length <= 4 && !medium.shortened);
  const huge = headlineLayout('word '.repeat(80).trim(), fonts.serif);
  assert.equal(huge.size, 44);
  assert.equal(huge.lines.length, 5);
  assert.ok(huge.shortened && huge.lines[4].endsWith('…'));
  for (const layout of [short, medium, huge]) {
    for (const line of layout.lines) assert.ok(fonts.serif.width(line, layout.size, layout.size * -0.015) <= 700, line);
  }
});

test('cards: the picture text is escaped and hidden characters are removed', () => {
  const svg = cardSvg({title: 'Q&A: <script>alert(1)</script> "quotes" \u202eflipped', category: 'Recalls & Safety'}, fonts);
  assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'));
  assert.ok(!svg.includes('<script'));
  assert.ok(svg.includes('Q&amp;A:') && svg.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(svg.includes('&quot;quotes&quot;'));
  assert.ok(svg.includes('RECALLS &amp; SAFETY'));
  assert.ok(!svg.includes('\u202e'));
  assert.ok(svg.includes(`width="${WIDTH}" height="${HEIGHT}"`));
  // No tag: no empty tag line.
  assert.ok(!cardSvg({title: 'Plain', category: null}, fonts).includes('fill="#c9baff"'));
});

test('cards: the version changes only when the picture would', () => {
  const story = {id: 5, title: 'Storm closes schools', category: 'Weather', corrected_at: null};
  assert.equal(cardVersion(story), cardVersion({...story, id: 6, corrected_at: 123}));
  assert.notEqual(cardVersion(story), cardVersion({...story, title: 'Storm closes all schools'}));
  assert.notEqual(cardVersion(story), cardVersion({...story, category: 'Local'}));
  assert.match(cardVersion(story), /^[0-9a-z]{1,8}$/);
});

test('cards: the picture draws as a 1200 x 630 PNG', async () => {
  const require = createRequire(import.meta.url);
  await initWasm(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
  const svg = cardSvg({title: 'FDA expands recall of frozen berries sold at Costco and Trader Joe’s over hepatitis A risk', category: 'Recalls & Safety'}, fonts);
  const resvg = new Resvg(svg, {fitTo: {mode: 'width', value: WIDTH},
    font: {fontBuffers: [new Uint8Array(serifBytes), new Uint8Array(sansBytes)], defaultFontFamily: 'Liberation Sans'}});
  const png = resvg.render().asPng();
  assert.deepEqual([...png.slice(1, 4)], [...Buffer.from('PNG')]);
  const view = new DataView(png.buffer, png.byteOffset);
  assert.equal(view.getUint32(16), 1200);
  assert.equal(view.getUint32(20), 630);
  assert.ok(png.length < 1024 * 1024, `PNG is ${png.length} bytes`);
});

// Reads an 8-bit RGB or RGBA PNG back into RGB pixels (enough of a decoder to compare two encoders).
function decodeRgb(png) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let at = 8, width = 0, height = 0, channels = 0;
  const idat = [];
  while (at < png.length) {
    const length = view.getUint32(at), type = String.fromCharCode(...png.subarray(at + 4, at + 8)), data = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') { width = view.getUint32(at + 8); height = view.getUint32(at + 12); channels = {2: 3, 6: 4}[data[9]]; assert.equal(data[8], 8); }
    if (type === 'IDAT') idat.push(data);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat)), stride = width * channels, rows = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x], a = x >= channels ? rows[y * stride + x - channels] : 0;
      const b = y ? rows[(y - 1) * stride + x] : 0, c = y && x >= channels ? rows[(y - 1) * stride + x - channels] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      rows[y * stride + x] = (v + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]) & 0xff;
    }
  }
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; j < rgb.length; i += channels, j += 3) rgb.set(rows.subarray(i, i + 3), j);
  return {width, height, channels, rgb};
}

test('cards: the smaller PNG has exactly the same pixels as resvg\'s', async () => {
  const require = createRequire(import.meta.url);
  await initWasm(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm'))).catch(() => {});
  const svg = cardSvg({title: 'Flu surges after Thanksgiving: 30 jurisdictions now report high or very high activity', category: 'Health'}, fonts);
  const resvg = new Resvg(svg, {fitTo: {mode: 'width', value: WIDTH},
    font: {fontBuffers: [new Uint8Array(serifBytes), new Uint8Array(sansBytes)], defaultFontFamily: 'Liberation Sans'}});
  const image = resvg.render();
  const pixels = image.pixels, theirs = image.asPng();
  assert.ok(opaque(pixels), 'cards are fully opaque');
  const started = performance.now();
  const ours = encodePng(pixels, image.width, image.height);
  const ms = Math.round(performance.now() - started);
  const a = decodeRgb(theirs), b = decodeRgb(ours);
  assert.deepEqual([b.width, b.height, b.channels], [WIDTH, HEIGHT, 3]);
  assert.ok(Buffer.from(a.rgb).equals(Buffer.from(b.rgb)), 'same pixels');
  assert.ok(ours.length < theirs.length * 0.7, `${ours.length} bytes vs ${theirs.length}`);
  assert.ok(ms < 3000, `encoding took ${ms} ms`);
  assert.throws(() => encodePng(new Uint8Array([1, 2, 3, 128]), 1, 1), /opaque/);
  console.log(`# card PNG: ${theirs.length} → ${ours.length} bytes in ${ms} ms`);
});

test('cards: the Year in Feathers picture shows three totals that fit, from the kept numbers only', async () => {
  assert.equal(YEAR_CARD_PATH, '/og/year/2026.png');
  assert.equal(YEAR_KEY, KEPT_YEAR, 'the picture reads the copy yearinfeathers.js keeps');
  const year = {year: 2026, stories: 812, sources: 2460, languages: 4, final: false};
  // A new address whenever a number on the picture changes, and only then.
  assert.equal(yearCardVersion(year), yearCardVersion({...year, final: true, outlets: 99}));
  assert.notEqual(yearCardVersion(year), yearCardVersion({...year, stories: 813}));
  assert.notEqual(yearCardVersion(year), yearCardVersion({...year, sources: 2461}));
  // Only a copy of this year with whole numbers is drawn; anything else gets the site-wide picture.
  assert.equal(yearCardReady(year), true);
  for (const bad of [null, {}, {...year, year: 2025}, {...year, stories: '812'}, {...year, sources: -1}, {...year, languages: 1.5}])
    assert.equal(yearCardReady(bad), false, JSON.stringify(bad));
  // The three columns stay left of the planet's ring, and every number and label fits its column.
  assert.ok(84 + 2 * (COLUMN + GAP) + COLUMN <= 770);
  for (const numbers of [year, {...year, stories: 0, sources: 0}, {...year, stories: 123456, sources: 9876543}]) {
    const svg = yearCardSvg(numbers, fonts);
    const size = Number(svg.match(/<text x="84" y="420" font-family="Liberation Serif" font-size="(\d+)"/)[1]);
    for (const n of [numbers.stories, numbers.sources, numbers.languages]) assert.ok(fonts.serif.width(n.toLocaleString('en-US'), size) <= COLUMN, `${n} at ${size}`);
    for (const label of ['STORIES', 'SOURCES', 'LANGUAGES']) {
      assert.ok(svg.includes(`>${label}</text>`));
      assert.ok(fonts.sans.width(label, LABEL, LABEL_SPACING) <= COLUMN, label);
    }
    assert.ok(svg.includes('>YEAR IN FEATHERS</text>') && svg.includes('>Our 2026 in numbers</text>') && svg.includes('>larkpointnews.com/year/2026</text>'));
  }
  // Nothing before the page appears: the image Worker checks the time before it reads anything.
  const worker = readFileSync(new URL('../cards/src/index.js', import.meta.url), 'utf8');
  assert.match(worker, /async function yearCard\(env, url\) \{\n  if \(Date\.now\(\) \/ 1000 < YEAR_REVEAL\) return null;/);
  // It draws as a 1200 x 630 PNG.
  const require = createRequire(import.meta.url);
  await initWasm(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm'))).catch(() => {});   // already set up by an earlier test
  const png = new Resvg(yearCardSvg(year, fonts), {fitTo: {mode: 'width', value: WIDTH},
    font: {fontBuffers: [new Uint8Array(serifBytes), new Uint8Array(sansBytes)], defaultFontFamily: 'Liberation Sans'}}).render().asPng();
  const view = new DataView(png.buffer, png.byteOffset);
  assert.deepEqual([view.getUint32(16), view.getUint32(20)], [WIDTH, HEIGHT]);
});
