// Translated stories: a Claude (an AI) translation of a public story's title, summary, "What remains unclear" and key
// facts into one of the interface's languages (public/i18n.js). Each one waits in Review > Translations until the owner
// approves it; then readers who picked that language see it on the story page, labeled as a Claude translation, with
// the English original one tap away. Shared by the Worker (worker.js), the batch tool (tools/translations.mjs) and the
// tests. The table: migrations/0569_story_translations.sql.
import {readFacts, factsJson} from './draftrules.js';
import {PUBLIC} from './readers.js';

// The interface's language codes (public/i18n.js LANGS) a story can be translated into, and each one's HTML lang.
export const TRANSLATION_LANGS = {es: 'es-US', pt: 'pt-BR', zh: 'zh-Hans'};
export const LANG_NAMES = {es: 'Spanish (U.S.)', pt: 'Portuguese (Brazil)', zh: 'Chinese (Simplified)'};
const LIMITS = {title: 300, summary: 4000, unclear: 2000};

// The story's English as one short key. A translation shows only while the story still says what was translated: an
// edit or a correction changes the key, and readers get the English again. facts counts by what it says (read with
// draftrules.js readFacts, written in factsJson's fixed order), so facts stored as text or sent as an object, in any key
// order, give the same key.
const fnv = (text, h) => {
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, '0');
};
export function englishKey({title, summary, unclear, facts}) {
  const known = readFacts(facts);
  const text = JSON.stringify([String(title ?? ''), String(summary ?? ''), String(unclear ?? ''), known ? factsJson(known) : '']);
  return fnv(text, 2166136261) + fnv(text, 3323198485);
}

// Numbers as written, so "1,200" (English) and "1.200" (Spanish) or "1.5" and "1,5" count as the same number.
export function numbersIn(text) {
  return (String(text ?? '').replace(/(\d)[.,\s](?=\d{3}(?!\d))/g, '$1').replace(/(\d),(?=\d)/g, '$1.').match(/\d+(?:\.\d+)?/g) || []);
}
const HAN = /\p{Script=Han}/u;

// The checks a translation gets before it goes into Review: every field there and in the target language, the same key
// facts (the same kinds, the same number of names and places), and warnings for numbers the English has that the
// translation doesn't (a mistyped figure, or a number written another way, like 120万 for 1.2 million: check it).
export function checkTranslation(story, tr) {
  const errors = [], warnings = [];
  if (!story || !Number.isSafeInteger(Number(story.id)) || Number(story.id) <= 0) errors.push('story: the English story (its id, title, summary, unclear and facts as stored) is missing.');
  if (!tr || !Object.hasOwn(TRANSLATION_LANGS, tr.lang)) errors.push(`lang: must be one of ${Object.keys(TRANSLATION_LANGS).join(', ')}.`);
  for (const [field, max] of Object.entries(LIMITS)) {
    const text = tr?.[field];
    if (typeof text !== 'string' || !text.trim()) errors.push(`${field}: missing.`);
    else if (text.length > max) errors.push(`${field}: ${text.length} characters, more than ${max}.`);
  }
  if (errors.length) return {errors, warnings};
  if (tr.lang === 'zh') {
    for (const field of ['title', 'summary', 'unclear']) if (!HAN.test(tr[field])) errors.push(`${field}: has no Chinese characters, so it isn't translated.`);
  } else {
    for (const field of ['title', 'summary', 'unclear']) if (tr[field].trim().toLowerCase() === String(story[field] ?? '').trim().toLowerCase()) errors.push(`${field}: the same as the English, so it isn't translated.`);
  }
  const en = readFacts(story.facts), facts = tr.facts == null ? null : readFacts(tr.facts);
  if (en && !facts) errors.push('facts: the story has key facts, so translate them too.');
  else if (!en && facts) errors.push('facts: the English story has no key facts, so the translation has none either.');
  else if (en && facts) {
    const kinds = o => Object.keys(o).sort().join(', ');
    if (kinds(en) !== kinds(facts)) errors.push(`facts: the English has ${kinds(en)}; the translation has ${kinds(facts)}.`);
    for (const k of Object.keys(en)) if (Array.isArray(en[k]) && (!Array.isArray(facts[k]) || facts[k].length !== en[k].length))
      errors.push(`facts.${k}: the English lists ${en[k].length}; the translation must list the same number.`);
  }
  const have = numbersIn([tr.title, tr.summary, tr.unclear, ...Object.values(facts || {}).flat()].join(' '));
  const missing = numbersIn([story.title, story.summary, story.unclear, ...Object.values(en || {}).flat()].join(' ')).filter(n => {
    const i = have.indexOf(n);
    if (i < 0) return true;
    have.splice(i, 1);
    return false;
  });
  if (missing.length) warnings.push(`numbers: ${[...new Set(missing)].join(', ')} ${missing.length === 1 ? 'is' : 'are'} in the English but not the translation. Check each one.`);
  return {errors, warnings};
}

// The newest approved translation of a story into lang that still matches its English, or null. story: the database
// row (id, title, summary, unclear, and facts as stored).
export async function storyTranslation(db, story, lang) {
  if (!Object.hasOwn(TRANSLATION_LANGS, lang) || !story?.id) return null;
  const rows = (await db.prepare(`SELECT id,lang,title,summary,unclear,facts,en_key FROM story_translations
    WHERE story_id=? AND lang=? AND status='published' ORDER BY reviewed_at DESC,id DESC LIMIT 5`).bind(story.id, lang).all()).results;
  const key = englishKey(story), tr = rows.find(r => r.en_key === key);
  return tr ? {id: tr.id, lang: tr.lang, html: TRANSLATION_LANGS[tr.lang], title: tr.title, summary: tr.summary, unclear: tr.unclear,
    facts: readFacts(tr.facts)} : null;
}

// Review > Translations: what waits for the owner, and what was decided in the last 7 days, with the English beside each.
// current: the English hasn't changed since it was translated (otherwise readers wouldn't see it); live: the story is public.
export const TRANSLATIONS_WAITING = "SELECT COUNT(*) AS n FROM story_translations WHERE status='pending'";
export async function translationsArea(db, t) {
  const rows = (await db.prepare(`SELECT tr.id,tr.story_id,tr.lang,tr.title,tr.summary,tr.unclear,tr.facts,tr.en_key,tr.status,tr.created_at,
      tr.reviewed_at,s.category,s.title AS en_title,s.summary AS en_summary,s.unclear AS en_unclear,s.facts AS en_facts,(${PUBLIC}) AS live
    FROM story_translations tr JOIN stories s ON s.id=tr.story_id
    WHERE tr.status='pending' OR tr.reviewed_at>? ORDER BY tr.status='pending' DESC,tr.created_at DESC,tr.id DESC LIMIT 200`).bind(t - 7 * 86400).all()).results;
  return {items: rows.map(r => ({id: r.id, story_id: r.story_id, lang: r.lang, language: LANG_NAMES[r.lang] || r.lang, status: r.status,
    created_at: r.created_at, reviewed_at: r.reviewed_at, category: r.category, live: Boolean(r.live),
    title: r.title, summary: r.summary, unclear: r.unclear, facts: readFacts(r.facts),
    english: {title: r.en_title, summary: r.en_summary, unclear: r.en_unclear, facts: readFacts(r.en_facts)},
    current: r.en_key === englishKey({title: r.en_title, summary: r.en_summary, unclear: r.en_unclear, facts: r.en_facts})}))};
}
// Review's approve and reject for translations (worker.js REVIEW_ACTIONS adds "AND id IN (...)" and the admin check).
export const TRANSLATION_ACTIONS = {
  trapprove: "UPDATE story_translations SET status='published',reviewed_at=unixepoch() WHERE status<>'published'",
  trreject: "UPDATE story_translations SET status='rejected',reviewed_at=unixepoch() WHERE status<>'rejected'"};

// The SQL that adds one checked translation to Review as pending (tools/translations.mjs prints it for D1).
const sqlText = v => v == null ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`;
export function translationInsert(story, tr) {
  const facts = tr.facts == null ? null : factsJson(readFacts(tr.facts));
  return `INSERT INTO story_translations(story_id,lang,title,summary,unclear,facts,en_key) VALUES(${Number(story.id)},${sqlText(tr.lang)},` +
    `${sqlText(tr.title.trim())},${sqlText(tr.summary.trim())},${sqlText(tr.unclear.trim())},${sqlText(facts)},${sqlText(englishKey(story))});`;
}
