-- Key facts for each story: who, what, when, where, why and how, as JSON (draftrules.js, checkFacts). The scheduled
-- drafts runs fill it for every new draft; older stories have none and show only their summary. Readers can scan the
-- facts on a story and filter the news desk by who and where.
ALTER TABLE stories ADD COLUMN facts TEXT;
