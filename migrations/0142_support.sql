-- Wanna support? Donations through Stripe (support.js). Card details, names and email addresses stay with Stripe:
-- LarkPoint keeps which account a donation was for, its thank-you tier and dates, and for monthly support the Stripe
-- customer and subscription IDs, so the reader can manage it from the Support page.

-- What each supporting account gets right now.
CREATE TABLE supporters (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  -- One-time donations: boosted story suggestions until boost_until, at tier 1 to 4 (from $5, $10, $15, $20).
  boost_tier INTEGER NOT NULL DEFAULT 0 CHECK(boost_tier BETWEEN 0 AND 4),
  boost_until INTEGER NOT NULL DEFAULT 0,
  -- Monthly support: perks until the paid month ends plus a few days, the monthly amount, and whether it renews.
  monthly_until INTEGER NOT NULL DEFAULT 0,
  monthly_cents INTEGER NOT NULL DEFAULT 0,
  renews INTEGER NOT NULL DEFAULT 0,
  customer TEXT,
  subscription TEXT,
  -- Whether the Stripe records above are from live mode (1) or test mode (0).
  live INTEGER NOT NULL DEFAULT 0,
  -- Monthly supporters' choices: the optional ★ Supporter badge on comments (off until they turn it on), and boosted
  -- notifications (on until they turn them off).
  badge INTEGER NOT NULL DEFAULT 0,
  notify_boost INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX supporters_subscription ON supporters(subscription);

-- Checkouts started on LarkPoint: which account (none for a donation without one) a Stripe Checkout is for.
-- The random id goes to Stripe as client_reference_id. Deleted after 30 days.
CREATE TABLE support_checkouts (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  monthly INTEGER NOT NULL DEFAULT 0,
  cents INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  paid_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX support_checkouts_time ON support_checkouts(created_at);

-- Stripe events already handled, since Stripe can send one more than once. Deleted after 30 days.
CREATE TABLE stripe_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX stripe_events_time ON stripe_events(at);

-- Story suggestions from supporters (Review → Suggestions), highest tier first. Deleted 90 days after they're read.
CREATE TABLE suggestions (
  id INTEGER PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  tier INTEGER NOT NULL CHECK(tier BETWEEN 1 AND 4),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 120),
  message TEXT NOT NULL CHECK(length(message) BETWEEN 10 AND 1500),
  created_at INTEGER NOT NULL,
  read_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX suggestions_order ON suggestions(read_at, tier, created_at);
