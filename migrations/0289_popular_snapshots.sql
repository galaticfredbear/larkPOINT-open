-- "Popular right now" (popular.js): one snapshot of reader interest every 4 hours (searches, top stories and how many
-- outlets carry them, YouTube, Wikipedia, Bluesky, Hacker News, and LarkPoint's most read and liked, orders only).
-- slot: the 4-hour slot (unix time / 14400). Kept 14 days. Shown in Review > Popular now and sent by /api/pulse.
CREATE TABLE IF NOT EXISTS popular_snapshots (
  slot INTEGER PRIMARY KEY,
  taken_at INTEGER NOT NULL,
  data TEXT NOT NULL
);
