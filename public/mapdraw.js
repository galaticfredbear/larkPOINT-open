// The Map tab's drawing: one SVG map LarkPoint draws itself from its own outline files in /mapdata/ (made by
// tools/mapdata.mjs from public-domain sources), moved by dragging, pinching, the scroll wheel, double-clicking and the
// keyboard. No map library and no outside requests. The page (public/app.js) gives it the stories and layers and shows
// what a reader picks; the math is in mapview.js.
import {WORLD, ZOOM_MAX, project, unproject, scaleAt, minZoom, viewBox, fitView, groupMarks, inBox, webLines, webStep, webTier, TOPICS, topicOf, mainTopic, arcPath} from './mapview.js';

// Each topic's icon on its pins (mapview.js TOPICS): line drawings in a 24-unit box, drawn in the topic's color.
export const PIN_ICONS = {
  globe: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  chart: 'M4 20h16M7 17v-4M12 17V9M17 17v-6M5 10l5-4 4 3 5-5',
  shield: 'M12 3l7 3v5c0 5-3 8-7 10c-4-2-7-5-7-10V6zM9 12l2 2 4-4',
  train: 'M7 4h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM5 11h14M8 21l2-4M16 21l-2-4M9 14h.1M15 14h.1',
  capitol: 'M4 20h16M6 20v-7M10 20v-7M14 20v-7M18 20v-7M5 13h14M7 13a5 5 0 0 1 10 0M12 8V4',
  gavel: 'M12 4v15M8 20h8M6 7h12M6 7l-3 6a3 2 0 0 0 6 0zM18 7l-3 6a3 2 0 0 0 6 0z',
  flame: 'M12 3c1 4 5 6 5 11a5 5 0 0 1-10 0c0-3 2-4 2-7c2 1 3 3 3 5c1-2 0-6 0-9z',
  spark: 'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z',
  star: 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6-4.5-4.2 6.1-.7z',
  dot: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8',
};
const iconOf = topic => PIN_ICONS[TOPICS.find(t => t.id === topic)?.icon] || PIN_ICONS.dot;
const LABELS_MAX = 12;

const NS = 'http://www.w3.org/2000/svg';
const COUNTY_ZOOM = 5.5, CITY_ZOOM = 8, SETTLE_MS = 200;
const AREAS = ['county', 'state', 'country'];
// Names on the map, so readers know where they are: each kind between two zooms, when it's this many pixels across.
const LABELS = [['country', 1.5, 5.5, 70], ['state', 3.5, 7.5, 50], ['county', 6.5, 10, 50], ['city', 9.5, 14, 36]];
const CALIFORNIA = (() => { const [x0, y0] = project(42.01, -124.48), [x1, y1] = project(32.53, -114.13); return {x: x0, y: y0, w: x1 - x0, h: y1 - y0}; })();

// Outline files, fetched once per page (the browser's cache keeps them longer).
const files = new Map();
function load(path) {
  if (!files.has(path)) files.set(path, fetch('/mapdata/' + path).then(res => (res.ok ? res.json() : {items: []}))
    .catch(() => { files.delete(path); return {items: []}; }));
  return files.get(path);
}
function node(tag, attrs = {}, cls = '') {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (cls) n.setAttribute('class', cls);
  return n;
}
// The box around an outline's path ("M x y l dx dy ... z", whole map units), for finding what's in view.
function pathBox(d) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, x = 0, y = 0;
  for (const ring of d.split('M').slice(1)) {
    const [start, steps = ''] = ring.replace(/z/g, '').split('l');
    [x, y] = start.trim().split(/\s+/).map(Number);
    const nums = (steps.match(/-?\d+/g) || []).map(Number);
    for (let i = -2; i < nums.length; i += 2) {
      if (i >= 0) { x += nums[i]; y += nums[i + 1]; }
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  return {x: x0, y: y0, w: x1 - x0, h: y1 - y0};
}
const meets = (a, b) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

// box: the element the map fills. view: {lat, lon, zoom}. label: what the map shows, for screen readers.
// onMove(view) after each move settles; onPick(hit) for a tapped mark, area, quake or alert.
// Wise Old Owl's pin icon (24-unit box, like PIN_ICONS): a tall owl body with ear tufts, two big eyes, a beak and a belly feather.
const OWL_ICON = 'M6 9C6 4.5 18 4.5 18 9v6c0 4.2-2.8 6-6 6s-6-1.8-6-6zM6 9L5 4.2l3.6 2.4M18 9l1-4.8-3.6 2.4M11.8 10.2a2.3 2.3 0 1 1-4.6 0a2.3 2.3 0 1 1 4.6 0M16.8 10.2a2.3 2.3 0 1 1-4.6 0a2.3 2.3 0 1 1 4.6 0M12 12.6l-1.1 1.7h2.2zM9.5 17.2q2.5 1.6 5 0';
export function createMap(box, {view = {lat: 30, lon: 0, zoom: 0}, label = '', onMove = () => {}, onPick = () => {}} = {}) {
  const svg = node('svg', {role: 'img', 'aria-label': label, focusable: 'false'}, 'map');
  const layer = cls => svg.appendChild(node('g', {}, cls));
  const web = layer('web'), glow = layer('glow'), land = layer('land'), states = layer('states'), counties = layer('counties'),
    cities = layer('cities'), cityweb = layer('cityweb'), glowspots = layer('glowspots'), shade = layer('shade'), names = layer('names'), alerts = layer('alerts'), quakes = layer('quakes'), you = layer('you'), arcs = layer('arcs'), marks = layer('marks'), power = layer('power'), steps = layer('steps'), owls = layer('owls');
  box.replaceChildren(svg);
  box.tabIndex = 0;
  box.classList.add('mapbox');

  let width = box.clientWidth || 320, height = box.clientHeight || 320;
  let [cx, cy] = project(view.lat, view.lon), zoom = view.zoom;
  let stories = {places: [], entries: []}, layers = {quakes: null, alerts: null, power: null}, settleTimer = 0, picked = null, here0 = null;
  let webCities = null;   // the city web (public/mapdata/web.json) in map units: {pts: [[x, y, tier]], edges}
  let topicShown = '';    // setTopic: only this topic's stories (mapview.js TOPICS id), or all
  let markRects = [];     // where the pins and their labels are on screen, so the map's own names stay clear of them
  let arcList = [];       // setArcs: [{from: [lat, lon], to: [lat, lon], cls, dir, label}]
  let glowAt = [];        // setGlow: the places (map units) the city web lights up around
  let stepList = [];      // setNumbers: [{lat, lon, n}], Early Bird's numbered steps
  let owlList = [], owlOn = '';   // setHistory / pickOwl: Wise Old Owl's History moments, and the one picked
  const shownEntries = () => (topicShown ? stories.entries.filter(e => topicOf(e.tag) === topicShown) : stories.entries);
  const outlines = {countries: new Map(), states: new Map(), counties: new Map(), cities: new Map()};   // id → {d, box, name, lx, ly}
  const loadedCounties = new Set();
  let citiesDrawn = false;

  // ---- Where the map is -------------------------------------------------------------------------------------------
  const scale = () => scaleAt(zoom);
  const here = () => { const [lat, lon] = unproject(cx, cy); return {lat, lon, zoom}; };
  const currentBox = () => viewBox(here(), width, height);
  function clampView() {
    zoom = Math.max(minZoom(width), Math.min(ZOOM_MAX, zoom));
    const w = width / scale(), h = height / scale();
    cx = w >= WORLD ? WORLD / 2 : Math.max(w / 2, Math.min(WORLD - w / 2, cx));
    cy = h >= WORLD ? WORLD / 2 : Math.max(h / 2, Math.min(WORLD - h / 2, cy));
  }
  function apply() {
    clampView();
    const b = currentBox();
    svg.setAttribute('viewBox', `${b.x} ${b.y} ${b.w} ${b.h}`);
    svg.classList.toggle('show-counties', zoom >= COUNTY_ZOOM);
    svg.classList.toggle('show-cities', zoom >= CITY_ZOOM);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, SETTLE_MS);
  }
  // Zoom by step (1 doubles), keeping the map point under screen point (px, py) where it is.
  function zoomAround(step, px = width / 2, py = height / 2) {
    const s0 = scale(), mx = cx + (px - width / 2) / s0, my = cy + (py - height / 2) / s0;
    zoom = Math.max(minZoom(width), Math.min(ZOOM_MAX, zoom + step));
    const s1 = scale();
    cx = mx - (px - width / 2) / s1;
    cy = my - (py - height / 2) / s1;
    apply();
  }
  const panBy = (dx, dy) => { cx -= dx / scale(); cy -= dy / scale(); apply(); };

  // ---- Drawing ------------------------------------------------------------------------------------------------------
  function outlinePaths(group, items, cls, keep) {
    const frag = document.createDocumentFragment();
    for (const item of items) {
      frag.appendChild(node('path', {d: item.d, 'data-geo': item.id}, cls));
      if (keep) keep.set(item.id, {d: item.d, box: pathBox(item.d), name: item.name, lx: item.lx, ly: item.ly});
    }
    group.appendChild(frag);
  }
  // What's tied to a place on screen (marks, quakes) is drawn in screen pixels: moved to its point, shrunk by the zoom.
  const pinned = (x, y, cls, attrs = {}) => node('g', {...attrs, transform: `translate(${x} ${y}) scale(${1 / scale()})`}, cls);

  // Round pins, ringed and drawn in their topic's color: a city's pin, an exact place's with a pointer, an area's with a
  // dashed ring (its shading shows the area), and one pin with the number for stories close together; the biggest get
  // their place's name under them, never on top of another name.
  function drawMarks() {
    const count = new Map(), tags = new Map();
    for (const e of shownEntries()) for (const i of e.places) {
      count.set(i, (count.get(i) || 0) + 1);
      tags.set(i, [...(tags.get(i) || []), e.tag]);
    }
    const items = [];
    for (const [i, n] of count) {
      const p = stories.places[i];
      if (!p || p.lat === null || p.lat === undefined || !['site', 'city', ...AREAS].includes(p.level)) continue;
      const [x, y] = project(p.lat, p.lon);
      items.push({x, y, key: i, n});
    }
    const groups = groupMarks(items, scale()), s = scale();
    const frag = document.createDocumentFragment(), b = currentBox(), taken = [], rects = [];
    const shown = groups.filter(g => inBox(g.x, g.y, {x: b.x - b.w * 0.1, y: b.y - b.h * 0.1, w: b.w * 1.2, h: b.h * 1.2}))
      .map(g => ({...g, n: g.keys.reduce((sum, k) => sum + count.get(k), 0)})).sort((x, y) => y.n - x.n);
    for (const g of shown) {
      const only = g.keys.length === 1 ? stories.places[g.keys[0]] : null, n = g.n;
      const kind = !only ? 'group' : only.level === 'site' ? 'site' : only.level === 'city' ? 'city' : 'area';
      const topic = mainTopic(g.keys.flatMap(k => tags.get(k) || []));
      const mark = pinned(g.x, g.y, `mark pin ${kind} t-${topic}`, {'data-pick': 'group', 'data-keys': g.keys.join(',')});
      const r = kind === 'group' ? Math.min(20, 13 + Math.log2(n) * 1.6) : 13;
      if (kind === 'site') mark.appendChild(node('path', {d: 'M-5 10L0 20L5 10Z'}, 'tail'));
      mark.appendChild(node('circle', {r}, 'ring'));
      const text = (attrs, cls, value) => { const t = node('text', {'dominant-baseline': 'central', 'text-anchor': 'middle', ...attrs}, cls); t.textContent = value; return t; };
      if (kind === 'group') mark.appendChild(text({}, 'count', String(n)));
      else {
        mark.appendChild(node('path', {d: iconOf(topic), transform: 'translate(-9 -9) scale(.75)'}, 'icon'));
        if (n > 1) { mark.appendChild(node('circle', {cx: 11, cy: -11, r: 7.5}, 'badge')); mark.appendChild(text({x: 11, y: -11}, 'badgen', String(n))); }
      }
      // The place's name (whole when short, "Washington, D.C.", else its first part, "Fresno" for "Fresno, California"),
      // for the biggest pins that have room.
      const main = g.keys.reduce((best, k) => (count.get(k) > count.get(best) ? k : best), g.keys[0]), full = String(stories.places[main]?.name || '').trim();
      const name = full.length <= 16 ? full : full.split(',')[0].trim(), below = r + (kind === 'site' ? 18 : 11);
      const x = (g.x - b.x) * s, y = (g.y - b.y) * s;
      rects.push([x - r - 4, y - r - 4, x + r + 4, y + r + (kind === 'site' ? 12 : 4)]);
      if (name && taken.length < LABELS_MAX) {
        const w = name.length * 6.4 + 8, rect = [x - w / 2, y + below - 8, x + w / 2, y + below + 8];
        if (!taken.some(q => rect[0] < q[2] && q[0] < rect[2] && rect[1] < q[3] && q[1] < rect[3])) {
          taken.push(rect);
          rects.push(rect);
          mark.appendChild(text({y: below}, 'pinlabel', name));
        }
      }
      if (picked && picked === g.keys.join(',')) mark.classList.add('on');
      frag.appendChild(mark);
    }
    marks.replaceChildren(frag);
    markRects = rects;
  }
  function drawQuakes() {
    const frag = document.createDocumentFragment();
    for (const row of layers.quakes || []) {
      const [, , mag, lat, lon] = row, [x, y] = project(lat, lon);
      const q = pinned(x, y, 'quake', {'data-pick': 'quake', 'data-id': row[0]});
      q.appendChild(node('circle', {r: Math.max(2.5, Math.min(16, 1.5 ** mag))}));
      frag.appendChild(q);
    }
    quakes.replaceChildren(frag);
  }
  // Power & money: a diamond just up and right of each place (so it peeks out beside a story mark there), with how many
  // links happened there; places that would overlap share one.
  function drawPower() {
    const items = layers.power || [], frag = document.createDocumentFragment();
    const points = items.map((item, key) => { const [x, y] = project(item.lat, item.lon); return {x, y, key}; });
    for (const g of groupMarks(points, scale(), 30)) {
      const n = g.keys.reduce((sum, k) => sum + items[k].links.length, 0);
      const record = g.keys.some(k => items[k].record);
      const mark = pinned(g.x, g.y, record ? 'powermark e-record' : 'powermark', {'data-pick': 'power', 'data-keys': g.keys.join(',')});
      mark.appendChild(node('path', {d: 'M15-27L27-15L15-3L3-15Z'}));
      if (n > 1) {
        const text = node('text', {x: 15, y: -15, 'dominant-baseline': 'central', 'text-anchor': 'middle'});
        text.textContent = String(n);
        mark.appendChild(text);
      }
      frag.appendChild(mark);
    }
    power.replaceChildren(frag);
  }
  // Wise Old Owl: one owl pin per place with History moments (nearby ones together), its year or years under it.
  function drawOwls() {
    const frag = document.createDocumentFragment();
    const points = owlList.map((m, key) => { const [x, y] = project(m.at[0], m.at[1]); return {x, y, key}; });
    for (const g of groupMarks(points, scale(), 26)) {
      const list = g.keys.map(k => owlList[k]).sort((a, b) => a.year - b.year), ids = list.map(m => m.id);
      const mark = pinned(g.x, g.y, 'owlmark' + (ids.includes(owlOn) ? ' on' : ''), {'data-pick': 'owl', 'data-ids': ids.join(',')});
      mark.appendChild(node('circle', {r: 13}, 'ring'));
      mark.appendChild(node('path', {d: OWL_ICON, transform: 'translate(-9 -9) scale(.75)'}, 'icon'));
      const years = node('text', {y: 25, 'text-anchor': 'middle'}, 'owlyear');
      years.textContent = list.length > 1 && list[0].year !== list[list.length - 1].year ? `${list[0].year}–${list[list.length - 1].year}` : String(list[0].year);
      mark.appendChild(years);
      if (list.length > 1) {
        mark.appendChild(node('circle', {cx: 11, cy: -11, r: 7}, 'badge'));
        const n = node('text', {x: 11, y: -11, 'text-anchor': 'middle', 'dominant-baseline': 'central'}, 'badgen');
        n.textContent = String(list.length);
        mark.appendChild(n);
      }
      frag.appendChild(mark);
    }
    owls.replaceChildren(frag);
  }
  function drawAlerts() {
    const frag = document.createDocumentFragment();
    for (const row of layers.alerts || []) {
      const cls = 'alert ' + (/Warning$/.test(row.event) ? 'warning' : 'watch');
      if (row.rings) {
        const d = row.rings.map(ring => 'M' + ring.map(([lon, lat]) => project(lat, lon).map(Math.round).join(' ')).join('L') + 'Z').join('');
        frag.appendChild(node('path', {d, 'data-pick': 'alert', 'data-id': row.id}, cls));
      } else {
        const [x, y] = project(row.at[0], row.at[1]);
        const mark = pinned(x, y, cls + ' alertmark', {'data-pick': 'alert', 'data-id': row.id});
        mark.appendChild(node('path', {d: 'M0-9L9 7H-9Z'}));
        frag.appendChild(mark);
      }
    }
    alerts.replaceChildren(frag);
  }
  // The counties, states and countries the stories are placed in, and California cities' own outlines, shaded.
  async function drawShade() {
    const want = new Map();
    for (const e of shownEntries()) for (const i of e.places) {
      const p = stories.places[i];
      if (p && p.geo && (AREAS.includes(p.level) || (p.level === 'city' && p.geo.startsWith('CA-')))) want.set(p.geo, p.level);
    }
    const shapes = [];
    for (const [geo, level] of want) {
      let d = null;
      if (level === 'country') d = outlines.countries.get(geo)?.d;
      else if (level === 'state') d = outlines.states.get(geo)?.d;
      else if (level === 'county') d = (await load(`counties/${geo.split('-')[1]}.json`)).items.find(c => c.id === geo)?.d;
      else d = (await load('ca-cities.json')).items.find(c => c.id === geo)?.d;
      if (d) shapes.push(node('path', {d, 'data-geo': geo, 'data-pick': 'area'}, 'shade ' + level));
    }
    shade.replaceChildren(...shapes);
  }
  // Counties for the states in view, and California's cities, once close enough to see them.
  async function drawDetail() {
    const b = currentBox();
    if (zoom >= COUNTY_ZOOM) {
      for (const [id, s] of outlines.states) {
        if (loadedCounties.has(id) || !meets(s.box, b)) continue;
        loadedCounties.add(id);
        outlinePaths(counties, (await load(`counties/${id.slice(3)}.json`)).items, 'county', outlines.counties);
      }
    }
    if (zoom >= CITY_ZOOM && !citiesDrawn && meets(CALIFORNIA, b)) {
      citiesDrawn = true;
      outlinePaths(cities, (await load('ca-cities.json')).items, 'city', outlines.cities);
    }
    drawNames();
  }
  // The biggest names that fit, none on top of another (names are English, like the stories' places).
  function drawNames() {
    const b = currentBox(), s = scale(), taken = [...markRects], frag = document.createDocumentFragment();
    const wanted = [];
    for (const [kind, from, to, across] of LABELS) {
      if (zoom < from || zoom >= to) continue;
      const list = outlines[{country: 'countries', state: 'states', county: 'counties', city: 'cities'}[kind]];
      for (const [id, o] of list) {
        if (id === 'USA' && zoom >= 3.5) continue;   // its states are named instead
        const size = Math.max(o.box.w, o.box.h) * s;
        if (size >= across && inBox(o.lx, o.ly, b)) wanted.push({o, kind, size});
      }
    }
    wanted.sort((a, b2) => b2.size - a.size);
    for (const {o, kind} of wanted.slice(0, 400)) {
      // Cities' and counties' names sit just under their point, so a ring there doesn't cover them.
      const below = kind === 'city' || kind === 'county' ? 16 : 0;
      const w = o.name.length * 6.6 + 8, x = (o.lx - b.x) * s, y = (o.ly - b.y) * s + below;
      const rect = [x - w / 2, y - 9, x + w / 2, y + 9];
      if (taken.some(r => rect[0] < r[2] && r[0] < rect[2] && rect[1] < r[3] && r[1] < rect[3])) continue;
      taken.push(rect);
      const label = pinned(o.lx, o.ly, 'name ' + kind);
      const text = node('text', {y: below, 'text-anchor': 'middle', 'dominant-baseline': 'central'});
      text.textContent = o.name;
      label.appendChild(text);
      frag.appendChild(label);
      if (taken.length >= 60 + markRects.length) break;
    }
    names.replaceChildren(frag);
  }
  // The city web: dots at real big cities and the lines joining each to its nearest neighbors, more of them as the map
  // zooms in, in two paths (cheap to draw), only what's near the view. Decoration: no city here is a story.
  function drawCityWeb() {
    if (!webCities) return;
    const tier = webTier(zoom), b = currentBox(), near = {x: b.x - b.w * 0.1, y: b.y - b.h * 0.1, w: b.w * 1.2, h: b.h * 1.2};
    const r = Math.round(20 / scale()) / 10, {pts, edges} = webCities;
    // Around a glowing place (Birds of a Feather), the cities within 90 screen pixels and their lines light up.
    const reach = 90 / scale(), lit = (x, y) => glowAt.some(([gx, gy]) => Math.abs(gx - x) <= reach && Math.abs(gy - y) <= reach);
    let dots = '', lines = '', litDots = '', litLines = '';
    for (const [x, y, t] of pts) {
      if (t > tier || !inBox(x, y, near)) continue;
      const dot = `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
      if (glowAt.length && lit(x, y)) litDots += dot; else dots += dot;
    }
    for (let k = 0; k < edges.length; k += 2) {
      const a = pts[edges[k]], c = pts[edges[k + 1]];
      if (!(a[2] <= tier && c[2] <= tier && (inBox(a[0], a[1], near) || inBox(c[0], c[1], near)))) continue;
      const line = `M${a[0]} ${a[1]}L${c[0]} ${c[1]}`;
      if (glowAt.length && (lit(a[0], a[1]) || lit(c[0], c[1]))) litLines += line; else lines += line;
    }
    cityweb.replaceChildren(node('path', {d: lines}, 'citylines'), node('path', {d: dots}, 'citydots'),
      node('path', {d: litLines}, 'citylines lit'), node('path', {d: litDots}, 'citydots lit'));
  }
  // The web of meridians and parallels behind the see-through land, finer as the map zooms in.
  const drawWeb = () => web.replaceChildren(node('path', {d: webLines(webStep(zoom), currentBox())}, 'webline'));
  // Arcs between places (real links only, the page decides which): curves in map units, and for each its arrowhead
  // part way along (when it has a direction) and its words at its middle, in screen pixels.
  function drawArcs() {
    const frag = document.createDocumentFragment(), s = scale();
    for (const a of arcList) {
      const p0 = project(a.from[0], a.from[1]), p2 = project(a.to[0], a.to[1]);
      if (Math.hypot(p2[0] - p0[0], p2[1] - p0[1]) * s < 6) continue;   // the two places are on top of each other here
      const d = arcPath(p0, p2), [, , , cx, cy] = /^M(-?\d+) (-?\d+)Q(-?\d+) (-?\d+)/.exec(d).map(Number);
      const at = t => [(1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * cx + t * t * p2[0], (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * cy + t * t * p2[1]];
      const g = node('g', {}, a.cls || 'arc');
      g.appendChild(node('path', {d}, 'arcline'));
      if (a.dir) {
        const t = 0.62, [x, y] = at(t), dx = 2 * (1 - t) * (cx - p0[0]) + 2 * t * (p2[0] - cx), dy = 2 * (1 - t) * (cy - p0[1]) + 2 * t * (p2[1] - cy);
        const arrow = node('g', {transform: `translate(${x} ${y}) scale(${1 / s}) rotate(${Math.atan2(dy, dx) * 180 / Math.PI})`}, 'arcarrow');
        arrow.appendChild(node('path', {d: 'M-6-4.5L3 0L-6 4.5Z'}));
        g.appendChild(arrow);
      }
      if (a.label) {
        const [x, y] = at(0.5), label = pinned(x, y, 'arclabel'), text = node('text', {'text-anchor': 'middle', 'dominant-baseline': 'central', y: -9});
        text.textContent = a.label;
        label.appendChild(text);
        g.appendChild(label);
      }
      frag.appendChild(g);
    }
    arcs.replaceChildren(frag);
  }
  // Early Bird's step numbers, just up and left of their place (so a pin there stays visible).
  function drawSteps() {
    const frag = document.createDocumentFragment();
    for (const st of stepList) {
      const [x, y] = project(st.lat, st.lon), mark = pinned(x, y, 'stepmark'), w = Math.max(18, String(st.n).length * 7 + 8);
      mark.appendChild(node('rect', {x: -16 - w / 2, y: -25, width: w, height: 18, rx: 9}));
      const text = node('text', {x: -16, y: -16, 'text-anchor': 'middle', 'dominant-baseline': 'central'});
      text.textContent = st.n;
      mark.appendChild(text);
      frag.appendChild(mark);
    }
    steps.replaceChildren(frag);
  }
  // The glowing places themselves: a soft halo at each.
  function drawGlow() {
    const frag = document.createDocumentFragment();
    for (const [x, y] of glowAt) { const spot = pinned(x, y, 'glowspot'); spot.appendChild(node('circle', {r: 34})); frag.appendChild(spot); }
    glowspots.replaceChildren(frag);
  }
  // Near me: the reader's own spot, drawn on their screen only (the page never sends it anywhere).
  function drawYou() {
    if (!here0) { you.replaceChildren(); return; }
    const [x, y] = project(here0[0], here0[1]), dot = pinned(x, y, 'youdot');
    dot.appendChild(node('circle', {r: 14}, 'youhalo'));
    dot.appendChild(node('circle', {r: 6}));
    you.replaceChildren(dot);
  }
  function settle() {
    drawWeb();
    drawCityWeb();
    drawYou();
    drawGlow();
    drawArcs();
    drawSteps();
    drawMarks();
    drawOwls();
    drawQuakes();
    drawAlerts();
    drawPower();
    drawDetail().catch(() => {});
    onMove(here());
  }

  // ---- Moving it ------------------------------------------------------------------------------------------------------
  const pointers = new Map();
  let start = null;
  const local = e => { const r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  svg.addEventListener('pointerdown', e => {
    try { svg.setPointerCapture(e.pointerId); } catch { /* not an active pointer (a synthetic tap): no capture needed */ }
    pointers.set(e.pointerId, local(e));
    start = {at: local(e), moved: false, target: e.target};
  });
  svg.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    const [x, y] = local(e), [px, py] = pointers.get(e.pointerId);
    if (pointers.size === 1) {
      if (start && Math.hypot(x - start.at[0], y - start.at[1]) > 5) start.moved = true;
      if (start?.moved) panBy(x - px, y - py);
    } else if (pointers.size === 2) {
      const [other] = [...pointers].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
      const before = Math.hypot(px - other[0], py - other[1]), after = Math.hypot(x - other[0], y - other[1]);
      if (before > 0 && after > 0) zoomAround(Math.log2(after / before), (x + other[0]) / 2, (y + other[1]) / 2);
      if (start) start.moved = true;
    }
    pointers.set(e.pointerId, [x, y]);
  });
  const lift = e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size || !start) return;
    if (!start.moved) pick(start.target);
    start = null;
  };
  svg.addEventListener('pointerup', lift);
  svg.addEventListener('pointercancel', e => { pointers.delete(e.pointerId); start = null; });
  svg.addEventListener('wheel', e => {
    e.preventDefault();
    const [x, y] = local(e);
    zoomAround(Math.max(-1, Math.min(1, -e.deltaY * (e.deltaMode ? 0.05 : 0.002))), x, y);
  }, {passive: false});
  svg.addEventListener('dblclick', e => { const [x, y] = local(e); zoomAround(1, x, y); });
  box.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const step = {ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1]}[e.key];
    if (step) panBy(step[0] * width / 4, step[1] * height / 4);
    else if (e.key === '+' || e.key === '=') zoomAround(1);
    else if (e.key === '-' || e.key === '_') zoomAround(-1);
    else if (e.key === '0') { zoom = 0; [cx, cy] = [WORLD / 2, WORLD / 2]; apply(); }
    else return;
    e.preventDefault();
  });
  function pick(target) {
    const hit = target?.closest?.('[data-pick]');
    if (!hit) return;
    const kind = hit.getAttribute('data-pick');
    if (kind === 'group') {
      picked = hit.getAttribute('data-keys');
      for (const m of marks.querySelectorAll('.mark.on')) m.classList.remove('on');
      hit.classList.add('on');
      onPick({kind, keys: picked.split(',').map(Number)});
    } else if (kind === 'area') onPick({kind, geo: hit.getAttribute('data-geo')});
    else if (kind === 'quake') onPick({kind, row: (layers.quakes || []).find(r => r[0] === hit.getAttribute('data-id'))});
    else if (kind === 'alert') onPick({kind, row: (layers.alerts || []).find(r => r.id === hit.getAttribute('data-id'))});
    else if (kind === 'power') onPick({kind, keys: hit.getAttribute('data-keys').split(',').map(Number)});
    else if (kind === 'owl') onPick({kind, ids: hit.getAttribute('data-ids').split(',')});
  }

  const resized = () => {
    const w = box.clientWidth, h = box.clientHeight;
    if (w && h && (w !== width || h !== height)) { [width, height] = [w, h]; apply(); }
  };
  const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(resized) : null;
  if (watcher) watcher.observe(box); else window.addEventListener('resize', resized);

  // The world and the states first; everything else when it's needed.
  load('web.json').then(w => {
    webCities = {pts: w.points.map(([lon, lat, tier]) => { const [x, y] = project(lat / 100, lon / 100); return [Math.round(x), Math.round(y), tier]; }), edges: w.edges};
    drawCityWeb();
  }).catch(() => { /* the map without its city web */ });
  Promise.all([load('world.json'), load('us-states.json')]).then(([world, us]) => {
    outlinePaths(glow, world.items, 'glowline');
    outlinePaths(land, world.items, 'country', outlines.countries);
    outlinePaths(states, us.items, 'state', outlines.states);
    return drawShade();
  }).then(settle).catch(() => {});
  apply();

  return {
    view: here,
    setView(next) { [cx, cy] = project(next.lat, next.lon); zoom = next.zoom; apply(); },
    zoomBy: step => zoomAround(step),
    fit(points, maxZoom = 11) { if (points.length) this.setView(fitView(points, width, height, {maxZoom})); },
    // A country's or state's name from the outlines already drawn ("Japan" for JPN), or the id itself.
    nameOf: id => outlines.countries.get(id)?.name || outlines.states.get(id)?.name || id,
    setStories(data) { stories = data || {places: [], entries: []}; picked = null; drawShade().then(settle).catch(() => {}); },
    setLayer(name, items) { layers[name] = items; settle(); },
    setLabel(text) { svg.setAttribute('aria-label', text); },
    setArcs(list) { arcList = Array.isArray(list) ? list : []; drawArcs(); },
    setNumbers(list) { stepList = Array.isArray(list) ? list : []; drawSteps(); },
    // Wise Old Owl: History's moments [{id, year, at: [lat, lon]}], and the one picked.
    setHistory(list) { owlList = (Array.isArray(list) ? list : []).filter(m => Array.isArray(m.at)); drawOwls(); },
    pickOwl(id) { owlOn = id || ''; drawOwls(); },
    setGlow(points) { glowAt = (points || []).map(([lat, lon]) => project(lat, lon)); drawGlow(); drawCityWeb(); },
    setTopic(id) { topicShown = TOPICS.some(t => t.id === id) ? id : ''; picked = null; drawShade().then(settle).catch(() => {}); },
    setYou(lat, lon) { here0 = Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : null; drawYou(); },
    highlight(geo) {
      for (const n of svg.querySelectorAll('.on[data-geo]')) n.classList.remove('on');
      if (geo) for (const n of svg.querySelectorAll(`[data-geo="${geo.replace(/[^A-Z0-9-]/gi, '')}"]`)) n.classList.add('on');
    },
    // The counties, states and countries under the middle of the map.
    areasAtCenter() {
      const r = svg.getBoundingClientRect();
      const under = document.elementsFromPoint ? document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2) : [];
      return [...new Set(under.map(n => n.getAttribute?.('data-geo')).filter(Boolean))];
    },
    destroy() {
      clearTimeout(settleTimer);
      if (watcher) watcher.disconnect(); else window.removeEventListener('resize', resized);
      svg.remove();
    },
  };
}
