// The Map tab's plain helpers for the browser (public/mapview.js): the view and its address, fitting places on screen,
// grouping marks that would overlap, and which places can go on the map at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import {MODES, WORLD, ZOOM_MAX, LAYERS, LEVEL_LABELS, project, scaleAt, minZoom, viewBox, fitView, readView, viewSearch, groupMarks,
  inBox, isMappable} from '../public/mapview.js';

const SAN_JOSE = [37.3382, -121.8863], OAKLAND = [37.8044, -122.2712], LOS_ANGELES = [34.0522, -118.2437], DC = [38.9072, -77.0369];

test('mapview: the constants the page and its address use', () => {
  assert.equal(ZOOM_MAX, 13);
  assert.deepEqual(LAYERS, ['quakes', 'alerts', 'power']);
  assert.deepEqual(LEVEL_LABELS, {site: 'Exact place', city: 'City', county: 'County', state: 'State only', country: 'Country only',
    nation: 'Nationwide', space: 'Off Earth'});
  assert.equal(scaleAt(0), 256 / WORLD);
  assert.equal(scaleAt(2), 1024 / WORLD);
  assert.equal(minZoom(256), 0);
  assert.equal(minZoom(1024), 2);
  assert.equal(minZoom(100), 0, 'never below the whole world');
});

test('viewBox: the part of the world a screen shows at a zoom', () => {
  assert.deepEqual(viewBox({lat: 0, lon: 0, zoom: 0}, 256, 256), {x: 0, y: 0, w: WORLD, h: WORLD});
  const box = viewBox({lat: 0, lon: 0, zoom: 1}, 256, 128);
  assert.deepEqual(box, {x: WORLD / 4, y: WORLD * 3 / 8, w: WORLD / 2, h: WORLD / 4});
});

test('fitView: San José and Oakland fill a phone screen, both inside', () => {
  const view = fitView([SAN_JOSE, OAKLAND], 390, 600);
  assert.ok(view.zoom >= 8 && view.zoom <= 11, `zoom ${view.zoom}`);
  const box = viewBox(view, 390, 600);
  for (const [lat, lon] of [SAN_JOSE, OAKLAND]) assert.ok(inBox(...project(lat, lon), box), `${lat}, ${lon} in view`);
  assert.equal(fitView([DC], 390, 600).zoom, 11, 'one place: as close as a city');
  assert.equal(fitView([DC], 390, 600, {maxZoom: 6}).zoom, 6);
});

test('readView and viewSearch: the view in the address, and junk falls back to the defaults', () => {
  const view = readView('?at=37.3382,-121.8863,11&when=today&layers=quakes,ufo&story=42', 390);
  assert.deepEqual(view, {lat: 37.3382, lon: -121.8863, zoom: 11, when: 'today', from: '', to: '', layers: ['quakes'], mode: 'map', topic: '', eagle: false, story: 42, moment: ''});
  const junk = readView('?at=abc&when=range&from=2026-12-20&to=2026-12-01', 390);
  assert.deepEqual(junk, {lat: 30, lon: 0, zoom: minZoom(390), when: 'range', from: '2026-12-20', to: '2026-12-01', layers: [], mode: 'map', topic: '', eagle: false, story: null, moment: ''});
  assert.equal(readView('?at=10,20,99', 390).zoom, 13);
  assert.equal(readView('?at=89,200,3', 390).lat, 85.0511);
  assert.equal(readView('?at=89,200,3', 390).lon, 180);
  assert.deepEqual(readView('?when=forever&story=0&from=12/20/2026', 390), {lat: 30, lon: 0, zoom: minZoom(390), when: 'week', from: '', to: '',
    layers: [], mode: 'map', topic: '', eagle: false, story: null, moment: ''});
  for (const tidy of ['?at=37.3382,-121.8863,11.0&when=today&layers=quakes&story=42', '?at=30.0000,0.0000,0.6&when=week',
    '?at=40.7128,-74.0060,9.5&when=range&from=2026-12-01&to=2026-12-20&layers=quakes,alerts'])
    assert.equal(viewSearch(readView(tidy, 390)), tidy);
});

test('groupMarks: marks that would overlap on screen become one numbered group', () => {
  const at = ([lat, lon], key) => { const [x, y] = project(lat, lon); return {x, y, key}; };
  const busy = Array.from({length: 45}, (_, i) => at(DC, 'dc' + i));
  const groups = groupMarks(busy, scaleAt(4));
  assert.equal(groups.length, 1);
  assert.equal(groups[0].keys.length, 45);
  const two = groupMarks([at(SAN_JOSE, 'sj'), at(LOS_ANGELES, 'la')], scaleAt(4));
  assert.deepEqual(two.map(g => g.keys), [['sj'], ['la']]);
  const close = groupMarks([at(SAN_JOSE, 'sj'), at(OAKLAND, 'oak')], scaleAt(4));
  assert.equal(close.length, 1, 'neighbors share a group far out');
  assert.equal(groupMarks([at(SAN_JOSE, 'sj'), at(OAKLAND, 'oak')], scaleAt(10)).length, 2, 'and split when zoomed in');
});

test('isMappable: a story can go on the map when one of its places is a real place', () => {
  assert.equal(isMappable(['Online']), false);
  assert.equal(isMappable(['Online', 'Ohio']), true);
  assert.equal(isMappable(['United States']), false);
  assert.equal(isMappable(['Nationwide (US)', 'Worldwide']), false);
  assert.equal(isMappable([]), false);
  assert.equal(isMappable(undefined), false);
});

// ---- The web behind the map ----
import {webLines, webStep} from '../public/mapview.js';

test('webLines: meridians and parallels every step degrees, as one path in map units', () => {
  const d = webLines(30);
  assert.match(d, /^M/);
  const meridians = (d.match(/V/g) || []).length, parallels = (d.match(/H/g) || []).length;
  assert.equal(meridians, 13, '-180 to 180 every 30°');
  assert.equal(parallels, 5, '-60 to 60 every 30° (the map stops at 85°)');
  assert.ok(!/NaN|Infinity/.test(webLines(1)));
  assert.equal((webLines(1).match(/V/g) || []).length, 361);
});

test('webStep: a coarser web far out, a finer one close in', () => {
  assert.equal(webStep(0), 30);
  assert.equal(webStep(3), 15);
  assert.equal(webStep(5), 5);
  assert.equal(webStep(8), 1);
  assert.equal(webStep(12), 0.25);
});

test('LAYERS: Power & money is a layer the address can turn on', () => {
  assert.deepEqual(LAYERS, ['quakes', 'alerts', 'power']);
  assert.deepEqual(readView('?layers=power,junk,quakes', 1000).layers, ['power', 'quakes']);
});

// ---- The space-web map: topics, regions, the scale bar, the address ----
import {TOPICS, CHIP_TOPICS, OTHER_TOPIC, topicOf, mainTopic, REGIONS, scaleBar} from '../public/mapview.js';
import {CATEGORIES} from '../draftrules.js';

test('TOPICS: every tag in exactly one of the 9 topics; the 4 chips; an unknown tag is "other"', () => {
  assert.deepEqual(TOPICS.map(t => t.id), ['world', 'economy', 'security', 'transit', 'government', 'law', 'disasters', 'health', 'culture']);
  for (const tag of Object.keys(CATEGORIES)) assert.equal(TOPICS.filter(t => t.tags.includes(tag)).length, 1, tag);
  assert.equal(TOPICS.reduce((n, t) => n + t.tags.length, 0), Object.keys(CATEGORIES).length, 'no tag that isn\'t real');
  assert.deepEqual(CHIP_TOPICS, ['world', 'economy', 'security', 'transit']);
  assert.ok(TOPICS.every(t => t.label && t.icon));
  assert.equal(topicOf('Money'), 'economy');
  assert.equal(topicOf('CA Traffic & Transit'), 'transit');
  assert.equal(topicOf('Nonsense'), OTHER_TOPIC);
  assert.equal(topicOf(undefined), 'other');
  assert.equal(mainTopic(['Law', 'Money', 'Money']), 'economy');
  assert.equal(mainTopic(['Law', 'Money']), 'economy', 'a tie goes to the topic listed first');
  assert.equal(mainTopic([]), 'other');
});

test('REGIONS: the region menu, each a box the map fits', () => {
  assert.deepEqual(REGIONS.map(r => r.id), ['california', 'us', 'americas', 'europe', 'middle-east', 'africa', 'asia-pacific']);
  for (const r of REGIONS) {
    const [south, west, north, east] = r.bounds;
    assert.ok(r.label && south < north && west < east && south >= -85 && north <= 85 && west >= -180 && east <= 180, r.id);
  }
});

test('scaleBar: a round distance in kilometers and miles that fits, at any zoom and latitude', () => {
  assert.deepEqual(scaleBar(0, 0), {km: {n: 10000, px: 64}, mi: {n: 10000, px: 103}});
  assert.deepEqual(scaleBar(13, 60), {km: {n: 1, px: 105}, mi: {n: 0.5, px: 84}});
  for (let zoom = 0; zoom <= 13; zoom++) for (const lat of [0, 37, 60]) {
    const s = scaleBar(zoom, lat);
    for (const unit of ['km', 'mi']) {
      assert.ok(s[unit].px <= 110 && s[unit].px > 110 / 2.5 - 1, `${zoom} ${lat} ${unit}: ${JSON.stringify(s[unit])}`);
      assert.match(String(s[unit].n), /^(1|2|5)(0*)$|^0\.(0*)(1|2|5)$/);
    }
  }
});

test('readView and viewSearch: the mode, the topic and Eagle-Eyed travel in the address; defaults stay out', () => {
  const v = readView('?at=10,20,3&mode=nest&topic=economy&eagle=1', 1000);
  assert.deepEqual([v.mode, v.topic, v.eagle], ['nest', 'economy', true]);
  const junk = readView('?mode=fly&topic=bananas&eagle=yes', 1000);
  assert.deepEqual([junk.mode, junk.topic, junk.eagle], ['map', '', false]);
  assert.equal(viewSearch({...v, when: 'week', layers: [], story: null}), '?at=10.0000,20.0000,3.0&when=week&mode=nest&topic=economy&eagle=1');
  assert.equal(viewSearch({...junk, lat: 10, lon: 20, zoom: 3, when: 'week'}), '?at=10.0000,20.0000,3.0&when=week');
  for (const mode of ['map', 'early', 'feather', 'nest']) assert.equal(readView(viewSearch({...v, mode}), 1000).mode, mode);
});

// ---- Arcs (space-web part 2, Task 8): a gentle curve between two places, bowing to the left of the way it goes ----
import {arcPath} from '../public/mapview.js';

test('arcPath: a quadratic curve whose bend point is bend × the length to the left of the middle', () => {
  assert.equal(arcPath([0, 0], [100, 0]), 'M0 0Q50 -18 100 0', 'going east, it bows north (up on screen)');
  assert.equal(arcPath([100, 0], [0, 0]), 'M100 0Q50 18 0 0', 'going west, it bows south');
  assert.equal(arcPath([0, 0], [0, 200], 0.25), 'M0 0Q50 100 0 200');
  const [, x1, y1, cx, cy, x2, y2] = /^M(-?\d+) (-?\d+)Q(-?\d+) (-?\d+) (-?\d+) (-?\d+)$/.exec(arcPath([10, 20], [310, 420])).map(Number);
  const mid = [(x1 + x2) / 2, (y1 + y2) / 2], len = Math.hypot(x2 - x1, y2 - y1);
  assert.ok(Math.abs(Math.hypot(cx - mid[0], cy - mid[1]) - 0.18 * len) <= 1, 'the bend is 18% of the length');
});

// Wise Old Owl (History on the map): the mode and the moment picked stay in the address, so /history's place links work.
test('readView and viewSearch: Wise Old Owl and a history moment in the address', () => {
  assert.ok(MODES.includes('owl'));
  const v = readView('?at=41.6,-112.5,6&mode=owl&moment=usa-1869-railroad', 1280);
  assert.deepEqual([v.mode, v.moment], ['owl', 'usa-1869-railroad']);
  assert.equal(readView('?mode=owl&moment=<script>', 1280).moment, '');
  assert.match(viewSearch({...v}), /&mode=owl&moment=usa-1869-railroad$/);
  assert.doesNotMatch(viewSearch({...v, moment: ''}), /moment/);
});
