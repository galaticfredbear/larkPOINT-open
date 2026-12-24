// The rules every draft must pass, shared by the drafts tool and the Worker (bot.js: drafts that LarkPoint's bots send
// through the bot API). Plain JavaScript with no file or network access, so both can use it.
import {biasFlags, BIAS_KINDS} from './public/bias.js';
import {draftVideo} from './videos.js';
// Tag name (shown on the site and stored on each story) -> short id used in draft file names.
// Must match the categories table (every INSERT INTO categories in migrations/), in chip order; a unit test checks that.
// The first 18 are the U.S. & World desk; the "CA" ones are the California desk (0294_california_desk.sql).
export const CATEGORIES = {
  'Presidency': 'presidency', 'Congress': 'congress', 'Law': 'law', 'World': 'world', 'Economy': 'economy',
  'Money': 'money', 'Health': 'health', 'Education': 'education', 'Science & Space': 'science', 'Tech': 'tech',
  'Scams & Security': 'scams', 'Recalls & Safety': 'recalls', 'Weather & Disasters': 'weather', 'Travel': 'travel',
  'Deals': 'deals', 'Releases': 'releases', 'Entertainment': 'entertainment', 'Sports': 'sports',
  'CA Governor & Agencies': 'cagovernor', 'CA Legislature': 'calegislature', 'CA Courts & Law': 'cacourts',
  'CA Elections & Ballot': 'caelections', 'CA Fire & Disasters': 'cadisasters', 'CA Traffic & Transit': 'catraffic',
  'CA Jobs & Money': 'camoney', 'CA Health': 'cahealth'
};
export const NAMES = Object.keys(CATEGORIES);
// The two desks. Every tag is on one: 'us' (U.S. & World) or 'ca' (California), as in the categories table's area column.
export const AREAS = {us: 'U.S. & World', ca: 'California'};
export const CA_NAMES = NAMES.filter(n => CATEGORIES[n].startsWith('ca'));
export const areaOf = name => CA_NAMES.includes(name) ? 'ca' : 'us';
// The tag name for a name or short id, in any letter case ("recalls" -> "Recalls & Safety"), or null.
export function categoryName(value) {
  const v = String(value ?? '').trim().toLowerCase();
  return NAMES.find(n => n.toLowerCase() === v || CATEGORIES[n] === v) ?? null;
}

export const DAY = 86400000;

// Query parameters that only track clicks: removed silently.
const TRACKING = /^(utm_.*|fbclid|gclid|dclid|gbraid|wbraid|msclkid|mc_cid|mc_eid|igshid|ref_src|ref_url|cmpid|smid|ocid|taid|guccounter|guce_referrer|guce_referrer_sig|_ga|_gl|mkt_tok|ns_.*|at_.*|sr_share)$/i;
// Referral / affiliate parameters: removed, and reported so the run knows.
const AFFILIATE = /^(tag|ascsubtag|linkcode|linkid|creative|creativeasin|affid|aff_id|affiliate|affiliate_id|aff|aff_sub\d*|irclickid|irgwc|clickid|click_id|ranmid|raneaid|ransiteid|subid|sub_id|cjevent|cjdata|partner|partnerid|partner_id|referral|referrer|ref|refid|ref_id|rfsn|sscid|awc|avad|camref|pubref|u1|afsrc|associate|associateid)$/i;
// Shorteners, redirectors and affiliate networks hide the real destination: rejected.
const REDIRECT_HOSTS = /(^|\.)(amzn\.to|a\.co|bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|buff\.ly|is\.gd|rebrand\.ly|cutt\.ly|lnkd\.in|geni\.us|go\.skimresources\.com|go\.redirectingat\.com|linksynergy\.com|shareasale\.com|awin1\.com|anrdoezrs\.net|dpbolvw\.net|jdoqocy\.com|tkqlhce\.com|kqzyfj\.com|howl\.me|fave\.co|avantlink\.com|pntra\.com|pjtra\.com|pjatr\.com|prf\.hn|rover\.ebay\.com|ebay\.us|georiot\.com|shop-links\.co|shopmy\.us|liketoknow\.it|rstyle\.me|news\.google\.com|webcache\.googleusercontent\.com|l\.facebook\.com|out\.reddit\.com)$/i;
const SEARCH_PAGE = /(^|\.)(google|bing|duckduckgo|yahoo)\.[a-z.]+$/i;
// Words that take a side or sensationalize. Attribute them in a quote, or say it plainly.
const LOADED = ['slams', 'slammed', 'blasts', 'blasted', 'destroys', 'destroyed', 'eviscerates', 'rips into', 'torches',
  'shocking', 'stunning', 'outrageous', 'disgraceful', 'disgusting', 'radical', 'extremist', 'far-left', 'far-right', 'regime',
  'so-called', 'disastrous', 'catastrophic', 'heroic', 'brave', 'corrupt', 'crooked', 'witch hunt', 'unhinged', 'insane', 'meltdown',
  'thankfully', 'unfortunately', 'sadly', 'luckily', 'finally', 'of course', 'obviously', 'clearly',
  // Added after the Dec 2026 review: judgment words, background that implies blame, and marketing talk.
  'crackdown', 'controversial', 'embattled', 'disgraced', 'scandal-plagued', 'hardline', 'hard-line', 'firestorm', 'bombshell',
  'outrage', 'outraged', 'historic', 'unprecedented', 'under fire', 'legal trouble', 'legal troubles', 'must-have', "don't miss",
  'game-changer', 'game-changing'];
const plainWords = t => t.toLowerCase().replace(/[-\s]+/g, ' ');
const LOADED_SET = new Set(LOADED.map(plainWords));
const coveredByLoaded = text => LOADED_SET.has(plainWords(text)) || plainWords(text).split(' ').some(w => LOADED_SET.has(w));
// Quotes carry one side's framing; the owner rejected drafts that leaned on them. Straight, curly and 'single' quotes all count.
const QUOTED = /"[^"]{1,400}"/g;
const SINGLE_QUOTED = /(^|[\s(—–])'[^'\n]{2,80}'(?=[\s,.;:!?)—–]|$)/g;
export function quotesIn(text) {
  const plain = String(text || '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  return [...(plain.match(QUOTED) || []), ...(plain.match(SINGLE_QUOTED) || []).map(q => q.trim())];
}
const AI_TELLS = /\b(as an ai|i cannot|i can't|language model|in conclusion|it is important to note|delve)\b/i;

export const clean = v => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim() : '';
export const day = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().startsWith(s) ? Date.parse(s + 'T00:00:00Z') : null;
export const today = () => new Date().toISOString().slice(0, 10);
const site = host => { const p = host.replace(/^www\./, '').split('.'); return p.slice(p.length >= 3 && /^(co|com|org|net|gov|ac)$/.test(p[p.length - 2]) ? -3 : -2).join('.'); };

// Normalized "same page" key: host without www, path without trailing slash, remaining query sorted.
export function urlKey(raw) {
  try {
    const u = new URL(raw);
    const q = [...u.searchParams].filter(([k]) => !TRACKING.test(k) && !AFFILIATE.test(k)).sort().map(([k, v]) => k + '=' + v).join('&');
    return (u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '') + (q ? '?' + q : '')).toLowerCase();
  } catch { return null; }
}

export function cleanUrl(raw, problems, where) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { problems.errors.push(`${where}: not a valid URL.`); return null; }
  if (u.protocol !== 'https:') problems.errors.push(`${where}: must start with https://.`);
  if (u.username || u.password || u.port) problems.errors.push(`${where}: no logins or ports in links.`);
  if (!/\./.test(u.hostname) || /^[\d.]+$/.test(u.hostname) || u.hostname.includes(':')) problems.errors.push(`${where}: use a normal website address.`);
  if (REDIRECT_HOSTS.test(u.hostname)) problems.errors.push(`${where}: ${u.hostname} is a shortener, redirect or affiliate link. Link the original page.`);
  if (SEARCH_PAGE.test(u.hostname) && /search|url/.test(u.pathname)) problems.errors.push(`${where}: that is a search-engine page. Link the article itself.`);
  for (const key of [...u.searchParams.keys()]) {
    if (AFFILIATE.test(key)) { u.searchParams.delete(key); problems.warnings.push(`${where}: removed referral/affiliate parameter "${key}".`); }
    else if (TRACKING.test(key)) u.searchParams.delete(key);
  }
  u.hash = '';
  const href = u.href;
  if (href.length > 600) problems.errors.push(`${where}: link is too long.`);
  return href;
}

// Sports and Entertainment: news, not betting tips or gossip.
const SPORTS_BETTING = /\b(sportsbooks?|parlays?|point spread|moneyline|over\/under|betting odds|promo code|best bets?|picks against the spread)\b/i;
const GOSSIP = /\b(rumou?red|rumou?rs?|reportedly dating|sources close to|insiders? (say|said|claim)|spotted with|split from|feuding)\b/i;
function textRules(label, value, min, max, softMin, softMax, problems, category) {
  if (value.length < min || value.length > max) problems.errors.push(`${label}: ${value.length} characters; allowed ${min}–${max}.`);
  else if (value.length < softMin || value.length > softMax) problems.warnings.push(`${label}: ${value.length} characters; aim for ${softMin}–${softMax}.`);
  if (/https?:\/\/|www\./i.test(value)) problems.errors.push(`${label}: no links in the text; put them in sources.`);
  if (/<[a-z!/]|\[[^\]]+\]\([^)]*\)|\*\*|__/i.test(value)) problems.errors.push(`${label}: plain text only (no HTML or Markdown).`);
  if (AI_TELLS.test(value)) problems.errors.push(`${label}: reads like an AI note, not news ("${value.match(AI_TELLS)[0]}").`);
  if (/\p{Extended_Pictographic}/u.test(value)) problems.warnings.push(`${label}: drop the emoji.`);
  if ((value.match(/!/g) || []).length > 1) problems.warnings.push(`${label}: too many exclamation marks; keep it lively, not hyped.`);
  const lower = ' ' + value.toLowerCase().replace(/[“”"]/g, '"') + ' ';
  for (const w of LOADED) {
    const re = new RegExp(`[^a-z]${w.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}[^a-z]`);
    // A loaded word inside a direct quote is a quote; anywhere else it is the story's own voice.
    if (re.test(lower) && !re.test(lower.replace(/"[^"]*"/g, '""'))) continue;
    if (re.test(lower)) problems.warnings.push(`${label}: "${w}" takes a side or hypes it. Use neutral wording or attribute it in a quote.`);
  }
  // The shared wording check (public/bias.js, also used in Review and for reader notes) adds name-calling, loaded labels
  // and opinion phrasing. Words the list above already covers, exclamation marks and capitals are checked elsewhere.
  for (const f of biasFlags(value)) {
    if (f.kind === 'exclaim' || f.kind === 'shouting' || coveredByLoaded(f.text)) continue;
    problems.warnings.push(`${label}: "${f.text}" (${BIAS_KINDS[f.kind]}). Try: ${f.suggest}, or attribute it in a quote.`);
  }
  if (category === 'Deals' && /\b(referral|refer-a-friend|invite|affiliate)\b[^.]{0,40}\b(code|link)\b/i.test(value))
    problems.errors.push(`${label}: no referral or affiliate codes.`);
  if (category === 'Sports' && SPORTS_BETTING.test(value))
    problems.warnings.push(`${label}: "${value.match(SPORTS_BETTING)[0]}": no betting odds, picks or sportsbook promotions. Keep it only if betting itself is the news.`);
  if (category === 'Entertainment' && GOSSIP.test(value))
    problems.warnings.push(`${label}: "${value.match(GOSSIP)[0]}" sounds like gossip or rumor. Stick to what's confirmed by the people involved, their representatives or an official announcement.`);
}

// The LarkPoint voice beyond single words: few quotes, both sides or neither, and no ending on one side's reaction.
// Background that reads as taking a side (who someone endorsed, past troubles, blame implied by "after").
const SIDE_BACKGROUND = /\b(had endorsed|has endorsed|longtime ally|close ally|staunch ally|fierce critic|vocal critic|a string of|amid (criticism|backlash|outrage)|following (criticism|backlash)|under scrutiny|has faced|have faced)\b/i;
const PROMO = /\b(day[- ]one|out now|must-have|don't miss|grab it|snag it|best deal ever|lowest price ever)\b/i;
function voiceRules(story, p) {
  const titleQuotes = quotesIn(story.title).length, quotes = quotesIn(story.summary);
  if (titleQuotes) p.warnings.push('title: avoid quotes in titles; say what happened in your own words.');
  if (titleQuotes + quotes.length > 1) p.errors.push(`${titleQuotes + quotes.length} quotes in the title and summary. Keep at most one short direct quote, only when the exact words are the news, and put the rest in your own words.`);
  for (const q of quotes) if (q.split(/\s+/).length > 12) p.warnings.push(`summary: the quote ${q.slice(0, 40)}… is long. Trim it to the key words or paraphrase it.`);
  if (quotesIn(story.unclear).length) p.warnings.push('unclear: no quotes here; describe the open question in your own words.');
  const critics = /\b(critics?|opponents?|detractors?)\b/i.test(story.summary);
  const backers = /\b(supporters?|proponents?|backers?|defenders?|advocates?)\b/i.test(story.summary);
  if (critics !== backers) p.warnings.push(`summary: mentions ${critics ? 'critics' : 'supporters'} but not ${critics ? 'supporters' : 'critics'}. Give each side one plain sentence of equal weight, or leave reactions out.`);
  const side = story.summary.match(SIDE_BACKGROUND);
  if (side) p.warnings.push(`summary: "${side[0]}" is background that can read as taking a side. Keep it only if it's central to the news and the sources say so; never imply a cause they don't state.`);
  if (['Deals', 'Releases', 'Entertainment', 'Travel'].includes(story.category) && (PROMO.test(story.summary) || PROMO.test(story.title)))
    p.warnings.push('reads like marketing. Say what it is, where, when and the price, in plain words.');
  // The last sentence, without a closing quote mark left over from the sentence before it.
  const last = (story.summary.match(/[^.!?]+[.!?]+["”’']?\s*$/) || [''])[0].replace(/^["”’'\s]+/, '');
  if (/["“”]/.test(last) || /\b(called|calls|criticized|criticised|praised|condemned|slammed|blasted)\b/i.test(last))
    p.warnings.push('summary: ends on one side\'s reaction. End on a fact or on what happens next.');
}
// Style checks for one story (no links or duplicates): used by the validator and to re-check drafts already in review.
export function styleProblems(raw) {
  const story = {category: String(raw?.category || ''), title: clean(raw?.title), summary: clean(raw?.summary), unclear: clean(raw?.unclear)};
  const p = {errors: [], warnings: []};
  textRules('title', story.title, 8, 200, 20, 110, p, story.category);
  textRules('summary', story.summary, 80, 1600, 200, 900, p, story.category);
  textRules('unclear', story.unclear, 25, 800, 40, 400, p, story.category);
  voiceRules(story, p);
  return p;
}

// ---- Key facts: who, what, when, where, why and how -------------------------------------------------------------
// The details that often get lost in news, kept apart from the summary so readers can scan them and filter the news
// desk by who and where. who: 1–5 people or groups, "Name" or "Name (role)". what: one plain sentence. when: the exact
// date, and the time with its time zone when the time matters. where: 1–4 places ("Online" and "Nationwide (US)"
// count). why and how: only when the sources say, and why says who gives the reason.
export const FACT_KEYS = ['who', 'what', 'when', 'where', 'why', 'how'];
export const FACT_NAMES = {who: 'Who', what: 'What', when: 'When', where: 'Where', why: 'Why', how: 'How'};
const FACT_LISTS = {who: [1, 5], where: [1, 4]};
const FACT_TEXT = {what: [15, 220, 25, 160], when: [4, 120, 6, 80], why: [15, 300, 25, 220], how: [15, 300, 25, 220]};
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const EXACT_DATE = new RegExp(`\\b${MONTH}\\.?\\s+\\d{1,2}\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b`, 'i');
const RELATIVE_TIME = /\b(today|tonight|yesterday|tomorrow|this (morning|afternoon|evening|week|weekend|month)|last (night|week|weekend|month)|next (week|weekend|month)|recently|soon)\b/i;
const CLOCK = /\b\d{1,2}(:\d{2})?\s*(a\.?m\.?|p\.?m\.?)(?=[\s,.;)]|$)|\b\d{1,2}:\d{2}\b|\bnoon\b|\bmidnight\b/i;
const ZONE = /\b([ECMP][SD]?T|A[SD]T|HST|AKST|AKDT|UTC|GMT|BST|CET|CEST|JST|IST|AEST|AEDT)\b|\b[Ll]ocal time\b/;
const GIVES_REASON = /\b(said|says|say|according to|cited|cites|citing|stated|wrote|told|announced|explained|argued|argues|filing|filed|ruling|ruled|order|report|statement|notice|letter|law|rule|requires?|required)\b/i;
const WHO_ENTRY = /^([^()]{2,60}?)(?:\s*\(([^()]{2,60})\))?$/;
// Figures in a fact must be in the story itself; years and the "when" field are dates, not claims.
const figures = text => (String(text).match(/\d[\d,]*(?:\.\d+)?/g) || []).map(n => n.replace(/,/g, '').replace(/\.0+$/, ''));
const isYear = n => /^(19|20)\d\d$/.test(n);
// The person or group in a "who" entry, without the role: "Jerome Powell (Fed chair)" -> "Jerome Powell".
export const whoName = entry => String(entry).replace(/\s*\([^()]*\)\s*$/, '').trim();

// Checks one story's facts. raw is what the draft gave; story ({category, title, summary, unclear, sources}) is the rest of
// the checked draft, for the figures check (left out by callers without it). Errors and warnings go to p, and the
// cleaned facts are returned (null when there are none or they can't be read). partial: any of them may be left out (the
// owner's editor, and what LarkPoint fills in itself: autofacts.js).
export function checkFacts(raw, story, p, {required = false, partial = false} = {}) {
  if (raw === undefined || raw === null) {
    if (required) p.errors.push('facts: missing. Add who, what, when and where, plus why and how when the sources say.');
    return null;
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) { p.errors.push('facts must be an object like {"who": [...], "what": "...", "when": "...", "where": [...]}.'); return null; }
  const extra = Object.keys(raw).filter(k => !FACT_KEYS.includes(k));
  if (extra.length) p.errors.push(`facts: unknown ${extra.length === 1 ? 'key' : 'keys'} ${extra.join(', ')}; use ${FACT_KEYS.join(', ')}.`);
  const category = story?.category || '';
  const facts = {};
  const plain = (key, value) => { if (quotesIn(value).length) p.errors.push(`facts.${key}: no quotes in key facts; put it in your own words.`); };
  for (const [key, [min, max]] of Object.entries(FACT_LISTS)) {
    const v = raw[key];
    if (v === undefined || v === null) { if (!partial) p.errors.push(`facts.${key}: missing.`); continue; }
    if (!Array.isArray(v)) { p.errors.push(`facts.${key} must be a list, like ["${key === 'who' ? 'Jerome Powell (Fed chair)' : 'Washington, D.C.'}"].`); continue; }
    const items = v.map(x => typeof x === 'string' ? clean(x) : '').filter(Boolean);
    if (v.length !== items.length) p.errors.push(`facts.${key}: every entry must be text.`);
    if (items.length < min || items.length > max) { p.errors.push(`facts.${key}: ${items.length} ${items.length === 1 ? 'entry' : 'entries'}; give ${min}–${max}.`); if (!items.length) continue; }
    const seen = new Set();
    for (const item of items.slice(0, max)) {
      textRules(`facts.${key}`, item, 2, 100, 2, 100, p, category);
      plain(key, item);
      const name = key === 'who' ? item.match(WHO_ENTRY) : null;
      if (key === 'who' && !name) p.errors.push(`facts.who: "${item.slice(0, 40)}" should be a name, or a name and role like "Jerome Powell (Fed chair)".`);
      const id = (key === 'who' ? whoName(item) : item).toLowerCase();
      if (seen.has(id)) p.errors.push(`facts.${key}: "${item.slice(0, 40)}" is listed twice.`);
      seen.add(id);
    }
    facts[key] = items.slice(0, max);
  }
  for (const [key, [min, max, softMin, softMax]] of Object.entries(FACT_TEXT)) {
    const v = raw[key];
    if (v === undefined || v === null || v === '') { if (!partial && (key === 'what' || key === 'when')) p.errors.push(`facts.${key}: missing.`); continue; }
    if (typeof v !== 'string') { p.errors.push(`facts.${key} must be text.`); continue; }
    const value = clean(v);
    textRules(`facts.${key}`, value, min, max, softMin, softMax, p, category);
    plain(key, value);
    facts[key] = value;
  }
  if (facts.when) {
    if (!EXACT_DATE.test(facts.when)) p.errors.push('facts.when: give the exact date, like Dec. 9, 2026; words like "today" go stale.');
    const relative = facts.when.match(RELATIVE_TIME);
    if (relative) p.warnings.push(`facts.when: "${relative[0]}" goes stale once the story is a day old; use the date.`);
    if (CLOCK.test(facts.when) && !ZONE.test(facts.when)) p.warnings.push('facts.when: add the time zone to the time (ET, PT, UTC or local time).');
  }
  for (const key of ['what', 'why', 'how']) {
    const relative = facts[key]?.match(RELATIVE_TIME);
    if (relative) p.warnings.push(`facts.${key}: "${relative[0]}" goes stale; the date belongs in when.`);
  }
  if (facts.why && !GIVES_REASON.test(facts.why)) p.warnings.push('facts.why: say who gives this reason (the company said, the ruling says), or leave why out.');
  if (facts.what && story?.title && titleKey(facts.what) === titleKey(story.title)) p.warnings.push('facts.what repeats the title; say the core action in a plain sentence.');
  if (story && (story.title || story.summary)) {
    const said = new Set(figures([story.title, story.summary, story.unclear, ...(story.sources || []).map(s => s?.note)].join(' ')));
    for (const key of ['who', 'what', 'where', 'why', 'how']) {
      const missing = [...new Set(figures([].concat(facts[key] || []).join(' ')))].filter(n => !isYear(n) && !said.has(n));
      if (missing.length) p.warnings.push(`facts.${key}: ${missing.join(', ')} isn't in the title, summary, unclear or source notes. Key facts only repeat what the story says.`);
    }
  }
  return Object.keys(facts).length ? JSON.parse(factsJson(facts)) : null;
}
// The desk split. Warnings only: who acted decides, and only the writer knows that. A California place: the state
// named, a ", CA" address, or a big city or region people name on its own.
const CA_PLACE = /\bCalifornia\b|, CA\b|\b(?:Bay Area|Silicon Valley|Central Valley|Inland Empire|Los Angeles|San Francisco|San Diego|San Jose|Sacramento|Oakland|Fresno|Long Beach|Bakersfield|Anaheim|Santa Ana|Riverside|Stockton|Irvine|Santa Barbara|Santa Cruz|Santa Monica|Pasadena|Palo Alto|Berkeley|Lake Tahoe|Yosemite)\b/;
// California's own state and local government: the people and offices that make a story California's.
const CA_ACTOR = /\b(?:Newsom|Bonta|State of California|California (?:Legislature|Assembly|Senate|Supreme Court|Attorney General|Department|Air Resources Board|Public Utilities Commission|Coastal Commission|Highway Patrol|Secretary of State|Energy Commission|DMV|EDD)|CAL ?FIRE|Cal OES|Caltrans|Medi-Cal|Covered California|CalFresh|CalPERS|City Council|Board of Supervisors)\b/i;
// The federal government: when it's named too (a lawsuit between California and the U.S.), the story's home is the writer's call.
const FED_ACTOR = /\bU\.S\.|\b(?:United States|federal|Trump|White House|Congress|Justice Department|FEMA|FBI|ICE|Homeland Security|EPA|FDA|CDC)\b|(?<!California )Supreme Court/i;
// Pro sports and Hollywood stay in Sports and Entertainment, wherever they happen.
const ANY_DESK = new Set(['Sports', 'Entertainment']);
export function deskProblems(category, facts, story = {}) {
  const where = Array.isArray(facts?.where) ? facts.where : [], who = Array.isArray(facts?.who) ? facts.who : [];
  if (!category || !where.length) return [];
  const allCa = where.every(w => CA_PLACE.test(w));
  if (areaOf(category) === 'ca') {
    const text = [story.title, story.summary, ...where].join(' ');
    return CA_PLACE.test(text) ? [] : ['desk: a California tag, but neither the key facts\' where nor the story names a California place. California tags are for news that lands mostly in California.'];
  }
  if (ANY_DESK.has(category) || !allCa) return [];
  if (category === 'Weather & Disasters') return ['desk: every place in where is in California. Disasters in California go in CA Fire & Disasters.'];
  if (who.some(w => CA_ACTOR.test(w)) && !who.some(w => FED_ACTOR.test(w))) return [`desk: California's own government acts here and every place in where is in California, so this may belong on the California desk. Keep ${category} only if the federal government acted or it lands nationwide.`];
  return [];
}
// Stored and sent as JSON in a fixed key order, so the same facts always give the same text (the guard relies on it).
export const factsJson = facts => JSON.stringify(Object.fromEntries(FACT_KEYS.filter(k => facts?.[k] !== undefined).map(k => [k, facts[k]])));
// A stored facts column, read leniently for showing (the Worker): known keys with text only, or null.
export function readFacts(text) {
  let raw;
  try { raw = typeof text === 'string' ? JSON.parse(text) : text; } catch { return null; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  for (const k of FACT_KEYS) {
    const v = raw[k];
    if (FACT_LISTS[k]) { const items = Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()).map(x => clean(x).slice(0, 100)).slice(0, FACT_LISTS[k][1]) : []; if (items.length) out[k] = items; }
    else if (typeof v === 'string' && v.trim()) out[k] = clean(v).slice(0, 300);
  }
  return out.what || out.who || out.when || out.where ? out : null;
}

// A title without case, punctuation or quote styles, to tell whether two are the same.
export const titleKey = t => clean(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function validate(doc, {category, target = 5, max = 10, known = [], now = today(), requireFacts = false} = {}) {
  const report = {errors: [], warnings: [], stories: []};
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.stories)) { report.errors.push('File must be {"batch": "YYYY-MM-DD", "stories": [...]}.'); return report; }
  const batch = String(doc.batch || '');
  const batchDay = day(batch), nowDay = day(now);
  if (batchDay === null) report.errors.push('batch must be a real date like 2026-12-01.');
  else if (Math.abs(batchDay - nowDay) > 2 * DAY) report.errors.push(`batch ${batch} is not today's date (${now}).`);
  const knownKeys = new Set(), knownTitles = new Set();
  for (const k of known) {
    knownTitles.add(titleKey(k.title || ''));
    for (const s of k.sources || []) { const key = urlKey(s.url); if (key) knownKeys.add(key); }
  }
  const knownPrimary = new Set(known.map(k => urlKey(k.dedupe_key ? 'https://' + k.dedupe_key : k.sources?.[0]?.url)).filter(Boolean));
  const seenKeys = new Map(), seenTitles = new Map();
  doc.stories.forEach((raw, index) => {
    const s = raw && typeof raw === 'object' ? raw : {};
    const cat = String(s.category || '');
    if (category && cat !== category) return;
    const label = `#${index + 1} ${cat || '?'} "${clean(s.title).slice(0, 60)}"`;
    const p = {errors: [], warnings: []};
    if (!Object.hasOwn(CATEGORIES, cat)) p.errors.push(`category must be one of ${NAMES.join(', ')}.`);
    const story = {category: cat, title: clean(s.title), date: String(s.date || ''), summary: clean(s.summary), unclear: clean(s.unclear), sources: []};
    textRules('title', story.title, 8, 200, 20, 110, p, cat);
    if (/[.]$/.test(story.title)) p.warnings.push('title: drop the final period.');
    if (story.title && story.title.replace(/[^A-Z]/g, '').length > story.title.replace(/[^A-Za-z]/g, '').length * 0.6) p.warnings.push('title: not in capitals.');
    textRules('summary', story.summary, 80, 1600, 200, 900, p, cat);
    textRules('unclear', story.unclear, 25, 800, 40, 400, p, cat);
    voiceRules(story, p);
    const d = day(story.date);
    if (d === null) p.errors.push('date must be a real date like 2026-11-30.');
    else if (batchDay !== null && d > batchDay) p.errors.push('date is after the batch date.');
    else if (batchDay !== null && batchDay - d > 14 * DAY) p.errors.push('date is more than 14 days old; this is not new.');
    else if (batchDay !== null && batchDay - d > 3 * DAY) p.warnings.push('date is more than 3 days old; prefer fresher news.');
    const sources = Array.isArray(s.sources) ? s.sources : [];
    if (sources.length < 2 || sources.length > 5) p.errors.push(`needs 2–5 sources (has ${sources.length}).`);
    const hosts = new Set(), urls = new Set();
    sources.forEach((src, k) => {
      const where = `source ${k + 1}`;
      const name = clean(src?.name), note = clean(src?.note);
      if (name.length < 2 || name.length > 80) p.errors.push(`${where}: name must be 2–80 characters.`);
      if (note.length < 12 || note.length > 300) p.errors.push(`${where}: note must be 12–300 characters and say which claim it supports.`);
      const url = cleanUrl(src?.url, p, where);
      if (!url) return;
      const key = urlKey(url);
      if (urls.has(key)) p.errors.push(`${where}: same link twice.`);
      urls.add(key);
      hosts.add(site(new URL(url).hostname));
      if (k > 0 && knownKeys.has(key)) p.warnings.push(`${where}: this link was used by an earlier story; make sure this is a new development.`);
      story.sources.push({name, url, note});
    });
    if (sources.length >= 2 && hosts.size < 2) p.errors.push('sources must come from at least 2 different publishers.');
    // An optional source video for Shorts (videos.js); the drafts tool also checks it with YouTube before writing it.
    const clip = draftVideo(s.video, story.sources);
    p.errors.push(...clip.errors);
    if (clip.video) story.video = clip.video;
    // Key facts (who, what, when, where, why, how): required for the scheduled drafts runs, optional for bots.
    const facts = checkFacts(s.facts, story, p, {required: requireFacts});
    if (facts) story.facts = facts;
    if (facts) p.warnings.push(...deskProblems(story.category, facts, story));
    const primary = story.sources[0] ? new URL(story.sources[0].url) : null;
    if (primary && primary.pathname.replace(/\/+$/, '') === '') p.errors.push('source 1 must be the specific article or document, not a home page.');
    story.dedupe_key = primary ? urlKey(primary.href) : null;
    if (story.dedupe_key) {
      if (knownPrimary.has(story.dedupe_key) || knownKeys.has(story.dedupe_key)) p.errors.push('source 1 was already covered by an earlier story. Skip it unless there is a genuinely new development with its own article.');
      if (seenKeys.has(story.dedupe_key)) p.errors.push(`same main source as ${seenKeys.get(story.dedupe_key)}.`);
      seenKeys.set(story.dedupe_key, `#${index + 1}`);
    }
    const tk = titleKey(story.title);
    if (tk && knownTitles.has(tk)) p.errors.push('an earlier story already has this exact title.');
    if (tk && seenTitles.has(tk)) p.errors.push(`same title as ${seenTitles.get(tk)}.`);
    seenTitles.set(tk, `#${index + 1}`);
    for (const e of p.errors) report.errors.push(`${label}: ${e}`);
    for (const w of p.warnings) report.warnings.push(`${label}: ${w}`);
    report.stories.push({...story, batch, ok: p.errors.length === 0});
  });
  const counts = {};
  for (const s of report.stories) counts[s.category] = (counts[s.category] || 0) + 1;
  for (const c of category ? [category] : Object.keys(counts)) {
    const n = counts[c] || 0;
    if (n > Number(max)) report.errors.push(`${c}: ${n} drafts; at most ${max} per category in one run. Keep the most important ones.`);
    else if (n < Number(target)) report.warnings.push(`${c}: ${n} drafts (planned ${target}). Fewer is fine when there isn't enough important news; never pad.`);
    else if (n > Number(target)) report.warnings.push(`${c}: ${n} drafts (planned ${target}). Fine if this category had more important news today; keep the day within its total.`);
  }
  report.counts = counts;
  return report;
}

