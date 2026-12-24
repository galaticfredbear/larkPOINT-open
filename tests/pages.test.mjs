import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PRIVACY_DECK, PRIVACY_SECTIONS, ABOUT_DECK, ABOUT_SECTIONS, CORRECTIONS_DECK, CORRECTIONS_NOTE, correctionsPolicy, TEAM_TITLE, TEAM_LINE, TEAM_IMAGE, ABOUT_TEAM, TEAM_AFTER, TERMS_SECTIONS} from '../public/pages.js';

// The only other websites the shared page text links to (YouTube's rules for sites that play its videos ask for them).
const OUTSIDE = ['https://www.youtube.com/t/terms', 'https://www.google.com/policies/privacy', 'https://security.google.com/settings/security/permissions',
  'https://more.ko-fi.com/privacy', 'https://discord.com/privacy', 'https://adssettings.google.com', 'https://www.aboutads.info', 'https://policies.google.com/technologies/partner-sites'];

test('pages: shared page text is plain sentences in titled sections', () => {
  for (const deck of [PRIVACY_DECK, ABOUT_DECK]) assert.ok(typeof deck === 'string' && deck.length > 40);
  for (const section of [...PRIVACY_SECTIONS, ...ABOUT_SECTIONS]) {
    assert.ok(typeof section.title === 'string' && section.title.length > 0);
    assert.ok(Array.isArray(section.items) && section.items.length > 0, section.title);
    for (const item of section.items) {
      if (typeof item === 'string') assert.doesNotMatch(item, /<|>/, 'plain text only');
      else if (item.parts) {
        // A sentence with links to other websites: plain text, and links to a few known https addresses.
        assert.deepEqual(Object.keys(item), ['parts']);
        assert.ok(item.parts.some(part => typeof part === 'object'));
        for (const part of item.parts) {
          if (typeof part === 'string') { assert.doesNotMatch(part, /<|>/); continue; }
          assert.deepEqual(Object.keys(part).sort(), ['href', 'label']);
          assert.doesNotMatch(part.label, /<|>/);
          assert.ok(OUTSIDE.includes(part.href), part.href);
        }
      } else {
        // A sentence that starts with a link to one of the site's own pages.
        assert.deepEqual(Object.keys(item).sort(), ['label', 'link', 'text']);
        assert.match(item.link, /^\/[a-z]+$/);
        for (const part of [item.label, item.text]) assert.doesNotMatch(part, /<|>/);
      }
    }
  }
});

test('pages: the privacy page keeps its notification limit, its Ko-fi section and last section', () => {
  const items = PRIVACY_SECTIONS.flatMap(s => s.items);
  assert.equal(items.filter(i => i.slot).length, 0, 'every visitor sees the same sections');
  assert.equal(items.filter(i => typeof i === 'string' && i.includes('{dailyLimit}')).length, 1);
  // Ko-fi (the Wanna support? page's button) just before the last section.
  assert.equal(PRIVACY_SECTIONS.at(-2).title, 'Support LarkPoint (Ko-fi)');
  assert.equal(PRIVACY_SECTIONS.at(-1).title, 'Security and technical data');
});

test('pages: About names AI tools without naming a model', () => {
  const text = JSON.stringify(ABOUT_SECTIONS);
  assert.match(text, /AI tools/);
  assert.doesNotMatch(text, /claude|gpt|gemini|grok|llama|opus|sonnet|haiku/i);
});

test('pages: the corrections page shares the corrections policy on About', () => {
  assert.ok(CORRECTIONS_DECK.length > 40 && CORRECTIONS_NOTE.length > 20);
  const policy = correctionsPolicy();
  assert.ok(policy.length >= 2 && policy.every(i => typeof i === 'string'));
  assert.match(policy.join(' '), /Report a problem/);
  // About links to the corrections page.
  const links = ABOUT_SECTIONS.flatMap(s => s.items).filter(i => typeof i === 'object' && i.link);
  assert.deepEqual(links.map(i => i.link), ['/corrections']);
});

test('pages: the 404 page has share-tag defaults, stays out of search and links to the latest stories', () => {
  const html = readFileSync(new URL('../public/404.html', import.meta.url), 'utf8');
  const meta = key => html.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`))?.[1];
  for (const key of ['og:title', 'og:description', 'og:site_name', 'description']) assert.ok(meta(key)?.length > 5, key);
  assert.match(meta('og:image'), /^https:\/\/larkpointnews\.com\/og-card\.jpg$/);
  assert.equal(meta('twitter:card'), 'summary_large_image');
  assert.equal(meta('robots'), 'noindex');
  assert.equal(meta('og:url'), undefined, 'a missing page has no address of its own to share');
  assert.match(html, /<ul class="ssr-list" id="latest"><li><a href="\/">/, 'works without JavaScript too');
  assert.match(html, /<script src="\/notfound\.js" defer><\/script>/);
  // The page's script fills the list with plain DOM calls: the site's security policy blocks HTML strings.
  const script = readFileSync(new URL('../public/notfound.js', import.meta.url), 'utf8');
  assert.doesNotMatch(script, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  assert.match(script, /fetch\('\/api\/feed\?sort=newest'/);
});

// The team list names two AI helpers, Grok and Claude, because the owner asked for them by name. About's other text
// keeps naming no model (the test above).
test('pages: About\'s "Meet the team" has the given list, the line and a described picture', () => {
  assert.equal(TEAM_TITLE, 'Meet the team');
  assert.equal(TEAM_LINE, 'AI helpers suggest. A human reviews and publishes.');
  assert.deepEqual(ABOUT_TEAM.map(m => `${m.name}: ${m.job}`), [
    'Scout: Finds news leads worth covering', 'Quill: Writes plain-language story drafts', 'Verify: Fact-checks every claim against 2+ sources',
    'Balance: Flags loaded words and one-sided framing', 'Echo: Drafts the X posts for each story', 'Digest: Builds the newsletter',
    'Sentinel: Watches site health and uptime', 'Warden: Moderates reader comments', 'Tinker: Plans new site features',
    'Herald: Suggests ways to reach more readers', 'Grok: Team lead, checks every new post', 'Claude: Writes and maintains the site\'s code',
    'Galactic: Reviews and approves everything before it goes live']);
  assert.deepEqual(ABOUT_TEAM.filter(m => m.human).map(m => m.name), ['Galactic']);
  assert.ok(ABOUT_SECTIONS.some(s => s.title === TEAM_AFTER), 'the section it follows exists');
  assert.ok(TEAM_IMAGE.alt.length > 60 && /written out below/.test(TEAM_IMAGE.alt), 'alt text says what the picture shows');
  assert.equal(TEAM_IMAGE.width / TEAM_IMAGE.height, 16 / 9);
  for (const file of [TEAM_IMAGE.src, TEAM_IMAGE.small]) {
    const bytes = readFileSync(new URL('../public' + file, import.meta.url));
    assert.equal(bytes.subarray(0, 4).toString() + bytes.subarray(8, 12).toString(), 'RIFFWEBP', file);
    assert.ok(bytes.length < 100_000, `${file} stays light`);
  }
});

// YouTube's rules for websites that play its videos (developers.google.com/youtube/terms/developer-policies): the privacy
// page says the site uses YouTube API Services and links to Google's Privacy Policy, and users are told that playing a
// video means agreeing to YouTube's Terms of Service.
test('pages: Videos in Flybys gives what YouTube asks of sites that play its videos', () => {
  const privacy = PRIVACY_SECTIONS.find(s => s.title === 'Videos in Flybys');
  const text = items => items.map(i => typeof i === 'string' ? i : i.parts.map(p => typeof p === 'string' ? p : `[${p.label}](${p.href})`).join('')).join(' ');
  const p = text(privacy.items);
  assert.match(p, /uses YouTube API Services/);
  assert.match(p, /\[Google's Privacy Policy\]\(https:\/\/www\.google\.com\/policies\/privacy\)/);
  assert.match(p, /By playing a video, you agree to \[YouTube's Terms of Service\]\(https:\/\/www\.youtube\.com\/t\/terms\)/);
  assert.match(p, /Nothing loads from YouTube until you tap Play/);
  assert.match(p, /\[Google's security settings\]\(https:\/\/security\.google\.com\/settings\/security\/permissions\)/);
  assert.match(p, /Your video\?/);
  const about = text(ABOUT_SECTIONS.find(s => s.title === 'Videos in Flybys').items);
  assert.match(about, /By playing one, you agree to \[YouTube's Terms of Service\]\(https:\/\/www\.youtube\.com\/t\/terms\)/);
  assert.match(about, /Your video\?/);
});

// The same terms as the owner's Ko-fi page (Dec 22, 2026): no refunds except where the law requires, cancel any time,
// perks need a linked account, coming-soon perks can change.
test('terms: supporter memberships, matching the terms on Ko-fi', () => {
  const section = TERMS_SECTIONS.find(s => s.title === 'Supporter memberships');
  assert.ok(section, 'a section of its own');
  const text = section.items.join(' ');
  assert.match(text, /18 or older/);
  assert.match(text, /every month until you cancel/);
  assert.match(text, /You can cancel any time on Ko-fi/);
  assert.match(text, /Deleting your LarkPoint account doesn't cancel/);
  assert.match(text, /aren't refunded, except where the law requires it/);
  assert.match(text, /linked to the email you used on Ko-fi/);
  assert.match(text, /"Coming soon" aren't built yet, and they can change/);
  assert.match(text, /Every story stays free for everyone, and giving never changes what a story says/);
  assert.equal(TERMS_SECTIONS.at(-1).title, 'Changes', 'the last section keeps the date');
});
