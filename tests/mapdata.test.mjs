// The Map tab's files: the projection and text helpers in public/mapview.js, and the outline and place files
// tools/mapdata.mjs writes into public/mapdata/ from public-domain sources (Natural Earth, U.S. Census).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {WORLD, MAX_LAT, project, unproject, placeText, shardOf} from '../public/mapview.js';

const dir = new URL('../public/mapdata/', import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, dir), 'utf8'));
const size = path => statSync(new URL(path, dir)).size;
const KB = 1024;

test('mapview: Web Mercator in map units, latitude clamped to the map', () => {
  assert.equal(WORLD, 1048576);
  assert.equal(MAX_LAT, 85.0511);
  assert.deepEqual(project(0, 0), [524288, 524288]);
  const corner = project(85.0511, -180);
  assert.equal(corner[0], 0);
  assert.ok(Math.abs(corner[1]) < 1, `y at the top edge is ${corner[1]}`);
  const [lat, lon] = unproject(...project(37.3382, -121.8863));
  assert.ok(Math.abs(lat - 37.3382) < 1e-6 && Math.abs(lon + 121.8863) < 1e-6, `${lat}, ${lon}`);
  assert.deepEqual(project(89, 0), project(85.0511, 0));
});

test('mapview: place text without accents, case or dots, and its two-letter file', () => {
  assert.equal(placeText('San José, CA'), 'san jose, ca');
  assert.equal(placeText('Washington, D.C.'), 'washington, dc');
  assert.equal(placeText("Côte d'Ivoire"), 'cote divoire');
  assert.equal(placeText('  Tom  &  Jerry  '), 'tom and jerry');
  assert.equal(shardOf('San José'), 'sa');
  assert.equal(shardOf('Ōtsu'), 'ot');
  assert.equal(shardOf('4th District'), '__');
  assert.equal(shardOf('X'), 'x_');
});

test('map files: within their size budgets', () => {
  assert.ok(size('world.json') + size('us-states.json') <= 300 * KB, `world + states: ${size('world.json') + size('us-states.json')} bytes`);
  for (const name of readdirSync(new URL('counties/', dir))) assert.ok(size('counties/' + name) <= 120 * KB, `counties/${name}: ${size('counties/' + name)} bytes`);
  assert.ok(size('ca-cities.json') <= 600 * KB, `ca-cities.json: ${size('ca-cities.json')} bytes`);
  for (const name of readdirSync(new URL('places/', dir))) assert.ok(size('places/' + name) <= 150 * KB, `places/${name}: ${size('places/' + name)} bytes`);
});

test('map files: countries, states, counties and California places, each a path with a label point', () => {
  const shape = item => typeof item.id === 'string' && typeof item.name === 'string' && /^M/.test(item.d) &&
    Number.isFinite(item.lx) && Number.isFinite(item.ly);
  const world = read('world.json'), states = read('us-states.json'), ca = read('counties/CA.json'), cities = read('ca-cities.json');
  assert.ok(world.items.length >= 170, `${world.items.length} countries`);
  for (const file of [world, states, ca, cities]) {
    assert.equal(file.v, 1);
    for (const item of file.items) assert.ok(shape(item), JSON.stringify(item).slice(0, 120));
  }
  assert.ok(world.items.some(c => c.id === 'JPN' && c.name === 'Japan'));
  assert.ok(!world.items.some(c => c.id === 'ATA'), 'no Antarctica');
  assert.equal(states.items.length, 52);
  assert.ok(states.items.some(s => s.id === 'US-CA' && s.name === 'California'));
  assert.ok(states.items.some(s => s.id === 'US-PR') && states.items.some(s => s.id === 'US-DC'));
  assert.equal(ca.items.length, 58);
  assert.ok(ca.items.some(c => c.id === 'US-CA-06085' && /Santa Clara/.test(c.name)));
  assert.equal(readdirSync(new URL('counties/', dir)).length, 52);
  assert.ok(Object.keys(read('county-points.json')).length >= 3100);
  assert.deepEqual(read('county-points.json')['06085'].length, 2);
  assert.ok(cities.items.length >= 1000, `${cities.items.length} California places`);
  assert.ok(cities.items.some(c => c.id === 'CA-0668000' && c.name === 'San Jose'));
  // Inside the world: every label point is on the map.
  for (const item of [...world.items, ...states.items]) assert.ok(item.lx >= 0 && item.lx <= WORLD && item.ly >= 0 && item.ly <= WORLD, item.id);
});

test('map files: the place lists, sorted, seven fields a row, with the places stories name', () => {
  const rows = [];
  for (const name of readdirSync(new URL('places/', dir))) {
    const list = read('places/' + name);
    const keys = list.map(r => placeText(r[0]));
    assert.deepEqual(keys, [...keys].sort(), `places/${name} is sorted`);
    for (const r of list) {
      assert.equal(r.length, 7, `places/${name}: ${JSON.stringify(r)}`);
      assert.equal(name, shardOf(r[0]) + '.json', `${r[0]} is in its own file`);
    }
    rows.push(...list);
  }
  const has = (name, qual, kind, geo) => rows.some(r => r[0] === name && (qual === undefined || r[1] === qual) && r[2] === kind && (geo === undefined || r[5] === geo));
  assert.ok(has('Doral', 'FL', 'city'));
  assert.ok(has('Kyiv', 'UKR', 'city'));
  assert.ok(has('Cook County', 'IL', 'county', 'US-IL-17031'));
  assert.ok(has('Japan', '', 'country', 'JPN'));
  assert.ok(has('Ohio', 'USA', 'state', 'US-OH'));
  assert.ok(has('White House', undefined, 'site'));
  assert.ok(has('Moon', undefined, 'space'));
  assert.ok(has('San Jose', 'CA', 'city', 'CA-0668000'), 'California places shade their own outline');
});

// ---- The city web: dots at real big cities joined to their nearest
// neighbors, decoration made by tools/mapdata.mjs from Natural Earth's populated places ----
import {webTier} from '../public/mapview.js';

test('web.json: the city web is small, in four tiers, its lines short and between real cities', () => {
  assert.ok(size('web.json') <= 80 * KB, `web.json: ${size('web.json')} bytes`);
  const web = read('web.json');
  assert.equal(web.v, 1);
  assert.deepEqual([...new Set(web.points.map(p => p[2]))].sort(), [0, 1, 2, 3]);
  assert.equal(web.edges.length % 2, 0);
  assert.ok(web.edges.length / 2 >= web.points.length, `${web.edges.length / 2} lines for ${web.points.length} cities`);
  const REACH = [30, 12, 5, 2.5];
  for (let k = 0; k < web.edges.length; k += 2) {
    const a = web.points[web.edges[k]], b = web.points[web.edges[k + 1]];
    assert.ok(a && b && a !== b, `line ${k / 2}`);
    const d = Math.hypot((b[0] - a[0]) / 100 * Math.cos((a[1] + b[1]) / 200 * Math.PI / 180), (b[1] - a[1]) / 100);
    assert.ok(d <= REACH[Math.max(a[2], b[2])] + 0.01, `line ${k / 2}: ${d.toFixed(2)}°`);
  }
  assert.ok(web.points.some(p => p[2] === 0 && Math.abs(p[1] / 100 - 35.69) < 0.5 && Math.abs(p[0] / 100 - 139.69) < 0.5), 'Tokyo, in the first tier');
});

test('webTier: more of the city web as the map zooms in', () => {
  assert.deepEqual([0, 1.9, 2, 3.4, 3.5, 4.9, 5, 9].map(webTier), [0, 0, 1, 1, 2, 2, 3, 3]);
});
