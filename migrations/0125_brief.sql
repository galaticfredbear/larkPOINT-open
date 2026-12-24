-- Daily brief (#brief) and the morning bell: readers with notifications on can ask for one notification at about
-- 7 AM Pacific about the last day's new stories. brief_sent_at is when the last one went out, so it's sent at most
-- once a day and stories already in it aren't notified again.
ALTER TABLE users ADD COLUMN brief_bell INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN brief_sent_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX users_brief ON users(brief_bell, brief_sent_at);
