// The node graph (public/mapgraph.js): the Connections page's names and links laid out by a seeded force layout, the
// same picture every time.
import test from 'node:test';
import assert from 'node:assert/strict';
import {graphLayout} from '../public/mapgraph.js';
import {connectionsView} from '../connections.js';

const view = connectionsView();
const nodes = view.entities.map(e => ({id: e.id})), edges = view.edges.map(e => ({from: e.from, to: e.to}));

test('graphLayout: the same picture every time, inside 0–1000, no NaN', () => {
  const a = graphLayout(nodes, edges), b = graphLayout(nodes, edges);
  assert.deepEqual([...a], [...b]);
  assert.equal(a.size, nodes.length);
  for (const [id, [x, y]] of a) assert.ok(Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 1000 && y >= 0 && y <= 1000, `${id}: ${x}, ${y}`);
  assert.notDeepEqual([...graphLayout(nodes, edges, {seed: 2})], [...a], 'another seed, another picture');
});

test('graphLayout: names that are linked sit closer together than names that aren\'t', () => {
  const at = graphLayout(nodes, edges), far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const linked = edges.filter(e => at.has(e.from) && at.has(e.to)).map(e => far(at.get(e.from), at.get(e.to)));
  const pairs = new Set(edges.map(e => [e.from, e.to].sort().join('|'))), apart = [];
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    if (!pairs.has([nodes[i].id, nodes[j].id].sort().join('|'))) apart.push(far(at.get(nodes[i].id), at.get(nodes[j].id)));
  }
  const mean = list => list.reduce((s, v) => s + v, 0) / list.length;
  assert.ok(mean(linked) < mean(apart) * 0.7, `linked ${mean(linked).toFixed(0)} vs not ${mean(apart).toFixed(0)}`);
});

test('graphLayout: a link to a name that isn\'t there is left out; one name sits in the middle; none is fine', () => {
  const at = graphLayout([{id: 'a'}, {id: 'b'}], [{from: 'a', to: 'b'}, {from: 'a', to: 'ghost'}]);
  assert.deepEqual([...at.keys()], ['a', 'b']);
  assert.deepEqual(graphLayout([{id: 'solo'}], []).get('solo'), [500, 500]);
  assert.equal(graphLayout([], []).size, 0);
});
