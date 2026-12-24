// One spelling per name (names.js): a person or office written two ways counts as one in "In the news this week", in the
// who filter and on the Map tab. Stories' own key facts stay as they were written.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {oneName, spellings} from '../names.js';

test('one name: every spelling of a known office or person gives the name LarkPoint shows', () => {
  for (const [written, shown] of [
    ['Justice Department', 'Justice Department'], ['U.S. Justice Department', 'Justice Department'], ['U.S. Department of Justice', 'Justice Department'],
    ['Senate', 'U.S. Senate'], ['House of Representatives', 'U.S. House'], ['U.S. House of Representatives', 'U.S. House'], ['U.S. Supreme Court', 'Supreme Court'],
    ['Centers for Disease Control and Prevention', 'CDC'], ['U.S. Food and Drug Administration', 'FDA'], ['Consumer Product Safety Commission', 'CPSC'],
    ['Immigration and Customs Enforcement', 'ICE'], ['President Donald Trump', 'Donald Trump'], ['Gov. Gavin Newsom', 'Gavin Newsom'],
    ['Volodymyr Zelenskyy', 'Volodymyr Zelensky'], ['9th U.S. Circuit Court of Appeals', 'Ninth Circuit']
  ]) assert.equal(oneName(written), shown, written);
});

test('one name: letter case, dots and spaces never split a name', () => {
  assert.equal(oneName('US Department of  Justice'), 'Justice Department');
  assert.equal(oneName('u.s. senate'), 'U.S. Senate');
  assert.equal(oneName('F.B.I.'), 'FBI');
});

test('one name: other courts, senates, houses and departments stay themselves', () => {
  for (const own of ['Ohio Supreme Court', 'California Supreme Court', 'Philippine Senate', 'Senate Banking Committee', 'White House', 'House of Lords',
    'California Department of Justice', 'Trump administration', 'Eric Trump', 'Nvidia', 'nvidia', '']) assert.equal(oneName(own), own);
});

test('spellings: all of a known name\'s spellings, whichever one is asked about; none for a name with only one', () => {
  const all = spellings('Justice Department');
  assert.ok(all.includes('Justice Department') && all.includes('U.S. Department of Justice'));
  assert.deepEqual(spellings('U.S. Department of Justice'), all);
  assert.deepEqual(spellings('Nvidia'), []);
});
