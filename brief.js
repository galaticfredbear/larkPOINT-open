// Daily brief helpers (server only): the opening of a summary, the order of the tags, and the morning notification text.

// Words that end with a period without ending the sentence ("Gov. Newsom", "Dec. 3"). Single capital letters
// ("U.S.", "John F. Kennedy") are handled separately.
const ABBREVIATIONS = 'Mr|Mrs|Ms|Dr|Gov|Sen|Rep|Gen|Lt|Col|Sgt|Capt|Adm|Cmdr|St|Mt|Ft|Jr|Sr|Inc|Corp|Co|Ltd|No|vs|Prof|Rev|' +
  'Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|approx|est';
const SENTENCE_END = new RegExp(`(?<!\\b(?:${ABBREVIATIONS}))(?<!\\b[A-Z])[.!?]["”’)]?(?=\\s+["“‘(]?[A-Z0-9])`, 'g');
export const LEAD_SHORT = 60;
export const LEAD_MAX = 260;

// The first sentence of a summary (the first two when the first is very short), at most LEAD_MAX characters.
export function lead(text) {
  const s = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  let end = s.length;
  for (const m of s.matchAll(SENTENCE_END)) {
    const stop = m.index + m[0].length;
    if (stop >= LEAD_SHORT) { end = stop; break; }
  }
  const out = s.slice(0, end);
  if (out.length <= LEAD_MAX) return out;
  const cut = out.slice(0, LEAD_MAX - 1);
  const space = cut.lastIndexOf(' ');
  return (space > LEAD_MAX / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.–—-]+$/, '') + '…';
}

// A text's sentences, in order.
export function sentences(text) {
  const s = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '', out = [];
  let from = 0;
  for (const m of s.matchAll(SENTENCE_END)) { out.push(s.slice(from, m.index + m[0].length)); from = m.index + m[0].length + 1; }
  if (from < s.length) out.push(s.slice(from).trim());
  return out;
}

// The opening whole sentences of a text that fit in max characters, for search results and link previews. A first
// sentence longer than that is cut at a word.
export function sentencesUpTo(text, max) {
  const s = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  if (s.length <= max) return s;
  let end = 0;
  for (const m of s.matchAll(SENTENCE_END)) {
    const stop = m.index + m[0].length;
    if (stop > max) break;
    end = stop;
  }
  if (end) return s.slice(0, end);
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return (space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.–—-]+$/, '') + '…';
}

// Tags the reader set to More first, Less last, otherwise the site's tag order.
export function briefOrder(names, levels = new Map(), positions = new Map()) {
  const pos = name => positions.has(name) ? positions.get(name) : Number.MAX_SAFE_INTEGER;
  return [...names].sort((a, b) => (levels.get(b) || 0) - (levels.get(a) || 0) || pos(a) - pos(b) || a.localeCompare(b));
}

// "12 new stories in the last day, from Presidency, Tech, Sports and 2 more tags." Tags come busiest first.
export function bellText(total, tags) {
  const names = tags.filter(Boolean);
  const shown = names.slice(0, 3), more = names.length - shown.length;
  const from = more ? `${shown.join(', ')} and ${more} more ${more === 1 ? 'tag' : 'tags'}`
    : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown[0] || '';
  return `${total} new ${total === 1 ? 'story' : 'stories'} in the last day${from ? ', from ' + from : ''}.`;
}
