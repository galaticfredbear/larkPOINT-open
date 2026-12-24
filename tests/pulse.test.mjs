// Run with: npm test
// Reader interest (pulse.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseTraffic, parseTrendsRss, parseYouTubeFeed, words, guessCategory, covers, buildPulse, YOUTUBE_CHANNELS, HINTS, mergeTrends, TRENDS_FEED_CA, MANY_OUTLETS} from '../pulse.js';
import {CATEGORIES} from '../draftrules.js';

const NOW = Date.parse('2026-12-09T20:00:00Z');
const TRENDS = `<?xml version="1.0"?><rss><channel><title>Daily Search Trends</title>
<item><title>prime rate</title><ht:approx_traffic>2K+</ht:approx_traffic><pubDate>Wed, 9 Dec 2026 11:30:00 -0800</pubDate>
<ht:news_item><ht:news_item_title>Fifth Third Bank raises prime lending rate to 7.25%</ht:news_item_title><ht:news_item_url>https://example.com/a</ht:news_item_url><ht:news_item_source>Example Wire</ht:news_item_source></ht:news_item></item>
<item><title>chiefs vs rams</title><ht:approx_traffic>50K+</ht:approx_traffic><pubDate>Wed, 9 Dec 2026 10:00:00 -0800</pubDate></item>
<item><title>old search</title><ht:approx_traffic>1M+</ht:approx_traffic><pubDate>Fri, 4 Dec 2026 10:00:00 -0800</pubDate></item>
<item><title>Tom &amp; Jerry</title><ht:approx_traffic>500+</ht:approx_traffic><pubDate>Wed, 9 Dec 2026 09:00:00 -0800</pubDate></item>
</channel></rss>`;
const feed = (name, entries) => `<?xml version="1.0"?><feed><title>${name}</title>${entries.map(e => `<entry><yt:videoId>${e.id}</yt:videoId>
<title>${e.title}</title><link rel="alternate" href="https://www.youtube.com/${e.short ? 'shorts/' : 'watch?v='}${e.id}"/>
<published>${e.published}</published><media:group><media:community><media:statistics views="${e.views}"/></media:community></media:group></entry>`).join('')}</feed>`;

test('parseTraffic reads Google Trends traffic buckets', () => {
  assert.equal(parseTraffic('500+'), 500);
  assert.equal(parseTraffic('2K+'), 2000);
  assert.equal(parseTraffic('1M+'), 1000000);
  assert.equal(parseTraffic('1,000+'), 1000);
  assert.equal(parseTraffic(''), 0);
});

test('parseTrendsRss reads terms, traffic, times, headlines and entities', () => {
  const items = parseTrendsRss(TRENDS);
  assert.equal(items.length, 4);
  assert.deepEqual(items.map(i => i.term), ['prime rate', 'chiefs vs rams', 'old search', 'Tom & Jerry']);
  assert.equal(items[1].traffic, 50000);
  assert.equal(items[0].headlines[0].source, 'Example Wire');
  assert.equal(items[0].at, Date.parse('2026-12-09T19:30:00Z'));
  assert.deepEqual(parseTrendsRss('not xml'), []);
});

test('parseYouTubeFeed reads the channel, videos, views and Shorts', () => {
  const xml = feed('ABC News', [{id: 'abc123', title: 'Fed raises rates', published: '2026-12-09T19:00:00+00:00', views: 3600, short: true}]);
  const {channel, videos} = parseYouTubeFeed(xml);
  assert.equal(channel, 'ABC News');
  assert.deepEqual(videos, [{id: 'abc123', title: 'Fed raises rates', published: Date.parse('2026-12-09T19:00:00Z'), views: 3600, short: true}]);
});

test('words drops stopwords, numbers and possessives', () => {
  assert.deepEqual(words("Trump's ballroom: what's next? | LIVE update 2026"), ['trump', 'ballroom']);
  assert.deepEqual(words("Diana's revenge dress sells at auction"), ['diana', 'revenge', 'dress', 'auction']);
  assert.ok(words('S&P 500 falls').includes('s&p'));
});

test('guessCategory places common searches and headlines', () => {
  const cases = {'chiefs vs rams': 'Sports', 'detroit red wings': 'Sports', 'prime rate': 'Economy', 'Fed raises interest rates': 'Economy',
    'White House ballroom': 'Presidency', 'House passes stopgap': 'Congress', 'Geminid meteor shower': 'Science & Space',
    'Measles cases rise': 'Health', 'Kingdom Tower Houthi strike': 'World', 'Post cereal recall': 'Recalls & Safety',
    'winter storm warning': 'Weather & Disasters', 'TSA lines at airports': 'Travel', 'Frank Miller dies': 'Entertainment'};
  for (const [text, want] of Object.entries(cases)) assert.equal(guessCategory(text), want, text);
  assert.equal(guessCategory('jessica alba'), null);
  assert.equal(guessCategory('jessica alba', 'Entertainment'), 'Entertainment', 'falls back');
});

test('every hint category is a real LarkPoint category, and every channel id looks like one', () => {
  for (const c of Object.keys(HINTS)) assert.ok(Object.hasOwn(CATEGORIES, c), c);
  for (const ch of YOUTUBE_CHANNELS) {
    assert.match(ch.id, /^UC[\w-]{22}$/, ch.name);
    if (ch.category) assert.ok(Object.hasOwn(CATEGORIES, ch.category), ch.name);
  }
  assert.equal(new Set(YOUTUBE_CHANNELS.map(c => c.id)).size, YOUTUBE_CHANNELS.length, 'no duplicates');
});

test('covers needs every word of a short topic and most words of a long one', () => {
  assert.ok(covers('Fed raises interest rates to 4%', ['fed', 'rates']));
  assert.ok(!covers('Fed holds steady', ['fed', 'rates']));
  assert.ok(covers('Chiefs beat the Rams on Thursday night', ['chiefs', 'rams', 'thursday']));
  assert.ok(!covers('Chiefs win', ['chiefs', 'rams', 'thursday']));
  assert.ok(!covers('anything', []));
});

test('buildPulse ranks uncovered searches, keeps the window, and finds mainstream keywords', () => {
  const youtube = [
    {channel: {name: 'ABC News', kind: 'news'}, videos: parseYouTubeFeed(feed('ABC News', [
      {id: 'a1', title: 'Fed raises interest rates again', published: '2026-12-09T19:00:00+00:00', views: 4000},
      {id: 'a2', title: 'Old clip from last week', published: '2026-12-01T19:00:00+00:00', views: 900000}])).videos},
    {channel: {name: 'CBS News', kind: 'news'}, videos: parseYouTubeFeed(feed('CBS News', [
      {id: 'c1', title: 'What the Fed rate hike means for you', published: '2026-12-09T18:00:00+00:00', views: 2000}])).videos},
    {channel: {name: 'NFL', kind: 'news', category: 'Sports'}, videos: parseYouTubeFeed(feed('NFL', [
      {id: 'n1', title: 'Chiefs vs. Rams highlights', published: '2026-12-09T16:00:00+00:00', views: 40000}])).videos},
  ];
  const known = [{title: 'Fed raises interest rates a quarter point to 4%-4.25%', date: '2026-12-09'}];
  const site = [{id: 1, title: 'Fed raises interest rates', category: 'Economy'}];
  const p = buildPulse({trends: parseTrendsRss(TRENDS), youtube, site, known, now: NOW, hours: 48});
  assert.deepEqual(p.wanted.map(t => t.term), ['chiefs vs rams', 'prime rate', 'Tom & Jerry'], 'the 5-day-old search is out, and the biggest comes first');
  assert.equal(p.wanted[0].category, 'Sports');
  assert.equal(p.wanted[1].example, 'Fifth Third Bank raises prime lending rate to 7.25%');
  assert.ok(!p.videos.some(v => v.id === 'a2'), 'videos outside the window are left out');
  assert.equal(p.videos[0].id, 'n1', 'most views an hour first');
  assert.equal(p.videos[0].perHour, 10000);
  const fed = p.keywords.find(k => k.word === 'fed');
  assert.ok(fed && fed.reach === 2 && fed.covered, 'fed is shared by two channels and already covered');
  assert.ok(fed.newsBacked && !fed.buzz, 'two news channels carry it: news-backed');
  const chiefs = p.keywords.find(k => k.word === 'chiefs rams');
  assert.ok(chiefs && chiefs.searched && chiefs.buzz && !chiefs.newsBacked && !chiefs.mainstream, 'searched, one outlet: buzz until two outlets carry it');
  assert.ok(!p.keywords.some(k => k.word === 'chiefs'), 'the two-word phrase stands in for its words');
  const scores = Object.values(p.categories);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a), 'highest interest first');
  assert.deepEqual(Object.keys(p.categories).sort(), ['Economy', 'Sports'], 'the most-read story counts toward its category too');
});

test('buildPulse copes with no signals at all', () => {
  const p = buildPulse({now: NOW});
  assert.deepEqual([p.wanted, p.covered, p.keywords, p.videos, p.categories], [[], [], [], [], {}]);
});

test('guessCategory: California topics go to the California desk, national ones stay national', () => {
  const cases = {
    'California wildfire evacuations': 'CA Fire & Disasters', 'Cal Fire containment update': 'CA Fire & Disasters',
    'Santa Ana winds forecast': 'CA Fire & Disasters', 'Newsom signs budget': 'CA Governor & Agencies',
    'State Assembly passes housing bill': 'CA Legislature', 'Caltrans closes I-80': 'CA Traffic & Transit',
    'Fresno measles cases rise': 'CA Health', 'Medi-Cal changes': 'CA Health', 'Proposition 50 results': 'CA Elections & Ballot',
    // National news stays national, even with a California company or place in it.
    'Nvidia chip export rules': 'Tech', 'winter storm warning': 'Weather & Disasters', 'Measles cases rise': 'Health',
    'California gas prices': 'CA Jobs & Money', 'gas prices rise': 'Economy',
    'Cloudflare outage': 'Tech', 'Post cereal recall': 'Recalls & Safety', 'House passes stopgap': 'Congress'};
  for (const [text, want] of Object.entries(cases)) assert.equal(guessCategory(text), want, text);
});

test('mergeTrends: the U.S. and California trend lists as one, each search once', () => {
  const us = [{term: 'Fog delays', traffic: 500, at: 1, headlines: [{url: 'https://a.example/1'}]}];
  const ca = [{term: 'fog delays', traffic: 2000, at: 5, headlines: [{url: 'https://a.example/1'}, {url: 'https://b.example/2'}]},
    {term: 'Kern County', traffic: 100, at: 3}];
  const merged = mergeTrends(us, ca);
  assert.equal(merged.length, 2);
  assert.deepEqual(merged[0], {term: 'Fog delays', traffic: 2000, at: 5, headlines: [{url: 'https://a.example/1'}, {url: 'https://b.example/2'}]});
  assert.deepEqual(merged[1].headlines, []);
  assert.deepEqual(mergeTrends([], []), []);
  assert.ok(TRENDS_FEED_CA.endsWith('geo=US-CA'));
});

test('a story 5 or more newsrooms carry keeps up to 6 of the other headlines, so its LarkPoint story can be found', () => {
  assert.equal(MANY_OUTLETS, 5);
  const others = Array.from({length: 8}, (_, i) => ({title: `Another outlet's words ${'abcdefgh'[i]}`, source: 'Outlet ' + i}));
  const news = (title, outlets) => ({title, source: 'AP', at: NOW - 3600e3, outlets: Array.from({length: outlets}, (_, i) => 'Outlet ' + i), related: others, rank: 0});
  const p = buildPulse({news: [news('Senate passes farm bill overnight', 5), news('Airline outage grounds flights nationwide', 4)], now: NOW});
  assert.deepEqual(p.stories.map(s => [s.outlets, s.also]), [[5, others.slice(0, 6).map(o => o.title)], [4, undefined]]);
});
