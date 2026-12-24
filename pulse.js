// Reader interest ("pulse"): what people search for (Google's trending searches, Wikipedia's most-read pages), what
// newsrooms lead with (Google News' top stories and how many outlets carry each), what news outlets and big YouTubers
// post and get views on (their YouTube channel feeds), what's buzzing on Bluesky and Hacker News, and what LarkPoint
// readers open and like most. Used by the Worker's snapshot every 4 hours (popular.js, Review > Popular now).
//
// These rank interest only. They are never a story's source, never a reason to relax the two-source rule, and never a
// reason to write gossip, rumor or clickbait. Pure functions with no file or network access, so the drafts tool and the
// Worker can share them; the fetching lives in the drafts tool and popular.js.

// YouTube channels whose feeds are read. Every id was checked against its feed's channel name on 2026-12-09.
// kind: "news" (outlets and agencies) or "creator" (big YouTubers). category: a default for titles no hint matches.
export const YOUTUBE_CHANNELS = [
  {id: 'UCBi2mrWuNuyYy4gbM6fU18Q', name: 'ABC News', kind: 'news'},
  {id: 'UC8p1vwvWtl6T73JiExfWs1g', name: 'CBS News', kind: 'news'},
  {id: 'UCeY0bbntWzzVIaj2z3QigXg', name: 'NBC News', kind: 'news'},
  {id: 'UCupvZG-5ko_eiXAupbDfxWw', name: 'CNN', kind: 'news'},
  {id: 'UCXIJgqnII2ZOINSWNOGFThA', name: 'Fox News', kind: 'news'},
  {id: 'UC52X5wxOL_s5yw0dQk7NtgA', name: 'Associated Press', kind: 'news'},
  {id: 'UChqUTb7kYRX8-EiaN3XFrSQ', name: 'Reuters', kind: 'news'},
  {id: 'UC6ZFN9Tx6xh-skXCuRHCDpQ', name: 'PBS NewsHour', kind: 'news'},
  {id: 'UC16niRr50-MSBwiO3YDb3RA', name: 'BBC News', kind: 'news'},
  {id: 'UCoMdktPbSTixAyNGwb-UYkQ', name: 'Sky News', kind: 'news'},
  {id: 'UCNye-wNBqNL5ZzHSJj3l8Bg', name: 'Al Jazeera English', kind: 'news'},
  {id: 'UCrp_UI8XtuYfpiqluWLD7Lw', name: 'CNBC Television', kind: 'news', category: 'Economy'},
  {id: 'UCIALMKvObZNtJ6AmdCLP7Lg', name: 'Bloomberg Television', kind: 'news', category: 'Economy'},
  {id: 'UCK7tptUDHh-RYDsdxO1-5QQ', name: 'The Wall Street Journal', kind: 'news'},
  {id: 'UCqnbDFdCpuN8CMEg0VuEBqA', name: 'The New York Times', kind: 'news'},
  {id: 'UCHd62-u_v4DvJ8TCFtpi4GA', name: 'Washington Post', kind: 'news'},
  {id: 'UCb--64Gl51jIEVE-GLDAVTg', name: 'C-SPAN', kind: 'news', category: 'Congress'},
  {id: 'UCYxRlFDqcWM4y7FfpiAN3KQ', name: 'The White House', kind: 'news', category: 'Presidency'},
  {id: 'UCLA_DiR1FfKNvjuUpBHmylQ', name: 'NASA', kind: 'news', category: 'Science & Space'},
  {id: 'UCGTUbwceCMibvpbd2NaIP7A', name: 'The Weather Channel', kind: 'news', category: 'Weather & Disasters'},
  {id: 'UCiWLfSweyRNmLpgEHekhoAg', name: 'ESPN', kind: 'news', category: 'Sports'},
  {id: 'UCDVYQ4Zhbm3S2dlz7P1GBDg', name: 'NFL', kind: 'news', category: 'Sports'},
  {id: 'UCWJ2lWNubArHWmf3FIHbfcQ', name: 'NBA', kind: 'news', category: 'Sports'},
  {id: 'UCoLrcjPV5PbUrUyXq5mjc_A', name: 'MLB', kind: 'news', category: 'Sports'},
  {id: 'UCdtXPiqI2cLorKaPrfpKc4g', name: 'Entertainment Tonight', kind: 'news', category: 'Entertainment'},
  {id: 'UCgRQHK8Ttr1j9xCEpCAlgbQ', name: 'Variety', kind: 'news', category: 'Entertainment'},
  {id: 'UCKy1dAqELo0zrOtPkf0eTMw', name: 'IGN', kind: 'creator', category: 'Releases'},
  {id: 'UCBJycsmduvYEL83R_U4JriQ', name: 'Marques Brownlee', kind: 'creator', category: 'Tech'},
  {id: 'UCXuqSBlHAE6Xw-yeJA0Tunw', name: 'Linus Tech Tips', kind: 'creator', category: 'Tech'},
  {id: 'UCddiUEpeqJcYeBxX1IVBKvQ', name: 'The Verge', kind: 'creator', category: 'Tech'},
  {id: 'UClFSU9_bUb4Rc6OYfTt5SPw', name: 'Philip DeFranco', kind: 'creator'},
  {id: 'UCmGSJVG3mCRXVOP4yZrU1Dw', name: 'Johnny Harris', kind: 'creator', category: 'World'},
  {id: 'UCq6VFHwMzcMXbuKyG7SQYIg', name: 'penguinz0', kind: 'creator'},
];
export const TRENDS_FEED = 'https://trends.google.com/trending/rss?geo=US';
// California's own trending searches (Google's region filter, geo=US-CA): local news Californians look for, which the
// U.S. list misses ("fog delays kern county"). Read next to the U.S. list, for the California desk.
export const TRENDS_FEED_CA = 'https://trends.google.com/trending/rss?geo=US-CA';
// Trend lists as one: each search once, with the bigger of its traffic numbers and every headline Google linked to it.
export function mergeTrends(...lists) {
  const seen = new Map();
  for (const t of lists.flat()) {
    const key = String(t?.term || '').toLowerCase();
    if (!key) continue;
    const had = seen.get(key);
    seen.set(key, had ? {...had, traffic: Math.max(had.traffic || 0, t.traffic || 0), at: Math.max(had.at || 0, t.at || 0) || null,
      headlines: [...had.headlines, ...(t.headlines || []).filter(h => !had.headlines.some(x => x.url === h.url))]} : {...t, headlines: t.headlines || []});
  }
  return [...seen.values()];
}
export const youtubeFeed = id => `https://www.youtube.com/feeds/videos.xml?channel_id=${id}`;
// Google News (US): the top stories, then each section. Every item is a story with the outlets that carry it.
const GN = 'hl=en-US&gl=US&ceid=US:en';
export const NEWS_FEEDS = [`https://news.google.com/rss?${GN}`,
  ...['NATION', 'WORLD', 'BUSINESS', 'TECHNOLOGY', 'ENTERTAINMENT', 'SPORTS', 'SCIENCE', 'HEALTH'].map(t => `https://news.google.com/rss/headlines/section/topic/${t}?${GN}`)];
// Outlets' own feeds, read when Google News turns the Worker away (from Cloudflare's addresses it often answers 503 or
// 429). Each headline is one outlet's story; groupOutletStories puts the same story from several outlets together.
export const OUTLET_FEEDS = [
  {name: 'NPR', url: 'https://feeds.npr.org/1001/rss.xml'},
  {name: 'PBS NewsHour', url: 'https://www.pbs.org/newshour/feeds/rss/headlines'},
  {name: 'BBC News', url: 'https://feeds.bbci.co.uk/news/world/us_and_canada/rss.xml'},
  {name: 'CBS News', url: 'https://www.cbsnews.com/latest/rss/main'},
  {name: 'ABC News', url: 'https://abcnews.go.com/abcnews/topstories'},
  {name: 'NBC News', url: 'https://feeds.nbcnews.com/nbcnews/public/news'},
  {name: 'The New York Times', url: 'https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml'},
  {name: 'The Wall Street Journal', url: 'https://feeds.a.dj.com/rss/RSSWorldNews.xml'},
  {name: 'The Hill', url: 'https://thehill.com/homenews/feed/'},
  {name: 'Axios', url: 'https://api.axios.com/feed/'},
  {name: 'Fox News', url: 'https://moxie.foxnews.com/google-publisher/latest.xml'},
  {name: 'New York Post', url: 'https://nypost.com/news/feed/'},
];
// When fewer Google News feeds than this answer, the snapshot reads the outlets' own feeds too.
export const NEWS_FEEDS_ENOUGH = 5;
// Wikipedia's most-read English pages for one UTC day ("2026-12-08"), Bluesky's trending topics, Hacker News' front page.
export const wikiTop = day => `https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia.org/all-access/${day.replace(/-/g, '/')}`;
export const BLUESKY_TRENDS = 'https://public.api.bsky.app/xrpc/app.bsky.unspecced.getTrendingTopics';
export const HN_FRONT = 'https://hn.algolia.com/api/v1/search?tags=front_page';
// Sent with every request: who is asking (Wikimedia asks every client to say so).
export const PULSE_AGENT = 'LarkPoint/1.0 (+https://larkpointnews.com; news desk reader-interest signals)';

// Words that point to a category. Phrases match whole words; the first category with the most hits wins.
const TEAMS = 'red wings devils bruins maple leafs canadiens penguins flyers capitals islanders sabres blackhawks avalanche predators oilers flames canucks kraken golden knights ducks sharks cardinals falcons ravens bills panthers bears bengals browns cowboys broncos lions packers texans colts jaguars chiefs raiders chargers rams dolphins vikings patriots saints giants jets eagles steelers 49ers niners seahawks buccaneers bucs titans commanders celtics nets knicks 76ers sixers raptors bulls cavaliers cavs pistons pacers bucks hawks hornets heat magic wizards nuggets timberwolves thunder blazers jazz warriors clippers lakers suns kings mavericks mavs rockets grizzlies pelicans spurs yankees dodgers mets cubs astros braves phillies red sox blue jays mariners padres guardians orioles rangers twins';
export const HINTS = {
  'Presidency': 'trump white house president presidential executive order pardon pardons vance melania first lady ballroom oval office press secretary',
  'Congress': 'congress senate senator house vote speaker lawmakers shutdown stopgap funding bill schumer jeffries thune johnson pelosi filibuster ndaa hearing',
  'Law': 'court supreme court judge lawsuit ruling ruled indicted indictment trial verdict sentenced sentence charged charges attorney general doj prosecutors appeal',
  'World': 'ukraine russia israel gaza iran china putin zelenskyy netanyahu nato hamas houthi houthis syria venezuela north korea un united nations eisenkot knesset taiwan',
  'Economy': 'fed federal reserve interest rate rates rate hike rate cut prime rate inflation cpi stocks stock market dow nasdaq s&p jobs report unemployment tariff tariffs oil gas prices gdp bitcoin crypto warsh recession',
  'Money': 'social security irs tax taxes refund medicare medicaid student loan student loans mortgage snap food stamps stimulus 401k cola paycheck credit score',
  'Health': 'measles flu covid rsv fda cdc vaccine vaccines cancer outbreak drug virus disease hospital health weight loss ozempic',
  'Education': 'school schools college colleges university students teacher teachers education campus fafsa tuition',
  'Science & Space': 'nasa spacex launch rocket starship telescope asteroid comet meteor meteor shower geminid geminids eclipse moon mars scientists space station astronaut',
  'Tech': 'ai openai chatgpt gemini google apple iphone ipad microsoft meta nvidia tesla tiktok instagram youtube app update android windows chip chips robot outage outages',
  'Scams & Security': 'scam scams breach hack hacked hackers cyber cyberattack phishing password data leak ransomware',
  'Recalls & Safety': 'recall recalled recalls listeria salmonella e coli botulism nhtsa cpsc',
  'Weather & Disasters': 'storm snow tornado tornadoes hurricane flood flooding earthquake wildfire fire weather blizzard winter storm atmospheric river heat wave volcano power outage',
  'Travel': 'flight flights airline airlines airport airports tsa faa passport cruise travel delays cancellations amtrak',
  'Deals': 'deal deals sale sales discount black friday cyber monday price drop coupon',
  'Releases': 'release date out now video game ps5 xbox switch 2 nintendo playstation steam trailer gta dlc',
  'Entertainment': 'fans contestant movie movies film box office album tour concert netflix oscar oscars golden globes grammys grammy snl actor actress singer rapper show series season premiere dies dead obituary',
  'Sports': `nfl nba mlb nhl ncaa wnba mls ufc f1 football basketball baseball hockey soccer score playoff playoffs heisman coach quarterback touchdown championship world cup olympics vs trade traded scoring goal goals ${TEAMS}`,
  // The California desk: words that only point to California's own government and services. A U.S. & World topic that
  // names a California place moves to its California twin (CA_TWINS, in guessCategory).
  'CA Governor & Agencies': 'newsom gavin newsom california governor',
  'CA Legislature': 'california legislature state assembly assemblymember california senate state senator',
  'CA Courts & Law': 'california supreme court california attorney general',
  'CA Elections & Ballot': 'ballot measure proposition recall election california primary california secretary of state',
  'CA Fire & Disasters': 'cal fire calfire santa ana winds evacuation order',
  'CA Traffic & Transit': 'caltrans chp bart caltrain metrolink high speed rail sigalert',
  'CA Jobs & Money': 'edd calfresh california minimum wage',
  'CA Health': 'cdph medi cal covered california',
};
// Places that make a U.S. & World topic Californian (CA_TWINS). A company being based in California doesn't count,
// so there are no company names here.
export const CA_PLACES = ['california', 'californians', 'sacramento', 'los angeles', 'san francisco', 'san diego', 'san jose', 'oakland',
  'fresno', 'bakersfield', 'long beach', 'anaheim', 'riverside', 'san bernardino', 'stockton', 'modesto', 'santa barbara', 'santa cruz',
  'monterey', 'redding', 'eureka', 'bay area', 'inland empire', 'central valley', 'orange county', 'ventura', 'palm springs', 'lake tahoe',
  'malibu', 'pasadena', 'chico', 'humboldt', 'kern county', 'tulare', 'merced', 'san luis obispo', 'yosemite'];
const CA_TWINS = {'Weather & Disasters': 'CA Fire & Disasters', 'Health': 'CA Health', 'Travel': 'CA Traffic & Transit', 'Money': 'CA Jobs & Money',
  'Economy': 'CA Jobs & Money'};
// Phrases of two or more words are matched as one hint ("interest rate"), before the single words.
const MULTI = ['white house', 'executive order', 'first lady', 'oval office', 'press secretary', 'supreme court', 'attorney general',
  'gavin newsom', 'california governor', 'california legislature', 'state assembly', 'california senate', 'state senator', 'california supreme court',
  'california attorney general', 'ballot measure', 'recall election', 'california primary', 'california secretary of state', 'cal fire',
  'santa ana winds', 'evacuation order', 'high speed rail', 'california minimum wage', 'medi cal', 'covered california', 'power outage',
  'north korea', 'united nations', 'federal reserve', 'interest rate', 'rate hike', 'rate cut', 'prime rate', 'stock market',
  'jobs report', 'gas prices', 'social security', 'student loan', 'student loans', 'food stamps', 'credit score', 'weight loss',
  'meteor shower', 'space station', 'data leak', 'e coli', 'winter storm', 'atmospheric river', 'heat wave', 'black friday',
  'cyber monday', 'price drop', 'release date', 'out now', 'switch 2', 'box office', 'golden globes', 'world cup', 'red sox', 'blue jays',
  'video game', 'red wings', 'maple leafs', 'golden knights'];
const HINT_LISTS = Object.fromEntries(Object.entries(HINTS).map(([cat, text]) => {
  // Longest first, so "california supreme court" is taken out whole before "supreme court" leaves "california" behind.
  const phrases = MULTI.filter(m => (' ' + text + ' ').includes(' ' + m + ' ')).sort((a, b) => b.length - a.length);
  let rest = ' ' + text + ' ';
  for (const p of phrases) rest = rest.split(' ' + p + ' ').join(' ');
  return [cat, [...phrases, ...rest.split(' ').filter(Boolean)]];
}));

const STOP = new Set(('a an the and or but if of to in on at by for with from as is are was were be been being it its this that these those ' +
  'he she they them his her their we you your i me my our us not no yes do does did done has have had will would can could should may might ' +
  'says said say new news live update updates video watch shorts short full today tonight latest breaking now just after before over into ' +
  'about more most what why how who when where which than then there here up out off down all some any every one two three first last ' +
  'week day days year years time get gets got make makes made take takes call calls report reports according amid near via per vs ' +
  'clip clips official episode podcast interview reacts reaction explained explainer highlights speaks speak speech remarks ' +
  'conference press state sells sold raises raised big huge top best worst real really game games holds hold ' +
  'doesnt dont cant wont isnt arent didnt next ' +
  // Headline filler that rides along with every topic and names none.
  'man woman men women people person risk record back free ahead know need needs exclusive look looks help plan plans set sets ' +
  'way ways thing things life lives home homes left right still could many much former early late less around inside behind ' +
  'season seasons series film films problem problems sports tech states state ever never again end ends ending part show shows ' +
  'january february march april june july august september october november december monday tuesday wednesday thursday friday saturday sunday').split(' '));
// Lowercase words of a title, without stopwords, numbers or punctuation. Keeps "49ers", "s&p", "5g".
export function words(text) {
  return String(text || '').toLowerCase().replace(/[’']s\b/g, '').replace(/[’']/g, '').replace(/[^a-z0-9&]+/g, ' ').split(' ')
    .filter(w => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
}
const hasPhrase = (lower, phrase) => new RegExp(`(^|[^a-z0-9])${phrase.replace(/[&]/g, '\\$&')}($|[^a-z0-9])`).test(lower);
// The category a headline or search most likely belongs to, or null.
export function guessCategory(text, fallback = null) {
  const lower = ' ' + String(text || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9&]+/g, ' ') + ' ';
  let best = null, hits = 0;
  for (const [cat, list] of Object.entries(HINT_LISTS)) {
    const n = list.filter(p => hasPhrase(lower, p)).length;
    // California's hints only fit California, so they win a tie ("Cal Fire update" isn't Tech).
    if (n > hits || (n && n === hits && cat.startsWith('CA '))) { best = cat; hits = n; }
  }
  // "California wildfire", "Fresno flu cases": the California desk's twin of a topic, when a California place is named.
  if (CA_TWINS[best] && CA_PLACES.some(p => hasPhrase(lower, p))) best = CA_TWINS[best];
  return best ?? fallback;
}

const decode = s => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).trim();
const tag = (xml, name) => decode(xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1]);
// "500+", "2K+", "50K+", "1M+" → 500, 2000, 50000, 1000000.
export function parseTraffic(text) {
  const m = String(text || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([KkMm]?)/);
  if (!m) return 0;
  return Math.round(Number(m[1]) * ({k: 1e3, m: 1e6}[m[2].toLowerCase()] || 1));
}
// Google's daily trending searches (RSS): search term, traffic, when, and the headlines Google links to it.
export function parseTrendsRss(xml) {
  return [...String(xml || '').matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => ({
    term: tag(item, 'title'),
    traffic: parseTraffic(tag(item, 'ht:approx_traffic')),
    at: Date.parse(tag(item, 'pubDate')) || null,
    headlines: [...item.matchAll(/<ht:news_item>([\s\S]*?)<\/ht:news_item>/g)].map(([, n]) => ({
      title: tag(n, 'ht:news_item_title'), url: tag(n, 'ht:news_item_url'), source: tag(n, 'ht:news_item_source')})),
  })).filter(t => t.term);
}
// A YouTube channel feed (Atom): the channel's name and its latest videos with views.
export function parseYouTubeFeed(xml) {
  const text = String(xml || '');
  const channel = tag(text.split('<entry>')[0], 'title');
  const videos = [...text.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
    id: tag(e, 'yt:videoId'),
    title: tag(e, 'title'),
    published: Date.parse(tag(e, 'published')) || null,
    views: Number(e.match(/<media:statistics views="(\d+)"/)?.[1] || 0),
    short: /youtube\.com\/shorts\//.test(e),
  })).filter(v => v.id && v.title);
  return {channel, videos};
}

// Google News (RSS): each story's headline and outlet, and the other outlets Google groups with it.
export function parseNewsRss(xml) {
  return [...String(xml || '').matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item], rank) => {
    const source = tag(item, 'source');
    const title = tag(item, 'title').replace(new RegExp(`\\s+-\\s+${source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '');
    const listed = decode(item.match(/<description>([\s\S]*?)<\/description>/)?.[1] || '');
    const related = [...listed.matchAll(/<a [^>]*>([^<]*)<\/a>(?:&nbsp;|\s)*<font[^>]*>([^<]*)<\/font>/g)].map(([, t, o]) => ({title: decode(t), source: decode(o)}));
    const outlets = [...new Set([source, ...related.map(r => r.source)].filter(Boolean))];
    return {title, source, at: Date.parse(tag(item, 'pubDate')) || null, outlets, related, rank};
  }).filter(n => n.title);
}
// One outlet's own feed (RSS items or Atom entries), shaped like parseNewsRss's stories: that outlet alone, nothing related.
export function parseOutletRss(xml, name) {
  return [...String(xml || '').matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/g)].map(([, , item], rank) => {
    const title = tag(item, 'title').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const at = Date.parse(tag(item, 'pubDate') || tag(item, 'published') || tag(item, 'updated') || tag(item, 'dc:date')) || null;
    return {title, source: name, at, outlets: [name], related: [], rank};
  }).filter(n => n.title);
}
// Two headlines tell the same story when they share most of their first 6 main words (at least 2).
const sameStory = (a, b) => {
  const have = new Set(b);
  return a.filter(w => have.has(w)).length >= Math.max(2, Math.ceil(Math.min(a.length, b.length) * 2 / 3));
};
// Outlets' headlines as stories, like Google News groups them: the same story from several outlets becomes one, with
// every outlet that ran it; its newest headline names and dates it, and the others are its related headlines.
export function groupOutletStories(items) {
  const groups = [];
  for (const n of items) {
    const ws = words(n.title).slice(0, 6);
    const group = ws.length >= 2 && groups.find(g => g.keys.some(k => sameStory(k, ws)));
    if (group) { group.keys.push(ws); group.items.push(n); } else groups.push({keys: [ws], items: [n]});
  }
  return groups.map(({items: list}) => {
    const lead = list.reduce((a, b) => ((b.at || 0) > (a.at || 0) ? b : a));
    return {title: lead.title, source: lead.source, at: lead.at, outlets: [...new Set(list.map(n => n.source))],
      related: list.filter(n => n !== lead).map(n => ({title: n.title, source: n.source})), rank: Math.min(...list.map(n => n.rank))};
  });
}
// Wikipedia's top pages for a day, without the main page, special pages, lists of deaths and other non-topics.
const NOT_TOPICS = /^(Main_Page|Special:|Wikipedia:|Portal:|File:|Help:|Talk:|Template:|Category:|User:|Deaths_in_|List_of_|Cleopatra$|XXX|Xxx|\.)/;
export function parseWikiTop(json, limit = 40) {
  const articles = json?.items?.[0]?.articles;
  return (Array.isArray(articles) ? articles : []).filter(a => typeof a?.article === 'string' && !NOT_TOPICS.test(a.article) && a.views > 0)
    .slice(0, limit).map(a => ({title: a.article.replace(/_/g, ' '), views: a.views}));
}
// Bluesky's trending topics (their order is the ranking), and Hacker News' front page with its points.
export const parseBluesky = json => (Array.isArray(json?.topics) ? json.topics : []).filter(t => typeof t?.topic === 'string')
  .map((t, rank) => ({topic: (t.displayName || t.topic).trim(), about: String(t.description || '').trim(), rank}));
export const parseHn = json => (Array.isArray(json?.hits) ? json.hits : []).filter(h => typeof h?.title === 'string')
  .map(h => ({title: h.title, points: Number(h.points) || 0, comments: Number(h.num_comments) || 0}));

// Interest scores on one scale: a search with 50K+ traffic ≈ a video getting 10K views an hour ≈ 94-80, a story 8
// outlets carry ≈ 66, a Wikipedia page read 200K times in a day ≈ 100, Bluesky's top topic 70, a 700-point HN post 57.
const trendScore = traffic => Math.round(20 * Math.log10(Math.max(10, traffic)));
const videoScore = perHour => Math.round(20 * Math.log10(1 + Math.max(0, perHour)));
const newsScore = (outlets, rank) => Math.round(30 + 12 * Math.log2(Math.max(1, outlets)) + Math.max(0, 10 - rank));
// A story this many newsrooms carry also keeps other outlets' headlines, so LarkPoint's own story about it can be found
// (discord.js: big stories). One headline alone finds 4 in 10 of them; with a few more it's 3 in 4.
export const MANY_OUTLETS = 5;
const wikiScore = views => Math.round(20 * Math.log10(Math.max(10, views / 2)));
const socialScore = rank => Math.max(30, 70 - 2 * rank);
const hnScore = points => Math.round(20 * Math.log10(Math.max(10, points)));
// A known story covers a topic when its title has every main word of the topic (or 2 of 3+ for long topics).
export function covers(title, topicWords) {
  if (!topicWords.length) return false;
  const have = new Set(words(title));
  const hit = topicWords.filter(w => have.has(w)).length;
  return topicWords.length <= 2 ? hit === topicWords.length : hit >= Math.ceil(topicWords.length * 2 / 3);
}
// Two-word phrases from consecutive main words ("government funding", "nba cup").
const pairs = ws => ws.slice(1).map((w, i) => ws[i] + ' ' + w);
const titleKey = t => words(t).slice(0, 8).join(' ');

// Everything combined. trends: parseTrendsRss items; youtube: [{channel:{name,kind,category}, videos}]; news:
// parseNewsRss items (top and sections together); wiki: parseWikiTop; social: parseBluesky; hn: parseHn; site: the most
// read stories [{id,title,category}], most read first; liked: the most liked stories, the same way; known: recent story
// titles [{title,date}]; now: ms; hours: window.
// keywords are words and two-word phrases that several different sources share. newsBacked: at least 2 news outlets
// carry it (Google News outlets and news channels). mainstream: news-backed, and people search, post or make videos
// about it too. buzz: people search, read or post about it, but newsrooms don't (yet): worth a look, never a story
// without 2 real sources.
export function buildPulse({trends = [], youtube = [], news = [], wiki = [], social = [], hn = [], site = [], liked = [], known = [], now = Date.now(), hours = 48} = {}) {
  const since = now - hours * 3600e3;
  const knownTitles = known.map(k => k.title);
  const isCovered = ws => knownTitles.some(t => covers(t, ws));

  // Topics: each trending search is one; its linked headlines help place it.
  const topics = trends.filter(t => !t.at || t.at >= since).map(t => {
    const ws = words(t.term);
    const context = [t.term, ...t.headlines.map(h => h.title)].join(' ');
    return {kind: 'search', term: t.term, score: trendScore(t.traffic), traffic: t.traffic, category: guessCategory(t.term) ?? guessCategory(context),
      example: (t.headlines.find(h => covers(h.title, ws)) ?? t.headlines[0])?.title || '', covered: isCovered(ws) || t.headlines.some(h => isCovered(words(h.title).slice(0, 4))), words: ws};
  });

  // What newsrooms lead with: Google News stories in the window, once each, by how many outlets carry them.
  const seenNews = new Map();
  for (const n of news) {
    if (n.at && (n.at < since || n.at > now + 3600e3)) continue;
    const key = titleKey(n.title);
    if (!key) continue;
    const had = seenNews.get(key);
    if (!had || n.outlets.length > had.outlets.length) seenNews.set(key, n);
  }
  const stories = [...seenNews.values()].map(n => {
    const ws = words(n.title);
    return {title: n.title, source: n.source, outlets: n.outlets.length, score: newsScore(n.outlets.length, n.rank),
      category: guessCategory([n.title, ...n.related.map(r => r.title)].join(' ')), covered: isCovered(ws.slice(0, 5)) || n.related.some(r => isCovered(words(r.title).slice(0, 4))), words: ws, from: n.outlets,
      ...(n.outlets.length >= MANY_OUTLETS && n.related.length ? {also: n.related.slice(0, 6).map(r => r.title)} : {})};
  }).sort((a, b) => b.outlets - a.outlets || b.score - a.score);

  // Videos in the window, by views an hour.
  const videos = [];
  for (const {channel, videos: list} of youtube) for (const v of list) {
    if (!v.published || v.published < since || v.published > now + 3600e3) continue;
    const perHour = v.views / Math.max(1, (now - v.published) / 3600e3);
    videos.push({channel: channel.name, kind: channel.kind, title: v.title, id: v.id, short: v.short, views: v.views, perHour: Math.round(perHour),
      score: videoScore(perHour), category: guessCategory(v.title, channel.category ?? null)});
  }
  videos.sort((a, b) => b.perHour - a.perHour);

  // Keywords: words and phrases that several sources share. Each source counts once per keyword.
  // Each keyword keeps who mentioned it (each source once), in how many different stories, and their categories.
  const board = new Map();
  const add = (w, from, kind, score, story, example, category) => {
    const k = board.get(w) || {word: w, from: new Map(), stories: new Set(), score: 0, mentions: 0, example, categories: {}};
    if (!k.from.has(from)) k.from.set(from, kind);
    k.stories.add(story);
    k.score += score; k.mentions++;
    if (category) k.categories[category] = (k.categories[category] || 0) + 1;
    board.set(w, k);
  };
  const addText = (text, from, kind, score, story, example, category) => {
    const ws = words(text);
    for (const w of new Set([...ws, ...pairs(ws)])) add(w, from, kind, score, story, example, category);
  };
  for (const t of topics) addText([t.term, t.example].join(' '), 'Google searches', 'search', t.score, 'search:' + t.term, t.term, t.category);
  for (const s of stories) for (const outlet of s.from.slice(0, 12)) addText(s.title, outlet, 'news', s.score, 'news:' + titleKey(s.title), s.title, s.category);
  for (const v of videos) addText(v.title, v.channel, v.kind === 'news' ? 'news' : 'video', v.score, 'video:' + v.id, v.title, v.category);
  for (const w of wiki) addText(w.title, 'Wikipedia', 'search', wikiScore(w.views), 'wiki:' + w.title, w.title, guessCategory(w.title));
  for (const t of social) addText([t.topic, t.about].join(' '), 'Bluesky', 'social', socialScore(t.rank), 'social:' + t.topic, t.topic, guessCategory([t.topic, t.about].join(' ')));
  for (const h of hn) addText(h.title, 'Hacker News', 'social', hnScore(h.points), 'hn:' + h.title, h.title, guessCategory(h.title, 'Tech'));
  // Ranking: interest per mention, raised for every kind of source that agrees (searches, newsrooms, videos, social)
  // and for reach, lowered for words spread over many unrelated stories in many categories ("record", "deal"), which
  // name no topic. A two-word phrase gets a little extra, since it names a topic more exactly.
  const ranked = [...board.values()].filter(k => k.from.size >= 2).map(k => {
    const kinds = [...k.from.values()];
    const outlets = kinds.filter(x => x === 'news').length;
    const reach = k.from.size, phrase = k.word.includes(' ');
    const searched = kinds.includes('search'), socialHit = kinds.includes('social');
    const types = new Set(kinds).size;
    const spread = Object.keys(k.categories).length;
    const specific = 1 / (1 + Math.max(0, spread - 2) * 0.35 + Math.max(0, k.stories.size - 4) * 0.08);
    const category = Object.entries(k.categories).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return {word: k.word, reach, outlets, stories: k.stories.size, newsBacked: outlets >= 2, searched, social: socialHit,
      mainstream: outlets >= 2 && (searched || socialHit || kinds.includes('video')), buzz: outlets < 2 && (searched || socialHit || kinds.includes('video')),
      score: Math.round(k.score / Math.max(1, k.mentions) * (1 + 0.6 * (types - 1)) * Math.log2(1 + reach) * (phrase ? 1.5 : 1) * specific),
      category, example: k.example, covered: isCovered(k.word.split(' '))};
  }).sort((a, b) => b.score - a.score);
  // A word drops out when a phrase holding it already ranks with at least its reach ("cup" under "nba cup").
  const keywords = [];
  const overlap = (a, b) => a.split(' ').some(w => b.split(' ').includes(w));
  for (const k of ranked) {
    if (!k.word.includes(' ') && keywords.some(p => p.word.includes(' ') && p.word.split(' ').includes(k.word) && p.reach >= k.reach)) continue;
    // "grand theft" and "theft auto" from one name: the second adds nothing.
    if (k.word.includes(' ') && keywords.some(p => p.word.includes(' ') && overlap(p.word, k.word) && p.example === k.example && p.reach >= k.reach)) continue;
    keywords.push(k);
    if (keywords.length >= 40) break;
  }

  // Interest by category: searches, newsrooms, videos, Wikipedia, social and LarkPoint's readers.
  const categories = {};
  const bump = (c, n) => { if (c) categories[c] = (categories[c] || 0) + n; };
  for (const t of topics) bump(t.category, t.score);
  for (const s of stories.slice(0, 60)) bump(s.category, s.score / 2);
  for (const v of videos.slice(0, 150)) bump(v.category, v.score / 4);
  for (const w of wiki.slice(0, 25)) bump(guessCategory(w.title), wikiScore(w.views) / 4);
  for (const t of social) bump(guessCategory([t.topic, t.about].join(' ')), socialScore(t.rank) / 3);
  site.forEach((s, i) => bump(s.category, 40 - 5 * i));
  liked.forEach((s, i) => bump(s.category, 30 - 4 * i));
  for (const c of Object.keys(categories)) categories[c] = Math.round(categories[c]);

  topics.sort((a, b) => b.score - a.score);
  return {
    window: {hours, since, now},
    wanted: topics.filter(t => !t.covered),
    covered: topics.filter(t => t.covered),
    stories: stories.slice(0, 25).map(({words: _, from, ...s}) => s),
    keywords,
    videos: videos.slice(0, 15),
    wiki: wiki.slice(0, 15),
    social: social.slice(0, 15),
    site,
    liked,
    categories: Object.fromEntries(Object.entries(categories).sort((a, b) => b[1] - a[1])),
  };
}
