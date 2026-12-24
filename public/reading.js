// Reading helpers that both the server (worker.js and saved.js, for the pages and answers they send) and the app
// (public/app.js) use, so the two always agree. Plain functions only.

// A story's text as paragraphs: a blank line or a single line break starts a new one.
export const paragraphList = text => String(text ?? '').split(/\n{2,}|\r?\n/).map(t => t.trim()).filter(Boolean);

// About how long a story takes to read, in whole minutes: the words in its headline, "What happened" and "What remains
// unclear" at 200 words a minute, rounded up, and never less than 1.
export const WORDS_PER_MINUTE = 200;
const words = text => String(text ?? '').match(/\S+/g)?.length ?? 0;
export const readMinutes = (...texts) => Math.max(1, Math.ceil(texts.reduce((n, t) => n + words(t), 0) / WORDS_PER_MINUTE));
export const readTimeText = minutes => `${minutes} min read`;

// New since your last visit (public/app.js). This browser alone remembers {seen, last}: the time a story had to come out
// after to count as new, and when the browser was last on LarkPoint. After more than 30 minutes away, a new visit starts
// and everything published since the last one is new; within a visit the cutoff stays put, so the badges don't move while
// someone reads. The first visit (or anything unreadable) marks nothing. Times are in seconds.
export const VISIT_GAP = 30 * 60;
export function visitCutoff(stored, now) {
  const ok = stored && Number.isSafeInteger(stored.seen) && Number.isSafeInteger(stored.last) &&
    stored.seen <= stored.last && stored.last <= now + 60;
  if (!ok) return now;
  return now - stored.last > VISIT_GAP ? stored.last : stored.seen;
}
