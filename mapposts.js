// The weekly map post on Bluesky, "where the news landed". Off until the owner turns it on in Review → Post to Bluesky.
// On Sundays from 2 PM Pacific (until 8 PM, in case posting was paused), one English post says where the past week's
// stories happened: how many had a place on the map, and the busiest places. It links the map at exactly that week
// (/map?when=range&from=…&to=…), so the link still shows what the post describes weeks later. blueskyauto.js sends it
// through the same gap as story posts, once a week (bluesky_posts, kind 'about', ref 'map:<the Sunday>'). No places
// that week: no post.
import {graphemes, BSKY_LIMIT, shownUrl} from './bluesky.js';
import {pacific, pacificTime} from './kofiposts.js';
import {MAP_TITLE, MAP_DECK} from './public/pages.js';

export const MAP_POST_KEY = 'bluesky:mappost';                     // app_state: {on}, chosen in Review
export const MAP_POST_FROM = 14 * 60, MAP_POST_UNTIL = 20 * 60;   // minutes after midnight, Pacific time, on Sundays
export const MAP_POST_TOP = 3;                                     // the busiest places it names, at most
export const MAP_CARD = {title: MAP_TITLE, description: MAP_DECK}; // the link card: the map page's own title and line
const ON_MAP = ['site', 'city', 'county', 'state', 'country'];      // drawn on the map (maps.js DRAWN)

const noon = day => Date.parse(day + 'T12:00:00Z');
const shift = (day, days) => new Date(noon(day) + days * 86400000).toISOString().slice(0, 10);
export const mapPostSettings = value => ({on: value?.on === true});
export const isSunday = day => new Date(noon(day)).getUTCDay() === 0;
// The week a Sunday's post is about: the seven days before it, Sunday through Saturday.
export const mapPostWeek = sunday => ({from: shift(sunday, -7), to: shift(sunday, -1)});
export const mapPostRef = sunday => `map:${sunday}`;
export const mapPostUrl = (base, {from, to}) => `${base}/map?when=range&from=${from}&to=${to}`;
// The Sunday (Pacific time) whose post may go out at t, or null outside 2 PM to 8 PM on a Sunday.
export function mapPostDay(t) {
  const {day, minute} = pacific(t);
  return isSunday(day) && minute >= MAP_POST_FROM && minute <= MAP_POST_UNTIL ? day : null;
}
// When the next post may go out, for Review: 2 PM Pacific on the next Sunday (today, if it's Sunday before then).
export function mapPostNext(t) {
  const {day, minute} = pacific(t);
  for (let d = 0; d < 8; d++) {
    const next = shift(day, d);
    if (isSunday(next) && (d > 0 || minute < MAP_POST_FROM)) return pacificTime(next, MAP_POST_FROM);
  }
  return null;
}
// The places on the map with the most stories that week (maps.js mapData's places and entries), each story once.
// Nationwide, Online and space aren't places on the map, so they never count.
export function busiestPlaces(data, n = MAP_POST_TOP) {
  const count = new Map();
  for (const entry of data.entries) for (const i of new Set(entry.places)) {
    const place = data.places[i];
    if (place && ON_MAP.includes(place.level)) count.set(place.name, (count.get(place.name) || 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n).map(([name, stories]) => ({name, stories}));
}
const listed = names => names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
// The post: a line, the week in numbers with the busiest places (fewer of them when they're too long for one post,
// never cut off, and none if not even one fits), and the map at that week. Null when nothing that week had a place on
// the map.
export function mapPostText({stories, placed, top}, url) {
  if (!placed || !top?.length) return null;
  let text = '';
  for (let k = top.length; k >= 0; k--) {
    const busiest = k ? ` The busiest: ${listed(top.slice(0, k).map(p => `${p.name} (${p.stories})`))}.` : '';
    text = `Where the news landed this past week, from a bird's-eye view 🐦🗺️\n\n${placed} of ${stories} LarkPoint ${stories === 1 ? 'story' : 'stories'} ` +
      `had a place on the map.${busiest}\n\nSee them all: ${shownUrl(url)}`;
    if (graphemes(text) <= BSKY_LIMIT) return text;
  }
  return text;
}
