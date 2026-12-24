-- Ko-fi supporters (supporters.js): Ko-fi's payment notices (POST /api/kofi) and which LarkPoint account each Ko-fi
-- email belongs to. email_key is a keyed fingerprint of the lowercased email (worker.js mac()), never the email itself;
-- no names or messages are kept. message_id is Ko-fi's id for the notice, so a repeated notice is stored once. A notice
-- no account has linked is deleted after 90 days (the nightly cleanup); a link goes with its account.
CREATE TABLE kofi_payments (
  message_id TEXT PRIMARY KEY,
  txn_id TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL CHECK (kind IN ('donation','membership')),
  tier TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL,
  paid_at INTEGER NOT NULL,
  email_key TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX kofi_payments_key ON kofi_payments(email_key, paid_at);
CREATE TABLE kofi_links (
  email_key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  linked_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX kofi_links_user ON kofi_links(user_id);
