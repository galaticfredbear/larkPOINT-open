// Every place's timeline (history.js), each a checked list of its own, oldest first. MOMENTS is all of them by date: what
// the map's Wise Old Owl, a story's Roots, the counts and Review > History go through.
import {USA} from './usa.js';
import {EUROPE} from './europe.js';
import {UK} from './uk.js';

export const TIMELINES = {usa: USA, europe: EUROPE, uk: UK};
export const MOMENTS = Object.values(TIMELINES).flat().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
