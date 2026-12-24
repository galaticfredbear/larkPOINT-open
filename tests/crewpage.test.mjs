// The Flight Crew in the browser (public/crew.js, loaded on demand): the page everyone can open, and the editor's part
// of Review → Supporters, drawn on a small stand-in for the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {crewPage, crewPanels, crewSky} from '../public/crew.js';
import {POLL_CHOICES, POLL_DAYS, STAR_SIZES} from '../crew.js';
import {PRIVACY_SECTIONS, TERMS_SECTIONS} from '../public/pages.js';
import {tools as standIns, press, el, block} from './helpers/page.mjs';

const tools = over => standIns({answer: data(), ...over});
const CHOICES = ['Who owns the water', 'Where the chip money goes', 'Empty offices'], STAR = {name: 'Robin', star: 'Peep', line: 'Hi from the nest'};
const data = (over = {}) => ({stars: [], poll: null, past: [], you: null, ...over});
const crew = (over = {}) => ({crew: true, owner: false, star: null, ...over}), poll = (over = {}) => ({id: 3, kind: 'topic', choices: CHOICES, closes: 1799000000, ...over});
const inputs = (page, type) => page.find(n => n.tag === 'input' && n.type === type);

test('crew page: a reader sees the choices, the wall and who votes, with nothing to fill in', () => {
  for (const you of [null, {crew: false, owner: false, star: null}]) {
    const page = crewPage(data({poll: poll(), stars: [{...STAR, bird: 'eagle', feathers: 2}], you}), tools());
    for (const words of ['What should LarkPoint dig into next?', ...CHOICES, 'The crew is voting until day 1799000000', 'Peep', 'Robin', 'Hi from the nest']) assert.ok(page.text.includes(words), words);
    assert.equal(page.find(n => ['input', 'button', 'textarea', 'select'].includes(n.tag)).length, 0);
    assert.equal(page.find(n => n.tag === 'a' && n.href === '#support').length, 1);
    assert.equal(page.find(n => /bird-eagle feathers-2/.test(n.className)).length, 1);
  }
  assert.doesNotMatch(crewPage(data({poll: poll({kind: 'tool'})}), tools()).text, /independent sources/, 'only for a topic');
  const quiet = crewPage(data(), tools());
  assert.match(quiet.text, /No vote is open right now/);
  assert.match(quiet.text, /No stars yet\. The first one gets the whole sky/);
});

test('crew page: a crew member votes, hears that the count is sealed, and can change it', async () => {
  const use = tools({answer: data({poll: poll({mine: 1}), you: crew()})}), page = crewPage(data({poll: poll(), you: crew()}), use);
  const radios = inputs(page, 'radio');
  assert.deepEqual([radios.length, radios.filter(r => r.checked).length, new Set(radios.map(r => r.name)).size], [3, 0, 1]);
  assert.equal(page.find(n => n.tag === 'fieldset')[0].kids[0].tag, 'legend');
  await press(page, 'Cast my vote');
  assert.deepEqual([use.calls, use.said], [[], ['Pick one first.']]);
  radios[1].checked = true;
  await press(page, 'Cast my vote');
  assert.deepEqual(use.calls, [['crew', {action: 'vote', poll: 3, choice: 1}]]);
  assert.match(page.text, /Your vote is in\. You can change it until day 1799000000\. The count stays sealed until then\./);
  assert.match(page.text, /Whatever wins still needs two independent sources, like any story\./);
  assert.deepEqual(inputs(page, 'radio').map(r => r.checked), [false, true, false], 'drawn again from the answer');
  assert.ok(page.find(n => n.tag === 'button' && n.textContent === 'Change my vote').length === 1);
});

test('crew page: a refused vote says why and keeps the choice', async () => {
  const use = tools({api: async () => { throw new Error('That vote has closed.'); }}), page = crewPage(data({poll: poll(), you: crew()}), use);
  inputs(page, 'radio')[2].checked = true;
  await press(page, 'Cast my vote');
  assert.deepEqual([use.said, inputs(page, 'radio')[2].checked], [['That vote has closed.'], true]);
});

test('crew page: results show the counts and what won; a tie and an empty vote say who picks; the story is linked', () => {
  const past = [{id: 4, kind: 'tool', choices: ['A dark mode for owls', 'Louder ducks'], closed: 5, totals: [1, 3], pick: 1, tied: [], story: null},
    {id: 3, kind: 'topic', choices: CHOICES, closed: 4, totals: [2, 0, 2], pick: null, tied: [0, 2], story: null},
    {id: 2, kind: 'topic', choices: CHOICES, closed: 3, totals: [0, 0, 0], pick: null, tied: [0, 1, 2], story: null},
    {id: 1, kind: 'topic', choices: CHOICES, closed: 2, totals: [1, 1, 0], pick: 0, tied: [], story: {id: 88, title: 'Who owns the river'}}];
  const page = crewPage(data({past}), tools()), results = page.find(n => /\bcrewresult\b/.test(n.className));
  assert.equal(results.length, 4);
  assert.match(results[0].text, /What should LarkPoint build next\?.*A dark mode for owls\s+1 vote\s.*Louder ducks\s+3 votes\s+The crew's pick/);
  assert.match(results[1].text, /It's a tie, so the captain picks\./);
  assert.match(results[2].text, /Nobody voted, so the captain picks\./);
  assert.match(results[3].text, /The captain's pick/, 'a tie the editor settled');
  assert.deepEqual(results[3].find(n => n.tag === 'a').map(a => [a.textContent, a.href]), [['Who owns the river', '/story/88']]);
  const wide = results[0].find(n => n.attrs.class === 'crewbar').map(b => Number(b.attrs.width));
  assert.ok(wide[1] === 100 && wide[0] > 30 && wide[0] < 35, 'the bars follow the counts');
});

test('crew page: a member hangs a star, sees it wait, and can take it down', async () => {
  const waiting = data({you: crew({star: {shown: null, waiting: STAR, declined: false}})}), use = tools({answer: waiting}), page = crewPage(data({you: crew()}), use), boxes = () => inputs(page, 'text').filter(b => b.attrs['data-field'] !== 'topic');
  assert.deepEqual(boxes().map(b => [b.value, b.maxLength]), [['robin_the_very_l', STAR_SIZES.name], ['', STAR_SIZES.star], ['', STAR_SIZES.line]]);
  [boxes()[0].value, boxes()[1].value, boxes()[2].value] = Object.values(STAR);
  assert.match(page.text, /Everyone can see it once it's up/);
  await press(page, 'Hang my star');
  assert.deepEqual(use.calls, [['crew', {action: 'star', ...STAR}]]);
  assert.match(page.text, /Your star is waiting for a quick look by the editor/);
  assert.deepEqual(boxes().map(b => b.value), Object.values(STAR));
  let asked = 0;
  const down = tools({confirm: () => { asked++; return asked > 1; }}), up = crewPage(data({stars: [{...STAR, mine: true}], you: crew({star: {shown: STAR, waiting: null, declined: false}})}), down);
  assert.ok(up.find(n => n.textContent === 'You').length === 1);
  await press(up, 'Take my star down');
  assert.deepEqual(down.calls, []);
  await press(up, 'Take my star down');
  assert.deepEqual(down.calls, [['crew', {action: 'unstar'}]]);
});

test('crew page: the ballot seat takes one topic for a later vote, shows it while it waits, and lets go of it', async () => {
  const topic = page => page.find(n => n.tag === 'input' && n.attrs['data-field'] === 'topic')[0];
  const use = tools({answer: data({you: crew({idea: 'Who fixes the potholes'})})}), page = crewPage(data({you: crew()}), use);
  assert.match(page.text, /Suggest a topic.*The editor can put it in a later vote/);
  topic(page).value = 'Who fixes the potholes';
  await press(page, 'Send my topic');
  assert.deepEqual(use.calls, [['crew', {action: 'idea', topic: 'Who fixes the potholes'}]]);
  assert.equal(topic(page).value, 'Who fixes the potholes');
  assert.match(page.text, /Your topic is with the editor/);
  await press(page, 'Change my topic'); await press(page, 'Take it back');
  assert.deepEqual(use.calls.map(c => c[1].action), ['idea', 'idea', 'unidea']);
  for (const you of [null, crew({crew: false}), crew({owner: true})]) assert.equal(topic(crewPage(data({you}), tools())), undefined, 'not for a reader, nor for the captain');
  const left = crewPage(data({you: crew({crew: false, idea: 'Who fixes the potholes'})}), tools());
  assert.ok(left.find(n => n.textContent === 'Take it back').length, 'after the membership ends, too');
});

test('crew review: the crew\'s topics fill the vote\'s choices with a tap, or are set aside', async () => {
  const ideas = [{id: 4, username: 'mac', topic: 'Why eggs cost more'}, {id: 5, username: 'robin', topic: 'Who fixes the potholes'}];
  const root = over => { const use = tools({answer: {ok: true}}), panels = crewPanels({poll: null, past: [], waiting: [], up: [], ideas, ...over}, use); return [block(el('div'), ...panels), use]; };
  const [page, use] = root(), choices = () => page.find(n => n.tag === 'input' && n.type === 'text').map(n => n.value);
  assert.match(page.text, /From the crew.*Why eggs cost more.*mac/);
  await press(page, 'Use it', 1); await press(page, 'Use it', 0); await press(page, 'Use it', 0);
  assert.deepEqual(choices().slice(0, 3), ['Who fixes the potholes', 'Why eggs cost more', ''], 'each into the next empty box, once');
  await press(page, 'Set aside');
  assert.deepEqual(use.calls[0], ['review', {action: 'crewidea', idea: 4}]);
  const [open] = root({poll: {id: 3, kind: 'topic', choices: CHOICES, closes: 1799000000, voted: 2}});
  assert.match(open.text, /Why eggs cost more/);
  assert.equal(open.find(n => n.textContent === 'Use it').length, 0, 'they wait for the next vote');
});

test('crew page: what the star box says while a change waits, after a no, and after the membership ends', () => {
  const words = star => crewPage(data({you: crew({star})}), tools()).text;
  assert.match(words({shown: STAR, waiting: {...STAR, star: 'Pip'}, declined: false}), /Your change is waiting for a quick look by the editor\. Until then the old star stays up\./);
  assert.match(words({shown: null, waiting: null, declined: true}), /The editor passed on that one\. Try other words\./);
  const lapsed = crewPage(data({you: {crew: false, owner: false, star: {shown: STAR, waiting: null, declined: false}}}), tools());
  assert.match(lapsed.text, /Your star is resting\. It comes back with your membership\./);
  assert.deepEqual([inputs(lapsed, 'text').length, lapsed.find(n => n.tag === 'button').map(b => b.textContent)], [0, ['Take my star down']]);
});

test('crew page: the editor sees the vote without a ballot, and the preview sends nothing', async () => {
  const mine = crewPage(data({poll: poll(), you: crew({owner: true})}), tools());
  assert.equal(inputs(mine, 'radio').length, 0);
  assert.match(mine.text, /You opened this one, captain/);
  assert.equal(inputs(mine, 'text').length, 3);
  const page = crewPage(data({poll: poll(), you: crew()}), tools({preview: true}));
  assert.ok(page.find(n => n.tag === 'button').every(b => b.disabled === true));
  assert.equal(page.find(n => n.tag === 'button').length, 3, 'the vote, a topic and the star');
});

test('crew page: people\'s own words are never translated, and may run right to left', () => {
  const page = crewPage(data({stars: [STAR]}), tools()), own = page.find(n => ['Peep', 'Robin', 'Hi from the nest'].includes(n.textContent) && n.tag !== 'text');
  assert.equal(own.length, 3);
  for (const n of own) assert.deepEqual([n.dir, n.translate], ['auto', false], n.textContent);
});

test('crew sky: one star each, joined in the order they came aboard, named while there\'s room; only a picture', () => {
  const many = n => Array.from({length: n}, (_, i) => ({name: `n${i}`, star: `Star ${i}`, line: '', ...(i === 1 ? {mine: true} : {})}));
  const few = crewSky(many(4), tools()), points = few.find(n => n.tag === 'polyline')[0].attrs.points.split(' ').map(p => p.split(',').map(Number));
  assert.deepEqual([few.attrs['aria-hidden'], few.find(n => /\bskystar\b/.test(n.attrs.class)).length, few.find(n => /\bmine\b/.test(n.attrs.class)).length, few.find(n => n.tag === 'text').map(n => n.textContent)], ['true', 4, 1, ['Star 0', 'Star 1', 'Star 2', 'Star 3']]);
  assert.ok(points.every(([x], i) => i === 0 || x > points[i - 1][0]), 'left to right, in order');
  const [, , w, h] = few.attrs.viewBox.split(' ').map(Number);
  for (const n of [1, 4, 25, 200]) for (const width of [360, 1100]) {
    const sky = crewSky(many(n), tools({width})), [, , W, H] = sky.attrs.viewBox.split(' ').map(Number), at = sky.find(x => /\bskystar\b/.test(x.attrs.class)).map(x => /translate\(([\d.]+) ([\d.]+)\)/.exec(x.attrs.transform).slice(1).map(Number));
    assert.equal(at.length, Math.min(n, 60));
    assert.ok(at.every(([x, y]) => x > 10 && x < W - 10 && y > 10 && y < H - 10), 'all inside the picture');
  }
  assert.ok(w > h);
  assert.equal(crewSky(many(60), tools({width: 360})).find(n => n.tag === 'text').length, 0, 'too close together for names');
  assert.deepEqual(crewSky(many(4), tools()).find(n => n.tag === 'polyline')[0].attrs.points, few.find(n => n.tag === 'polyline')[0].attrs.points, 'the same every time');
  assert.equal(crewSky([], tools()).find(n => n.tag === 'polyline').length, 0);
});

// ---- Review → Supporters
const review = (over = {}) => ({poll: null, past: [], waiting: [], up: [], ...over});
const panels = (d, use) => { const box = el('div'); box.append(...crewPanels(d, use)); return box; };
test('crew review: opens a vote with the choices typed in; closes or takes one down only after asking', async () => {
  const use = tools(), box = panels(review(), use), [kind, days] = box.find(n => n.tag === 'select'), choices = inputs(box, 'text');
  assert.deepEqual([choices.length, choices[0].maxLength], [POLL_CHOICES.most, POLL_CHOICES.length]);
  assert.deepEqual([kind.kids.map(o => o.value), days.kids.map(o => Number(o.value))], [['topic', 'tool'], POLL_DAYS]);
  assert.equal(days.kids.find(o => o.selected).value, 14);
  kind.value = 'tool'; days.value = '7'; choices[0].value = 'Louder ducks'; choices[2].value = 'Quieter ducks';
  await press(box, 'Open the vote');
  assert.deepEqual(use.calls, [['review', {action: 'crewopen', kind: 'tool', choices: ['Louder ducks', '', 'Quieter ducks', '', ''], days: 7}], ['render']]);
  let sure = false;
  const running = tools({confirm: () => sure}), open = panels(review({poll: poll({voted: 1})}), running);
  assert.match(open.text, /1 vote so far.*closes day 1799000000/);
  assert.equal(inputs(open, 'text').length, 0, 'one vote at a time');
  await press(open, 'Close it now and count'); await press(open, 'Take it down');
  assert.deepEqual(running.calls, []);
  sure = true;
  await press(open, 'Close it now and count'); await press(open, 'Take it down');
  assert.deepEqual(running.calls.filter(c => c[0] === 'review').map(c => c[1]), [{action: 'crewclose', poll: 3}, {action: 'crewdrop', poll: 3}]);
});

test('crew review: a tie has a button for each choice that tied; a story\'s number or address can be added and taken off', async () => {
  const use = tools(), past = [{id: 2, kind: 'topic', choices: CHOICES, closed: 4, totals: [2, 0, 2], pick: null, tied: [0, 2], story: null, storyId: null}, {id: 1, kind: 'topic', choices: CHOICES, closed: 2, totals: [0, 3, 0], pick: 1, tied: [], story: null, storyId: 88}];
  const box = panels(review({past}), use), ties = box.find(n => n.tag === 'button' && /^Pick/.test(n.textContent));
  assert.deepEqual(ties.map(b => b.textContent), ['Pick “Who owns the water”', 'Pick “Empty offices”']);
  await ties[1].on.click[0]();
  assert.deepEqual(use.calls.shift(), ['review', {action: 'crewpick', poll: 2, choice: 2}]);
  const [first, second] = box.find(n => n.tag === 'input' && n.attrs['data-story']);
  assert.equal(second.value, '88');
  use.calls.length = 0;
  for (const [typed, sent] of [['1282', 1282], ['https://larkpointnews.com/story/1282?x=1', 1282], ['', null]]) {
    first.value = typed;
    await box.find(n => n.tag === 'button' && n.textContent === 'Save the story')[0].on.click[0]();
    assert.deepEqual(use.calls.shift(), ['review', {action: 'crewstory', poll: 2, story: sent}], typed);
    use.calls.length = 0;
  }
  first.value = 'the river one';
  await box.find(n => n.tag === 'button' && n.textContent === 'Save the story')[0].on.click[0]();
  assert.deepEqual([use.calls, use.said.pop()], [[], 'Type the story\'s number, or paste its address.']);
});

test('crew review: a waiting star is approved or declined with the exact words on screen, beside what\'s up now', async () => {
  const use = tools(), box = panels(review({waiting: [{username: 'robin_r', text: STAR, shown: {...STAR, star: 'Pip'}, sent: 7}], up: [{username: 'wren', shown: STAR, sent: 5}]}), use);
  assert.match(box.text, /Stars to check \(1\).*robin_r.*Peep.*On the wall now:.*Pip/);
  await press(box, 'Approve'); await press(box, 'Decline');
  assert.deepEqual(use.calls.filter(c => c[0] === 'review').map(c => c[1]), [{action: 'crewstar', username: 'robin_r', approve: true, text: STAR}, {action: 'crewstar', username: 'robin_r', approve: false, text: STAR}]);
  await press(box, 'Take down');
  assert.deepEqual(use.calls.filter(c => c[0] === 'review').pop()[1], {action: 'crewstardown', username: 'wren'});
  assert.match(panels(review(), tools()).text, /No stars waiting/);
  // What needs the editor comes first.
  const first = d => crewPanels(d, tools())[0].kids[0].textContent;
  assert.deepEqual([first(review()), first(review({waiting: [{username: 'robin_r', text: STAR, shown: null, sent: 7}]}))], ['Open a Flight Crew vote', 'Stars to check (1)']);
});

// ---- What the site says about it
test('crew: the privacy page and the terms say what a vote and a star keep, and what a vote can\'t do', () => {
  const part = title => PRIVACY_SECTIONS.find(s => s.title === title).items.map(i => (typeof i === 'string' ? i : '')).join(' ');
  assert.match(part('Support LarkPoint (Ko-fi)'), /which choice your account made[^.]*\. Once it closes, only the totals are kept/);
  assert.match(part('Support LarkPoint (Ko-fi)'), /name, star name and line you write are public once the editor has checked them/);
  assert.match(part('Cookies and browser storage'), /"Hide for now" and "Not now"/);
  assert.match(TERMS_SECTIONS.find(s => s.title === 'Supporter memberships').items.join(' '), /doesn't promise a story/);
});

// ---- The app around it
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
test('crew: the app loads the page and Review\'s part on demand, and links them where they belong', () => {
  assert.match(app, /route === 'crew'\)[\s\S]{0,260}import\('\/crew\.js'\)/);
  assert.match(app, /crewPanels\(data\.crew,/);
  assert.match(app, /if \(data\.crew\) page\.append\(crewSpot\(data\)\);\n  page\.append\(previewPicker\(\)\);/, 'above the members, where what needs the editor is seen');
  assert.match(app, /inCrew\(\) && item\(t\('Flight Crew'\),'#crew'\)/, 'in the More menu for the crew');
  assert.doesNotMatch(app.replace(/import\('\/crew\.js'\)/g, ''), /from '\.?\/crew\.js'/, 'readers don\'t download it for nothing');
  assert.equal(Number(/const CREW_PRICE = (\d+);/.exec(app)[1]), 20);
});
function strip(support, kept = null) {
  const code = /\/\/ A line on the news desk while a crew vote is open[\s\S]*?\nfunction crewStrip\(\) \{[\s\S]*?\n\}\n/.exec(app);
  assert.ok(code, 'crewStrip is in app.js');
  const store = new Map(kept === null ? [] : [['lark-crew-later', kept]]), use = tools();
  const made = new Function('support', 'localStorage', 'el', 'block', 'button', 'link', 't', `${code[0]}; return crewStrip();`)(support, {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v)}, use.el, use.block, use.button, use.link, use.t);
  return {made, store};
}
test('crew vote line: on the news desk until they vote or choose Not now, and back for the next vote', async () => {
  for (const support of [null, {tier: 'eagle20'}, {tier: 'eagle20', vote: null}]) assert.equal(strip(support).made, null);
  const {made, store} = strip({tier: 'eagle20', vote: 7});
  assert.equal(made.find(n => n.tag === 'a')[0].href, '#crew');
  made.remove = () => { made.gone = true; };
  await press(made, 'Not now');
  assert.deepEqual([made.gone, store.get('lark-crew-later')], [true, '7']);
  assert.equal(strip({tier: 'eagle20', vote: 7}, '7').made, null);
  assert.ok(strip({tier: 'eagle20', vote: 8}, '7').made);
});
