// Membership posts on Bluesky. Off until the owner turns them on in Review → Post to Bluesky, once the tiers are
// published on Ko-fi. Then one goes out every 3 days, through the five in order and round again. On its day it takes
// the later Ko-fi time, so followers never get an extra ask, and it's always at least 4 hours after a Ko-fi post
// (kofiposts.js KOFI_APART). With Ko-fi posts off, it gets a time of its own in the late afternoon. blueskyauto.js
// sends it through the same gap as every other post (bluesky_posts, kind 'about', ref 'member:<day>').
import {shownUrl} from './bluesky.js';
import {KOFI_LATE, KOFI_WINDOWS, planDay} from './kofiposts.js';

export const MEMBER_KEY = 'bluesky:members';   // app_state: {on}, chosen in Review
export const MEMBER_EVERY = 3;                 // days from one to the next, at least
// The owner's five, in order. Every perk they name is built. Each ends with the support page's address.
export const MEMBER_POSTS = [
  'LarkPoint memberships are here 🐦🚀\n\nEvery story stays free and the same for everyone. Memberships just help keep it that way, with fun extras like bird badges and no ads.',
  'Pick your craft ✈️\n\nLark-5 Starglider: no ads, a lark badge and space skins\nSwift-10 Comet Jet: The Hangar, with Flight Plans\nFalcon-15 Orbiter: the Flight Log\nEagle-20 Starship: topic votes\nMacaw-50 Aurora: the rainbow dancing macaw 🦜',
  'A promise about LarkPoint memberships:\n\nGiving never changes what a story says. No paywalls, no early access to news. Every story still needs two independent sources.\n\nSupporters just help keep free, fair news flying. 🐦',
  'Yes, there is a $50 tier.\n\nNo, it doesn\'t add anything to the $20 one except a rainbow macaw that dances by your name. 🦜🌈\n\nThat\'s it. It\'s glorious.',
  'Not into monthly? Any one-time gift on Ko-fi earns the Bronze Duck badge 🦆\n\nLink it in your free LarkPoint account, under Account > Ko-fi supporter.\n\nThanks for helping keep the news free for everyone.',
];
export const MEMBER_CARD = {title: 'LarkPoint memberships', description: 'Every story stays free for everyone. Supporters get small extras, like no ads and a bird by their name.'};
export const memberSettings = value => ({on: value?.on === true});
export const memberRef = day => `member:${day}`;
export const memberUrl = base => `${base}/#support`;
export const memberText = (post, base) => `${post}\n\n${shownUrl(memberUrl(base))}`;

const noon = day => Date.parse(day + 'T12:00:00Z') / 86400000;
// Whether a day is one's day: none has gone out yet, or the last (last: its day, or null) was at least 3 days before.
export const memberDay = (day, last) => !last || last === day || noon(day) - noon(last) >= MEMBER_EVERY;
// Its time on that day: the later of the day's Ko-fi times (plan), or its own when there are none.
export const memberTime = (day, plan) => plan.length ? plan[plan.length - 1] : planDay(day, {mode: 'once', windows: [KOFI_WINDOWS[1], KOFI_WINDOWS[1]]})[0];
// The next one's day, for Review: today while its time can still come, otherwise the first day that's 3 days on.
export function memberNext({day, minute}, last, time) {
  for (let d = 0; d <= MEMBER_EVERY; d++) {
    const next = new Date((noon(day) + d) * 86400000).toISOString().slice(0, 10);
    if (next !== last && memberDay(next, last) && (d > 0 || minute <= time.end + KOFI_LATE)) return next;
  }
  return null;
}
