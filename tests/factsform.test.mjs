// Key facts in the owner's forms (public/app.js): the story editor and Review → Add a story, and what Review says about
// a draft's facts. The server's half is in tests/keyfacts.test.mjs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const code = /\/\/ ---- Key facts in the owner's forms[\s\S]*?\/\/ ---- End of key facts in the owner's forms/.exec(app)?.[0] ?? '';

// The app's own code, with stand-ins for the page helpers it uses. answers: what the server says, in order.
function load(answers = []) {
  const node = (tag, text = null, cls = '') => ({tag, text, cls, children: [], attrs: {}, append(...c) { this.children.push(...c.filter(Boolean)); return this; }, setAttribute(k, v) { this.attrs[k] = v; }});
  const calls = {api: [], notify: [], render: 0}, buttons = [];
  const helpers = {
    el: node, block: (parent, ...c) => parent.append(...c),
    field: (label, type, options = {}) => { const input = Object.assign(node(type), {value: '', label}, options); return [node('label', label).append(input), input]; },
    button: (text, action, cls) => { const b = Object.assign(node('button', text, cls), {action}); buttons.push(b); return b; },
    api: async (path, body) => { calls.api.push([path, structuredClone(body)]); return answers.shift(); },
    notify: message => calls.notify.push(message), render: async () => { calls.render++; }, plural: (n, one, many) => `${n} ${n === 1 ? one : many}`,
    FACT_NAMES: {who: 'Who', what: 'What', when: 'When', where: 'Where', why: 'Why', how: 'How'}};
  const out = new Function(...Object.keys(helpers), code + '\nreturn {factsFields, factsNote, fillDraftFacts};')(...Object.values(helpers));
  const inputs = root => Object.fromEntries(['Who', 'What', 'When', 'Where', 'Why', 'How'].map(name => {
    const all = []; (function walk(n) { if (n.label?.startsWith(name)) all.push(n); (n.children || []).forEach(walk); })(root);
    return [name.toLowerCase(), all[0]];
  }));
  const said = root => { let line = null; (function walk(n) { if (n.attrs?.role === 'status') line = n; (n.children || []).forEach(walk); })(root); return line; };
  return {...out, calls, buttons, inputs, said};
}
const FACTS = {who: ['Nvidia (chipmaker)', 'Rob Bonta'], what: 'Nvidia opened a lab.', when: 'Dec. 21, 2026', where: ['Fresno, California']};

test('the fields show the story\'s facts, one name or place per line, and only a change is sent', () => {
  const {factsFields, inputs} = load();
  const f = factsFields(FACTS, () => ({})), box = inputs(f.set);
  assert.equal(box.who.value, 'Nvidia (chipmaker)\nRob Bonta');
  assert.equal(box.where.value, 'Fresno, California');
  assert.equal(f.changed(), false);
  box.who.value = '  Nvidia (chipmaker) \n\n Rob Bonta\n';
  box.what.value = 'Nvidia opened \n a lab.';
  assert.equal(f.changed(), false, 'spaces and empty lines change nothing');
  assert.deepEqual(['who', 'what', 'when', 'where', 'why', 'how'].filter(k => box[k].tag === 'textarea'), ['who', 'what', 'where', 'why', 'how'], 'a whole sentence wraps on a phone');
  box.where.value = 'Oakland, California\nFresno, California';
  box.when.value = '';
  assert.equal(f.changed(), true);
  assert.deepEqual(f.value(), {...FACTS, when: '', where: ['Oakland, California', 'Fresno, California'], why: '', how: ''});
  assert.equal(factsFields(null, () => ({})).changed(), false);
});

test('"Fill in from the story" asks about the text in the form, and never writes over what\'s there', async () => {
  const {factsFields, inputs, buttons, calls, said} = load([{facts: {...FACTS, who: ['Google']}}, {facts: null}, {facts: {what: 'x'}}]);
  const story = {category: 'Tech', title: 'Nvidia opens a lab', date: '2026-12-22', summary: 'Text.'};
  const f = factsFields({who: ['Nvidia']}, () => story), kinds = f.set.children.map(c => c.tag);
  assert.ok(kinds.indexOf('div') < kinds.indexOf('label'), 'the button comes before the fields it fills');
  const box = inputs(f.set), fill = buttons.find(b => b.text === 'Fill in from the story');
  await fill.action();
  assert.deepEqual(calls.api, [['review', {action: 'fillfacts', story}]]);
  assert.deepEqual(f.value(), {...FACTS, who: ['Nvidia'], why: '', how: ''});
  assert.equal(said(f.set).textContent, 'Filled in what, when and where. Check them before you save.');
  for (let i = 0; i < 2; i++) {
    await fill.action();
    assert.equal(said(f.set).textContent, 'Nothing more to fill in: the story doesn\'t say, or the fields already have something.');
  }
  assert.deepEqual(box.who.value, 'Nvidia');
});

test('a draft\'s card says when LarkPoint filled the facts in, what\'s missing, and when there are none', () => {
  const {factsNote} = load();
  assert.equal(factsNote({facts: FACTS, factsAuto: false}), null, 'the writer\'s own facts need no note');
  assert.match(factsNote({facts: FACTS, factsAuto: true}).text, /^🐣 LarkPoint hatched these from the draft's own words\. Peek at them before you approve\.$/);
  assert.match(factsNote({facts: {what: 'x', when: 'y'}, factsAuto: true}).text, /before you approve\. Still missing: who and where\.$/);
  assert.match(factsNote({facts: {who: ['x'], what: 'x', when: 'y'}, factsAuto: true}).text, /before you approve\. Still missing: where\.$/);
  assert.match(factsNote({facts: null, factsAuto: false}).text, /^🥚 No key facts yet, so "In the news" can't show this one\.$/);
});

test('filling in every bare draft goes on until none are left, and stops if nothing changes', async () => {
  let t = load([{changed: 25, more: true}, {changed: 3, more: false}]);
  await t.fillDraftFacts();
  assert.deepEqual(t.calls.api, [['review', {action: 'fillfacts'}], ['review', {action: 'fillfacts'}]]);
  assert.deepEqual(t.calls.notify, ['🐣 Key facts hatched for 28 drafts. Each card says to check them.']);
  assert.equal(t.calls.render, 1);
  t = load([{changed: 0, more: true}]);
  await t.fillDraftFacts();
  assert.equal(t.calls.api.length, 1);
  assert.deepEqual(t.calls.notify, ['No draft was missing its key facts.']);
});

test('both forms use them: the editor sends them only when changed, Add a story always', () => {
  const editor = /\nfunction moderatorPanel\(story\) \{[\s\S]*?\n\}\n/.exec(app)[0], add = /\nfunction addStoryArea\(page\) \{[\s\S]*?\n\}\n/.exec(app)[0], drafts = /\nfunction draftsArea\(page, data\) \{[\s\S]*?\n\}\n/.exec(app)[0];
  assert.match(editor, /const facts = factsFields\(story\.facts,\(\) => \(\{category:tag\.value,title:title\.value,date:story\.date,summary:summary\.value\}\)\);/);
  assert.match(editor, /unclearLabel,facts\.set,/);
  assert.match(editor, /\.\.\.\(facts\.changed\(\) \? \{facts:facts\.value\(\)\} : \{\}\)/);
  assert.match(add, /unclearLabel,facts\.set,/);
  assert.match(add, /facts:facts\.value\(\)/);
  assert.match(drafts, /factsNote\(s\)/);
  assert.match(drafts, /page\.append\(el\('h2','New drafts','visually-hidden'\),grid\);/, 'the cards\' h3 headings sit under an h2');
  assert.match(drafts, /data\.stories\.filter\(s => !s\.facts\)\.length/);
});
