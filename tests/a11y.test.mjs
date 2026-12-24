// Accessibility checks that run with npm test: color contrast in both themes (WCAG 2.2 AA), and the basics of the
// pages the site sends as files. A deeper scan of the running site, in a real browser: npm run a11y (tools/a11y.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const css = read('public/style.css');

// Theme colors: the dark theme is :root, the light one :root[data-theme=light] (chosen in the footer) and the same
// colors again for devices set to light mode (prefers-color-scheme), unless the reader picked dark.
function themeColors(rule) {
  const colors = {};
  for (const [, body] of css.matchAll(new RegExp(rule.replace(/[[\]()]/g, '\\$&') + '\\{([^{}]*)\\}', 'g'))) {
    for (const [, name, value] of body.matchAll(/--([a-z-]+):(#[0-9a-fA-F]{3,8})\b/g)) colors[name] = value;
  }
  return colors;
}
const DARK = themeColors(':root');
const LIGHT = themeColors(':root[data-theme=light]');
const AUTO_LIGHT = themeColors(':root:not([data-theme=dark])');

// WCAG relative luminance and contrast ratio.
function luminance(hex) {
  let h = hex.slice(1);
  if (h.length <= 4) h = [...h.slice(0, 3)].map(c => c + c).join('');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Text color on the backgrounds it's used on. Body text needs 4.5:1.
const TEXT = [
  ['text', ['bg', 'card', 'header', 'dialog', 'notice', 'btn', 'field', 'consent', 'pending-bg', 'source-bg', 'pressed-bg', 'mine-bg']],
  ['strong', ['bg', 'card', 'header']],
  ['muted', ['bg', 'card', 'header', 'dialog', 'consent', 'source-bg', 'pending-bg', 'mine-bg']],
  ['blue', ['bg', 'card', 'header', 'dialog', 'consent', 'source-bg', 'pending-bg', 'mine-bg']],   // links
  ['lilac', ['bg', 'card']],                       // tags and small headings
  ['deck', ['bg', 'card']],
  ['label', ['card', 'dialog']],
  ['danger', ['card', 'btn', 'dialog']],
  ['error', ['bg', 'card', 'dialog']],
  ['pending-head', ['bg', 'card', 'pending-bg']],  // warnings (.warn) and draft banners
  ['warn', ['card']],                              // automatic guest names in the Readers log
  ['good', ['card']],                              // "Up" in Site health
  ['pressed-text', ['pressed-bg']],
  ['source-text', ['source-bg']],
  ['primary-text', ['primary-bg']],
];

test('a11y: the theme colors were found', () => {
  for (const [name, colors] of [['dark', DARK], ['light', LIGHT]]) {
    for (const [fg, bgs] of TEXT) for (const key of [fg, ...bgs]) assert.ok(colors[key], `--${key} is missing from the ${name} theme`);
  }
});

test('a11y: devices in light mode get exactly the light theme', () => {
  assert.deepEqual(AUTO_LIGHT, LIGHT);
});

test('a11y: text meets WCAG AA contrast (4.5:1) in both themes', () => {
  const low = [];
  for (const [name, colors] of [['dark', DARK], ['light', LIGHT]]) {
    for (const [fg, bgs] of TEXT) {
      for (const bg of bgs) {
        const ratio = contrast(colors[fg], colors[bg]);
        if (ratio < 4.5) low.push(`${name}: --${fg} on --${bg} is ${ratio.toFixed(2)}:1`);
      }
    }
  }
  assert.deepEqual(low, []);
});

test('a11y: form field borders and the focus outline stand out (3:1)', () => {
  for (const [name, colors] of [['dark', DARK], ['light', LIGHT]]) {
    for (const bg of ['field', 'card', 'dialog']) {
      assert.ok(contrast(colors['field-line'], colors[bg]) >= 3, `${name}: field border on --${bg}`);
    }
    for (const bg of ['bg', 'card', 'header', 'dialog']) {
      assert.ok(contrast(colors.blue, colors[bg]) >= 3, `${name}: focus outline on --${bg}`);
    }
  }
  assert.match(css, /:focus-visible\{outline:3px solid var\(--blue\)/);
  assert.doesNotMatch(css, /outline:\s*(none|0)\b/, 'no rule hides the focus outline');
});

test('a11y: the hero banner (always dark) has readable text', () => {
  // .hero text colors on the darkest and lightest points of its background.
  for (const bg of ['#1b1d39', '#2b2a53', '#39346d']) {
    assert.ok(contrast('#f4f4fe', bg) >= 4.5 && contrast('#d5d6e9', bg) >= 4.5 && contrast('#c9baff', bg) >= 4.5, bg);
  }
});

test('a11y: motion stops for readers who ask for less of it', () => {
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{\*,\*::before,\*::after\{animation-duration:\.01ms!important;/);
});

// The HTML files the site sends as they are.
const PAGES = ['public/index.html', 'public/404.html', 'public/setup.html'];
const text = html => html.replace(/<[^>]*>/g, '').replace(/&[a-z]+;|&#\d+;/g, 'x').trim();
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

for (const path of PAGES) {
  test(`a11y: ${path} has the basics`, () => {
    const html = read(path);
    assert.match(html, /<html lang="en"/, 'page language');
    assert.match(html, /<title>[^<]+<\/title>/, 'title');
    const viewport = html.match(/<meta name="viewport" content="([^"]*)"/)?.[1];
    assert.ok(viewport, 'viewport');
    assert.doesNotMatch(viewport, /user-scalable=no|maximum-scale=1(\.0)?\b/, 'zoom is allowed');
    assert.equal(html.match(/<main\b/g)?.length, 1, 'one main area');
    assert.doesNotMatch(html, /tabindex="[1-9]/, 'no positive tabindex');
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], 'ids are unique');
    for (const [tag] of html.matchAll(/<img\b[^>]*>/g)) assert.ok(attr(tag, 'alt') !== undefined, `alt text: ${tag}`);
    for (const [, open, inner] of html.matchAll(/(<button\b[^>]*>)([\s\S]*?)<\/button>/g)) {
      assert.ok(text(inner) || attr(open, 'aria-label'), `button name: ${open}`);
    }
    for (const [, open, inner] of html.matchAll(/(<a\b[^>]*>)([\s\S]*?)<\/a>/g)) {
      assert.ok(text(inner) || attr(open, 'aria-label'), `link name: ${open}`);
      if (attr(open, 'target') === '_blank') assert.match(attr(open, 'rel') || '', /noopener/, `new-tab link: ${open}`);
    }
    // Every form field has a label: <label for>, a wrapping <label>, or aria-label.
    const labelled = new Set([...html.matchAll(/<label\b[^>]*\sfor="([^"]+)"/g)].map(m => m[1]));
    const wrapped = [...html.matchAll(/<label\b[^>]*>[\s\S]*?<\/label>/g)].map(m => m[0]);
    for (const [tag] of html.matchAll(/<(?:input|textarea|select)\b[^>]*>/g)) {
      if (/type="(hidden|submit|button)"/.test(tag)) continue;
      const id = attr(tag, 'id');
      assert.ok((id && labelled.has(id)) || attr(tag, 'aria-label') || wrapped.some(l => l.includes(tag)), `field label: ${tag}`);
    }
  });
}

test('a11y: the app page has a skip link, named landmarks and named dialogs', () => {
  const html = read('public/index.html');
  assert.match(html, /<a class="skip" href="#main">/);
  assert.match(html, /<main id="main" tabindex="-1">/);
  assert.match(html, /<nav aria-label="[^"]+">/);
  // The one dialog gets its name from the heading each opening puts in it.
  const app = read('public/app.js');
  const opens = app.match(/dialog\.showModal\(\)/g).length;
  assert.equal(app.match(/dialog\.setAttribute\('aria-labelledby',heading\.id\);\s*dialogBody\.append\(heading\);\s*if \(!dialog\.open\) dialog\.showModal\(\);/g)?.length, opens);
});
