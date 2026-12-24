// Search help for the news desk (worker.js feed): the time filter, and when nothing matches, close words from the public
// stories so a typo still finds them. Nothing is saved: the words only live in the request and its answer (logs.js keeps
// any address with ?q= out of the logs).
import {lastDays} from './views.js';
import {PUBLIC} from './readers.js';

// Today, This week or This month: Pacific calendar days counting today, by the story's date. Anything else is any time.
export const WHEN = {today: 1, week: 7, month: 30};
export const whenFrom = (when, t) => Object.hasOwn(WHEN, when) ? lastDays(t, WHEN[when]).at(-1) : null;

const WORD = /[\p{L}\p{N}]+/gu;
const lower = s => String(s ?? '').toLowerCase();
// How many typing mistakes a word may have: none for short words, 1 for 4 to 6 letters, 2 for longer ones.
export const allowedEdits = word => word.length < 4 ? 0 : word.length < 7 ? 1 : 2;

// The words in the public stories (3 to 40 letters) and how often each appears.
export function vocabulary(rows) {
  const words = new Map();
  for (const r of rows) for (const w of lower(`${r.title} ${r.summary} ${r.category}`).match(WORD) || [])
    if (w.length >= 3 && w.length <= 40) words.set(w, (words.get(w) || 0) + 1);
  return words;
}

// Typing mistakes between two words (a missing, extra or wrong letter, or two letters swapped), up to max: anything
// further apart is max + 1.
export function distance(a, b, max = 2) {
  if (a === b) return 0;
  const A = Array.from(a), B = Array.from(b);
  if (Math.abs(A.length - B.length) > max) return max + 1;
  let before = null, prev = Array.from({length: B.length + 1}, (_, j) => j);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    let least = i;
    for (let j = 1; j <= B.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && A[i - 1] === B[j - 2] && A[i - 2] === B[j - 1]) v = Math.min(v, before[j - 2] + 1);
      cur[j] = v;
      least = Math.min(least, v);
    }
    if (least > max) return max + 1;
    before = prev;
    prev = cur;
  }
  return Math.min(prev[B.length], max + 1);
}

// Up to n words from the stories close to `word`: fewest mistakes first, then the most common.
export function closeWords(word, words, n = 3) {
  const max = allowedEdits(word);
  if (!max) return [];
  const found = [];
  for (const [w, count] of words) {
    if (w === word) continue;
    const d = distance(word, w, max);
    if (d <= max) found.push({w, d, count});
  }
  return found.sort((a, b) => a.d - b.d || b.count - a.count || (a.w < b.w ? -1 : 1)).slice(0, n).map(x => x.w);
}

// Whether a story matches every word the way the database search does (anywhere in the title, summary or tag).
const matches = (story, words, from) => (!from || story.date >= from) && words.every(w => story.text.includes(w));

// The help for a search that found nothing (words as the feed cleaned them, from as whenFrom gave it):
// anyTime: true when the same words find stories outside the time filter; queries: up to 3 searches with close words
// in place of words no story has, each finding at least one story (at any time).
export function helpFor(stories, words, vocab, from) {
  const help = {};
  if (from && stories.some(s => matches(s, words, null))) help.anyTime = true;
  const missing = new Set(words.filter(w => !stories.some(s => s.text.includes(w))));
  if (!missing.size) return help;
  const options = words.map(w => missing.has(w) ? closeWords(w, vocab) : [w]);
  if (options.some(o => !o.length)) return help;
  // Every mix of the close words (best ones first), at most 27 of them.
  let tries = [{words: [], rank: 0}];
  for (const choices of options)
    tries = tries.flatMap(t => choices.map((w, i) => ({words: [...t.words, w], rank: t.rank + i}))).slice(0, 27);
  const queries = tries.sort((a, b) => a.rank - b.rank).filter(t => stories.some(s => matches(s, t.words, null)))
    .slice(0, 3).map(t => t.words.join(' '));
  if (queries.length) help.queries = queries;
  return help;
}

// The public stories' text, read again at most every 10 minutes in each copy of the Worker, and only when a search
// finds nothing.
const STORIES_EVERY = 10 * 60;
let cached = {at: -Infinity, stories: [], vocab: new Map()};
export const forgetSearch = () => { cached = {at: -Infinity, stories: [], vocab: new Map()}; };
export async function searchHelp(env, {words, from, t}) {
  if (!(t - cached.at < STORIES_EVERY && t >= cached.at)) {
    const rows = (await env.DB.prepare(`SELECT s.title,s.summary,s.category,s.date FROM stories s WHERE ${PUBLIC}`).all()).results;
    cached = {at: t, stories: rows.map(r => ({date: r.date, text: lower(`${r.title}\n${r.summary}\n${r.category}`)})), vocab: vocabulary(rows)};
  }
  return helpFor(cached.stories, words, cached.vocab, from);
}
