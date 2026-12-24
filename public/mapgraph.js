// The node graph (the space-web map's part 3): the Connections page's names as nodes and its links as lines, laid out
// by a seeded force layout (the same picture every time) and drawn as SVG the page can move and zoom. Plain browser
// JavaScript, no outside code; the layout is pure, so it is tested in Node.

// A small seeded random number generator (mulberry32), so the layout is the same on every device.
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// One group of linked names laid out on its own: springs pull linked names together, every pair pushes apart, a pull
// keeps loose names near the middle, and the moves cool down. n names, links [[a, b]] by index → [xs, ys].
function forceLayout(n, links, random, iterations) {
  const x = Array.from({length: n}, () => 100 + random() * 800), y = Array.from({length: n}, () => 100 + random() * 800);
  if (n === 1) return [[500], [500]];
  const k = Math.sqrt(1000 * 1000 / n) * 0.55;
  for (let step = 0; step < iterations; step++) {
    const heat = 60 * (1 - step / iterations) + 1, dx = new Array(n).fill(0), dy = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      let ox = x[i] - x[j], oy = y[i] - y[j], d = Math.hypot(ox, oy);
      if (d < 0.01) { ox = random() - 0.5; oy = random() - 0.5; d = Math.hypot(ox, oy); }
      const push = k * k / d / d;
      dx[i] += ox * push; dy[i] += oy * push; dx[j] -= ox * push; dy[j] -= oy * push;
    }
    for (const [a, b] of links) {
      const ox = x[a] - x[b], oy = y[a] - y[b], d = Math.hypot(ox, oy) || 0.01, pull = d / k;
      dx[a] -= ox * pull; dy[a] -= oy * pull; dx[b] += ox * pull; dy[b] += oy * pull;
    }
    for (let i = 0; i < n; i++) {
      dx[i] += (500 - x[i]) * 0.05; dy[i] += (500 - y[i]) * 0.05;
      const d = Math.hypot(dx[i], dy[i]) || 1, move = Math.min(d, heat);
      x[i] += dx[i] / d * move; y[i] += dy[i] / d * move;
    }
  }
  return [x, y];
}
// nodes [{id}], edges [{from, to}] → Map(id → [x, y]) inside 80…920. Each group of linked names is laid out on its
// own (forceLayout), the groups are packed in rows, biggest first, each in a square sized by how many names it has,
// and the whole is fitted into the square keeping its shape. The same picture every time for the same input.
export function graphLayout(nodes, edges, {iterations = 300, seed = 1} = {}) {
  const out = new Map(), n = nodes.length;
  if (!n) return out;
  if (n === 1) return out.set(nodes[0].id, [500, 500]);
  const random = seeded(seed), index = new Map(nodes.map((node, i) => [node.id, i]));
  const links = edges.map(e => [index.get(e.from), index.get(e.to)]).filter(([a, b]) => a !== undefined && b !== undefined && a !== b);
  // The groups: names joined by links (union-find), biggest first, then in the names' order.
  const root = nodes.map((_, i) => i), find = i => (root[i] === i ? i : (root[i] = find(root[i])));
  for (const [a, b] of links) root[find(a)] = find(b);
  const groups = new Map();
  nodes.forEach((_, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); });
  const list = [...groups.values()].sort((a, b) => b.length - a.length || a[0] - b[0]);
  // Rows as wide as the page's box is (about 4 by 3), so the biggest group shares its row.
  const x = new Array(n), y = new Array(n), unit = 1000 / Math.sqrt(n) * 1.1, rowWidth = 1330;
  let cx = 0, cy = 0, rowH = 0;
  for (const members of list) {
    const local = new Map(members.map((m, i) => [m, i]));
    const [gx, gy] = forceLayout(members.length, links.filter(([a]) => local.has(a)).map(([a, b]) => [local.get(a), local.get(b)]), random, iterations);
    const side = Math.max(unit, unit * Math.sqrt(members.length));
    if (cx > 0 && cx + side > rowWidth) { cx = 0; cy += rowH; rowH = 0; }
    // Each group fills its square on both axes (names run sideways, so a tall, narrow group is widened), stretched at
    // most 3 times more one way than the other.
    const minX = Math.min(...gx), minY = Math.min(...gy), spanX = Math.max(...gx) - minX || 1, spanY = Math.max(...gy) - minY || 1;
    const inner = side * 0.72, even = inner / Math.max(spanX, spanY);
    const sx = members.length > 1 ? Math.min(inner / spanX, even * 3) : 0, sy = members.length > 1 ? Math.min(inner / spanY, even * 3) : 0;
    members.forEach((m, i) => {
      x[m] = cx + side / 2 + ((gx[i] - minX) - spanX / 2) * sx;
      y[m] = cy + side / 2 + ((gy[i] - minY) - spanY / 2) * sy;
    });
    cx += side;
    rowH = Math.max(rowH, side);
  }
  // Fitted into 80…920, keeping its shape.
  const minX = Math.min(...x), minY = Math.min(...y), spanX = Math.max(...x) - minX || 1, spanY = Math.max(...y) - minY || 1;
  const fit = 840 / Math.max(spanX, spanY), offX = (840 - spanX * fit) / 2, offY = (840 - spanY * fit) / 2;
  nodes.forEach((node, i) => out.set(node.id, [Math.round(80 + offX + (x[i] - minX) * fit), Math.round(80 + offY + (y[i] - minY) * fit)]));
  return out;
}

// ---- Drawing it ---------------------------------------------------------------------------------------------------
const NS = 'http://www.w3.org/2000/svg';
const svgNode = (tag, attrs = {}, cls = '') => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (cls) n.setAttribute('class', cls);
  return n;
};
// box: the element the graph fills. nodes [{id, name, kind, money}] (money: -1 for none, else the range's place on the
// scale), edges [{from, to, evidence}]; onPick(id) for a tapped name. Drag to move it, the wheel or zoomBy to zoom.
export function createGraph(box, {nodes, edges, label = '', onPick = () => {}}) {
  const at = graphLayout(nodes, edges), radius = n => 9 + 3 * (Number(n.money) + 1);
  const svg = svgNode('svg', {viewBox: '0 0 1000 1000', role: 'img', 'aria-label': label, focusable: 'false'}, 'graph');
  const lines = svgNode('g', {}, 'gedges'), dots = svgNode('g', {}, 'gnodes'), lineOf = [];
  svg.append(lines, dots);
  for (const e of edges) {
    const a = at.get(e.from), b = at.get(e.to);
    if (!a || !b) continue;
    const line = svgNode('line', {x1: a[0], y1: a[1], x2: b[0], y2: b[1]}, 'gedge e-' + e.evidence);
    lineOf.push([e, line]);
    lines.append(line);
  }
  const dotOf = new Map();
  for (const n of nodes) {
    const [x, y] = at.get(n.id), r = radius(n), g = svgNode('g', {transform: `translate(${x} ${y})`, 'data-id': n.id}, 'gnode k-' + (n.kind || 'other'));
    const text = svgNode('text', {y: r + 16, 'text-anchor': 'middle'});
    text.textContent = n.name;
    g.append(svgNode('circle', {r}), text);
    dots.append(g);
    dotOf.set(n.id, g);
  }
  // Moving and zooming: the viewBox follows the pointer and the wheel. It starts around the names, with room for theirs.
  const xs = [...at.values()].map(p => p[0]), ys = [...at.values()].map(p => p[1]);
  const home = xs.length ? [Math.min(...xs) - 110, Math.min(...ys) - 50, Math.max(...xs) - Math.min(...xs) + 220, Math.max(...ys) - Math.min(...ys) + 110] : [0, 0, 1000, 1000];
  let vb = [...home], start = null;
  const apply = () => svg.setAttribute('viewBox', vb.map(v => Math.round(v * 10) / 10).join(' '));
  const per = () => vb[2] / (svg.clientWidth || 1000);
  const zoomAround = (factor, fx = 0.5, fy = 0.5) => {
    const w = Math.max(150, Math.min(2400, vb[2] / factor)), h = w * vb[3] / vb[2];
    vb = [vb[0] + (vb[2] - w) * fx, vb[1] + (vb[3] - h) * fy, w, h];
    apply();
  };
  svg.addEventListener('pointerdown', e => { start = {x: e.clientX, y: e.clientY, vb: [...vb], moved: false, target: e.target}; try { svg.setPointerCapture(e.pointerId); } catch { /* a synthetic tap */ } });
  svg.addEventListener('pointermove', e => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (Math.hypot(dx, dy) > 5) start.moved = true;
    if (start.moved) { vb = [start.vb[0] - dx * per(), start.vb[1] - dy * per(), vb[2], vb[3]]; apply(); }
  });
  svg.addEventListener('pointerup', () => {
    const hit = start && !start.moved && start.target?.closest?.('g.gnode');
    start = null;
    if (hit) onPick(hit.getAttribute('data-id'));
  });
  svg.addEventListener('wheel', e => {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    zoomAround(e.deltaY < 0 ? 1.15 : 1 / 1.15, (e.clientX - r.left) / (r.width || 1), (e.clientY - r.top) / (r.height || 1));
  }, {passive: false});
  apply();
  box.replaceChildren(svg);
  return {
    // The picked name and its lines stand out.
    select(id) {
      for (const [n, g] of dotOf) g.classList.toggle('on', n === id);
      for (const [e, line] of lineOf) line.classList.toggle('on', e.from === id || e.to === id);
    },
    zoomBy(step) { zoomAround(step > 0 ? 1.4 : 1 / 1.4); },
    destroy() { box.replaceChildren(); },
  };
}

