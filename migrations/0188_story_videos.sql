-- Source videos for Shorts (videos.js). stories.video is the story's video as JSON, {"id","source","channel","title"}:
-- a YouTube Short posted by one of the story's own sources. It's public whenever the story is. A draft can arrive with
-- one; the drafts tool checks every video with YouTube before it's written.
ALTER TABLE stories ADD COLUMN video TEXT;
-- Videos offered for stories that are already published (videoreview.js). Each waits in Review > Videos until the admin
-- adds it to the story or dismisses it. Only migrations written by the drafts tool add offers. story_id has no foreign
-- key on purpose, so an offer can never block a migration or the deletion of a story; queries join the stories table.
CREATE TABLE video_offers (
  id INTEGER PRIMARY KEY,
  story_id INTEGER NOT NULL,
  youtube TEXT NOT NULL,
  source TEXT NOT NULL,
  channel TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','added','dismissed')),
  created_at INTEGER NOT NULL,
  decided_at INTEGER NOT NULL DEFAULT 0,
  UNIQUE (story_id, youtube)
);
CREATE INDEX video_offers_waiting ON video_offers(status, created_at);
