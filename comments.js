// Comment checks, run on the server before a comment is saved:
// - swear words are starred out (f***), using the ready-made English list from the obscenity package (MIT license),
//   which also catches look-alike spellings such as sh1t or fuuuck and leaves words like Scunthorpe or assassin alone;
// - slurs, threats and phrases telling someone to hurt themselves hold the comment for the admin to check
//   (Review > Comments) instead of posting it;
// - links, email addresses, phone numbers and street addresses are refused, so nobody can post contact details or spam.
// The admin can add more words to star out or hold, in Review > Comments.
import {RegExpMatcher, TextCensor, DataSet, englishDataset, englishRecommendedTransformers, keepStartCensorStrategy,
  asteriskCensorStrategy, parseRawPattern} from 'obscenity';

// Words from the list that are normal in the news (a rape trial, same-sex marriage, the hooker in rugby, Watergate's
// Deep Throat). They're neither starred nor held.
const NEWS_WORDS = new Set(['sex', 'rape', 'penis', 'vagina', 'anus', 'anal', 'incest', 'porn', 'semen', 'ejaculate', 'masturbate',
  'orgasm', 'bestiality', 'orgy', 'hooker', 'scat', 'deepthroat', 'fellatio']);
// Slurs on the list: a comment with one waits for the admin instead of being posted.
const HOLD_WORDS = new Set(['abo', 'abeed', 'africoon', 'arabush', 'boonga', 'chingchong', 'chink', 'dyke', 'fag', 'kike', 'negro', 'nigger',
  'retard', 'spastic', 'tranny']);
// Slurs the ready-made list doesn't have ([s] means an optional s).
const MORE_HOLD = ['spic[s]', 'wetback[s]', 'beaner[s]', 'gook[s]', 'raghead[s]', 'towelhead[s]', 'coon[s]', 'jigaboo[s]', 'zipperhead[s]',
  'shemale[s]', 'squaw[s]', 'wog[s]', 'paki[s]', 'yid[s]', 'dago[s]', 'redskin[s]', 'spaz[s]', 'tard[s]', 'libtard[s]', 'troon[s]',
  'trannie[s]', 'darkie[s]', 'pickaninny', 'pickaninnies', 'jungle bunny', 'jungle bunnies', 'porch monkey[s]', 'sand monkey[s]',
  'camel jockey[s]', 'mongoloid[s]', 'golliwog[s]', 'kraut[s]', 'chinaman', 'chinamen', 'wop[s]', 'greaseball[s]'];
// Real words and names that contain a listed word.
const ALLOWED = ['retardant', 'cum laude', 'shiitake', 'dick durbin', 'dick cheney', 'dick van dyke', 'van dyke', 'moby dick', 'dick clark', 'dick vitale',
  'dick\'s sporting goods', 'negro league', 'negro college', 'coon rapids'];

export const COMMENT_TEXT = 1000;
export const WORD_RULE = /^[a-z0-9][a-z0-9' -]{0,38}[a-z0-9]$/;
const censor = new TextCensor().setStrategy(keepStartCensorStrategy(asteriskCensorStrategy()));
// The matcher squeezes repeated letters before it compares (fuuuck becomes fuck; b, e, o, l, s and g may stay doubled,
// as in "boonga"). Each added word is squeezed the same way, or a word with double letters, like "muppet", never matches.
const KEEP_TWO = new Set(['b', 'e', 'o', 'l', 's', 'g']);
const squeeze = word => word.replace(/([a-z])\1+/g, (run, c) => KEEP_TWO.has(c) ? c + c : c);

function dataset(adminWords) {
  const data = new DataSet().addAll(englishDataset).removePhrasesIf(p => NEWS_WORDS.has(p.metadata?.originalWord));
  for (const raw of MORE_HOLD) data.addPhrase(p => p.setMetadata({originalWord: raw.replace('[s]', ''), hold: true}).addPattern(parseRawPattern(`|${squeeze(raw)}|`)));
  data.addPhrase(p => { p.setMetadata({originalWord: 'allowed'}); for (const term of ALLOWED) p.addWhitelistedTerm(term); return p; });
  for (const {word, action} of adminWords) {
    if (!WORD_RULE.test(word)) continue;
    data.addPhrase(p => p.setMetadata({originalWord: word, hold: action === 'hold', admin: true}).addPattern(parseRawPattern(`|${squeeze(word)}|`)));
  }
  return data;
}
// Building the matcher takes a moment, so it's kept until the admin's word list changes.
let cached = {key: null, data: null, matcher: null};
function matcherFor(adminWords) {
  const key = JSON.stringify(adminWords);
  if (cached.key !== key) {
    const data = dataset(adminWords);
    cached = {key, data, matcher: new RegExpMatcher({...data.build(), ...englishRecommendedTransformers})};
  }
  return cached;
}

// A match ends at the first copy of a doubled last letter ("buzz" is matched as "buz"), so the copies are starred too.
function wholeRun(text, match) {
  let {endIndex, matchLength} = match;
  const last = text[endIndex]?.toLowerCase();
  while (last >= 'a' && last <= 'z' && text[endIndex + 1]?.toLowerCase() === last) { endIndex++; matchLength++; }
  return {...match, endIndex, matchLength};
}
// Returns {text, hold}: the text with swear words starred out, and the listed slurs (or admin "hold" words) it uses.
export function checkWords(text, adminWords = []) {
  const {data, matcher} = matcherFor(adminWords);
  const star = [], hold = new Set();
  for (const match of matcher.getAllMatches(text, true)) {
    const meta = data.getPayloadWithPhraseMetadata(match).phraseMetadata || {};
    if (meta.hold || HOLD_WORDS.has(meta.originalWord)) hold.add(meta.originalWord);
    else star.push(wholeRun(text, match));
  }
  return {text: star.length ? censor.applyTo(text, star) : text, hold: [...hold]};
}

// How much the built-in list covers, for the admin's Comment settings (the words themselves aren't shown).
const LISTED = new Set((englishDataset.containers ?? []).map(c => c.metadata?.originalWord).filter(w => w && !NEWS_WORDS.has(w)));
export const BUILT_IN = {
  star: [...LISTED].filter(w => !HOLD_WORDS.has(w)).length,
  hold: [...LISTED].filter(w => HOLD_WORDS.has(w)).length + new Set(MORE_HOLD.map(w => w.replace('[s]', '').replace(/ies$/, 'y'))).size
};

// Threats, and phrases telling someone to hurt themselves, hold the comment too. Checked on a copy of the text in lower
// case with curly apostrophes made straight and k-y-s style separators made spaces. Past tense, "the cold will kill you"
// and "shoot yourself in the foot" don't count.
const THREAT = new RegExp(String.raw`\b(?:kys|(?:kill|hang|neck|unalive) (?:your ?self|ur ?self|yourselves)` +
  String.raw`|(?:i'?ll|we'll|(?:i|we) will|(?:i'?m|i am|we'?re|we are) (?:going to|gonna)|i (?:want to|wanna)|gonna) (?:kill|shoot|stab|murder|hurt|rape) (?:you|u|ya)` +
  String.raw`|(?:hope|wish) (?:you|u) (?:die|get shot|get killed|were dead|drop dead)|(?:you|u) (?:should|deserve to|need to) (?:die|be shot|be killed))\b`);
export function threatPhrase(text) {
  const t = String(text).toLowerCase().replace(/[’‘`´]/g, "'").replace(/(?<=\w)[-_.*]+(?=\w)/g, ' ').replace(/\s+/g, ' ');
  return t.match(THREAT)?.[0] ?? null;
}

// Contact details and links are refused outright (the comment isn't saved). Web addresses count when they start with
// http, https or www, or end in a common domain ending (word-like endings such as .me or .in are left out, so a missing
// space after a period doesn't count).
const TLDS = 'com|net|org|io|ly|gg|xyz|biz|info|ru|cn|uk|ca|au|de|fr';
const MAIL = 'gmail|yahoo|hotmail|outlook|icloud|aol|proton(?:mail)?|msn|gmx';
const SUFFIX = 'Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct|Way|Place|Pl|Terrace|Circle|Highway|Hwy|Parkway|Pkwy';
const CONTACT = [
  ['link', new RegExp(`(?:https?:\\/\\/|www\\.)\\S|(?<![\\w@.-])[a-z0-9][a-z0-9-]{0,62}(?:\\.[a-z0-9-]{1,63})*\\.(?:${TLDS})(?![a-z0-9-])`, 'i')],
  // Also "name [at] site" and "site (dot) com", the usual ways of hiding an address from filters.
  ['email', new RegExp(`[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+|\\b[\\w.+-]+\\s*[([]?\\s*at\\s*[)\\]]?\\s*(?:${MAIL})\\b|[\\w.+-]+\\s*[([{]\\s*at\\s*[)\\]}]\\s*[\\w-]+`, 'i')],
  ['link', /[\w-]+\s*[([{]\s*dot\s*[)\]}]\s*[a-z]{2,6}\b/i],
  ['phone', /(?<!\d)(?:\+?\d[\s().-]{0,3}){10,15}(?!\d)|(?<![\d-])\d{3}[.-]\d{4}(?![\d-])/],
  // A 7-digit number right after "call", "text" and the like ("call 555 1234").
  ['phone', /\b(?:call|text|phone|cell|tel|whatsapp)(?: me)?(?: at| on)?\W{0,3}\d{3}[\s.-]?\d{4}(?!\d)/i],
  ['address', /\bP\.?\s?O\.?\s*Box\s*#?\d+/i],
  // A house number, one to three capitalized words, then a street ending ("12 Oak Hill Rd"), or the same in lower case
  // with a whole ending word ("12 oak street").
  ['address', new RegExp(`\\b\\d{1,6}\\s+(?:[A-Z][A-Za-z.'-]*\\s+){1,3}(?:${SUFFIX})\\b|\\b\\d{1,6}\\s+(?:[a-z][a-z.'-]*\\s+){1,2}(?:street|avenue|road|boulevard|lane|drive|court|terrace|circle|parkway)\\b`)]
];
export function contactKind(text) {
  for (const [kind, re] of CONTACT) if (re.test(text)) return kind;
  return null;
}
// Invisible characters that can split a word to sneak it past the list (the joiner used inside emoji is kept).
const HIDDEN = /[­​‌⁠﻿]/g;
export const cleanComment = text => text.normalize('NFKC').replace(HIDDEN, '');
