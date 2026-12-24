-- Translated stories (translations.js): a Claude (an AI) translation of a public story's title, summary, "What remains
-- unclear" and key facts into one of the interface's languages (public/i18n.js): 'es' Spanish (U.S.), 'pt' Portuguese
-- (Brazil) or 'zh' Chinese (Simplified). Each waits as 'pending' until the owner approves it in Review > Translations;
-- readers who picked that language then see it on the story page, labeled as a Claude translation, with the English one
-- tap away. en_key is translations.js englishKey() of the English story when it was translated: if the English changes
-- later (an edit or a correction), the keys stop matching and readers get the English again until a new translation is
-- approved. facts is stored like stories.facts (draftrules.js factsJson). story_id has no foreign key, like video_offers.
CREATE TABLE story_translations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  story_id INTEGER NOT NULL,
  lang TEXT NOT NULL CHECK (lang IN ('es','pt','zh')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  unclear TEXT NOT NULL,
  facts TEXT,
  en_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','published','rejected')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  reviewed_at INTEGER
);
CREATE INDEX story_translations_story ON story_translations(story_id, lang, status);
CREATE INDEX story_translations_waiting ON story_translations(status, created_at);
