// The bot API (/api/bot/...) for the site owner's own bots: moderation, fact-check, writer, newsletter, site health
// and the assistant bot. Each bot has its own token with only the scopes it needs. BOTS.md lists the endpoints.
//
// - A token is "lpk_" plus 43 random characters (256 bits). Only its SHA-256 hash is stored (bot_tokens). The admin
//   sees a token once, when creating it in Review > Bots, and can revoke it there. Every token expires.
// - Tokens only work in the Authorization header ("Bearer lpk_..."), never in an address, and only on /api/bot/.
//   Cookies are ignored here: no signed-in session is used, and a token can't reach the rest of the API.
// - Bots can't publish, reject, remove or delete anything. They can't see or change tokens. They never get user IDs,
//   emails, editor notes, the Readers page, donations or settings. Comments show only their public username.
// - Every call made with a known token, allowed or refused, goes in the audit log (bot_audit): which token, the
//   action, its target (a story, draft, comment or correction number), the status and the time. Never the request,
//   an IP address or a token. Refused calls are logged at most once a minute per token, so a stuck bot can't fill it.
import {createHash, randomBytes} from 'node:crypto';
import {validate as checkDrafts, categoryName, cleanUrl, clean, today, styleProblems, factsJson, readFacts} from './draftrules.js';
import {autoFacts} from './autofacts.js';
import {PUBLIC} from './readers.js';
import {tokenInAddress} from './logs.js';

const DAY = 86400;
export const SCOPES = {
  read: 'Read public stories, drafts, comments and site health',
  moderate: 'Hold, release and flag comments',
  drafts: 'Write drafts and edit its own drafts (never publish)',
  corrections: 'Propose corrections to published stories'
};
export const TOKEN_DAYS = [7, 30, 90, 180, 365];
export const MAX_TOKENS = 20;                 // active (not revoked, not expired) at one time
// What one token may do: [how many, per this many seconds].
export const LIMITS = {calls: [60, 60], moderate: [60, 3600], drafts: [20, DAY], edits: [100, DAY], corrections: [20, DAY]};
const UNKNOWN_LIMIT = [30, 3600];             // calls with a token that doesn't exist, per network
const BODY_LIMIT = 32768;
const KNOWN_DAYS = 90;                        // a bot's draft can't repeat a story from this many days back
const PENDING_FIXES = 5;                      // proposed corrections waiting per story, from all bots
const NAME = /^[a-z][a-z0-9-]{1,29}$/;
const TOKEN = /^lpk_[A-Za-z0-9_-]{43}$/;

export const newToken = () => 'lpk_' + randomBytes(32).toString('base64url');
export const tokenHash = token => createHash('sha256').update(token).digest('hex');
export const validName = name => typeof name === 'string' && NAME.test(name);
// The token from "Authorization: Bearer lpk_...", or null.
export function bearer(header) {
  const m = /^Bearer +(\S+)$/i.exec(String(header || '').trim());
  return m && TOKEN.test(m[1]) ? m[1] : null;
}
export function parseScopes(raw) {
  try { const list = JSON.parse(raw); return Array.isArray(list) ? list.filter(s => Object.hasOwn(SCOPES, s)) : []; }
  catch { return []; }
}
// Plain text that may keep paragraph breaks (a story summary); everything else uses clean() (one line).
export const plain = v => typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g, '')
  .split('\n').map(line => line.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim() : '';

// Hold and flag reasons say which bot did it. Only holds that start this way can be released by a bot.
export const heldBy = (name, reason) => `Held by the ${name} bot: ${reason}`.slice(0, 300);
export const flaggedBy = (name, reason) => `Account flagged by the ${name} bot: ${reason}`;
const BOT_HOLD = "reason LIKE 'Held by the % bot: %' AND reason NOT LIKE '%Account flagged by the %'";

// The address patterns, for the access log (no numbers from the address are logged).
export const BOT_PATH = /^\/api\/bot\/(?:me|health|stories|comments|drafts|corrections)(?:\/\d{1,12}(?:\/(?:hold|release|flag))?)?$/;
export const botLogPath = p => BOT_PATH.test(p) ? p.replace(/\/\d+(?=\/|$)/g, '/:id') : '/api/bot/(other)';

const ok = (body, target = '', status = 200) => ({status, body, target});
const fail = (status, error, extra = {}, target = '') => ({status, body: {error, ...extra}, target});
const ID = '(\\d{1,12})';
const ROUTES = [
  ['GET', '/api/bot/me', null, 'me', me],
  ['GET', '/api/bot/stories', 'read', 'stories.list', listStories],
  ['GET', `/api/bot/stories/${ID}`, 'read', 'stories.get', getStory],
  ['GET', '/api/bot/comments', 'read', 'comments.list', listComments],
  ['GET', '/api/bot/health', 'read', 'health', health],
  ['POST', `/api/bot/comments/${ID}/hold`, 'moderate', 'comments.hold', hold],
  ['POST', `/api/bot/comments/${ID}/release`, 'moderate', 'comments.release', release],
  ['POST', `/api/bot/comments/${ID}/flag`, 'moderate', 'comments.flag', flag],
  ['GET', '/api/bot/drafts', 'drafts', 'drafts.list', listDrafts],
  ['POST', '/api/bot/drafts', 'drafts', 'drafts.create', createDraft],
  ['PATCH', `/api/bot/drafts/${ID}`, 'drafts', 'drafts.edit', editDraft],
  ['GET', '/api/bot/corrections', 'corrections', 'corrections.list', listCorrections],
  ['POST', '/api/bot/corrections', 'corrections', 'corrections.propose', proposeCorrection]
].map(([method, path, scope, action, run]) => ({method, path: new RegExp(`^${path}$`), scope, action, run}));

// deps (from worker.js): json, error, rateLimit, network(req,env), reviewCounts(env), versionInfo(env),
// uptimeSummary(state), UPTIME_STATE.
export async function botApi(req, env, deps) {
  const url = new URL(req.url);
  const matches = ROUTES.filter(r => r.path.test(url.pathname));
  if (!matches.length) return deps.error('Unknown address. BOTS.md lists the bot API.', 404);
  const route = matches.find(r => r.method === req.method);
  if (!route) return withHeaders(deps.error('Unsupported method.', 405), {Allow: matches.map(r => r.method).join(', ')});
  // A token in an address ends up in logs and browser history, so it's refused even when it's real, and a real one is
  // revoked at once.
  if (tokenInAddress(url))
    return deps.error(await revokeSent(env, url)
      ? 'That token was sent in the address, where logs and browser histories keep it, so it has been revoked. Make a new one in Review → Bots and send it only in the Authorization header.'
      : 'Send the token in the Authorization header, never in the address.', 400);
  const token = bearer(req.headers.get('Authorization'));
  if (!token) return unauthorized(deps, 'Send your bot token in the Authorization header: Bearer lpk_…');
  const row = await env.DB.prepare('SELECT id,name,scopes,created_at,expires_at,revoked_at,last_used_at FROM bot_tokens WHERE hash=?')
    .bind(tokenHash(token)).first();
  if (!row) {
    if (!await deps.rateLimit(env, 'bot-unknown:' + deps.network(req, env), ...UNKNOWN_LIMIT)) return tooMany(deps, UNKNOWN_LIMIT[1]);
    return unauthorized(deps, 'That token isn\'t valid.');
  }
  const t = Math.floor(Date.now() / 1000);
  const bot = {id: row.id, name: row.name, scopes: parseScopes(row.scopes), created_at: row.created_at, expires_at: row.expires_at};
  const target = route.path.exec(url.pathname)[1];
  const what = target ? `${NOUNS[route.action.split('.')[0]]} ${target}` : '';
  // Refusals are logged at most once a minute per token.
  const refuse = async (res, status) => {
    if (await deps.rateLimit(env, 'bot-refused:' + bot.id, 1, 60)) await record(env, bot.id, route.action, what, status, row.last_used_at);
    return res;
  };
  if (row.revoked_at) return refuse(unauthorized(deps, 'This token was revoked. Ask the site owner for a new one.'), 401);
  if (row.expires_at <= t) return refuse(unauthorized(deps, 'This token has expired. Ask the site owner for a new one.'), 401);
  if (!await deps.rateLimit(env, 'bot:' + bot.id, ...LIMITS.calls)) return refuse(tooMany(deps, LIMITS.calls[1]), 429);
  if (route.scope && !bot.scopes.includes(route.scope))
    return refuse(deps.error(`This token doesn't have the "${route.scope}" scope. The site owner can make a token that does.`, 403), 403);
  let data = {};
  if (req.method === 'POST' || req.method === 'PATCH') {
    const body = await readJson(req);
    if (body.error) {
      await record(env, bot.id, route.action, what, body.error[1], row.last_used_at);
      return deps.error(...body.error);
    }
    data = body.data;
  }
  const result = await route.run(env, bot, {url, data, id: target ? Number(target) : 0, base: url.origin, deps});
  await record(env, bot.id, route.action, result.target || what, result.status, row.last_used_at);
  const res = deps.json(result.body, result.status, {'Cache-Control': 'no-store'});
  return result.status === 429 ? withHeaders(res, {'Retry-After': '3600'}) : res;
}
function withHeaders(res, headers) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
  return out;
}
const unauthorized = (deps, message) => withHeaders(deps.error(message, 401), {'WWW-Authenticate': 'Bearer realm="LarkPoint bots"'});
const tooMany = (deps, seconds) => withHeaders(deps.error('Too many requests. Slow down and try again later.', 429), {'Retry-After': String(seconds)});
const NOUNS = {stories: 'story', comments: 'comment', drafts: 'draft', corrections: 'correction'};
// One audit row. A bot's own call (lastUsed is its token's last_used_at) also updates "last used", at most once a minute.
async function record(env, tokenId, action, target, status, lastUsed = null) {
  const t = Math.floor(Date.now() / 1000);
  const writes = [env.DB.prepare('INSERT INTO bot_audit(token_id,action,target,status,at) VALUES(?,?,?,?,?)').bind(tokenId, action, String(target).slice(0, 40), status, t)];
  if (lastUsed !== null && t - lastUsed >= 60) writes.push(env.DB.prepare('UPDATE bot_tokens SET last_used_at=? WHERE id=?').bind(t, tokenId));
  await env.DB.batch(writes);
}
// Real tokens found in an address (at most 3 are looked up) are revoked, each with an Activity row. Returns how many.
const TOKEN_IN_TEXT = /lpk_[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g;
async function revokeSent(env, url) {
  const found = new Set();
  for (const text of [url.search, ...[...url.searchParams].flat()]) for (const [token] of text.matchAll(TOKEN_IN_TEXT)) found.add(token);
  let revoked = 0;
  for (const token of [...found].slice(0, 3)) {
    const row = await env.DB.prepare('UPDATE bot_tokens SET revoked_at=unixepoch() WHERE hash=? AND revoked_at=0 RETURNING id')
      .bind(tokenHash(token)).first();
    if (row) { revoked++; await record(env, row.id, 'token.sent-in-address', '', 400); }
  }
  return revoked;
}
// The JSON object sent with POST or PATCH. No body at all counts as {} (for release).
async function readJson(req) {
  if (Number(req.headers.get('Content-Length')) > BODY_LIMIT) return {error: ['Request too large.', 413]};
  const raw = await req.text();
  if (raw.length > BODY_LIMIT) return {error: ['Request too large.', 413]};
  if (!raw.trim()) return {data: {}};
  if (!String(req.headers.get('Content-Type') || '').toLowerCase().startsWith('application/json')) return {error: ['Send JSON with Content-Type: application/json.', 415]};
  try {
    const data = JSON.parse(raw);
    return data && typeof data === 'object' && !Array.isArray(data) ? {data} : {error: ['Expected a JSON object.', 400]};
  } catch { return {error: ['Expected JSON.', 400]}; }
}
const limitParam = (url, max = 100, fallback = 50) => {
  const n = Number(url.searchParams.get('limit') || fallback);
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, max) : fallback;
};
const beforeParam = url => {
  const n = Number(url.searchParams.get('before'));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};
const page = (rows, limit, map) => {
  const items = rows.slice(0, limit).map(map);
  return {items, next: rows.length > limit ? items[items.length - 1].id : null};
};
const list = raw => { try { const v = JSON.parse(raw); return Array.isArray(v) ? v : []; } catch { return []; } };
const sec = ms => typeof ms === 'number' && ms > 0 ? Math.floor(ms / 1000) : null;

// ---- Any token ------------------------------------------------------------------------------------------------
async function me(env, bot) {
  return ok({name: bot.name, scopes: bot.scopes, created_at: bot.created_at, expires_at: bot.expires_at,
    limits: Object.fromEntries(Object.entries(LIMITS).map(([k, [n, s]]) => [k, {max: n, seconds: s}]))});
}

// ---- read -----------------------------------------------------------------------------------------------------
const STORY_FIELDS = `s.id,s.status,s.category,s.title,s.date,s.summary,s.unclear,s.sources,s.correction,s.corrected_at,s.batch,s.created_at,
  CASE WHEN s.reviewed_at>0 THEN s.reviewed_at WHEN s.created_at>0 THEN s.created_at END AS published_at`;
const LIVE_OR_DRAFT = `((${PUBLIC}) OR (s.status='pending' AND s.removed=0))`;
export const writtenBy = batch => typeof batch === 'string' && batch.startsWith('bot:') ? batch.slice(4) + ' bot' : batch === 'launch' ? 'launch' : 'drafts run';
function storyOut(r, base) {
  const live = r.status === 'published';
  return {id: r.id, status: live ? 'published' : 'pending', tag: r.category, title: r.title, date: r.date, summary: r.summary, unclear: r.unclear,
    sources: list(r.sources).map(x => ({name: String(x?.name || ''), url: String(x?.url || ''), note: String(x?.note || '')})),
    correction: r.correction || null, corrected_at: r.correction && r.corrected_at > 0 ? r.corrected_at : null,
    created_at: r.created_at, published_at: live ? r.published_at ?? null : null, written_by: writtenBy(r.batch), url: live ? `${base}/story/${r.id}` : null};
}
async function tagName(env, value) {
  const v = String(value || '').trim();
  if (!v || v.length > 60) return null;
  return (await env.DB.prepare('SELECT name FROM categories WHERE slug=? OR lower(name)=lower(?)').bind(v.toLowerCase(), v).first())?.name ?? null;
}
async function listStories(env, bot, {url, base}) {
  const status = url.searchParams.get('status') || 'published';
  if (!['published', 'pending'].includes(status)) return fail(400, 'status must be published or pending.');
  const where = [status === 'published' ? PUBLIC : "s.status='pending' AND s.removed=0"], values = [];
  if (url.searchParams.has('tag')) {
    const name = await tagName(env, url.searchParams.get('tag'));
    if (!name) return fail(400, 'Unknown tag. Use a tag name or its short id, like tech.');
    where.push('s.category=?'); values.push(name);
  }
  const before = beforeParam(url), limit = limitParam(url);
  if (before) { where.push('s.id<?'); values.push(before); }
  const rows = (await env.DB.prepare(`SELECT ${STORY_FIELDS} FROM stories s WHERE ${where.join(' AND ')} ORDER BY s.id DESC LIMIT ?`)
    .bind(...values, limit + 1).all()).results;
  return ok(page(rows, limit, r => storyOut(r, base)));
}
async function getStory(env, bot, {id, base}) {
  const r = await env.DB.prepare(`SELECT ${STORY_FIELDS} FROM stories s WHERE s.id=? AND ${LIVE_OR_DRAFT}`).bind(id).first();
  return r ? ok(storyOut(r, base), 'story ' + id) : fail(404, 'Story unavailable: it isn\'t on the public site or waiting as a draft.', {}, 'story ' + id);
}
const COMMENT_VIEWS = {
  'needs-look': "(c.status='held' OR (c.status='shown' AND c.reports>0))",
  held: "c.status='held'",
  reported: "c.status='shown' AND c.reports>0",
  shown: "c.status='shown'"
};
function commentOut(c) {
  const reason = c.reason || '';
  return {id: c.id, story_id: c.story_id, story_title: c.story_title, story_live: Boolean(c.story_live), body: c.body, status: c.status,
    reason, reports: c.reports, created_at: c.created_at, username: c.username, parent_id: c.parent_id ?? null,
    held_by_bot: c.status === 'held' && /^Held by the [a-z0-9-]+ bot: /.test(reason), flagged: reason.includes('Account flagged by the ')};
}
async function listComments(env, bot, {url}) {
  const view = url.searchParams.get('status') || 'needs-look';
  if (!Object.hasOwn(COMMENT_VIEWS, view)) return fail(400, `status must be one of ${Object.keys(COMMENT_VIEWS).join(', ')}.`);
  const where = [COMMENT_VIEWS[view]], values = [];
  if (url.searchParams.has('story')) {
    const story = Number(url.searchParams.get('story'));
    if (!Number.isSafeInteger(story) || story < 1) return fail(400, 'story must be a story number.');
    where.push('c.story_id=?'); values.push(story);
  }
  const before = beforeParam(url), limit = limitParam(url);
  if (before) { where.push('c.id<?'); values.push(before); }
  // Usernames only: never user IDs or emails.
  const rows = (await env.DB.prepare(`SELECT c.id,c.story_id,s.title AS story_title,(${PUBLIC}) AS story_live,c.body,c.status,c.reason,c.reports,c.created_at,u.username,c.parent_id
    FROM comments c JOIN users u ON u.id=c.user_id JOIN stories s ON s.id=c.story_id WHERE ${where.join(' AND ')} ORDER BY c.id DESC LIMIT ?`)
    .bind(...values, limit + 1).all()).results;
  return ok(page(rows, limit, commentOut));
}
async function health(env, bot, {deps}) {
  const [waiting, state] = await Promise.all([deps.reviewCounts(env), env.UPTIME ? env.UPTIME.get(deps.UPTIME_STATE, 'json') : null]);
  const u = state ? deps.uptimeSummary(state) : {ran: false};
  const uptime = u.ran ? {status: u.status, since: sec(u.since), stale: u.stale, week_percent: u.week,
    last: u.last ? {at: sec(u.last.at), ok: u.last.ok, ms: u.last.ms, why: u.last.why || ''} : null,
    outages: u.outages.map(o => ({from: sec(o.from), to: sec(o.to), why: o.why || ''})),
    share_picture: u.picture ? {at: sec(u.picture.at), ok: u.picture.ok ?? null, ms: u.picture.ms ?? null, story: u.picture.story ?? null,
      why: u.picture.why || u.picture.skipped || '', since: sec(u.picture.since)} : null} : null;
  return ok({ok: true, ...deps.versionInfo(env), maintenance: await deps.maintenanceOn(env), uptime, waiting});
}

// ---- moderate -------------------------------------------------------------------------------------------------
const reasonText = v => { const r = clean(v); return r.length >= 3 && r.length <= 200 ? r : null; };
async function commentState(env, id, message) {
  const c = await env.DB.prepare('SELECT status FROM comments WHERE id=?').bind(id).first();
  return c ? fail(409, message, {status: c.status}, 'comment ' + id) : fail(404, 'Comment unavailable.', {}, 'comment ' + id);
}
async function moderationLimit(env, bot, deps, id) {
  return await deps.rateLimit(env, 'bot-mod:' + bot.id, ...LIMITS.moderate) ? null
    : fail(429, `This token can make ${LIMITS.moderate[0]} moderation changes an hour. Try again later.`, {}, 'comment ' + id);
}
// Hides a shown comment from readers until the admin decides (Review > Comments shows the bot's reason).
async function hold(env, bot, {id, data, deps}) {
  const reason = reasonText(data.reason);
  if (!reason) return fail(400, 'Give a reason of 3 to 200 characters.', {}, 'comment ' + id);
  const limited = await moderationLimit(env, bot, deps, id);
  if (limited) return limited;
  const r = await env.DB.prepare("UPDATE comments SET status='held',reason=?,decided_at=unixepoch() WHERE id=? AND status='shown'")
    .bind(heldBy(bot.name, reason), id).run();
  return r.meta.changes ? ok({ok: true, id, status: 'held'}, 'comment ' + id) : commentState(env, id, 'Only a shown comment can be held.');
}
// Shows a comment again, only when a bot held it. Comments held by the site's own checks (first comments, threats,
// words on the hold list, reader reports) and flagged accounts wait for the admin.
async function release(env, bot, {id, deps}) {
  const limited = await moderationLimit(env, bot, deps, id);
  if (limited) return limited;
  const r = await env.DB.prepare(`UPDATE comments SET status='shown',reason='',decided_at=unixepoch() WHERE id=? AND status='held' AND ${BOT_HOLD}`).bind(id).run();
  return r.meta.changes ? ok({ok: true, id, status: 'shown'}, 'comment ' + id)
    : commentState(env, id, 'Bots can only release comments that a bot held. The site owner decides on the rest.');
}
// Points the admin at the account that wrote a comment: the comment is held (if it was shown) and the reason says
// which bot flagged the account and why. The admin can block the account from Review > Comments.
async function flag(env, bot, {id, data, deps}) {
  const reason = reasonText(data.reason);
  if (!reason) return fail(400, 'Give a reason of 3 to 200 characters.', {}, 'comment ' + id);
  const limited = await moderationLimit(env, bot, deps, id);
  if (limited) return limited;
  const note = flaggedBy(bot.name, reason);
  const r = await env.DB.prepare(`UPDATE comments SET status='held',decided_at=unixepoch(),
      reason=substr(CASE WHEN status='held' AND reason<>'' THEN reason||' · '||? ELSE ? END,1,300) WHERE id=? AND status IN ('shown','held')`)
    .bind(note, note, id).run();
  return r.meta.changes ? ok({ok: true, id, status: 'held', flagged: true}, 'comment ' + id) : commentState(env, id, 'That comment was removed already.');
}

// ---- drafts ---------------------------------------------------------------------------------------------------
const DRAFT_FIELDS = ['category', 'title', 'date', 'summary', 'unclear', 'sources', 'facts'];
// Stories from the last KNOWN_DAYS days (published, drafts and rejected ones), so a bot can't repeat one.
async function knownStories(env, except = 0) {
  const since = Math.floor(Date.now() / 1000) - KNOWN_DAYS * DAY;
  const rows = (await env.DB.prepare('SELECT title,sources,dedupe_key FROM stories WHERE id<>? AND (created_at>? OR reviewed_at>?)').bind(except, since, since).all()).results;
  return rows.map(r => ({title: r.title, sources: list(r.sources), dedupe_key: r.dedupe_key}));
}
// The same checks as the scheduled drafts runs (draftrules.js): sources, wording, dates and repeats.
export async function checkDraft(env, input, except = 0) {
  const category = categoryName(input.category);
  if (!category) return {problems: ['category: use one of the site\'s tags, like Tech or Recalls & Safety.']};
  const story = {...input, category};
  const report = checkDrafts({batch: today(), stories: [story]}, {category, target: 1, max: 1, known: await knownStories(env, except), now: today()});
  const label = `#1 ${category} "${clean(story.title).slice(0, 60)}": `;
  const strip = m => m.startsWith(label) ? m.slice(label.length) : m;
  const checked = report.stories[0];
  const problems = report.errors.map(strip);
  if (!checked && !problems.length) problems.push('The draft couldn\'t be read.');
  return {problems, warnings: report.warnings.map(strip), story: checked};
}
function draftInput(data, base = {}) {
  const out = {...base};
  for (const k of DRAFT_FIELDS) {
    const v = k === 'category' ? data.category ?? data.tag : data[k];
    if (v === undefined) continue;
    // facts (optional): the key facts, {who, what, when, where, why, how}, checked like the drafts runs' (draftrules.js).
    if (k === 'facts') {
      if (v !== null && (typeof v !== 'object' || Array.isArray(v))) return {error: 'facts must be an object with who, what, when and where.'};
      out.facts = v;
      continue;
    }
    if (k === 'sources' ? !Array.isArray(v) : typeof v !== 'string') return {error: `${k} must be ${k === 'sources' ? 'a list' : 'text'}.`};
    out[k] = k === 'sources' ? v.slice(0, 6).map(s => ({name: s?.name, url: s?.url, note: s?.note})) : v;
  }
  return {story: out};
}
// The key facts to store with a checked draft. A draft without the writer's own gets LarkPoint's (autofacts.js), marked
// so Review says so, and the writer is told what they are and how to send better ones.
async function draftFacts(env, story) {
  if (story.facts) return {json: factsJson(story.facts), auto: 0};
  const facts = await autoFacts(env, story);
  return {json: facts && factsJson(facts), auto: facts ? 1 : 0, facts};
}
const and = words => [words.slice(0, -1).join(', '), words.at(-1)].filter(Boolean).join(' and ');
function factsNote(id, facts) {
  const have = ['who', 'what', 'when', 'where'].filter(k => facts?.[k]), missing = ['who', 'what', 'when', 'where'].filter(k => !facts?.[k]);
  return `facts: none sent, so LarkPoint filled in ${and(have) || 'nothing'} from the draft's own words${missing.length ? `; ${and(missing)} ${missing.length > 1 ? 'are' : 'is'} missing` : ''}. ` +
    `Check them, or send your own: PATCH /api/bot/drafts/${id} with "facts": {"who": [...], "what": "...", "when": "...", "where": [...]}.`;
}
const told = (id, warnings, {facts}) => (facts === undefined ? {warnings} : {warnings: [...warnings, factsNote(id, facts)], facts});
const unique = e => /UNIQUE/i.test(String(e?.message || e));
async function listDrafts(env, bot, {url, base}) {
  const before = beforeParam(url), limit = limitParam(url);
  const rows = (await env.DB.prepare(`SELECT s.id,s.status,s.removed,s.category,s.title,s.date,s.created_at,s.reviewed_at,(${PUBLIC}) AS live FROM stories s
    WHERE s.batch=? ${before ? 'AND s.id<?' : ''} ORDER BY s.id DESC LIMIT ?`).bind('bot:' + bot.name, ...(before ? [before] : []), limit + 1).all()).results;
  return ok(page(rows, limit, r => ({id: r.id, status: r.removed ? 'removed' : r.status, tag: r.category, title: r.title, date: r.date,
    created_at: r.created_at, decided_at: r.reviewed_at || null, url: r.live ? `${base}/story/${r.id}` : null})));
}
async function createDraft(env, bot, {data, deps}) {
  const input = draftInput(data);
  if (input.error) return fail(400, input.error);
  const missing = DRAFT_FIELDS.filter(k => k !== 'facts' && input.story[k] === undefined);
  if (missing.length) return fail(400, `Missing: ${missing.join(', ')}.`);
  if (!await deps.rateLimit(env, 'bot-draft:' + bot.id, ...LIMITS.drafts)) return fail(429, `This token can send ${LIMITS.drafts[0]} drafts a day. Try again tomorrow.`);
  const checked = await checkDraft(env, input.story);
  if (checked.problems.length) return fail(400, 'The draft didn\'t pass the checks. Fix the problems and send it again.', {problems: checked.problems, warnings: checked.warnings});
  const s = checked.story, known = await draftFacts(env, s);
  let row;
  try {
    row = await env.DB.prepare(`INSERT INTO stories(category,title,date,summary,unclear,sources,status,batch,created_at,dedupe_key,facts,facts_auto)
      VALUES(?,?,?,?,?,?,'pending',?,unixepoch(),?,?,?) RETURNING id`).bind(s.category, s.title, s.date, s.summary, s.unclear, JSON.stringify(s.sources), 'bot:' + bot.name, s.dedupe_key,
      known.json, known.auto).first();
  } catch (e) {
    if (unique(e)) return fail(409, 'Source 1 was already covered by an earlier story or draft.');
    throw e;
  }
  return ok({id: row.id, status: 'pending', ...told(row.id, checked.warnings, known)}, 'draft ' + row.id, 201);
}
// Only drafts this bot wrote, while they wait for review. Publishing stays with the admin.
async function editDraft(env, bot, {id, data, deps}) {
  const target = 'draft ' + id;
  const row = await env.DB.prepare('SELECT id,category,title,date,summary,unclear,sources,status,removed,batch,facts,facts_auto FROM stories WHERE id=?').bind(id).first();
  if (!row || (row.status !== 'pending' && row.batch !== 'bot:' + bot.name)) return fail(404, 'Draft unavailable.', {}, target);
  if (row.batch !== 'bot:' + bot.name) return fail(403, 'Bots can only edit drafts they wrote.', {}, target);
  if (row.status !== 'pending' || row.removed) return fail(409, `Only drafts waiting for review can be edited. This one is ${row.removed ? 'removed' : row.status}.`, {}, target);
  // The writer's own key facts stay through other edits; the ones LarkPoint filled in follow the text (draftFacts).
  const input = draftInput(data, {category: row.category, title: row.title, date: row.date, summary: row.summary, unclear: row.unclear, sources: list(row.sources),
    ...(readFacts(row.facts) && !row.facts_auto ? {facts: readFacts(row.facts)} : {})});
  if (input.error) return fail(400, input.error, {}, target);
  if (!DRAFT_FIELDS.some(k => (k === 'category' ? data.category ?? data.tag : data[k]) !== undefined)) return fail(400, `Nothing to change. Send any of ${DRAFT_FIELDS.join(', ')}.`, {}, target);
  if (!await deps.rateLimit(env, 'bot-edit:' + bot.id, ...LIMITS.edits)) return fail(429, `This token can make ${LIMITS.edits[0]} draft edits a day. Try again tomorrow.`, {}, target);
  const checked = await checkDraft(env, input.story, id);
  if (checked.problems.length) return fail(400, 'The edited draft didn\'t pass the checks. Nothing was changed.', {problems: checked.problems, warnings: checked.warnings}, target);
  const s = checked.story, known = await draftFacts(env, s);
  let r;
  try {
    r = await env.DB.prepare(`UPDATE stories SET category=?,title=?,date=?,summary=?,unclear=?,sources=?,dedupe_key=?,facts=?,facts_auto=?,terms=NULL
      WHERE id=? AND status='pending' AND removed=0 AND batch=?`).bind(s.category, s.title, s.date, s.summary, s.unclear, JSON.stringify(s.sources), s.dedupe_key,
      known.json, known.auto, id, 'bot:' + bot.name).run();
  } catch (e) {
    if (unique(e)) return fail(409, 'Source 1 was already covered by an earlier story or draft.', {}, target);
    throw e;
  }
  return r.meta.changes ? ok({ok: true, id, status: 'pending', ...told(id, checked.warnings, known)}, target) : fail(409, 'The draft changed while you were editing it. Try again.', {}, target);
}

// ---- corrections ----------------------------------------------------------------------------------------------
async function listCorrections(env, bot, {url}) {
  const before = beforeParam(url), limit = limitParam(url);
  const rows = (await env.DB.prepare(`SELECT b.id,b.story_id,s.title AS story_title,b.correction,b.summary IS NOT NULL AS new_summary,b.status,b.created_at,b.decided_at
    FROM bot_corrections b JOIN bot_tokens t ON t.id=b.token_id JOIN stories s ON s.id=b.story_id
    WHERE t.name=? ${before ? 'AND b.id<?' : ''} ORDER BY b.id DESC LIMIT ?`).bind(bot.name, ...(before ? [before] : []), limit + 1).all()).results;
  return ok(page(rows, limit, r => ({...r, new_summary: Boolean(r.new_summary), decided_at: r.decided_at || null})));
}
// A proposed correction for a public story, with 1 to 3 links that support it. It waits in Review > Corrections.
async function proposeCorrection(env, bot, {data, deps}) {
  const storyId = Number(data.story);
  if (!Number.isSafeInteger(storyId) || storyId < 1) return fail(400, 'Say which story with its number: "story": 123.');
  const target = 'story ' + storyId;
  const story = await env.DB.prepare(`SELECT s.category,s.title,s.unclear,(SELECT COUNT(*) FROM bot_corrections b WHERE b.story_id=s.id AND b.status='pending') AS waiting
    FROM stories s WHERE s.id=? AND ${PUBLIC}`).bind(storyId).first();
  if (!story) return fail(404, 'Corrections are only for stories on the public site.', {}, target);
  if (story.waiting >= PENDING_FIXES) return fail(409, `This story already has ${PENDING_FIXES} proposed corrections waiting for the site owner.`, {}, target);
  const p = {errors: [], warnings: []};
  const correction = clean(data.correction);
  if (correction.length < 20 || correction.length > 600) p.errors.push('correction: write 20 to 600 characters for readers, saying what was wrong and what is right.');
  if (/https?:\/\/|www\./i.test(correction)) p.errors.push('correction: no links in the text; put them in sources.');
  let summary = null;
  if (data.summary !== undefined && data.summary !== null) {
    summary = plain(data.summary);
    if (summary.length < 80 || summary.length > 2000) p.errors.push('summary: the whole new summary, 80 to 2,000 characters. Leave it out to keep the current one.');
    else {
      const style = styleProblems({category: story.category, title: story.title, summary, unclear: story.unclear});
      p.errors.push(...style.errors.filter(e => e.startsWith('summary')));
      p.warnings.push(...style.warnings.filter(w => w.startsWith('summary')));
    }
  }
  const sources = Array.isArray(data.sources) ? data.sources : [];
  if (sources.length < 1 || sources.length > 3) p.errors.push('sources: give 1 to 3 links that show the correction is right.');
  const kept = [];
  sources.slice(0, 3).forEach((s, k) => {
    const where = `source ${k + 1}`;
    const name = clean(s?.name), note = clean(s?.note ?? '');
    if (name.length < 2 || name.length > 80) p.errors.push(`${where}: name must be 2–80 characters.`);
    if (note.length > 300) p.errors.push(`${where}: note must be 300 characters or fewer.`);
    const url = cleanUrl(s?.url, p, where);
    if (url) kept.push({name, url, ...(note ? {note} : {})});
  });
  const reason = clean(data.reason ?? '');
  if (reason.length > 500) p.errors.push('reason: 500 characters or fewer.');
  if (p.errors.length) return fail(400, 'The proposal didn\'t pass the checks.', {problems: p.errors, warnings: p.warnings}, target);
  if (!await deps.rateLimit(env, 'bot-fix:' + bot.id, ...LIMITS.corrections)) return fail(429, `This token can propose ${LIMITS.corrections[0]} corrections a day. Try again tomorrow.`, {}, target);
  const row = await env.DB.prepare('INSERT INTO bot_corrections(story_id,token_id,correction,summary,sources,reason,created_at) VALUES(?,?,?,?,?,?,unixepoch()) RETURNING id')
    .bind(storyId, bot.id, correction, summary, JSON.stringify(kept), reason).first();
  return ok({id: row.id, status: 'pending', warnings: p.warnings}, 'correction ' + row.id, 201);
}

// ---- Admin (Review > Bots and Review > Corrections) ---------------------------------------------------------------
export async function botsArea(env) {
  const [tokens, log] = await env.DB.batch([
    env.DB.prepare(`SELECT id,name,hint,scopes,created_at,expires_at,revoked_at,last_used_at FROM bot_tokens
      ORDER BY revoked_at>0,expires_at<=unixepoch(),created_at DESC,id DESC LIMIT 200`),
    env.DB.prepare(`SELECT a.id,a.action,a.target,a.status,a.at,t.name,t.hint FROM bot_audit a JOIN bot_tokens t ON t.id=a.token_id
      ORDER BY a.at DESC,a.id DESC LIMIT 300`)]);
  return {tokens: tokens.results.map(r => ({...r, scopes: parseScopes(r.scopes)})), log: log.results,
    scopes: SCOPES, days: TOKEN_DAYS, max: MAX_TOKENS, limits: LIMITS};
}
export async function fixesArea(env) {
  const rows = await env.DB.prepare(`SELECT b.id,b.story_id,b.correction,b.summary,b.sources,b.reason,b.status,b.created_at,b.decided_at,t.name AS bot,
      s.title,s.category,s.summary AS current_summary,s.correction AS current_correction,s.corrected_at,(${PUBLIC}) AS live
    FROM bot_corrections b JOIN bot_tokens t ON t.id=b.token_id JOIN stories s ON s.id=b.story_id
    ORDER BY b.status='pending' DESC,CASE WHEN b.status='pending' THEN b.created_at END,b.decided_at DESC,b.id DESC LIMIT 100`).all();
  return {items: rows.results.map(r => ({...r, sources: list(r.sources)}))};
}
// POST /api/bots (admin only): create or revoke a token, apply or dismiss a proposed correction. Every change re-checks
// admin access in the same statement (adminCheck, with the session's id and user). deps: json, error, ADMIN_CHECK, indexNow.
export async function botsAdmin(env, session, data, deps, ctx) {
  if (!session) return deps.error('Please sign in.', 401);
  if (!session.admin) return deps.error('Unlock admin access first.', 403);
  const admin = [session.id, session.userId], CHECK = deps.ADMIN_CHECK;
  const id = Number(data.id);
  if (data.action === 'create') {
    const name = typeof data.name === 'string' ? data.name.trim().toLowerCase() : '';
    if (!validName(name)) return deps.error('Name the bot with 2 to 30 lowercase letters, numbers or hyphens, starting with a letter (like fact-check).', 400);
    const scopes = [...new Set(Array.isArray(data.scopes) ? data.scopes : [])];
    if (!scopes.length || !scopes.every(s => Object.hasOwn(SCOPES, s))) return deps.error('Choose at least one of the listed scopes.', 400);
    const days = Number(data.days);
    if (!TOKEN_DAYS.includes(days)) return deps.error('Choose one of the listed expiry times.', 400);
    const active = (await env.DB.prepare('SELECT COUNT(*) AS n FROM bot_tokens WHERE revoked_at=0 AND expires_at>unixepoch()').first())?.n ?? 0;
    if (active >= MAX_TOKENS) return deps.error(`There are already ${MAX_TOKENS} active tokens. Revoke one first.`, 409);
    const token = newToken();
    const row = await env.DB.prepare('INSERT INTO bot_tokens(name,hash,hint,scopes,created_at,expires_at) SELECT ?,?,?,?,unixepoch(),unixepoch()+? WHERE 1=1' + CHECK + ' RETURNING id,expires_at')
      .bind(name, tokenHash(token), token.slice(-4), JSON.stringify(scopes.sort()), days * DAY, ...admin).first();
    if (!row) return deps.error('Unlock admin access first.', 403);
    await record(env, row.id, 'admin.create', scopes.sort().join(' '), 200);
    // The only time the token is ever sent. It isn't stored or logged anywhere.
    return deps.json({ok: true, id: row.id, name, token, expires_at: row.expires_at}, 200, {'Cache-Control': 'no-store'});
  }
  if (!Number.isSafeInteger(id) || id < 1) return deps.error('Choose a listed item.', 400);
  if (data.action === 'revoke') {
    const r = await env.DB.prepare('UPDATE bot_tokens SET revoked_at=unixepoch() WHERE id=? AND revoked_at=0' + CHECK).bind(id, ...admin).run();
    if (!r.meta.changes) return deps.error('That token isn\'t active.', 404);
    await record(env, id, 'admin.revoke', '', 200);
    return deps.json({ok: true});
  }
  if (data.action === 'apply') {
    // The correction (and the new summary, if one was proposed) goes on the story with today's date.
    const fix = await env.DB.prepare(`SELECT b.story_id,b.correction,b.summary,b.token_id FROM bot_corrections b JOIN stories s ON s.id=b.story_id
      WHERE b.id=? AND b.status='pending' AND s.status='published' AND s.removed=0`).bind(id).first();
    if (!fix) return deps.error('That correction isn\'t waiting any more, or its story left the site.', 409);
    const story = await env.DB.prepare(`UPDATE stories SET correction=?,corrected_at=unixepoch(),summary=COALESCE(?,summary),terms=CASE WHEN ? IS NULL THEN terms END
      WHERE id=? AND status='published' AND removed=0` + CHECK).bind(fix.correction, fix.summary, fix.summary, fix.story_id, ...admin).run();
    if (!story.meta.changes) return deps.error('Unlock admin access first, and check the story is still on the site.', 403);
    await env.DB.prepare("UPDATE bot_corrections SET status='applied',decided_at=unixepoch() WHERE id=? AND status='pending'").bind(id).run();
    await record(env, fix.token_id, 'admin.apply', 'correction ' + id, 200);
    ctx?.waitUntil(deps.indexNow(env, [`/story/${fix.story_id}`]).catch(() => {}));
    return deps.json({ok: true, story: fix.story_id});
  }
  if (data.action === 'dismiss') {
    const fix = await env.DB.prepare("SELECT token_id FROM bot_corrections WHERE id=? AND status='pending'").bind(id).first();
    if (!fix) return deps.error('That correction isn\'t waiting any more.', 409);
    const r = await env.DB.prepare("UPDATE bot_corrections SET status='dismissed',decided_at=unixepoch() WHERE id=? AND status='pending'" + CHECK).bind(id, ...admin).run();
    if (!r.meta.changes) return deps.error('Unlock admin access first.', 403);
    await record(env, fix.token_id, 'admin.dismiss', 'correction ' + id, 200);
    return deps.json({ok: true});
  }
  return deps.error('Unknown action.', 400);
}
