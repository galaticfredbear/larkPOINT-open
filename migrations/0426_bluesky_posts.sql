-- Bluesky posts (bluesky.js): one row for each story or "Posts about LarkPoint" post in each language, however it got
-- there: marked with one tap in Review → Post to Bluesky ('tap'), posted automatically ('auto'), or posted some other
-- way and found on LarkPoint's Bluesky account ('found'). The unique index is what makes a post go out once per
-- language: a second try of the same post can't add a row. Rows are deleted after 90 days by the daily cleanup.
-- X's marks are kept elsewhere (the X poster's KV and app_state), so the two never mix.
CREATE TABLE bluesky_posts (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('story','about')),
  ref TEXT NOT NULL,                    -- the story's id, or the post's id in xdrafts.js
  lang TEXT NOT NULL CHECK(lang IN ('en','es','pt','zh')),
  title TEXT NOT NULL DEFAULT '',       -- the headline or topic when it was posted, for the log
  text TEXT NOT NULL DEFAULT '',        -- the exact text posted
  status TEXT NOT NULL CHECK(status IN ('sending','posted','failed','skipped')),
  how TEXT NOT NULL CHECK(how IN ('tap','auto','found')),
  uri TEXT,                             -- the post's at:// address (automatic and found posts)
  link TEXT,                            -- the same post on bsky.app
  rkey TEXT,                            -- an automatic post's record key, chosen before its first try
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  tried_at INTEGER,                     -- when the latest automatic try started
  next_try_at INTEGER,
  created_at INTEGER NOT NULL,
  posted_at INTEGER
);
CREATE UNIQUE INDEX bluesky_posts_once ON bluesky_posts(kind, ref, lang);
CREATE INDEX bluesky_posts_created ON bluesky_posts(created_at);
