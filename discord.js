// Posts to the Larkpoint NewsRoom server on Discord (Review → Post to Discord), through the server's own webhooks: one
// secret in Cloudflare per channel. The words are in discordtopics.js.
//
// - Ping Perch: each story published after the owner switched it on goes to #headlines, pinging only its topic's role
//   and its tag's role. Big stories (5 or more newsrooms carry them) also go to #breaking, and a topic channel with a
//   webhook of its own gets a silent copy.
// - Correction Siren: a post in #corrections whenever the site marks a story corrected, wherever that was done.
//
// Both are off until switched on, and nothing from before that is ever sent. The run comes every minute, on Bluesky's
// cron, and sends at most one post of each kind.
//
// What keeps a post from going out twice: a row in discord_posts (one per channel and story) is claimed before anything
// is sent. Discord can't be asked later whether a webhook's post went out, so when there's no clear answer the post is
// "unsure" and waits for the owner, and the next run first asks whether Discord is back, which posts nothing.
//
// A webhook's address is a password: whoever has it can post. It's never kept in the database, logged or sent to Review.
// Failed requests are told in fixed words, because the error of a failed request can hold the whole address.
import {rateLimit} from './auth.js';
import {PUBLIC} from './readers.js';
import {pasted} from './blueskyauto.js';
import {MANY_OUTLETS} from './pulse.js';
import {DISCORD_AGENT, discordApi} from './discordapi.js';
import {TOPICS, BREAKING_ROLE, TAG_ROLES, SILENT, topicBy, topicOf, tagKey, sameNews, storyMessage, correctionMessage} from './discordtopics.js';

export const CHANNELS = [
  {key: 'headlines', channel: 'headlines', secret: 'DISCORD_WEBHOOK_HEADLINES'},
  {key: 'breaking', channel: 'breaking', secret: 'DISCORD_WEBHOOK_BREAKING'},
  {key: 'corrections', channel: 'corrections', secret: 'DISCORD_WEBHOOK_CORRECTIONS'},
  ...TOPICS.map(({key, channel, secret}) => ({key, channel, secret}))];
// app_state: when each was switched on (unix seconds; none = off), the owner's choices, and what the runs keep:
// {last, pings, quiet, hooks, stopped, fails, pause, check, slot, seen, row}. pings and quiet go by a role's ID; row is when
// the last #breaking post went out.
export const PERCH_KEY = 'discord:perch', SIREN_KEY = 'discord:siren', SET_KEY = 'discord:set', STATE_KEY = 'discord:state';
export const GAPS = [1, 2, 5, 10, 20, 30];      // minutes between #headlines posts
export const PINGS = [0, 30, 60, 180, -1];      // minutes between pings of one role: 0 = every story, -1 = never
export const BIGS = [MANY_OUTLETS, 7, 0];       // newsrooms that make a story big; 0 = only the ones the owner sends
export const FRESH_HOURS = 24;                  // older stories are left out
export const BIG_HOURS = 6;                     // a story can turn big for this long
export const BIG_PER_DAY = 3;                   // big stories a day that go to #breaking by themselves
export const ROW_MINUTES = 10;                  // #breaking posts this close together are a row, and share its first ping
const ROW_HOURS = 1;                            // but not for longer than this
const LIST_HOURS = 5;                           // "Popular now" is taken every 4 hours; an older list counts for nothing
export const SETTLE = 120;                      // seconds a correction waits, so quick edits make one post
const FIX_DAYS = 7;                             // a correction can still go out for this long
export const STUCK_MINUTES = 5;                 // a post still "sending" after this was cut off
const REFUSED_MAX = 3, TIMEOUT = 10000, DAY = 86400, NEVER = 2 ** 40;
export const LOG_DAYS = 90;
const now = () => Math.floor(Date.now() / 1000);
const NO_ANSWER = 'Discord isn\'t answering right now.';
const LATE = 'It waited too long, because its webhook or Discord wasn\'t working, so it wasn\'t sent. Press Send again if it should still go out.';
const TAKEN = 'Taken back.', TAKEN_LOST = 'Taken back, but Discord couldn\'t find the post. Somebody may have deleted it already, or a webhook you\'ve replaced since posted it: look in the channel, and delete it there if it\'s still up.';
const UNKNOWN_MESSAGE = 10008;                  // Discord's own number for that
const DOUBT = 'No clear answer from Discord, so it may have gone out. Look in the channel, then press Send again if it isn\'t there.';

// ---- The webhooks.
const SHAPE = /^https:\/\/(?:(?:www|ptb|canary)\.)?discord(?:app)?\.com\/api\/(?:v\d{1,2}\/)?webhooks\/(\d{15,25})\/([\w-]{40,120})\/?(?:\?\S*)?$/i;
const secretOf = (env, key) => { const {secret} = CHANNELS.find(c => c.key === key); return pasted(env[secret], secret); };
export function webhook(env, key) {
  const m = SHAPE.exec(secretOf(env, key));
  return m ? {id: m[1], token: m[2]} : null;
}
// What Review may know about a webhook: whether it's there and looks right.
export const hookState = (env, key) => (webhook(env, key) ? 'saved' : secretOf(env, key) ? 'wrong' : 'missing');
// Discord's own words, without anything shaped like an address, a webhook's secret or an ID.
const scrub = text => text.replace(/https?:\/\/\S+/g, '…').replace(/[\w-]{40,}/g, '…').replace(/\d{15,}/g, '…');
// One request: a post when there's a body, or a read of the webhook, which posts nothing. With `on` (one of this webhook's
// own posts) it edits that post, or removes it when there's no body. It never throws, and what it returns never holds
// the address.
async function call(env, {id, token}, {body, fetchFn, on}) {
  const method = on ? (body ? 'PATCH' : 'DELETE') : body ? 'POST' : 'GET';
  let res;
  try {
    res = await fetchFn(`${discordApi(env)}/webhooks/${id}/${token}${on ? `/messages/${on}` : body ? '?wait=true' : ''}`, {method, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT),
      headers: {'User-Agent': DISCORD_AGENT, Accept: 'application/json', ...(body ? {'Content-Type': 'application/json'} : {})}, ...(body ? {body: JSON.stringify(body)} : {})});
  } catch { return {ok: false, status: 0, told: false, words: 'no answer'}; }
  let data = null;
  try { data = await res.json(); } catch { /* a web page, or cut off */ }
  const told = typeof data?.message === 'string', code = Number(data?.code) || 0;
  const message = told ? scrub(data.message).slice(0, 120) : '';
  return {ok: res.ok && (method === 'DELETE' || Boolean(data?.id)), status: res.status, told, code, words: `${res.status}${code ? `, code ${code}` : ''}${message ? `: ${message}` : ''}`,
    wait: Number(data?.retry_after) || Number(res.headers.get('Retry-After')) || 0,
    message: data?.id && body ? {id: String(data.id), channel: String(data.channel_id), roles: Array.isArray(data.mention_roles) ? data.mention_roles.map(String) : []} : null,
    hook: data?.id && !body ? {name: String(data.name || '').slice(0, 80), guild: String(data.guild_id || ''), channel: String(data.channel_id || '')} : null};
}

// ---- Settings and state.
const parse = text => { try { return JSON.parse(text || '{}') || {}; } catch { return {}; } };
export const ROLE_ID = /^\d{17,20}$/;
export async function settings(db) {
  const rows = (await db.prepare('SELECT key,value FROM app_state WHERE key IN (?,?,?,?)').bind(PERCH_KEY, SIREN_KEY, SET_KEY, STATE_KEY).all()).results;
  const value = key => rows.find(r => r.key === key)?.value, saved = parse(value(SET_KEY)), one = (list, n, first) => (list.includes(n) ? n : first);
  return {perch: Number(value(PERCH_KEY)) || 0, siren: Number(value(SIREN_KEY)) || 0, state: parse(value(STATE_KEY)),
    set: {gap: one(GAPS, saved.gap, 2), ping: one(PINGS, saved.ping, 0), big: one(BIGS, saved.big, 5),
      roles: Object.fromEntries(Object.entries(saved.roles || {}).filter(([, id]) => ROLE_ID.test(id)))}};
}
// Merges a change into a kept object (json_patch: a null removes a field). guard: ADMIN_CHECK, for the owner's own changes.
const patchKey = (db, key, patch, guard = '', args = []) => db.prepare(`INSERT INTO app_state(key,value) SELECT ?,json_patch('{}',?) WHERE 1=1${guard}
  ON CONFLICT(key) DO UPDATE SET value=json_patch(value,?)`).bind(key, JSON.stringify(patch), ...args, JSON.stringify(patch));
const patchState = (db, patch) => patchKey(db, STATE_KEY, patch);
function merge(into, patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete into[k];
    else into[k] = typeof v === 'object' ? merge({...into[k]}, v) : v;
  }
  return into;
}

// ---- What waits. The stories without a #headlines row, oldest first; and the corrections without a row.
const COLUMNS = 's.id,s.category,s.title,s.summary,s.reviewed_at,s.correction,s.corrected_at';
export const QUEUE_SQL = `SELECT ${COLUMNS} FROM stories s WHERE ${PUBLIC} AND s.reviewed_at>? AND s.reviewed_at>?
  AND NOT EXISTS (SELECT 1 FROM discord_posts d WHERE d.channel='headlines' AND d.ref=CAST(s.id AS TEXT)) ORDER BY s.reviewed_at,s.id`;
const FIX_SQL = `SELECT ${COLUMNS} FROM stories s WHERE ${PUBLIC} AND s.corrected_at>? AND s.corrected_at>? AND s.corrected_at<=? AND coalesce(s.correction,'')<>''
  AND NOT EXISTS (SELECT 1 FROM discord_posts d WHERE d.channel='corrections' AND d.ref=s.id||':'||s.corrected_at) ORDER BY s.corrected_at,s.id LIMIT 1`;
const refOf = (key, s) => (key === 'corrections' ? `${s.id}:${s.corrected_at}` : String(s.id));

// ---- The run (every minute). Returns what it did, for the tests and the log: {posted, why}.
export async function discordRun(env, {t = now(), fetchFn = fetch} = {}) {
  const ready = CHANNELS.map(c => c.key).filter(key => webhook(env, key));
  if (!ready.length || !env.SITE_HOST) return {posted: 0, why: 'not set up'};
  const db = env.DB, {perch, siren, set, state} = await settings(db);
  if (!perch && !siren) return {posted: 0, why: 'off'};
  if (state.pause?.until > t) return {posted: 0, why: 'paused'};
  const run = {env, db, t, fetchFn, set, state, perch, base: `https://${env.SITE_HOST}`, posted: 0, trouble: null, halt: false};
  const open = key => ready.includes(key) && !state.stopped?.[key];
  const [, , waiting, queue, [list], [fix]] = (await db.batch([
    db.prepare("UPDATE discord_posts SET status='unsure',error=? WHERE status='sending' AND tried_at<?").bind(DOUBT, t - STUCK_MINUTES * 60),
    // Old news isn't sent once a broken webhook works again.
    db.prepare("UPDATE discord_posts SET status='failed',error=? WHERE status='waiting' AND next_try_at<?-CASE channel WHEN 'breaking' THEN ? WHEN 'corrections' THEN ? ELSE ? END")
      .bind(LATE, t, BIG_HOURS * 3600, FIX_DAYS * DAY, FRESH_HOURS * 3600),
    db.prepare("SELECT id,channel,ref,story_id FROM discord_posts WHERE status='waiting' AND next_try_at<=? ORDER BY created_at,id LIMIT 100").bind(t),
    db.prepare(`${QUEUE_SQL} LIMIT 100`).bind(perch || NEVER, t - FRESH_HOURS * 3600),
    db.prepare('SELECT slot FROM popular_snapshots ORDER BY slot DESC LIMIT 1'),
    db.prepare(FIX_SQL).bind(siren || NEVER, t - FIX_DAYS * DAY, t - SETTLE)])).map(r => r.results);
  const due = key => waiting.find(r => r.channel === key);
  let gap = false;
  if (perch) {
    if (set.big && open('breaking') && ((list && list.slot !== state.slot) || queue.some(s => s.reviewed_at > (state.seen || 0)))) waiting.push(...await findBig(run, list?.slot, queue));
    if (open('breaking') && due('breaking')) await post(run, 'breaking', {row: due('breaking')});
    const next = open('headlines') && (due('headlines') ? {row: due('headlines')} : queue.length ? {story: queue[0]} : null);
    // Runs come on the minute, so 30 seconds early is close enough.
    if (next && !run.halt) { gap = t < (state.last?.headlines || 0) + set.gap * 60 - 30; if (!gap) await post(run, 'headlines', next, {copyTo: open}); }
    const copy = waiting.find(r => topicBy(r.channel) && open(r.channel));
    if (copy && !run.halt) await post(run, copy.channel, {row: copy});
  }
  if (siren && !run.halt && open('corrections') && (due('corrections') || fix)) await post(run, 'corrections', due('corrections') ? {row: due('corrections')} : {story: fix});
  return {posted: run.posted, why: run.trouble || (run.posted ? 'posted' : gap ? 'gap' : 'nothing new')};
}

// One post: Discord asked first when it has to be, the row claimed, the message sent, and what came of it written down.
async function post(run, key, {row, story}, {copyTo} = {}) {
  const {env, db, t, set, state, base} = run, hook = webhook(env, key);
  if ((!state.hooks?.[key] || state.check) && !await ask(run, key, hook)) return;
  if (row) {
    story = await db.prepare(`SELECT ${COLUMNS} FROM stories s WHERE s.id=? AND ${PUBLIC}`).bind(row.story_id).first();
    const lost = !story ? 'The story isn\'t on the site any more.' : refOf(key, story) !== row.ref ? 'The correction was changed or taken back since.' : null;
    if (lost) return void await db.prepare("UPDATE discord_posts SET status='failed',error=? WHERE id=? AND status='waiting'").bind(lost, row.id).run();
  }
  const claimed = row ? await db.prepare("UPDATE discord_posts SET status='sending',tried_at=?,error=NULL WHERE id=? AND status='waiting' RETURNING id").bind(t, row.id).first()
    : await db.prepare(`INSERT INTO discord_posts(channel,ref,story_id,title,status,tried_at,created_at) VALUES(?,?,?,?,'sending',?,?)
        ON CONFLICT(channel,ref) DO NOTHING RETURNING id`).bind(key, refOf(key, story), story.id, story.title, t, t).first();
  if (!claimed) return;   // another run has it
  const topic = topicOf(story), shared = key === 'breaking' && sharesPing(run), pings = shared ? [] : pingsFor(run, key, story, topic), roles = pings.map(p => p.id);
  const r = await call(env, hook, {fetchFn: run.fetchFn, body: key === 'corrections' ? correctionMessage(story, {base}) : storyMessage(story, {base, topic, roles, silent: shared || Boolean(topicBy(key))})});
  const done = async (status, error, patch, more = {}) => {
    merge(state, patch);
    await db.batch([db.prepare('UPDATE discord_posts SET status=?,error=?,next_try_at=?,pinged=?,link=?,posted_at=? WHERE id=?')
      .bind(status, error, more.again ?? null, more.pinged ?? null, more.link ?? null, status === 'posted' ? t : null, claimed.id),
    patchState(db, patch), ...(more.also || [])]);
  };
  if (r.ok) {
    run.posted++;
    const guild = state.hooks?.[key]?.guild, copy = key === 'headlines' && topic && copyTo(topic);
    const each = value => Object.fromEntries(roles.map(id => [id, value(id)]));
    return done('posted', null, {last: {[key]: t}, fails: {[key]: null}, pings: each(() => t), quiet: each(id => (r.message.roles.includes(id) ? null : t)), ...(key === 'breaking' ? {row: t} : {})}, {pinged: shared ? 'shared' : pings.map(p => p.key).join() || null,
      link: guild ? `https://discord.com/channels/${guild}/${r.message.channel}/${r.message.id}` : null,
      also: copy ? [db.prepare("INSERT INTO discord_posts(channel,ref,story_id,title,status,next_try_at,created_at) VALUES(?,?,?,?,'waiting',?,?) ON CONFLICT(channel,ref) DO NOTHING").bind(topic, String(story.id), story.id, story.title, t, t)] : []});
  }
  const kind = kindOf(r);
  if (kind === 'slow') return trouble(run, 'slowed down', true, done('waiting', null, {pause: pauseFor(t, r)}, {again: t + waitFor(r)}));
  // The post certainly didn't go out, so it's sent once the webhook works again.
  if (kind === 'gone') return trouble(run, 'stopped', false, done('waiting', null, {stopped: {[key]: {at: t, why: goneWords(r)}}}, {again: t}));
  if (kind === 'doubt') return trouble(run, 'unsure', true, done('unsure', DOUBT, {last: {[key]: t}, check: 1}));
  const fails = (state.fails?.[key] || 0) + 1;
  return trouble(run, 'failed', false, done('failed', `Discord refused it (${r.words}).`, {last: {[key]: t}, fails: {[key]: fails},
    ...(fails >= REFUSED_MAX ? {stopped: {[key]: {at: t, why: `Discord refused ${fails} posts in a row (${r.words}).`}}} : {})}));
}
async function trouble(run, why, halt, work) { run.trouble = why; run.halt ||= halt; await work; }

// What an answer that isn't a yes means: slow down; the webhook is gone or wrong (only when Discord itself says so, not
// a web page in between); in doubt (no answer, or an error on Discord's side); or this post was refused.
const kindOf = r => (r.status === 429 || ([401, 403, 404].includes(r.status) && !r.told) ? 'slow' : [401, 403, 404].includes(r.status) ? 'gone' : r.status === 0 || r.status >= 500 || r.status < 300 ? 'doubt' : 'refused');
const goneWords = r => `Discord says this webhook doesn't work (${r.words}).`;
const waitFor = r => Math.min(DAY, Math.max(60, Math.ceil(r.wait || 900)));
const pauseFor = (t, r) => ({until: t + waitFor(r), why: 'Discord asked LarkPoint to slow down.'});

// Whether Discord is there and knows the webhook: a read, which posts nothing. Also learns the server's id, for links.
async function ask(run, key, hook) {
  const {env, db, t, state} = run, r = await call(env, hook, {fetchFn: run.fetchFn}), kind = r.ok ? null : kindOf(r);
  const patch = r.ok ? {hooks: {[key]: r.hook}, check: null} : kind === 'gone' ? {stopped: {[key]: {at: t, why: goneWords(r)}}, check: null}
    : {pause: kind === 'slow' ? pauseFor(t, r) : {until: t + 600, why: NO_ANSWER}};
  merge(state, patch);
  await patchState(db, patch).run();
  if (!r.ok) { run.trouble = {gone: 'stopped', slow: 'slowed down'}[kind] || 'no answer'; run.halt ||= kind !== 'gone'; }
  return r.ok;
}

// Whether a #breaking post is part of a row whose first post has rung already. Several stories sent by hand go out one a
// minute, and a ping for each would only get the server muted: the rest of a row arrive quietly, in the same channel.
const sharesPing = ({set, state, t}) => t - (state.row || 0) <= ROW_MINUTES * 60 && t - (state.pings?.[set.roles.breaking] || 0) < ROW_HOURS * 3600;

// The roles a post pings, as {key, id}: the story's topic and its tag in #headlines, Breaking Alerts in #breaking, and
// nobody elsewhere. Topic and tag count when they have an ID and that role is due: every story, or once in the time the
// owner chose. One role can serve for both (Sports), and is pinged once. Discord gives the @everyone role the server's
// own ID, so that one is never used.
function pingsFor({set, state, t}, channel, story, topic) {
  const due = id => channel === 'breaking' || (set.ping >= 0 && t - (state.pings?.[id] || 0) >= set.ping * 60 - 30);
  const everyone = id => Object.values(state.hooks || {}).some(h => h?.guild === id);
  const keys = channel === 'breaking' ? ['breaking'] : channel === 'headlines' ? [topic, tagKey(story.category)] : [];
  return keys.map(key => ({key, id: set.roles[key]})).filter(({id}, i, all) => id && all.findIndex(p => p.id === id) === i && !everyone(id) && due(id));
}

// ---- Big stories: the ones enough newsrooms carry in the newest "Popular now" list (popular.js). Looked for when stories
// are published, and again among the last 6 hours' stories when a new list comes in. The same event goes out once.
async function findBig({db, t, set, state, perch}, slot, queue) {
  const newList = slot !== undefined && slot !== state.slot, from = Math.max(perch, newList ? 0 : state.seen || 0);
  const [[list], stories, recent] = (await db.batch([
    db.prepare('SELECT taken_at,data FROM popular_snapshots ORDER BY slot DESC LIMIT 1'),
    db.prepare(`SELECT s.id,s.title FROM stories s WHERE ${PUBLIC} AND s.reviewed_at>? AND s.reviewed_at>?
      AND NOT EXISTS (SELECT 1 FROM discord_posts d WHERE d.channel='breaking' AND d.ref=CAST(s.id AS TEXT)) ORDER BY s.reviewed_at DESC,s.id DESC`).bind(from, t - BIG_HOURS * 3600),
    db.prepare("SELECT title,how FROM discord_posts WHERE channel='breaking' AND created_at>?").bind(t - DAY)])).map(r => r.results);
  const big = list?.taken_at > t - LIST_HOURS * 3600 ? (parse(list.data).stories || []).filter(s => s.outlets >= set.big).sort((a, b) => b.outlets - a.outlets) : [];
  const found = [], room = BIG_PER_DAY - recent.filter(r => r.how === 'auto').length;
  for (const {title, also} of big) {
    const tells = s => [title, ...(also || [])].some(headline => sameNews(s.title, headline));
    const story = found.length < room && ![...recent, ...found].some(tells) && stories.find(tells);
    if (story) found.push(story);
  }
  const seen = Math.max(state.seen || 0, ...queue.map(s => s.reviewed_at)), patch = {seen, ...(slot !== undefined ? {slot} : {})};
  merge(state, patch);
  const out = await db.batch([patchState(db, patch), ...found.map(s => db.prepare(`INSERT INTO discord_posts(channel,ref,story_id,title,status,next_try_at,created_at) VALUES('breaking',?,?,?,'waiting',?,?)
    ON CONFLICT(channel,ref) DO NOTHING RETURNING id,channel,ref,story_id`).bind(String(s.id), s.id, s.title, t, t))]);
  return out.slice(1).flatMap(r => r.results);
}

// The daily cleanup.
export const discordCleanup = db => db.prepare('DELETE FROM discord_posts WHERE created_at<unixepoch()-?').bind(LOG_DAYS * DAY);

// ---- Review → Post to Discord. The page's data: it says whether a webhook is saved, never its address.
const chatLink = hook => (hook?.guild && hook.channel ? `https://discord.com/channels/${hook.guild}/${hook.channel}` : null);
const ROLES = [...[...TOPICS, {key: 'breaking', role: BREAKING_ROLE}].map(({key, role}) => ({key, role, group: 'topic'})), ...TAG_ROLES];
// A tag and a topic with the same stories, so one Discord role can serve for both.
const SAME_STORIES = {'tag:sports': 'sports', 'tag:weather': 'weather'};
// A role's name in a message about its box: some tags and topics are nearly namesakes (Tech, Tech & AI).
const boxName = ({role, group}) => (group === 'topic' ? role : `${role} (tag)`);
export async function discordView(env, t = now()) {
  const db = env.DB, {perch, siren, set, state} = await settings(db), fresh = [perch || NEVER, t - FRESH_HOURS * 3600];
  const [[first], [{n}], held, stories, log] = (await db.batch([
    db.prepare(`${QUEUE_SQL} LIMIT 1`).bind(...fresh),
    db.prepare(`SELECT COUNT(*) AS n FROM (${QUEUE_SQL})`).bind(...fresh),
    db.prepare("SELECT story_id AS id,title FROM discord_posts WHERE channel='headlines' AND status='waiting' ORDER BY created_at,id"),
    db.prepare(`SELECT s.id,s.title FROM stories s WHERE ${PUBLIC} AND s.reviewed_at>?
      AND NOT EXISTS (SELECT 1 FROM discord_posts d WHERE d.channel='breaking' AND d.ref=CAST(s.id AS TEXT)) ORDER BY s.reviewed_at DESC,s.id DESC LIMIT 100`).bind(t - DAY),
    db.prepare('SELECT id,channel,story_id,title,status,how,pinged,link,error,created_at,posted_at FROM discord_posts ORDER BY created_at DESC,id DESC LIMIT 60')])).map(r => r.results);
  const next = held[0] || first;
  return {channels: CHANNELS.map(c => ({...c, state: hookState(env, c.key), name: state.hooks?.[c.key]?.name || null, link: chatLink(state.hooks?.[c.key]), stopped: state.stopped?.[c.key] || null})),
    perch, siren, set, gaps: GAPS, pings: PINGS, bigs: BIGS, roles: ROLES, quiet: ROLES.filter(r => state.quiet?.[set.roles[r.key]]).map(r => r.key),
    pause: state.pause?.until > t ? state.pause : null, next: next ? {id: next.id, title: next.title} : null, waiting: n + held.length, stories, log};
}

// What's missing before a channel can be used, or null.
function needs(env, key) {
  const {channel, secret} = CHANNELS.find(c => c.key === key), kind = hookState(env, key);
  return kind === 'saved' ? null : kind === 'missing' ? `Make a webhook for #${channel} and save it in Cloudflare as ${secret} first.`
    : `${secret} in Cloudflare doesn't look like a webhook address. Copy it again in Discord: #${channel} → Edit Channel → Integrations → Webhooks → Copy Webhook URL.`;
}
// What to tell the owner when Discord didn't do what a button asked.
const troubled = r => ({gone: goneWords(r), slow: 'Discord asked LarkPoint to slow down. Try again in a few minutes.', refused: `Discord refused it (${r.words}).`}[kindOf(r)] || NO_ANSWER);
const names = list => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0]);

// Whether Discord can ping these roles, without ringing anybody: a silent post in #headlines that names nobody, then an
// edit of it that names them all (Discord works out who an edited post mentions again, but only a new post rings), whose
// answer lists the roles that count, and the post is removed again. {rings: [ids], left: the post, if it's still there}
// or {error}.
const TEST_POST = 'LarkPoint is checking its role pings. This post goes away by itself.', MAY_BE_THERE = 'The test post may still be in #headlines: if it is, delete it there.';
async function testRoles(env, ids, fetchFn) {
  const hook = webhook(env, 'headlines');
  const sent = await call(env, hook, {fetchFn, body: {content: TEST_POST, flags: SILENT, allowed_mentions: {parse: []}}});
  if (!sent.ok) return {error: troubled(sent) + (kindOf(sent) === 'doubt' ? ` ${MAY_BE_THERE}` : '')};
  const named = await call(env, hook, {fetchFn, on: sent.message.id, body: {content: ids.map(id => `<@&${id}>`).join(' '), allowed_mentions: {parse: [], roles: ids}}});
  const removed = await call(env, hook, {fetchFn, on: sent.message.id});
  if (!named.ok) return {error: `${troubled(named)} Nothing is known about the roles yet, so try again in a few minutes.${removed.ok ? '' : ` ${MAY_BE_THERE}`}`};
  return {rings: named.message.roles, left: removed.ok ? null : sent.message};
}

// POST /api/discord {action}. deps: json, error, ADMIN_CHECK and now from worker.js; every write checks admin access again
// in the same statement.
//   perch, siren {on}           the two switches; switching off drops what waits on that side
//   settings {gap, ping, big}   the listed choices only
//   roles {roles: {key: id}}    an ID or a copied mention; an empty one removes it, the ones not named stay
//   check                       reads every saved webhook, posts nothing, and says what Discord answered
//   test                        whether Discord can ping each saved role (testRoles below)
//   breaking {story}            sends a story of the last day to #breaking, after the ones already in line; answers {ahead}
//   again {id}                  sends a refused, doubtful or taken-back post once more
//   takeback {id}               deletes a post on Discord; answers {gone}: false when Discord couldn't find it any more
export async function discordAction(env, session, data, {json, error, ADMIN_CHECK, now: clock, fetchFn = fetch}) {
  if (!session?.admin) return error('Unlock admin access first.', 403);
  const db = env.DB, t = clock(), admin = [session.id, session.userId], {action} = data;
  const ended = () => error('Admin access ended. Unlock it again and retry.', 403);
  const allowed = () => db.prepare(`SELECT 1 AS ok WHERE 1=1${ADMIN_CHECK}`).bind(...admin).first();
  const save = async (key, patch) => ((await patchKey(db, key, patch, ADMIN_CHECK, admin).run()).meta.changes ? json({ok: true}) : ended());

  if (action === 'perch' || action === 'siren') {
    if (typeof data.on !== 'boolean') return error('Choose on or off.', 400);
    const [key, first, side] = action === 'perch' ? [PERCH_KEY, 'headlines', c => c !== 'corrections'] : [SIREN_KEY, 'corrections', c => c === 'corrections'];
    if (!data.on) {
      await db.batch([db.prepare(`DELETE FROM discord_posts WHERE status='waiting' AND (channel='corrections')=?${ADMIN_CHECK}`).bind(action === 'siren' ? 1 : 0, ...admin),
        db.prepare(`DELETE FROM app_state WHERE key=?${ADMIN_CHECK}`).bind(key, ...admin)]);
      return await db.prepare('SELECT 1 AS still FROM app_state WHERE key=?').bind(key).first() ? ended() : json({ok: true});
    }
    const missing = needs(env, first);
    if (missing) return error(missing, 409);
    const clean = Object.fromEntries(CHANNELS.map(c => c.key).filter(side).map(c => [c, null]));
    const [kept] = await db.batch([db.prepare(`INSERT INTO app_state(key,value) SELECT ?,? WHERE 1=1${ADMIN_CHECK} ON CONFLICT(key) DO UPDATE SET value=value RETURNING value`).bind(key, String(t), ...admin),
      patchKey(db, STATE_KEY, {stopped: clean, fails: clean}, ADMIN_CHECK, admin)]);
    return kept.results.length ? json({ok: true, since: Number(kept.results[0].value)}) : ended();
  }

  if (action === 'settings') {
    const {gap, ping, big} = data;
    return GAPS.includes(gap) && PINGS.includes(ping) && BIGS.includes(big) ? save(SET_KEY, {gap, ping, big}) : error('Choose from the listed settings.', 400);
  }

  if (action === 'roles') {
    const given = data.roles, listed = given && typeof given === 'object' && !Array.isArray(given) && Object.keys(given).every(key => ROLES.some(r => r.key === key));
    if (!listed) return error('Only the listed roles can have an ID.', 400);
    const {set, state} = await settings(db), patch = {};
    for (const box of ROLES) if (box.key in given) {
      const {key} = box, role = boxName(box), text = String(given[key] ?? '').trim(), id = /^(?:<@&)?(\d{17,20})>?$/.exec(text)?.[1];
      if (text && !id) return error(`${role}: that isn't a role ID (17 to 20 digits). In Discord, turn on Developer Mode, then right-click the role → Copy Role ID.`, 400);
      if (id && Object.values(state.hooks || {}).some(h => h?.guild === id)) return error(`${role}: that's the server's own ID, which is also the @everyone role's. It would ping the whole server.`, 400);
      patch[key] = id || null;
    }
    const all = merge({...set.roles}, patch);
    for (const box of ROLES) {
      const twin = all[box.key] && ROLES.find(r => r.key !== box.key && all[r.key] === all[box.key] && SAME_STORIES[box.key] !== r.key && SAME_STORIES[r.key] !== box.key);
      if (twin) return error(`${boxName(box)} and ${boxName(twin)} have the same ID. Each role has its own.`, 400);
    }
    return save(SET_KEY, {roles: patch});
  }

  if (action === 'check') {
    const saved = CHANNELS.filter(c => webhook(env, c.key));
    if (!saved.length) return error('No webhook is saved in Cloudflare yet.', 409);
    if (!await allowed()) return ended();
    if (!await rateLimit(env, 'discord-check', 5, 600)) return error('Checked several times just now. Try again in 10 minutes.', 429);
    const {state} = await settings(db), patch = {hooks: {}, stopped: {}, fails: {}};
    const results = await Promise.all(saved.map(async ({key, channel, secret}) => {
      const r = await call(env, webhook(env, key), {fetchFn}), gone = !r.ok && kindOf(r) === 'gone';
      if (r.ok) Object.assign(patch, {hooks: {...patch.hooks, [key]: r.hook}, stopped: {...patch.stopped, [key]: null}, fails: {...patch.fails, [key]: null}});
      else if (gone) patch.stopped[key] = {at: t, why: goneWords(r)};
      return {key, channel, secret, ok: r.ok, hook: r.hook, why: r.ok ? null : gone ? goneWords(r) : r.status === 429 ? 'Discord asked LarkPoint to slow down. Try again in a few minutes.' : `Discord didn't answer properly (${r.words}). Try again in a few minutes.`};
    }));
    const working = results.filter(r => r.ok), warnings = [], by = field => Object.values(working.reduce((all, r) => ({...all, [r.hook[field]]: [...(all[r.hook[field]] || []), r]}), {}));
    for (const twins of by('channel').filter(list => list.length > 1)) warnings.push(`${names(twins.map(r => r.secret))} post to the same channel. Each channel needs a webhook of its own.`);
    const servers = by('guild').sort((a, b) => b.length - a.length);
    if (servers.length > 1) warnings.push(`These webhooks belong to ${servers.length} different Discord servers: ${servers.map((list, i) => `${names(list.map(r => '#' + r.channel))} in ${i ? 'another' : 'one'}`).join(', ')}.`);
    // Discord is back: the wait for it can end. A wait Discord asked for itself always stays.
    if (working.length === results.length && state.pause?.why === NO_ANSWER) patch.pause = null;
    await patchState(db, patch).run();
    return json({ok: true, results: results.map(({hook, secret: _, ...r}) => ({...r, name: hook?.name || null, link: chatLink(hook)})), warnings});
  }

  if (action === 'test') {
    const missing = needs(env, 'headlines'), {set, state} = await settings(db), servers = Object.values(state.hooks || {}).map(h => h?.guild);
    const boxes = ROLES.filter(r => set.roles[r.key] && !servers.includes(set.roles[r.key]));
    if (missing || !boxes.length) return error(missing || 'Save at least one role ID first.', 409);
    if (!await allowed()) return ended();
    if (!await rateLimit(env, 'discord-test', 5, 600)) return error('Tested several times just now. Try again in 10 minutes.', 429);
    const ids = [...new Set(boxes.map(r => set.roles[r.key]))], r = await testRoles(env, ids, fetchFn);
    if (r.error) return error(r.error, 409);
    await patchState(db, {quiet: Object.fromEntries(ids.map(id => [id, r.rings.includes(id) ? null : t]))}).run();
    const quiet = boxes.filter(b => !r.rings.includes(set.roles[b.key])), home = state.hooks?.headlines?.guild;
    return json({ok: true, total: ids.length, pinged: ids.filter(id => r.rings.includes(id)).length, quiet: [...new Set(quiet.map(b => b.role))], left: r.left && (home ? `https://discord.com/channels/${home}/${r.left.channel}/${r.left.id}` : '#headlines')});
  }

  if (action === 'breaking') {
    if (!Number.isInteger(data.story) || data.story < 1) return error('Choose a listed story.', 400);
    const missing = needs(env, 'breaking'), {perch} = await settings(db);
    if (missing || !perch) return error(missing || 'Switch on Ping Perch first.', 409);
    const added = await db.prepare(`INSERT INTO discord_posts(channel,ref,story_id,title,status,how,next_try_at,created_at)
      SELECT 'breaking',CAST(s.id AS TEXT),s.id,s.title,'waiting','tap',?,? FROM stories s WHERE s.id=? AND ${PUBLIC} AND s.reviewed_at>?${ADMIN_CHECK}
      ON CONFLICT(channel,ref) DO NOTHING RETURNING id`).bind(t, t, data.story, t - DAY, ...admin).first();
    // How many go out before it, one a minute, so Review can say when its turn comes.
    if (added) return json({ok: true, ahead: (await db.prepare("SELECT COUNT(*) AS n FROM discord_posts WHERE channel='breaking' AND status='waiting' AND id<?").bind(added.id).first()).n});
    return await allowed() ? error('That story is in #breaking already, or it isn\'t one published in the last day. Reload the page.', 409) : ended();
  }

  if (action === 'again') {
    if (!Number.isInteger(data.id) || data.id < 1) return error('Choose a listed post.', 400);
    const row = await db.prepare("SELECT channel FROM discord_posts WHERE id=? AND status IN ('failed','unsure')").bind(data.id).first();
    if (!row) return error('Only a post that didn\'t go out, or may not have, can be sent again. Reload the page.', 409);
    const {perch, siren} = await settings(db), [on, name] = row.channel === 'corrections' ? [siren, 'Correction Siren'] : [perch, 'Ping Perch'];
    if (!on) return error(`Switch on ${name} first.`, 409);
    const {changes} = (await db.prepare(`UPDATE discord_posts SET status='waiting',error=NULL,next_try_at=? WHERE id=? AND status IN ('failed','unsure')${ADMIN_CHECK}`).bind(t, data.id, ...admin).run()).meta;
    return changes ? json({ok: true}) : ended();
  }

  // The log keeps the row, so the story never goes out again by itself, and Send again still can.
  if (action === 'takeback') {
    if (!Number.isInteger(data.id) || data.id < 1) return error('Choose a listed post.', 400);
    const row = await db.prepare("SELECT channel,link FROM discord_posts WHERE id=? AND status='posted'").bind(data.id).first(), message = /\/(\d{17,20})$/.exec(row?.link || '')?.[1];
    if (!row) return error('Only a post that went out can be taken back. Reload the page.', 409);
    if (!message) return error('LarkPoint doesn\'t know where this post is. Delete it in Discord instead.', 409);
    const missing = needs(env, row.channel);
    if (missing) return error(missing, 409);
    if (!await allowed()) return ended();
    if (!await rateLimit(env, 'discord-takeback', 30, 600)) return error('That\'s a lot of posts taken back just now. Try again in 10 minutes.', 429);
    const r = await call(env, webhook(env, row.channel), {fetchFn, on: message}), lost = r.code === UNKNOWN_MESSAGE;
    if (!r.ok && !lost) return error(troubled(r), 409);
    await db.prepare("UPDATE discord_posts SET status='failed',error=?,link=NULL WHERE id=? AND status='posted'").bind(lost ? TAKEN_LOST : TAKEN, data.id).run();
    return json({ok: true, gone: r.ok});
  }
  return error('Choose a listed action.', 400);
}
