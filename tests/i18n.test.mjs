// Interface languages (public/i18n.js, public/i18n/*.json): every English text the app passes to t() or tf() has a
// translation in each language file, with the same {slots} and symbols, so a reviewed language never shows a gap.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {AREA_NAMES, areaDeck, ABOUT_DECK, ABOUT_SECTIONS, TEAM_TITLE, TEAM_LINE, TEAM_IMAGE, ABOUT_TEAM, MAINTENANCE_TEXT, YEAR_TEXT} from '../public/pages.js';
import {BIAS_KINDS} from '../public/bias.js';
import {LANGS} from '../public/i18n.js';
import {TABS} from '../public/connectionsview.js';
import {CONNECTIONS} from '../connections.js';
import {TOPICS, REGIONS} from '../public/mapview.js';
import {COUNTRIES} from '../history.js';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const app = read('public/app.js'), html = read('public/index.html'), i18n = read('public/i18n.js');
const FILES = {es: 'public/i18n/es.json', pt: 'public/i18n/pt-BR.json', zh: 'public/i18n/zh-Hans.json'};
const unquote = s => s.replace(/\\'/g, "'");

// English texts the app translates: literals in t('...') and tf('...' or tf(x ? '...' : '...'), and the values of the
// lists it translates item by item.
function usedTexts() {
  const keys = new Set();
  // The Flight Crew and Flight Log pages (public/crew.js, public/flightlog.js) get t and tf handed over, and use them the same way.
  const code = app + read('public/crew.js') + read('public/flightlog.js');
  for (const m of code.matchAll(/\bt\('((?:[^'\\]|\\.)*)'\)/g)) keys.add(unquote(m[1]));
  // tf(<one or two quoted texts>,{values}): everything before the values object, on one line.
  for (const m of code.matchAll(/\btf\((.*?), ?\{[a-z]+[:}]/g)) for (const q of m[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)) keys.add(unquote(q[1]));
  const values = name => {
    const body = app.match(new RegExp(`\\bconst ${name} = \\{([^}]*)\\}`))[1];
    return [...body.matchAll(/:\s*'((?:[^'\\]|\\.)*)'/g)].map(m => unquote(m[1]));
  };
  for (const name of ['reactions', 'PAST', 'SORTS', 'SORT_TITLES', 'WHEN_NAMES', 'FACT_NAMES', 'REASONS', 'NOTE_STATUS', 'THEME_NAMES', 'TIER_PERKS', 'SKINS']) values(name).forEach(v => keys.add(v));
  ['Summary', 'Key facts', ...Object.values(AREA_NAMES), areaDeck('us'), areaDeck('ca'), 'Language', MAINTENANCE_TEXT, ...Object.values(BIAS_KINDS)].forEach(v => keys.add(v));
  // About (aboutPage, teamPanel and bullets() in app.js): its text lives in pages.js, shared with the server's /about.
  [ABOUT_DECK, TEAM_TITLE, TEAM_LINE, TEAM_IMAGE.alt, ...ABOUT_TEAM.map(m => m.job)].forEach(v => keys.add(v));
  for (const section of ABOUT_SECTIONS) {
    keys.add(section.title);
    for (const item of section.items) {
      if (typeof item === 'string') keys.add(item);
      else if (item.parts) item.parts.forEach(part => keys.add(typeof part === 'string' ? part : part.label));
      else { keys.add(item.label); keys.add(': '); keys.add(item.text); }   // bullets() joins them with tr(': ')
    }
  }
  // Year in Feathers (yearPage in app.js): its words live in pages.js too, shared with the server's /year/2026.
  Object.values(YEAR_TEXT).flat().forEach(v => keys.add(v));
  // Power & money connections (connectionsPage in app.js): the tabs, and the filter and evidence labels the server sends.
  TABS.forEach(tab => { keys.add(tab.label); keys.add(tab.note); });
  [...CONNECTIONS.scales.kinds, ...CONNECTIONS.scales.evidence].forEach(x => keys.add(x.label));
  // The space-web map (mapPage in app.js): the topics' and the regions' names (mapview.js).
  [...TOPICS, ...REGIONS].forEach(x => keys.add(x.label));
  // History (historyPage in app.js): the countries' names the server sends (history.js).
  COUNTRIES.forEach(x => keys.add(x.label));
  // The header and footer links translateShell() changes (plain text only).
  const shell = html.slice(html.indexOf('<body>'));
  for (const m of shell.matchAll(/<a class="(?:skip|textbtn sm)"[^>]*>([^<]+)<\/a>/g)) keys.add(m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'"));
  for (const m of shell.match(/<nav aria-label="Main navigation">([\s\S]*?)<\/nav>/)[1].matchAll(/<a [^>]*>([^<]+)<\/a>/g)) keys.add(m[1]);
  keys.add(shell.match(/id="back-top">([^<]+)</)[1]);
  return keys;
}

test('i18n: every translated text has a translation in each language file', () => {
  const keys = usedTexts();
  assert.ok(keys.size > 60, `found ${keys.size} texts`);
  for (const [code, file] of Object.entries(FILES)) {
    const doc = JSON.parse(read(file));
    assert.equal(typeof doc.reviewed, 'boolean', `${code}: reviewed is true or false`);
    const missing = [...keys].filter(k => typeof doc.strings[k] !== 'string' || !doc.strings[k].trim());
    assert.deepEqual(missing, [], `${code}: missing translations`);
    const unused = Object.keys(doc.strings).filter(k => !keys.has(k));
    assert.deepEqual(unused, [], `${code}: translations nothing uses`);
  }
});

test('i18n: translations keep their {slots}, arrows and symbols', () => {
  const slots = s => (s.match(/\{\w+\}/g) || []).sort().join(',');
  const marks = s => (s.match(/[→←↑☀▶🔖]/gu) || []).join('');
  for (const [code, file] of Object.entries(FILES)) {
    for (const [english, text] of Object.entries(JSON.parse(read(file)).strings)) {
      assert.equal(slots(text), slots(english), `${code}: ${english}`);
      assert.equal(marks(text), marks(english), `${code}: ${english}`);
      assert.doesNotMatch(text, /<|>/, `${code}: no markup in ${english}`);
    }
  }
});

test('i18n: drafts stay hidden from readers, the choice stays in this browser, and story text keeps its language', () => {
  // Only reviewed languages are offered to readers; unreviewed ones only to an unlocked admin, marked as drafts.
  assert.match(i18n, /if \(reviewed\[code\] \|\| admin\) return apply\(code, file\.strings \|\| \{\}\);/);
  assert.match(i18n, /else if \(admin\) out\.push\(\[code, `\$\{LANGS\[code\]\.name\} \(draft, admin preview\)`\]\);/);
  assert.match(i18n, /localStorage\.setItem\(LANG_KEY, code\)/);
  assert.doesNotMatch(i18n, /navigator\.language|Accept-Language/i, 'never guessed');
  assert.match(i18n, /node\.lang = lang;/);
  // English output is unchanged: t() returns the English text when no other language is loaded.
  assert.match(i18n, /export const t = text => \(strings && typeof strings\[text\] === 'string' && strings\[text\]\) \|\| text;/);
  // The offline copy keeps the module the app imports.
  assert.match(read('public/sw.js'), /'\/i18n\.js'/);
});

test('i18n: the "Your video?" button says exactly what each language\'s help text tells readers to use', () => {
  const help = "If it's your video and you want it off LarkPoint, use \"Your video?\" under it, or \"Report a problem\" on the story, and it will be taken off.";
  assert.match(app, /button\(t\('Your video\?'\)/, 'the button label is translated');
  for (const [code, file] of Object.entries(FILES)) {
    const strings = JSON.parse(read(file)).strings;
    const label = strings['Your video?'];
    assert.ok(label, `${code}: has a label for the button`);
    assert.ok(strings[help].includes(`"${label}"`) || strings[help].includes(`“${label}”`), `${code}: the help text quotes "${label}"`);
  }
});

test('i18n: the 🔖 Save button says exactly what each language\'s Saved page tells readers to choose', () => {
  assert.match(app, /on \? t\('🔖 Saved'\) : t\('🔖 Save'\)/, 'the button label is translated');
  const help = 'Open a story and choose 🔖 Save to keep it here.';
  for (const [code, file] of Object.entries(FILES)) {
    const strings = JSON.parse(read(file)).strings;
    assert.ok(strings[help].includes(strings['🔖 Save']), `${code}: the Saved page names "${strings['🔖 Save']}"`);
  }
});

test('i18n: the new-stories bar, reaction tags and link lines are translated, not left in English', () => {
  assert.match(app, /tf\(n === 1 \? '\{n\} new story since your last visit' : '\{n\} new stories since your last visit',\{n\}\)/);
  assert.match(app, /\$\{t\(PAST\[story\.reaction\]\)\}\$\{temporary \? t\(' · temporary'\) : ''\}/);
  assert.match(app, /tr\(': '\) \+ tr\(item\.text\)/);
  assert.doesNotMatch(app, /'🔖 Saved' : '🔖 Save'|plural\(n,'new story'/, 'no untranslated leftovers');
});

test('i18n: pop-ups after reacting, saving, sharing and downloading your data are translated', () => {
  const body = name => app.match(new RegExp(`\\n(?:async )?function ${name}\\([^]*?\\n\\}`))[0];
  for (const name of ['react', 'toggleAccountSaved', 'toggleSaved', 'storeSaved', 'downloadMyData'])
    assert.doesNotMatch(body(name), /notify\((?:[^()]*\? *)?['`]/, `${name}: every notice goes through t() or tf()`);
  // "Link copied" after sharing a story or Year in Feathers: shareLink hands the translated notice to copyText.
  assert.match(app, /shareLink\([^;]*,t\('Link copied\. Paste it anywhere to share this story\.'\)\)/);
  assert.match(app, /shareLink\([^;]*,t\(YEAR_TEXT\.copied\)\)/);
  assert.match(body('shareLink'), /copyText\(url,done\)/);
  assert.match(app, /await startLanguage\([^)]*\);\ntranslateShell\(\);\n.*\nif \(identityFailed\) notify\(t\(/, 'the account notice waits for the language');
});


test('i18n: the reader pages pass their words through t() or tf()', () => {
  const body = name => app.match(new RegExp(`\\n(?:async )?function ${name}\\([^]*?\\n\\}`))[0];
  // Visible text handed straight to the page helpers: el('p','Text'), button('Text'), newPanel(`Text`) and so on.
  const bare = /\b(?:el\('[a-z0-9]+',\s*|(?:button|link|newPanel|field|form|notify)\(\s*)['`][^'`]*[A-Za-z]{2}/;
  for (const name of ['factsStrip', 'hiddenCard', 'noResults', 'newBar', 'sourcePage', 'xShareLink', 'rssPage', 'listenButton',
    'reportPanel', 'readerNotes', 'notePanel', 'myNotes', 'commentsPanel', 'replyForm', 'commentForm', 'missingStory', 'fillShort',
    'shortsPage', 'offlineNote', 'morePanel', 'savedPage', 'briefPage', 'flagList', 'drawConsent', 'choose', 'yearPage', 'connectionsPage', 'mapPage', 'mapList', 'mapBreakdown', 'mapGroup', 'mapQuake', 'mapAlert', 'mapPower', 'mapFeather', 'mapNest', 'mapChain', 'mapEarly', 'mapGraphPanel'])
    assert.doesNotMatch(body(name), bare, `${name}: its words go through t() or tf()`);
  // Text the page shows before the language has loaded is put in the reader's language once it has.
  assert.match(body('translateShell'), /t\(MAINTENANCE_TEXT\)[^]*account\.textContent = identity\?\.user \? t\('Account'\) : t\('Sign in'\)[^]*showTheme\(/);
  // The reader-note wording check: the page shows its own translated copy of the server's message.
  const flagged = read('worker.js').match(/json\(\{error:'(Reader notes need neutral wording\.[^']*)',flags\},409\)/);
  assert.ok(flagged && app.includes(`t('${flagged[1]}')`), 'the note-check message in worker.js and app.js match');
});

// Dates and numbers formatted with fixed options, in all the site's code: each set of options has to work in every
// language, or the page that uses it fails for everyone (dateStyle with timeZoneName, for example, throws).
test('i18n: every fixed date and number format works in each language', () => {
  const FORMAT = /\.(toLocale(?:Date|Time)?String)\((?:locale\(\)|'[^']*'|[\w.]+)\s*,\s*(\{[^{}]*\})\)|new Intl\.(DateTimeFormat|NumberFormat)\((?:locale\(\)|'[^']*'|[\w.]+)\s*,\s*(\{[^{}]*\})\)/g;
  const LITERAL = /^\{\s*(?:\w+\s*:\s*(?:'[^']*'|\d+|true|false)\s*,?\s*)*\}$/;
  const DATE = /\b(?:weekday|era|year|month|day|hour|minute|second|timeZone|timeZoneName|dateStyle|timeStyle|hour12|hourCycle|dayPeriod)\s*:/;
  let checked = 0;
  for (const dir of ['', 'public/', 'cards/src/'])
    for (const file of readdirSync(new URL('../' + dir, import.meta.url)).filter(f => f.endsWith('.js')))
      for (const [, method, options, intl, intlOptions] of read(dir + file).matchAll(FORMAT)) {
        const text = options ?? intlOptions;
        if (!LITERAL.test(text)) continue;
        const value = Function(`return ${text}`)();
        for (const {locale} of Object.values(LANGS)) assert.doesNotThrow(() => intl ? new Intl[intl](locale, value).format(0)
          : method !== 'toLocaleString' || DATE.test(text) ? new Date(0)[method](locale, value) : (1234.5).toLocaleString(locale, value),
          `${dir}${file}: ${text} in ${locale}`);
        checked++;
      }
  assert.ok(checked >= 8, `found ${checked} fixed formats`);
});
