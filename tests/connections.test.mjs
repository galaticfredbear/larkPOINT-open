// Power & money connections (connections.js): the data's own checks, its scales, and the seed's facts as checked on Dec
// 20, 2026.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CONNECTIONS, connectionsProblems, connectionsView, connectionsLive, connectionsMarkup, CONNECTIONS_DECK} from '../connections.js';

const copy = () => structuredClone(CONNECTIONS);
const edge = (data, id) => data.edges.find(e => e.id === id);

test('connections: the owner\'s scales, word for word', () => {
  const {scales} = CONNECTIONS;
  assert.deepEqual(scales.money.map(m => m.label), ['Under $10K', '$10K–$1M', '$1M–$100M', '$100M–$1B', '$1B+']);
  assert.deepEqual(scales.types, ['Launch Fuel', 'Solo Flight Contract', 'Gavel Gravity', 'Sky Patrol',
    'Tailwind', 'Owl Signal', 'Stardust Donation', 'Orbit Capture', 'Flight Commander',
    'Launch Clearance', 'Nest Buyback', 'Gavel Call', 'Olive Branch', 'Nest Egg Pledge', 'Booster Loan', 'Nest Build', 'Nest Share']);
  assert.deepEqual(scales.evidence.map(e => e.label), ['Public Record / Confirmed', 'Testimony / Internal Docs', 'Alleged / Disputed']);
  assert.deepEqual(scales.kinds.map(k => k.label), ['White House & agencies', 'Congress', 'Judges & law', 'Donors & political groups', 'Companies']);
});

test('connections: the space-bird link types (Dec 21, 2026) each come with what they mean in plain words', () => {
  const {types, typeNotes} = CONNECTIONS.scales;
  assert.deepEqual(Object.keys(typeNotes), types, 'one plain meaning per type, in order');
  assert.match(typeNotes['Stardust Donation'], /political group, not a campaign/);
  assert.match(typeNotes['Orbit Capture'], /One company buys another/);
  assert.match(typeNotes['Flight Commander'], /leads or chairs/);
  assert.deepEqual(connectionsProblems({...copy(), scales: {...copy().scales, typeNotes: {}}}).filter(p => /plain meaning/.test(p)).length, types.length);
});

test('connections: the owner\'s six original types have space-bird names too (Dec 21), each meaning starting with the plain name', () => {
  const {typeNotes} = CONNECTIONS.scales;
  for (const [name, plain] of [['Launch Fuel', 'Campaign donation'], ['Solo Flight Contract', 'Sole-source contract'], ['Gavel Gravity', 'Court ruling'],
    ['Sky Patrol', 'Congressional oversight'], ['Tailwind', 'Lobbying or advice'], ['Owl Signal', 'Whistleblower report or investigation'],
    // Dec 21: the types the chains from our December stories needed.
    ['Launch Clearance', 'Government license or approval'], ['Nest Buyback', 'Lease buyback'], ['Gavel Call', 'Lawsuit'],
    ['Olive Branch', 'Settlement'], ['Nest Egg Pledge', 'Investment pledge'], ['Booster Loan', 'Government loan'], ['Nest Build', 'Government spending'],
    ['Nest Share', 'Ownership stake']])
    assert.ok(typeNotes[name]?.startsWith(plain + ': '), `${name}: ${typeNotes[name]}`);
});

test('connections: the data passes its own checks, and the view carries them', () => {
  assert.deepEqual(connectionsProblems(CONNECTIONS), []);
  const view = connectionsView({admin: true});
  assert.deepEqual(view.problems, []);
  assert.deepEqual(Object.keys(view).sort(), ['admin', 'edges', 'entities', 'images', 'leads', 'problems', 'scales', 'stories']);
  view.edges[0].label = 'changed';
  assert.notEqual(CONNECTIONS.edges[0].label, 'changed', 'a copy, so a request can never change the data');
});

test('connections: each broken piece is named', () => {
  const cases = [
    [d => { edge(d, 'va-cerner-2018').to = 'nobody'; }, /edge va-cerner-2018: unknown entity "nobody"/],
    [d => { edge(d, 'va-cerner-2018').type = 'Bribe'; }, /edge va-cerner-2018: unknown type "Bribe"/],
    [d => { edge(d, 'va-cerner-2018').money = '5-dollars'; }, /edge va-cerner-2018: unknown money range "5-dollars"/],
    [d => { edge(d, 'va-cerner-2018').evidence = 'rumor'; }, /edge va-cerner-2018: unknown evidence "rumor"/],
    [d => { edge(d, 'va-cerner-2018').sources = []; }, /edge va-cerner-2018: no sources/],
    [d => { edge(d, 'va-cerner-2018').sources[0].url = 'http://news.va.gov/x'; }, /edge va-cerner-2018: source 1 isn't an https address/],
    [d => { edge(d, 'va-cerner-2018').sources[0].url = 'https://example.com/x'; }, /edge va-cerner-2018: a real link can't cite example\.com/],
    [d => { edge(d, 'example-ruling').sources[0].url = 'https://news.va.gov/x'; }, /edge example-ruling: a template only cites example\.com/],
    [d => { delete edge(d, 'va-cerner-2018').checked; }, /edge va-cerner-2018: no check date/],
    [d => { const e = edge(d, 'va-oracle-2026'); delete e.confirmedBy; }, /edge va-oracle-2026: "Public Record \/ Confirmed" needs a record source or who confirmed it/],
    [d => { delete d.entities.find(e => e.id === 'ellison').publicRole; }, /entity ellison: a named person needs a public role/],
    [d => { d.entities.find(e => e.id === 'example-judge').name = 'Judge Smith'; }, /entity example-judge: a template's name starts with "Example"/],
    [d => { edge(d, 'va-cerner-2018').summary = 'VA slams Cerner.'; }, /edge va-cerner-2018: loaded wording "slams"/],
    [d => { d.stories[0].edges.push('nothing-here'); }, /story va-health-records: unknown edge "nothing-here"/],
    [d => { d.stories[0].edges.push('example-ruling'); }, /story va-health-records: a real story can't use template edge "example-ruling"/],
    [d => { d.edges.push({...edge(d, 'va-cerner-2018')}); }, /edge va-cerner-2018: the id is used twice/],
    [d => { edge(d, 'ethics-ogles-referral').larkpoint = ['1026']; }, /edge ethics-ogles-referral: LarkPoint story numbers are whole numbers/],
  ];
  for (const [breakIt, expected] of cases) {
    const data = copy();
    breakIt(data);
    const problems = connectionsProblems(data);
    assert.ok(problems.some(p => expected.test(p)), `${expected}: got ${JSON.stringify(problems)}`);
  }
});

test('connections: the VA chain, every real link checked against its sources, records or a party\'s own confirmation for the confirmed ones', () => {
  const va = CONNECTIONS.stories.find(s => s.id === 'va-health-records');
  assert.deepEqual(va.edges, ['kushner-va-2017', 'va-cerner-2017', 'va-cerner-2018', 'oracle-buys-cerner', 'ellison-leads-oracle', 'va-oracle-2026', 'ellison-gift', 'house-va-hearing']);
  for (const e of CONNECTIONS.edges.filter(e => !e.example)) {
    assert.ok(['2026-12-20', '2026-12-21'].includes(e.checked), e.id);
    if (e.evidence === 'record') assert.ok(e.sources.some(s => s.kind === 'record') || e.confirmedBy, e.id);
  }
  assert.equal(edge(CONNECTIONS, 'va-cerner-2018').money, '1b-plus');
  assert.match(edge(CONNECTIONS, 'va-oracle-2026').amount, /about \$27 billion/);
  // The $45 million went to a nonprofit group, not a campaign.
  assert.deepEqual([edge(CONNECTIONS, 'ellison-gift').type, edge(CONNECTIONS, 'ellison-gift').money], ['Stardust Donation', '1m-100m']);
  assert.match(edge(CONNECTIONS, 'ellison-gift').summary, /had nothing to do with VA's contract/, 'his side, too');
  assert.ok(va.unclear.length >= 3 && va.unclear.every(u => u.sources.length), 'every open question has a source');
});

test('connections: Kushner\'s 2017 role, found in one news report (Dec 21), is on the card as Alleged / Disputed, never as fact', () => {
  const k = edge(CONNECTIONS, 'kushner-va-2017');
  assert.deepEqual([k.from, k.to, k.evidence, k.checked], ['kushner', 'va', 'disputed', '2026-12-21']);
  assert.ok(k.sources.every(s => s.kind === 'report'), 'a news report, so not "Public Record / Confirmed"');
  assert.match(k.sources[0].url, /^https:\/\/www\.yahoo\.com\/news\/16b-veterans-health-project-hits-090422146\.html$/);
  assert.match(k.summary, /"partly at the urging of"/, 'in the report\'s own words');
  assert.match(k.basis, /couldn't open a record/);
  assert.ok(CONNECTIONS.entities.find(e => e.id === 'kushner').publicRole);
  assert.ok(!CONNECTIONS.leads.some(l => /Kushner/.test(l.text)), 'no longer waiting in Still to check');
});

// Dec 21, 2026: chains built from LarkPoint's own December stories and their sources, with the official records behind
// them opened where the stories cite one.
const NEWS_CHAINS = ['nvidia-china', 'ogles-ethics', 'offshore-wind-buyout', 'nexstar-tegna', 'tiktok-settlement', 'samsung-texas',
  'hawaii-grid-loan', 'medicaid-freeze', 'state-ag-settlements', 'wlf-crypto', 'actblue-investigation'];
test('connections: nine chains from our December stories, every link pointing back to the LarkPoint stories it came from', () => {
  for (const id of NEWS_CHAINS) {
    const story = CONNECTIONS.stories.find(s => s.id === id);
    assert.ok(story && !story.template, id);
    assert.ok(story.unclear.length >= 1, `${id}: what remains unclear`);
    for (const e of story.edges.map(x => edge(CONNECTIONS, x))) {
      // From our stories (their numbers), or from Congress's own pages, opened on Dec 21 (a record among the sources).
      assert.ok(e.larkpoint?.length || e.sources.some(src => src.kind === 'record') || e.evidence !== 'record', `${e.id}: where it came from`);
      if (e.larkpoint) assert.ok(e.larkpoint.every(n => Number.isInteger(n) && n > 0), `${e.id}: its LarkPoint stories`);
      assert.equal(e.checked, '2026-12-21', e.id);
    }
  }
  // Each side's own words, and accusations kept as accusations.
  const indictment = edge(CONNECTIONS, 'doj-megaspeed-indictment');
  assert.equal(indictment.evidence, 'record');
  assert.ok(indictment.sources.some(s => s.kind === 'record' && s.url.startsWith('https://www.justice.gov/')));
  assert.match(indictment.summary, /merely an accusation/);
  assert.match(indictment.summary, /Megaspeed denies/);
  const subpoena = edge(CONNECTIONS, 'doj-nvidia-subpoena');
  assert.equal(subpoena.evidence, 'disputed', 'unnamed sources');
  assert.match(subpoena.summary, /no evidence that Nvidia or Huang committed any crimes/);
  const ogles = edge(CONNECTIONS, 'ethics-ogles-referral');
  assert.ok(ogles.sources.some(s => s.kind === 'record' && s.url.startsWith('https://ethics.house.gov/')));
  assert.match(ogles.summary, /Fifth Amendment/);
  assert.match(ogles.summary, /pledged the \$320,000/, 'his side, too');
  const buyout = edge(CONNECTIONS, 'interior-rwe-buyout');
  assert.deepEqual([buyout.type, buyout.money], ['Nest Buyback', '1b-plus']);
  assert.match(buyout.summary, /lawful, voluntary agreements/);
  assert.match(edge(CONNECTIONS, 'ca-sues-cms').summary, /fraud and rapid program growth/, 'the federal side');
  // Names that show up in more than one chain are what Shared Branches is for.
  const branches = sharedBranches(connectionsView({admin: true}));
  const of = id => branches.find(r => r.entity.id === id);
  assert.ok(of('ca-ag').stories >= 3, 'California\'s attorney general');
  assert.ok(of('doj').stories >= 2 && of('commerce').stories >= 2 && of('lutnick').stories >= 2);
  // People who aren't public figures stay unnamed: the defendants, and the former Megaspeed executive.
  assert.doesNotMatch(JSON.stringify(CONNECTIONS), /Alice Huang|Shuwei|Shao|Liaw|Ruei-Tsang|Teter/);
});

// Dec 21: findings from Congress, from both parties, each saying who made it, with the other side's answer, and when
// and where it happened.
test('connections: findings from Congress, from both parties, each saying who made it, with the other side\'s answer', () => {
  const e = id => edge(CONNECTIONS, id);
  const nvidia = CONNECTIONS.stories.find(s => s.id === 'nvidia-china').edges;
  for (const id of ['banks-warren-licenses', 'warren-h200-letter', 'warren-lutnick-hearing', 'house-teter-transcript']) assert.ok(nvidia.includes(id), id);
  assert.match(e('banks-warren-licenses').label, /Republican Sen\. Jim Banks/, 'both parties');
  assert.ok(e('banks-warren-licenses').sources.some(s => s.kind === 'record' && s.url.startsWith('https://www.banking.senate.gov/')));
  assert.deepEqual([e('banks-warren-licenses').date, e('warren-h200-letter').date], ['2026-03-24', '2025-12-12']);
  assert.match(e('warren-lutnick-hearing').summary, /"fake news"/, 'his answer');
  assert.match(e('house-teter-transcript').summary, /"did not find any red flags"/);
  // The Trump family's crypto business: Senate Democrats' findings, and the White House's and the president's answers.
  const crypto = CONNECTIONS.stories.find(s => s.id === 'wlf-crypto');
  assert.deepEqual(crypto.edges, ['uae-wlf-stake', 'trump-wlf-income', 'senate-dems-wlf-hearings']);
  assert.match(e('senate-dems-wlf-hearings').summary, /nothing to do with World Liberty Financial/);
  assert.match(e('trump-wlf-income').summary, /My sons are handling that/);
  assert.equal(e('trump-wlf-income').evidence, 'disputed', 'their reading of his disclosure');
  // House Republicans' ActBlue findings, and ActBlue's answer.
  const actblue = e('house-actblue-report');
  assert.equal(actblue.evidence, 'disputed');
  assert.match(actblue.summary, /nothing to see here/);
  assert.ok(CONNECTIONS.stories.find(s => s.id === 'actblue-investigation').edges.includes('house-actblue-report'));
  // When and where.
  assert.match(e('doj-megaspeed-indictment').place, /Southern District of New York/);
  assert.match(e('senate-lutnick-hearing').place, /Senate Banking Committee hearing, Washington, D\.C\./);
  assert.ok(CONNECTIONS.edges.filter(x => !x.example && x.place).length >= 15, 'most links say where');
});

// Pictures of the people and places: only free-to-use ones, kept on LarkPoint itself (the page's security policy allows
// no other sites' pictures), small, each with its credit, license and where it came from.
test('connections: every picture is free to use, credited, small and kept on the site', () => {
  const {images} = CONNECTIONS;
  assert.ok(Object.keys(images).length >= 10);
  for (const [id, img] of Object.entries(images)) {
    assert.equal(img.src, `/connections/img/${id}.webp`, id);
    const bytes = readFile(new URL('../public' + img.src, import.meta.url));
    assert.equal(bytes.subarray(0, 4).toString('latin1') + bytes.subarray(8, 12).toString('latin1'), 'RIFFWEBP', `${id}: a WebP file`);
    assert.ok(bytes.length <= 60000, `${id}: ${bytes.length} bytes`);
    assert.ok(img.alt && img.credit && img.source.startsWith('https://'), id);
    assert.match(img.license, /^(Public domain|CC BY( |-SA )\d\.\d|CC0)/, `${id}: ${img.license}`);
    if (/^CC BY/.test(img.license)) assert.ok(img.licenseUrl?.startsWith('https://creativecommons.org/'), `${id}: a CC license links to its terms`);
    assert.ok(Number.isInteger(img.width) && Number.isInteger(img.height), id);
  }
  // Every picture a name or a chain asks for exists, and every named person with a picture is a public figure.
  for (const e of CONNECTIONS.entities.filter(e => e.image)) assert.ok(images[e.image], `${e.id}: ${e.image}`);
  for (const s of CONNECTIONS.stories.filter(s => s.image)) assert.ok(images[s.image], `${s.id}: ${s.image}`);
  const broken = copy();
  broken.entities.find(e => e.id === 'warren').image = 'nobody';
  broken.images.capitol.license = 'All rights reserved';
  const problems = connectionsProblems(broken);
  assert.ok(problems.some(p => /entity warren: unknown picture "nobody"/.test(p)), problems.join(' | '));
  assert.ok(problems.some(p => /picture capitol: needs a free license/.test(p)), problems.join(' | '));
});

test('connections: the API adds which LarkPoint stories are still on the site, so the page links only to those', async () => {
  const seen = [];
  const db = {prepare: sql => ({bind: (...ids) => ({all: async () => { seen.push({sql, ids}); return {results: [{id: 211, title: 'Jensen Huang tells senators he believes some Nvidia chips are being smuggled'}]}; }})})};
  const view = await connectionsLive(db);
  assert.equal(seen.length, 1, 'one query');
  assert.match(seen[0].sql, /^SELECT s\.id,s\.title FROM stories s WHERE s\.id IN \((\?,)*\?\) AND s\.status='published' AND s\.removed=0 AND s\.expires_at>unixepoch\(\)/);
  const ids = [...new Set(CONNECTIONS.edges.flatMap(e => e.larkpoint || []))];
  assert.deepEqual(seen[0].ids, ids);
  assert.ok(ids.length <= 100, 'D1 binds at most 100 values');
  assert.deepEqual(view.live, [{id: 211, title: 'Jensen Huang tells senators he believes some Nvidia chips are being smuggled'}]);
  assert.deepEqual(view.problems, []);
});

test('connections: claims not checked yet stay off the cards, and private people stay unnamed', () => {
  assert.deepEqual(CONNECTIONS.leads.map(l => l.id), ['example-lead'], 'no real claim waits in this copy');
  const shown = JSON.stringify([CONNECTIONS.entities, CONNECTIONS.edges, CONNECTIONS.stories]);
  assert.doesNotMatch(shown, /6 deaths|six deaths|Madison|Wilson/);
  for (const e of CONNECTIONS.entities.filter(e => e.person)) assert.ok(e.publicRole, e.id);
});

test('connections: two templates, with Example names and example.com sources only', () => {
  const templates = CONNECTIONS.stories.filter(s => s.template);
  assert.deepEqual(templates.map(s => s.id), ['template-judge-company', 'template-member-donor']);
  for (const s of templates) for (const id of s.edges) {
    const e = edge(CONNECTIONS, id);
    assert.ok(e.example, id);
    assert.ok(e.sources.every(src => src.url.startsWith('https://example.com/')), id);
  }
});

// ---- The page's helpers (public/connectionsview.js), on a small made-up set.
import {TABS, filterEdges, filterStories, entityLinks, sharedBranches, moneyEdges, evidenceGroups} from '../public/connectionsview.js';

const mini = () => ({scales: CONNECTIONS.scales,
  entities: [{id: 'a', name: 'Agency A', kind: 'government'}, {id: 'b', name: 'Company B', kind: 'companies'},
    {id: 'c', name: 'Donor C', kind: 'donors'}, {id: 'd', name: 'Committee D', kind: 'congress'}, {id: 'x', name: 'Example X', kind: 'courts', example: true}],
  edges: [
    {id: 'ab', from: 'a', to: 'b', type: 'Solo Flight Contract', money: '1b-plus', evidence: 'record', date: '2020-01-01'},
    {id: 'cb', from: 'c', to: 'b', type: 'Flight Commander', money: null, evidence: 'record', date: '2021-01-01'},
    {id: 'cd', from: 'c', to: 'd', type: 'Launch Fuel', money: '10k-1m', evidence: 'testimony', date: '2022-01-01'},
    {id: 'db', from: 'd', to: 'b', type: 'Sky Patrol', money: null, evidence: 'disputed', date: '2023-01-01'},
    {id: 'xb', from: 'x', to: 'b', type: 'Gavel Gravity', money: '100m-1b', evidence: 'record', date: '2024-01-01', example: true}],
  stories: [
    {id: 'old', title: 'Old', updated: '2025-01-01', edges: ['ab', 'cb']},
    {id: 'new', title: 'New', updated: '2026-01-01', edges: ['cd', 'db']},
    {id: 'tpl', title: 'Template', updated: '2026-06-01', edges: ['xb'], template: true}],
  leads: []});

test('connections page: the five bird tabs, in the owner\'s order', () => {
  assert.deepEqual(TABS.map(t => t.label), ['Early Bird', 'Shared Branches', 'Flight Paths', 'Eagle-Eyed', 'Bird\'s-Eye View']);
  assert.ok(TABS.every(t => t.id && t.note));
});

test('connections page: filters by who\'s involved (either end) and by money range', () => {
  const ids = f => filterEdges(mini(), f).map(e => e.id);
  assert.deepEqual(ids({}), ['ab', 'cb', 'cd', 'db', 'xb']);
  assert.deepEqual(ids({kinds: ['congress']}), ['cd', 'db']);
  assert.deepEqual(ids({kinds: ['government', 'donors']}), ['ab', 'cb', 'cd']);
  assert.deepEqual(ids({money: '1b-plus'}), ['ab']);
  assert.deepEqual(ids({kinds: ['congress'], money: '1b-plus'}), [], 'nothing matches both');
});

test('connections page: Early Bird puts the newest chains first and templates last, and drops chains the filter leaves empty', () => {
  assert.deepEqual(filterStories(mini(), {}).map(s => s.id), ['new', 'old', 'tpl']);
  assert.deepEqual(filterStories(mini(), {kinds: ['government']}).map(s => s.id), ['old']);
  assert.deepEqual(filterStories(mini(), {money: '5-dollars'}), []);
});

test('connections page: everything one person or company connects to, for the drawer', () => {
  const b = entityLinks(mini(), 'b');
  assert.equal(b.entity.name, 'Company B');
  assert.deepEqual(b.edges.map(e => e.id), ['xb', 'db', 'cb', 'ab'], 'newest first');
  assert.deepEqual(b.stories.map(s => s.id), ['new', 'old', 'tpl']);
  assert.deepEqual(b.neighbors.map(e => e.id), ['x', 'd', 'c', 'a']);
  assert.equal(entityLinks(mini(), 'nobody'), null);
});

test('connections page: Shared Branches lists who shows up the most, real names before templates', () => {
  assert.deepEqual(sharedBranches(mini()).map(r => [r.entity.id, r.stories, r.links]),
    [['b', 3, 4], ['c', 2, 2], ['d', 1, 2], ['a', 1, 1], ['x', 1, 1]]);
});

test('connections page: Flight Paths shows the money links, biggest range first; Eagle-Eyed groups links by evidence, surest first', () => {
  assert.deepEqual(moneyEdges(mini(), {}).map(e => e.id), ['ab', 'xb', 'cd']);
  assert.deepEqual(evidenceGroups(mini(), {}).map(g => [g.label, g.edges.map(e => e.id)]),
    [['Public Record / Confirmed', ['xb', 'cb', 'ab']], ['Testimony / Internal Docs', ['cd']], ['Alleged / Disputed', ['db']]]);
  assert.deepEqual(evidenceGroups(mini(), {kinds: ['government']}).map(g => g.edges.length), [1, 0, 0]);
});

// ---- The admin-only API and page (worker.js, public/app.js).
import {readFileSync as readFile} from 'node:fs';
const source = file => readFile(new URL('../' + file, import.meta.url), 'utf8');

test('connections: readers get the real chains only; the templates, Still to check and the data\'s problems stay with an unlocked admin', async () => {
  const reader = connectionsView(), admin = connectionsView({admin: true});
  assert.equal(reader.admin, false);
  assert.ok(!reader.stories.some(s => s.template) && !reader.edges.some(e => e.example) && !reader.entities.some(e => e.example));
  assert.deepEqual([reader.leads, reader.problems], [[], []]);
  assert.ok(admin.stories.some(s => s.template) && admin.leads.length === 1);
  assert.equal(reader.stories.length, admin.stories.length - 2);
  // Every reader chain still finds all its links and names.
  for (const story of reader.stories) for (const id of story.edges) {
    const e = reader.edges.find(x => x.id === id);
    assert.ok(e && reader.entities.some(x => x.id === e.from) && reader.entities.some(x => x.id === e.to), `${story.id}: ${id}`);
  }
  const db = {prepare: () => ({bind: () => ({all: async () => ({results: []})})})};
  assert.equal((await connectionsLive(db)).admin, false, 'the API\'s default is the reader view');
});

test('connections server: the API and the page are open to everyone, and the page lists every chain for search engines', () => {
  const worker = source('worker.js');
  assert.match(worker, /'\/api\/connections':'GET'/);
  assert.match(worker, /if\(path==='\/api\/connections'\) return json\(await connectionsLive\(env\.DB,\{admin:Boolean\(session\?\.admin\)\}\)\);/);
  assert.equal(worker.match(/connectionsLive\(/g).length, 1, 'served from that one line only');
  assert.match(worker.match(/\bPAGES = \{[^}]*\}/)[0], /'\/connections':'connections'/);
  assert.match(worker, /if\(view\.kind==='connections'\) \{\n(?:\s*\/\/[^\n]*\n)*\s*const p=await privacy;\n\s*return \{status:200,title:'Power & money connections \| LarkPoint',description:CONNECTIONS_DECK,path:'\/connections'/);
  assert.match(worker, /connectionsMarkup\(connectionsView\(\{admin:p\.admin\}\)\)/);
  assert.match(worker.match(/const pages = \[[^\]]*\]/)[0], /'\/connections'/, 'in the sitemap');
  assert.doesNotMatch(source('public/sw.js').match(/const DATA_PATH = [^\n]*/)[0], /connections/, 'the offline copy keeps no copy of its data');
  // The plain page: every reader chain, escaped, and nothing only an admin sees.
  const html = connectionsMarkup(connectionsView());
  for (const story of connectionsView().stories) assert.ok(html.includes(story.title.replace(/&/g, '&amp;').replace(/'/g, '&#39;')), story.id);
  assert.doesNotMatch(html, /Template|Still to check|<script/);
  const sneaky = connectionsView();
  sneaky.stories = [{...sneaky.stories[0], title: '<script>alert(1)</script>'}];
  assert.match(connectionsMarkup(sneaky), /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.equal(CONNECTIONS_DECK, 'How power and money stories connect: officials, judges, donors and companies, with every link sourced and labeled by how sure it is.');
});

test('connections app: its own address and page, in the reader\'s language, linked from the menu and the footer for everyone', () => {
  const app = source('public/app.js');
  const address = new RegExp(app.match(/\bPAGE_ADDRESS = (\/\^.*?\$\/)[;,]/)[1].slice(1, -1));
  assert.equal('/connections'.match(address)?.[2], 'connections');
  assert.ok(JSON.parse(app.match(/\bPAGE_VIEWS = (\[[^\]]*\])/)[1].replaceAll("'", '"')).includes('connections'));
  // The helpers load only when the page opens (like bias.js), so the app and its offline copy stay the same size.
  assert.match(app, /\} else if \(route === 'connections'\) \{\n\s+const \[data,view\] = await Promise\.all\(\[api\('connections'\),import\('\/connectionsview\.js'\)\]\);\n\s+if \(version !== routeVersion\) return;\n\s+document\.title = t\('Power & money connections'\) \+ ' \| LarkPoint';\n\s+main\.replaceChildren\(connectionsPage\(data,view\)\);/);
  assert.doesNotMatch(app, /^import [^\n]*connectionsview/m, 'never loaded up front');
  assert.doesNotMatch(source('public/sw.js').match(/SHELL_FILES = \[[^\]]*\]/)[0], /connections/);
  assert.match(app, /item\(t\('RSS feeds'\),'#rss'\),item\(t\('Connections'\),'\/connections'\)\)/);
  assert.match(source('public/index.html'), /<a class="textbtn sm" href="\/connections">Connections<\/a>/);
  assert.ok(app.includes(`t('${CONNECTIONS_DECK}')`), 'the same description as the server\'s page');
});

// A small stand-in for the page's DOM: enough for el, block, link, outLink and button.
class FakeNode {
  constructor(tag, text = '', cls = '') { Object.assign(this, {tag, textContent: text, className: cls, kids: [], attrs: {}, on: {}, open: false, value: ''}); }
  append(...kids) { for (const k of kids) this.kids.push(typeof k === 'string' ? new FakeNode('#text', k) : k); }
  replaceChildren(...kids) { this.kids = []; this.append(...kids); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  getAttribute(name) { return this.attrs[name] ?? null; }
  addEventListener(type, fn) { (this.on[type] ||= []).push(fn); }
  fire(type) { for (const fn of this.on[type] || []) fn({target: this}); }
  showModal() { this.open = true; }
  close() { this.open = false; }
  get text() { return [this.textContent, ...this.kids.map(k => k.text)].filter(Boolean).join(' '); }
  find(test) { return [...(test(this) ? [this] : []), ...this.kids.flatMap(k => k.find(test))]; }
}
const fakeHelpers = {
  el: (tag, text, cls) => new FakeNode(tag, text ?? '', cls || ''),
  block: (parent, ...kids) => { parent.append(...kids.filter(Boolean)); return parent; },
  link: (label, href, cls) => Object.assign(new FakeNode('a', label, cls || ''), {href}),
  outLink: (label, href, cls) => Object.assign(new FakeNode('a', label, cls || ''), {href, target: '_blank'}),
  button: (label, action, cls) => { const b = new FakeNode('button', label, cls || ''); b.addEventListener('click', action); return b; },
};
function drawConnections(data) {
  const app = source('public/app.js');
  const code = app.match(/\/\/ ---- Power & money connections[\s\S]*?\/\/ ---- End of power & money connections\n/)[0];
  const lang = {t: text => text, tf: (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]), storyLang: node => node, locale: () => 'en-US'};
  const make = new Function(...Object.keys(fakeHelpers), ...Object.keys(lang), `${code}; return connectionsPage;`);
  return make(...Object.values(fakeHelpers), ...Object.values(lang))(data, {TABS, filterEdges, filterStories, entityLinks, sharedBranches, moneyEdges, evidenceGroups});
}
const byText = (root, tag, text) => root.find(n => n.tag === tag && n.textContent === text)[0];

test('connections page: the bird tabs, the filter bar and one card per chain, real ones first', () => {
  const page = drawConnections(connectionsView({admin: true}));
  assert.equal(page.find(n => n.tag === 'h1')[0].textContent, 'Power & money connections');
  assert.match(page.text, /You also see the templates and Still to check; readers don't\./, 'an admin');
  assert.doesNotMatch(drawConnections(connectionsView()).text, /You also see the templates|Still to check|Template:/, 'a reader');
  const tabs = page.find(n => n.tag === 'button' && n.className === 'conn-tab');
  assert.deepEqual(tabs.map(b => [b.textContent, b.getAttribute('aria-pressed')]),
    [['Early Bird', 'true'], ['Shared Branches', 'false'], ['Flight Paths', 'false'], ['Eagle-Eyed', 'false'], ['Bird\'s-Eye View', 'false']]);
  assert.deepEqual(page.find(n => n.className === 'conn-kind').map(b => b.textContent), CONNECTIONS.scales.kinds.map(k => k.label));
  assert.deepEqual(page.find(n => n.tag === 'option').map(o => o.textContent), ['Any amount', ...CONNECTIONS.scales.money.map(m => m.label)]);
  const all = page.find(n => n.className.includes('conn-card')), title = c => c.find(n => n.tag === 'h2')[0].textContent;
  assert.deepEqual(all.map(title), filterStories(CONNECTIONS, {}).map(s => s.title), 'one card per chain, in Early Bird\'s order');
  assert.equal(all.length, CONNECTIONS.stories.length);
  assert.deepEqual(all.slice(-2).map(title), ['Template: a judge and a company', 'Template: a member of Congress and a donor'], 'templates last');
  assert.equal(all.filter(c => c.className.includes('conn-template')).length, 2);
  const cards = [all.find(c => title(c) === 'VA\'s health-record contract: Cerner, Oracle and Congress')];
  const rows = cards[0].find(n => n.className === 'conn-row');
  assert.equal(rows.length, 8);
  assert.deepEqual(rows[0].find(n => n.tag === 'button').map(b => b.textContent), ['Jared Kushner', 'Department of Veterans Affairs (VA)']);
  assert.deepEqual(rows[1].find(n => n.tag === 'button').map(b => b.textContent), ['Department of Veterans Affairs (VA)', 'Cerner']);
  assert.match(rows[1].text, /chose Cerner's system and waived open bidding/);
  assert.ok(cards[0].find(n => n.className === 'conn-where').some(p => /VA headquarters, Washington, D\.C\./.test(p.text)), 'where it happened');
  const chipsOf = i => cards[0].find(n => n.className === 'conn-chips')[i].find(n => n.tag === 'span');
  assert.deepEqual(chipsOf(0).map(s => s.textContent), ['Tailwind', 'Alleged / Disputed', '2017']);
  assert.deepEqual(chipsOf(1).map(s => s.textContent), ['Solo Flight Contract', 'Public Record / Confirmed', 'Jun 5, 2017']);
  // A link type's chip says what it means when pointed at.
  assert.equal(chipsOf(0)[0].title, CONNECTIONS.scales.typeNotes['Tailwind']);
  const links = cards[0].find(n => n.tag === 'a');
  assert.ok(links.length >= 10 && links.every(a => a.href.startsWith('https://') && a.target === '_blank'));
  assert.equal(cards[0].find(n => n.className === 'conn-unclear')[0].find(n => n.tag === 'li').length, 3);
  assert.equal(cards[0].find(n => n.className === 'conn-unclear')[0].find(n => n.tag === 'h3')[0].textContent, 'What remains unclear');
});

test('connections page: the filters narrow the chains, and say so when nothing matches', () => {
  const data = connectionsView({admin: true}), page = drawConnections(data);
  const cards = () => page.find(n => n.className.includes('conn-card')).map(c => c.find(n => n.tag === 'h2')[0].textContent);
  const titles = filters => filterStories(data, filters).map(s => s.title);
  const congress = page.find(n => n.className === 'conn-kind' && n.textContent === 'Congress')[0];
  congress.fire('click');
  assert.equal(congress.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(cards(), titles({kinds: ['congress']}));
  assert.ok(cards().includes('Rep. Andy Ogles, his 2022 campaign loan and the House Ethics Committee'));
  assert.ok(!cards().includes('Hawaiian Electric\'s $3 billion federal loan offer'));
  const money = page.find(n => n.tag === 'select')[0];
  money.value = 'under-10k';
  money.fire('change');
  assert.deepEqual(cards(), []);
  assert.match(page.text, /Nothing matches these filters\./);
  congress.fire('click');
  assert.deepEqual(cards(), titles({money: 'under-10k'}));
  assert.deepEqual(cards(), ['Template: a judge and a company']);
});

test('connections page: the other tabs, the drawer and the data\'s own problems', () => {
  const data = connectionsView({admin: true});
  const page = drawConnections(data);
  const tab = label => page.find(n => n.className === 'conn-tab' && n.textContent === label)[0].fire('click');
  tab('Shared Branches');
  assert.match(page.text, /Larry Ellison/);
  tab('Flight Paths');
  assert.deepEqual(page.find(n => n.className === 'conn-row').length, data.edges.filter(e => e.money).length);
  tab('Eagle-Eyed');
  const count = id => data.edges.filter(e => e.evidence === id).length;
  // Headings go h1, then h2 for each group (axe's heading order).
  assert.deepEqual(page.find(n => n.tag === 'h2').map(h => h.textContent).slice(0, 4),
    [`Public Record / Confirmed (${count('record')})`, `Testimony / Internal Docs (${count('testimony')})`, `Alleged / Disputed (${count('disputed')})`, `Still to check (${data.leads.length})`]);
  tab('Bird\'s-Eye View');
  tab('Eagle-Eyed');
  assert.ok(page.find(n => n.tag === 'h2').some(h => h.textContent === 'Link types'), 'a key to the link types');
  assert.match(page.text, /Orbit Capture: One company buys another/);
  tab('Bird\'s-Eye View');
  const real = data.entities.filter(e => !e.example).length;
  assert.match(page.text, /Turn on Power & money there to see where these links happened, when their place is known\./);
  assert.ok(real >= 25, `${real} people, groups and companies`);
  assert.deepEqual(page.find(n => n.tag === 'h2').map(h => h.textContent), ['The map is open']);
  assert.equal(page.find(n => n.tag === 'a' && n.textContent === 'Open the map')[0].href, '/map?layers=power', 'with Power & money on');
  // Any name opens the drawer with everything it connects to.
  tab('Early Bird');
  const ellison = page.find(n => n.tag === 'button' && n.textContent === 'Larry Ellison')[0];
  ellison.fire('click');
  const drawer = page.find(n => n.tag === 'dialog')[0];
  assert.equal(drawer.open, true);
  assert.equal(drawer.find(n => n.tag === 'h2')[0].textContent, 'Larry Ellison');
  assert.match(drawer.text, /Oracle co-founder and chairman/);
  assert.equal(drawer.find(n => n.className === 'conn-row').length, 2);
  assert.match(drawer.text, /VA's health-record contract/);
  byText(drawer, 'button', 'Close').fire('click');
  assert.equal(drawer.open, false);
  // Links to LarkPoint's own stories, only for the ones still on the site.
  const withLive = drawConnections({...data, live: [{id: 211, title: 'Jensen Huang tells senators he believes some Nvidia chips are being smuggled'}]});
  const ours = withLive.find(n => n.tag === 'a' && String(n.href).startsWith('/story/'));
  assert.deepEqual([...new Set(ours.map(a => a.href))], ['/story/211']);
  assert.equal(ours[0].textContent, 'Jensen Huang tells senators he believes some Nvidia chips are being smuggled');
  assert.equal(drawConnections({...data, live: []}).find(n => n.tag === 'a' && String(n.href).startsWith('/story/')).length, 0);
  // Problems in the data show at the top (the tests keep them at none).
  const broken = drawConnections({...data, problems: ['edge x: no sources']});
  assert.match(broken.text, /The data has 1 problem: edge x: no sources/);
});

// Dec 22: the map's Power & money cards link straight to a chain (/connections?chain=<id>; a #chain address would be
// read as one of the app's own views), in the app and the server's page.
test('connections: each chain has an address of its own, and the page goes to it', () => {
  const page = drawConnections(connectionsView());
  for (const story of connectionsView().stories) assert.ok(page.find(n => n.id === 'chain-' + story.id).length, story.id);
  assert.match(source('public/app.js'), /const chain = new URLSearchParams\(location\.search\)\.get\('chain'\);\n\s+if \(\/\^\[a-z0-9-\]\{1,60\}\$\/\.test\(chain \|\| ''\)\) document\.getElementById\('chain-' \+ chain\)\?\.scrollIntoView\(\);/);
  const html = connectionsMarkup(connectionsView());
  assert.match(html, /<h2 id="chain-nvidia-china">/);
});
