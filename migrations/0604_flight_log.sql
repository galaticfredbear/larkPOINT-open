-- The Flight Log (flightlog.js), for Falcon-15 supporters and up, and the Flight Crew's own suggestions for the monthly
-- vote (crew.js), for Eagle-20 and up. flight_log: the editor's entries. published_at is empty while an entry is a
-- draft. story is only for a Black Box: the story's own record (JSON) from when the entry was saved, because stories
-- leave the site after 30 days.
CREATE TABLE flight_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('note','opinion','blackbox','captain')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  story TEXT CHECK (story IS NULL OR json_valid(story)),
  changed_at INTEGER NOT NULL,
  published_at INTEGER
);
CREATE INDEX flight_log_published ON flight_log(published_at);
-- One question for the captain per account, until it's answered, set aside, taken back or 90 days old. Changing it makes a
-- new row, so its number always means exactly the words the editor saw. It goes with the account.
CREATE TABLE captain_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  asked_at INTEGER NOT NULL
);
-- One suggested topic per crew member, kept the same way.
CREATE TABLE crew_ideas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  sent_at INTEGER NOT NULL
);
