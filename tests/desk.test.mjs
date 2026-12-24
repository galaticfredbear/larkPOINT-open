// Run with: npm test The desk split: check warns when a draft looks filed on the wrong desk. Warnings only.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deskProblems, validate} from '../draftrules.js';

const facts = (where, who = ['Someone']) => ({who, what: 'Something happened.', when: 'Dec. 11, 2026', where});
const warns = (category, f, story = {}) => deskProblems(category, f, story).length > 0;

test('a California tag that names a California place passes', () => {
  assert.equal(warns('CA Legislature', facts(['Sacramento, California'], ['California Legislature'])), false);
  assert.equal(warns('CA Traffic & Transit', facts(['San Francisco Bay Area'], ['Caltrain'])), false);
  // The place can be in the story instead of the key facts' where.
  assert.equal(warns('CA Health', facts(['Statewide']), {title: 'California expands Medi-Cal dental coverage'}), false);
});

test('a California tag with no California place anywhere warns', () => {
  const w = deskProblems('CA Courts & Law', facts(['Austin, Texas'], ['Texas Supreme Court']), {title: 'Texas court rules on a voting map', summary: 'The court ruled.'});
  assert.equal(w.length, 1);
  assert.match(w[0], /^desk: a California tag/);
});

test('disasters only in California belong in CA Fire & Disasters', () => {
  const w = deskProblems('Weather & Disasters', facts(['Ventura County, California', 'Los Angeles']));
  assert.equal(w.length, 1);
  assert.match(w[0], /CA Fire & Disasters/);
  // A storm that also hits other states stays national.
  assert.equal(warns('Weather & Disasters', facts(['California', 'Nevada', 'Oregon'])), false);
});

test("California's own government acting only in California may belong on the California desk", () => {
  assert.equal(warns('Presidency', facts(['California'], ['Gov. Gavin Newsom'])), true);
  assert.equal(warns('Health', facts(['San Jose, California'], ['San Jose City Council'])), true);
  assert.match(deskProblems('Money', facts(['California'], ['California EDD']))[0], /Keep Money only if the federal government acted/);
});

test('federal action in California, California companies, sports and Hollywood stay national without a warning', () => {
  // A federal court in California ruling on a federal policy is Law (rule 4).
  assert.equal(warns('Law', facts(['San Francisco, California'], ['U.S. District Judge William Orrick', 'U.S. Justice Department'])), false);
  // Headquarters don't count (rule 3).
  assert.equal(warns('Tech', facts(['Cupertino, California'], ['Apple'])), false);
  // Pro sports and Hollywood stay in Sports and Entertainment (rule 5), even with a California official.
  assert.equal(warns('Entertainment', facts(['Peacock Theater', 'Los Angeles'], ['The Game Awards'])), false);
  assert.equal(warns('Sports', facts(['Los Angeles'], ['Los Angeles Dodgers', 'Los Angeles City Council'])), false);
  // California and the federal government both named (a lawsuit between them): the writer decides, no warning.
  assert.equal(warns('Law', facts(['California'], ['State of California', 'U.S. Transportation Department'])), false);
  // ...but the California Supreme Court alone is California's own court.
  assert.equal(warns('Law', facts(['San Francisco, California'], ['California Supreme Court'])), true);
  // Places outside California, or a mix, never warn.
  assert.equal(warns('Presidency', facts(['Washington, D.C.', 'California'], ['Gov. Gavin Newsom'])), false);
});

test('no facts, no category or no where means no desk warning', () => {
  assert.deepEqual(deskProblems('Tech', null), []);
  assert.deepEqual(deskProblems('', facts(['California'])), []);
  assert.deepEqual(deskProblems('Weather & Disasters', {...facts([]), where: []}), []);
});

test('validate passes the desk warning through as a warning, never an error', () => {
  const draft = {
    category: 'Weather & Disasters', title: 'Wildfire forces evacuations in the hills above Malibu', date: '2026-12-11',
    summary: 'A fast-moving wildfire forced evacuations in the hills above Malibu on Thursday, fire officials said, as strong offshore winds pushed the flames toward homes. Crews were working to protect neighborhoods along the coast.',
    unclear: 'Officials have not said how many homes are threatened or what started the fire.',
    sources: [{name: 'CAL FIRE', url: 'https://www.fire.ca.gov/incidents/2026/12/11/example-fire', note: 'Official incident page with evacuation orders.'},
      {name: 'KTLA', url: 'https://ktla.com/news/local-news/example-fire-malibu', note: 'Local report on the evacuations.'}],
    facts: facts(['Malibu, California', 'Los Angeles County, California'], ['CAL FIRE'])
  };
  const r = validate({batch: '2026-12-11', stories: [draft]}, {now: '2026-12-11', known: [], target: 1});
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some(w => w.includes('desk: every place in where is in California')));
});
