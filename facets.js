// "Who's in the news" and "Where" on the news desk: the people, groups and places named most often in the key facts
// (draftrules.js, checkFacts) of the last 7 Pacific days' public stories. Tapping one filters the news desk to the
// stories that name it (?who= or ?where=, worker.js). Names only, never counts. Each copy of the Worker counts them
// again at most every 10 minutes, like "Most read this week" (trending.js).
import {lastDays} from './views.js';
import {PUBLIC} from './readers.js';
import {readFacts, whoName} from './draftrules.js';
import {oneName, spellings} from './names.js';

export const FACETS_SHOWN = 8;     // chips in each row
export const FACETS_MIN = 2;       // a name needs this many stories to get a chip
export const FACETS_DAYS = 7;
export const FACETS_EVERY = 10 * 60;
const SCANNED = 600;               // the newest stories looked at, which covers a busy week
// Too broad to narrow anything down, or not a name at all: never a chip (a story can still list them).
const BROAD = new Set(['online', 'nationwide', 'nationwide (us)', 'nationwide (u.s.)', 'united states', 'us', 'u.s.', 'usa',
  'worldwide', 'global', 'globally', 'internet', 'officials', 'police', 'authorities', 'residents', 'researchers',
  'scientists', 'investigators', 'people', 'the public', 'consumers', 'customers', 'users', 'fans', 'voters']);
const FILTER_MAX = 60;

// A who or where filter from the address: trimmed, one line, at most 60 characters, or '' for none.
export function facetFilter(value) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, FILTER_MAX);
}
// Names as the filter compares them: A–Z in any letter case, and the punctuation between words counts as a space. A role
// in parentheses stands apart, after a "|" ("jensen huang | nvidia ceo"). flat and FLAT must do exactly the same.
const flat = text => String(text).replace(/[A-Z]/g, c => c.toLowerCase()).replace(/\(/g, '| ').replace(/\)/g, '').replace(/[,\-/'’]/g, ' ').trim();
const FLAT = [["'('", "'| '"], ["')'", "''"], ["','", "' '"], ["'-'", "' '"], ["'/'", "' '"], ["''''", "' '"], ["'’'", "' '"]]
  .reduce((sql, [from, to]) => `replace(${sql},${from},${to})`, 'lower(j.value)');
// The SQL condition for "the story's key facts list this who (or where)", with its parameters, or null when there's
// nothing to look for. Whole words only: "India" isn't Indiana, and "ICE" isn't the Justice Department. A name with
// several spellings (names.js) is found under each of them, and only there: the Supreme Court isn't Ohio's. The column is
// checked as JSON first, so a story without facts (or a broken value) simply doesn't match.
export function facetSql(key, value) {
  const name = flat(value), known = key === 'where' ? [] : spellings(value);
  if (!/[^\s|]/.test(name)) return null;
  const params = known.length ? known.map(n => `| ${flat(n)} |`) : [` ${name} `];
  return {params, sql: `EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(s.facts) THEN s.facts ELSE '{}' END,'$.${key === 'where' ? 'where' : 'who'}') j
  WHERE ${params.map(() => `instr('| '||trim(${FLAT})||' |',?)>0`).join(' OR ')})`};
}

// The chips from rows of stored facts (newest first): each name once per story, the most stories first (the name seen
// in the newest story first on a tie), spelled as it was most recently.
export function countFacets(rows, {shown = FACETS_SHOWN, min = FACETS_MIN} = {}) {
  const tally = {who: new Map(), where: new Map()};
  rows.forEach((row, order) => {
    const facts = readFacts(row.facts);
    if (!facts) return;
    for (const key of ['who', 'where']) {
      const names = new Map();
      for (const entry of facts[key] || []) {
        // One spelling per name (names.js); case, dots, apostrophes and other punctuation don't count ("D.C." is "DC").
        const name = key === 'who' ? oneName(whoName(entry)) : entry;
        const id = name.toLowerCase().replace(/[.’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
        if (id.length < 2 || BROAD.has(id) || BROAD.has(name.toLowerCase())) continue;
        if (!names.has(id)) names.set(id, name);
      }
      for (const [id, name] of names) {
        const t = tally[key].get(id) || {name, n: 0, first: order};
        t.n++;
        tally[key].set(id, t);
      }
    }
  });
  const top = map => [...map.values()].filter(t => t.n >= min).sort((a, b) => b.n - a.n || a.first - b.first).slice(0, shown).map(t => t.name);
  return {who: top(tally.who), where: top(tally.where)};
}

let cache = {at: -Infinity, value: {who: [], where: []}};
export const forgetFacets = () => { cache = {at: -Infinity, value: {who: [], where: []}}; };
// This week's chips for everyone: {who: [...names], where: [...places]}.
export async function facets(env, t) {
  if (t - cache.at < FACETS_EVERY && t >= cache.at) return cache.value;
  const rows = (await env.DB.prepare(`SELECT s.facts FROM stories s WHERE ${PUBLIC} AND s.facts IS NOT NULL AND s.date>=?
    ORDER BY s.date DESC,s.id DESC LIMIT ${SCANNED}`).bind(lastDays(t, FACETS_DAYS).at(-1)).all()).results;
  cache = {at: t, value: countFacets(rows)};
  return cache.value;
}
