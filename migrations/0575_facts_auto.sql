-- Key facts LarkPoint filled in itself, because the draft came without them (autofacts.js): 1. Review says so, and a writer's
-- or the owner's own facts turn it back to 0.
ALTER TABLE stories ADD COLUMN facts_auto INTEGER NOT NULL DEFAULT 0 CHECK (facts_auto IN (0,1));
