// Discord posts (discordtopics.js): which topic role a story belongs to, and the words of each post. The headlines are
// real ones from LarkPoint, picked where a tag splits between topics.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {TOPICS, BREAKING_ROLE, TAG_ROLES, tagKey, topicOf, sameNews, mark, storyMessage, correctionMessage, CONTENT_MAX, SILENT} from '../discordtopics.js';
import {CATEGORIES, NAMES, areaOf} from '../draftrules.js';
import {lead} from '../brief.js';

const BASE = 'https://larkpointnews.com', TAGS = Object.keys(CATEGORIES);
const story = (category, title, summary = '') => ({id: 41, category, title, summary, reviewed_at: 1797969600});

test('discord: seven topics, each with its own role, channel and secret name', () => {
  assert.deepEqual(TOPICS.map(t => [t.key, t.role, t.channel, t.secret]), [
    ['california', 'California News', 'california', 'DISCORD_WEBHOOK_CALIFORNIA'],
    ['world', 'US & World', 'us-and-world', 'DISCORD_WEBHOOK_US_WORLD'],
    ['tech', 'Tech & AI', 'tech-and-ai', 'DISCORD_WEBHOOK_TECH_AI'],
    ['space', 'Space', 'space', 'DISCORD_WEBHOOK_SPACE'],
    ['gaming', 'Gaming', 'gaming-news', 'DISCORD_WEBHOOK_GAMING'],
    ['sports', 'Sports', 'sports', 'DISCORD_WEBHOOK_SPORTS'],
    ['weather', 'Weather', 'weather', 'DISCORD_WEBHOOK_WEATHER']]);
  assert.equal(BREAKING_ROLE, 'Breaking Alerts');
  assert.equal(new Set(TOPICS.map(t => t.color)).size, 7);
});

test('discord: every tag on the site has an answer, and California tags always go to California News', () => {
  const keys = new Set([...TOPICS.map(t => t.key), null]);
  assert.ok(TAGS.length >= 26);
  for (const c of TAGS) assert.ok(keys.has(topicOf(story(c, 'A headline'))), c);
  for (const c of TAGS.filter(c => c.startsWith('CA '))) assert.equal(topicOf(story(c, 'Nintendo, NASA and OpenAI open offices in Fresno')), 'california', c);
  for (const c of ['Presidency', 'Congress', 'Law', 'World', 'Economy', 'Money', 'Health', 'Education', 'Recalls & Safety', 'Travel'])
    assert.equal(topicOf(story(c, 'Senate passes three AI chip export bills without objection')), 'world', c);
  assert.equal(topicOf(story('Sports', 'Lakers win the NBA Cup')), 'sports');
  assert.equal(topicOf(story('Weather & Disasters', 'A cross-country storm threatens holiday travel')), 'weather');
});

test('discord: science goes to Space when it is about space', () => {
  for (const title of ['NASA will show the first images from its Roman Space Telescope on Monday', 'BepiColombo splits in two at Mercury tonight, if mission control gives the go',
    'LIGO, Virgo and KAGRA add 100 gravitational-wave signals, bringing the total to 490', 'Gaia\'s biggest data release maps 2.8 billion objects in the sky',
    'The Geminid meteor shower, often the year\'s best, peaks Sunday night into Monday', 'Gemini South telescope finds the most chemically pristine galaxy seen so far',
    'Rocket Lab closes Iridium acquisition, adding a 66-satellite network and Space Force contract', 'ALMA detects methanimine, a molecule tied to prebiotic chemistry, in Titan\'s atmosphere'])
    assert.equal(topicOf(story('Science & Space', title)), 'space', title);
  for (const title of ['Horse-sized dinosaur from Mongolia had short arms and a remarkably preserved killing claw', 'Ancient DNA shows modern dog breeds\' family lines started splitting in medieval Europe',
    'November 2026 was Earth\'s warmest November on record by a wide margin, NOAA says', 'Egypt finds sarcophagi of Ramses II\'s son Khaemwaset and Queen Isetnofret at Saqqara'])
    assert.equal(topicOf(story('Science & Space', title)), 'world', title);
  assert.equal(topicOf(story('Science & Space', 'OpenAI says its AI designed proteins that bound real drug targets in lab tests')), 'tech');
});

test('discord: video games go to Gaming from four different tags', () => {
  for (const [category, title, summary] of [
    ['Tech', 'GTA 6 update fixes progress-blocking bugs, missing missions and crashes'], ['Tech', 'Valve cancels February\'s Steam Next Fest as game submissions pile up'],
    ['Tech', 'State of Decay 3 gets a date: early access on PC starts March 2, 2027'], ['Tech', 'Twitch CEO Dan Clancy is stepping down after nearly four years in charge'],
    ['Tech', 'Arkheron, a game from an ex-Blizzard executive\'s studio, will shut down Dec. 31, with full refunds'],
    ['Releases', 'Hollow Knight: Silksong\'s free Sea of Sorrow expansion arrives Friday', 'Team Cherry\'s first expansion for Hollow Knight: Silksong, called Sea of Sorrow, comes out on Friday, Dec. 11, free for everyone who owns the game. The Australian studio set the date during its Cherry Time presentation on Nov. 27, Gematsu reported. Team Cherry says players will sail above and below Pharloom\'s forgotten ocean, crossing islands, storming forts and diving into caverns under the waves, with new bosses and new music from series composer Christopher Larkin, according to Notebookcheck. The expansion was first announced in December 2025.'],
    ['Releases', 'Stage Tour, a guitar rhythm game from Guitar Hero veterans, launches on consoles and PC'], ['Releases', 'Path of Exile 2 leaves early access Friday and becomes free to play'],
    ['Deals', 'Last call for the Nintendo eShop Cyber Deals sale, which ends Wednesday'], ['Deals', 'Steam Winter Sale runs Dec. 17 through Jan. 4'],
    ['Deals', 'Circle Empires is free to claim and keep on GOG through Dec. 21'], ['Entertainment', 'Grand Theft Auto VI wins Game of the Year and eight awards in all at The Game Awards'],
    ['Entertainment', 'Iran bans sale and distribution of Grand Theft Auto VI']])
    assert.equal(topicOf(story(category, title, summary)), 'gaming', title);
  // A headline without any gaming word, and movies and TV that sound like games.
  assert.equal(topicOf(story('Releases', 'Rayman Legends Retold and Thief: The Dark Project Remastered both arrive', 'Two classic games are back. Both are out on PC, PS5 and Xbox Series X|S.')), 'gaming');
  for (const [title, summary] of [['Hunger Games wins a third straight weekend and tops $500 million worldwide', 'The studio says a sequel is in the works, and developers of the theme park are on board. Two games of chance follow.'],
    ['Sharonda Cox wins Survivor 51 in unanimous jury vote for perfect game', 'The last players standing faced the jury. It was the first perfect game in years.'],
    ['Zero A.D.: The Birth of Christ on track to open at No. 1', 'The studio behind it passed on two Hunger Games spin-offs.']])
    assert.equal(topicOf(story('Entertainment', title, summary)), null, title);
  assert.equal(topicOf(story('Deals', 'Best Buy starts a new 24-hour deal every day through Christmas Eve', 'Past deals covered Xbox controllers and gaming chairs.')), null);
});

test('discord: security news goes to Tech & AI, everyday scams to US & World', () => {
  for (const title of ['WhatsApp on Android had a bug scammers used to grab your IP address; update to 2.26.17.4', 'A denial-of-service attack knocked out NAB\'s online banking in Australia',
    'FreshBooks Takes Accounting, Payments, and Payroll Offline After Security Threat', 'Australia Post breach exposes names and addresses of 5 million customers; watch for delivery scams',
    'FBI warns fake CITA Lab company is North Korean crypto-hacking front', 'CISA says hackers are exploiting flaws in Palo Alto firewalls, Fortinet tools and TeamCity; patch now'])
    assert.equal(topicOf(story('Scams & Security', title)), 'tech', title);
  for (const title of ['The FBI and FTC warn holiday shoppers about fake stores, delivery texts and gift card tricks', 'That free H-E-B shopping spree on social media is a scam, the grocer warns',
    'Boston police warn of fake delivery and refund texts ahead of the holidays', 'Klarna will pay $16 million to settle FTC claims over its buyer protection promises'])
    assert.equal(topicOf(story('Scams & Security', title)), 'world', title);
});

test('discord: gadgets and AI go to Tech & AI; films, music and shopping match no role', () => {
  for (const [category, title] of [['Tech', 'Anthropic pushes back training its next AI model to January'], ['Tech', 'FCC votes unanimously to loosen local TV and radio ownership caps'],
    ['Releases', 'Insta360\'s Ace Pro 3 action camera goes on sale in China and Taiwan'], ['Releases', 'Google makes Gemini computer use free on Mac and adds an Alt+G chat on Windows'],
    ['Releases', 'Touchscreen MacBook Pro models reach stores'], ['Deals', 'Chromebooks drop to $149 at Walmart'], ['Releases', 'Garmin\'s new smartwatches go on sale'],
    ['Deals', 'Best Buy\'s daily deal: LG OLED TVs up to $1,700 off their launch prices'], ['Deals', 'AirPods 5 hit a new low of $89 on Amazon, and AirPods Pro 3 are back at $149']])
    assert.equal(topicOf(story(category, title)), 'tech', title);
  for (const [category, title] of [['Entertainment', 'Avengers: Doomsday holds its world premiere at the Intuit Dome ahead of its Dec. 18 release'], ['Entertainment', 'Apple TV renews Owen Wilson\'s golf comedy Stick for a third season'],
    ['Entertainment', 'Vevo will shut down early next year, but music videos stay on artists\' YouTube channels'], ['Releases', 'Starbucks brings back the Bearista cup, plus a new car cupholder'],
    ['Releases', 'New music Friday: Don Toliver\'s Nitrous, Slayyyter and Alan Jackson\'s farewell show'], ['Deals', 'Missed Cyber Monday? Best Buy\'s Cyber Week sale runs through Sunday'],
    ['Deals', 'A Charlie Brown Christmas streams free on Apple TV this weekend, no subscription needed'], ['Deals', 'REI\'s last-minute gifts sale runs through Dec. 21, with a Dec. 18 shipping cutoff']])
    assert.equal(topicOf(story(category, title)), null, title);
});

test('discord: two headlines are the same news with 4 shared main words and half of the shorter one', () => {
  const ours = 'Trump confirms deal to sell historic building near White House to his library foundation';
  assert.equal(sameNews(ours, 'Trump library foundation agrees to buy Red Cross building, Trump says, eyeing White House expansion'), true);
  assert.equal(sameNews(ours, 'Senate confirms more than 100 Trump nominees in one package, including a new CFPB head'), false);
  assert.equal(sameNews('Bank of Japan raises key interest rate to 1.5%, a 31-year high', 'Colombia\'s central bank raises interest rate to 12.5% as inflation rises'), false);
  assert.equal(sameNews('Lakers win', 'Lakers win'), false, 'too short to tell');
  assert.equal(sameNews('', ours), false);
});

// ---- The posts.
const SENATE = {id: 1281, category: 'Congress', reviewed_at: 1797967583, title: 'Senate clears $12.5 billion year-end health package by voice vote, sending it to Trump',
  summary: 'The Senate passed a year-end health package by voice vote early on Dec. 20. The House had passed it 358-6.'};

test('discord: a story post is the headline, its first sentence, the link and its role', () => {
  const m = storyMessage(SENATE, {base: BASE, topic: 'world', roles: ['123456789012345678']});
  assert.equal(m.content, ['**' + SENATE.title + '**', lead(SENATE.summary), '<https://larkpointnews.com/story/1281?via=discord>', '<@&123456789012345678>'].join('\n'));
  assert.deepEqual(m.allowed_mentions, {parse: [], roles: ['123456789012345678']});
  assert.equal(m.flags, undefined);
  assert.deepEqual(m.embeds, [{color: TOPICS.find(t => t.key === 'world').color, image: {url: BASE + '/og/story/1281.png'}, footer: {text: 'Congress · LarkPoint'}, timestamp: '2026-12-22T19:26:23.000Z'}]);
  assert.ok(!('username' in m) && !('avatar_url' in m), 'the name and picture set in Discord stay');
});

test('discord: its topic\'s role and its tag\'s role go in one post, so nobody is pinged twice for it', () => {
  const m = storyMessage(SENATE, {base: BASE, topic: 'world', roles: ['123456789012345678', '223456789012345678']});
  assert.ok(m.content.endsWith('\n<@&123456789012345678> <@&223456789012345678>'));
  assert.deepEqual(m.allowed_mentions, {parse: [], roles: ['123456789012345678', '223456789012345678']});
});

test('discord: every tag on the site can have a role of its own, named like the tag', () => {
  assert.deepEqual(TAG_ROLES.map(r => r.role), NAMES);
  assert.deepEqual(TAG_ROLES.map(r => r.group), NAMES.map(areaOf));
  assert.equal(TAG_ROLES.filter(r => r.group === 'ca').length, 8);
  assert.equal(new Set([...TAG_ROLES, ...TOPICS].map(r => r.key)).size, 26 + 7, 'a tag\'s key is never a topic\'s');
  for (const name of NAMES) assert.equal(tagKey(name), TAG_ROLES.find(r => r.role === name).key);
  assert.equal(tagKey('Congress'), 'tag:congress');
  assert.equal(tagKey('Nonsense'), null);
});

test('discord: the wording stays neutral, with no hype words of its own', () => {
  const m = JSON.stringify([storyMessage(SENATE, {base: BASE, topic: 'world', roles: ['123456789012345678']}), correctionMessage({...SENATE, correction: 'An earlier version gave the wrong vote.', corrected_at: 1797970000}, {base: BASE})]);
  assert.doesNotMatch(m, /breaking|alert|just in|🚨|!|huge|big news/i);
});

test('discord: without a role nothing is mentioned, and a silent copy says so to Discord', () => {
  const m = storyMessage(SENATE, {base: BASE, topic: 'world', silent: true});
  assert.ok(m.content.endsWith('?via=discord>'));
  assert.deepEqual(m.allowed_mentions, {parse: []});
  assert.equal(m.flags, SILENT);
  assert.equal(SILENT, 4096);
  assert.equal(typeof storyMessage({...SENATE, category: 'Entertainment'}, {base: BASE, topic: null}).embeds[0].color, 'number');
});

test('discord: a headline can never format the post or ping anyone', () => {
  assert.equal(mark('**bold** _it_ `code` ~~no~~ ||hidden|| [a](b) <@&1> \\'), '\\*\\*bold\\*\\* \\_it\\_ \\`code\\` \\~\\~no\\~\\~ \\|\\|hidden\\|\\| \\[a\\](b) \\<@&1> \\\\');
  assert.equal(mark('# Title'), '\\# Title');
  assert.equal(mark('> quote'), '\\> quote');
  assert.equal(mark('- item'), '\\- item');
  assert.equal(mark('1. first'), '1\\. first');
  assert.equal(mark('Attack on Titan 3 is out on PS5 - and Xbox Series X|S > PC'), 'Attack on Titan 3 is out on PS5 - and Xbox Series X\\|S > PC');
  assert.equal(mark('Cursor, by @cursor_ai'), 'Cursor, by @cursor\\_ai');
  const m = storyMessage({...SENATE, title: '@everyone <@&999999999999999999> **wow**', summary: '- @here is a list. It goes on for a while so that the first sentence is long.'}, {base: BASE, topic: 'world', roles: ['123456789012345678']});
  assert.deepEqual(m.allowed_mentions, {parse: [], roles: ['123456789012345678']}, 'only the one role can ping');
  assert.ok(m.content.includes('\\<@&999999999999999999>') && m.content.includes('\n\\- @here'));
});

test('discord: a correction is the headline, what changed and the link, with no ping', () => {
  const m = correctionMessage({id: 1262, title: 'Avengers: Doomsday sets opening-day record with $180 million Friday in North America', category: 'Entertainment', corrected_at: 1797970000,
    correction: 'An earlier version gave the wrong date for the film\'s first full day. It was Friday, Dec. 18, not Dec. 19.'}, {base: BASE});
  assert.equal(m.content, ['**Correction: Avengers: Doomsday sets opening-day record with $180 million Friday in North America**',
    'An earlier version gave the wrong date for the film\'s first full day. It was Friday, Dec. 18, not Dec. 19.', '<https://larkpointnews.com/story/1262?via=discord>'].join('\n'));
  assert.deepEqual(m.allowed_mentions, {parse: []});
  assert.equal(m.embeds, undefined);
});

test('discord: the longest headline, sentence and correction stay inside Discord\'s 2,000 characters', () => {
  const long = '*_'.repeat(2000);
  for (const m of [storyMessage({...SENATE, title: long, summary: long}, {base: BASE, topic: 'world', roles: ['12345678901234567890', '12345678901234567891']}), correctionMessage({...SENATE, title: long, correction: long, corrected_at: 1}, {base: BASE})]) {
    assert.ok(m.content.length <= CONTENT_MAX, String(m.content.length));
    assert.ok(m.content.includes('<https://larkpointnews.com/story/1281?via=discord>'), 'the link is never cut');
  }
  assert.equal(CONTENT_MAX, 2000);
});

test('discord: the file never holds a webhook address', () => {
  assert.doesNotMatch(readFileSync(new URL('../discordtopics.js', import.meta.url), 'utf8'), /webhooks\/\d/);
});
