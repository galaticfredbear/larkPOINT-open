-- Reports from the scheduled drafts runs: the window, and per category the searches,
-- the drafts pushed and what was skipped. Shown to the admin in Review > Runs; deleted after 90 days.
CREATE TABLE runs (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  slot TEXT NOT NULL CHECK(slot IN ('morning','afternoon','extra')),
  span TEXT NOT NULL DEFAULT '',
  report TEXT NOT NULL CHECK(json_valid(report)),
  created_at INTEGER NOT NULL
);
CREATE INDEX runs_time ON runs(created_at);
