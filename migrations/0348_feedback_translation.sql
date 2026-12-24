-- Feedback from a page in another language (feedbacktr.js): which interface language it came from, whether it's about
-- the translation itself, and an English machine translation for the editor. The original title and message are kept.
ALTER TABLE feedback ADD COLUMN lang TEXT CHECK(lang IS NULL OR lang IN ('es','pt','zh'));
ALTER TABLE feedback ADD COLUMN about_translation INTEGER NOT NULL DEFAULT 0;
ALTER TABLE feedback ADD COLUMN title_en TEXT;
ALTER TABLE feedback ADD COLUMN message_en TEXT;
