// Builds the Map tab's files in public/mapdata/ from public-domain sources, so the map needs no outside map service:
// Natural Earth (naturalearthdata.com) and the U.S. Census Bureau. Run it again only to refresh them. Downloads, into a
// folder of their own:
//
//   NE=https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson
//   CB=https://www2.census.gov/geo/tiger/GENZ2024/shp
//   GZ=https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer
//   for u in $NE/ne_50m_admin_0_countries.geojson $NE/ne_110m_admin_1_states_provinces.geojson \
//     $NE/ne_10m_populated_places_simple.geojson $CB/cb_2024_us_state_5m.zip $CB/cb_2024_us_county_5m.zip \
//     $CB/cb_2024_06_place_500k.zip $GZ/2024_Gaz_place_national.zip $GZ/2024_Gaz_counties_national.zip
//   do curl -sO "$u"; done; for z in *.zip; do unzip -oq "$z"; done
//
// Then: node tools/mapdata.mjs <that folder>
// Outlines are projected (public/mapview.js), simplified for the zoom they're shown at, and written as SVG paths in
// whole map units; place lists are split into files by their first two letters, for the Worker and the search box.
import {readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {WORLD, project, unproject, placeText, shardOf} from '../public/mapview.js';
import {EXTRA_NAMES, COUNTRY_ALIASES} from './mapnames.mjs';

// How far a simplified outline may stray from the source, in map units at the equator (about 38 m each). Mercator
// stretches the far north and south, so the same distance on the ground is more map units there (stretch below).
export const TOLERANCE = {world: 128, states: 64, counties: 8, cities: 4};
// Islands smaller than this many tolerances across are left out (the item's largest piece always stays).
export const ISLAND = {world: 2, states: 1, counties: 1, cities: 1};

// ---- Reading the sources -----------------------------------------------------------------------------------------
// ESRI shapefile polygons (types 5 and 15): one entry per record, a list of rings of [lon, lat], or null.
export function readShp(buf) {
  const shapes = [];
  for (let at = 100; at + 8 <= buf.length;) {
    const start = at + 8;
    at = start + buf.readInt32BE(at + 4) * 2;
    const type = buf.readInt32LE(start);
    if (type !== 5 && type !== 15) { shapes.push(null); continue; }
    const parts = buf.readInt32LE(start + 36), points = buf.readInt32LE(start + 40);
    const partAt = start + 44, pointAt = partAt + parts * 4, rings = [];
    for (let p = 0; p < parts; p++) {
      const from = buf.readInt32LE(partAt + p * 4), to = p + 1 < parts ? buf.readInt32LE(partAt + (p + 1) * 4) : points;
      const ring = [];
      for (let i = from; i < to; i++) ring.push([buf.readDoubleLE(pointAt + i * 16), buf.readDoubleLE(pointAt + i * 16 + 8)]);
      rings.push(ring);
    }
    shapes.push(rings);
  }
  return shapes;
}
// dBASE records (the shapefile's .dbf), as objects of trimmed text.
export function readDbf(buf) {
  const count = buf.readUInt32LE(4), headerLength = buf.readUInt16LE(8), recordLength = buf.readUInt16LE(10), fields = [];
  for (let at = 32; buf[at] !== 0x0d; at += 32) fields.push({name: buf.toString('latin1', at, at + 11).replace(/\0[\s\S]*$/, ''), length: buf[at + 16]});
  const rows = [];
  for (let r = 0; r < count; r++) {
    let at = headerLength + r * recordLength + 1;
    const row = {};
    for (const f of fields) { row[f.name] = buf.toString('utf8', at, at + f.length).trim(); at += f.length; }
    rows.push(row);
  }
  return rows;
}
const readTsv = text => {
  const [head, ...lines] = text.split(/\r?\n/).filter(Boolean);
  const keys = head.split('\t').map(k => k.trim());
  return lines.map(line => Object.fromEntries(line.split('\t').map((v, i) => [keys[i], v.trim()])));
};
// A GeoJSON Polygon or MultiPolygon as a list of rings of [lon, lat].
const geoRings = g => g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : [];

// ---- Outlines ----------------------------------------------------------------------------------------------------
function segmentDistance2([x, y], [x1, y1], [x2, y2]) {
  let dx = x2 - x1, dy = y2 - y1;
  if (dx || dy) {
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
    x1 += t * dx; y1 += t * dy;
  }
  dx = x - x1; dy = y - y1;
  return dx * dx + dy * dy;
}
// How much Mercator stretches the ground at map height y (1 at the equator, 2 at 60°).
export const stretch = ([, y]) => Math.cosh(Math.PI * (1 - 2 * y / WORLD));
// Douglas–Peucker: the fewest points that stay within the tolerance of the line (times scale(point), if given).
export function simplify(points, tolerance, scale = () => 1) {
  if (points.length < 4) return points.slice();
  const keep = new Uint8Array(points.length), stack = [[0, points.length - 1]];
  keep[0] = keep[points.length - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop();
    let far = -1, best = 0;
    for (let i = a + 1; i < b; i++) {
      const over = segmentDistance2(points[i], points[a], points[b]) / (tolerance * scale(points[i])) ** 2;
      if (over > 1 && over > best) { best = over; far = i; }
    }
    if (far >= 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return points.filter((p, i) => keep[i]);
}
const area = ring => { let a = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]; return a / 2; };
function centroid(ring) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    a += f; cx += (ring[j][0] + ring[i][0]) * f; cy += (ring[j][1] + ring[i][1]) * f;
  }
  return a ? [cx / (3 * a), cy / (3 * a)] : ring[0];
}
// One ring as "M x y l dx dy ... z" in whole units; '' when it has fewer than 3 points left.
function ringPath(ring) {
  const pts = [];
  for (const [x, y] of ring) {
    const p = [Math.round(x), Math.round(y)], last = pts[pts.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) pts.push(p);
  }
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  if (pts.length < 3) return '';
  let steps = '';
  for (let i = 1; i < pts.length; i++)
    for (const n of [pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]) steps += (steps && n >= 0 ? ' ' : '') + n;
  return `M${pts[0][0]} ${pts[0][1]}l${steps}z`;
}
// An item's outline from its rings of [lon, lat]: projected, simplified, small islands left out (never all of it).
export function outline(lonLatRings, tolerance, island = 1) {
  const rings = lonLatRings.map(r => r.map(([lon, lat]) => project(lat, lon))).filter(r => r.length >= 3);
  if (!rings.length) return {d: '', largest: null};
  const largest = rings.reduce((a, b) => Math.abs(area(b)) > Math.abs(area(a)) ? b : a);
  let d = '';
  for (const ring of rings) {
    if (ring !== largest && Math.abs(area(ring)) < (island * tolerance * stretch(centroid(ring))) ** 2) continue;
    d += ringPath(simplify(ring, tolerance, stretch));
  }
  // Too small to survive the simplification (a tiny country): its largest ring with less taken away, or a small diamond.
  if (!d) d = ringPath(simplify(largest, tolerance / 8, stretch));
  if (!d) {
    const [x, y] = centroid(largest), s = Math.max(2, tolerance / 2);
    d = ringPath([[x, y - s], [x + s, y], [x, y + s], [x - s, y]]);
  }
  return {d, largest};
}
const labelPoint = (lat, lon, largest) => {
  const [x, y] = Number.isFinite(lat) && Number.isFinite(lon) ? project(lat, lon) : centroid(largest);
  return {lx: Math.round(x), ly: Math.round(y)};
};
const item = (id, name, lonLatRings, [tolerance, island], lat, lon) => {
  const {d, largest} = outline(lonLatRings, tolerance, island);
  return {id, name, d, ...labelPoint(lat, lon, largest)};
};
const latLon = (x, y) => unproject(x, y).map(n => Math.round(n * 1e4) / 1e4);
const round4 = n => Math.round(Number(n) * 1e4) / 1e4;

// ---- Place names ---------------------------------------------------------------------------------------------------
// "Doral city" is "Doral"; "Nashville-Davidson metropolitan government (balance)" is "Nashville-Davidson", also
// known as "Nashville"; "San Buenaventura (Ventura) city" is both; "Urban Honolulu CDP" is also "Honolulu".
const PLACE_KIND = / (city and borough|consolidated government|metropolitan government|metro government|unified government|urban county|city|town|village|CDP|borough|municipality|comunidad|zona urbana|corporation|plantation)( \(balance\))?$/i;
export function placeNames(name) {
  const governed = / (consolidated|metropolitan|metro|unified) government/i.test(name) || /\(balance\)$/.test(name);
  const base = name.replace(PLACE_KIND, '').replace(/ \(balance\)$/, '').trim();
  const names = new Set([base.replace(/ \([^()]*\)$/, '')]);
  const also = base.match(/\(([^()]+)\)$/);
  if (also) names.add(also[1].trim());
  if (base.includes('/')) names.add(base.split('/')[0].trim());
  if (governed && base.includes('-')) names.add(base.split('-')[0].trim());
  if (/^Urban /.test(base)) names.add(base.slice(6));
  return [...names].filter(Boolean);
}

// ---- The city web: dots at real big cities joined to their nearest neighbors, as
// decoration. Tiers by population (the map shows more of them as it zooms in, mapview.js webTier); each city joins
// its 2 nearest cities of the same or a bigger tier, never farther than its tier's reach (degrees, longitude scaled by
// the latitude). {v, points: [[lon×100, lat×100, tier]], edges: [i, j, i, j, …]}.
export const WEB_TIERS = [5e6, 1e6, 3e5, 2e5];
export const WEB_REACH = [30, 12, 5, 2.5];
export function webCities(features) {
  const seen = new Set(), points = [];
  for (const {properties: p} of features) {
    const tier = WEB_TIERS.findIndex(min => (p.pop_max || 0) >= min), point = [Math.round(p.longitude * 100), Math.round(p.latitude * 100)];
    if (tier < 0 || seen.has(point.join())) continue;
    seen.add(point.join());
    points.push([...point, tier]);
  }
  points.sort((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1]);
  const far = (a, b) => Math.hypot((b[0] - a[0]) / 100 * Math.cos((a[1] + b[1]) / 200 * Math.PI / 180), (b[1] - a[1]) / 100);
  const edges = [], joined = new Set();
  points.forEach((a, i) => {
    const near = [];
    points.forEach((b, j) => { if (j !== i && b[2] <= a[2]) { const d = far(a, b); if (d <= WEB_REACH[a[2]]) near.push([d, j]); } });
    near.sort((x, y) => x[0] - y[0]);
    for (const [, j] of near.slice(0, 2)) {
      const key = Math.min(i, j) + ',' + Math.max(i, j);
      if (!joined.has(key)) { joined.add(key); edges.push(i, j); }
    }
  });
  return {v: 1, points, edges};
}

export function build(src) {
  const json = name => JSON.parse(readFileSync(join(src, name), 'utf8'));
  const shapefile = name => {
    const shapes = readShp(readFileSync(join(src, name + '.shp'))), rows = readDbf(readFileSync(join(src, name + '.dbf')));
    return rows.map((row, i) => ({row, rings: shapes[i] || []}));
  };
  const gazetteer = name => readTsv(readFileSync(join(src, name), 'utf8'));
  const countyGaz = gazetteer('2024_Gaz_counties_national.txt'), placeGaz = gazetteer('2024_Gaz_place_national.txt');
  const internal = new Map([...countyGaz, ...placeGaz].map(r => [r.GEOID, [Number(r.INTPTLAT), Number(r.INTPTLONG)]]));

  // Countries (Natural Earth 1:50m), without Antarctica.
  const countries = json('ne_50m_admin_0_countries.geojson').features.filter(f => f.properties.ADM0_A3 !== 'ATA');
  const world = countries.map(f => item(f.properties.ADM0_A3, f.properties.NAME, geoRings(f.geometry), [TOLERANCE.world, ISLAND.world],
    f.properties.LABEL_Y, f.properties.LABEL_X));
  // States: the 50, DC and Puerto Rico (Census), with Natural Earth's label points where it has them.
  const neStates = new Map(json('ne_110m_admin_1_states_provinces.geojson').features.map(f => [f.properties.postal, f.properties]));
  const stateRows = shapefile('cb_2024_us_state_5m').filter(s => Number(s.row.STATEFP) <= 56 || s.row.STATEFP === '72');
  const states = stateRows.map(s => item('US-' + s.row.STUSPS, s.row.NAME, s.rings, [TOLERANCE.states, ISLAND.states],
    neStates.get(s.row.STUSPS)?.latitude, neStates.get(s.row.STUSPS)?.longitude));
  const postal = new Map(stateRows.map(s => [s.row.STATEFP, s.row.STUSPS]));
  const stateNamed = new Map(stateRows.map(s => [placeText(s.row.NAME), s.row.STUSPS]));
  // Counties, one file per state; California's cities and towns.
  const counties = {};
  for (const c of shapefile('cb_2024_us_county_5m')) {
    const st = postal.get(c.row.STATEFP);
    if (!st) continue;
    const [lat, lon] = internal.get(c.row.GEOID) || [];
    (counties[st] ||= []).push(item(`US-${st}-${c.row.GEOID}`, c.row.NAMELSAD || c.row.NAME, c.rings, [TOLERANCE.counties, ISLAND.counties], lat, lon));
  }
  const cities = shapefile('cb_2024_06_place_500k').map(p => {
    const [lat, lon] = internal.get(p.row.GEOID) || [];
    return item('CA-' + p.row.GEOID, p.row.NAME, p.rings, [TOLERANCE.cities, ISLAND.cities], lat, lon);
  });
  const countyPoints = Object.fromEntries(countyGaz.map(r => [r.GEOID, [round4(r.INTPTLAT), round4(r.INTPTLONG)]]));

  // ---- The place lists: [name, qual, kind, lat, lon, geo, rank] ----
  const rows = [];
  const add = (name, qual, kind, lat, lon, geo, rank) => rows.push([name, qual, kind,
    lat === null || lat === undefined ? null : round4(lat), lon === null || lon === undefined ? null : round4(lon), geo, rank]);
  // Natural Earth's cities: everywhere but the U.S., whose cities come from the Census with these populations as rank.
  const usPop = new Map();
  for (const {properties: p} of json('ne_10m_populated_places_simple.geojson').features) {
    if (p.adm0_a3 === 'USA') {
      const st = stateNamed.get(placeText(p.adm1name));
      if (st) usPop.set(placeText(p.name) + '|' + st, Math.max(p.pop_max || 0, usPop.get(placeText(p.name) + '|' + st) || 0));
      continue;
    }
    const names = new Map();
    for (const n of [p.name, p.nameascii, ...String(p.namealt || '').split('|')]) if (n && placeText(n)) names.set(placeText(n), n.trim());
    for (const n of names.values()) add(n, p.adm0_a3, 'city', p.latitude, p.longitude, '', p.pop_max || 0);
  }
  for (const r of placeGaz) {
    for (const n of placeNames(r.NAME)) add(n, r.USPS, 'city', Number(r.INTPTLAT), Number(r.INTPTLONG),
      r.USPS === 'CA' ? 'CA-' + r.GEOID : '', usPop.get(placeText(n) + '|' + r.USPS) || 0);
  }
  for (const r of countyGaz) add(r.NAME, r.USPS, 'county', Number(r.INTPTLAT), Number(r.INTPTLONG), `US-${r.USPS}-${r.GEOID}`, 0);
  const countryPoint = new Map(world.map(c => [c.id, latLon(c.lx, c.ly)]));
  for (const {properties: p} of countries) {
    const names = new Map();
    for (const n of [p.NAME, p.NAME_LONG, p.ADMIN, p.FORMAL_EN, p.NAME_SORT]) if (n && placeText(n)) names.set(placeText(n), n);
    for (const n of names.values()) add(n, '', 'country', ...countryPoint.get(p.ADM0_A3), p.ADM0_A3, p.POP_EST || 0);
  }
  for (const [name, code] of COUNTRY_ALIASES) if (countryPoint.has(code)) add(name, '', 'country', ...countryPoint.get(code), code, 0);
  const statePoint = new Map(states.map(s => [s.id, latLon(s.lx, s.ly)]));
  for (const s of states) {
    const st = s.id.slice(3);
    add(s.name, 'USA', 'state', ...statePoint.get(s.id), s.id, 0);
    add(st, 'USA', 'state', ...statePoint.get(s.id), s.id, 0);
  }
  for (const [name, qual, kind, lat, lon, geo, rank] of EXTRA_NAMES) {
    const point = lat === null && kind === 'state' ? statePoint.get(geo) : lat === null && kind === 'country' ? countryPoint.get(geo) : [lat, lon];
    add(name, qual, kind, ...point, geo, rank);
  }
  // The same row twice (a name and its plain-letters copy) is kept once.
  const seen = new Set(), places = {};
  for (const r of rows) {
    const key = JSON.stringify([placeText(r[0]), ...r.slice(1)]);
    if (seen.has(key)) continue;
    seen.add(key);
    (places[shardOf(r[0])] ||= []).push(r);
  }
  for (const list of Object.values(places)) list.sort((a, b) => { const x = placeText(a[0]), y = placeText(b[0]); return x < y ? -1 : x > y ? 1 : 0; });
  const web = webCities(json('ne_10m_populated_places_simple.geojson').features);
  return {world, states, counties, cities, countyPoints, places, web};
}

export function write(out, {world, states, counties, cities, countyPoints, places, web}) {
  rmSync(out, {recursive: true, force: true});
  mkdirSync(join(out, 'counties'), {recursive: true});
  mkdirSync(join(out, 'places'), {recursive: true});
  const put = (name, value) => writeFileSync(join(out, name), JSON.stringify(value));
  put('world.json', {v: 1, items: world});
  put('us-states.json', {v: 1, items: states});
  for (const [st, items] of Object.entries(counties)) put(`counties/${st}.json`, {v: 1, items});
  put('ca-cities.json', {v: 1, items: cities});
  put('county-points.json', countyPoints);
  put('web.json', web);
  for (const [shard, list] of Object.entries(places)) put(`places/${shard}.json`, list);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const src = process.argv[2];
  if (!src) { console.error('usage: node tools/mapdata.mjs <folder with the sources>'); process.exit(2); }
  const out = new URL('../public/mapdata/', import.meta.url).pathname;
  write(out, build(src));
  const kb = path => (statSync(join(out, path)).size / 1024).toFixed(1) + ' KB';
  const biggest = dir => readdirSync(join(out, dir)).map(f => [f, statSync(join(out, dir, f)).size]).sort((a, b) => b[1] - a[1])[0];
  console.log(`world.json ${kb('world.json')}, us-states.json ${kb('us-states.json')}, ca-cities.json ${kb('ca-cities.json')}, ` +
    `county-points.json ${kb('county-points.json')}, web.json ${kb('web.json')}; biggest counties file ${biggest('counties').join(' ')}, biggest places file ${biggest('places').join(' ')}`);
}
