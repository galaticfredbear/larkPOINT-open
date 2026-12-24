// Ko-fi supporter tiers. Ko-fi (paid through PayPal) sends LarkPoint a notice for every payment (POST /api/kofi); a
// reader links the email they used on Ko-fi to their account, and their payments give that account its bird and perks.
// The main site stays free and as it is. LarkPoint never keeps a supporter's email or name: only a keyed fingerprint of
// the email (worker.js mac()), to match payments.
import {createHmac, timingSafeEqual} from 'node:crypto';

// The tiers: names, birds and prices in one list (the owner can change them). One-time gifts are Bronze Ducks.
export const TIERS = [
  {id: 'duck', name: 'Bronze Duck', price: 0, monthly: false, bird: 'duck'},
  {id: 'lark5', name: 'Lark-5 Starglider', price: 5, monthly: true, bird: 'lark'},
  {id: 'swift10', name: 'Swift-10 Comet Jet', price: 10, monthly: true, bird: 'swift'},
  {id: 'falcon15', name: 'Falcon-15 Orbiter', price: 15, monthly: true, bird: 'falcon'},
  {id: 'eagle20', name: 'Eagle-20 Starship', price: 20, monthly: true, bird: 'eagle'},
  {id: 'macaw50', name: 'Macaw-50 Aurora', price: 50, monthly: true, bird: 'macaw'},
];
// A membership's perks last 35 days after each payment (a missed month ends them); the Ko-fi card stays hidden for 30
// days after a one-time gift.
export const MEMBERSHIP_DAYS = 35;
export const GIFT_CARD_DAYS = 30;
// A feather for every 3 months of support in all, so a pause costs nothing.
export const FEATHER_MONTHS = 3;
const DAY = 86400;
const MONTHLY = TIERS.filter(t => t.monthly);
const byId = new Map(TIERS.map(t => [t.id, t]));
const plain = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

// Which tier a Ko-fi payment is: Ko-fi's tier name matched to ours (any case or punctuation), otherwise the monthly
// dollar amount (5, 10, 15, 20 or 50 and up). A one-time gift, a membership under $5, or one in another currency
// without a matching name, is a Bronze Duck.
export function tierFor({subscription, tierName, amountCents, currency}) {
  if (!subscription) return 'duck';
  const named = MONTHLY.find(t => plain(t.name) === plain(tierName) || plain(t.id) === plain(tierName));
  if (named) return named.id;
  if (currency !== 'USD') return 'duck';
  const fits = MONTHLY.filter(t => t.price * 100 <= amountCents);
  return fits.length ? fits[fits.length - 1].id : 'duck';
}

// Ko-fi's notice: a form with one field, data, holding JSON. Only what LarkPoint needs is kept; names, messages and
// the rest are dropped. Shop orders and commissions give nothing (null), and so does anything malformed.
export function parseKofi(formText) {
  let d;
  try { d = JSON.parse(new URLSearchParams(String(formText ?? '')).get('data') || ''); } catch { return null; }
  if (!d || typeof d !== 'object') return null;
  const type = String(d.type ?? '');
  if (type !== 'Donation' && type !== 'Subscription') return null;
  const amount = /^\d{1,6}(\.\d{1,2})?$/.test(String(d.amount ?? '')) ? Math.round(Number(d.amount) * 100) : NaN;
  const paidAt = Date.parse(String(d.timestamp ?? '')) / 1000;
  const email = String(d.email ?? '').trim().toLowerCase();
  const id = v => (typeof v === 'string' && /^[A-Za-z0-9-]{1,100}$/.test(v) ? v : '');
  if (typeof d.verification_token !== 'string' || !d.verification_token || !id(d.message_id) || !Number.isFinite(amount) || !Number.isFinite(paidAt) ||
    !/^[A-Z]{3}$/.test(String(d.currency ?? '')) || !/^[^\s@<>"']{1,100}@[^\s@<>"']{1,150}\.[^\s@<>"']{2,30}$/.test(email)) return null;
  const subscription = d.is_subscription_payment === true || type === 'Subscription';
  return {token: d.verification_token, messageId: d.message_id, txnId: id(d.kofi_transaction_id), kind: subscription ? 'membership' : 'donation',
    tier: tierFor({subscription, tierName: d.tier_name, amountCents: amount, currency: d.currency}), amountCents: amount, currency: d.currency,
    paidAt: Math.floor(paidAt), email};
}

// What an account's linked payments ({kind, tier, paid_at}) give it now: the best monthly tier paid for in the last 35
// days (and until when), a Bronze Duck for anyone who has ever given, and whether the Ko-fi card hides (a member, or a
// one-time gift in the last 30 days).
export function supportStatus(rows, now) {
  let tier = null, until = 0, card = false, since = 0;
  const months = new Set();   // calendar months (UTC) with a monthly payment: moving up a tier mid-month is still one
  for (const r of rows) {
    const t = byId.get(r.tier);
    if (r.kind === 'membership' && t?.monthly && now - r.paid_at < MEMBERSHIP_DAYS * DAY && (!tier || t.price > byId.get(tier).price)) { tier = t.id; until = r.paid_at + MEMBERSHIP_DAYS * DAY; }
    else if (r.kind === 'membership' && t?.monthly && r.tier === tier) until = Math.max(until, r.paid_at + MEMBERSHIP_DAYS * DAY);
    if (now - r.paid_at < GIFT_CARD_DAYS * DAY) card = true;
    if (r.kind === 'membership' && t?.monthly) {
      months.add(new Date(r.paid_at * 1000).toISOString().slice(0, 7));
      since = since ? Math.min(since, r.paid_at) : r.paid_at;
    }
  }
  const bronze = rows.length > 0;
  return {tier, bird: tier ? byId.get(tier).bird : bronze ? 'duck' : null, bronze, until, cardHidden: Boolean(tier) || card,
    months: months.size, since, feathers: Math.floor(months.size / FEATHER_MONTHS)};
}

// ---- Storage (migrations/0573_supporters.sql). emailKey is the Worker's keyed fingerprint of the email.
// Ko-fi's verification token against the KOFI_VERIFICATION_TOKEN secret, in constant time (both hashed first, so the
// lengths match too).
export function sameSecret(given, secret) {
  if (typeof given !== 'string' || typeof secret !== 'string' || !given || !secret) return false;
  const h = v => createHmac('sha256', 'kofi-token').update(v).digest();
  return timingSafeEqual(h(given), h(secret));
}
// A request's body as text, at most max bytes (null past that), read a piece at a time, so a body sent without a
// Content-Length can't make the Worker hold more than that.
export async function readSmall(req, max = 16384) {
  const reader = req.body?.getReader();
  if (!reader) return '';
  const parts = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.byteLength; }
  return new TextDecoder().decode(all);
}
// A Ko-fi notice, once (Ko-fi may send one again). Returns 1 when new, 0 when already stored.
export async function recordPayment(db, p, emailKey) {
  const r = await db.prepare(`INSERT OR IGNORE INTO kofi_payments(message_id,txn_id,kind,tier,amount_cents,currency,paid_at,email_key)
    VALUES(?,?,?,?,?,?,?,?)`).bind(p.messageId, p.txnId || '', p.kind, p.tier, p.amountCents, p.currency, p.paidAt, emailKey).run();
  return r.meta.changes;
}
// Links a Ko-fi email (its key) to an account: 'linked', 'taken' (another account has it) or 'unknown' (no notice
// from that email has arrived).
export async function linkSupporter(db, userId, emailKey) {
  if (!await db.prepare('SELECT 1 AS paid FROM kofi_payments WHERE email_key=? LIMIT 1').bind(emailKey).first()) return 'unknown';
  const owner = await db.prepare('SELECT user_id FROM kofi_links WHERE email_key=?').bind(emailKey).first();
  if (owner) return owner.user_id === userId ? 'linked' : 'taken';
  await db.prepare('INSERT OR IGNORE INTO kofi_links(email_key,user_id) VALUES(?,?)').bind(emailKey, userId).run();
  return 'linked';
}
export async function unlinkSupporter(db, userId) {
  return (await db.prepare('DELETE FROM kofi_links WHERE user_id=?').bind(userId).run()).meta.changes;
}
const LINKED = 'SELECT l.user_id,p.kind,p.tier,p.paid_at FROM kofi_links l JOIN kofi_payments p ON p.email_key=l.email_key';
// What an account gets now (supportStatus), and whether it has linked any Ko-fi email.
export async function supportFor(db, userId, now) {
  const [rows, link, settings] = await Promise.all([db.prepare(LINKED + ' WHERE l.user_id=?').bind(userId).all(),
    db.prepare('SELECT 1 AS yes FROM kofi_links WHERE user_id=? LIMIT 1').bind(userId).first(),
    db.prepare('SELECT show_bird FROM supporter_settings WHERE user_id=?').bind(userId).first()]);
  return {...supportStatus(rows.results, now), linked: Boolean(link), showBird: settings?.show_bird !== 0};
}
// SQL that finds an account whose monthly tier of this price or up runs now: for "something monthly is due" in Review.
export const memberNow = price => `SELECT 1 FROM kofi_links l JOIN kofi_payments p ON p.email_key=l.email_key WHERE p.kind='membership'
  AND p.tier IN (${MONTHLY.filter(t => t.price >= price).map(t => `'${t.id}'`).join()}) AND p.paid_at>unixepoch()-${MEMBERSHIP_DAYS * DAY}`;
// Show my bird: whether an account's bird and feathers show by its name on comments (on unless it was turned off).
export async function setShowBird(db, userId, show) {
  await db.prepare('INSERT INTO supporter_settings(user_id,show_bird) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET show_bird=excluded.show_bird').bind(userId, show ? 1 : 0).run();
}
// The owner's own account: every tier's perks without Ko-fi, and LarkPoint's phoenix, the admin's badge, in place of a
// tier's bird. It isn't a tier, so nobody can join it. Flying since the day of the first story.
export const OWNER_BIRD = 'phoenix';
export async function ownerSupport(db, userId, now) {
  const [first, settings] = await Promise.all([db.prepare('SELECT unixepoch(date) AS day FROM stories ORDER BY id LIMIT 1').first(),
    db.prepare('SELECT show_bird FROM supporter_settings WHERE user_id=?').bind(userId).first()]);
  const month = unix => { const d = new Date(unix * 1000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  const since = first?.day || now, months = month(now) - month(since) + 1;
  return {tier: OWNER_BIRD, bird: OWNER_BIRD, bronze: false, until: 0, cardHidden: true, months, since, feathers: Math.floor(months / FEATHER_MONTHS),
    linked: false, showBird: settings?.show_bird !== 0, owner: true};
}
// Linked payments grouped by account, as each one's support now. A list of accounts goes into a query as one JSON value,
// because D1 takes at most 100 values per query, and a busy story can have more commenters than that.
const AMONG = 'l.user_id IN (SELECT value FROM json_each(?))';
function statuses(rows, now) {
  const byUser = new Map();
  for (const r of rows) (byUser.get(r.user_id) || byUser.set(r.user_id, []).get(r.user_id)).push(r);
  return new Map([...byUser].map(([id, list]) => [id, supportStatus(list, now)]));
}
// Each listed account's support now, for those that linked a Ko-fi email (the Flight Crew wall, crew.js).
export async function supportersAmong(db, userIds, now) {
  return statuses((await db.prepare(`${LINKED} WHERE ${AMONG}`).bind(JSON.stringify(userIds)).all()).results, now);
}
// Each listed account's bird and feathers (for its comments), only for accounts that have one and show it. Feathers go
// with a monthly tier: a lapsed member's come back when they do. The owner's account (owner) has the phoenix.
export async function birdsFor(db, userIds, now, owner = '') {
  const ids = [...new Set(userIds)], birds = new Map();
  if (!ids.length) return birds;
  if (owner && ids.includes(owner)) {
    ids.splice(ids.indexOf(owner), 1);
    if ((await db.prepare('SELECT show_bird FROM supporter_settings WHERE user_id=?').bind(owner).first())?.show_bird !== 0) birds.set(owner, {bird: OWNER_BIRD, feathers: 0});
    if (!ids.length) return birds;
  }
  const rows = (await db.prepare(`${LINKED} LEFT JOIN supporter_settings s ON s.user_id=l.user_id WHERE COALESCE(s.show_bird,1)=1 AND ${AMONG}`).bind(JSON.stringify(ids)).all()).results;
  for (const [id, s] of statuses(rows, now)) if (s.bird) birds.set(id, {bird: s.bird, feathers: s.tier ? s.feathers : 0});
  return birds;
}
// The nightly cleanup: notices no account has linked go after 90 days.
export const SUPPORTERS_CLEANUP = 'DELETE FROM kofi_payments WHERE paid_at<unixepoch()-90*86400 AND email_key NOT IN (SELECT email_key FROM kofi_links)';
// Review > Supporters (admin only): members by tier now, the linked accounts, and the latest notices (never an email).
// A notice whose token isn't the one saved in Cloudflare is turned away. When that last happened is kept, so Review can
// tell a wrong token from Ko-fi never having reached LarkPoint. Only the time, and written at most once a minute.
const REFUSED_KEY = 'kofi:refused';
let refusedNoted = -60;
export async function noteRefused(db, now) {
  if (now - refusedNoted < 60) return;
  refusedNoted = now;
  await db.prepare('INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(REFUSED_KEY, String(now)).run();
}

export async function supportersArea(db, now) {
  const [links, recent, refused] = await Promise.all([
    db.prepare(`SELECT u.username,${LINKED.slice(7)} JOIN users u ON u.id=l.user_id`).all(),
    db.prepare(`SELECT p.paid_at,p.kind,p.tier,p.amount_cents,p.currency,EXISTS(SELECT 1 FROM kofi_links l WHERE l.email_key=p.email_key) AS linked
      FROM kofi_payments p ORDER BY p.paid_at DESC LIMIT 50`).all(),
    db.prepare('SELECT value FROM app_state WHERE key=? AND CAST(value AS INTEGER)>(SELECT COALESCE(MAX(created_at),0) FROM kofi_payments)').bind(REFUSED_KEY).first()]);
  const byUser = new Map();
  for (const r of links.results) (byUser.get(r.username) || byUser.set(r.username, []).get(r.username)).push(r);
  const linked = [...byUser].map(([username, rows]) => ({username, ...supportStatus(rows, now)})).sort((a, b) => a.username.localeCompare(b.username));
  const members = Object.fromEntries(TIERS.map(t => [t.id, 0]));
  for (const x of linked) if (x.tier) members[x.tier]++;
  return {members, linked, refused: Number(refused?.value) || null, recent: recent.results.map(r => ({paid_at: r.paid_at, kind: r.kind, tier: r.tier, amount: r.amount_cents / 100, currency: r.currency, linked: Boolean(r.linked)}))};
}
