// History (/history): a lasting timeline per country, USA first, then Europe, the UK and the rest. The moments live in
// checked data files, one per place (history/all.js); every test run checks each one (historyProblems). The owner
// approves each moment and each translation in Review > History, and the approval keeps a key of the English it
// approved (momentKey), so an edit sends the moment back to Review.
import {biasFlags} from './public/bias.js';
import {numbersIn} from './translations.js';

// The interface's other languages (public/i18n.js) a moment is translated into, as in translations.js.
export const HISTORY_LANGS = ['es', 'pt', 'zh'];
// The owner's order: the USA first, then Europe, the UK and the rest. A place opens on the timeline with its first
// approved moment; until then it says "coming later" (historyData).
export const COUNTRIES = [
  {id: 'usa', label: 'USA'},
  {id: 'europe', label: 'Europe'},
  {id: 'uk', label: 'The UK'},
  {id: 'more', label: 'More countries'},
];
// A moment's place on the timeline: the first part of its id.
export const countryOf = m => String(m.id).split('-')[0];
// Official and primary sources: every moment needs at least one link to one of these sites (or a part of one).
export const OFFICIAL_HOSTS = ['archives.gov', 'loc.gov', 'state.gov', 'nps.gov', 'senate.gov', 'house.gov', 'congress.gov', 'nasa.gov',
  'ssa.gov', 'federalreservehistory.org', 'federalreserve.gov', 'cdc.gov', 'supremecourt.gov', 'uscourts.gov', 'govinfo.gov', 'si.edu',
  'navy.mil', 'army.mil', 'defense.gov', '9-11commission.gov', 'jfklibrary.org', 'fdrlibrary.org', 'trumanlibrary.gov',
  'eisenhowerlibrary.gov', 'lbjlibrary.org', 'nixonlibrary.gov', 'reaganlibrary.gov', 'obamalibrary.gov', 'treasury.gov', 'usgs.gov',
  'fbi.gov', 'osti.gov', 'energy.gov',
  // The UK: parliament, government, the archives, and the national museums, libraries and heritage bodies.
  'gov.uk', 'parliament.uk', 'royal.uk', 'nhs.uk', 'parliament.scot', 'senedd.wales', 'electoralcommission.org.uk', 'supremecourt.uk',
  'bankofengland.co.uk', 'bl.uk', 'britishmuseum.org', 'iwm.org.uk', 'nam.ac.uk', 'rmg.co.uk', 'rafmuseum.org.uk', 'sciencemuseum.org.uk',
  'sciencemuseumgroup.org.uk', 'railwaymuseum.org.uk', 'nls.uk', 'nms.ac.uk', 'museum.wales', 'library.wales', 'english-heritage.org.uk',
  'historicengland.org.uk', 'historicenvironment.scot', 'hrp.org.uk',
  // Europe: international bodies, governments and parliaments, archives, memorials and national museums.
  'europa.eu', 'coe.int', 'nato.int', 'un.org', 'unesco.org', 'who.int', 'iaea.org', 'icty.org', 'irmct.org', 'icrc.org', 'unhcr.org',
  'unfccc.int', 'nobelprize.org', 'esa.int', 'home.cern', 'elysee.fr', 'gouv.fr', 'assemblee-nationale.fr', 'senat.fr',
  'conseil-constitutionnel.fr', 'bnf.fr', 'chateauversailles.fr', 'bundestag.de', 'bundesregierung.de', 'bundesarchiv.de', 'bund.de',
  'berlin.de', 'deutschland.de', 'dhm.de', 'stiftung-berliner-mauer.de', 'quirinale.it', 'governo.it', 'camera.it', 'senato.it', 'vatican.va',
  'gob.es', 'congreso.es', 'gov.pl', 'auschwitz.org', 'ushmm.org', 'yadvashem.org', 'annefrank.org', 'admin.ch', 'gv.at', 'gov.ie',
  'oireachtas.ie', 'nationalarchives.ie', 'museum.ie', 'president.ie', 'government.nl', 'rijksoverheid.nl', 'rijksmuseum.nl', 'gov.pt',
  'parlamento.pt', 'gov.gr', 'mfa.gr', 'hellenicparliament.gr', 'avalon.law.yale.edu'];
const LIMITS = {title: 120, body: 600, place: 80};
const LICENSES = /^(Public domain|CC0|CC BY \d\.\d)$/;

const fnv = (text, h) => {
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, '0');
};
// The English a decision approved: the date, title, explainer and place. Translations don't change it.
export function momentKey({date, title, body, place}) {
  const text = JSON.stringify([String(date ?? ''), String(title ?? ''), String(body ?? ''), String(place ?? '')]);
  return fnv(text, 2166136261) + fnv(text, 3323198485);
}
export const momentYear = date => Number(String(date).slice(0, 4));

function validDate(date) {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(String(date ?? ''));
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), m[2] ? Number(m[2]) : 1, m[3] ? Number(m[3]) : 1];
  if (mo < 1 || mo > 12) return false;
  const day = new Date(Date.UTC(y, mo - 1, d));
  return day.getUTCMonth() === mo - 1 && day.getUTCDate() === d;
}
const official = url => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && OFFICIAL_HOSTS.some(h => u.hostname === h || u.hostname.endsWith('.' + h));
  } catch { return false; }
};
const https = url => { try { return new URL(url).protocol === 'https:'; } catch { return false; } };
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
// A number's digits without its decimal point or trailing zeros, so the same amount in another language's number words
// matches: 15 (million), 1500 (万) and 15000000 are all "15"; 828000, 828 (mil) and 82.8 (万) are all "828".
const digits = n => String(n).replace('.', '').replace(/0+$/, '') || '0';

// Everything wrong with the moments, one line each ([] when all is well). fileExists(name) says whether a picture is
// saved in public/history/img. translations: false checks the English only (a batch before its translations). country:
// the place the list belongs to, whose id every moment's own starts with.
export function historyProblems(moments, {fileExists, translations = true, country} = {}) {
  const problems = [], add = (id, what) => problems.push(`moment ${id}: ${what}`);
  const ids = new Set();
  let last = '';
  for (const m of moments) {
    const id = m.id || '(no id)';
    if (!/^[a-z]{2,10}-\d{4}-[a-z0-9-]{2,40}$/.test(m.id || '')) add(id, 'id must look like usa-1776-declaration');
    if (country && countryOf(m) !== country) add(id, `id must start with ${country}-`);
    if (ids.has(m.id)) add(id, 'id used twice');
    ids.add(m.id);
    if (!validDate(m.date)) add(id, `date "${m.date}" must be YYYY, YYYY-MM or YYYY-MM-DD`);
    else {
      if (String(m.date) < last) add(id, `out of order: ${m.date} comes before ${last}`);
      last = String(m.date);
    }
    for (const k of ['title', 'body', 'place']) if (!text(m[k], LIMITS[k])) add(id, `${k} is missing or longer than ${LIMITS[k]} characters`);
    const [lat, lon] = Array.isArray(m.at) ? m.at : [];
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) add(id, 'at must be [latitude, longitude]');
    const sources = Array.isArray(m.sources) ? m.sources : [];
    if (!sources.length || !sources.every(s => text(s?.name, 200) && https(s?.url))) add(id, 'every source needs a name and an https link');
    if (!sources.some(s => official(s?.url))) add(id, 'needs a source from an official or primary site (OFFICIAL_HOSTS)');
    if (m.picture) {
      const p = m.picture;
      if (!text(p.file, 80) || !fileExists?.(p.file)) add(id, `picture file "${p.file}" is not in public/history/img`);
      if (!text(p.alt, 200) || !text(p.credit, 200) || !LICENSES.test(p.license || '') || !https(p.page)) add(id, 'picture needs alt text, a credit, a free license and its source page');
      if (!(Number.isInteger(p.w) && p.w > 0 && Number.isInteger(p.h) && p.h > 0)) add(id, 'picture needs its width and height (w, h), so the page saves its space');
    }
    if (!Array.isArray(m.roots) || !m.roots.every(r => typeof r === 'string' && r.length >= 3 && r === r.toLowerCase().trim())) add(id, 'roots must be lowercase words or phrases');
    for (const f of biasFlags(m.title || '', m.body || '', m.place || '')) add(id, `loaded wording "${f.text}" (${f.suggest})`);
    if (translations === false) continue;
    for (const lang of HISTORY_LANGS) {
      const t = m.tr?.[lang];
      if (!t || !['title', 'body', 'place'].every(k => text(t[k], LIMITS[k] * 2))) { add(id, `translation ${lang} needs a title, body and place`); continue; }
      const have = numbersIn(`${t.title} ${t.body}`).map(digits);
      const missing = numbersIn(`${m.title} ${m.body}`).filter(n => { const i = have.indexOf(digits(n)); if (i < 0) return true; have.splice(i, 1); return false; });
      if (missing.length) add(id, `numbers ${[...new Set(missing)].join(', ')} are in the English but not the ${lang} translation`);
    }
  }
  return problems;
}

const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Roots: the moments (in timeline order) whose roots words appear, as whole words, in a story's English title or
// summary. At most max.
export function rootsFor({title, summary}, moments, max = 2) {
  const said = `${title ?? ''} ${summary ?? ''}`;
  return moments.filter(m => (m.roots || []).some(r => new RegExp(`(^|[^\\p{L}\\p{N}])${escape(r)}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(said))).slice(0, max);
}

// The server's /history page for search engines and readers without scripts: every place's approved moments, oldest first.
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
export function historyMarkup(data) {
  if (!data.moments?.length) return '<p>The first moments are being checked. Come back soon.</p>';
  const row = m => `<li id="moment-${esc(m.id)}"><h3>${esc(m.year)} · ${esc(m.title)}</h3><p>${esc(m.place)}. ${esc(m.body)}</p>` +
    `<p>Sources: ${m.sources.map(s => `<a href="${esc(s.url)}">${esc(s.name)}</a>`).join(', ')}.</p></li>`;
  return COUNTRIES.map(c => [c, data.moments.filter(m => countryOf(m) === c.id)]).filter(([, moments]) => moments.length)
    .map(([c, moments]) => `<h2>${esc(c.label)}</h2><ol>${moments.map(row).join('')}</ol>`).join('');
}

// ---- On the server: the owner's decisions (migrations/0572_history.sql), what readers get, and Review > History.
export const HISTORY_ACTIONS = ['hiapprove', 'hireject'];
const LANGS = ['en', ...HISTORY_LANGS];
// What a decision covers: the English (momentKey), and for a translation its own text as well.
export function reviewKey(m, lang) {
  if (lang === 'en') return momentKey(m);
  const t = m.tr?.[lang] || {};
  const text = JSON.stringify([momentKey(m), String(t.title ?? ''), String(t.body ?? ''), String(t.place ?? '')]);
  return fnv(text, 2166136261) + fnv(text, 3323198485);
}
async function decisions(db) {
  const rows = (await db.prepare('SELECT moment,lang,text_key,status FROM history_reviews').all()).results;
  return new Map(rows.map(r => [`${r.moment}:${r.lang}`, r]));
}
// 'waiting' (never decided), 'changed' (decided, but the text has changed since), 'approved' or 'rejected'.
function stateOf(decided, m, lang) {
  const d = decided.get(`${m.id}:${lang}`);
  if (!d) return 'waiting';
  if (d.text_key !== reviewKey(m, lang)) return 'changed';
  return d.status === 'published' ? 'approved' : 'rejected';
}
const langsOf = m => LANGS.filter(l => l === 'en' || m.tr?.[l]);
// One moment as a reader gets it: in their language when that translation is approved, otherwise the English.
function shown(decided, m, lang) {
  const t = lang !== 'en' && HISTORY_LANGS.includes(lang) && stateOf(decided, m, lang) === 'approved' ? m.tr[lang] : null;
  return {id: m.id, country: countryOf(m), date: m.date, year: momentYear(m.date), place: t?.place ?? m.place, at: m.at, title: t?.title ?? m.title,
    body: t?.body ?? m.body, sources: m.sources, ...(m.picture ? {picture: m.picture} : {}), translated: Boolean(t),
    ...(t ? {en: {title: m.title, body: m.body, place: m.place}} : {})};
}
// GET /api/history?lang=: the places (live: open on the timeline; the USA always is) and every approved moment, oldest first.
export async function historyData(db, {lang = 'en', moments}) {
  const decided = await decisions(db), approved = moments.filter(m => stateOf(decided, m, 'en') === 'approved').map(m => shown(decided, m, lang));
  return {countries: COUNTRIES.map(c => ({...c, live: c.id === 'usa' || approved.some(m => m.country === c.id)})), moments: approved};
}
// Review > History: every moment with its English, its translations and each one's state.
export async function historyArea(db, moments) {
  const decided = await decisions(db);
  return {countries: COUNTRIES, items: moments.map(m => ({id: m.id, country: countryOf(m), date: m.date, year: momentYear(m.date), place: m.place, at: m.at, title: m.title, body: m.body,
    sources: m.sources, ...(m.picture ? {picture: m.picture} : {}), roots: m.roots, tr: m.tr || {},
    langs: Object.fromEntries(langsOf(m).map(l => [l, stateOf(decided, m, l)]))}))};
}
// How many moments and translations wait for the owner (never decided, or changed since).
export async function historyWaiting(db, moments) {
  const decided = await decisions(db);
  return moments.reduce((n, m) => n + langsOf(m).filter(l => ['waiting', 'changed'].includes(stateOf(decided, m, l))).length, 0);
}
// Review's keys ("<moment id>:<lang>") as [id, lang] pairs, each once, or null when any isn't a listed moment and language.
export function historyKeys(keys, moments) {
  if (!Array.isArray(keys) || !keys.length || keys.length > 200) return null;
  const byId = new Map(moments.map(m => [m.id, m])), seen = new Set(), out = [];
  for (const key of keys) {
    const [id, lang, extra] = typeof key === 'string' ? key.split(':') : [];
    if (extra !== undefined || !byId.has(id) || !langsOf(byId.get(id)).includes(lang)) return null;
    if (!seen.has(key)) { seen.add(key); out.push([id, lang]); }
  }
  return out;
}
// Records the owner's decision on each [id, lang]; guard is the Worker's admin check (SQL and its values). Returns how
// many were recorded.
export async function historyDecide(db, pairs, action, moments, guard = {sql: '', args: []}) {
  const byId = new Map(moments.map(m => [m.id, m])), status = action === 'hiapprove' ? 'published' : 'rejected';
  const stmts = pairs.map(([id, lang]) => db.prepare(`INSERT INTO history_reviews(moment,lang,text_key,status,reviewed_at) SELECT ?,?,?,?,unixepoch() WHERE 1${guard.sql}
      ON CONFLICT(moment,lang) DO UPDATE SET text_key=excluded.text_key,status=excluded.status,reviewed_at=excluded.reviewed_at`)
    .bind(id, lang, reviewKey(byId.get(id), lang), status, ...guard.args));
  // D1's batch sends them in one round trip (Approve all sends 50 at a time); one by one otherwise.
  const results = typeof db.batch === 'function' ? await db.batch(stmts) : await stmts.reduce(async (done, st) => [...await done, await st.run()], []);
  return results.reduce((n, r) => n + (r.meta?.changes || 0), 0);
}
// A story's Roots: approved moments whose roots words appear in its English title or summary, titled in the reader's
// language when that translation is approved.
export async function historyRoots(db, story, lang, moments) {
  const decided = await decisions(db);
  const approved = moments.filter(m => stateOf(decided, m, 'en') === 'approved');
  return rootsFor(story, approved).map(m => { const s = shown(decided, m, lang); return {id: s.id, year: s.year, title: s.title}; });
}
