// Key facts LarkPoint fills in itself when a draft comes without them (bot.js, manual.js, and the owner's editor). No AI
// and nothing made up: who is names LarkPoint's earlier stories already use, where is places the map knows, when is the
// story's date and what is its first sentence, each only when the draft's own words say so. Anything unsure is left
// out, and Review says LarkPoint filled them in, so a person checks them before readers see them.
import {areaOf, checkFacts, clean, day, DAY, factsJson, whoName, FACT_NAMES} from './draftrules.js';
import {oneName, spellings, SITE_NAMES} from './names.js';
import {sentences} from './brief.js';
import {assetShard, matchPlace} from './maps.js';

// ---- The names and places earlier stories use ---------------------------------------------------------------------
// used: [{kind: 'who' or 'where', name}], each name or place earlier stories' key facts give, the most used first.
// Returns who: each spelling → the name shown, and where: a city → "City, State".
export function knownNames(used) {
  const who = new Map(SITE_NAMES), where = new Map(), regions = new Set();
  for (const {name} of used.filter(u => u.kind === 'where')) {
    const parts = clean(name).split(', ');
    if (parts.length < 2) continue;
    if (parts.length === 2 && !where.has(parts[0])) where.set(parts[0], parts.join(', '));
    regions.add(parts.at(-1));
  }
  // "Michigan" or "Miami" in who was a team or a government; on its own in a story it's usually the place.
  for (const name of used.filter(u => u.kind === 'who').map(u => whoName(clean(u.name)))) if (name.length > 2 && !who.has(name) && !regions.has(name) && !where.has(name))
    for (const spelling of [name, ...spellings(name)]) if (!who.has(spelling)) who.set(spelling, oneName(name));
  return {who, where};
}

// ---- Finding a name in a story ------------------------------------------------------------------------------------
// Words that can stand right before or right after a name without being part of it: job titles, days and months.
const DATES = '(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|January|February|March|April|May|June|July|August|September|October|November|December|(?:Jan|Feb|Aug|Sept|Oct|Nov|Dec)\\.';
const BEFORE = new RegExp('^(?:(?:U\\.?S|U\\.?K|Mrs?|Ms|Dr|Gov|Sens?|Reps?|Gen|Lt|Col|Adm|Sgt)\\.?|President|Governor|Senators?|Representatives?|Secretary|Minister|Judge|Justices?|' +
  'C[EFOT]O|Chair(?:man|woman)?|Director|Commissioner|Administrator|General|Mayor|Sheriff|Coach|Speaker|Leader|Republicans?|Democrats?|Pope|King|Queen|Prince(?:ss)?|Spokes(?:man|woman|person)|' + DATES + ')$');
const AFTER = new RegExp('^(?:C[EFOT]O|President|Vice|Chair(?:man|woman)?|Chief|Director|Commissioner|Administrator|Secretary|Attorney|Executive|Spokes(?:man|woman|person)|Coach|Gov\\.|Sens?\\.|Reps?\\.|' + DATES + ')$');
// Capitalized only because they start a sentence.
const STARTER = /^(?:The|An?|In|On|At|By|For|From|With|After|Before|When|While|As|But|And|If|Since|Though|Although|Both|Meanwhile|Instead|Under|Over|Like|Unlike|Now|Then|That|This|These|Those|Its?|His|Her|Their|Some|Most|Many|Several|About|Because|Where|Who|How|Why|What|Also|Only|Even|Of|To|Or|Nor|So|Yet)$/;
// Names that are everyday words too: they count once the story writes them with a capital in the middle of a sentence.
// A company's also counts at the start of one, once it does something: "Apple showed", never "Apple pies" or "Visa rules".
const COMPANY = /^(?:Affirm|Amazon|Apple|Block|Bolt|Cameo|Chase|Cursor|Delta|Discover|Gap|Lime|Meta|Mint|Notion|Oracle|Shell|Slack|Spin|Square|Stripe|Target|Visa|Zoom)$/;
const EVERYDAY = /^(?:Congress|Halo|House|Journey|Justice|Kind|Mars|Nature|Panic|Senate|Tiny|Treasury|Universal)$/;
const ACTS = /^ (?:(?:now|also|just|still|already) \p{Ll}|(?:is|was|will|has|had|did|does|says|said|adds|opens|buys|sells|launches|unveils|gets|takes|gives|makes|wants|warns|agrees|announces|expands|requires|sues|pays|begins|began|bought|sold|told|made|took|gave|got|won|lost|paid|built|\p{Ll}{2,}ed)(?:n['’]t)?(?![\p{L}-]))/u;
// Outlets are usually only who reported it. They're who when the headline names them.
const OUTLETS = /^(?:(?:ABC|NBC|CBS|FOX|Fox)(?![a-z]).*|Reuters|AP|(?:The )?Associated Press|AFP|Bloomberg|BBC|CNN|CNBC|NPR|PBS|Politico|Axios|Variety|Deadline|Billboard|The Verge|TechCrunch|The Hollywood Reporter|The Guardian|USA TODAY|(?:The )?(?:New York Times|Washington Post|Wall Street Journal|Financial Times|Weather Channel)|(?:BBC|Sky) News|Los Angeles Times|TIME|Time magazine|Forbes|KTLA|KQED|LAist|CalMatters)$/;
// "Out on PC and Xbox" says where something is, not who did it.
const PLATFORMS = /^(?:Xbox|PlayStation|Nintendo Switch|Steam|GitHub|Facebook|Instagram|TikTok|YouTube|Twitch|Reddit|Snapchat|WhatsApp|Discord|Spotify|Netflix|Hulu|Peacock|Paramount\+|Disney\+|Prime Video|Apple TV)$/;
const ON_IT = /\bon (?:[^,.;]{1,24}, )*(?:[^,.;]{1,24},? (?:and|or) )?$/;
const NOT_WHO = /^(?:Social Security|Medicare|Medicaid|Wall Street|Nasdaq)$/;
// People: 2 to 4 capitalized words, none of them an organization's. A title in front is never part of the name.
const GROUP = /\b(?:Administration|Agency|Air|Airlines|Army|Assembly|Association|Authority|Bank|Board|Brands|Bureau|Center|Centers|City|Coalition|College|Commission|Committee|Company|Congress|Corp|Corporation|Council|County|Court|Democrats|Department|District|Division|Energy|Entertainment|Foods|Force|Forces|Foundation|Games|Group|Guard|Health|Hospital|House|Inc|Industries|Institute|Intelligence|Labs|League|Media|Ministry|Motors|Museum|Music|National|Navy|Office|Organization|Party|Patrol|Pictures|Police|Post|Records|Republicans|Reserve|School|Schools|Security|Senate|Service|Services|Society|Space|State|Street|Studio|Studios|System|Systems|Team|Technologies|Times|Trade|Union|United|University|Weather|Works)\b/;
const isPerson = name => /^\p{Lu}[\p{L}.'’-]+(?: \p{Lu}[\p{L}.'’-]*){1,3}$/u.test(name) && !GROUP.test(name);
const capital = word => /^\p{Lu}/u.test(word);

// Where a text names it: whole words in the same case. For each one: alone (not part of a longer name: "Google DeepMind",
// "Senate Banking Committee", "House of Lords"), other (a longer name starts before it, like the Arkansas Supreme Court, so the
// name alone may mean that one), inside (not the first word of its sentence), and acts (a verb comes right after it).
function mentions(text, name) {
  const out = [], person = isPerson(name);
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
    const before = text.slice(0, at), after = text.slice(at + name.length);
    if (/[\p{L}\p{N}&’'-]$/u.test(before) || /^(?:[\p{L}\p{N}&-]|\.\p{Ll})/u.test(after)) continue;
    if (PLATFORMS.test(name) && ON_IT.test(before)) continue;
    const last = /(\S+) $/.exec(before)?.[1] || '', next = /^ (\S+)/.exec(after)?.[1].replace(/[,;:]$/, '') || '';
    const start = !before.trim() || /[.!?:]["”’)]? $/.test(before) && !/\b(?:U\.S|[A-Z])\. $/.test(before);
    const longer = !start && !person && capital(last) && !BEFORE.test(last) && !STARTER.test(last) && !/[,;:—–)"”]$/.test(last);
    const goesOn = capital(next) && !AFTER.test(next) || /^ of (?:the )?\p{Lu}/u.test(after);
    out.push({at, alone: !goesOn && !longer, other: longer && last !== 'White', inside: !start, acts: ACTS.test(after)});
  }
  return out;
}
// Trump alone is the president; his administration, campaign and family aren't.
const NOT_HIM = /^\s(?:administration|campaign|family|allies|ally|appointees?|supporters|voters|loyalists|officials?|aides?|advisers?|lawyers?|team)\b/;
const titleCase = title => { const long = title.split(' ').filter(w => /^\p{L}{4,}/u.test(w)); return long.length > 3 && long.filter(capital).length / long.length > 0.75; };
const isRegion = async (name, shard) => ['state', 'country'].includes((await matchPlace(name, shard)).level);

// Up to 5 names, the headline's first, then the first sentence's.
export async function fillWho(story, {names, shard}) {
  const title = clean(story.title), summary = clean(story.summary), first = sentences(summary)[0] || '', loose = titleCase(title);
  const found = new Map();
  const add = (name, at) => { if (!found.has(name) || found.get(name) > at) found.set(name, at); };
  for (const [spelling, name] of [...names.who, ['Trump', 'Donald Trump']]) {
    if (NOT_WHO.test(name) || !(title.includes(spelling) || summary.includes(spelling))) continue;
    const look = text => (spelling === 'Trump' ? mentions(text, spelling).filter(m => !NOT_HIM.test(text.slice(m.at + 5))) : mentions(text, spelling));
    const head = look(title), body = look(summary), all = loose ? body : [...head, ...body];
    const company = COMPANY.test(spelling), sure = m => m.alone && (m.inside || (company && m.acts));
    if (all.some(m => m.other) || ((company || EVERYDAY.test(spelling)) && !all.some(sure))) continue;
    // A Headline In Capitals can't show where a name ends, so the story's own sentences have to name it.
    const inHead = loose ? (body.some(m => m.alone) ? head : []) : head.filter(m => m.alone);
    if (inHead.length) { add(name, inHead[0].at); continue; }
    if (OUTLETS.test(spelling)) continue;
    // "Bonta sues" is the Rob Bonta the story names.
    const surname = isPerson(spelling) && body.some(m => m.alone) ? mentions(title, spelling.split(' ').at(-1)).filter(m => loose || (m.alone && !m.other)) : [];
    if (surname.length) { add(name, surname[0].at); continue; }
    const opening = look(first).filter(m => m.alone);
    if (opening.length) add(name, 1000 + opening[0].at);
  }
  const who = [];
  for (const [name] of [...found].sort((a, b) => a[1] - b[1])) {
    // A state or country is where, not who.
    if (who.length < 5 && !(await isRegion(name, shard))) who.push(name);
  }
  return who;
}

// ---- Where, when and what -----------------------------------------------------------------------------------------
// The federal government's news happens in Washington unless the story says somewhere else.
const IN_WASHINGTON = new Set(['Donald Trump', 'Trump administration', 'White House', 'Congress', 'U.S. Senate', 'U.S. House', 'Supreme Court', 'Justice Department', 'State Department',
  'Treasury Department', 'Labor Department', 'Education Department', 'Commerce Department', 'Interior Department', 'Energy Department', 'Transportation Department',
  'Department of Homeland Security', 'Department of Health and Human Services', 'Department of Veterans Affairs', 'Pentagon', 'Federal Reserve', 'Federal Trade Commission', 'FCC', 'EPA', 'FAA',
  'Senate Democrats', 'Senate Republicans', 'House Democrats', 'House Republicans']);
const WASHINGTON = 'Washington, D.C.';
const PLACE = /\p{Lu}[\p{L}.'’-]*(?: (?:(?:of|de|la|del) )?\p{Lu}[\p{L}.'’-]*){0,4}/gu;
// Something happens there ("near Fresno", "across northern Ohio"), rather than being about it ("tariffs on China").
const THERE = /\b(?:in|at|near|outside|around|across|throughout|off)(?: the)?(?: (?:downtown|central|north(?:ern|east|west)?|south(?:ern|east|west)?|east(?:ern)?|west(?:ern)?|greater|parts of|city of|town of))? $/i;
const GOVERNMENT = /^(.+?) (?:Supreme Court|Attorney General|Gov\.|Governor|Legislature|General Assembly|Senate|House|State Police|Highway Patrol|Secretary of State)\b/;
const EXACT = {site: true, city: true, county: true};
const tidy = run => run.replace(/['’]s$/, '').replace(/[.'’-]+$/, '');
// The places a text says it happened: exact ones (a town, a county, a landmark) and regions (a state or a country).
async function placesIn(text, {names, shard, home, headline = false, teams = false}) {
  const exact = [], regions = [];
  const level = async place => (await matchPlace(place, shard)).level;
  const region = async place => (place.length > 3 || place === 'UK') && place !== 'Washington' && !(await matchPlace(place, shard)).label.match(/^(?:Jordan|Chad)$/) && isRegion(place, shard);
  let listed = -1;   // where the last region counted ended, so "in Ohio and Iowa" counts both
  PLACE.lastIndex = 0;
  for (let m; (m = PLACE.exec(text));) {
    // "In Doral" at the start of a sentence is Doral.
    const words = m[0].split(' '), skip = words.length > 1 && STARTER.test(words[0]) ? words[0].length + 1 : 0;
    const name = tidy(m[0].slice(skip)), end = m.index + skip + name.length;
    const area = tidy(/^, (\p{Lu}[\p{L}.'’-]*(?: \p{Lu}[\p{L}.'’-]*){0,3})/u.exec(text.slice(end))?.[1] || '').replace(/^D\.C$/, 'D.C.');
    const before = text.slice(0, m.index + skip), there = THERE.test(before), place = `${name}, ${area}`;
    if (area && name.length > 2 && EXACT[await level(place)] && (area === 'D.C.' || await isRegion(area, shard))) { exact.push(place); PLACE.lastIndex = end + 2 + area.length; continue; }
    if (/ County$/.test(name) && home && await level(`${name}, ${home}`) === 'county') { exact.push(`${name}, ${home}`); continue; }
    if (there && names.where.has(name)) { exact.push(names.where.get(name)); continue; }
    if (there && await level(name) === 'site') { exact.push(name); continue; }
    if (teams) continue;
    const state = GOVERNMENT.exec(m[0].slice(skip))?.[1];
    if (state && await region(state)) { regions.push(state); continue; }
    const follows = listed >= 0 && /^(?:,|,? and) $/.test(text.slice(listed, m.index));
    // "Ohio bans the drink": the headline starts with who it's about.
    if ((there || follows || (headline && m.index === 0 && /^['’]?s? \p{Ll}/u.test(text.slice(end)))) && await region(name)) { regions.push(name === 'UK' ? 'United Kingdom' : name); listed = end; }
  }
  return {exact: [...new Set(exact)], regions: [...new Set(regions)]};
}
// Up to 2 places: a town, county or landmark the first sentence or the headline puts it in; else Washington for the
// federal government; else the state or country; else what the desk or "nationwide" says.
export async function fillWhere(story, who, {names, shard}) {
  const summary = clean(story.summary), title = clean(story.title), home = areaOf(story.category) === 'ca' ? 'California' : '';
  const use = {names, shard, home, teams: story.category === 'Sports'};
  const read = [await placesIn(sentences(summary)[0] || '', use), titleCase(title) ? {exact: [], regions: []} : await placesIn(title, {...use, headline: true})];
  const exact = read.flatMap(r => r.exact).filter(p => !home || p.endsWith(', California'));
  if (exact.length) return [...new Set(exact)].slice(0, 2);
  if (home) return [home];
  if (/^(?:Congress|Presidency)$/.test(story.category) || IN_WASHINGTON.has(who[0])) return [WASHINGTON];
  const regions = [...new Set(read.flatMap(r => r.regions))];
  if (regions.length) return regions.slice(0, 2);
  return story.category !== 'World' && /\bnationwide\b|\bacross the (?:country|U\.S\.|United States)/i.test(summary) ? ['Nationwide (US)'] : [];
}

const MONTHS = ['Jan.', 'Feb.', 'March', 'April', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];
const DATE = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? (\d{1,2})(?:, (\d{4}))?\b/g;
const NEAR = 2;   // a date in the story is the news's when it's its own date or up to 2 days before
// The date in the story closest to its own, else its own: "Dec. 21, 2026".
export function fillWhen(story) {
  const own = day(story.date);
  if (own === null) return '';
  const year = new Date(own).getUTCFullYear();
  let best = null;
  for (const m of `${clean(story.summary)} ${clean(story.title)}`.matchAll(DATE)) {
    const month = MONTHS.findIndex(name => name.startsWith(m[1]));
    for (const y of m[3] ? [Number(m[3])] : [year, year - 1]) {
      const t = Date.UTC(y, month, Number(m[2])), ago = (own - t) / DAY;
      if (ago >= 0 && ago <= NEAR && (best === null || t > best)) best = t;
    }
  }
  const d = new Date(best ?? own);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

const bare = text => clean(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// The first sentence, when it can stand alone: one plain line without a quote that isn't the headline again.
export function fillWhat(story) {
  const first = sentences(clean(story.summary))[0] || '';
  return first.length >= 15 && first.length <= 220 && !/["“”]/.test(first) && bare(first) !== bare(story.title) ? first : '';
}

// ---- All of it ----------------------------------------------------------------------------------------------------
export async function fillFacts(story, {names, shard}) {
  const who = await fillWho(story, {names, shard}), where = await fillWhere(story, who, {names, shard}), what = fillWhat(story), when = fillWhen(story);
  const facts = {...(who.length ? {who} : {}), ...(what ? {what} : {}), ...(when ? {when} : {}), ...(where.length ? {where} : {})};
  // The site's own rules have the last word: a fact they'd refuse is left out.
  for (const key of Object.keys(facts)) {
    const p = {errors: [], warnings: []};
    checkFacts({[key]: facts[key]}, story, p, {partial: true});
    if (p.errors.length) delete facts[key];
  }
  return Object.keys(facts).length ? JSON.parse(factsJson(facts)) : null;
}

// ---- In the Worker ------------------------------------------------------------------------------------------------
// The names and places the newest stories use, kept by each copy of the Worker for 10 minutes. Facts LarkPoint filled in
// itself don't count, so a mistake can't feed itself.
const NAMES_KEPT = 600, NAMES_FROM = 1500;
const USED = `WITH told AS (SELECT facts FROM stories WHERE facts_auto=0 AND json_valid(facts) ORDER BY id DESC LIMIT ${NAMES_FROM}),
  used AS (SELECT 'who' AS kind,j.value AS name FROM told,json_each(told.facts,'$.who') j
    UNION ALL SELECT 'where',j.value FROM told,json_each(told.facts,'$.where') j)
  SELECT kind,name FROM used GROUP BY kind,name ORDER BY COUNT(*) DESC,name`;
let kept = null;
export const forgetNames = () => { kept = null; };
export async function siteNames(env, t = Math.floor(Date.now() / 1000)) {
  if (!kept || t < kept.at || t - kept.at >= NAMES_KEPT) kept = {at: t, names: knownNames((await env.DB.prepare(USED).all()).results)};
  return kept.names;
}
// A story's key facts from its own words, or null. An error here is only logged: it must never cost a writer the draft.
export async function autoFacts(env, story) {
  try { return await fillFacts(story, {names: await siteNames(env), shard: assetShard(env)}); }
  catch (e) { console.error(JSON.stringify({event: 'key facts: not filled in', error: String(e?.message || e)})); return null; }
}
// Key facts from the owner's own editor (worker.js) or Add a story (manual.js): the writers' rules, except that any of
// them may be left out. {facts}, null when all are empty, or {error} in plain words.
export function ownerFacts(raw, story) {
  const given = raw && typeof raw === 'object' && !Array.isArray(raw) ? {} : raw, p = {errors: [], warnings: []};
  if (given !== raw) for (const [key, value] of Object.entries(raw)) {
    const v = Array.isArray(value) ? value.filter(x => typeof x !== 'string' || x.trim()) : value;
    if (!(v === null || v === undefined || (typeof v === 'string' ? !v.trim() : Array.isArray(v) && !v.length))) given[key] = v;
  }
  const facts = checkFacts(given, story, p, {partial: true});
  return p.errors.length ? {error: 'Key facts: ' + p.errors.map(e => e.replace(/^facts\.(\w+)/, (_, key) => FACT_NAMES[key])).join(' ')} : {facts};
}
// Review → New drafts → "Fill in key facts": the drafts waiting without any, filled in and marked, a few per call so one
// call stays quick. guard: the admin check, inside each change (worker.js). more: whether others are still waiting.
export async function fillDrafts(env, guard = {sql: '', args: []}, most = 25) {
  const rows = (await env.DB.prepare(`SELECT id,category,title,date,summary FROM stories WHERE status='pending' AND removed=0 AND facts IS NULL
    ORDER BY id DESC LIMIT ?`).bind(most + 1).all()).results, writes = [];
  for (const row of rows.slice(0, most)) {
    const facts = await autoFacts(env, row);
    if (facts) writes.push(env.DB.prepare("UPDATE stories SET facts=?,facts_auto=1 WHERE id=? AND status='pending' AND removed=0 AND facts IS NULL" + guard.sql)
      .bind(factsJson(facts), row.id, ...guard.args));
  }
  const done = writes.length ? await env.DB.batch(writes) : [];
  return {changed: done.reduce((n, r) => n + r.meta.changes, 0), more: rows.length > most};
}
