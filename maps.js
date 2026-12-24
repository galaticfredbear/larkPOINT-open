// The Map tab, server side. Every place a story's key facts name ("where", draftrules.js) is matched once against
// LarkPoint's own place lists (public/mapdata/places/, made by tools/mapdata.mjs from Natural Earth and the U.S. Census
// Bureau) and placed only as exactly as we know it: an exact place gets a pin, a city a ring, and a county, state or
// country only that area's shading. The whole U.S. is listed as Nationwide, the Moon and the like as Off Earth, and
// "Online" and the like aren't on the map at all.
import {placeText, shardOf, NOT_A_PLACE, NATION_NAME, mapRange, LEVEL_LABELS} from './public/mapview.js';
import {readFacts} from './draftrules.js';
import {PUBLIC} from './readers.js';
import {lastDays} from './views.js';
import {connectionsView, MAP_WHERE} from './connections.js';
import {oneName} from './names.js';

// The matcher's version: answers kept from an older one are matched again (raise it when the rules or the extra names
// in tools/mapnames.mjs change).
export const MATCHER = 2;   // 2: Washington State, New York State and Starbase (Dec 22)

// The key a place is kept under: as written, trimmed, one space, lower case.
export const placeKey = text => String(text ?? '').trim().replace(/\s+/g, ' ').toLowerCase().slice(0, 100);

// ---- Matching ------------------------------------------------------------------------------------------------------
// A place file's rows by name ([name, qual, kind, lat, lon, geo, rank]), indexed once per file.
const indexes = new WeakMap();
async function named(name, shard) {
  const rows = await shard(shardOf(name));
  let index = indexes.get(rows);
  if (!index) {
    index = new Map();
    for (const r of rows) { const k = placeText(r[0]); if (!index.has(k)) index.set(k, []); index.get(k).push(r); }
    indexes.set(rows, index);
  }
  return index.get(name) || [];
}
// Where a row lies: "US-FL" for a U.S. place or county (its qual is a postal code), "USA" for a state, the country
// (Natural Earth's ADM0_A3) for a world city, '' for a country or a place on no country.
const insideOf = qual => /^[A-Z]{2}$/.test(qual) ? 'US-' + qual : qual || '';
const LEVELS = {site: 'site', city: 'city', county: 'county', state: 'state', country: 'country', space: 'space'};
const placed = (row, label) => ({level: LEVELS[row[2]], lat: row[3], lon: row[4], geo: row[5] || '', inside: row[2] === 'country' ? '' : insideOf(row[1]), label});
const unplaced = (level, label) => ({level, lat: null, lon: null, geo: '', inside: '', label});
const OWN = r => r[6] === -1;   // LarkPoint's own names (tools/mapnames.mjs) win over the public lists'
const biggest = rows => rows.reduce((a, b) => (b[6] > a[6] ? b : a), rows[0]);
// The city a name means on its own: the biggest, if it's big (50,000 people or more) or the only one.
const cityOf = rows => { const cities = rows.filter(r => r[2] === 'city'); const top = cities.length && biggest(cities); return top && (top[6] >= 50000 || cities.length === 1) ? top : null; };
const DISTRICT = /\bdistrict of ([a-z ]+)$/;

// One part alone: "Ohio", "Japan", "Paris", "Northern California", "Eastern District of Texas".
async function alone(text, shard) {
  const rows = await named(text, shard);
  return rows.find(OWN) || rows.find(r => r[2] === 'state') || rows.find(r => r[2] === 'country') || cityOf(rows) ||
    (rows.filter(r => r[2] === 'county').length === 1 ? rows.find(r => r[2] === 'county') : null) ||
    (DISTRICT.test(text) ? (await named(DISTRICT.exec(text)[1].trim(), shard)).find(r => r[2] === 'state') : null) || null;
}
// The last part of "Doral, Florida": a U.S. state, a country, or a city ("Boyle Heights, Los Angeles").
async function around(text, shard) {
  const rows = await named(text, shard);
  return rows.find(r => r[2] === 'state') || rows.find(r => r[2] === 'country') || rows.find(r => OWN(r) && r[2] === 'city') || cityOf(rows);
}
// The first parts inside it: LarkPoint's own names (there, or on no country, like the Strait of Hormuz), then
// cities, then counties, in that state or country.
async function inside(text, area, shard) {
  const qual = area[2] === 'state' ? area[5].slice(3) : area[2] === 'country' ? area[5] : area[1];
  const all = await named(text, shard), rows = all.filter(r => r[1] === qual), cities = rows.filter(r => r[2] === 'city');
  return rows.find(OWN) || all.find(r => OWN(r) && !r[1]) || (cities.length ? biggest(cities) : null) ||
    rows.find(r => r[2] === 'county') || null;
}

// A place as a story's key facts write it: {level, lat, lon, geo, inside, label}. shard(prefix) gives a place file's
// rows. level is site, city, county, state, country (drawn), nation or space (listed), none (not a place) or unknown.
export async function matchPlace(text, shard) {
  const label = String(text ?? '').trim(), key = placeText(label);
  if (!key || NOT_A_PLACE.test(key)) return unplaced('none', label);
  if (NATION_NAME.test(key)) return unplaced('nation', label);
  const nationwide = /^nationwide (.+)$/.exec(key);
  if (nationwide) {
    const country = (await named(nationwide[1], shard)).find(r => r[2] === 'country');
    return country ? placed(country, label) : unplaced('none', label);
  }
  const parts = key.split(', ').filter(Boolean);
  if (parts.length === 1) {
    const row = await alone(key, shard);
    return row ? placed(row, label) : unplaced('unknown', label);
  }
  // "Doral, Florida": Doral inside Florida, or Florida itself (State only) when Doral can't be found.
  const area = await around(parts[parts.length - 1], shard);
  if (!area) {
    const row = await alone(parts[0], shard);
    return row ? placed(row, label) : unplaced('unknown', label);
  }
  for (const part of parts.slice(0, -1)) {
    const row = await inside(part, area, shard);
    if (row) return placed(row, label);
  }
  return placed(area, label);
}

// ---- The map's entries ------------------------------------------------------------------------------------------------
export const DRAWN = ['site', 'city', 'county', 'state', 'country'];
const LISTED = ['nation', 'space'];
export const PLACE_BATCH = 60;   // new places matched in one request at most (the 20-minute job matches more)
export const MAP_EVERY = 600;    // seconds a reader's answer is kept by each copy of the Worker
const MAP_ROWS = 3000;           // stories in one answer at most (30 busy days)
export const MAP_KEPT = 8;       // date ranges kept by each copy of the Worker, the least recently used going first

// Area p (a state, a country, the whole U.S.) holds place q, so q alone is enough: Fresno, not California too.
function within(q, p) {
  const us = q.inside === 'USA' || q.inside.startsWith('US-') || q.geo === 'USA';
  if (p.level === 'nation') return us;
  if (p.level === 'country') return q.inside === p.geo || (p.geo === 'USA' && us);
  if (p.level === 'state') return q.inside === p.geo;
  return false;
}
// The places a story is shown at: its key facts' places, the most exact ones; or California itself for a California
// desk story without key facts (its tag says that much).
function storyPlaces(row, matched) {
  const where = readFacts(row.facts)?.where || [];
  const fromTag = !where.length && row.area === 'ca';
  const all = (fromTag ? ['California'] : where).map(w => matched.get(placeKey(w)))
    .filter(p => p && (DRAWN.includes(p.level) || LISTED.includes(p.level)));
  const list = all.filter((p, i) => all.findIndex(q => q.label === p.label) === i);
  return {list: list.filter(p => !list.some(q => q !== p && within(q, p))), fromTag};
}

// Birds of a Feather (the space-web map): a story's key-facts names without their roles ("Gavin Newsom (governor)" is
// "Gavin Newsom"), in one spelling (names.js), once each, at most 6.
const nameKey = name => name.toLowerCase().replace(/\s+/g, ' ').trim();
export function whoNames(facts) {
  const seen = new Set(), out = [];
  for (const raw of (facts?.who || [])) {
    const name = oneName(String(raw).replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+/g, ' ').trim());
    if (!name || seen.has(nameKey(name))) continue;
    seen.add(nameKey(name));
    out.push(name);
    if (out.length === 6) break;
  }
  return out;
}

// rows: public stories, newest first (id, title, date, category, follows, facts, area); matched: placeKey → place.
// One entry per story and the updates that follow it; places shared by index.
export function mapEntries(rows, matched) {
  const byId = new Map(rows.map(r => [r.id, r]));
  const rootOf = row => {
    const seen = new Set([row.id]);
    let r = row;
    while (r.follows != null && byId.has(r.follows) && !seen.has(r.follows)) { r = byId.get(r.follows); seen.add(r.id); }
    return r;
  };
  const places = [], index = new Map(), chains = new Map(), counts = {stories: rows.length, placed: 0, noPlace: 0};
  for (const row of rows) {
    const {list, fromTag} = storyPlaces(row, matched);
    if (list.some(p => DRAWN.includes(p.level))) counts.placed++;
    else if (!list.length) { counts.noPlace++; continue; }
    const root = rootOf(row);
    let e = chains.get(root.id);
    if (!e) chains.set(root.id, e = {id: root.id, ids: [], title: root.title, date: root.date, tag: root.category, area: root.area || 'us',
      n: 0, latest: null, places: [], fromTag: true});
    e.n++;
    e.ids.push(row.id);
    e.ids.sort((a, b) => a - b);
    if (row.date > e.date) e.date = row.date;
    if (row.id !== root.id && (!e.latest || row.date > e.latest.date || (row.date === e.latest.date && row.id > e.latest.id)))
      e.latest = {id: row.id, title: row.title, date: row.date};
    e.fromTag = e.fromTag && fromTag;
    for (const name of whoNames(readFacts(row.facts))) (e.whoKeys ||= new Map()).set(nameKey(name), name);
    for (const p of list) {
      const k = placeKey(p.label);
      if (!index.has(k)) { index.set(k, places.length); places.push({name: p.label, level: p.level, lat: p.lat, lon: p.lon, geo: p.geo || '', inside: p.inside || ''}); }
      if (!e.places.includes(index.get(k))) e.places.push(index.get(k));
    }
  }
  const entries = [...chains.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id));
  // Each entry's who: the names (as first spelled) that another entry in the range also names. Left out when none.
  const shared = new Map(), spelled = new Map();
  for (const e of entries) for (const [key, name] of e.whoKeys || []) { shared.set(key, (shared.get(key) || 0) + 1); if (!spelled.has(key)) spelled.set(key, name); }
  for (const e of entries) {
    const who = [...(e.whoKeys || new Map()).keys()].filter(key => shared.get(key) > 1).map(key => spelled.get(key));
    delete e.whoKeys;
    if (who.length) e.who = who;
  }
  return {entries, places, counts};
}

// The kept answer for each date range, per copy of the Worker (readers only).
let kept = new Map();
export const forgetMap = () => { kept = new Map(); };

// What each place key matched, from D1 (map_places); new ones, and ones from an older matcher, are matched now (at
// most PLACE_BATCH) and kept. complete is false while some are still waiting.
async function matchedPlaces(env, texts, {t, shard, batch = PLACE_BATCH}) {
  const keys = [...texts.keys()], matched = new Map();
  for (let i = 0; i < keys.length; i += 90) {
    const part = keys.slice(i, i + 90);
    const found = (await env.DB.prepare(`SELECT key,level,lat,lon,geo,inside,label,v FROM map_places WHERE key IN (${part.map(() => '?').join(',')})`)
      .bind(...part).all()).results;
    for (const r of found) matched.set(r.key, r);
  }
  const stale = keys.filter(k => !matched.has(k) || matched.get(k).v < MATCHER), writes = [];
  for (const k of stale.slice(0, batch)) {
    const p = await matchPlace(texts.get(k), shard);
    matched.set(k, {...p, v: MATCHER});
    writes.push(env.DB.prepare(`INSERT INTO map_places(key,level,lat,lon,geo,inside,label,v,matched_at) VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(key) DO UPDATE SET level=excluded.level,lat=excluded.lat,lon=excluded.lon,geo=excluded.geo,inside=excluded.inside,
      label=excluded.label,v=excluded.v,matched_at=excluded.matched_at`).bind(k, p.level, p.lat, p.lon, p.geo, p.inside, p.label, MATCHER, t));
  }
  if (writes.length) await env.DB.batch(writes);
  return {matched, complete: stale.length <= batch};
}

// The public stories of a date range, newest first, and the places their key facts name (key → as first written).
const storyRows = async (env, range) => (await env.DB.prepare(`SELECT s.id,s.title,s.date,s.category,s.follows,s.facts,c.area
  FROM stories s LEFT JOIN categories c ON c.name=s.category WHERE ${PUBLIC} AND s.date BETWEEN ? AND ?
  ORDER BY s.date DESC,s.id DESC LIMIT ${MAP_ROWS}`).bind(range.from, range.to).all()).results;
function placeTexts(rows) {
  const texts = new Map();
  for (const r of rows) {
    const where = readFacts(r.facts)?.where || [];
    for (const w of where.length ? where : r.area === 'ca' ? ['California'] : []) if (!texts.has(placeKey(w))) texts.set(placeKey(w), w);
  }
  return texts;
}

// /api/map: the public stories of a date range, placed. The same for every reader, so each copy of the Worker keeps it
// for MAP_EVERY seconds; an unlocked admin's answer is never kept, and also lists the places nobody could match and
// how many stories have no key facts. shard(prefix) gives a place file's rows (assetShard below).
export async function mapData(env, {when, from, to, admin = false, t, shard}) {
  const range = mapRange({when, from, to}, lastDays(t, 1)[0]);
  const id = range.from + '|' + range.to, hit = kept.get(id);
  if (!admin && hit && t - hit.at < MAP_EVERY && t >= hit.at) {
    kept.delete(id);
    kept.set(id, hit);
    return hit.value;
  }
  const rows = await storyRows(env, range);
  const {matched, complete} = await matchedPlaces(env, placeTexts(rows), {t, shard});
  const value = {...range, ...mapEntries(rows, matched)};
  if (admin) {
    const unknown = new Map();
    for (const r of rows) for (const w of readFacts(r.facts)?.where || []) {
      const p = matched.get(placeKey(w));
      if (p?.level !== 'unknown') continue;
      const u = unknown.get(placeKey(w)) || {name: p.label, n: 0};
      u.n++;
      unknown.set(placeKey(w), u);
    }
    return {...value, admin: {unknown: [...unknown.values()].sort((a, b) => b.n - a.n || (a.name < b.name ? -1 : 1)),
      noFacts: rows.filter(r => !readFacts(r.facts)).length}};
  }
  if (complete) {
    kept.delete(id);
    kept.set(id, {at: t, value});
    while (kept.size > MAP_KEPT) kept.delete(kept.keys().next().value);
  }
  return value;
}

// The place files, read through the Worker's own static files (env.ASSETS) and kept by each copy of the Worker.
const shards = new Map();
export function assetShard(env) {
  return prefix => {
    if (!/^[a-z_]{2}$/.test(prefix)) return Promise.resolve([]);
    if (!shards.has(prefix)) shards.set(prefix, env.ASSETS.fetch(new Request(`https://larkpointnews.com/mapdata/places/${prefix}.json`))
      .then(res => (res.ok ? res.json() : []))
      .catch(() => { shards.delete(prefix); return []; }));
    return shards.get(prefix);
  };
}

// ---- Layers: USGS earthquakes and National Weather Service alerts -----------------------------------------------------
// Fetched by the 20-minute job (worker.js) and kept in D1 (map_layers), so readers' browsers never contact USGS or NWS.
export const QUAKES_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson';
export const ALERTS_URL = 'https://api.weather.gov/alerts/active?status=actual&region_type=land';   // marine zones can't be placed
export const QUAKE_DAYS = 31;    // the past week's feed, kept for the map's 30 days
export const LAYER_EVERY = 300;  // seconds a layer is kept by each copy of the Worker
const ASKING = {'User-Agent': 'LarkPoint (https://larkpointnews.com)'};
const RING_POINTS = 200;
const ALERT_KINDS = /(?:Warning|Watch)$/;   // advisories and statements are left out
const round = (n, places) => Math.round(n * 10 ** places) / 10 ** places;
const mean = list => list.reduce((a, b) => a + b, 0) / list.length;

// Earthquakes as rows [id, time (ms), magnitude, lat, lon, place, depth (km)]: the feed's, over the ones kept (the feed
// wins for the same id), newest first, none older than QUAKE_DAYS.
export function quakesFrom(feed, kept, t) {
  const rows = new Map((kept || []).map(r => [r[0], r]));
  for (const f of feed?.features || []) {
    const [lon, lat, depth] = f?.geometry?.coordinates || [];
    const {mag, place, time} = f?.properties || {};
    if (!f?.id || ![mag, lat, lon, time].every(Number.isFinite)) continue;
    rows.set(f.id, [f.id, time, round(mag, 1), round(lat, 4), round(lon, 4), String(place || '').slice(0, 120), Number.isFinite(depth) ? round(depth, 1) : null]);
  }
  const oldest = t * 1000 - QUAKE_DAYS * 864e5;
  return [...rows.values()].filter(r => r[1] >= oldest).sort((a, b) => b[1] - a[1]);
}
// Warnings and watches active now, each with its shape when NWS gives one (thinned, 3 decimals) and a point: the
// shape's middle, or the middle of its counties (SAME codes are a digit and the county's FIPS code). Ones we can't
// place (marine zones) are left out.
export function alertsFrom(feed, countyPoints) {
  const out = [];
  for (const f of feed?.features || []) {
    const p = f?.properties || {};
    if (!ALERT_KINDS.test(p.event || '')) continue;
    const g = f.geometry, raw = g?.type === 'Polygon' ? g.coordinates : g?.type === 'MultiPolygon' ? g.coordinates.flat() : [];
    const rings = raw.map(ring => {
      const step = Math.ceil(ring.length / RING_POINTS);
      return ring.filter((_, i) => i % step === 0).map(([lon, lat]) => [round(lon, 3), round(lat, 3)]);
    }).filter(ring => ring.length >= 3);
    const counties = (p.geocode?.SAME || []).map(code => countyPoints?.[String(code).slice(1)]).filter(Boolean);
    const at = rings.length ? [round(mean(rings[0].map(q => q[1])), 4), round(mean(rings[0].map(q => q[0])), 4)]
      : counties.length ? [round(mean(counties.map(c => c[0])), 4), round(mean(counties.map(c => c[1])), 4)] : null;
    if (!at) continue;
    out.push({id: String(p.id || f.id || ''), event: p.event, severity: p.severity || '', headline: String(p.headline || '').slice(0, 200),
      area: String(p.areaDesc || '').slice(0, 300), ends: p.ends || p.expires || null, rings: rings.length ? rings : null, at});
  }
  return out;
}

const keptLayer = async (env, name) => {
  const row = await env.DB.prepare('SELECT name,updated_at,data FROM map_layers WHERE name=?').bind(name).first();
  return row ? {updated: row.updated_at, items: JSON.parse(row.data)} : {updated: null, items: []};
};
const storeLayer = (env, name, rows, t) => env.DB.prepare(`INSERT INTO map_layers(name,updated_at,data) VALUES(?,?,?)
  ON CONFLICT(name) DO UPDATE SET updated_at=excluded.updated_at,data=excluded.data`).bind(name, t, JSON.stringify(rows)).run();
async function feedOf(fetch, url, headers) {
  const res = await fetch(url, {headers});
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const feed = await res.json();
  if (!Array.isArray(feed?.features)) throw new Error(`${url} sent no features`);
  return feed;
}

// The 20-minute job: both layers (a feed that fails or sends nonsense leaves its last good copy alone), and up to 100
// new places from the past week matched ahead of readers. points: a promise of county-points.json (countyPoints).
export async function mapLayersRun(env, {t, fetch, points, shard}) {
  const attempt = job => job().then(() => 'ok', () => 'failed');
  const quakes = await attempt(async () => {
    const feed = await feedOf(fetch, QUAKES_URL, ASKING);
    await storeLayer(env, 'quakes', quakesFrom(feed, (await keptLayer(env, 'quakes')).items, t), t);
  });
  const alerts = await attempt(async () => {
    const feed = await feedOf(fetch, ALERTS_URL, {...ASKING, Accept: 'application/geo+json'});
    await storeLayer(env, 'alerts', alertsFrom(feed, await points), t);
  });
  const matched = await attempt(async () => {
    const rows = await storyRows(env, mapRange({}, lastDays(t, 1)[0]));
    await matchedPlaces(env, placeTexts(rows), {t, shard, batch: 100});
  });
  return {quakes, alerts, matched};
}

// /api/maplayer: a layer's kept copy and when it was updated (null before the first run).
let layersKept = new Map();
export const forgetLayers = () => { layersKept = new Map(); };
export async function mapLayer(env, name, t) {
  const hit = layersKept.get(name);
  if (hit && t - hit.at < LAYER_EVERY && t >= hit.at) return hit.value;
  const {updated, items} = await keptLayer(env, name);
  const value = {name, updated, items};
  layersKept.set(name, {at: t, value});
  return value;
}
// ---- The Power & money layer (Dec 22): where the Connections page's links happened, placed from MAP_WHERE
// (connections.js) with the same matcher as stories' key facts. The links live in the code, so each copy of the Worker
// works the layer out once. items: one per place, the busiest first, each with its links (who, what, when, the evidence
// and the chain it's in), for the map's diamonds and their cards. A layer with a place missing (its place file didn't
// load) isn't kept, so the next request works it out again.
let powerKept = null;
export function powerLayer(env, {shard = assetShard(env)} = {}) {
  if (!powerKept) powerKept = buildPower(shard).then(({layer, complete}) => { if (!complete) powerKept = null; return layer; },
    error => { powerKept = null; throw error; });
  return powerKept;
}
async function buildPower(shard) {
  const view = connectionsView(), byId = new Map(view.entities.map(e => [e.id, e.name]));
  const evidence = new Map(view.scales.evidence.map(x => [x.id, x.label]));
  const chainOf = new Map(), places = new Map();
  for (const story of view.stories) for (const id of story.edges) if (!chainOf.has(id)) chainOf.set(id, story);
  let updated = '', complete = true;
  for (const e of view.edges) {
    const chain = chainOf.get(e.id);
    if (!chain) continue;
    for (const name of MAP_WHERE[e.id] || []) {
      const m = await matchPlace(name, shard);
      if (!DRAWN.includes(m.level)) { complete = false; continue; }
      const key = placeKey(name);
      if (!places.has(key)) places.set(key, {name, level: m.level, lat: m.lat, lon: m.lon, geo: m.geo, inside: m.inside, links: []});
      places.get(key).links.push({id: e.id, date: e.date, from: byId.get(e.from) || e.from, to: byId.get(e.to) || e.to, label: e.label,
        type: e.type, evidence: evidence.get(e.evidence) || e.evidence, place: e.place, chain: {id: chain.id, title: chain.title}});
      if (chain.updated > updated) updated = chain.updated;
    }
  }
  const items = [...places.values()].sort((a, b) => b.links.length - a.links.length || a.name.localeCompare(b.name));
  for (const item of items) item.links.sort((a, b) => b.date.localeCompare(a.date));
  // Feathering the Nest (the space-web map): every chain, its links oldest first, each with the layer's places it
  // happened at (indexes into items), for the trail on the map and the chain card.
  const at = new Map([...places.keys()].map(key => [key, items.indexOf(places.get(key))]));
  const kindOf = new Map(view.entities.map(e => [e.id, e.kind])), edgeOf = new Map(view.edges.map(e => [e.id, e]));
  const chains = view.stories.map(story => ({id: story.id, title: story.title, updated: story.updated, summary: story.summary,
    unclear: (story.unclear || []).map(u => u.text),
    links: story.edges.map(id => edgeOf.get(id)).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)).map(e => ({
      id: e.id, date: e.date, from: byId.get(e.from) || e.from, fromKind: kindOf.get(e.from) || '', to: byId.get(e.to) || e.to,
      toKind: kindOf.get(e.to) || '', label: e.label, evidence: e.evidence, money: e.money || null,
      places: (MAP_WHERE[e.id] || []).map(name => at.get(placeKey(name))).filter(i => i !== undefined)}))}));
  const scales = {evidence: view.scales.evidence.map(({id, label}) => ({id, label})), money: view.scales.money.map(({id, label}) => ({id, label}))};
  return {layer: {name: 'power', updated, items, chains, scales}, complete};
}

// county-points.json from the Worker's own static files, kept by each copy of the Worker.
let countyPointsKept = null;
export function countyPoints(env) {
  if (!countyPointsKept) countyPointsKept = env.ASSETS.fetch(new Request('https://larkpointnews.com/mapdata/county-points.json'))
    .then(res => (res.ok ? res.json() : {}))
    .catch(() => { countyPointsKept = null; return {}; });
  return countyPointsKept;
}

// ---- The page as the server sends it (worker.js) ----------------------------------------------------------------------
// For search engines and readers without scripts: the places with the most stories first (at most 40, with how exactly
// each is placed), then the Nationwide ones. The app replaces it with the map.
const escape = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
export function mapMarkup(data, base) {
  if (!data) return `<p>${escape("The list of places isn't available right now. Try again in a few minutes.")}</p>`;
  const story = e => `<li><a href="${escape(base + '/story/' + e.id)}">${escape(e.title)}</a> <span class="meta">${escape(e.date)}</span></li>`;
  const at = new Map();
  for (const e of data.entries) for (const i of e.places) at.set(i, [...(at.get(i) || []), e]);
  const drawn = [...at.entries()].filter(([i]) => DRAWN.includes(data.places[i].level))
    .sort((a, b) => b[1].length - a[1].length || (data.places[a[0]].name < data.places[b[0]].name ? -1 : 1)).slice(0, 40);
  const nation = data.entries.filter(e => e.places.some(i => data.places[i].level === 'nation'));
  const places = drawn.map(([i, list]) => `<li><strong>${escape(data.places[i].name)}</strong> <span class="meta">${escape(LEVEL_LABELS[data.places[i].level])}</span>` +
    `<ul>${list.slice(0, 8).map(story).join('')}</ul></li>`).join('');
  return `<h2>Stories by place, ${escape(data.from)} to ${escape(data.to)}</h2>` +
    (places ? `<ul class="ssr-list">${places}</ul>` : '<p>No stories with a place on the map for these dates yet.</p>') +
    (nation.length ? `<h2>Nationwide</h2><ul class="ssr-list">${nation.slice(0, 20).map(story).join('')}</ul>` : '');
}
