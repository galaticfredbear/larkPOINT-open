// "In the news this week" (facets.js): the who and where chips, and the filters they open.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {countFacets, facetFilter, facetSql, facets, forgetFacets, FACETS_SHOWN} from '../facets.js';

const row = (who, where) => ({facts: JSON.stringify({who, what: 'Something happened in the news.', when: 'Dec. 9, 2026', where})});

test('chips: names in at least two stories, most stories first, each counted once per story', () => {
  const rows = [
    row(['Jerome Powell (Fed chair)', 'Federal Reserve'], ['Washington, D.C.']),
    row(['Federal Reserve', 'federal reserve'], ['Washington DC', 'Online']),
    row(['Jerome Powell'], ['Kyiv, Ukraine']),
    row(['Federal Reserve'], ['Kyiv, Ukraine', 'United States']),
    row(['Volodymyr Zelensky (Ukraine president)'], ['Nationwide (US)'])
  ];
  const got = countFacets(rows);
  assert.deepEqual(got.who, ['Federal Reserve', 'Jerome Powell']);
  // "Washington, D.C." and "Washington DC" are the same place; broad places never get a chip.
  assert.deepEqual(got.where, ['Washington, D.C.', 'Kyiv, Ukraine']);
});

test('chips: ties go to the name seen in the newest story, broken rows are skipped, and the rows are capped', () => {
  const rows = [row(['B group'], ['Ohio']), row(['A group'], ['Ohio']), row(['A group'], ['Texas']), row(['B group'], ['Texas']),
    {facts: 'not json'}, {facts: null}, {facts: '{"what":"no lists"}'}, row(['Police', 'Officials'], ['Online'])];
  assert.deepEqual(countFacets(rows), {who: ['B group', 'A group'], where: ['Ohio', 'Texas']});
  const many = Array.from({length: 40}, (_, i) => row([`Person ${i % 20}`], ['Place ' + (i % 20)]));
  assert.equal(countFacets(many).who.length, FACETS_SHOWN);
  assert.deepEqual(countFacets([row(['Solo person'], ['Solo place'])]), {who: [], where: []});
});

test('chips: one spelling per name, so an office written two ways gets one chip with all its stories', () => {
  const rows = [row(['U.S. Department of Justice', 'Justice Department (DOJ)'], ['Ohio']), row(['U.S. Justice Department'], ['Texas']),
    row(['Senate'], ['Utah']), row(['U.S. Senate'], ['Iowa']), row(['Philippine Senate'], ['Manila, Philippines'])];
  assert.deepEqual(countFacets(rows).who, ['Justice Department', 'U.S. Senate']);
  assert.deepEqual(countFacets([rows[0]]).who, [], 'both spellings in one story count once');
});

test('filters from the address are one trimmed line of at most 60 characters', () => {
  assert.equal(facetFilter('  Jerome\n\tPowell  '), 'Jerome Powell');
  assert.equal(facetFilter(null), '');
  assert.equal(facetFilter('x'.repeat(200)).length, 60);
  assert.match(facetSql('who', 'Nvidia').sql, /json_each\(CASE WHEN json_valid\(s\.facts\) THEN s\.facts ELSE '\{\}' END,'\$\.who'\)/);
  assert.match(facetSql('where', 'Ohio').sql, /'\$\.where'/);
  assert.match(facetSql('anything else', 'Ohio').sql, /'\$\.who'/);   // only the two keys can ever reach the SQL
  assert.equal(facetSql('who', ' (,) '), null, 'nothing to look for');
});

// The filter's own SQL, on a table of stories that each name one person, group or place.
function filtered(key, value, names) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE stories(id INTEGER PRIMARY KEY, facts TEXT)');
  const add = db.prepare('INSERT INTO stories(facts) VALUES(?)');
  for (const name of names) add.run(JSON.stringify({[key]: [name]}));
  add.run(null);
  add.run('not json');
  const {sql, params} = facetSql(key, value);
  return db.prepare(`SELECT s.facts FROM stories s WHERE ${sql} ORDER BY s.id`).all(...params).map(r => JSON.parse(r.facts)[key][0]);
}

test('the filter finds whole names only: India isn\'t Indiana, and ICE isn\'t the Justice Department', () => {
  assert.deepEqual(filtered('where', 'India', ['India', 'Asansol, India', 'Indianapolis, Indiana', 'DeKalb County, Indiana']), ['India', 'Asansol, India']);
  assert.deepEqual(filtered('where', 'Oman', ['Strait of Hormuz, near Khasab, Oman', 'Bucharest, Romania']), ['Strait of Hormuz, near Khasab, Oman']);
  assert.deepEqual(filtered('where', 'Kyiv', ['Kyiv, Ukraine']), ['Kyiv, Ukraine']);
  assert.deepEqual(filtered('where', 'Fort Worth', ['Dallas-Fort Worth, Texas']), ['Dallas-Fort Worth, Texas']);
  assert.deepEqual(filtered('who', 'ICE', ['ICE', 'Justice Department', 'National Weather Service', 'Alice Huang', 'JD Vance (vice president)', 'Immigration and Customs Enforcement']),
    ['ICE', 'Immigration and Customs Enforcement']);
});

test('the filter finds a name in someone\'s role and before an apostrophe, in any letter case', () => {
  assert.deepEqual(filtered('who', 'Nvidia', ['Jensen Huang (Nvidia CEO)', 'NVIDIA', 'AMD']), ['Jensen Huang (Nvidia CEO)', 'NVIDIA']);
  assert.deepEqual(filtered('who', 'Iran', ['Iran\'s National Foundation for Computer Games', 'Tirana city council']), ['Iran\'s National Foundation for Computer Games']);
  assert.deepEqual(filtered('who', 'Trader Joe\'s', ['Trader Joe\'s', 'Joe Lombardo']), ['Trader Joe\'s']);
  assert.deepEqual(filtered('who', 'Élysée Palace', ['Élysée Palace']), ['Élysée Palace']);
  assert.deepEqual(filtered('who', '100%', ['100% Pure', '1000 Islands']), ['100% Pure']);
});

test('the filter finds every spelling of a known name, and no other body with a similar one', () => {
  const courts = ['Supreme Court', 'U.S. Supreme Court', 'Ohio Supreme Court', 'California Supreme Court', 'Supreme Court (ruling 6-3)'];
  assert.deepEqual(filtered('who', 'Supreme Court', courts), ['Supreme Court', 'U.S. Supreme Court', 'Supreme Court (ruling 6-3)']);
  const senates = ['Senate', 'U.S. Senate', 'Philippine Senate', 'Senate Banking Committee', 'Chuck Schumer (Senate minority leader)'];
  assert.deepEqual(filtered('who', 'U.S. Senate', senates), ['Senate', 'U.S. Senate']);
  assert.deepEqual(filtered('who', 'U.S. Department of Justice', ['Justice Department', 'California Department of Justice']), ['Justice Department']);
});

test('the filter works for the longest names, which used to be cut short', () => {
  const long = 'U.S. Attorney\'s Office, Western District of Washington';
  assert.deepEqual(filtered('who', long, [long, 'U.S. Attorney\'s Office, Western District of Texas']), [long]);
});

test('the chips are worked out at most every 10 minutes in each copy of the Worker', async () => {
  forgetFacets();
  let asked = 0;
  const env = {DB: {prepare: sql => ({bind: since => ({all: async () => {
    asked++;
    assert.match(sql, /s\.facts IS NOT NULL AND s\.date>=\?/);
    assert.match(since, /^\d{4}-\d{2}-\d{2}$/);
    return {results: [row(['Jerome Powell'], ['Ohio']), row(['Jerome Powell'], ['Ohio'])]};
  }})})}};
  const t = 1765400000;
  assert.deepEqual(await facets(env, t), {who: ['Jerome Powell'], where: ['Ohio']});
  await facets(env, t + 599);
  assert.equal(asked, 1);
  await facets(env, t + 600);
  assert.equal(asked, 2);
  forgetFacets();
});
