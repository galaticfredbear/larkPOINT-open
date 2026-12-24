-- The Flight Crew (crew.js): Eagle-20 supporters' monthly vote and their stars on the wall. crew_polls: one row per
-- vote. choices is a JSON list of 2 to 5 short texts. totals is written once, when the vote has closed: how many chose
-- each, by its place in the list ({"0":3,"2":1}); the single votes are deleted at the same moment, so nobody can look
-- up who voted for what. pick is only for a tie: the choice the editor settled on. story_id is the story that came of
-- it.
CREATE TABLE crew_polls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('topic','tool')),
  choices TEXT NOT NULL CHECK (json_valid(choices)),
  opened_at INTEGER NOT NULL,
  closes_at INTEGER NOT NULL,
  totals TEXT CHECK (totals IS NULL OR json_valid(totals)),
  pick INTEGER,
  story_id INTEGER REFERENCES stories(id)
);
-- One vote per account, only while the vote is open. It goes with the account.
CREATE TABLE crew_votes (
  poll_id INTEGER NOT NULL REFERENCES crew_polls(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  choice INTEGER NOT NULL,
  voted_at INTEGER NOT NULL,
  PRIMARY KEY (poll_id, user_id)
);
CREATE INDEX crew_votes_user ON crew_votes(user_id);
-- One star per account: {"name","star","line"} as JSON. shown is what's on the wall, waiting is what the editor still has
-- to check. since is when the first one was approved, which decides its place. It goes with the account.
CREATE TABLE crew_stars (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  shown TEXT CHECK (shown IS NULL OR json_valid(shown)),
  waiting TEXT CHECK (waiting IS NULL OR json_valid(waiting)),
  declined INTEGER NOT NULL DEFAULT 0 CHECK (declined IN (0,1)),
  sent_at INTEGER NOT NULL,
  since INTEGER
);
