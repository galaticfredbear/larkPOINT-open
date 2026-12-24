// Stories that matter to both desks: a drafts run writes each one once, on its home desk, and adds a line to its
// report's notes starting "Both desks:" with the story's title. Review → Runs & stats then offers the owner one tap to
// show it on the other desk too (stories.also_area, set through moderate).

// The text after each "Both desks:", up to the end of its line or the next "Both desks:".
export function bothDeskLines(notes) {
  const out = [];
  for (const part of String(notes || '').split(/Both desks:/i).slice(1)) {
    const line = part.split(/\r?\n/)[0].trim();
    if (line) out.push(line);
  }
  return out;
}

// Titles compared loosely: case, curly quotes and spacing don't matter.
const loose = text => String(text || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

// The stories, from the run's own batch, whose title one of those lines names.
export function bothDeskStories(notes, stories) {
  const lines = bothDeskLines(notes).map(loose);
  if (!lines.length) return [];
  return (Array.isArray(stories) ? stories : []).filter(s => s?.title && lines.some(line => line.includes(loose(s.title))));
}
