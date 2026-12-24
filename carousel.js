// Review → Slides: each story published in the last 3 days with its three tall slides (cards/src/slides.js, drawn by
// the share-picture Worker at /og/slides/), a caption for posting them by hand on Instagram, Threads, TikTok and
// Facebook, and a "What we don't know yet" post for X and Bluesky. Those apps need app review before anything can post to
// them automatically, so nothing here posts, signs in or keeps a mark: Review's buttons download the slides, copy the
// text or open an app's own composer, and the owner presses Post there. Read-only, admin only (worker.js checks).
//
// Every word comes from the story the owner approved, plus fixed labels: no hashtags, no emoji. Stories are English
// only for now (TRANSLATING.md), so the slides and posts are too.
import {PUBLIC} from './readers.js';
import {fit, graphemes, shownUrl, storyUrl} from './bluesky.js';
// X's own character count, from the X poster's text rules, so both places count a post the same way.
import {xLength} from './xtext.js';
import {clean} from './cards/src/card.js';
import {SLIDES, slidePath, slideSources, slidesVersion} from './cards/src/slides.js';

export const SLIDE_DAYS = 3;          // a story shows here for 3 days after it's published, like Post to Bluesky
export const SLIDES_SHOWN = 20;
export const POST_LIMIT = 280;        // X's limit. Counted the stricter way (below), it also keeps under Bluesky's 300.
export const CAPTION_LIMIT = 500;     // Threads' limit, the tightest of the four apps the slides are for
export const UNKNOWN_LABEL = "What we don't know yet";
const HEAD_MIN = 70;                  // the headline keeps at least this much when a post has to be shortened
const DAY = 86400;

const SEGMENTER = new Intl.Segmenter('en', {granularity: 'grapheme'});
// The stricter of X's count (links counted in full, never as X's 23) and Bluesky's (graphemes). A text within 280 by
// this count fits both apps.
export const postCount = text => Math.max(xLength(text), graphemes(text));

// Text on one line, cut at a word break so postCount is at most max, ending with "…".
function cut(text, max) {
  const s = clean(text);
  if (postCount(s) <= max) return s;
  let out = '';
  for (const word of s.split(' ')) {
    const next = out ? `${out} ${word}` : word;
    if (postCount(next + '…') > max) break;
    out = next;
  }
  if (!out) for (const {segment} of SEGMENTER.segment(s)) { if (postCount(out + segment + '…') > max) break; out += segment; }
  return out.replace(/[\s,;:.–—-]+$/u, '') + '…';
}

// The "What we don't know yet" post: the headline, what remains unclear and the story's link. Neutral by construction:
// the story's own approved words and one fixed label. When it's too long, the headline is shortened first (to no less
// than HEAD_MIN), since the end of what remains unclear is often its point ("…isn't known yet."), and the link's preview
// shows the headline anyway. '' when the story lists nothing as unclear.
export function unknownPostText(story, url) {
  const head = clean(story.title), unclear = clean(story.unclear);
  if (!head || !unclear) return '';
  const link = shownUrl(url);
  const build = (h, u) => `${h}\n\n${UNKNOWN_LABEL}: ${u}\n\n${link}`;
  const room = POST_LIMIT - postCount(build('', ''));
  if (postCount(head) + postCount(unclear) <= room) return build(head, unclear);
  const h = cut(head, Math.max(Math.min(postCount(head), HEAD_MIN), room - postCount(unclear)));
  return build(h, cut(unclear, room - postCount(h)));
}

const listText = items => items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
// The caption under the slides: the headline, what the slides hold and who reported it, and the story's address (apps
// that don't make links in captions still show it). At most CAPTION_LIMIT graphemes.
export function captionText(story, url) {
  const names = [...new Set(slideSources(story.sources).map(s => s.name).filter(Boolean))].map(name => fit(name, 40));
  const shown = names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names;
  const who = shown.length ? ` Sources: ${fit(listText(shown), 140)}.` : '';
  const tail = `What happened, what remains unclear and the sources, in three slides.${who}\n\nThe full story, with a link to every source: ${shownUrl(url)}`;
  return `${fit(clean(story.title), CAPTION_LIMIT - graphemes(tail) - 2)}\n\n${tail}`;
}

// What Review → Slides shows: the newest public stories published in the last SLIDE_DAYS days, each with its slides'
// addresses (with the version code, so an edited story's slides are drawn again) and file names, its caption and its post.
export async function slidesView(env, {base, t}) {
  const rows = (await env.DB.prepare(`SELECT s.id,s.category,s.title,s.date,s.summary,s.unclear,s.sources,s.reviewed_at FROM stories s
    WHERE ${PUBLIC} AND s.reviewed_at>? ORDER BY s.reviewed_at DESC,s.id DESC LIMIT ${SLIDES_SHOWN}`).bind(t - SLIDE_DAYS * DAY).all()).results || [];
  return {days: SLIDE_DAYS, stories: rows.map(s => {
    const url = storyUrl(base, s.id), v = slidesVersion(s);
    return {id: s.id, category: s.category, title: s.title, reviewed_at: s.reviewed_at, url,
      slides: SLIDES.map(([file], i) => ({src: `${slidePath(s.id, i + 1)}?v=${v}`, file: `larkpoint-${s.id}-${i + 1}-${file}.png`})),
      caption: captionText(s, url), unknown: unknownPostText(s, url)};
  })};
}
