// The weekly map post on Bluesky (mapposts.js): where the past week's stories happened, linking the map at exactly that
// week. The runs are in kofiposts.test.mjs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MAP_POST_FROM, MAP_POST_UNTIL, mapPostWeek, mapPostDay, mapPostRef, mapPostUrl, mapPostText, busiestPlaces, mapPostSettings, MAP_CARD} from '../mapposts.js';
import {pacificTime} from '../kofiposts.js';
import {graphemes, BSKY_LIMIT} from '../bluesky.js';
import {MAP_TITLE, MAP_DECK} from '../public/pages.js';

test('map post: Sundays from 2 PM to 8 PM Pacific, about the seven days before (Sunday through Saturday)', () => {
  assert.deepEqual([MAP_POST_FROM, MAP_POST_UNTIL], [14 * 60, 20 * 60]);
  assert.deepEqual(mapPostWeek('2026-12-27'), {from: '2026-12-20', to: '2026-12-26'});
  assert.deepEqual(mapPostWeek('2027-01-03'), {from: '2026-12-27', to: '2027-01-02'}, 'across the new year');
  assert.equal(mapPostDay(pacificTime('2026-12-27', 14 * 60 + 5)), '2026-12-27');
  assert.equal(mapPostDay(pacificTime('2026-12-27', 13 * 60 + 59)), null, 'not before 2 PM');
  assert.equal(mapPostDay(pacificTime('2026-12-27', 20 * 60 + 1)), null, 'not after 8 PM');
  assert.equal(mapPostDay(pacificTime('2026-12-26', 15 * 60)), null, 'only on Sundays');
  assert.equal(mapPostDay(pacificTime('2027-03-14', 15 * 60)), '2027-03-14', 'Pacific time on the day daylight time starts');
  assert.equal(mapPostRef('2026-12-27'), 'map:2026-12-27');
  assert.equal(mapPostUrl('https://larkpointnews.com', {from: '2026-12-20', to: '2026-12-26'}),
    'https://larkpointnews.com/map?when=range&from=2026-12-20&to=2026-12-26');
  assert.deepEqual(MAP_CARD, {title: MAP_TITLE, description: MAP_DECK}, 'the map page\'s own title and line on the card');
});

test('map post: off unless the owner turned it on', () => {
  assert.deepEqual(mapPostSettings(null), {on: false});
  assert.deepEqual(mapPostSettings({on: 'yes'}), {on: false});
  assert.deepEqual(mapPostSettings({on: true}), {on: true});
});

const WEEK = {counts: {stories: 120, placed: 80, noPlace: 30},
  places: [
    {name: 'Washington, D.C.', level: 'city'}, {name: 'California', level: 'state'}, {name: 'Nationwide (US)', level: 'nation'},
    {name: 'Moon', level: 'space'}, {name: 'Tokyo, Japan', level: 'city'}, {name: 'Ohio', level: 'state'},
  ],
  entries: [
    {places: [0]}, {places: [0, 1]}, {places: [0]}, {places: [1]}, {places: [2]}, {places: [2]}, {places: [2]}, {places: [3]},
    {places: [4]}, {places: [5]}, {places: [0, 0]},
  ]};

test('busiestPlaces: places on the map with the most stories, each story once; not Nationwide, Online or space', () => {
  assert.deepEqual(busiestPlaces(WEEK), [{name: 'Washington, D.C.', stories: 4}, {name: 'California', stories: 2}, {name: 'Ohio', stories: 1}]);
  assert.deepEqual(busiestPlaces({places: [], entries: []}), []);
});

test('mapPostText: the week in one post, the busiest places and the map at that week, always within Bluesky\'s limit', () => {
  const url = mapPostUrl('https://larkpointnews.com', {from: '2026-12-20', to: '2026-12-26'});
  const text = mapPostText({...WEEK.counts, top: busiestPlaces(WEEK)}, url);
  assert.equal(text, 'Where the news landed this past week, from a bird\'s-eye view 🐦🗺️\n\n80 of 120 LarkPoint stories had a place on the map. ' +
    'The busiest: Washington, D.C. (4), California (2) and Ohio (1).\n\nSee them all: larkpointnews.com/map?when=range&from=2026-12-20&to=2026-12-26');
  assert.ok(graphemes(text) <= BSKY_LIMIT);
  // Names too long for one post: fewer of them, never cut off.
  const long = [1, 2, 3].map(i => ({name: `A very long place name number ${i}, ${'Somewhere '.repeat(3).trim()}`, stories: 9 - i}));
  const shorter = mapPostText({stories: 120, placed: 80, top: long}, url);
  assert.ok(graphemes(shorter) <= BSKY_LIMIT, graphemes(shorter));
  assert.match(shorter, /The busiest: A very long place name number 1, Somewhere Somewhere Somewhere \(8\)\./);
  assert.doesNotMatch(shorter, /number 2/);
  // Not even one fits: the numbers and the link alone.
  const none = mapPostText({stories: 120, placed: 80, top: [{name: 'Somewhere '.repeat(30).trim(), stories: 3}]}, url);
  assert.match(none, /80 of 120 LarkPoint stories had a place on the map\.\n\nSee them all: /);
  assert.ok(graphemes(none) <= BSKY_LIMIT);
  assert.match(mapPostText({stories: 1, placed: 1, top: [{name: 'Ohio', stories: 1}]}, url), /1 of 1 LarkPoint story had a place on the map\. The busiest: Ohio \(1\)\./);
  assert.equal(mapPostText({stories: 9, placed: 0, top: []}, url), null, 'nothing on the map: no post that week');
});
