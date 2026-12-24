-- Real readers and story views for the admin's Readers page (views.js). Days are Pacific ("2026-12-05") and everything
-- is kept 30 days. Guests have no rows of their own, only a total for the day. An account gets one row a day with how
-- many stories it opened (not which ones), deleted with the account.
CREATE TABLE story_views (
  day TEXT NOT NULL CHECK(day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  story_id INTEGER NOT NULL,
  views INTEGER NOT NULL DEFAULT 0 CHECK(views >= 0),
  PRIMARY KEY(day, story_id)
) WITHOUT ROWID;
CREATE INDEX story_views_story ON story_views(story_id, day);
-- How many browsers without an account opened at least 1, 2 and 3 different stories that day.
CREATE TABLE guest_days (
  day TEXT PRIMARY KEY CHECK(day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  opened1 INTEGER NOT NULL DEFAULT 0 CHECK(opened1 >= 0),
  opened2 INTEGER NOT NULL DEFAULT 0 CHECK(opened2 >= 0),
  opened3 INTEGER NOT NULL DEFAULT 0 CHECK(opened3 >= 0)
) WITHOUT ROWID;
CREATE TABLE account_views (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL CHECK(day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  opened INTEGER NOT NULL CHECK(opened BETWEEN 1 AND 500),
  PRIMARY KEY(user_id, day)
) WITHOUT ROWID;
CREATE INDEX account_views_day ON account_views(day);
