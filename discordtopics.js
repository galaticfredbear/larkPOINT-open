// Discord posts, the words part (the sending is in discord.js): which of the server's topics a story belongs to, and
// what a post says. The wording is the one Bluesky gets: the headline, the story's first sentence and the link, with no
// hype words of its own.
import {words} from './pulse.js';
import {lead} from './brief.js';
import {fit, storyUrl} from './bluesky.js';
import {CATEGORIES, NAMES, areaOf} from './draftrules.js';

// Each topic's role, channel, the Cloudflare secret with that channel's webhook, and the color beside its posts.
export const TOPICS = [
  {key: 'california', role: 'California News', channel: 'california', secret: 'DISCORD_WEBHOOK_CALIFORNIA', color: 0x9ed6ff},
  {key: 'world', role: 'US & World', channel: 'us-and-world', secret: 'DISCORD_WEBHOOK_US_WORLD', color: 0xc9baff},
  {key: 'tech', role: 'Tech & AI', channel: 'tech-and-ai', secret: 'DISCORD_WEBHOOK_TECH_AI', color: 0x7fe0c3},
  {key: 'space', role: 'Space', channel: 'space', secret: 'DISCORD_WEBHOOK_SPACE', color: 0x8c7bff},
  {key: 'gaming', role: 'Gaming', channel: 'gaming-news', secret: 'DISCORD_WEBHOOK_GAMING', color: 0xff9bd2},
  {key: 'sports', role: 'Sports', channel: 'sports', secret: 'DISCORD_WEBHOOK_SPORTS', color: 0xffb86b},
  {key: 'weather', role: 'Weather', channel: 'weather', secret: 'DISCORD_WEBHOOK_WEATHER', color: 0x5fc3e4}];
export const BREAKING_ROLE = 'Breaking Alerts';
const PLAIN = 0x8a90b0;   // beside a story that matches no topic
export const topicBy = key => TOPICS.find(t => t.key === key) ?? null;
// Every tag on the site can have a role of its own too, named like the tag, for members who only want those stories.
export const tagKey = category => (CATEGORIES[category] ? `tag:${CATEGORIES[category]}` : null);
export const TAG_ROLES = NAMES.map(role => ({key: tagKey(role), role, group: areaOf(role)}));

// ---- Topics. Most tags belong to one topic; science, security, tech, releases, deals and entertainment are split by
// what the headline is about. Checked by hand on a month of real stories. No match = no role to ping.
const US = new Set(['Presidency', 'Congress', 'Law', 'World', 'Economy', 'Money', 'Health', 'Education', 'Recalls & Safety', 'Travel']);
// Names that only mean video games (capital letters matter: "Steam", not "steam"), or 3 different words for playing and
// what it's played on ("game", "PC", "Xbox"). Movie words like "studio" and "sequel" don't count.
const GAME = /\b(?:Nintendo|Switch 2|Xbox|PlayStation|PS[45]|Steam|GOG|Epic Games|Playdate|Roblox|Minecraft|Fortnite|Pok[eé]mon|Grand Theft Auto|GTA|The Game Awards|Bungie|Ubisoft|Electronic Arts|Blizzard|Twitch|[Ee]sports|[Vv]ideo games?|[Ee]arly access|DLC)\b/;
const PLAY = /\b(?:game|gamer|gaming|player|playable|expansion|multiplayer|rpg|shooter|roguelike)s?\b/gi;
const PLAYED_ON = /\b(?:PC|PS[45]|Xbox|PlayStation|Nintendo|Switch|Steam|[Cc]onsoles?)\b/g;
const SPACE = /\b(?:NASA|ESA|SpaceX|Starship|Starliner|Blue Origin|Rocket Lab|Space Force|space (?:station|telescope|agency)|spacecraft|spacewalk|astronauts?|cosmonauts?|asteroids?|comets?|meteors?|telescopes?|Hubble|Webb|Voyager|Artemis|galax(?:y|ies)|supernova|black holes?|exoplanets?|gravitational[- ]waves?|solar (?:system|storm|flare|eclipse)|orbit(?:s|al|ers?|ing)?|rockets?|satellites?|Moon|lunar|Mars|Mercury|Venus|Jupiter|Saturn|Titan|Uranus|Neptune|Pluto|(?:in|across) the sky)\b/i;
// "Cyber Week" is a sale, and Apple TV a streaming service.
const TECH = /\b(?:AI|A\.I\.|OpenAI|ChatGPT|Anthropic|Claude|Gemini|Nvidia|Google|Apple(?! TV\b)|iPhones?|iPads?|AirPods|Mac(?:s|Books?)?|iMacs?|macOS|iOS|Android|Microsoft|Windows|Samsung|Pixel|Meta|WhatsApp|Spotify|GitHub|apps?|software|firmware|chips?|smartphones?|smartwatch(?:es)?|laptops?|Chromebooks?|headphones?|cameras?|OLED|hack(?:s|ed|ers?|ing)?|breach(?:es|ed)?|cyber(?!\s*(?:week|monday|deals?|sale))[\w-]*|ransomware|malware|zero-days?|exploit\w*|flaws?)\b/i;
const SCAM = /\b(?:scams?|fake|fraud|tricks?|refunds?|charity|FTC)\b/i;
const different = (pattern, text) => new Set([...text.matchAll(pattern)].map(m => m[0].toLowerCase().replace(/s$/, ''))).size;
function isGame({title, summary}) {
  if (GAME.test(title)) return true;
  const text = `${title} ${summary || ''}`, play = different(PLAY, text);
  return play > 0 && play + different(PLAYED_ON, text) >= 3;
}

export function topicOf(s) {
  const c = s.category;
  if (c.startsWith('CA ')) return 'california';
  if (c === 'Sports') return 'sports';
  if (c === 'Weather & Disasters') return 'weather';
  if (US.has(c)) return 'world';
  if (c === 'Science & Space') return SPACE.test(s.title) ? 'space' : TECH.test(s.title) ? 'tech' : 'world';
  if (c === 'Scams & Security') return SCAM.test(s.title) && !TECH.test(s.title) ? 'world' : 'tech';
  if (isGame(s)) return 'gaming';
  if (c === 'Tech') return 'tech';
  return (c === 'Releases' || c === 'Deals') && TECH.test(s.title) ? 'tech' : null;
}

// Whether two headlines tell the same news: at least 4 main words in common, and half of the shorter one's.
export function sameNews(a, b) {
  const x = new Set(words(a)), y = new Set(words(b)), shared = [...x].filter(w => y.has(w)).length;
  return shared >= 4 && shared * 2 >= Math.min(x.size, y.size);
}

// ---- The posts, as the body Discord's webhook takes.
export const CONTENT_MAX = 2000;   // Discord's limit
export const SILENT = 1 << 12;     // Discord's "no push notification" flag
const TITLE_MAX = 240, TEXT_MAX = 600;
// Text that shows exactly as written: nothing in it formats the post or looks like a mention.
export const mark = text => String(text).replace(/[\\*_~`|<[\]]/g, '\\$&').replace(/^([#>+-])/gm, '\\$1').replace(/^(\d+)\./gm, '$1\\.');
// ?via=discord counts the visit as one from Discord (arrivals.js). In angle brackets, Discord adds no second preview.
const linkTo = (base, id) => `<${storyUrl(base, id)}?via=discord>`;

// A story: its headline, first sentence, link and the roles it pings, then its share picture with the tag and the time it
// was published. All its roles are in the one post, so a member with two of them is pinged once. `silent` is for the
// copies in topic channels: the ping already went out in #headlines.
export function storyMessage(s, {base, topic, roles = [], silent = false}) {
  return {
    content: [`**${mark(fit(s.title, TITLE_MAX))}**`, mark(lead(s.summary || '')), linkTo(base, s.id), roles.map(id => `<@&${id}>`).join(' ')].filter(Boolean).join('\n'),
    embeds: [{color: topicBy(topic)?.color ?? PLAIN, image: {url: `${base}/og/story/${s.id}.png`}, footer: {text: `${s.category} · LarkPoint`}, timestamp: new Date(s.reviewed_at * 1000).toISOString()}],
    allowed_mentions: {parse: [], ...(roles.length ? {roles} : {})},
    ...(silent ? {flags: SILENT} : {}),
  };
}
// A correction: the headline, what the site says changed, and the link. It pings nobody.
export const correctionMessage = (s, {base}) => ({
  content: [`**Correction: ${mark(fit(s.title, TITLE_MAX))}**`, mark(fit(s.correction, TEXT_MAX)), linkTo(base, s.id)].join('\n'),
  allowed_mentions: {parse: []},
});
