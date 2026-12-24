// A wording check for neutral news: it flags loaded words, hype, opinion phrasing, name-calling and shouting,
// and suggests plainer wording. Flags are hints for a person to look at, never an automatic decision: some words
// are fine in context (a car can "slam" into a wall). Words inside quotation marks are skipped, because quoting
// what someone said, with credit, is how neutral writing handles loaded language.
// Used by: reader notes (the server checks each note; the writer sees the flags first, then the admin), drafts in Review
// (checked in the admin's browser, so a long queue costs the server nothing), and the drafts tool.
// The lists cover the usual put-downs from every side of politics on purpose.

// [kind, pattern (case-insensitive, matched as whole words), what to try instead]
const LIST = [
  ['loaded', 'slam(?:s|med|ming)?', 'criticize, if it means criticism'],
  ['loaded', 'blast(?:s|ed|ing)', 'criticize, if it means criticism'],
  ['loaded', 'rip(?:s|ped|ping)? into', 'criticize'],
  ['loaded', 'lash(?:es|ed|ing)? out', 'criticize'],
  ['loaded', 'eviscerat(?:e|es|ed|ing)', 'criticize'],
  ['loaded', 'humiliat(?:e|es|ed|ing)', 'say what happened'],
  ['loaded', 'meltdown', 'say what happened'],
  ['loaded', 'cav(?:e|es|ed|ing) (?:in )?to', 'agree to'],
  ['loaded', 'backpedal(?:s|ed|led|ing|ling)?', 'change position'],
  ['loaded', 'flip[- ]?flop(?:s|ped|ping)?', 'change position'],
  ['loaded', 'spew(?:s|ed|ing)?', 'say'],
  ['loaded', 'rant(?:s|ed|ing)?', 'say, or speech'],
  ['loaded', 'screed', 'statement'],
  ['loaded', 'regime', 'government, for an elected one'],
  ['loaded', 'so[- ]called', 'drop it, or say who uses the name'],
  ['loaded', 'propaganda', 'say who made the claim and what\'s wrong with it'],
  ['loaded', 'fake news', 'say what\'s wrong and cite a source'],
  ['loaded', 'lamestream', 'news media'],
  ['loaded', 'witch[- ]?hunts?', 'investigation (quote who calls it a witch hunt)'],
  ['loaded', 'hoax(?:es)?', 'say who calls it a hoax'],
  ['loaded', 'baseless', 'unsupported, and say what the evidence shows'],
  ['loaded', 'debunked', 'say who checked it and what they found'],
  ['hype', 'bombshell', 'new'],
  ['hype', 'stunning(?:ly)?', 'drop it'],
  ['hype', 'shocking(?:ly)?', 'drop it'],
  ['hype', 'jaw[- ]?dropping', 'drop it'],
  ['hype', 'mind[- ]?blowing', 'drop it'],
  ['hype', 'unbelievabl[ey]', 'drop it'],
  ['hype', 'outrageous(?:ly)?', 'say what happened'],
  ['hype', 'disgrace(?:ful)?', 'say what happened'],
  ['hype', 'disgusting', 'say what happened'],
  ['hype', 'pathetic', 'say what happened'],
  ['hype', 'insane(?:ly)?', 'drop it'],
  ['hype', 'game[- ]?changer', 'say what changes'],
  ['hype', 'explosive (?:report|claims?|allegations?|testimony|interview)', 'new'],
  ['opinion', 'i (?:think|believe|feel|guess|suspect)', 'state the fact and its source'],
  ['opinion', 'in my (?:humble )?opinion', 'state the fact and its source'],
  ['opinion', 'imh?o', 'state the fact and its source'],
  ['opinion', 'obviously', 'drop it'],
  ['opinion', 'clearly', 'drop it'],
  ['opinion', 'of course', 'drop it'],
  ['opinion', '(?:everyone|everybody) knows', 'state the fact and its source'],
  ['opinion', 'it[\'’]?s no secret', 'state the fact and its source'],
  ['opinion', 'needless to say', 'drop it'],
  ['opinion', 'make no mistake', 'drop it'],
  ['opinion', 'let[\'’]?s (?:be honest|face it)', 'drop it'],
  ['opinion', 'the (?:truth|fact|reality) is', 'drop it'],
  ['opinion', 'sadly', 'drop it'],
  ['opinion', 'thankfully', 'drop it'],
  ['opinion', 'fortunately', 'drop it'],
  ['opinion', 'unfortunately', 'drop it'],
  ['opinion', 'shamefully', 'drop it'],
  ['opinion', 'laughabl[ey]', 'drop it'],
  ['label', 'libtards?', 'name the group or its positions'],
  ['label', 'snowflakes?', 'name the group or its positions'],
  ['label', 'commies?', 'name the group or its positions'],
  ['label', 'leftists?', 'name the group or its positions'],
  ['label', 'radical[- ]left(?:ists?)?', 'name the group or its positions'],
  ['label', 'far[- ]left', 'name the group or its positions, or quote who uses the label'],
  ['label', 'far[- ]right', 'name the group or its positions, or quote who uses the label'],
  ['label', 'woke(?:ness| mob| left| agenda| ideology| policies)', 'name the policy or view'],
  ['label', 'wokeness', 'name the policy or view'],
  ['label', 'demon?rats?', 'Democrats'],
  ['label', 'groomers?', 'name the group or its positions'],
  ['label', 'globalists?', 'name the group or its positions'],
  ['label', 'rinos?', 'Republicans'],
  ['label', 'cucks?', 'name the group or its positions'],
  ['label', 'feminazis?', 'name the group or its positions'],
  ['label', 'sjws?', 'name the group or its positions'],
  ['label', 'illegals', 'immigrants in the country illegally'],
  ['label', 'illegal aliens?', 'immigrants in the country illegally'],
  ['label', 'baby[- ]killers?', 'abortion providers, or abortion-rights supporters'],
  ['label', 'pro[- ]abortion', 'abortion-rights supporters'],
  ['label', 'death tax', 'estate tax'],
  ['label', 'magats?', 'Trump supporters'],
  ['label', 'trumpanzees?', 'Trump supporters'],
  ['label', 'trumpsters?', 'Trump supporters'],
  ['label', 'trumpers?', 'Trump supporters'],
  ['label', 'rethuglicans?', 'Republicans'],
  ['label', 'repugnicans?', 'Republicans'],
  ['label', 'deplorables?', 'name the group or its positions'],
  ['label', 'fascists?', 'name the group or its positions, or quote who uses the label'],
  ['label', 'anti[- ]choice', 'abortion opponents'],
  ['label', 'forced[- ]birth(?:ers?)?', 'abortion opponents'],
  ['label', 'christofascists?', 'name the group or its positions'],
  ['label', 'faux news', 'Fox News'],
  ['label', 'fox noise', 'Fox News'],
  ['label', '(?:right|left)[- ]wing (?:nut|nutjob|lunatic|extremist)s?', 'name the group or its positions'],
  ['label', '(?:right|left)[- ]wingers?', 'conservatives or liberals, or name the group'],
  ['label', 'bigots?', 'say what was said or done, and who calls it bigoted'],
  ['label', 'racists?', 'say what was said or done, and who calls it racist'],
  ['label', 'sexists?', 'say what was said or done, and who calls it sexist'],
  ['label', '(?:homo|trans|xeno)phob(?:es?|ic)', 'say what was said or done, and who calls it that'],
  ['label', 'sleepy joe', 'Joe Biden'],
  ['label', 'crooked (?:hillary|joe|donald)', 'use the person\'s name'],
  ['label', 'drumpf', 'Donald Trump'],
  ['label', 'orange man', 'Donald Trump'],
  ['label', 'comrade kamala', 'Kamala Harris'],
  ['label', 'let[\'’]?s go brandon', 'drop it'],
  ['label', 'dotard', 'use the person\'s name'],
  ['insult', 'idiot(?:s|ic)?', 'drop it'],
  ['insult', 'moron(?:s|ic)?', 'drop it'],
  ['insult', 'stupid(?:ity)?', 'drop it'],
  ['insult', 'clowns?', 'drop it, if it\'s an insult'],
  ['insult', 'lunatics?', 'drop it'],
  ['insult', 'deranged', 'drop it'],
  ['insult', 'unhinged', 'drop it'],
  ['insult', 'evil', 'say what was done'],
  ['insult', 'liars?', 'say which statement was false, and the source'],
  ['insult', 'crooks?', 'say what they\'re accused of, and by whom'],
  ['insult', 'thugs?', 'say what was done'],
  ['insult', 'traitors?', 'say what they\'re accused of, and by whom'],
  ['insult', 'treasonous', 'say what they\'re accused of, and by whom'],
  ['insult', 'un[- ]?american', 'drop it'],
  ['insult', 'puppets?', 'drop it, if it\'s an insult'],
  ['insult', 'shills?', 'say who pays them, with a source'],
  ['insult', 'sheeple', 'drop it'],
  ['insult', 'scum', 'drop it']
];
// The whole-word patterns are slow to build (about 75 ms for all of them, on a server that should answer in 10), and
// nearly every text needs none. So a text is first looked through for the bare words, and only the ones it has are
// built, once.
const whole = source => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`, 'giu');
const ANY = new RegExp(LIST.map(rule => rule[1]).join('|'), 'iu');
const RULES = LIST.map(([kind, source, suggest]) => ({kind, source, suggest, bare: new RegExp(source, 'iu'), re: null}));

export const BIAS_KINDS = {loaded: 'loaded word', hype: 'hype', opinion: 'opinion wording', label: 'loaded label',
  insult: 'insult', shouting: 'shouting', exclaim: 'exclamation mark'};
const QUOTED = /“[^”\n]{0,400}”|"[^"\n]{0,400}"/g;
const SHOUTING = /(?<![A-Za-z])[A-Z]{2,}(?:[\s,.;:!?'’-]+[A-Z]{2,}){2,}(?![a-z])/g;
const MAX_FLAGS = 12;

// Returns [{kind, text, suggest}], one per distinct word or phrase, in the order they appear.
export function biasFlags(...parts) {
  const text = parts.filter(p => typeof p === 'string').join('\n').slice(0, 20000).replace(QUOTED, ' ');
  const found = [];
  if (ANY.test(text)) for (const rule of RULES) {
    if (!rule.bare.test(text)) continue;
    rule.re ||= whole(rule.source);
    for (const m of text.matchAll(rule.re)) found.push({at: m.index, kind: rule.kind, text: m[0], suggest: rule.suggest});
  }
  for (const m of text.matchAll(SHOUTING)) found.push({at: m.index, kind: 'shouting', text: m[0].slice(0, 40), suggest: 'normal capitals'});
  const bang = text.indexOf('!');
  if (bang >= 0) found.push({at: bang, kind: 'exclaim', text: '!', suggest: 'a period'});
  found.sort((a, b) => a.at - b.at);
  const seen = new Set(), flags = [];
  for (const f of found) {
    const key = f.text.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) continue;
    seen.add(key);
    flags.push({kind: f.kind, text: f.text.replace(/\s+/g, ' '), suggest: f.suggest});
    if (flags.length >= MAX_FLAGS) break;
  }
  return flags;
}

// One line for people: “slams” (loaded word: try criticize, if it means criticism) · …
export function biasLine(flags) {
  return flags.map(f => `“${f.text}” (${BIAS_KINDS[f.kind] || f.kind}: try ${f.suggest})`).join(' · ');
}
