// Power & money connections (/connections, an admin preview): the page's pure helpers, shared by the app (app.js draws
// the page) and the tests. The data comes from GET /api/connections (connections.js): {scales, entities, edges, stories,
// leads}. Nothing here holds data.

// The owner's bird tabs, in order (Dec 15, 2026 names).
export const TABS = [
  {id: 'early', label: 'Early Bird', note: 'The chains, newest first.'},
  {id: 'branches', label: 'Shared Branches', note: 'Who shows up together.'},
  {id: 'flight', label: 'Flight Paths', note: 'Where the money goes, biggest first.'},
  {id: 'eagle', label: 'Eagle-Eyed', note: 'How sure each link is, and what\'s still to check.'},
  {id: 'map', label: 'Bird\'s-Eye View', note: 'The map is open: where the stories happened.'},
];

const kindOf = (data, id) => data.entities.find(e => e.id === id)?.kind;
const newest = (a, b) => String(b.date).localeCompare(String(a.date));
const storyOrder = (a, b) => Number(Boolean(a.template)) - Number(Boolean(b.template)) || String(b.updated).localeCompare(String(a.updated)) || a.title.localeCompare(b.title);

// The links that match the filter bar: either end of the kinds picked (none picked: all), and the money range picked.
export function filterEdges(data, {kinds = [], money = ''} = {}) {
  return data.edges.filter(e => (!kinds.length || kinds.includes(kindOf(data, e.from)) || kinds.includes(kindOf(data, e.to)))
    && (!money || e.money === money));
}
// Early Bird: the chains with at least one matching link, newest first, templates last.
export function filterStories(data, filters = {}) {
  const shown = new Set(filterEdges(data, filters).map(e => e.id));
  return data.stories.filter(s => s.edges.some(id => shown.has(id))).sort(storyOrder);
}
// The drawer: one person or company, every link they're on (newest first), the chains those are in, and who's at
// the other ends. Null for an id that isn't there.
export function entityLinks(data, id) {
  const entity = data.entities.find(e => e.id === id);
  if (!entity) return null;
  const edges = data.edges.filter(e => e.from === id || e.to === id).sort(newest);
  const ids = new Set(edges.map(e => e.id));
  const stories = data.stories.filter(s => s.edges.some(x => ids.has(x))).sort(storyOrder);
  const neighbors = [...new Set(edges.map(e => e.from === id ? e.to : e.from))].map(n => data.entities.find(e => e.id === n)).filter(Boolean);
  return {entity, edges, stories, neighbors};
}
// Shared Branches: everyone on a link, with how many chains and links they're in; real names before templates.
export function sharedBranches(data) {
  return data.entities.map(entity => {
    const links = entityLinks(data, entity.id);
    return {entity, stories: links.stories.length, links: links.edges.length};
  }).filter(r => r.links).sort((a, b) => Number(Boolean(a.entity.example)) - Number(Boolean(b.entity.example))
    || b.stories - a.stories || b.links - a.links || a.entity.name.localeCompare(b.entity.name));
}
// Flight Paths: the links with a money range, biggest range first, then newest.
export function moneyEdges(data, filters = {}) {
  const rank = id => data.scales.money.findIndex(m => m.id === id);
  return filterEdges(data, filters).filter(e => e.money).sort((a, b) => rank(b.money) - rank(a.money) || newest(a, b));
}
// Eagle-Eyed: the matching links in each evidence group, surest group first, newest first within it.
export function evidenceGroups(data, filters = {}) {
  const edges = filterEdges(data, filters);
  return data.scales.evidence.map(({id, label}) => ({id, label, edges: edges.filter(e => e.evidence === id).sort(newest)}));
}
