-- Bot API (bot.js, BOTS.md): tokens for the site owner's bots, one per bot, each with only the scopes it needs.
-- Only a SHA-256 hash of each token is kept. The token itself is shown once, when the admin creates it in
-- Review > Bots, and can be revoked there. Every token expires. Tokens are never deleted, so the audit log keeps
-- saying which bot did what.
CREATE TABLE bot_tokens (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 30),
  hash TEXT NOT NULL UNIQUE CHECK(length(hash) = 64),
  hint TEXT NOT NULL CHECK(length(hint) = 4),
  scopes TEXT NOT NULL CHECK(json_valid(scopes)),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER NOT NULL DEFAULT 0,
  last_used_at INTEGER NOT NULL DEFAULT 0
);

-- Every call made with a known token, allowed or refused, and the admin's own changes to tokens: which token, what
-- was done, to what (a story, draft, comment or correction number), the result and when. Never the request itself,
-- an IP address or a token.
CREATE TABLE bot_audit (
  id INTEGER PRIMARY KEY,
  token_id INTEGER NOT NULL REFERENCES bot_tokens(id),
  action TEXT NOT NULL CHECK(length(action) BETWEEN 1 AND 40),
  target TEXT NOT NULL DEFAULT '' CHECK(length(target) <= 40),
  status INTEGER NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX bot_audit_at ON bot_audit(at DESC, id DESC);
CREATE INDEX bot_audit_token ON bot_audit(token_id, at DESC);

-- Corrections that bots propose for published stories, each with the links that support it. Nothing on the story
-- changes until the admin applies one in Review > Corrections.
CREATE TABLE bot_corrections (
  id INTEGER PRIMARY KEY,
  story_id INTEGER NOT NULL REFERENCES stories(id),
  token_id INTEGER NOT NULL REFERENCES bot_tokens(id),
  correction TEXT NOT NULL CHECK(length(correction) BETWEEN 20 AND 600),
  summary TEXT CHECK(summary IS NULL OR length(summary) BETWEEN 80 AND 2000),
  sources TEXT NOT NULL CHECK(json_valid(sources)),
  reason TEXT NOT NULL DEFAULT '' CHECK(length(reason) <= 500),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','applied','dismissed')),
  created_at INTEGER NOT NULL,
  decided_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX bot_corrections_status ON bot_corrections(status, created_at);
CREATE INDEX bot_corrections_story ON bot_corrections(story_id, status);
CREATE INDEX bot_corrections_token ON bot_corrections(token_id, created_at);
