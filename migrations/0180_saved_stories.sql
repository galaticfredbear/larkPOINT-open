-- Saved stories for signed-in readers (saved.js), so their Saved list follows them to their other devices. Only which
-- story and when it was saved, at most 100 per account, deleted with the account. Guests' Saved lists stay in their own
-- browser and never reach LarkPoint.
CREATE TABLE saved_stories (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  story_id INTEGER NOT NULL,
  saved_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, story_id)
) WITHOUT ROWID;
