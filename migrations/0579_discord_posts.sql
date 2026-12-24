-- Discord posts (discord.js): one row for each post to a channel of the Larkpoint NewsRoom server. A row is claimed
-- before anything is sent, and the unique index is what makes a story (or a correction) go out once per channel. Rows
-- are deleted after 90 days by the daily cleanup. A webhook's address is never kept here, or anywhere but Cloudflare.
CREATE TABLE discord_posts (
  id INTEGER PRIMARY KEY,
  channel TEXT NOT NULL,                -- headlines, breaking, corrections, or a topic (discordtopics.js)
  ref TEXT NOT NULL,                    -- the story's id, or '<id>:<corrected_at>' for a correction
  story_id INTEGER NOT NULL,
  title TEXT NOT NULL DEFAULT '',       -- the headline when it was posted, for the log
  status TEXT NOT NULL CHECK(status IN ('waiting','sending','posted','failed','unsure')),
  how TEXT NOT NULL DEFAULT 'auto' CHECK(how IN ('auto','tap')),
  pinged TEXT,                          -- whose role was pinged: a topic, or breaking
  link TEXT,                            -- the message on Discord
  error TEXT,
  next_try_at INTEGER,
  tried_at INTEGER,
  created_at INTEGER NOT NULL,
  posted_at INTEGER
);
CREATE UNIQUE INDEX discord_posts_once ON discord_posts(channel, ref);
CREATE INDEX discord_posts_status ON discord_posts(status, created_at);
CREATE INDEX discord_posts_created ON discord_posts(created_at);
