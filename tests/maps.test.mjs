// The Map tab's server side (maps.js): matching each key-facts place against the place lists in public/mapdata/places/,
// the map's entries and /api/map, and the earthquake and weather-alert layers.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {matchPlace, placeKey, MATCHER} from '../maps.js';

// The place files, read from disk the way the Worker reads them through env.ASSETS.
const shard = async prefix => {
  const file = new URL(`../public/mapdata/places/${prefix}.json`, import.meta.url);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
};

test('matchPlace: each place gets the level we can honestly draw it at', async () => {
  // [as a story's key facts write it, the level, the outline it shades (counties, states, countries) or the state or
  // country it lies in (cities and exact places)]
  const cases = [
    ['Doral, Florida', 'city', 'US-FL'], ['Kyiv, Ukraine', 'city', 'UKR'], ['Washington, D.C.', 'city', 'US-DC'],
    ['New York', 'city', 'US-NY'], ['Los Angeles County, California', 'county', 'US-CA-06037'],
    ['Ohio', 'state', 'US-OH'], ['Georgia', 'state', 'US-GA'], ['Japan', 'country', 'JPN'],
    ['Paris', 'city', 'FRA'], ['Las Vegas', 'city', 'US-NV'], ['Baric, Serbia', 'country', 'SRB'],
    ['Brooklyn, New York', 'city', 'US-NY'], ['Boyle Heights, Los Angeles', 'city', 'US-CA'],
    ['Eastern District of Texas', 'state', 'US-TX'], ['Northern California', 'state', 'US-CA'],
    ['White House', 'site', 'US-DC'], ['Strait of Hormuz', 'site', ''], ['United States', 'nation', ''],
    ['Nationwide (US)', 'nation', ''], ['Moon', 'space', ''], ['Online', 'none', ''],
    ['Best Buy stores', 'none', ''], ['Middle Earth', 'unknown', ''],
  ];
  for (const [text, level, where] of cases) {
    const got = await matchPlace(text, shard);
    assert.equal(got.level, level, `${text}: ${JSON.stringify(got)}`);
    assert.equal(['city', 'site'].includes(level) ? got.inside : got.geo, where, `${text}: ${JSON.stringify(got)}`);
    assert.equal(got.label, text);
  }
});

test('matchPlace: drawn places have a point; a town we can\'t find keeps its words and falls back to its country', async () => {
  const doral = await matchPlace('Doral, Florida', shard);
  assert.ok(Math.abs(doral.lat - 25.81) < 0.1 && Math.abs(doral.lon + 80.36) < 0.1, JSON.stringify(doral));
  const baric = await matchPlace('Baric, Serbia', shard);
  assert.deepEqual([baric.level, baric.geo, baric.label], ['country', 'SRB', 'Baric, Serbia']);
  assert.ok(Number.isFinite(baric.lat) && Number.isFinite(baric.lon));
  const sanJose = await matchPlace('San Jose, California', shard);
  assert.deepEqual([sanJose.level, sanJose.geo, sanJose.inside], ['city', 'CA-0668000', 'US-CA'], 'a California city shades its own outline');
  const none = await matchPlace('Online', shard);
  assert.equal(none.lat, null);
});

test('placeKey: one key per place as written, whatever the spacing or case', () => {
  assert.equal(placeKey('  Doral,  Florida '), 'doral, florida');
  assert.equal(placeKey('x'.repeat(150)).length, 100);
  assert.equal(MATCHER, 2);
});

// ---- Entries and /api/map ----
import {mapRange, MAP_DAYS} from '../public/mapview.js';
import {mapEntries, mapData, forgetMap, PLACE_BATCH, MAP_EVERY, DRAWN} from '../maps.js';

test('mapRange: today, the past week, or picked dates inside the last 30 days', () => {
  assert.equal(MAP_DAYS, 30);
  assert.deepEqual(mapRange({}, '2026-12-21'), {when: 'week', from: '2026-12-15', to: '2026-12-21'});
  assert.deepEqual(mapRange({when: 'today'}, '2026-12-21'), {when: 'today', from: '2026-12-21', to: '2026-12-21'});
  assert.deepEqual(mapRange({when: 'range', from: '2026-11-01', to: '2026-12-30'}, '2026-12-21'), {when: 'range', from: '2026-11-22', to: '2026-12-21'});
  assert.deepEqual(mapRange({when: 'range', from: '2026-12-20', to: '2026-12-10'}, '2026-12-21'), {when: 'range', from: '2026-12-10', to: '2026-12-20'});
  assert.deepEqual(mapRange({when: 'range', from: 'junk'}, '2026-12-21'), {when: 'week', from: '2026-12-15', to: '2026-12-21'});
  assert.deepEqual(mapRange({when: 'range', from: '2026-02-30', to: '2026-12-01'}, '2026-12-21'), {when: 'week', from: '2026-12-15', to: '2026-12-21'}, 'no such day');
  assert.deepEqual(mapRange({when: 'forever'}, '2026-03-01'), {when: 'week', from: '2026-02-23', to: '2026-03-01'});
});

const facts = where => JSON.stringify({where});
const STORIES = [
  {id: 11, title: 'Doral update', date: '2026-12-18', category: 'Presidency', follows: 10, facts: facts(['Doral, Florida']), area: 'us'},
  {id: 60, title: 'An online story', date: '2026-12-17', category: 'Tech', follows: null, facts: facts(['Online']), area: 'us'},
  {id: 50, title: 'No facts here', date: '2026-12-17', category: 'Tech', follows: null, facts: null, area: 'us'},
  {id: 40, title: 'California health', date: '2026-12-16', category: 'CA Health', follows: null, facts: null, area: 'ca'},
  {id: 30, title: 'Nation and Doral', date: '2026-12-16', category: 'Money', follows: null, facts: facts(['United States', 'Doral, Florida']), area: 'us'},
  {id: 20, title: 'Fresno and California', date: '2026-12-15', category: 'CA Courts & Law', follows: null, facts: facts(['Fresno, California', 'California']), area: 'ca'},
  {id: 10, title: 'Doral story', date: '2026-12-15', category: 'Presidency', follows: null, facts: facts(['Doral, Florida']), area: 'us'},
];
async function matchedFor(rows) {
  const matched = new Map();
  for (const r of rows) for (const w of [...(JSON.parse(r.facts || '{}').where || []), 'California']) matched.set(placeKey(w), await matchPlace(w, shard));
  return matched;
}

test('mapEntries: one entry per story and its updates, the most exact places only, California from its tag', async () => {
  const {entries, places, counts} = mapEntries(STORIES, await matchedFor(STORIES));
  const byId = new Map(entries.map(e => [e.id, e]));
  const placesOf = id => byId.get(id).places.map(i => places[i].name);
  assert.deepEqual(entries.map(e => e.id), [10, 40, 30, 20], 'newest first (then the later story): the Doral chain is dated by its update');
  assert.deepEqual([byId.get(10).n, byId.get(10).date, byId.get(10).title], [2, '2026-12-18', 'Doral story']);
  assert.deepEqual(byId.get(10).latest, {id: 11, title: 'Doral update', date: '2026-12-18'});
  assert.deepEqual(byId.get(10).ids, [10, 11], 'every story in the chain, for links to an update');
  assert.equal(byId.get(20).latest, null);
  assert.deepEqual(placesOf(20), ['Fresno, California'], 'Fresno, not all of California too');
  assert.deepEqual(placesOf(30), ['Doral, Florida'], 'Doral, not Nationwide too');
  assert.deepEqual(placesOf(40), ['California']);
  assert.equal(byId.get(40).fromTag, true);
  assert.equal(byId.get(10).fromTag, false);
  assert.deepEqual(byId.get(10).places, byId.get(30).places, 'one place, shared');
  assert.equal(places.filter(p => p.name === 'Doral, Florida').length, 1);
  assert.deepEqual(counts, {stories: 7, placed: 5, noPlace: 2});
  assert.deepEqual(DRAWN, ['site', 'city', 'county', 'state', 'country']);
  for (const p of places) assert.deepEqual(Object.keys(p).sort(), ['geo', 'inside', 'lat', 'level', 'lon', 'name']);
});

// A stand-in for D1: the stories, a map_places table in memory, and every query it was asked.
function fakeDb(stories, kept = []) {
  const table = new Map(kept.map(r => [r.key, r])), layers = new Map(), calls = [];
  const statement = (sql, args = []) => ({
    sql, args, bind: (...a) => statement(sql, a),
    async all() {
      calls.push(sql);
      if (/FROM stories/.test(sql)) return {results: stories.filter(s => s.date >= args[0] && s.date <= args[1])};
      if (/FROM map_places/.test(sql)) return {results: args.map(k => table.get(k)).filter(Boolean)};
      if (/FROM map_layers/.test(sql)) return {results: [layers.get(args[0])].filter(Boolean)};
      return {results: []};
    },
    async first() { return (await this.all()).results[0] ?? null; },
    async run() {
      calls.push(sql);
      if (/INSERT INTO map_places/.test(sql)) {
        const [key, level, lat, lon, geo, inside, label, v, matched_at] = args;
        table.set(key, {key, level, lat, lon, geo, inside, label, v, matched_at});
      }
      if (/INSERT INTO map_layers/.test(sql)) layers.set(args[0], {name: args[0], updated_at: args[1], data: args[2]});
      return {success: true};
    },
  });
  return {calls, table, layers, prepare: sql => statement(sql), batch: async list => Promise.all(list.map(s => s.run()))};
}
const T = Date.UTC(2026, 11, 21, 20, 0, 0) / 1000;   // Dec 21, 2026, noon Pacific

test('mapData: matches new places once, keeps them, and answers readers from memory for 10 minutes', async () => {
  forgetMap();
  const db = fakeDb(STORIES), env = {DB: db};
  const first = await mapData(env, {t: T, shard});
  assert.deepEqual([first.when, first.from, first.to], ['week', '2026-12-15', '2026-12-21']);
  assert.deepEqual(first.entries.map(e => e.id), [10, 40, 30, 20]);
  assert.equal(first.admin, undefined);
  const writes = db.calls.filter(sql => /INSERT INTO map_places/.test(sql));
  assert.equal(writes.length, db.table.size);
  assert.match(writes[0], /ON CONFLICT\(key\) DO UPDATE/);
  assert.equal(db.table.get('doral, florida').level, 'city');
  const before = db.calls.length;
  const again = await mapData(env, {t: T + MAP_EVERY - 1, shard});
  assert.equal(db.calls.length, before, 'no database work within 10 minutes');
  assert.deepEqual(again, first);
  const admin = await mapData(env, {t: T + 1, admin: true, shard});
  assert.ok(db.calls.length > before, 'an admin\'s answer is never kept');
  assert.deepEqual(admin.admin, {unknown: [], noFacts: 2});
  assert.equal(db.calls.filter(sql => /INSERT INTO map_places/.test(sql)).length, writes.length, 'nothing matched twice');
});

test('mapData: at most 60 new places a request; places from an older matcher are matched again; admins see the unknown', async () => {
  forgetMap();
  const many = Array.from({length: 70}, (_, i) => ({id: 100 + i, title: 'Town ' + i, date: '2026-12-20', category: 'Tech', follows: null,
    facts: facts([`Nowhereville ${i}, Ohio`]), area: 'us'}));
  const db = fakeDb([...many, {id: 99, title: 'Middle Earth story', date: '2026-12-20', category: 'Tech', follows: null, facts: facts(['Middle Earth']), area: 'us'}],
    [{key: 'middle earth', level: 'city', lat: 1, lon: 1, geo: '', inside: '', label: 'Middle Earth', v: 0, matched_at: 0}]);
  const env = {DB: db};
  await mapData(env, {t: T, admin: true, shard});
  assert.equal(PLACE_BATCH, 60);
  assert.equal(db.calls.filter(sql => /INSERT INTO map_places/.test(sql)).length, 60);
  const second = await mapData(env, {t: T + 1, admin: true, shard});
  assert.equal(db.table.size, 71);
  assert.equal(db.table.get('middle earth').level, 'unknown', 'matched again by this version');
  assert.equal(db.table.get('middle earth').v, MATCHER);
  assert.deepEqual(second.admin.unknown, [{name: 'Middle Earth', n: 1}]);
  assert.equal(second.counts.placed, 70, 'a town we can\'t find falls back to Ohio');
});

// ---- The earthquake and weather-alert layers ----
import {quakesFrom, alertsFrom, mapLayersRun, mapLayer, forgetLayers, QUAKES_URL, ALERTS_URL, QUAKE_DAYS} from '../maps.js';
const DAY_MS = 864e5, NOW = T * 1000;
const quake = (id, ageDays, mag) => ({type: 'Feature', id, properties: {mag, place: 'Near ' + id, time: NOW - ageDays * DAY_MS,
  url: 'https://earthquake.usgs.gov/earthquakes/eventpage/' + id}, geometry: {type: 'Point', coordinates: [-121.9, 37.3, 8.1]}});
const alert = (event, {polygon = null, same = []} = {}) => ({type: 'Feature', id: 'https://api.weather.gov/alerts/urn:' + event,
  geometry: polygon && {type: 'Polygon', coordinates: [polygon]}, properties: {id: 'urn:' + event, event, severity: 'Severe',
    headline: event + ' until noon', areaDesc: 'Santa Clara; Alameda', ends: null, expires: '2026-12-22T12:00:00-08:00', geocode: {SAME: same}}});

test('quakesFrom: the week\'s feed merged with what we kept, newest first, 31 days at most', () => {
  assert.equal(QUAKE_DAYS, 31);
  assert.equal(QUAKES_URL, 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson');
  const feed = {type: 'FeatureCollection', features: [quake('a', 1, 3.1), quake('b', 0.5, 4.56), quake('old', 40, 5)]};
  const kept = [['b', NOW - 0.5 * DAY_MS, 4.4, 37.3, -121.9, 'Near b', 8.1], ['c', NOW - 10 * DAY_MS, 2.9, 35, -118, 'Near c', 3],
    ['gone', NOW - 32 * DAY_MS, 6, 1, 1, 'Long ago', 10]];
  const rows = quakesFrom(feed, kept, T);
  assert.deepEqual(rows.map(r => r[0]), ['b', 'a', 'c'], 'newest first, each once, nothing older than 31 days');
  assert.equal(rows[0][2], 4.6, 'the feed\'s newer magnitude, to one decimal');
  assert.deepEqual(rows[1], ['a', NOW - DAY_MS, 3.1, 37.3, -121.9, 'Near a', 8.1]);
});

test('alertsFrom: warnings and watches we can place; their shape when NWS gives one, else the middle of their counties', () => {
  const ring = Array.from({length: 450}, (_, i) => [-120 + Math.cos(i / 450 * 2 * Math.PI) * 0.123456, 38 + Math.sin(i / 450 * 2 * Math.PI) * 0.123456]);
  const feed = {features: [alert('Winter Storm Warning', {polygon: ring}), alert('Flood Watch', {same: ['006085', '006001']}),
    alert('Wind Advisory', {same: ['006085']}), alert('Gale Warning', {same: ['057655']})]};
  const rows = alertsFrom(feed, {'06085': [37.2, -121.7], '06001': [37.6, -121.9]});
  assert.deepEqual(rows.map(r => r.event), ['Winter Storm Warning', 'Flood Watch'], 'no advisories; nothing we can\'t place');
  const [storm, flood] = rows;
  assert.deepEqual(Object.keys(storm).sort(), ['area', 'at', 'ends', 'event', 'headline', 'id', 'rings', 'severity']);
  assert.ok(storm.rings[0].length <= 200, `${storm.rings[0].length} points`);
  assert.ok(storm.rings[0].every(([lon, lat]) => Number(lon.toFixed(3)) === lon && Number(lat.toFixed(3)) === lat));
  assert.equal(flood.rings, null);
  assert.deepEqual(flood.at, [37.4, -121.8]);
  assert.equal(flood.ends, '2026-12-22T12:00:00-08:00', 'when there\'s no end, until it expires');
});

test('mapLayersRun: asks USGS and NWS as LarkPoint; a feed that fails keeps the last good copy', async () => {
  const db = fakeDb([]), asked = [];
  const down = async (url, init) => {
    asked.push([url, init?.headers || {}]);
    if (url === QUAKES_URL) return new Response(JSON.stringify({features: [quake('a', 1, 3.1)]}));
    throw new Error('NWS is down');
  };
  const first = await mapLayersRun({DB: db}, {t: T, fetch: down, points: Promise.resolve({}), shard});
  assert.deepEqual([first.quakes, first.alerts, first.matched], ['ok', 'failed', 'ok']);
  assert.deepEqual([...db.layers.keys()], ['quakes']);
  assert.match(db.calls.find(sql => /INSERT INTO map_layers/.test(sql)), /ON CONFLICT\(name\) DO UPDATE/);
  const [url, headers] = asked.find(([u]) => u === ALERTS_URL);
  assert.equal(url, ALERTS_URL);
  assert.equal(headers['User-Agent'], 'LarkPoint (https://larkpointnews.com)');
  assert.equal(headers.Accept, 'application/geo+json');
  const kept = db.layers.get('quakes').data;
  const garbled = async url => new Response(url === QUAKES_URL ? 'not json' : JSON.stringify({features: [alert('Flood Watch', {same: ['006085']})]}));
  const second = await mapLayersRun({DB: db}, {t: T + 1200, fetch: garbled, points: Promise.resolve({'06085': [37.2, -121.7]}), shard});
  assert.deepEqual([second.quakes, second.alerts], ['failed', 'ok']);
  assert.equal(db.layers.get('quakes').data, kept, 'bad JSON writes nothing');
  assert.equal(JSON.parse(db.layers.get('alerts').data)[0].event, 'Flood Watch');
});

test('mapLayer: the stored copy with when it was updated, kept 5 minutes by each copy of the Worker', async () => {
  forgetLayers();
  const db = fakeDb([]), rows = [['a', NOW, 3.1, 37.3, -121.9, 'Near a', 8.1]];
  db.layers.set('quakes', {name: 'quakes', updated_at: T, data: JSON.stringify(rows)});
  assert.deepEqual(await mapLayer({DB: db}, 'quakes', T + 10), {name: 'quakes', updated: T, items: rows});
  const asked = db.calls.length;
  await mapLayer({DB: db}, 'quakes', T + 299);
  assert.equal(db.calls.length, asked);
  assert.deepEqual(await mapLayer({DB: db}, 'alerts', T + 10), {name: 'alerts', updated: null, items: []});
});

// ---- The /map page as the server sends it ----
import {mapMarkup} from '../maps.js';
import {MAP_TITLE, MAP_DECK} from '../public/pages.js';

test('mapMarkup: the busiest places first, each with how exactly it\'s placed and its stories, all escaped', () => {
  assert.equal(MAP_TITLE, "Bird's-eye view");
  assert.equal(MAP_DECK, 'Where the news happened, on a map LarkPoint draws itself. Nothing on it comes from outside map companies.');
  const data = {when: 'week', from: '2026-12-15', to: '2026-12-21', counts: {stories: 4, placed: 3, noPlace: 1},
    places: [{name: 'Ohio', level: 'state', lat: 40.3, lon: -82.8, geo: 'US-OH', inside: 'USA'},
      {name: 'Tom & Jerry Town, Florida', level: 'city', lat: 27, lon: -81, geo: '', inside: 'US-FL'},
      {name: 'United States', level: 'nation', lat: null, lon: null, geo: '', inside: ''}],
    entries: [{id: 7, title: 'A <script>alert(1)</script> story', date: '2026-12-20', tag: 'Tech', area: 'us', n: 1, latest: null, places: [1], fromTag: false},
      {id: 8, title: 'Ohio one', date: '2026-12-19', tag: 'Tech', area: 'us', n: 1, latest: null, places: [0], fromTag: false},
      {id: 9, title: 'Ohio two', date: '2026-12-18', tag: 'Tech', area: 'us', n: 1, latest: null, places: [0, 1], fromTag: false},
      {id: 10, title: 'Everywhere at once', date: '2026-12-18', tag: 'Money', area: 'us', n: 1, latest: null, places: [2], fromTag: false}]};
  const html = mapMarkup(data, 'https://larkpointnews.com');
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /A &lt;script&gt;alert\(1\)&lt;\/script&gt; story/);
  assert.match(html, /Tom &amp; Jerry Town, Florida/);
  assert.match(html, /href="https:\/\/larkpointnews\.com\/story\/8"/);
  assert.ok(html.indexOf('Ohio</strong>') < html.indexOf('Tom &amp; Jerry'), 'Ohio has more stories, so it comes first');
  assert.match(html, /Ohio<\/strong> <span class="meta">State only<\/span>/);
  assert.match(html, /Nationwide[\s\S]*Everywhere at once/);
});

// ---- Final review fixes ----
test('mapData: keeps at most 8 date ranges in memory, the oldest going first', async () => {
  forgetMap();
  const db = fakeDb(STORIES), env = {DB: db};
  const ranges = Array.from({length: 9}, (_, i) => ({when: 'range', from: '2026-12-0' + (i + 1), to: '2026-12-20'}));
  for (const r of ranges) await mapData(env, {...r, t: T, shard});
  const asked = db.calls.length;
  await mapData(env, {...ranges[8], t: T + 1, shard});
  assert.equal(db.calls.length, asked, 'the newest is still kept');
  await mapData(env, {...ranges[0], t: T + 1, shard});
  assert.ok(db.calls.length > asked, 'the oldest was let go');
});

test('alerts: land alerts only (marine zones can\'t be placed), which halves what NWS sends', () => {
  assert.equal(ALERTS_URL, 'https://api.weather.gov/alerts/active?status=actual&region_type=land');
});

test('mapMarkup: without data (the database didn\'t answer) the page still says what it is', () => {
  const html = mapMarkup(null, 'https://larkpointnews.com');
  assert.match(html, /<p>The list of places isn&#39;t available right now\. Try again in a few minutes\.<\/p>/);
});

// ---- Dec 22: names the placed stories needed ----
test('matchPlace: Washington State and Starbase (names the Dec 22 placements use)', async () => {
  assert.equal(MATCHER, 2, 'raised, so places matched before are matched again');
  const wa = await matchPlace('Washington State', shard);
  assert.deepEqual([wa.level, wa.geo], ['state', 'US-WA']);
  const ny = await matchPlace('New York State', shard);
  assert.deepEqual([ny.level, ny.geo], ['state', 'US-NY']);
  const starbase = await matchPlace('Starbase, Texas', shard);
  assert.deepEqual([starbase.level, starbase.inside], ['site', 'US-TX']);
});

// ---- The Power & money layer (Dec 22): where the connections' links happened (connections.js MAP_WHERE) ----
import {powerLayer} from '../maps.js';
import {MAP_WHERE, connectionsView} from '../connections.js';

// Before the next test, which keeps the full layer: a layer missing places (a place file that didn't load) isn't kept.
test('powerLayer: a layer with places missing is never kept, so the next request works it out again', async () => {
  const broken = await powerLayer({}, {shard: async () => []});
  assert.equal(broken.items.length, 0);
  const full = await powerLayer({}, {shard});
  assert.ok(full.items.length > 5, 'worked out again');
  assert.equal(await powerLayer({}, {shard: async () => []}), full, 'and the full one is kept');
});

test('MAP_WHERE: every place named is one the map draws (no typo silently drops a link)', async () => {
  for (const [id, names] of Object.entries(MAP_WHERE)) for (const name of names) {
    const m = await matchPlace(name, shard);
    assert.ok(['site', 'city', 'county', 'state', 'country'].includes(m.level), `${id}: ${name} (${m.level})`);
  }
});

test('powerLayer: the connections\' links by place, the busiest first, each with its names, evidence and chain', async () => {
  const layer = await powerLayer({}, {shard});
  assert.equal(layer.name, 'power');
  assert.match(layer.updated, /^\d{4}-\d{2}-\d{2}$/);
  const counts = layer.items.map(i => i.links.length);
  assert.deepEqual(counts, [...counts].sort((a, b) => b - a), 'the busiest places first');
  const dc = layer.items.find(i => i.name === 'Washington, D.C.');
  assert.ok(dc && dc.level === 'city' && dc.links.length >= 5, JSON.stringify(dc));
  const hill = layer.items.find(i => i.name === 'Capitol Hill');
  assert.ok(hill.links.some(l => l.id === 'senate-nvidia-hearing'), 'hearings are on Capitol Hill');
  const hearing = hill.links.find(l => l.id === 'senate-nvidia-hearing');
  assert.deepEqual(Object.keys(hearing).sort(), ['chain', 'date', 'evidence', 'from', 'id', 'label', 'place', 'to', 'type']);
  assert.equal(hearing.from, 'Senate Banking Committee');
  assert.deepEqual(hearing.chain, {id: 'nvidia-china', title: 'Nvidia\'s chips and China: Congress, Commerce and investigators'});
  assert.equal(hearing.evidence, 'Public Record / Confirmed', 'the scale\'s words, not its id');
  for (const item of layer.items) {
    assert.ok(Number.isFinite(item.lat) && Number.isFinite(item.lon), item.name);
    assert.ok(['site', 'city', 'county', 'state', 'country'].includes(item.level), item.name);
  }
  const hawaii = layer.items.filter(i => i.links.some(l => l.id === 'doe-hawaiian-electric')).map(i => i.geo).sort();
  assert.deepEqual(hawaii, ['US-HI-15001', 'US-HI-15003', 'US-HI-15009'], 'Oahu, Maui and Hawaii Island');
  assert.ok(!layer.items.some(i => i.links.some(l => l.id === 'ninth-circuit-nexstar')), 'the appeals court\'s ruling has no exact place');
});

test('MAP_WHERE: every connections link with a place says where it goes on the map, or that it can\'t', () => {
  const view = connectionsView();
  for (const e of view.edges.filter(e => e.place)) assert.ok(Array.isArray(MAP_WHERE[e.id]), `${e.id} (${e.place})`);
  for (const id of Object.keys(MAP_WHERE)) assert.ok(view.edges.some(e => e.id === id && e.place), id);
  assert.deepEqual(MAP_WHERE['ninth-circuit-nexstar'], []);
});

// ---- Birds of a Feather (space-web part 2, Task 9): the names two or more stories in the range share ----
import {whoNames} from '../maps.js';

test('whoNames: the key facts\' names without their roles, once each, at most 6', () => {
  assert.deepEqual(whoNames({who: ['Gavin Newsom (governor)', ' Gavin Newsom ', 'Nvidia']}), ['Gavin Newsom', 'Nvidia']);
  assert.equal(whoNames({who: Array.from({length: 9}, (_, i) => `Person ${i}`)}).length, 6);
  assert.deepEqual(whoNames(null), []);
  assert.deepEqual(whoNames({where: ['Ohio']}), []);
  // One spelling per name (names.js), so two stories about the same office find each other.
  assert.deepEqual(whoNames({who: ['U.S. Department of Justice', 'Justice Department (DOJ)', 'Senate']}), ['Justice Department', 'U.S. Senate']);
});

test('mapEntries: an entry\'s who lists only names another entry in the range shares, spelled as first seen', () => {
  const ohio = {level: 'state', lat: 40.3, lon: -82.8, geo: 'US-OH', inside: 'USA', label: 'Ohio'};
  const row = (id, who) => ({id, title: 'Story ' + id, date: '2026-12-2' + id, category: 'Law', follows: null, area: 'us',
    facts: JSON.stringify({who, where: ['Ohio']})});
  const {entries} = mapEntries([row(3, ['Jane Doe (senator)', 'Acme']), row(2, ['jane  doe', 'Solo Person']), row(1, ['Acme'])],
    new Map([['ohio', ohio]]));
  assert.deepEqual(entries.map(e => [e.id, e.who]), [[3, ['Jane Doe', 'Acme']], [2, ['Jane Doe']], [1, ['Acme']]]);
  const lonely = mapEntries([row(1, ['Only Once'])], new Map([['ohio', ohio]])).entries[0];
  assert.equal(lonely.who, undefined, 'nothing to share: no who at all');
});

// ---- Feathering the Nest (space-web part 2, Task 10): the chains, their links oldest first, with their places ----
test('powerLayer: the chains with their links oldest first, each link\'s places on the layer, and the scales', async () => {
  const layer = await powerLayer({}, {shard});
  assert.equal(layer.chains.length, connectionsView().stories.length);
  const va = layer.chains.find(c => c.id === 'va-health-records');
  assert.ok(va.title && va.summary && va.unclear.length && va.unclear.every(u => typeof u === 'string'));
  const dates = va.links.map(l => l.date);
  assert.deepEqual(dates, [...dates].sort(), 'oldest first (a bare year or month sorts before its days)');
  const cerner = va.links.find(l => l.id === 'va-cerner-2017');
  assert.deepEqual(Object.keys(cerner).sort(), ['date', 'evidence', 'from', 'fromKind', 'id', 'label', 'money', 'places', 'to', 'toKind']);
  assert.deepEqual([cerner.fromKind, cerner.evidence], ['government', 'record']);
  assert.deepEqual(cerner.places.map(i => layer.items[i].name), ['Washington, D.C.']);
  assert.deepEqual(va.links.find(l => l.id === 'kushner-va-2017').places, [], 'a link with no place');
  const wind = layer.chains.flatMap(c => c.links).find(l => l.id === 'interior-rwe-buyout');
  assert.deepEqual(wind.places.map(i => layer.items[i].name), ['Humboldt County, California', 'Louisiana', 'New York State']);
  assert.deepEqual(layer.scales.evidence.map(e => e.id), ['record', 'testimony', 'disputed']);
  assert.deepEqual(layer.scales.money.map(m => m.id), ['under-10k', '10k-1m', '1m-100m', '100m-1b', '1b-plus']);
});
