-- 2026-12-02: 30-day auto-removal, reader settings, and feedback.

-- Auto-removal. A published story stays on the site until expires_at, then waits in Review > Auto-removal,
-- hidden from readers, until the admin removes it for good or republishes it for 15 more days (after which it
-- comes back to Auto-removal). Approving a draft sets expires_at to 30 days later.
ALTER TABLE stories ADD COLUMN expires_at INTEGER NOT NULL DEFAULT 0;
-- Stories already on the site get 30 days from when they were published. The 30 launch stories went up with
-- the site itself (2026-11-24 19:28:54 UTC, before publish times were recorded), so they count from then.
UPDATE stories SET expires_at = (CASE WHEN reviewed_at > 0 THEN reviewed_at ELSE 1795548534 END) + 2592000
  WHERE status = 'published';
CREATE INDEX stories_expiry ON stories(status, removed, expires_at);
-- Safety net: a story that becomes published without an end date (say, a future data fix that inserts or
-- publishes one directly) gets its 30 days from that moment, instead of going straight to Auto-removal.
-- Approve sets its own end date, so these don't fire for it. A migration that rebuilds the stories table
-- must create both triggers again.
CREATE TRIGGER stories_publish_insert AFTER INSERT ON stories
WHEN NEW.status = 'published' AND NEW.expires_at = 0
BEGIN
  UPDATE stories SET expires_at = unixepoch() + 2592000 WHERE id = NEW.id;
END;
CREATE TRIGGER stories_publish_update AFTER UPDATE OF status ON stories
WHEN NEW.status = 'published' AND NEW.expires_at = 0
BEGIN
  UPDATE stories SET expires_at = unixepoch() + 2592000 WHERE id = NEW.id;
END;

-- Reader settings, chosen in Preferences: the order the news desk opens with...
ALTER TABLE users ADD COLUMN sort_pref TEXT NOT NULL DEFAULT 'recommended'
  CHECK(sort_pref IN ('recommended','newest','oldest','preferred','least'));
-- ...and tags they want more (1) or less (-1) of. "Normal" is no row.
CREATE TABLE tag_prefs (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL REFERENCES categories(name) ON UPDATE CASCADE ON DELETE CASCADE,
  level INTEGER NOT NULL CHECK(level IN (-1, 1)),
  PRIMARY KEY(user_id, category)
);

-- Feedback from the public form: a title and a message, seen only by the admin (Review > Feedback).
-- user_id is set only when a signed-in reader chose to include their username. Deleted after 90 days.
CREATE TABLE feedback (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 120),
  message TEXT NOT NULL CHECK(length(message) BETWEEN 10 AND 3000),
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  read_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX feedback_time ON feedback(created_at);
