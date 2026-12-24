// The Map tab's plain helpers: no page, no network, so the Worker (maps.js), the build tool (tools/mapdata.mjs), the
// browser and the tests all use the same ones. The map is Web Mercator, measured in "map units": the world is WORLD
// units wide (and as tall, from MAX_LAT south to MAX_LAT north).

export const WORLD = 1048576;
export const MAX_LAT = 85.0511;
const RAD = Math.PI / 180;

// A latitude and longitude as [x, y] map units (y grows southward, like the screen's).
export function project(lat, lon) {
  const phi = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * RAD;
  return [(lon + 180) / 360 * WORLD, (1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2 * WORLD];
}
export function unproject(x, y) {
  return [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / WORLD))) / RAD, x / WORLD * 360 - 180];
}

// A place as it's compared, from a story's key facts or the place lists: no accents, lower case, "&" as "and", no dots
// or apostrophes ("D.C." is "dc"), other punctuation as spaces, commas kept (they separate "Doral, Florida").
export function placeText(text) {
  return String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[.'’‘`´]/g, '').replace(/[^\p{L}\p{N},]+/gu, ' ')
    .replace(/\s*,\s*/g, ', ').replace(/\s+/g, ' ').trim();
}
// The place list file a name is in: its first two letters ("sa" for San José), "x_" for one letter, "__" otherwise.
export function shardOf(text) {
  const start = placeText(text).replace(/[ ,]/g, '').slice(0, 2);
  return /^[a-z]{1,2}$/.test(start) ? start.padEnd(2, '_') : '__';
}

// Words in a story's "where" that aren't a place on the map (on placeText output): online, everywhere, continents and
// other regions too wide to draw, "Best Buy stores", "Interior Department".
export const NOT_A_PLACE = new RegExp('^(?:(?:the )?(?:internet|web)|online|on line|worldwide|world wide|global(?:ly| .*)?|' +
  'everywhere|international(?:ly)?|(?:various|multiple|several|many) .*|outside the (?:us|united states)|' +
  '(?:europe|european union|eu|asia|africa|middle east|latin america|south america|north america|central america|' +
  'caribbean|oceania|scandinavia|(?:the )?balkans|southeast asia|east asia|(?:the )?americas|persian gulf|the gulf|' +
  'gulf states|(?:the )?(?:pacific|atlantic|indian|arctic|southern)(?: ocean)?)|' +
  '[^,]*\\b(?:stores?|locations|outlets|branches|coffeehouses|restaurants|offices|campuses)\\b[^,]*|' +
  '(?:the )?[a-z ]*\\bdepartment|(?:the )?(?:us )?department of [a-z ]+)$');
// The whole United States: listed as Nationwide, not drawn.
export const NATION_NAME = /^(?:(?:the )?united states(?: of america)?|(?:the )?us|usa|u s|u s a|america|nationwide(?: us| usa| united states| in the us)?|all 50 states|across the (?:us|united states|country))$/;

// ---- Dates ---------------------------------------------------------------------------------------------------------
// Stories are public for 30 days (readers.js), so the map looks back at most that far. Days are 'YYYY-MM-DD'.
export const MAP_DAYS = 30;
const dayNumber = day => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return NaN;
  const [y, m, d] = day.split('-').map(Number), ms = Date.UTC(y, m - 1, d);
  return new Date(ms).toISOString().slice(0, 10) === day ? ms / 864e5 : NaN;
};
const dayText = n => new Date(n * 864e5).toISOString().slice(0, 10);
// The days a view covers: today, the past week (the default), or picked dates kept inside the last 30 days.
export function mapRange({when, from, to} = {}, today) {
  const end = dayNumber(today);
  if (when === 'today') return {when, from: today, to: today};
  let a = dayNumber(from), b = dayNumber(to);
  if (when !== 'range' || !Number.isFinite(a) || !Number.isFinite(b)) return {when: 'week', from: dayText(end - 6), to: today};
  const first = end - (MAP_DAYS - 1), clamp = n => Math.max(first, Math.min(end, n));
  [a, b] = [clamp(Math.min(a, b)), clamp(Math.max(a, b))];
  return {when: 'range', from: dayText(a), to: dayText(b)};
}

// How exactly a place is drawn, as readers see it (English; the app translates them).
export const LEVEL_LABELS = {site: 'Exact place', city: 'City', county: 'County', state: 'State only', country: 'Country only',
  nation: 'Nationwide', space: 'Off Earth'};

// ---- The view --------------------------------------------------------------------------------------------------------
// A view is a middle (lat, lon) and a zoom: at zoom 0 the world is 256 screen pixels wide, and each step doubles it.
export const ZOOM_MAX = 13;
export const LAYERS = ['quakes', 'alerts', 'power'];
export const scaleAt = zoom => 256 * 2 ** zoom / WORLD;              // screen pixels per map unit
export const minZoom = width => Math.max(0, Math.log2(width / 256));  // the zoom that fits the world's width
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

// The part of the world a screen width × height shows, in map units.
export function viewBox({lat, lon, zoom}, width, height) {
  const scale = scaleAt(zoom), [cx, cy] = project(lat, lon), w = width / scale, h = height / scale;
  return {x: cx - w / 2, y: cy - h / 2, w, h};
}
export const inBox = (x, y, box) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
// The view that shows all these [lat, lon] points with pad pixels around them, no closer than maxZoom.
export function fitView(points, width, height, {pad = 40, maxZoom = 11} = {}) {
  const xy = points.map(([lat, lon]) => project(lat, lon)), xs = xy.map(p => p[0]), ys = xy.map(p => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let zoom = maxZoom;
  if (x1 > x0) zoom = Math.min(zoom, Math.log2(Math.max(1, width - 2 * pad) / ((x1 - x0) * scaleAt(0))));
  if (y1 > y0) zoom = Math.min(zoom, Math.log2(Math.max(1, height - 2 * pad) / ((y1 - y0) * scaleAt(0))));
  const [lat, lon] = unproject((x0 + x1) / 2, (y0 + y1) / 2);
  return {lat, lon, zoom: clamp(Math.floor(zoom * 10) / 10, 0, ZOOM_MAX)};
}

// The view kept in the address: ?at=<lat>,<lon>,<zoom>&when=today|week|range[&from=&to=][&layers=quakes,alerts][&story=<id>].
// Anything missing or odd falls back: the world (from 30°N), the past week, no layers. Dates are checked by mapRange.
export function readView(search, width) {
  const q = new URLSearchParams(search || ''), parts = String(q.get('at') ?? '').split(','), nums = parts.map(Number);
  const given = parts.length === 3 && parts.every(p => p.trim() !== '') && nums.every(Number.isFinite), low = minZoom(width);
  const [lat, lon, zoom] = given ? [clamp(nums[0], -MAX_LAT, MAX_LAT), clamp(nums[1], -180, 180), clamp(nums[2], low, ZOOM_MAX)] : [30, 0, low];
  const day = name => (/^\d{4}-\d{2}-\d{2}$/.test(q.get(name) || '') ? q.get(name) : '');
  return {lat, lon, zoom, when: ['today', 'week', 'range'].includes(q.get('when')) ? q.get('when') : 'week', from: day('from'), to: day('to'),
    layers: [...new Set(String(q.get('layers') || '').split(','))].filter(name => LAYERS.includes(name)),
    mode: MODES.includes(q.get('mode')) ? q.get('mode') : 'map', topic: TOPICS.some(t => t.id === q.get('topic')) ? q.get('topic') : '',
    eagle: q.get('eagle') === '1',
    story: /^[1-9]\d{0,11}$/.test(q.get('story') || '') ? Number(q.get('story')) : null,
    // Wise Old Owl: the History moment picked (an id like usa-1776-declaration).
    moment: /^[a-z]{2,10}-\d{4}-[a-z0-9-]{2,40}$/.test(q.get('moment') || '') ? q.get('moment') : ''};
}
export function viewSearch({lat, lon, zoom, when, from, to, layers = [], mode = 'map', topic = '', eagle = false, story = null, moment = ''}) {
  return `?at=${lat.toFixed(4)},${lon.toFixed(4)},${zoom.toFixed(1)}&when=${when}` + (when === 'range' ? `&from=${from}&to=${to}` : '') +
    (layers.length ? `&layers=${layers.join(',')}` : '') + (mode !== 'map' ? `&mode=${mode}` : '') + (topic ? `&topic=${topic}` : '') +
    (eagle ? '&eagle=1' : '') + (story ? `&story=${story}` : '') + (moment ? `&moment=${moment}` : '');
}

// Marks ({x, y, key} in map units) that would sit within cell screen pixels of each other share one group, placed at
// their middle: {x, y, keys}.
export function groupMarks(marks, scale, cell = 44) {
  const reach = cell / scale, groups = [];
  for (const m of marks) {
    const g = groups.find(g => Math.abs(g.x - m.x) <= reach && Math.abs(g.y - m.y) <= reach);
    if (!g) { groups.push({x: m.x, y: m.y, keys: [m.key], sx: m.x, sy: m.y}); continue; }
    g.keys.push(m.key);
    g.sx += m.x; g.sy += m.y;
    g.x = g.sx / g.keys.length; g.y = g.sy / g.keys.length;
  }
  return groups.map(({x, y, keys}) => ({x, y, keys}));
}

// A story can go on the map when one of its key facts' places is a real place (not "Online", not just "United States").
export const isMappable = where => (where || []).some(w => { const k = placeText(w); return Boolean(k) && !NOT_A_PLACE.test(k) && !NATION_NAME.test(k); });

// ---- The web behind the map: meridians and parallels ------
// The degrees between lines at a zoom: a coarse web far out, a fine one close in.
export const webStep = zoom => (zoom < 2 ? 30 : zoom < 4 ? 15 : zoom < 6.5 ? 5 : zoom < 9.5 ? 1 : 0.25);
// The lines every step degrees as one SVG path in map units, only those inside box (map units) when one is given.
export function webLines(step, box = null) {
  const top = Math.round(project(MAX_LAT, 0)[1]), bottom = Math.round(project(-MAX_LAT, 0)[1]);
  const near = (v, from, size) => !box || (v >= from - size * 0.1 && v <= from + size * 1.1);
  let d = '';
  for (let i = 0; i <= Math.round(360 / step); i++) {
    const x = Math.round(project(0, -180 + i * step)[0]);
    if (near(x, box?.x, box?.w)) d += `M${x} ${top}V${bottom}`;
  }
  for (let i = 1; i < Math.round(180 / step); i++) {
    const lat = -90 + i * step;
    if (Math.abs(lat) > MAX_LAT) continue;
    const y = Math.round(project(lat, 0)[1]);
    if (near(y, box?.y, box?.h)) d += `M0 ${y}H${WORLD}`;
  }
  return d;
}

// ---- The space-web map ----------------------------------------------------
// The bird modes: the map, Early Bird (a timeline), Birds of a Feather (shared names), Feathering the Nest (money) and
// Wise Old Owl (History's moments, history.js).
export const MODES = ['map', 'early', 'feather', 'nest', 'owl'];
// Every tag in one topic, which gives its pin a color and an icon. Tags themselves stay as written.
export const TOPICS = [
  {id: 'world', label: 'World', tags: ['World'], icon: 'globe'},
  {id: 'economy', label: 'Economy', tags: ['Economy', 'Money', 'CA Jobs & Money', 'Deals'], icon: 'chart'},
  {id: 'security', label: 'Security', tags: ['Scams & Security', 'Recalls & Safety'], icon: 'shield'},
  {id: 'transit', label: 'Transit', tags: ['CA Traffic & Transit', 'Travel'], icon: 'train'},
  {id: 'government', label: 'Government', tags: ['Presidency', 'Congress', 'CA Governor & Agencies', 'CA Legislature', 'CA Elections & Ballot'], icon: 'capitol'},
  {id: 'law', label: 'Courts & law', tags: ['Law', 'CA Courts & Law'], icon: 'gavel'},
  {id: 'disasters', label: 'Disasters', tags: ['Weather & Disasters', 'CA Fire & Disasters'], icon: 'flame'},
  {id: 'health', label: 'Health & science', tags: ['Health', 'CA Health', 'Science & Space', 'Tech', 'Education'], icon: 'spark'},
  {id: 'culture', label: 'Culture & sports', tags: ['Entertainment', 'Sports', 'Releases'], icon: 'star'},
];
export const CHIP_TOPICS = ['world', 'economy', 'security', 'transit'];   // the chips above the map
export const OTHER_TOPIC = 'other';                                         // a tag no topic has (one added later)
export const topicOf = tag => TOPICS.find(t => t.tags.includes(tag))?.id || OTHER_TOPIC;
// The most common topic among these tags (a tie goes to the topic listed first).
export function mainTopic(tags) {
  const count = new Map();
  for (const tag of tags) { const id = topicOf(tag); count.set(id, (count.get(id) || 0) + 1); }
  let best = OTHER_TOPIC, most = 0;
  for (const t of [...TOPICS, {id: OTHER_TOPIC}]) if ((count.get(t.id) || 0) > most) { best = t.id; most = count.get(t.id); }
  return best;
}
// The region menu: each region's box [south, west, north, east], which the map fits whatever its width.
export const REGIONS = [
  {id: 'california', label: 'California', bounds: [32.5, -124.5, 42, -114.1]},
  {id: 'us', label: 'United States', bounds: [24.4, -125, 49.4, -66.9]},
  {id: 'americas', label: 'The Americas', bounds: [-56, -170, 72, -30]},
  {id: 'europe', label: 'Europe', bounds: [35, -11, 71, 45]},
  {id: 'middle-east', label: 'Middle East', bounds: [12, 25, 42, 63]},
  {id: 'africa', label: 'Africa', bounds: [-35, -18, 37.5, 52]},
  {id: 'asia-pacific', label: 'Asia & Pacific', bounds: [-47, 60, 55, 180]},
];
// The scale bar: the longest 1, 2 or 5 × 10ⁿ distance that fits in maxPx at this zoom and latitude, and its length.
const KM_PER_MI = 1.609344;
export function scaleBar(zoom, lat, maxPx = 110) {
  const kmPerPx = 40075.016686 * Math.cos(lat * Math.PI / 180) / (256 * 2 ** zoom);
  const nice = most => {
    const ten = 10 ** Math.floor(Math.log10(most));
    const step = [5, 2, 1].find(m => m * ten <= most) * ten;
    return Number(step.toPrecision(1));
  };
  const bar = perPx => { const n = nice(maxPx * perPx); return {n, px: Math.round(n / perPx)}; };
  return {km: bar(kmPerPx), mi: bar(kmPerPx / KM_PER_MI)};
}
// The city web's tier at a zoom: the biggest cities far out, more as the map zooms in (public/mapdata/web.json).
export const webTier = zoom => (zoom < 2 ? 0 : zoom < 3.5 ? 1 : zoom < 5 ? 2 : 3);
// An arc between two points (map units): a quadratic curve whose bend point sits bend × its length to the left of the
// middle, as seen going from a to b (so an arc going east bows north, and the way back bows the other side).
export function arcPath([x1, y1], [x2, y2], bend = 0.18) {
  const cx = Math.round((x1 + x2) / 2 + (y2 - y1) * bend), cy = Math.round((y1 + y2) / 2 - (x2 - x1) * bend);
  return `M${Math.round(x1)} ${Math.round(y1)}Q${cx} ${cy} ${Math.round(x2)} ${Math.round(y2)}`;
}

