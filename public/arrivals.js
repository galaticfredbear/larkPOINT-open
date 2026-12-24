// Where readers come from (arrivals.js on the server, Review → Site health): the kind of site a visit came from, worked
// out in the reader's browser from a ?via= tag on LarkPoint's own links or from the address of the page that linked
// here. Only the kind's name ever leaves the browser, never the address itself. Shared by the app, the server (which
// only accepts these names) and the tests.
export const SOURCES = ['bluesky', 'x', 'threads', 'mastodon', 'facebook', 'instagram', 'reddit', 'hackernews', 'linkedin',
  'youtube', 'tiktok', 'discord', 'search', 'other', 'direct'];
export const SOURCE_NAMES = {bluesky: 'Bluesky', x: 'X', threads: 'Threads', mastodon: 'Mastodon', facebook: 'Facebook',
  instagram: 'Instagram', reddit: 'Reddit', hackernews: 'Hacker News', linkedin: 'LinkedIn', youtube: 'YouTube', tiktok: 'TikTok', discord: 'Discord',
  search: 'Search engines', other: 'Other websites', direct: 'No site (typed, saved, or an app that hides it)'};
// ?via= tags LarkPoint's own posts can carry. Automatic Bluesky posts use via=bsky, so a visit from the Bluesky app
// (which doesn't say where a visit came from) still counts as Bluesky. Discord posts use via=discord the same way.
export const VIA = {bsky: 'bluesky', bluesky: 'bluesky', x: 'x', twitter: 'x', threads: 'threads', mastodon: 'mastodon',
  fb: 'facebook', facebook: 'facebook', ig: 'instagram', instagram: 'instagram', reddit: 'reddit', hn: 'hackernews',
  linkedin: 'linkedin', yt: 'youtube', youtube: 'youtube', tiktok: 'tiktok', discord: 'discord'};
const HOSTS = [
  [/(^|\.)(bsky\.app|bsky\.social)$/, 'bluesky'],
  [/(^|\.)(x\.com|twitter\.com|t\.co)$/, 'x'],
  [/(^|\.)threads\.(net|com)$/, 'threads'],
  [/(^|\.)((mastodon|mstdn)\.[a-z]+|mas\.to|fosstodon\.org|hachyderm\.io|infosec\.exchange)$/, 'mastodon'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, 'facebook'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)(reddit\.com|redd\.it)$/, 'reddit'],
  [/^news\.ycombinator\.com$/, 'hackernews'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)(discord\.com|discordapp\.com)$/, 'discord'],
  [/(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|yahoo\.com|ecosia\.org|search\.brave\.com|yandex\.[a-z]+|baidu\.com|startpage\.com|qwant\.com|kagi\.com)$/, 'search'],
];
// Android apps say which app sent a visit (android-app://<app>/).
const APPS = [
  [/^xyz\.blueskyweb\.app$/, 'bluesky'], [/^com\.twitter\.android$/, 'x'], [/^com\.instagram\.barcelona$/, 'threads'],
  [/^org\.joinmastodon\.android/, 'mastodon'], [/^com\.facebook\.(katana|lite)$/, 'facebook'], [/^com\.instagram\.android$/, 'instagram'],
  [/^com\.reddit\.frontpage$/, 'reddit'], [/^com\.linkedin\.android$/, 'linkedin'], [/^com\.google\.android\.youtube$/, 'youtube'],
  [/^(com\.zhiliaoapp\.musically|com\.ss\.android\.ugc\.trill)$/, 'tiktok'], [/^com\.discord$/, 'discord'], [/^com\.google\.android\.googlequicksearchbox$/, 'search'],
];

// The kind of site a visit came from: a known ?via= tag first, then the linking page's address. null when the visit
// came from LarkPoint itself (a page opened from another LarkPoint page), so it isn't counted again.
export function arrivalSource({via, referrer, host} = {}) {
  const tag = typeof via === 'string' ? VIA[via.trim().toLowerCase()] : undefined;
  if (tag) return tag;
  if (!referrer) return 'direct';
  let url;
  try { url = new URL(referrer); } catch { return 'other'; }
  const name = url.hostname.toLowerCase().replace(/\.$/, '');
  if (url.protocol === 'android-app:') return APPS.find(([pattern]) => pattern.test(name))?.[1] || 'other';
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'other';
  const own = String(host || '').toLowerCase().replace(/^www\./, '');
  if (own && (name === own || name.endsWith('.' + own))) return null;
  return HOSTS.find(([pattern]) => pattern.test(name))?.[1] || 'other';
}
