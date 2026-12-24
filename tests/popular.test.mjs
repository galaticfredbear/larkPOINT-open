// "Popular right now": the new reader-interest sources (pulse.js) and the Worker's 4-hourly snapshots (popular.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseNewsRss, parseWikiTop, parseBluesky, parseHn, buildPulse, NEWS_FEEDS, wikiTop, OUTLET_FEEDS, NEWS_FEEDS_ENOUGH, parseOutletRss,
  groupOutletStories} from '../pulse.js';
import {popularRun, popularArea, publicPulse, rising, slotOf, SNAPSHOT_EVERY} from '../popular.js';

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const newsItem = (title, source, others = [], at = 'Wed, 09 Dec 2026 22:00:00 GMT') => `<item><title>${title} - ${source}</title><link>https://news.google.com/rss/articles/x</link>` +
  `<pubDate>${at}</pubDate><description>${esc(`<ol><li><a href="https://news.google.com/a" target="_blank">${title}</a>&nbsp;&nbsp;<font color="#6f6f6f">${source}</font></li>` +
  others.map(([t, o]) => `<li><a href="https://news.google.com/b" target="_blank">${t}</a>&nbsp;&nbsp;<font color="#6f6f6f">${o}</font></li>`).join('') + '</ol>')}</description>` +
  `<source url="https://example.com">${source}</source></item>`;
const NEWS = `<rss><channel>${newsItem('House passes a stopgap funding bill to avoid a shutdown', 'AP News', [['Stopgap funding bill clears the House', 'Reuters'], ['House OKs funding bill', 'CNN'], ['Another take', 'AP News']])}` +
  newsItem('Webb telescope may have found moons outside the solar system', 'NASA', [['Webb telescope spots possible exomoons', 'Space.com']]) +
  newsItem('Old story from last week', 'BBC', [], 'Mon, 30 Nov 2026 10:00:00 GMT') + '</channel></rss>';
const NOW = Date.parse('2026-12-10T01:00:00Z');

test('Google News: headline without the outlet, and every outlet Google groups with it, once each', () => {
  const items = parseNewsRss(NEWS);
  assert.equal(items.length, 3);
  assert.equal(items[0].title, 'House passes a stopgap funding bill to avoid a shutdown');
  assert.deepEqual(items[0].outlets, ['AP News', 'Reuters', 'CNN']);
  assert.equal(items[0].related.length, 4);
  assert.equal(items[1].rank, 1);
  assert.deepEqual(parseNewsRss(''), []);
  assert.equal(NEWS_FEEDS.length, 9);
});

test('Wikipedia, Bluesky and Hacker News: only real topics, in their own order', () => {
  const wiki = parseWikiTop({items: [{articles: [{article: 'Main_Page', views: 9e6}, {article: 'Special:Search', views: 8e5}, {article: 'Frank_Miller', views: 233380},
    {article: 'Deaths_in_2026', views: 1e5}, {article: '.xxx', views: 9e4}, {article: 'Wikipedia:Featured_pictures', views: 5e5}, {article: 'Ramayana_(2026_film)', views: 125585}]}]});
  assert.deepEqual(wiki, [{title: 'Frank Miller', views: 233380}, {title: 'Ramayana (2026 film)', views: 125585}]);
  assert.deepEqual(parseWikiTop(null), []);
  assert.equal(wikiTop('2026-12-08'), 'https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia.org/all-access/2026/12/08');
  assert.deepEqual(parseBluesky({topics: [{topic: 'x', displayName: 'US-Israel war with Iran', description: 'Downed drones'}, {nope: 1}]}),
    [{topic: 'US-Israel war with Iran', about: 'Downed drones', rank: 0}]);
  assert.deepEqual(parseHn({hits: [{title: 'Show HN: a thing', points: 120, num_comments: 40}, {points: 5}]}), [{title: 'Show HN: a thing', points: 120, comments: 40}]);
});

test('buildPulse: newsrooms\' stories by outlets, and keywords marked news-backed, mainstream or buzz only', () => {
  const p = buildPulse({news: parseNewsRss(NEWS), trends: [{term: 'government shutdown', traffic: 50000, at: NOW, headlines: []}],
    social: [{topic: 'Webb telescope moons', about: 'Exomoons at last?', rank: 0}], wiki: [{title: 'Jeremiah Smith', views: 90000}],
    hn: [{title: 'Jeremiah Smith fan site', points: 200}], known: [{title: 'House passes stopgap funding bill', date: '2026-12-09'}], now: NOW, hours: 24});
  assert.deepEqual(p.stories.map(s => [s.title.slice(0, 20), s.outlets]), [['House passes a stopg', 3], ['Webb telescope may h', 2]], 'last week\'s story is out');
  assert.equal(p.stories[0].covered, true);
  const k = word => p.keywords.find(x => x.word === word);
  assert.ok(k('stopgap funding')?.newsBacked && !k('stopgap funding').mainstream, 'carried by 3 outlets, but nobody searched or posted it');
  assert.ok(!k('funding bill'), 'one phrase per headline when they overlap');
  assert.ok(k('shutdown')?.mainstream && k('shutdown').searched, 'in 3 outlets and searched: mainstream');
  assert.ok(k('webb telescope')?.mainstream, '2 outlets and trending on Bluesky');
  assert.ok(k('jeremiah smith')?.buzz && !k('jeremiah smith').newsBacked, 'read and posted about, no outlets: buzz only');
  assert.ok(!p.keywords.some(x => x.word === 'webb' || x.word === 'telescope'), 'the phrase stands in for its words');
  assert.ok(Object.keys(p.categories).length > 0);
});

test('rising: new to the top keywords, or up at least 10 places since a day ago', () => {
  const kw = list => ({keywords: list.map(word => ({word}))});
  const before = kw(['a', 'b', 'c', ...Array.from({length: 20}, (_, i) => 'x' + i), 'late']);
  const now = kw(['late', 'a', 'brand new', 'b']);
  assert.deepEqual(rising(now, before).map(k => [k.word, k.was, k.place]), [['late', 24, 1], ['brand new', null, 3]]);
  assert.deepEqual(rising(now, null), []);
  assert.equal(slotOf(4 * 3600 * 10 + 5), 10);
});

// A database with just the snapshot table and the two reader queries.
function fakeDb() {
  const rows = [];
  const stmt = (sql, args = []) => ({
    sql,
    bind: (...a) => stmt(sql, a),
    first: async () => /SELECT 1 FROM popular_snapshots/.test(sql) ? rows.find(r => r.slot === args[0]) ?? null : null,
    all: async () => ({results: /FROM story_views/.test(sql) ? [{id: 1, title: 'Most read story', category: 'Tech'}]
      : /FROM reactions/.test(sql) ? [{id: 2, title: 'Liked story', category: 'Sports'}, {id: 3, title: 'Also liked', category: 'Sports'}, {id: 4, title: 'Liked too', category: 'World'}]
      : /SELECT slot,data FROM popular_snapshots/.test(sql) ? [...rows].sort((a, b) => b.slot - a.slot).slice(0, Number(sql.match(/LIMIT (\d+)/)[1])) : []}),
    run: async () => {
      if (/INSERT OR IGNORE INTO popular_snapshots/.test(sql) && !rows.some(r => r.slot === args[0])) rows.push({slot: args[0], taken_at: args[1], data: args[2]});
      if (/DELETE FROM popular_snapshots/.test(sql)) rows.splice(0, rows.length, ...rows.filter(r => r.taken_at >= args[0]));
      return {meta: {}};
    }});
  // batch() reads the SELECTs and runs the rest, like D1.
  return {rows, prepare: sql => stmt(sql), batch: async list => Promise.all(list.map(st => /^\s*SELECT/.test(st.sql) ? st.all() : st.run()))};
}

test('the 20-minute job takes one snapshot per 4-hour slot, keeps 14 days, and reads every source politely', async () => {
  const db = fakeDb();
  const asked = [];
  const fetchFn = async (url, init) => {
    asked.push({url, agent: init.headers['User-Agent']});
    const body = /news\.google\.com/.test(url) ? NEWS : /wikimedia/.test(url) && /12\/09$/.test(url) ? null
      : /wikimedia/.test(url) ? JSON.stringify({items: [{articles: [{article: 'Frank_Miller', views: 233380}]}]})
      : /bsky/.test(url) ? JSON.stringify({topics: [{topic: 'Webb telescope moons'}]}) : /algolia/.test(url) ? JSON.stringify({hits: []})
      : /youtube/.test(url) ? '<feed><title>Channel</title></feed>' : null;
    return body === null ? new Response('no', {status: 404}) : new Response(body, {status: 200});
  };
  const t = Math.floor(NOW / 1000);
  const first = await popularRun({DB: db}, {t, fetchFn});
  assert.equal(first.taken, true);
  assert.equal((await popularRun({DB: db}, {t: t + 1200, fetchFn})).taken, false, 'same slot: no second snapshot');
  assert.ok(asked.every(a => /LarkPoint/.test(a.agent)), 'every request says who is asking');
  assert.ok(asked.some(a => /2026\/12\/08$/.test(a.url)), 'Wikipedia falls back to the day before when yesterday isn\'t out yet');
  const snap = JSON.parse(db.rows[0].data);
  assert.equal(snap.read.news, 9);
  assert.equal(snap.read.newsWhy, undefined, 'no reasons kept when every news feed is read');
  assert.ok(!asked.some(a => OUTLET_FEEDS.some(o => o.url === a.url)), 'outlets\' own feeds aren\'t read when Google News answers');
  assert.equal(snap.read.outlets, undefined);
  assert.equal(snap.read.trends, false);
  assert.equal(snap.read.wiki, true);
  assert.deepEqual(snap.site.map(s => s.id), [1]);
  // An old snapshot goes once a new one is taken 14 days later.
  await popularRun({DB: db}, {t: t + 15 * 86400, fetchFn});
  assert.deepEqual(db.rows.map(r => r.slot), [slotOf(t + 15 * 86400)]);
  const area = await popularArea({DB: db}, t + 15 * 86400);
  assert.equal(area.latest.slot, slotOf(t + 15 * 86400));
  assert.equal(area.next_at, (slotOf(t + 15 * 86400) + 1) * SNAPSHOT_EVERY);
  // The public answer has no likes per story, only the tags of the most liked stories.
  const shared = await publicPulse({DB: db});
  assert.equal(shared.latest.liked, undefined);
  assert.deepEqual(shared.latest.likedTags, ['Sports', 'World']);
  assert.deepEqual(shared.latest.site.map(s => s.id), [1]);
});

test('a snapshot keeps why the Google News feeds were refused', async () => {
  const db = fakeDb();
  let n = 0;
  const fetchFn = async url => {
    if (!/news\.google\.com/.test(url)) return new Response('no', {status: 404});
    n++;
    if (n === 1) throw Object.assign(new Error('slow'), {name: 'TimeoutError'});
    return n <= 3 ? new Response(NEWS, {status: 200}) : new Response('blocked', {status: 503});
  };
  await popularRun({DB: db}, {t: Math.floor(NOW / 1000), fetchFn});
  const {read} = JSON.parse(db.rows[0].data);
  assert.equal(read.news, 2);
  assert.deepEqual(read.newsWhy, {TimeoutError: 1, 503: 6});
});

// ---------- When Google News refuses: the outlets' own feeds ----------
const outletRss = items => `<rss><channel><title>Outlet</title>${items.map(([title, at]) =>
  `<item><title><![CDATA[${title}]]></title><link>https://example.com/a</link><pubDate>${at}</pubDate></item>`).join('')}</channel></rss>`;
const NPR = outletRss([['Senate passes stopgap funding bill, averting a shutdown', 'Wed, 09 Dec 2026 21:00:00 GMT'],
  ['Webb telescope may have spotted moons around a distant planet', 'Wed, 09 Dec 2026 20:00:00 GMT']]);
const BBC = outletRss([['US Senate passes stopgap funding bill to avert shutdown', 'Wed, 09 Dec 2026 23:00:00 GMT'],
  ['Floods hit northern Italy after days of rain', 'Wed, 09 Dec 2026 22:30:00 GMT']]);
const AXIOS_ATOM = '<feed><entry><title type="html">Senate passes stopgap funding bill</title><updated>2026-12-09T22:00:00Z</updated></entry></feed>';

test('outlet feeds: RSS and Atom headlines, and the same story from several outlets grouped as one', () => {
  const npr = parseOutletRss(NPR, 'NPR');
  assert.deepEqual(npr[0], {title: 'Senate passes stopgap funding bill, averting a shutdown', source: 'NPR', at: Date.parse('2026-12-09T21:00:00Z'),
    outlets: ['NPR'], related: [], rank: 0});
  assert.equal(parseOutletRss(AXIOS_ATOM, 'Axios')[0].at, Date.parse('2026-12-09T22:00:00Z'), 'Atom entries too');
  assert.deepEqual(parseOutletRss(null, 'NPR'), []);
  const stories = groupOutletStories([...npr, ...parseOutletRss(BBC, 'BBC News'), ...parseOutletRss(AXIOS_ATOM, 'Axios')]);
  const funding = stories.find(s => /stopgap/i.test(s.title));
  assert.deepEqual(funding.outlets, ['NPR', 'BBC News', 'Axios'], 'one story, every outlet that ran it');
  assert.equal(funding.title, 'US Senate passes stopgap funding bill to avert shutdown', 'the newest headline names it');
  assert.equal(funding.related.length, 2);
  assert.equal(stories.length, 3, 'the telescope and the floods stay their own stories');
  // buildPulse counts them like Google News stories.
  const p = buildPulse({news: stories, now: NOW, hours: 24});
  assert.equal(p.stories[0].outlets, 3);
  assert.ok(p.keywords.find(k => k.word === 'stopgap funding')?.newsBacked, 'carried by 3 outlets: news-backed');
});

test('a snapshot reads the outlets\' own feeds when Google News refuses, and lists the ones that didn\'t answer', async () => {
  const db = fakeDb();
  const asked = [];
  const fetchFn = async url => {
    asked.push(url);
    if (/news\.google\.com/.test(url)) return new Response('blocked', {status: 503});
    if (url === OUTLET_FEEDS.find(o => o.name === 'NPR').url) return new Response(NPR, {status: 200});
    if (url === OUTLET_FEEDS.find(o => o.name === 'BBC News').url) return new Response(BBC, {status: 200});
    return new Response('no', {status: 404});
  };
  await popularRun({DB: db}, {t: Math.floor(NOW / 1000), fetchFn});
  const snap = JSON.parse(db.rows[0].data);
  assert.ok(NEWS_FEEDS_ENOUGH > 0 && snap.read.news < NEWS_FEEDS_ENOUGH);
  assert.deepEqual([snap.read.news, snap.read.newsWhy], [0, {503: NEWS_FEEDS.length}]);
  assert.deepEqual([snap.read.outlets, snap.read.outletsOf], [2, OUTLET_FEEDS.length]);
  assert.equal(snap.read.outletsMissing.length, OUTLET_FEEDS.length - 2);
  assert.ok(!snap.read.outletsMissing.includes('NPR') && snap.read.outletsMissing.includes('Fox News'));
  assert.equal(OUTLET_FEEDS.filter(o => asked.includes(o.url)).length, OUTLET_FEEDS.length, 'every outlet asked once');
  const funding = snap.stories.find(s => /stopgap/i.test(s.title));
  assert.deepEqual([funding.outlets, funding.source], [2, 'BBC News'], 'NPR and the BBC, named by the newest headline');
});

test('Review → Popular now says when the outlets\' own feeds stood in for Google News', async () => {
  const {readFileSync} = await import('node:fs');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /Google News turned the site away this time, so these come from \$\{read\.outlets\} outlets' own feeds, grouped by story\./);
  assert.match(app, /`\$\{read\.outletsOf - read\.outlets\} of \$\{read\.outletsOf\} outlets' own feeds`/);
  assert.match(app, /Neither Google News nor the outlets\\' own feeds could be read this time\./);
});
