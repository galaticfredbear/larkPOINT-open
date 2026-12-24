// The share image for one story (1200 x 630, the size link previews use): LarkPoint's name, the story's tag and its
// headline, in the same look as the site-wide /og-card.jpg. This file only builds the picture as SVG text; index.js
// turns it into a PNG. No reader data is involved: only a public story's title and tag.

// The same condition as PUBLIC in readers.js (a test checks they match): published, not removed, not expired.
export const PUBLIC_STORY = "s.status='published' AND s.removed=0 AND s.expires_at>unixepoch() AND (s.reviewed_at IS NULL OR s.reviewed_at<=unixepoch())";

// Change this when the picture's design changes, so every story gets a fresh image address.
const DESIGN = '2';   // 2: smaller PNG encoding, same picture
export const WIDTH = 1200, HEIGHT = 630;

// A short code that changes whenever the picture would change. The story page adds it to the image address (?v=) so
// link previews pick up an edited headline, and the image Worker uses it to name its cached copy.
export const cardVersion = story => hash(`${DESIGN}\n${story.title}\n${story.category}`);
// A short code for a text (FNV-1a, in base 36).
export function hash(text) {
  let h = 0x811c9dc5;
  for (const char of text) {
    h ^= char.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

export const escape = text => text.replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
export const clean = text => String(text ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ')
  .replace(/\s+/g, ' ').trim();
const TRIM_END = /[\s,;:.–—-]+$/;

// Break text into lines no wider than max. A word too long for a whole line is split.
export function wrap(text, measure, max) {
  const lines = [];
  let line = '';
  for (let word of clean(text).split(' ').filter(Boolean)) {
    const joined = line ? line + ' ' + word : word;
    if (measure(joined) <= max) { line = joined; continue; }
    if (line) lines.push(line);
    while (measure(word) > max && word.length > 1) {
      let cut = word.length - 1;
      while (cut > 1 && measure(word.slice(0, cut)) > max) cut--;
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    line = word;
  }
  if (line) lines.push(line);
  return lines;
}

// Shorten one line until it fits with "…" after it.
export function shorten(line, measure, max) {
  let s = line.replace(TRIM_END, '');
  while (s && measure(s + '…') > max) {
    const space = s.lastIndexOf(' ');
    s = (space > 0 ? s.slice(0, space) : s.slice(0, -1)).replace(TRIM_END, '');
  }
  return s + '…';
}

// Headline sizes, biggest first, each with the most lines it may take. The last one is used with "…" when even that
// is not enough.
const SIZES = [[72, 2], [64, 3], [56, 3], [50, 4], [44, 5]];
const HEADLINE_WIDTH = 700, HEADLINE_SPACING = -0.015, LINE_HEIGHT = 1.14;

// The narrowest width that keeps the same number of lines, so the lines come out about even (no single word left
// alone on the last line).
function balance(title, measure, lines) {
  // Never narrower than the longest word, so no word gets split to even things out.
  const widest = Math.max(...clean(title).split(' ').map(measure));
  if (lines.length < 2 || widest > HEADLINE_WIDTH) return lines;
  let low = Math.max(HEADLINE_WIDTH / 2, widest) - 1, high = HEADLINE_WIDTH;
  while (high - low > 2) {
    const mid = (low + high) / 2;
    if (wrap(title, measure, mid).length <= lines.length) high = mid; else low = mid;
  }
  return wrap(title, measure, high);
}

export function headlineLayout(title, serif) {
  for (const [size, most] of SIZES) {
    const measure = s => serif.width(s, size, size * HEADLINE_SPACING);
    const lines = wrap(title, measure, HEADLINE_WIDTH);
    if (lines.length <= most) return {size, lines: balance(title, measure, lines)};
    if (size === SIZES[SIZES.length - 1][0]) {
      const kept = lines.slice(0, most);
      kept[most - 1] = shorten(kept[most - 1], measure, HEADLINE_WIDTH);
      return {size, lines: kept, shortened: true};
    }
  }
}

// Stars: the same four repeating dot grids as the site-wide card, over the right side of the picture.
const STARS = [[97, 87, 0.10, 0.26, 1.6], [147, 129, 0.70, 0.15, 1.2], [113, 151, 0.93, 0.69, 1.8], [67, 109, 0.32, 0.77, 1.2]];
const SKY_LEFT = 800;
const BIRD = [[0, 15], [53, 40], [85, 8], [97, 10], [100, 18], [93, 20], [75, 58], [61, 66], [23, 100], [44, 61], [16, 45]];

export function cardSvg(story, fonts) {
  const {size, lines} = headlineLayout(story.title, fonts.serif);
  const lineHeight = Math.round(size * LINE_HEIGHT);

  const tagSize = 24, tagSpacing = tagSize * 0.16;
  let tag = clean(story.category).toUpperCase();
  const tagMeasure = s => fonts.sans.width(s, tagSize, tagSpacing);
  if (tag && tagMeasure(tag) > HEADLINE_WIDTH) tag = shorten(tag, tagMeasure, HEADLINE_WIDTH);

  // The tag and headline sit together, centered in the space between the name at the top and the address at the bottom.
  const top = 150, bottom = 535;
  const block = (tag ? tagSize + 30 : 0) + lines.length * lineHeight;
  const start = Math.round(top + Math.max(0, (bottom - top - block) / 2));
  const tagBaseline = start + tagSize;
  const firstBaseline = (tag ? tagBaseline + 30 : start) + Math.round(size * 0.9);

  const headline = lines.map((line, i) =>
    `<text x="84" y="${firstBaseline + i * lineHeight}" font-family="Liberation Serif" font-size="${size}" ` +
    `letter-spacing="${(size * HEADLINE_SPACING).toFixed(2)}" fill="#f4f4fe">${escape(line)}</text>`).join('');
  return cardFrame((tag ? `<text x="84" y="${tagBaseline}" font-family="Liberation Sans" font-weight="700" font-size="${tagSize}" ` +
    `letter-spacing="${tagSpacing.toFixed(2)}" fill="#c9baff">${escape(tag)}</text>` : '') + headline);
}

// Everything around a picture's own words: the night sky, the planet, the bird, LarkPoint's name at the top and the
// site's address at the bottom. `content` is SVG for the space between them (x from 84, y from about 150 to 535).
export function cardFrame(content, address = 'larkpointnews.com') {
  return nightSky(WIDTH, HEIGHT, {skyLeft: SKY_LEFT, planet: [1050, 315, 1], glow: [984, 630, 700]}) + content +
    `<text x="84" y="584" font-family="Liberation Sans" font-weight="700" font-size="24" fill="#9fa2c9">${escape(address)}</text>` +
    '</svg>';
}

// A number with at most one decimal place: 1050 → "1050", 78.4 → "78.4".
const num = value => String(Math.round(value * 10) / 10);

// The opening <svg> tag and the night sky of every picture, at any size: the background and its glow (centered at
// glow's x and y, with its radius), stars right of skyLeft and above skyBottom, the ringed planet centered at the
// planet's x and y at a scale (1 is the share picture's), and the bird and LarkPoint's name at the top left. The caller
// adds its words and the closing </svg>.
export function nightSky(width, height, {skyLeft, skyBottom = height, planet: [cx, cy, k], glow: [gx, gy, gr]}) {
  const bird = BIRD.map(([x, y]) => `${(x * 0.6).toFixed(1)},${(y * 0.565).toFixed(1)}`).join(' ');
  const patterns = STARS.map(([w, h, x, y, r], i) =>
    `<pattern id="s${i}" patternUnits="userSpaceOnUse" x="${skyLeft}" y="0" width="${w}" height="${h}">` +
    `<circle cx="${(w * x).toFixed(1)}" cy="${(h * y).toFixed(1)}" r="${r}" fill="#eee"/></pattern>`).join('');
  const sky = STARS.map((_, i) => `<rect x="${skyLeft}" y="0" width="${width - skyLeft}" height="${skyBottom}" fill="url(#s${i})"/>`).join('');
  const ring = (rx, ry, stroke) => `<ellipse cx="${num(cx)}" cy="${num(cy)}" rx="${num(rx * k)}" ry="${num(ry * k)}" ` +
    `transform="rotate(-24 ${num(cx)} ${num(cy)})" fill="none" ${stroke}/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    '<defs>' +
    '<linearGradient id="bg" x1="0" y1="0.2" x2="1" y2="0.8"><stop offset="0" stop-color="#15172e"/>' +
    '<stop offset="0.7" stop-color="#1d1f44"/><stop offset="1" stop-color="#2b2a53"/></linearGradient>' +
    `<radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="${num(gx)}" cy="${num(gy)}" r="${num(gr)}">` +
    '<stop offset="0" stop-color="#39346d"/><stop offset="0.55" stop-color="#39346d" stop-opacity="0"/></radialGradient>' +
    '<radialGradient id="planet" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" ' +
    `gradientTransform="translate(${num(cx - 70 * k)} ${num(cy - 98 * k)}) scale(${num(448 * k)} ${num(269 * k)})">` +
    '<stop offset="0" stop-color="#e5d5ff"/><stop offset="0.26" stop-color="#988add"/><stop offset="0.46" stop-color="#615a9d"/>' +
    '<stop offset="0.69" stop-color="#313054"/><stop offset="0.89" stop-color="#1f203d"/></radialGradient>' +
    '<linearGradient id="bird" x1="0.18" y1="0.12" x2="0.82" y2="0.88"><stop offset="0" stop-color="#f5e8ff"/>' +
    '<stop offset="0.63" stop-color="#a892ff"/><stop offset="1" stop-color="#8bd9ff"/></linearGradient>' +
    `<filter id="blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${num(16 * k)}"/></filter>` +
    patterns + '</defs>' +
    `<rect width="${width}" height="${height}" fill="url(#bg)"/><rect width="${width}" height="${height}" fill="url(#glow)"/>` +
    sky +
    ring(300, 112, 'stroke="#929eda" stroke-opacity="0.27"') +
    `<circle cx="${num(cx - 3 * k)}" cy="${num(cy - 3 * k)}" r="${num(140 * k)}" fill="#b4a3ff" fill-opacity="0.23" filter="url(#blur)"/>` +
    `<circle cx="${num(cx)}" cy="${num(cy)}" r="${num(140 * k)}" fill="url(#planet)"/>` +
    ring(243, 70, 'stroke="#b4bcf4" stroke-opacity="0.65" stroke-width="1.5"') +
    `<g transform="translate(84 62)"><polygon points="${bird}" fill="url(#bird)"/></g>` +
    '<text x="158" y="104" font-family="Liberation Sans" font-weight="700" font-size="48" letter-spacing="-2.4" fill="#f4f4fe">LarkPoint</text>';
}
