// LarkPoint's tall story slides: three 1080 x 1350 pictures per public story (the 4:5 size Instagram, Threads, TikTok
// photo posts and Facebook show whole), which the owner downloads in Review → Slides and posts by hand:
//   1  What happened: the tag and date, the headline and "What happened" (as many whole sentences as fit)
//   2  What remains unclear
//   3  Sources: who reported it, with the site each link is on
// Like the share picture (card.js), a slide is built from a public story's own text only, never anything about a reader,
// in the same night-sky look. This file only builds the SVG text; index.js turns it into a PNG. English only: the fonts
// have no Chinese characters.
import {sentencesUpTo} from '../../brief.js';
import {paragraphList} from '../../public/reading.js';
import {clean, escape, hash, nightSky, shorten, wrap} from './card.js';

export const SLIDE_WIDTH = 1080, SLIDE_HEIGHT = 1350;
// Each slide's file name part and the label at its top.
export const SLIDES = [['what-happened', 'WHAT HAPPENED'], ['what-remains-unclear', 'WHAT REMAINS UNCLEAR'], ['sources', 'SOURCES']];
export const SLIDE_PATH = /^\/og\/slides\/([1-9]\d{0,11})-([1-3])\.png$/;
export const slidePath = (id, n) => `/og/slides/${id}-${n}.png`;

// Change this when the slides' design changes, so every story gets fresh slide addresses.
const SLIDES_DESIGN = '1';
// A short code that changes whenever any of a story's slides would. Review adds it to the slide addresses (?v=), so an
// edited story's slides are drawn again, and the image Worker names its cached copies with it.
export const slidesVersion = story => hash([SLIDES_DESIGN, story.title, story.category, story.date, story.summary, story.unclear,
  ...slideSources(story.sources).map(s => `${s.name}\t${s.site}`)].join('\n'));

// The sources a slide lists, from the story's JSON list: each one's name and the site its link is on ("apnews.com").
export function slideSources(text) {
  let list;
  try { list = JSON.parse(text || '[]'); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.filter(s => s && typeof s === 'object').map(s => {
    let site = '';
    try {
      const u = new URL(String(s.url || ''));
      if (u.protocol === 'https:' || u.protocol === 'http:') site = u.hostname.replace(/^www\./, '');
    } catch { /* no link: the name alone */ }
    return {name: clean(s.name).slice(0, 120), site};
  }).filter(s => s.name || s.site);
}

// "2026-12-14" → "DEC 14, 2026" (the story's own date, as the site shows it), or '' for anything else.
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export function slideDate(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? ''));
  return m && m[2] >= 1 && m[2] <= 12 && m[3] >= 1 && m[3] <= 31 ? `${MONTHS[m[2] - 1]} ${Number(m[3])}, ${m[1]}` : '';
}

// Where things go. Words run from LEFT to RIGHT, and from TOP down to BOTTOM, between LarkPoint's name and the address.
export const LEFT = 84, RIGHT = SLIDE_WIDTH - 84, TEXT_WIDTH = RIGHT - LEFT, TOP = 300, BOTTOM = 1170;
const RULE = 1200, FOOT = 1262, LABEL = 26, LABEL_SPACING = LABEL * 0.16;
const SKY = {skyLeft: 540, skyBottom: 300, planet: [900, 165, 0.7], glow: [880, SLIDE_HEIGHT, 900]};
const COLOR = {white: '#f4f4fe', soft: '#dcdcf3', dim: '#b9bbe0', label: '#c9baff', address: '#9fa2c9', rule: '#34366a'};
const FAMILY = {serif: 'Liberation Serif', sans: 'Liberation Sans'};

function text(x, y, words, {font = 'serif', size, fill, spacing = 0, anchor = ''}) {
  return `<text x="${x}" y="${y}" font-family="${FAMILY[font]}"${font === 'sans' ? ' font-weight="700"' : ''} font-size="${size}"` +
    (spacing ? ` letter-spacing="${spacing.toFixed(2)}"` : '') + (anchor ? ` text-anchor="${anchor}"` : '') + ` fill="${fill}">${escape(words)}</text>`;
}

// Text laid out in paragraphs at the biggest of `sizes` (font sizes, biggest first) at which it fits `height`. At the
// smallest size, text still too long keeps its whole paragraphs that fit and then as many whole sentences of the next as
// fit (or, if not even one, words ending with "…"); `cut` says so. tracking is letter spacing as a share of the size.
export function textBlock(words, font, {width = TEXT_WIDTH, height, sizes, leading, tracking = 0}) {
  const paragraphs = paragraphList(words).map(clean).filter(Boolean);
  const layout = (list, size) => {
    const spacing = size * tracking, measure = s => font.width(s, size, spacing);
    const lineHeight = Math.round(size * leading), gap = Math.round(size * 0.55);
    const rows = list.map(p => wrap(p, measure, width));
    const lines = rows.reduce((n, r) => n + r.length, 0);
    return {size, spacing, lineHeight, gap, rows, height: lines * lineHeight + Math.max(0, rows.length - 1) * gap, cut: false};
  };
  for (const size of sizes) {
    const fits = layout(paragraphs, size);
    if (fits.height <= height) return fits;
  }
  const size = sizes[sizes.length - 1], kept = [];
  for (const p of paragraphs) {
    if (layout([...kept, p], size).height <= height) { kept.push(p); continue; }
    // The most characters whose whole sentences (sentencesUpTo) still fit: more characters never make it shorter.
    let low = 1, high = p.length, part = '';
    while (low <= high) {
      const mid = (low + high) >> 1, s = sentencesUpTo(p, mid);
      if (layout([...kept, s], size).height <= height) { part = s; low = mid + 1; } else high = mid - 1;
    }
    if (/[\p{L}\p{N}]/u.test(part)) kept.push(part);
    break;
  }
  return {...layout(kept, size), cut: true};
}

// SVG for a laid-out block whose top is at `top`: each line's capitals sit about in the middle of its line.
function drawn(block, top, style) {
  let y = top, out = '';
  block.rows.forEach((lines, i) => {
    if (i) y += block.gap;
    for (const line of lines) {
      out += text(LEFT, Math.round(y + block.lineHeight / 2 + block.size * 0.33), line, {...style, size: block.size, spacing: block.spacing});
      y += block.lineHeight;
    }
  });
  return out;
}

// A small capital label ("WHAT HAPPENED") whose top is at `top`, shortened to one line.
function label(words, top, fonts) {
  const measure = s => fonts.sans.width(s, LABEL, LABEL_SPACING);
  const line = measure(words) > TEXT_WIDTH ? shorten(words, measure, TEXT_WIDTH) : words;
  return text(LEFT, top + LABEL, line, {font: 'sans', size: LABEL, fill: COLOR.label, spacing: LABEL_SPACING});
}
const LABEL_ROOM = LABEL + 28;   // a label and the space under it

// The headline again, small, on slides 2 and 3: a slide seen on its own still says what it's about.
const reminder = (story, fonts) => textBlock(story.title, fonts.serif, {height: 3 * 44, sizes: [34], leading: 1.3});

function happened(story, fonts) {
  const tag = [clean(story.category).toUpperCase(), slideDate(story.date)].filter(Boolean).join(' · ');
  let y = TOP, out = '';
  if (tag) { out += label(tag, y, fonts); y += LABEL_ROOM; }
  const head = textBlock(story.title, fonts.serif, {height: 290, sizes: [66, 58, 52, 46], leading: 1.14, tracking: -0.015});
  out += drawn(head, y, {fill: COLOR.white});
  y += head.height + 46;
  out += label(SLIDES[0][1], y, fonts);
  y += LABEL_ROOM;
  const body = textBlock(story.summary, fonts.serif, {height: BOTTOM - y, sizes: [42, 38, 35, 32], leading: 1.42});
  return out + drawn(body, y, {fill: COLOR.soft});
}

function unclear(story, fonts) {
  let y = TOP, out = label(SLIDES[1][1], y, fonts);
  y += LABEL_ROOM;
  const head = reminder(story, fonts);
  out += drawn(head, y, {fill: COLOR.dim});
  y += head.height + 56;
  const words = clean(story.unclear) ? story.unclear : 'Nothing is listed as unclear for this story.';
  const body = textBlock(words, fonts.serif, {height: BOTTOM - y, sizes: [64, 58, 52, 47, 42, 38, 35, 32], leading: 1.3, tracking: -0.01});
  // A short text sits a little above the middle of the space left, a long one fills it.
  return out + drawn(body, y + Math.max(0, Math.round((BOTTOM - y - body.height) * 0.4)), {fill: COLOR.white});
}

const NAME = 40, SITE = 30, NOTE = 32;
const ENTRY = Math.round(NAME * 1.3) + Math.round(SITE * 1.35) + 30;   // one source: its name, its site and a gap
function sources(story, fonts) {
  let y = TOP, out = label(SLIDES[2][1], y, fonts);
  y += LABEL_ROOM;
  const head = reminder(story, fonts);
  out += drawn(head, y, {fill: COLOR.dim});
  y += head.height + 56;
  const list = slideSources(story.sources), note = Math.round(NOTE * 1.4);
  if (!list.length) return out + text(LEFT, y + NOTE, 'No sources are listed for this story.', {size: NOTE, fill: COLOR.soft});
  // As many as fit above the closing note; if some don't, one line says how many more.
  let shown = Math.min(list.length, Math.floor((BOTTOM - y - note - 20) / ENTRY));
  if (shown < list.length) shown = Math.max(1, Math.floor((BOTTOM - y - 2 * note - 20) / ENTRY));
  const nameWidth = s => fonts.sans.width(s, NAME, -0.01 * NAME), siteWidth = s => fonts.serif.width(s, SITE);
  for (const s of list.slice(0, shown)) {
    const name = s.name || s.site;
    out += text(LEFT, y + NAME, nameWidth(name) > TEXT_WIDTH ? shorten(name, nameWidth, TEXT_WIDTH) : name,
      {font: 'sans', size: NAME, fill: COLOR.white, spacing: -0.01 * NAME});
    if (s.name && s.site) out += text(LEFT, y + Math.round(NAME * 1.3) + SITE, siteWidth(s.site) > TEXT_WIDTH ? shorten(s.site, siteWidth, TEXT_WIDTH) : s.site,
      {size: SITE, fill: COLOR.dim});
    y += ENTRY;
  }
  if (shown < list.length) {
    const more = list.length - shown;
    out += text(LEFT, y + NOTE, `And ${more} more ${more === 1 ? 'source' : 'sources'}.`, {size: NOTE, fill: COLOR.soft});
    y += note;
  }
  return out + text(LEFT, y + 10 + NOTE, 'Every source is linked on the story page.', {size: NOTE, fill: COLOR.soft});
}

// Slide n (1 to 3) of a story: {id, title, category, date, summary, unclear, sources (the JSON text)}.
export function slideSvg(story, n, fonts) {
  const content = [happened, unclear, sources][n - 1](story, fonts);
  return nightSky(SLIDE_WIDTH, SLIDE_HEIGHT, SKY) + content +
    `<rect x="${LEFT}" y="${RULE}" width="${TEXT_WIDTH}" height="2" fill="${COLOR.rule}"/>` +
    text(LEFT, FOOT, `larkpointnews.com/story/${story.id}`, {font: 'sans', size: 28, fill: COLOR.address}) +
    text(RIGHT, FOOT, `${n} / ${SLIDES.length}`, {font: 'sans', size: 28, fill: COLOR.address, anchor: 'end'}) +
    '</svg>';
}
