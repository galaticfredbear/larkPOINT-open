// A stand-in for Discord's webhooks, for tests: it takes the addresses Discord takes, answers like Discord, and keeps
// what was sent. Like the real thing, a failed request puts the whole address in its error, and a read gives the
// webhook's secret back, so a test can tell whether either ever leaks.
import {site} from './worker.mjs';
import {discordRun} from '../../discord.js';
import {CATEGORIES} from '../../draftrules.js';

export const SECRET = 'Zq7-fake_' + 'k3Vb'.repeat(15);
export const GUILD = '900000000000000001';
const KEYS = ['headlines', 'breaking', 'corrections', 'california', 'world', 'tech', 'space', 'gaming', 'sports', 'weather'];
const NAMES = {california: 'CALIFORNIA', world: 'US_WORLD', tech: 'TECH_AI', space: 'SPACE', gaming: 'GAMING', sports: 'SPORTS', weather: 'WEATHER'};
export const hookId = key => '10000000000000000' + KEYS.indexOf(key);
export const channelId = key => '20000000000000000' + KEYS.indexOf(key);
export const secretName = key => 'DISCORD_WEBHOOK_' + (NAMES[key] || key.toUpperCase());
// In two parts, so no file in the repository ever holds something shaped like a webhook's address.
export const address = (key, host = 'discord.com') => `https://${host}/api/` + `webhooks/${hookId(key)}/${SECRET}`;

export function fakeDiscord({base = 'https://discord.com/api/v10'} = {}) {
  const calls = [], queue = [], edits = [], removals = [], gone = new Set(), deaf = new Set(), elsewhere = new Set(), there = new Map();
  const it = {down: false};
  let serial = 0;
  const reply = (status, body, headers = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), {status, headers: {'Content-Type': typeof body === 'string' ? 'text/html' : 'application/json', ...headers}});
  const fetchFn = async (url, {method = 'GET', headers = {}, body} = {}) => {
    const [, id, token, wait, message] = /^\/webhooks\/(\d+)\/([\w-]+)(?:(\?wait=true)|\/messages\/(\d+))?$/.exec(String(url).startsWith(base) ? String(url).slice(base.length) : '') || [];
    if (!id) throw new Error('Not an address Discord has: ' + url);
    const key = KEYS.find(k => hookId(k) === id);
    calls.push({key, method, body: body ? JSON.parse(body) : null, wait: Boolean(wait), agent: headers['User-Agent'], type: headers['Content-Type'], ...(message ? {message} : {})});
    if (it.down) throw new TypeError('fetch failed: ' + url);
    const planned = {POST: queue, PATCH: edits, DELETE: removals}[method] || [];
    if (planned.length) {
      const next = planned.shift();
      if (next === 'cut') throw new TypeError('fetch failed: ' + url);
      return reply(...next);
    }
    if (gone.has(key) || token !== SECRET) return reply(404, {message: 'Unknown Webhook', code: 10015});
    if (method === 'GET') return reply(200, {type: 1, id, token, url, name: 'Ping Perch', channel_id: channelId(key), guild_id: elsewhere.has(key) ? '9' + GUILD.slice(1, -1) + '2' : GUILD});
    if (message && there.get(message) !== key) return reply(404, {message: 'Unknown Message', code: 10008});
    if (method === 'DELETE') { there.delete(message); return new Response(null, {status: 204}); }
    // An edit's mentions are worked out again from its own content and allowed_mentions; without those, every role counts.
    const sent = JSON.parse(body), named = [...sent.content.matchAll(/(?<!\\)<@&(\d+)>/g)].map(m => m[1]), mid = message || String(700000000000000000n + BigInt(++serial));
    there.set(mid, key);
    return reply(200, {id: mid, channel_id: channelId(key), content: sent.content, webhook_id: id,
      mention_roles: [...new Set(named)].filter(r => (!sent.allowed_mentions || sent.allowed_mentions.parse?.includes('roles') || sent.allowed_mentions.roles?.includes(r)) && !deaf.has(r))});
  };
  // queue: answers for the next posts, [status, body, headers] or 'cut' for a lost connection; edits and removals: the same
  // for those. gone: deleted webhooks. deaf: roles nobody but admins may mention, which Discord leaves out of its answer.
  // elsewhere: webhooks of another server. there: the posts that are still in a channel.
  return Object.assign(it, {fetchFn, calls, queue, edits, removals, gone, deaf, elsewhere, there, posts: key => calls.filter(c => c.method === 'POST' && (!key || c.key === key)), clear: () => { calls.length = 0; }});
}

// A fresh site with webhooks saved and both switched on at T0: three days ago, on a whole minute, so a test can move
// through hours and days and stay in the database's past. None of the seeded stories is new or corrected.
export const T0 = Math.floor(Date.now() / 60000) * 60 - 3 * 86400;
export const ROLES = Object.fromEntries(['california', 'world', 'tech', 'space', 'gaming', 'sports', 'weather', 'breaking'].map((k, i) => [k, '30000000000000000' + i]));
// The same, with a role for each of the site's 26 tags too.
export const TAGS = Object.fromEntries(Object.values(CATEGORIES).map((short, i) => ['tag:' + short, '4000000000000000' + String(i).padStart(2, '0')]));
export async function discordSite({hooks = ['headlines', 'breaking', 'corrections'], roles = ROLES, perch = T0, siren = T0, set = {}} = {}) {
  const s = await site(), {db, env} = s, discord = fakeDiscord();
  db.exec("UPDATE stories SET reviewed_at=1,corrected_at=0,correction=''");
  env.SITE_HOST = 'larkpointnews.com';
  for (const key of hooks) env[secretName(key)] = address(key);
  const put = (key, value) => db.prepare('INSERT OR REPLACE INTO app_state(key,value) VALUES(?,?)').run(key, String(value));
  if (perch) put('discord:perch', perch);
  if (siren) put('discord:siren', siren);
  put('discord:set', JSON.stringify({roles, ...set}));
  let next = 700001;
  const story = (at, {title, category = 'Congress', summary = 'The first sentence says what happened, plainly and in full. Then more.'} = {}) => {
    const id = next++;
    db.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,reviewed_at,created_at,expires_at) VALUES(?,?,?,'2026-12-19',?,'Unclear.','[]','published',?,?,unixepoch()+864000)`)
      .run(id, category, title || `Senate vote number ${id} passes`, summary, at, at);
    return id;
  };
  const correct = (id, at, text) => db.prepare('UPDATE stories SET correction=?,corrected_at=? WHERE id=?').run(text, at, id);
  const popular = (at, ...stories) => db.prepare('INSERT OR REPLACE INTO popular_snapshots(slot,taken_at,data) VALUES(?,?,?)').run(Math.floor(at / 14400), at, JSON.stringify({stories: stories.map(([title, outlets, also]) => ({title, outlets, ...(also ? {also} : {})}))}));
  const run = t => discordRun(env, {t, fetchFn: discord.fetchFn});
  const minutes = async (from, to) => { const out = []; for (let t = from; t <= to; t += 60) out.push(await run(t)); return out; };
  const rows = channel => db.prepare('SELECT * FROM discord_posts ORDER BY id').all().filter(r => !channel || r.channel === channel).map(r => ({...r}));
  const state = () => JSON.parse(db.prepare("SELECT value FROM app_state WHERE key='discord:state'").get()?.value || '{}');
  return {...s, discord, put, story, correct, popular, run, minutes, rows, state};
}
