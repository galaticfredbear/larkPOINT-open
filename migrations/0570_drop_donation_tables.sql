-- Dec 20, 2026: donations moved to Ko-fi (the Support page links there), and the Stripe keys and webhook are deleted.
-- Nothing reads the donation tables from 0142_support.sql any more, so they go, with their indexes. On the day they held
-- one old $10 test checkout and its Stripe event, and no supporters or suggestions.
DROP TABLE IF EXISTS suggestions;
DROP TABLE IF EXISTS stripe_events;
DROP TABLE IF EXISTS support_checkouts;
DROP TABLE IF EXISTS supporters;
