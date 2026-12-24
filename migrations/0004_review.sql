-- Drafts and admin review.
-- A story is 'published' (public), 'pending' (waiting for admin review, never public)
-- or 'rejected' (kept so the daily generator does not suggest it again).
ALTER TABLE stories ADD COLUMN status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('published','pending','rejected'));
-- Which run produced the story: 'launch' for the original 30, or the generation date (YYYY-MM-DD).
ALTER TABLE stories ADD COLUMN batch TEXT NOT NULL DEFAULT 'launch';
ALTER TABLE stories ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stories ADD COLUMN reviewed_at INTEGER NOT NULL DEFAULT 0;
-- Normalized main source URL; stops the same story from being inserted twice.
ALTER TABLE stories ADD COLUMN dedupe_key TEXT;
CREATE UNIQUE INDEX stories_dedupe ON stories(dedupe_key) WHERE dedupe_key IS NOT NULL;
DROP INDEX stories_feed;
CREATE INDEX stories_feed ON stories(status,removed,date DESC,id);
CREATE INDEX stories_queue ON stories(status,removed,created_at DESC,id);
