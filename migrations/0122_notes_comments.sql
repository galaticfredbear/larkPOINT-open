-- Reader notes: context a signed-in reader suggests for a public story, with a source link. Nothing shows until the
-- admin approves it in Review > Notes, and notes never show who wrote them. "flags" holds the wording check's hints
-- (bias.js) from when the note was sent.
CREATE TABLE notes (
  id INTEGER PRIMARY KEY,
  story_id INTEGER NOT NULL REFERENCES stories(id),
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  text TEXT NOT NULL CHECK(length(text) BETWEEN 20 AND 600),
  source TEXT NOT NULL CHECK(length(source) BETWEEN 10 AND 500),
  flags TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(flags)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','shown','rejected')),
  created_at INTEGER NOT NULL,
  decided_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX notes_story ON notes(story_id, status);
CREATE INDEX notes_status ON notes(status, created_at);
CREATE INDEX notes_user ON notes(user_id);

-- Comments: signed-in readers only, shown with their username. Swear words are starred out before saving (comments.js).
-- A comment with a slur, or one several readers report, waits for the admin instead (status 'held').
CREATE TABLE comments (
  id INTEGER PRIMARY KEY,
  story_id INTEGER NOT NULL REFERENCES stories(id),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK(length(body) BETWEEN 2 AND 1000),
  status TEXT NOT NULL DEFAULT 'shown' CHECK(status IN ('shown','held','removed')),
  reason TEXT NOT NULL DEFAULT '' CHECK(length(reason) <= 300),
  reports INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  decided_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX comments_story ON comments(story_id, status, created_at);
CREATE INDEX comments_status ON comments(status, created_at);
CREATE INDEX comments_user ON comments(user_id, created_at);
-- One report per comment from each account (u:<id>) or, without one, each network (n:<scrambled address>).
CREATE TABLE comment_reports (
  comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  reporter TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (comment_id, reporter)
);
-- Words the admin adds in Review > Comments: 'star' stars them out, 'hold' holds the comment for review.
CREATE TABLE comment_words (
  word TEXT PRIMARY KEY CHECK(length(word) BETWEEN 2 AND 40),
  action TEXT NOT NULL CHECK(action IN ('star','hold')),
  created_at INTEGER NOT NULL
);
-- The admin can stop an account from commenting (0 = allowed).
ALTER TABLE users ADD COLUMN comment_block INTEGER NOT NULL DEFAULT 0;
