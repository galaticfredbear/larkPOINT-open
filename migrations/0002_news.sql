CREATE TABLE stories (
  id INTEGER PRIMARY KEY,
  category TEXT NOT NULL CHECK(category IN ('Presidency','Law','Tech','Deals','Releases')),
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  summary TEXT NOT NULL,
  unclear TEXT NOT NULL,
  sources TEXT NOT NULL CHECK(json_valid(sources)),
  note TEXT NOT NULL DEFAULT '',
  removed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX stories_feed ON stories(removed,date DESC,id);
CREATE TABLE reactions (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  story_id INTEGER NOT NULL REFERENCES stories(id),
  reaction TEXT NOT NULL CHECK(reaction IN ('hidden','liked','loved','hated')),
  PRIMARY KEY(user_id,story_id)
);
