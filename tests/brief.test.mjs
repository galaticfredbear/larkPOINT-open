import test from 'node:test';
import assert from 'node:assert/strict';
import {lead, briefOrder, bellText, sentencesUpTo, LEAD_MAX} from '../brief.js';

test('lead: the first sentence of a summary', () => {
  assert.equal(lead('The city council voted 7-2 on Tuesday to approve the budget for road repairs. The mayor will sign it next week.'),
    'The city council voted 7-2 on Tuesday to approve the budget for road repairs.');
  assert.equal(lead('  Extra   spaces\nare tidied up in this summary, which has just the one sentence  '), 'Extra spaces are tidied up in this summary, which has just the one sentence');
  assert.equal(lead(null), '');
  assert.equal(lead(''), '');
});

test('lead: a very short first sentence takes the next one with it', () => {
  assert.equal(lead('It passed. The Senate approved the bill 52-48 on Thursday after a long debate. Next it goes to the House.'),
    'It passed. The Senate approved the bill 52-48 on Thursday after a long debate.');
});

test('lead: titles, initials, dates and numbers don\'t end a sentence', () => {
  assert.equal(lead('Gov. Newsom signed the U.S. Senate-backed plan on Dec. 3 after a $4.5 million review by Dr. Lee. Critics said it was rushed.'),
    'Gov. Newsom signed the U.S. Senate-backed plan on Dec. 3 after a $4.5 million review by Dr. Lee.');
  assert.equal(lead('A portrait of John F. Kennedy went on display at the museum on Monday morning, officials said. It will stay for a year.'),
    'A portrait of John F. Kennedy went on display at the museum on Monday morning, officials said.');
  assert.equal(lead('Officials told reporters on Monday that the bridge would "reopen soon." Repairs could take weeks.'),
    'Officials told reporters on Monday that the bridge would "reopen soon."');
});

test('lead: long text is cut at a word with an ellipsis', () => {
  const long = 'word '.repeat(120).trim();
  const out = lead(long);
  assert.ok(out.length <= LEAD_MAX, String(out.length));
  assert.match(out, /word…$/);
});

test('sentencesUpTo: whole sentences that fit, for page descriptions', () => {
  const text = 'Rep. Rick Crawford said the hearing is set for Dec. 10. Nvidia\'s shares fell 7.81% on Friday. The company didn\'t comment.';
  assert.equal(sentencesUpTo(text, 300), text);
  assert.equal(sentencesUpTo(text, 100), 'Rep. Rick Crawford said the hearing is set for Dec. 10. Nvidia\'s shares fell 7.81% on Friday.');
  assert.equal(sentencesUpTo(text, 60), 'Rep. Rick Crawford said the hearing is set for Dec. 10.');
  const long = 'One very long sentence ' + 'with many words '.repeat(30) + 'ends here.';
  const out = sentencesUpTo(long, 120);
  assert.ok(out.length <= 120, String(out.length));
  assert.match(out, /words…$/);
  assert.equal(sentencesUpTo('  Short   text.  ', 50), 'Short text.');
  assert.equal(sentencesUpTo(null, 50), '');
});

test('briefOrder: More tags first, Less tags last, then the site\'s tag order', () => {
  const positions = new Map([['Presidency', 10], ['Tech', 20], ['Sports', 30], ['Weather', 40]]);
  assert.deepEqual(briefOrder(['Weather', 'Tech', 'Sports', 'Presidency'], new Map(), positions), ['Presidency', 'Tech', 'Sports', 'Weather']);
  assert.deepEqual(briefOrder(['Weather', 'Tech', 'Sports', 'Presidency'], new Map([['Sports', 1], ['Presidency', -1]]), positions),
    ['Sports', 'Tech', 'Weather', 'Presidency']);
  assert.deepEqual(briefOrder(new Set(['Zed', 'Tech']), new Map(), positions), ['Tech', 'Zed']);
});

test('bellText: what the morning notification says', () => {
  assert.equal(bellText(1, ['Tech']), '1 new story in the last day, from Tech.');
  assert.equal(bellText(5, ['Tech', 'Sports']), '5 new stories in the last day, from Tech and Sports.');
  assert.equal(bellText(9, ['Tech', 'Sports', 'Weather']), '9 new stories in the last day, from Tech, Sports and Weather.');
  assert.equal(bellText(23, ['Presidency', 'Tech', 'Sports', 'Weather', 'Deals']), '23 new stories in the last day, from Presidency, Tech, Sports and 2 more tags.');
  assert.equal(bellText(12, ['A', 'B', 'C', 'D']), '12 new stories in the last day, from A, B, C and 1 more tag.');
  assert.equal(bellText(3, []), '3 new stories in the last day.');
});
