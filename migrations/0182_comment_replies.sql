-- Replies to comments, one level deep (replies.js). parent_id is the comment a reply answers, or NULL for a comment on
-- the story itself. It has no foreign key on purpose: deleting a comment (or the account that wrote it) must never be
-- blocked by other readers' replies. A reply only shows while the comment it answers is shown, and the daily
-- housekeeping deletes replies whose comment is gone.
ALTER TABLE comments ADD COLUMN parent_id INTEGER;
CREATE INDEX comments_parent ON comments(parent_id) WHERE parent_id IS NOT NULL;
