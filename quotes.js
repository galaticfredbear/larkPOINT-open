// The one-quote rule (draftrules.js): a story keeps at most one short direct quote and puts the rest in its own words.
// Review → Quotes lists published stories with more than one, so they can be trimmed, and New drafts flags drafts that
// have more than one. Read-only: nothing here changes a story.
import {quotesIn} from './draftrules.js';
import {PUBLIC} from './readers.js';

export const QUOTES_ALLOWED = 1;
// Every direct quote in a story's text: straight, curly and 'single' quotes, but not apostrophes (draftrules.js).
export const storyQuotes = s => [...quotesIn(s.title), ...quotesIn(s.summary), ...quotesIn(s.unclear)];
const short = q => q.length > 80 ? q.slice(0, 77).trimEnd() + '…' + q.at(0) : q;

// Review → Quotes: public stories with more than one direct quote, the most quotes first, then the newest. A few of the
// quotes come along so it's clear what to trim.
export async function quotesArea(db) {
  const rows = (await db.prepare(`SELECT s.id,s.category,s.title,s.date,s.summary,s.unclear FROM stories s WHERE ${PUBLIC}`).all()).results;
  const stories = rows.map(s => ({s, quotes: storyQuotes(s)})).filter(x => x.quotes.length > QUOTES_ALLOWED)
    .sort((a, b) => b.quotes.length - a.quotes.length || String(b.s.date).localeCompare(String(a.s.date)) || b.s.id - a.s.id)
    .map(({s, quotes}) => ({id: s.id, category: s.category, title: s.title, date: s.date, quotes: quotes.length, examples: quotes.slice(0, 3).map(short)}));
  return {checked: rows.length, allowed: QUOTES_ALLOWED, stories};
}
