// Key facts (who, what, when, where, why, how): the checks in draftrules.js.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkFacts, factsJson, readFacts, whoName, FACT_KEYS} from '../draftrules.js';

const NOW = '2026-12-10';
const facts = (over = {}) => ({
  who: ['Federal Reserve', 'Jerome Powell (Fed chair)'],
  what: 'The Fed cut its key interest rate by a quarter point to a range of 3.5% to 3.75%.',
  when: 'Dec. 9, 2026, 2 p.m. ET',
  where: ['Washington, D.C.'],
  why: 'Fed officials said inflation has cooled while hiring has slowed.',
  ...over
});
const story = (over = {}) => ({
  category: 'Economy',
  title: 'Fed cuts its key rate by a quarter point',
  date: '2026-12-09',
  summary: 'The Federal Reserve cut its benchmark rate by a quarter point to a range of 3.5% to 3.75% on Wednesday. Chair Jerome Powell said inflation has cooled while hiring has slowed, and officials signaled fewer cuts next year.',
  unclear: 'It is not clear how many more cuts officials expect in 2027 or how quickly banks will lower loan rates.',
  sources: [
    {name: 'Federal Reserve', url: 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm', note: 'The statement with the new 3.5% to 3.75% range.'},
    {name: 'AP News', url: 'https://apnews.com/article/fed-rate-cut-powell-inflation-0123456789', note: 'Report on the cut and what Powell said about hiring.'}
  ],
  facts: facts(),
  ...over
});
const check = (raw, s = story(), required = true) => { const p = {errors: [], warnings: []}; const f = checkFacts(raw, s, p, {required}); return {...p, facts: f}; };

test('key facts must have who, what, when and where in the right shape', () => {
  const errs = raw => check(raw).errors.join('\n');
  assert.match(errs({...facts(), who: 'Jerome Powell'}), /facts\.who must be a list/);
  assert.match(errs({...facts(), where: []}), /facts\.where: 0 entries; give 1–4/);
  assert.match(errs({...facts(), who: ['A one', 'B two', 'C three', 'D four', 'E five', 'F six']}), /facts\.who: 6 entries; give 1–5/);
  assert.match(errs({...facts(), what: undefined}), /facts\.what: missing/);
  assert.match(errs({...facts(), when: undefined}), /facts\.when: missing/);
  assert.match(errs({...facts(), where: undefined}), /facts\.where: missing/);
  assert.match(errs({...facts(), mood: 'calm'}), /unknown key mood/);
  assert.match(errs({...facts(), who: ['Jerome Powell', 'jerome powell (Fed chair)']}), /listed twice/);
  assert.match(errs({...facts(), who: ['Powell (Fed) (chair)']}), /should be a name, or a name and role/);
  assert.match(errs({...facts(), where: ['Ohio', 7]}), /every entry must be text/);
  assert.match(errs({...facts(), what: 42}), /facts\.what must be text/);
  assert.match(errs(['who']), /facts must be an object/);
  assert.match(errs({...facts(), when: 'Wednesday afternoon'}), /exact date/);
  assert.match(errs({...facts(), what: 'The Fed called the cut "a close call" at its meeting.'}), /no quotes in key facts/);
  assert.match(errs({...facts(), how: 'See https://example.com/vote for the vote details.'}), /no links/);
});

test('key facts warnings: stale words, times without a zone, unattributed reasons and figures the story never gave', () => {
  const warns = raw => check(raw).warnings.join('\n');
  assert.match(warns({...facts(), when: 'Dec. 9, 2026, today'}), /"today" goes stale/);
  assert.match(warns({...facts(), what: 'The Fed cut its key interest rate by a quarter point this week.'}), /facts\.what: "this week" goes stale/);
  assert.match(warns({...facts(), when: 'Dec. 9, 2026, at 2 p.m.'}), /add the time zone/);
  assert.doesNotMatch(warns({...facts(), when: 'Dec. 9, 2026, at 2 p.m. local time'}), /time zone/);
  assert.match(warns({...facts(), why: 'Inflation has cooled while hiring has slowed down.'}), /facts\.why: say who gives this reason/);
  assert.match(warns({...facts(), what: 'The Fed cut its key rate by 50 basis points to 3.25%.'}), /facts\.what: 50, 3\.25 isn't in the title/);
  assert.doesNotMatch(warns({...facts(), what: 'The Fed cut its key interest rate for 2026 by a quarter point.'}), /isn't in the title/);
  assert.match(warns({...facts(), what: 'Fed cuts its key rate by a quarter point'}), /repeats the title/);
  assert.match(warns({...facts(), who: ['Federal Reserve', 'The regime in charge of rates']}), /"regime" takes a side/);
  assert.deepEqual(check(facts()).warnings, []);
});

test('stored facts are read leniently for the site, and who entries give their name', () => {
  assert.deepEqual(readFacts(factsJson(facts())), facts());
  assert.deepEqual(readFacts('{"who":["A",5,"  B  "],"what":"x","bad":1,"where":"Ohio"}'), {who: ['A', 'B'], what: 'x'});
  for (const bad of [null, '', 'nope', '[]', '{}', '{"why":"only a reason"}']) assert.equal(readFacts(bad), null, String(bad));
  assert.equal(whoName('Jerome Powell (Fed chair)'), 'Jerome Powell');
  assert.equal(whoName('Federal Reserve'), 'Federal Reserve');
  assert.deepEqual(FACT_KEYS, ['who', 'what', 'when', 'where', 'why', 'how']);
});
