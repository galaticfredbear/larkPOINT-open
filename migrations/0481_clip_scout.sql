-- The clip scout and the video guard (clipscout.js). found_by: who offered a video for a published story, a drafts run
-- ('run', through the drafts tool) or the clip scout ('scout'); note: why the scout thinks it fits (the words its title
-- shares with the story's). Review > Videos shows both.
ALTER TABLE video_offers ADD COLUMN found_by TEXT NOT NULL DEFAULT 'run' CHECK (found_by IN ('run','scout'));
ALTER TABLE video_offers ADD COLUMN note TEXT NOT NULL DEFAULT '';
-- The guard's last answer from YouTube about each public story's video: 'ok', 'gone' (deleted or private), 'blocked'
-- (its owner stopped other sites playing it) or 'kids' (Made for Kids). removed_at: when the guard took it off the story,
-- else 0. Rows are deleted after 90 days; story_id has no foreign key, like video_offers.
CREATE TABLE video_checks (
  story_id INTEGER PRIMARY KEY,
  youtube TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  checked_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok','gone','blocked','kids')),
  removed_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX video_checks_removed ON video_checks(removed_at);
