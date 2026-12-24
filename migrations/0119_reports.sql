-- "Report a problem" on a story: a reason and an optional note, seen only by the admin (Review > Reports).
-- user_id is set only when a signed-in reader chose to include their username. Deleted after 90 days.
CREATE TABLE reports (
  id INTEGER PRIMARY KEY,
  story_id INTEGER NOT NULL REFERENCES stories(id),
  reason TEXT NOT NULL CHECK(reason IN ('wrong','outdated','link','onesided','other')),
  message TEXT NOT NULL DEFAULT '' CHECK(length(message) <= 1000),
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX reports_story ON reports(story_id, resolved_at);
CREATE INDEX reports_open ON reports(resolved_at, created_at);
