import {WorkerEntrypoint} from 'cloudflare:workers';
import {handleAuth,getSession,sameOrigin,configFor,cleanup,rateLimit,mac,lockAdmin} from './auth.js';
import {createHash,randomBytes} from 'node:crypto';
import {REACTION_SCORE,rankStories,preferenceRank,guestLabel} from './signals.js';
import {ensureTerms,loadProfile,rebuildInterests,interestWrites,interestSummary,notifyRun,sendTest,cleanupSignals,readersReport,saveOrigin,quietHours,morningBell,DAILY_CAP,PUBLIC,EXPIRED} from './readers.js';
import {lead,briefOrder,sentencesUpTo} from './brief.js';
import {linkCheck,linkSummary,LINK_CLEANUP} from './links.js';
import {vapidReady,vapidFrom,validSubscription} from './push.js';
import {biasFlags} from './public/bias.js';
import {PRIVACY_DECK,PRIVACY_SECTIONS,ABOUT_DECK,ABOUT_SECTIONS,CORRECTIONS_DECK,CORRECTIONS_NOTE,correctionsPolicy,TEAM_TITLE,TEAM_LINE,TEAM_IMAGE,ABOUT_TEAM,TEAM_AFTER,MAINTENANCE_TEXT,tagTitle,tagDeck,
  AREA_NAMES,AREA_PATHS,areaTitle,areaDeck,tagPath,TERMS_DECK,TERMS_SECTIONS,YEAR,YEAR_PATH,YEAR_REVEAL,YEAR_TEXT,MAP_TITLE,MAP_DECK,HISTORY_TITLE,HISTORY_DECK} from './public/pages.js';
import {maintenanceOn,NOTICE_HEADER} from './maintenance.js';
import {checkWords,contactKind,cleanComment,threatPhrase,BUILT_IN,COMMENT_TEXT,WORD_RULE} from './comments.js';
import {cardVersion} from './cards/src/card.js';
import {YEAR_CARD_PATH,yearCardReady,yearCardVersion} from './cards/src/yearcard.js';
import {yearPage,yearRun} from './yearinfeathers.js';
import {connectionsLive,connectionsView,connectionsMarkup,CONNECTIONS_DECK} from './connections.js';
import {mapData,mapLayer,mapLayersRun,mapMarkup,assetShard,countyPoints,powerLayer} from './maps.js';
import {isMappable} from './public/mapview.js';
import {sendOwnerEmail,ownerMailReady,cleanSecret,isEmail} from './mail.js';
import {parseKofi,recordPayment,noteRefused,linkSupporter,unlinkSupporter,supportFor,ownerSupport,setShowBird,birdsFor,supportersArea,sameSecret,readSmall,SUPPORTERS_CLEANUP} from './supporters.js';
import {isCrew,crewView,crewAction,crewReview,crewDecide,crewNightly,voteWaiting,CREW_ACTIONS,STARS_WAITING,VOTE_DUE} from './crew.js';
import {canRead,logView,logAction,logReview,logDecide,logNightly,logNews,LOG_ACTIONS,LOG_DUE} from './flightlog.js';
import {logError,keepOutOfLogs} from './logs.js';
import {summary as uptimeSummary,STATE as UPTIME_STATE} from './uptime/src/check.js';
import {botApi,botsAdmin,botsArea,fixesArea,botLogPath} from './bot.js';
import {isBot,pacificDay,viewWrites,VIEW_LIMIT} from './views.js';
import {savedApi} from './saved.js';
import {paragraphList,readMinutes,readTimeText} from './public/reading.js';
import {adminStoryStats} from './storystats.js';
import {quotesArea,storyQuotes} from './quotes.js';
import {weeklyRun,weeklyStatus,WEEKLY_KEY} from './weekly.js';
import {clientError,errorSummary,errorCleanup,errorFixed} from './clienterrors.js';
import {CHECK_KEY,readCheck} from './deploycheck.js';
import {accountExport} from './mydata.js';
import {feedbackLang,feedbackInEnglish} from './feedbacktr.js';
import {trending} from './trending.js';
import {facets,facetFilter,facetSql} from './facets.js';
import {discordRun,discordView,discordAction,discordCleanup} from './discord.js';
import {popularRun,popularArea,publicPulse} from './popular.js';
import {bothDeskStories} from './bothdesks.js';
import {readFacts,factsJson,FACT_KEYS,FACT_NAMES} from './draftrules.js';
import {autoFacts,ownerFacts,fillDrafts} from './autofacts.js';
import {TRANSLATION_LANGS,storyTranslation,translationsArea,TRANSLATIONS_WAITING,TRANSLATION_ACTIONS} from './translations.js';
import {historyData,historyArea,historyWaiting,historyDecide,historyKeys,historyRoots,historyMarkup,HISTORY_ACTIONS} from './history.js';
import {MOMENTS} from './history/all.js';
import {approveOne,goLiveSteps,liveBy,QUEUED,UNQUEUE} from './publishqueue.js';
import {whenFrom,searchHelp} from './search.js';
import {replyParent,replyTarget,threadComments,REPLY_VISIBLE,REPLY_CONTEXT} from './replies.js';
import {shortsDetails,shortsIds} from './shorts.js';
import {VIDEO_ORIGIN,parseVideo} from './videos.js';
import {videosArea,videoAdmin,VIDEOS_WAITING} from './videoreview.js';
import {clipsRun} from './clipscout.js';
import {createManualStory} from './manual.js';
import {xDraftsView,xDraftMark} from './xdrafts.js';
import {xSiteCard,xSiteMark} from './xsite.js';
import {blueskyView,blueskyAction,blueskyCleanup} from './bluesky.js';
import {slidesView} from './carousel.js';
import {blueskyRun,blueskyAutoView,blueskyAutoAction,AUTO_ACTIONS} from './blueskyauto.js';
import {inviteNow} from './inviteposts.js';
import {countArrival,arrivalsView,arrivalsCleanup} from './arrivals.js';
import {indexNow,indexNowAll,indexNowSend,indexNowView,indexNowKey} from './indexnow.js';
import {shieldable,shieldKey,shielded} from './cacheshield.js';
import {adsAllowed,newNonce,adPageCsp,adScriptTag} from './ads.js';

// Sent with every API response and with the main page.
const SECURITY = {
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
  'Strict-Transport-Security':'max-age=63072000','Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Resource-Policy':'same-origin',
  // browsing-topics=() opts this site out of the browser's interest tracking (Topics API), which is based on browsing history.
  'Permissions-Policy':'camera=(), microphone=(), geolocation=(self), browsing-topics=(), payment=(), usb=()'
};
// X-Robots-Tag: search engines may read the API while they render a page (robots.txt allows it, or the pages would
// render empty for them), but never list its answers in search results.
const json = (body,status=200,extra={}) => Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex',...SECURITY,...extra}});
const error = (message,status) => json({error:message},status);
// Offline reading (public/sw.js): the service worker keeps a copy only of answers marked with this header: the news desk
// (never a search), stories and the tag list, and never while admin access is unlocked.
const OFFLINE_COPY = {'LarkPoint-Offline':'ok'};
const busy = () => error('Too many reactions in a short time. Wait a few minutes and try again.',429);
const now = () => Math.floor(Date.now()/1000);
const sha = value => createHash('sha256').update(value).digest('hex');
// How many sources a story lists (0 if its sources can't be read), for the count on story cards.
const SOURCE_COUNT = "CASE WHEN json_valid(s.sources) THEN json_array_length(s.sources) ELSE 0 END";
const fields = `s.id,s.category,s.title,s.date,s.summary,s.follows,s.also_area,${SOURCE_COUNT} AS source_count`;
// A story is on a desk when its tag is, or when the editor also put it there (stories.also_area). Binds the desk twice.
const IN_AREA = '(s.category IN (SELECT name FROM categories WHERE area=?) OR s.also_area=?)';
// The public only ever sees PUBLIC stories (see readers.js): published, not removed, and inside their 30 days.
// Pending drafts and stories waiting in Auto-removal stay admin-only.
const DAY = 86400;
const LIFETIME = 30 * DAY;  // how long a newly published story stays on the site
const EXTENSION = 15 * DAY; // "Republish for 15 days" in Review > Auto-removal
const FEED_LIMIT = 200;
// The preference orders score this many of the newest matching stories, then send the best FEED_LIMIT.
const RANK_POOL = 400;
const SORTS = ['recommended','newest','oldest','preferred','least'];
const QUEUE_LIMIT = 500;
const BULK_LIMIT = 50; // D1 allows at most 100 bound parameters per statement.
// Recheck elevation inside every admin write in case access was locked after the request began.
const ADMIN_CHECK = ' AND EXISTS (SELECT 1 FROM sessions WHERE id=? AND user_id=? AND admin_until>unixepoch() AND expires>unixepoch())';
const ROUTES = {'/api/categories':'GET','/api/feed':'GET','/api/preferences':'GET POST','/api/story':'GET','/api/react':'POST','/api/moderate':'POST',
  '/api/review':'GET POST','/api/privacy':'GET POST','/api/notify':'GET POST','/api/interests':'POST','/api/readers':'GET','/api/feedback':'POST','/api/report':'POST',
  '/api/note':'POST','/api/comment':'POST','/api/moderation':'POST','/api/brief':'GET','/api/corrections':'GET','/api/health':'GET HEAD','/api/xpost':'POST','/api/xdraft':'POST','/api/bluesky':'POST','/api/discord':'POST',
  '/api/bots':'POST','/api/videos':'POST','/api/view':'POST','/api/arrival':'POST','/api/saved':'GET POST',
  '/api/client-error':'POST','/api/account/export':'GET','/api/shorts':'GET','/api/pulse':'GET','/api/year':'GET','/api/connections':'GET','/api/history':'GET','/api/kofi-link':'GET POST','/api/crew':'GET POST','/api/flight-log':'GET POST','/api/map':'GET','/api/maplayer':'GET'};
// Scheduled jobs (see "triggers" in wrangler.json): notifications every 20 minutes, housekeeping once a day.
const NOTIFY_CRON = '*/20 * * * *';
const CLIPS_CRON = '13 */3 * * *';   // the clip scout and the video guard (clipscout.js), on their own
const BLUESKY_CRON = '* * * * *';    // Bluesky automatic posting (blueskyauto.js), on its own: every minute, 2 to 3 minutes apart

// ---- Privacy and tracker consent -------------------------------------------------------------
// Nothing third-party can load unless the visitor said yes. The main page's Content-Security-Policy
// is built per request, so before consent the browser itself blocks every outside script and connection.
// The one frame it allows is a source video in Shorts (videos.js), which the page only adds after a tap on Play.
const CONSENT_COOKIE = '__Host-lark_consent';
const consentCookie = (value) => `${CONSENT_COOKIE}=${value || ''}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${value ? 15552000 : 0}`;
const ANALYTICS_SCRIPT = 'https://static.cloudflareinsights.com';
const ANALYTICS_CONNECT = 'https://cloudflareinsights.com';
function analyticsToken(env) {
  const t = typeof env.ANALYTICS_TOKEN === 'string' ? env.ANALYTICS_TOKEN.trim() : '';
  return /^[a-f0-9]{32}$/i.test(t) ? t : '';
}
function pageCsp(tracking) {
  // "lark-sw" is the one Trusted Types policy the page needs to register the notifications service worker (/sw.js only).
  const p = {'default-src':"'self'",'script-src':"'self'",'style-src':"'self'",'connect-src':"'self'",'img-src':"'self' data:",'worker-src':"'self'",
    // Source videos in Shorts (videos.js) play in a frame from YouTube's privacy-enhanced address, only after a tap.
    'frame-src':VIDEO_ORIGIN,'object-src':"'none'",'base-uri':"'none'",'frame-ancestors':"'none'",'form-action':"'self'",
    'require-trusted-types-for':"'script'",'trusted-types':'lark-sw'};
  if (tracking) {
    p['script-src'] += ' '+ANALYTICS_SCRIPT; p['connect-src'] += ' '+ANALYTICS_CONNECT; p['trusted-types'] += ' lark-analytics';
  }
  return Object.entries(p).map(([k,v])=>k+' '+v).join('; ');
}
async function privacyState(req,env,session) {
  const token=analyticsToken(env);
  const consent=req.headers.get('Cookie')?.match(new RegExp(`(?:^|; *)${CONSENT_COOKIE}=(yes|no)(?:;|$)`))?.[1] ?? null;
  const gpc=req.headers.get('Sec-GPC')==='1';
  let noTrack=false;
  if (session) {
    try { noTrack=Boolean((await env.DB.prepare('SELECT no_track FROM users WHERE id=?').bind(session.userId).first())?.no_track); }
    catch { noTrack=true; } // If the setting can't be read, err on the side of not tracking.
  }
  const c=configFor(env);
  const ownerAccount=Boolean(session && c && !c.invalid && session.userId===c.ownerId);
  // Never while admin access is unlocked, never with Global Privacy Control, never without a "yes".
  const tracking=Boolean(token) && consent==='yes' && !gpc && !noTrack && !session?.admin;
  // Google's ads (ads.js) follow the same "yes", and never show to the owner's own account either.
  // A Ko-fi monthly supporter (supporters.js) never gets ads: it's their first perk.
  const supporter=Boolean(session && (await supportFor(env.DB,session.userId,now()).catch(()=>null))?.tier);
  const ads=adsAllowed({consent,gpc,noTrack,admin:Boolean(session?.admin),owner:ownerAccount,supporter,status:200});
  return {analytics:Boolean(token),adsOffered:!ownerAccount && !supporter,ads,consent,gpc,signedIn:Boolean(session),noTrack,ownerAccount,admin:Boolean(session?.admin),tracking,
    ...(tracking ? {token} : {})};
}
// Pages the server sends itself (mainPage, below): the home page, shared story links (/story/123), About, Privacy,
// Today's brief and one page per tag (/tag/tech). Each gets its own title, description and preview tags, so a pasted
// link shows a card in messages and social apps. Only public stories: a draft's or removed story's link shows nothing about it.
// The two desks have pages too (/us, /california), and a California tag's page is /california/<its short id without "ca">.
const STORY_PATH = /^\/story\/([1-9]\d{0,11})\/?$/, TAG_PATH = /^\/tag\/([a-z0-9-]{1,60})$/, CA_TAG_PATH = /^\/california\/([a-z]{1,14})\/?$/;
// Year in Feathers (/year/2026, yearinfeathers.js). Other years have no page.
const YEAR_ADDRESS = /^\/year\/(20\d\d)\/?$/;
const PAGES = {'/about':'about','/privacy':'privacy','/terms':'terms','/brief':'brief','/corrections':'corrections','/connections':'connections','/map':'map','/map/':'map','/history':'history','/history/':'history'};
const AREA_PAGES = {'/us':'us','/us/':'us','/california':'ca','/california/':'ca'};
function pageView(path) {
  if(path==='/' || path==='/index.html') return {kind:'home'};
  if(Object.hasOwn(PAGES,path)) return {kind:PAGES[path]};
  if(Object.hasOwn(AREA_PAGES,path)) return {kind:'area',area:AREA_PAGES[path]};
  const year=YEAR_ADDRESS.exec(path);
  if(year) return {kind:'year',year:Number(year[1])};
  const story=STORY_PATH.exec(path), tag=TAG_PATH.exec(path), ca=CA_TAG_PATH.exec(path);
  return story ? {kind:'story',id:Number(story[1])} : tag ? {kind:'tag',slug:tag[1]} : ca ? {kind:'tag',slug:'ca'+ca[1],area:'ca'} : null;
}
const escapeHtml = v => String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const MAINTENANCE_HTML = `<p class="maint" id="maint" role="status">${escapeHtml(MAINTENANCE_TEXT)}</p>`;
// A story's description in search results and link previews: its first whole sentences, up to 300 characters.
const PREVIEW_TEXT = 300;
const previewText = text => sentencesUpTo(oneLine(text),PREVIEW_TEXT);
// When LarkPoint published a story; launch stories, which have no publish time, use noon UTC on their own date.
const PUBLISHED_AT = `CASE WHEN s.reviewed_at>0 THEN s.reviewed_at WHEN s.created_at>0 THEN s.created_at
  ELSE coalesce(CAST(strftime('%s',s.date||' 12:00:00') AS INTEGER),0) END`;
// The same, but NULL when the time wasn't stored, so pages show only the date.
const PUBLISHED_EXACT = 'CASE WHEN s.reviewed_at>0 THEN s.reviewed_at WHEN s.created_at>0 THEN s.created_at END';
// ---- Search engines. The site's one official address is https://SITE_HOST (wrangler.json). Pages opened on the
// workers.dev address or on www are sent there, so search engines index each page once. API calls aren't redirected,
// so tabs opened before the move keep working.
const siteBase = (env,url) => env.SITE_HOST ? `https://${env.SITE_HOST}` : url.origin;
const PAGE_PATH = /^\/(?:|index\.html|story\/[1-9]\d{0,11}\/?|about|privacy|terms|brief|corrections|year\/20\d\d\/?|tag\/[a-z0-9-]{1,60}|us\/?|california(?:\/[a-z]{0,14})?\/?|feed|rss|feed\.xml|sitemap\.xml|news-sitemap\.xml|robots\.txt|setup|setup\.html)$/;
function officialAddress(req,env,url) {
  const host=env.SITE_HOST;
  if(!host || url.hostname===host || (req.method!=='GET' && req.method!=='HEAD') || !PAGE_PATH.test(url.pathname)) return null;
  if(!url.hostname.endsWith('.workers.dev') && url.hostname!=='www.'+host) return null;
  return new Response(null,{status:301,headers:{Location:`https://${host}${url.pathname}${url.search}`,'Cache-Control':'public, max-age=3600'}});
}
// /api/ stays open: search engines run the app to see a page, and the app loads stories from it.
function robots(req,env,url) {
  const base=siteBase(env,url);
  const text=`User-agent: *\nAllow: /\nDisallow: /setup\n\nSitemap: ${base}/sitemap.xml\nSitemap: ${base}/news-sitemap.xml\n`;
  return new Response(req.method==='HEAD' ? null : text,{headers:{...SECURITY,'Content-Type':'text/plain; charset=utf-8','Cache-Control':'public, max-age=3600'}});
}
const SITEMAP_LIMIT = 5000;
const NEWS_WINDOW = 2*DAY, NEWS_LIMIT = 1000;
const isoTime = t => new Date(t*1000).toISOString();
// Dates on pages the server sends, in Pacific time like the rest of the site (Most read, the drafts runs, quiet hours).
// The app shows them in the reader's own time zone.
const shownDay = t => new Date(t*1000).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'America/Los_Angeles'});
const shownTime = t => new Date(t*1000).toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',
  timeZone:'America/Los_Angeles',timeZoneName:'short'});
// A story's own date (YYYY-MM-DD), for stories without a stored publish time.
const storyDay = d => { const t=Date.parse(d+'T12:00:00Z'); return Number.isNaN(t) ? String(d) : new Date(t).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}); };
// When a public story last changed in a way readers should know about: its dated correction, if newer than publishing.
const MODIFIED_AT = `max(${PUBLISHED_AT},s.corrected_at)`;
// sitemap.xml lists every public story; news-sitemap.xml only the last 2 days', in Google's news format.
async function sitemap(req,env,url,news=false) {
  const base=siteBase(env,url);
  const rows=(await env.DB.prepare(`SELECT s.id,s.title,${PUBLISHED_AT} AS at,${MODIFIED_AT} AS modified FROM stories s WHERE ${PUBLIC}
      ${news?`AND (${PUBLISHED_AT})>unixepoch()-${NEWS_WINDOW}`:''} ORDER BY at DESC,s.id DESC LIMIT ${news?NEWS_LIMIT:SITEMAP_LIMIT}`).all()).results;
  const entry = r => `<url><loc>${xmlText(`${base}/story/${r.id}`)}</loc>`+(news
    ? `<news:news><news:publication><news:name>LarkPoint</news:name><news:language>en</news:language></news:publication>`+
      `<news:publication_date>${isoTime(r.at)}</news:publication_date><news:title>${xmlText(r.title)}</news:title></news:news>`
    : (r.modified ? `<lastmod>${isoTime(r.modified)}</lastmod>` : ''))+'</url>';
  const home = news ? '' : `<url><loc>${xmlText(base+'/')}</loc>${rows[0]?.at ? `<lastmod>${isoTime(rows[0].at)}</lastmod>` : ''}</url>\n`;
  // The site's own pages, and each desk's and each tag's page while it has public stories.
  const tags = news ? [] : (await env.DB.prepare(`SELECT c.slug,c.area,max(${PUBLISHED_AT}) AS at FROM stories s JOIN categories c ON c.name=s.category
      WHERE ${PUBLIC} GROUP BY c.slug ORDER BY c.slug`).all()).results;
  const newest = {};
  for(const t of tags) newest[t.area]=Math.max(newest[t.area]||0,t.at||0);
  const lastmod = at => at ? `<lastmod>${isoTime(at)}</lastmod>` : '';
  const pages = ['/about','/brief','/connections','/corrections','/map','/history','/privacy','/terms',...(now()>=YEAR_REVEAL ? [YEAR_PATH] : [])].filter(()=>!news).map(p=>`<url><loc>${xmlText(base+p)}</loc></url>\n`).join('')+
    Object.keys(AREA_NAMES).filter(a=>Object.hasOwn(newest,a)).map(a=>`<url><loc>${xmlText(base+AREA_PATHS[a])}</loc>${lastmod(newest[a])}</url>\n`).join('')+
    tags.map(t=>`<url><loc>${xmlText(base+tagPath(t.slug,t.area))}</loc>${lastmod(t.at)}</url>\n`).join('');
  const xml=`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${news?' xmlns:news="http://www.google.com/schemas/sitemap-news/0.9"':''}>
${home}${pages}${rows.map(entry).join('\n')}
</urlset>`;
  return new Response(req.method==='HEAD' ? null : xml,{headers:{...SECURITY,'Content-Type':'application/xml; charset=utf-8','Cache-Control':'public, max-age=600'}});
}
// IndexNow (indexnow.js): its key isn't a secret, it's served here so the search engines can check the pings are ours.
function indexNowKeyFile(req,env) {
  const key=indexNowKey(env);
  if(!key) return error('Not found.',404);
  return new Response(req.method==='HEAD' ? null : key,{headers:{...SECURITY,'Content-Type':'text/plain; charset=utf-8','Cache-Control':'public, max-age=3600'}});
}
// Structured data search engines read (schema.org), kept safe inside a <script> block.
const ldJson = data => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g,'\\u003c')}</script>`;
const organization = base => ({'@type':'NewsMediaOrganization','@id':base+'/#org',name:'LarkPoint',url:base+'/',
  logo:{'@type':'ImageObject',url:base+'/icon-512.png',width:512,height:512},sameAs:['https://x.com/Larkpoint'],
  // The editorial standards (About) and the corrections policy with every correction (/corrections).
  publishingPrinciples:base+'/about',verificationFactCheckingPolicy:base+'/about',correctionsPolicy:base+'/corrections'});
function paragraphs(text) {
  return paragraphList(text).map(t=>`<p>${escapeHtml(t)}</p>`).join('');
}
function sourceList(raw) {
  let list=[];
  try { list=JSON.parse(raw); } catch { /* no sources shown */ }
  const items=(Array.isArray(list)?list:[]).filter(x=>x && typeof x.name==='string' && /^https?:\/\//i.test(x.url||'')).slice(0,20)
    .map(x=>`<li><a href="${escapeHtml(x.url)}" rel="noopener noreferrer">${escapeHtml(x.name)}</a></li>`).join('');
  return items ? `<h2>Sources</h2><ul class="sourcelist">${items}</ul>` : '';
}
// Under the headline: when the story was published (the time too, when it was stored), after a correction when it was
// updated, and about how long it takes to read.
function dateline(r) {
  const parts=[];
  if(r.published_at>0) parts.push(`Published <time datetime="${isoTime(r.published_at)}">${escapeHtml(shownTime(r.published_at))}</time>`);
  else if(r.date) parts.push(`Published <time datetime="${escapeHtml(r.date)}">${escapeHtml(storyDay(r.date))}</time>`);
  if(r.correction && r.corrected_at>0) parts.push(`Updated <time datetime="${isoTime(r.corrected_at)}">${escapeHtml(shownDay(r.corrected_at))}</time>`);
  parts.push(escapeHtml(readTimeText(readMinutes(r.title,r.summary,r.unclear))));
  return `<p class="dateline">${parts.join(' · ')}</p>`;
}
// A dated correction, right under the title: "Correction · Updated Dec 5, 2026: what changed".
function correctionLine(r) {
  if(!r.correction) return '';
  const when=r.corrected_at>0 ? ` · Updated <time datetime="${isoTime(r.corrected_at)}">${escapeHtml(shownDay(r.corrected_at))}</time>` : '';
  return `<p class="message correction"><strong>Correction</strong>${when}: ${escapeHtml(r.correction)}</p>`;
}
const tagLink = (base,name,slug,area) => slug ? `<a href="${escapeHtml(base+tagPath(slug,area))}">${escapeHtml(name)}</a>` : escapeHtml(name);
// Key facts (draftrules.js), when the story has them: who, what, when, where, why and how as a plain list.
function factsMarkup(raw) {
  const f=readFacts(raw);
  if(!f) return '';
  return `<h2>Key facts</h2><dl class="facts storyfacts">${FACT_KEYS.filter(k=>f[k]).map(k=>`<dt>${FACT_NAMES[k]}</dt><dd>${escapeHtml([].concat(f[k]).join(', '))}</dd>`).join('')}</dl>`;
}
// The story itself, in the page as sent, so search engines and readers without JavaScript see it. The app replaces it
// with the full story view when it starts.
function storyMarkup(r,base,more=[]) {
  return `<article class="article ssr"><p class="eyebrow">${tagLink(base,r.category,r.slug,r.area)}${r.date?` · ${escapeHtml(storyDay(r.date))}`:''}</p>`+
    `<h1 class="storytitle">${escapeHtml(r.title)}</h1>`+dateline(r)+correctionLine(r)+factsMarkup(r.facts)+
    (r.facts?'<h2>What happened</h2>':'')+paragraphs(r.summary)+(r.unclear?`<h2>What remains unclear</h2>${paragraphs(r.unclear)}`:'')+sourceList(r.sources)+moreMarkup(r,more,base)+
    `<p><a href="${escapeHtml(base+'/')}">More stories on LarkPoint</a></p></article>`;
}
// A plain list of story links with their dates.
const titleList = (rows,base) => `<ul class="ssr-list">${rows.map(m=>`<li><a href="${escapeHtml(`${base}/story/${m.id}`)}">${escapeHtml(m.title)}</a>`+
  `${m.date?` <span class="meta">${escapeHtml(storyDay(m.date))}</span>`:''}</li>`).join('')}</ul>`;
// "More in <tag>": the newest other public stories in the story's tag, and a link to the tag's page.
function moreMarkup(r,more,base) {
  if(!more.length) return '';
  return `<h2>More in ${escapeHtml(r.category)}</h2>${titleList(more,base)}`+
    (r.slug ? `<p><a href="${escapeHtml(base+tagPath(r.slug,r.area))}">All ${escapeHtml(r.category)} stories</a></p>` : '');
}
function storyList(rows,base) {
  const items=rows.map(r=>`<li><a href="${escapeHtml(`${base}/story/${r.id}`)}">${escapeHtml(r.title)}</a> <span class="meta">${escapeHtml(r.category)}`+
    `${r.source_count>0 ? ` · ${r.source_count} ${r.source_count===1 ? 'source' : 'sources'}` : ''}</span>`+
    `<p>${escapeHtml(lead(r.summary))}</p></li>`).join('');
  return items ? `<ul class="ssr-list">${items}</ul>` : '';
}
// Links to the site's other pages, so search engines can find them from any page.
function siteLinks(base,tags=[]) {
  const a = (path,text) => `<a href="${escapeHtml(base+path)}">${escapeHtml(text)}</a>`;
  const desk = area => tags.filter(t=>(t.area||'us')===area);
  return `<nav class="ssr-links" aria-label="More from LarkPoint"><p>${a('/about','About and editorial standards')} · ${a('/corrections','Corrections')} · ${a('/brief','Today\'s brief')} · `+
    `${a('/privacy','Privacy & cookies')} · ${a('/terms','Terms of use')} · ${a('/feed.xml','RSS feed')}`+
    `${now()>=YEAR_REVEAL ? ` · ${a(YEAR_PATH,fillSlots(YEAR_TEXT.title,{year:YEAR}))}` : ''}</p>`+
    `<p>Desks: ${Object.keys(AREA_NAMES).map(k=>a(AREA_PATHS[k],AREA_NAMES[k])).join(' · ')}</p>`+
    Object.keys(AREA_NAMES).filter(k=>desk(k).length).map(k=>`<p>${escapeHtml(AREA_NAMES[k])} tags: ${desk(k).map(t=>tagLink(base,t.name,t.slug,t.area)).join(' · ')}</p>`).join('')+'</nav>';
}
// pages.js items: a sentence, a sentence that starts with a link to one of the site's pages, or {parts} with links to
// other websites (a new tab, and the other site isn't told which page the reader came from).
const outsideLink = p => `<a href="${escapeHtml(p.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.label)}</a>`;
const sectionItem = (i,base) => typeof i==='string' ? escapeHtml(i)
  : i.parts ? i.parts.map(p=>typeof p==='string' ? escapeHtml(p) : outsideLink(p)).join('')
  : `<a href="${escapeHtml(base+i.link)}">${escapeHtml(i.label)}</a>: ${escapeHtml(i.text)}`;
const sectionList = (sections,base) => sections.map(s=>`<h2>${escapeHtml(s.title)}</h2><ul>${s.items.map(i=>`<li>${sectionItem(i,base)}</li>`).join('')}</ul>`).join('');
// The newest public stories (in the news desk's newest-first order), for the pages that say a story or tag wasn't found.
// A failed read just leaves the list out.
const LATEST_ON_MISSING = 5;
const latestStories = env => env.DB.prepare(`SELECT s.id,s.title,s.date FROM stories s WHERE ${PUBLIC} ORDER BY s.date DESC,s.id DESC LIMIT ${LATEST_ON_MISSING}`)
  .all().then(r=>r.results,()=>[]);
const latestMarkup = (rows,base) => rows.length ? `<h2>Latest stories</h2>${titleList(rows,base)}` : '';
// About's "Meet the team": the line, the picture (a smaller file on phones) and the same list written out as text.
// The picture's address is relative, so it loads from whichever address the page came from (the security policy allows only that).
const teamMarkup = () => `<h2>${escapeHtml(TEAM_TITLE)}</h2><p>${escapeHtml(TEAM_LINE)}</p><figure class="teamfig"><img src="${escapeHtml(TEAM_IMAGE.src)}" `+
  `srcset="${escapeHtml(`${TEAM_IMAGE.small} 800w, ${TEAM_IMAGE.src} 1600w`)}" sizes="(max-width: 820px) 100vw, 780px" width="${TEAM_IMAGE.width}" `+
  `height="${TEAM_IMAGE.height}" alt="${escapeHtml(TEAM_IMAGE.alt)}" loading="lazy" decoding="async"></figure>`+
  `<ul class="team">${ABOUT_TEAM.map(m=>`<li${m.human ? ' class="human"' : ''}><strong>${escapeHtml(m.name)}</strong>: ${escapeHtml(m.job)}</li>`).join('')}</ul>`;
const pageMarkup = (title,deck,body,base) => `<section class="article ssr"><h1 class="storytitle">${escapeHtml(title)}</h1>`+
  (deck ? `<p class="deck">${escapeHtml(deck)}</p>` : '')+body+`<p><a href="${escapeHtml(base+'/')}">Back to the news desk</a></p></section>`;
// Year in Feathers' page as sent (yearinfeathers.js), in English like the server's other pages; the app shows the same
// words (pages.js YEAR_TEXT) in the reader's language. Totals and public stories only, and the most read in order only.
const fillSlots = (text,values) => text.replace(/\{(\w+)\}/g,(all,k)=>values[k] ?? all);
const thousands = n => Number(n || 0).toLocaleString('en-US');
const NO_PAGE = 'Sorry, there\'s no page at this address. It may have moved, or the link may have a typo.';
function yearMarkup(y,base) {
  const tiles = pairs => `<dl class="statrow yearnums">${pairs.map(([label,value])=>`<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>`;
  const status = !y.shown ? fillSlots(YEAR_TEXT.preview,{when:shownTime(YEAR_REVEAL)}) : y.final ? fillSlots(YEAR_TEXT.final,{year:y.year}) : YEAR_TEXT.counting;
  const top = y.top && (y.top.path ? `<a href="${escapeHtml(base+y.top.path)}">${escapeHtml(y.top.name)}</a>` : escapeHtml(y.top.name));
  const read = !y.counted ? '' : `<h2>${escapeHtml(YEAR_TEXT.read)}</h2>`+(y.read.length
    ? `<ol class="yearread">${y.read.map(s=>`<li><a href="${escapeHtml(`${base}/story/${s.id}`)}">${escapeHtml(s.title)}</a> <span class="meta">${escapeHtml(s.category)}</span></li>`).join('')}</ol>`+
      `<p class="small-print muted">${escapeHtml(fillSlots(YEAR_TEXT.readNote,{date:storyDay(y.readFrom)}))} ${escapeHtml(YEAR_TEXT.readLeft)}</p>`
    : `<p>${escapeHtml(YEAR_TEXT.readNone)}</p>`);
  return `<p class="small-print muted">${escapeHtml(status)}</p><h2>${escapeHtml(YEAR_TEXT.numbers)}</h2>`+
    tiles([[YEAR_TEXT.stories,thousands(y.stories)],[YEAR_TEXT.sources,thousands(y.sources)],[YEAR_TEXT.outlets,thousands(y.outlets)],
      [YEAR_TEXT.corrections,thousands(y.corrections)],[YEAR_TEXT.languages,thousands(y.languages)]])+
    (y.busiest ? `<h2>${escapeHtml(YEAR_TEXT.busiest)}</h2><p>${escapeHtml(storyDay(y.busiest.day))} · ${escapeHtml(fillSlots(YEAR_TEXT.busiestCount,{n:thousands(y.busiest.stories)}))}</p>` : '')+
    (top ? `<h2>${escapeHtml(YEAR_TEXT.topTag)}</h2><p>${top} · ${escapeHtml(fillSlots(YEAR_TEXT.topTagCount,{n:thousands(y.top.stories)}))}</p>` : '')+
    `<h2>${escapeHtml(YEAR_TEXT.desks)}</h2>`+tiles(Object.keys(AREA_NAMES).map(k=>[AREA_NAMES[k],thousands(y.desks?.[k])]))+read+
    `<h2>${escapeHtml(YEAR_TEXT.about)}</h2><ul>${YEAR_TEXT.aboutItems.map(i=>`<li>${escapeHtml(fillSlots(i,{year:y.year}))}</li>`).join('')}</ul>`+
    `<h2>${escapeHtml(YEAR_TEXT.thanks)}</h2><p>${escapeHtml(fillSlots(YEAR_TEXT.thanksLine,{next:y.next}))}</p>`;
}
const SITE_TITLE = 'LarkPoint | Free news in plain language, with sources';
const SITE_DESCRIPTION = 'Free U.S., world and California news in plain language: what happened, what remains unclear, and the sources behind it.';
const TAG_LIMIT = 30;
// What each page shows before the app starts: its status, title, description, address, extra head tags and content.
async function viewPage(env,view,base,privacy) {
  if(view.kind==='story') {
    const [found,more]=await env.DB.batch([env.DB.prepare(`SELECT s.id,s.title,s.summary,s.unclear,s.sources,s.facts,s.category,s.date,s.correction,s.corrected_at,${PUBLISHED_AT} AS at,${PUBLISHED_EXACT} AS published_at,
      (SELECT slug FROM categories c WHERE c.name=s.category) AS slug,(SELECT area FROM categories c WHERE c.name=s.category) AS area
      FROM stories s WHERE s.id=? AND ${PUBLIC}`).bind(view.id),moreInTag(env,view.id)]);
    const r=found.results[0];
    // A story link to something that isn't public is still the site (it says the story is unavailable), with a 404 status.
    if(!r) return {status:404,title:'Story not found | LarkPoint',description:'This story isn\'t available on LarkPoint. It may have been taken down, or the link may be wrong.',
      body:pageMarkup('Story not found','This story isn\'t available. It may have been taken down after its 30 days, or the link may be wrong.',
        latestMarkup(await latestStories(env),base)+siteLinks(base),base)};
    const link=`${base}/story/${r.id}`, title=oneLine(r.title), about=previewText(r.summary);
    const published=r.at ? isoTime(r.at) : undefined;
    const modified=r.corrected_at>r.at ? isoTime(r.corrected_at) : '';
    // The story's own share picture, drawn by the share-image Worker (cards/). ?v= changes with the headline or tag, so
    // link previews fetch the new picture after an edit.
    const image=`${base}/og/story/${r.id}.png?v=${cardVersion(r)}`;
    const article={'@context':'https://schema.org','@type':'NewsArticle',headline:title.slice(0,110),description:about,
      datePublished:published,dateModified:modified || published,
      articleSection:r.category,mainEntityOfPage:link,url:link,image:[image],isAccessibleForFree:true,
      ...(r.correction ? {correction:{'@type':'CorrectionComment',text:oneLine(r.correction),...(r.corrected_at>0 ? {datePublished:isoTime(r.corrected_at)} : {})}} : {}),
      author:{'@type':'Organization',name:'LarkPoint',url:base+'/'},publisher:organization(base)};
    return {status:200,title:title+' | LarkPoint',description:about,path:`/story/${r.id}`,type:'article',image,imageAlt:title,
      head:metaTag('property','article:section',r.category)+metaTag('property','article:published_time',published||r.date)+
        (modified ? metaTag('property','article:modified_time',modified)+metaTag('property','og:updated_time',modified) : '')+ldJson(article),
      body:storyMarkup(r,base,more.results)};
  }
  if(view.kind==='tag') {
    const found=await env.DB.prepare('SELECT name,slug,area FROM categories WHERE slug=?').bind(view.slug).first();
    // /california/<name> only finds California tags. A California tag reached by /tag/<short id> moves to its own page.
    const tag=found && (view.area!=='ca' || found.area==='ca') ? found : null;
    if(tag && tag.area==='ca' && view.area!=='ca') return {redirect:tagPath(tag.slug,tag.area)};
    if(!tag) {
      const [latest,tags]=await Promise.all([latestStories(env),categoryList(env)]);
      return {status:404,title:'Tag not found | LarkPoint',description:'LarkPoint has no tag with that name.',
        body:pageMarkup('Tag not found','LarkPoint has no tag with that name.',latestMarkup(latest,base)+siteLinks(base,tags),base)};
    }
    const rows=(await env.DB.prepare(`SELECT s.id,s.title,s.category,s.summary,${SOURCE_COUNT} AS source_count,${PUBLISHED_AT} AS at FROM stories s WHERE ${PUBLIC} AND s.category=?
      ORDER BY at DESC,s.id DESC LIMIT ${TAG_LIMIT}`).bind(tag.name).all()).results;
    const about=tagDeck(tag.name);
    return {status:200,title:tagTitle(tag.name),description:about,path:tagPath(tag.slug,tag.area),type:'website',
      body:pageMarkup(tag.name,about,(rows.length ? `<h2>Latest stories</h2>${storyList(rows,base)}` : '<p>No stories in this tag right now.</p>')+
        `<p><a href="${escapeHtml(`${base}/feed.xml?tag=${encodeURIComponent(tag.slug)}`)}">RSS feed for ${escapeHtml(tag.name)}</a></p>`,base)};
  }
  if(view.kind==='area') {
    // A desk's page (/us, /california): its newest stories, including those from the other desk that also show here.
    const [rows,tags]=await Promise.all([env.DB.prepare(`SELECT s.id,s.title,s.category,s.summary,${SOURCE_COUNT} AS source_count,${PUBLISHED_AT} AS at
        FROM stories s WHERE ${PUBLIC} AND ${IN_AREA} ORDER BY at DESC,s.id DESC LIMIT ${TAG_LIMIT}`).bind(view.area,view.area).all().then(r=>r.results),categoryList(env)]);
    const name=AREA_NAMES[view.area], about=areaDeck(view.area);
    return {status:200,title:areaTitle(view.area),description:about,path:AREA_PATHS[view.area],type:'website',
      body:pageMarkup(name,about,(rows.length ? `<h2>Latest stories</h2>${storyList(rows,base)}` : `<p>No ${escapeHtml(name)} stories right now. New ones appear here once they're published.</p>`)+
        `<p><a href="${escapeHtml(`${base}/feed.xml?area=${view.area}`)}">RSS feed for ${escapeHtml(name)}</a></p>`+siteLinks(base,tags),base)};
  }
  if(view.kind==='year') {
    // Hidden until it appears (pages.js YEAR_REVEAL), except from an unlocked admin: until then it's a missing page.
    const p=await privacy;
    const y=view.year===YEAR ? await yearPage(env.DB,now(),{admin:p.admin}) : null;
    if(!y) return {status:404,title:'Page not found | LarkPoint',description:NO_PAGE,
      body:pageMarkup('Page not found',NO_PAGE,latestMarkup(await latestStories(env),base)+siteLinks(base),base)};
    const title=fillSlots(YEAR_TEXT.title,{year:y.year}), about=fillSlots(YEAR_TEXT.deck,{date:storyDay(y.hatched)});
    return {status:200,title:title+' | LarkPoint',description:about,path:YEAR_PATH,type:'website',
      image:yearCardReady(y) ? `${base}${YEAR_CARD_PATH}?v=${yearCardVersion(y)}` : undefined,
      imageAlt:`${title}: ${thousands(y.stories)} stories, ${thousands(y.sources)} sources, ${thousands(y.languages)} languages`,
      body:pageMarkup(title,about,yearMarkup(y,base)+siteLinks(base),base)};
  }
  if(view.kind==='connections') {
    // Power & money connections (connections.js): open to everyone since Dec 21, 2026. The page lists every chain for
    // search engines and readers without scripts; the app draws the full page from /api/connections.
    const p=await privacy;
    return {status:200,title:'Power & money connections | LarkPoint',description:CONNECTIONS_DECK,path:'/connections',type:'website',
      body:pageMarkup('Power & money connections',CONNECTIONS_DECK,connectionsMarkup(connectionsView({admin:p.admin}))+siteLinks(base),base)};
  }
  if(view.kind==='map') {
    // The Map tab (maps.js): the past week's placed stories by place, for search engines and readers without scripts;
    // the app draws the map itself from /api/map.
    const data=await mapData(env,{when:'week',t:now(),shard:assetShard(env)}).catch(()=>null);
    return {status:200,title:MAP_TITLE+' | LarkPoint',description:MAP_DECK,path:'/map',type:'website',
      body:pageMarkup(MAP_TITLE,MAP_DECK,mapMarkup(data,base)+siteLinks(base),base)};
  }
  if(view.kind==='history') {
    // History (history.js): the approved moments, oldest first, for search engines and readers without scripts; the app
    // draws the timeline from /api/history.
    const data=await historyData(env.DB,{lang:'en',moments:MOMENTS}).catch(()=>({moments:[]}));
    return {status:200,title:HISTORY_TITLE+' | LarkPoint',description:HISTORY_DECK,path:'/history',type:'website',
      body:pageMarkup(HISTORY_TITLE,HISTORY_DECK,historyMarkup(data)+siteLinks(base),base)};
  }
  if(view.kind==='terms') return {status:200,title:'Terms of use | LarkPoint',description:TERMS_DECK,path:'/terms',type:'website',
    body:pageMarkup('Terms of use',TERMS_DECK,sectionList(TERMS_SECTIONS,base)+siteLinks(base),base)};
  if(view.kind==='about') return {status:200,title:'About and editorial standards | LarkPoint',description:ABOUT_DECK,path:'/about',type:'website',
    body:pageMarkup('About LarkPoint',ABOUT_DECK,(at => sectionList(ABOUT_SECTIONS.slice(0,at),base)+teamMarkup()+sectionList(ABOUT_SECTIONS.slice(at),base))(
      ABOUT_SECTIONS.findIndex(s=>s.title===TEAM_AFTER)+1)+siteLinks(base),base)};
  if(view.kind==='corrections') {
    const rows=await correctionList(env);
    const list=rows.length ? `<h2>All corrections</h2><ul class="ssr-list">${rows.map(r=>`<li><a href="${escapeHtml(`${base}/story/${r.id}`)}">${escapeHtml(r.title)}</a> `+
        `<span class="meta">${escapeHtml(r.category)}${r.corrected_at>0 ? ` · Updated <time datetime="${isoTime(r.corrected_at)}">${escapeHtml(shownDay(r.corrected_at))}</time>` : ''}</span>`+
        `<p>${escapeHtml(r.correction)}</p></li>`).join('')}</ul>`
      : '<p>No story on the site has a correction right now.</p>';
    const policy=`<h2>How corrections work</h2><ul>${[...correctionsPolicy(),CORRECTIONS_NOTE].map(i=>`<li>${escapeHtml(i)}</li>`).join('')}</ul>`;
    return {status:200,title:'Corrections | LarkPoint',description:CORRECTIONS_DECK,path:'/corrections',type:'website',
      body:pageMarkup('Corrections',CORRECTIONS_DECK,policy+list+siteLinks(base),base)};
  }
  if(view.kind==='privacy') {
    // The same sections as the app's Privacy & cookies page, without the parts that depend on the visitor's choices.
    const p=await privacy;
    const choice=p.analytics ? 'Optional ads from Google AdSense, at the side or bottom of the page, and optional analytics (Cloudflare Web Analytics) load only if you say yes. Google uses cookies to choose and measure its ads; the analytics count visits without cookies.'
      : 'Optional ads from Google AdSense, at the side or bottom of the page, help pay for hosting. They load only if you say yes, and Google uses cookies to choose and measure them.';
    const sections=PRIVACY_SECTIONS.map(s=>({title:s.title,items:s.items.filter(i=>typeof i==='string' || i.parts)
      .map(i=>typeof i==='string' ? i.replace('{dailyLimit}',String(DAILY_CAP)) : i)}));
    return {status:200,title:'Privacy & cookies | LarkPoint',description:PRIVACY_DECK,path:'/privacy',type:'website',
      body:pageMarkup('Privacy & cookies',PRIVACY_DECK,`<h2>Tracking choice</h2><p>${escapeHtml(choice)}</p>`+sectionList(sections,base),base)};
  }
  if(view.kind==='brief') {
    const data=await briefData(env,null);
    const about='What\'s new on LarkPoint in the last 24 hours: the newest stories from each tag.';
    const tagBlock = t => `<h3>${escapeHtml(t.name)} · ${t.total} new</h3>`+storyList(t.stories.map(x=>({...x,category:t.name,summary:x.lead})),base);
    const body=data.total ? Object.keys(AREA_NAMES).map(k=>[k,data.tags.filter(t=>t.area===k)]).filter(([,list])=>list.length)
        .map(([k,list])=>`<h2>${escapeHtml(AREA_NAMES[k])}</h2>`+list.map(tagBlock).join('')).join('')
      : '<p>Nothing new was published in the last 24 hours. The news desk has everything from the last 30 days.</p>';
    return {status:200,title:'Today\'s brief | LarkPoint',description:about,path:'/brief',type:'website',body:pageMarkup('Today\'s brief',about,body,base)};
  }
  const [latest,tags]=await Promise.all([env.DB.prepare(`SELECT s.id,s.title,s.category,s.summary,${SOURCE_COUNT} AS source_count,${PUBLISHED_AT} AS at FROM stories s WHERE ${PUBLIC}
      ORDER BY at DESC,s.id DESC LIMIT 30`).all().then(r=>r.results),categoryList(env)]);
  return {status:200,title:SITE_TITLE,description:SITE_DESCRIPTION,path:'/',type:'website',
    head:ldJson({'@context':'https://schema.org','@graph':[{'@type':'WebSite','@id':base+'/#website',url:base+'/',name:'LarkPoint',
      publisher:{'@id':base+'/#org'}},organization(base)]}),
    body:`<section class="article ssr"><h1 class="storytitle">LarkPoint news desk</h1><p class="deck">${escapeHtml(SITE_DESCRIPTION)}</p>`+
      (latest.length ? `<h2>Latest stories</h2>${storyList(latest,base)}` : '')+siteLinks(base,tags)+'</section>'};
}
const categoryList = async env => (await env.DB.prepare('SELECT name,slug,area FROM categories ORDER BY position,name').all()).results;
// Each changed tag is rewritten whole, with every value escaped here.
const metaTag = (attr,name,value) => `<meta ${attr}="${name}" content="${escapeHtml(value)}">`;
// Pages the server sends: the app's page with this view's title, preview tags and content filled in, so search engines,
// link previews and readers without JavaScript get the real page. The app takes over when it starts.
async function mainPage(req,env,view) {
  // Always fetch the page fresh, so every response carries this visitor's own security policy.
  const fresh=new Headers(req.headers);
  fresh.delete('If-None-Match'); fresh.delete('If-Modified-Since');
  const url=new URL(req.url);
  const res=await env.ASSETS.fetch(new Request(view.kind==='home' ? req.url : url.origin+'/',{method:req.method,headers:fresh}));
  if (!res.ok || !(res.headers.get('Content-Type')||'').includes('text/html')) return res;
  const base=siteBase(env,url);
  const privacy=getSession(req,env).then(session=>privacyState(req,env,session));
  const [p,page,notice]=await Promise.all([privacy,viewPage(env,view,base,privacy),maintenanceOn(env)]);
  // An older address for a page that has its own now (/tag/calegislature is /california/legislature).
  if(page.redirect) return new Response(null,{status:301,headers:{...SECURITY,Location:base+page.redirect+url.search,'Cache-Control':'public, max-age=3600'}});
  const headers=new Headers(res.headers);
  for (const [k,v] of Object.entries(SECURITY)) headers.set(k,v);
  // A reader who said yes to ads (ads.js) gets Google's supported policy with a new nonce for this page, and a referrer
  // Google's consent messages can read. Everyone else keeps the strict policy and sends no referrer.
  const ads=p.ads && page.status===200, nonce=ads ? newNonce() : '';
  headers.set('Content-Security-Policy',ads ? adPageCsp(nonce) : pageCsp(p.tracking));
  if(ads) headers.set('Referrer-Policy','strict-origin-when-cross-origin');
  headers.set('Cache-Control','private, no-store');
  headers.set('Vary','Cookie, Sec-GPC');
  headers.delete('Content-Length');
  // Every page is rewritten for its own view and visitor, so index.html's ETag and Last-Modified don't describe it.
  for (const k of ['ETag','Last-Modified','CF-Cache-Status']) headers.delete(k);
  const response=new Response(res.body,{status:page.status,headers});
  if(req.method==='HEAD') return response;
  const swap = html => ({element(e){e.replace(html,{html:true});}});
  const link=page.path ? base+page.path : '';
  // The page title, the description and their preview copies always match.
  let rewrite=new HTMLRewriter()
    .on('meta[property="og:image"]',swap(metaTag('property','og:image',page.image || base+'/og-card.jpg')))
    .on('meta[property="og:image:alt"]',swap(metaTag('property','og:image:alt',page.imageAlt || 'LarkPoint: free news in plain language')))
    .on('title',{element(e){e.setInnerContent(page.title);}})
    .on('meta[name="description"]',swap(metaTag('name','description',page.description)))
    .on('meta[property="og:description"]',swap(metaTag('property','og:description',page.description)))
    .on('meta[property="og:title"]',swap(metaTag('property','og:title',page.title)))
    .on('meta[property="og:type"]',swap(metaTag('property','og:type',page.type || 'website')))
    .on('head',{element(e){e.append((link ? `<link rel="canonical" href="${escapeHtml(link)}">`+metaTag('property','og:url',link) : '')+
      metaTag('name','twitter:title',page.title)+metaTag('name','twitter:description',page.description)+(page.head || ''),{html:true});}})
    .on('main#main',{element(e){e.setInnerContent(page.body,{html:true});}});
  // A deploy is about to go live (maintenance.js): the notice goes at the top of the site header.
  if(notice) rewrite=rewrite.on('body > header',{element(e){e.prepend(MAINTENANCE_HTML,{html:true});}});
  // Ads: every script on the page gets this page's nonce, and the AdSense loader goes at the end of the head.
  if(ads) rewrite=rewrite.on('script',{element(e){e.setAttribute('nonce',nonce);}})
    .on('head',{element(e){e.append(adScriptTag(nonce),{html:true});}});
  return rewrite.transform(response);
}
async function privacyUpdate(req,env,session,data) {
  if(!data || typeof data!=='object' || Array.isArray(data)) return error('Expected an object.',400);
  const extra={};
  if (data.consent!==undefined) {
    if (!['yes','no',null].includes(data.consent)) return error('Choose yes, no, or reset.',400);
    extra['Set-Cookie']=consentCookie(data.consent);
  }
  if (data.noTrack!==undefined) {
    if (typeof data.noTrack!=='boolean') return error('Choose on or off.',400);
    if (!session) return error('Sign in to save this on your account.',401);
    const c=configFor(env);
    // The admin account's setting can only be changed after the admin check (password + email code).
    if (c && !c.invalid && session.userId===c.ownerId && !session.admin) return error('Unlock admin access first (Account, then ?). The admin account\'s tracking setting needs the admin check.',403);
    await env.DB.prepare('UPDATE users SET no_track=? WHERE id=?').bind(data.noTrack?1:0,session.userId).run();
    if (data.noTrack) extra['Set-Cookie']=consentCookie('no');
  }
  // Reflect the new choice in the reply, before the browser stores the cookie.
  const headers=new Headers(req.headers);
  if (extra['Set-Cookie']) {
    const value=extra['Set-Cookie'].match(/=([a-z]*);/)[1];
    const others=(headers.get('Cookie')||'').split(/; */).filter(x=>x && !x.startsWith(CONSENT_COOKIE+'='));
    if (value) others.push(`${CONSENT_COOKIE}=${value}`);
    headers.set('Cookie',others.join('; '));
  }
  return json(await privacyState(new Request(req.url,{headers}),env,session),200,extra);
}

// ---- Reactions without an account --------------------------------------------------------------
// Readers without an account can react, but only temporarily: a random cookie lets this browser see its own
// reactions for 24 hours. They never shape recommendations, and the admin's log shows them under a throwaway
// bot-style name (LARKHIDED-bot-XXXXXX). No account, IP address or device details are stored.
const GUEST_COOKIE = '__Host-lark_guest';
const GUEST_AGE = 86400;
const guestCookie = value => `${GUEST_COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${GUEST_AGE}`;
const guestToken = req => req.headers.get('Cookie')?.match(/(?:^|; *)__Host-lark_guest=([a-f0-9]{64})(?:;|$)/)?.[1] ?? null;
// This browser's latest reaction per story from the last 24 hours: Map(story id -> reaction).
async function guestReactions(env,token) {
  if (!token) return new Map();
  const rows=await env.DB.prepare(`SELECT g.story_id AS id,g.reaction FROM guest_reactions g WHERE g.guest_id=? AND g.created_at>?
    AND NOT EXISTS (SELECT 1 FROM guest_reactions h WHERE h.guest_id=g.guest_id AND h.story_id=g.story_id AND h.rowid>g.rowid)`)
    .bind(sha(token),now()-GUEST_AGE).all();
  return new Map(rows.results.filter(r=>r.reaction).map(r=>[r.id,r.reaction]));
}
async function guestReact(req,env,data) {
  const id=Number(data.id), value=data.reaction;
  if(!Number.isSafeInteger(id)||id<1) return error('Choose a valid story.',400);
  if(value!==null && !Object.hasOwn(REACTION_SCORE,value)) return error('Choose a listed reaction.',400);
  const c=configFor(env);
  if(!c || c.invalid) return error('Sign in to react to stories.',401);
  const ip=req.headers.get('CF-Connecting-IP') || 'local';
  if(!await rateLimit(env,'guest-react:'+mac(c,'rate:'+ip),40,600)) return busy();
  if(!await env.DB.prepare(`SELECT 1 FROM stories s WHERE s.id=? AND ${PUBLIC}`).bind(id).first()) return error('Story unavailable.',404);
  let token=guestToken(req);
  const headers={};
  if(!token) { token=randomBytes(32).toString('hex'); headers['Set-Cookie']=guestCookie(token); }
  const guestId=sha(token);
  if(!await rateLimit(env,'guest:'+guestId,60,3600)) return busy();
  await env.DB.prepare('INSERT INTO guest_reactions(guest_id,label,story_id,reaction,created_at) VALUES(?,?,?,?,?)')
    .bind(guestId,guestLabel(sha('label:'+guestId)),id,value,now()).run();
  return json({ok:true,temporary:true},200,headers);
}

// A real reader had a story on screen (views.js, public/app.js). The answer is always an empty 204, counted or not, so it
// says nothing about the reader, the story or the counts. Bots, the owner's account, a network over the limit and stories
// that aren't public aren't counted. An account set to "Never track my account", or a browser sending Global Privacy
// Control, counts only in the day's totals, like a guest, with nothing by username.
const NO_CONTENT = () => new Response(null,{status:204,headers:{'Cache-Control':'private, no-store',...SECURITY}});
async function countView(req,env,session,data) {
  const id=Number(data?.story), n=Number(data?.n);
  if(!Number.isSafeInteger(id) || id<1 || !Number.isSafeInteger(n) || n<1) return error('Choose a valid story.',400);
  const c=configFor(env);
  if(!c || c.invalid || isBot(req.headers.get('User-Agent')) || session?.userId===c.ownerId) return NO_CONTENT();
  const ip=req.headers.get('CF-Connecting-IP') || 'local';
  if(!await rateLimit(env,'view:'+mac(c,'rate:'+ip),VIEW_LIMIT,600)) return NO_CONTENT();
  if(!await env.DB.prepare(`SELECT 1 FROM stories s WHERE s.id=? AND ${PUBLIC}`).bind(id).first()) return NO_CONTENT();
  let userId=session?.userId || null;
  if(userId && req.headers.get('Sec-GPC')==='1') userId=null;
  if(userId) {
    try { if((await env.DB.prepare('SELECT no_track FROM users WHERE id=?').bind(userId).first())?.no_track) userId=null; }
    catch { userId=null; } // If the setting can't be read, count without the username.
  }
  await env.DB.batch(viewWrites(env.DB,{day:pacificDay(now()),story:id,n,userId}));
  return NO_CONTENT();
}

// Tags, in the order the site shows them. Adding a tag is one INSERT into the categories table.
// Every correction to a public story, newest first: the /corrections page and /api/corrections.
const CORRECTIONS_LIMIT = 200;
async function correctionList(env) {
  return (await env.DB.prepare(`SELECT s.id,s.title,s.category,s.correction,s.corrected_at,
      (SELECT slug FROM categories c WHERE c.name=s.category) AS slug FROM stories s
    WHERE ${PUBLIC} AND coalesce(s.correction,'')<>'' ORDER BY s.corrected_at DESC,s.id DESC LIMIT ${CORRECTIONS_LIMIT}`).all()).results;
}
async function categories(env) {
  const rows = await env.DB.prepare('SELECT name,slug,area FROM categories ORDER BY position,name').all();
  // areas: each tag's desk, 'us' (U.S. & World) or 'ca' (California).
  return json({categories:rows.results.map(r=>r.name),slugs:Object.fromEntries(rows.results.map(r=>[r.name,r.slug])),
    areas:Object.fromEntries(rows.results.map(r=>[r.name,r.area]))},200,OFFLINE_COPY);
}

// ---- RSS feeds: /feed.xml (every tag), /feed.xml?tag=<slug> and one per desk, /feed.xml?area=us or ?area=ca.
// The newest public stories only, newest first.
const RSS_LIMIT = 50;
const xmlText = v => String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'')
  .replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]);
async function rssFeed(req,env,url) {
  const slug=url.searchParams.get('tag'), asked=url.searchParams.get('area');
  const tag=slug===null ? null : await env.DB.prepare('SELECT name,slug FROM categories WHERE slug=?').bind(slug.slice(0,60)).first();
  const area=slug===null && asked!==null && Object.hasOwn(AREA_NAMES,asked) ? asked : null;
  const headers={...SECURITY,'Cross-Origin-Resource-Policy':'cross-origin','Access-Control-Allow-Origin':'*'};
  if((slug!==null && !tag) || (slug===null && asked!==null && !area)) return new Response(`No ${slug!==null ? 'tag' : 'desk'} has that name. See the RSS feeds page on LarkPoint for the list.`,
    {status:404,headers:{...headers,'Content-Type':'text/plain; charset=utf-8','Cache-Control':'public, max-age=300'}});
  const rows=(await env.DB.prepare(`SELECT s.id,s.category,s.title,s.date,s.summary,${PUBLISHED_AT} AS at
    FROM stories s WHERE ${PUBLIC}${tag?' AND s.category=?':area?` AND ${IN_AREA}`:''} ORDER BY at DESC,s.id DESC LIMIT ${RSS_LIMIT}`)
    .bind(...(tag?[tag.name]:area?[area,area]:[])).all()).results;
  const base=siteBase(env,url);
  const when = r => new Date(r.at*1000).toUTCString();
  const self=`${base}/feed.xml${tag?'?tag='+encodeURIComponent(tag.slug):area?'?area='+area:''}`;
  const named=tag ? tag.name : area ? AREA_NAMES[area] : '';
  const items=rows.map(r=>{
    const link=`${base}/story/${r.id}`;
    return `<item><title>${xmlText(r.title)}</title><link>${xmlText(link)}</link><guid isPermaLink="true">${xmlText(link)}</guid>`+
      `<pubDate>${when(r)}</pubDate><category>${xmlText(r.category)}</category><description>${xmlText(r.summary)}</description></item>`;
  }).join('\n');
  const xml=`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>${xmlText(named ? `LarkPoint: ${named}` : 'LarkPoint')}</title><link>${xmlText(base+(area ? AREA_PATHS[area] : '/'))}</link>
<atom:link href="${xmlText(self)}" rel="self" type="application/rss+xml"/>
<description>${xmlText(`Free news in plain language${tag ? `, tagged ${tag.name}` : area ? ` from the ${AREA_NAMES[area]} desk` : ''}: what happened, what remains unclear, and the sources behind it.`)}</description>
<language>en-us</language>${rows.length ? `<lastBuildDate>${when(rows[0])}</lastBuildDate>` : ''}
${items}
</channel></rss>`;
  return new Response(req.method==='HEAD' ? null : xml,{headers:{...headers,'Content-Type':'application/rss+xml; charset=utf-8','Cache-Control':'public, max-age=300'}});
}

// minutes: about how long the story takes to read (public/reading.js). at: when LarkPoint published it, so the app can
// mark stories published since the reader's last visit.
// video: the story's source video for Shorts (videos.js), only when it has one.
// facts: who, what, when and where from the story's key facts (draftrules.js), for the news desk's Key facts view; why
// and how are only on the story itself. Older stories have none.
const DESK_FACTS = ['who','what','when','where'];
const publicRow = ({terms,unclear,video,facts,...story}) => {
  const clip = parseVideo(video);
  const known = readFacts(facts);
  const brief = known ? Object.fromEntries(DESK_FACTS.filter(k => known[k]).map(k => [k,known[k]])) : null;
  return {...story,minutes:readMinutes(story.title,story.summary,unclear),...(clip ? {video:clip} : {}),...(brief ? {facts:brief} : {})};
};
// Search: up to 6 words, each found anywhere in a story's title, summary, tag or key facts (any letter case). Nothing is
// saved. The key facts are stored as JSON, so the six fact names (who, what...) aren't looked for there.
// D1 refuses a LIKE pattern over 50 bytes, so a very long word is cut to fit, counting its % signs and ! escapes.
const LIKE_MAX = 50;
const likeOf = w => '%' + w.replace(/[!%_]/g,'!$&') + '%';
function fitLike(word) {
  const chars = Array.from(word);
  while (chars.length && new TextEncoder().encode(likeOf(chars.join(''))).length > LIKE_MAX) chars.pop();
  return chars.join('');
}
function searchWords(q) {
  return String(q || '').slice(0,100).toLowerCase().split(/\s+/)
    .map(w => fitLike(w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,''))).filter(w => w.length >= 2).slice(0,6);
}
const FACT_WORDS = new Set(['who','what','when','where','why','how']);
function searchFilter(words) {
  const inFacts = w => !FACT_WORDS.has(w);
  return {sql: words.map(w => "(s.title LIKE ? ESCAPE '!' OR s.summary LIKE ? ESCAPE '!' OR s.category LIKE ? ESCAPE '!'" +
      (inFacts(w) ? " OR s.facts LIKE ? ESCAPE '!'" : '') + ')').join(' AND '),
    params: words.flatMap(w => Array(inFacts(w) ? 4 : 3).fill(likeOf(w)))};
}
// The news desk. sort: recommended (likes + fresh news), newest, oldest, preferred (most preferred first) or least.
// Without ?sort= it opens the way the reader chose in Preferences (recommended unless changed), or newest for guests.
// The preference orders need a signed-in reader with reactions or tag settings; otherwise it's newest first, and
// "needs" says why, so the page can explain.
async function feed(req,env,session,url) {
  const words = searchWords(url.searchParams.get('q'));
  const filter = words.length ? searchFilter(words) : {sql:'',params:[]};
  const t = now();
  // Today, This week or This month (search.js): stories dated within that many Pacific days.
  const when = url.searchParams.get('when'), from = whenFrom(when,t);
  if (from) { filter.sql = (filter.sql ? filter.sql + ' AND ' : '') + 's.date>=?'; filter.params.push(from); }
  // Who or where (facets.js): stories whose key facts name that person, group or place.
  const facet = {who: facetFilter(url.searchParams.get('who')), where: facetFilter(url.searchParams.get('where'))};
  for (const key of ['who','where']) {
    const found = facetSql(key,facet[key]);
    if (!found) { facet[key] = ''; continue; }
    filter.sql = (filter.sql ? filter.sql + ' AND ' : '') + found.sql;
    filter.params.push(...found.params);
  }
  // One desk (?area=us or ?area=ca): its own tags' stories, and the other desk's that the editor also put on it.
  const area = Object.hasOwn(AREA_NAMES,url.searchParams.get('area') ?? '') ? url.searchParams.get('area') : null;
  if (area) { filter.sql = (filter.sql ? filter.sql + ' AND ' : '') + IN_AREA; filter.params.push(area,area); }
  // Shorts (?video=1): only the stories with a source video, newest first and never ranked, from every day and both
  // desks, so the few videos aren't lost among the newest stories. Not kept for offline reading: videos need a connection.
  const videos = url.searchParams.get('video') === '1';
  if (videos) filter.sql = (filter.sql ? filter.sql + ' AND ' : '') + 's.video IS NOT NULL';
  const profile = session && !videos ? await loadProfile(env,session.userId,t) : null;
  const asked = url.searchParams.get('sort');
  const sort = videos ? 'newest' : SORTS.includes(asked) ? asked : profile?.sort || 'newest';
  let used = sort, needs;
  if (['recommended','preferred','least'].includes(sort) && !profile?.any) { used = 'newest'; needs = session ? 'reactions' : 'account'; }
  const ranked = !['newest','oldest'].includes(used);
  const result = await env.DB.prepare(`SELECT ${fields},s.terms,s.unclear,s.video,s.facts,${PUBLISHED_AT} AS at,r.reaction
    FROM stories s LEFT JOIN reactions r ON r.story_id=s.id AND r.user_id=?
    WHERE ${PUBLIC}${filter.sql ? ' AND ' + filter.sql : ''}
    ORDER BY ${used === 'oldest' ? 's.date ASC,s.id ASC' : 's.date DESC,s.id DESC'} LIMIT ${ranked ? RANK_POOL : FEED_LIMIT}`)
    .bind(session?.userId ?? '',...filter.params).all();
  const rows = result.results;
  let mine = new Map();
  if (!session) {
    // Without an account: this browser's temporary reactions are shown back to it, and never rank anything.
    mine = await guestReactions(env,guestToken(req));
    for (const s of rows) s.reaction = mine.get(s.id) ?? null;
  }
  const visible = rows.filter(s => s.reaction !== 'hidden');
  // A search that finds nothing gets close words (search.js); the plain news desk gets "Most read this week" (trending.js).
  const help = words.length && !visible.length ? await searchHelp(env,{words,from,t}).catch(() => null) : null;
  const plain = !words.length && !from && !facet.who && !facet.where && !videos;
  const top = plain ? await trending(env,{t,userId:session?.userId ?? '',hidden:mine}).catch(() => []) : [];
  // "Who's in the news" and "Where" chips (facets.js), while no search or filter is on.
  const names = plain ? await facets(env,t).catch(() => null) : null;
  const about = {sort,used,personalized:ranked,...(area ? {area} : {}),...(needs ? {needs} : {}),...(words.length ? {search:words.join(' ')} : {}),
    ...(from ? {when} : {}),...(facet.who ? {who:facet.who} : {}),...(facet.where ? {where:facet.where} : {}),...(videos ? {video:true} : {}),
    ...(help && Object.keys(help).length ? {help} : {}),...(top.length ? {trending:top} : {}),
    ...(names?.who.length || names?.where.length ? {facets:names} : {})};
  const copy = !words.length && !videos && !session?.admin ? OFFLINE_COPY : {};
  if (!ranked) return json({stories:visible.map(publicRow),...about},200,copy);
  // Rank by the reader's tags (reactions + settings) and learned words; "recommended" also subtracts age.
  await ensureTerms(env,visible);
  const list = used === 'recommended' ? rankStories(visible,profile.tags,profile.interests,t)
    : preferenceRank(visible,profile.tags,profile.interests,used === 'least' ? -1 : 1);
  return json({stories:list.slice(0,FEED_LIMIT).map(x=>({...publicRow(x.story),...(x.because.length ? {because:x.because} : {})})),...about},200,copy);
}

// Preferences: the reader's reactions, learned words and settings.
async function preferencesPage(env,session) {
  if (!session) return error('Sign in to see your preferences.',401);
  const [mine,tags,user] = await env.DB.batch([
    env.DB.prepare(`SELECT ${fields},r.reaction FROM reactions r JOIN stories s ON s.id=r.story_id
      WHERE r.user_id=? AND ${PUBLIC} ORDER BY s.date DESC,s.id DESC`).bind(session.userId),
    env.DB.prepare('SELECT category,level FROM tag_prefs WHERE user_id=?').bind(session.userId),
    env.DB.prepare('SELECT sort_pref FROM users WHERE id=?').bind(session.userId)]);
  return json({stories:mine.results,interests:await interestSummary(env,session.userId),
    settings:{sort:user.results[0]?.sort_pref || 'recommended',tags:Object.fromEntries(tags.results.map(r=>[r.category,r.level]))}});
}
async function saveSettings(env,session,data) {
  if (!await rateLimit(env,'settings:'+session.userId,120,600)) return error('Too many changes in a short time. Wait a few minutes and try again.',429);
  const writes = [];
  if (data.sort !== undefined) {
    if (!SORTS.includes(data.sort)) return error('Choose one of the listed orders.',400);
    writes.push(env.DB.prepare('UPDATE users SET sort_pref=? WHERE id=?').bind(data.sort,session.userId));
  }
  if (data.tags !== undefined) {
    if (!data.tags || typeof data.tags !== 'object' || Array.isArray(data.tags)) return error('Choose More, Normal or Less for a listed tag.',400);
    const entries = Object.entries(data.tags);
    const known = new Set((await env.DB.prepare('SELECT name FROM categories').all()).results.map(r => r.name));
    if (!entries.length || entries.length > known.size || !entries.every(([name,level]) => known.has(name) && [-1,0,1].includes(level)))
      return error('Choose More, Normal or Less for a listed tag.',400);
    for (const [name,level] of entries) writes.push(level === 0
      ? env.DB.prepare('DELETE FROM tag_prefs WHERE user_id=? AND category=?').bind(session.userId,name)
      : env.DB.prepare(`INSERT INTO tag_prefs(user_id,category,level) VALUES(?,?,?)
          ON CONFLICT(user_id,category) DO UPDATE SET level=excluded.level`).bind(session.userId,name,level));
  }
  if (!writes.length) return error('Nothing to change.',400);
  await env.DB.batch(writes);
  return json({ok:true});
}

async function story(req,env,session,id) {
  const admin=Boolean(session?.admin);
  // Admins also see drafts and stories waiting in Auto-removal ("expired"), with their dates.
  // The editor note is internal: only sent while admin access is unlocked. Source captions (sources[].note) are public.
  const row=await env.DB.prepare(`SELECT ${fields},s.unclear,s.sources,s.video,s.facts,s.correction,s.corrected_at,${PUBLISHED_EXACT} AS published_at,
      (SELECT slug FROM categories c WHERE c.name=s.category) AS slug,(SELECT area FROM categories c WHERE c.name=s.category) AS area,r.reaction${admin?`,s.note,s.status,s.batch,s.reviewed_at,s.expires_at,(${EXPIRED}) AS expired`:''}
    FROM stories s LEFT JOIN reactions r ON r.story_id=s.id AND r.user_id=?
    WHERE s.id=? AND ${admin?'s.removed=0':PUBLIC}`).bind(session?.userId??'',id).first();
  if(!row) return error('Story unavailable.',404);
  // Readers in another language get its approved Claude translation, while it still matches the English (translations.js).
  const lang=new URL(req.url).searchParams.get('lang');
  const translation=Object.hasOwn(TRANSLATION_LANGS,lang ?? '') ? await storyTranslation(env.DB,row,lang) : null;
  if(!session) row.reaction=(await guestReactions(env,guestToken(req))).get(row.id) ?? null;
  const reports=admin ? (await env.DB.prepare(`SELECT r.id,r.reason,r.message,r.created_at,r.auto,u.username FROM reports r
    LEFT JOIN users u ON u.id=r.user_id WHERE r.story_id=? AND r.resolved_at=0 ORDER BY r.created_at DESC,r.id DESC LIMIT 100`).bind(id).all()).results : null;
  // Reader notes and comments only belong to stories on the public site.
  const live=!admin || (row.status==='published' && !row.expired);
  // stats: views, reactions, comments and the activity score, for the admin only (storystats.js); {} for everyone else.
  // roots: History moments this story's words point to (history.js), looked up with the rest.
  const [linked,more,stats,roots]=await Promise.all([updates(env,id),moreInTag(env,id).all(),adminStoryStats(env.DB,session,id,now()),historyRoots(env.DB,row,lang,MOMENTS)]);
  return json({story:{...row,sources:JSON.parse(row.sources),video:parseVideo(row.video),facts:readFacts(row.facts),map:isMappable(readFacts(row.facts)?.where),...(admin?{expired:Boolean(row.expired),reports,candidates:await candidates(env,row)}:{}),...stats,
    updates:linked,more:more.results,...(translation ? {translation} : {}),roots,...(live ? await talk(env,session,id) : {})}},200,admin ? {} : OFFLINE_COPY);
}
// "More in <tag>" at the end of a story: the newest other public stories in the same tag as story id.
const MORE_IN_TAG = 4;
const moreInTag = (env,id) => env.DB.prepare(`SELECT s.id,s.title,s.date FROM stories s
  WHERE s.category=(SELECT category FROM stories WHERE id=?) AND s.id<>? AND ${PUBLIC} ORDER BY ${PUBLISHED_AT} DESC,s.id DESC LIMIT ${MORE_IN_TAG}`).bind(id,id);
// Linked updates: the earlier stories this one follows (nearest first) and the newer ones that follow it. Public only.
const UPDATE_DEPTH = 5;
async function updates(env,id) {
  const [earlier,later]=await env.DB.batch([
    env.DB.prepare(`WITH RECURSIVE chain(id,depth) AS (SELECT follows,1 FROM stories WHERE id=? AND follows IS NOT NULL
        UNION ALL SELECT s.follows,c.depth+1 FROM stories s JOIN chain c ON s.id=c.id WHERE s.follows IS NOT NULL AND c.depth<${UPDATE_DEPTH})
      SELECT s.id,s.title,s.date FROM chain c JOIN stories s ON s.id=c.id WHERE ${PUBLIC} ORDER BY c.depth`).bind(id),
    env.DB.prepare(`SELECT s.id,s.title,s.date FROM stories s WHERE s.follows=? AND ${PUBLIC} ORDER BY s.date DESC,s.id DESC LIMIT 5`).bind(id)]);
  return {earlier:earlier.results,later:later.results};
}
// Admin only: recent public stories in the same tag, to pick the one this story follows up on.
async function candidates(env,row) {
  return (await env.DB.prepare(`SELECT s.id,s.title,s.date FROM stories s WHERE s.category=? AND s.id<>? AND ${PUBLIC}
    ORDER BY s.date DESC,s.id DESC LIMIT 80`).bind(row.category,row.id).all()).results;
}
// Approved reader notes, the reader's own notes, and the comments (with the reader's own held ones, marked).
// Ko-fi's notice for a payment (POST /api/kofi, a form with one field, data): checked against the
// KOFI_VERIFICATION_TOKEN secret, then stored once, keyed by a fingerprint of the email (supporters.js).
async function kofiNotice(req,env) {
  if(req.method!=='POST') return error('Use POST.',405);
  const secret=cleanSecret(env.KOFI_VERIFICATION_TOKEN,'KOFI_VERIFICATION_TOKEN'), c=configFor(env);
  if(!secret || !c || c.invalid) return error('Ko-fi notices aren\'t set up yet.',503);
  // At most 16 KB, read a piece at a time (a notice is far smaller), whatever Content-Length says.
  const text=await readSmall(req,16384);
  if(text===null) return error('Request too large.',413);
  const p=parseKofi(text), ours=Boolean(p) && sameSecret(p.token,secret);
  if(p && !ours) await noteRefused(env.DB,now()).catch(()=>{});   // Review says so: the token saved here may be an old one
  if(!ours) return error('Not a Ko-fi notice.',403);
  await recordPayment(env.DB,p,mac(c,'kofi:'+p.email));
  return json({ok:true});
}
// What the signed-in account gets: its Ko-fi tier, or for the owner's own account every perk and the phoenix.
const ownerId = env => { const c=configFor(env); return c && !c.invalid ? c.ownerId : ''; };
// A Flight Crew member (crew.js) also hears that a vote is open, until they've voted; the owner's account opens them instead.
async function supportOf(env,session) {
  if(session.userId===ownerId(env)) return ownerSupport(env.DB,session.userId,now());
  const status=await supportFor(env.DB,session.userId,now());
  if(canRead(status.tier)) status.log=await logNews(env.DB,now());   // the Flight Log's newest entry (flightlog.js)
  if(isCrew(status.tier)) status.vote=await voteWaiting(env.DB,session.userId,now());
  return status;
}
// /api/crew (crew.js): the Flight Crew page, the same for everyone except for what's the reader's own. A vote or a star
// answers with the page's new data.
async function crewData(env,session) {
  const status=session ? await supportOf(env,session) : null;
  return crewView(env.DB,{userId:session?.userId ?? '',tier:status?.tier ?? null,owner:ownerId(env),now:now()});
}
async function crewPost(env,session,data) {
  if(!session) return error('Please sign in.',401);
  if(!await rateLimit(env,'crew:'+session.userId,60,3600)) return error('Too many changes. Try again in an hour.',429);
  const done=await crewAction(env.DB,{userId:session.userId,tier:(await supportOf(env,session)).tier,owner:ownerId(env),data,now:now()});
  return done.problem ? error(done.problem,done.status) : json({ok:true,...await crewData(env,session)});
}
// /api/flight-log (flightlog.js): the Flight Log, its text only for Falcon-15 supporters and up, and Ask the Captain.
async function logData(env,session) {
  const status=session ? await supportOf(env,session) : null;
  return logView(env.DB,{userId:session?.userId ?? '',tier:status?.tier ?? null,owner:ownerId(env)});
}
async function logPost(env,session,data) {
  if(!session) return error('Please sign in.',401);
  if(!await rateLimit(env,'flight-log:'+session.userId,30,3600)) return error('Too many changes. Try again in an hour.',429);
  const done=await logAction(env.DB,{userId:session.userId,tier:(await supportOf(env,session)).tier,owner:ownerId(env),data,now:now()});
  return done.problem ? error(done.problem,done.status) : json({ok:true,...await logData(env,session)});
}
// POST /api/kofi-link: link the email a reader used on Ko-fi to their account (5 tries an hour), or unlink it.
async function supportAction(env,session,data) {
  if(!session) return error('Please sign in.',401);
  if(data?.action==='unlink') { await unlinkSupporter(env.DB,session.userId); return json({ok:true,signedIn:true,...await supportOf(env,session)}); }
  // Show my bird: whether their bird shows by their name on comments.
  if(data?.action==='showbird') {
    if(typeof data.show!=='boolean') return error('Choose on or off.',400);
    if(!await rateLimit(env,'kofi-bird:'+session.userId,30,3600)) return error('Too many changes. Try again in an hour.',429);
    await setShowBird(env.DB,session.userId,data.show);
    return json({ok:true,signedIn:true,...await supportOf(env,session)});
  }
  if(data?.action!=='link') return error('Choose a listed action.',400);
  const email=String(data.email ?? '').trim().toLowerCase(), c=configFor(env);
  if(!isEmail(email) || email.length>254) return error('Type the email you used on Ko-fi.',400);
  if(!c || c.invalid) return error('Linking isn\'t set up yet.',503);
  // Ko-fi's test notices use example.com, an address nobody has, so a test's perks can't be claimed.
  if(/@(?:[^@]*\.)?example\.(?:com|net|org)$/.test(email)) return error('No Ko-fi payment from that email has reached LarkPoint yet. If you just gave, wait a minute and try again.',404);
  if(!await rateLimit(env,'kofi-link:'+session.userId,5,3600)) return error('Too many tries. Wait an hour and try again.',429);
  const result=await linkSupporter(env.DB,session.userId,mac(c,'kofi:'+email));
  if(result==='unknown') return error('No Ko-fi payment from that email has reached LarkPoint yet. If you just gave, wait a minute and try again.',404);
  if(result==='taken') return error('That Ko-fi email is linked to another account. Ask through Send feedback.',409);
  return json({ok:true,signedIn:true,...await supportOf(env,session)});
}
async function talk(env,session,id) {
  const me=session?.userId ?? '';
  const [notes,mine,comments,state,user]=await env.DB.batch([
    env.DB.prepare("SELECT id,text,source,decided_at FROM notes WHERE story_id=? AND status='shown' ORDER BY decided_at,id LIMIT 20").bind(id),
    env.DB.prepare('SELECT id,text,source,status,created_at FROM notes WHERE story_id=? AND user_id=? ORDER BY created_at DESC,id DESC LIMIT 10').bind(id,me),
    // Replies (replies.js) show only under a shown comment.
    env.DB.prepare(`SELECT c.id,c.body,c.status,c.created_at,c.parent_id,u.username,c.user_id,c.user_id=? AS mine
      FROM comments c JOIN users u ON u.id=c.user_id
      WHERE c.story_id=? AND (c.status='shown' OR (c.status='held' AND c.user_id=?)) AND ${REPLY_VISIBLE}
      ORDER BY c.created_at DESC,c.id DESC LIMIT ${COMMENT_LIMIT}`).bind(me,id,me),
    env.DB.prepare("SELECT value FROM app_state WHERE key='comments_off'"),
    env.DB.prepare('SELECT comment_block FROM users WHERE id=?').bind(me)]);
  const on=state.results[0]?.value!=='1';
  // Each commenter's Ko-fi bird (supporters.js), and nothing else about their support; the owner's is the phoenix.
  const birds=on ? await birdsFor(env.DB,comments.results.map(c=>c.user_id),now(),ownerId(env)) : new Map();
  return {notes:notes.results,myNotes:session ? mine.results : [],commentsOn:on,commentBlocked:Boolean(user.results[0]?.comment_block),
    // The newest comments are kept when there are too many, then shown oldest first, each with its replies after it.
    comments:on ? threadComments(comments.results.reverse()).map(c=>({id:c.id,body:c.body,created_at:c.created_at,username:c.username,mine:Boolean(c.mine),held:c.status==='held',
      bird:birds.get(c.user_id)?.bird ?? null,...(birds.get(c.user_id)?.feathers ? {feathers:birds.get(c.user_id).feathers} : {}),...(c.parent_id ? {parent:c.parent_id} : {})})) : []};
}

function sourceNames(raw) {
  try { const list=JSON.parse(raw); return Array.isArray(list) ? list.map(x=>String(x?.name||'')).filter(Boolean) : []; }
  catch { return []; }
}
// What's waiting in each Review area.
async function reviewCounts(env) {
  const [drafts,removal,feedback,reports,notes,comments,fixes,videos,translations,stars,logDue,voteDue]=await env.DB.batch([
    env.DB.prepare("SELECT COUNT(*) AS n FROM stories WHERE status='pending' AND removed=0"),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM stories s WHERE ${EXPIRED}`),
    env.DB.prepare('SELECT COUNT(*) AS n FROM feedback WHERE read_at=0'),
    env.DB.prepare('SELECT COUNT(*) AS n FROM reports WHERE resolved_at=0'),
    env.DB.prepare("SELECT COUNT(*) AS n FROM notes WHERE status='pending'"),
    env.DB.prepare("SELECT COUNT(*) AS n FROM comments WHERE status='held' OR (status='shown' AND reports>0)"),
    env.DB.prepare("SELECT COUNT(*) AS n FROM bot_corrections WHERE status='pending'"),
    env.DB.prepare(VIDEOS_WAITING),
    env.DB.prepare(TRANSLATIONS_WAITING),
    env.DB.prepare(STARS_WAITING),
    env.DB.prepare(LOG_DUE),
    env.DB.prepare(VOTE_DUE)]);
  const n=r=>r.results[0]?.n ?? 0;
  return {drafts:n(drafts),removal:n(removal),feedback:n(feedback),reports:n(reports),notes:n(notes),comments:n(comments),fixes:n(fixes),videos:n(videos),translations:n(translations),supporters:n(stars)+n(logDue)+n(voteDue),
    history:await historyWaiting(env.DB,MOMENTS)};
}
// What's due for supporters this month: an entry in the Flight Log, the Flight Crew's vote (flightlog.js, crew.js).
async function monthlyDue(db) {
  const [log,vote]=await db.batch([db.prepare(LOG_DUE),db.prepare(VOTE_DUE)]);
  return {log:Boolean(log.results[0]?.n),vote:Boolean(vote.results[0]?.n)};
}
const waitingTotal=c=>c.drafts+c.removal+c.feedback+c.reports+c.notes+c.comments+c.fixes+c.videos+(c.translations||0)+(c.history||0)+(c.supporters||0);
async function queue(env,session,url) {
  if(!session) return error('Please sign in.',401);
  if(!session.admin) return error('Unlock admin access first.',403);
  const counts=await reviewCounts(env);
  if(url.searchParams.get('count')==='1') return json({...counts,total:waitingTotal(counts)});
  const area=url.searchParams.get('area') || 'drafts';
  if(area==='removal') {
    const [rows,next]=await env.DB.batch([
      env.DB.prepare(`SELECT s.id,s.category,s.title,s.date,s.summary,s.reviewed_at,s.expires_at FROM stories s
        WHERE ${EXPIRED} ORDER BY s.expires_at,s.id LIMIT ${QUEUE_LIMIT}`),
      env.DB.prepare(`SELECT min(s.expires_at) AS at,sum(s.expires_at<unixepoch()+${7*DAY}) AS week FROM stories s WHERE ${PUBLIC}`)]);
    return json({area,counts,total:counts.removal,stories:rows.results,next:{at:next.results[0]?.at ?? null,week:next.results[0]?.week ?? 0}});
  }
  if(area==='feedback') {
    const rows=await env.DB.prepare(`SELECT f.id,f.title,f.message,f.created_at,f.read_at,f.lang,f.about_translation,f.title_en,f.message_en,u.username FROM feedback f
      LEFT JOIN users u ON u.id=f.user_id ORDER BY f.read_at>0,f.created_at DESC,f.id DESC LIMIT ${QUEUE_LIMIT}`).all();
    return json({area,counts,total:counts.feedback,items:rows.results});
  }
  if(area==='reports') {
    // Grouped by story on the page: stories with the most open reports first, then the most recently reported.
    // has_video: the story has a video in Shorts, so the admin can take it off from here (its owner can ask to).
    const rows=await env.DB.prepare(`SELECT r.id,r.story_id,r.reason,r.message,r.created_at,r.resolved_at,r.auto,u.username,
        s.category,s.title,s.date,(${PUBLIC}) AS live,(s.video IS NOT NULL) AS has_video,
        (SELECT COUNT(*) FROM reports o WHERE o.story_id=r.story_id AND o.resolved_at=0) AS open,
        (SELECT max(o.created_at) FROM reports o WHERE o.story_id=r.story_id) AS latest
      FROM reports r JOIN stories s ON s.id=r.story_id LEFT JOIN users u ON u.id=r.user_id
      ORDER BY open DESC,latest DESC,r.story_id,r.resolved_at>0,r.created_at DESC,r.id DESC LIMIT ${QUEUE_LIMIT}`).all();
    return json({area,counts,total:counts.reports,items:rows.results,links:await linkSummary(env)});
  }
  if(area==='runs') {
    // Run reports, newest first, and the last 30 days of drafts per tag: how many were published, rejected or still waiting.
    const [rows,stats]=await env.DB.batch([
      env.DB.prepare('SELECT id,date,slot,span,report,created_at FROM runs ORDER BY created_at DESC,id DESC LIMIT 60'),
      env.DB.prepare(`SELECT category,COUNT(*) AS drafts,sum(status='published') AS published,sum(status='rejected') AS rejected,
        sum(status='pending' AND removed=0) AS waiting FROM stories WHERE batch<>'launch' AND created_at>unixepoch()-${30*DAY} GROUP BY category`)]);
    const runs=rows.results.map(r=>{ let report=null; try { report=JSON.parse(r.report); } catch { /* shown as unreadable */ } return {...r,report}; });
    // Stories a run flagged "Both desks:" in its notes (bothdesks.js), looked up in that run's batch, so Review can show each on both.
    const flagged=[...new Set(runs.filter(r=>/Both desks:/i.test(String(r.report?.notes||''))).map(r=>r.date))];
    const batchStories=flagged.length ? (await env.DB.prepare(`SELECT id,category,title,also_area,status,batch FROM stories WHERE removed=0 AND batch IN (${flagged.map(()=>'?').join(',')})`)
      .bind(...flagged).all()).results : [];
    for (const r of runs) r.bothDesks=bothDeskStories(r.report?.notes,batchStories.filter(s=>s.batch===r.date)).map(({batch,...s})=>s);
    return json({area,counts,total:runs.length,runs,stats:stats.results});
  }
  if(area==='notes') {
    // Notes waiting for a decision first, then the latest decided ones.
    const rows=await env.DB.prepare(`SELECT n.id,n.story_id,n.text,n.source,n.flags,n.status,n.created_at,n.decided_at,u.username,
        s.category,s.title,(${PUBLIC}) AS live
      FROM notes n JOIN stories s ON s.id=n.story_id LEFT JOIN users u ON u.id=n.user_id
      ORDER BY n.status='pending' DESC,n.decided_at DESC,n.created_at DESC,n.id DESC LIMIT 200`).all();
    return json({area,counts,total:counts.notes,items:rows.results.map(r=>({...r,flags:parseList(r.flags)}))});
  }
  if(area==='comments') {
    // Held and reported comments need a look; the latest comments are there to browse; then the comment settings.
    const [check,latest,words,blocked,state]=await env.DB.batch([
      // A reply comes with what it answers (replies.js).
      env.DB.prepare(`SELECT c.id,c.story_id,c.body,c.status,c.reason,c.reports,c.created_at,u.username,s.title,(${PUBLIC}) AS live,${REPLY_CONTEXT.columns}
        FROM comments c JOIN users u ON u.id=c.user_id JOIN stories s ON s.id=c.story_id ${REPLY_CONTEXT.joins}
        WHERE c.status='held' OR (c.status='shown' AND c.reports>0) ORDER BY c.status='held' DESC,c.reports DESC,c.created_at DESC LIMIT 200`),
      env.DB.prepare(`SELECT c.id,c.story_id,c.body,c.status,c.reason,c.reports,c.created_at,u.username,s.title,(${PUBLIC}) AS live,${REPLY_CONTEXT.columns}
        FROM comments c JOIN users u ON u.id=c.user_id JOIN stories s ON s.id=c.story_id ${REPLY_CONTEXT.joins}
        WHERE c.status='shown' AND c.reports=0 ORDER BY c.created_at DESC,c.id DESC LIMIT 50`),
      env.DB.prepare('SELECT word,action FROM comment_words ORDER BY word'),
      env.DB.prepare('SELECT username FROM users WHERE comment_block>0 ORDER BY username LIMIT 200'),
      env.DB.prepare("SELECT value FROM app_state WHERE key='comments_off'")]);
    return json({area,counts,total:counts.comments,check:check.results,latest:latest.results,words:words.results,builtIn:BUILT_IN,
      blocked:blocked.results.map(r=>r.username),on:state.results[0]?.value!=='1'});
  }
  if(area==='add') return json({area,counts,total:0});
  // Posts about LarkPoint itself (xdrafts.js) show above the poster's queue, even before the poster is set up.
  if(area==='x') return json({area,counts,total:0,...await xQueue(env),drafts:await xDraftsView(env.DB,now())});
  // Review > Post to Bluesky (bluesky.js): one-tap posts for new stories and posts about LarkPoint, and the post log.
  // Automatic posting (blueskyauto.js): the switch, the time between posts, and whether Bluesky paused or stopped it.
  if(area==='bluesky') return json({area,counts,total:0,...await blueskyView(env,{base:siteBase(env,url),t:now()}),auto:await blueskyAutoView(env,now())});
  // Review > Post to Discord (discord.js): Ping Perch and Correction Siren, their webhooks (saved or not, never the
  // address), the role IDs, and the post log.
  if(area==='discord') return json({area,counts,total:0,...await discordView(env,now())});
  // Review > Slides (carousel.js): new stories' tall slides, captions and "What we don't know yet" posts. Read-only.
  if(area==='slides') return json({area,counts,total:0,...await slidesView(env,{base:siteBase(env,url),t:now()})});
  // Review > Bots (tokens and the audit log) and Review > Corrections (what bots propose): bot.js.
  if(area==='bots') return json({area,counts,total:0,...await botsArea(env)});
  if(area==='fixes') return json({area,counts,total:counts.fixes,...await fixesArea(env)});
  if(area==='videos') return json({area,counts,total:counts.videos,...await videosArea(env)});
  // Site health also shows where readers come from (arrivals.js).
  if(area==='uptime') return json({area,counts,total:0,...await uptimeView(env),arrivals:await arrivalsView(env.DB,now())});
  // Review > Quotes: published stories with more than one direct quote (quotes.js). Read-only.
  if(area==='quotes') return json({area,counts,total:0,...await quotesArea(env.DB)});
  // Review > Popular now (popular.js): the newest 4-hourly snapshot of what people search, read and watch, and what's rising.
  if(area==='popular') return json({area,counts,total:0,...await popularArea(env,now())});
  // Review > Translations (translations.js): Claude translations waiting for the owner, with the English beside each.
  if(area==='translations') return json({area,counts,total:counts.translations,...await translationsArea(env.DB,now())});
  if(area==='history') return json({area,counts,total:counts.history,...await historyArea(env.DB,MOMENTS)});
  if(area==='supporters') return json({area,counts,total:0,...await supportersArea(env.DB,now()),ready:Boolean(cleanSecret(env.KOFI_VERIFICATION_TOKEN,'KOFI_VERIFICATION_TOKEN')),
    crew:await crewReview(env.DB,now()),log:await logReview(env.DB),due:await monthlyDue(env.DB)});
  if(area!=='drafts') return error('Unknown area.',404);
  const rows=await env.DB.prepare(`SELECT s.id,s.category,s.title,s.date,s.summary,s.unclear,s.sources,s.batch,s.video,s.facts,s.facts_auto FROM stories s
    WHERE s.status='pending' AND s.removed=0 ORDER BY s.created_at DESC,s.id LIMIT ${QUEUE_LIMIT}`).all();
  // quotes: how many direct quotes the draft has (more than one gets a flag on its card).
  // queue: approved stories still waiting to go live (publishqueue.js), shown above the drafts with a Cancel each.
  const queue=(await env.DB.prepare(QUEUED).all()).results;
  // factsAuto: LarkPoint filled in the draft's key facts itself (autofacts.js), so its card says to check them.
  return json({area,counts,total:counts.drafts,queue,stories:rows.results.map(({unclear,facts_auto,...r})=>({...r,sources:sourceNames(r.sources),video:parseVideo(r.video),facts:readFacts(r.facts),factsAuto:Boolean(facts_auto),
    quotes:storyQuotes({...r,unclear}).length}))});
}

// Each admin action only touches items in its own area, so a stray id can't publish, remove or delete anything else.
const REVIEW_ACTIONS = {
  // Approving queues each draft's go-live a few seconds after the one before (publishqueue.js): review() runs this once
  // per draft, in order, instead of once for all of them.
  approve:approveOne(LIFETIME),
  // Cancel on a story still waiting to go live: back to New drafts (publishqueue.js).
  unqueue:UNQUEUE,
  reject:"UPDATE stories SET status='rejected',reviewed_at=unixepoch() WHERE status='pending' AND removed=0",
  // Republishing keeps the story's original publish time, so readers aren't notified about it a second time.
  republish:`UPDATE stories SET expires_at=unixepoch()+${EXTENSION} WHERE status='published' AND removed=0 AND expires_at<=unixepoch()`,
  remove:"UPDATE stories SET removed=1 WHERE status='published' AND removed=0 AND expires_at<=unixepoch()",
  read:'UPDATE feedback SET read_at=unixepoch() WHERE read_at=0',
  unread:'UPDATE feedback SET read_at=0 WHERE read_at>0',
  delete:'DELETE FROM feedback WHERE id>0',
  resolve:'UPDATE reports SET resolved_at=unixepoch() WHERE resolved_at=0',
  reopen:'UPDATE reports SET resolved_at=0 WHERE resolved_at>0',
  dismiss:'DELETE FROM reports WHERE id>0',
  shownote:"UPDATE notes SET status='shown',decided_at=unixepoch() WHERE status<>'shown'",
  hidenote:"UPDATE notes SET status='rejected',decided_at=unixepoch() WHERE status<>'rejected'",
  deletenote:'DELETE FROM notes WHERE id>0',
  // Showing a comment also clears its reports, so the same reports can't hold it again.
  showcomment:"UPDATE comments SET status='shown',reason='',reports=0,decided_at=unixepoch() WHERE (status<>'shown' OR reports>0)",
  removecomment:"UPDATE comments SET status='removed',decided_at=unixepoch() WHERE status<>'removed'",
  deletecomment:'DELETE FROM comments WHERE id>0',
  // Review > Translations: approve or reject a Claude translation (translations.js).
  ...TRANSLATION_ACTIONS};
const REVIEW_AFTER = {showcomment:'DELETE FROM comment_reports WHERE comment_id>0'};
async function review(env,session,data,ctx) {
  if(!session.admin) return error('Unlock admin access first.',403);
  if(data?.action==='indexnow') { const r=await indexNowAll(env); return r.ok ? json({ok:true,sent:r.sent}) : error(r.message,r.status); }
  // Review → Site health → Page errors → "Fixed" (clienterrors.js): that error's reports go; if it happens again, it shows again.
  if(data?.action==='errorfixed') {
    const stmt=errorFixed(env.DB,data,ADMIN_CHECK,session.id,session.userId);
    return stmt ? json({ok:true,changed:(await stmt.run()).meta.changes}) : error('Choose a listed error.',400);
  }
  // Key facts from a story's own words (autofacts.js): for the story in the owner's form (sent back to check, not saved),
  // or, without one, for the drafts waiting without any (saved with a mark, a few per call).
  if(data?.action==='fillfacts') {
    if(data.story===undefined) return json({ok:true,...await fillDrafts(env,{sql:ADMIN_CHECK,args:[session.id,session.userId]})});
    const {category,title,date,summary}=data.story ?? {};
    return json({ok:true,facts:await autoFacts(env,{category,title,date,summary})});
  }
  // Review → Add a story (manual.js). "Save and publish" approves it through this same function.
  if(data?.action==='create') return createManualStory(env,data,{json,error,session,adminCheck:ADMIN_CHECK,
    approve:async id=>(await (await review(env,session,{action:'approve',ids:[id]},ctx)).json()).changed>0});
  // Review → Supporters (supporters.js): take a Ko-fi link off an account (a mistaken or disputed link).
  if(data?.action==='supunlink') {
    const user=typeof data.username==='string' ? await env.DB.prepare('SELECT id FROM users WHERE username=?').bind(data.username).first() : null;
    return user ? json({ok:true,changed:await unlinkSupporter(env.DB,user.id)}) : error('Choose a listed account.',400);
  }
  // Review → Supporters, the Flight Crew's part (crew.js): its votes, and the stars for the wall.
  if(CREW_ACTIONS.includes(data?.action)) {
    const done=await crewDecide(env.DB,data,now(),{sql:ADMIN_CHECK,args:[session.id,session.userId]});
    return done.problem ? error(done.problem,done.status) : json(done);
  }
  // Review → Supporters, the Flight Log (flightlog.js): its entries, and the questions for the captain.
  if(LOG_ACTIONS.includes(data?.action)) {
    const done=await logDecide(env.DB,data,now(),{sql:ADMIN_CHECK,args:[session.id,session.userId]});
    return done.problem ? error(done.problem,done.status) : json(done);
  }
  // Review → History (history.js): ids are "<moment id>:<lang>" keys, checked against the timeline's moments.
  if(HISTORY_ACTIONS.includes(data?.action)) {
    const keys=historyKeys(Array.isArray(data.ids) ? data.ids : [data.id],MOMENTS);
    if(!keys) return error('Choose listed moments.',400);
    return json({ok:true,changed:await historyDecide(env.DB,keys,data.action,MOMENTS,{sql:ADMIN_CHECK,args:[session.id,session.userId]})});
  }
  if(!Object.hasOwn(REVIEW_ACTIONS,data?.action)) return error('Choose a listed action.',400);
  const ids=[...new Set(Array.isArray(data.ids) ? data.ids : [data.id])];
  if(!ids.length || ids.length>BULK_LIMIT || !ids.every(i=>Number.isSafeInteger(i) && i>0))
    return error(`Choose between 1 and ${BULK_LIMIT} valid items.`,400);
  const list=ids.map(()=>'?').join(',');
  const approving=data.action==='approve';
  const done=await env.DB.batch(approving
    ? ids.map(id=>env.DB.prepare(REVIEW_ACTIONS.approve+ADMIN_CHECK).bind(...goLiveSteps(),id,session.id,session.userId))
    : [env.DB.prepare(`${REVIEW_ACTIONS[data.action]} AND id IN (${list})`+ADMIN_CHECK).bind(...ids,session.id,session.userId),
      ...(REVIEW_AFTER[data.action] ? [env.DB.prepare(`${REVIEW_AFTER[data.action]} AND comment_id IN (${list})`+ADMIN_CHECK).bind(...ids,session.id,session.userId)] : [])]);
  const r={meta:{changes:approving ? done.reduce((n,x)=>n+(x.meta?.changes||0),0) : done[0].meta.changes}};
  // Newly published stories get their keywords now, ready for recommendations and notifications.
  if(data.action==='approve' && r.meta.changes) {
    const rows=await env.DB.prepare(`SELECT id,title,summary,terms FROM stories WHERE terms IS NULL AND id IN (${ids.map(()=>'?').join(',')})`).bind(...ids).all();
    await ensureTerms(env,rows.results,BULK_LIMIT);
  }
  // Search engines learn about newly published and removed stories with the next 20-minute run (indexnow.js).
  if(['approve','republish','remove'].includes(data.action) && r.meta.changes)
    ctx?.waitUntil(indexNow(env,['/',...ids.map(i=>`/story/${i}`)]).catch(()=>{}));
  // When the last of the approved drafts goes live, for Review's message (publishqueue.js).
  const last=approving && r.meta.changes ? (await env.DB.prepare(liveBy(ids)).bind(...ids).first())?.at ?? null : null;
  return json({ok:true,changed:r.meta.changes,...(last ? {liveBy:last} : {})});
}

// ---- Review → Post to X: posts written by LarkPoint's X poster (a separate Worker, not in this copy), waiting for one tap each.
// They live in the poster's KV namespace, bound here as XPOST: q:<publish time>:<story link> keys (with the post as
// metadata), seen:<story link> records of what happened to each story, and the poster's state. Posting itself
// happens in the admin's own X app or tab, through an X "intent" link: nothing here signs in to X.
// On top of them, one at a time, come Ko-fi, membership and Discord posts as the same kind of card (xsite.js).
const XQ = 'q:', XSEEN = 'seen:', X_WAIT = 3*DAY;
const X_KEY = /^q:(\d{13}):(https?:\/\/\S{1,400})$/;
const xMeta = item => new TextEncoder().encode(JSON.stringify(item)).length<=1000 ? item : undefined;
// GET /api/health, for uptime checks and a quick look after a deploy. Nothing private: whether the site and its database
// answer, which version of this Worker is running (the version ID and time Cloudflare lists under Deployments) and
// whether the maintenance notice is showing because a deploy is about to go live.
const versionInfo = env => ({version:env.VERSION?.id ?? null,deployed:env.VERSION?.timestamp ?? null});
// Adds a header, copying the response first if its headers can't be changed.
function withHeader(res,name,value) {
  try { res.headers.set(name,value); return res; }
  catch { const copy=new Response(res.body,res); copy.headers.set(name,value); return copy; }
}
async function health(req,env) {
  let ok=true;
  try { await env.DB.prepare('SELECT 1').first(); }
  catch (e) { ok=false; console.error(JSON.stringify({event:'health check: database failed',error:logError(e)})); }
  const res=json({ok,...versionInfo(env),maintenance:await maintenanceOn(env)},ok?200:503,{'Cache-Control':'no-store'});
  return req.method==='HEAD' ? new Response(null,{status:res.status,headers:res.headers}) : res;
}
// What bot.js needs from here. network: a keyed scramble of the caller's address, for limits (never stored as is).
const botDeps = {json,error,rateLimit,ADMIN_CHECK,indexNow,reviewCounts,versionInfo,uptimeSummary,UPTIME_STATE,maintenanceOn,
  network:(req,env)=>{ const c=configFor(env); return c && !c.invalid ? mac(c,'rate:'+(req.headers.get('CF-Connecting-IP') || 'local')) : 'local'; }};
// Review → Site health: what the uptime check (uptime/) recorded in its KV namespace.
async function uptimeView(env) {
  // IndexNow's last answer, what's waiting for the next 20-minute run, and any pause it asked for (indexnow.js).
  const search=await indexNowView(env);
  // The check after the last deploy (deploycheck.js) and errors readers' browsers reported (clienterrors.js).
  const [check,clientErrors]=await Promise.all([env.DB.prepare('SELECT value FROM app_state WHERE key=?').bind(CHECK_KEY).first(),errorSummary(env.DB)]);
  const reliability={deployCheck:readCheck(check?.value),clientErrors};
  if(!env.UPTIME) return {setup:false,search,site:versionInfo(env),...reliability};
  return {setup:true,...uptimeSummary(await env.UPTIME.get(UPTIME_STATE,'json')),search,site:versionInfo(env),...reliability};
}
async function xQueue(env) {
  if(!env.XPOST) return {setup:false,items:[]};
  const [list,state,card]=await Promise.all([env.XPOST.list({prefix:XQ,limit:1000}),env.XPOST.get('state','json'),
    xSiteCard(env,now()).catch(e=>{ console.error(JSON.stringify({event:'x site card failed',error:logError(e)})); return null; })]);
  const items=await Promise.all(list.keys.map(async k=>{
    const p=k.metadata || await env.XPOST.get(k.name,'json');
    return p && typeof p.text==='string' ? {key:k.name,url:p.url,title:p.title||'',tag:p.tag||'',text:p.text,at:p.at||0,by:p.by||'template',failed:!!p.failed} : null;
  }));
  return {setup:true,items:[card,...items.reverse()].filter(Boolean),
    state:state ? {mode:state.mode==='browser' ? 'browser' : 'queue',lastRun:state.lastRun || null,halted:state.halted || null} : null};
}
async function xPost(env,session,data) {
  if(!session.admin) return error('Unlock admin access first.',403);
  if(typeof data.key==='string' && data.key.startsWith('site:')) return xSiteMark(env,session,data,{json,error,ADMIN_CHECK,now});
  if(!env.XPOST) return error('The X poster is not set up yet.',409);
  const kv=env.XPOST;
  if(data.action==='resume') {
    const state=await kv.get('state','json') || {};
    await kv.put('state',JSON.stringify({...state,halted:null,failures:0}));
    return json({ok:true});
  }
  const m=typeof data.key==='string' ? data.key.match(X_KEY) : null;
  if(!m || !['posted','skip','undo'].includes(data.action)) return error('Choose a listed post and action.',400);
  const [key,at,url]=m;
  if(data.action==='undo') {
    // Puts a post marked by mistake back in the list (only ones marked here, never ones the browser sent).
    const rec=await kv.get(XSEEN+url,'json');
    if(!rec || rec.how!=='tap' || !['posted','skipped'].includes(rec.s)) return error('That post can\'t be put back.',409);
    const item={url,title:rec.title||'',tag:rec.tag||'',text:rec.original||rec.text,at:Number(at),by:rec.by||'template'};
    await kv.put(key,JSON.stringify(item),{expirationTtl:X_WAIT,metadata:xMeta(item)});
    await kv.put(XSEEN+url,JSON.stringify({s:'queued',at:Date.now(),title:item.title,tag:item.tag,text:item.text,by:item.by}));
    return json({ok:true});
  }
  const item=await kv.get(key,'json');
  if(!item) return error('That post isn\'t waiting any more. Reload the page.',409);
  // The text as posted, when the admin edited it first (X allows 280 counted characters; this is a loose cap).
  const text=typeof data.text==='string' && data.text.trim() && data.text.length<=1000 ? data.text.trim() : item.text;
  await kv.put(XSEEN+url,JSON.stringify({s:data.action==='posted' ? 'posted' : 'skipped',how:'tap',at:Date.now(),
    title:item.title,tag:item.tag,text,original:item.text,by:item.by}));
  await kv.delete(key);
  return json({ok:true});
}

const CORRECTION_TEXT = 600;
async function moderate(env,session,id,data,ctx) {
  if(!session.admin) return error('Unlock admin access first.',403);
  let stmt;
  if(data.remove===true) {
    stmt=env.DB.prepare('UPDATE stories SET removed=1 WHERE id=? AND removed=0'+ADMIN_CHECK).bind(id,session.id,session.userId);
  } else {
    const sets=[], values=[];
    for (const [field,max,required] of [['title',200,true],['summary',2000,true],['unclear',1000,true],['note',1500,false]]) {
      if(data[field]===undefined) continue;
      const value=data[field];
      if(typeof value!=='string' || value.length>max || (required && !value.trim()))
        return error('Use a title of up to 200 characters, a summary of up to 2,000, an unclear section of up to 1,000 and a note of up to 1,500.',400);
      sets.push(field+'=?'); values.push(value.trim());
    }
    if(data.correction!==undefined) {
      // A new or changed correction gets today's date; an unchanged one keeps its date; an empty one removes it.
      const text=typeof data.correction==='string' ? plainText(data.correction) : null;
      if(text===null || text.length>CORRECTION_TEXT) return error(`Keep the correction to ${CORRECTION_TEXT} characters or fewer.`,400);
      sets.push('correction=?','corrected_at=CASE WHEN ?=\'\' THEN 0 WHEN correction=? THEN corrected_at ELSE unixepoch() END');
      values.push(text,text,text);
    }
    if(data.follows!==undefined) {
      // Follows up on an earlier public story, or nothing (null). A chain can't loop back to this story.
      const target=data.follows;
      if(target!==null && (!Number.isSafeInteger(target) || target<1 || target===id)) return error('Choose a listed story.',400);
      if(target!==null) {
        const ok=await env.DB.prepare(`WITH RECURSIVE chain(id,depth) AS (SELECT ?,0 UNION ALL SELECT s.follows,c.depth+1 FROM stories s JOIN chain c ON s.id=c.id
            WHERE s.follows IS NOT NULL AND c.depth<50)
          SELECT (SELECT 1 FROM stories s WHERE s.id=? AND ${PUBLIC}) AS live,(SELECT 1 FROM chain WHERE id=?) AS loop`).bind(target,target,id).first();
        if(!ok?.live) return error('Choose a story that is on the public site.',400);
        if(ok.loop) return error('That story already follows this one.',400);
      }
      sets.push('follows=?'); values.push(target);
    }
    if(data.also_area!==undefined) {
      // Also on the other desk: 'us' or 'ca', or null for its own desk only.
      if(data.also_area!==null && !Object.hasOwn(AREA_NAMES,data.also_area)) return error('Choose a listed desk.',400);
      sets.push('also_area=?'); values.push(data.also_area);
    }
    if(data.category!==undefined) {
      if(typeof data.category!=='string' || data.category.length>40 ||
        !(await env.DB.prepare('SELECT 1 FROM categories WHERE name=?').bind(data.category).first()))
        return error('Choose one of the listed tags.',400);
      sets.push('category=?'); values.push(data.category);
    }
    if(data.facts!==undefined) {
      // Key facts (autofacts.js): the writers' rules, except that any of them may be left out; all empty takes them off.
      // The owner has seen these, so they no longer count as LarkPoint's own.
      const own=ownerFacts(data.facts,data);
      if(own.error) return error(own.error,400);
      sets.push('facts=?','facts_auto=0'); values.push(own.facts && factsJson(own.facts));
    }
    if(!sets.length) return error('Nothing to change.',400);
    // An edited title or summary means new keywords, worked out again on next use.
    if(data.title!==undefined || data.summary!==undefined) sets.push('terms=NULL');
    stmt=env.DB.prepare(`UPDATE stories SET ${sets.join(',')} WHERE id=? AND removed=0`+ADMIN_CHECK).bind(...values,id,session.id,session.userId);
  }
  if(!(await stmt.run()).meta.changes) return error('Story unavailable.',404);
  // Search engines learn about the fix (or the removal) with the next 20-minute run (indexnow.js).
  ctx?.waitUntil(indexNow(env,[`/story/${id}`]).catch(()=>{}));
  return json({ok:true});
}

// A signed-in reader's reaction: saved, logged for the admin's reader view, and learned from.
async function react(env,session,id,value) {
  if(value!==null && !Object.hasOwn(REACTION_SCORE,value)) return error('Choose a listed reaction.',400);
  const [found,old]=await env.DB.batch([
    env.DB.prepare(`SELECT s.id,s.title,s.summary,s.terms FROM stories s WHERE s.id=? AND ${PUBLIC}`).bind(id),
    env.DB.prepare('SELECT reaction FROM reactions WHERE user_id=? AND story_id=?').bind(session.userId,id)]);
  const target=found.results[0];
  const before=old.results[0]?.reaction ?? null;
  if(!target) {
    // A reaction on a story that was removed later can still be cleared.
    if(value===null) { await env.DB.prepare('DELETE FROM reactions WHERE user_id=? AND story_id=?').bind(session.userId,id).run(); return json({ok:true}); }
    return error('Story unavailable.',404);
  }
  if(before===value) return json({ok:true});
  if(!await rateLimit(env,'react:'+session.userId,120,600)) return busy();
  const t=now();
  await ensureTerms(env,[target],1);
  await env.DB.batch([
    value===null
      ? env.DB.prepare('DELETE FROM reactions WHERE user_id=? AND story_id=?').bind(session.userId,id)
      : env.DB.prepare(`INSERT INTO reactions(user_id,story_id,reaction) VALUES(?,?,?)
          ON CONFLICT(user_id,story_id) DO UPDATE SET reaction=excluded.reaction`).bind(session.userId,id,value),
    env.DB.prepare('INSERT INTO reaction_log(user_id,story_id,reaction,created_at) VALUES(?,?,?,?)').bind(session.userId,id,value,t),
    ...await interestWrites(env,session.userId,target,before,value,t)]);
  return json({ok:true});
}

async function edit(req,env,session,path,data,ctx) {
  if(!data || typeof data!=='object' || Array.isArray(data)) return error('Expected an object.',400);
  if(path==='/api/react' && !session) return guestReact(req,env,data);
  if(!session) return error('Please sign in.',401);
  if(path==='/api/review') return review(env,session,data,ctx);
  if(path==='/api/xpost') return xPost(env,session,data);
  if(path==='/api/xdraft') return xDraftMark(env,session,data,{json,error,ADMIN_CHECK,now});
  if(path==='/api/bluesky') return (AUTO_ACTIONS.includes(data.action) ? blueskyAutoAction : blueskyAction)(env,session,data,{json,error,ADMIN_CHECK,now,base:siteBase(env,new URL(req.url))});
  if(path==='/api/discord') return discordAction(env,session,data,{json,error,ADMIN_CHECK,now});
  if(path==='/api/preferences') return saveSettings(env,session,data);
  if(path==='/api/interests') {
    if(data.action==='forget') {
      // Remove one learned word. New reactions can teach it again.
      if(typeof data.term!=='string' || data.term.length<2 || data.term.length>40) return error('Choose one of the listed words.',400);
      const user=await env.DB.prepare('SELECT interests_built FROM users WHERE id=?').bind(session.userId).first();
      if(!user?.interests_built) await rebuildInterests(env,session.userId);
      await env.DB.prepare('DELETE FROM interests WHERE user_id=? AND term=?').bind(session.userId,data.term).run();
      return json({ok:true});
    }
    if(data.action!=='clear') return error('Unknown action.',400);
    // Forget the learned words (reactions stay). They are not rebuilt from old reactions.
    await env.DB.batch([env.DB.prepare('DELETE FROM interests WHERE user_id=?').bind(session.userId),
      env.DB.prepare('UPDATE users SET interests_built=1 WHERE id=?').bind(session.userId)]);
    return json({ok:true});
  }
  const id=Number(data.id);
  if(!Number.isSafeInteger(id)||id<1) return error('Choose a valid story.',400);
  if(path==='/api/moderate') return moderate(env,session,id,data,ctx);
  return react(env,session,id,data.reaction);
}

// ---- Notifications (opt-in, signed-in readers only) ---------------------------------------------
// ---- Daily brief (#brief): what's new on LarkPoint in the last day, the newest few stories per tag. Signed-in readers
// see the tags they set to More first and Less last.
const BRIEF_PER_TAG = 3;
async function briefData(env,session) {
  const t=now();
  const [rows,counts,cats,prefs]=await env.DB.batch([
    env.DB.prepare(`SELECT id,category,title,summary,date,follows,at FROM (SELECT s.id,s.category,s.title,s.summary,s.date,s.follows,s.reviewed_at AS at,
        row_number() OVER (PARTITION BY s.category ORDER BY s.reviewed_at DESC,s.id DESC) AS n FROM stories s WHERE ${PUBLIC} AND s.reviewed_at>?)
      WHERE n<=${BRIEF_PER_TAG}`).bind(t-DAY),
    env.DB.prepare(`SELECT s.category,COUNT(*) AS n FROM stories s WHERE ${PUBLIC} AND s.reviewed_at>? GROUP BY s.category`).bind(t-DAY),
    env.DB.prepare('SELECT name,position,area FROM categories'),
    env.DB.prepare('SELECT category,level FROM tag_prefs WHERE user_id=?').bind(session?.userId ?? '')]);
  const levels=new Map(prefs.results.map(p=>[p.category,p.level])), totals=new Map(counts.results.map(c=>[c.category,c.n]));
  const groups=new Map();
  for(const s of rows.results.sort((a,b)=>b.at-a.at || b.id-a.id)) {
    if(!groups.has(s.category)) groups.set(s.category,[]);
    groups.get(s.category).push({id:s.id,title:s.title,lead:lead(s.summary),date:s.date,...(s.follows ? {follows:s.follows} : {})});
  }
  const areas=new Map(cats.results.map(c=>[c.name,c.area||'us']));
  const tags=briefOrder(groups.keys(),levels,new Map(cats.results.map(c=>[c.name,c.position])))
    .map(name=>({name,area:areas.get(name)||'us',total:totals.get(name)||groups.get(name).length,level:levels.get(name)||0,stories:groups.get(name)}));
  return {since:t-DAY,total:[...totals.values()].reduce((a,b)=>a+b,0),tags};
}
async function brief(env,session) {
  return json(await briefData(env,session));
}
async function notifyInfo(env,session) {
  const vapid=await vapidReady(env);
  const mine=session ? await env.DB.prepare('SELECT (SELECT count(*) FROM push_subscriptions WHERE user_id=?) AS n,(SELECT brief_bell FROM users WHERE id=?) AS brief')
    .bind(session.userId,session.userId).first() : null;
  const subscriptions=mine?.n ?? 0;
  const dailyLimit=DAILY_CAP;
  // The site owner also learns whether the VAPID_KEY secret works, so a missing or mistyped key is easy to spot.
  const c=configFor(env);
  const owner=Boolean(session && c && !c.invalid && session.userId===c.ownerId);
  const setup=owner ? (vapid ? 'ok' : vapidFrom(env) === null ? 'missing' : 'invalid') : undefined;
  return json({enabled:Boolean(vapid),key:vapid?.publicKey ?? null,signedIn:Boolean(session),subscriptions,brief:Boolean(mine?.brief),dailyLimit,...(setup ? {setup} : {})});
}
async function notifyUpdate(req,env,session,data) {
  if(!data || typeof data!=='object' || Array.isArray(data)) return error('Expected an object.',400);
  if(!session) return error('Sign in to turn on notifications. They follow the preferences on your account.',401);
  if(data.action==='unsubscribe') {
    if(typeof data.endpoint!=='string' || data.endpoint.length>1024) return error('Invalid request.',400);
    await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?').bind(data.endpoint,session.userId).run();
    return json({ok:true});
  }
  if(!await vapidReady(env)) return error('Notifications are not set up on this site yet.',503);
  if(data.action==='subscribe') {
    const s=data.subscription;
    if(!validSubscription(s,env)) return error('This browser\'s notification details could not be used. Try again, or use another browser.',400);
    if(!await rateLimit(env,'notify:'+session.userId,10,3600)) return error('Too many changes. Try again in an hour.',429);
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO push_subscriptions(endpoint,user_id,p256dh,auth,created_at) VALUES(?,?,?,?,?)
        ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,created_at=excluded.created_at`)
        .bind(s.endpoint,session.userId,s.keys.p256dh,s.keys.auth,now()),
      // At most 5 browsers per account: the oldest drops off.
      env.DB.prepare(`DELETE FROM push_subscriptions WHERE user_id=? AND endpoint NOT IN
        (SELECT endpoint FROM push_subscriptions WHERE user_id=? ORDER BY created_at DESC LIMIT 5)`).bind(session.userId,session.userId),
      // Push services ask senders for a contact address: the site's own address, never a personal one.
      saveOrigin(env,new URL(req.url).origin)]);
    return json({ok:true});
  }
  if(data.action==='brief') {
    // The morning bell: one notification at about 7 AM Pacific with the last day's new stories.
    if(typeof data.on!=='boolean') return error('Choose on or off.',400);
    if(!await rateLimit(env,'notify:'+session.userId,10,3600)) return error('Too many changes. Try again in an hour.',429);
    await env.DB.prepare('UPDATE users SET brief_bell=? WHERE id=?').bind(data.on?1:0,session.userId).run();
    return json({ok:true,brief:data.on});
  }
  if(data.action==='test') {
    if(!await rateLimit(env,'notify-test:'+session.userId,3,3600)) return error('You can send 3 tests an hour. Try again later.',429);
    return json({ok:true,...await sendTest(env,session.userId,new URL(req.url).origin)});
  }
  return error('Unknown action.',400);
}

// ---- Feedback (anyone can send it; only the admin reads it, in Review > Feedback) ----------------------------
const FEEDBACK_TITLE = 120, FEEDBACK_TEXT = 3000;
// Direction controls that can disguise text (overrides, isolates and marks). Joiners used in emoji are kept.
const BIDI = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const oneLine = v => typeof v==='string' ? v.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(BIDI,'').replace(/\s+/g,' ').trim() : '';
const plainText = v => typeof v==='string' ? v.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'').replace(BIDI,'').replace(/\n{4,}/g,'\n\n\n').trim() : '';
async function sendFeedback(req,env,session,data) {
  const title=oneLine(data.title), message=plainText(data.message);
  if(title.length<3 || title.length>FEEDBACK_TITLE) return error(`Give your feedback a title of 3 to ${FEEDBACK_TITLE} characters.`,400);
  if(message.length<10 || message.length>FEEDBACK_TEXT) return error(`Write 10 to ${FEEDBACK_TEXT.toLocaleString('en-US')} characters in the message box.`,400);
  const c=configFor(env);
  if(!c || c.invalid) return error('Feedback isn\'t available yet. Please try again later.',503);
  // A field people never see: if it's filled in, a bot sent this. It gets the usual thanks, and nothing is saved.
  if(data.website) return json({ok:true});
  const ip=req.headers.get('CF-Connecting-IP') || 'local';
  if(!await rateLimit(env,'feedback:'+mac(c,'rate:'+ip),5,3600) || (session && !await rateLimit(env,'feedback-user:'+session.userId,5,3600)))
    return error('That\'s a lot of feedback in a short time. Please try again in an hour.',429);
  // A ceiling for the whole site, so a flood of messages can't fill the database.
  if(!await rateLimit(env,'feedback-all',300,86400)) return error('LarkPoint has had a lot of feedback today. Please try again tomorrow.',429);
  const named=Boolean(session) && data.includeName!==false;
  // Sent from a page in Spanish, Portuguese or Chinese: kept as written, plus an English translation for the editor.
  const lang=feedbackLang(data.lang), aboutTranslation=lang && data.about==='translation' ? 1 : 0;
  const english=lang ? await feedbackInEnglish(env,lang,title,message) : {title_en:null,message_en:null};
  await env.DB.prepare('INSERT INTO feedback(title,message,user_id,created_at,lang,about_translation,title_en,message_en) VALUES(?,?,?,?,?,?,?,?)')
    .bind(title,message,named?session.userId:null,now(),lang,aboutTranslation,english.title_en,english.message_en).run();
  return json({ok:true});
}

// ---- Report a problem (anyone, on a public story; only the admin reads reports, in Review > Reports) --------------
const REPORT_REASONS = ['wrong','outdated','link','onesided','other'];
const REPORT_TEXT = 1000;
async function sendReport(req,env,session,data) {
  const id=Number(data.story);
  if(!Number.isSafeInteger(id) || id<1) return error('Choose a valid story.',400);
  if(!REPORT_REASONS.includes(data.reason)) return error('Choose what\'s wrong with the story.',400);
  const message=plainText(data.message);
  if(message.length>REPORT_TEXT) return error(`Keep the details to ${REPORT_TEXT.toLocaleString('en-US')} characters or fewer.`,400);
  if(data.reason==='other' && message.length<10) return error('Please describe the problem in at least 10 characters.',400);
  const c=configFor(env);
  if(!c || c.invalid) return error('Reports aren\'t available yet. Please try again later.',503);
  // The same hidden field as the feedback form: bots get the usual thanks, and nothing is saved.
  if(data.website) return json({ok:true});
  if(!await env.DB.prepare(`SELECT 1 AS ok FROM stories s WHERE s.id=? AND ${PUBLIC}`).bind(id).first()) return error('Story unavailable.',404);
  const network=mac(c,'rate:'+(req.headers.get('CF-Connecting-IP') || 'local'));
  if(!await rateLimit(env,'report:'+network,20,3600) || (session && !await rateLimit(env,'report-user:'+session.userId,10,3600)))
    return error('That\'s a lot of reports in a short time. Please try again in an hour.',429);
  // One report per story a day from each account (or, without one, each network), so one person can't pile reports
  // onto a story. Signed-in readers count by account, so people sharing a network can each report.
  if(!await rateLimit(env,session ? `report-story-user:${id}:${session.userId}` : `report-story:${id}:${network}`,1,DAY))
    return error('You already reported this story today. Thanks, the admin will check it.',429);
  if(!await rateLimit(env,'report-all',500,DAY)) return error('LarkPoint has had a lot of reports today. Please try again tomorrow.',429);
  const named=Boolean(session) && data.includeName!==false;
  await env.DB.prepare('INSERT INTO reports(story_id,reason,message,user_id,created_at) VALUES(?,?,?,?,?)').bind(id,data.reason,message,named?session.userId:null,now()).run();
  return json({ok:true});
}

// ---- Reader notes (signed-in readers suggest context with a source; nothing shows until the admin approves it) -----
const NOTE_MIN = 20, NOTE_TEXT = 600, NOTE_SOURCE = 500;
// Lengths as the database counts them: characters, so an emoji counts once.
const chars = text => [...text].length;
const parseList = raw => { try { const v=JSON.parse(raw); return Array.isArray(v) ? v : []; } catch { return []; } };
// A plain https web page with a real host name (no IP address, local name, login or port).
function noteSource(raw) {
  if(typeof raw!=='string' || raw.length>NOTE_SOURCE) return null;
  let url;
  try { url=new URL(raw.trim()); } catch { return null; }
  const host=url.hostname.toLowerCase();
  if(url.protocol!=='https:' || url.username || url.password || url.port) return null;
  if(!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]*$/.test(host) || host.endsWith('.local') || host.endsWith('.internal')) return null;
  return url.href.length<=NOTE_SOURCE ? url.href : null;
}
async function sendNote(req,env,session,data) {
  if(!session) return error('Sign in to suggest a reader note.',401);
  const id=Number(data.story);
  if(!Number.isSafeInteger(id) || id<1) return error('Choose a valid story.',400);
  const text=cleanComment(oneLine(data.text));
  if(chars(text)<NOTE_MIN || chars(text)>NOTE_TEXT) return error(`Write a note of ${NOTE_MIN} to ${NOTE_TEXT} characters.`,400);
  const source=noteSource(data.source);
  if(!source) return error('Add a source: the full web address of a page that backs up the note, starting with https://',400);
  if(contactKind(text)) return error('Put the web address in the Source box. Notes can\'t include other links, email addresses, phone numbers or street addresses.',400);
  const words=checkWords(text);
  if(words.text!==text || words.hold.length) return error('Notes can\'t include swear words or slurs.',400);
  // The wording check: the writer sees what it found and can fix the note, or send it anyway for the admin to judge.
  const flags=biasFlags(text);
  if(flags.length && data.confirm!==true) return json({error:'Reader notes need neutral wording. Check these words, then fix the note or send it anyway.',flags},409);
  if(!await env.DB.prepare(`SELECT 1 AS ok FROM stories s WHERE s.id=? AND ${PUBLIC}`).bind(id).first()) return error('Story unavailable.',404);
  if(await env.DB.prepare("SELECT 1 AS ok FROM notes WHERE story_id=? AND user_id=? AND status='pending'").bind(id,session.userId).first())
    return error('You already have a note on this story waiting for review.',409);
  if(!await rateLimit(env,'note-user:'+session.userId,5,3600) || !await rateLimit(env,'note-day:'+session.userId,15,DAY))
    return error('That\'s a lot of notes in a short time. Please try again later.',429);
  if(!await rateLimit(env,'note-all',300,DAY)) return error('LarkPoint has had a lot of notes today. Please try again tomorrow.',429);
  await env.DB.prepare('INSERT INTO notes(story_id,user_id,text,source,flags,created_at) VALUES(?,?,?,?,?,?)')
    .bind(id,session.userId,text,source,JSON.stringify(flags),now()).run();
  return json({ok:true});
}

// ---- Comments (signed-in readers; swear words starred out; slurs, threats, first comments and reported comments held) --
const COMMENT_LIMIT = 300, HOLD_AFTER_REPORTS = 3, WORD_LIMIT = 500;
async function commentAction(req,env,session,data) {
  if(data.action==='report') return reportComment(req,env,session,data);
  if(!session) return error('Sign in to comment.',401);
  if(data.action==='delete') {
    const id=Number(data.id);
    if(!Number.isSafeInteger(id) || id<1) return error('Choose a valid comment.',400);
    const r=await env.DB.prepare('DELETE FROM comments WHERE id=? AND user_id=?').bind(id,session.userId).run();
    return r.meta.changes ? json({ok:true}) : error('Comment unavailable.',404);
  }
  if(data.action!=='post') return error('Unknown action.',400);
  const id=Number(data.story);
  if(!Number.isSafeInteger(id) || id<1) return error('Choose a valid story.',400);
  // A reply names the comment it answers (replies.js): a shown comment on this story that isn't a reply itself.
  const parent=replyParent(data.parent);
  if(parent===false) return error('Choose a valid comment to reply to.',400);
  const body=cleanComment(plainText(data.body)).replace(/[ \t]+/g,' ').replace(/ ?\n ?/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
  if(chars(body)<2 || chars(body)>COMMENT_TEXT) return error(`Write a comment of 2 to ${COMMENT_TEXT.toLocaleString('en-US')} characters.`,400);
  if(contactKind(body)) return error('Comments can\'t include links, email addresses, phone numbers or street addresses.',400);
  const [state,user,story,words,shownBefore,target]=await env.DB.batch([
    env.DB.prepare("SELECT value FROM app_state WHERE key='comments_off'"),
    env.DB.prepare('SELECT comment_block FROM users WHERE id=?').bind(session.userId),
    env.DB.prepare(`SELECT 1 AS ok FROM stories s WHERE s.id=? AND ${PUBLIC}`).bind(id),
    env.DB.prepare('SELECT word,action FROM comment_words ORDER BY word'),
    env.DB.prepare("SELECT 1 AS ok FROM comments WHERE user_id=? AND status='shown' LIMIT 1").bind(session.userId),
    ...(parent ? [replyTarget(env.DB,id,parent)] : [])]);
  if(state.results[0]?.value==='1') return error('Comments are turned off right now.',403);
  if(user.results[0]?.comment_block) return error('This account can\'t post comments.',403);
  if(!story.results.length) return error('Story unavailable.',404);
  if(parent && !target.results.length) return error('That comment can\'t be answered now. It may have been removed.',404);
  const c=configFor(env);
  const network=c && !c.invalid ? mac(c,'rate:'+(req.headers.get('CF-Connecting-IP') || 'local')) : 'local';
  if(!await rateLimit(env,'comment-user:'+session.userId,5,600) || !await rateLimit(env,'comment-day:'+session.userId,40,DAY)
    || !await rateLimit(env,'comment-net:'+network,20,3600))
    return error('That\'s a lot of comments in a short time. Please wait a few minutes and try again.',429);
  if(!await rateLimit(env,'comment-all',3000,DAY)) return error('LarkPoint has had a lot of comments today. Please try again tomorrow.',429);
  const checked=checkWords(body,words.results);
  if(!await rateLimit(env,`comment-same:${session.userId}:${sha(checked.text)}`,1,DAY)) return error('You already posted that comment.',409);
  // A comment waits for the admin when it uses a word on the hold list or a threat, and when it's the account's first
  // (until the admin has shown one of its comments). Only its writer and the admin see it meanwhile.
  const threat=threatPhrase(body);
  const first=!shownBefore.results.length && !session.admin;
  const reason=checked.hold.length ? 'Uses a word on the hold list: '+checked.hold.join(', ').slice(0,250)
    : threat ? `Possible threat or self-harm phrase: "${threat.slice(0,80)}"` : first ? 'First comment from this account' : '';
  await env.DB.prepare('INSERT INTO comments(story_id,user_id,body,status,reason,created_at,parent_id) VALUES(?,?,?,?,?,?,?)')
    .bind(id,session.userId,checked.text,reason?'held':'shown',reason,now(),parent).run();
  return json({ok:true,held:Boolean(reason),...(reason && !checked.hold.length && !threat ? {first:true} : {})});
}
// Anyone can report a comment, once. After HOLD_AFTER_REPORTS different people report it, it waits for the admin.
async function reportComment(req,env,session,data) {
  const id=Number(data.id);
  if(!Number.isSafeInteger(id) || id<1) return error('Choose a valid comment.',400);
  const c=configFor(env);
  if(!c || c.invalid) return error('Reports aren\'t available yet. Please try again later.',503);
  const target=await env.DB.prepare(`SELECT c.user_id FROM comments c JOIN stories s ON s.id=c.story_id WHERE c.id=? AND c.status='shown' AND ${PUBLIC}`).bind(id).first();
  if(!target) return error('Comment unavailable.',404);
  if(session && target.user_id===session.userId) return error('That\'s your comment. You can delete it instead.',400);
  const network=mac(c,'rate:'+(req.headers.get('CF-Connecting-IP') || 'local'));
  if(!await rateLimit(env,'creport:'+network,30,3600) || (session && !await rateLimit(env,'creport-user:'+session.userId,30,3600)))
    return error('That\'s a lot of reports in a short time. Please try again in an hour.',429);
  const count='(SELECT COUNT(*) FROM comment_reports WHERE comment_id=comments.id)';
  await env.DB.batch([
    env.DB.prepare('INSERT INTO comment_reports(comment_id,reporter,created_at) VALUES(?,?,?) ON CONFLICT DO NOTHING').bind(id,session ? 'u:'+session.userId : 'n:'+network,now()),
    env.DB.prepare(`UPDATE comments SET reports=${count},
      status=CASE WHEN status='shown' AND ${count}>=${HOLD_AFTER_REPORTS} THEN 'held' ELSE status END,
      reason=CASE WHEN status='shown' AND ${count}>=${HOLD_AFTER_REPORTS} THEN 'Reported by ${HOLD_AFTER_REPORTS} or more readers' ELSE reason END WHERE id=?`).bind(id)]);
  return json({ok:true});
}
// Admin settings for comments: on or off, extra words, and accounts that can't comment.
async function moderation(env,session,data) {
  if(!session) return error('Please sign in.',401);
  if(!session.admin) return error('Unlock admin access first.',403);
  if(!data || typeof data!=='object' || Array.isArray(data)) return error('Expected an object.',400);
  const admin=[session.id,session.userId];
  // Every change re-checks admin access in the same statement; "after" goes behind that check (an upsert's ON CONFLICT).
  const run=async (sql,values,after='')=>(await env.DB.prepare(sql+ADMIN_CHECK+after).bind(...values,...admin).run()).meta.changes;
  if(data.action==='comments') {
    if(typeof data.on!=='boolean') return error('Choose on or off.',400);
    await run("INSERT INTO app_state(key,value) SELECT 'comments_off',? WHERE 1=1",[data.on ? '0' : '1'],' ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    return json({ok:true});
  }
  if(data.action==='addword') {
    const word=typeof data.word==='string' ? data.word.trim().toLowerCase().replace(/\s+/g,' ') : '';
    if(!WORD_RULE.test(word)) return error('Use 2 to 40 letters, numbers, spaces, hyphens or apostrophes.',400);
    if(!['star','hold'].includes(data.mode)) return error('Choose "Star it out" or "Hold the comment".',400);
    if(((await env.DB.prepare('SELECT COUNT(*) AS n FROM comment_words').first())?.n ?? 0)>=WORD_LIMIT) return error(`The list holds up to ${WORD_LIMIT} words.`,400);
    await run('INSERT INTO comment_words(word,action,created_at) SELECT ?,?,unixepoch() WHERE 1=1',[word,data.mode],' ON CONFLICT(word) DO UPDATE SET action=excluded.action');
    return json({ok:true});
  }
  if(data.action==='dropword') {
    if(typeof data.word!=='string' || data.word.length>40) return error('Choose a listed word.',400);
    return await run('DELETE FROM comment_words WHERE word=?',[data.word]) ? json({ok:true}) : error('That word isn\'t on the list.',404);
  }
  if(data.action==='block') {
    // Stops the account from commenting and removes all of its comments.
    const id=Number(data.comment);
    if(!Number.isSafeInteger(id) || id<1) return error('Choose a valid comment.',400);
    const owner=(await env.DB.prepare('SELECT user_id FROM comments WHERE id=?').bind(id).first())?.user_id;
    if(!owner) return error('Comment unavailable.',404);
    if(owner===session.userId) return error('That\'s your own account.',400);
    const [blocked]=await env.DB.batch([
      env.DB.prepare('UPDATE users SET comment_block=1 WHERE id=?'+ADMIN_CHECK).bind(owner,...admin),
      env.DB.prepare("UPDATE comments SET status='removed',decided_at=unixepoch() WHERE user_id=? AND status<>'removed'"+ADMIN_CHECK).bind(owner,...admin)]);
    return blocked.meta.changes ? json({ok:true}) : error('Comment unavailable.',404);
  }
  if(data.action==='linkcheck') {
    // "Check links now" in Review > Reports: the same check as the quiet-hours job, on up to 8 links.
    if(!await rateLimit(env,'linkcheck',6,3600)) return error('You can run the link check 6 times an hour. Try again later.',429);
    return json({ok:true,...await linkCheck(env,{limit:8,requests:30})});
  }
  if(data.action==='unblock') {
    if(typeof data.username!=='string' || data.username.length>64) return error('Choose a listed account.',400);
    return await run('UPDATE users SET comment_block=0 WHERE username=? AND comment_block>0',[data.username]) ? json({ok:true}) : error('That account isn\'t blocked.',404);
  }
  return error('Unknown action.',400);
}

// ---- Owner setup page (/setup): only for an unlocked admin ------------------------------------------------------
// It makes the ADMIN_CREDENTIAL and VAPID_KEY values inside the browser. Once the site has an owner credential, the
// page (and its script) only load for a session that passed the admin password and email code. Before that (or if
// the credential can't be read) it stays open, because it's the only way to set the site up or repair it.
const SETUP_PATHS = new Set(['/setup','/setup.html','/setup.js']);
const SETUP_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; require-trusted-types-for 'script'; trusted-types 'none'";
const LOCKED_CSP = "default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
const LOCKED_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#111325"><meta name="robots" content="noindex"><title>LarkPoint | Owner setup is locked</title>
<link rel="stylesheet" href="/style.css"></head>
<body><header><div class="mast"><a class="brand" href="/" aria-label="LarkPoint home"><i class="bird" aria-hidden="true"></i>LarkPoint</a></div></header>
<main id="main"><section class="article"><span class="eyebrow">Owner setup</span><h1 class="storytitle">This page is locked</h1>
<p class="deck">Owner setup only opens after the admin check: the admin password, then the code sent to the admin email.</p>
<section class="panel"><h2>To open it</h2><ol>
<li>On LarkPoint, sign in to your main account.</li>
<li>Open <strong>Account</strong>, then the <strong>?</strong> button, and enter your admin password.</li>
<li>Enter the eight-digit code from your email.</li>
<li>Come back to this page within 15 minutes, while admin access is unlocked.</li></ol>
<p class="muted">Forgot the admin password? The recovery steps are in AUTH.md in the site's code.</p>
<p><a class="btn" href="/">Back to LarkPoint</a></p></section></section></main></body></html>`;
async function setupPage(req,env,path) {
  const c=configFor(env);
  const open=!c || c.invalid;
  const headers=new Headers(SECURITY);
  headers.set('Cache-Control','private, no-store');
  headers.set('X-Robots-Tag','noindex');
  if(!open && !(await getSession(req,env))?.admin) {
    if(path==='/setup.js') {
      headers.set('Content-Type','text/plain; charset=utf-8');
      return new Response('Locked. Unlock admin access first.',{status:403,headers});
    }
    headers.set('Content-Type','text/html; charset=utf-8');
    headers.set('Content-Security-Policy',LOCKED_CSP);
    return new Response(req.method==='HEAD' ? null : LOCKED_PAGE,{status:403,headers});
  }
  const url=new URL(req.url);
  url.pathname=path==='/setup.js' ? '/setup.js' : '/setup';
  const res=await env.ASSETS.fetch(new Request(url,{method:req.method==='HEAD' ? 'HEAD' : 'GET'}));
  for (const name of ['Content-Type','ETag','Last-Modified']) if(res.headers.has(name)) headers.set(name,res.headers.get(name));
  if(path!=='/setup.js') headers.set('Content-Security-Policy',SETUP_CSP);
  return new Response(res.body,{status:res.status,headers});
}

async function readers(env,session) {
  if(!session) return error('Please sign in.',401);
  if(!session.admin) return error('Unlock admin access first.',403);
  // weekly: when the Monday email report last went out (weekly.js).
  const [report,weekly]=await Promise.all([readersReport(env,now(),session.userId),
    env.DB.prepare('SELECT value FROM app_state WHERE key=?').bind(WEEKLY_KEY).first()]);
  return json({...report,weekly:weeklyStatus(weekly?.value)});
}

// Google Search Console's ownership file (the HTML-file method): Google gives each site its own name for it. It has to
// answer 200 with exactly this line at exactly this address, never a redirect. Put yours here and in wrangler.json.
const GOOGLE_SITE_FILE = '/google0000000000000000.html';
const GOOGLE_SITE_LINE = 'google-site-verification: google0000000000000000.html';

async function route(req,env,ctx) {
  const url=new URL(req.url), path=url.pathname;
  const moved=officialAddress(req,env,url);
  if(moved) return moved;
  const getting=req.method==='GET' || req.method==='HEAD';
  if(path===GOOGLE_SITE_FILE && getting) return new Response(GOOGLE_SITE_LINE,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'public, max-age=3600'}});
  const view=pageView(path);
  // Cache Shield (cacheshield.js): a story page asked for with no cookies (link-preview bots) is kept for a few minutes.
  if(view && shieldable(req,view)) return shielded(req,ctx,typeof caches==='undefined' ? null : caches.default,
    shieldKey(siteBase(env,url),view.id),()=>mainPage(req,env,view));
  if(view && (getting || view.kind==='home')) return mainPage(req,env,view);
  // Share pictures are drawn by the share-image Worker (cards/), whose route covers /og/*. Until that route is live,
  // the site-wide picture stands in.
  if(path.startsWith('/og/') && getting) return new Response(null,{status:302,headers:{Location:'/og-card.jpg','Cache-Control':'public, max-age=300'}});
  // Short addresses people try for the RSS feed.
  if((path==='/feed' || path==='/rss') && getting) return new Response(null,{status:301,headers:{Location:'/feed.xml'+url.search,'Cache-Control':'public, max-age=86400'}});
  // The Discord server's short address, which "Join our Discord" in the menu opens. The pictures under /discord/ are files.
  if((path==='/discord' || path==='/discord/') && getting) return new Response(null,{status:302,headers:{Location:await inviteNow(env.DB),'Cache-Control':'public, max-age=300'}});
  if(path==='/robots.txt' && getting) return robots(req,env,url);
  if((path==='/sitemap.xml' || path==='/news-sitemap.xml') && getting) return sitemap(req,env,url,path==='/news-sitemap.xml');
  if(path==='/indexnow-key.txt' && getting) return indexNowKeyFile(req,env);
  if(path==='/feed.xml' && (req.method==='GET' || req.method==='HEAD')) return rssFeed(req,env,url);
  if(SETUP_PATHS.has(path)) return setupPage(req,env,path);
  if(!path.startsWith('/api/')) return env.ASSETS.fetch(req);
  if(path.startsWith('/api/auth/')) return (await handleAuth(req,env))??error('Unknown action.',404);
  // The owner's bots (bot.js, BOTS.md): a token in the Authorization header, never a session or cookie.
  if(path.startsWith('/api/bot/')) return botApi(req,env,botDeps);
  // Ko-fi's payment notices (supporters.js) come from Ko-fi's servers as a form, so before the same-origin guard.
  if(path==='/api/kofi') return kofiNotice(req,env);
  const methods=Object.hasOwn(ROUTES,path) ? ROUTES[path].split(' ') : null;
  if(!methods) return error('Unknown action.',404);
  if(!methods.includes(req.method)) return error('Unsupported method.',405);
  if(path==='/api/health') return health(req,env);
  if(path==='/api/categories') return categories(env);
  if(path==='/api/corrections') return json({stories:await correctionList(env)});
  // What's popular right now (popular.js), for the drafts runs: the newest snapshot, orders only for LarkPoint's readers.
  if(path==='/api/pulse') return json(await publicPulse(env),200,{'Cache-Control':'public, max-age=600'});
  // Shorts (shorts.js): what remains unclear and the sources, for a few public stories at a time. Same for everyone.
  if(path==='/api/shorts') return json({stories:await shortsDetails(env.DB,shortsIds(url.searchParams.get('ids')))});
  // Every change below comes from one of LarkPoint's own pages, as JSON.
  const write=req.method==='POST';
  if(write && (!sameOrigin(req)||!req.headers.get('Content-Type')?.startsWith('application/json'))) return error('Invalid request.',403);
  const session=await getSession(req,env);
  if(path==='/api/story') return story(req,env,session,Number(url.searchParams.get('id'))||0);
  if(path==='/api/review' && !write) return queue(env,session,url);
  if(path==='/api/privacy' && !write) return json(await privacyState(req,env,session));
  // Ko-fi support (supporters.js): what the signed-in account gets, for the Ko-fi card, the birds and the link form.
  if(path==='/api/kofi-link' && !write) return json(session ? {signedIn:true,...await supportOf(env,session)} : {signedIn:false});
  if(path==='/api/crew' && !write) return json(await crewData(env,session));
  if(path==='/api/flight-log' && !write) return json(await logData(env,session));
  if(path==='/api/notify' && !write) return notifyInfo(env,session);
  if(path==='/api/readers') return readers(env,session);
  if(path==='/api/brief') return brief(env,session);
  // Year in Feathers: missing until the page appears, except for an unlocked admin's preview.
  if(path==='/api/year') { const y=await yearPage(env.DB,now(),{admin:Boolean(session?.admin)}); return y ? json(y) : error('Not found.',404); }
  // Power & money connections (connections.js): open to everyone; the templates and Still to check only to an unlocked admin.
  if(path==='/api/connections') return json(await connectionsLive(env.DB,{admin:Boolean(session?.admin)}));
  // History (history.js): the approved moments, in the reader's language where an approved translation exists.
  if(path==='/api/history') return json(await historyData(env.DB,{lang:url.searchParams.get('lang')||'en',moments:MOMENTS}));
  // The Map tab (maps.js): the public stories of a date range, placed from their key facts.
  if(path==='/api/map') return json(await mapData(env,{when:url.searchParams.get('when'),from:url.searchParams.get('from'),
    to:url.searchParams.get('to'),admin:Boolean(session?.admin),t:now(),shard:assetShard(env)}));
  // Its layers: USGS earthquakes and NWS warnings and watches, as the 20-minute job last kept them, and Power & money,
  // where the Connections page's links happened.
  if(path==='/api/maplayer') {
    const name=url.searchParams.get('name');
    if(name==='power') return json(await powerLayer(env));
    return ['quakes','alerts'].includes(name) ? json(await mapLayer(env,name,now())) : error('Unknown layer.',404);
  }
  if(path==='/api/saved') return savedApi(req,env,session,{json,error,rateLimit});
  if(path==='/api/account/export') return accountExport(req,env,session,{json,error});
  if(!write) return path==='/api/preferences' ? preferencesPage(env,session) : feed(req,env,session,url);
  if(Number(req.headers.get('Content-Length'))>32768) return error('Request too large.',413);
  const raw=await req.text();
  if(raw.length>32768) return error('Request too large.',413);
  let data;
  try {data=JSON.parse(raw);} catch {return error('Expected JSON.',400);}
  if(path==='/api/view') return countView(req,env,session,data);
  if(path==='/api/arrival') return countArrival(req,env,session,data,{error});
  if(path==='/api/client-error') return clientError(req,env,data,NO_CONTENT);
  if(path==='/api/privacy') return privacyUpdate(req,env,session,data);
  if(path==='/api/kofi-link') return supportAction(env,session,data);
  if(path==='/api/crew') return crewPost(env,session,data);
  if(path==='/api/flight-log') return logPost(env,session,data);
  if(path==='/api/notify') return notifyUpdate(req,env,session,data);
  if(path==='/api/feedback' || path==='/api/report' || path==='/api/note' || path==='/api/comment') {
    if(!data || typeof data!=='object' || Array.isArray(data)) return error('Expected an object.',400);
    if(path==='/api/note') return sendNote(req,env,session,data);
    if(path==='/api/comment') return commentAction(req,env,session,data);
    return path==='/api/report' ? sendReport(req,env,session,data) : sendFeedback(req,env,session,data);
  }
  if(path==='/api/moderation') return moderation(env,session,data);
  if(path==='/api/bots') return botsAdmin(env,session,data,botDeps,ctx);
  if(path==='/api/videos') return videoAdmin(env,session,data,{json,error,ADMIN_CHECK});
  return edit(req,env,session,path,data,ctx);
}
// Emails to the owner for the uptime check (uptime/). Only other Workers of this account can call it, through a service
// binding; it isn't reachable from the web. It uses the same RESEND_API_KEY and ADMIN_EMAIL_TO as the admin code.
export class OwnerAlert extends WorkerEntrypoint {
  async send(subject,text) {
    if(typeof subject!=='string' || typeof text!=='string') return {ok:false,why:'bad alert'};
    return sendOwnerEmail(this.env,subject,text);
  }
}
// Workers Logs (kept 7 days by Cloudflare): one short line per API call, and every failure, so problems can be found.
// Only the method, the path (never the query string, which can hold search words), the status and the time taken:
// no IP address, cookies, headers, usernames, user IDs or request body. Cloudflare's automatic request logs are off
// (wrangler.json). A path is logged only when it's one of the site's own; anything else typed into the address bar is
// logged as "(other)", so nothing a visitor typed is kept.
const AUTH_PATH = /^\/api\/auth\/[a-z]{1,20}(?:\/[a-z]{1,20})?$/;
const logPath = p => Object.hasOwn(ROUTES,p) || AUTH_PATH.test(p) || PAGE_PATH.test(p) ? p : p.startsWith('/api/bot/') ? botLogPath(p)
  : p.startsWith('/api/') ? '/api/(other)' : '(other)';
export default {
  async fetch(req,env,ctx){
    const started=Date.now(), url=new URL(req.url), path=logPath(url.pathname);
    // Cloudflare adds the full address to every log line, so searches and anything like a token are never logged.
    const quiet=keepOutOfLogs(url);
    let res;
    try { res=await route(req,env,ctx); }
    catch(e) {
      if(!quiet) console.error(JSON.stringify({event:'request failed',method:req.method,path,error:logError(e)}));
      res=error('The request could not be completed. Please try again.',500);
    }
    // While a deploy is about to go live, API answers carry the maintenance header, so pages that are already open show
    // the notice too (maintenance.js).
    if(url.pathname.startsWith('/api/') && await maintenanceOn(env)) res=withHeader(res,NOTICE_HEADER,'on');
    if(!quiet && (path.startsWith('/api/') || res.status>=500)) console.log(JSON.stringify({event:'request',method:req.method,path,status:res.status,ms:Date.now()-started}));
    return res;
  },
  async scheduled(event,env,ctx){
    const log = e => console.error(JSON.stringify({event:'scheduled job failed',cron:event.cron,error:logError(e)}));
    // Every 3 hours (clipscout.js): the video guard asks YouTube again about the videos on public stories, then the clip
    // scout looks for new Shorts on official news channels and offers the best matches in Review → Videos.
    if(event.cron===CLIPS_CRON) return ctx.waitUntil(clipsRun(env,{t:Math.floor((event.scheduledTime||Date.now())/1000)}).catch(log));
    // Every minute, next to Bluesky's (discord.js): Ping Perch and Correction Siren, once the owner has switched them on in
    // Review → Post to Discord. The log gets fixed words only: an error could hold a webhook's address.
    if(event.cron===BLUESKY_CRON) ctx.waitUntil(discordRun(env,{t:Math.floor((event.scheduledTime||Date.now())/1000)})
      .then(r=>{ if(['unsure','failed','stopped','slowed down','no answer'].includes(r.why)) console.error(JSON.stringify({event:'discord post not sent',why:r.why})); }).catch(log));
    // Every minute (blueskyauto.js): marks stories already on LarkPoint's account, then, once the owner has pressed Resume
    // in Review → Post to Bluesky, posts the next new story once the gap since the last post is over (2 to 3 minutes by
    // default; one post per run at most).
    if(event.cron===BLUESKY_CRON) return ctx.waitUntil(blueskyRun(env,{t:Math.floor((event.scheduledTime||Date.now())/1000)})
      .then(r=>{ if(['failed','stopped','no answer'].includes(r.why)) console.error(JSON.stringify({event:'bluesky post not sent',why:r.why})); }).catch(log));
    // The 20-minute job sends the morning bell and notifications, or during quiet hours (when none go out) checks
    // source links instead.
    if(event.cron===NOTIFY_CRON) {
      const t=Math.floor((event.scheduledTime||Date.now())/1000);
      ctx.waitUntil(quietHours(t) ? linkCheck(env,{t}).catch(log)
        : morningBell(env,{t}).catch(e=>{log(e);return {};}).then(r=>notifyRun(env,{t,maxPushes:r.left})).catch(log));
      // Pages changed since the last run go to IndexNow in one request, unless it asked for a pause (indexnow.js).
      ctx.waitUntil(indexNowSend(env,{t}).catch(log));
      // The Map tab (maps.js): USGS earthquakes and NWS warnings kept for readers, and new story places matched.
      ctx.waitUntil(mapLayersRun(env,{t,fetch,points:countyPoints(env),shard:assetShard(env)}).catch(log));
      // Every 4 hours: a snapshot of what's popular right now (popular.js), taken by the first run in each 4-hour slot.
      ctx.waitUntil(popularRun(env,{t}).catch(log));
      // Year in Feathers (yearinfeathers.js): around the page's day, the year's numbers once an hour, then the final count.
      ctx.waitUntil(yearRun(env,{t}).catch(log));
      // Mondays from 8 AM Pacific: the weekly email report to the admin address, once (weekly.js).
      ctx.waitUntil(weeklyRun(env,{t}).then(r=>{ if(r.sent===false) console.error(JSON.stringify({event:'weekly report not sent',why:r.why})); }).catch(log));
    }
    else ctx.waitUntil(Promise.all([cleanup(env),cleanupSignals(env),arrivalsCleanup(env.DB).run(),env.DB.prepare(LINK_CLEANUP).run(),env.DB.prepare(SUPPORTERS_CLEANUP).run(),crewNightly(env.DB,now()),logNightly(env.DB,now()),discordCleanup(env.DB).run(),errorCleanup(env.DB).run(),
      blueskyCleanup(env.DB).run()]).catch(log));
  }
};
