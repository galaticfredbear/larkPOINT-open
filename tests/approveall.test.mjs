// Review: "Approve all" for Videos and for Translations. Each asks first, saying how many it will approve, and only
// takes the ones that are safe to approve without a look: translations whose English hasn't changed since, and one
// video per public story that doesn't replace the story's current video.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const S = 1_009_200;   // story ids well above any real one (tests/storyids.test.mjs)

// A function from public/app.js, run with stand-ins for the page helpers it uses.
function load(name, extra) {
  const source = new RegExp(`\\nfunction ${name}\\(page, data\\) \\{[\\s\\S]*?\\n\\}\\n`).exec(app)[0];
  const node = (tag, text, cls) => ({tag, text, cls, children: [], append(...c) { this.children.push(...c.filter(Boolean)); return this; }});
  const calls = {confirm: [], decide: [], api: [], notify: [], render: 0};
  const helpers = {
    el: (tag, text, cls) => node(tag, text, cls), block: (parent, ...c) => parent.append(...c.filter(Boolean)),
    newPanel: (title, body) => node('section', title, body), link: (label, href) => node('a', label),
    button: (label, action, cls) => Object.assign(node('button', label, cls), {action}),
    confirm: message => { calls.confirm.push(message); return helpers.answer; }, answer: true,
    decide: async (ids, action) => { calls.decide.push([ids, action]); },
    api: async (path, body) => { calls.api.push([path, body]); return {}; },
    notify: message => calls.notify.push(message), refreshReviewCount: async () => {}, render: async () => { calls.render++; },
    translationRow: x => node('article', x.id), videoRow: o => node('article', o.id), clipsPanel: () => node('section', 'clips'),
    ...extra};
  const fn = new Function(...Object.keys(helpers), source + `return ${name};`)(...Object.values(helpers));
  return {fn, calls, helpers, node};
}
const buttonsIn = page => page.children.flatMap(c => c.tag === 'button' ? [c] : (c.children || []).filter(b => b.tag === 'button'));
const approveAll = page => buttonsIn(page).find(b => /^Approve all \d+$/.test(b.text));

test('approve all translations: only the up-to-date waiting ones, after a confirm with the count', async () => {
  const {fn, calls, helpers, node} = load('translationsReview');
  const page = node('section');
  const t = (id, status, current = true) => ({id, status, current, story_id: S + id});
  fn(page, {items: [t(1, 'pending'), t(2, 'pending'), t(3, 'pending', false), t(4, 'pending'), t(5, 'published')]});
  const all = approveAll(page);
  assert.equal(all.text, 'Approve all 3');
  assert.equal(all.cls, 'primary');
  helpers.answer = false;
  await all.action();
  assert.deepEqual(calls.decide, [], 'nothing without a yes');
  assert.match(calls.confirm[0], /^Approve all 3 waiting translations\? .*1 out of date stays here\.$/);
  helpers.answer = true;
  await all.action();
  assert.deepEqual(calls.decide, [[[1, 2, 4], 'trapprove']]);
});

test('approve all videos: one per public story, never replacing a story\'s video, after a confirm with the count', async () => {
  const {fn, calls, helpers, node} = load('videosArea');
  const page = node('section');
  const v = (id, story, more = {}) => ({id, story_id: S + story, youtube: 'yt' + id, status: 'pending', live: true, current: null, ...more});
  fn(page, {clips: {}, items: [
    v(1, 1),                                              // ready
    v(2, 1),                                              // the same story again: stays
    v(3, 2, {current: {id: 'other'}}),                    // would replace the story's video: stays
    v(4, 3, {live: false}),                               // story not public: stays
    v(5, 4, {found_by: 'scout'}),                         // ready, found by the clip scout
    v(6, 5, {uncited: true}),                             // ready, uncited
    v(7, 6, {status: 'added'})]});                        // decided already
  const all = approveAll(page);
  assert.equal(all.text, 'Approve all 3');
  helpers.answer = false;
  await all.action();
  assert.deepEqual(calls.api, [], 'nothing without a yes');
  assert.match(calls.confirm[0], /^Add all 3 videos to their stories\? 1 found by the clip scout and 1 uncited\. 3 stay here for you/);
  helpers.answer = true;
  await all.action();
  assert.deepEqual(calls.api, [1, 5, 6].map(id => ['videos', {action: 'add', id}]));
  assert.deepEqual(calls.notify.at(-1), 'Added 3 videos to their stories.');
  assert.equal(calls.render, 1);
});

test('approve all: no button for a single item (its own Approve is right there)', () => {
  const tr = load('translationsReview'), page1 = tr.node('section');
  tr.fn(page1, {items: [{id: 1, status: 'pending', current: true}]});
  assert.equal(approveAll(page1), undefined);
  const vi = load('videosArea'), page2 = vi.node('section');
  vi.fn(page2, {clips: {}, items: [{id: 1, story_id: S, youtube: 'a', status: 'pending', live: true, current: null}]});
  assert.equal(approveAll(page2), undefined);
});

test('approve all videos: a failure stops the run and says how many went in', async () => {
  let n = 0;
  const {fn, calls, node} = load('videosArea', {api: async () => { if (++n === 2) throw new Error('That story is gone.'); return {}; }});
  const page = node('section');
  fn(page, {clips: {}, items: [1, 2, 3].map(i => ({id: i, story_id: S + i, youtube: 'y' + i, status: 'pending', live: true, current: null}))});
  await approveAll(page).action();
  assert.equal(calls.notify.at(-1), 'Added 1. Then: That story is gone.');
  assert.equal(calls.render, 1);
});
