-- Reader signals: smarter recommendations, temporary reactions without an account, the admin's reader view,
-- sign-in times and opt-in notifications. None of this is ever shown to other readers.

-- Cached keywords for each story (JSON [[word, weight], ...]), filled in by the Worker.
ALTER TABLE stories ADD COLUMN terms TEXT;

-- What a reader seems to like, learned only from their own reactions: at most 60 weighted words per account.
CREATE TABLE interests (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  term TEXT NOT NULL CHECK(length(term) BETWEEN 2 AND 40),
  weight REAL NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,term)
);
-- 1 once a reader's interests were first built from their older reactions (or cleared by the reader).
ALTER TABLE users ADD COLUMN interests_built INTEGER NOT NULL DEFAULT 0 CHECK(interests_built IN (0,1));

-- Each reaction change by an account (NULL = cleared), for the admin's reader view. Kept 30 days.
CREATE TABLE reaction_log (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  story_id INTEGER NOT NULL REFERENCES stories(id),
  reaction TEXT CHECK(reaction IN ('hidden','liked','loved','hated')),
  created_at INTEGER NOT NULL
);
CREATE INDEX reaction_log_time ON reaction_log(created_at);

-- Reactions from readers without an account: shown on their browser for 24 hours, never used for
-- recommendations, kept 30 days as a log. guest_id is a hash of a random cookie and the label is a
-- throwaway bot-style name (LARKHIDED-bot-XXXXXX). No account, IP address or device details.
CREATE TABLE guest_reactions (
  guest_id TEXT NOT NULL,
  label TEXT NOT NULL CHECK(label GLOB 'LARKHIDED-bot-*'),
  story_id INTEGER NOT NULL REFERENCES stories(id),
  reaction TEXT CHECK(reaction IN ('hidden','liked','loved','hated')),
  created_at INTEGER NOT NULL
);
CREATE INDEX guest_reactions_guest ON guest_reactions(guest_id,story_id,created_at);
CREATE INDEX guest_reactions_time ON guest_reactions(created_at);

-- Sign-in times only (no IP address or device), kept 30 days, for the admin's reader view.
CREATE TABLE sign_ins (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL
);
CREATE INDEX sign_ins_user ON sign_ins(user_id,at);
CREATE INDEX sign_ins_time ON sign_ins(at);

-- Browsers that turned on notifications (Web Push). Deleted when turned off, on sign-out, or with the account.
CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY CHECK(length(endpoint) <= 1024),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);

-- Stories each reader was notified about: never twice, at most 3 a day. Kept 30 days.
CREATE TABLE notifications_sent (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  story_id INTEGER NOT NULL REFERENCES stories(id),
  sent_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,story_id)
);
CREATE INDEX notifications_sent_time ON notifications_sent(sent_at);

-- Small store for the scheduled jobs (when notifications last ran, the site address for push signatures).
CREATE TABLE app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
