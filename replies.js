// Replies to comments, one level deep. A reply answers a shown comment on the same story that isn't a reply itself, and
// goes through every check a comment does (worker.js commentAction): the same word filters and holds, the first-comment
// hold, reports, rate limits and blocks. A reply shows only while the comment it answers is shown: when that comment is
// held, removed or deleted (or its writer deletes their account), the replies under it are hidden, and the daily
// housekeeping deletes replies whose comment is gone (replyCleanup, run from readers.js cleanupSignals).

// The check for the comment a reply answers: shown, on this story, and not a reply itself. One row means it can be answered.
export const replyTarget = (db, story, parent) => db.prepare(
  "SELECT 1 AS ok FROM comments WHERE id=? AND story_id=? AND parent_id IS NULL AND status='shown'").bind(parent, story);

// The `parent` a request names: null for a comment on the story, a comment number for a reply, or false if it's invalid.
export function replyParent(value) {
  if (value === undefined || value === null) return null;
  const id = typeof value === 'number' || (typeof value === 'string' && /^\d{1,15}$/.test(value)) ? Number(value) : NaN;
  return Number.isSafeInteger(id) && id >= 1 ? id : false;
}

// Only replies to shown comments, for the SQL that lists a story's comments (c is the comment).
export const REPLY_VISIBLE = "(c.parent_id IS NULL OR EXISTS (SELECT 1 FROM comments p WHERE p.id=c.parent_id AND p.status='shown'))";

// A story's comments, oldest first, with each comment's replies (oldest first) right after it. Replies whose comment
// isn't in the list as a shown comment are left out.
export function threadComments(rows) {
  const replies = new Map();
  for (const c of rows) if (c.parent_id) {
    if (!replies.has(c.parent_id)) replies.set(c.parent_id, []);
    replies.get(c.parent_id).push(c);
  }
  return rows.filter(c => !c.parent_id).flatMap(c => [c, ...(c.status === 'shown' ? replies.get(c.id) || [] : [])]);
}

// For Review → Comments: what a reply answers (that comment's writer and text), next to each comment.
export const REPLY_CONTEXT = {
  columns: 'c.parent_id,p.body AS parent_body,pu.username AS parent_username',
  joins: 'LEFT JOIN comments p ON p.id=c.parent_id LEFT JOIN users pu ON pu.id=p.user_id'
};

// Daily housekeeping: replies whose comment no longer exists.
export const replyCleanup = db => db.prepare(`DELETE FROM comments WHERE parent_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM comments p WHERE p.id=comments.parent_id)`);
