// Run with: npm test "Both desks:" lines in a run report's notes, matched to that run's stories for Review.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bothDeskLines, bothDeskStories} from '../bothdesks.js';

const stories = [
  {id: 1, category: 'CA Fire & Disasters', title: 'Wildfire forces evacuations in the hills above Malibu', also_area: null},
  {id: 2, category: 'Law', title: 'Justice Department sues California over its new election map', also_area: null},
  {id: 3, category: 'Tech', title: 'Apple updates its phones', also_area: null}
];

test('bothDeskLines: the text after each "Both desks:", one line each', () => {
  assert.deepEqual(bothDeskLines('Catch-up run: 0 in the morning.\nBoth desks: Wildfire forces evacuations in the hills above Malibu\nOther note.'),
    ['Wildfire forces evacuations in the hills above Malibu']);
  assert.deepEqual(bothDeskLines('Both desks: A. Both desks: B'), ['A.', 'B']);
  assert.deepEqual(bothDeskLines('both desks:   C  '), ['C']);
  assert.deepEqual(bothDeskLines('No flags here.'), []);
  assert.deepEqual(bothDeskLines(undefined), []);
  assert.deepEqual(bothDeskLines('Both desks:'), []);
});

test('bothDeskStories: matches titles named on a Both desks line, loosely', () => {
  const notes = 'Light catch-up: late start. Both desks: Wildfire forces evacuations in the hills above Malibu. Both desks: “Justice Department sues California over its new election map”';
  assert.deepEqual(bothDeskStories(notes, stories).map(s => s.id), [1, 2]);
  // Case, curly apostrophes and extra spaces don't matter.
  assert.deepEqual(bothDeskStories('Both desks: wildfire  forces evacuations in the HILLS above malibu', stories).map(s => s.id), [1]);
  assert.deepEqual(bothDeskStories('Both desks: It’s here', [{id: 9, title: "It's here"}]).map(s => s.id), [9]);
});

test('bothDeskStories: a title mentioned elsewhere in the notes, or no flag at all, matches nothing', () => {
  assert.deepEqual(bothDeskStories('Apple updates its phones was skipped. Both desks: Wildfire forces evacuations in the hills above Malibu', stories).map(s => s.id), [1]);
  assert.deepEqual(bothDeskStories('Apple updates its phones', stories), []);
  assert.deepEqual(bothDeskStories('Both desks: something else entirely', stories), []);
  assert.deepEqual(bothDeskStories('Both desks: Apple updates its phones', null), []);
});
