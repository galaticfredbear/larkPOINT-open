-- Account-level "never track me": when set, analytics never load for this account on any device.
-- For the admin (owner) account it can only be changed while admin access is unlocked.
ALTER TABLE users ADD COLUMN no_track INTEGER NOT NULL DEFAULT 0 CHECK(no_track IN (0,1));
