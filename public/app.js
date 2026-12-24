import { KOFI_URL, PRIVACY_DECK, PRIVACY_SECTIONS, ABOUT_DECK, ABOUT_SECTIONS, CORRECTIONS_DECK, CORRECTIONS_NOTE, correctionsPolicy, TEAM_TITLE, TEAM_LINE, TEAM_IMAGE, ABOUT_TEAM, TEAM_AFTER, MAINTENANCE_TEXT, tagTitle, tagDeck,
  AREA_NAMES, AREA_PATHS, areaTitle, areaDeck, tagPath, TERMS_DECK, TERMS_SECTIONS, YEAR, YEAR_PATH, YEAR_REVEAL, YEAR_TEXT } from './pages.js';
import { paragraphList, readMinutes, readTimeText, visitCutoff } from './reading.js';
import { t, tf, locale, startLanguage, languageChoices, chooseLanguage, storyLang, language, LANGS } from './i18n.js';
// The sign-in code (password hashing, about 24 KB) loads only when someone opens the account dialog, not with every page.
let authModule = null;
const authClient = () => authModule ??= import('./auth-client.js').catch(e => { authModule = null; throw e; });

const main = document.querySelector('main');
const dialog = document.querySelector('#dialog');
const dialogBody = document.querySelector('#dialog-body');
const account = document.querySelector('#account');
// Tags come from the server (the categories table), so new ones appear without changing this file.
let categories = [];
let tagSlugs = {};
let tagAreas = {};
const reactions = {liked: 'Like', loved: 'Love', hated: 'Hate', hidden: 'Hide'};
const EMOJI = {liked: '👍', loved: '❤️', hated: '👎', hidden: '🙈'};
const PAST = {liked: 'Liked', loved: 'Loved', hated: 'Hated', hidden: 'Hidden'};
let identity = {user:null, admin:false};
// The signed-in reader's Ko-fi support (supporters.js, GET /api/kofi-link): {tier, bird, bronze, until, cardHidden, linked}.
// preview: true while an unlocked admin looks at the site as a supporter (previewed).
let support = null;
let category = 'All';
// ---- The two desks: U.S. & World ('us') and California ('ca'). Every tag is on one (the categories table's area);
// the news desk shows both ('all') or one. The reader's pick is kept in this browser only and opens the desk next time.
const AREA_KEY = 'lark-area';
const DESKS = {all:'All', ...AREA_NAMES};
const savedArea = () => { try { const v = localStorage.getItem(AREA_KEY); return v === 'us' || v === 'ca' ? v : 'all'; } catch { return 'all'; } };
let area = savedArea();
const areaOfTag = name => tagAreas[name] || (String(name).startsWith('CA ') ? 'ca' : 'us');
// On the desk shown: its own tags' stories, plus stories from the other desk that the editor also put here.
const onDesk = story => area === 'all' || areaOfTag(story.category) === area || story.also_area === area;
const tagHref = name => tagSlugs[name] ? tagPath(tagSlugs[name],areaOfTag(name)) : '';
// ---- Addresses. Each public page has a real address: / (the news desk), /story/123, /tag/tech, /about, /privacy,
// /terms, /brief and /corrections, Year in Feathers (/year/2026), and the desks: /us, /california and /california/legislature (CA Legislature). It's the address search engines index and the one people copy to share, so it stays in the
// address bar and decides what the app shows (on a tag's address, the news desk on that tag). Views that exist only in
// the app (#review, #saved, #shorts ...) use the part after # on the home address. Older links (/#story/123, #feed)
// still work, and the address bar then shows the page's real address.
const PAGE_ADDRESS = /^\/(?:story\/([1-9]\d{0,11})|(about|privacy|terms|brief|corrections|connections|map|history)|tag\/([a-z0-9-]{1,60})|(us|california)|california\/([a-z]{1,14})|year\/(20\d\d))\/?$/;
const PAGE_VIEWS = ['about','privacy','terms','brief','corrections','connections','map','history'];
const HOME_TITLE = 'LarkPoint | Free news in plain language, with sources';
// Where canonical addresses point: the site's own address, as the page the server sent gives it.
const SITE_ORIGIN = new URL(document.querySelector('link[rel="canonical"]')?.href || location.href).origin;
let shownAddress = '';
const storyHref = id => '/story/' + path(id);
// The view to show: 'story/123', 'about', 'feed' (the news desk), 'review/drafts' and so on.
function currentRoute() {
  // Flybys was called Shorts until Dec 22, 2026: links people shared before then still open it.
  if (location.hash.length > 1) return location.hash.slice(1).replace(/^shorts(?=\/|$)/,'flybys');
  const m = location.pathname.match(PAGE_ADDRESS);
  return !m ? 'feed' : m[1] ? 'story/' + m[1] : m[6] ? 'year/' + m[6] : m[2] || 'feed';
}
// The tag a tag page's address names, or 'All' anywhere else. Needs the tags loaded (loadCategories).
function addressTag() {
  const m = location.hash.length > 1 ? null : location.pathname.match(PAGE_ADDRESS);
  const slug = m?.[3] || (m?.[5] ? 'ca' + m[5] : null);
  return (slug && Object.keys(tagSlugs).find(name => tagSlugs[name] === slug)) || 'All';
}
// The desk an address names: /us and /california, a tag's own desk, or the reader's pick (All unless changed) for /.
function addressArea(tag = 'All') {
  const m = location.hash.length > 1 ? null : location.pathname.match(PAGE_ADDRESS);
  if (m?.[4]) return m[4] === 'us' ? 'us' : 'ca';
  if (m?.[5]) return 'ca';
  return tag !== 'All' ? areaOfTag(tag) : m?.[3] ? 'all' : savedArea();
}
// The real address of a view, or '' if it has none. The news desk's is its tag's page when it shows one tag.
function addressOf(route) {
  const [view,id,...rest] = route.split('/');
  if (view === 'story' && !rest.length && /^[1-9]\d{0,11}$/.test(id || '')) return '/story/' + id;
  if (view === 'year' && !rest.length && (id === undefined || id === String(YEAR))) return YEAR_PATH;
  if (id !== undefined) return '';
  if (PAGE_VIEWS.includes(view)) return '/' + view;
  if (view !== 'feed') return '';
  if (category !== 'All') return tagHref(category);
  return area === 'all' ? '/' : AREA_PATHS[area];
}
// Another address for this step, without adding a step to the back button's history.
function replaceAddress(real) {
  if (!real || location.pathname + location.hash === real) return false;
  history.replaceState(history.state,'',real);
  return true;
}
// The same for the view already on screen (the news desk after a tag is picked, for example).
function moveTo(real) {
  if (replaceAddress(real)) shownAddress = location.href;
}
// After a link to #something, before its page is drawn: a page with a real address moves to it (/#story/12 →
// /story/12), and an app view moves to the home address (/story/12#saved → /#saved), so the address bar never names two
// pages at once.
function tidyAddress() {
  if (location.hash.length < 2) return;
  const real = addressOf(location.hash.slice(1));
  if (real) replaceAddress(real);
  else if (location.pathname !== '/') replaceAddress('/' + location.hash);
}
// The canonical address in the page's head follows the view, for share menus that read it (Chrome's does): the page's
// real address, or none for a view that only exists in the app or a story that isn't there.
function setCanonical(none = false) {
  const here = location.pathname.replace(/(.)\/$/,'$1');
  const real = none ? '' : location.hash.length > 1 ? addressOf(location.hash.slice(1))
    : here === '/' || PAGE_ADDRESS.test(here) ? here : addressOf(currentRoute());
  let tag = document.querySelector('link[rel="canonical"]');
  if (!real) { tag?.remove(); return; }
  if (!tag) document.head.append(tag = Object.assign(document.createElement('link'),{rel:'canonical'}));
  if (tag.href !== SITE_ORIGIN + real) tag.href = SITE_ORIGIN + real;
}
let routeVersion = 0;
let expiryTimer;
let noticeTimer;
let authVersion = 0;
let feed = [];
let reviewCategory = 'All';
let removalCategory = 'All';
// The news desk's order and search. null means the order chosen in Preferences (or newest first without an account).
const SORTS = {recommended:'Recommended for you',newest:'Newest first',oldest:'Oldest first',preferred:'Most preferred first',least:'Least preferred first'};
const SORT_TITLES = {recommended:'Recommended stories',newest:'Latest stories',oldest:'Oldest stories first',preferred:'Most preferred first',least:'Least preferred first'};
let sortChoice = null;
let searchText = '';
let feedInfo = {};
// Key facts (who, what, when, where, why, how; draftrules.js). The news desk can show them on its cards in place of the
// summary (only this browser remembers the choice), and narrow to the stories that name one person, group or place.
const FACT_NAMES = {who:'Who',what:'What',when:'When',where:'Where',why:'Why',how:'How'};
const VIEW_KEY = 'lark-cardview';
let cardView = (() => { try { return localStorage.getItem(VIEW_KEY) === 'facts' ? 'facts' : 'summary'; } catch { return 'summary'; } })();
let factFilter = null;   // {key: 'who' or 'where', value}
let feedVersion = 0;
let searchTimer;
let prefSort = 'newest';
const reviewLink = document.querySelector('#review-link');
const readersLink = document.querySelector('#readers-link');
const bell = document.querySelector('#bell');
const eyebrow = document.querySelector('#dialog-eyebrow');
let notifyInfo = null;
let swPolicy = null;
const consentBanner = document.querySelector('#consent');
const BEACON = 'https://static.cloudflareinsights.com/beacon.min.js';
let privacy = null;
// Whether the server allowed analytics when it sent THIS page. Later changes apply on the next page load.
let trackingAtLoad = null;

// Text nodes and explicit attribute assignments keep all feed content inert.
function el(tag, value, cls) {
  const node = document.createElement(tag);
  if (value != null) node.textContent = value;
  if (cls) node.className = cls;
  return node;
}
function block(parent, ...children) {
  parent.append(...children.filter(Boolean));
  return parent;
}
function link(label, href, cls) {
  const node = el('a', label, cls);
  node.href = href;
  return node;
}
function button(label, action, cls) {
  const node = el('button', label, cls);
  node.type = 'button';
  node.addEventListener('click', async () => {
    if (node.disabled) return;
    node.disabled = true;
    try { await action(); }
    catch (error) { notify(error.message); }
    finally { node.disabled = false; }
  });
  return node;
}
function notify(text) {
  clearTimeout(noticeTimer);
  document.querySelector('#notice').textContent = text;
  noticeTimer = setTimeout(() => { document.querySelector('#notice').textContent = ''; }, 5300);
}
async function api(path, data) {
  const options = data === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)};
  const response = await fetch('/api/' + path, {...options, cache:'no-store'});
  // Offline reading (sw.js) marks what it answers from this device's saved copies.
  offlineNote(response.headers.get('LarkPoint-Offline') === 'offline');
  maintenanceNotice(response.headers.get('LarkPoint-Maintenance') === 'on', response.ok);
  const result = await response.json().catch(() => ({}));
  // A 429 without LarkPoint's own message comes from Cloudflare's request limit (blocks for 10 seconds).
  const fallback = response.status === 429 ? 'Too many requests in a short time. Wait a few seconds and try again.' : 'Unable to complete this request. Please try again.';
  if (!response.ok) throw Object.assign(new Error(result.error || fallback),{status:response.status,data:result});
  return result;
}
// "Short maintenance happening": API answers carry LarkPoint-Maintenance: on from about 90 seconds before a deploy goes
// live until it's done, so a page that's already open shows the notice too, and drops it once an answer comes without it.
function maintenanceNotice(on, settled) {
  const shown = document.getElementById('maint');
  if (on && !shown) {
    const notice = Object.assign(el('p',t(MAINTENANCE_TEXT),'maint'),{id:'maint'});
    notice.setAttribute('role','status');
    document.querySelector('body > header')?.prepend(notice);
  } else if (!on && settled && shown) shown.remove();
}
function newPanel(title, body) {
  return block(el('section',null,'panel'),el('h2',title),body && el('p',body));
}
// A story's text with its real paragraphs, split the same way as the page the server sends (public/reading.js).
function textPanel(title, text, lang = 'en') {
  return block(el('section',null,'panel'),el('h2',title),...paragraphList(text).map(line => storyLang(el('p',line),lang)));
}
function dateText(value) {
  const date = new Date(value + 'T12:00:00Z');
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleDateString(locale(),{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
}
function path(id) { return encodeURIComponent(String(id)); }
function day(seconds) {
  return new Date(seconds * 1000).toLocaleDateString(locale(),{month:'short',day:'numeric',year:'numeric'});
}
async function loadCategories() {
  if (!categories.length) {
    try {
      const data = await api('categories');
      categories = data.categories;
      tagSlugs = data.slugs || {};
      tagAreas = data.areas || {};
    } catch { /* fall back to the tags in view */ }
  }
  return categories;
}
// Chips for the tags that have stories in this view (plus the selected one), in the site's tag order.
function tagsIn(stories, selected) {
  const present = new Set(stories.map(s => s.category));
  if (selected !== 'All') present.add(selected);
  const ordered = categories.filter(c => present.has(c));
  for (const c of present) if (!ordered.includes(c)) ordered.push(c);
  return ordered;
}
// A story's tag, marked when it's a California one. On the California desk, a U.S. & World story the editor also put
// there says so first.
function tagBadge(story) {
  const ca = areaOfTag(story.category) === 'ca';
  const badge = el('span',story.category,ca ? 'tag catag' : 'tag');
  if (!ca && area === 'ca') badge.prepend(el('span',t(AREA_NAMES.us) + ' · ','deskof'));
  return badge;
}
function meta(story) {
  const sources = story.source_count ?? story.sources?.length ?? 0;
  return block(el('div',null,'rowhead'),tagBadge(story),
    el('span',dateText(story.date) + (sources > 0 ? ' · ' + tf(sources === 1 ? '{n} source' : '{n} sources',{n:sources}) : '') +
      (story.minutes > 0 ? ' · ' + tf('{n} min read',{n:story.minutes}) : ''),'meta'));
}
// "Dec 4, 2026, 10:17 PM PST" in the reader's own time zone.
function moment(seconds) {
  return new Date(seconds * 1000).toLocaleString(locale(),{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
}
function timeTag(text, iso) {
  const node = el('time',text);
  node.dateTime = iso;
  return node;
}
// Under the headline: when the story was published (with the time when it was stored), and when it was corrected.
function dateline(story) {
  const line = el('p',null,'dateline');
  if (story.published_at > 0) line.append(t('Published') + ' ',timeTag(moment(story.published_at),new Date(story.published_at * 1000).toISOString()));
  else if (story.date) line.append(t('Published') + ' ',timeTag(dateText(story.date),story.date));
  if (story.correction && story.corrected_at > 0) line.append(' · ' + t('Updated') + ' ',timeTag(day(story.corrected_at),new Date(story.corrected_at * 1000).toISOString()));
  if (story.title) line.append(line.childNodes.length ? ' · ' : '',readTimeText(readMinutes(story.title,story.summary,story.unclear)));
  return line.childNodes.length ? line : null;
}
// The story's sources as links, right after the summary. "View sources" still has each source's note.
function sourcesBox(story) {
  const list = el('ul',null,'sourcelist');
  for (const source of story.sources || []) {
    const href = safeSource(source.url);
    const name = href ? link(source.name,href) : el('span',source.name);
    if (href) { name.target = '_blank'; name.rel = 'noopener noreferrer'; }
    list.append(block(el('li'),name));
  }
  if (!list.childElementCount) return null;
  const panel = block(newPanel(tf('Sources ({n})',{n:list.childElementCount})),list);
  panel.classList.add('sourcesbox');
  return panel;
}
async function refreshIdentity() {
  // The bell and privacy answers don't wait for this one, so all three load at once instead of one after another.
  const notifyAnswer = api('notify'), privacyAnswer = api('privacy');
  notifyAnswer.catch(() => {}); privacyAnswer.catch(() => {});
  identity = await api('auth/me');
  await loadSupport();
  const saving = syncSaved();   // runs alongside the rest below
  // The owner's own reading never counts as a real reader, on this browser from now on (views.js).
  if (identity.owner) try { localStorage.setItem(UNCOUNTED_KEY,'1'); } catch { /* the server leaves the owner out too */ }
  account.textContent = identity.user ? t('Account') : t('Sign in');
  document.querySelector('#prefs-link').hidden = !identity.user;
  clearTimeout(expiryTimer);
  if (identity.admin && identity.adminUntil) {
    expiryTimer = setTimeout(async () => {
      identity.admin = false;
      if (support?.preview) await setPreview('');   // the owner's tier preview ends with admin access
      readersLink.hidden = true;
      if (dialog.open) dialog.close();
      await refreshReviewCount();
      await render();
    }, Math.max(0, identity.adminUntil * 1000 - Date.now()));
  }
  await refreshReviewCount();
  readersLink.hidden = !identity.admin;
  await refreshBell(notifyAnswer);
  try { privacy = await privacyAnswer; } catch { privacy = null; }
  if (trackingAtLoad === null) trackingAtLoad = Boolean(privacy?.tracking);
  drawConsent();
  loadAnalytics();
  await saving;
}
// ---- Tracker consent. The server decides; this only shows the choice and loads what the server allowed.
function drawConsent() {
  // The Privacy page has the same choice built in, so the floating banner stays out of its way there. Someone who never
  // gets Google's ads (a Ko-fi member, the owner) isn't asked about them.
  const show = Boolean(privacy?.adsOffered && privacy.consent === null && !privacy.gpc && !privacy.noTrack && !identity.admin && currentRoute() !== 'privacy');
  consentBanner.hidden = !show;
  if (!show) return;
  // Drawn again after each page, so it's in the reader's language once that has loaded. The Privacy page it links to
  // stays English (legal text, for a person to translate), and the link says so in the other languages.
  consentBanner.setAttribute('aria-label',t('Privacy choice'));
  consentBanner.replaceChildren(
    el('p',privacy.analytics ? t('LarkPoint can show ads from Google at the side or bottom of the page to help pay for hosting, and count visits with privacy-friendly analytics. Google uses cookies to choose and measure its ads. Nothing loads unless you say yes, and you can change your mind any time.')
      : t('LarkPoint can show ads from Google at the side or bottom of the page to help pay for hosting. Google uses cookies to choose and measure its ads. Nothing loads unless you say yes, and you can change your mind any time.')),
    block(el('div',null,'actions'),button(t('No trackers'),() => choose('no')),button(privacy.analytics ? t('Allow ads and analytics') : t('Allow ads'),() => choose('yes')),
      link(t('Privacy details'),'#privacy','textbtn sm')));
}
async function choose(value) {
  privacy = await api('privacy',{consent:value});
  // The browser only accepts the ads and analytics scripts after a reload with the new security policy.
  if (privacy.ads || privacy.tracking) { location.reload(); return; }
  // Saying no after ads or analytics already loaded: reload so they're gone from this page too.
  if (value === 'no' && document.querySelector('script[data-lark-analytics],script[src*="googlesyndication.com"]')) { location.reload(); return; }
  drawConsent();
  if (currentRoute() === 'privacy') await render();
  notify(value === 'yes' ? t('Saved.') : t('No trackers. Your choice is saved.'));
}
function loadAnalytics() {
  if (!trackingAtLoad || !privacy?.tracking || !privacy.token || identity.admin || document.querySelector('script[data-lark-analytics]')) return;
  let src = BEACON;
  if (window.trustedTypes) {
    try {
      src = trustedTypes.createPolicy('lark-analytics',{createScriptURL:u => {
        if (u !== BEACON) throw new TypeError('Blocked script');
        return u;
      }}).createScriptURL(BEACON);
    } catch { return; } // This page's policy does not allow analytics.
  }
  const script = document.createElement('script');
  script.defer = true;
  script.dataset.larkAnalytics = '1';
  script.dataset.cfBeacon = JSON.stringify({token:privacy.token});
  script.src = src;
  document.head.append(script);
}
// The Review link only exists for an unlocked admin and shows how many drafts are waiting.
async function refreshReviewCount() {
  reviewLink.hidden = !identity.admin;
  if (!identity.admin) return;
  try {
    const {total} = await api('review?count=1');
    reviewLink.textContent = total ? `Review (${total})` : 'Review';
  } catch { reviewLink.textContent = 'Review'; }
}
function hero() {
  const sky = block(el('div',null,'sky'),el('i',null,'orbit'),el('i',null,'planet'));
  sky.setAttribute('aria-hidden','true');
  // On one tag, the same heading and line as that tag's own page (/tag/tech).
  // On one desk (/us, /california), that desk's own heading and line.
  const copy = category === 'All' && area === 'all'
    ? block(el('div',null,'hero-copy'),el('span',t('The news desk'),'eyebrow'),el('h1',t('Welcome to LarkPoint.')),el('p',t('Free news in plain language. Read what happened, see what remains unclear, and go straight to the sources. No account needed.')))
    : category === 'All' ? block(el('div',null,'hero-copy'),el('span',t('The news desk'),'eyebrow'),el('h1',t(AREA_NAMES[area])),el('p',t(areaDeck(area))))
    : block(el('div',null,'hero-copy'),el('span',t('The news desk'),'eyebrow'),el('h1',category),el('p',tagDeck(category)));
  return block(el('section',null,'hero'),copy,sky);
}
const deskTitle = () => category === 'All' ? (area === 'all' ? HOME_TITLE : areaTitle(area)) : tagTitle(category);
// A tag picked on the news desk: the heading, the tab's title and the address follow it (the tag's own page, or / for
// every tag), just as if that tag's page had been opened.
function tagChosen(name, results) {
  category = name;
  // A tag from the other desk (from a story's link, say) brings its desk with it.
  if (name !== 'All' && area !== 'all' && areaOfTag(name) !== area) area = areaOfTag(name);
  if (!location.hash) moveTo(addressOf('feed'));
  setCanonical();
  document.title = deskTitle();
  main.querySelector('.hero')?.replaceWith(hero());
  drawResults(results);
}
// ---- Reactions. Only the reader sees their own reactions: no counts, no names, nothing shared with others.
// Without an account a reaction is temporary (24 hours on this browser) and never shapes recommendations.
function reactionPill(story) {
  if (!EMOJI[story.reaction]) return null;
  const temporary = !identity.user;
  const pill = el('span',`${EMOJI[story.reaction]} ${t(PAST[story.reaction])}${temporary ? t(' · temporary') : ''}`,'mine');
  pill.title = temporary ? t('Saved on this browser for 24 hours. Sign in to keep your reactions.') : t('Only you can see your reactions.');
  return pill;
}
async function react(story, value) {
  const result = await api('react',{id:story.id,reaction:value});
  story.reaction = value;
  delete story.because;
  if (result.temporary) notify(value ? t('Saved on this browser for 24 hours only. Create a free account to keep reactions and get recommendations.') : t('Reaction removed.'));
  else notify(!value ? t('Reaction removed.') : value === 'hidden' ? t('Hidden. Undo it here or in Preferences.') : t('Saved. Your feed learns from this, and only you can see it.'));
}
function reactionButtons(story, after) {
  const group = el('div',null,'reactbar');
  group.setAttribute('role','group');
  group.setAttribute('aria-label',t('Your reaction (only you can see it)'));
  for (const [value,english] of Object.entries(reactions)) {
    const selected = story.reaction === value, label = t(english);
    const b = button(EMOJI[value],async () => {
      await react(story,selected ? null : value);
      after(label);
      // after() redraws the buttons (a card redraws itself) and focuses the same one, so the bird dances by that bar.
      if (['macaw','phoenix'].includes(support?.bird) && !selected && value !== 'hidden') birdDance(document.activeElement?.closest('.reactbar') || group,support.bird);
    },'emoji');
    b.setAttribute('aria-label',label);
    b.title = selected ? tf('{label} (tap again to undo)',{label}) : label;
    b.setAttribute('aria-pressed',String(selected));
    group.append(b);
  }
  return group;
}
function card(story) {
  const href = storyHref(story.id);
  const open = link(t('Read summary →'),href,'read');
  open.setAttribute('aria-label',tf('Read summary: {title}',{title:story.title}));
  const node = el('article',null,'card');
  const head = meta(story);
  if (story.follows) head.firstChild?.after(el('span',t('Update'),'tag updatetag'));
  if (isNew(story)) head.firstChild?.after(newBadge());
  const pill = reactionPill(story);
  if (pill) head.append(pill);
  const why = story.because?.length ? el('p',t('For you: ') + story.because.join(' · '),'why') : null;
  // Update just this card, and keep keyboard focus on the button that was used.
  const swap = label => {
    const next = story.reaction === 'hidden' ? hiddenCard(story) : card(story);
    node.replaceWith(next);
    (next.querySelector(`.reactbar [aria-label="${label}"]`) || next.querySelector('button'))?.focus();
  };
  // The Key facts view shows who, what, when and where instead of the summary; older stories without facts keep theirs.
  const body = cardView === 'facts' && story.facts?.what ? factList(story.facts,'cardfacts') : storyLang(el('p',story.summary));
  return block(node,head,storyLang(block(el('h3'),link(story.title,href))),body,why,
    block(el('div',null,'cardfoot'),open,reactionButtons(story,swap)));
}
// A story's key facts as a list of labels and values. Who and where entries are buttons that show every story naming
// them, unless plain (drafts, Review).
function factList(facts, cls, {plain = false, lang = 'en'} = {}) {
  const list = el('dl',null,'facts ' + cls);
  for (const [key,label] of Object.entries(FACT_NAMES)) {
    const value = facts?.[key];
    if (!value?.length) continue;
    const dd = el('dd');
    if (Array.isArray(value)) value.forEach((entry,i) => dd.append(...(i ? [', '] : []),...(plain ? [entry] : factEntry(key,entry))));
    else dd.textContent = value;
    list.append(el('dt',t(label)),storyLang(dd,lang));
  }
  return list;
}
// "Jerome Powell (Fed chair)": the name is the button, the role stays text after it.
function factEntry(key, entry) {
  const name = key === 'who' ? entry.replace(/\s*\([^()]*\)\s*$/,'').trim() || entry : entry;
  const b = factButton(key,name,'factlink');
  return entry.length > name.length ? [b,' ' + entry.slice(name.length).trim()] : [b];
}
// A person, group or place from the stories' key facts, as a button that shows every story naming it. The name is story
// text (lang="en", like the facts around it); the button and its label are in the reader's language.
function factButton(key, name, cls) {
  const b = button('',() => showFact(key,name),cls);
  b.append(storyLang(el('span',name)));
  b.setAttribute('aria-label',key === 'who' ? tf('Stories that name {name}',{name}) : tf('Stories from {name}',{name}));
  if (language() !== 'en') b.lang = LANGS[language()].html;
  return b;
}
// The news desk, narrowed to the stories whose key facts name this person, group or place (every tag, any time).
async function showFact(key, value) {
  factFilter = {key,value};
  searchText = ''; whenChoice = ''; category = 'All'; area = 'all';
  if (!main.querySelector('.results')) { location.hash = 'feed'; return; }
  drawFeed();
  await refreshFeed();
  main.querySelector('.factfilter .textbtn')?.focus();
}
async function clearFact() {
  factFilter = null;
  drawFeed();
  await refreshFeed();
  main.querySelector('#feed-search')?.focus();
}
// "In the news this week" (facets.js): who and where are named most in this week's key facts. Names only, no counts.
function factsStrip() {
  const names = feedInfo.facets;
  if (feedInfo.search || factFilter || !(names?.who?.length || names?.where?.length)) return null;
  const strip = block(el('section',null,'trending facetstrip'),Object.assign(el('h2',t('In the news this week')),{id:'facets-title'}));
  strip.setAttribute('aria-labelledby','facets-title');
  for (const [key,label] of [['who','Who'],['where','Where']]) {
    if (!names[key]?.length) continue;
    const chips = el('div',null,'facetchips');
    for (const name of names[key]) chips.append(factButton(key,name,'chip factchip'));
    strip.append(block(el('div',null,'facetrow'),el('span',t(label),'facetlabel'),chips));
  }
  return strip;
}
// What the cards show: the summary, or the key facts. Remembered on this browser only.
function viewToggle(results) {
  const box = block(el('div',null,'viewtoggle'),el('span',t('Cards show'),'facetlabel'));
  box.setAttribute('role','group');
  box.setAttribute('aria-label',t('Cards show'));
  for (const [value,text] of [['summary','Summary'],['facts','Key facts']]) {
    const b = button(t(text),() => {
      cardView = value;
      try { localStorage.setItem(VIEW_KEY,value); } catch { /* only this visit remembers it */ }
      drawResults(results);
      results.querySelector(`.viewtoggle button[data-view="${value}"]`)?.focus();
    },'chip');
    b.dataset.view = value;
    b.setAttribute('aria-pressed',String(cardView === value));
    box.append(b);
  }
  return box;
}
function hiddenCard(story) {
  const node = el('article',null,'card hidden-card');
  return block(node,el('p',tf('🙈 Hidden: {title}',{title:story.title})),button(t('Undo'),async () => {
    await react(story,null);
    const next = card(story);
    node.replaceWith(next);
    next.querySelector('.reactbar button')?.focus();
  },'textbtn sm'));
}
// ---- The news desk. The search box and order stay put (and keep focus) while the results below them change.
function feedPath() {
  const params = new URLSearchParams();
  if (sortChoice) params.set('sort',sortChoice);
  if (searchText.trim()) params.set('q',searchText.trim());
  if (whenChoice) params.set('when',whenChoice);
  if (factFilter) params.set(factFilter.key,factFilter.value);
  // One desk: the server sends that desk's newest stories, so a quieter desk still fills its page.
  if (area !== 'all' && category === 'All' && !factFilter) params.set('area',area);
  const query = params.toString();
  return 'feed' + (query ? '?' + query : '');
}
function drawFeed() {
  const results = el('div',null,'results');
  main.replaceChildren(hero(),feedTools(),results);
  drawResults(results);
  keepLatest();
}
function feedTools() {
  const search = el('form',null,'search');
  search.setAttribute('role','search');
  const input = el('input');
  Object.assign(input,{type:'search',id:'feed-search',value:searchText,placeholder:t('Search stories'),maxLength:100,autocomplete:'off',enterKeyHint:'search'});
  input.setAttribute('aria-label',t('Search stories'));
  const clear = button(t('Clear'),async () => {
    input.value = ''; searchText = ''; clear.hidden = true;
    await refreshFeed();
    input.focus();
  },'textbtn sm');
  clear.hidden = !searchText;
  input.addEventListener('input',() => {
    clear.hidden = !input.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { searchText = input.value; refreshFeed(); },350);
  });
  search.addEventListener('submit',event => {
    event.preventDefault();
    clearTimeout(searchTimer);
    searchText = input.value;
    refreshFeed();
  });
  search.append(input,clear);
  const select = el('select');
  select.id = 'feed-sort';
  for (const [value,text] of Object.entries(SORTS)) {
    if (value === 'recommended' && !identity.user) continue;
    const option = el('option',t(text));
    option.value = value;
    select.append(option);
  }
  select.value = [...select.options].some(o => o.value === feedInfo.sort) ? feedInfo.sort : 'newest';
  select.addEventListener('change',() => { sortChoice = select.value; refreshFeed(); });
  const saved = savedNow().length;
  return block(el('div',null,'feedtools'),search,block(el('div',null,'feedright'),link(t('☀ Today\'s brief'),'#brief','brieflink'),link(t('▶ Flybys'),'#flybys','shortslink'),saved && link(tf('🔖 Saved ({n})',{n:saved}),'#saved','savedlink'),
    block(el('label',t('Time'),'sortlabel'),timeSelect()),block(el('label',t('Sort'),'sortlabel'),select)));
}
async function refreshFeed() {
  const results = main.querySelector('.results');
  if (!results) return;
  const version = ++feedVersion;
  results.setAttribute('aria-busy','true');
  try {
    const data = await api(feedPath());
    if (version !== feedVersion || !results.isConnected) return;
    feed = data.stories; feedInfo = data;
    drawResults(results);
  } catch (e) {
    if (version === feedVersion) notify(e.message);
  } finally {
    if (version === feedVersion) results.removeAttribute('aria-busy');
  }
}
function feedHint() {
  const hint = text => el('p',text,'muted feedhint');
  if (feedInfo.needs === 'account') return block(el('div',null,'feedhint muted'),
    el('p',t('Sorting by what you like needs a free account. Sign in and react with 👍 ❤️ 👎 🙈, and LarkPoint learns what you like. Showing newest first for now.')),
    button(t('Sign in or create a free account'),() => showAccount('login'),'textbtn sm'));
  if (feedInfo.needs === 'reactions') return block(el('div',null,'feedhint muted'),
    el('p',t('React to a few stories with 👍 ❤️ 👎 🙈, or choose tags you want more of in Preferences, so LarkPoint knows what you like. Showing newest first for now.')),
    link(t('Open Preferences'),'#preferences','textbtn sm'));
  if (feedInfo.used === 'recommended') return hint(t('Ranked by the tags and topics you like, with fresh news first. Only you can see this.'));
  if (feedInfo.used === 'preferred') return hint(t('Stories most like what you enjoy come first, however old they are. Only you can see this.'));
  if (feedInfo.used === 'least') return hint(t('Stories least like what you usually enjoy come first. Only you can see this.'));
  return identity.user ? null : hint(t('React with 👍 ❤️ 👎 🙈 to remember stories. Sign in and LarkPoint learns what you like.'));
}
// ---- Better search: a time filter, the search words marked in the results, and help when nothing matches.
const WHEN_NAMES = {'':'Any time',today:'Today',week:'This week',month:'This month'};
let whenChoice = '';
function timeSelect() {
  const select = el('select');
  select.id = 'feed-when';
  for (const [value,text] of Object.entries(WHEN_NAMES)) {
    const option = el('option',t(text));
    option.value = value;
    select.append(option);
  }
  select.value = whenChoice;
  select.addEventListener('change',() => { whenChoice = select.value; refreshFeed(); });
  return select;
}
// Wraps each search word in the cards' headlines and summaries in <mark>, as text only (nothing becomes markup).
function highlight(root, search) {
  const words = [...new Set(String(search || '').split(/\s+/).filter(w => w.length >= 2))].sort((a,b) => b.length - a.length);
  if (!words.length) return;
  const pattern = new RegExp('(' + words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|') + ')','iu');
  for (const node of root.querySelectorAll('.card h3 a, .card > p:not(.why), .card dl.facts dd')) {
    const walker = document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
    const texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    for (const text of texts) {
      // Splitting on a group puts the matched words at the odd places.
      const parts = text.data.split(pattern);
      if (parts.length > 1) text.replaceWith(...parts.map((part,i) => i % 2 ? el('mark',part) : part).filter(Boolean));
    }
  }
}
// Runs a search again with other words or another time, keeping the search box and time filter in step.
async function searchFor(words, when) {
  searchText = words; whenChoice = when;
  drawFeed();
  await refreshFeed();
  main.querySelector('#feed-search')?.focus();
}
// When nothing shows: what's hiding the stories (a tag, the time filter) or close words for a typo (search.js).
function noResults(results) {
  const box = el('div',null,'empty searchhelp');
  const help = feedInfo.help || {};
  const when = feedInfo.when ? t(WHEN_NAMES[feedInfo.when]).toLowerCase() : '';
  if (feed.length && category !== 'All') {
    box.append(el('p',tf('No stories in {tag} here.',{tag:category})),button(t('Show all tags'),() => { tagChosen('All',results); results.querySelector('.chips .chip')?.focus(); },'textbtn sm'));
  } else if (area !== 'all' && !feedInfo.search && !feedInfo.when) {
    box.append(el('p',tf('No {desk} stories right now. New ones appear here once they\'re published.',{desk:t(AREA_NAMES[area])})),
      button(t('Show both desks'),() => deskChosen('all',results),'textbtn sm'));
  } else if (factFilter) {
    box.append(el('p',tf('No public stories name {name} in their key facts yet.',{name:factFilter.value})),button(t('Show all stories'),clearFact,'textbtn sm'));
  } else if (feedInfo.search) {
    box.append(el('p',tf(when ? 'No stories match “{q}” {when}.' : 'No stories match “{q}”.',{q:feedInfo.search,when})));
    if (help.queries?.length) {
      const options = block(el('p',null,'didyoumean'),el('span',t('Did you mean:') + ' '));
      help.queries.forEach((q,i) => options.append(...(i ? [' · '] : []),button(q,() => searchFor(q,''),'textbtn sm')));
      box.append(options);
    }
    if (help.anyTime) box.append(block(el('p'),el('span',t('Stories match at other times.') + ' '),button(t('Search any time'),() => searchFor(searchText,''),'textbtn sm')));
    if (!help.queries?.length && !help.anyTime) box.append(el('p',t('Try fewer or different words.'),'muted'));
  } else if (feedInfo.when) {
    box.append(el('p',tf('No stories from {when} yet.',{when})),button(t('Show any time'),() => searchFor(searchText,''),'textbtn sm'));
  } else {
    box.append(el('p',t('No stories are available in this view.')));
  }
  return box;
}
// ---- Most read this week (trending.js): the order only, never a number.
function trendingStrip() {
  const top = (feedInfo.trending || []).filter(onDesk);
  if (feedInfo.search || !top.length) return null;
  const list = el('ol',null,'trendlist');
  for (const s of top) list.append(block(el('li'),storyLang(link(s.title,storyHref(s.id))),tagBadge(s)));
  const heading = Object.assign(el('h2',t('Most read this week')),{id:'trending-title'});
  const strip = block(el('section',null,'trending'),heading,list);
  strip.setAttribute('aria-labelledby','trending-title');
  return strip;
}
// The desk switch above the tags: All, U.S. & World or California. The pick is remembered in this browser only.
function deskSwitch(results) {
  const group = block(el('div',null,'chips desks'),el('span',t('Desk'),'facetlabel'));
  group.setAttribute('role','group');
  group.setAttribute('aria-label',t('Desk'));
  for (const [key,name] of Object.entries(DESKS)) {
    const chip = button(t(name),() => deskChosen(key,results),'chip desk');
    chip.setAttribute('aria-pressed',String(key === area));
    group.append(chip);
  }
  return group;
}
async function deskChosen(key, results) {
  area = key; category = 'All';
  try { if (key === 'all') localStorage.removeItem(AREA_KEY); else localStorage.setItem(AREA_KEY,key); } catch { /* just this visit */ }
  if (!location.hash) moveTo(addressOf('feed'));
  setCanonical();
  document.title = deskTitle();
  main.querySelector('.hero')?.replaceWith(hero());
  drawResults(results);
  await refreshFeed();
  results.querySelector('.desks .chip[aria-pressed="true"]')?.focus();
}
function drawResults(results) {
  const desk = feed.filter(onDesk);
  const stories = desk.filter(s => category === 'All' || s.category === category);
  const facet = factFilter && (factFilter.key === 'who' ? tf('Stories that name {name}',{name:factFilter.value}) : tf('Stories from {name}',{name:factFilter.value}));
  const title = (feedInfo.search ? tf('Results for “{q}”',{q:feedInfo.search}) : facet || t(SORT_TITLES[feedInfo.used] || 'Latest stories')) + (feedInfo.when ? ` · ${t(WHEN_NAMES[feedInfo.when])}` : '');
  const count = el('span',tf(stories.length === 1 ? '{n} story' : '{n} stories',{n:stories.length}));
  count.setAttribute('role','status');
  const heading = block(el('div',null,'sectionhead'),el('h2',title),count);
  const chips = el('div',null,'chips topics');
  for (const name of ['All',...tagsIn(desk,category)]) {
    const chip = button(name === 'All' ? t('All') : name,() => {
      tagChosen(name,results);
      results.querySelector('.topics .chip[aria-pressed="true"]')?.focus();
    },'chip');
    chip.setAttribute('aria-pressed',String(name === category));
    chips.append(chip);
  }
  const grid = el('div',null,'grid');
  grid.append(...stories.map(card));
  if (!stories.length) grid.append(noResults(results));
  else if (feedInfo.search) highlight(grid,feedInfo.search);
  const pin = pinButton(results);   // Radar (The Hangar)
  const filtered = factFilter ? block(el('p',null,'factfilter'),
    el('span',tf('{fact}: {value}. Only stories with key facts can match.',{fact:t(FACT_NAMES[factFilter.key]),value:factFilter.value})),button(t('Show all stories'),clearFact,'textbtn sm'),pin) : pin && block(el('p',null,'factfilter'),pin);
  results.replaceChildren(...[flightRow(results),radarRow(),crewStrip(),logStrip(),trendingStrip(),factsStrip(),heading,filtered,newBar(stories,results),feedHint(),factFilter ? null : deskSwitch(results),chips,viewToggle(results),grid,kofiCard()].filter(Boolean));
}
// ---- New since your last visit: a "New" badge on stories published since this browser was last on LarkPoint, and
// "Mark all as seen". Only this browser remembers when that was (VISIT_KEY); it's never sent to LarkPoint.
const VISIT_KEY = 'lark-visit';
const nowSeconds = () => Math.floor(Date.now() / 1000);
function readVisit() {
  try { return JSON.parse(localStorage.getItem(VISIT_KEY) || 'null'); } catch { return null; }
}
function storeVisit(seen) {
  try { localStorage.setItem(VISIT_KEY,JSON.stringify({seen,last:nowSeconds()})); } catch { /* nothing is marked new next time */ }
}
// Worked out once when the page loads, so badges don't move while someone reads.
let newAfter = visitCutoff(readVisit(),nowSeconds());
storeVisit(newAfter);
const isNew = story => Number(story.at) > newAfter;
function newBadge() {
  const badge = el('span',t('New'),'tag newtag');
  badge.append(el('span',t(' since your last visit'),'visually-hidden'));
  return badge;
}
function newBar(stories, results) {
  storeVisit(newAfter);   // the news desk was on screen just now
  const n = stories.filter(isNew).length;
  if (!n) return null;
  return block(el('div',null,'newbar'),el('span',tf(n === 1 ? '{n} new story since your last visit' : '{n} new stories since your last visit',{n})),
    button(t('Mark all as seen'),() => {
      newAfter = nowSeconds();
      storeVisit(newAfter);
      drawResults(results);
      notify(t('All stories marked as seen.'));
      // The button is gone now, so keyboard focus moves to the list's heading.
      const heading = results.querySelector('.sectionhead h2');
      if (heading) { heading.tabIndex = -1; heading.focus(); }
    },'textbtn sm'));
}
function safeSource(url) {
  try { const value = new URL(url); return value.protocol === 'https:' ? value.href : null; }
  catch { return null; }
}
function sourcePage(story) {
  const article = block(el('div',null,'article'),link(t('← Back to summary'),storyHref(story.id),'crumb'),el('div',t('Story sources'),'eyebrow'),el('h1',story.title,'storytitle'));
  const sources = newPanel(t('Reporting behind the summary'));
  for (const source of story.sources) {
    const href = safeSource(source.url);
    const title = href ? link(source.name,href) : el('strong',source.name);
    if (href) { title.target = '_blank'; title.rel = 'noopener noreferrer'; }
    sources.append(block(el('div',null,'source'),title,storyLang(el('p',source.note))));
  }
  article.append(sources);
  return article;
}
function field(label, type, options={}) {
  const input = type === 'textarea' ? el('textarea') : el('input');
  if (type !== 'textarea') input.type = type;
  Object.assign(input,options);
  // A checkbox or radio button goes in front of its words, on the same line.
  if (type === 'checkbox' || type === 'radio') return [block(el('label',null,'check'),input,el('span',label)),input];
  return [block(el('label',label),input),input];
}
function form(submitLabel, fields, action) {
  const f = el('form',null,'form');
  const submit = el('button',submitLabel,'primary');
  submit.type = 'submit';
  const error = el('p','','error');
  error.setAttribute('role','alert');
  f.append(...fields,submit,error);
  f.addEventListener('submit',async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true; error.textContent = '';
    try { await action(); }
    catch (e) { error.textContent = e.message; }
    finally { submit.disabled = false; }
  });
  return f;
}
async function signOut(endpoint) {
  // Notifications belong to the account, so this browser stops getting them when you sign out.
  await disableNotifications().catch(() => {});
  await api(endpoint,{});
  await clearOffline();
  sortChoice = null;
  await refreshIdentity();
  dialog.close();
  if (['#preferences','#review','#readers'].includes(location.hash)) location.hash = 'feed';
  else await render();
}
async function lock() {
  await api('auth/admin/lock',{});
  await refreshIdentity();
  dialog.close();
  await render();
  notify('Admin access locked.');
}
// ---- Key facts in the owner's forms (the story editor and Review → Add a story; autofacts.js on the server) ----
// Who and where take one per line, and any of them may stay empty. "Fill in from the story" asks the server what the
// text in the form says for sure and only fills the empty fields, so the owner always sees a fact before it's saved.
const andList = words => words.length > 1 ? words.slice(0,-1).join(', ') + ' and ' + words[words.length - 1] : words[0] || '';
function factsFields(facts, story) {
  const inputs = {}, labels = {};
  for (const [key,label,type,options] of [
    ['who','Who, one per line, with a role if it helps: Rob Bonta (California attorney general)','textarea',{rows:3,maxLength:700}],
    ['what','What, in one plain sentence','textarea',{rows:2,maxLength:220}],
    ['when','When, with the exact date: Dec. 22, 2026','text',{maxLength:120}],
    ['where','Where, one per line, the most exact first: Fresno, California','textarea',{rows:2,maxLength:420}],
    ['why','Why, if the sources say (and who says so)','textarea',{rows:2,maxLength:300}],
    ['how','How, if the sources say','textarea',{rows:2,maxLength:300}]])
    [labels[key],inputs[key]] = field(label,type,{...options,value:[].concat(facts?.[key] || []).join('\n')});
  const lines = box => box.value.split('\n').map(line => line.trim()).filter(Boolean);
  const value = () => Object.fromEntries(Object.keys(inputs).map(key => [key,key === 'who' || key === 'where' ? lines(inputs[key]) : lines(inputs[key]).join(' ')]));
  const before = JSON.stringify(value());
  const said = el('p',null,'muted small-print');
  said.setAttribute('role','status');
  const fill = button('Fill in from the story',async () => {
    const found = (await api('review',{action:'fillfacts',story:story()})).facts || {};
    const added = Object.keys(inputs).filter(key => found[key] && !inputs[key].value.trim());
    for (const key of added) inputs[key].value = [].concat(found[key]).join('\n');
    said.textContent = added.length ? `Filled in ${andList(added)}. Check them before you save.` : 'Nothing more to fill in: the story doesn\'t say, or the fields already have something.';
  });
  const set = block(el('fieldset',null,'choices factfields'),el('legend','Key facts'),
    el('p','Shown at the top of the story. Who and where also put it in "In the news" and on the map. Leave out anything the story doesn\'t say.','muted small-print'),
    block(el('div',null,'actions'),fill),said,...Object.values(labels));
  return {set,value,changed:() => JSON.stringify(value()) !== before};
}
// Under a draft's facts in Review: LarkPoint filled them in itself, or there are none. Nothing for the writer's own.
function factsNote(s) {
  if (!s.facts) return el('p','🥚 No key facts yet, so "In the news" can\'t show this one.','muted small-print');
  if (!s.factsAuto) return null;
  const missing = ['who','what','when','where'].filter(key => !s.facts[key]);
  return el('p','🐣 LarkPoint hatched these from the draft\'s own words. Peek at them before you approve.' + (missing.length ? ` Still missing: ${andList(missing)}.` : ''),'muted small-print');
}
async function fillDraftFacts() {
  let changed = 0, r;
  do { r = await api('review',{action:'fillfacts'}); changed += r.changed; } while (r.more && r.changed);
  notify(changed ? `🐣 Key facts hatched for ${plural(changed,'draft','drafts')}. Each card says to check them.` : 'No draft was missing its key facts.');
  await render();
}
// ---- End of key facts in the owner's forms ----
function moderatorPanel(story) {
  const panel = newPanel('Moderate story');
  if (story.status === 'published' && story.expires_at && !story.expired)
    panel.append(el('p',`On the site until ${day(story.expires_at)}. Then it moves to Review → Auto-removal, where you can remove it or republish it for 15 days.`,'muted'));
  if (story.stats && story.status === 'published') panel.append(statsRow(story.stats));
  const [titleLabel,title] = field('Story title','text',{value:story.title,required:true,maxLength:200});
  const [summaryLabel,summary] = field('What happened','textarea',{value:story.summary,required:true,maxLength:2000,rows:6});
  const [unclearLabel,unclear] = field('What remains unclear','textarea',{value:story.unclear,required:true,maxLength:1000,rows:3});
  // Internal: only admins ever see the editor note (the server leaves it out for everyone else).
  const [noteLabel,note] = field('Internal editor note (only admins see this)','textarea',{value:story.note || '',maxLength:1500,rows:3});
  // Published stories only: a dated, public correction when a fact was fixed.
  const published = story.status === 'published';
  const [correctionLabel,correction] = field('Correction (public, dated)','textarea',{value:story.correction || '',maxLength:600,rows:2,
    placeholder:'For example: An earlier version gave the wrong date for the vote.'});
  const correctionHelp = el('p',story.corrected_at ? `Shown at the top of the story with ${day(story.corrected_at)}. Change the text to date it today, or clear it to remove it.`
    : 'If you fixed a fact, say what changed. It\'s shown at the top of the story with today\'s date. Leave it empty for small fixes like typos.','muted small-print');
  const tag = el('select');
  for (const name of categories.includes(story.category) ? categories : [story.category,...categories]) {
    const option = el('option',name);
    option.value = name;
    option.selected = name === story.category;
    tag.append(option);
  }
  const tagLabel = block(el('label','Tag'),tag);
  // Also on the other desk: a story that matters to both (a huge California wildfire, a federal lawsuit against
  // California) shows on both, with its tag saying where it belongs. The choice follows the tag picked above.
  const also = el('select');
  const alsoOptions = keep => {
    const other = areaOfTag(tag.value) === 'ca' ? 'us' : 'ca';
    also.replaceChildren(...[['',`No: ${AREA_NAMES[areaOfTag(tag.value)]} desk only`],[other,`Yes: also on the ${AREA_NAMES[other]} desk`]].map(([value,text]) => {
      const option = el('option',text);
      option.value = value;
      option.selected = value === keep;
      return option;
    }));
  };
  alsoOptions(story.also_area || '');
  tag.addEventListener('change',() => alsoOptions(''));
  const alsoLabel = block(el('label','Show on both desks'),also);
  const facts = factsFields(story.facts,() => ({category:tag.value,title:title.value,date:story.date,summary:summary.value}));
  const [followsLabel,follows] = followsPicker(story);
  panel.append(form('Save changes',[tagLabel,alsoLabel,titleLabel,summaryLabel,unclearLabel,facts.set,noteLabel,followsLabel,...(published ? [correctionLabel,correctionHelp] : [])],async () => {
    await api('moderate',{id:story.id,category:tag.value,also_area:also.value || null,title:title.value.trim(),summary:summary.value.trim(),unclear:unclear.value.trim(),note:note.value.trim(),
      follows:follows.value ? Number(follows.value) : null,...(facts.changed() ? {facts:facts.value()} : {}),...(published ? {correction:correction.value.trim()} : {})});
    await render();
    notify('Story updated.');
  }),block(el('div',null,'actions'),button('Remove post',async () => {
    if (!confirm('Remove this story from the public feed?')) return;
    await api('moderate',{id:story.id,remove:true});
    location.hash = 'feed';
  },'danger'),button('Lock admin access',lock)));
  return panel;
}
// Admin: how the story is doing (storystats.js), as a row of numbers. Only admins get them from the server.
function statsRow(st) {
  const list = el('dl',null,'statrow');
  for (const [label,value] of [['Views today',st.today],[`Views, ${st.days} days`,st.views],[`Reactions, ${st.days} days`,st.reactions],
    [`Comments, ${st.days} days`,st.comments],['Activity score',st.score]])
    list.append(block(el('div'),el('dt',label),el('dd',Number(value || 0).toLocaleString('en-US'))));
  return block(el('div',null,'storystats'),list,el('p',`Real readers only, over the last ${st.days} days. The activity score adds up views, reactions and comments the same way as Readers → Most active stories.`,'muted small-print'));
}
// Admin: which earlier story this one follows up on. Recent stories in the same tag, the most similar titles first.
const COMMON = new Set('about after again against also amid been before being could from have into just more over said says than that their them then there these they this were what when where which while will with would year years week'.split(' '));
const titleWords = t => new Set(t.toLowerCase().match(/[\p{L}\p{N}']{4,}/gu)?.filter(w => !COMMON.has(w)) || []);
function followsPicker(story) {
  const mine = titleWords(story.title);
  const scored = (story.candidates || []).map(c => ({...c,score:[...titleWords(c.title)].filter(w => mine.has(w)).length}))
    .sort((a,b) => b.score - a.score || b.date.localeCompare(a.date) || b.id - a.id);
  const select = el('select');
  const none = el('option','Not an update');
  none.value = '';
  select.append(none);
  const current = story.updates?.earlier[0];
  if (story.follows && !scored.some(c => c.id === story.follows)) scored.unshift({id:story.follows,title:current?.title || `Story ${story.follows}`,date:current?.date || '',score:0});
  for (const c of scored) {
    const option = el('option',`${c.score >= 2 ? '★ ' : ''}${c.title}${c.date ? ' (' + dateText(c.date) + ')' : ''}`);
    option.value = String(c.id);
    option.selected = c.id === story.follows;
    select.append(option);
  }
  const label = block(el('label','Follows up on an earlier story'),select,
    el('span','Readers of the earlier story get a link to this one, and this one lists the earlier coverage. ★ marks similar titles.','muted small-print'));
  return [label,select];
}
function draftBanner(story) {
  const pending = story.status === 'pending';
  const panel = newPanel(pending ? 'Draft waiting for review' : 'Rejected draft',
    pending ? 'Only admins can see this. Check it against the sources, fix anything in Moderate story below, then approve or reject it.'
      : 'This draft was rejected. It stays hidden and will not be suggested again.');
  panel.classList.add('pending');
  if (pending) panel.append(wordingNote(story.title,story.summary,story.unclear) || el('p','Wording check: nothing flagged.','small-print muted'));
  if (pending) panel.append(block(el('div',null,'actions'),
    button('Approve and publish',() => decide([story.id],'approve'),'primary'),
    button('Reject',() => decide([story.id],'reject'),'danger')));
  return panel;
}
// Admin only: a story past its 30 days. Readers can't see it until it's republished.
function expiredBanner(story) {
  const panel = newPanel('Taken off the site after 30 days','Readers can\'t see this story now. Republish it for 15 more days (then it comes back to Auto-removal), or remove it for good.');
  panel.classList.add('pending');
  panel.append(block(el('div',null,'actions'),
    button('Republish for 15 days',() => decide([story.id],'republish'),'primary'),
    button('Remove for good',() => decide([story.id],'remove'),'danger')));
  return panel;
}
// ---- Counting real readers, for the admin's Readers page (views.js). A story counts once a day on this browser, after
// it has been on screen for 5 seconds and someone clicked, touched, scrolled or typed. Only the story's number and how many
// different stories this browser opened today are sent: no cookie, name or ID. The list of today's stories stays in this
// browser's storage. Browsers run by automation, and any browser that has been signed in to the owner's account, never count.
const OPENED_KEY = 'lark-opened';
const UNCOUNTED_KEY = 'lark-uncounted';
let human = false;
let viewTimer;
let openedMemory = null;
for (const type of ['pointerdown','pointermove','keydown','wheel','touchstart','click','scroll'])
  addEventListener(type,() => { human = true; },{capture:true,passive:true,once:true});
const pacificToday = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date());
function watchView(id) {
  clearInterval(viewTimer);
  const version = routeVersion, started = Date.now();
  let seen = 0;
  viewTimer = setInterval(() => {
    if (version !== routeVersion || Date.now() - started > 1800000) return clearInterval(viewTimer);
    if (document.visibilityState === 'visible') seen++;
    if (seen >= 5 && human) { clearInterval(viewTimer); countView(id); }
  },1000);
}
function countView(id) {
  if (navigator.webdriver || identity.owner || identity.admin) return;
  let list = openedMemory;
  try {
    if (localStorage.getItem(UNCOUNTED_KEY)) return;
    list = JSON.parse(localStorage.getItem(OPENED_KEY) || 'null');
  } catch { /* storage is off: this visit's list is kept in memory */ }
  const day = pacificToday(), who = identity.user ? 'account' : 'guest';
  if (!list || list.day !== day || list.who !== who || !Array.isArray(list.ids)) list = {day,who,ids:[]};
  if (list.ids.includes(id)) return;
  list.ids.push(id);
  openedMemory = list;
  try { localStorage.setItem(OPENED_KEY,JSON.stringify(list)); } catch { /* kept in memory */ }
  fetch('/api/view',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({story:id,n:list.ids.length}),keepalive:true,cache:'no-store'})
    .catch(() => {});
}
// ---- Where readers come from (arrivals.js): once per visit, after someone clicks, touches, scrolls or types, the page
// tells LarkPoint only the kind of site the visit came from (public/arrivals.js works it out here). A ?via= tag on
// LarkPoint's own links is read first and taken out of the address bar at once, so it isn't copied along when the link is
// shared. A note in this tab's storage (not a cookie) keeps it to one count per visit. The owner, admins, Global Privacy
// Control and "No trackers" are left out by the server.
const ARRIVED_KEY = 'lark-arrived';
const ARRIVAL_EVENTS = ['pointerdown','pointermove','keydown','wheel','touchstart','click','scroll'];
const arrivalVia = (() => {
  try {
    const url = new URL(location.href), via = url.searchParams.get('via');
    if (via === null) return null;
    url.searchParams.delete('via');
    history.replaceState(history.state,'',url.pathname + url.search + url.hash);
    return via;
  } catch { return null; }
})();
let arrivalSent = false;
function countArrival() {
  for (const type of ARRIVAL_EVENTS) removeEventListener(type,countArrival,{capture:true});
  if (arrivalSent || navigator.webdriver) return;
  arrivalSent = true;
  try {
    if (sessionStorage.getItem(ARRIVED_KEY)) return;
    sessionStorage.setItem(ARRIVED_KEY,'1');
  } catch { /* storage is off: once per page load */ }
  import('./arrivals.js').then(({arrivalSource}) => {
    const from = arrivalSource({via:arrivalVia,referrer:document.referrer,host:location.hostname});
    if (from) return fetch('/api/arrival',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({from}),keepalive:true,cache:'no-store'});
  }).catch(() => {});
}
for (const type of ARRIVAL_EVENTS) addEventListener(type,countArrival,{capture:true,passive:true});
// Readers in another language see the story's approved Claude translation (translations.js), labeled, with the English
// original one tap away; englishShown remembers the stories switched back to English on this visit.
const englishShown = new Set();
function translationNote(story, translated) {
  return block(el('p',null,'small-print muted translationnote'),translated && el('span',t('Translated by Claude (an AI) from the English original.') + ' '),
    button(translated ? t('Read the original in English') : t('Read the translation'),() => {
      if (translated) englishShown.add(story.id); else englishShown.delete(story.id);
      main.replaceChildren(storyPage(story));
    }));
}
function storyPage(story) {
  const tr = story.translation && !englishShown.has(story.id) ? story.translation : null;
  const lang = tr ? tr.html : 'en', shown = tr ? {...story,title:tr.title,summary:tr.summary,unclear:tr.unclear,facts:tr.facts || story.facts} : story;
  const [backLabel,backHref] = identity.admin && story.status === 'pending' ? ['← Review queue','#review']
    : identity.admin && story.expired ? ['← Auto-removal','#review/removal'] : [t('← News desk'),'#feed'];
  const article = block(el('article',null,'article'),link(backLabel,backHref,'crumb'),meta(story),
    tr ? storyLang(el('h1',shown.title,'storytitle'),lang) : el('h1',story.title,'storytitle'),dateline(story));
  if (story.translation) article.append(translationNote(story,Boolean(tr)));
  const draft = identity.admin && story.status && story.status !== 'published';
  const expired = Boolean(identity.admin && story.expired);
  if (story.correction) {
    const fix = newPanel(t('Correction'),`${story.corrected_at ? tf('Updated {date}:',{date:day(story.corrected_at)}) + ' ' : ''}${story.correction}`);
    fix.classList.add('correction');
    article.append(fix);
  }
  if (story.updates?.later.length) article.append(updatePanel(t('Update'),t('There\'s newer news on this story:'),story.updates.later,'newer'));
  if (draft) article.append(draftBanner(story));
  if (identity.admin && story.note) {
    const internal = newPanel('Internal editor note',story.note);
    internal.append(el('p','Only admins see this. Readers never get it.','muted small-print'));
    internal.classList.add('pending');
    article.append(internal);
  }
  if (expired) article.append(expiredBanner(story));
  // Key facts first, so who, what, when, where, why and how are easy to find; the full story follows.
  if (shown.facts) article.append(block(el('section',null,'panel factspanel'),el('h2',t('Key facts')),factList(shown.facts,'storyfacts',{plain:draft || expired || Boolean(tr),lang}),
    // The Map tab: when the story names a real place (the server checks, mapview.js isMappable).
    story.map && !draft && !expired && block(el('p',null,'factmap'),link(t('View on map'),'/map?story=' + story.id,'textbtn sm'))));
  article.append(textPanel(t('What happened'),shown.summary,lang),textPanel(t('What remains unclear'),shown.unclear,lang));
  // Roots (rootsPanel): the History moments this story points to, on public stories only.
  const roots = !draft && !expired && rootsPanel(story.roots);
  if (roots) article.append(roots);
  block(article,sourcesBox(story),
    block(el('div',null,'actions storytools'),link(t('View sources →'),'#sources/'+path(story.id),'btn sourcebtn'),
      ...(!draft && !expired ? [button(t('Share'),() => shareStory(story),'sharebtn'),xShareLink(story),saveButton(story),listenButton(story)] : [])));
  if (story.notes?.length) article.append(readerNotes(story.notes));
  if (story.updates?.earlier.length) article.append(updatePanel(t('Earlier coverage'),t('This story follows up on:'),story.updates.earlier,'earlier'));
  if (!draft && !expired) {
    const panel = identity.user
      ? newPanel(t('Your reaction'),t('Only you can see your reactions. They tune your feed, and you can undo them any time in Preferences.'))
      : newPanel(t('Your reaction'),t('Without an account, a reaction is saved on this browser for 24 hours only and doesn\'t change your feed. Sign in to keep it.'));
    const row = el('div',null,'actions');
    for (const [value,label] of Object.entries(reactions)) {
      const selected = story.reaction === value;
      const b = button(`${EMOJI[value]} ${t(label)}`,async () => {
        await react(story,selected ? null : value);
        if (value === 'hidden' && !selected) location.hash = 'feed';
        else await render();
      },'reaction');
      b.setAttribute('aria-pressed',String(selected));
      row.append(b);
    }
    block(panel,row);
    if (!identity.user) panel.append(button(t('Sign in or create a free account'),() => showAccount('login'),'textbtn sm'));
    article.append(panel);
    // Report a problem, or suggest a reader note: each opens its form in place, and Cancel brings the buttons back.
    const slot = el('div',null,'reportslot');
    const openers = el('div',null,'storyextras');
    const show = (panel, first) => { slot.replaceChildren(panel); slot.querySelector(first)?.focus(); };
    const back = focus => () => { slot.replaceChildren(openers); openers.querySelector(focus)?.focus(); };
    openers.append(button(t('⚑ Report a problem with this story'),() => show(reportPanel(story,back('.reportbtn')),'input[type=radio]'),'textbtn sm reportbtn'),
      identity.user ? button(t('✎ Suggest a reader note'),() => show(notePanel(story,back('.notebtn')),'textarea'),'textbtn sm notebtn')
        : button(t('✎ Sign in to suggest a reader note'),() => showAccount('login'),'textbtn sm notebtn'));
    slot.append(openers);
    article.append(slot);
    if (removalAsked?.story === story.id && Date.now() - removalAsked.at < 15000) {
      const {message} = removalAsked;
      removalAsked = null;
      // Once the page is on screen: the form, filled in for the video's owner (askRemoval), ready to send.
      requestAnimationFrame(() => {
        show(reportPanel(story,back('.reportbtn'),{reason:'other',message}),'textarea');
        slot.scrollIntoView({block:'center',behavior:calmMotion() ? 'auto' : 'smooth'});
      });
    }
    if (story.myNotes?.length) article.append(myNotes(story.myNotes));
    const more = morePanel(story);
    if (more) article.append(more);
    const talk = commentsPanel(story);
    if (talk) article.append(talk);
  }
  if (identity.admin && story.reports?.length) article.append(storyReports(story));
  if (identity.admin && story.video) {
    const panel = newPanel('Source video (Flybys)','Readers see it on this story\'s screen in Flybys. It plays from YouTube only after they tap it.');
    panel.append(videoNote(story.video,story.id,story.title));
    article.append(panel);
  }
  if (identity.admin) article.append(moderatorPanel(story));
  // The Ko-fi card (kofiCard), on public stories.
  if (!draft && !expired) article.append(...[kofiCard()].filter(Boolean));
  return article;
}
// Linked updates: a story that follows up on an earlier one links both ways.
function updatePanel(title, intro, stories, cls) {
  const list = el('ul',null,'updates');
  for (const u of stories) list.append(block(el('li'),storyLang(link(u.title,storyHref(u.id))),el('span',' · ' + dateText(u.date),'meta')));
  const panel = block(newPanel(title,intro),list);
  panel.classList.add('updatepanel',cls);
  return panel;
}
// "More in <tag>" near the end of a public story: the newest other stories in its tag, and a link to the whole tag.
function morePanel(story) {
  if (!story.more?.length) return null;
  const list = el('ul',null,'updates');
  for (const s of story.more) list.append(block(el('li'),storyLang(link(s.title,storyHref(s.id))),el('span',' · ' + dateText(s.date),'meta')));
  const panel = block(newPanel(tf('More in {tag}',{tag:story.category})),list,
    story.slug && block(el('p'),link(tf('All {tag} stories →',{tag:story.category}),tagPath(story.slug,story.area || areaOfTag(story.category)),'read')));
  panel.classList.add('morepanel');
  return panel;
}
// A plain link to X's post box with the story's title and link filled in. It only opens X: nothing is posted unless the
// reader posts it there, and the X API isn't used.
function xShareLink(story, url = location.origin + '/story/' + story.id) {
  const a = link(t('Share on X ↗'),'https://x.com/intent/post?text=' + encodeURIComponent(story.title) + '&url=' + encodeURIComponent(url),'btn xbtn');
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.setAttribute('aria-label',t('Share on X (opens in a new tab)'));
  return a;
}
// Shared links are /story/123: the server gives them a preview card (title and summary) for messages and social apps.
async function shareStory(story) {
  await shareLink(story.title,location.origin + '/story/' + story.id,t('Link copied. Paste it anywhere to share this story.'));
}
// The device's share menu where there is one, or the address copied (with `done` as the notice).
async function shareLink(title, url, done) {
  if (navigator.share) {
    try { await navigator.share({title,url}); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  await copyText(url,done);
}
async function copyText(text, done) {
  try { await navigator.clipboard.writeText(text); notify(done); }
  catch { prompt(t('Copy this address:'),text); }
}
// ---- RSS feeds, for feed reader apps. The feeds themselves are served by the Worker at /feed.xml.
async function rssPage() {
  let slugs = {};
  try { const data = await api('categories'); slugs = data.slugs || {}; tagAreas = data.areas || tagAreas; } catch { /* the all-stories feed still works */ }
  const page = block(el('section',null,'article'),link(t('← News desk'),'#feed','crumb'),el('h1',t('RSS feeds'),'storytitle'),
    el('p',t('Follow LarkPoint in a feed reader app: copy a feed\'s address and add it in your reader. New stories appear there once they\'re published.'),'deck'));
  const feedRow = (label, href) => {
    const address = location.origin + href;
    return block(el('div',null,'pref feedrow'),block(el('div',null,'prefinfo'),el('span',label,'tagname'),el('span',address,'muted small-print address')),
      button(t('Copy address'),() => copyText(address,tf('Copied the {feed} feed address.',{feed:label})),'sm'));
  };
  page.append(block(newPanel(t('Every story')),feedRow(t('All stories'),'/feed.xml')));
  page.append(block(newPanel(t('One desk')),...Object.entries(AREA_NAMES).map(([key,name]) => feedRow(t(name),'/feed.xml?area=' + key))));
  const tags = Object.entries(slugs);
  for (const [key,name] of Object.entries(AREA_NAMES)) {
    const mine = tags.filter(([tag]) => areaOfTag(tag) === key);
    if (mine.length) page.append(block(newPanel(tf('One tag: {desk}',{desk:t(name)})),...mine.map(([tag,slug]) => feedRow(tag,'/feed.xml?tag=' + encodeURIComponent(slug)))));
  }
  page.append(newPanel(t('About feeds'),t('Each feed lists the newest 50 published stories with their summaries. Feed readers don\'t need an account, and LarkPoint doesn\'t keep a list of who follows a feed.')));
  return page;
}
// ---- Saved stories: a reading list kept in this browser's storage only. Nothing is sent to LarkPoint.
const SAVED_KEY = 'lark-saved', SAVED_LIMIT = 100;
function savedList() {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
    return Array.isArray(list) ? list.filter(s => Number.isSafeInteger(s?.id) && s.id > 0 && typeof s.title === 'string') : [];
  } catch { return []; }
}
function storeSaved(list) {
  try { localStorage.setItem(SAVED_KEY,JSON.stringify(list.slice(0,SAVED_LIMIT))); return true; }
  catch { notify(t('This browser isn\'t letting LarkPoint save stories (private browsing or storage turned off).')); return false; }
}
// Signed in, Saved is kept with the account instead (saved.js), so it follows the reader to every device they sign in on.
let accountSaved = null;   // the signed-in reader's saved stories, newest first, once loaded
const savedNow = () => identity.user ? accountSaved || [] : savedList();
async function loadAccountSaved() {
  accountSaved = identity.user ? (await api('saved')).stories : null;
}
// After signing in (and on each page load while signed in): stories this browser saved before move to the account once,
// and the browser's own list is cleared. If that fails, they stay here and move next time.
async function syncSaved() {
  accountSaved = null;
  if (!identity.user) return;
  const local = savedList();
  if (local.length) try { await api('saved',{merge:local.map(s => s.id)}); storeSaved([]); } catch { /* next time */ }
  try { await loadAccountSaved(); } catch { accountSaved = null; }
}
async function toggleAccountSaved(story) {
  const on = savedNow().some(s => s.id === story.id);
  try {
    const result = await api('saved',{id:story.id,saved:!on});
    if (on) accountSaved = (accountSaved || []).filter(s => s.id !== story.id);
    else accountSaved = [{id:story.id,title:String(story.title),category:String(story.category),date:String(story.date),
      summary:String(story.summary || '').slice(0,300),source_count:story.source_count ?? story.sources?.length ?? 0,
      minutes:story.minutes || readMinutes(story.title,story.summary,story.unclear),savedAt:nowSeconds()},...(accountSaved || [])].slice(0,SAVED_LIMIT);
    notify(on ? t('Removed from Saved.') : result.dropped ? tf('Saved. Only the newest {n} are kept, so the oldest one was dropped.',{n:SAVED_LIMIT})
      : t('Saved. Find it under Saved on the news desk, on any device where you\'re signed in.'));
  } catch (e) { notify(e.message); }
}
async function toggleSaved(story) {
  if (identity.user) return toggleAccountSaved(story);
  const list = savedList();
  const i = list.findIndex(s => s.id === story.id);
  if (i >= 0) {
    list.splice(i,1);
    if (storeSaved(list)) notify(t('Removed from Saved.'));
    return;
  }
  list.unshift({id:story.id,title:String(story.title),category:String(story.category),date:String(story.date),
    summary:String(story.summary || '').slice(0,300),minutes:story.minutes || readMinutes(story.title,story.summary,story.unclear),
    savedAt:Math.floor(Date.now() / 1000)});
  if (storeSaved(list)) notify(list.length > SAVED_LIMIT ? tf('Saved. Only the newest {n} are kept, so the oldest one was dropped.',{n:SAVED_LIMIT}) : t('Saved. Find it under Saved on the news desk.'));
}
function saveButton(story) {
  const b = el('button');
  b.type = 'button';
  const show = () => {
    const on = savedNow().some(s => s.id === story.id);
    b.textContent = on ? t('🔖 Saved') : t('🔖 Save');
    b.setAttribute('aria-pressed',String(on));
  };
  b.addEventListener('click',async () => { b.disabled = true; await toggleSaved(story); b.disabled = false; show(); b.focus(); });
  show();
  return b;
}
// ---- Daily brief: what's new in the last day, the newest few stories from each tag.
function briefPage(data) {
  const page = block(el('section',null,'article brief'),link(t('← News desk'),'#feed','crumb'),el('h1',t('Today\'s brief'),'storytitle'));
  const tags = data.tags.length;
  page.append(el('p',!data.total ? t('Nothing new was published in the last 24 hours.')
    : tags > 1 ? tf('What\'s new on LarkPoint in the last 24 hours: {n} stories in {tags} tags. These are the newest from each tag.',{n:data.total,tags})
    : tf(data.total === 1 ? 'What\'s new on LarkPoint in the last 24 hours: {n} story. These are the newest from each tag.' : 'What\'s new on LarkPoint in the last 24 hours: {n} stories. These are the newest from each tag.',{n:data.total}),'deck'));
  if (data.tags.some(t => t.level)) page.append(el('p',t('Tags you set to More in Preferences come first, and tags set to Less come last.'),'small-print muted'));
  if (!data.total) {
    page.append(newPanel(t('Nothing new yet'),t('New stories show up here once they\'re published. The news desk has everything from the last 30 days.')),
      block(el('div',null,'actions'),link(t('Open the news desk'),'#feed','btn')));
    return page;
  }
  // U.S. & World first, then California, each with its own heading when both have news.
  const desks = Object.keys(AREA_NAMES).filter(k => data.tags.some(t => (t.area || 'us') === k));
  const ordered = desks.flatMap(k => data.tags.filter(t => (t.area || 'us') === k));
  for (const tag of ordered) {
    if (desks.length > 1 && tag === ordered.find(t => (t.area || 'us') === (tag.area || 'us'))) page.append(el('h2',t(AREA_NAMES[tag.area || 'us']),'briefdesk'));
    const list = el('ul',null,'brieflist');
    for (const story of tag.stories) {
      list.append(block(el('li'),storyLang(block(el('h3'),link(story.title,storyHref(story.id)))),story.lead && storyLang(el('p',story.lead)),
        block(el('p',null,'small-print muted'),el('span',dateText(story.date)),story.follows && el('span',' · ' + t('Update')))));
    }
    const more = tag.total - tag.stories.length;
    page.append(block(el('section',null,'panel brieftag'),block(el('h2'),el('span',tag.name),el('span',' · ' + tf('{n} new',{n:tag.total}),'briefcount')),list,
      more > 0 && button(tf('See all {tag} stories →',{tag:tag.name}),async () => { await loadCategories(); category = tag.name; area = areaOfTag(tag.name); location.hash = 'feed'; },'textbtn morebtn')));
  }
  if (notifyInfo?.enabled && !notifyInfo.brief && pushSupported()) page.append(block(el('p',null,'small-print muted briefbell'),
    el('span',t('Want a nudge when it\'s ready? ')),button(t('Get the morning brief at 7 AM'),() => showNotifications({brief:true}).catch(e => notify(e.message)),'textbtn sm')));
  return page;
}
function savedPage() {
  const mine = Boolean(identity.user), list = savedNow();
  const page = block(el('section',null,'article'),link(t('← News desk'),'#feed','crumb'),el('h1',t('Saved stories'),'storytitle'),
    el('p',mine ? t('Stories you saved to read later. They\'re kept with your account, so they\'re here on every device where you\'re signed in.')
      : t('Stories you saved to read later. They\'re kept on this browser only. Sign in to keep them with an account and see them on your other devices too.'),'deck'));
  if (mine && !accountSaved) {
    page.append(newPanel(t('Saved stories unavailable'),t('LarkPoint couldn\'t load your saved stories just now. Try again in a moment.')));
    return page;
  }
  if (!list.length) {
    page.append(newPanel(t('Nothing saved yet'),t('Open a story and choose 🔖 Save to keep it here.')));
    return page;
  }
  page.append(block(el('div',null,'actions'),button(list.length > 1 ? tf('Remove all {n}',{n:list.length}) : t('Remove it'),async () => {
    if (!confirm(list.length === 1 ? (mine ? t('Remove the saved story from your account?') : t('Remove the saved story from this browser?'))
      : tf(mine ? 'Remove all {n} saved stories from your account?' : 'Remove all {n} saved stories from this browser?',{n:list.length}))) return;
    if (mine) {
      try { await api('saved',{clear:true}); accountSaved = []; notify(t('Saved stories cleared.')); } catch (e) { notify(e.message); }
    } else if (storeSaved([])) notify(t('Saved stories cleared.'));
    await render();
  },'danger')));
  const grid = el('div',null,'grid');
  for (const s of list) {
    const href = storyHref(s.id);
    grid.append(block(el('article',null,'card'),meta(s),storyLang(block(el('h3'),link(s.title,href))),s.summary && storyLang(el('p',s.summary)),
      el('p',tf('Saved {date}',{date:day(s.savedAt)}),'muted small-print'),
      block(el('div',null,'cardfoot'),link(t('Read summary →'),href,'read'),button(t('Remove'),async () => { await toggleSaved(s); await render(); },'textbtn sm'))));
  }
  page.append(grid);
  return page;
}
// ---- Listen: the browser reads the story aloud with its own voice. Nothing is sent anywhere.
const canListen = 'speechSynthesis' in window && typeof SpeechSynthesisUtterance === 'function';
function stopListening() { if (canListen) speechSynthesis.cancel(); }
function listenButton(story) {
  if (!canListen) return null;
  const b = el('button',t('🔊 Listen'));
  b.type = 'button';
  b.setAttribute('aria-pressed','false');
  const reset = () => { b.textContent = t('🔊 Listen'); b.setAttribute('aria-pressed','false'); };
  b.addEventListener('click',() => {
    if (b.getAttribute('aria-pressed') === 'true') { stopListening(); reset(); return; }
    stopListening();
    // Some browsers stop long speech after about 15 seconds, so it's read a few sentences at a time.
    const text = `${story.title}. What happened. ${story.summary} What remains unclear. ${story.unclear}`;
    const parts = [];
    for (const sentence of text.match(/[^.!?]+[.!?]*["'”’)\]]*\s*/g) || [text]) {
      if (parts.length && (parts[parts.length - 1] + sentence).length < 220) parts[parts.length - 1] += sentence;
      else parts.push(sentence);
    }
    parts.forEach((part,i) => {
      const say = new SpeechSynthesisUtterance(part.trim());
      say.lang = 'en-US';
      if (i === parts.length - 1) say.onend = reset;
      say.onerror = reset;
      speechSynthesis.speak(say);
    });
    b.textContent = t('⏹ Stop');
    b.setAttribute('aria-pressed','true');
  });
  return b;
}
// ---- Report a problem: anyone can report a public story. Only the admin sees reports (Review → Reports).
const REASONS = {wrong:'A fact is wrong',outdated:'It\'s out of date',link:'A source link is broken',onesided:'The wording takes a side',other:'Something else'};
function reportPanel(story, close, preset) {
  const panel = newPanel(t('Report a problem'),t('Tell LarkPoint what\'s wrong. Only the site\'s admin sees reports, checks them against the sources, and fixes the story if needed.'));
  const choices = block(el('fieldset',null,'choices'),el('legend',t('What\'s wrong?')));
  for (const [value,label] of Object.entries(REASONS)) choices.append(field(t(label),'radio',{name:'reason',value,required:true})[0]);
  const [detailsLabel,details] = field(t('Details (optional)'),'textarea',{maxLength:1000,rows:4});
  // "Something else" needs a few words, so the admin knows what to look for.
  choices.addEventListener('change',() => {
    const other = choices.querySelector('input:checked')?.value === 'other';
    details.required = other; details.minLength = other ? 10 : 0;
    detailsLabel.firstChild.textContent = other ? t('Details (what should the admin look for?)') : t('Details (optional)');
  });
  if (preset) {
    choices.querySelector(`input[value="${preset.reason}"]`).checked = true;
    choices.dispatchEvent(new Event('change'));
    details.value = preset.message;
  }
  const [trapLabel,trap] = field(t('Leave this empty'),'text',{tabIndex:-1,autocomplete:'off',name:'website'});
  const trapBox = block(el('div',null,'trap'),trapLabel);
  trapBox.setAttribute('aria-hidden','true');
  const fields = [choices,detailsLabel,trapBox];
  let named = null;
  if (identity.user) {
    const [label,box] = field(tf('Include my username ({name})',{name:identity.user.username}),'checkbox',{checked:true});
    named = box;
    fields.push(label);
  }
  fields.push(el('p',t('Please don\'t include private details. Reports are deleted after 90 days.'),'muted small-print'));
  const f = form(t('Send report'),fields,async () => {
    const reason = choices.querySelector('input:checked')?.value;
    if (!reason) throw new Error(t('Choose what\'s wrong with the story.'));
    await api('report',{story:story.id,reason,message:details.value,website:trap.value,...(named ? {includeName:named.checked} : {})});
    const thanks = el('h2',t('Thanks for the report'));
    thanks.tabIndex = -1;
    panel.replaceChildren(thanks,el('p',t('The admin will check the story against its sources.')));
    thanks.focus();
  });
  f.querySelector('button.primary').after(button(t('Cancel'),close,'textbtn sm'));
  panel.append(f);
  return panel;
}
function reportLines(items) {
  const list = el('ul',null,'reports');
  for (const r of items) list.append(block(el('li',null,r.resolved_at ? 'done' : ''),el('strong',REASONS[r.reason] || r.reason),
    el('span',` · ${when(r.created_at)} · ${r.auto ? 'from the automatic link check' : r.username ? 'from ' + r.username : 'no username given'}${r.resolved_at ? ' · handled' : ''}`,'meta'),
    r.message && el('p',r.message,'message')));
  return list;
}
// Admin only, on the story page: open reports for this story.
function storyReports(story) {
  const n = story.reports.length;
  const panel = newPanel(`Reader reports (${n} open)`,'Check these against the sources, fix the story in Moderate story below if needed, then mark them handled.');
  panel.classList.add('pending');
  panel.append(reportLines(story.reports),block(el('div',null,'actions'),
    button(n > 1 ? `Mark all ${n} handled` : 'Mark as handled',() => decide(story.reports.map(r => r.id),'resolve'),'primary')));
  return panel;
}
// ---- Reader notes: context readers suggest with a source. The admin approves each one; notes never show who wrote them.
let biasModule = null;
const bias = () => biasModule ??= import('/bias.js').catch(e => { biasModule = null; throw e; });
const NOTE_STATUS = {pending:'Waiting for review',shown:'Approved: it\'s on the story',rejected:'Not approved'};
function sourceLink(url, label) {
  const href = safeSource(url);
  if (!href) return null;
  const a = link(label || new URL(href).hostname.replace(/^www\./,''),href);
  a.target = '_blank'; a.rel = 'noopener noreferrer';
  return a;
}
function readerNotes(notes) {
  const panel = block(el('section',null,'panel readernotes'),el('h2',notes.length > 1 ? t('Reader notes') : t('Reader note')));
  for (const n of notes) panel.append(block(el('div',null,'readernote'),el('p',n.text),
    block(el('p',null,'small-print muted'),el('span',t('Source:') + ' '),sourceLink(n.source),el('span',' · ' + tf('Added {date}',{date:day(n.decided_at)})))));
  panel.append(el('p',t('Readers suggest these notes with a source. LarkPoint checks each one, including for neutral wording, before it appears.'),'small-print muted'));
  return panel;
}
// The wording check reads English words, so the flagged words and what to try instead stay English (lang="en").
function flagList(flags, kinds) {
  const list = el('ul',null,'flags');
  for (const f of flags) {
    const slots = {text:storyLang(el('span',f.text)),kind:t(kinds[f.kind] || f.kind),suggest:storyLang(el('span',f.suggest))};
    list.append(block(el('li'),...t('“{text}”: {kind}. Try: {suggest}.').split(/(\{\w+\})/).map(p => /^\{\w+\}$/.test(p) ? slots[p.slice(1,-1)] : p)));
  }
  return list;
}
function notePanel(story, close) {
  const panel = newPanel(t('Suggest a reader note'),t('Add context the story is missing, with a source that backs it up. Stick to facts in neutral words. The admin checks every note before it appears, and notes never show who wrote them.'));
  const [textLabel,text] = field(t('Your note (20 to 600 characters)'),'textarea',{maxLength:600,minLength:20,rows:4,required:true});
  const [sourceLabel,source] = field(t('Source: the full web address of a page that backs up your note'),'url',{maxLength:500,required:true,placeholder:'https://',autocomplete:'off'});
  const check = el('div',null,'notecheck');
  let anyway = false;
  const f = form(t('Send note'),[textLabel,sourceLabel,check,
    el('p',t('Please don\'t include private details. Notes that aren\'t approved are deleted 90 days after the admin decides.'),'muted small-print')],async () => {
    try {
      await api('note',{story:story.id,text:text.value,source:source.value,...(anyway ? {confirm:true} : {})});
    } catch (e) {
      if (e.status !== 409 || !e.data?.flags) throw e;
      // The wording check found something: show it, and let the writer fix the note or send it anyway.
      const {BIAS_KINDS} = await bias();
      check.replaceChildren(block(el('div',null,'flagbox'),
        el('p',t('Reader notes need neutral wording. Check these words, then fix the note or send it anyway.'),'warn'),flagList(e.data.flags,BIAS_KINDS)));
      anyway = true;
      submit.textContent = t('Send anyway');
      return;
    }
    notify(t('Thanks. The admin will check your note against its source. Its status is on this story.'));
    await render();
    main.querySelector('.mynotes')?.scrollIntoView({block:'nearest'});
  });
  const submit = f.querySelector('button.primary');
  // Changing the note runs the wording check again.
  text.addEventListener('input',() => { if (anyway) { anyway = false; submit.textContent = t('Send note'); check.replaceChildren(); } });
  submit.after(button(t('Cancel'),close,'textbtn sm'));
  panel.append(f);
  return panel;
}
function myNotes(notes) {
  const panel = newPanel(t('Your reader notes'),t('Only you can see this list.'));
  panel.classList.add('mynotes');
  const list = el('ul',null,'reports');
  for (const n of notes) list.append(block(el('li'),el('strong',t(NOTE_STATUS[n.status] || n.status)),el('span',' · ' + tf('sent {when}',{when:when(n.created_at)}),'meta'),el('p',n.text,'message')));
  panel.append(list);
  return panel;
}
// ---- Comments: signed-in readers, shown with their username. The server stars out swear words and holds slurs.
function commentsPanel(story) {
  if (!story.commentsOn) return null;
  const shown = story.comments.filter(c => !c.held).length;
  const panel = block(el('section',null,'panel comments'),el('h2',tf('Comments ({n})',{n:shown})));
  panel.id = 'comments';
  if (story.comments.length) {
    const list = el('ol',null,'commentlist');
    // Replies (one level deep) go under the comment they answer.
    const replies = new Map();
    for (const c of story.comments) if (c.parent) replies.set(c.parent,[...(replies.get(c.parent) || []),c]);
    for (const c of story.comments) if (!c.parent) list.append(commentItem(c,story,replies.get(c.id) || []));
    panel.append(list);
  } else {
    panel.append(el('p',t('No comments yet.'),'muted'));
  }
  if (!identity.user) panel.append(block(el('p',null,'muted'),el('span',t('Sign in to comment. ')),button(t('Sign in or create a free account'),() => showAccount('login'),'textbtn sm')));
  else if (story.commentBlocked) panel.append(el('p',t('This account can\'t post comments.'),'muted'));
  else panel.append(commentForm(story));
  return panel;
}
function commentItem(c, story, replies = []) {
  const actions = el('div',null,'commentactions');
  const item = el('li',null,'comment' + (c.held ? ' held' : '') + (c.parent ? ' reply' : ''));
  item.dataset.comment = c.id;
  if (story && !c.parent && !c.held && identity.user && !story.commentBlocked)
    actions.append(button(t('Reply'),() => replyForm(item,c,story),'textbtn sm'));
  if (c.mine) {
    actions.append(button(t('Delete'),async () => {
      if (!confirm(t('Delete your comment? This can\'t be undone.'))) return;
      await api('comment',{action:'delete',id:c.id});
      notify(t('Comment deleted.'));
      await render();
    },'textbtn sm'));
  } else {
    actions.append(button(t('Report'),async () => {
      await api('comment',{action:'report',id:c.id});
      notify(t('Thanks. The admin will take a look.'));
      actions.querySelector('.reportc')?.replaceWith(el('span',t('Reported'),'meta'));
    },'textbtn sm reportc'));
    if (identity.admin) actions.append(button('Remove',async () => {
      if (!confirm('Remove this comment from the story?')) return;
      await api('review',{action:'removecomment',ids:[c.id]});
      notify('Comment removed.');
      await render();
    },'textbtn sm danger'));
  }
  const list = replies.length ? el('ol',null,'replies') : null;
  for (const r of replies) list.append(commentItem(r,story));
  if (list) list.setAttribute('aria-label',tf('Replies to {name}',{name:c.username}));
  return block(item,
    block(el('div',null,'commenthead'),el('strong',c.username),c.bird && birdBadge(c.bird,{feathers:c.feathers || 0}),el('span',when(c.created_at),'meta'),
      c.held && el('span',t('Waiting for the admin. Only you can see it.'),'tag')),
    el('p',c.body,'commentbody'),actions,list);
}
// A reply form under a comment (one level deep: replies can't be answered). Same rules as comments.
function replyForm(item, c, story) {
  const open = item.querySelector(':scope > .replyform');
  if (open) { open.querySelector('textarea').focus(); return; }
  const [label,box] = field(tf('Reply to {name}',{name:c.username}),'textarea',{maxLength:1000,rows:2,required:true});
  const f = form(t('Post reply'),[label],async () => {
    const r = await api('comment',{action:'post',story:story.id,parent:c.id,body:box.value});
    notify(r.first ? t('Thanks. A first comment waits for the admin to check it. After that, your comments appear right away.')
      : r.held ? t('Thanks. Your reply is waiting for the admin to check it.') : t('Reply posted.'));
    await render();
    main.querySelector(`[data-comment="${c.id}"] .replies li:last-child`)?.scrollIntoView({block:'nearest'});
  });
  f.classList.add('replyform');
  f.append(button(t('Cancel'),() => { f.remove(); item.querySelector('.commentactions button')?.focus(); },'textbtn sm'));
  item.querySelector(':scope > .commentactions').after(f);
  box.focus();
}
function commentForm(story) {
  const [label,box] = field(t('Add a comment'),'textarea',{maxLength:1000,rows:3,required:true});
  return form(t('Post comment'),[label,el('p',t('Be civil and stay on topic. Swear words are starred out automatically. Links, email addresses, phone numbers and street addresses aren\'t allowed. Your username is shown with your comment, and your first comment appears once the admin has checked it.'),'muted small-print')],async () => {
    const r = await api('comment',{action:'post',story:story.id,body:box.value});
    notify(r.first ? t('Thanks. A first comment waits for the admin to check it. After that, your comments appear right away.')
      : r.held ? t('Thanks. Your comment is waiting for the admin to check it.') : t('Comment posted.'));
    await render();
    main.querySelector('.commentlist li:last-child')?.scrollIntoView({block:'nearest'});
  });
}
// ---- Preferences: settings, learned words and reactions, all changeable here. Only the reader sees this page.
function preferences(data) {
  const page = block(el('section',null,'article'),link(t('← News desk'),'#feed','crumb'),el('h1',t('Your preferences'),'storytitle'),
    el('p',t('Change how LarkPoint picks and orders stories for you. Only you can see this page.'),'deck'));
  page.append(settingsPanel(data.settings || {sort:'recommended',tags:{}}),learnedPanel(data.interests),reactionsPanel(data.stories));
  return page;
}
function settingsPanel(settings) {
  const panel = newPanel(t('Your settings'),t('Saved on your account, so they follow you to every device.'));
  const select = el('select');
  select.id = 'pref-sort';
  for (const [value,text] of Object.entries(SORTS)) {
    const option = el('option',t(text));
    option.value = value;
    select.append(option);
  }
  select.value = settings.sort;
  select.addEventListener('change',async () => {
    const value = select.value;
    try {
      await api('preferences',{sort:value});
      settings.sort = value;
      sortChoice = null;
      notify(tf('Saved. Your news desk now opens with: {sort}.',{sort:t(SORTS[value])}));
    } catch (e) { select.value = settings.sort; notify(e.message); }
  });
  const order = block(el('div',null,'form'),block(el('label',t('Your news desk opens with')),select));
  const tags = block(el('div',null,'tagprefs'),el('h3',t('Tags')),
    el('p',t('More moves a tag\'s stories up your feed and can bring notifications about them. Less moves them down. Normal leaves it to your reactions.'),'muted'));
  for (const name of categories) {
    // A heading before each desk's first tag.
    if (categories.find(c => areaOfTag(c) === areaOfTag(name)) === name) tags.append(el('h4',t(AREA_NAMES[areaOfTag(name)]),'deskhead'));
    const group = el('div',null,'segmented');
    group.setAttribute('role','group');
    group.setAttribute('aria-label',name);
    for (const [value,text] of [[-1,t('Less')],[0,t('Normal')],[1,t('More')]]) {
      const choice = button(text,async () => {
        if ((settings.tags[name] || 0) === value) return;
        await api('preferences',{tags:{[name]:value}});
        settings.tags[name] = value;
        for (const other of group.children) other.setAttribute('aria-pressed',String(other === choice));
        notify(value === 0 ? tf('{tag}: back to normal.',{tag:name}) : tf(value > 0 ? '{tag}: you\'ll see more of these stories.' : '{tag}: you\'ll see less of these stories.',{tag:name}));
      },'seg');
      choice.setAttribute('aria-pressed',String((settings.tags[name] || 0) === value));
      group.append(choice);
    }
    tags.append(block(el('div',null,'tagpref'),el('span',name,'tagname'),group));
  }
  panel.append(order,tags);
  return panel;
}
function learnedPanel(interests) {
  const panel = newPanel(t('What LarkPoint learned from your reactions'),t('Words from the stories you react to, used to rank your feed and pick notifications. Only the strongest 60 are kept, and they fade over time. Remove any word you don\'t want counted.'));
  const more = interests?.more || [], less = interests?.less || [];
  const row = (label,words) => {
    const line = block(el('div',null,'wordrow'),el('strong',label));
    for (const word of words) {
      const chip = button(`${word} ×`,async () => {
        await api('interests',{action:'forget',term:word});
        const next = [chip.nextElementSibling,chip.previousElementSibling].find(x => x?.tagName === 'BUTTON');
        chip.remove();
        if (!line.querySelector('button')) line.remove();
        (next || panel.querySelector('button'))?.focus();
        notify(tf('Removed “{word}”. New reactions can teach it again.',{word}));
      },'chip word');
      chip.setAttribute('aria-label',tf('Remove {word}',{word}));
      line.append(chip);
    }
    return line;
  };
  if (more.length) panel.append(row(t('More of:'),more));
  if (less.length) panel.append(row(t('Less of:'),less));
  if (!more.length && !less.length) panel.append(el('p',t('Nothing yet. React to stories with 👍 ❤️ 👎 🙈 and LarkPoint will learn what you like.'),'muted'));
  else panel.append(button(t('Clear everything LarkPoint learned'),async () => {
    if (!confirm(t('Clear the words LarkPoint learned? Your reactions and settings stay, and new reactions will teach it again.'))) return;
    await api('interests',{action:'clear'});
    await render();
    notify(t('Cleared.'));
  },'textbtn sm'));
  return panel;
}
// Most to least preferred, the same order the site's scores use: love, like, hide, hate.
const REACTION_ORDER = ['loved','liked','hidden','hated'];
function reactionsPanel(stories) {
  const panel = newPanel(t('Stories you reacted to'),t('Change or clear any reaction here, including on a story you hid.'));
  if (!stories.length) { panel.append(el('p',t('No reactions yet. Use 👍 Like, ❤️ Love, 👎 Hate or 🙈 Hide on any story.'),'muted')); return panel; }
  const select = el('select');
  select.id = 'pref-list-sort';
  for (const [value,text] of [['newest',t('Newest first')],['oldest',t('Oldest first')],['preferred',t('Most preferred first (❤️ 👍 🙈 👎)')],['least',t('Least preferred first (👎 🙈 👍 ❤️)')]]) {
    const option = el('option',text);
    option.value = value;
    select.append(option);
  }
  select.value = prefSort;
  const list = el('div',null,'preflist');
  const none = REACTION_ORDER.length;
  const rank = s => { const i = REACTION_ORDER.indexOf(s.reaction); return i < 0 ? none : i; };
  const newest = (a,b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) || b.id - a.id;
  const orders = {newest,oldest:(a,b) => newest(b,a),preferred:(a,b) => rank(a) - rank(b) || newest(a,b),
    least:(a,b) => (rank(a) === none) - (rank(b) === none) || rank(b) - rank(a) || newest(a,b)};
  const draw = () => list.replaceChildren(...[...stories].sort(orders[prefSort] || newest).map(prefRow));
  select.addEventListener('change',() => { prefSort = select.value; draw(); });
  panel.append(block(el('label',t('Sort'),'sortlabel'),select),list);
  draw();
  return panel;
}
function prefRow(story) {
  const row = el('div',null,'pref');
  const draw = () => {
    const status = story.reaction ? `${EMOJI[story.reaction]} ${t(PAST[story.reaction])}` : t('No reaction');
    const clear = story.reaction ? button(t('Clear reaction'),async () => {
      await react(story,null);
      draw();
      row.querySelector('.reactbar button')?.focus();
    },'textbtn sm') : null;
    row.replaceChildren(block(el('div',null,'prefinfo'),el('div',status,'tag'),link(story.title,storyHref(story.id)),el('span',dateText(story.date),'meta')),
      block(el('div',null,'prefacts'),reactionButtons(story,label => {
        draw();
        (row.querySelector(`.reactbar [aria-label="${label}"]`) || row.querySelector('button'))?.focus();
      }),clear));
  };
  draw();
  return row;
}
function when(seconds) {
  return new Date(seconds * 1000).toLocaleString(locale(),{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
}
// Admin only: who reacted to what, by username only. Readers without an account appear as LARKHIDED bot names.
function readersPage(data) {
  const page = block(el('section',null,'article'),link('← News desk','#feed','crumb'),el('h1','Readers','storytitle'),
    el('p','How many real people read LarkPoint, which stories are most active, and each account\'s reactions, settings, notifications, comments, notes, sign-ins and stories opened, shown by username only: no passwords, IP addresses or devices. Readers without an account are counted with no name; their reactions appear as LARKHIDED bot names, are temporary and never shape recommendations.','deck'));
  const g = data.guests || {}, a = data.accounts || {};
  page.append(reachPanel(data),trendPanel(data),activePanel(data));
  page.append(newPanel('Readers without an account',`${g.day || 0} reacted in the last 24 hours and ${g.month || 0} in the last 30 days.`));
  const accounts = newPanel('Reader accounts',`${plural(a.total || 0,'account','accounts')}: ${a.active || 0} signed in during the last 30 days, ${a.notified || 0} with notifications on`
    + `${a.brief ? ` (${a.brief} with the morning brief)` : ''}.${a.total > data.readers.length ? ` Showing the ${data.readers.length} who signed in most recently.` : ''}`);
  if (!data.readers.length) accounts.append(el('p','No reader accounts yet.','muted'));
  const counted = parts => parts.filter(([n]) => n).map(([n,text]) => `${n} ${text}`).join(' · ');
  for (const r of data.readers) {
    const c = r.comments || {}, n = r.notes || {}, more = r.more || [], less = r.less || [];
    const comments = counted([[c.shown,'shown'],[c.held,'held'],[c.removed,'removed']]);
    const notes = counted([[n.waiting,'waiting'],[n.shown,'approved'],[n.rejected,'not approved']]);
    const settings = [more.length && 'Set to More: ' + more.join(', '),less.length && 'Set to Less: ' + less.join(', ')].filter(Boolean).join(' · ');
    accounts.append(block(el('div',null,'reader'),el('strong',r.username),r.you ? el('span',' · your main account','muted') : null,
      el('p',`${EMOJI.liked} ${r.liked} · ${EMOJI.loved} ${r.loved} · ${EMOJI.hated} ${r.hated} · ${EMOJI.hidden} ${r.hidden}`),
      r.tags.length ? el('p','Top tags from reactions: ' + r.tags.join(', '),'muted') : null,
      settings ? el('p',settings,'muted') : null,
      r.sort && r.sort !== 'recommended' ? el('p','News desk opens with: ' + (SORTS[r.sort] || r.sort),'muted') : null,
      r.interests.length ? el('p','Learned interests: ' + r.interests.join(' · '),'muted') : null,
      el('p',`Notifications: ${r.notifications ? `on (${r.notifications} ${r.notifications === 1 ? 'browser' : 'browsers'})${r.brief ? ', with the morning brief' : ''}` : 'off'}`,'muted'),
      comments || r.commentBlocked ? el('p',`Comments: ${comments || 'none'}${r.commentBlocked ? ' · blocked from commenting (unblock in Review → Comments)' : ''}`,r.commentBlocked ? 'warn' : 'muted') : null,
      notes ? el('p','Reader notes: ' + notes,'muted') : null,
      el('p',`Stories opened: ${r.opened?.today || 0} today · ${r.opened?.week || 0} in the last 7 days`,'muted'),
      el('p',`Last sign-in: ${r.lastSignIn ? when(r.lastSignIn) : 'none in 30 days'} · Sign-ins in 30 days: ${r.signIns}`,'muted')));
  }
  const log = newPanel('Recent reactions','The newest 150 from the last 30 days.');
  if (!data.activity.length) log.append(el('p','No reactions yet.','muted'));
  else {
    const list = el('ul',null,'activity');
    for (const a of data.activity) {
      const what = a.reaction ? `${EMOJI[a.reaction]} ${PAST[a.reaction].toLowerCase()} ` : 'cleared a reaction on ';
      list.append(block(el('li'),el('span',when(a.at),'meta'),el('strong',a.who,a.guest ? 'bot' : null),document.createTextNode(what),link(a.title,storyHref(a.id))));
    }
    log.append(list);
  }
  page.append(accounts,log);
  return page;
}
// Real readers per day (views.js): people who opened at least 1, 2 or 3 different stories. Guests have no name or ID.
function reachPanel(data) {
  const panel = newPanel('Real readers','People who opened at least 1, 2 or 3 different stories each day (Pacific time), counted once a story has been on screen for 5 seconds and they clicked, touched, scrolled or typed. Bots, link previews, trackers, monitors and your own browsers aren\'t counted. Guests, and readers set to "Never track my account", are counted with no name; other signed-in readers show by username under Reader accounts. Someone reading on two devices counts twice.');
  const table = el('table',null,'stats');
  const head = el('tr');
  for (const h of ['Day','1+ stories','2+','3+','Signed in','Story views']) head.append(el('th',h));
  table.append(block(el('thead'),head));
  const body = el('tbody');
  for (const d of data.reach || []) body.append(block(el('tr'),el('th',dateText(d.day)),
    ...[d.opened1,d.opened2,d.opened3,d.accounts,d.views].map(n => el('td',String(n || 0)))));
  table.append(body);
  const wrap = block(el('div',null,'tablewrap'),table);
  wrap.tabIndex = 0;
  wrap.setAttribute('role','region');
  wrap.setAttribute('aria-label','Real readers, last 7 days');
  panel.append(wrap);
  return panel;
}
// The most active public stories over the last 7 days, with their views and score.
function activePanel(data) {
  const s = data.score || {};
  const panel = newPanel('Most active stories',`The last 7 days. Score: ${plural(s.view ?? 1,'point','points')} for each view, ${s.reaction ?? 3} for each reaction and ${s.comment ?? 5} for each comment. A view is one real reader opening the story (once a day each).`);
  if (!data.active?.length) panel.append(el('p','No views, reactions or comments in the last 7 days yet.','muted'));
  else {
    const list = el('ol',null,'activity mostactive');
    for (const st of data.active) list.append(block(el('li'),link(st.title,storyHref(st.id)),
      el('p',`Score ${st.score} · ${plural(st.views,'view','views')} (${st.today} today) · ${plural(st.reactions,'reaction','reactions')} · ${plural(st.comments,'comment','comments')} · ${st.category}`,'muted small-print')));
    panel.append(list);
  }
  return panel;
}
// Admin: the last 30 days as two small bar charts, readers and story views. They're different measures, so each has its
// own chart and axis. Pointing at a bar, tapping it, or the arrow keys on a focused chart show that day; the numbers are
// also in a table.
function trendPanel(data) {
  const days = data.trend || [];
  const panel = newPanel('Last 30 days','Real readers (people who opened at least one story) and story views each day, Pacific time: all the days LarkPoint keeps. Point at a bar or tap it to see the day, or focus a chart and use the arrow keys.');
  if (!days.length) return panel;
  const peak = (key,unit) => {
    const top = days.reduce((a,b) => b[key] > a[key] ? b : a,days[0]), last = days[days.length - 1];
    return `${unit}, last 30 days. Highest: ${top[key]} on ${chartDay(top.day)}. Latest: ${last[key]} on ${chartDay(last.day)}.`;
  };
  panel.append(block(el('div',null,'charts'),
    barChart('Readers a day',['reader','readers'],days.map(d => ({day:d.day,value:d.readers})),peak('readers','Readers a day')),
    barChart('Story views a day',['story view','story views'],days.map(d => ({day:d.day,value:d.views})),peak('views','Story views a day'))));
  const table = el('table',null,'stats');
  table.append(block(el('thead'),block(el('tr'),el('th','Day'),el('th','Readers'),el('th','Story views'))));
  const body = el('tbody');
  for (const d of days.slice().reverse()) body.append(block(el('tr'),el('th',dateText(d.day)),el('td',String(d.readers)),el('td',String(d.views))));
  table.append(body);
  const wrap = block(el('div',null,'tablewrap'),table);
  wrap.tabIndex = 0;
  wrap.setAttribute('role','region');
  wrap.setAttribute('aria-label','Real readers and story views, last 30 days');
  panel.append(block(el('details',null,'chartdata'),el('summary','Show the numbers'),wrap),weeklyNote(data.weekly));
  return panel;
}
// The Monday email (weekly.js): when it last went out, or why it didn't.
function weeklyNote(w = {}) {
  const lead = 'A summary of this page goes to the admin address by email every Monday from 8 AM Pacific.';
  const text = w.sent ? `${lead} The last one went out ${when(w.sent)}.`
    : w.problem ? `${lead} The one due ${dateText(w.week)} wasn't sent: ${w.problem}.${w.tries < 3 ? ' It tries again in about 20 minutes.' : ''}`
    : `${lead} The first one goes out next Monday.`;
  return el('p',text,'muted small-print');
}
const chartDay = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS,tag);
  for (const [key,value] of Object.entries(attrs || {})) node.setAttribute(key,String(value));
  return node;
}
// A round top for the axis whose middle is round too: 2, 4, 6, 8 or 10 times a power of ten.
function niceMax(value) {
  if (value <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(value));
  return [2,4,6,8,10].map(m => m * p).find(m => m >= value);
}
const tickText = v => v >= 10000 ? `${Math.round(v / 1000)}K` : v.toLocaleString('en-US');
// One measure per day, oldest first, as columns: 2px gaps, round tops, square at the baseline, the highest one labeled.
// Drawn at the chart's real width (and again when it changes), so text never stretches.
// opts.line {value,label}: a dashed limit line; opts.low(point): bars drawn in the warning color; opts.note(point): extra
// words after the readout.
function barChart(title, unit, points, label, opts = {}) {
  const readout = el('p',null,'readout');
  readout.setAttribute('aria-live','polite');
  const svg = svgEl('svg',{class:'bars',role:'img','aria-label':label});
  svg.tabIndex = 0;
  const plot = block(el('div',null,'plot'),svg);
  let active = points.length - 1, width = 0, bars = [];
  const show = i => {
    active = Math.max(0,Math.min(points.length - 1,i));
    const p = points[active];
    readout.replaceChildren(el('strong',p.value.toLocaleString('en-US')),` ${p.value === 1 ? unit[0] : unit[1]} · ${chartDay(p.day)}${opts.note?.(p) ? ' · ' + opts.note(p) : ''}`);
    bars.forEach((bar,j) => bar.classList.toggle('on',j === active));
  };
  const draw = () => {
    const w = Math.round(plot.clientWidth);
    if (!w || w === width) return;
    width = w;
    const H = 150, top = 18, base = H - 22, left = 36, right = 4, n = points.length;
    const max = niceMax(Math.max(...points.map(p => p.value),opts.line?.value || 0)), slot = (w - left - right) / n, barW = Math.min(24,Math.max(2,slot - 2));
    const y = v => base - v / max * (base - top);
    const nodes = [];
    for (const v of [0,max / 2,max]) {
      nodes.push(svgEl('line',{class:'grid',x1:left,x2:w - right,y1:Math.round(y(v)) + .5,y2:Math.round(y(v)) + .5}));
      nodes.push(Object.assign(svgEl('text',{class:'tick',x:left - 6,y:y(v),'text-anchor':'end','dominant-baseline':'middle'}),{textContent:tickText(v)}));
    }
    if (opts.line) {
      const ly = Math.round(y(opts.line.value)) + .5;
      nodes.push(svgEl('line',{class:'limit',x1:left,x2:w - right,y1:ly,y2:ly}));
      nodes.push(Object.assign(svgEl('text',{class:'limitlabel',x:w - right,y:ly - 4,'text-anchor':'end'}),{textContent:opts.line.label}));
    }
    const center = i => left + i * slot + slot / 2;
    for (const i of [0,Math.floor(n / 2),n - 1]) nodes.push(Object.assign(svgEl('text',{class:'tick',x:center(i),y:H - 4,
      'text-anchor':i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}),{textContent:dateText(points[i].day).replace(/, \d{4}$/,'')}));
    bars = points.map((p,i) => {
      const h = base - y(p.value), x = center(i) - barW / 2, r = Math.min(4,barW / 2,h);
      return svgEl('path',{class:opts.low?.(p) ? 'bar low' : 'bar',d:h > 0 ? `M${x},${base}V${base - h + r}Q${x},${base - h} ${x + r},${base - h}H${x + barW - r}Q${x + barW},${base - h} ${x + barW},${base - h + r}V${base}Z` : ''});
    });
    nodes.push(...bars);
    const highest = points.reduce((a,p,i) => p.value > points[a].value ? i : a,0);
    if (points[highest].value > 0) nodes.push(Object.assign(svgEl('text',{class:'peak',x:Math.min(w - right,Math.max(left,center(highest))),y:y(points[highest].value) - 5,
      'text-anchor':center(highest) < left + 12 ? 'start' : center(highest) > w - right - 12 ? 'end' : 'middle'}),{textContent:points[highest].value.toLocaleString('en-US')}));
    // Hit areas: the whole column, wider than the bar.
    points.forEach((p,i) => {
      const hit = svgEl('rect',{class:'hit',x:left + i * slot,y:top,width:slot,height:base - top + 2});
      hit.addEventListener('pointerenter',() => show(i));
      hit.addEventListener('click',() => show(i));
      nodes.push(hit);
    });
    svg.setAttribute('viewBox',`0 0 ${w} ${H}`);
    svg.replaceChildren(...nodes);
    show(active);
  };
  svg.addEventListener('keydown',event => {
    const to = {ArrowLeft:active - 1,ArrowRight:active + 1,Home:0,End:points.length - 1}[event.key];
    if (to === undefined) return;
    event.preventDefault();
    show(to);
  });
  new ResizeObserver(draw).observe(plot);
  show(active);
  return block(el('div',null,'chart'),block(el('div',null,'charthead'),el('h3',title),readout),plot);
}
// pages.js items: a sentence, a sentence that starts with a link to one of the site's pages, or {parts} with links to
// other websites.
// tr translates each text: About passes t(). Privacy and Terms are legal text and stay English until a person translates them.
function bullets(items, tr = text => text) {
  const list = el('ul');
  list.append(...items.map(item => typeof item === 'string' ? el('li',tr(item))
    : item.parts ? block(el('li'),...item.parts.map(part => typeof part === 'string' ? tr(part) : outLink(tr(part.label),part.href)))
    : block(el('li'),link(tr(item.label),item.link),tr(': ') + tr(item.text))));
  return list;
}
// About LarkPoint and its editorial standards. The text is in pages.js, which the server also uses for the /about page.
function aboutPage() {
  const sections = ABOUT_SECTIONS.map(section => block(newPanel(t(section.title)),bullets(section.items,t)));
  sections.splice(ABOUT_SECTIONS.findIndex(section => section.title === TEAM_AFTER) + 1,0,teamPanel());
  return block(el('section',null,'article'),link(t('← News desk'),'#feed','crumb'),el('h1',t('About LarkPoint'),'storytitle'),
    el('p',t(ABOUT_DECK),'deck'),...sections);
}
// About's "Meet the team": the line, the picture (a smaller file on phones) and the same list written out as text.
function teamPanel() {
  const picture = Object.assign(el('img'),{src:TEAM_IMAGE.src,srcset:`${TEAM_IMAGE.small} 800w, ${TEAM_IMAGE.src} 1600w`,sizes:'(max-width: 820px) 100vw, 780px',
    width:TEAM_IMAGE.width,height:TEAM_IMAGE.height,alt:t(TEAM_IMAGE.alt),loading:'lazy',decoding:'async'});
  const list = el('ul',null,'team');
  list.append(...ABOUT_TEAM.map(member => block(el('li',null,member.human ? 'human' : null),el('strong',member.name),': ' + t(member.job))));
  return block(newPanel(t(TEAM_TITLE),t(TEAM_LINE)),block(el('figure',null,'teamfig'),picture),list);
}
// Terms of use. The text is in pages.js, which the server also uses for the /terms page.
function termsPage() {
  return block(el('section',null,'article'),link('← News desk','#feed','crumb'),el('h1','Terms of use','storytitle'),
    el('p',TERMS_DECK,'deck'),...TERMS_SECTIONS.map(section => block(newPanel(section.title),bullets(section.items))));
}
// Every correction to a story that's still public, newest first. The policy text is About's, from pages.js.
function correctionsPage(data) {
  const page = block(el('section',null,'article'),link('← News desk','#feed','crumb'),el('h1','Corrections','storytitle'),
    el('p',CORRECTIONS_DECK,'deck'),block(newPanel('How corrections work'),bullets([...correctionsPolicy(),CORRECTIONS_NOTE])));
  const list = newPanel('All corrections',data.stories.length ? null : 'No story on the site has a correction right now.');
  for (const s of data.stories) {
    list.append(block(el('div',null,'correctionitem'),
      block(el('div',null,'rowhead'),el('span',s.category,'tag'),s.corrected_at > 0 && el('span','Updated ' + day(s.corrected_at),'meta')),
      block(el('h3'),link(s.title,storyHref(s.id))),el('p',s.correction)));
  }
  page.append(list);
  return page;
}
// Year in Feathers (/year/2026): LarkPoint's year in numbers (yearinfeathers.js). Its words are in pages.js (YEAR_TEXT),
// shared with the page the server sends. Totals and public stories only, and the most read in order, never with views.
function yearPage(data) {
  const num = n => Number(n || 0).toLocaleString(locale());
  const title = tf(YEAR_TEXT.title,{year:data.year}), address = location.origin + YEAR_PATH;
  const tiles = pairs => block(el('dl',null,'statrow yearnums'),...pairs.map(([label,value]) => block(el('div'),el('dt',label),el('dd',value))));
  const page = block(el('section',null,'article yearpage'),link(t('← News desk'),'#feed','crumb'),el('h1',title,'storytitle'),
    el('p',tf(YEAR_TEXT.deck,{date:dateText(data.hatched)}),'deck'),
    el('p',!data.shown ? tf(YEAR_TEXT.preview,{when:moment(YEAR_REVEAL)}) : data.final ? tf(YEAR_TEXT.final,{year:data.year}) : t(YEAR_TEXT.counting),'small-print muted'),
    block(el('div',null,'actions'),button(t('Share'),() => shareLink(title,address,t(YEAR_TEXT.copied)),'sharebtn'),xShareLink({title:title + ' 🪶'},address)),
    block(newPanel(t(YEAR_TEXT.numbers)),tiles([[t(YEAR_TEXT.stories),num(data.stories)],[t(YEAR_TEXT.sources),num(data.sources)],
      [t(YEAR_TEXT.outlets),num(data.outlets)],[t(YEAR_TEXT.corrections),num(data.corrections)],[t(YEAR_TEXT.languages),num(data.languages)]])));
  if (data.busiest) page.append(block(newPanel(t(YEAR_TEXT.busiest)),el('p',dateText(data.busiest.day) + ' · ' + tf(YEAR_TEXT.busiestCount,{n:num(data.busiest.stories)}))));
  // Tag names stay in English, like everywhere else on the site.
  if (data.top) page.append(block(newPanel(t(YEAR_TEXT.topTag)),block(el('p'),storyLang(data.top.path ? link(data.top.name,data.top.path) : el('span',data.top.name)),
    el('span',' · ' + tf(YEAR_TEXT.topTagCount,{n:num(data.top.stories)})))));
  page.append(block(newPanel(t(YEAR_TEXT.desks)),tiles(Object.keys(AREA_NAMES).map(k => [t(AREA_NAMES[k]),num(data.desks?.[k])]))));
  if (data.counted) {
    const read = newPanel(t(YEAR_TEXT.read),data.read.length ? null : t(YEAR_TEXT.readNone));
    if (data.read.length) read.append(block(el('ol',null,'yearread'),...data.read.map(s => block(el('li'),storyLang(link(s.title,storyHref(s.id))),
      storyLang(el('span',' · ' + s.category,'meta'))))),el('p',tf(YEAR_TEXT.readNote,{date:dateText(data.readFrom)}) + ' ' + t(YEAR_TEXT.readLeft),'small-print muted'));
    page.append(read);
  }
  page.append(block(newPanel(t(YEAR_TEXT.about)),bullets(YEAR_TEXT.aboutItems.map(item => tf(item,{year:data.year})))),
    newPanel(t(YEAR_TEXT.thanks),tf(YEAR_TEXT.thanksLine,{next:data.next})));
  return page;
}
// ---- Power & money connections (/connections): open to everyone since Dec 21, 2026, drawn from
// /api/connections (connections.js) with the helpers in connectionsview.js, which load only when this page opens. The
// page's own words are in the reader's language; the chains are in English, like the stories, and marked so. The
// templates, Still to check and the data's problems come only to an unlocked admin (the server leaves them out).
// A link's date as written: 2017-06-05 is a day, 2025-02 a month, 2025 a year, in the reader's language.
const connDate = d => {
  const [y,m,day] = String(d).split('-').map(Number);
  if (!m) return String(y);
  const opts = day ? {month:'short',day:'numeric',year:'numeric',timeZone:'UTC'} : {month:'short',year:'numeric',timeZone:'UTC'};
  return new Intl.DateTimeFormat(locale(),opts).format(Date.UTC(y,m - 1,day || 1));
};
function connectionsPage(data, view) {
  const {TABS, filterEdges, filterStories, entityLinks, sharedBranches, moneyEdges, evidenceGroups} = view;
  const state = {tab: TABS[0].id, kinds: [], money: ''};
  const label = (list, id) => list.find(x => x.id === id)?.label ?? id;
  const entity = id => data.entities.find(e => e.id === id);
  const en = node => storyLang(node,'en');
  const drawer = el('dialog',null,'menu conn-drawer');
  drawer.setAttribute('aria-labelledby','conn-drawer-title');
  // A picture kept on LarkPoint (connections.js images), with its size so nothing jumps while it loads.
  const images = data.images || {};
  const picture = (id, cls) => {
    const img = images[id];
    return img ? Object.assign(el('img',null,cls),{src:img.src,alt:img.alt,width:img.width,height:img.height,loading:'lazy',decoding:'async'}) : null;
  };
  // Its credit and license, linked to where it came from.
  const credit = id => {
    const img = images[id];
    return img ? block(el('figcaption',null,'conn-credit'),el('span',t('Photo:') + ' '),outLink(img.credit,img.source),el('span',' · '),
      img.licenseUrl ? outLink(img.license,img.licenseUrl) : el('span',img.license)) : null;
  };
  const figure = (id, cls) => images[id] ? block(el('figure',null,cls),en(picture(id,'conn-photo')),credit(id)) : null;
  // A name: opens the drawer with everything it connects to. A small round photo when there is one (the name says who).
  const pill = id => {
    const e = entity(id);
    const b = en(button(e ? e.name : id,() => openDrawer(id),'conn-pill conn-' + (e?.kind || 'unknown')));
    const face = e?.image && picture(e.image,'conn-face');
    if (face) { face.alt = ''; b.prepend?.(face); }
    b.setAttribute('aria-haspopup','dialog');
    return b;
  };
  const sourceList = sources => block(el('ul',null,'conn-sources'),...sources.map(s => block(el('li'),en(outLink(`${s.publisher}: ${s.title}`,s.url)))));
  // LarkPoint's own stories a link came from, while they're still on the site (the server says which: data.live).
  const live = new Map((data.live || []).map(s => [s.id,s.title]));
  const ours = ids => {
    const shown = [...new Set(ids || [])].filter(id => live.has(id));
    return shown.length ? block(el('p',null,'conn-ours'),el('span',t('From LarkPoint:') + ' '),
      ...shown.flatMap((id, i) => [i ? el('span',' · ') : null,en(link(live.get(id),'/story/' + id))].filter(Boolean))) : null;
  };
  const line = (cls, name, text) => block(el('p',null,cls),el('span',name + ' '),en(el('span',text)));
  // One link: [who] —what→ [who], its labels, and one tap away, what happened, where, the money, who's affected, the
  // evidence and the sources, so a long chain stays short on a phone.
  const edgeRow = (e, dim = false) => block(el('li',null,dim ? 'conn-link conn-dim' : 'conn-link'),
    block(el('div',null,'conn-row'),pill(e.from),en(el('span','—' + e.label + '→','conn-arrow')),pill(e.to)),
    block(el('div',null,'conn-chips'),en(Object.assign(el('span',e.type,'chip'),{title:data.scales.typeNotes?.[e.type] || ''})),
      e.money && el('span',label(data.scales.money,e.money),'chip'),
      el('span',t(label(data.scales.evidence,e.evidence)),'chip conn-ev-' + e.evidence),el('span',connDate(e.date),'chip')),
    block(el('details',null,'conn-more'),el('summary',t('Details')),
      en(el('p',e.summary)),
      e.place && line('conn-where',t('Where:'),e.place),
      e.amount && line('muted',t('Amount:'),e.amount),
      e.impact && line('muted',t('Who\'s affected:'),e.impact.who.join(', ') + '. ' + e.impact.how),
      line('muted',t('Evidence:'),e.basis + (e.confirmedBy ? ' ' + e.confirmedBy : '')),
      ours(e.larkpoint),
      sourceList(e.sources)));
  const edgeList = (edges, shown) => block(el('ol',null,'conn-chain'),...edges.map(e => edgeRow(e,Boolean(shown) && !shown.has(e.id))));
  const nothing = () => el('p',t('Nothing matches these filters.'),'muted conn-none');
  // A chain: its place, its links in order (dimmed when the filters leave them out), and what's still unclear.
  // Each chain can be gone to (/connections?chain=<id>, which the map's Power & money cards link to): its card's id.
  const card = (story, shown) => block(Object.assign(el('section',null,story.template ? 'panel conn-card conn-template' : 'panel conn-card'),
    {id:'chain-' + story.id}),
    story.template && el('p',t('Template: made-up names and sources'),'tag'),
    figure(story.image,'conn-place'),
    en(el('h2',story.title)),
    en(el('p',story.summary)),
    edgeList(story.edges.map(id => data.edges.find(e => e.id === id)).filter(Boolean),shown),
    story.unclear?.length && block(el('div',null,'conn-unclear'),el('h3',t('What remains unclear')),
      block(el('ul'),...story.unclear.map(u => block(el('li'),en(el('span',u.text + ' ')),...u.sources.map(s => en(outLink(s.publisher,s.url))))))),
    el('p',story.template ? t('A template, not real.') : tf('Checked {date}.',{date:connDate(story.updated)}),'small-print muted'));
  const tabButtons = TABS.map(tab => {
    const b = button(t(tab.label),() => { state.tab = tab.id; draw(); },'conn-tab');
    b.title = t(tab.note);
    return b;
  });
  const kindButtons = data.scales.kinds.map(k => [k.id,button(t(k.label),() => {
    state.kinds = state.kinds.includes(k.id) ? state.kinds.filter(x => x !== k.id) : [...state.kinds, k.id];
    draw();
  },'conn-kind')]);
  const money = el('select');
  money.append(Object.assign(el('option',t('Any amount')),{value:''}),...data.scales.money.map(m => Object.assign(el('option',m.label),{value:m.id})));
  money.addEventListener('change',() => { state.money = money.value; draw(); });
  const filters = block(el('div',null,'conn-filters'),
    block(el('div',null,'conn-kinds'),el('span',t('Who\'s involved:'),'muted'),...kindButtons.map(([,b]) => b)),
    block(el('label',null,'conn-money'),el('span',t('Money range')),money));
  const body = el('div',null,'conn-body');
  const problems = data.problems?.length
    && el('p',tf(data.problems.length === 1 ? 'The data has {n} problem: {list}' : 'The data has {n} problems: {list}',{n:data.problems.length,list:data.problems.join(' · ')}),'warn');
  function draw() {
    TABS.forEach((tab, i) => tabButtons[i].setAttribute('aria-pressed',String(tab.id === state.tab)));
    for (const [id,b] of kindButtons) b.setAttribute('aria-pressed',String(state.kinds.includes(id)));
    filters.hidden = state.tab === 'branches' || state.tab === 'map';
    const note = el('p',t(TABS.find(x => x.id === state.tab).note),'muted');
    const filtered = state.kinds.length || state.money ? new Set(filterEdges(data,state).map(e => e.id)) : null;
    if (state.tab === 'early') {
      const stories = filterStories(data,state);
      body.replaceChildren(note,...(stories.length ? stories.map(s => card(s,filtered)) : [nothing()]));
    } else if (state.tab === 'branches') {
      body.replaceChildren(note,block(el('ul',null,'conn-branches'),...sharedBranches(data).map(r => block(el('li'),pill(r.entity.id),
        el('span',' ' + tf(r.stories === 1 ? '{n} chain' : '{n} chains',{n:r.stories}) + ' · ' + tf(r.links === 1 ? '{n} link' : '{n} links',{n:r.links}),'muted'),
        en(el('p',r.entity.publicRole || r.entity.note,'muted'))))));
    } else if (state.tab === 'flight') {
      const edges = moneyEdges(data,state);
      body.replaceChildren(note,edges.length ? edgeList(edges) : nothing());
    } else if (state.tab === 'eagle') {
      body.replaceChildren(note,...evidenceGroups(data,state).flatMap(g => [el('h2',t(g.label) + ' (' + g.edges.length + ')'),
        g.edges.length ? edgeList(g.edges) : el('p',t('None.'),'muted')]),
        ...(data.leads?.length ? [el('h2',tf('Still to check ({n})',{n:data.leads.length})),
          block(el('ul',null,'conn-leads'),...data.leads.map(l => en(el('li',l.text))))] : []),
        // The key: each link type's plain meaning, so the space-bird names never hide what a link is.
        el('h2',t('Link types')),
        block(el('ul',null,'conn-leads'),...data.scales.types.map(type => en(el('li',type + ': ' + (data.scales.typeNotes?.[type] || ''))))));
    } else {
      const real = data.entities.filter(e => !e.example);
      body.replaceChildren(note,block(el('section',null,'panel'),el('h2',t('The map is open')),
        el('p',t('It shows where LarkPoint\'s stories happened. Turn on Power & money there to see where these links happened, when their place is known.')),
        block(el('p'),link(t('Open the map'),'/map?layers=power','btn')),
        block(el('ul'),...data.scales.kinds.map(k => el('li',t(k.label) + ': ' + real.filter(e => e.kind === k.id).length)))));
    }
  }
  // The drawer: one name, its photo and role, every link it's on, the chains those are in, and who's at the other ends.
  function openDrawer(id) {
    const info = entityLinks(data,id);
    if (!info) return;
    const title = en(el('h2',info.entity.name));
    title.id = 'conn-drawer-title';
    drawer.replaceChildren(block(el('div',null,'menubody'),block(el('div',null,'dialog-top'),title,button(t('Close'),() => drawer.close(),'textbtn')),
      figure(info.entity.image,'conn-portrait'),
      en(el('p',[info.entity.publicRole,info.entity.note].filter(Boolean).join('. '),'muted')),
      el('h3',tf('Links ({n})',{n:info.edges.length})),edgeList(info.edges),
      el('h3',t('Chains')),block(el('ul'),...info.stories.map(s => en(el('li',s.title)))),
      el('h3',t('Connected to')),block(el('div',null,'conn-neighbors'),...info.neighbors.map(n => pill(n.id)))));
    if (!drawer.open) drawer.showModal();
  }
  const page = block(el('section',null,'article conn-page'),link(t('← News desk'),'#feed','crumb'),el('h1',t('Power & money connections'),'storytitle'),
    el('p',t('How power and money stories connect: officials, judges, donors and companies, with every link sourced and labeled by how sure it is.'),'deck'),
    data.admin && el('p',t('You also see the templates and Still to check; readers don\'t.'),'warn'),
    problems,block(el('div',null,'conn-tabs'),...tabButtons),filters,body,
    block(el('p',null,'small-print muted'),el('span',t('See something wrong?') + ' '),link(t('Send feedback'),'#feedback')),drawer);
  draw();
  return page;
}
// ---- End of power & money connections
// ---- Map (Bird's-eye view)
// The Map tab (/map): stories placed from their key facts on a map LarkPoint draws itself (mapdraw.js, with its math in
// mapview.js, both loaded only on this page), "What happened here?" for the part in view, a card for what's tapped, and
// earthquake and weather-alert layers. The data comes from /api/map and /api/maplayer (maps.js). Story text and place
// names stay English (storyLang); everything else goes through t() and tf().
const MAP_DRAWN = ['site', 'city', 'county', 'state', 'country'];
const MAP_LEVEL_ZOOM = {site: 13, city: 11, county: 8, state: 6, country: 4};
// How close to go for a place: a city outside California has no outline of its own to show (only its county in the
// U.S., only its country elsewhere), so it's shown from further out. inside is "US-CA", "US-NY", "JPN"...
const mapZoomFor = (level, inside = '') => level !== 'city' && level !== 'site' ? MAP_LEVEL_ZOOM[level] || 8
  : inside === 'US-CA' ? MAP_LEVEL_ZOOM[level] : inside.startsWith('US-') ? 9 : 6;
// How exactly a place is drawn, in the reader's language (mapview.js has the same words in LEVEL_LABELS).
function mapLevel(level) {
  return {site: t('Exact place'), city: t('City'), county: t('County'), state: t('State only'), country: t('Country only'),
    nation: t('Nationwide'), space: t('Off Earth')}[level] || '';
}
const mapDate = dayText => new Date(dayText + 'T12:00:00Z').toLocaleDateString(locale(),{month:'short',day:'numeric',timeZone:'UTC'});
const pacificDay = ms => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date(ms));
// An entry's places: "Ohio · State only; Doral, Florida · City" (the names in English).
function mapPlaces(data, entry) {
  const line = el('span',null,'mapwhere');
  entry.places.forEach((i,n) => {
    const p = data.places[i];
    if (p) line.append(...(n ? ['; '] : []),storyLang(el('span',p.name)),' · ' + mapLevel(p.level));
  });
  return line;
}
// "What happened here?": the entries with a place in view (each once), then the wider area under the middle of the map,
// then the Nationwide and Off Earth lists, and how many stories had no place. show(entry) zooms to one.
function mapList(data, inView, wider, show) {
  const place = i => data.places[i];
  const drawn = e => e.places.some(i => MAP_DRAWN.includes(place(i)?.level));
  const here = data.entries.filter(e => e.places.some(i => inView.has(i)));
  const near = data.entries.filter(e => !here.includes(e) && e.places.some(i => MAP_DRAWN.includes(place(i)?.level) && wider.includes(place(i).geo)));
  const listed = level => data.entries.filter(e => !here.includes(e) && !near.includes(e) && e.places.some(i => place(i)?.level === level));
  const item = e => block(el('li',null,'mapentry'),block(el('p',null,'mapentry-title'),storyLang(link(e.title,storyHref(e.id)))),
    block(el('p',null,'meta'),el('span',mapDate(e.date) + ' · '),storyLang(el('span',e.tag)),el('span',' · '),mapPlaces(data,e)),
    drawn(e) && button(t('Show on map'),() => show(e),'textbtn sm'));
  const list = entries => block(el('ul',null,'mapentries'),...entries.map(item));
  const section = block(el('section',null,'panel maplist'),el('h2',t('What happened here?')));
  if (here.length) section.append(list(here));
  if (near.length) section.append(el('h3',t('Wider area')),list(near));
  if (!here.length && !near.length) section.append(el('p',t('No stories with a place here for these dates. Try Past week, or zoom out.'),'muted'));
  const nation = listed('nation'), space = listed('space');
  if (nation.length) section.append(block(el('details',null,'maplisted'),el('summary',tf('Nationwide ({n})',{n:nation.length})),list(nation)));
  if (space.length) section.append(block(el('details',null,'maplisted'),el('summary',tf('Off Earth ({n})',{n:space.length})),list(space)));
  const none = data.counts?.noPlace || 0;
  if (none) section.append(el('p',tf(none === 1 ? '{n} story had no place' : '{n} stories had no place',{n:none}),'meta'));
  return section;
}
// The Location Breakdown (the space-web map): one story's tag in its topic's color, date, sources and "New" in its
// first day, the headline, its key facts' what, then where, who, why and how (only the rows it has), what remains
// unclear, its updates, coverage, the way to it, the private reactions and other stories at the same places. story is
// the story API's answer (null while it loads); topic its tag's topic (mapview.js); reactions(story) the reaction
// buttons; open(entry) shows another story's; now (ms) decides "New".
const MAP_WHO_MAX = 8;
const firstSentence = text => (String(text || '').match(/^.*?[.!?](?=\s|$)/) || [String(text || '')])[0].trim();
function mapBreakdown(entry, story, data, {share, topic = 'other', reactions = () => null, open = () => {}, pickName = null, now = Date.now()} = {}) {
  const facts = story?.facts || null, tr = story?.translation, lang = tr ? tr.html : 'en', said = key => tr?.facts?.[key] || facts?.[key];
  const latest = entry.latest || story?.updates?.later?.[0] || null, sources = story?.sources?.length || 0;
  const fresh = Boolean(story?.published_at) && now / 1000 - story.published_at < 86400;
  const who = said('who') || [], what = said('what') || firstSentence(tr?.summary || story?.summary);
  const row = (label, ...content) => block(el('div',null,'brow'),el('span',label,'blabel'),block(el('div',null,'bvalue'),...content));
  // A name's chip: "Jane Doe (senator)" shows the name, its role on hover. A name other stories on the map share
  // (entry.who) is a button that opens Birds of a Feather for it.
  const chip = text => {
    const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(text), name = m ? m[1] : text;
    const shared = pickName && (entry.who || []).find(n => mapNameKey(n) === mapNameKey(name));
    const c = storyLang(shared ? button(name,() => pickName(shared),'bchip') : el('span',name,'bchip'),lang);
    if (m) c.setAttribute('title',m[2]);
    return c;
  };
  const others = data.entries.filter(e => e !== entry && e.places.some(i => entry.places.includes(i))).slice(0,3);
  return block(el('section',null,'panel mapcard breakdown'),
    block(el('p',null,'btop'),storyLang(el('span',entry.tag,'btag t-' + topic)),el('span',' · ' + mapDate(entry.date)),
      sources && el('span',' · ' + tf(sources === 1 ? '{n} source' : '{n} sources',{n:sources})),fresh && el('span',t('New'),'bnew')),
    block(el('h2'),storyLang(link(tr?.title || entry.title,storyHref(entry.id)),lang)),
    what && storyLang(el('p',what,'bdeck'),lang),
    block(el('div',null,'brows'),row(t('Where'),mapPlaces(data,entry)),
      who.length && row(t('Who'),block(el('div',null,'bchips'),...who.slice(0,MAP_WHO_MAX).map(chip),
        who.length > MAP_WHO_MAX && el('span',tf('+{n} more',{n:who.length - MAP_WHO_MAX}),'muted'))),
      said('why') && row(t('Why'),storyLang(el('p',said('why')),lang)),
      said('how') && row(t('How'),storyLang(el('p',said('how')),lang))),
    (tr?.unclear || story?.unclear) && block(el('div',null,'bunclear'),el('h3',t('What remains unclear')),storyLang(el('p',tr?.unclear || story.unclear),lang)),
    latest && el('p',tf('First report {first} · latest update {latest}',{first:mapDate(entry.date),latest:mapDate(latest.date)}),'meta'),
    latest && block(el('p',null,'meta'),el('span',t('Latest update:') + ' '),storyLang(link(latest.title,storyHref(latest.id)))),
    sources && block(el('details',null,'bcoverage'),el('summary',t('Coverage')),
      block(el('ul',null,'mapsources'),...story.sources.map(s => block(el('li'),storyLang(outLink(s.name,s.url)))))),
    block(el('div',null,'actions'),link(t('Read summary →'),storyHref(entry.id),'btn'),button(t('Share this view'),share,'textbtn sm')),
    story && reactions(story),
    others.length && block(el('div',null,'bothers'),el('h3',t('Other stories here')),
      block(el('ul',null,'mapentries'),...others.map(e => block(el('li',null,'mapentry'),storyLang(button(e.title,() => open(e),'textbtn mapother')),
        el('span',' · ' + mapDate(e.date),'meta'))))));
}
// A busy place's card: every entry there. open(entry) shows one's own card.
function mapGroup(entries, data, open) {
  return block(el('section',null,'panel mapcard'),
    el('h2',tf(entries.length === 1 ? '{n} story here' : '{n} stories here',{n:entries.length})),
    block(el('ul',null,'mapentries'),...entries.map(e => {
      const more = button(t('Details'),() => open(e),'textbtn sm');
      more.setAttribute('aria-label',tf('Details: {title}',{title:e.title}));
      return block(el('li',null,'mapentry'),storyLang(link(e.title,storyHref(e.id))),el('span',' · ' + mapDate(e.date),'meta'),more);
    })));
}
// An earthquake's card (USGS) and a weather alert's (NWS, which LarkPoint only passes on).
function mapQuake(row) {
  const [id, time, mag, , , place, depth] = row;
  return block(el('section',null,'panel mapcard'),el('h2',tf('Magnitude {mag} earthquake',{mag:Number(mag).toFixed(1)})),
    storyLang(el('p',place)),el('p',new Date(time).toLocaleString(locale(),{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}),'meta'),
    depth !== null && depth !== undefined && el('p',tf('Depth: {km} km',{km:Math.round(depth)}),'meta'),
    block(el('p'),outLink(t('Details from USGS'),'https://earthquake.usgs.gov/earthquakes/eventpage/' + encodeURIComponent(id))));
}
function mapAlert(row) {
  return block(el('section',null,'panel mapcard'),storyLang(el('h2',row.event)),el('p',t('Active now'),'tag'),
    row.headline && storyLang(el('p',row.headline)),
    row.area && block(el('p',null,'meta'),el('span',t('Areas:') + ' '),storyLang(el('span',row.area))),
    el('p',t('LarkPoint isn\'t an alert service. Check weather.gov for your area.'),'muted'),
    block(el('p'),outLink(t('Forecast and alerts at weather.gov'),'https://forecast.weather.gov/MapClick.php?lat=' + row.at[0] + '&lon=' + row.at[1])));
}
// Power & money: the Connections page's links at the tapped places (maps.js powerLayer), each with who, what, when and
// the evidence, and the way to its chain. Names and words are the Connections page's, in English like there.
function mapPower(items) {
  return block(el('section',null,'panel mapcard'),el('h2',t('Power & money')),
    el('p',t('Where links between people in power and money happened, from LarkPoint\'s Connections page.'),'muted'),
    ...items.flatMap(item => [storyLang(el('h3',item.name)),
      block(el('ul',null,'mapentries'),...item.links.map(l => block(el('li',null,'mapentry'),
        storyLang(el('p',l.from + ' —' + l.label + '→ ' + l.to)),
        el('p',mapDate(l.date) + ' · ' + t(l.evidence),'meta'),
        block(el('p'),storyLang(link(l.chain.title,'/connections?chain=' + encodeURIComponent(l.chain.id)))))))]),
    block(el('p'),link(t('All connections'),'/connections','textbtn sm')));
}
// Birds of a Feather (the space-web map): names compare without case or extra spaces; a story's first place on the map.
const mapNameKey = name => String(name).toLowerCase().replace(/\s+/g,' ').trim();
const mapNamed = (entries, name) => entries.filter(e => (e.who || []).some(n => mapNameKey(n) === mapNameKey(name)))
  .sort((a,b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
function mapFirstPlace(data, entry) {
  const p = entry.places.map(i => data.places[i]).find(q => q && MAP_DRAWN.includes(q.level) && q.lat !== null && q.lat !== undefined);
  return p ? [p.lat,p.lon] : null;
}
// The panel: the names the stories in view share, most shared first, with how many stories name each; with one
// picked, the stories naming it, oldest first. pick(name or null) picks one; open(entry) shows a story's breakdown.
function mapFeather(entries, picked, {pick, open}) {
  const count = new Map(), spelled = new Map();
  for (const e of entries) for (const n of e.who || []) {
    const k = mapNameKey(n);
    count.set(k,(count.get(k) || 0) + 1);
    if (!spelled.has(k)) spelled.set(k,n);
  }
  const panel = block(el('section',null,'panel mapcard feather'),el('h2',t('Birds of a Feather')));
  if (!picked) {
    const names = [...count].filter(([,n]) => n > 1).sort((a,b) => b[1] - a[1] || (spelled.get(a[0]) < spelled.get(b[0]) ? -1 : 1)).slice(0,24);
    panel.append(el('p',t('Names two or more stories here share. Pick one to link its stories on the map.'),'muted'),
      names.length ? block(el('div',null,'bnames'),...names.map(([k,n]) => storyLang(block(button(spelled.get(k),() => pick(spelled.get(k)),'bname'),el('span',String(n),'bcount')))))
        : el('p',t('No names are shared by stories here. Zoom out or pick more dates.'),'muted'));
    return panel;
  }
  panel.append(storyLang(el('p',tf('Stories naming {name}',{name:picked}),'bpicked')),
    block(el('ul',null,'mapentries'),...mapNamed(entries,picked).map(e => block(el('li',null,'mapentry'),storyLang(button(e.title,() => open(e),'textbtn mapother')),
      el('span',' · ' + mapDate(e.date),'meta')))),
    button(t('All names'),() => pick(null),'textbtn sm'));
  return panel;
}
// Feathering the Nest (the space-web map): a link's date as the Connections page writes it (a day, a month or a
// year), always with its year (a chain can span years).
// Wise Old Owl (History on the map, history.js): the approved moments by year, or a tapped pin's, and the one picked.
function mapOwl(moments, picked, group, {pick,countries = []}) {
  const panel = block(el('section',null,'panel mapcard owl'),el('h2',t('Wise Old Owl')));
  if (!moments) return block(panel,el('p',t('Loading…'),'muted'));
  const m = picked && moments.find(x => x.id === picked);
  // English shown to a reader in another language is marked English; a translation is the page's own language.
  const own = (x, node) => x.translated ? node : storyLang(node);
  if (m) return block(panel,
    el('p',mapDateText(m.date),'meta'),
    own(m,el('h3',m.title)),own(m,el('p',m.place,'small-print muted')),own(m,el('p',m.body)),
    block(el('div',null,'actions'),link(t('Read it on the timeline'),'/history?moment=' + m.id,'btn primary'),button(t('All moments'),() => pick(''),'textbtn sm')));
  const list = group ? moments.filter(x => group.includes(x.id)) : moments;
  if (!list.length) return block(panel,el('p',t('The first moments are being checked. Come back soon.'),'muted'));
  const rows = some => block(el('ol',null,'owllist'),...some.map(x => block(el('li'),own(x,button(`${x.year} · ${x.title}`,() => pick(x.id),'owlmoment')))));
  const places = countries.map(c => [c,list.filter(x => x.country === c.id)]).filter(([,some]) => some.length);
  return block(panel,el('p',t('Moments from LarkPoint\'s history timeline, where they happened. Pick one to read it.'),'small-print muted'),
    ...(places.length > 1 ? places.flatMap(([c,some]) => [el('h3',t(c.label)),rows(some)]) : [rows(list)]));
}
const mapDateText = date => (/^\d{4}-\d{2}-\d{2}$/.test(date)
  ? new Date(date + 'T12:00:00Z').toLocaleDateString(locale(),{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}) : /^\d{4}-\d{2}$/.test(date)
  ? new Date(date + '-15T12:00:00Z').toLocaleDateString(locale(),{month:'short',year:'numeric',timeZone:'UTC'}) : String(date));
// The chains of the Power & money layer (maps.js powerLayer), to pick one and follow it on the map.
function mapNest(layer, {pick}) {
  return block(el('section',null,'panel mapcard nest'),el('h2',t('Feathering the Nest')),
    el('p',t('Where links between people in power and money happened, from LarkPoint\'s Connections page. Pick a chain to follow it on the map.'),'muted'),
    block(el('ul',null,'mapentries'),...layer.chains.map(c => block(el('li',null,'mapentry'),
      storyLang(block(button(c.title,() => pick(c.id),'bchain'),el('span',tf(c.links.length === 1 ? '{n} link' : '{n} links',{n:c.links.length}),'bcount')))))));
}
// A chain's card: each link oldest first (who —what→ who, when, how sure), its places and names, its summary, how many
// links are on each evidence level, its biggest amount on the money ranges, what remains unclear, the way to it.
function mapChain(chain, layer, {back}) {
  const label = (list, id) => list.find(x => x.id === id)?.label || id;
  const pill = (name, kind) => storyLang(el('span',name,'cpill k-' + (kind || 'other')));
  const order = layer.scales.money.map(m => m.id);
  const biggest = chain.links.reduce((best, l) => (l.money && order.indexOf(l.money) > order.indexOf(best) ? l.money : best),null);
  const places = [...new Set(chain.links.flatMap(l => l.places))].map(i => layer.items[i]?.name).filter(Boolean);
  const names = [...new Set(chain.links.flatMap(l => [l.from,l.to]))];
  const chips = list => block(el('div',null,'bchips'),...list.map(n => storyLang(el('span',n,'bchip'))));
  return block(el('section',null,'panel mapcard chaincard'),
    el('p',t('Feathering the Nest') + ' · ' + t('Connection chain'),'btop'),
    storyLang(el('h2',chain.title)),
    block(el('ol',null,'chainlinks'),...chain.links.map(l => block(el('li',null,'chainlink e-' + l.evidence),
      block(el('div',null,'chainrow'),pill(l.from,l.fromKind),storyLang(el('span','—' + l.label + '→','carrow')),pill(l.to,l.toKind)),
      el('p',mapDateText(l.date) + ' · ' + t(label(layer.scales.evidence,l.evidence)),'meta')))),
    places.length && block(el('div',null,'brow'),el('span',t('Where'),'blabel'),chips(places)),
    block(el('div',null,'brow'),el('span',t('Who'),'blabel'),chips(names)),
    storyLang(el('p',chain.summary)),
    block(el('div',null,'escale'),el('h3',t('Evidence')),...layer.scales.evidence.map(({id}) => [id,chain.links.filter(l => l.evidence === id).length])
      .filter(([,n]) => n).map(([id,n]) => block(el('span',null,'eseg e-' + id),el('span',t(label(layer.scales.evidence,id))),el('span',String(n),'bcount')))),
    block(el('div',null,'mscale'),el('h3',t('Money')),...layer.scales.money.map(m => el('span',m.label,'mseg' + (m.id === biggest ? ' on' : '')))),
    chain.unclear.length && block(el('div',null,'bunclear'),el('h3',t('What remains unclear')),block(el('ul'),...chain.unclear.map(u => storyLang(el('li',u))))),
    block(el('div',null,'actions'),link(t('See the chain'),'/connections?chain=' + encodeURIComponent(chain.id),'btn'),button(t('All chains'),back,'textbtn sm')));
}
// Early Bird (the space-web map): a numbered timeline. With a chain picked, its links oldest first (when and how sure,
// who —what→ who, where); otherwise the chains to pick and the stories in view, newest first. pick(id or null) picks
// a chain; open(entry) shows a story's breakdown.
const stepNumber = k => String(k + 1).padStart(2,'0');
function mapEarly(entries, layer, chainId, {pick, open}) {
  const panel = block(el('section',null,'panel mapcard early'),el('h2',t('Early Bird')));
  const chain = chainId && layer?.chains?.find(c => c.id === chainId);
  const evidence = id => t(layer.scales.evidence.find(x => x.id === id)?.label || id);
  if (chain) {
    panel.append(storyLang(el('p',chain.title,'bpicked')),
      block(el('ol',null,'steps'),...chain.links.map((l,k) => block(el('li',null,'step e-' + l.evidence),el('span',stepNumber(k),'stepn'),
        block(el('div',null,'stepbody'),el('p',mapDateText(l.date) + ' · ' + evidence(l.evidence),'meta'),storyLang(el('p',l.from + ' —' + l.label + '→ ' + l.to)),
          l.places.length && storyLang(el('p',l.places.map(i => layer.items[i]?.name).filter(Boolean).join(' · '),'meta')))))),
      button(t('All chains'),() => pick(null),'textbtn sm'));
    return panel;
  }
  panel.append(el('p',t('Follow a chain step by step, oldest first, or read the stories here from the newest.'),'muted'));
  if (layer?.chains?.length) panel.append(el('h3',t('Chains')),block(el('ul',null,'mapentries'),...layer.chains.map(c => block(el('li',null,'mapentry'),
    storyLang(block(button(c.title,() => pick(c.id),'bchain'),el('span',tf(c.links.length === 1 ? '{n} link' : '{n} links',{n:c.links.length}),'bcount')))))));
  panel.append(el('h3',t('Stories here, newest first')),
    block(el('ol',null,'steps'),...entries.slice(0,30).map((e,k) => block(el('li',null,'step'),el('span',stepNumber(k),'stepn'),
      block(el('div',null,'stepbody'),block(el('p',null,'meta'),el('span',mapDate(e.date) + ' · '),storyLang(el('span',e.tag))),
        storyLang(button(e.title,() => open(e),'textbtn mapother')))))));
  return panel;
}
// The Network graph (the space-web map's part 3): the Connections page's answer (/api/connections) as nodes (each
// sized by the biggest amount among its links: a money range's place on the scale, -1 for none) and lines.
function graphParts(data) {
  const order = (data.scales?.money || []).map(m => m.id), rank = new Map();
  for (const e of data.edges) for (const id of [e.from,e.to]) rank.set(id,Math.max(rank.get(id) ?? -1,order.indexOf(e.money)));
  return {nodes:data.entities.map(e => ({id:e.id,name:e.name,kind:e.kind,money:rank.get(e.id) ?? -1})),
    edges:data.edges.map(e => ({from:e.from,to:e.to,evidence:e.evidence}))};
}
// Its panel: what the lines and circles mean, then every name as a button, the most linked first (the keyboard and
// screen-reader way in); with one picked, its drawer: its role, its links and its chains.
function mapGraphPanel(data, picked, {pick}) {
  const name = id => data.entities.find(e => e.id === id)?.name || id;
  const links = id => data.edges.filter(e => e.from === id || e.to === id);
  if (picked) {
    const e = data.entities.find(x => x.id === picked), mine = links(picked), ids = new Set(mine.map(l => l.id));
    const chains = (data.stories || []).filter(s => s.edges.some(id => ids.has(id)));
    return block(el('section',null,'panel mapcard gdrawer'),storyLang(el('h2',e?.name || picked)),
      (e?.publicRole || e?.note) && storyLang(el('p',e.publicRole || e.note,'muted')),
      el('h3',t('Links')),block(el('ul',null,'chainlinks'),...mine.map(l => block(el('li',null,'chainlink e-' + l.evidence),
        storyLang(el('p',name(l.from) + ' —' + l.label + '→ ' + name(l.to))),el('p',mapDateText(l.date),'meta')))),
      chains.length && el('h3',t('Chains')),
      chains.length && block(el('ul',null,'mapentries'),...chains.map(c => block(el('li',null,'mapentry'),storyLang(link(c.title,'/connections?chain=' + encodeURIComponent(c.id)))))),
      button(t('All names'),() => pick(null),'textbtn sm'));
  }
  const sorted = [...data.entities].sort((a,b) => links(b.id).length - links(a.id).length || (a.name < b.name ? -1 : 1));
  return block(el('section',null,'panel mapcard graphpanel'),el('h2',t('Network graph')),
    el('p',t('The Connections page\'s names and links. Solid lines: public record. Long dashes: testimony. Short dashes: alleged or disputed. Bigger circles: bigger amounts.'),'muted'),
    block(el('div',null,'bnames'),...sorted.map(e => storyLang(button(e.name,() => pick(e.id),'gname k-' + e.kind)))));
}
// The arcs between the places one story names (one for each step, in its key facts' order), faint, and bright for the
// picked story (pickedId). Only real links: a story's own places. topicOf is mapview.js's.
function storyArcs(data, topicOf, pickedId) {
  const arcs = [];
  for (const e of data.entries) {
    const points = e.places.map(i => data.places[i]).filter(p => p && MAP_DRAWN.includes(p.level) && p.lat !== null && p.lat !== undefined);
    for (let k = 1; k < points.length; k++) arcs.push({from:[points[k - 1].lat,points[k - 1].lon],to:[points[k].lat,points[k].lon],
      cls:'arc story t-' + topicOf(e.tag) + ((e.ids || [e.id]).includes(pickedId) ? ' on' : ''),dir:false,label:''});
  }
  return arcs;
}
// The page: data is /api/map's answer, view is mapview.js, draw is mapdraw.js, state is the view in the address.
// locate() is where the reader is, from the browser (Near me), as {lat, lon}.
const mapLocate = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) return reject(new Error('no geolocation'));
  navigator.geolocation.getCurrentPosition(p => resolve({lat:p.coords.latitude,lon:p.coords.longitude}),reject,{enableHighAccuracy:false,timeout:10000,maximumAge:600000});
});
function mapPage(data, view, draw, {admin = false, state, locate = mapLocate, reactions = () => null, loadGraph = () => import('/mapgraph.js')}) {
  let answer = data, current = {mode: 'map', topic: '', eagle: false, ...state, when: data.when, from: data.from, to: data.to};
  const layers = {}, shards = new Map(), today = pacificDay(Date.now());
  const page = el('section',null,'mappage' + (state?.eagle ? ' eagle' : '') + (state?.mode === 'owl' ? ' owl' : ''));
  // Find a place: the place lists, the places in the news first.
  const search = el('input',null,'mapsearch');
  search.type = 'search';
  search.placeholder = t('Find a place');
  search.setAttribute('aria-label',t('Find a place'));
  search.setAttribute('autocomplete','off');
  const suggestions = el('ul',null,'mapsuggest');
  suggestions.hidden = true;
  // The dates.
  const whenButtons = [['today',t('Today')],['week',t('Past week')],['range',t('Pick dates')]].map(([when,label]) => {
    const b = button(label,() => pickWhen(when),'chip');
    b.setAttribute('aria-pressed',String(current.when === when));
    return [when,b];
  });
  const first = pacificDay(Date.parse(today + 'T12:00:00Z') - 29 * 864e5);
  const dayInput = (label, value) => {
    const input = el('input');
    input.type = 'date';
    input.min = first;
    input.max = today;
    input.value = value;
    return [input,block(el('label',null,'mapday'),el('span',label),input)];
  };
  const [fromInput,fromLabel] = dayInput(t('From'),current.from), [toInput,toLabel] = dayInput(t('To'),current.to);
  const range = block(el('div',null,'maprange'),fromLabel,toLabel,button(t('Show'),() => pickRange(),'btn'));
  range.hidden = current.when !== 'range';
  const layerInputs = {};
  const layerBox = (name, label) => {
    const box = el('input');
    layerInputs[name] = box;
    box.type = 'checkbox';
    box.checked = current.layers.includes(name);
    box.addEventListener('change',() => toggleLayer(name,box.checked).catch(error => {
      box.checked = false;
      current = {...current,layers:current.layers.filter(l => l !== name)};
      notify(error.message);
    }));
    return block(el('label',null,'maplayer'),box,el('span',label));
  };
  // The chips (the space-web map): the bird modes, the topics (one at a time; pressed again, all of them) and the regions.
  const chip = (label, pressed, action, cls = 'chip') => {
    const b = button(label,action,cls);
    b.setAttribute('aria-pressed',String(pressed));
    return b;
  };
  const modeButtons = [['map',t('Bird\'s-Eye View')],['early',t('Early Bird')],['feather',t('Birds of a Feather')],['nest',t('Feathering the Nest')],['owl',t('Wise Old Owl')]].map(([mode,label]) => [mode,chip(label,current.mode === mode,() => pickMode(mode))]);
  let featherName = null, glowing = false;   // Birds of a Feather: the name picked, and whether the map glows for it
  // Wise Old Owl: History's approved moments (loaded once), a tapped pin's moments, and the stories' stand-in meanwhile.
  let owlMoments = null, owlPlaces = [], owlLoading = null, owlGroup = null;
  const NO_STORIES = {places:[],entries:[]};
  const pageClass = () => 'mappage' + (current.eagle ? ' eagle' : '') + (current.mode === 'owl' ? ' owl' : '');
  let nestChain = null, numbering = false;    // the chain picked (Feathering the Nest, Early Bird), whether steps are numbered
  // The Network graph (Birds of a Feather and Feathering the Nest): a switch between the geo map and the graph.
  let graphView = false, graph = null, graphData = null, graphPicked = null;
  const geoButton = chip(t('Geo map'),true,() => showGraph(false),'chip gswitch');
  const graphButton = chip(t('Network graph'),false,() => showGraph(true).catch(error => notify(error.message)),'chip gswitch');
  const graphSwitch = block(el('div',null,'graphswitch'),geoButton,graphButton);
  const topicButtons = view.CHIP_TOPICS.map(id => [id,chip(t(view.TOPICS.find(x => x.id === id).label),current.topic === id,() => pickTopic(id),'chip mapchip t-' + id)]);
  const region = el('select',null,'mapregion');
  region.setAttribute('aria-label',t('Region'));
  region.append(Object.assign(el('option',t('All regions')),{value:''}),...view.REGIONS.map(r => Object.assign(el('option',t(r.label)),{value:r.id})));
  region.addEventListener('change',() => {
    const r = view.REGIONS.find(x => x.id === region.value);
    if (!r) return map.setView({lat:30,lon:0,zoom:0});
    const [south,west,north,east] = r.bounds;
    map.fit([[south,west],[north,east]]);
  });
  // Eagle-Eyed (idea 2): a toggle that fades every link that isn't on the public record.
  const eagleButton = chip(t('Eagle-Eyed'),current.eagle,() => {
    current = {...current,eagle:!current.eagle};
    eagleButton.setAttribute('aria-pressed',String(current.eagle));
    page.className = pageClass();
    keepAddress();
    drawLegend();
  },'chip mapeagle');
  const chips = block(el('div',null,'mapchips'),...modeButtons.map(([,b]) => b),eagleButton,el('span',null,'mapchipsep'),...topicButtons.map(([,b]) => b),region);
  const tools = block(el('div',null,'maptools'),block(el('div',null,'mapfind'),search,suggestions),
    block(el('div',null,'mapdates'),...whenButtons.map(([,b]) => b)),range,
    block(el('div',null,'maplayers'),el('span',t('Layers'),'muted'),layerBox('quakes',t('Earthquakes')),layerBox('alerts',t('Weather alerts')),layerBox('power',t('Power & money'))),
    button(t('Share this view'),share,'textbtn sm'));
  // The map, its buttons, the card and the list.
  const box = el('div',null,'mapbox');
  box.setAttribute('role','region');
  box.setAttribute('aria-label',t('Map'));
  const zoomButton = (label, name, step) => {
    const b = button(label,() => (graphView && graph ? graph.zoomBy(step) : map.zoomBy(step)),'mapzoombtn');
    b.setAttribute('aria-label',name);
    return b;
  };
  const wholeButton = button(t('Whole world'),() => map.setView({lat:30,lon:0,zoom:0}),'mapzoombtn'), nearButton = button(t('Near me'),nearMe,'mapzoombtn');
  const controls = block(el('div',null,'mapzoom'),zoomButton('+',t('Zoom in'),1),zoomButton('−',t('Zoom out'),-1),wholeButton,nearButton);
  const legend = el('details',null,'maplegend'), scaleBox = el('div',null,'mapscale'), graphBox = el('div',null,'graphbox');
  graphBox.hidden = true;
  legend.open = typeof matchMedia === 'function' && matchMedia('(min-width: 900px)').matches;
  const card = el('div',null,'mapcardbox');
  card.setAttribute('aria-live','polite');
  const listBox = el('div',null,'maplistbox'), credits = el('p',null,'meta mapcredits'), adminBox = el('div');
  // The Location breakdown panel; on phones a sheet under the map, its handle showing more or less of it.
  const handle = button(t('Show more'),() => {
    const opened = handle.getAttribute('aria-expanded') !== 'true';
    handle.setAttribute('aria-expanded',String(opened));
    handle.textContent = opened ? t('Show less') : t('Show more');
    side.className = opened ? 'mapside open' : 'mapside';
  },'maphandle');
  handle.setAttribute('aria-expanded','false');
  const side = block(el('div',null,'mapside'),block(el('div',null,'mapsidehead'),handle,el('h2',t('Location breakdown')),
    el('p',t('Tap a pin to see where, who, why and how.'),'muted')),card,listBox);
  const toSheet = () => { if (typeof matchMedia === 'function' && matchMedia('(max-width: 899px)').matches) side.scrollIntoView?.({block:'start',behavior:'smooth'}); };
  const map = draw.createMap(box,{view:current,label:t('Map'),onMove:moved,onPick:picked});
  page.append(el('h1',t('Bird\'s-eye view'),'storytitle'),
    el('p',t('Where the news happened, on a map LarkPoint draws itself. Nothing on it comes from outside map companies.'),'deck'),
    chips,tools,block(el('div',null,'mapgrid'),block(el('div',null,'mapwrap'),box,graphBox,controls,legend,scaleBox),side),credits,adminBox);

  const width = () => box.clientWidth || 360, height = () => box.clientHeight || 400;
  function inView() {
    const b = view.viewBox(map.view(),width(),height()), keys = new Set();
    answer.places.forEach((p,i) => {
      if (MAP_DRAWN.includes(p.level) && p.lat !== null && p.lat !== undefined && view.inBox(...view.project(p.lat,p.lon),b)) keys.add(i);
    });
    return keys;
  }
  // The stories the topic chip leaves (all of them with no topic picked).
  const shownAnswer = () => (current.topic ? {...answer,entries:answer.entries.filter(e => view.topicOf(e.tag) === current.topic)} : answer);
  function drawList() {
    const keys = inView(), shown = shownAnswer();
    listBox.replaceChildren(mapList(shown,keys,map.areasAtCenter(),showEntry));
    drawLegend(keys);
    drawScale();
    const n = shown.entries.filter(e => e.places.some(i => keys.has(i))).length;
    map.setLabel(tf(n === 1 ? 'Map: {n} story in view' : 'Map: {n} stories in view',{n}));
  }
  const updated = seconds => seconds
    ? tf('Updated {time}',{time:new Date(seconds * 1000).toLocaleString(locale(),{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})})
    : t('Not updated yet');
  // The legend: the topics of the stories in view, the pin shapes, and the layers that are on.
  function drawLegend(keys = inView()) {
    const topics = new Set(shownAnswer().entries.filter(e => e.places.some(i => keys.has(i))).map(e => view.topicOf(e.tag)));
    const item = (cls, label) => block(el('li',null,cls),el('span',null,'legendmark'),el('span',label));
    const on = [['quakes',t('Earthquakes')],['alerts',t('Weather alerts')],['power',t('Power & money')]].filter(([name]) => current.layers.includes(name));
    if (current.eagle) on.push(['faded',t('Faded: not on the public record')]);
    legend.replaceChildren(...[el('summary',t('Map legend')),
      topics.size && block(el('ul',null,'legendlist legendtopics'),...[...view.TOPICS,{id:'other',label:t('Other')}].filter(x => topics.has(x.id)).map(x => item('legend-topic t-' + x.id,t(x.label)))),
      block(el('ul',null,'legendlist'),item('legend-site',t('Exact place')),item('legend-city',t('City')),item('legend-area',t('Area (shaded)'))),
      on.length && block(el('ul',null,'legendlist'),...on.map(([name,label]) => item('legend-' + name,label)))].filter(Boolean));
  }
  // The scale bar in miles and kilometers for the middle of the map.
  function drawScale() {
    const v = map.view(), s = view.scaleBar(v.zoom,v.lat), n = x => Number(x).toLocaleString(locale());
    const bar = (text, px) => {
      const line = el('span',null,'mapscalebar');
      if (line.style) line.style.width = px + 'px';
      return block(el('span',null,'mapscalerow'),line,el('span',text));
    };
    scaleBox.replaceChildren(bar(tf('{n} mi',{n:n(s.mi.n)}),s.mi.px),bar(tf('{n} km',{n:n(s.km.n)}),s.km.px));
  }
  function pickTopic(id) {
    current = {...current,topic:current.topic === id ? '' : id};
    for (const [tid,b] of topicButtons) b.setAttribute('aria-pressed',String(current.topic === tid));
    map.setTopic(current.topic);
    drawArcs();
    keepAddress();
    drawList();
  }
  // The arcs: in Birds of a Feather, the picked name's stories in date order (the city web glowing at their places);
  // otherwise the places each story names.
  function drawArcs() {
    // Early Bird numbers a picked chain's steps where they happened (several at one place share a mark: "2·3").
    const numbers = current.mode === 'early' ? nestNumbers() : [];
    if (numbers.length || numbering) { map.setNumbers(numbers); numbering = numbers.length > 0; }
    if (current.mode === 'nest' || current.mode === 'early') {
      map.setArcs(nestArcs());
      if (glowing) { map.setGlow([]); glowing = false; }
      return;
    }
    if (current.mode === 'feather') {
      const points = (featherName ? mapNamed(shownAnswer().entries,featherName) : []).map(e => mapFirstPlace(answer,e)).filter(Boolean);
      map.setArcs(points.slice(1).map((to,k) => ({from:points[k],to,cls:'arc feather on',dir:true,label:''})));
      map.setGlow(points);
      glowing = points.length > 0;
      return;
    }
    map.setArcs(storyArcs(shownAnswer(),view.topicOf,current.story));
    if (glowing) { map.setGlow([]); glowing = false; }
  }
  // A chain's trail: each link's first place on the layer, oldest link first (links without a place left out, the same
  // place twice in a row once), dashed into a link that is alleged or disputed.
  function nestArcs() {
    const chain = nestChain && layers.power?.chains?.find(c => c.id === nestChain);
    if (!chain) return [];
    const steps = [];
    for (const l of chain.links) {
      const item = layers.power.items[l.places[0]];
      if (item && steps[steps.length - 1]?.item !== item) steps.push({item,link:l});
    }
    return steps.slice(1).map((s,k) => ({from:[steps[k].item.lat,steps[k].item.lon],to:[s.item.lat,s.item.lon],
      cls:'arc nest on e-' + s.link.evidence + (s.link.evidence === 'disputed' ? ' disputed' : ''),dir:true,label:''}));
  }
  // Each picked trail (a chain, a name's stories) is fitted into view, so its arcs are big enough to see.
  const fitTrail = points => { if (points.length) map.fit(points,9); };
  function pickChain(id) {
    nestChain = id;
    const arcs = nestArcs();
    fitTrail(arcs.length ? [arcs[0].from,...arcs.map(a => a.to)] : nestPoints());
    drawArcs();
    drawMode();
  }
  function nestNumbers() {
    const chain = nestChain && layers.power?.chains?.find(c => c.id === nestChain), at = new Map();
    if (!chain) return [];
    chain.links.forEach((l,k) => {
      const item = layers.power.items[l.places[0]];
      if (!item) return;
      if (!at.has(item)) at.set(item,[]);
      at.get(item).push(String(k + 1));
    });
    return [...at].map(([item,ns]) => ({lat:item.lat,lon:item.lon,n:ns.join('·')}));
  }
  // A picked chain's places, for a chain with one place (no arcs to fit to).
  function nestPoints() {
    const chain = nestChain && layers.power?.chains?.find(c => c.id === nestChain);
    return chain ? chain.links.map(l => layers.power.items[l.places[0]]).filter(Boolean).slice(0,1).map(i => [i.lat,i.lon]) : [];
  }
  // Power & money on (Feathering the Nest needs its chains): its box ticked, the layer loaded.
  async function powerOn() {
    if (current.layers.includes('power') && layers.power) return;
    if (layerInputs.power) layerInputs.power.checked = true;
    await toggleLayer('power',true);
  }
  async function showGraph(on) {
    graphView = on;
    geoButton.setAttribute('aria-pressed',String(!on));
    graphButton.setAttribute('aria-pressed',String(on));
    box.hidden = on;
    for (const n of [wholeButton,nearButton,legend,scaleBox]) n.hidden = on;   // + and − zoom the graph
    graphBox.hidden = !on;
    if (!on) {
      graph?.destroy();
      graph = null;
      graphPicked = null;
      drawMode();
      return;
    }
    const [module,connections] = await Promise.all([loadGraph(),graphData || api('connections')]);
    graphData = connections;
    if (!graphView || graph) return;
    graph = module.createGraph(graphBox,{...graphParts(graphData),label:t('Network graph'),onPick:pickGraphName});
    drawMode();
  }
  function pickGraphName(id) {
    graphPicked = id;
    graph?.select(id);
    drawMode();
  }
  // The bird modes' panels (Bird's-Eye View has none: the breakdown and the list).
  function drawMode() {
    if (current.mode === 'owl') {
      card.replaceChildren(mapOwl(owlMoments,current.moment,owlGroup,{pick:pickOwl,countries:owlPlaces}));
      return;
    }
    if (graphView && graphData && (current.mode === 'feather' || current.mode === 'nest')) {
      card.replaceChildren(graphSwitch,mapGraphPanel(graphData,graphPicked,{pick:pickGraphName}));
      return;
    }
    if (current.mode === 'early') {
      const keys = inView();
      card.replaceChildren(mapEarly(shownAnswer().entries.filter(e => e.places.some(i => keys.has(i))),layers.power,nestChain,{pick:pickChain,open:openEntry}));
      return;
    }
    if (current.mode === 'nest') {
      if (!layers.power?.chains) return;
      const chain = nestChain && layers.power.chains.find(c => c.id === nestChain);
      card.replaceChildren(graphSwitch,chain ? mapChain(chain,layers.power,{back:() => pickChain(null)}) : mapNest(layers.power,{pick:pickChain}));
      return;
    }
    if (current.mode !== 'feather') return;
    const keys = inView();
    card.replaceChildren(graphSwitch,mapFeather(shownAnswer().entries.filter(e => e.places.some(i => keys.has(i))),featherName,{pick:pickName,open:openEntry}));
  }
  function pickMode(mode) {
    if (graphView && mode !== 'feather' && mode !== 'nest') showGraph(false);
    // A chain picked in Feathering the Nest stays picked in Early Bird, and back: the same chain, as a card or a timeline.
    const chainModes = ['nest','early'], keepChain = chainModes.includes(current.mode) && chainModes.includes(mode);
    const leavingOwl = current.mode === 'owl' && mode !== 'owl';
    current = {...current,mode,...(mode === 'owl' ? {} : {moment:''})};
    featherName = null;
    if (!keepChain) nestChain = null;
    for (const [m,b] of modeButtons) b.setAttribute('aria-pressed',String(current.mode === m));
    if (mode === 'map') card.replaceChildren();
    page.className = pageClass();
    if (leavingOwl) { owlGroup = null; map.setHistory([]); map.pickOwl(''); map.setStories(answer); }
    if (mode === 'owl') owlStart();
    keepAddress();
    drawArcs();
    drawMode();
    if (mode === 'nest' || mode === 'early') powerOn().then(() => { if (current.mode === mode) { drawArcs(); drawMode(); } }).catch(error => {
      if (layerInputs.power) layerInputs.power.checked = false;
      notify(error.message);
    });
  }
  // Wise Old Owl: the moments come from /api/history once; the owl pins replace the story pins while it's on.
  function owlStart() {
    owlLoading ||= api('history' + (language() !== 'en' ? '?lang=' + language() : '')).then(data => { owlMoments = data.moments || []; owlPlaces = data.countries || []; });
    owlLoading.then(() => {
      if (current.mode !== 'owl') return;
      map.setStories(NO_STORIES);
      map.setHistory(owlMoments);
      if (current.moment) pickOwl(current.moment);
      else drawMode();
    }).catch(error => { owlLoading = null; notify(error.message); });
  }
  function pickOwl(id) {
    const m = (owlMoments || []).find(x => x.id === id);
    owlGroup = null;
    current = {...current,moment:m ? m.id : ''};
    map.pickOwl(current.moment);
    if (m) map.fit([m.at],6);
    keepAddress();
    drawMode();
  }
  function pickName(name) {
    if (current.mode !== 'feather') {
      current = {...current,mode:'feather'};
      for (const [m,b] of modeButtons) b.setAttribute('aria-pressed',String(current.mode === m));
      keepAddress();
    }
    featherName = name;
    if (name) fitTrail(mapNamed(shownAnswer().entries,name).map(e => mapFirstPlace(answer,e)).filter(Boolean));
    drawArcs();
    drawMode();
  }
  function drawCredits() {
    credits.replaceChildren(el('span',t('Map: Natural Earth, U.S. Census Bureau')),
      ...(current.layers.includes('quakes') && layers.quakes ? [' · ',el('span',t('Earthquakes: U.S. Geological Survey') + ' (' + updated(layers.quakes.updated) + ')')] : []),
      ...(current.layers.includes('alerts') && layers.alerts ? [' · ',el('span',t('Weather alerts: National Weather Service') + ' (' + updated(layers.alerts.updated) + ')')] : []),
      ...(current.layers.includes('power') && layers.power ? [' · ',el('span',tf('Power & money: LarkPoint\'s Connections (checked {date})',{date:mapDate(layers.power.updated)}))] : []));
  }
  function drawAdmin() {
    if (!admin || !answer.admin) { adminBox.replaceChildren(); return; }
    const {unknown, noFacts} = answer.admin;
    adminBox.replaceChildren(block(el('section',null,'panel mapadmin'),el('h2',t('Places nobody could match')),
      unknown.length ? block(el('ul'),...unknown.map(u => storyLang(el('li',u.name + ' (' + u.n + ')')))) : el('p',t('None right now.'),'muted'),
      el('p',tf(noFacts === 1 ? '{n} story in these dates has no key facts' : '{n} stories in these dates have no key facts',{n:noFacts}),'meta')));
  }
  // The address follows the map, without filling the back button with moves.
  function keepAddress() {
    if (!page.isConnected || location.pathname.replace(/(.)\/$/,'$1') !== '/map') return;
    const address = '/map' + view.viewSearch(current);
    if (location.pathname + location.search === address) return;
    history.replaceState(history.state,'',address);
    shownAddress = location.href;
  }
  function moved(next) {
    // A move that settles after the reader left the page: stop the map instead.
    if (!page.isConnected) { map.destroy(); return; }
    current = {...current,...next};
    keepAddress();
    drawList();
    if ((current.mode === 'feather' && !featherName) || (current.mode === 'early' && !nestChain)) drawMode();
  }
  // Power & money's places, each marked when one of its links is on the public record (Eagle-Eyed keeps those bright).
  const powerItems = layer => layer.items.map(i => ({...i,record:i.links.some(l => l.evidence === layer.scales?.evidence?.[0]?.label)}));
  // Earthquakes inside the picked dates (Pacific days); weather alerts are what's active now, whatever the dates.
  const quakesIn = rows => rows.filter(r => { const d = pacificDay(r[1]); return d >= current.from && d <= current.to; });
  async function reload() {
    answer = await api('map?' + (current.when === 'range' ? 'when=range&from=' + current.from + '&to=' + current.to : 'when=' + current.when));
    current = {...current,when:answer.when,from:answer.from,to:answer.to};
    for (const [when,b] of whenButtons) b.setAttribute('aria-pressed',String(current.when === when));
    range.hidden = current.when !== 'range';
    fromInput.value = current.from;
    toInput.value = current.to;
    map.setStories(current.mode === 'owl' ? NO_STORIES : answer);
    drawArcs();
    if (current.layers.includes('quakes') && layers.quakes) map.setLayer('quakes',quakesIn(layers.quakes.items));
    keepAddress();
    drawList();
    drawCredits();
    drawAdmin();
  }
  function pickWhen(when) {
    if (when !== 'range') { current = {...current,when}; return reload(); }
    range.hidden = false;
    for (const [w,b] of whenButtons) b.setAttribute('aria-pressed',String(w === 'range'));
    fromInput.focus();
  }
  function pickRange() {
    current = {...current,when:'range',from:fromInput.value,to:toInput.value};
    return reload();
  }
  async function toggleLayer(name, on) {
    current = {...current,layers:on ? [...new Set([...current.layers,name])] : current.layers.filter(l => l !== name)};
    if (on && !layers[name]) layers[name] = await api('maplayer?name=' + name);
    map.setLayer(name,on ? (name === 'quakes' ? quakesIn(layers[name].items) : name === 'power' ? powerItems(layers.power) : layers[name].items) : null);
    keepAddress();
    drawCredits();
    drawLegend();
  }
  async function share() {
    const address = location.origin + '/map' + view.viewSearch(current);
    try {
      await navigator.clipboard.writeText(address);
      notify(t('Link copied'));
    } catch {
      const field = el('input',null,'mapshare');
      field.value = address;
      field.readOnly = true;
      field.setAttribute('aria-label',t('Copy this link:'));
      card.replaceChildren(block(el('section',null,'panel mapcard'),el('p',t('Copy this link:')),field));
      field.select();
    }
  }
  // What's tapped on the map: a mark or group (its places), a shaded area, an earthquake or an alert.
  function picked(hit) {
    // An owl pin: its one moment, or the list of the moments at that place.
    if (hit.kind === 'owl') {
      if (hit.ids.length === 1) return pickOwl(hit.ids[0]);
      owlGroup = hit.ids;
      current = {...current,moment:''};
      map.pickOwl('');
      keepAddress();
      return drawMode();
    }
    if (hit.kind === 'group') return showEntries(answer.entries.filter(e => e.places.some(i => hit.keys.includes(i))));
    if (hit.kind === 'area') return showEntries(answer.entries.filter(e => e.places.some(i => answer.places[i]?.geo === hit.geo)));
    if (hit.kind === 'quake' && hit.row) card.replaceChildren(mapQuake(hit.row));
    if (hit.kind === 'alert' && hit.row) card.replaceChildren(mapAlert(hit.row));
    if (hit.kind === 'power' && layers.power) card.replaceChildren(mapPower(hit.keys.map(k => layers.power.items[k]).filter(Boolean)));
  }
  function showEntries(list) {
    if (list.length === 1) return openEntry(list[0]);
    if (list.length) card.replaceChildren(mapGroup(list,answer,openEntry));
  }
  async function openEntry(entry) {
    current = {...current,story:entry.id};
    keepAddress();
    drawArcs();
    const options = {share,topic:view.topicOf(entry.tag),reactions,open:openEntry,pickName};
    card.replaceChildren(mapBreakdown(entry,null,answer,options));
    toSheet();
    try {
      const {story} = await api('story?id=' + path(entry.id) + (language() !== 'en' ? '&lang=' + language() : ''));
      if (current.story === entry.id) card.replaceChildren(mapBreakdown(entry,story,answer,options));
    } catch { /* the breakdown without its details */ }
  }
  // "Show on map": zoom to the entry's places (no closer than its least exact place allows) and open its card.
  function showEntry(entry) {
    const points = entry.places.map(i => answer.places[i]).filter(p => p && MAP_DRAWN.includes(p.level) && p.lat !== null);
    if (points.length) map.fit(points.map(p => [p.lat,p.lon]),Math.min(...points.map(p => mapZoomFor(p.level,p.inside))));
    openEntry(entry);
  }
  // Near me: the dot is exactly where the reader is, on their screen only; the view's middle (so the address, and any
  // shared link) is rounded to about a kilometer. Nothing about it is sent to LarkPoint.
  async function nearMe() {
    let spot;
    try { spot = await locate(); } catch { throw new Error(t('We couldn\'t get your location. Check that this site may use it.')); }
    map.setYou(spot.lat,spot.lon);
    map.setView({lat:Math.round(spot.lat * 100) / 100,lon:Math.round(spot.lon * 100) / 100,zoom:9});
    notify(t('Shown near you. Your location stays on this device.'));
  }
  // A story link (/map?story=123): its entry, looked for back to the story's own day if it's older than the dates.
  async function openStory(id) {
    let entry = answer.entries.find(e => (e.ids || [e.id]).includes(id));
    if (!entry) {
      try {
        const {story} = await api('story?id=' + path(id));
        if (story?.date && story.date < answer.from) {
          current = {...current,when:'range',from:story.date,to:today};
          await reload();
          entry = answer.entries.find(e => (e.ids || [e.id]).includes(id));
        }
      } catch { /* not a public story */ }
    }
    if (entry) showEntry(entry); else notify(t('We couldn\'t place this story on the map yet.'));
  }
  const loadShard = prefix => {
    if (!shards.has(prefix)) shards.set(prefix,fetch('/mapdata/places/' + prefix + '.json').then(r => (r.ok ? r.json() : [])).catch(() => []));
    return shards.get(prefix);
  };
  const placeLabel = r => r[0] + (r[1] && r[1] !== 'USA' ? ', ' + map.nameOf(r[1]) : '');
  async function suggest() {
    const q = view.placeText(search.value);
    if (q.length < 2) { suggestions.hidden = true; return; }
    const news = new Set(answer.places.map(p => view.placeText(p.name).split(', ')[0]));
    const rows = (await loadShard(view.shardOf(q))).filter(r => r[3] !== null && view.placeText(r[0]).startsWith(q))
      .sort((a,b) => (news.has(view.placeText(b[0])) - news.has(view.placeText(a[0]))) || b[6] - a[6]).slice(0,8);
    suggestions.replaceChildren(...(rows.length ? rows.map(r => block(el('li'),storyLang(button(placeLabel(r),() => goTo(r),'mapplace'))))
      : [el('li',t('No place by that name in our lists.'),'muted')]));
    suggestions.hidden = false;
  }
  function goTo(r) {
    map.setView({lat:r[3],lon:r[4],zoom:mapZoomFor(r[2],/^[A-Z]{2}$/.test(r[1]) ? 'US-' + r[1] : r[1])});
    map.highlight(r[5] || null);
    search.value = placeLabel(r);
    suggestions.hidden = true;
  }
  let typing = 0;
  search.addEventListener('input',() => { clearTimeout(typing); typing = setTimeout(suggest,150); });
  search.addEventListener('keydown',event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    suggestions.querySelector('button')?.click();
  });

  map.setStories(answer);
  if (current.topic) map.setTopic(current.topic);
  drawArcs();
  drawMode();
  // A shared link straight into Feathering the Nest: its chains come with the Power & money layer.
  if (current.mode === 'nest' || current.mode === 'early') powerOn().then(() => { if (current.mode === 'nest' || current.mode === 'early') { drawArcs(); drawMode(); } })
    .catch(() => { /* the list waits */ });
  // A link straight into Wise Old Owl (a place link on /history): its moments, and the one named.
  if (current.mode === 'owl') owlStart();
  drawList();
  drawCredits();
  drawAdmin();
  for (const name of current.layers) toggleLayer(name,true).catch(() => { /* the layer stays off */ });
  if (current.story) setTimeout(() => openStory(current.story),0);
  return page;
}
// ---- End of map
// ---- History (/history, history.js): a lasting timeline per country (Dec 19, 2026), USA first. The
// app draws it from /api/history: only the moments the owner approved in Review > History, in the reader's language
// once that translation is approved too, with the English one tap away. One place shows at a time: the USA, or the one in
// /history?country=<id>. /history?moment=<id> opens its place, marks it and scrolls to it (a ?, not a #: the app reads
// #something as one of its own views).
function historyDate(date) {
  const [y, m, d] = String(date).split('-').map(Number);
  if (!m) return String(y);
  return new Date(Date.UTC(y, m - 1, d || 1)).toLocaleDateString(locale(), d ? {year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC'}
    : {year: 'numeric', month: 'long', timeZone: 'UTC'});
}
function historyMoment(m, marked) {
  const item = el('li', null, 'moment' + (marked ? ' on' : ''));
  item.setAttribute('id', 'moment-' + m.id);
  // English shown to a reader in another language is marked English (storyLang); a translation is the page's language.
  const own = node => m.translated ? node : storyLang(node);
  const title = own(el('h3', m.title)), body = own(el('p', m.body, 'mtext')), place = own(link('📍 ' + m.place, '/map?mode=owl&moment=' + m.id, 'mplace'));
  let english = false;
  const toggle = m.translated && m.en && button(t('Show the English'), () => {
    english = !english;
    const shown = english ? m.en : m;
    title.textContent = shown.title;
    body.textContent = shown.body;
    place.textContent = '📍 ' + shown.place;
    for (const node of [title, body, place]) english ? node.setAttribute('lang', 'en') : node.removeAttribute('lang');
    toggle.textContent = english ? t('Show the translation') : t('Show the English');
  }, 'textbtn sm');
  const sources = el('p', null, 'small-print msources');
  sources.append(t('Sources:') + ' ');
  m.sources.forEach((s, i) => { if (i) sources.append(', '); sources.append(outLink(s.name, s.url)); });
  const pic = m.picture && block(el('figure', null, 'mpic'),
    // Its width and height save its space before it loads, so nothing below it jumps.
    Object.assign(el('img'), {src: '/history/img/' + m.picture.file, alt: m.picture.alt, width: m.picture.w, height: m.picture.h, loading: 'lazy', decoding: 'async'}),
    block(el('figcaption', null, 'small-print muted'), own(el('span', m.picture.credit)), ' · ', outLink(m.picture.license, m.picture.page)));
  return block(item, el('div', String(m.year), 'myear'),
    block(el('div', null, 'mcard'),
      block(el('div', null, 'mmeta'), el('span', historyDate(m.date), 'mdate'), place),
      title, pic, body,
      toggle && block(el('p', null, 'small-print trlabel'), el('span', t('Translated by Claude (an AI) from the English original.') + ' '), toggle),
      sources));
}
// Which place the page shows: the named moment's, the one asked for if it's open, or the USA.
const historyPlace = (data, {moment = '', country = ''} = {}) => [data.moments.find(m => m.id === moment)?.country,country].find(id => id && data.countries.some(c => c.live && c.id === id)) || 'usa';
function historyPage(data, {moment = '', country = ''} = {}) {
  const now = historyPlace(data,{moment,country}), moments = data.moments.filter(m => (m.country || 'usa') === now);
  const page = block(el('section', null, 'article history'), link(t('← News desk'), '#feed', 'crumb'), el('div', t('History'), 'eyebrow'),
    el('h1', t('How we got here'), 'storytitle'),
    el('p', t('Key moments behind today\'s news, each checked against official records.'), 'deck'));
  const countries = el('div', null, 'chips countries');
  countries.setAttribute('role', 'list');
  countries.setAttribute('aria-label', t('Countries'));
  for (const c of data.countries) {
    const chip = c.live ? link(t(c.label), c.id === 'usa' ? '/history' : '/history?country=' + c.id, 'chip country') : el('span', tf('{country} · coming later',{country:t(c.label)}), 'chip country later');
    if (c.id === now) chip.setAttribute('aria-current', 'page');
    const item = block(el('span'), chip);
    item.setAttribute('role', 'listitem');
    countries.append(item);
  }
  page.append(countries);
  if (!moments.length) {
    page.append(block(el('section', null, 'panel'), el('h2', t('Coming soon')), el('p', t('The first moments are being checked. Come back soon.'))));
    return page;
  }
  const centuryOf = m => Math.floor(m.year / 100) * 100;
  const centuries = [...new Set(moments.map(centuryOf))], heads = new Map();
  const jumps = block(el('nav', null, 'chips jumps'), ...centuries.map(c => button(tf('{century}s',{century:c}), () => heads.get(c)?.scrollIntoView({behavior: 'smooth', block: 'start'}), 'chip jump')));
  jumps.setAttribute('aria-label', t('Jump to a century'));
  const list = el('ol', null, 'timeline');
  for (const c of centuries) {
    const head = el('h2', tf('{century}s',{century:c}), 'century');
    head.setAttribute('id', 'century-' + c);
    heads.set(c, head);
    list.append(block(el('li', null, 'centuryrow'), head));
    for (const m of moments.filter(x => centuryOf(x) === c)) list.append(historyMoment(m, m.id === moment));
  }
  return block(page, jumps, list,
    el('p', t('Every moment is checked against its sources, and every picture is free to use, with its credit. Spotted a mistake? Send feedback.'), 'small-print muted'));
}
// Review > History (admin only; plain English like the rest of Review): every moment with its English and its three
// translations, each with its own state and buttons. Moments with anything waiting come first. Approve all sends every
// waiting English before the translations, so a translation never waits on its English.
const HISTORY_LANG_NAMES = {en:'English',es:'Spanish (U.S.)',pt:'Portuguese (Brazil)',zh:'Chinese (Simplified)'};
const HISTORY_STATES = {waiting:'Waiting',changed:'Changed since you decided',approved:'Approved',rejected:'Rejected'};
const historyOpen = state => state === 'waiting' || state === 'changed';
function historyReview(page, data) {
  if (!data.items.length) {
    page.append(block(el('section',null,'panel'),el('h2','No history moments yet'),el('p','When moments are added to a timeline (history/all.js), each one and its translations wait here for you.')));
    return;
  }
  const waiting = data.items.filter(x => Object.values(x.langs).some(historyOpen)), decided = data.items.filter(x => !waiting.includes(x));
  const keysOf = items => [...items.filter(x => historyOpen(x.langs.en)).map(x => x.id + ':en'),
    ...items.flatMap(x => Object.keys(x.langs).filter(l => l !== 'en' && historyOpen(x.langs[l])).map(l => x.id + ':' + l))];
  const approveAll = (items, where = '') => { const keys = keysOf(items); return keys.length > 1 && block(el('div',null,'actions'),button(`Approve all ${keys.length}${where}`,async () => {
    if (!confirm(`Approve all ${keys.length} waiting moments and translations${where}? Readers see them right away.`)) return;
    await decide(keys,'hiapprove');
  },'primary')); };
  const places = (data.countries || []).map(c => [c,waiting.filter(x => x.country === c.id)]).filter(([,items]) => items.length);
  block(page,el('h2',`Waiting for you (${waiting.length})`,'areahead'),approveAll(waiting));
  if (places.length > 1) for (const [c,items] of places) block(page,el('h2',`${c.label} (${items.length})`,'areahead'),approveAll(items,` for ${c.label}`),...items.map(historyRow));
  else page.append(...(waiting.length ? waiting.map(historyRow) : [el('p','Nothing waiting.','muted')]));
  if (decided.length) page.append(el('h2','Decided','areahead'),...decided.map(historyRow));
}
function historyRow(x) {
  const part = (lang, text) => {
    const state = x.langs[lang], key = x.id + ':' + lang, box = el('div',null,'historypart ' + state);
    box.setAttribute('data-key',key);
    box.setAttribute('lang',lang === 'en' ? 'en' : {es:'es-US',pt:'pt-BR',zh:'zh-Hans'}[lang]);
    return block(box,block(el('div',null,'rowhead'),el('span',HISTORY_STATES[state],'tag'),el('span',HISTORY_LANG_NAMES[lang],'meta')),
      el('h4',text.title),el('p',text.body),el('p',text.place,'small-print muted'),
      block(el('div',null,'actions'),
        state !== 'approved' && button(state === 'rejected' ? 'Approve after all' : 'Approve',() => decide([key],'hiapprove'),'primary'),
        state !== 'rejected' && button(state === 'approved' ? 'Take it down' : 'Reject',() => decide([key],'hireject'))));
  };
  const row = block(el('article',null,'panel historyrow' + (Object.values(x.langs).some(historyOpen) ? ' unread' : '')),
    block(el('div',null,'rowhead'),el('span',String(x.year),'tag'),el('span',`${x.date} · ${x.place} · roots: ${x.roots.join(', ') || 'none'}`,'meta')),
    el('h3',x.title),
    block(el('p',null,'small-print'),el('span','Sources: '),...x.sources.flatMap((src,i) => [i ? ', ' : '',outLink(src.name,src.url)]).filter(Boolean)),
    x.picture && el('p',`Picture: ${x.picture.file} · ${x.picture.credit} · ${x.picture.license}`,'small-print muted'),
    part('en',x),
    ...Object.keys(x.langs).filter(l => l !== 'en').map(l => part(l,x.tr[l])));
  row.setAttribute('data-moment',x.id);
  return row;
}
// Roots on a story page: up to 2 History moments the story's English words point to (history.js historyRoots), each a
// link to its card on the timeline.
function rootsPanel(roots) {
  if (!roots?.length) return null;
  const list = el('ul',null,'rootlist');
  for (const r of roots.slice(0,2)) list.append(block(el('li'),link(`${r.year} · ${r.title}`,'/history?moment=' + r.id,'rootlink')));
  return block(el('section',null,'panel roots'),el('h2',t('Roots')),el('p',t('From LarkPoint\'s history timeline: the background behind this story.'),'small-print muted'),list);
}
// ---- End of history
// ---- Supporters (Ko-fi tiers, supporters.js): each tier's own bird, the rainbow
// macaw, the account's Ko-fi section and the Ko-fi card. The tiers are the server's (a test keeps them the same).
const SUPPORT_TIERS = [
  {id:'duck',name:'Bronze Duck',price:0,bird:'duck'},{id:'lark5',name:'Lark-5 Starglider',price:5,bird:'lark'},
  {id:'swift10',name:'Swift-10 Comet Jet',price:10,bird:'swift'},{id:'falcon15',name:'Falcon-15 Orbiter',price:15,bird:'falcon'},
  {id:'eagle20',name:'Eagle-20 Starship',price:20,bird:'eagle'},{id:'macaw50',name:'Macaw-50 Aurora',price:50,bird:'macaw'}];
const HANGAR_PRICE = 10;   // The Hangar (below) opens at this tier
const LOG_PRICE = 15;      // the Flight Log (below) at this one
const CREW_PRICE = 20;     // and the Flight Crew (below) at this one
// The owner's own account (supporters.js ownerSupport): LarkPoint's phoenix, the admin's badge, with every tier's perks.
// It isn't a tier, so none of the lists of tiers show it.
const PHOENIX = {id:'phoenix',name:'Phoenix One Mothership',price:Infinity,bird:'phoenix'};
const tierOf = id => id === PHOENIX.id ? PHOENIX : SUPPORT_TIERS.find(x => x.id === id);
// Each bird as LarkPoint's own silhouette in a 24-unit box: a duck, LarkPoint's own lark, and four birds seen from above
// like small aircraft, all flying up and to the right. The tiers' pictures on Ko-fi use the same shapes.
const BIRD_ICONS = {
  duck:'M1.5 13.4C1.5 11 4 10.6 6.3 11.2c1.6.4 3.2.3 4.4-.4-.6-.9-.9-1.9-.9-3A5 5 0 0 1 14.8 2.8c2.6 0 4.6 1.8 5 4.2l3.2 1.2c.4.2.4.6 0 .8l-3.3 1.3c-.4 1.3-1 2.2-1.4 3.3-.2.6-.1 1.2-.1 1.9 0 3.7-3.4 5.7-8.2 5.7-5.1 0-8.5-3-8.5-7.8ZM16.3 6.2a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z',
  lark:'M0.5 3.6L12.7 9L20 2L22.8 2.5L23.5 4.2L21.9 4.6L17.8 12.9L14.5 14.6L5.8 22L10.6 13.5L4.2 10.1Z',
  swift:'M17.1 5.1Q17.9 6 16.8 7.9Q22.7 9.6 23.5 20.5Q20.5 13.7 14.8 12.4Q13.2 14.7 11.7 16L9.8 21.9Q9.5 19.1 9.8 16.8Q7.8 18.1 5.2 19L9.6 14.7Q10.2 12.8 11.5 10.4Q7.9 5.9 0.5 6.1Q10.6 2.1 14.7 6.6Q16 4.8 17.1 5.1Z',
  falcon:'M16.8 5.2Q17.7 6 16.7 7.8Q16.8 8.7 17.8 9.1L21.9 9.2Q23.5 13.2 21.4 21Q20.3 16.5 17.9 14.7Q15.8 13.4 13.9 13.7L11.5 16.6L9.3 21.6Q7.9 21.5 6.9 20.9Q6 20.3 5.3 19.1L8.8 14.9L10.3 11.4Q9.8 9.7 7.7 8.3Q5.1 7 0.5 7.9Q6.6 2.6 10.9 2.4L12.8 5.9Q13.6 6.7 14.4 6.3Q15.6 4.7 16.8 5.2Z',
  eagle:'M14.6 5.6Q15.7 6.5 14.6 8.4Q14.7 9.6 16.4 10.1Q20 10.3 21.9 12.7L23.5 14.2L21.8 14.3L22.7 16.2L20.9 15.6L21.4 17.8L19.7 16.6L19.6 18.8L18.1 17.2Q14.8 15.4 11.6 14.8L9.5 17.2L9.4 22.6L8 21.9L7 22.5L6.3 21.4L4.7 21.4L4 20L2.7 19.8L2.9 18.7L1.6 17.7L6.4 15.3L7.7 12.4Q5.7 9.7 2.7 7.5L0.5 6.9L2.5 5.8L0.6 4.8L2.8 4.3L1.5 2.9L3.6 3L2.9 1.4L5 2.1Q8 2.9 9.8 6Q11 7.3 12.1 6.8Q13.3 5 14.6 5.6Z',
  macaw:'M15.9 3Q17 4 15.8 5.9Q15.8 7.4 17.6 7.8Q21.8 9.4 22.5 15.8L21 14.9L20.5 16.6L19.2 15.2L18.3 16.9L17.1 14.9Q14.9 13.1 12.1 12.9L9.9 15.4L8.5 19.6L7.9 18.2L4.3 23.5L5.4 19.7L2.6 22.4L5.8 16.8L4.2 16.9L7.4 13.8L8.7 10.7Q7.2 8.3 4.6 7.2L2.4 6.9L3.5 5.4L1.6 4.8L3 3.6L1.5 2.6Q7.6 0.5 10.8 3.5Q11.9 5 13.3 4.3Q14.5 2.4 15.9 3Z'};
// The phoenix in parts, each with its own color, so its tail is a rainbow: five plumes, then the purple body over them.
const PHOENIX_PARTS = [
  ['p1','#ff6b6b','M10.2 13.5Q7.5 13.5 5.4 13.4Q3.5 13.1 2.2 13.2Q3.2 15.3 5.4 15.3Q7.6 14.7 10.3 14.1Z'],
  ['p5','#5cc8ff','M10 13.9Q10.6 16.5 11 18.6Q11.7 20.4 14.3 20.8Q14 20 12.8 18.1Q11.8 16.1 10.5 13.7Z'],
  ['p2','#ffb35c','M10.1 13.6Q7.1 15 4.8 15.9Q2.5 16.7 1.4 17.7Q3.2 19 5.6 17.7Q7.8 16.1 10.4 14.1Z'],
  ['p4','#6be37a','M9.9 13.8Q9.4 17 8.7 19.5Q8.5 21.8 10.6 23.5Q10.9 22.6 10.7 19.8Q10.6 17.1 10.5 13.8Z'],
  ['p3','#ffe45c','M10 13.7Q7.8 16.5 6 18.7Q4.5 20.7 4.6 22.8Q6.1 22.5 7.6 19.9Q8.9 17.2 10.5 14Z'],
  ['body','#b48cff','M15.8 4.9L15.3 6.5L16.6 6L15.5 7.4Q15.3 8.1 14.6 8.8Q14.5 9.8 16 9.9Q19.2 10.5 22.6 8.9Q22.2 11.1 20.9 12L22.4 12.1Q21.3 13.6 19.6 13.7L20.7 14.1Q19.2 15.2 17.5 14.3L18.1 15.1Q15.8 15.3 14.1 13.6Q12.9 12.8 11.9 13.7L10.4 15.2L9.2 15.4L8.9 14.3L9.6 12.3Q10 11 8.7 10.2Q6.5 9.5 5.6 7.4L6.6 7.5Q5.1 6.4 5.4 4.5L6.2 5.3Q5.6 3.8 6.4 2.1L7.2 3.4Q7.5 1.9 9.2 0.5Q9.3 4.3 11.2 6.9Q12 8.2 12.8 7.7Q13.1 6.7 13.7 6.3L14.5 4.7L14.5 6L15.8 4.9Z']];
// The macaw's wardrobe (a Ko-fi perk for Macaw-50): drawn over the macaw in the same box, each part with its color.
// Which one it wears follows the reader's own calendar, so there's nothing to choose or store.
const dot = (x, y, r) => `M${+(x - r).toFixed(2)} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const OUTFITS = {
  scarf:[['M12.4 5.6Q11.9 8.4 9.1 10.6L10.5 12.7Q13.6 10.3 14.4 6.9Z','#e5383b'],['M14.3 6.9Q14.7 9.7 13 12.1L15.3 12.9Q17 10.1 16.2 7.7Z','#e5383b'],
    ['M10.6 9.3L12.1 11.3L11.3 12L9.8 10.1ZM14.1 10.2L16.4 11.1L16 12.1L13.6 11.2ZM11.8 7.7L13.7 9L13.2 9.9L11.2 8.4ZM14.5 8.3L16.6 8.9L16.6 9.9L14.5 9.2Z','#fff'],
    ['M12.8 3.5Q15.5 4.4 17.2 6.3Q17.2 7.7 16 8.3Q13.5 7.2 11.5 5.4Q11.6 4 12.8 3.5Z','#e5383b'],['M13.7 3.9L14.8 4.5L13.4 6.9L12.4 6.2ZM15.7 5.1L16.6 5.8L15.4 8L14.4 7.5Z','#fff']],
  flower:[[[[17,1],[18.9,2.4],[18.2,4.6],[15.8,4.6],[15.1,2.4]].map(([x,y]) => dot(x,y,1.5)).join(''),'#ff7eb6'],[dot(17,3,1.4),'#ffd84d']],
  shades:[['M12.5 .6L15.8 2.7Q13.6 6 12 5Q10.4 3.9 12.5 .6ZM16.4 3L19.6 5.1Q17.4 8.5 15.8 7.5Q14.2 6.4 16.4 3ZM15.4 2.4L16.7 3.3L16.1 4.2L14.8 3.3Z','#ffd84d'],
    ['M12.7 1.4L15 2.9Q13.5 5.2 12.3 4.5Q11.2 3.7 12.7 1.4ZM16.5 3.9L18.8 5.3Q17.2 7.7 16.1 6.9Q15 6.2 16.5 3.9Z','#23203f'],['M12.9 2L13.5 2.4L12.4 3.1L12.2 2.5ZM16.7 4.5L17.3 4.8L16.1 5.5L16 5Z','#fff']],
  goggles:[['M11.7 3.9L12.6 2.5L18.9 6.5L18 7.9Z','#8a5a2b'],[dot(13.7,3,2.15) + dot(17.2,5.4,2.15),'#d99a2b'],[dot(13.7,3,1.3) + dot(17.2,5.4,1.3),'#c9f1ff']],
  witch:[['M10.9 .7Q12 1 13.1 1.9L20.9 .1L18 6.2Q18.9 7.5 19.1 8.8Q17.2 8.7 13.9 5.9Q10.9 3 10.9 .7Z','#8a5cf0'],['M13.6 2.3L15 1.6L18.1 5.2L17.6 6.4Q15.2 4.9 13.6 2.3Z','#ff9a2e']],
  party:[['M13 2.5L20.6 .3L17.6 6.6Q14.8 5.4 13 2.5Z','#8a5cf0'],['M15 1.9L16.6 1.5L18.7 4.3L18 5.8Z','#ffd84d'],[dot(20.4,.9,1.4),'#ff7eb6']]};
// The owner's phoenix wears them too. Its head is smaller and lower than the macaw's, so each one is moved and sized to
// it, and its hats are orange: purple wouldn't show on a purple bird.
const PHOENIX_FIT = {scarf:'translate(.65 3) scale(.9)',flower:'translate(-.4 3.5) scale(.8)',shades:'translate(2.4 3.3) scale(.78)',
  goggles:'translate(2.9 3.1) scale(.78)',witch:'translate(2.6 2) scale(.82)',party:'translate(2 2.3) scale(.85)'};
const PHOENIX_DYE = {'#8a5cf0':'#ff7a3d','#ff9a2e':'#4b2fb3'};
function outfitNow(today = new Date()) {
  const month = today.getMonth() + 1, day = today.getDate();
  if (month === 10 && day >= 25) return 'witch';
  if ((month === 12 && day === 31) || (month === 1 && day === 1)) return 'party';
  return month === 12 || month <= 2 ? 'scarf' : month <= 5 ? 'flower' : month <= 8 ? 'shades' : 'goggles';
}
// A bird's shapes. The badges take their colors from style.css; pictures (the boarding pass, The Hangar) give one here. The
// macaw and the phoenix come dressed.
const birdShapes = (bird, fill, more, outfit = outfitNow()) => bird === 'phoenix'
  ? [...PHOENIX_PARTS.map(([part,color,d]) => svgEl('path',{d,fill:color,...more,class:`ph-${part}`})),
    ...OUTFITS[outfit].map(([d,color]) => svgEl('path',{d,fill:PHOENIX_DYE[color] || color,...more,transform:PHOENIX_FIT[outfit]}))]
  : [svgEl('path',{d:BIRD_ICONS[bird],'fill-rule':'evenodd',...(fill ? {fill} : {}),...more}),...(bird === 'macaw' ? OUTFITS[outfit].map(([d,color]) => svgEl('path',{d,fill:color,...more})) : [])];
// Feathers (a Ko-fi perk): one for every 3 months of support in all. Four become one gold plume.
const FEATHER = 'M22 2C13.6 2 7.4 5.8 5.6 12.4C5 14.5 4.9 16.4 5.2 18L2.2 22.2L3.7 23.2L6.7 19.2C9.6 19.4 12 18.8 14.1 17.5L11.6 15.9L16.2 15.8C17.8 14.2 19 12.4 19.9 10.3L16.7 9.6L20.7 8.2C21.6 6 22 4 22 2ZM7.3 16.4L17 6L18.3 7.2L8.7 17.7Z';
// A tier's bird as a small badge with its feathers (next to a commenter's name, in the account), named for screen readers.
// The admin's phoenix also says so in a word, because a phone shows nothing on hover.
function birdBadge(bird, {big = false, feathers = 0} = {}) {
  const admin = bird === PHOENIX.bird, tier = admin ? PHOENIX : SUPPORT_TIERS.find(x => x.bird === bird);
  if (!tier) return null;
  const badge = el('span',null,'birdbadge bird-' + bird + (bird === 'macaw' ? ' dance' : '') + (big ? ' big' : ''));
  const label = admin ? t('LarkPoint\'s admin') : feathers ? tf(feathers === 1 ? '{tier} supporter with 1 feather' : '{tier} supporter with {n} feathers',{tier:tier.name,n:feathers}) : tf('{tier} supporter',{tier:tier.name});
  badge.setAttribute('role','img');
  badge.setAttribute('aria-label',label);
  badge.title = label;
  const icon = (shapes, cls) => {
    const svg = svgEl('svg',{viewBox:'0 0 24 24','aria-hidden':'true',focusable:'false',...(cls ? {class:cls} : {})});
    svg.append(...shapes);
    return svg;
  };
  const feather = cls => icon([svgEl('path',{d:FEATHER,'fill-rule':'evenodd'})],cls);
  badge.append(icon(birdShapes(bird)));
  for (let i = 0; i < Math.min(3,Math.floor(feathers / 4)); i++) badge.append(feather('feather plume'));
  for (let i = 0; i < feathers % 4; i++) badge.append(feather('feather'));
  if (admin && !big) badge.append(el('span',t('Admin'),'adminword'));
  return badge;
}
// The rainbow macaw (Macaw-50 Aurora), or the owner's phoenix: a short dance by the reaction buttons after they react.
// Reactions are private, so only they see it; their comments and replies show the bird to everyone.
function birdDance(bar, bird) {
  const dancer = birdBadge(bird,{big:true});
  dancer.className += bird === 'macaw' ? ' dancer' : ' dance dancer';
  bar.append(dancer);
  setTimeout(() => dancer.remove(),2400);
  return dancer;
}
const supportDay = unix => new Date(unix * 1000).toLocaleDateString(locale(),{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'});
// Space skins (a Ko-fi perk): the site's colors, picked in Account and kept in this browser, like the theme. theme.js puts
// one on before the page draws. "sky" follows the clock.
const SKIN_KEY = 'lark-skin';
const SKINS = {none:'Original',nebula:'Nebula',aurora:'Aurora',deep:'Deep Orbit',sky:'Follow the sky'};
function savedSkin() {
  try { const id = localStorage.getItem(SKIN_KEY); return Object.keys(SKINS).includes(id) ? id : 'none'; } catch { return 'none'; }
}
function setSkin(id) {
  try { if (id === 'none') localStorage.removeItem(SKIN_KEY); else localStorage.setItem(SKIN_KEY,id); } catch { /* this visit only */ }
  window.larkSkin?.(id);
}
// The skin goes when the membership ends or the reader signs out. A check that failed (support is null) changes nothing.
// While the owner tries out the site as a reader without a tier, their own skin is only set aside.
function keepSkin() {
  if (support?.preview && !support.tier) window.larkSkin?.('none');
  else if (savedSkin() !== 'none' && (!identity.user || (support && !support.tier))) setSkin('none');
}
function skinPicker() {
  const row = el('div',null,'chips skins'), chips = [];
  row.setAttribute('role','group');
  row.setAttribute('aria-label',t('Space skin'));
  for (const [id,name] of Object.entries(SKINS)) {
    const chip = button(t(name),() => { setSkin(id); for (const c of chips) c.setAttribute('aria-pressed',String(c === chip)); },'chip');
    chip.setAttribute('aria-pressed',String(id === savedSkin()));
    chips.push(chip);
  }
  row.append(...chips);
  return row;
}
// The boarding pass (a Ko-fi perk): a card with the supporter's bird, drawn here in their own browser, to save as a picture.
const PASS_COLORS = {lark:'#9ed6ff',swift:'#7ff0c4',falcon:'#ffc75f',eagle:'#ff8fd1',macaw:'url(#pass-rainbow)',phoenix:'#c9a7ff'};
const PASS_STARS = [[64,196],[150,250],[404,204],[452,330],[58,470],[430,560],[356,612],[118,600],[1120,240],[1040,420],[1150,560],[820,610],[960,186],[560,628],[1088,700],[236,186]];
function boardingPass(status, name) {
  const tier = tierOf(status.tier), color = PASS_COLORS[tier.bird], serif = 'Georgia,"Times New Roman",serif', sans = 'Arial,sans-serif';
  const since = new Date(status.since * 1000).toLocaleDateString(locale(),{year:'numeric',month:'long',timeZone:'UTC'});
  const svg = svgEl('svg',{viewBox:'0 0 1200 800',class:'boardingpass',role:'img',
    'aria-label':tf('Boarding pass for {name}: {tier}, flying since {date}. Months: {n}. Feathers: {f}.',{name:name,tier:tier.name,date:since,n:status.months,f:status.feathers})});
  const defs = svgEl('defs'), fade = (id, stops, more) => { const g = svgEl('linearGradient',{id,x1:0,y1:0,x2:1,y2:1,...more}); for (const [offset,stop] of stops) g.append(svgEl('stop',{offset,'stop-color':stop})); defs.append(g); };
  fade('pass-sky',[[0,'#2c2459'],[.6,'#15142e'],[1,'#0a0b18']]);
  fade('pass-rainbow',[[.04,'#ff4d4d'],[.25,'#ff8a3d'],[.38,'#ffdf45'],[.5,'#4fd46a'],[.68,'#3fb4ff'],[.95,'#a877ff']],{x1:1,x2:0});
  const words = (x, y, size, fill, text, font = serif) => { const node = svgEl('text',{x,y,fill,'font-size':size,'font-family':font,...(font === sans ? {'font-weight':700,'letter-spacing':2} : {})}); node.textContent = String(text); return node; };
  const field = (x, y, label, value, size) => [words(x,y,32,'#c9baff',label,sans),words(x,y + size + 10,size,'#fff',value)];
  svg.append(defs,svgEl('rect',{width:1200,height:800,rx:44,fill:'url(#pass-sky)'}),
    ...PASS_STARS.map(([cx,cy],i) => svgEl('circle',{cx,cy,r:1.6 + i % 3,fill:'#fff',opacity:.35 + (i % 4) * .15})),
    svgEl('rect',{width:1200,height:132,fill:'#0a0b18',opacity:.45}),words(64,86,42,'#fff','LARKPOINT',sans),
    words(470,92,58,color.startsWith('#') ? color : '#e7dfff',t('Boarding pass')),
    svgEl('circle',{cx:250,cy:392,r:188,fill:'none',stroke:'#c9baff','stroke-width':3,'stroke-dasharray':'4 14',opacity:.5}));
  const bird = svgEl('g',{transform:'translate(94 236) scale(13)'});
  bird.append(...birdShapes(tier.bird,color));
  svg.append(bird,...field(520,212,t('Passenger'),name,Math.min(72,Math.floor(1180 / Math.max(1,name.length)))),...field(520,358,t('Craft'),tier.name,60),...field(520,490,t('Flying since'),since,54),
    svgEl('line',{x1:40,y1:640,x2:1160,y2:640,stroke:'#c9baff','stroke-width':4,'stroke-dasharray':'2 18','stroke-linecap':'round',opacity:.7}),
    ...field(72,694,t('Months'),status.months,54),...field(400,694,t('Feathers'),status.feathers,54),...field(728,694,t('Seat'),status.owner ? 'The captain\'s perch' : t('Window, of course'),44));
  return svg;
}
// The pass as a PNG download, made in the browser: nothing is sent anywhere.
async function savePass(svg) {
  const copy = svg.cloneNode(true), picture = new Image(), canvas = Object.assign(document.createElement('canvas'),{width:1200,height:800});
  copy.setAttribute('width','1200');
  copy.setAttribute('height','800');
  picture.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  await picture.decode();
  canvas.getContext('2d').drawImage(picture,0,0,1200,800);
  Object.assign(document.createElement('a'),{href:canvas.toDataURL('image/png'),download:'larkpoint-boarding-pass.png'}).click();
}
// The account dialog's Ko-fi section: a linked supporter's bird, tier and date (or their Bronze Duck) and whether their
// bird shows on comments; a monthly member's months, space skins and boarding pass; or, for anyone else, the form that
// links the email they used on Ko-fi. A perk someone doesn't have isn't mentioned. The owner's account has its phoenix and
// every perk (in plain English, like Review).
function supporterSection(status, {onChange}) {
  const mine = Boolean(status?.owner), tier = tierOf(status?.tier);
  const box = block(el('section',null,'supporterbox'),el('h3',mine ? 'Your phoenix' : t('Ko-fi supporter')));
  if (status?.preview) box.append(block(el('p',null,'small-print muted'),el('span',`Preview of ${tier ? tier.name : 'a reader without a tier'}: only you see it, in this tab. `),button('Stop the preview',() => setPreview(''),'textbtn sm')));
  if (status?.linked || mine) {
    const show = Object.assign(el('input'),{type:'checkbox',checked:status.showBird !== false,disabled:Boolean(status.preview)});
    show.addEventListener('change',async () => {
      try { onChange(await api('kofi-link',{action:'showbird',show:show.checked})); }
      catch (error) { show.checked = !show.checked; notify(error.message); }
    });
    box.append(block(el('p',null,'supporterline'),birdBadge(status.bird,{big:true,feathers:tier ? status.feathers || 0 : 0}),
      el('span',mine ? `${tier.name}: every perk is on, no Ko-fi needed. You run this sky.` : tier ? tf('{tier}, until {date}',{tier:tier.name,date:supportDay(status.until)}) : t('Bronze Duck: thank you for giving!'))));
    if (tier && !mine) box.append(el('p',tf('Months of support: {n} · Feathers: {f}',{n:status.months,f:status.feathers}),'small-print muted'));
    box.append(block(el('label',null,'kofishow'),show,el('span',mine ? 'Show my phoenix and "Admin" by my name on comments' : t('Show my bird by my name on comments'))));
    if (tier) {
      const pass = boardingPass(status,identity.user?.username || ''), hangarLink = link(t('Open The Hangar'),'#hangar','btn sm'), logLink = link(t('Flight Log'),'#log','btn sm'), crewLink = link(t('Flight Crew'),'#crew','btn sm');
      for (const way of [hangarLink,logLink,crewLink]) way.addEventListener('click',() => dialog.close());
      box.append(el('p',t('Space skin'),'kofihead'),skinPicker(),
        block(el('details',null,'passbox'),el('summary',t('Boarding pass')),pass,button(t('Save as a picture'),() => savePass(pass),'btn sm')));
      block(box,tier.price >= HANGAR_PRICE && block(el('div',null,'actions'),hangarLink,tier.price >= LOG_PRICE && logLink,tier.price >= CREW_PRICE && crewLink));
    }
    if (!status.preview && !mine) box.append(button(t('Unlink Ko-fi'),async () => { onChange(await api('kofi-link',{action:'unlink'})); notify(t('Ko-fi unlinked.')); },'textbtn sm'));
    return box;
  }
  const input = Object.assign(el('input'),{type:'email',autocomplete:'email',maxLength:254,id:'kofi-email'});
  const linkIt = button(t('Link Ko-fi'),async () => {
    try { onChange(await api('kofi-link',{action:'link',email:input.value})); notify(t('Linked. Thank you!')); }
    catch (error) { notify(error.message); }
  },'btn');
  linkIt.disabled = Boolean(status?.preview);   // it would link the owner's real account
  box.append(el('p',t('Joined or gave on Ko-fi? Link it here to get your bird and perks. LarkPoint keeps only a scrambled fingerprint of the email, never the email itself.'),'small-print muted'),
    block(el('label',null,'kofilabel'),el('span',t('The email you used on Ko-fi')),input),linkIt);
  return box;
}
// The Ko-fi card: LarkPoint's own (Ko-fi's script would load from Ko-fi for every visitor), beside the news on wide
// screens and after the stories on phones, never a popup. Never for a monthly member, nor for 30 days after a
// linked gift (support.cardHidden), nor for 30 days after "Hide for now" (this browser only).
const KOFI_HIDE_KEY = 'lark-kofi-hide';
function kofiCard() {
  let hiddenUntil = 0;
  try { hiddenUntil = Number(localStorage.getItem(KOFI_HIDE_KEY) || 0); } catch { /* shown */ }
  if (support?.cardHidden || hiddenUntil > Date.now()) return null;
  const card = block(el('aside',null,'koficard'),el('p',t('Wanna support?'),'eyebrow'),el('h2',t('Keep LarkPoint flying')),
    el('p',t('LarkPoint stays free for everyone. Monthly supporters on Ko-fi get no ads and their own bird.'),'small-print'),
    block(el('p',null,'kofibirds'),...SUPPORT_TIERS.filter(x => x.price > 0).map(x => birdBadge(x.bird))),
    block(el('div',null,'actions'),outLink(t('Open Ko-fi'),KOFI_URL,'btn primary'),link(t('Tiers and perks'),'#support','textbtn sm')),
    button(t('Already a supporter? Link your account'),() => showAccount(identity.user ? 'account' : 'login'),'textbtn sm'),
    button(t('Hide for now'),() => {
      try { localStorage.setItem(KOFI_HIDE_KEY,String(Date.now() + 30 * 86400e3)); } catch { /* hidden on this page only */ }
      card.remove();
    },'textbtn sm kofihide'));
  card.setAttribute('aria-label',t('Support LarkPoint on Ko-fi'));
  return card;
}
// The support page's tiers (under the Wanna support? page): every tier with its bird, price and perks, in step with the
// owner's tier forms on Ko-fi. Every perk listed here works. A guest signs in to link; a signed-in reader links right here.
const TIER_PERKS = {
  duck:'A Bronze Duck badge by your name, if you link an account.',
  lark5:'No ads on LarkPoint, no Ko-fi card, the Lark badge by your name on comments, space skins for the site, a boarding pass card with your bird, and a feather for every 3 months.',
  swift10:'The Swift badge by your name on comments, and The Hangar, where new tools land first: Flight Plans open your saved views of the news desk in one tap, and Radar shows when names you follow are in new stories.',
  falcon15:'The Falcon badge by your name on comments, and the Flight Log: notes from behind the scenes, opinion pieces (always labeled Opinion), Black Box looks at how a story was checked, and Ask the Captain, where the editor answers your questions.',
  eagle20:'The Eagle badge by your name on comments, a monthly vote on a topic to dig into, and your own named star on the Flight Crew wall, if you want one.',
  macaw50:'The rainbow macaw, dancing by your comments and reactions in a new outfit every season.'};
// The macaw in each of its outfits, on the support page: only a picture, because the perk says it in words.
function wardrobe() {
  const row = el('p',null,'wardrobe');
  row.setAttribute('aria-hidden','true');
  for (const outfit of Object.keys(OUTFITS)) {
    const svg = svgEl('svg',{viewBox:'0 -1 24 25',focusable:'false',class:'bird-macaw'});
    svg.append(...birdShapes('macaw','currentColor',{},outfit));
    row.append(svg);
  }
  return row;
}
function supportTiers() {
  const list = el('ol',null,'tierlist');
  for (const tier of SUPPORT_TIERS) list.append(block(el('li',null,'tierrow'),birdBadge(tier.bird,{big:true}),
    block(el('div',null,'tiertext'),el('h3',tier.name),el('p',tier.price ? tf('${n} a month',{n:tier.price}) : t('One-time gift'),'tierprice'),
      el('p',t(TIER_PERKS[tier.id]),'tierperk'),tier.id === 'falcon15' && link(t('See the Flight Log'),'#log','textbtn sm'),
      tier.id === 'eagle20' && link(t('See the Flight Crew wall'),'#crew','textbtn sm'),tier.id === 'macaw50' && wardrobe())));
  const linkBox = identity.user ? supporterSection(support,{onChange:status => { support = status; keepSkin(); render(); }})
    : block(el('div',null,'actions'),button(t('Sign in to link your Ko-fi'),() => showAccount('login'),'btn'));
  return block(el('section',null,'article supporttiers'),el('h2',t('Supporter tiers')),
    el('p',t('Monthly tiers include everything in the cheaper ones. Join on Ko-fi with the Support LarkPoint button above, then link the email you used there.'),'muted'),
    list,linkBox);
}
// The owner's preview: the site as a supporter of any monthly tier, or a reader without one, sees it. It's in this tab only (sessionStorage), works
// only while admin access is unlocked, and nothing about it reaches the server or anyone else.
const PREVIEW_KEY = 'lark-preview-tier';
function previewed(status) {
  if (!identity.admin) return status;
  let id = null;
  try { id = sessionStorage.getItem(PREVIEW_KEY); } catch { /* no preview */ }
  if (id === 'reader') return {tier:null,bird:null,bronze:false,until:0,cardHidden:false,linked:false,showBird:true,months:0,since:0,feathers:0,preview:true};
  const tier = SUPPORT_TIERS.find(x => x.price > 0 && x.id === id);
  if (!tier) return status;
  const first = new Date();   // 7 months of support, this one included
  first.setUTCDate(15);
  first.setUTCMonth(first.getUTCMonth() - 6);
  return {tier:tier.id,bird:tier.bird,bronze:true,until:Math.floor(Date.now() / 1000) + 30 * 86400,cardHidden:true,linked:true,showBird:true,months:7,since:Math.floor(first / 1000),feathers:2,preview:true};
}
// The reader's Ko-fi support, or the tier being tried out, and the skin that goes with it.
async function loadSupport() {
  support = previewed(identity.user ? await api('kofi-link').catch(() => null) : null);
  keepSkin();
}
async function setPreview(id) {
  try { if (id) sessionStorage.setItem(PREVIEW_KEY,id); else sessionStorage.removeItem(PREVIEW_KEY); }
  catch { return notify('This browser couldn\'t keep the preview. Its storage may be full or turned off.'); }
  await loadSupport();
  window.larkSkin?.(support?.tier ? savedSkin() : 'none');
  if (dialog.open) dialog.close();
  await render();
}
function previewPicker() {
  const pick = el('select');
  for (const x of [{id:'',name:'Off'},{id:'reader',name:'A reader without a tier'},...SUPPORT_TIERS.filter(y => y.price > 0)])
    pick.append(Object.assign(el('option',x.name),{value:x.id,selected:x.id === (support?.preview ? support.tier || 'reader' : '')}));
  return block(newPanel('See the site as someone else','Your own account has every perk, so here you can see what others get: a reader without a tier, with the Ko-fi card, or any tier: the skins and boarding pass in Account, The Hangar in the More menu and on the news desk, the Flight Log and the Flight Crew in the More menu, the macaw after you react. It\'s only in this tab, only while admin access is unlocked, and nobody else sees it. Birds by your name on comments aren\'t part of it, because everyone would see those. Off is your own view again.'),
    block(el('div',null,'form'),block(el('label',null,'sortlabel'),el('span','See it as'),pick),block(el('div',null,'actions'),button('Save the preview',async () => {
      await setPreview(pick.value);
      notify(!pick.value ? 'The preview is off.' : `You now see LarkPoint as ${pick.value === 'reader' ? 'a reader without a tier' : `a ${tierOf(pick.value).name} supporter`}, in this tab.`);
    },'primary'))));
}
// Review > Supporters (admin only; plain English like the rest of Review): whether Ko-fi's notices are set up, members
// by tier, the linked accounts (with Unlink, for a mistaken or disputed link) and the latest notices (never an email).
function supportersReview(page, data) {
  page.append(data.ready && data.recent?.length ? el('p','Ko-fi notices are arriving: each payment shows below as it happens.','muted')
    : data.ready ? block(newPanelLite('Last steps: connect Ko-fi'),
      el('p','1. On Ko-fi\'s Webhooks page, set the webhook address to https://larkpointnews.com/api/kofi.'),
      el('p','2. From the same page, send Ko-fi\'s test for a single donation. Then choose Check again under "Latest Ko-fi notices" below: it should be there within a minute.'),
      el('p','3. Then turn on "Publish tier" for each membership on Ko-fi.'))
    : block(newPanelLite('Set up Ko-fi notices'),
      el('p','Copy the verification token from Ko-fi\'s Webhooks page and save it in Cloudflare as a secret named KOFI_VERIFICATION_TOKEN (Workers & Pages, the site, Settings, Variables and Secrets). Never paste it in a chat. Until then, LarkPoint turns Ko-fi\'s notices away. The next steps show here once it\'s saved.')));
  if (data.refused) page.append(block(newPanelLite('A Ko-fi notice was turned away'),
    el('p',`On ${when(data.refused)} a notice came with a token that isn't the one saved in Cloudflare, so LarkPoint didn't count it. Copy the token from Ko-fi's Webhooks page again and save it in Cloudflare as KOFI_VERIFICATION_TOKEN, then send another test.`)));
  const due = [data.due?.log && 'a new entry in the Flight Log', data.due?.vote && 'a Flight Crew vote'].filter(Boolean);
  if (due.length) page.append(block(newPanelLite('Due this month'),el('p',`Somebody's membership includes ${due.join(' and ')}, and the last one was more than 30 days ago, or there hasn't been one yet.`)));
  if (data.log) page.append(logSpot(data));
  if (data.crew) page.append(crewSpot(data));
  page.append(previewPicker());
  page.append(el('h2','Members now','areahead'),
    block(el('p',null,'small-print'),...SUPPORT_TIERS.filter(x => x.price > 0).map(x => el('span',`${x.name}: ${data.members?.[x.id] ?? 0}   `))));
  page.append(el('h2','Linked accounts','areahead'));
  if (!data.linked?.length) page.append(el('p','No supporters linked yet.','muted'));
  for (const x of data.linked || []) {
    const tier = SUPPORT_TIERS.find(y => y.id === x.tier);
    const row = block(el('article',null,'panel note'),block(el('div',null,'rowhead'),birdBadge(x.bird),el('strong',x.username),
      el('span',tier ? `${tier.name}, until ${supportDay(x.until)}` : 'Bronze Duck (no active membership)','meta')),
      block(el('div',null,'actions'),button('Unlink',async () => {
        if (!confirm(`Unlink Ko-fi from ${x.username}? Their perks stop until they link again.`)) return;
        await api('review',{action:'supunlink',username:x.username});
        await render();
      },'textbtn sm')));
    row.setAttribute('data-user',x.username);
    page.append(row);
  }
  page.append(el('h2','Latest Ko-fi notices','areahead'),button('Check again',() => render(),'textbtn sm'));
  if (!data.recent?.length) page.append(el('p',data.refused ? 'None saved yet.' : 'Nothing from Ko-fi has reached LarkPoint yet.','muted'));
  for (const r of data.recent || []) page.append(el('p',`${when(r.paid_at)} · ${r.kind} · ${SUPPORT_TIERS.find(y => y.id === r.tier)?.name || r.tier} · $${r.amount} ${r.currency} · ${r.linked ? 'linked' : 'not linked yet'}`,'small-print'));
}
const newPanelLite = title => block(el('section',null,'panel'),el('h2',title));
// ---- End of supporters
// ---- The Flight Crew (#crew; a Ko-fi perk for Eagle-20 and up): the monthly vote and the
// wall. The page and the editor's part of Review → Supporters are in public/crew.js, loaded when one of them is opened.
const inCrew = () => tierOf(support?.tier)?.price >= CREW_PRICE;
const crewTools = () => ({el,block,button,link,svgEl,newPanel,t,tf,api,notify,render,day:supportDay,birdBadge,birdShapes,storyHref,storyLang,confirm:question => confirm(question),
  preview:Boolean(support?.preview),username:identity.user?.username || '',width:main.clientWidth || window.innerWidth,voted:() => { if (support) support.vote = null; }});
// The page's data as the tier being tried out would get it (previewed): no star or vote of its own yet.
const crewSeen = data => support?.preview ? {...data,poll:data.poll && {...data.poll,mine:undefined},stars:data.stars.map(({mine,...s}) => s),you:{crew:inCrew(),owner:false,star:null}} : data;
// Review → Supporters, under the members: the vote and the stars waiting for a look.
function crewSpot(data) {
  const spot = el('div',null,'crewspot');
  import('/crew.js').then(({crewPanels}) => spot.replaceWith(...crewPanels(data.crew,crewTools())),() => spot.append(el('p','The Flight Crew part didn\'t load. Reload the page to try again.','muted')));
  return spot;
}
// A line on the news desk while a crew vote is open (GET /api/kofi-link says which one), until they vote or choose Not
// now. That's kept in this browser, by vote, so the next one shows again.
const CREW_LATER_KEY = 'lark-crew-later';
function crewStrip() {
  let later = null;
  try { later = localStorage.getItem(CREW_LATER_KEY); } catch { /* shown */ }
  if (!support?.vote || later === String(support.vote)) return null;
  const strip = el('p',null,'crewstrip');
  return block(strip,el('span',t('The Flight Crew is voting on what comes next.')),link(t('Cast my vote'),'#crew','btn sm'),button(t('Not now'),() => {
    try { localStorage.setItem(CREW_LATER_KEY,String(support.vote)); } catch { /* hidden until the desk is drawn again */ }
    strip.remove();
  },'textbtn sm'));
}
// ---- End of the Flight Crew
// ---- The Flight Log (#log; a Ko-fi perk for Falcon-15 and up): the editor's notes, opinion
// pieces, Black Box looks and answers. The page and the writing desk in Review → Supporters are in public/flightlog.js,
// loaded when one of them is opened.
const inFlight = () => tierOf(support?.tier)?.price >= LOG_PRICE;
const LOG_SEEN_KEY = 'lark-log-seen';   // the newest entry that was opened or put away, in this browser
const logTools = entry => ({el,block,button,link,outLink,newPanel,t,tf,api,notify,render,day:supportDay,when,storyHref,storyLang,confirm:question => confirm(question),preview:Boolean(support?.preview),entry,
  seen:id => { try { localStorage.setItem(LOG_SEEN_KEY,String(id)); } catch { if (support) support.log = null; } },
  storage:(() => { try { return localStorage; } catch { return null; } })(),month:new Date().toLocaleDateString('en-US',{month:'long',year:'numeric'})});
// The page's data as the tier being tried out would get it (previewed).
const logShown = data => support?.preview ? {open:inFlight(),you:{captain:false,question:null},entries:inFlight() ? data.entries : data.entries.map(({id,kind,title,at}) => ({id,kind,title,at}))} : data;
function logSpot(data) {
  const spot = el('div',null,'crewspot');
  import('/flightlog.js').then(({logPanels}) => spot.replaceWith(...logPanels(data.log,logTools())),() => spot.append(el('p','The Flight Log part didn\'t load. Reload the page to try again.','muted')));
  return spot;
}
// A line on a supporter's news desk for the newest entry (GET /api/kofi-link says which), until they open the log or choose
// Not now. An opinion piece says so here too.
function logStrip() {
  let seen = null;
  try { seen = localStorage.getItem(LOG_SEEN_KEY); } catch { /* shown */ }
  if (!support?.log || seen === String(support.log.id)) return null;
  const strip = el('p',null,'crewstrip'), {id,kind,title} = support.log;
  return block(strip,kind === 'opinion' && el('span',t('Opinion'),'tag'),el('span',tf('New in the Flight Log: {title}',{title})),link(t('Read it'),'#log/' + id,'btn sm'),button(t('Not now'),() => {
    try { localStorage.setItem(LOG_SEEN_KEY,String(id)); } catch { /* hidden until the desk is drawn again */ }
    strip.remove();
  },'textbtn sm'));
}
// ---- End of the Flight Log
// ---- The Hangar (#hangar; a Ko-fi perk for Swift-10 and up): new tools land here first.
// Flight Plans are up to 5 saved views of the news desk, one tap each. Radar is up to 5 pinned names, places or search
// words, with how many of their stories are new since the last visit. They only narrow or sort stories everyone can
// already read. Both are kept in this browser only; after a lapse they stay there, unseen, and come back with the
// membership.
const HANGAR_KEY = 'lark-hangar';
const HANGAR_MAX = 5;
const HANGAR_TOOLS = ['plans','radar'];
const HANGAR_FULL = () => t('That\'s full: 5 is the most. Remove one in The Hangar first.');
const inHangar = () => tierOf(support?.tier)?.price >= HANGAR_PRICE;
const tidy = (text, most) => typeof text === 'string' ? [...text.replace(/\s+/g,' ').trim()].slice(0,most).join('').trim() : '';
// {plans, radar, off}, whatever is in the browser's storage: only sound plans and pins, and which tools are turned off.
function readHangar() {
  let kept = null;
  try { kept = JSON.parse(localStorage.getItem(HANGAR_KEY)); } catch { /* nothing kept */ }
  const list = name => Array.isArray(kept?.[name]) ? kept[name] : [];
  const own = (names, id, other) => Object.keys(names).includes(id) ? id : other;
  const fact = f => (f?.key === 'who' || f?.key === 'where') && tidy(f.value,60) ? {key:f.key,value:tidy(f.value,60)} : null;
  return {
    plans:list('plans').map(p => ({name:tidy(p?.name,60),area:own(DESKS,p?.area,'all'),tag:tidy(p?.tag,60) || 'All',sort:own(SORTS,p?.sort,''),
      when:own(WHEN_NAMES,p?.when,''),search:tidy(p?.search,100),fact:fact(p?.fact)})).filter(p => p.name).slice(0,HANGAR_MAX),
    radar:list('radar').map(p => (p?.key === 'words' || p?.key === 'where') && tidy(p.value,60) ? {key:p.key,value:tidy(p.value,60)} : null)
      .filter((p,i,all) => p && all.findIndex(x => x && samePin(x,p)) === i).slice(0,HANGAR_MAX),
    off:HANGAR_TOOLS.filter(tool => list('off').includes(tool))};
}
const samePin = (a, b) => a.key === b.key && a.value.toLowerCase() === b.value.toLowerCase();
function keepHangar(h) {
  try { localStorage.setItem(HANGAR_KEY,JSON.stringify(h)); return true; }
  catch { notify(t('This browser couldn\'t save that. Its storage may be full or turned off.')); return false; }
}
// A view is everything the news desk can be set to. The plain one is the reader's own desk with nothing else picked.
const viewNow = () => ({area,tag:category,sort:sortChoice || '',when:whenChoice,search:tidy(searchText,100),fact:factFilter ? {key:factFilter.key,value:factFilter.value} : null});
const plainView = () => ({area:savedArea(),tag:'All',sort:'',when:'',search:'',fact:null});
// With a topic picked, the desk only decides which other topics are offered, so it doesn't count.
const sameView = (a, b) => a.tag === b.tag && (a.tag !== 'All' || a.area === b.area) && a.sort === b.sort && a.when === b.when &&
  a.search.toLowerCase() === b.search.toLowerCase() && a.fact?.key === b.fact?.key && a.fact?.value === b.fact?.value;
// Named for what it shows, like "Tech · This week". The reader can rename it in The Hangar.
const planName = v => tidy([v.fact?.value,v.search && `“${v.search.length > 30 ? tidy(v.search,29) + '…' : v.search}”`,
  v.tag !== 'All' ? v.tag : v.area !== 'all' && t(AREA_NAMES[v.area]),v.when && t(WHEN_NAMES[v.when]),v.sort && t(SORTS[v.sort])].filter(Boolean).join(' · '),60);
async function flyPlan(v) {
  area = v.area; category = v.tag; sortChoice = v.sort || null; whenChoice = v.when; searchText = v.search;
  factFilter = v.fact ? {...v.fact} : null;
  if (!main.querySelector('.results')) { location.hash = 'feed'; return; }
  if (!location.hash) moveTo(addressOf('feed'));
  setCanonical();
  document.title = deskTitle();
  drawFeed();
  await refreshFeed();
  // The order menu was drawn before the stories came: show the order they're in now.
  const order = main.querySelector('#feed-sort');
  if (order && feedInfo.sort) order.value = feedInfo.sort;
}
// A row right under the search box.
function hangarRow(name, cls) {
  const row = block(el('div',null,'chips hangarrow ' + cls),el('span',t(name),'facetlabel'));
  row.setAttribute('role','group');
  row.setAttribute('aria-label',t(name));
  return row;
}
function flightRow(results) {
  const {plans,off} = readHangar();
  if (!inHangar() || off.includes('plans')) return null;
  const now = viewNow(), plain = sameView(now,plainView()), row = hangarRow('Flight Plans','flightrow');
  plans.forEach((plan,i) => {
    const on = sameView(plan,now);
    // A second tap goes back to the reader's own desk.
    const chip = button(plan.name,async () => { await flyPlan(on ? plainView() : plan); main.querySelector(`[data-plan="${i}"]`)?.focus(); },'chip plan');
    chip.setAttribute('aria-pressed',String(on));
    chip.setAttribute('data-plan',i);
    row.append(chip);
  });
  if (!plain && !plans.some(p => sameView(p,now))) row.append(button(t('＋ Save this view'),() => {
    const h = readHangar();
    if (h.plans.length >= HANGAR_MAX) return notify(HANGAR_FULL());
    if (!keepHangar({...h,plans:[...h.plans,{name:planName(now),...now}]})) return;
    drawResults(results);
    notify(t('Saved to your Flight Plans.'));
    results.querySelector(`[data-plan="${h.plans.length}"]`)?.focus();
  },'textbtn sm'));
  else if (!plans.length) row.append(el('span',t('Pick a desk, topic, time or order, then save it here.'),'muted small-print'));
  if (plans.length) row.append(link(t('Edit plans'),'#hangar','textbtn sm'));
  return row;
}
// Every desk's newest stories, which Radar counts in: the list on screen when that's what it is, otherwise asked for
// at most every 10 minutes (redraw runs when it comes).
let radarList = [], radarAt = -600;
function radarStories(redraw) {
  const {used,area:desk,search,when,who,where} = feedInfo;
  if (used === 'newest' && !desk && !search && !when && !who && !where) { radarList = feed; radarAt = nowSeconds(); }
  else if (nowSeconds() - radarAt >= 600) {
    radarAt = nowSeconds();
    api('feed?sort=newest').then(data => { radarList = data.stories || []; redraw(); }).catch(() => { /* names without counts */ });
  }
  return radarList;
}
// What a pin opens: a place by the stories' key facts (facets.js), anything else by the site's own search. A name is
// searched for because new stories often come without a "who" in their key facts.
const pinView = ({key,value}) => ({area:'all',tag:'All',sort:'',when:'',search:key === 'words' ? value : '',fact:key === 'where' ? {key,value} : null});
// Whether a story is one of those, by the server's own rules (worker.js searchWords and searchFilter; facets.js
// facetSql: whole names only, so India isn't Indiana).
const placeWords = text => ` ${String(text).toLowerCase().replace(/[(),\-/'’]/g,' ').trim()} `;
function onRadar({key,value}, story) {
  if (key === 'where') return (story.facts?.where || []).some(x => placeWords(x).includes(placeWords(value)));
  const words = value.toLowerCase().split(' ').map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,'')).filter(w => w.length >= 2).slice(0,6);
  const text = [story.title,story.summary,story.category,...Object.values(story.facts || {}).flat()].join('\n').toLowerCase();
  return words.length > 0 && words.every(w => text.includes(w));
}
function radarRow() {
  const {radar,off} = readHangar();
  if (!inHangar() || off.includes('radar') || !radar.length) return null;
  const stories = radarStories(() => {
    const old = main.querySelector('.radarrow'), row = old && radarRow(), at = old?.contains(document.activeElement) && document.activeElement.getAttribute('data-pin');
    if (!row) return;
    old.replaceWith(row);
    if (at) row.querySelector(`[data-pin="${at}"]`)?.focus();
  });
  const now = viewNow(), row = hangarRow('Radar','radarrow');
  radar.forEach((pin,i) => {
    const view = pinView(pin), on = sameView(view,now), n = stories.filter(s => isNew(s) && onRadar(pin,s)).length, text = n ? tf('{n} new',{n}) : '';
    const chip = pinChip(pin,async () => { await flyPlan(on ? plainView() : view); main.querySelector(`[data-pin="${i}"]`)?.focus(); },text);
    chip.setAttribute('aria-pressed',String(on));
    chip.setAttribute('data-pin',i);
    row.append(chip);
  });
  return row;
}
// With a count, a pin is read out as it looks ("Nvidia 2 new", in the row named Radar).
function pinChip({key,value}, action, count = '') {
  const chip = button('',action,'chip factchip');
  chip.append(storyLang(el('span',value)));
  if (count) chip.append(' ',el('span',count,'radarnew'));
  else chip.setAttribute('aria-label',key === 'where' ? tf('Stories from {name}',{name:value}) : tf('Stories that name {name}',{name:value}));
  return chip;
}
// Pins the name, place or search in view: beside "Show all stories", or on its own under a search's heading.
function pinButton(results) {
  const {radar,off} = readHangar(), value = factFilter ? factFilter.value : feedInfo.search ? tidy(searchText,60) : '';
  if (!inHangar() || off.includes('radar') || !value) return null;
  const mine = {key:factFilter?.key === 'where' ? 'where' : 'words',value}, pinned = radar.some(x => samePin(x,mine));
  return button(pinned ? t('Unpin from Radar') : t('Pin to Radar'),() => {
    const h = readHangar(), rest = h.radar.filter(x => !samePin(x,mine));
    if (!pinned && rest.length >= HANGAR_MAX) return notify(HANGAR_FULL());
    if (!keepHangar({...h,radar:pinned ? rest : [...rest,mine]})) return;
    drawResults(results);
    results.querySelector('.factfilter .pin')?.focus();
  },'textbtn sm pin');
}
// The page's picture, drawn here like the boarding pass: the reader's own bird in the doorway (a Swift for anyone looking
// in), its bag of seeds, the control tower and a windsock. Only decoration; phones see the middle of it.
const BAY_STARS = [[24,26],[60,84],[128,20],[176,62],[206,24],[272,30],[322,14],[372,8],[452,18],[512,40],[590,22],[628,78],[668,38],[714,66],[748,20],[94,104]];
function hangarBay(bird) {
  const svg = svgEl('svg',{viewBox:'0 0 780 150',preserveAspectRatio:'xMidYMid slice',class:'hangarbay','aria-hidden':'true',focusable:'false'});
  const piece = (d, fill, more) => svgEl('path',{d,fill,...more}), macaw = bird === 'macaw';
  const spot = svgEl('g',{transform:'translate(362 68) scale(2.35)'});
  spot.append(...birdShapes(bird,macaw ? 'currentColor' : PASS_COLORS[bird],{class:macaw ? 'parked dance' : 'parked'}));
  svg.append(...BAY_STARS.map(([cx,cy],i) => svgEl('circle',{cx,cy,r:.8 + i % 3 * .4,fill:'#fff',opacity:.4 + i % 4 * .15})),
    piece('M0 122H780V150H0Z','#0a0b18'),piece('M8 136H772','none',{stroke:'#c9baff','stroke-width':2.5,'stroke-dasharray':'20 14',opacity:.6}),
    piece('M286 122V78Q390 8 494 78V122Z','#4a4380'),piece('M310 122V84Q390 34 470 84V122Z','#0d0c1f'),piece('M390 56L346 122H434Z','#fff',{opacity:.1}),
    piece('M238 122V72H250V122ZM226 47H262V52H226ZM243 47V38H245V47Z','#4a4380'),piece('M228 52H260L254 72H234Z','#ffd98a'),piece('M235 30A9.5 9.5 0 0 0 253 36Z','#c9baff'),
    piece('M530 122V60H532V122Z','#c9baff'),piece('M532 62L566 67V75L532 80Z','#ff8a3d'),piece('M543 63.6L554 65.3V76.7L543 78.4Z','#fff'),
    piece('M499 122Q495 107 502 101L499 95H519L516 101Q523 107 519 122Z','#c79a5b'),piece('M509 104Q514 111 509 118Q504 111 509 104Z','#2b2240'),spot);
  return svg;
}
// The page: each tool on or off; plans to open, rename, move or remove; pins to open or remove. Anyone without the tier
// gets one line about it and the way to the tiers.
function hangarPage() {
  const mine = inHangar() ? tierOf(support.tier) : null;
  const page = el('section',null,'article hangar'), top = [link(t('← News desk'),'#feed','crumb'),el('h1',t('The Hangar'),'storytitle'),hangarBay(mine?.bird || 'swift')];
  if (!mine) return block(page,...top,el('p',identity.user && !support ? t('LarkPoint couldn\'t check your membership just now. Try again in a moment.')
    : t('Where new tools for the news desk land first, for Swift-10 supporters and up. Here now: Flight Plans, your saved views in one tap, and Radar, names you follow with a count of new stories.'),'deck'),
    link(t('Tiers and perks'),'#support','btn'));
  const edit = (change, focus) => { const h = readHangar(); change(h); if (keepHangar(h)) draw(focus?.(h)); };
  const labels = (name, ...buttons) => { for (const b of buttons) if (b) b.setAttribute('aria-label',`${b.textContent}: ${name}`); };
  const tool = (id, title, text) => {
    const box = Object.assign(el('input'),{type:'checkbox',checked:!readHangar().off.includes(id)});
    box.addEventListener('change',() => {
      const h = readHangar();
      if (!keepHangar({...h,off:[...h.off.filter(x => x !== id),...(box.checked ? [] : [id])]})) box.checked = !box.checked;
    });
    return block(newPanel(title,text),block(el('label',null,'kofishow'),box,el('span',t('Show on the news desk'))));
  };
  function planRow(plan, i) {
    const name = Object.assign(el('input'),{type:'text',value:plan.name,maxLength:60});
    name.setAttribute('aria-label',tf('Name of plan {n}',{n:i + 1}));
    const open = button(t('Open'),() => flyPlan(readHangar().plans[i]),'btn sm');
    open.setAttribute('data-plan',i);
    const up = i > 0 && button(t('Move up'),() => edit(h => h.plans.splice(i - 1,0,...h.plans.splice(i,1)),() => `[data-plan="${i - 1}"]`),'textbtn sm');
    const gone = button(t('Remove'),() => edit(h => h.plans.splice(i,1),h => `[data-plan="${Math.min(i,h.plans.length - 1)}"]`),'textbtn sm');
    labels(plan.name,open,up,gone);
    // Not redrawn after a rename: the reader may be on the way to another button.
    name.addEventListener('change',() => {
      const h = readHangar(), said = tidy(name.value,60);
      if (said && h.plans[i]) { h.plans[i].name = said; keepHangar(h); }   // an empty name keeps the old one
      name.value = readHangar().plans[i]?.name || plan.name;
      labels(name.value,open,up,gone);
    });
    return block(el('li'),name,el('p',planName(plan),'muted small-print'),block(el('div',null,'actions'),open,up,gone));
  }
  function pinRow(pin, i) {
    const gone = button(t('Remove'),() => edit(h => h.radar.splice(i,1),h => `[data-pin="${Math.min(i,h.radar.length - 1)}"]`),'textbtn sm');
    gone.setAttribute('data-pin',i);
    labels(pin.value,gone);
    return block(el('li',null,'pinrow'),pinChip(pin,() => flyPlan(pinView(pin))),gone);
  }
  function draw(focus) {
    const {plans,radar} = readHangar();
    page.replaceChildren(...top,el('p',tf('{craft}: fueled, preened and cleared for takeoff.',{craft:mine.name}),'muted small-print'),
      el('p',t('Your tools for the news desk. Your plans and pins are kept in this browser only.'),'deck'),
      block(tool('plans',t('Flight Plans'),t('Up to 5 saved views of the news desk: a desk, a topic, a time, an order, search words or a name. Set the news desk the way you like, then choose Save this view.')),
        plans.length ? block(el('ol',null,'hangarlist'),...plans.map(planRow)) : el('p',t('No plans yet. The runway is clear.'),'muted')),
      block(tool('radar',t('Radar'),t('Up to 5 names, places or search words. Each shows how many of its stories are new since your last visit. Tap a name in the news or search for one, then choose Pin to Radar.')),
        radar.length ? block(el('ul',null,'hangarlist'),...radar.map(pinRow)) : el('p',t('Nothing pinned yet. All quiet on the radar.'),'muted')));
    if (!focus) return;
    // The button that was pressed is gone, so focus goes to the one in its place, or to the page's heading.
    const next = page.querySelector(focus) || top[1];
    if (next === top[1]) next.tabIndex = -1;
    next.focus();
  }
  draw();
  return page;
}
// ---- End of the Hangar
function privacyPage() {
  const p = privacy || {};
  const page = block(el('section',null,'article'),link('← News desk','#feed','crumb'),el('h1','Privacy & cookies','storytitle'),
    el('p',PRIVACY_DECK,'deck'));
  // The analytics are offered only when the site has them. The same "yes" covers them and Google's ads (ads.js).
  const choice = newPanel('Tracking choice');
  const status = p.gpc ? 'Your browser sends Global Privacy Control, so ads and trackers stay off. That always wins.'
    : p.noTrack ? 'Your account is set to never be tracked, so ads and trackers stay off.'
    : p.consent === 'yes' ? (p.analytics ? 'You allowed ads and analytics on this browser.' : 'You allowed ads on this browser.')
    : p.consent === 'no' ? 'You chose no ads and no trackers on this browser.'
    : 'You have not chosen yet, so nothing is loaded.';
  choice.append(el('p',p.analytics ? 'Optional ads from Google AdSense, at the side or bottom of the page, and optional analytics (Cloudflare Web Analytics) load only if you say yes. Google uses cookies to choose and measure its ads; the analytics count visits without cookies.'
    : 'Optional ads from Google AdSense, at the side or bottom of the page, help pay for hosting. They load only if you say yes, and Google uses cookies to choose and measure them.'),el('p',status,'muted'));
  if (p.ownerAccount) choice.append(el('p','Ads never show to the owner\'s own account, so its own ads can\'t be clicked by mistake. To see them, use a private window.','muted'));
  if (p.adsOffered === false && !p.ownerAccount) choice.append(el('p','With your Ko-fi membership, ads never show while you\'re signed in, whatever you choose here.','muted'));
  if (!p.gpc) choice.append(block(el('div',null,'actions'),button('No trackers',() => choose('no')),button(p.analytics ? 'Allow ads and analytics' : 'Allow ads',() => choose('yes'))));
  const account = newPanel('Never track my account');
  if (!p.signedIn) {
    account.append(el('p','Signed-in readers can turn this on so ads and analytics never load for their account, on any device, whatever a browser chose.'));
  } else {
    account.append(el('p',p.noTrack ? 'On: ads and analytics never load for your account, on any device.' : 'Off: each browser follows its own choice above.'));
    if (p.ownerAccount && !p.admin) {
      account.append(el('p','This is the admin account, so changing this needs the admin check first: open Account, then the ? button.','muted'));
    } else {
      account.append(button(p.noTrack ? 'Turn this off' : 'Never track my account',async () => {
        privacy = await api('privacy',{noTrack:!p.noTrack});
        await render();
        notify(privacy.noTrack ? 'Your account will never be tracked.' : 'Turned off.');
      }));
    }
  }
  // The sections every visitor sees come from pages.js, which the server also uses for the /privacy page.
  const dailyLimit = String(notifyInfo?.dailyLimit || 3);
  const sections = PRIVACY_SECTIONS.map(section => block(newPanel(section.title),bullets(section.items
    .map(item => typeof item === 'string' ? item.replace('{dailyLimit}',dailyLimit) : item))));
  page.append(choice,account,...sections);
  return page;
}
// ---- Review (admin): new drafts, reports, Auto-removal and feedback. Actions go in chunks the server accepts.
// action: [button wording, past tense, the Review area it belongs to]
const ACTIONS = {approve:['Publish','published','review'],reject:['Reject','rejected','review'],
  unqueue:['Cancel','taken out of the queue and put back in New drafts','review'],
  republish:['Republish for 15 days','republished for 15 days','review/removal'],remove:['Remove for good','removed for good','review/removal'],
  read:['Mark as read','marked as read','review/feedback'],unread:['Mark as new','marked as new','review/feedback'],delete:['Delete','deleted','review/feedback'],
  resolve:['Mark as handled','marked as handled','review/reports'],reopen:['Reopen','reopened','review/reports'],dismiss:['Delete','deleted','review/reports'],
  shownote:['Approve','approved','review/notes'],hidenote:['Reject','rejected','review/notes'],deletenote:['Delete','deleted','review/notes'],
  showcomment:['Show','shown','review/comments'],removecomment:['Remove','removed','review/comments'],deletecomment:['Delete','deleted','review/comments'],
  trapprove:['Approve','approved','review/translations'],trreject:['Reject','rejected','review/translations'],
  hiapprove:['Approve','approved','review/history'],hireject:['Reject','rejected','review/history']};
const NOUNS = {'review/feedback':['message','messages'],'review/reports':['report','reports'],'review/notes':['note','notes'],'review/comments':['comment','comments'],
  'review/translations':['translation','translations'],'review/history':['history entry','history entries']};
async function decide(ids, action, bulk = false) {
  const [verb,done,home] = ACTIONS[action];
  const noun = (n, drafts = bulk) => NOUNS[home]?.[n === 1 ? 0 : 1] ?? (home === 'review' && drafts ? (n === 1 ? 'draft' : 'drafts') : (n === 1 ? 'story' : 'stories'));
  const warning = action === 'remove' ? ' Readers won\'t see it again.' : ['delete','dismiss'].includes(action) ? ' This can\'t be undone.' : '';
  if ((bulk || warning) && !confirm(`${verb}: ${ids.length} ${noun(ids.length)}?${warning}`)) return;
  let changed = 0;
  let liveAt = 0;
  for (let i = 0; i < ids.length; i += 50) {
    const result = await api('review',{action,ids:ids.slice(i,i + 50)});
    changed += result.changed;
    liveAt = Math.max(liveAt,result.liveBy || 0);
  }
  // Approved drafts go live one at a time, a few seconds apart (publishqueue.js).
  const wait = liveAt ? liveAt - Math.floor(Date.now() / 1000) : 0;
  notify(`${changed} ${noun(changed,false)} ${done}.` + (wait > 0 ? ` ${changed === 1 ? 'It goes live in' : 'They go live one at a time, the last in'} about ${wait} ${wait === 1 ? 'second' : 'seconds'}.` : ''));
  await refreshReviewCount();
  if (location.hash === '#' + home) await render();
  else location.hash = home;
}
// Tag chips with counts, for the drafts and Auto-removal areas.
function areaChips(stories, selected, pick) {
  const counts = {};
  for (const s of stories) counts[s.category] = (counts[s.category] || 0) + 1;
  const chips = el('div',null,'chips');
  for (const name of ['All',...tagsIn(stories,selected)]) {
    const chip = button(`${name} (${name === 'All' ? stories.length : (counts[name] || 0)})`,() => {
      pick(name);
      main.querySelector('.chips:not(.tabs) .chip[aria-pressed="true"]')?.focus();
    },'chip');
    chip.setAttribute('aria-pressed',String(name === selected));
    chips.append(chip);
  }
  return chips;
}
const AREAS = [['drafts','New drafts'],['add','Add a story'],['x','Post to X'],['bluesky','Post to Bluesky'],['discord','Post to Discord'],['slides','Slides'],['reports','Reports'],['fixes','Corrections'],['videos','Videos'],['quotes','Quotes'],['notes','Notes'],['translations','Translations'],['history','History'],['supporters','Supporters'],['comments','Comments'],['removal','Auto-removal'],
  ['feedback','Feedback'],['runs','Runs & stats'],['popular','Popular now'],['uptime','Site health'],['bots','Bots']];
const UNCOUNTED_AREAS = ['add','runs','popular','x','bluesky','discord','slides','uptime','bots','quotes'];
const REVIEW_AREAS = AREAS.map(a => a[0]).filter(a => a !== 'drafts');
function reviewPage(data) {
  const area = data.area || 'drafts';
  const intro = {supporters:'Ko-fi supporters (supporters.js): the Flight Log, the Flight Crew\'s votes and stars, members by tier, the accounts that linked a Ko-fi email, and Ko-fi\'s latest payment notices. LarkPoint never stores a supporter\'s email or name.',
    history:'Moments for the History timeline (/history) and their Claude (an AI) translations. Readers see a moment once you approve its English, in their language once you approve that translation too. Editing a moment\'s text sends it back here.',
    translations:'Claude (an AI) translations of published stories into Spanish, Portuguese and Chinese. Readers who picked that language see one only after you approve it, labeled as a Claude translation with the English original one tap away. If the English story changes later, its translation stops showing until a new one is approved.',
    drafts:'Drafts from Gemini and Claude. Nothing here is public until you approve it. Rejected drafts are kept so they are not suggested again.',
    add:'Type in a story yourself. It gets the same checks as every draft (sources, wording, dates and repeats). Save it as a draft to look it over in New drafts first, or publish it right away.',
    removal:'Stories leave the public site 30 days after you publish them and wait here. Republish one for 15 more days (then it comes back here), or remove it for good.',
    reports:'Problems readers reported on stories, plus source links the automatic link check found gone. Stories with more than one open report are flagged and listed first. Fix the story, then mark its reports handled. Reports are deleted after 90 days.',
    x:'Ready-made posts for X: posts about LarkPoint itself in each language, then posts about stories you published, written by the X poster every 3 hours. "Post on X" opens X with the text filled in (edit it first if you like), then you press Post there. Story posts disappear after 3 days.',
    bluesky:'Ready-made posts for Bluesky: stories you published, posts about LarkPoint itself in each language, and the log of what went out. "Post on Bluesky" opens Bluesky with the text filled in (edit it first if you like), then you press Post there. Marks here are for Bluesky only and never touch Post to X.',
    discord:'Ping Perch and Correction Siren, for the Larkpoint NewsRoom server. Ping Perch posts each story you publish to #headlines and pings the roles of its topic and tag. Correction Siren posts corrections to #corrections. Both start switched off, and both post through webhooks saved in Cloudflare.',
    slides:'Tall slides for Instagram, Threads, TikTok photo posts and Facebook: three per story (What happened, What remains unclear, Sources), 1080 × 1350. Those apps need app review before anything can post for you, so download the slides, then post them yourself with the caption. Each story also has a "What we don\'t know yet" post for X and Bluesky. Nothing here posts anything or marks anything posted.',
    feedback:'Messages people sent with the feedback form. Only admins can see them, and they\'re deleted automatically after 90 days.',
    uptime:'The uptime check opens the home page and the story list every 5 minutes, and a story\'s share picture once an hour. After 2 failed checks in a row it emails you, and again when the site is back.',
    runs:'What each drafts run searched, wrote and skipped, and how the last 30 days of drafts went in each tag. Run reports are deleted after 90 days.',
    notes:'Context that signed-in readers suggest for stories, each with a source. Nothing shows until you approve it, and notes never show who wrote them. Check the source and the wording flags first.',
    comments:'Comments that need a look: held ones (a word on the hold list, a possible threat, an account\'s first comment, or 3 reader reports), and shown ones with a report. Swear words are already starred out.',
    quotes:'Published stories with more than one direct quote. LarkPoint keeps at most one short quote, only when the exact words are the news, and puts the rest in its own words. Open a story to trim it: nothing changes until you save.',
    fixes:'Corrections your bots propose for published stories, each with the links that support it. Check the sources, then apply it (readers see it on the story right away, dated today) or dismiss it. Nothing changes until you apply one.',
    videos:'Short videos offered for published stories, with their drafts or by the clip scout. Each is a YouTube Short from one of the story\'s own sources or, marked uncited, another established outlet, showing the moment itself. Watch it first, then add it (it shows in Flybys) or dismiss it. Nothing changes until you add one.',
    bots:'Tokens for your own bots: moderation, fact-check, writer and the rest. Each bot gets its own token with only the scopes it needs, and everything it does is listed under Activity. Bots can\'t publish, remove or delete anything, and never see reader emails or account IDs.'}[area];
  const page = block(el('section',null,'article'),link('← News desk','#feed','crumb'),el('h1','Review','storytitle'),el('p',intro,'deck'));
  const tabs = el('div',null,'chips tabs');
  for (const [key,label] of AREAS) {
    const tab = link(UNCOUNTED_AREAS.includes(key) ? label : `${label} (${data.counts?.[key] ?? 0})`,key === 'drafts' ? '#review' : '#review/' + key,'chip');
    if (key === area) tab.setAttribute('aria-current','page');
    tabs.append(tab);
  }
  page.append(tabs);
  if (area === 'removal') removalArea(page,data);
  else if (area === 'feedback') feedbackArea(page,data);
  else if (area === 'x') xArea(page,data);
  else if (area === 'bluesky') blueskyArea(page,data);
  else if (area === 'discord') discordArea(page,data);
  else if (area === 'slides') slidesArea(page,data);
  else if (area === 'reports') reportsArea(page,data);
  else if (area === 'runs') runsArea(page,data);
  else if (area === 'popular') popularNow(page,data);
  else if (area === 'uptime') uptimeArea(page,data);
  else if (area === 'notes') notesArea(page,data);
  else if (area === 'translations') translationsReview(page,data);
  else if (area === 'history') historyReview(page,data);
  else if (area === 'supporters') supportersReview(page,data);
  else if (area === 'comments') commentsArea(page,data);
  else if (area === 'fixes') fixesArea(page,data);
  else if (area === 'videos') videosArea(page,data);
  else if (area === 'quotes') quotesArea(page,data);
  else if (area === 'bots') botsArea(page,data);
  else if (area === 'add') addStoryArea(page);
  else draftsArea(page,data);
  return page;
}
// Approved drafts still waiting to go live, a few seconds apart (publishqueue.js), each with a Cancel.
function queuePanel(queue) {
  const now = Date.now() / 1000;
  const wait = at => { const s = Math.round(at - now); return s <= 0 ? 'any moment' : s < 90 ? `in about ${s} s` : `in about ${Math.round(s / 60)} min`; };
  const panel = newPanel(`Going live (${queue.length})`,'Approved drafts go live one at a time, a few seconds apart. Cancel one to put it back in New drafts before it goes live.');
  const rows = el('ol',null,'queuelist');
  for (const q of queue) rows.append(block(el('li'),el('span',q.title),el('span',` · ${q.category} · ${wait(q.reviewed_at)} `,'muted'),
    button('Cancel',() => decide([q.id],'unqueue'))));
  panel.append(rows);
  return panel;
}
function draftsArea(page, data) {
  if (data.queue?.length) page.append(queuePanel(data.queue));
  page.append(areaChips(data.stories,reviewCategory,name => { reviewCategory = name; main.replaceChildren(reviewPage(data)); }));
  if (data.total > data.stories.length) page.append(el('p',`Showing the newest ${data.stories.length} of ${data.total} drafts.`,'muted'));
  const shown = data.stories.filter(s => reviewCategory === 'All' || s.category === reviewCategory);
  if (!shown.length) {
    page.append(newPanel('Nothing to review here','New drafts from Gemini and Claude arrive a few times a day.'));
    return;
  }
  const ids = shown.map(s => s.id), bare = data.stories.filter(s => !s.facts).length;
  if (bare) page.append(block(el('div',null,'actions'),button(`🐣 Fill in the key facts of ${plural(bare,'draft','drafts')}`,fillDraftFacts)));
  page.append(block(el('div',null,'actions'),
    button(`Approve all ${ids.length} shown`,() => decide(ids,'approve',true),'primary'),
    button(`Reject all ${ids.length} shown`,() => decide(ids,'reject',true),'danger')),
    el('p','Keyboard: J and K move between drafts, A approves, R rejects, O opens.','muted small-print keyhint'));
  const grid = el('div',null,'grid');
  for (const s of shown) {
    const href = storyHref(s.id);
    const card = block(el('article',null,'card review'),meta(s),block(el('h3'),link(s.title,href)),ageNote(s),wordingNote(s.title,s.summary),quoteNote(s),el('p',s.summary),
      s.facts && factList(s.facts,'reviewfacts',{plain:true}),
      factsNote(s),
      /^bot:[a-z0-9-]+$/.test(s.batch || '') && el('p',`Written by the ${s.batch.slice(4)} bot.`,'muted small-print'),
      el('p','Sources: ' + (s.sources.join(' · ') || 'none listed'),'muted small-print'),
      s.video && videoNote(s.video,s.id,s.title),
      block(el('div',null,'actions'),link('Open and edit →',href,'read'),
        button('Approve',() => decide([s.id],'approve'),'primary'),button('Reject',() => decide([s.id],'reject'),'danger')));
    card.tabIndex = 0;
    card.dataset.id = s.id;
    card.setAttribute('aria-label',`${s.category}: ${s.title}`);
    grid.append(card);
  }
  page.append(el('h2','New drafts','visually-hidden'),grid);
  // After a keyboard approve or reject, focus lands on the draft that moved into the same place.
  if (reviewFocus >= 0) {
    const cards = grid.querySelectorAll('.card.review');
    const next = cards[Math.min(reviewFocus,cards.length - 1)];
    reviewFocus = -1;
    if (next) requestAnimationFrame(() => next.focus());
  }
}
// Review → Add a story (manual.js on the server). The form keeps what was typed until the story is saved, so a problem
// the checks find can be fixed in place. "Save anyway" skips the style and repeat checks, never the basics.
const MAX_SOURCES = 5;
function addStoryArea(page) {
  const tag = el('select');
  const pick = el('option','Choose a tag');
  pick.value = '';
  tag.append(pick);
  for (const name of categories) {
    const option = el('option',name);
    option.value = name;
    tag.append(option);
  }
  tag.required = true;
  const [titleLabel,title] = field('Title','text',{required:true,maxLength:200,placeholder:'What happened, in one plain line'});
  const [dateLabel,date] = field('Date it happened','date',{required:true,value:pacificToday(),max:pacificToday()});
  const [summaryLabel,summary] = field('What happened','textarea',{required:true,maxLength:2000,rows:6});
  const [unclearLabel,unclear] = field('What remains unclear','textarea',{required:true,maxLength:1000,rows:3});
  const facts = factsFields(null,() => ({category:tag.value,title:title.value,date:date.value,summary:summary.value}));
  const sourceList = el('div');
  const rows = [];
  const addRow = () => {
    const n = rows.length + 1;
    const [nameLabel,name] = field(`Source ${n}: publisher`,'text',{maxLength:80,placeholder:n === 1 ? 'For example: Associated Press' : ''});
    const [urlLabel,url] = field(`Source ${n}: link to the article`,'url',{maxLength:600,placeholder:'https://'});
    const [noteLabel,note] = field(`Source ${n}: what it supports`,'text',{maxLength:300,placeholder:'Which facts in the story this source backs up'});
    const set = block(el('fieldset',null,'choices'),el('legend',n === 1 ? 'Source 1 (the main article)' : `Source ${n}`),nameLabel,urlLabel,noteLabel);
    rows.push({name,url,note});
    sourceList.append(set);
    more.hidden = rows.length >= MAX_SOURCES;
  };
  const more = button('Add another source',() => { addRow(); rows[rows.length - 1].name.focus(); },'textbtn');
  const problems = el('div');
  problems.setAttribute('role','alert');
  const values = () => ({category:tag.value,title:title.value.trim(),date:date.value,summary:summary.value.trim(),unclear:unclear.value.trim(),facts:facts.value(),
    sources:rows.map(r => ({name:r.name.value.trim(),url:r.url.value.trim(),note:r.note.value.trim()})).filter(r => r.name || r.url || r.note)});
  const save = async (publish, skipChecks = false) => {
    problems.replaceChildren();
    if (!tag.value) { problems.append(el('p','Choose a tag.','error')); tag.focus(); return; }
    try {
      const result = await api('review',{action:'create',story:values(),publish,skipChecks});
      const done = result.status === 'published' ? 'Story published.' : 'Story saved as a draft in New drafts.';
      await refreshReviewCount();
      // On to the new story's page, where it can still be edited, approved or removed.
      history.pushState(null,'',storyHref(result.id));
      await showAddress();
      notify(result.warnings?.length ? `${done} The checks noted ${result.warnings.length} small thing${result.warnings.length === 1 ? '' : 's'}: ${result.warnings.join(' ')}` : done);
    } catch (e) {
      const found = e.data?.problems || [];
      const notes = e.data?.warnings || [];
      problems.append(el('p',e.message,'error'));
      if (found.length) problems.append(block(el('ul'),...found.map(t => el('li',t,'error'))));
      if (notes.length) problems.append(el('p','Also worth a look:','muted small-print'),block(el('ul'),...notes.map(t => el('li',t,'muted small-print'))));
      if (e.data?.canSkip) problems.append(el('p','If you\'ve checked these and want the story as it is, you can save it anyway. The tag, title, date, text and links still have to be filled in properly.','muted small-print'),
        block(el('div',null,'actions'),button('Save anyway as a draft',() => save(false,true)),button('Save anyway and publish',() => save(true,true))));
      problems.scrollIntoView({block:'nearest'});
    }
  };
  const f = el('form',null,'form');
  f.addEventListener('submit',event => { event.preventDefault(); });
  f.append(block(el('label','Tag'),tag),titleLabel,dateLabel,summaryLabel,unclearLabel,facts.set,
    el('p','Sources: at least two, from different publishers, each a link to the specific article. Put the main article first.','muted small-print'),
    sourceList,more,problems,
    block(el('div',null,'actions'),button('Save as draft',() => save(false),'primary'),button('Save and publish',() => {
      if (confirm('Publish this story on the site now?')) return save(true);
    })),
    el('p','Saved stories show up like any other: you can still edit or remove them from the story page.','muted small-print'));
  addRow();
  addRow();
  page.append(block(el('section',null,'panel'),el('h2','New story'),f));
}
// The wording check (bias.js) runs here in the admin's browser. It's loaded with Review and story pages for admins.
let biasCheck = null;
// If the check can't load, Review still works, just without the wording hints.
const loadBias = () => bias().then(m => { biasCheck = m; },() => {});
function wordingNote(...parts) {
  const flags = biasCheck?.biasFlags(...parts) || [];
  return flags.length ? el('p','⚠ Check wording: ' + biasCheck.biasLine(flags),'warn small-print wording') : null;
}
// A draft whose event date is well before the run that found it may be old news.
function ageNote(s) {
  const event = Date.parse(s.date + 'T12:00:00Z'), found = Date.parse(String(s.batch) + 'T12:00:00Z');
  if (Number.isNaN(event) || Number.isNaN(found)) return null;
  const days = Math.round((found - event) / 86400000);
  return days > 3 ? el('p',`⚠ Dated ${days} days before the run that found it. Check that it's still news.`,'warn small-print') : null;
}
// The one-quote rule (quotes.js counts a draft's direct quotes on the server).
const quoteNote = s => s.quotes > 1 ? el('p',`⚠ ${s.quotes} direct quotes. Keep at most one short quote, only when the exact words are the news, and put the rest in your own words.`,'warn small-print') : null;
let reviewFocus = -1;
document.addEventListener('keydown',event => {
  if (location.hash !== '#review' || event.ctrlKey || event.metaKey || event.altKey || dialog.open) return;
  if (event.target.closest?.('input,textarea,select,button,a,[contenteditable]') && !event.target.matches?.('.card.review')) return;
  const cards = [...main.querySelectorAll('.card.review')];
  if (!cards.length) return;
  const at = cards.indexOf(document.activeElement?.closest?.('.card.review'));
  const key = event.key.toLowerCase();
  if (key === 'j' || key === 'k') {
    event.preventDefault();
    const to = at < 0 ? 0 : Math.max(0,Math.min(cards.length - 1,at + (key === 'j' ? 1 : -1)));
    cards[to].focus();
    cards[to].scrollIntoView({block:'nearest'});
  } else if (at >= 0 && (key === 'a' || key === 'r')) {
    event.preventDefault();
    reviewFocus = at;
    decide([Number(cards[at].dataset.id)],key === 'a' ? 'approve' : 'reject').catch(e => notify(e.message));
  } else if (at >= 0 && (key === 'o' || key === 'enter')) {
    event.preventDefault();
    location.hash = 'story/' + path(cards[at].dataset.id);
  }
});
function quotesArea(page, data) {
  if (!data.stories?.length) {
    page.append(newPanel('Nothing to trim',`None of the ${data.checked ?? 0} public stories has more than one direct quote.`));
    return;
  }
  page.append(el('p',`${plural(data.stories.length,'story has','stories have')} more than one direct quote, out of ${data.checked} public stories. The most quotes first.`,'muted'));
  const list = el('ol',null,'activity quotelist');
  for (const s of data.stories) list.append(block(el('li'),link(s.title,storyHref(s.id)),
    el('p',`${s.quotes} direct quotes · ${s.category} · ${dateText(s.date)}`,'muted small-print'),
    s.examples?.length && el('p',s.examples.join(' · '),'small-print quoted')));
  page.append(list);
}
function removalArea(page, data) {
  const next = data.next || {};
  const upcoming = next.at ? `The next story leaves the site on ${day(next.at)}${next.week ? `, and ${next.week} ${next.week === 1 ? 'story leaves' : 'stories leave'} in the next 7 days` : ''}.` : '';
  if (!data.stories.length) {
    page.append(newPanel('Nothing waiting here',upcoming || 'Published stories come here 30 days after you approve them.'));
    return;
  }
  page.append(areaChips(data.stories,removalCategory,name => { removalCategory = name; main.replaceChildren(reviewPage(data)); }));
  if (upcoming) page.append(el('p',upcoming,'muted'));
  const shown = data.stories.filter(s => removalCategory === 'All' || s.category === removalCategory);
  if (!shown.length) { page.append(newPanel('Nothing waiting in this tag','Pick another tag above.')); return; }
  const ids = shown.map(s => s.id);
  page.append(block(el('div',null,'actions'),
    button(`Republish all ${ids.length} shown for 15 days`,() => decide(ids,'republish',true),'primary'),
    button(`Remove all ${ids.length} shown`,() => decide(ids,'remove',true),'danger')));
  const grid = el('div',null,'grid');
  for (const s of shown) {
    const href = storyHref(s.id);
    grid.append(block(el('article',null,'card review'),meta(s),block(el('h3'),link(s.title,href)),el('p',s.summary),
      el('p',`${s.reviewed_at ? `Published ${day(s.reviewed_at)} · ` : ''}Off the site since ${day(s.expires_at)}`,'muted small-print'),
      block(el('div',null,'actions'),link('Open and edit →',href,'read'),
        button('Republish for 15 days',() => decide([s.id],'republish'),'primary'),button('Remove',() => decide([s.id],'remove'),'danger'))));
  }
  page.append(grid);
}
// Review → Post to X: ready-made posts from the LarkPoint X poster. "Post on X" opens X (the X app on phones) with
// the text filled in, and you press Post there. Nothing on LarkPoint signs in to X.
const X_INTENT = 'https://x.com/intent/post?text=';
// X's count: every link is 23, most characters 1, others (Chinese, Japanese, emoji...) 2.
function xCount(text) {
  let n = 0;
  const rest = String(text).replace(/https?:\/\/\S+/gi, () => { n += 23; return ''; });
  for (const ch of rest) {
    const c = ch.codePointAt(0);
    n += c <= 4351 || (c >= 8192 && c <= 8205) || (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247) ? 1 : 2;
  }
  return n;
}
function xArea(page, data) {
  if (data.drafts?.posts?.length) xDraftsSection(page,data);
  if (!data.setup) {
    page.append(newPanel('The X poster isn\'t connected yet','Once it\'s running, ready-made posts for new stories show up here every 3 hours.'));
    return;
  }
  const s = data.state, run = s?.lastRun;
  const status = block(el('section',null,'panel'),el('h2',s?.mode === 'browser' ? 'Automatic posting (browser mode)' : 'One-tap posting'),
    el('p',run ? `Last check ${when(Math.floor(run.at / 1000))}: ${run.found} ${run.found === 1 ? 'story' : 'stories'} in the feed, ${run.fresh} new from the last day, ${run.queued} added here${run.posted ? `, ${run.posted} posted automatically` : ''}.`
      : 'The poster checks LarkPoint\'s feed every 3 hours. It hasn\'t run yet.','muted'));
  for (const note of run?.notes || []) status.append(el('p',note,'muted small-print'));
  if (s?.halted) {
    status.append(el('p',`Automatic posting stopped itself on ${when(Math.floor(s.halted.at / 1000))}: ${s.halted.reason}. New posts wait here instead. Sign in to X in your own browser and update the X cookies before you resume.`,'warn'),
      block(el('div',null,'actions'),button('Resume automatic posting',async () => {
        if (!confirm('Resume automatic posting? Only do this after signing in to X again and updating the X cookies.')) return;
        await api('xpost',{action:'resume'});
        notify('Automatic posting resumes at the next check.');
        await render();
      })));
  }
  page.append(status);
  if (!data.items.length) {
    page.append(newPanel('Nothing waiting','A ready-made post appears here when a check finds a story you published in the last day. Checks run every 3 hours.'));
    return;
  }
  const n = data.items.length;
  page.append(el('p',`${n} ${n === 1 ? 'post' : 'posts'} waiting, newest first. Already posted a story on X yourself? Tap "Already posted" on its card so it leaves this list.`,'muted'));
  for (const item of data.items) page.append(xCard(item));
}
function xCard(item) {
  const box = el('textarea');
  box.value = item.text;
  box.rows = 6;
  box.maxLength = 1000;
  const label = block(el('label'),el('span','Post text (you can edit it)'),box);
  const count = el('span','','meta');
  const go = link('Post on X ↗','#','btn primary');
  go.target = '_blank';
  go.rel = 'noopener noreferrer';
  const sync = () => {
    const n = xCount(box.value);
    count.textContent = `${n} of 280 characters` + (n > 280 ? ': too long for X' : '');
    count.className = n > 280 ? 'meta error' : 'meta';
    go.href = X_INTENT + encodeURIComponent(box.value.trim());
  };
  box.addEventListener('input',sync);
  sync();
  const actions = el('div',null,'actions');
  const mark = async action => {
    await api('xpost',{action,key:item.key,...(action === 'posted' ? {text:box.value} : {})});
    box.disabled = true;
    actions.replaceChildren(el('span',action === 'posted' ? 'Marked as posted.' : 'Skipped.','muted'),
      button('Undo',async () => { await api('xpost',{action:'undo',key:item.key}); await render(); },'textbtn'));
  };
  // The link opens X in a new tab or the X app; the post is marked as handled here at the same time.
  go.addEventListener('click',() => { mark('posted').catch(error => notify(error.message)); });
  // "Already posted": for a story posted on X some other way. Marks it posted without opening X.
  block(actions,go,button('Skip',() => mark('skip')),button('Already posted',() => mark('posted'),'textbtn'));
  return block(el('article',null,'panel xpost'),
    block(el('div',null,'rowhead'),el('span',item.tag || 'Story','tag'),
      el('span',(item.at ? 'Published ' + when(Math.floor(item.at / 1000)) : '') + (item.by === 'claude' ? ' · written by Claude' : ''),'meta')),
    block(el('h3'),link(item.title || item.url,item.url)),
    item.failed && el('p','The browser tried to post this and may have stopped partway. Check @Larkpoint on X before posting it.','warn'),
    block(el('div',null,'form'),label),count,actions);
}
// "Posts about LarkPoint" (xdrafts.js): ready-made posts about the site itself, in each language. Copy one, or open
// X with it filled in, and press Post there. "Post on X" also marks it posted here; Undo takes the mark off.
let xDraftLang = 'en';
function xDraftsSection(page, data) {
  const d = data.drafts, html = {en:'en',es:'es-US',pt:'pt-BR',zh:'zh-Hans'};
  const section = block(el('section',null,'panel xdrafts'),el('h2','Posts about LarkPoint'),
    el('p',`${d.set}: ${d.posts.length} posts in each language, written by Claude. Edit one if you like, then copy it or press "Post on X ↗" and post it there. Nothing is posted for you.`,'muted'));
  const chips = el('div',null,'chips');
  for (const [code,name] of d.langs) {
    const left = d.posts.filter(p => !p.posted[code]).length;
    const chip = button(`${name} (${left} to post)`,() => { xDraftLang = code; main.replaceChildren(reviewPage(data)); },'chip');
    chip.setAttribute('aria-pressed',String(code === xDraftLang));
    chip.lang = html[code];
    chips.append(chip);
  }
  section.append(chips);
  for (const post of d.posts) section.append(xDraftCard(post,xDraftLang,html[xDraftLang],data));
  page.append(section);
}
function xDraftCard(post, lang, htmlLang, data) {
  const box = el('textarea');
  box.value = post.texts[lang] || '';
  box.rows = 4;
  box.maxLength = 1000;
  box.lang = htmlLang;
  const count = el('span','','meta');
  const go = link('Post on X ↗','#','btn primary');
  go.target = '_blank';
  go.rel = 'noopener noreferrer';
  const sync = () => {
    const n = xCount(box.value);
    count.textContent = `${n} of 280 characters` + (n > 280 ? ': too long for X' : '');
    count.className = n > 280 ? 'meta error' : 'meta';
    go.href = X_INTENT + encodeURIComponent(box.value.trim());
  };
  box.addEventListener('input',sync);
  sync();
  const actions = el('div',null,'actions');
  const mark = async action => {
    await api('xdraft',{action,id:post.id,lang});
    post.posted[lang] = action === 'posted' ? Math.floor(Date.now() / 1000) : 0;
    main.replaceChildren(reviewPage(data));
  };
  go.addEventListener('click',() => { mark('posted').catch(error => notify(error.message)); });
  const copy = button('Copy',() => copyText(box.value.trim(),'Post copied. Paste it into X.'));
  if (post.posted[lang]) block(actions,el('span',`Marked posted ${when(post.posted[lang])}.`,'muted'),copy,
    button('Undo',() => mark('undo'),'textbtn'));
  else block(actions,go,copy,button('Already posted',() => mark('posted'),'textbtn'));
  return block(el('article',null,'xpost xdraft'),el('h3',post.topic),
    block(el('div',null,'form'),block(el('label'),el('span','Post text (you can edit it)'),box)),count,actions);
}
// Review → Post to Bluesky (bluesky.js): one-tap posts for new stories and for "Posts about LarkPoint", then the post
// log. "Post on Bluesky ↗" opens Bluesky (the Bluesky app on phones) with the text filled in, and you press Post there.
// Marks here are Bluesky's own: they never mark anything in Post to X, and nothing here touches the X cards.
const BSKY_INTENT = 'https://bsky.app/intent/compose?text=';
const BSKY_LIMIT = 300;
const BSKY_HTML_LANG = {en:'en',es:'es-US',pt:'pt-BR',zh:'zh-Hans'};
const BSKY_STATUS = {posted:'Posted',sending:'Sending',failed:'Failed',skipped:'Skipped'};
const bskySegmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('en',{granularity:'grapheme'}) : null;
// Bluesky's count: an emoji, a flag or a Chinese character is 1, like any letter.
const bskyCount = text => Array.from(bskySegmenter ? bskySegmenter.segment(text) : text).length;
// The log is read in California time, whatever the device's own time zone: "Dec 14, 3:05 PM PST".
const caTime = seconds => new Date(seconds * 1000).toLocaleString('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
let bskyLang = 'en';
function blueskyArea(page, data) {
  if (data.auto) page.append(bskyAuto(data.auto),...(data.auto.ready && data.auto.kofi ? [bskyKofi(data.auto.kofi),bskyLangs(data.auto.langs)] : []),
    ...(data.auto.ready && data.auto.members ? [bskyMembers(data.auto.members)] : []),
    ...(data.auto.ready && data.auto.discord ? [bskyDiscord(data.auto.discord)] : []),
    ...(data.auto.ready && data.auto.mapPost ? [bskyMapPost(data.auto.mapPost)] : []),
    ...(data.auto.ready && bskyYearShown(data.auto.year) ? [bskyYear(data.auto.year)] : []));
  page.append(bskyStories(data));
  if (data.about?.posts?.length) page.append(bskyAbout(data));
  page.append(bskyLog(data));
}
// Review → Post to Discord (discord.js; discordreview.js draws it, loaded only here).
function discordArea(page, data) {
  const spot = page.appendChild(el('p','Loading…','muted'));
  import('/discordreview.js').then(({discordPanels}) => spot.replaceWith(...discordPanels(data,{el,block,button,link,outLink,api,notify,render,caTime})),
    () => { spot.textContent = 'This page couldn\'t load. Check your connection, then reload it.'; });
}
// Automatic posting (blueskyauto.js): off until you press Resume, and then only stories published after that.
function bskyAuto(a) {
  const panel = block(el('section',null,'panel bsky'),el('h2','Automatic posting'));
  if (!a.ready) return block(panel,el('p',`Automatic posting needs ${a.missing.join(' and ')}. Make an app password in Bluesky (Settings → Privacy and security → App passwords), then add it in Cloudflare: Workers & Pages → larkpoint → Settings → Variables and Secrets → Add, type Secret, name BLUESKY_APP_PASSWORD. One-tap posting below works without it.`,'muted'));
  const on = a.on > 0 && !a.halt;
  panel.append(el('p',on ? `On since ${caTime(a.on)}. Each story you publish from then on goes out on Bluesky by itself, oldest first, at least ${bskyGapText(a.gap)} apart. Stories published before that are never posted automatically.`
    : 'Off. When you press Resume, stories you publish from then on go out on Bluesky by themselves. Stories published before that never do: post those with one tap below.'));
  // What the next run sends, or that it's waiting: a story published just before Resume never goes out by itself.
  if (on) panel.append(a.next ? el('p',`Next up: ${a.next.title}` + (a.waiting > 1 ? ` (then ${a.waiting - 1} more)` : '') + `. It goes out at the next run, at least ${bskyGapText(a.gap)} after the last post.`,'muted')
    : el('p','Waiting: nothing published since then yet. The next story you publish goes out at the next run (every minute, once the gap since the last post is over). Published something just before Resume? Post it with one tap below.'));
  if (!a.shape) panel.append(el('p','BLUESKY_APP_PASSWORD doesn\'t look like a Bluesky app password (four groups of four letters and numbers, like abcd-efgh-ijkl-mnop). If it\'s the account\'s main password, Bluesky asks for an email sign-in code and automatic posting can\'t sign in. Make an app password under Settings → Privacy and security → App passwords, and put that in Cloudflare instead.','warn'));
  if (a.halt) panel.append(el('p',`Stopped by itself ${caTime(a.halt.at)}: ${a.halt.why}`,'warn'));
  if (a.pause) panel.append(el('p',`${a.pause.why} Posting waits until ${caTime(a.pause.until)}, then goes on by itself.`,'warn'));
  if (a.last) panel.append(el('p',`Last automatic try ${caTime(a.last.at)}: ${a.last.ok ? 'posted' : 'didn\'t go out (see the log)'}.` + (a.handle ? ` Posting as @${a.handle}.` : ''),'muted'));
  const gap = el('select');
  for (const minutes of a.gaps) gap.append(Object.assign(el('option',bskyGapText(minutes)),{value:String(minutes),selected:minutes === a.gap}));
  gap.addEventListener('change',() => api('bluesky',{action:'gap',minutes:Number(gap.value)}).then(() => notify('Saved.'),error => notify(error.message)));
  const toggle = button(on ? 'Pause automatic posting' : 'Resume automatic posting',async () => {
    if (!on && !confirm('Resume automatic posting? Stories you publish from now on will go out on Bluesky by themselves.')) return;
    await api('bluesky',{action:on ? 'pause' : 'resume'});
    notify(on ? 'Automatic posting is off.' : `Automatic posting is on. New stories go out at the next run (every minute), at least ${bskyGapText(a.gap)} apart.`);
    await render();
  },on ? '' : 'primary');
  // Check sign-in: one real sign-in, right now, with nothing posted; its answer shows under the buttons.
  const result = el('p',null,'muted');
  result.setAttribute('role','status');
  const check = button('Check sign-in',async () => {
    result.className = 'muted';
    result.textContent = 'Checking with Bluesky…';
    const r = await api('bluesky',{action:'check'}).catch(error => ({ok:false,why:error.message}));
    result.className = r.ok ? 'muted' : 'warn';
    result.textContent = r.ok ? `Signed in as @${r.handle}: the app password works.${on ? '' : ' Press Resume to post automatically.'}` : r.why;
  });
  return block(panel,block(el('div',null,'actions'),toggle,check,block(el('label',null,'sortlabel'),el('span','Time between posts'),gap)),result);
}
// Ko-fi posts (kofiposts.js): an optional "support LarkPoint" post once or twice a day, Pacific time, while automatic
// posting is on. The times are picked once a day inside the windows chosen here.
const KOFI_HOURS = [10,11,12,13,14,15,16,17,18,19];
const hourText = h => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
function bskyKofi(k) {
  const panel = block(el('section',null,'panel bsky'),el('h2','Ko-fi posts'));
  panel.append(el('p',`A short, optional "support LarkPoint" post with the full Ko-fi link and Ko-fi's own link card: ${k.mode === 'off' ? 'off for now' : k.mode === 'once' ? 'once a day' : 'twice a day'}, Pacific time. The wording comes from ${k.pool} posts, so the day's two never match and none repeats within 2 weeks. They go out only while automatic posting is on, through the same gap as stories, so they never land close to one. While this is on, Review → Post to X has a Ko-fi card once a day too.`));
  if (k.mode !== 'off') panel.append(el('p',k.today.length ? `Today: ${k.today.map(p => p.time + (p.member ? ' (a membership post has this time)' : p.status === 'posted' ? ' (posted)' : p.status === 'failed' ? ' (didn\'t go out: see below)' : '')).join(' and ')}${k.weighted ? ', leaning toward the hours your posts do best' : ''}.` : 'Today: none.','muted'));
  const mode = el('select');
  for (const [value,text] of [['off','Off'],['once','Once a day'],['twice','Twice a day']]) mode.append(Object.assign(el('option',text),{value,selected:value === k.mode}));
  const hour = (minutes, name) => {
    const pick = el('select');
    for (const h of KOFI_HOURS) pick.append(Object.assign(el('option',hourText(h)),{value:String(h * 60),selected:h * 60 === minutes}));
    pick.setAttribute('aria-label',name);
    return pick;
  };
  const w = k.windows.map(([from,to],i) => [hour(from,`${i ? 'Second' : 'First'} window starts`),hour(to,`${i ? 'Second' : 'First'} window ends`)]);
  const row = (text, [from,to]) => block(el('div',null,'kofiwindow'),el('span',text),from,el('span','to'),to);
  const second = row('Second window',w[1]);
  const showSecond = () => { second.hidden = mode.value !== 'twice'; };
  mode.addEventListener('change',showSecond);
  showSecond();
  const save = button('Save Ko-fi posts',async () => {
    await api('bluesky',{action:'kofi',mode:mode.value,windows:w.map(([from,to]) => [Number(from.value),Number(to.value)])});
    notify(mode.value === 'off' ? 'Ko-fi posts are off.' : 'Saved. Today\'s times are picked again inside the new windows.');
    await render();
  },'primary');
  panel.append(block(el('div',null,'form'),block(el('label',null,'sortlabel'),el('span','How often'),mode),row('First window',w[0]),second,
    el('p','Between 10 AM and 7 PM, never in the morning or at night. Twice a day, the two posts are at least 4 hours apart.','muted small-print'),
    block(el('div',null,'actions'),save)));
  if (k.recent.length) {
    const list = el('ul',null,'bskylog');
    for (const r of k.recent) list.append(block(el('li',null,'bskyrow'),el('p',`${r.day} · ${r.status}${r.error ? ': ' + r.error : ''}`,'meta'),
      el('p',r.text.split('\n\n')[0]),r.link && outLink('Open on Bluesky ↗',r.link,'read')));
    panel.append(el('h3','The last 2 weeks'),list);
  }
  return panel;
}
// Membership posts (memberposts.js): one every 3 days in place of the later Ko-fi post, once the owner turns them on.
function bskyMembers(m) {
  const panel = block(el('section',null,'panel bsky'),el('h2','Membership posts'),
    el('p',`Five posts about the Ko-fi memberships, one every ${m.every} days, in order and then round again. Each takes that day's later Ko-fi time, so followers never get an extra ask, and it's always at least 4 hours after a Ko-fi post. It links the support page, and Review → Post to X gets it as a card. Turn this on once the tiers are live here and "Publish tier" is on for them on Ko-fi.`),
    el('p',m.on ? `On. Next: ${dateText(m.next)}, at that day's later Ko-fi time.` : 'Off for now.','muted'));
  const pick = el('select');
  for (const [value,text] of [['off','Off'],['on',`On, every ${m.every} days`]]) pick.append(Object.assign(el('option',text),{value,selected:(value === 'on') === m.on}));
  const save = button('Save membership posts',async () => {
    await api('bluesky',{action:'members',on:pick.value === 'on'});
    notify(pick.value === 'on' ? 'Membership posts are on.' : 'Membership posts are off.');
    await render();
  },'primary');
  panel.append(block(el('div',null,'form'),block(el('label',null,'sortlabel'),el('span','Membership posts'),pick),block(el('div',null,'actions'),save)));
  const list = el('ol',null,'bskylog');
  for (const text of m.posts) list.append(block(el('li',null,'bskyrow'),...text.split('\n\n').map(part => el('p',part))));
  panel.append(block(el('details'),el('summary','The five posts'),list));
  if (m.recent.length) {
    const sent = el('ul',null,'bskylog');
    for (const r of m.recent) sent.append(block(el('li',null,'bskyrow'),el('p',`${r.day} · ${r.status}${r.error ? ': ' + r.error : ''}`,'meta'),el('p',r.text.split('\n\n')[0]),r.link && outLink('Open on Bluesky ↗',r.link,'read')));
    panel.append(el('h3','The latest ones'),sent);
  }
  return panel;
}
// The daily Discord post (inviteposts.js): one invite a day to LarkPoint's Discord server, away from the other posts
// about the site, once the owner turns it on. Saving asks Discord about the invite first.
function bskyDiscord(d) {
  const panel = block(el('section',null,'panel bsky'),el('h2','Discord posts'),
    el('p',`One post a day inviting people to LarkPoint's Discord server, at a different time each day from 10 AM to 7 PM Pacific: about 2 hours or more from that day's Ko-fi, membership and map posts, and never less than an hour. The wording comes from ${d.posts.length} posts, so none repeats within 2 weeks. Before each one, LarkPoint asks Discord whether the invite still works. While this is on, Review → Post to X has a Discord card once a day too.`));
  const how = {posted:' (posted)',failed:' (didn\'t go out: see below)',late:' (that\'s over, so the next one is tomorrow)'};
  panel.append(el('p',!d.on ? 'Off for now.' : d.today ? `On. Today: ${d.today.time}${how[d.today.status] || ''}.` : 'On. No room for one today, between the other posts.','muted'));
  if (d.dead) panel.append(el('p',`Discord doesn't know this invite any more (checked ${caTime(d.dead)}), so nothing goes out. Make a new invite that never expires, paste it below and save.`,'warn'));
  const pick = el('select');
  for (const [value,text] of [['off','Off'],['on','On, once a day']]) pick.append(Object.assign(el('option',text),{value,selected:(value === 'on') === d.on}));
  const box = Object.assign(el('input'),{value:d.url,maxLength:120,spellcheck:false,autocomplete:'off'});
  const save = button('Save Discord posts',async () => {
    const on = pick.value === 'on', r = await api('bluesky',{action:'discord',on,url:box.value.trim()});
    notify(!on ? 'Discord posts are off.' : 'Discord posts are on. ' + (r.expires ? `This invite stops working ${caTime(r.expires)}, so make one that never expires.`
      : r.server ? `The invite opens ${r.server}.` : 'LarkPoint couldn\'t check the invite with Discord just now, so open it once yourself.'));
    await render();
  },'primary');
  panel.append(block(el('div',null,'form'),block(el('label',null,'sortlabel'),el('span','Discord posts'),pick),block(el('label'),el('span','Invite link'),box),block(el('div',null,'actions'),save)));
  const list = el('ol',null,'bskylog');
  for (const text of d.posts) list.append(block(el('li',null,'bskyrow'),el('p',text)));
  panel.append(block(el('details'),el('summary',`The ${d.posts.length} posts`),list));
  if (d.recent.length) {
    const sent = el('ul',null,'bskylog');
    for (const r of d.recent) sent.append(block(el('li',null,'bskyrow'),el('p',`${r.day} · ${r.status}${r.error ? ': ' + r.error : ''}`,'meta'),el('p',r.text.split('\n\n')[0]),r.link && outLink('Open on Bluesky ↗',r.link,'read')));
    panel.append(el('h3','The latest ones'),sent);
  }
  return panel;
}
// The weekly map post (mapposts.js): on Sundays from 2 PM Pacific, where the past week's stories happened.
function bskyMapPost(m) {
  const panel = block(el('section',null,'panel bsky'),el('h2','Weekly map post'),
    el('p','On Sundays from 2 PM Pacific, one English post says where the past week\'s stories happened: how many had a place on the map and the busiest places, with a link to the map at exactly that week. It goes through the same gap as story posts, and skips a week with nothing on the map.'),
    el('p',m.on ? `On. Next: ${caTime(m.next)}.` : 'Off for now.','muted'));
  const pick = el('select');
  for (const [value,text] of [['off','Off'],['on','On, every Sunday']]) pick.append(Object.assign(el('option',text),{value,selected:(value === 'on') === m.on}));
  const save = button('Save the map post',async () => {
    await api('bluesky',{action:'mappost',on:pick.value === 'on'});
    notify(pick.value === 'on' ? 'The map post is on: Sundays from 2 PM Pacific.' : 'The map post is off.');
    await render();
  },'primary');
  panel.append(block(el('div',null,'form'),block(el('label',null,'sortlabel'),el('span','Weekly map post'),pick),block(el('div',null,'actions'),save)));
  if (m.recent.length) {
    const list = el('ul',null,'bskylog');
    for (const r of m.recent) list.append(block(el('li',null,'bskyrow'),el('p',`${r.day} · ${r.status}${r.error ? ': ' + r.error : ''}`,'meta'),
      el('p',r.text.split('\n\n')[1] || r.text),r.link && outLink('Open on Bluesky ↗',r.link,'read')));
    panel.append(el('h3','The latest ones'),list);
  }
  return panel;
}
// Language posts: once a story's translations are approved, its Spanish, Portuguese and Chinese posts go out together.
function bskyLangs(l) {
  const panel = block(el('section',null,'panel bsky'),el('h2','Language posts'),
    el('p','Once a story\'s translations are approved in Review → Translations (and none of its translations still waits), its Spanish, Portuguese and Chinese posts go out on Bluesky one right after another, in that order. Each says it\'s a Claude translation and links that language\'s page. Only translations approved after this started go out, and only while automatic posting is on.'),
    el('p',l.waiting ? `${plural(l.waiting,'story waits','stories wait')} for its language posts, one story per run, through the same gap as stories.` : 'Nothing waiting.','muted'));
  if (l.recent.length) {
    const list = el('ul',null,'bskylog');
    for (const r of l.recent) list.append(block(el('li',null,'bskyrow'),el('p',`${r.lang} · ${r.status}${r.error ? ': ' + r.error : ''}`,'meta'),
      Object.assign(el('p',r.title),{lang:BSKY_HTML_LANG[r.lang] || r.lang}),r.link && outLink('Open on Bluesky ↗',r.link,'read')));
    panel.append(el('h3','Latest'),list);
  }
  return panel;
}
// Review → Post to Bluesky → Year in Feathers posts (yearposts.js): when they go out and how each language went. Shown
// until Jan 8, and after that only if they went out.
const BSKY_YEAR_LANGS = {en:'English',es:'Spanish',pt:'Portuguese',zh:'Chinese'};
const bskyYearShown = y => Boolean(y && (!y.late || y.posts.some(p => p.status)));
function bskyYear(y) {
  const panel = block(el('section',null,'panel bsky'),el('h2','Year in Feathers posts'),
    el('p',`From ${caTime(y.at)}, the first run sends Year in Feathers on Bluesky: in English, then Spanish, Portuguese and Chinese, one right after another, with the words of its X post in Review → Post to X. Each links that language's page. If automatic posting is off then, they go out once it's back on, until ${caTime(y.until)}.`),
    el('p',y.counted ? 'The year\'s numbers are counted.' : 'Waiting for the year\'s numbers: yearinfeathers.js counts them from an hour before the page appears.','muted'));
  const list = el('ul',null,'bskylog');
  for (const p of y.posts) list.append(block(el('li',null,'bskyrow'),
    el('p',`${BSKY_YEAR_LANGS[p.lang]} · ${p.status ? p.status + (p.error ? ': ' + p.error : '') : y.late ? 'not sent (too late now)' : 'not sent yet'}`,'meta'),
    p.link && outLink('Open on Bluesky ↗',p.link,'read')));
  panel.append(list);
  return panel;
}
const bskyGapText = minutes => minutes === 2 ? '2 to 3 minutes' : minutes < 60 ? `${minutes} minutes` : minutes === 60 ? '1 hour' : `${minutes / 60} hours`;
// A post's text box with Bluesky's count, and the "Post on Bluesky ↗" link kept in step with the text.
function bskyEditor(text, htmlLang, rows) {
  const box = el('textarea');
  box.value = text;
  box.rows = rows;
  box.maxLength = 3000;
  box.lang = htmlLang;
  const count = el('span','','meta');
  const go = outLink('Post on Bluesky ↗','#','btn primary');
  const sync = () => {
    const n = bskyCount(box.value.trim());
    count.textContent = `${n} of ${BSKY_LIMIT} characters` + (n > BSKY_LIMIT ? ': too long for Bluesky' : '');
    count.className = n > BSKY_LIMIT ? 'meta error' : 'meta';
    go.href = BSKY_INTENT + encodeURIComponent(box.value.trim());
  };
  box.addEventListener('input',sync);
  sync();
  return {box,count,go,field:block(el('div',null,'form'),block(el('label'),el('span','Post text (you can edit it)'),box))};
}
function bskyStories(data) {
  const n = data.stories.length;
  const panel = block(el('section',null,'panel bsky'),el('h2','New stories'),
    el('p',(n ? `${n} ${n === 1 ? 'story' : 'stories'} published in the last 3 days and not marked for Bluesky yet, newest first. `
      : 'Nothing waiting. A story you publish waits here for 3 days, until you post or skip it. ') +
      'Stories are in English only for now, so their posts are too.','muted'));
  for (const story of data.stories) panel.append(bskyStoryCard(story));
  return panel;
}
function bskyStoryCard(story) {
  const e = bskyEditor(story.text,BSKY_HTML_LANG[story.lang],6);
  const key = {kind:'story',ref:String(story.id),lang:story.lang};
  const actions = el('div',null,'actions');
  const mark = async action => {
    await api('bluesky',{action,...key,...(action === 'posted' ? {text:e.box.value} : {})});
    e.box.disabled = true;
    actions.replaceChildren(el('span',action === 'posted' ? 'Marked as posted.' : 'Skipped.','muted'),
      button('Undo',async () => { await api('bluesky',{action:'undo',...key}); await render(); },'textbtn'));
  };
  // The link opens Bluesky in a new tab or the Bluesky app; the post is marked as posted here at the same time.
  e.go.addEventListener('click',() => { mark('posted').catch(error => notify(error.message)); });
  block(actions,e.go,button('Skip',() => mark('skip')),button('Mark as posted',() => mark('posted'),'textbtn'));
  return block(el('article',null,'bskypost'),
    block(el('div',null,'rowhead'),el('span',story.category,'tag'),el('span','Published ' + caTime(story.reviewed_at),'meta')),
    block(el('h3'),link(story.title,story.url)),e.field,e.count,actions);
}
// "Posts about LarkPoint" (xdrafts.js): the same texts as in Post to X, with Bluesky's own marks.
function bskyAbout(data) {
  const d = data.about;
  const section = block(el('section',null,'panel bsky'),el('h2','Posts about LarkPoint'),
    el('p',`${d.set}: the same ${d.posts.length} posts as in Post to X, in each language they were written in. Marking one here marks it for Bluesky only.`,'muted'));
  const chips = el('div',null,'chips');
  for (const [code,name] of data.langs) {
    const left = d.posts.filter(p => !p.marks[code]).length;
    const chip = button(`${name} (${left} to post)`,() => { bskyLang = code; main.replaceChildren(reviewPage(data)); },'chip');
    chip.setAttribute('aria-pressed',String(code === bskyLang));
    chip.lang = BSKY_HTML_LANG[code];
    chips.append(chip);
  }
  section.append(chips);
  for (const post of d.posts) section.append(bskyAboutCard(post,bskyLang,data));
  return section;
}
function bskyAboutCard(post, lang, data) {
  const e = bskyEditor(post.texts[lang] || '',BSKY_HTML_LANG[lang],4);
  const actions = el('div',null,'actions');
  const mark = async action => {
    await api('bluesky',{action,kind:'about',ref:post.id,lang,...(action === 'posted' ? {text:e.box.value} : {})});
    post.marks[lang] = action === 'posted' ? {status:'posted',how:'tap',at:Math.floor(Date.now() / 1000)} : null;
    main.replaceChildren(reviewPage(data));
  };
  e.go.addEventListener('click',() => { mark('posted').catch(error => notify(error.message)); });
  const copy = button('Copy',() => copyText(e.box.value.trim(),'Post copied. Paste it into Bluesky.'));
  const m = post.marks[lang];
  if (m) block(actions,el('span',`${m.how === 'auto' ? 'Posted automatically' : m.how === 'found' ? 'Found on Bluesky' : m.status === 'skipped' ? 'Skipped' : 'Marked posted'} ${caTime(m.at)}.`,'muted'),
    copy,m.how === 'tap' && button('Undo',() => mark('undo'),'textbtn'));
  else block(actions,e.go,copy,button('Mark as posted',() => mark('posted'),'textbtn'));
  return block(el('article',null,'bskypost bskyabout'),el('h3',post.topic),e.field,e.count,actions);
}
// The post log, newest first, in California time: what was marked here (and posted automatically, once that's on).
function bskyLog(data) {
  const panel = block(el('section',null,'panel bsky'),el('h2','Post log'),
    el('p','Every Bluesky post, newest first, in California time: marked here, posted automatically, or found on LarkPoint\'s account. Rows are kept for 90 days.','muted'),
    data.profile && outLink('Open LarkPoint on Bluesky ↗',data.profile,'read'));
  if (!data.log.length) return block(panel,el('p','Nothing posted on Bluesky yet.','muted'));
  const names = Object.fromEntries(data.langs);
  const list = el('ul',null,'bskylog');
  for (const row of data.log) {
    const lang = el('span',names[row.lang] || row.lang,'badge');
    lang.lang = BSKY_HTML_LANG[row.lang] || row.lang;
    const title = block(el('p',null,'bskytitle'),row.url ? link(row.title,row.url) : el('span',row.title),
      row.kind === 'about' && el('span',' · post about LarkPoint','meta'));
    list.append(block(el('li',null,'bskyrow'),
      block(el('div',null,'rowhead'),block(el('span',null,'bskychips'),el('span',BSKY_STATUS[row.status] || row.status,'badge bskystatus ' + row.status),lang),
        el('span',caTime(row.posted_at || row.created_at) + ({auto:' · automatic',found:' · found on Bluesky'}[row.how] || ' · marked by you'),'meta')),
      title,row.link && outLink('View on Bluesky ↗',row.link,'read'),row.error && el('p',row.error,'error'),
      (row.attempts > 1 || (row.status === 'failed' && row.next_try_at)) && el('p',[row.attempts > 1 && `${row.attempts} tries`,
        row.status === 'failed' && row.next_try_at && `next try about ${caTime(row.next_try_at)}`].filter(Boolean).join(' · '),'meta'),
      row.status === 'failed' && row.how === 'auto' && block(el('div',null,'actions'),button('Retry',async () => {
        await api('bluesky',{action:'retry',kind:row.kind,ref:row.ref,lang:row.lang});
        notify(data.auto?.on > 0 && !data.auto.halt ? 'It goes out at the next run (every minute, once the gap since the last post is over).' : 'It goes out at the next run once automatic posting is on.');
        await render();
      }))));
  }
  return block(panel,list);
}
// Review → Slides (carousel.js; the share-picture Worker draws the slides, cards/src/slides.js): three tall slides per
// new story, to post by hand on Instagram, Threads, TikTok and Facebook, and a "What we don't know yet" post for X and
// Bluesky. Nothing here posts or marks anything: the buttons download or share the files, copy text, or open an app's
// own composer, and you press Post there.
const SLIDE_NAMES = ['What happened','What remains unclear','Sources'];
function slidesArea(page, data) {
  const n = data.stories.length;
  if (!n) {
    page.append(newPanel('Nothing here yet',`A story you publish shows here for ${data.days} days, with its slides, a caption and a "What we don't know yet" post.`));
    return;
  }
  page.append(el('p',`${n} ${n === 1 ? 'story' : 'stories'} published in the last ${data.days} days, newest first. Tap a slide to see it full size.`,'muted'));
  for (const story of data.stories) page.append(slideCard(story));
}
// Phones and tablets get the share sheet (Save to Photos, or straight into Instagram and the rest); computers download.
const canShareFiles = () => matchMedia('(pointer: coarse)').matches && typeof navigator.canShare === 'function' &&
  navigator.canShare({files:[new File([''],'slide.png',{type:'image/png'})]});
// A story's three slides as files. If the share-picture Worker isn't answering, /og/ sends the site-wide picture instead
// (a redirect), and that's never saved as a slide.
async function slideFiles(story) {
  return Promise.all(story.slides.map(async slide => {
    const res = await fetch(slide.src);
    if (!res.ok || res.redirected || !(res.headers.get('Content-Type') || '').startsWith('image/png'))
      throw new Error('The slides aren\'t ready: the share-picture Worker didn\'t send them. Try again in a minute.');
    return new File([await res.blob()],slide.file,{type:'image/png'});
  }));
}
function saveFile(file) {
  const href = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'),{href,download:file.name});
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href),60000);
}
function slideCard(story) {
  const thumbs = el('div',null,'slidethumbs');
  story.slides.forEach((slide,i) => {
    const img = Object.assign(el('img'),{src:slide.src,alt:`Slide ${i + 1} of 3: ${SLIDE_NAMES[i]}`,loading:'lazy',decoding:'async',width:216,height:270});
    thumbs.append(block(outLink('',slide.src),img));
  });
  const status = el('p',null,'muted small-print');
  status.setAttribute('role','status');
  const share = canShareFiles();
  const get = button(share ? 'Save or share slides' : 'Download slides',async () => {
    status.textContent = 'Getting the slides…';
    try {
      const files = await slideFiles(story);
      if (share) {
        try {
          await navigator.share({files});
          status.textContent = '';
          return;
        } catch (error) {
          if (error.name === 'AbortError') { status.textContent = ''; return; }
          // Anything else (the tap was too long ago for the share sheet, say): download them instead.
        }
      }
      for (const file of files) saveFile(file);
      status.textContent = 'Downloaded 3 slides. Your browser may ask once to allow several downloads.';
    } catch (error) { status.textContent = error.message; }
  },'primary');
  const caption = button('Copy caption',() => copyText(story.caption,'Caption copied. Paste it under the slides.'));
  return block(el('article',null,'panel slidecard'),
    block(el('div',null,'rowhead'),el('span',story.category,'tag'),el('span','Published ' + caTime(story.reviewed_at),'meta')),
    block(el('h2'),link(story.title,story.url)),thumbs,block(el('div',null,'actions'),get,caption),status,
    block(el('section',null,'slidepost'),el('h3','What we don\'t know yet'),
      ...(story.unknown ? unknownEditor(story.unknown) : [el('p','This story lists nothing as unclear, so it has no post.','muted')])));
}
// The post's text box with both apps' counts, and links that open X's or Bluesky's composer with the text filled in.
function unknownEditor(text) {
  const box = el('textarea');
  box.value = text;
  box.rows = 6;
  box.maxLength = 1000;
  box.lang = 'en';
  const count = el('span','','meta');
  const bsky = outLink('Post on Bluesky ↗','#','btn primary'), x = outLink('Post on X ↗','#','btn');
  const sync = () => {
    const words = box.value.trim(), nx = xCount(words), nb = bskyCount(words), long = nx > 280 || nb > BSKY_LIMIT;
    count.textContent = `X: ${nx} of 280 · Bluesky: ${nb} of ${BSKY_LIMIT}` + (long ? ': too long' : '');
    count.className = long ? 'meta error' : 'meta';
    bsky.href = BSKY_INTENT + encodeURIComponent(words);
    x.href = X_INTENT + encodeURIComponent(words);
  };
  box.addEventListener('input',sync);
  sync();
  return [block(el('div',null,'form'),block(el('label'),el('span','Post text (you can edit it)'),box)),count,
    block(el('div',null,'actions'),bsky,x,button('Copy',() => copyText(box.value.trim(),'Post copied.')))];
}
const FEEDBACK_LANG_NAMES = {es:'Spanish',pt:'Portuguese (Brazil)',zh:'Chinese (Simplified)'};
function feedbackArea(page, data) {
  if (!data.items.length) {
    page.append(newPanel('No feedback yet','Messages people send with the feedback form (linked at the bottom of every page) show up here.'));
    return;
  }
  const fresh = data.items.filter(f => !f.read_at).map(f => f.id);
  if (fresh.length > 1) page.append(block(el('div',null,'actions'),button(`Mark all ${fresh.length} new as read`,() => decide(fresh,'read',true))));
  for (const f of data.items) {
    page.append(block(el('article',null,'panel feedback' + (f.read_at ? '' : ' unread')),
      block(el('div',null,'rowhead'),el('span',f.read_at ? 'Read' : 'New','tag'),f.about_translation ? el('span','Translation','tag') : null,
        el('span',`${when(f.created_at)} · ${f.username ? 'from ' + f.username : 'no username given'}${f.lang ? ` · sent in ${FEEDBACK_LANG_NAMES[f.lang] || f.lang}` : ''}`,'meta')),
      el('h3',f.title),el('p',f.message,'message'),
      f.lang && (f.title_en || f.message_en) ? block(el('div',null,'feedback-english'),el('p','In English (automatic translation):','muted small-print'),
        f.title_en ? el('h4',f.title_en) : null,f.message_en ? el('p',f.message_en,'message') : null) : null,
      block(el('div',null,'actions'),
        f.read_at ? button('Mark as new',() => decide([f.id],'unread')) : button('Mark as read',() => decide([f.id],'read'),'primary'),
        button('Delete',() => decide([f.id],'delete'),'danger'))));
  }
}
// "3 stories", "1 story": a count with its noun, used across Review.
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function reportsArea(page, data) {
  page.append(linkCheckPanel(data.links || {}));
  if (!data.items.length) {
    page.append(newPanel('No reports','When a reader uses "Report a problem" on a story, or the link check finds a source link that\'s gone, it shows up here.'));
    return;
  }
  const groups = new Map();
  for (const r of data.items) {
    if (!groups.has(r.story_id)) groups.set(r.story_id,[]);
    groups.get(r.story_id).push(r);
  }
  for (const items of groups.values()) {
    const s = items[0], open = items.filter(r => !r.resolved_at).map(r => r.id);
    const href = storyHref(s.story_id);
    const status = open.length ? `${open.length > 1 ? '⚑ ' : ''}${open.length} open ${open.length === 1 ? 'report' : 'reports'}` : 'Handled';
    page.append(block(el('article',null,'panel report' + (open.length > 1 ? ' flagged' : open.length ? ' unread' : '')),
      block(el('div',null,'rowhead'),el('span',status,'tag'),el('span',s.category + (s.live ? '' : ' · not on the public site now'),'meta')),
      block(el('h3'),s.live ? link(s.title,href) : el('span',s.title)),reportLines(items),
      s.has_video ? el('p','This story has a video in Flybys. If a report asks for the video to come off (its owner can ask with "Your video?"), take it off: the story stays as it is.','small-print muted') : null,
      block(el('div',null,'actions'),s.live && link('Open and edit →',href,'read'),
        s.has_video ? button('Take the video off',async () => {
          if (!confirm(`Take the video off “${s.title}”? Its short goes back to text only.`)) return;
          await api('videos',{action:'remove',story:s.story_id});
          notify('Video removed. Mark the report handled when you\'re done.');
          await render();
        }) : null,
        open.length ? button(open.length > 1 ? `Mark all ${open.length} handled` : 'Mark as handled',() => decide(open,'resolve'),'primary')
          : button('Reopen',() => decide(items.map(r => r.id),'reopen')),
        button(items.length > 1 ? `Delete all ${items.length}` : 'Delete',() => decide(items.map(r => r.id),'dismiss'),'danger'))));
  }
}
// The automatic link check: what it did this week, and a button to run it now on a few links.
function linkCheckPanel(links) {
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const week = `Last 7 days: ${plural(links.week || 0,'link','links')} opened, ${links.reported || 0} reported` +
    (links.suspect ? `, ${plural(links.suspect,'link looks','links look')} gone and will be checked again before being reported.` : '.');
  return block(el('section',null,'panel linkcheck'),el('h2','Automatic link check'),
    el('p','Every source link on a public story is opened about every 5 days, a few at a time overnight. A link that\'s gone (the page or the whole website) on two checks at least 20 hours apart is reported here. Sites that block the check or are briefly down are never reported.','small-print'),
    el('p',week,'small-print muted'),
    block(el('div',null,'actions'),button('Check 8 links now',async () => {
      const r = await api('moderation',{action:'linkcheck'});
      await render();
      notify(r.checked ? `Opened ${plural(r.checked,'link','links')}${r.reported ? `, reported ${r.reported}` : ''}.` : 'Every link has been checked recently. Nothing to do.');
    })));
}
// Review > Translations (translations.js): what waits, and what was decided in the last 7 days, with the English beside each.
function translationsReview(page, data) {
  if (!data.items.length) {
    page.append(newPanel('No translations yet','When Claude translates a published story into Spanish, Portuguese or Chinese, the translation waits here for you to approve or reject.'));
    return;
  }
  const waiting = data.items.filter(x => x.status === 'pending'), decided = data.items.filter(x => x.status !== 'pending');
  page.append(el('h2',`Waiting for you (${waiting.length})`,'areahead'));
  // Approve all: every waiting translation whose English hasn't changed since; one confirm says how many.
  const ready = waiting.filter(x => x.current);
  if (ready.length > 1) page.append(block(el('div',null,'actions'),button(`Approve all ${ready.length}`,async () => {
    const stale = waiting.length - ready.length;
    if (!confirm(`Approve all ${ready.length} waiting translations? Readers in each language see them right away.${stale ? ` ${stale} out of date ${stale === 1 ? 'stays' : 'stay'} here.` : ''}`)) return;
    await decide(ready.map(x => x.id),'trapprove');
  },'primary')));
  page.append(...(waiting.length ? waiting.map(translationRow) : [el('p','Nothing waiting.','muted')]));
  if (decided.length) page.append(el('h2','Decided in the last 7 days','areahead'),...decided.map(translationRow));
}
function translationRow(x) {
  const lang = {es:'es-US',pt:'pt-BR',zh:'zh-Hans'}[x.lang] || 'en';
  const inLang = node => Object.assign(node,{lang});
  const text = (value, own = true) => paragraphList(value).map(line => own ? inLang(el('p',line)) : el('p',line));
  return block(el('article',null,'panel note' + (x.status === 'pending' ? ' unread' : '')),
    block(el('div',null,'rowhead'),el('span',{pending:'Waiting',published:'Approved',rejected:'Rejected'}[x.status],'tag'),
      el('span',`${x.language} · ${x.category} · ${when(x.created_at)}${x.live ? '' : ' · story not on the public site now'}`,'meta')),
    !x.current && el('p','⚠ The English story changed after this was translated, so readers won\'t see it. Reject it and translate the story again.','warn small-print'),
    inLang(block(el('h3'),x.live ? link(x.title,storyHref(x.story_id)) : el('span',x.title))),
    x.facts && inLang(factList(x.facts,'storyfacts',{plain:true})),
    el('h4','What happened'),...text(x.summary),el('h4','What remains unclear'),...text(x.unclear),
    block(el('details',null,'english'),el('summary','English original'),el('h4',x.english.title),
      x.english.facts && factList(x.english.facts,'storyfacts',{plain:true}),...text(x.english.summary,false),
      el('h4','What remains unclear'),...text(x.english.unclear,false)),
    block(el('div',null,'actions'),
      x.status !== 'published' && button(x.status === 'pending' ? 'Approve' : 'Approve after all',() => decide([x.id],'trapprove'),'primary'),
      x.status !== 'rejected' && button(x.status === 'published' ? 'Take it down' : 'Reject',() => decide([x.id],'trreject'))));
}
function notesArea(page, data) {
  if (!data.items.length) {
    page.append(newPanel('No reader notes yet','When a signed-in reader suggests a note on a story, it shows up here for you to approve or reject.'));
    return;
  }
  const waiting = data.items.filter(n => n.status === 'pending'), decided = data.items.filter(n => n.status !== 'pending');
  page.append(el('h2',`Waiting for you (${waiting.length})`,'areahead'),...(waiting.length ? waiting.map(noteRow) : [el('p','Nothing waiting.','muted')]));
  if (decided.length) page.append(el('h2','Decided','areahead'),...decided.map(noteRow));
}
function noteRow(n) {
  const href = storyHref(n.story_id);
  return block(el('article',null,'panel note' + (n.status === 'pending' ? ' unread' : '')),
    block(el('div',null,'rowhead'),el('span',{pending:'Waiting',shown:'Approved',rejected:'Rejected'}[n.status],'tag'),
      el('span',`${n.category} · ${when(n.created_at)} · ${n.username ? 'from ' + n.username : 'account deleted'}${n.live ? '' : ' · story not on the public site now'}`,'meta')),
    block(el('h3'),n.live ? link(n.title,href) : el('span',n.title)),
    el('p',n.text,'message'),
    block(el('p',null,'small-print address'),el('span','Source: '),sourceLink(n.source,n.source) || el('span',n.source)),
    n.flags.length ? block(el('div',null,'flagbox'),el('p','⚠ The wording check flagged these, and the writer sent it anyway:','warn small-print'),flagList(n.flags,biasCheck?.BIAS_KINDS || {}))
      : el('p','Wording check: nothing flagged.','small-print muted'),
    block(el('div',null,'actions'),
      n.status !== 'shown' && button(n.status === 'pending' ? 'Approve' : 'Approve after all',() => decide([n.id],'shownote'),'primary'),
      n.status !== 'rejected' && button(n.status === 'shown' ? 'Take it down' : 'Reject',() => decide([n.id],'hidenote')),
      button('Delete',() => decide([n.id],'deletenote'),'danger')));
}
function commentRow(c, extra) {
  const href = storyHref(c.story_id);
  return block(el('article',null,'panel commentrow' + (c.status === 'held' ? ' flagged' : c.reports ? ' unread' : '')),
    block(el('div',null,'rowhead'),el('span',c.status === 'held' ? 'Held' : c.reports ? `${c.reports} ${c.reports === 1 ? 'report' : 'reports'}` : 'Shown','tag'),
      el('span',`${when(c.created_at)} · ${c.username}`,'meta')),
    block(el('p',null,'small-print'),el('span','On: '),c.live ? link(c.title,href) : el('span',c.title + ' (not on the public site now)')),
    // A reply (replies go one level deep) shows what it answers.
    c.parent_id && (c.parent_username ? block(el('p',null,'small-print replyto'),el('strong',`Reply to ${c.parent_username}: `),
      el('span',c.parent_body.length > 160 ? c.parent_body.slice(0,160) + '…' : c.parent_body)) : el('p','Reply to a comment that was deleted.','small-print replyto')),
    el('p',c.body,'message commentbody'),
    c.reason && el('p',c.reason + '.','small-print muted'),
    block(el('div',null,'actions'),...extra));
}
async function moderate(data, done) {
  await api('moderation',data);
  if (done) notify(done);
  await render();
}
function commentsArea(page, data) {
  const check = data.check.map(c => commentRow(c,[
    button(c.status === 'held' ? 'Show it' : 'Keep it (clear reports)',() => decide([c.id],'showcomment'),'primary'),
    c.status !== 'removed' && button('Remove',() => decide([c.id],'removecomment')),
    button('Block account',async () => {
      if (!confirm(`Block ${c.username} from commenting? All of their comments will be removed.`)) return;
      await moderate({action:'block',comment:c.id},`${c.username} can't comment any more.`);
    },'danger')]));
  page.append(el('h2',`Needs a look (${data.check.length})`,'areahead'),...(check.length ? check : [el('p','Nothing held or reported right now.','muted')]));
  if (data.latest.length) {
    const latest = block(el('details',null,'panel latest'),el('summary',`Latest comments (${data.latest.length})`));
    for (const c of data.latest) latest.append(commentRow(c,[button('Remove',() => decide([c.id],'removecomment'))]));
    page.append(latest);
  }
  // Settings: on or off, extra words, blocked accounts.
  const settings = block(newPanel('Comment settings'),
    el('p',data.on ? 'Comments are on: signed-in readers can post on public stories.' : 'Comments are off: no story shows comments, and nobody can post.'),
    block(el('div',null,'actions'),button(data.on ? 'Turn comments off' : 'Turn comments on',() => moderate({action:'comments',on:!data.on},data.on ? 'Comments are off.' : 'Comments are on.'))));
  const built = data.builtIn;
  settings.append(el('h3','Built-in checks'),el('p',`Every comment is checked before it's saved. ${built?.star ? `${built.star} swear words (and look-alike spellings) are starred out, and ${built.hold} slurs hold the comment for you. ` : ''}`+
    'Threats and phrases telling someone to hurt themselves are held too, and so is each account\'s first comment, until you show one of its comments. '+
    'Links, email addresses, phone numbers and street addresses are refused, so they\'re never saved. A comment that 3 readers report is hidden until you check it.','small-print muted'));
  settings.append(el('h3','Your word list'),el('p','Words added here are checked as whole words, on top of the built-in list. "Star out" hides the word like f***; "Hold" keeps the comment back until you show it.','small-print muted'));
  if (data.words.length) {
    const list = el('ul',null,'reports');
    for (const w of data.words) list.append(block(el('li'),el('strong',w.word),el('span',w.action === 'hold' ? ' · holds the comment' : ' · starred out','meta'),
      button('Remove',() => moderate({action:'dropword',word:w.word},`"${w.word}" removed from the list.`),'textbtn sm')));
    settings.append(list);
  }
  const [wordLabel,word] = field('Word or phrase','text',{maxLength:40,required:true,autocomplete:'off'});
  const mode = el('select');
  for (const [value,label] of [['star','Star it out'],['hold','Hold the comment']]) { const o = el('option',label); o.value = value; mode.append(o); }
  const modeLabel = block(el('label','What to do'),mode);
  settings.append(form('Add word',[wordLabel,modeLabel],() => moderate({action:'addword',word:word.value,mode:mode.value},`"${word.value.trim().toLowerCase()}" added.`)));
  settings.append(el('h3','Blocked accounts'));
  if (data.blocked.length) {
    const list = el('ul',null,'reports');
    for (const name of data.blocked) list.append(block(el('li'),el('strong',name),button('Unblock',() => moderate({action:'unblock',username:name},`${name} can comment again.`),'textbtn sm')));
    settings.append(list);
  } else {
    settings.append(el('p','None.','muted'));
  }
  page.append(settings);
}
// Review → Corrections: fixes that bots propose for published stories (bot.js). Nothing on a story changes until
// the admin applies one; then it shows like any correction, dated today.
function fixesArea(page, data) {
  if (!data.items.length) {
    page.append(newPanel('No proposed corrections','When a bot with the corrections scope proposes a fix to a published story, it shows up here with its sources.'));
    return;
  }
  const waiting = data.items.filter(f => f.status === 'pending'), decided = data.items.filter(f => f.status !== 'pending');
  page.append(el('h2',`Waiting for you (${waiting.length})`,'areahead'),...(waiting.length ? waiting.map(fixRow) : [el('p','Nothing waiting.','muted')]));
  if (decided.length) page.append(el('h2','Decided','areahead'),...decided.map(fixRow));
}
// A draft's or story's source video, for the admin: where it's from, a link to watch it on YouTube, and Remove.
function videoNote(v, storyId, storyTitle) {
  return block(el('p',null,'small-print videonote'),el('span',`▶ Video for Flybys: ${v.source}, “${videoTitle(v)}” (YouTube channel: ${v.channel || 'unknown'}). `),
    v.uncited && el('span','⚠ Uncited: not one of the story\'s sources, so Flybys shows “No cite found”. ','warn'),
    videoLink(v,'Watch it ↗'),el('span',' · '),
    button('Remove video',async () => {
      if (!confirm(`Take the video off “${storyTitle}”? Its short goes back to text only.`)) return;
      await api('videos',{action:'remove',story:storyId});
      notify('Video removed.');
      await render();
    },'textbtn sm'));
}
// Review → Videos: source videos offered for published stories (videoreview.js). A story only changes when one is added.
const VIDEO_STATUS = {pending:'Waiting',added:'Added',dismissed:'Dismissed'};
// The clip scout and the video guard (clipscout.js): what their last run did, and what the guard took off.
const GUARD_WHY = {gone:'deleted or made private on YouTube',blocked:'its owner stopped other sites playing it',kids:'Made for Kids'};
function clipsPanel(c) {
  const run = c?.run;
  const panel = newPanel('Clip scout and video guard',run
    ? `Last run ${when(run.at)}: the scout read the YouTube Shorts of ${run.feeds} of ${run.channels} channels and offered ${run.offers} ${run.offers === 1 ? 'video' : 'videos'}; the guard asked YouTube about ${run.checked} ${run.checked === 1 ? 'video' : 'videos'} on stories and took off ${run.removed}.`
    : 'Every 3 hours the clip scout looks for new YouTube Shorts on official news channels that match the last 3 days\' stories and offers them here, and the video guard asks YouTube again about the videos already on stories. It hasn\'t run yet.');
  panel.append(el('p',c?.kids ? 'Made for Kids: checked with your YouTube API key. Such videos are never offered, and come off a story by themselves.'
    : 'Made for Kids: not checked. YouTube asks sites to look this up for every video they play; add the YOUTUBE_API_KEY secret to turn it on (README.md).',c?.kids ? 'small-print muted' : 'small-print warn'));
  if (run?.error) panel.append(el('p',`The last run stopped early: ${run.error}`,'warn small-print'));
  if (c?.removed?.length) {
    const list = el('ul',null,'reports');
    for (const r of c.removed) list.append(block(el('li'),el('span',`${r.story_title || 'Story ' + r.story_id}: “${r.title || r.youtube}”`),
      el('span',` · ${GUARD_WHY[r.status] || r.status} · ${when(r.removed_at)}`,'meta')));
    panel.append(el('h3','Taken off by the guard (last 30 days)'),list);
  }
  return panel;
}
function videosArea(page, data) {
  page.append(clipsPanel(data.clips));
  if (!data.items.length) {
    page.append(newPanel('No videos offered','When a draft brings a short video for a published story, or the clip scout finds one, from one of its own sources or (marked uncited) another established outlet, it waits here for you.'));
    return;
  }
  const waiting = data.items.filter(o => o.status === 'pending'), decided = data.items.filter(o => o.status !== 'pending');
  page.append(el('h2',`Waiting for you (${waiting.length})`,'areahead'));
  // Approve all: one video per public story, never one that would replace a story's current video (those, and a second
  // offer for the same story, stay here for a look). One confirm says how many, and how many the clip scout found.
  const ready = [], stories = new Set();
  for (const o of waiting) {
    if (!o.live || stories.has(o.story_id) || (o.current && o.current.id !== o.youtube)) continue;
    stories.add(o.story_id);
    ready.push(o);
  }
  if (ready.length > 1) page.append(block(el('div',null,'actions'),button(`Approve all ${ready.length}`,async () => {
    const scout = ready.filter(o => o.found_by === 'scout').length, uncited = ready.filter(o => o.uncited).length, left = waiting.length - ready.length;
    const kinds = [scout && `${scout} found by the clip scout`,uncited && `${uncited} uncited`].filter(Boolean).join(' and ');
    if (!confirm(`Add all ${ready.length} videos to their stories?${kinds ? ` ${kinds}.` : ''}${left ? ` ${left} stay here for you (a second video for a story, one that would replace a story's video, or a story that isn't public).` : ''}`)) return;
    let added = 0;
    try {
      for (const o of ready) { await api('videos',{action:'add',id:o.id}); added++; }
      notify(`Added ${added} ${added === 1 ? 'video' : 'videos'} to their stories.`);
    } catch (e) { notify(`Added ${added}. Then: ${e.message}`); }
    await refreshReviewCount();
    await render();
  },'primary')));
  page.append(...(waiting.length ? waiting.map(videoRow) : [el('p','Nothing waiting.','muted')]));
  if (decided.length) page.append(el('h2','Decided','areahead'),...decided.map(videoRow));
}
function videoRow(o) {
  const href = storyHref(o.story_id), waiting = o.status === 'pending';
  const v = {id:o.youtube,source:o.source,channel:o.channel,title:o.title};
  const onStory = o.current?.id === o.youtube;
  const done = async message => { notify(message); await refreshReviewCount(); await render(); };
  const dismiss = button('Dismiss',async () => { await api('videos',{action:'dismiss',id:o.id}); await done('Dismissed. The story is unchanged.'); });
  const about = `${o.category} · offered ${when(o.created_at)}${o.decided_at ? ` · ${(VIDEO_STATUS[o.status] || o.status).toLowerCase()} ${when(o.decided_at)}` : ''}`;
  return block(el('article',null,'panel note' + (waiting ? ' unread' : '')),
    block(el('div',null,'rowhead'),el('span',VIDEO_STATUS[o.status] || o.status,'tag'),el('span',about + (o.live ? '' : ' · story not on the public site now'),'meta')),
    block(el('h3'),o.live ? link(o.story_title,href) : el('span',o.story_title)),
    el('p',`${o.source}: “${videoTitle(v)}”`,'message'),
    block(el('p',null,'small-print muted'),el('span',`From the YouTube channel “${o.channel}”. `),videoLink(v,'Watch it on YouTube ↗')),
    o.found_by === 'scout' && el('p',`Found by the clip scout, not offered with the draft: check it's the moment itself before you add it. ${o.note || ''}`.trim(),'small-print muted'),
    o.uncited && el('p',`⚠ Uncited: ${o.source} isn't one of the story's sources. Flybys shows it with “No cite found” and “If it's yours, enter here” for the video's owner.`,'warn small-print'),
    waiting && o.current && !onStory && el('p',`⚠ This replaces the story's current video: ${o.current.source}, “${videoTitle(o.current)}”.`,'warn small-print'),
    waiting && block(el('div',null,'actions'),
      o.live && button('Add to the story',async () => {
        await api('videos',{action:'add',id:o.id});
        await done('Added. The story\'s short shows the video now.');
      },'primary'),dismiss),
    !waiting && onStory && block(el('div',null,'actions'),button('Remove from the story',async () => {
      if (!confirm(`Take this video off “${o.story_title}”?`)) return;
      await api('videos',{action:'remove',story:o.story_id});
      await done('Video removed from the story.');
    })));
}
const FIX_STATUS = {pending:'Waiting',applied:'Applied',dismissed:'Dismissed'};
const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./,''); } catch { return ''; } };
function fixRow(f) {
  const href = storyHref(f.story_id), waiting = f.status === 'pending';
  const sources = el('ul',null,'reports');
  for (const s of f.sources) sources.append(block(el('li'),sourceLink(s.url,s.name) || el('span',s.name),el('span',` · ${hostOf(s.url)}`,'meta'),
    s.note && el('p',s.note,'small-print muted')));
  const summary = f.summary && block(el('details',null,'fixsummary'),el('summary',waiting ? 'It also rewrites the summary: compare' : 'It also rewrote the summary'),
    el('p',waiting ? 'Summary now:' : 'Summary before:','small-print muted'),el('p',waiting ? f.current_summary : '(not kept)','message'),
    el('p','Proposed summary:','small-print muted'),el('p',f.summary,'message'));
  const when_ = `${f.category} · ${when(f.created_at)} · from the ${f.bot} bot${f.decided_at ? ` · ${FIX_STATUS[f.status].toLowerCase()} ${when(f.decided_at)}` : ''}`;
  return block(el('article',null,'panel note' + (waiting ? ' unread' : '')),
    block(el('div',null,'rowhead'),el('span',FIX_STATUS[f.status] || f.status,'tag'),el('span',when_ + (f.live ? '' : ' · story not on the public site now'),'meta')),
    block(el('h3'),f.live ? link(f.title,href) : el('span',f.title)),
    el('p','Correction readers would see:','small-print muted'),el('p',f.correction,'message'),
    waiting && f.current_correction && el('p',`⚠ This replaces the story's current correction${f.corrected_at ? ` (${day(f.corrected_at)})` : ''}: "${f.current_correction}"`,'warn small-print'),
    summary,
    el('p',f.sources.length === 1 ? 'Source the bot gave:' : 'Sources the bot gave:','small-print muted'),sources,
    f.reason && block(el('p',null,'small-print'),el('strong','Why: '),el('span',f.reason)),
    waiting && f.live && block(el('div',null,'actions'),
      button('Apply to the story',async () => {
        if (!confirm(`Apply this correction${f.summary ? ' and the new summary' : ''} to "${f.title}"? Readers see it right away, dated today.`)) return;
        await api('bots',{action:'apply',id:f.id});
        notify('Applied. The story shows the correction now.');
        await refreshReviewCount();
        await render();
      },'primary'),
      button('Dismiss',async () => {
        await api('bots',{action:'dismiss',id:f.id});
        notify('Dismissed. The story is unchanged.');
        await refreshReviewCount();
        await render();
      })),
    waiting && !f.live && block(el('div',null,'actions'),button('Dismiss',async () => {
      await api('bots',{action:'dismiss',id:f.id});
      notify('Dismissed.');
      await refreshReviewCount();
      await render();
    })));
}
// Review → Bots: tokens for the owner's own bots (bot.js, BOTS.md). A new token is shown once. It stays on screen until
// "I've saved it" or until you leave this tab, and is never stored in the browser.
let botReveal = null;
window.addEventListener('hashchange',() => { if (location.hash !== '#review/bots') botReveal = null; });
const BOT_ACTIONS = {me:'Checked its token','stories.list':'Listed stories','stories.get':'Read a story','comments.list':'Listed comments',
  health:'Read site health','comments.hold':'Held a comment','comments.release':'Released a comment','comments.flag':'Flagged a comment\'s account',
  'drafts.list':'Listed its drafts','drafts.create':'Wrote a draft','drafts.edit':'Edited its draft','corrections.list':'Listed its corrections',
  'corrections.propose':'Proposed a correction','admin.create':'You created the token','admin.revoke':'You revoked the token',
  'admin.apply':'You applied its correction','admin.dismiss':'You dismissed its correction',
  'token.sent-in-address':'Sent its token in an address, so the token was revoked'};
const BOT_REFUSED = {400:'bad request',401:'token refused',403:'missing scope',404:'not found',409:'conflict',413:'too big',415:'not JSON',429:'over its limit'};
function tokenPanel(r) {
  const box = el('input',null,'tokenbox');
  Object.assign(box,{type:'text',readOnly:true,value:r.token,spellcheck:false,autocomplete:'off'});
  box.setAttribute('aria-label',`New token for the ${r.name} bot`);
  box.addEventListener('focus',() => box.select());
  const panel = block(el('section',null,'panel newtoken'),el('h2',`Token for the ${r.name} bot`),
    el('p','Copy it now: it won\'t be shown again. Give it to the bot privately (its settings or secret store), never in a chat, code, a commit or a log. If it ever leaks, revoke it below and make a new one.','warn'),
    box,
    block(el('div',null,'actions'),
      button('Copy',async () => {
        try { await navigator.clipboard.writeText(r.token); notify('Copied. Paste it into the bot\'s settings.'); }
        catch { box.focus(); notify('Press Ctrl+C (⌘C on a Mac) to copy it.'); }
      },'primary'),
      button('I\'ve saved it, hide it',() => { botReveal = null; box.value = ''; panel.remove(); })),
    el('p',`It expires ${day(r.expires_at)}.`,'small-print muted'));
  return panel;
}
function botsArea(page, data) {
  const now = Date.now() / 1000;
  if (botReveal) page.append(botReveal);
  const boxes = Object.entries(data.scopes).map(([key,text]) => field(`${key}: ${text}`,'checkbox',{value:key,checked:key === 'read'}));
  const [nameLabel,name] = field('Bot name','text',{maxLength:30,required:true,autocomplete:'off',spellcheck:false,placeholder:'fact-check'});
  nameLabel.append(el('span','2 to 30 lowercase letters, numbers or hyphens. It shows in the activity log and on anything the bot does.','small-print muted'));
  const days = el('select');
  for (const d of data.days) { const o = el('option',d === 365 ? '1 year' : `${d} days`); o.value = String(d); o.selected = d === 90; days.append(o); }
  const create = form('Create token',[nameLabel,block(el('fieldset',null,'choices'),el('legend','Scopes: only what this bot needs'),...boxes.map(b => b[0])),
    block(el('label','Expires after'),days)],async () => {
    const scopes = boxes.filter(b => b[1].checked).map(b => b[1].value);
    if (!scopes.length) throw new Error('Choose at least one scope.');
    const r = await api('bots',{action:'create',name:name.value,scopes,days:Number(days.value)});
    botReveal = tokenPanel(r);
    await render();
    botReveal?.querySelector('input')?.focus();
  });
  page.append(block(newPanel('New token'),el('p','One token per bot, with only the scopes it needs. Suggested: the assistant, newsletter and site health bots: read. Moderation: read and moderate. Fact-check: read and corrections. Writer: read and drafts.','small-print muted'),create));
  const active = data.tokens.filter(t => !t.revoked_at && t.expires_at > now);
  const tokens = newPanel(`Tokens (${active.length} active, up to ${data.max})`);
  if (!data.tokens.length) tokens.append(el('p','No tokens yet.','muted'));
  else {
    const list = el('ul',null,'reports');
    for (const t of data.tokens) {
      const live = !t.revoked_at && t.expires_at > now;
      const state = t.revoked_at ? `revoked ${day(t.revoked_at)}` : live ? `expires ${day(t.expires_at)}` : `expired ${day(t.expires_at)}`;
      list.append(block(el('li'),
        block(el('div',null,'rowhead'),block(el('span'),el('strong',t.name),el('span',` · ends in …${t.hint}${live ? '' : t.revoked_at ? ' · revoked' : ' · expired'}`,'meta')),
          live && button('Revoke',async () => {
            if (!confirm(`Revoke the ${t.name} token (ends in …${t.hint})? The bot stops working right away, until you give it a new token.`)) return;
            await api('bots',{action:'revoke',id:t.id});
            notify(`The ${t.name} token is revoked.`);
            await render();
          },'danger sm')),
        el('p',`Scopes: ${Object.keys(data.scopes).filter(k => t.scopes.includes(k)).join(', ') || 'none'}`,'small-print'),
        el('p',`Created ${day(t.created_at)} · ${state} · ${t.last_used_at ? 'last used ' + when(t.last_used_at) : 'never used'}`,'small-print muted')));
    }
    tokens.append(list);
  }
  page.append(tokens);
  const log = newPanel('Activity','Every call made with a token, allowed or refused, and your own changes to tokens and corrections, newest first. The same call repeated shows once with a count. Calls turned away (a revoked or expired token, a missing scope, over the limit) are listed at most once a minute per token.');
  if (!data.log.length) log.append(el('p','Nothing yet.','muted'));
  else {
    const groups = [];
    for (const a of data.log) {
      const last = groups[groups.length - 1];
      if (last && ['name','hint','action','target','status'].every(k => last[k] === a[k])) last.count++;
      else groups.push({...a,count:1});
    }
    const table = el('table',null,'stats botlog');
    const head = el('tr');
    for (const h of ['When','Bot','What','On','Result']) head.append(el('th',h));
    table.append(block(el('thead'),head));
    const body = el('tbody');
    const rows = list => list.map(a => {
      const ok = a.status >= 200 && a.status < 300;
      return block(el('tr'),el('th',when(a.at)),el('td',`${a.name} …${a.hint}`),el('td',(BOT_ACTIONS[a.action] || a.action) + (a.count > 1 ? ` ×${a.count}` : '')),
        el('td',a.target || '–'),el('td',ok ? 'OK' : `${a.status} ${BOT_REFUSED[a.status] || 'refused'}`,ok ? 'ok' : 'low'));
    });
    body.append(...rows(groups.slice(0,50)));
    table.append(body);
    // On a phone the table scrolls sideways, so its box can take keyboard focus.
    const wrap = block(el('div',null,'tablewrap'),table);
    wrap.tabIndex = 0;
    wrap.setAttribute('role','region');
    wrap.setAttribute('aria-label','Bot activity, newest first');
    log.append(wrap);
    if (groups.length > 50) {
      const more = button(`Show all ${groups.length} lines`,() => { body.append(...rows(groups.slice(50))); more.remove(); wrap.focus(); },'textbtn sm');
      log.append(more);
    }
  }
  page.append(log);
  const L = data.limits;
  page.append(block(newPanel('How bots use a token'),
    el('p','A bot sends its token in the Authorization header of each request to /api/bot/… on this site, and a User-Agent naming the bot:','small-print'),
    el('pre','Authorization: Bearer lpk_…\nUser-Agent: larkpoint-fact-check/1.0','tokenexample'),
    el('p',`Each token can make ${L.calls[0]} calls a minute, ${L.moderate[0]} moderation actions an hour, and ${L.drafts[0]} drafts, ${L.edits[0]} draft edits and ${L.corrections[0]} proposed corrections a day.`,'small-print muted'),
    el('p','Bots can hold, release and flag comments, write drafts and propose corrections, but never publish, remove, block or delete anything. They never see reader emails, account IDs, editor notes, donations or settings. BOTS.md in the repository lists every endpoint.','small-print muted')));
}
// Runs & stats: desk stats per tag (last 30 days), then each run's report.
const SLOT_NAMES = {morning:'Morning run',afternoon:'Afternoon run',extra:'Extra run'};
const MIN_SEARCHES = {morning:3,afternoon:2,extra:1};
// California categories need one more since 2026-12-12.
const MIN_SEARCHES_CA = {morning:4,afternoon:3,extra:1}, CA_FLOOR_SINCE = '2026-12-12';
const minSearches = (category, slot, date) => (areaOfTag(category) === 'ca' && String(date) >= CA_FLOOR_SINCE ? MIN_SEARCHES_CA : MIN_SEARCHES)[slot] || 1;
// Review > Popular now (popular.js): what people search, read, watch and post about, from a snapshot the site takes
// every 4 hours. Signals for choosing what to cover, never sources. LarkPoint's own readers show as orders only.
function popularNow(page, data) {
  const s = data.latest;
  if (!s) {
    page.append(newPanel('No snapshot yet',`The site takes one every 4 hours. The next one is due around ${when(data.next_at)}.`));
    return;
  }
  const read = s.read || {};
  const missed = [!read.trends && 'Google Trends',read.news < read.newsOf && `${read.newsOf - read.news} of ${read.newsOf} Google News feeds`,!read.wiki && 'Wikipedia',
    read.outletsOf && read.outlets < read.outletsOf && `${read.outletsOf - read.outlets} of ${read.outletsOf} outlets' own feeds`,
    !read.bluesky && 'Bluesky',!read.hn && 'Hacker News',read.youtube < read.youtubeOf && `${read.youtubeOf - read.youtube} of ${read.youtubeOf} YouTube feeds`].filter(Boolean);
  page.append(el('p',`Snapshot from ${when(s.taken_at)}, looking back ${s.window?.hours || 24} hours. The next one is due around ${when(data.next_at)}.` +
    (missed.length ? ` Not read this time: ${missed.join(', ')}.` : ' Every source was read.'),'muted'),
    el('p','These show what people want. They are never a source: every story still needs two real ones.','muted small-print'));
  const badges = k => [k.mainstream && el('span','Mainstream','tag pulse-main'),k.buzz && el('span','Buzz only','tag pulse-buzz'),
    k.newsBacked && !k.mainstream && el('span','News-backed','tag'),k.searched && el('span','Searched','tag'),k.covered && el('span','Covered','tag pulse-covered')].filter(Boolean);
  const list = (items, row, ordered = true) => {
    const node = el(ordered ? 'ol' : 'ul',null,'pulselist');
    for (const item of items) node.append(block(el('li'),...row(item)));
    return node;
  };
  if (data.rising?.length) {
    const panel = newPanel('Rising since a day ago','New to the top keywords, or up at least 10 places.');
    panel.append(list(data.rising,k => [el('strong',k.word),el('span',k.was ? ` #${k.was} → #${k.place}` : ' new','muted'),...badges(k)],false));
    page.append(panel);
  }
  const wanted = newPanel('Most wanted, not covered yet','Trending searches no recent LarkPoint story covers. Skip any that isn\'t real news.');
  wanted.append(s.wanted?.length ? list(s.wanted.slice(0,12),t => [el('strong',t.term),el('span',` · ${t.category || '?'}${t.example ? ' · ' + t.example : ''}`,'muted')])
    : el('p',read.trends ? 'Nothing right now.' : 'Google Trends didn\'t answer the site this time (it often turns servers away).','muted'));
  page.append(wanted);
  const lead = (s.stories || []).filter(x => x.outlets >= 2);
  // When Google News refuses, the snapshot reads outlets' own feeds instead (popular.js) and says how many answered.
  const fromOutlets = read.outletsOf && read.outlets > 0;
  const news = newPanel('What newsrooms lead with',fromOutlets
    ? `Google News turned the site away this time, so these come from ${read.outlets} outlets' own feeds, grouped by story.`
    : 'Google News\' top stories, by how many outlets carry each.');
  news.append(lead.length ? list(lead.slice(0,12),x => [el('span',x.title),el('span',` · ${x.outlets} outlets · ${x.category || '?'}`,'muted'),x.covered && el('span','Covered','tag pulse-covered')])
    : el('p',read.outletsOf ? 'Neither Google News nor the outlets\' own feeds could be read this time.' : 'Google News couldn\'t be read this time.','muted'));
  page.append(news);
  const words = newPanel('Keywords across sources','Shared by searches, newsrooms, YouTube, Wikipedia, Bluesky and Hacker News. Mainstream: at least 2 outlets carry it, and people search, post or make videos about it too. Buzz only: people search or post about it, but 2 outlets don\'t carry it yet.');
  words.append(list((s.keywords || []).slice(0,24),k => [el('strong',k.word),el('span',` · ${k.reach} sources${k.category ? ' · ' + k.category : ''}`,'muted'),...badges(k)]));
  page.append(words);
  const readers = newPanel('What LarkPoint readers like','In order only. Most read since yesterday (3 views or more), and most liked this week (2 likes or more).');
  const ids = (items, empty) => items?.length ? list(items,x => [link(x.title,storyHref(x.id)),el('span',` · ${x.category}`,'muted')]) : el('p',empty,'muted');
  readers.append(el('h3','Most read'),ids(s.site,'Not enough views yet.'),el('h3','Most liked'),ids(s.liked,'Not enough likes yet.'));
  page.append(readers);
  const cats = Object.entries(s.categories || {});
  if (cats.length) {
    const top = cats[0][1] || 1;
    const panel = newPanel('Interest by tag','Searches, newsrooms, videos, Wikipedia, social posts and LarkPoint readers together. Hand spare slots to the top tags when the news is there.');
    const bars = el('ol',null,'interest');
    cats.forEach(([name,n],i) => {
      const bar = el('span',null,'interest-bar');
      bar.style.width = Math.max(2,Math.round(n / top * 100)) + '%';
      const row = block(el('li'),el('span',name,'interest-name'),block(el('span',null,'interest-track'),bar),
        el('span',i === 0 ? n.toLocaleString('en-US') : '','interest-value'),el('span',i === 0 ? '' : ` ${n.toLocaleString('en-US')}`,'visually-hidden'));
      row.title = `${name}: ${n.toLocaleString('en-US')}`;
      bars.append(row);
    });
    panel.append(bars);
    page.append(panel);
  }
  if (data.history?.length > 1) {
    const panel = newPanel('Top keywords, snapshot by snapshot','The last 3 days, newest first.');
    panel.append(list(data.history,h => [el('strong',when(h.taken_at)),el('span',' · ' + (h.top.join(', ') || 'no keywords'),'muted')],false));
    page.append(panel);
  }
}
function runsArea(page, data) {
  const order = name => { const i = categories.indexOf(name); return i < 0 ? 99 : i; };
  const stats = [...(data.stats || [])].sort((a,b) => order(a.category) - order(b.category));
  const panel = newPanel('Last 30 days by tag','Approval rate is published out of the drafts you decided on (published plus rejected).');
  if (!stats.length) panel.append(el('p','No drafts in the last 30 days.','muted'));
  else {
    const table = el('table',null,'stats');
    const head = el('tr');
    for (const h of ['Tag','Drafts','Published','Rejected','Waiting','Approval']) head.append(el('th',h));
    table.append(block(el('thead'),head));
    const body = el('tbody');
    const sum = k => stats.reduce((n,s) => n + (s[k] || 0),0);
    const rate = (p,r) => p + r ? Math.round(100 * p / (p + r)) + '%' : '–';
    for (const s of [...stats,{category:'All tags',drafts:sum('drafts'),published:sum('published'),rejected:sum('rejected'),waiting:sum('waiting'),total:true}]) {
      const row = el('tr',null,s.total ? 'total' : '');
      row.append(el('th',s.category),el('td',String(s.drafts)),el('td',String(s.published)),el('td',String(s.rejected)),el('td',String(s.waiting)),
        el('td',rate(s.published,s.rejected),s.published + s.rejected >= 4 && s.published / (s.published + s.rejected) < .5 ? 'low' : ''));
      body.append(row);
    }
    table.append(body);
    panel.append(block(el('div',null,'tablewrap'),table));
  }
  page.append(panel);
  const trend = morningTrend(data.runs);
  if (trend) page.append(trend);
  if (!data.runs.length) {
    page.append(newPanel('No run reports yet','Each drafts run adds a report here when it finishes: the window it covered, and per tag the searches, the drafts it pushed and what it skipped.'));
    return;
  }
  data.runs.forEach((r,i) => {
    const tags = Array.isArray(r.report?.tags) ? r.report.tags : [];
    const min = MIN_SEARCHES[r.slot] || 1;
    const total = k => tags.reduce((n,t) => n + (Number(t[k]) || 0),0);
    const short = t => t.searches < minSearches(t.category,r.slot,r.date);
    const thin = tags.filter(short).map(t => t.category);
    // An afternoon catch-up run: the morning wrote too few drafts, so this run had more room.
    const catchUp = r.report?.catchUp && Number.isFinite(r.report.catchUp.budget) ? r.report.catchUp : null;
    const light = catchUp && total('drafts') * 2 < catchUp.budget && !String(r.report.notes || '').includes('Light catch-up:');
    const details = el('details',null,'panel run' + (thin.length || light ? ' thin' : ''));
    details.open = i === 0;
    block(details,block(el('summary'),block(el('div',null,'rowhead'),block(el('span',null,'runtags-head'),el('span',SLOT_NAMES[r.slot] || 'Run','tag'),catchUp && el('span','Catch-up','tag catchup')),el('span',`${dateText(r.date)} · finished ${when(r.created_at)}`,'meta')),
      el('h3',r.report ? `${total('drafts')} ${total('drafts') === 1 ? 'draft' : 'drafts'} from ${total('searches')} searches in ${tags.length} ${tags.length === 1 ? 'tag' : 'tags'}` : 'This report couldn\'t be read')),
      r.span && el('p','Window: ' + r.span,'muted'),
      morningLine(r.report),
      light && el('p',`⚠ Light catch-up: ${total('drafts')} of up to ${catchUp.budget}, and the notes don't say why.`,'warn'),
      thin.length && el('p',`⚠ Too few searches (at least ${min}${String(r.date) >= CA_FLOOR_SINCE && tags.some(t => areaOfTag(t.category) === 'ca') ? `, ${MIN_SEARCHES_CA[r.slot] || min} for California` : ''}): ${thin.join(', ')}`,'warn'));
    const list = el('ul',null,'runtags');
    for (const t of tags) list.append(block(el('li',null,short(t) ? 'short' : ''),el('strong',t.category),
      el('span',` · ${t.searches} ${t.searches === 1 ? 'search' : 'searches'} · ${t.drafts} ${t.drafts === 1 ? 'draft' : 'drafts'}`,'meta'),
      t.skipped && el('p','Skipped: ' + t.skipped,'small-print')));
    if (tags.length) details.append(list);
    if (r.report?.notes) details.append(el('p',r.report.notes,'message'));
    if (r.bothDesks?.length) details.append(bothDesksList(r.bothDesks));
    page.append(details);
  });
}
// Stories the run flagged "Both desks:" in its notes (bothdesks.js): one tap shows each on the other desk too.
function bothDesksList(stories) {
  const list = el('ul',null,'runtags');
  for (const s of stories) {
    const other = areaOfTag(s.category) === 'ca' ? 'us' : 'ca';
    const item = block(el('li'),link(s.title,storyHref(s.id)),el('span',` · ${s.category}${s.status === 'pending' ? ' · waiting for review' : ''}`,'meta'));
    if (s.also_area === other) item.append(el('span',` · also on the ${AREA_NAMES[other]} desk ✓`,'meta'));
    else item.append(' ',button(`Show on the ${AREA_NAMES[other]} desk too`,async () => {
      await api('moderate',{id:s.id,also_area:other});
      await render();
      notify(`Now on both desks: ${s.title}`);
    },'textbtn sm'));
    list.append(item);
  }
  return block(el('div',null,'bothdesks'),el('p','Both desks: the run filed these once, on their home desk.','muted small-print'),list);
}
// An afternoon card's line about the morning: how many drafts it wrote, and whether that made this run a catch-up.
function morningLine(report) {
  const n = Number.isInteger(report?.morning) ? report.morning : report?.catchUp?.morning;
  if (!Number.isInteger(n)) return null;
  const words = `The morning run wrote ${n} ${n === 1 ? 'draft' : 'drafts'}`;
  return el('p',report.catchUp ? `${words}, so this run could write up to ${report.catchUp.budget}.` : `${words}.`,'muted');
}
// The last 7 days of morning runs, as columns with the catch-up line. A day's count is the afternoon report's count of
// the morning's drafts, or else the morning report's own total. Days before the first report on record are left out; a
// later day with no morning report counts as 0.
const CATCH_UP_BELOW = 90, CATCH_UP_TOTAL = 144, ADAPT_AFTER = 3;
function morningTrend(runs) {
  if (!runs.length) return null;
  const first = runs.reduce((d,r) => r.date < d ? r.date : d,runs[0].date);
  const today = pacificToday(), days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.parse(today + 'T12:00:00Z') - i * 864e5).toISOString().slice(0,10);
    if (d < first) continue;
    const afternoon = runs.find(r => r.date === d && r.slot === 'afternoon' && Number.isInteger(r.report?.morning ?? r.report?.catchUp?.morning));
    const mornings = runs.filter(r => r.date === d && r.slot === 'morning' && Array.isArray(r.report?.tags));
    const value = afternoon ? (afternoon.report.morning ?? afternoon.report.catchUp.morning)
      : mornings.reduce((n,r) => n + r.report.tags.reduce((m,t) => m + (Number(t.drafts) || 0),0),0);
    days.push({day:d,value,ran:Boolean(afternoon || mornings.length)});
  }
  // While the twice-daily drafts runs are paused (since Dec 17, 2026, drafts come in another way), a week with no run isn't news.
  if (days.length < 2 || !days.some(p => p.ran)) return null;
  const short = days.filter(p => p.value < CATCH_UP_BELOW).length;
  const panel = newPanel('Morning runs, last 7 days',
    `${short} of the last ${days.length} mornings wrote fewer than ${CATCH_UP_BELOW} drafts, the line below which the afternoon run becomes a catch-up (up to ${CATCH_UP_TOTAL} drafts).` +
    (short >= ADAPT_AFTER ? ' Mornings keep coming up short, so runs now go through the tags by reader interest, highest first, and push the most-wanted stories first.' : ''));
  if (short >= ADAPT_AFTER) panel.classList.add('thin');
  panel.append(barChart('Drafts the morning run wrote',['draft','drafts'],days,
    `Morning drafts per day for the last ${days.length} days: ${days.map(p => `${chartDay(p.day)} ${p.value}`).join(', ')}. Catch-up line at ${CATCH_UP_BELOW}.`,
    {line:{value:CATCH_UP_BELOW,label:`catch-up below ${CATCH_UP_BELOW}`},low:p => p.value < CATCH_UP_BELOW,
      note:p => !p.ran ? 'no morning run found' : p.value < CATCH_UP_BELOW ? 'short: catch-up afternoon' : ''}));
  return panel;
}
// Review → Site health: what the uptime check (uptime/ in the repository) saw.
function uptimeArea(page, data) {
  if (!data.setup || !data.ran) {
    page.append(newPanel('The uptime check hasn\'t run yet','Its first check runs within 5 minutes of its deploy. Results show up here.'));
    page.append(arrivalsPanel(data.arrivals),versionPanel(data.site),...reliabilityPanels(data));
    if (data.search) page.append(searchPanel(data.search));
    return;
  }
  const minutes = ms => Math.round(ms / 60000);
  const span = ms => ms < 7200000 ? `${Math.max(1,minutes(ms))} min` : ms < 172800000 ? `${Math.round(ms / 3600000)} h` : `${Math.round(ms / 86400000)} days`;
  const up = data.status === 'up', down = data.status === 'down';
  const status = block(el('section',null,'panel uptime'),el('h2','Right now'),
    el('p',up ? 'Up' : down ? 'Down' : 'Checking…','big ' + (up ? 'ok' : down ? 'down' : '')),
    el('p',`${up ? 'Up' : down ? 'Down' : 'Checking'} for ${span(Date.now() - data.since)}${data.week !== null ? ` · ${data.week}% of checks passed in the last 7 days` : ''}`,'muted'));
  if (data.last) status.append(el('p',`Last check ${when(Math.floor(data.last.at / 1000))}: ${data.last.ok ? `answered in ${data.last.ms} ms` : data.last.why}.`,'muted'));
  if (data.stale) status.append(el('p','⚠ No check in the last 20 minutes. The uptime check itself may have stopped: see its logs under Workers & Pages → larkpoint-uptime in the Cloudflare dashboard.','warn'));
  if (data.mailProblem) status.append(el('p',`⚠ The last alert email wasn't sent: ${data.mailProblem}.`,'warn'));
  status.append(el('p',data.lastEmail ? `Last email: ${{down:'"LarkPoint is down"',up:'"LarkPoint is back up"',hello:'"uptime check is on"'}[data.lastEmail.kind] || 'alert'}, ${when(Math.floor(data.lastEmail.at / 1000))}.` : 'No alert emails yet.','muted small-print'));
  page.append(status);
  const panel = newPanel('Last 7 days','A check every 5 minutes, about 288 a day. Days are Pacific time. Response time is the home page\'s.');
  const table = el('table',null,'stats');
  const head = el('tr');
  for (const h of ['Day','Checks','Passed','Average','Slowest']) head.append(el('th',h));
  table.append(block(el('thead'),head));
  const body = el('tbody');
  for (const d of data.days) {
    const pct = d.checks ? Math.round(1000 * d.up / d.checks) / 10 : 0;
    body.append(block(el('tr'),el('th',dateText(d.day)),el('td',String(d.checks)),el('td',pct + '%',pct < 99 ? 'low' : pct === 100 ? 'ok' : ''),
      el('td',d.avg === null ? '–' : d.avg + ' ms'),el('td',d.max ? d.max + ' ms' : '–')));
  }
  table.append(body);
  panel.append(block(el('div',null,'tablewrap'),table));
  page.append(panel);
  const outages = newPanel('Outages','Times the site failed 2 or more checks in a row (the newest 10).');
  if (!data.outages.length) outages.append(el('p','None recorded.','muted'));
  else {
    const list = el('ul',null,'runtags');
    for (const o of data.outages) list.append(block(el('li'),el('strong',when(Math.floor(o.from / 1000))),
      el('span',o.to ? ` · down for about ${span(o.to - o.from)}` : ' · still down','meta'),el('p',o.why,'small-print')));
    outages.append(list);
  }
  page.append(outages);
  page.append(arrivalsPanel(data.arrivals),picturePanel(data.picture,span),versionPanel(data.site),...reliabilityPanels(data));
  if (data.search) page.append(searchPanel(data.search));
}
// Where readers come from (arrivals.js): visits by the kind of site they came from, per Pacific day.
function arrivalsPanel(a) {
  const panel = newPanel('Where readers come from','Visits by the kind of site they came from, each counted once, after the reader clicked, touched, scrolled or typed. Days are Pacific time. Automatic Bluesky and Discord posts link with ?via=bsky and ?via=discord, so visits from those apps count as Bluesky or Discord. No addresses or anything about readers are kept: only these totals, for 60 days. Your own visits, admins, Global Privacy Control and "No trackers" aren\'t counted.');
  if (!a?.sources?.length) return block(panel,el('p','No visits counted yet.','muted'));
  const shortDay = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  const head = block(el('tr'),el('th','Site'),...a.days.map((day,i) => el('th',i === 0 ? 'Today' : shortDay(day))),el('th','30 days'));
  const body = el('tbody');
  for (const s of a.sources) body.append(block(el('tr'),el('th',s.name),...s.days.map(n => el('td',String(n))),el('td',String(s.total))));
  body.append(block(el('tr',null,'total'),el('th','All'),...a.days.map((_,i) => el('td',String(a.sources.reduce((sum,s) => sum + s.days[i],0)))),el('td',String(a.total))));
  // On a phone the table scrolls sideways, so its box can be reached and scrolled with the keyboard too.
  const wrap = block(el('div',null,'tablewrap'),block(el('table',null,'stats'),block(el('thead'),head),body));
  wrap.tabIndex = 0;
  wrap.setAttribute('role','region');
  wrap.setAttribute('aria-label','Where readers come from, the last 7 days');
  return block(panel,wrap);
}
// Share pictures (cards/): checked once an hour by the uptime check. No email about them: previews still work, with the
// site-wide picture.
function picturePanel(p, span) {
  const panel = newPanel('Share pictures','Each story\'s link-preview picture, drawn by the larkpoint-cards Worker. The uptime check asks for one an hour.');
  if (!p || (p.ok === undefined && p.skipped)) panel.append(el('p',p?.skipped ? `Not checked yet: ${p.skipped}.` : 'Not checked yet.','muted'));
  else if (p.ok) panel.append(el('p',`Working for ${span(Date.now() - p.since)}. Last check ${when(Math.floor(p.at / 1000))} (story ${p.story}): answered in ${p.ms} ms.`,'muted'));
  else panel.append(el('p',`⚠ Not working since ${when(Math.floor(p.since / 1000))}: ${p.why}. Link previews show the site-wide picture until it's fixed. ` +
    'See the logs under Workers & Pages → larkpoint-cards in the Cloudflare dashboard.','warn'));
  return panel;
}
// Which version of the site's Worker is running: the ID and time Cloudflare lists under Deployments. Also at /api/health.
function versionPanel(site) {
  const panel = newPanel('Site version');
  const deployed = Date.parse(site?.deployed || '');
  panel.append(el('p',site?.version ? `Version ${site.version.slice(0,8)}${Number.isNaN(deployed) ? '' : `, deployed ${when(Math.floor(deployed / 1000))}`}. ` +
    'The same ID is listed under Workers & Pages → larkpoint → Deployments.' : 'Version unknown.','muted'));
  return panel;
}
// The check each deploy runs on the live site once it's done (deploycheck.js), and errors readers' browsers hit in the
// site's own scripts (public/errors.js, clienterrors.js).
function reliabilityPanels(data) {
  const check = data.deployCheck;
  const deploy = newPanel('Last deploy check','After each deploy, the deploy itself opens the homepage, the newest story, that story\'s share picture and /api/health.');
  if (!check) deploy.append(el('p','No deploy has checked the live site yet. The next deploy will, and the result shows here.','muted'));
  else {
    deploy.append(el('p',`${check.passed ? 'Passed' : '⚠ Failed'}, ${when(check.at)}${check.commit ? ` (commit ${check.commit})` : ''}.`,check.passed ? 'muted' : 'warn'));
    const list = el('ul',null,'runtags');
    for (const c of check.checks) list.append(block(el('li'),el('strong',c.name),
      el('span',c.ok ? (c.status ? ` · answered ${c.status} in ${c.ms} ms` : ` · ok in ${c.ms} ms`) : ` · failed: ${c.problem}`,c.ok ? 'meta' : 'meta warn')));
    deploy.append(list);
  }
  const errors = newPanel('Page errors','Errors in LarkPoint\'s own scripts that readers\' browsers reported in the last 7 days, most frequent first. Only the error\'s message, script and line are kept, for 14 days: nothing about who saw it. Once a fix is live, "Fixed" clears an error; if it happens again, it shows again.');
  if (!data.clientErrors?.length) errors.append(el('p','None reported.','muted'));
  else {
    const list = el('ul',null,'runtags');
    for (const e of data.clientErrors) {
      const fixed = button('Fixed',async () => {
        await api('review',{action:'errorfixed',message:e.message,path:e.path,line:e.line});
        notify('Cleared. If it happens again, it shows here again.');
        await render();
      },'textbtn sm');
      fixed.setAttribute('aria-label',`Fixed: ${e.message}`);
      list.append(block(el('li'),el('strong',e.message),
        el('span',` · ${e.path} line ${e.line} · ${plural(e.count,'time','times')} on ${plural(e.days,'day','days')} · last ${dateText(e.last)} `,'meta'),fixed));
    }
    errors.append(list);
  }
  return [deploy, errors];
}
// The search engine side: the sitemaps for Google, and IndexNow pings for Bing and the others.
const INDEXNOW_ANSWERS = {200:'accepted',202:'accepted',400:'refused: bad request',403:'refused: the key file wasn\'t found',422:'refused: the pages don\'t match the key',429:'refused: too many requests',0:'IndexNow couldn\'t be reached'};
function searchPanel(search) {
  const site = search.host ? `https://${search.host}` : location.origin;
  const panel = newPanel('Search engines');
  panel.append(block(el('p','Google reads the sitemaps: '),link(site + '/sitemap.xml',site + '/sitemap.xml'),document.createTextNode(' (every story) and '),
    link(site + '/news-sitemap.xml',site + '/news-sitemap.xml'),document.createTextNode(' (the last 2 days). Submit both once in Google Search Console.')));
  if (!search.indexnow) {
    panel.append(el('p','IndexNow is off: SITE_HOST and INDEXNOW_KEY in wrangler.json aren\'t set.','muted'));
    return panel;
  }
  const last = search.last, waiting = search.waiting || 0, paused = search.pausedUntil || 0;
  const reasons = {changes:'published, edited or removed stories',published:'newly published stories',removed:'removed stories',updated:'an edited story',all:'every story'};
  const accepted = last && (last.status === 200 || last.status === 202);
  // Only a list refused for good (a bad list or key) needs you; anything else waits and goes out again by itself.
  const needsYou = last && !accepted && ([400,403,422].includes(last.status) || !waiting);
  panel.append(el('p','Bing and the other IndexNow search engines (DuckDuckGo and Yahoo use Bing\'s results) are told within 20 minutes when you publish, edit or remove a story: each 20 minutes\' changes go together in one request.','muted'),
    el('p',last ? `Last sent: ${plural(last.n,'page','pages')} (${reasons[last.reason] || 'pages'}), ${when(last.at)}, ${INDEXNOW_ANSWERS[last.status] || 'answer ' + last.status}.` : 'Nothing sent yet.',
      // A 429 with its pause still running isn't a problem to fix: the pages wait and go out by themselves.
      needsYou ? 'warn' : 'muted small-print'));
  if (last && !accepted) panel.append(el('p',last.okAt ? `Last accepted: ${when(last.okAt)}.` : 'No accepted list on record yet.','muted small-print'));
  // IndexNow counts requests per network address, and Cloudflare's servers send for many sites at once.
  if (paused) panel.append(el('p',`IndexNow asked for a pause ("too many requests": it can say that to Cloudflare's shared servers even when LarkPoint sends little). ${!waiting ? 'Pings start again' : waiting === 1 ? '1 page waits and goes out by itself' : `${waiting} pages wait and go out by themselves`} after ${when(paused)}.`,'muted'));
  else if (waiting) panel.append(el('p',`${plural(waiting,'page waits','pages wait')} for the next 20-minute run.`,'muted small-print'));
  panel.append(
    block(el('div',null,'actions'),button('Send every story now',async () => {
      const r = await api('review',{action:'indexnow'});
      notify(`Sent ${r.sent} pages to IndexNow.`);
      await render();
    })));
  return panel;
}
// ---- Wanna support? (#support): every visitor gets a Support LarkPoint button that opens LarkPoint's Ko-fi page
// (KOFI_URL in pages.js) in a new tab. Ko-fi handles any gift on its own site, and LarkPoint never sees it.
function supportPage() {
  return block(el('section',null,'article support'),link(t('← News desk'),'#feed','crumb'),el('div',t('Wanna support?'),'eyebrow'),
    el('h1',t('Help keep LarkPoint free'),'storytitle'),
    el('p',t('LarkPoint is free to read, with no paywall. Hosting and the tools behind the site cost money each month, and readers can chip in on Ko-fi to help pay for them.'),'deck'),
    block(newPanel(t('Chip in, if you\'d like'),t('It\'s completely optional: every story stays free for everyone, whether you give or not.')),
      block(el('div',null,'actions'),outLink(t('Support LarkPoint'),KOFI_URL,'btn primary')),
      el('p',t('Opens Ko-fi in a new tab.'),'muted small-print')),
    block(newPanel(t('Good to know')),bullets([
      t('Ko-fi is a separate website. It handles the payment through PayPal, and LarkPoint never sees your card or payment details.'),
      t('Ko-fi\'s terms say you must be 18 or older to use it.'),
      t('Memberships add small extras, like no ads and a bird badge.'),
      t('Giving never changes what a story says. A supporters\' vote can pick a topic to dig into, but every topic still needs the same two independent sources.'),
      t('Donations aren\'t tax-deductible: LarkPoint isn\'t a charity.')]),
      block(el('p',null,'small-print muted'),el('span',t('Questions?') + ' '),link(t('Send feedback'),'#feedback'))));
}
// ---- Feedback form: anyone can send one. Only the admin reads it (Review → Feedback).
// aboutTranslation: the "Feedback on this translation" form (#feedback/translation), linked under the Language menu.
// Feedback sent from a page in another language goes with that language, and the editor gets it in English too.
function feedbackPage(aboutTranslation = false) {
  const lang = language(), other = lang !== 'en';
  const translating = aboutTranslation && other;
  const page = block(el('section',null,'article'),link(t('← News desk'),'#feed','crumb'),
    el('h1',translating ? t('Feedback on this translation') : t('Send feedback'),'storytitle'),
    el('p',translating ? tf('Spotted a word or sentence that reads wrong in {language}? Tell LarkPoint here, and say where you saw it. Write in any language: the editor gets an automatic English translation.',{language:LANGS[lang].name})
      : t('Spotted a mistake, have an idea, or want a topic covered? Tell LarkPoint here. Only the site\'s admin reads it.'),'deck'));
  const panel = newPanel(t('Your feedback'));
  const [titleLabel,title] = field(t('Title'),'text',{required:true,minLength:3,maxLength:120,autocomplete:'off'});
  title.id = 'feedback-title';
  if (translating) title.placeholder = t('For example: a button on Preferences');
  const [messageLabel,message] = field(t('Message'),'textarea',{required:true,minLength:10,maxLength:3000,rows:8});
  message.id = 'feedback-message';
  const counter = el('p',tf('{n} / 3,000 characters',{n:'0'}),'muted small-print');
  message.addEventListener('input',() => { counter.textContent = tf('{n} / 3,000 characters',{n:message.value.length.toLocaleString(locale())}); });
  // Hidden from people and screen readers. Only bots fill it in, and then nothing is saved.
  const [trapLabel,trap] = field(t('Leave this empty'),'text',{tabIndex:-1,autocomplete:'off',name:'website'});
  const trapBox = block(el('div',null,'trap'),trapLabel);
  trapBox.setAttribute('aria-hidden','true');
  const fields = [titleLabel,messageLabel,counter,trapBox];
  let named = null;
  if (identity.user) {
    const [label,box] = field(tf('Include my username ({name}) so the admin knows who sent it',{name:identity.user.username}),'checkbox',{checked:true});
    named = box;
    fields.push(label);
  }
  fields.push(el('p',t('Please don\'t include private details such as your email address, phone number or home address. Feedback is deleted after 90 days.'),'muted small-print'));
  panel.append(form(t('Send feedback'),fields,async () => {
    await api('feedback',{title:title.value,message:message.value,website:trap.value,...(named ? {includeName:named.checked} : {}),
      ...(other ? {lang,...(translating ? {about:'translation'} : {})} : {})});
    const thanks = el('h2',t('Thanks for your feedback'));
    thanks.tabIndex = -1;
    panel.replaceChildren(thanks,el('p',t('It was sent to the site\'s admin.')),
      block(el('div',null,'actions'),link(t('Back to the news desk'),'#feed','btn'),button(t('Send more feedback'),render,'textbtn sm')));
    thanks.focus();
  }));
  page.append(panel);
  return page;
}
// A story that isn't public (stories come down after their 30 days) or a wrong link: say so, and offer the newest stories.
// The same for an address with no page behind it (Year in Feathers before it appears, or another year's).
const NO_PAGE = () => t('Sorry, there\'s no page at this address. It may have moved, or the link may have a typo.');
async function missingStory(title = t('Story not found'), text = t('This story isn\'t available. It may have been taken down after its 30 days, or the link may be wrong.')) {
  let latest = [];
  try { latest = (await api('feed?sort=newest')).stories.slice(0,5); } catch { /* the link back still works */ }
  const page = block(el('section',null,'article'),el('h1',title,'storytitle'),el('p',text,'deck'));
  if (latest.length) {
    const list = el('ul',null,'ssr-list');
    for (const s of latest) list.append(block(el('li'),storyLang(link(s.title,storyHref(s.id))),el('span',' · ' + dateText(s.date),'meta')));
    page.append(el('h2',t('Latest stories')),list);
  }
  page.append(block(el('p'),link(t('Back to the news desk'),'#feed')));
  return page;
}
// ---- Flybys (#flybys; called Shorts, YouTube's own name, until Dec 22, 2026, so code names and notes here still say
// shorts): the stories that have a source video, one video per screen, newest first. Swipe up or down (or
// press ↑ ↓, Page Up and Page Down, or turn the mouse wheel once) for the next video. Each story waits to the left of its
// video, out of sight until the reader swipes right (or presses ←, or taps ‹ Story): on a phone it takes the video's
// place, and on a wide screen it opens beside the video. The list is the news desk's own, filtered to stories with a
// video (/api/feed?video=1, without the reader's hidden stories), so nothing new is worked out or recorded about the
// reader. What remains unclear and the sources come from /api/shorts (shorts.js) a few videos ahead.
const SHORTS_CHUNK = 8;            // videos added to the page at a time
const SHORTS_AHEAD = 3;            // videos after the one on screen whose story parts load early
const SIDE_ROOM = 288;             // the story opens beside the video when this much room (pixels) is free on each side
const shortsInfo = new Map();      // story id → {unclear, sources}, for this page load
const shortsWaiting = new Set();
const clipCovers = new WeakMap();  // short → its video's cover, put back when the player is taken away
let shortsClose = null;            // undoes what Flybys changed outside its own page
const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function leaveShorts() {
  shortsClose?.();
  shortsClose = null;
}
// Source videos (videos.js): a YouTube Short in which one of the story's own sources reports it. It isn't copied: it
// stays on YouTube and plays in YouTube's own embedded player, as its owner allows (owners can turn embedding off).
// Nothing loads from YouTube until the reader taps Play or turns on Autoplay, which lasts only while this page is open.
// A video then plays in its own screen, from YouTube's privacy-enhanced address (the only frame the page's
// Content-Security-Policy allows), following YouTube's rules for embedded players
// (developers.google.com/youtube/terms/required-minimum-functionality and developer-policies): at least 200 x 200
// pixels, nothing drawn over any part of it, one player on the page at a time, starting only once all of it is on
// screen, and never playing where it can't be seen: the player is taken away, which stops the video, once less than half
// of it is on screen, another video is, the tab is hidden or the reader leaves Shorts. YouTube is named as the source,
// with a link to YouTube's Terms of Service. "Your video?" lets a video's owner ask for it to come off LarkPoint, with
// the story's "Report a problem" form (askRemoval). An uncited video, from an outlet the story doesn't cite, says so
// wherever it's shown ("No cite found"), with "If it's yours, enter here" for its owner (noCite).
const VIDEO_ORIGIN = 'https://www.youtube-nocookie.com';
const YOUTUBE_TERMS = 'https://www.youtube.com/t/terms';
const SEEN_ALL = 0.98;             // a video starts only when all of its player is on screen (give or take a pixel)
const SEEN_HALF = 0.5;             // and stops once less than half of it is
// The video's title just as YouTube has it, hashtags and all: YouTube asks sites that play its videos to show it unmodified.
const videoTitle = v => String(v?.title || '').trim() || 'Video';
function outLink(label, href, className) {
  const a = link(label,href,className);
  a.target = '_blank'; a.rel = 'noopener noreferrer';
  return a;
}
const videoLink = (v, label) => outLink(label,'https://www.youtube.com/shorts/' + encodeURIComponent(v.id),'videolink');
// The one place a player is made: for the video on screen, once all of it is on screen, after the reader tapped Play or
// turned on Autoplay (startShorts decides when).
function startClip(item, v) {
  const box = item.querySelector('.vbox');
  const player = el('iframe');
  player.title = tf('Video from {source}: {title}',{source:v.source,title:videoTitle(v)});
  player.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  player.allowFullscreen = true;
  // YouTube needs to know which website plays the video: it gets the site's address only, never the page.
  player.referrerPolicy = 'strict-origin-when-cross-origin';
  player.src = `${VIDEO_ORIGIN}/embed/${encodeURIComponent(v.id)}?autoplay=1&playsinline=1&rel=0`;
  // Play goes away with the cover, so keyboard focus moves to the short itself.
  if (box.contains(document.activeElement)) item.focus({preventScroll:true});
  box.replaceChildren(player);
  item.dataset.playing = 'yes';
}
// Takes the player away, which stops the video, and puts the cover with Play back.
function endClip(item) {
  if (!item.dataset.playing) return;
  delete item.dataset.playing;
  item.querySelector('.vbox').replaceChildren(clipCovers.get(item));
}
// "Your video?": the story's page opens with "Report a problem" filled in for the video's owner, ready to send. Taking a
// video off never changes the story itself, so the admin doesn't need proof of who owns it. Leaving Shorts stops the video.
const OWNER_REQUEST = 'This is my video. Please take it off LarkPoint.';
const OWNER_CREDIT = 'This is my video. Please cite my reporting with this story, or take the video off LarkPoint.';
let removalAsked = null;   // {story, at, message}: the story page fills in the form if it opens within a few seconds
function askRemoval(story, message = OWNER_REQUEST) {
  removalAsked = {story:story.id,at:Date.now(),message};
  location.hash = 'story/' + path(story.id);
}
// An uncited video's warning: none of the story's sources posted it. "If it's yours, enter here" opens the story's
// "Report a problem" form, filled in for the video's owner to ask for credit or for it to come off.
function noCite(story) {
  const owner = button(t('If it\'s yours, enter here'),() => askRemoval(story,OWNER_CREDIT),'textbtn videolink');
  owner.setAttribute('aria-label',t('No cite found. If this video is yours, tell LarkPoint here'));
  return block(el('span',null,'nocite'),el('span',t('⚠ No cite found.'),'nocitewarn'),owner);
}
// A short's two sides sit in one row that runs right to left: it opens on the video, and the story is to its left, so a
// swipe right brings it in (a swipe left does too: shortItem). Scrolling toward the story takes the row's position below 0.
const sidesOf = item => item.querySelector('.sides');
function storyOpen(item) {
  const sides = sidesOf(item);
  return Math.abs(sides.scrollLeft) > (sides.scrollWidth - sides.clientWidth) / 2;
}
function markStory(item) {
  const open = storyOpen(item);
  item.classList.toggle('storyopen',open);
  for (const b of item.querySelectorAll('.halo,.storybtn')) b.setAttribute('aria-expanded',String(open));
}
function showStory(item, open, focus = false) {
  const sides = sidesOf(item);
  sides.scrollTo({left:open ? -(sides.scrollWidth - sides.clientWidth) : 0,behavior:calmMotion() ? 'auto' : 'smooth'});
  if (calmMotion()) markStory(item);
  // A button on the side being left would end up off screen, so focus moves to the side that's shown.
  if (focus) item.querySelector(open ? '.sside' : '.storybtn').focus({preventScroll:true});
}
const canScroll = (node, step) => step > 0 ? node.scrollTop + node.clientHeight < node.scrollHeight - 1 : node.scrollTop > 0;
// Headline Halo: LarkPoint's own headline, first under the player and never over it, so every screen is plainly
// LarkPoint's news and not a copy of YouTube. A tap opens the story, as ‹ Story does. The styles cut a long headline
// (one line, two on phones); its title and screen readers have all of it.
function headlineHalo(story, open) {
  const mark = (text, cls) => { const node = el(text ? 'span' : 'i',text,cls); node.setAttribute('aria-hidden','true'); return node; };
  const halo = button('',open,'halo');
  halo.title = story.title;
  halo.setAttribute('aria-controls','story-' + story.id);
  halo.setAttribute('aria-expanded','false');
  return block(halo,mark('‹','haloarrow'),mark(null,'bird'),
    block(el('span',null,'halotext'),el('span','LarkPoint','halofrom'),storyLang(el('span',story.title,'haloline'))));
}
function shortItem(story, index, total) {
  const href = storyHref(story.id);
  const v = story.video;
  const item = el('article',null,'short');
  item.tabIndex = 0;
  item.dataset.id = story.id;
  item.setAttribute('aria-posinset',String(index + 1));
  item.setAttribute('aria-setsize',String(total));
  const title = block(el('h2',null,'shorthead'),storyLang(link(story.title,href)));
  title.id = 'short-' + story.id;
  item.setAttribute('aria-labelledby',title.id);
  // The video's side: the player's place (the cover with Play until the video starts) and, under it and never over it,
  // LarkPoint's headline (Headline Halo), who the video is from, YouTube's links and ‹ Story.
  const play = el('button','▶','videoplay');
  play.type = 'button';
  play.setAttribute('aria-label',tf('Play the video from {source}: {title}',{source:v.source,title:videoTitle(v)}));
  const cover = block(el('div',null,'videocover'),el('p',tf('Video from {source}',{source:v.source}),'videofrom'),play,
    el('p',videoTitle(v),'videotitle'),el('p',t('Tap to play. Nothing loads from YouTube until you do.'),'videonote'));
  clipCovers.set(item,cover);
  const toStory = button(t('‹ Story'),() => showStory(item,!storyOpen(item),true),'storybtn');
  toStory.setAttribute('aria-controls','story-' + story.id);
  toStory.setAttribute('aria-expanded','false');
  const owner = button(t('Your video?'),() => askRemoval(story),'textbtn videolink');
  owner.setAttribute('aria-label',t('Your video? Ask for it to come off LarkPoint'));
  const videoSide = block(el('div',null,'vside'),block(el('div',null,'vstage'),block(el('div',null,'vbox'),cover)),
    block(el('div',null,'vcredit'),headlineHalo(story,() => showStory(item,!storyOpen(item),true)),
      block(el('p',null,'videobar'),el('strong',tf('Video from {source}',{source:v.source})),el('span',tf('On YouTube: {channel}',{channel:v.channel || v.source}),'meta')),
      block(el('p',null,'videobar'),toStory,videoLink(v,t('Watch on YouTube ↗')),outLink(t('YouTube Terms of Service'),YOUTUBE_TERMS,'videolink'),v.uncited ? noCite(story) : owner)));
  videoSide.setAttribute('role','group');
  videoSide.setAttribute('aria-label',t('Video'));
  // The story's side: what LarkPoint knows, what remains unclear and who reported it.
  const head = meta(story);
  if (story.follows) head.firstChild?.after(el('span',t('Update'),'tag updatetag'));
  if (isNew(story)) head.firstChild?.after(newBadge());
  let reactBar;
  const swap = label => {
    const next = reactionButtons(story,swap);
    reactBar.replaceWith(next);
    reactBar = next;
    next.querySelector(`[aria-label="${label}"]`)?.focus();
  };
  reactBar = reactionButtons(story,swap);
  const storySide = block(el('div',null,'sside'),
    block(el('div',null,'ssidetop'),el('span',t('About this story'),'ssidelabel'),button(t('Video ›'),() => showStory(item,false,true),'textbtn')),
    head,title,...paragraphList(story.summary).map(line => storyLang(el('p',line))),
    story.facts && block(el('div',null,'shortpart'),el('h3',t('Key facts')),factList(story.facts,'storyfacts',{plain:true})),
    block(el('div',null,'shortpart unclearpart'),el('h3',t('What remains unclear')),el('p',t('Loading…'),'muted shortslot')),
    block(el('div',null,'shortpart sourcespart'),el('h3',t('Sources')),el('p',t('Loading…'),'muted shortslot'),
      el('p',tf('Video from {source}',{source:v.source}) + ' · ' + tf('On YouTube: {channel}',{channel:v.channel || v.source}),'small-print muted')),
    block(el('div',null,'actions shortactions'),link(t('Read the full story →'),href,'btn primary'),saveButton(story),
      button(t('Share'),() => shareStory(story),'sharebtn')),reactBar);
  storySide.id = 'story-' + story.id;
  storySide.tabIndex = -1;
  storySide.setAttribute('role','group');
  storySide.setAttribute('aria-label',t('About this story'));
  const sides = block(el('div',null,'sides'),videoSide,storySide);
  let frame = 0;
  sides.addEventListener('scroll',() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => markStory(item));
  },{passive:true});
  // A swipe the other way works too, for readers who look for the story on the right: a sideways swipe the row can't
  // follow (the finger moving left on the video, or right on the story) opens or closes it. Only touches on LarkPoint's
  // own parts count (the cover, the words under the video, the story): the player's never reach the page.
  let touch = null;
  sides.addEventListener('touchstart',event => {
    touch = event.touches.length === 1 ? {x:event.touches[0].clientX,y:event.touches[0].clientY,left:sides.scrollLeft,open:storyOpen(item)} : null;
  },{passive:true});
  sides.addEventListener('touchend',event => {
    const from = touch, to = event.changedTouches[0];
    touch = null;
    if (!from || !to) return;
    const dx = to.clientX - from.x, dy = to.clientY - from.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < 1.5 * Math.abs(dy) || Math.abs(sides.scrollLeft - from.left) >= 4) return;
    if (!from.open && dx < 0) showStory(item,true);
    else if (from.open && dx > 0) showStory(item,false);
  },{passive:true});
  block(item,sides);
  if (shortsInfo.has(story.id)) fillShort(item,shortsInfo.get(story.id));
  return item;
}
// Puts what remains unclear and the sources in a short's story, or says why they aren't there (and keeps the slot, so
// the next try can fill it).
function fillShort(item, info) {
  const unclear = item.querySelector('.unclearpart'), sources = item.querySelector('.sourcespart');
  const id = item.dataset.id;
  const unclearSlot = unclear.querySelector('.shortslot'), sourceSlot = sources.querySelector('.shortslot');
  if (!info) {
    const text = navigator.onLine ? t('This part didn\'t load. It\'s on the full story.') : t('You\'re offline. This part is on the full story, if it\'s saved on this device.');
    if (unclearSlot) unclearSlot.textContent = text;
    if (sourceSlot) sourceSlot.textContent = text;
    return;
  }
  if (unclearSlot) unclearSlot.replaceWith(...(info.unclear ? paragraphList(info.unclear).map(line => storyLang(el('p',line)))
    : [el('p',t('Nothing is listed as unclear for this story.'),'muted')]));
  if (!sourceSlot) return;
  const list = el('ul',null,'sourcelist');
  for (const source of info.sources || []) {
    const href = safeSource(source.url);
    const name = href ? link(source.name || href,href) : el('span',source.name);
    if (href) { name.target = '_blank'; name.rel = 'noopener noreferrer'; }
    list.append(block(el('li'),name));
  }
  sources.querySelector('h3').textContent = list.childElementCount ? tf('Sources ({n})',{n:list.childElementCount}) : t('Sources');
  sourceSlot.replaceWith(...(list.childElementCount ? [list,link(t('View sources →'),'#sources/' + path(id),'read')]
    : [el('p',t('The sources are on the full story.'),'muted')]));
}
async function loadShorts(ids) {
  const wanted = ids.filter(id => !shortsInfo.has(id) && !shortsWaiting.has(id));
  if (!wanted.length) return;
  for (const id of wanted) shortsWaiting.add(id);
  let failed = false;
  try {
    const data = await api('shorts?ids=' + wanted.join(','));
    for (const s of data.stories || []) shortsInfo.set(s.id,{unclear:s.unclear,sources:s.sources});
    // A story taken off the site since the list loaded: its own page says so.
    for (const id of wanted) if (!shortsInfo.has(id)) shortsInfo.set(id,{unclear:'',sources:[]});
  } catch { failed = true; }
  finally { for (const id of wanted) shortsWaiting.delete(id); }
  for (const id of wanted) {
    const item = main.querySelector(`.short[data-id="${id}"]`);
    if (item) fillShort(item,failed ? null : shortsInfo.get(id));
  }
}
function shortsPage(stories) {
  const page = el('section',null,'shorts');
  page.setAttribute('aria-label',t('Flybys'));
  const where = el('span','','shortspos');
  // Autoplay: off until the reader taps Play or turns it on, and only while this page is open (startShorts).
  const auto = el('button',t('Autoplay'),'autoplay');
  auto.type = 'button';
  auto.setAttribute('aria-pressed','false');
  const bar = block(el('div',null,'shortsbar'),link(t('← News desk'),'#feed','shortsclose'),el('h1',t('Flybys')),
    el('span',t('↑ ↓ videos · ← story'),'shortskeys'),stories.length > 0 && auto,where);
  const list = el('div',null,'shortsfeed');
  list.setAttribute('role','feed');
  list.setAttribute('aria-label',t('Videos, one per screen'));
  // The end card is the feed's last item, so it's an article too.
  const done = el('h2',stories.length ? t('You\'re all caught up.') : t('No videos yet'),'shortsdone');
  done.id = 'shorts-end';
  const end = block(el('article',null,'shortsend'),done,
    el('p',stories.length ? t('That\'s every video for now.') : t('A story gets a video when one of its sources posts a short clip of the moment. New ones show up here.'),'muted'),
    block(el('div',null,'actions'),link(t('Back to the news desk'),'#feed','btn'),stories.length > 1 && button(t('Start again from the top'),() => list.querySelector('.short')?.scrollIntoView({block:'start',behavior:calmMotion() ? 'auto' : 'smooth'}))));
  end.setAttribute('aria-labelledby',done.id);
  end.hidden = stories.length > 0;
  list.append(end);
  return block(page,bar,list);
}
// Starts Shorts once its page is on screen, at story startId if it's in the list (coming back from a full story).
function startShorts(page, stories, startId) {
  const list = page.querySelector('.shortsfeed');
  const end = page.querySelector('.shortsend');
  const where = page.querySelector('.shortspos');
  const auto = page.querySelector('.autoplay');
  const header = document.querySelector('body > header');
  const footer = document.querySelector('body > footer');
  let shown = 0;
  let current = -1;        // the video on screen; stories.length for the end card
  let steer = null;        // {to, until} while a key or the wheel moves the list
  // Autoplay is null until the reader taps Play or the Autoplay button (nothing loads from YouTube before that), then on
  // or off. The first Play turns it on. It lasts only while this page is open, and nothing about it is kept anywhere.
  // once: the short whose Play was tapped while Autoplay is off.
  let autoplay = null, once = null;
  const seen = new Map();  // short → how much of its player is on screen, from 0 to 1
  const items = () => list.querySelectorAll('.short');
  // One player on the page at a time, for the video on screen only: it starts once all of it is on screen, and it's
  // taken away (which stops it) once less than half of it is, another video is on screen, or the tab is hidden.
  function sync() {
    const on = items()[current] || null;
    for (const item of list.querySelectorAll('.short[data-playing]'))
      if (item !== on || document.hidden || (seen.get(item) || 0) < SEEN_HALF) endClip(item);
    if (on && !on.dataset.playing && !document.hidden && (autoplay === true || once === on) && (seen.get(on) || 0) >= SEEN_ALL)
      startClip(on,stories[current].video);
  }
  const watcher = new IntersectionObserver(entries => {
    for (const entry of entries) seen.set(entry.target.closest('.short'),entry.isIntersecting ? entry.intersectionRatio : 0);
    sync();
  },{threshold:[0,SEEN_HALF,SEEN_ALL,1]});
  function addUpTo(n) {
    const upTo = Math.min(stories.length,n);
    for (; shown < upTo; shown++) {
      const item = shortItem(stories[shown],shown,stories.length);
      list.insertBefore(item,end);
      watcher.observe(item.querySelector('.vbox'));
    }
    end.hidden = shown < stories.length;
  }
  function setCurrent(i) {
    if (i === current) return;
    current = i;
    once = null;
    if (stories[i]) {
      where.textContent = `${i + 1} / ${stories.length}`;
      // Back from a full story returns here, to this video.
      history.replaceState(null,'','#flybys/' + stories[i].id);
      if (i >= shown - 3) addUpTo(shown + SHORTS_CHUNK);
      loadShorts(stories.slice(i,i + SHORTS_AHEAD + 1).map(s => s.id));
    }
    sync();
  }
  // Every video (and the end card) is exactly one screen tall, so the one on screen is the scroll position in screens.
  // While a key or the wheel moves the list, the screens it passes on the way don't count.
  function settle() {
    const at = Math.min(Math.round(list.scrollTop / Math.max(1,list.clientHeight)),shown);
    if (steer) {
      if (at !== steer.to && performance.now() < steer.until) return;
      steer = null;
    }
    setCurrent(at);
  }
  let frame = 0;
  list.addEventListener('scroll',() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(settle); },{passive:true});
  function goTo(i) {
    if (!stories.length) return;
    const at = Math.max(0,Math.min(stories.length,i));
    addUpTo(at === stories.length ? stories.length : at + SHORTS_CHUNK);
    const target = at === stories.length ? end : items()[at];
    steer = {to:at,until:performance.now() + 1000};
    target.scrollIntoView({block:'start',behavior:calmMotion() ? 'auto' : 'smooth'});
    if (at < stories.length) target.focus({preventScroll:true});
    // Right away, so a key held down or pressed quickly keeps counting from here.
    setCurrent(at);
  }
  const showAuto = () => auto?.setAttribute('aria-pressed',String(autoplay === true));
  auto?.addEventListener('click',() => { autoplay = autoplay !== true; showAuto(); sync(); });
  // Play: the first one in this visit turns Autoplay on. The video starts once all of its screen is on screen.
  list.addEventListener('click',event => {
    const item = event.target.closest?.('.videoplay')?.closest('.short');
    if (!item) return;
    if (autoplay === null) { autoplay = true; showAuto(); }
    const i = [...items()].indexOf(item);
    if (i !== current) goTo(i);
    once = item;
    sync();
  });
  const keys = event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || dialog.open) return;
    if (event.target.closest?.('input,textarea,select,[contenteditable="true"]')) return;
    const step = {ArrowDown:1,PageDown:1,ArrowUp:-1,PageUp:-1}[event.key];
    const item = items()[current];
    // A long story scrolls to its end first, as with the mouse wheel.
    const side = event.target.closest?.('.sside');
    if (step && side && canScroll(side,step)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (item && storyOpen(item)) showStory(item,false,true);
      else location.hash = 'feed';
    } else if (step && stories.length) { event.preventDefault(); goTo(Math.max(current,0) + step); }
    else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && item) {
      event.preventDefault();
      showStory(item,event.key === 'ArrowLeft',true);
    }
  };
  // A mouse wheel or trackpad moves one video per gesture (a short flick would otherwise snap back), after a long story
  // under the pointer has scrolled to its end. A gesture ends after a quarter second without wheel events.
  let wheelAt = -Infinity, wheelSum = 0, wheelMoved = false;
  list.addEventListener('wheel',event => {
    if (event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    const side = event.target.closest?.('.sside');
    if (side && canScroll(side,Math.sign(event.deltaY))) return;
    event.preventDefault();
    if (event.timeStamp - wheelAt > 250) { wheelSum = 0; wheelMoved = false; }
    wheelAt = event.timeStamp;
    if (wheelMoved) return;
    wheelSum += event.deltaY * (event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? list.clientHeight : 1);
    if (Math.abs(wheelSum) >= 40) { wheelMoved = true; goTo(Math.max(current,0) + Math.sign(wheelSum)); }
  },{passive:false});
  // Shorts fills the screen under the site's header, which stays in use (and shows any offline or maintenance note). On
  // a wide screen the story opens beside the video, as wide as the room next to the video allows (at most 440 pixels),
  // less 16 so the video doesn't touch the screen's edge.
  // The privacy question (drawConsent) stays at the bottom of the screen until it's answered, so Shorts ends above it and
  // it never covers a video. (Notices show in Shorts' own bar, style.css.)
  const fit = () => {
    // While the question waits on a phone, it and the page around it are slimmer (style.css), so the video, LarkPoint's
    // headline and YouTube's links all fit above it.
    const asking = consentBanner && !consentBanner.hidden;
    document.documentElement.classList.toggle('shorts-asking',Boolean(asking));
    page.style.setProperty('--shorts-top',Math.max(0,Math.round(header?.getBoundingClientRect().bottom || 0)) + 'px');
    const ask = asking ? consentBanner.getBoundingClientRect() : null;
    page.style.setProperty('--shorts-bottom',(ask?.height ? Math.max(0,Math.round(innerHeight - ask.top + 8)) : 0) + 'px');
    const box = list.querySelector('.vbox');
    const room = box ? Math.floor((list.clientWidth - box.offsetWidth) / 2) : 0;
    page.classList.toggle('side',room >= SIDE_ROOM);
    page.style.setProperty('--story-w',Math.min(room - 16,440) + 'px');
    page.style.setProperty('--video-w',(box?.offsetWidth || 0) + 'px');
  };
  const resized = new ResizeObserver(fit);
  if (header) resized.observe(header);
  if (consentBanner) resized.observe(consentBanner);
  resized.observe(list);
  document.documentElement.classList.add('shorts-open');
  if (footer) footer.inert = true;
  document.addEventListener('keydown',keys);
  document.addEventListener('visibilitychange',sync);
  shortsClose = () => {
    for (const item of list.querySelectorAll('.short[data-playing]')) endClip(item);
    watcher.disconnect();
    resized.disconnect();
    document.removeEventListener('keydown',keys);
    document.removeEventListener('visibilitychange',sync);
    cancelAnimationFrame(frame);
    document.documentElement.classList.remove('shorts-open','shorts-asking');
    if (footer) footer.inert = false;
  };
  const start = Math.max(0,stories.findIndex(s => s.id === startId));
  addUpTo(start + SHORTS_CHUNK);
  // The video's box changes size when the page's fonts arrive, so the widths follow it too.
  const box = list.querySelector('.vbox');
  if (box) resized.observe(box);
  fit();
  if (start > 0) items()[start]?.scrollIntoView({block:'start'});
  if (stories.length) setCurrent(start);
}
async function render() {
  const version = ++routeVersion;
  leaveShorts();
  shownAddress = location.href;
  let [route,encodedId] = currentRoute().split('/');
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash === '#' + (route || 'feed') || a.getAttribute('href') === '/' + route) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  main.setAttribute('aria-busy','true');
  try {
    // Review and Readers are only for the admin, on the owner's own account, which never gets Google's ads (ads.js).
    // Anyone else, who might have ads on the page, goes to the news desk instead of a locked Review page.
    if ((route === 'review' || route === 'readers') && !identity.admin && !privacy?.ownerAccount) route = 'feed';
    if (route === 'story' || route === 'sources') {
      const id = decodeURIComponent(encodedId || '');
      const [{story}] = await Promise.all([api('story?id='+path(id)+(language() !== 'en' ? '&lang='+language() : '')),identity.admin ? loadCategories() : null,identity.admin ? loadBias() : null]);
      if (version !== routeVersion) return;
      document.title = story.title + ' | LarkPoint';
      main.replaceChildren(route === 'story' ? storyPage(story) : sourcePage(story));
      if (route === 'story') watchView(story.id);
    } else if (route === 'about') {
      document.title = 'About and editorial standards | LarkPoint';
      main.replaceChildren(aboutPage());
    } else if (route === 'terms') {
      document.title = 'Terms of use | LarkPoint';
      main.replaceChildren(termsPage());
    } else if (route === 'corrections') {
      const data = await api('corrections');
      if (version !== routeVersion) return;
      document.title = 'Corrections | LarkPoint';
      main.replaceChildren(correctionsPage(data));
    } else if (route === 'year') {
      // Only this year's address has a page, and only once it has appeared (an unlocked admin can preview it before).
      if (encodedId !== undefined && encodedId !== String(YEAR)) throw Object.assign(new Error('Not found.'),{status:404});
      const data = await api('year');
      if (version !== routeVersion) return;
      document.title = tf(YEAR_TEXT.title,{year:data.year}) + ' | LarkPoint';
      main.replaceChildren(yearPage(data));
    } else if (route === 'map') {
      // The Map tab (mapPage below): its view comes from the address, its stories from /api/map.
      const [view,draw] = await Promise.all([import('/mapview.js'),import('/mapdraw.js')]);
      const state = view.readView(location.search,main.clientWidth || window.innerWidth);
      const data = await api('map?' + (state.when === 'range' ? 'when=range&from=' + state.from + '&to=' + state.to : 'when=' + state.when));
      if (version !== routeVersion) return;
      document.title = t('Bird\'s-eye view') + ' | LarkPoint';
      main.replaceChildren(mapPage(data,view,draw,{admin:identity.admin,state,reactions:story => reactionButtons(story,() => {})}));
    } else if (route === 'history') {
      // History (historyPage above): the approved moments from /api/history, in the reader's language where approved.
      const data = await api('history' + (language() !== 'en' ? '?lang=' + language() : ''));
      if (version !== routeVersion) return;
      const asked = new URLSearchParams(location.search), moment = asked.get('moment') || '', country = asked.get('country') || '', place = historyPlace(data,{moment,country});
      document.title = t('History') + (place === 'usa' ? '' : ': ' + t(data.countries.find(c => c.id === place).label)) + ' | LarkPoint';
      main.replaceChildren(historyPage(data,{moment,country}));
      if (/^[a-z]{2,10}-\d{4}-[a-z0-9-]{2,40}$/.test(moment)) document.getElementById('moment-' + moment)?.scrollIntoView();
    } else if (route === 'connections') {
      const [data,view] = await Promise.all([api('connections'),import('/connectionsview.js')]);
      if (version !== routeVersion) return;
      document.title = t('Power & money connections') + ' | LarkPoint';
      main.replaceChildren(connectionsPage(data,view));
      // A link to one chain (/connections?chain=<id>, from the map): go to it. Not a #chain address: the app reads a
      // #something as one of its own views (tidyAddress).
      const chain = new URLSearchParams(location.search).get('chain');
      if (/^[a-z0-9-]{1,60}$/.test(chain || '')) document.getElementById('chain-' + chain)?.scrollIntoView();
    } else if (route === 'privacy') {
      try { privacy = await api('privacy'); } catch { /* show what we have */ }
      if (version !== routeVersion) return;
      document.title = 'Privacy & cookies | LarkPoint';
      main.replaceChildren(privacyPage());
    } else if (route === 'review') {
      if (!identity.admin) {
        document.title = 'Review | LarkPoint';
        main.replaceChildren(block(el('section',null,'article'),link('← News desk','#feed','crumb'),
          newPanel('Review queue','Unlock admin access first: open Account, then the ? button.')));
      } else {
        const area = REVIEW_AREAS.includes(encodedId) ? encodedId : 'drafts';
        const [data] = await Promise.all([api('review?area=' + area),loadCategories(),area === 'drafts' || area === 'notes' ? loadBias() : null]);
        if (version !== routeVersion) return;
        const waiting = ['drafts','removal','feedback','reports','notes','comments','fixes','translations','history','supporters','videos'].reduce((n,k) => n + (data.counts?.[k] || 0),0);
        document.title = `Review (${waiting}) | LarkPoint`;
        main.replaceChildren(reviewPage(data));
      }
    } else if (route === 'rss') {
      const page = await rssPage();
      if (version !== routeVersion) return;
      document.title = 'RSS feeds | LarkPoint';
      main.replaceChildren(page);
    } else if (route === 'brief') {
      const data = await api('brief');
      if (version !== routeVersion) return;
      document.title = 'Today\'s brief | LarkPoint';
      main.replaceChildren(briefPage(data));
    } else if (route === 'saved') {
      if (identity.user) {
        try { await loadAccountSaved(); } catch { accountSaved = null; }
        if (version !== routeVersion) return;
      }
      document.title = 'Saved stories | LarkPoint';
      main.replaceChildren(savedPage());
    } else if (route === 'feedback') {
      const aboutTranslation = encodedId === 'translation' && language() !== 'en';
      document.title = (aboutTranslation ? t('Feedback on this translation') : t('Send feedback')) + ' | LarkPoint';
      main.replaceChildren(feedbackPage(aboutTranslation));
    } else if (route === 'hangar') {
      document.title = t('The Hangar') + ' | LarkPoint';
      main.replaceChildren(hangarPage());
    } else if (route === 'crew') {
      const [data,{crewPage}] = await Promise.all([api('crew'),import('/crew.js')]);
      if (version !== routeVersion) return;
      document.title = t('Flight Crew') + ' | LarkPoint';
      main.replaceChildren(crewPage(crewSeen(data),crewTools()));
    } else if (route === 'log') {
      const [data,{logPage}] = await Promise.all([api('flight-log'),import('/flightlog.js')]);
      if (version !== routeVersion) return;
      document.title = t('Flight Log') + ' | LarkPoint';
      main.replaceChildren(logPage(logShown(data),logTools(Number(encodedId))));
      if (encodedId) document.getElementById('log-' + encodedId)?.scrollIntoView({block:'start'});
    } else if (route === 'support') {
      document.title = t('Wanna support?') + ' | LarkPoint';
      main.replaceChildren(supportPage());
      main.append(supportTiers());
    } else if (route === 'preferences' && identity.user) {
      const [data] = await Promise.all([api('preferences'),loadCategories()]);
      if (version !== routeVersion) return;
      document.title = 'Preferences | LarkPoint';
      main.replaceChildren(preferences(data));
    } else if (route === 'flybys') {
      // Every story with a source video, newest first, from both desks: the news desk's own list, filtered on the server.
      ++feedVersion;
      const [data] = await Promise.all([api('feed?video=1'),loadCategories()]);
      if (version !== routeVersion) return;
      const stories = (data.stories || []).filter(s => s.video && s.reaction !== 'hidden');
      document.title = t('Flybys') + ' | LarkPoint';
      const page = shortsPage(stories);
      main.replaceChildren(page);
      startShorts(page,stories,Number(decodeURIComponent(encodedId || '')) || 0);
    } else if (route === 'readers') {
      document.title = 'Readers | LarkPoint';
      if (!identity.admin) {
        main.replaceChildren(block(el('section',null,'article'),link('← News desk','#feed','crumb'),
          newPanel('Readers','Unlock admin access first: open Account, then the ? button.')));
      } else {
        const data = await api('readers');
        if (version !== routeVersion) return;
        main.replaceChildren(readersPage(data));
      }
    } else {
      ++feedVersion;
      // The address decides the desk and the tag: / is the reader's desk (All unless they picked one), /us and
      // /california a desk, /tag/tech and /california/legislature a tag on its desk. Reached from #feed, the news desk
      // gets the address of what it shows.
      if (!location.hash) { category = 'All'; area = addressArea(); }
      const [data] = await Promise.all([api(feedPath()),loadCategories()]);
      if (version !== routeVersion) return;
      feed = data.stories; feedInfo = data;
      if (!location.hash) { category = addressTag(); area = addressArea(category); }
      if ((!location.hash || location.hash === '#feed') && Object.keys(tagSlugs).length) moveTo(addressOf('feed'));
      document.title = deskTitle();
      drawFeed();
    }
    if (version === routeVersion) setCanonical();
  } catch (e) {
    const missing = e.status === 404 && (route === 'story' || route === 'sources'), noPage = e.status === 404 && (route === 'year' || route === 'connections');
    const view = missing ? await missingStory() : noPage ? await missingStory(t('Page not found'),NO_PAGE())
      : block(newPanel(t('Unable to load this page'),e.message),button(t('Retry'),render),link(t('News desk'),'#feed'));
    if (version === routeVersion) {
      if (missing || noPage) { document.title = (noPage ? t('Page not found') : t('Story not found')) + ' | LarkPoint'; setCanonical(true); }
      main.replaceChildren(view);
    }
  } finally {
    if (version === routeVersion) main.removeAttribute('aria-busy');
    drawConsent();
  }
}
// ---- Interface language (i18n.js). The header and footer come with the page in English; in another language their
// plain links are translated once at start. The picker only shows when this visitor has more than English to choose.
function translateShell() {
  if (document.documentElement.lang === 'en') return;
  for (const node of document.querySelectorAll('a.skip, header nav a, footer a.textbtn, #back-top'))
    if (!node.children.length) node.textContent = t(node.textContent);
  // Set before the language loaded: the maintenance notice, the account button, the theme button and the bell.
  const notice = document.getElementById('maint');
  if (notice) notice.textContent = t(MAINTENANCE_TEXT);
  account.textContent = identity?.user ? t('Account') : t('Sign in');
  if (moreButton) moreButton.textContent = t('More');
  document.querySelector('footer .textsize')?.setAttribute('aria-label',t('Text size'));
  showTheme(currentTheme());
  refreshBell(Promise.resolve(notifyInfo)).catch(() => { /* the bell keeps its English label */ });
}
async function setupLanguagePicker() {
  const pick = document.querySelector('#language-pick'), select = document.querySelector('#language');
  if (!pick || !select) return;
  const choices = await languageChoices({admin:identity.admin});
  pick.hidden = choices.length < 2;
  if (pick.hidden) return;
  const now = document.documentElement.lang;
  select.replaceChildren(...choices.map(([code,name]) => {
    const option = el('option',name);
    option.value = code;
    option.lang = {en:'en',es:'es-US',pt:'pt-BR',zh:'zh-Hans'}[code];
    option.selected = option.lang === now;
    return option;
  }));
  pick.querySelector('span').textContent = t('Language');
  select.onchange = () => { chooseLanguage(select.value); location.reload(); };
  // In another language, a way to tell the editor when a translation reads wrong.
  if (language() !== 'en' && !document.querySelector('#translation-feedback')) {
    const note = link(t('Feedback on this translation'),'#feedback/translation','textbtn sm');
    note.id = 'translation-feedback';
    pick.after(note);
  }
}
// Account → Download my data: everything the site stores about this account, saved as a JSON file (mydata.js).
async function downloadMyData() {
  const res = await fetch('/api/account/export',{credentials:'same-origin',headers:{Accept:'application/json'}});
  if (!res.ok) {
    let message = 'Your data couldn\'t be downloaded right now. Try again in a few minutes.';
    try { message = (await res.json()).error || message; } catch { /* keep the general message */ }
    throw new Error(message);
  }
  const file = URL.createObjectURL(await res.blob());
  const save = el('a');
  save.href = file;
  save.download = /filename="([\w.-]{1,80})"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'larkpoint-my-data.json';
  save.hidden = true;
  document.body.append(save);
  save.click();
  save.remove();
  setTimeout(() => URL.revokeObjectURL(file),30000);
  notify(t('Your data was downloaded as a file.'));
}
function showAccount(mode = identity.user ? 'account' : 'login', afterLogin = 'feed') {
  authClient().catch(() => { /* tried again when the form is sent */ });
  const version = ++authVersion;
  dialogBody.replaceChildren();
  eyebrow.textContent = t('LarkPoint account');
  const heading = el('h2');
  heading.id = 'auth-heading';
  dialog.setAttribute('aria-labelledby',heading.id);
  dialogBody.append(heading);
  if (!dialog.open) dialog.showModal();
  function question() {
    const node = button('?',() => showAccount(identity.user ? 'admin' : 'main-first'),'question');
    node.setAttribute('aria-label','Open linked account access');
    node.title = 'Linked account access';
    return node;
  }
  if (mode === 'login' || mode === 'register' || mode === 'main-first') {
    const creating = mode === 'register';
    const mainFirst = mode === 'main-first';
    heading.textContent = creating ? t('Create reader account') : mainFirst ? 'Sign in to your main account' : t('Reader sign-in');
    const help = creating ? t('Use 3–32 lowercase letters, numbers, hyphens, or underscores for your username and 12–128 characters for your password.') : t('Sign in to save private reactions and personalize your feed.');
    dialogBody.append(el('p',help,'muted'));
    const [uLabel,u] = field(t('Username'),'text',{required:true,autocomplete:'username',minLength:3,maxLength:32,pattern:'[a-z0-9_\\-]{3,32}',autocapitalize:'none',spellcheck:false});
    const [pLabel,p] = field(t('Password'),'password',{required:true,autocomplete:creating?'new-password':'current-password',minLength:12,maxLength:128});
    dialogBody.append(form(creating ? t('Create account') : t('Sign in'),[uLabel,pLabel],async () => {
      if (creating) await (await authClient()).register(u.value,p.value);
      else await (await authClient()).login(u.value,p.value);
      p.value = '';
      await refreshIdentity();
      await render();
      if (version !== authVersion || !dialog.open) return;
      if (!identity.user) { showAccount('login'); notify(t('Account created. Sign in to continue.')); return; }
      if (mainFirst || afterLogin === 'admin') showAccount('admin');
      else if (afterLogin === 'notifications') await showNotifications();
      else { dialog.close(); notify(t('Signed in.')); }
    }));
    dialogBody.append(block(el('div',null,'dialog-foot'),button(creating ? t('Already have an account? Sign in') : t('Create reader account'),() => showAccount(creating?'login':'register',afterLogin),'textbtn sm'),question()));
  } else if (mode === 'account') {
    heading.textContent = identity.user.username;
    dialogBody.append(el('p',identity.owner ? 'Signed in to your main account.' : t('Signed in to your reader account.'),'muted'),
      supporterSection(support,{onChange:status => { support = status; keepSkin(); showAccount('account'); }}));
    const actions = block(el('div',null,'dialog-foot'),button(t('Sign out'),() => signOut('auth/logout')),question());
    if (identity.admin) actions.append(button('Lock admin access',lock));
    const privacyLink = link(t('Privacy & tracking'),'#privacy','textbtn sm');
    privacyLink.addEventListener('click',() => dialog.close());
    const more = block(el('div',null,'actions account-more'),button(t('Sign out everywhere'),async () => {
      if (!confirm(t('Sign out on every device, including this one?'))) return;
      await signOut('auth/logout-all');
      notify(t('Signed out everywhere.'));
    },'textbtn sm'),privacyLink,button(t('Download my data'),downloadMyData,'textbtn sm'));
    // Owner setup (/setup) only opens while admin access is unlocked.
    if (identity.admin) {
      const setup = link('Owner setup (passwords and keys)','/setup','textbtn sm');
      more.append(setup);
    }
    if (!identity.owner) more.append(button(t('Change password'),() => showAccount('password'),'textbtn sm'),
      button(t('Delete account'),() => showAccount('delete'),'textbtn sm danger-text'));
    dialogBody.append(actions,more);
  } else if (mode === 'password') {
    heading.textContent = t('Change password');
    dialogBody.append(el('p',t('Enter your current password and a new one (12–128 characters). Your other devices will be signed out.'),'muted'));
    const [cLabel,current] = field(t('Current password'),'password',{required:true,autocomplete:'current-password',minLength:12,maxLength:128});
    const [nLabel,next] = field(t('New password'),'password',{required:true,autocomplete:'new-password',minLength:12,maxLength:128});
    const [rLabel,repeat] = field(t('Repeat new password'),'password',{required:true,autocomplete:'new-password',minLength:12,maxLength:128});
    dialogBody.append(form(t('Change password'),[cLabel,nLabel,rLabel],async () => {
      if (next.value !== repeat.value) throw new Error(t('The new passwords do not match.'));
      await (await authClient()).changePassword(identity.user.username,current.value,next.value);
      current.value = next.value = repeat.value = '';
      dialog.close();
      notify(t('Password changed. Your other devices were signed out.'));
    }),button(t('Back'),() => showAccount('account'),'textbtn sm'));
  } else if (mode === 'delete') {
    heading.textContent = t('Delete your account');
    dialogBody.append(el('p',t('This permanently deletes your account, your reactions, your settings, your sign-ins, your comments and any reader notes still waiting for review. Approved notes stay on their story (they never show who wrote them). Feedback and reports you sent stay with the admin without your username (they\'re deleted after 90 days). Stories stay free to read without an account. It cannot be undone.'),'muted'));
    const [pLabel,password] = field(t('Password'),'password',{required:true,autocomplete:'current-password',minLength:12,maxLength:128});
    const [cLabel] = field(t('I understand this cannot be undone'),'checkbox',{required:true});
    dialogBody.append(form(t('Delete my account'),[pLabel,cLabel],async () => {
      await (await authClient()).deleteAccount(identity.user.username,password.value);
      password.value = '';
      // The server already deleted this account's notification addresses; stop this browser's too.
      await disableNotifications(false).catch(() => {});
      await clearOffline();
      await refreshIdentity();
      dialog.close();
      location.hash = 'feed';
      notify(t('Your account and reactions were deleted.'));
    }),button(t('Back'),() => showAccount('account'),'textbtn sm'));
  } else if (mode === 'admin') {
    if (identity.admin) { heading.textContent = 'Admin access unlocked'; dialogBody.append(button('Lock admin access',lock)); return; }
    heading.textContent = 'Linked admin sign-in';
    const [label,password] = field('Admin password','password',{required:true,autocomplete:'current-password',maxLength:128});
    dialogBody.append(form('Send email code',[label],async () => {
      await (await authClient()).requestAdmin(password.value);
      password.value = '';
      if (version === authVersion && dialog.open) showAccount('code');
    }),button('Enter existing code',() => showAccount('code'),'textbtn sm'));
  } else if (mode === 'code') {
    heading.textContent = 'Enter your email code';
    dialogBody.append(el('p','Use the eight-digit code within 10 minutes. You have five attempts, one per minute.','muted'));
    const [label,code] = field('Eight-digit code','text',{required:true,autocomplete:'one-time-code',inputMode:'numeric',pattern:'[0-9]{8}',maxLength:8});
    dialogBody.append(form('Unlock admin access',[label],async () => {
      await api('auth/admin/verify',{code:code.value});
      code.value = '';
      await refreshIdentity();
      dialog.close();
      // Admin work is never tracked: drop any analytics already running on this page.
      if (document.querySelector('script[data-lark-analytics]')) { location.reload(); return; }
      await render();
      notify('Admin access unlocked for 15 minutes. Open a story to moderate it.');
    }),button('Request another code',() => showAccount('admin'),'textbtn sm'));
  }
  const first = dialogBody.querySelector('input,button');
  first?.focus();
}
// ---- Notifications: the bell next to the logo. Opt-in, signed-in readers only, for stories that match their reactions.
function pushSupported() {
  return window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}
async function currentSubscription() {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  return registration ? registration.pushManager.getSubscription() : null;
}
// ---- Offline reading (sw.js). The service worker keeps copies of the news desk, stories opened here and the site's own
// files, so they open with no connection. On a home-screen app it also saves the newest stories (at most every 6 hours).
// Searches, sign-in, Review and anything sent to LarkPoint are never kept, and signing out deletes the copies.
const offlineReady = () => window.isSecureContext && 'serviceWorker' in navigator && 'caches' in window;
function offlineNote(on) {
  const shown = document.getElementById('offline');
  if (on && !shown) {
    const note = Object.assign(el('p',t('You\'re offline. Showing stories saved on this device.'),'offline-note'),{id:'offline'});
    note.setAttribute('role','status');
    document.querySelector('body > header')?.append(note);
  } else if (!on && shown) shown.remove();
}
async function startOffline() {
  if (!offlineReady()) return;
  try { await navigator.serviceWorker.register(serviceWorkerUrl(),{scope:'/'}); } catch { /* reading online works the same */ }
}
async function clearOffline() {
  if (!('caches' in window)) return;
  try { for (const name of await caches.keys()) if (name.startsWith('lark-')) await caches.delete(name); } catch { /* nothing kept */ }
}
const installed = () => ['standalone','minimal-ui','fullscreen'].some(m => matchMedia(`(display-mode: ${m})`).matches) || navigator.standalone === true;
function keepLatest() {
  if (feedInfo.search || !feed.length || !installed() || !navigator.serviceWorker?.controller) return;
  const ids = [...feed].sort((a,b) => String(b.date).localeCompare(String(a.date)) || b.id - a.id).slice(0,20).map(s => s.id);
  navigator.serviceWorker.controller.postMessage({type:'keep',ids});
}
window.addEventListener('offline',() => offlineNote(true));
window.addEventListener('online',() => offlineNote(false));
// The page's security policy only lets this one script run as a service worker.
function serviceWorkerUrl() {
  if (!window.trustedTypes) return '/sw.js';
  swPolicy ||= trustedTypes.createPolicy('lark-sw',{createScriptURL:url => {
    if (url !== '/sw.js') throw new TypeError('Blocked script');
    return url;
  }});
  return swPolicy.createScriptURL('/sw.js');
}
function keyBytes(text) {
  const raw = atob(text.replace(/-/g,'+').replace(/_/g,'/') + '==='.slice((text.length + 3) % 4));
  return Uint8Array.from(raw,c => c.charCodeAt(0));
}
function sameKey(subscription, key) {
  const current = subscription.options?.applicationServerKey;
  if (!current) return true;
  const a = new Uint8Array(current), b = keyBytes(key);
  return a.length === b.length && a.every((v,i) => v === b[i]);
}
async function notificationsOn() {
  if (!identity.user || !pushSupported() || Notification.permission !== 'granted') return false;
  return Boolean(await currentSubscription().catch(() => null));
}
// The owner sees the bell even when notifications aren't working yet, with the reason.
const setupProblem = () => ['missing','invalid'].includes(notifyInfo?.setup) ? notifyInfo.setup : null;
// answer: a notify request already on its way (refreshIdentity asks for it alongside the account).
async function refreshBell(answer = api('notify')) {
  try { notifyInfo = await answer; } catch { notifyInfo = null; }
  bell.hidden = !notifyInfo?.enabled && !setupProblem();
  bell.classList.toggle('warn',Boolean(setupProblem()));
  if (bell.hidden) return;
  if (setupProblem()) {
    bell.classList.remove('on');
    bell.setAttribute('aria-label','Notifications: needs setup');
    bell.title = 'Notifications need setup (only you see this)';
    return;
  }
  const on = await notificationsOn();
  bell.classList.toggle('on',on);
  bell.setAttribute('aria-label',on ? t('Notifications: on') : t('Notifications: off'));
  bell.title = on ? t('Notifications are on') : t('Get notified about new stories you might like');
}
async function enableNotifications() {
  if (!pushSupported()) throw new Error(t('This browser can\'t show website notifications.'));
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error(permission === 'denied'
    ? t('Notifications are blocked for this site. Allow them in your browser\'s site settings, then try again.')
    : t('Notifications were not turned on.'));
  const registration = await navigator.serviceWorker.register(serviceWorkerUrl(),{scope:'/'});
  await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !sameKey(subscription,notifyInfo.key)) { await subscription.unsubscribe(); subscription = null; }
  if (!subscription) subscription = await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(notifyInfo.key)});
  await api('notify',{action:'subscribe',subscription:subscription.toJSON()});
}
async function disableNotifications(tellServer = true) {
  const subscription = await currentSubscription().catch(() => null);
  if (!subscription) return;
  if (tellServer) await api('notify',{action:'unsubscribe',endpoint:subscription.endpoint}).catch(() => {});
  await subscription.unsubscribe().catch(() => {});
}
async function showNotifications({brief = false} = {}) {
  try { await refreshIdentity(); } catch { /* show what we have */ }
  ++authVersion;
  dialogBody.replaceChildren();
  eyebrow.textContent = 'Notifications';
  const heading = el('h2');
  heading.id = 'auth-heading';
  dialog.setAttribute('aria-labelledby',heading.id);
  dialogBody.append(heading);
  if (!dialog.open) dialog.showModal();
  const limit = notifyInfo?.dailyLimit || 3;
  if (setupProblem()) {
    heading.textContent = setupProblem() === 'missing' ? 'Notifications need the VAPID_KEY secret' : 'The VAPID_KEY secret couldn\'t be read';
    const setupLink = link('Open /setup','/setup','btn');
    dialogBody.append(el('p',setupProblem() === 'missing'
        ? 'Only you see this. The Worker has no VAPID_KEY secret yet, so the bell is hidden for readers.'
        : 'Only you see this. The VAPID_KEY secret is there, but it isn\'t a complete notification key, so the bell is hidden for readers. It may have been cut off or pasted with extra text.','muted'),
      el('p','Fix: unlock admin access first (Account, then the ? button), then open /setup, select Create notification key, then Copy value. In Cloudflare, open Workers & Pages, then larkpoint, then Settings, then Variables and Secrets. Add or edit the Secret named VAPID_KEY, paste the whole value and deploy. Then reload this page.','muted'),
      block(el('div',null,'actions'),setupLink));
  } else if (!notifyInfo?.enabled) {
    heading.textContent = 'Notifications aren\'t set up yet';
    dialogBody.append(el('p','The site owner hasn\'t switched notifications on yet.','muted'));
  } else if (!pushSupported()) {
    heading.textContent = 'Notifications aren\'t available here';
    dialogBody.append(el('p','This browser can\'t show website notifications. On iPhone or iPad, add LarkPoint to your Home Screen first (Share, then Add to Home Screen) and open it from there.','muted'));
  } else if (!identity.user) {
    heading.textContent = 'Get notified about stories you\'ll like';
    dialogBody.append(el('p',`Notifications follow the preferences saved on your account, so they need a free reader account. Then LarkPoint can send you up to ${limit} a day when new stories match what you react to.`,'muted'),
      block(el('div',null,'actions'),button('Sign in',() => showAccount('login','notifications'),'primary'),button('Create account',() => showAccount('register','notifications'))));
  } else if (Notification.permission === 'denied') {
    heading.textContent = 'Notifications are blocked';
    dialogBody.append(el('p','Your browser is blocking notifications from this site. Allow them in the browser\'s site settings (the icon next to the address), then open this bell again.','muted'));
  } else if (await notificationsOn()) {
    heading.textContent = 'Notifications are on';
    const briefButton = button(notifyInfo?.brief ? 'Morning brief: On' : 'Morning brief: Off',async () => {
      const on = !notifyInfo?.brief;
      await api('notify',{action:'brief',on});
      notifyInfo.brief = on;
      briefButton.textContent = on ? 'Morning brief: On' : 'Morning brief: Off';
      briefButton.setAttribute('aria-pressed',String(on));
      notify(on ? 'You\'ll get the morning brief at about 7 AM Pacific.' : 'The morning brief is off.');
    });
    briefButton.setAttribute('aria-pressed',String(Boolean(notifyInfo?.brief)));
    dialogBody.append(el('p',`On this browser you'll get up to ${limit} a day, only for new stories that match what you react to, and never between 10 PM and 7 AM Pacific.`,'muted'),
      block(el('div',null,'briefswitch'),briefButton,
        el('p','One more notification at about 7 AM Pacific with what\'s new from the last day. It opens Today\'s brief.','small-print muted')),
      block(el('div',null,'actions'),
        button('Send a test',async () => {
          const r = await api('notify',{action:'test'});
          notify(r.sent ? 'Test sent. It should appear in a few seconds.' : 'The test couldn\'t be delivered. Turn notifications off and on again.');
        }),
        button('Turn off',async () => {
          await disableNotifications();
          await refreshBell();
          dialog.close();
          notify('Notifications are off for this browser.');
        },'danger')));
  } else {
    heading.textContent = 'Want notifications for your preferences?';
    dialogBody.append(el('p',`LarkPoint can send you up to ${limit} notifications a day when new stories match what you react to (👍 ❤️ 👎 🙈). Never between 10 PM and 7 AM Pacific. Turn them off any time from this bell.`,'muted'),
      block(el('div',null,'actions'),
        button(brief ? 'Turn on notifications and the morning brief' : 'Turn on notifications',async () => {
          await enableNotifications();
          if (brief) { await api('notify',{action:'brief',on:true}); if (notifyInfo) notifyInfo.brief = true; }
          await refreshBell();
          dialog.close();
          notify(brief ? 'Notifications and the morning brief are on.' : 'Notifications are on for this browser.');
          if (brief && currentRoute() === 'brief') await render();
        },'primary'),
        button('Not now',() => dialog.close())));
  }
  dialogBody.querySelector('button')?.focus();
}
bell.addEventListener('click',() => showNotifications().catch(e => notify(e.message)));
// ---- Theme: Auto (follows the device), Light or Dark. The choice stays on this browser; /theme.js applies it on load.
const themeButton = document.querySelector('#theme');
const THEME_NAMES = {auto:'Auto',light:'Light',dark:'Dark'};
const currentTheme = () => ['light','dark'].includes(document.documentElement.dataset.theme) ? document.documentElement.dataset.theme : 'auto';
function showTheme(theme) {
  themeButton.textContent = tf('Theme: {name}',{name:t(THEME_NAMES[theme])});
  const following = theme === 'auto';
  themeButton.setAttribute('aria-label',tf(following ? 'Theme: {name}, following your device. Select to change.' : 'Theme: {name}. Select to change.',{name:t(THEME_NAMES[theme])}));
}
function setTheme(theme) {
  if (theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  try { if (theme === 'auto') localStorage.removeItem('lark-theme'); else localStorage.setItem('lark-theme',theme); } catch { /* this visit only */ }
  for (const meta of document.querySelectorAll('meta[name="theme-color"]'))
    meta.content = theme === 'light' ? '#ffffff' : theme === 'dark' ? '#111325' : meta.media.includes('light') ? '#ffffff' : '#111325';
  showTheme(theme);
}
themeButton.addEventListener('click',() => {
  const next = {auto:'light',light:'dark',dark:'auto'}[currentTheme()];
  setTheme(next);
  notify(next === 'auto' ? 'Theme: Auto. LarkPoint follows your device\'s light or dark setting.' : `Theme: ${THEME_NAMES[next]}.`);
});
showTheme(currentTheme());
// ---- Text size: A− and A+ next to Theme, from Small to Larger. The choice stays on this browser; /theme.js applies it
// on load. Everything on the page is sized from the root font size, so it all scales together.
const TEXT_SIZES = ['small','normal','large','larger'], TEXT_NAMES = {small:'Small',normal:'Normal',large:'Large',larger:'Larger'};
const smallerButton = document.querySelector('#text-smaller'), largerButton = document.querySelector('#text-larger');
const currentSize = () => TEXT_SIZES.includes(document.documentElement.dataset.size) ? document.documentElement.dataset.size : 'normal';
function showSize(size) {
  // aria-disabled rather than disabled, so the button keeps keyboard focus at either end.
  smallerButton.setAttribute('aria-disabled',String(size === TEXT_SIZES[0]));
  largerButton.setAttribute('aria-disabled',String(size === TEXT_SIZES[TEXT_SIZES.length - 1]));
  smallerButton.title = largerButton.title = `Text size: ${TEXT_NAMES[size]}`;
}
function stepSize(step) {
  const size = TEXT_SIZES[TEXT_SIZES.indexOf(currentSize()) + step];
  if (!size) return;
  if (size === 'normal') delete document.documentElement.dataset.size;
  else document.documentElement.dataset.size = size;
  try { if (size === 'normal') localStorage.removeItem('lark-text-size'); else localStorage.setItem('lark-text-size',size); } catch { /* this visit only */ }
  showSize(size);
  notify(`Text size: ${TEXT_NAMES[size]}.`);
}
if (smallerButton && largerButton) {
  smallerButton.addEventListener('click',() => stepSize(-1));
  largerButton.addEventListener('click',() => stepSize(1));
  showSize(currentSize());
}
// ---- Quick links: More, in the top bar, opens a drawer with the footer's links and
// settings in three groups. The footer stays as it is, and the settings here are the footer's own controls at work (theme,
// language, text size), so the two never disagree. A modal <dialog>: focus stays inside while it's open, Esc or a tap
// outside closes it, and focus goes back to More. Built fresh each time it opens, so it shows the settings as they are.
const moreButton = document.querySelector('#more'), moreMenu = document.querySelector('#more-menu');
function quickLinks() {
  const item = (label, href) => block(el('li'),link(label,href));
  const group = (title, ...children) => block(el('section',null,'menugroup'),el('h3',title),...children);
  const theme = button(themeButton.textContent,() => {
    themeButton.click();
    theme.textContent = themeButton.textContent;
    theme.setAttribute('aria-label',themeButton.getAttribute('aria-label'));
  },'textbtn sm');
  theme.setAttribute('aria-label',themeButton.getAttribute('aria-label'));
  const sync = () => { for (const [mine,own] of [[smaller,smallerButton],[larger,largerButton]]) mine.setAttribute('aria-disabled',own.getAttribute('aria-disabled') || 'false'); };
  // Like the footer's: the visible A− or A+, then words only screen readers say, so the name includes what's seen.
  const size = (label, name, own) => {
    const b = button(label,() => { own.click(); sync(); },'textbtn sm');
    b.append(el('span',' ' + name,'visually-hidden'));
    return b;
  };
  const smaller = size('A−',t('Smaller text'),smallerButton), larger = size('A+',t('Larger text'),largerButton);
  sync();
  const sizes = block(el('span',null,'textsize'),smaller,larger);
  sizes.setAttribute('role','group');
  sizes.setAttribute('aria-label',t('Text size'));
  const close = button('×',() => moreMenu.close(),'textbtn');
  close.setAttribute('aria-label',t('Close menu'));
  const title = el('h2',t('Quick links'),'eyebrow');
  title.id = 'more-title';
  return block(el('div',null,'menubody'),block(el('div',null,'dialog-top'),title,close),
    group(t('Reading'),block(el('ul'),item(t('Today\'s brief'),'/brief'),item(t('Map'),'/map'),item(t('History'),'/history'),inHangar() && item(t('The Hangar'),'#hangar'),inFlight() && item(t('Flight Log'),'#log'),inCrew() && item(t('Flight Crew'),'#crew'),item(t('RSS feeds'),'#rss'),item(t('Connections'),'/connections')),
      block(el('div',null,'menusettings'),theme,languageCopy(),sizes)),
    group(t('About LarkPoint'),block(el('ul'),item(t('About'),'/about'),item(t('Corrections'),'/corrections'),
      item(t('Wanna support?'),'#support'),block(el('li'),outLink(t('Join our Discord'),'/discord')),item(t('Send feedback'),'#feedback'))),
    group(t('Legal'),block(el('ul'),item(t('Privacy & cookies'),'/privacy'),
      item(t('Do Not Sell or Share My Personal Information'),'/privacy'),item(t('Terms of use'),'/terms'))));
}
// The footer's language picker again, with the same choices: only when there's more than one (the footer hides it then).
function languageCopy() {
  const own = document.querySelector('#language');
  if (!own || document.querySelector('#language-pick')?.hidden) return null;
  const select = el('select');
  select.append(...[...own.options].map(o => Object.assign(el('option',o.textContent),{value:o.value,lang:o.lang,selected:o.selected})));
  select.onchange = () => { chooseLanguage(select.value); location.reload(); };
  return block(el('label',null,'langpick'),el('span',t('Language')),select);
}
if (moreButton && moreMenu) {
  moreButton.hidden = false;
  moreButton.addEventListener('click',() => {
    moreMenu.replaceChildren(quickLinks());
    moreMenu.showModal();
    moreButton.setAttribute('aria-expanded','true');
  });
  // A tap outside it (on the backdrop) or on any of its links closes it; Esc is the dialog's own.
  moreMenu.addEventListener('click',e => { if (e.target === moreMenu || e.target.closest('a')) moreMenu.close(); });
  moreMenu.addEventListener('close',() => { moreButton.setAttribute('aria-expanded','false'); moreButton.focus(); });
}
document.querySelector('.skip').addEventListener('click',event => {
  event.preventDefault();
  main.focus();
});
document.querySelector('#back-top').addEventListener('click',() => {
  window.scrollTo(0,0);
  document.querySelector('header .brand').focus({preventScroll:true});
});
// Re-check sign-in first: this tab may be stale after signing out elsewhere.
account.addEventListener('click',async () => {
  try { await refreshIdentity(); } catch { /* show what we have */ }
  showAccount();
});
dialog.addEventListener('close',() => { ++authVersion; });
document.querySelector('#close').addEventListener('click',() => dialog.close());
// ---- Moving between pages (see Addresses at the top). The back and forward buttons, and links to #something, show the
// page for the new address. Links to a page's real address (/story/123, /about, /tag/tech, the logo's /) open in the
// app without loading the page again.
async function showAddress() {
  stopListening();
  window.scrollTo(0,0);
  await render();
  main.focus({preventScroll:true});
}
// Both events can come for one step (a link to #something), so the page is only drawn once per address.
async function addressChanged() {
  tidyAddress();
  if (location.href !== shownAddress) await showAddress();
}
window.addEventListener('hashchange',addressChanged);
window.addEventListener('popstate',addressChanged);
document.addEventListener('click',async event => {
  const a = event.target.closest?.('a[href^="/"]');
  if (!a || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || a.target) return;
  const url = new URL(a.href);
  // The map keeps its view in the address (?at=...), and the timeline its place or moment.
  const keeps = /^\/(?:map|history)\/?$/.test(url.pathname);
  if (url.origin !== location.origin || (url.search && !keeps) || url.hash || (url.pathname !== '/' && !PAGE_ADDRESS.test(url.pathname))) return;
  event.preventDefault();
  // The home page (the logo) is the news desk on every tag.
  if (url.pathname === '/') category = 'All';
  const to = url.pathname.replace(/(.)\/$/,'$1');
  const address = to + (keeps ? url.search : '');
  if (location.pathname + location.search + location.hash !== address) history.pushState(null,'',address);
  await showAddress();
});
// An older link (/#story/123) shows the page's real address from the start.
tidyAddress();
let identityFailed = false;
try { await refreshIdentity(); } catch { identityFailed = navigator.onLine; }
// The interface language this browser picked (i18n.js): reviewed ones for everyone, drafts only for an unlocked admin.
await startLanguage({admin:identity.admin});
translateShell();
// Told after the language is ready, so it's in the reader's language.
if (identityFailed) notify(t('Account status unavailable. You can still browse the news.'));
await render();
setupLanguagePicker().catch(() => { /* English only */ });
// Offline reading starts once the first page is on screen.
if ('requestIdleCallback' in window) requestIdleCallback(startOffline,{timeout:5000}); else setTimeout(startOffline,3000);
