-- Video offers from an established outlet the story doesn't cite (videos.js, "uncited"). Shorts shows such a video with
-- a "No cite found" warning and a way for the video's owner to come forward.
ALTER TABLE video_offers ADD COLUMN uncited INTEGER NOT NULL DEFAULT 0 CHECK (uncited IN (0,1));
