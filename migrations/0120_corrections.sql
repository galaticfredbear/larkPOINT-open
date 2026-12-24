-- A public, dated correction on a published story ("Correction, Dec 4: an earlier version gave the wrong date").
-- Set by the admin in Moderate story; corrected_at is when the text last changed (0 = no correction).
ALTER TABLE stories ADD COLUMN correction TEXT NOT NULL DEFAULT '';
ALTER TABLE stories ADD COLUMN corrected_at INTEGER NOT NULL DEFAULT 0;
