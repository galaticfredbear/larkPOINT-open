-- Tags (categories) now live in their own table, so a new tag is one INSERT instead of a schema change.
-- stories.category used to be limited by a fixed CHECK list, and SQLite can't change a CHECK in place,
-- so the stories table is rebuilt below with the same columns, rows, ids and indexes.
CREATE TABLE categories (
  name TEXT PRIMARY KEY CHECK(length(name) BETWEEN 2 AND 24),
  -- Short lowercase id used in draft file names, for example 'recalls'.
  slug TEXT NOT NULL UNIQUE CHECK(length(slug) BETWEEN 2 AND 16 AND slug NOT GLOB '*[^a-z]*'),
  -- Order of the tag chips on the site.
  position INTEGER NOT NULL UNIQUE
);
INSERT INTO categories(name,slug,position) VALUES
  ('Presidency','presidency',10),
  ('Congress','congress',20),
  ('Law','law',30),
  ('World','world',40),
  ('Economy','economy',50),
  ('Money','money',60),
  ('Health','health',70),
  ('Science & Space','science',80),
  ('Tech','tech',90),
  ('Scams & Security','scams',100),
  ('Recalls & Safety','recalls',110),
  ('Deals','deals',120),
  ('Releases','releases',130);

-- reactions points at stories, so its rows are set aside while stories is rebuilt, then put back unchanged.
CREATE TABLE reactions_hold (user_id TEXT NOT NULL, story_id INTEGER NOT NULL, reaction TEXT NOT NULL);
INSERT INTO reactions_hold(user_id,story_id,reaction) SELECT user_id,story_id,reaction FROM reactions;
DROP TABLE reactions;

CREATE TABLE stories_next (
  id INTEGER PRIMARY KEY,
  category TEXT NOT NULL REFERENCES categories(name) ON UPDATE CASCADE,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  summary TEXT NOT NULL,
  unclear TEXT NOT NULL,
  sources TEXT NOT NULL CHECK(json_valid(sources)),
  note TEXT NOT NULL DEFAULT '',
  removed INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('published','pending','rejected')),
  batch TEXT NOT NULL DEFAULT 'launch',
  created_at INTEGER NOT NULL DEFAULT 0,
  reviewed_at INTEGER NOT NULL DEFAULT 0,
  dedupe_key TEXT
);
INSERT INTO stories_next(id,category,title,date,summary,unclear,sources,note,removed,status,batch,created_at,reviewed_at,dedupe_key)
  SELECT id,category,title,date,summary,unclear,sources,note,removed,status,batch,created_at,reviewed_at,dedupe_key FROM stories;
DROP TABLE stories;
ALTER TABLE stories_next RENAME TO stories;
CREATE UNIQUE INDEX stories_dedupe ON stories(dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX stories_feed ON stories(status,removed,date DESC,id);
CREATE INDEX stories_queue ON stories(status,removed,created_at DESC,id);
CREATE INDEX stories_category ON stories(category);

CREATE TABLE reactions (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  story_id INTEGER NOT NULL REFERENCES stories(id),
  reaction TEXT NOT NULL CHECK(reaction IN ('hidden','liked','loved','hated')),
  PRIMARY KEY(user_id,story_id)
);
INSERT INTO reactions(user_id,story_id,reaction) SELECT user_id,story_id,reaction FROM reactions_hold;
DROP TABLE reactions_hold;
