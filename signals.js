// Recommendations learned from a reader's own reactions. Pure functions (no database), so they can be tested directly.
//
// How it works, in short:
// - Every story gets up to 12 keywords from its title (counted double) and summary.
// - When a signed-in reader reacts, those keywords move up or down in the reader's interests
//   (love +3, like +1, hate -3, hide -1, scaled by how strongly the word belongs to the story).
//   Interests fade by half after 45 days without new reactions, and only the 60 strongest are kept.
// - The feed ranks stories by: tags the reader reacts to (or set to More/Less) + matching keywords - age, so fresh news still rises.
// - Readers can also sort by preference alone (most or least preferred first), by newest or by oldest.
// - Readers without an account get no ranking at all: their reactions are temporary.

export const REACTION_SCORE = {loved: 3, liked: 1, hated: -3, hidden: -1};
export const MAX_INTERESTS = 60;
export const STORY_TERMS = 12;
export const HALF_LIFE = 45 * 86400;
// A notification needs at least this much match between a story and the reader's interests.
export const NOTIFY_MIN = 2.5;

const STOP = new Set(`a about above across after again against ago ahead all almost along already also although always am among an and
another any anyone anything are around as at away back be became because become been before being below between both but by came can
cannot could did do does doing done down during each either else even ever every few for from further get gets getting got had has have
having he her here hers herself him himself his how however i if in including inside instead into is it its itself just last later least
less like made make makes many may maybe me might more most much must my near new news next no nor not now of off often on once one only
onto or other others our ours out over own part per put rather really said same say saying says see seen set several she should since so
some still such than that the their theirs them then there these they this those though three through thus to told too took toward two
under until up upon us use used uses using very via was way we well were what when where whether which while who whom whose why will with
within without would yet you your year years week weeks month months day days today tonight tomorrow yesterday monday tuesday wednesday
thursday friday saturday sunday january february march april june july august september october november december percent million
millions billion billions thousand thousands hundred hundreds people report reports reported reporting announce announced announces
according tells plans plan expected time first second third four five six seven eight nine ten end start starts started began begin
begins going goes went come comes coming give gives given take takes taking keep keeps kept look looks big small high low good better
best bad worse lot lots likely set sets put puts call calls called way ways thing things something nothing everyone whole hit hits
add adds added adding let lets allow allows allowed offer offers offered bring brings brought feature features include includes
included change changes changed show shows showed shown move moves moved help helps need needs want wants try tries tried work works
worked run runs ran open opens opened turn turns turned list lists support supports supported version option options user users
official officials company companies group groups make making makes made able available new latest recent recently early late
public part parts number numbers much many more most less least far near long short full real now soon also another other`.split(/\s+/));

// Plural forms that a simple "drop the s" would get wrong.
const IRREGULAR = {policies: 'policy', companies: 'company', agencies: 'agency', countries: 'country', batteries: 'battery',
  families: 'family', cities: 'city', parties: 'party', economies: 'economy', studies: 'study', allies: 'ally', bodies: 'body',
  stories: 'story', strategies: 'strategy', technologies: 'technology', authorities: 'authority', universities: 'university',
  supplies: 'supply', deliveries: 'delivery', securities: 'security', communities: 'community', territories: 'territory'};
const KEEP_S = new Set(['series', 'species', 'gas', 'bus', 'chaos', 'lens', 'news', 'physics', 'politics', 'economics', 'analytics',
  'olympics', 'congress', 'texas', 'kansas', 'arkansas', 'paris', 'davos', 'lukashenko', 'aliyev', 'abbas', 'hamas', 'ukraine']);

function stem(w) {
  if (IRREGULAR[w]) return IRREGULAR[w];
  if (KEEP_S.has(w) || w.length < 5 || !w.endsWith('s') || /(ss|us|is|ys|os|as|ies|ics)$/.test(w)) return w;
  return w.slice(0, -1);
}

// Lowercase content words, without filler, numbers or possessives.
export function wordsOf(text) {
  const out = [];
  const found = String(text || '').toLowerCase().replace(/['’]s\b/g, '').match(/[a-z0-9][a-z0-9'’-]*[a-z0-9]/g) || [];
  for (const raw of found) {
    const w = raw.replace(/['’]/g, '').replace(/^-+|-+$/g, '');
    if (w.length < 3 || w.length > 30 || /^[\d-]+$/.test(w) || STOP.has(w)) continue;
    const s = stem(w);
    if (!STOP.has(s)) out.push(s);
  }
  return out;
}

// The words that best describe a story: [[word, weight], ...]. Title words start at 2, summary-only words at 1,
// and each further mention adds 0.5 (at most 3).
export function storyTerms(story) {
  const weights = new Map();
  for (const w of new Set(wordsOf(story.title))) weights.set(w, 2);
  for (const w of wordsOf(story.summary)) weights.set(w, Math.min(3, weights.has(w) ? weights.get(w) + 0.5 : 1));
  return [...weights].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, STORY_TERMS);
}

// Cached keywords are stored as JSON with a version. When the word rules above change, bump TERMS_VERSION and
// every story's keywords are worked out again on next use.
export const TERMS_VERSION = 2;
export const serializeTerms = terms => JSON.stringify({v: TERMS_VERSION, t: terms});
// Returns the cached list, or null when it's missing or from older rules.
export function parseTerms(raw) {
  if (Array.isArray(raw)) return raw;
  try {
    const data = JSON.parse(raw || 'null');
    if (!data || data.v !== TERMS_VERSION || !Array.isArray(data.t)) return null;
    return data.t.filter(x => Array.isArray(x) && typeof x[0] === 'string' && Number.isFinite(x[1])).slice(0, STORY_TERMS);
  } catch { return null; }
}

// An interest's weight today, after fading.
export function faded(weight, updatedAt, now) {
  return weight * Math.pow(0.5, Math.max(0, now - updatedAt) / HALF_LIFE);
}

// How a reaction change moves a reader's interests: [[word, change], ...].
export function interestChanges(terms, before, after) {
  const delta = (REACTION_SCORE[after] || 0) - (REACTION_SCORE[before] || 0);
  if (!delta) return [];
  return terms.map(([word, weight]) => [word, delta * weight / 2]);
}

// New stored weights for the changed words: [[word, weight]], given the current rows {term, weight, updated_at}.
export function mergeInterests(rows, changes, now) {
  const current = new Map(rows.map(r => [r.term, faded(r.weight, r.updated_at, now)]));
  const out = new Map();
  for (const [word, change] of changes) {
    const value = (out.has(word) ? out.get(word) : current.get(word) || 0) + change;
    out.set(word, Math.round(value * 1000) / 1000);
  }
  return [...out];
}

// Tag scores from a reader's reactions: Map(category -> score).
export function tagScores(rows) {
  const ranks = new Map();
  for (const r of rows) ranks.set(r.category, (ranks.get(r.category) || 0) + (REACTION_SCORE[r.reaction] || 0));
  return ranks;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// How well one story matches a reader: tag + keywords, plus the reader-facing words that explain it.
export function relevance(story, tags, interests) {
  const tag = clamp(tags.get(story.category) || 0, -6, 9);
  let words = 0;
  const hits = [];
  for (const [word, weight] of story.terms || []) {
    const interest = interests.get(word);
    if (!interest) continue;
    words += interest * weight / 2;
    if (interest > 0) hits.push([word, interest * weight]);
  }
  words = clamp(words, -8, 8);
  hits.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const because = words >= 1.5 ? hits.slice(0, 2).map(h => h[0]) : tag >= 3 && words >= 0 ? [story.category] : [];
  return {match: 0.6 * tag + words, because};
}

// Rank a feed for a reader. Each day of age costs half a point; stories the reader already reacted to sink a little.
export function rankStories(stories, tags, interests, now) {
  const today = now / 86400;
  return stories.map(s => {
    const {match, because} = relevance(s, tags, interests);
    const day = Date.parse(s.date + 'T12:00:00Z') / 86400000;
    const age = Number.isFinite(day) ? Math.max(0, today - day) : 30;
    return {story: s, score: match - 0.5 * age - (s.reaction ? 2 : 0), because: s.reaction ? [] : because};
  }).sort((a, b) => b.score - a.score || (a.story.date < b.story.date ? 1 : a.story.date > b.story.date ? -1 : 0) || b.story.id - a.story.id);
}

// Newest first: the order used to break ties.
const newer = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) || b.id - a.id;

// "Most preferred first" (direction 1) or "Least preferred first" (-1): how much a reader likes each story, however
// old it is. Their own reaction counts most (love > like > hide > hate); otherwise it's how well the story matches
// their tags and words. Ties go to the newest story.
export function preferenceRank(stories, tags, interests, direction = 1) {
  return stories.map(s => {
    const {match, because} = relevance(s, tags, interests);
    return {story: s, score: match + 2 * (REACTION_SCORE[s.reaction] || 0), because: s.reaction ? [] : because};
  }).sort((a, b) => direction * (b.score - a.score) || newer(a.story, b.story));
}

// Tags a reader set to More (1) or Less (-1) in Preferences count like a handful of reactions: enough to move a tag
// up or down the feed (and, for More, to qualify its new stories for notifications) without drowning out reactions.
export const TAG_SETTING = 5;
export function withTagSettings(scores, settings = []) {
  const out = new Map(scores);
  for (const {category, level} of settings) out.set(category, (out.get(category) || 0) + TAG_SETTING * Math.sign(level));
  return out;
}

// The throwaway name for a reader without an account, from a hex hash: LARKHIDED-bot-XXXXXX.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function guestLabel(hashHex) {
  let out = '';
  for (let i = 0; i < 6; i++) out += LETTERS[parseInt(hashHex.slice(i * 2, i * 2 + 2), 16) % 32];
  return 'LARKHIDED-bot-' + out;
}
