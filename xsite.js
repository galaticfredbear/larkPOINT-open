// Ko-fi, membership and Discord posts for X. They show in Review → Post to X as the same kind of card as the stories'
// posts, on top of them, so "Post on X ↗", Skip, "Already posted" and Undo all work the same. The owner presses Post on
// X: nothing here signs in to X or posts.
//
// Whatever is on in Review → Post to Bluesky gets a card here too: one Ko-fi and one Discord card a day, and every 3 days
// a membership card in the Ko-fi card's place. One card at a time, the one that has waited longest, and 2 hours after the
// last one that was posted. The texts are Bluesky's, in order and round again, with the full link (X counts any link as
// 23 characters). One that's too long for X is left out.
import {KOFI_KEY, KOFI_POOL, kofiSettings, kofiText, pacific} from './kofiposts.js';
import {MEMBER_KEY, MEMBER_POSTS, MEMBER_CARD, memberSettings, memberDay, memberUrl} from './memberposts.js';
import {INVITE_KEY, INVITE_CARD, inviteSettings, invitePool, inviteChannels} from './inviteposts.js';
import {KOFI_URL} from './public/pages.js';
import {xLength, X_LIMIT} from './xtext.js';

export const X_SITE_APART = 2 * 3600;   // seconds from one posted card to the next
const KEY = /^site:(kofi|member|discord):(\d{4}-\d{2}-\d{2})$/;   // a card: its kind and its day, Pacific time
const parse = text => { try { return JSON.parse(text || 'null'); } catch { return null; } };

// X shows a post's emoji as pictures, and the owner's own script finds its post again by the first 45 characters, so emoji
// that end a short first line go to the end of the text instead. The words stay as they are.
const EARLY = /^([^\n]{0,44}[\p{L}\p{N}\p{P}]) *([^\p{L}\p{N}\p{P}\s]+)\n/u;
const forX = text => { const [all, line, emoji] = EARLY.exec(text) || []; return all ? `${line}\n${text.slice(all.length)} ${emoji}` : text; };
export function xSitePools({base, invite, channels}) {
  const linked = (posts, url) => posts.map(p => `${forX(p)}\n\n${url}`).filter(text => xLength(text) <= X_LIMIT);
  return {kofi: KOFI_POOL.map(kofiText), member: linked(MEMBER_POSTS, memberUrl(base)), discord: linked(invitePool(channels), invite)};
}
// What's on, and each kind's last mark (app_state 'xsite:<kind>'): {day, at, n, posted, prev}. n: which text it was;
// posted: when one of its kind was last posted; prev: the mark before it, for Undo.
async function load(db) {
  const rows = (await db.prepare("SELECT key,value FROM app_state WHERE key IN (?,?,?) OR key GLOB 'xsite:*'").bind(KOFI_KEY, MEMBER_KEY, INVITE_KEY).all()).results;
  const value = key => parse(rows.find(r => r.key === key)?.value), invite = inviteSettings(value(INVITE_KEY));
  return {invite: invite.url, on: {kofi: kofiSettings(value(KOFI_KEY)).mode !== 'off', member: memberSettings(value(MEMBER_KEY)).on, discord: invite.on && !invite.dead},
    marks: {kofi: value('xsite:kofi'), member: value('xsite:member'), discord: value('xsite:discord')}};
}
const following = (mark, pool) => (mark ? (mark.n + 1) % pool.length : 0);

// The card Review shows at t, in the shape of the X poster's own (worker.js xQueue), or null.
export async function xSiteCard(env, t) {
  const {invite, on, marks} = await load(env.DB), {day} = pacific(t), base = `https://${env.SITE_HOST || 'larkpointnews.com'}`;
  if (t < Math.max(...Object.values(marks).map(m => m?.posted || 0)) + X_SITE_APART) return null;
  // A day has one ask: the membership card on its day (memberposts.js), or else the Ko-fi card.
  const member = on.member && marks.kofi?.day !== day && memberDay(day, marks.member?.day);
  const [kind] = [member ? 'member' : on.kofi && 'kofi', on.discord && 'discord'].filter(k => k && marks[k]?.day !== day)
    .sort((a, b) => (marks[a]?.at || 0) - (marks[b]?.at || 0));
  if (!kind) return null;
  const pool = xSitePools({base, invite, channels: kind === 'discord' ? await inviteChannels(env.DB, t) : []})[kind];
  const [url, title, tag] = {kofi: [KOFI_URL, 'Support LarkPoint on Ko-fi', 'Ko-fi'], member: [memberUrl(base), MEMBER_CARD.title, 'Memberships'], discord: [invite, INVITE_CARD.title, 'Discord']}[kind];
  return {key: `site:${kind}:${day}`, url, title, tag, text: pool[following(marks[kind], pool)], at: 0, by: 'template', failed: false};
}

// POST /api/xpost {action: 'posted'|'skip'|'undo', key} for one of these cards. deps: json, error, ADMIN_CHECK and now from
// worker.js. Every write re-checks admin access in the same statement, like the other Review writes.
export async function xSiteMark(env, session, data, {json, error, ADMIN_CHECK, now}) {
  if (!session?.admin) return error('Unlock admin access first.', 403);
  const m = KEY.exec(String(data?.key));
  if (!m || !['posted', 'skip', 'undo'].includes(data.action)) return error('Choose a listed post and action.', 400);
  const [, kind, day] = m, t = now(), {invite, marks} = await load(env.DB), last = marks[kind];
  let mark = null;
  if (data.action === 'undo') {
    if (last?.day !== day) return error('That post can\'t be put back.', 409);
    mark = last.prev;
  } else {
    // Today's card, or yesterday's on a page left open over midnight.
    if (last?.day >= day || ![pacific(t).day, pacific(t - 86400).day].includes(day)) return error('That post isn\'t waiting any more. Reload the page.', 409);
    const pool = xSitePools({base: `https://${env.SITE_HOST}`, invite, channels: await inviteChannels(env.DB, t)})[kind];
    mark = {day, at: t, n: following(last, pool), posted: data.action === 'posted' ? t : last?.posted || 0, prev: last && {...last, prev: null}};
  }
  const admin = [session.id, session.userId], key = `xsite:${kind}`;
  const saved = await (mark ? env.DB.prepare(`INSERT INTO app_state(key,value) SELECT ?,? WHERE 1=1${ADMIN_CHECK} ON CONFLICT(key) DO UPDATE SET value=excluded.value`).bind(key, JSON.stringify(mark), ...admin)
    : env.DB.prepare(`DELETE FROM app_state WHERE key=?${ADMIN_CHECK}`).bind(key, ...admin)).run();
  return saved.meta.changes ? json({ok: true}) : error('Admin access ended. Unlock it again and retry.', 403);
}
