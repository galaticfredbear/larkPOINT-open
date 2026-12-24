-- Linked updates: a story can follow up on an earlier one (set by the admin in Moderate story). Readers of the earlier
-- story see a link to the newer one, and the newer one lists the earlier coverage.
ALTER TABLE stories ADD COLUMN follows INTEGER REFERENCES stories(id);
CREATE INDEX stories_follows ON stories(follows);
