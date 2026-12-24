-- History (history.js): the owner's decision on each moment of the timeline (history/usa.js) and on each of its Claude
-- translations, made in Review > History. lang is 'en' for the English, or 'es', 'pt' or 'zh'. text_key is
-- history.js reviewKey() of what was decided: the English (and, for a translation, its text). If the text changes
-- later, the keys stop matching and it waits in Review again. Readers see a moment once its English is approved, in
-- their language once that translation is approved too. No row means waiting.
CREATE TABLE history_reviews (
  moment TEXT NOT NULL,
  lang TEXT NOT NULL CHECK (lang IN ('en','es','pt','zh')),
  text_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('published','rejected')),
  reviewed_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (moment, lang)
);
