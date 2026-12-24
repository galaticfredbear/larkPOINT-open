-- What a Ko-fi supporter chose for their own account (supporters.js). A row only for accounts that changed something;
-- no row means the defaults. show_bird: whether their bird and feathers show by their name on comments. It goes with
-- the account.
CREATE TABLE supporter_settings (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  show_bird INTEGER NOT NULL DEFAULT 1 CHECK (show_bird IN (0,1))
);
