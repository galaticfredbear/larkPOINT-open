-- Link check (links.js): the site opens each public story's source links about every 5 days, a few at a time during
-- quiet hours. A link that's gone (404/410, or a website that no longer exists) on two checks at least 20 hours apart
-- gets an automatic "A source link is broken" report in Review > Reports. Rows for links no longer on a public story
-- are deleted daily.
CREATE TABLE link_checks (
  story_id INTEGER NOT NULL REFERENCES stories(id),
  url TEXT NOT NULL,
  status INTEGER NOT NULL DEFAULT 0,
  result TEXT NOT NULL CHECK(result IN ('ok','missing','nosite','unsure')),
  bad INTEGER NOT NULL DEFAULT 0,
  checked_at INTEGER NOT NULL,
  reported_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (story_id, url)
);
CREATE INDEX link_checks_checked ON link_checks(checked_at);
-- 1 = opened by the link check rather than a reader.
ALTER TABLE reports ADD COLUMN auto INTEGER NOT NULL DEFAULT 0;
