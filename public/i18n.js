// Interface languages: the words around the news (buttons, menus, headings), not the stories themselves. English is the
// site's own text. Each other language is a file in /i18n/ that a translator checks first: until its "reviewed" is true,
// readers never see it, and only an unlocked admin can preview it (to check it with the translator in context).
// Stories stay in the language they were written in; their text is marked with lang="en" when the interface isn't English.
// The reader's pick is kept in this browser only (like the theme) and never sent to LarkPoint.
export const LANGS = {
  en: {name: 'English', html: 'en', locale: 'en-US', voice: 'en-US'},
  es: {name: 'Español', html: 'es-US', locale: 'es-US', voice: 'es-US', file: '/i18n/es.json'},
  pt: {name: 'Português (Brasil)', html: 'pt-BR', locale: 'pt-BR', voice: 'pt-BR', file: '/i18n/pt-BR.json'},
  zh: {name: '中文（简体）', html: 'zh-Hans', locale: 'zh-Hans', voice: 'zh-CN', file: '/i18n/zh-Hans.json'}
};
const LANG_KEY = 'lark-lang';
let current = 'en';
let strings = null;
const reviewed = {en: true};

// The interface text for an English original, or the English when this language has no reviewed-or-previewed text yet.
export const t = text => (strings && typeof strings[text] === 'string' && strings[text]) || text;
// The same with {name} slots filled in: tf('{n} stories', {n: 5}).
export const tf = (text, values) => t(text).replace(/\{(\w+)\}/g, (all, key) => values[key] ?? all);
export const language = () => current;
export const locale = () => LANGS[current].locale;
export const isReviewed = code => Boolean(reviewed[code]);

function savedLanguage() {
  try { const v = localStorage.getItem(LANG_KEY); return v && v !== 'en' && LANGS[v] ? v : 'en'; } catch { return 'en'; }
}
// A link to one language's page (LarkPoint's own Bluesky posts in Spanish, Portuguese and Chinese end in ?lang=es and so
// on): that language for this visit, without changing the reader's own choice.
function linkedLanguage() {
  try { const v = new URLSearchParams(location.search).get('lang'); return v && LANGS[v] ? v : null; } catch { return null; }
}
async function readFile(code) {
  const res = await fetch(LANGS[code].file, {credentials: 'same-origin'});
  if (!res.ok) throw new Error('Language file unavailable');
  return res.json();
}
// Loads the saved language when this visitor may see it: reviewed, or previewed by an unlocked admin. Otherwise English.
export async function startLanguage({admin = false} = {}) {
  const code = linkedLanguage() || savedLanguage();
  if (code === 'en') return apply('en', null);
  try {
    const file = await readFile(code);
    reviewed[code] = file.reviewed === true;
    if (reviewed[code] || admin) return apply(code, file.strings || {});
  } catch { /* English until the file loads */ }
  return apply('en', null);
}
// Which languages this visitor can pick: the reviewed ones, and every one for an unlocked admin (marked as drafts).
export async function languageChoices({admin = false} = {}) {
  const out = [['en', LANGS.en.name]];
  for (const code of Object.keys(LANGS).filter(c => c !== 'en')) {
    try {
      const file = await readFile(code);
      reviewed[code] = file.reviewed === true;
      if (reviewed[code]) out.push([code, LANGS[code].name]);
      else if (admin) out.push([code, `${LANGS[code].name} (draft, admin preview)`]);
    } catch { /* not offered */ }
  }
  return out;
}
export function chooseLanguage(code) {
  try { if (code === 'en') localStorage.removeItem(LANG_KEY); else localStorage.setItem(LANG_KEY, code); } catch { /* this visit only */ }
}
function apply(code, table) {
  current = code;
  strings = code === 'en' ? null : table;
  document.documentElement.lang = LANGS[code].html;
  return code;
}
// Story text (titles, summaries, facts) keeps its own language when the interface is in another one (WCAG 3.1.2).
export function storyLang(node, lang = 'en') {
  if (node && current !== 'en') node.lang = lang;
  return node;
}
