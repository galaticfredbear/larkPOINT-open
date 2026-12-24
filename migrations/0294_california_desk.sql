-- The California desk (Dec 2026). Every tag now belongs to an area: 'us' (U.S. & World, the 18 tags so far) or 'ca'
-- (California). The news desk shows both areas, or one, and the RSS feeds, tag pages and Today's brief follow the same
-- split. California tags start with "CA" so a story's tag says which desk it's on, wherever it's shown.
-- Tag names are at most 24 characters and short ids only lowercase letters (see 0016_categories.sql); California's short
-- ids start with "ca", and their pages live at /california/<the rest>: /california/legislature is CA Legislature.
ALTER TABLE categories ADD COLUMN area TEXT NOT NULL DEFAULT 'us' CHECK(area IN ('us','ca'));
INSERT INTO categories(name,slug,position) VALUES
  ('CA Governor & Agencies','cagovernor',1010),
  ('CA Legislature','calegislature',1020),
  ('CA Courts & Law','cacourts',1030),
  ('CA Elections & Ballot','caelections',1040),
  ('CA Fire & Disasters','cadisasters',1050),
  ('CA Traffic & Transit','catraffic',1060),
  ('CA Jobs & Money','camoney',1070),
  ('CA Health','cahealth',1080);
UPDATE categories SET area='ca' WHERE slug IN ('cagovernor','calegislature','cacourts','caelections','cadisasters','catraffic','camoney','cahealth');
-- A story lives in one tag, so on one desk. One that matters to both (a huge California wildfire, a federal lawsuit
-- against California) can also show on the other desk: the admin sets that in Moderate story. NULL: its own desk only.
ALTER TABLE stories ADD COLUMN also_area TEXT CHECK(also_area IS NULL OR also_area IN ('us','ca'));
