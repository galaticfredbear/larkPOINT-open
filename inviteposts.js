// The daily Discord post on Bluesky: one short invite a day to LarkPoint's Discord server. Off until the owner turns it
// on in Review → Post to Bluesky, where the invite link can be changed too.
//
// Its time is picked anew each day from 10 AM to 7 PM Pacific, at least 2 hours from that day's Ko-fi, membership and map
// posts. On a day too full for that it takes the widest gap there is, and with less than an hour on each side it skips
// the day. blueskyauto.js sends it through the same gap as every other post (bluesky_posts, kind 'about', ref
// 'discord:<day>'). First it asks Discord whether the invite still works: one Discord doesn't know is never posted, and
// Review says so.
import {shownUrl} from './bluesky.js';
import {DISCORD_AGENT, discordApi} from './discordapi.js';
import {KOFI_EARLIEST, KOFI_LATEST, KOFI_LATE, seeded} from './kofiposts.js';

export const INVITE_KEY = 'bluesky:discord';                    // app_state: {on, url, dead}, on and url chosen in Review
export const INVITE_URL = 'https://discord.gg/yourinvite';      // the owner's public invite (Dec 23), until Review has another
export const INVITE_FROM = KOFI_EARLIEST, INVITE_UNTIL = KOFI_LATEST;   // never in the morning or at night
export const INVITE_APART = 2 * 60;   // minutes from the day's other posts about the site, when there's room
export const INVITE_NEAR = 60;        // never closer than this
const EXTRA_DAYS = 7;

// The wording. The invite goes after each one (inviteText), and none repeats within 2 weeks. Each also fits X
// (Review → Post to X, xsite.js), and says only what stays true whoever is in the server.
export const INVITE_POOL = [
  'The LarkPoint flock has a perch on Discord. Talk about the day\'s stories, ask questions and meet other readers. It\'s free to join 🐦',
  'News is better with company. Join LarkPoint\'s Discord server and talk about what\'s happening, one feather at a time 🪶',
  'Seen a claim that smells fishy? LarkPoint\'s Discord has a channel for fact-check requests. Fly by and drop it in 🐟',
  'Houston, we have a chat room. LarkPoint\'s Discord is open for news talk, questions and terrible bird puns 🚀',
  'What should LarkPoint cover next? Come tell us on Discord. A good story idea beats a shiny seed 🌻',
  'Quiet birds are welcome too. You can join LarkPoint\'s Discord just to read along. No chirping required 🦉',
  'Spotted a mistake in one of our stories? Tell us on Discord. We\'d much rather fix it than get our feathers ruffled 🪶',
  'Early birds get the best branches. Come perch on LarkPoint\'s Discord. No dress code, feathers optional 🌿',
  'Got a question about a story? Ask it on LarkPoint\'s Discord. No question is too bird-brained 🐤',
  'Weather, space, tech, sports or Congress: whatever you read on LarkPoint, you can talk about it on our Discord 🛰️',
  'One small step for a bird, one giant leap for the group chat 🧑‍🚀 LarkPoint has a Discord server, and there\'s room on our branch.',
  'News talk without the squawking. Come chat about the day\'s stories on LarkPoint\'s Discord. Kind birds only 🕊️',
  'Reading the news alone? Migrate over to LarkPoint\'s Discord and read it with the flock 🐦🐦🐦',
  'Something happening in your town? Tell the flock on LarkPoint\'s Discord 🏙️ Local birds often notice things first.',
  'California birds, this one\'s for you: come talk Golden State news on LarkPoint\'s Discord 🐻',
  'Night owl or early bird, LarkPoint\'s Discord is open around the clock 🌙 Drop in, read along, say hi.',
  'Like LarkPoint? You might like its readers too 👋 Come meet them on Discord.',
  'Mission control to all birds: LarkPoint\'s Discord is cleared for landing 🛬 Free to join, easy to leave.',
  'Every LarkPoint story says what\'s still unclear 🔍 Come puzzle over the open questions with us on Discord.',
  'Have an idea for LarkPoint? A feature, a topic, a goofy bird name? Pitch it on our Discord 💡',
];
// These say what LarkPoint itself posts there (discord.js), so each is used only while that's switched on and its channel
// got a post in the last week (inviteChannels).
export const INVITE_EXTRAS = [
  {channel: 'headlines', text: 'New LarkPoint stories land on our Discord soon after they\'re published 🛬 Catch the headline there, then come talk about it.'},
  {channel: 'headlines', text: 'Want LarkPoint\'s headlines where you already chat? New stories show up in #headlines on our Discord 🐦'},
  {channel: 'corrections', text: 'When we get something wrong, we say so. LarkPoint\'s corrections are posted on our Discord too ✅'},
];
export const INVITE_CARD = {title: 'LarkPoint on Discord', description: 'Talk about the day\'s stories, ask questions and meet other readers. Free to join.'};
export const invitePool = channels => [...INVITE_POOL, ...INVITE_EXTRAS.filter(x => channels.includes(x.channel)).map(x => x.text)];
export const inviteText = (body, url) => `${body}\n\n${shownUrl(url)}`;
// A post's words without the link under them.
export const inviteBody = text => String(text).split('\n\n').slice(0, -1).join('\n\n');
export const inviteRef = day => `discord:${day}`;
export async function inviteChannels(db, t) {
  return (await db.prepare(`SELECT DISTINCT channel FROM discord_posts WHERE status='posted' AND posted_at>? AND
    ((channel='headlines' AND EXISTS (SELECT 1 FROM app_state WHERE key='discord:perch')) OR (channel='corrections' AND EXISTS (SELECT 1 FROM app_state WHERE key='discord:siren')))`)
    .bind(t - EXTRA_DAYS * 86400).all()).results.map(r => r.channel);
}

// ---- The link. An invite however it was copied, written one way; null for anything else.
const INVITE = /^(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite)\/([a-z0-9-]{2,64})\/?(?:[?#]\S*)?$/i;
export function inviteUrl(text) {
  const m = typeof text === 'string' ? INVITE.exec(text.trim()) : null;
  return m ? `https://discord.gg/${m[1]}` : null;
}
// The invite in use now, for larkpointnews.com/discord (worker.js), which the site's menu links to: the one chosen in Review.
export async function inviteNow(db) {
  try { return inviteSettings(JSON.parse((await db.prepare('SELECT value FROM app_state WHERE key=?').bind(INVITE_KEY).first())?.value || '{}')).url; }
  catch { return INVITE_URL; }
}
export const inviteSettings = value => ({on: value?.on === true, url: inviteUrl(value?.url) || INVITE_URL, dead: value?.dead || null});
// What Discord says about an invite (public, no sign-in): {server, expires}, {dead: true} when it knows no such invite,
// or null when there's no clear answer.
export async function inviteCheck(env, url, fetchFn) {
  try {
    const r = await fetchFn(`${discordApi(env)}/invites/${url.split('/').pop()}`, {redirect: 'manual', signal: AbortSignal.timeout(8000),
      headers: {'User-Agent': DISCORD_AGENT, Accept: 'application/json'}});
    const data = await r.json();
    if (r.status === 404 && data?.code === 10006) return {dead: true};
    if (r.ok && data?.guild?.name) return {server: String(data.guild.name).slice(0, 100), expires: Math.floor(Date.parse(data.expires_at) / 1000) || null};
  } catch { /* no clear answer */ }
  return null;
}

// ---- The day's time: {minute, end}, minutes after midnight Pacific; it may go out late until `end`. busy: the minutes of
// the day's other posts about the site. The same all day, as long as those are. Null when there's no room.
export function inviteTime(day, busy) {
  const room = minute => Math.min(INVITE_APART, ...busy.map(b => Math.abs(b - minute)));
  const minutes = Array.from({length: INVITE_UNTIL - INVITE_FROM + 1}, (_, i) => INVITE_FROM + i), best = Math.max(...minutes.map(room));
  if (best < INVITE_NEAR) return null;
  const choices = minutes.filter(m => room(m) === best), minute = choices[Math.floor(seeded(`discord:${day}`)() * choices.length)];
  return {minute, end: Math.min(INVITE_UNTIL + KOFI_LATE, ...busy.filter(b => b > minute).map(b => b - INVITE_NEAR))};
}
