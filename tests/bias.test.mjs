import test from 'node:test';
import assert from 'node:assert/strict';
import {biasFlags, biasLine} from '../public/bias.js';

const words = flags => flags.map(f => `${f.kind}:${f.text}`);

test('neutral news wording has no flags', () => {
  const text = 'The city council voted 7-2 on Tuesday to approve a $4 million budget for road repairs. ' +
    'Two members said the plan does not include enough money for sidewalks. The mayor is expected to sign it next week. ' +
    'Officials from the FDA and the state health department did not say when the recall would end.';
  assert.deepEqual(biasFlags(text), []);
});

test('loaded words, hype, opinion and insults are flagged with plainer wording to try', () => {
  const flags = biasFlags('Senator slams the shocking budget. Obviously the idiots in charge failed.');
  assert.deepEqual(words(flags), ['loaded:slams', 'hype:shocking', 'opinion:Obviously', 'insult:idiots']);
  assert.equal(flags[0].suggest, 'criticize, if it means criticism');
});

test('put-downs from either side of politics are flagged the same way', () => {
  assert.deepEqual(words(biasFlags('The libtards and the MAGAts argued.')), ['label:libtards', 'label:MAGAts']);
  assert.deepEqual(words(biasFlags('Far-right and far left groups met.')), ['label:Far-right', 'label:far left']);
  assert.deepEqual(words(biasFlags('Critics called it pro-abortion. Others said anti-choice.')), ['label:pro-abortion', 'label:anti-choice']);
});

test('words inside quotation marks are skipped (quoting with credit is fine)', () => {
  assert.deepEqual(biasFlags('The governor called the report "a hoax" on Tuesday.'), []);
  assert.deepEqual(biasFlags('He said the plan was “a disgrace” and left.'), []);
  // An unmatched quote mark doesn't hide the rest of the text.
  assert.deepEqual(words(biasFlags('He said "it was a hoax and left.')), ['loaded:hoax']);
});

test('only whole words count', () => {
  assert.deepEqual(biasFlags('Islamic scholars met in the classroom about fascism and evilness studies.'), []);
  assert.deepEqual(biasFlags('She woke up early. The clownfish exhibit opened.'), []);
  assert.deepEqual(words(biasFlags('The woke mob arrived.')), ['label:woke mob']);
  // Accented letters, digits and _ are part of a word too; brackets and dashes aren't.
  for (const inside of ['hoaxé', 'éhoax', '9hoax', 'hoax_a']) assert.deepEqual(biasFlags(`They saw a ${inside} there.`), [], inside);
  for (const alone of ['(hoax)', 'hoax—', 'HOAX']) assert.equal(biasFlags(`They saw a ${alone} there.`).length, 1, alone);
});

test('shouting and exclamation marks', () => {
  assert.deepEqual(words(biasFlags('THIS IS NOT OKAY')), ['shouting:THIS IS NOT OKAY']);
  assert.deepEqual(biasFlags('The FDA and the NIH said the CDC will report later.'), []);
  assert.deepEqual(words(biasFlags('Prices fell again!')), ['exclaim:!']);
});

test('each word is listed once, at most 12 flags, and other inputs are ignored', () => {
  assert.deepEqual(words(biasFlags('He slams it. She slams it. SLAMS.')), ['loaded:slams']);
  const many = 'slams blasts meltdown regime bombshell stunning shocking insane obviously clearly sadly idiot moron liar thugs';
  assert.equal(biasFlags(many).length, 12);
  assert.deepEqual(biasFlags(null, 42, undefined), []);
  assert.deepEqual(words(biasFlags('A calm title', 'A summary that rants on')), ['loaded:rants']);
});

test('biasLine reads as one line for people', () => {
  assert.equal(biasLine(biasFlags('The regime blasted critics.')),
    '“regime” (loaded word: try government, for an elected one) · “blasted” (loaded word: try criticize, if it means criticism)');
  assert.equal(biasLine([]), '');
});
