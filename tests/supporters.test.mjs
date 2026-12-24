// Run with: npm test Ko-fi supporter tiers (supporters.js): the tiers and their birds, which tier a Ko-fi payment is,
// Ko-fi's notice as it arrives, and what an account's payments give it.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TIERS, tierFor, parseKofi, supportStatus, MEMBERSHIP_DAYS, GIFT_CARD_DAYS} from '../supporters.js';

const DAY = 86400;

test('TIERS: a Bronze Duck for one-time gifts and five monthly tiers, each with its own bird', () => {
  assert.deepEqual(TIERS.map(t => [t.id, t.name, t.price, t.monthly, t.bird]), [
    ['duck', 'Bronze Duck', 0, false, 'duck'], ['lark5', 'Lark-5 Starglider', 5, true, 'lark'], ['swift10', 'Swift-10 Comet Jet', 10, true, 'swift'],
    ['falcon15', 'Falcon-15 Orbiter', 15, true, 'falcon'], ['eagle20', 'Eagle-20 Starship', 20, true, 'eagle'], ['macaw50', 'Macaw-50 Aurora', 50, true, 'macaw']]);
  assert.equal(new Set(TIERS.map(t => t.bird)).size, TIERS.length, 'each tier its own bird');
  assert.deepEqual([MEMBERSHIP_DAYS, GIFT_CARD_DAYS], [35, 30]);
});

test('tierFor: Ko-fi\'s tier name first (any case or punctuation), then the dollar amount; one-time gifts are ducks', () => {
  assert.equal(tierFor({subscription: true, tierName: 'Falcon-15 Orbiter', amountCents: 1500, currency: 'USD'}), 'falcon15');
  assert.equal(tierFor({subscription: true, tierName: 'falcon 15 orbiter', amountCents: 999, currency: 'EUR'}), 'falcon15');
  assert.equal(tierFor({subscription: true, tierName: 'Something else', amountCents: 2000, currency: 'USD'}), 'eagle20');
  assert.equal(tierFor({subscription: true, tierName: null, amountCents: 5000, currency: 'USD'}), 'macaw50');
  assert.equal(tierFor({subscription: true, tierName: null, amountCents: 1200, currency: 'USD'}), 'swift10');
  assert.equal(tierFor({subscription: true, tierName: null, amountCents: 300, currency: 'USD'}), 'duck', 'under $5 a month: a gift');
  assert.equal(tierFor({subscription: true, tierName: null, amountCents: 5000, currency: 'EUR'}), 'duck', 'no tier name and not dollars: a gift');
  assert.equal(tierFor({subscription: false, tierName: 'Eagle-20 Starship', amountCents: 2000, currency: 'USD'}), 'duck', 'a one-time gift is a duck');
});

const body = data => 'data=' + encodeURIComponent(JSON.stringify(data));
const NOTICE = {verification_token: 'tok-123', message_id: '3a1fac0c-f960-4506-a60e-824979a74e74', timestamp: '2026-12-22T10:00:00Z', type: 'Subscription',
  is_subscription_payment: true, is_first_subscription_payment: true, amount: '15.00', currency: 'USD', email: 'Jo.Example@Example.com',
  tier_name: 'Falcon-15 Orbiter', kofi_transaction_id: '0a1fac0c-f960-4506-a60e-824979a74e71', from_name: 'Jo', message: 'hi', is_public: true};

test('parseKofi: Ko-fi\'s notice (its form field "data"), checked; names and messages are never kept', () => {
  const p = parseKofi(body(NOTICE));
  assert.deepEqual(p, {token: 'tok-123', messageId: NOTICE.message_id, txnId: NOTICE.kofi_transaction_id, kind: 'membership', tier: 'falcon15',
    amountCents: 1500, currency: 'USD', paidAt: Date.parse(NOTICE.timestamp) / 1000, email: 'jo.example@example.com'});
  const gift = parseKofi(body({...NOTICE, type: 'Donation', is_subscription_payment: false, tier_name: null, amount: '3.50'}));
  assert.deepEqual([gift.kind, gift.tier, gift.amountCents], ['donation', 'duck', 350]);
  for (const broken of ['', 'data=', 'data=%7Bnot json', body({...NOTICE, email: 'nope'}), body({...NOTICE, amount: 'lots'}), body({...NOTICE, message_id: ''}),
    body({...NOTICE, timestamp: 'yesterday'}), body({...NOTICE, currency: 'dollars'}), body({...NOTICE, verification_token: 7})]) assert.equal(parseKofi(broken), null, broken.slice(0, 50));
  assert.equal(parseKofi(body({...NOTICE, type: 'Shop Order'})), null, 'shop orders and commissions give nothing');
  assert.equal(parseKofi(body({...NOTICE, type: 'Commission'})), null);
});

test('supportStatus: the best tier paid in the last 35 days; a lapsed member keeps a Bronze Duck; the card hides for members and for 30 days after a gift', () => {
  const now = 1_800_000_000;
  const m = (tier, ago) => ({kind: 'membership', tier, paid_at: now - ago * DAY}), g = ago => ({kind: 'donation', tier: 'duck', paid_at: now - ago * DAY});
  assert.deepEqual(core(supportStatus([], now)), {tier: null, bird: null, bronze: false, until: 0, cardHidden: false});
  assert.deepEqual(core(supportStatus([m('lark5', 3), m('eagle20', 10)], now)), {tier: 'eagle20', bird: 'eagle', bronze: true, until: now + 25 * DAY, cardHidden: true});
  assert.deepEqual(core(supportStatus([m('eagle20', 40)], now)), {tier: null, bird: 'duck', bronze: true, until: 0, cardHidden: false}, 'lapsed: the duck stays');
  assert.deepEqual(core(supportStatus([g(10)], now)), {tier: null, bird: 'duck', bronze: true, until: 0, cardHidden: true});
  assert.equal(supportStatus([g(31)], now).cardHidden, false);
  assert.equal(supportStatus([m('duck', 2)], now).tier, null, 'a membership under $5 counts as a gift');
});

// The parts of a status the older checks are about (everything but the months, below).
function core({months, since, feathers, ...rest}) { return rest; }
test('supportStatus: months of support in all, and a feather for every 3; a pause costs nothing', () => {
  const at = iso => Date.parse(iso + 'T12:00:00Z') / 1000;
  const paid = (days, tier = 'lark5', kind = 'membership') => days.map(d => ({kind, tier, paid_at: at(d)}));
  const count = (rows, now = at('2027-03-20')) => { const s = supportStatus(rows, now); return [s.months, s.feathers, s.since]; };
  assert.deepEqual(count([]), [0, 0, 0]);
  assert.deepEqual(count(paid(['2027-01-05', '2027-02-05'])), [2, 0, at('2027-01-05')]);
  assert.deepEqual(count(paid(['2027-03-05', '2027-01-05', '2027-02-05'])), [3, 1, at('2027-01-05')], 'whatever order they come in');
  assert.deepEqual(count([...paid(['2027-01-05', '2027-02-05']), ...paid(['2027-02-20'], 'eagle20')]), [2, 0, at('2027-01-05')], 'moving up a tier mid-month is still one month');
  assert.deepEqual(count(paid(['2026-06-05', '2026-07-05', '2027-03-05'])), [3, 1, at('2026-06-05')], 'after a pause, the count goes on');
  assert.deepEqual(count([...paid(['2027-01-05', '2027-02-05'], 'duck'), ...paid(['2027-03-01'], 'duck', 'donation')]), [0, 0, 0], 'gifts and memberships under $5 have no months');
  const year = paid(Array.from({length: 12}, (_, i) => `2026-${String(i + 1).padStart(2, '0')}-05`));
  assert.deepEqual(count(year, at('2026-12-20')), [12, 4, at('2026-01-05')]);
  const lapsed = supportStatus(year, at('2027-06-01'));
  assert.deepEqual([lapsed.tier, lapsed.months, lapsed.feathers], [null, 12, 4], 'kept for when they come back');
});
