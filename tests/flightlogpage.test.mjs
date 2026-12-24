// The Flight Log in the browser (public/flightlog.js, loaded on demand): the page everyone can open, the question box,
// and the editor's writing desk in Review → Supporters.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {logText, logPage, logPanels} from '../public/flightlog.js';
import {LOG_KINDS, LOG_SIZES} from '../flightlog.js';
import {PRIVACY_SECTIONS, TERMS_SECTIONS} from '../public/pages.js';
import {MEMBER_POSTS} from '../memberposts.js';
import {tools, press, has} from './helpers/page.mjs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const AT = 1798000000, entry = (over = {}) => ({id: 7, kind: 'note', title: 'December in the hangar', at: AT, text: 'We rebuilt the engine room.\n\nNothing fell off.', ...over});
const locked = ({id, kind, title, at}) => ({id, kind, title, at}), you = (over = {}) => ({captain: false, question: null, ...over});
const day = s => `day ${Math.floor(s / 86400)}`;
const draw = (data, over = {}) => { const use = tools({day, storyLang: n => Object.assign(n, {lang: 'en'}), when: s => `at ${s}`, seen: id => use.calls.push(['seen', id]), ...over}); return [logPage({open: true, entries: [], you: you(), ...data}, use), use]; };
const tag = (page, name) => page.find(n => n.tag === name), field = (page, name) => page.find(n => ['input', 'select', 'textarea'].includes(n.tag) && n.attrs['data-field'] === name)[0];

test('flight log text: paragraphs, headings, lists, questions with answers and links; anything else stays plain text', () => {
  const nodes = logText('One line.\nThe next line.\n\nA new paragraph with https://www.example.com/a/b?c=1, and <b>no</b> tags.\n## Small heading\n- first\n- second https://larkpoint.example/x.\nQ: Is the raccoon real?\nA: As real as they come.\nAnd warm.', tools());
  assert.deepEqual(nodes.map(n => [n.tag, n.className, n.text]), [['p', '', 'One line. The next line.'], ['p', '', 'A new paragraph with  example.com/a/b?c=1 , and <b>no</b> tags.'], ['h3', '', 'Small heading'],
    ['ul', '', 'first second  larkpoint.example/x .'], ['h3', 'logq', 'Is the raccoon real?'], ['p', '', 'As real as they come. And warm.']]);
  assert.equal(nodes[0].kids.filter(k => k.tag === 'br').length, 1);
  assert.deepEqual(nodes.flatMap(n => n.find(k => k.tag === 'a')).map(a => [a.href, a.target]), [['https://www.example.com/a/b?c=1', '_blank'], ['https://larkpoint.example/x', '_blank']]);
  for (const odd of ['javascript:alert(1)', 'http://plain.example', '[x](https://x)']) assert.ok(logText(odd, tools()).every(n => n.find(k => k.tag === 'a').every(a => a.href.startsWith('https://'))), odd);
  assert.match(logText('https://example.com/' + 'x'.repeat(200), tools())[0].text, /…$/, 'a long address is shortened, not the link');
});

test('flight log page: without the tier, what the entries are called and where to get them, and nothing to fill in', () => {
  const [page] = draw({open: false, entries: [entry({kind: 'opinion', title: 'Why I like slow news'}), entry({id: 3})].map(locked), you: null});
  for (const words of ['Flight Log', 'Opinion', 'Why I like slow news', 'Behind the scenes', 'December in the hangar', day(AT)]) assert.ok(page.text.includes(words), words);
  assert.equal(page.find(n => ['textarea', 'button', 'details'].includes(n.tag)).length, 0);
  assert.equal(page.find(n => n.tag === 'a' && n.href === '#support').length, 1);
  assert.match(draw({open: false, entries: [], you: null})[0].text, /The first entry is on the runway/);
});

test('flight log page: a supporter reads each entry; the newest is open; an opinion says it is one; a change shows its day', () => {
  const [page, use] = draw({entries: [entry({kind: 'opinion', title: 'Why I like slow news', text: 'It is kinder.', changed: AT + 9 * 86400}), entry({id: 3, changed: AT + 60})]}), entries = tag(page, 'details');
  assert.deepEqual(entries.map(d => Boolean(d.open)), [true, false]);
  assert.deepEqual(entries.map(d => tag(d, 'summary')[0].find(n => n.tag === 'h2')[0].textContent), ['Why I like slow news', 'December in the hangar']);
  assert.match(entries[0].text, /The editor's own view\. It isn't LarkPoint's reporting\./);
  assert.match(entries[0].text, new RegExp(`Changed ${day(AT + 9 * 86400)}`));
  assert.doesNotMatch(entries[1].text, /own view|Changed/, 'not an opinion, and changed the same day');
  assert.deepEqual(entries[0].find(n => n.lang === 'en').map(n => n.tag), ['h2', 'div'], 'the title and the text are marked English for a page in another language');
  assert.deepEqual(use.calls, [['seen', 7]], 'the line on the news desk is done with');
  const [one] = draw({entries: [entry(), entry({id: 3})]}, {entry: 3});
  assert.deepEqual(tag(one, 'details').map(d => Boolean(d.open)), [false, true], 'a link to one entry opens that one');
});

test('flight log page: a Black Box shows the story\'s record, with a link while the story is on the site', () => {
  const story = {id: 41, title: 'Dam gate fails', tag: 'Weather & Disasters', drafted: AT - 900, approved: AT - 300, corrected: AT + 5, sources: [{name: 'KQED', url: 'https://kqed.example/dam'}], live: true};
  const [page] = draw({entries: [entry({kind: 'blackbox', story})]});
  for (const words of ['Black Box', 'Dam gate fails', `at ${AT - 900}`, `at ${AT - 300}`, `at ${AT + 5}`, 'KQED']) assert.ok(page.text.includes(words), words);
  assert.deepEqual(page.find(n => n.tag === 'a' && /kqed|story/.test(n.href)).map(a => a.href), ['/story/41', 'https://kqed.example/dam']);
  const [gone] = draw({entries: [entry({kind: 'blackbox', story: {...story, live: false, corrected: undefined}})]});
  assert.equal(gone.find(n => n.tag === 'a' && n.href === '/story/41').length, 0);
  assert.match(gone.text, /Dam gate fails.*This story has left the site/);
  assert.doesNotMatch(gone.text, /Corrected/);
});

test('flight log page: chips show one kind at a time, once there are two', () => {
  const [page] = draw({entries: [entry({id: 9, kind: 'captain', title: 'You asked'}), entry(), entry({id: 5, kind: 'opinion', title: 'Slow news'})]});
  const chips = () => page.find(n => n.tag === 'button' && /\bchip\b/.test(n.className));
  assert.deepEqual(chips().map(c => [c.textContent, c.attrs['aria-pressed']]), [['All', 'true'], ['Behind the scenes', 'false'], ['Opinion', 'false'], ['Ask the Captain', 'false']]);
  press(page, 'Opinion');
  assert.deepEqual(tag(page, 'details').map(d => d.attrs.id), ['log-5']);
  assert.deepEqual(chips().map(c => c.attrs['aria-pressed']), ['false', 'false', 'true', 'false']);
  press(page, 'All');
  assert.equal(tag(page, 'details').length, 3);
  const [single] = draw({entries: [entry(), entry({id: 3})]});
  assert.equal(single.find(n => /\bchip\b/.test(n.className)).length, 0);
});

test('ask the captain: a question is sent, shown while it waits, changed, and taken back', async () => {
  const answer = {open: true, entries: [entry()], you: you({question: {text: 'Who picks the bird names?', at: AT}})}, [page, use] = draw({entries: [entry()]}, {answer});
  assert.match(page.text, /One question at a time.*without your name/);
  assert.equal(has(page, 'Take it back'), 0);
  field(page, 'question').value = 'Who picks the bird names?';
  await press(page, 'Send my question');
  assert.deepEqual(use.calls.at(-1), ['flight-log', {action: 'ask', question: 'Who picks the bird names?'}]);
  assert.match(use.said[0], /Sent/);
  assert.equal(field(page, 'question').value, 'Who picks the bird names?');
  assert.match(page.text, /Your question is waiting for the captain/);
  await press(page, 'Change my question');
  assert.equal(use.calls.at(-1)[1].action, 'ask');
  await press(page, 'Take it back');
  assert.deepEqual(use.calls.at(-1), ['flight-log', {action: 'unask'}]);
  const [no, says] = draw({}, {api: async () => { throw new Error('Plain words only, please: no links.'); }});
  await press(no, 'Send my question');
  assert.deepEqual(says.said, ['Plain words only, please: no links.']);
});

test('ask the captain: the captain gets a link to the questions, a preview sends nothing, and a lapsed member can still take theirs back', () => {
  const [captain] = draw({you: you({captain: true})});
  assert.equal(field(captain, 'question'), undefined);
  assert.equal(captain.find(n => n.tag === 'a' && n.href === '#review/supporters').length, 1);
  const [preview] = draw({entries: [entry()]}, {preview: true});
  assert.ok(preview.find(n => n.tag === 'button' && /question/.test(n.textContent)).every(b => b.disabled));
  const [lapsed] = draw({open: false, entries: [locked(entry())], you: you({question: {text: 'Still here?', at: AT}})});
  assert.equal(field(lapsed, 'question'), undefined);
  assert.equal(has(lapsed, 'Take it back'), 1);
});

// ---- Review → Supporters: the writing desk.
const QUESTIONS = [{id: 11, username: 'falcon', text: 'Who picks the bird names?', asked: AT}, {id: 12, username: 'macaw', text: 'Which story was hardest?', asked: AT + 9}];
const kept = () => { const store = new Map(); return {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), store}; };
function desk(log = {}, over = {}) {
  const use = tools({when: s => `at ${s}`, storage: kept(), month: 'December 2026', answer: {ok: true, id: 7}, ...over}), panels = logPanels({entries: [], questions: [], ...log}, use), root = tools().block(tools().el('div'), ...panels);
  return [root, use];
}
test('flight log review: an entry is written, kept in the browser until it\'s saved, then published or kept as a draft', async () => {
  const [root, use] = desk();
  field(root, 'title').value = 'December in the hangar'; field(root, 'text').value = 'We rebuilt the engine room, and it holds.';
  field(root, 'text').on.input[0]();
  assert.match(use.storage.getItem('lark-log-desk'), /engine room/);
  const [again] = desk({}, {storage: use.storage});
  assert.equal(field(again, 'text').value, 'We rebuilt the engine room, and it holds.', 'after a reload');
  assert.match(again.text, /isn't saved yet/);
  await press(root, 'Publish');
  assert.deepEqual(use.calls, [['review', {action: 'logsave', id: null, kind: 'note', title: 'December in the hangar', text: 'We rebuilt the engine room, and it holds.', story: null, questions: [], publish: true}], ['render']]);
  assert.equal(use.storage.getItem('lark-log-desk'), null);
  assert.match(use.said[0], /up/);
  const [draft, second] = desk();
  field(draft, 'title').value = 'Half a thought';
  await press(draft, 'Save as a draft');
  assert.equal(second.calls[0][1].publish, false);
  const [no, says] = desk({}, {confirm: () => false});
  field(no, 'title').value = 'T'; await press(no, 'Publish');
  assert.deepEqual(says.calls, [], 'publishing asks first');
});

test('flight log review: a refused save keeps what was typed', async () => {
  const [root, use] = desk({}, {api: async () => { throw new Error('It needs a title of up to 100 characters.'); }});
  field(root, 'text').value = 'Words I would hate to lose.'; field(root, 'text').on.input[0]();
  await assert.rejects(press(root, 'Save as a draft'));
  assert.equal(field(root, 'text').value, 'Words I would hate to lose.');
  assert.match(use.storage.getItem('lark-log-desk'), /hate to lose/);
});

test('flight log review: a Black Box asks for its story, by number or address, and starts with two headings', async () => {
  const [root, use] = desk(), kind = field(root, 'kind'), story = () => field(root, 'story');
  assert.equal(story().parent?.hidden ?? root.find(n => n.kids.includes(story()))[0].hidden, true, 'only for a Black Box');
  kind.value = 'blackbox'; kind.on.change[0]();
  assert.equal(root.find(n => n.kids.includes(story()))[0].hidden, false);
  assert.match(field(root, 'text').value, /## How it was checked[\s\S]*## What was left out/);
  field(root, 'title').value = 'The dam'; 
  for (const [typed, sent] of [['41', 41], ['https://larkpointnews.com/story/1234?x=1', 1234], ['', null]]) {
    story().value = typed; await press(root, 'Save as a draft');
    assert.equal(use.calls.filter(c => c[0] === 'review').at(-1)[1].story, sent, typed);
  }
  story().value = 'the dam one'; const n = use.calls.length;
  await press(root, 'Save as a draft');
  assert.equal(use.calls.length, n);
  assert.match(use.said.at(-1), /story's number/);
});

test('flight log review: questions go into the answers one by one, or are set aside', async () => {
  const [root, use] = desk({questions: QUESTIONS});
  assert.match(root.text, /Ask the Captain \(2 questions\).*Who picks the bird names\?.*falcon/);
  await press(root, 'Put it in the answers', 1); await press(root, 'Put it in the answers', 0);
  assert.equal(field(root, 'kind').value, 'captain');
  assert.equal(field(root, 'title').value, 'Ask the Captain, December 2026');
  assert.equal(field(root, 'text').value, 'Q: Which story was hardest?\nA: \n\nQ: Who picks the bird names?\nA: ');
  assert.equal(has(root, 'Put it in the answers'), 0);
  assert.equal(root.find(n => n.tag === 'button' && n.textContent === 'In the answers' && n.disabled).length, 2);
  await press(root, 'Publish');
  assert.deepEqual(use.calls[0][1].questions, [12, 11]);
  const [aside, calls] = desk({questions: QUESTIONS});
  await press(aside, 'Set aside');
  assert.deepEqual(calls.calls, [['review', {action: 'logskip', question: 11}], ['render']]);
});

test('flight log review: drafts and published entries can be changed, taken down and deleted, each after asking', async () => {
  const entries = [{...entry({id: 8, title: 'Half a thought', text: 'Hm.'}), changed: AT, published: null, story: null}, {...entry({kind: 'blackbox'}), changed: AT, published: AT, story: {id: 41, title: 'Dam gate fails'}}];
  const [root, use] = desk({entries});
  assert.match(root.text, /Drafts and entries.*Half a thought.*Draft.*December in the hangar.*Published/);
  assert.deepEqual([has(root, 'Change'), has(root, 'Take down'), has(root, 'Delete')], [2, 1, 1]);
  await press(root, 'Change', 1);
  assert.deepEqual([field(root, 'kind').value, field(root, 'title').value, field(root, 'story').value], ['blackbox', 'December in the hangar', '41']);
  assert.deepEqual([has(root, 'Publish the changes'), has(root, 'Save as a draft')], [1, 0], 'a published entry has no hidden draft');
  await press(root, 'Publish the changes');
  assert.deepEqual([use.calls[0][1].id, use.calls[0][1].publish, use.calls[0][1].story], [7, true, 41]);
  await press(root, 'Take down'); await press(root, 'Delete');
  assert.deepEqual(use.calls.filter(c => /^log(down|delete)/.test(c[1]?.action)).map(c => c[1]), [{action: 'logdown', id: 7}, {action: 'logdelete', id: 8}]);
  const [no, asked] = desk({entries}, {confirm: () => false});
  await press(no, 'Take down'); await press(no, 'Delete');
  assert.deepEqual(asked.calls, []);
});

test('flight log review: a preview draws the text as readers get it, and starting over asks before it empties the desk', async () => {
  const [root, use] = desk();
  field(root, 'text').value = '## Fixed\n- the door';
  press(root, 'Preview');
  assert.deepEqual(root.find(n => n.className === 'logbody')[0].kids.map(n => n.tag), ['h3', 'ul']);
  await press(root, 'Start over');
  assert.equal(field(root, 'text').value, '');
  assert.equal(use.storage.getItem('lark-log-desk'), null);
});

// ---- In the app.
test('flight log: the app loads it on demand, links it where it belongs, and nothing says "Coming soon" for the tiers any more', () => {
  assert.match(app, /route === 'log'\)[\s\S]{0,300}import\('\/flightlog\.js'\)/);
  assert.doesNotMatch(app, /^import [^\n]*flightlog/m);
  assert.match(app, /inFlight\(\) && item\(t\('Flight Log'\),'#log'\)/);
  assert.doesNotMatch(app, /TIER_SOON|tiersoon/);
  assert.match(/falcon15:'([^\n]*)',\n/.exec(app)[1], /Flight Log.*Opinion.*Black Box.*Ask the Captain/);
  assert.ok(MEMBER_POSTS.every(p => !/coming soon/i.test(p)));
  const code = readFileSync(new URL('../public/flightlog.js', import.meta.url), 'utf8');
  assert.match(code, new RegExp(`LIMITS = \\{title: ${LOG_SIZES.title}, text: ${LOG_SIZES.text}, question: ${LOG_SIZES.question}\\}`), 'the same limits as the server\'s');
  for (const kind of LOG_KINDS) assert.match(code, new RegExp(`\\b${kind}: t\\('`), kind);
  assert.doesNotMatch(code, /innerHTML|insertAdjacentHTML|document\.write/);
});

test('flight log line: on a supporter\'s news desk for a new entry, until it\'s opened or put away', () => {
  const source = /const LOG_SEEN_KEY[\s\S]*?\nfunction logStrip\(\) \{[\s\S]*?\n\}\n/.exec(app)[0], storage = kept(), use = tools();
  const strip = (log, tier = 'falcon15') => new Function('support', 'localStorage', 'el', 'block', 'link', 'button', 't', 'tf', source + 'return logStrip();')({tier, log}, storage, use.el, (p, ...k) => { p.remove = () => { p.gone = true; }; return use.block(p, ...k); }, use.link, use.button, use.t, use.tf);
  const line = strip({id: 7, kind: 'opinion', title: 'Slow news'});
  assert.match(line.text, /New in the Flight Log: Slow news.*Opinion|Opinion.*New in the Flight Log: Slow news/);
  assert.equal(line.find(n => n.tag === 'a')[0].href, '#log/7');
  press(line, 'Not now');
  assert.ok(line.gone);
  assert.equal(strip({id: 7, kind: 'opinion', title: 'Slow news'}), null);
  assert.ok(strip({id: 8, kind: 'note', title: 'The next one'}), 'the next one shows again');
  assert.equal(strip(null), null);
  assert.equal(strip(undefined), null);
});

test('flight log: the privacy page and the terms say what a question and a suggested topic keep', () => {
  const privacy = JSON.stringify(PRIVACY_SECTIONS), terms = JSON.stringify(TERMS_SECTIONS);
  assert.match(privacy, /Ask the Captain[^"]*question[^"]*90 days[^"]*without your name/);
  assert.match(privacy, /topic you suggest[^"]*only the editor/i);
  assert.match(terms, /Flight Log[^"]*opinion/i);
  assert.match(terms, /question[^"]*shortened/i);
});
