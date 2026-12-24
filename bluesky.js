// Review → Post to Bluesky: one-tap Bluesky posts for new stories and for "Posts about LarkPoint" (xdrafts.js), and the
// Bluesky post log. "Post on Bluesky ↗" opens Bluesky (the app on phones) with the text filled in, and the owner presses
// Post there: nothing in this file signs in to Bluesky. Each post is kept once per language in the bluesky_posts table,
// apart from X's marks, so marking a post on one never marks it on the other.
//
// Languages: a post is offered only in the languages LarkPoint really has it in, never in a translation made on the
// spot, and never with English text under another language's name. "Posts about LarkPoint" are written in English,
// Spanish, Portuguese (Brazil) and Chinese (Simplified). Stories are English only for now (TRANSLATING.md), so story
// posts are English only; once stories have reviewed translations, their languages go in STORY_LANGS.
import {lead} from './brief.js';
import {PUBLIC} from './readers.js';
import {X_DRAFTS, X_DRAFT_LANGS, X_DRAFT_SET, xDraftShown} from './xdrafts.js';

export const BSKY_LIMIT = 300;        // Bluesky's limit, in graphemes: what a reader sees as one character
export const BSKY_INTENT = 'https://bsky.app/intent/compose?text=';
export const BSKY_LANGS = X_DRAFT_LANGS;
export const STORY_LANGS = ['en'];
export const STORY_DAYS = 3;          // a published story waits here for 3 days, like X's story posts
export const LOG_SHOWN = 100;
export const LOG_DAYS = 90;           // the daily cleanup deletes older rows
const DAY = 86400;
const TEXT_MAX = 3000;                // a loose cap on edited text, like X's
const LANG_CODES = BSKY_LANGS.map(([code]) => code);

const SEGMENTER = new Intl.Segmenter('en', {granularity: 'grapheme'});
const pieces = text => Array.from(SEGMENTER.segment(String(text)), s => s.segment);
// Bluesky's count: an emoji, a flag or a Chinese character is 1, like any letter.
export const graphemes = text => pieces(text).length;

// Text on one line, cut at a word break so it is at most `max` graphemes, ending with "…".
export function fit(text, max) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (graphemes(s) <= max) return s;
  let out = pieces(s).slice(0, max - 1).join('');
  const space = out.lastIndexOf(' ');
  if (space > out.length / 2) out = out.slice(0, space);
  return out.replace(/[\s,;:.–—-]+$/u, '') + '…';
}

export const storyUrl = (base, id) => `${base}/story/${id}`;
// How a link shows in a post: without "https://", like the owner's own posts (larkpointnews.com/story/441). Bluesky
// makes it a link either way: the composer finds it by itself, and automatic posts mark it as one.
export const shownUrl = url => String(url).replace(/^https:\/\//, '');
// A story's post: the headline, a blank line, its first sentence (shortened to fit), a blank line and the link. At most
// 300 graphemes with the whole link counted.
export function storyPostText(story, url) {
  const link = shownUrl(url), head = fit(story.title, 200), first = lead(story.summary || '');
  const room = BSKY_LIMIT - graphemes(link) - 2;
  const body = head && first && graphemes(head) + 2 + 40 <= room ? `${head}\n\n${fit(first, room - graphemes(head) - 2)}`
    : fit(head || first || 'A new story on LarkPoint', room);
  return `${body}\n\n${link}`;
}

// What Review → Post to Bluesky shows: stories published in the last 3 days that aren't marked on Bluesky yet (newest
// first), "Posts about LarkPoint" with each language's Bluesky mark, and the post log (newest first).
export async function blueskyView(env, {base, t}) {
  const db = env.DB;
  const [stories, about, log] = await db.batch([
    db.prepare(`SELECT s.id,s.category,s.title,s.summary,s.reviewed_at FROM stories s WHERE ${PUBLIC} AND s.reviewed_at>?
      AND NOT EXISTS (SELECT 1 FROM bluesky_posts b WHERE b.kind='story' AND b.ref=CAST(s.id AS TEXT) AND b.lang='en')
      ORDER BY s.reviewed_at DESC,s.id DESC LIMIT 60`).bind(t - STORY_DAYS * DAY),
    db.prepare("SELECT ref,lang,status,how,posted_at,created_at FROM bluesky_posts WHERE kind='about'"),
    db.prepare(`SELECT id,kind,ref,lang,title,text,status,how,link,error,attempts,next_try_at,created_at,posted_at FROM bluesky_posts
      ORDER BY created_at DESC,id DESC LIMIT ${LOG_SHOWN}`)]);
  const marks = new Map(about.results.map(r => [`${r.ref}:${r.lang}`, {status: r.status, how: r.how, at: r.posted_at || r.created_at}]));
  return {
    langs: BSKY_LANGS,
    profile: env.BLUESKY_IDENTIFIER ? `https://bsky.app/profile/${env.BLUESKY_IDENTIFIER}` : null,
    stories: stories.results.map(s => {
      const url = storyUrl(base, s.id);
      return {id: s.id, category: s.category, title: s.title, url, reviewed_at: s.reviewed_at, lang: 'en', text: storyPostText(s, url)};
    }),
    about: {set: X_DRAFT_SET, posts: X_DRAFTS.filter(p => xDraftShown(p, t)).map(p => ({id: p.id, topic: p.topic,
      texts: Object.fromEntries(LANG_CODES.map(l => [l, p[l]])),
      marks: Object.fromEntries(LANG_CODES.map(l => [l, marks.get(`${p.id}:${l}`) || null]))}))},
    log: log.results.map(r => ({...r, url: r.kind === 'story' ? storyUrl(base, r.ref) : null}))
  };
}

// The post a Review action names, with the text LarkPoint would post: a story still on the site, in a language it has,
// or a "Posts about LarkPoint" post shown now. Anything else is null.
async function postItem(db, data, {base, t}) {
  const lang = data?.lang;
  if (data?.kind === 'story') {
    const id = Number(data.ref);
    if (!Number.isSafeInteger(id) || id < 1 || !STORY_LANGS.includes(lang)) return null;
    const s = await db.prepare(`SELECT s.id,s.title,s.summary FROM stories s WHERE s.id=? AND ${PUBLIC}`).bind(id).first();
    return s && {kind: 'story', ref: String(s.id), lang, title: s.title, text: storyPostText(s, storyUrl(base, s.id))};
  }
  if (data?.kind === 'about') {
    const post = X_DRAFTS.find(p => p.id === data.ref && xDraftShown(p, t));
    return post && LANG_CODES.includes(lang) ? {kind: 'about', ref: post.id, lang, title: post.topic, text: post[lang]} : null;
  }
  return null;
}

// POST /api/bluesky. deps: json, error, ADMIN_CHECK and now from worker.js, and base, the site's address.
//   {action: 'posted'|'skip', kind: 'story'|'about', ref, lang, text?}: the owner posted it on Bluesky (or skipped it).
//     A skipped or failed post can still be marked posted; a posted one stays as it is.
//   {action: 'undo', kind, ref, lang}: takes a mark made here off again. An automatic post can't be undone here.
// Every write re-checks admin access in the same statement, like the other Review writes.
export async function blueskyAction(env, session, data, {json, error, ADMIN_CHECK, now, base}) {
  if (!session?.admin) return error('Unlock admin access first.', 403);
  const t = now(), admin = [session.id, session.userId], action = data?.action;
  const row = key => env.DB.prepare('SELECT status,how FROM bluesky_posts WHERE kind=? AND ref=? AND lang=?').bind(...key).first();
  if (action === 'undo') {
    // Undo works on a story that has left the site since, so only the shape of the key is checked.
    const key = [data.kind, String(data.ref ?? ''), data.lang];
    if (!['story', 'about'].includes(key[0]) || !/^[\w-]{1,64}$/.test(key[1]) || !LANG_CODES.includes(key[2])) return error('Choose a listed post and language.', 400);
    const changes = (await env.DB.prepare(`DELETE FROM bluesky_posts WHERE kind=? AND ref=? AND lang=? AND how='tap'${ADMIN_CHECK}`)
      .bind(...key, ...admin).run()).meta.changes;
    if (changes) return json({ok: true});
    const was = await row(key);
    return was?.how === 'tap' ? error('Admin access ended. Unlock it again and retry.', 403)
      : error(was ? 'Only marks made here can be undone. Delete the post on Bluesky if you need to.' : 'That isn\'t marked any more. Reload the page.', 409);
  }
  if (action !== 'posted' && action !== 'skip') return error('Choose a listed post and action.', 400);
  const item = await postItem(env.DB, data, {base, t});
  if (!item) return error('Choose a listed post and language.', 400);
  const key = [item.kind, item.ref, item.lang];
  const edited = typeof data.text === 'string' ? data.text.trim() : '';
  const text = edited && edited.length <= TEXT_MAX ? edited : item.text;
  const status = action === 'posted' ? 'posted' : 'skipped';
  const changes = (await env.DB.prepare(`INSERT INTO bluesky_posts(kind,ref,lang,title,text,status,how,created_at,posted_at)
    SELECT ?,?,?,?,?,?,'tap',?,? WHERE 1=1${ADMIN_CHECK}
    ON CONFLICT(kind,ref,lang) DO UPDATE SET status=excluded.status,how='tap',text=excluded.text,posted_at=excluded.posted_at,
      error=NULL,next_try_at=NULL WHERE bluesky_posts.status IN ('skipped','failed')`)
    .bind(...key, item.title, text, status, t, status === 'posted' ? t : null, ...admin).run()).meta.changes;
  if (changes) return json({ok: true});
  const was = await row(key);
  if (!was) return error('Admin access ended. Unlock it again and retry.', 403);
  return error(was.status === 'sending' ? 'This one is being posted automatically right now.'
    : was.how === 'auto' ? 'This one was already posted automatically.' : was.how === 'found' ? 'This one is already on LarkPoint\'s Bluesky account.'
    : 'This one is already marked posted. Reload the page.', 409);
}

// The daily cleanup: log rows older than 90 days.
export const blueskyCleanup = db => db.prepare(`DELETE FROM bluesky_posts WHERE created_at<unixepoch()-${LOG_DAYS * DAY}`);
