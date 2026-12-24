// Review → Post to X → "Posts about LarkPoint" (xdrafts.js): the texts themselves, and marking one posted.
import test from 'node:test';
import assert from 'node:assert/strict';
import {X_DRAFTS, X_DRAFT_LANGS, xDraftKey, xDraftsView, xDraftMark, xDraftShown} from '../xdrafts.js';
import {YEAR_REVEAL} from '../public/pages.js';
import {xLength, X_LIMIT} from '../xtext.js';

const LANGS = X_DRAFT_LANGS.map(([code]) => code);
// X counts a bare domain like larkpointnews.com/california as a 23-character link too.
const xCount = text => xLength(String(text).replace(/\blarkpointnews\.com\S*/g, 'https://larkpointnews.com'));

test('every post has all four languages, fits X and names each id once', () => {
  assert.deepEqual(LANGS, ['en', 'es', 'pt', 'zh']);
  assert.equal(new Set(X_DRAFTS.map(p => p.id)).size, X_DRAFTS.length);
  for (const post of X_DRAFTS) for (const lang of LANGS) {
    const text = post[lang];
    assert.ok(typeof text === 'string' && text.trim() === text && text.length > 20, `${post.id} ${lang} is missing`);
    assert.ok(xCount(text) <= X_LIMIT, `${post.id} ${lang} is ${xCount(text)} characters on X`);
  }
});

test('posts link only to LarkPoint', () => {
  for (const post of X_DRAFTS) for (const lang of LANGS) {
    const text = post[lang];
    for (const url of text.match(/\b[\w.-]+\.(?:com|org|net|io)\S*/g) || []) assert.match(url, /^larkpointnews\.com(\/[a-z]+(\/20\d\d)?)?$/, url);
  }
  // A link in a post is the same in every language.
  for (const post of X_DRAFTS) {
    const links = LANGS.map(l => (post[l].match(/larkpointnews\.com\S*/g) || []).join(' '));
    assert.equal(new Set(links).size, 1, post.id);
  }
});

function fakeDb({admin = true} = {}) {
  const state = new Map();
  return {
    state,
    prepare(sql) {
      return {
        bind(...v) { this.v = v; return this; },
        async all() { return {results: [...state].filter(([k]) => k.startsWith('xdraft:')).map(([key, value]) => ({key, value}))}; },
        async run() {
          if (!admin) return {meta: {changes: 0}};
          if (sql.startsWith('INSERT')) { state.set(this.v[0], this.v[1]); return {meta: {changes: 1}}; }
          return {meta: {changes: state.delete(this.v[0]) ? 1 : 0}};
        },
      };
    },
  };
}
const deps = {
  json: body => ({status: 200, body}),
  error: (message, status) => ({status, body: {error: message}}),
  ADMIN_CHECK: ' AND EXISTS (SELECT 1)', now: () => 1_765_500_000,
};
const admin = {admin: true, id: 's1', userId: 1};

test('marking a post posted shows in the view, and undo takes it off', async () => {
  const env = {DB: fakeDb()};
  let r = await xDraftMark(env, admin, {action: 'posted', id: 'california', lang: 'zh'}, deps);
  assert.equal(r.status, 200);
  assert.equal(env.DB.state.get(xDraftKey('california', 'zh')), '1765500000');
  let view = await xDraftsView(env.DB, deps.now());
  const ca = view.posts.find(p => p.id === 'california');
  assert.equal(ca.posted.zh, 1_765_500_000);
  assert.equal(ca.posted.en, 0);
  assert.equal(ca.texts.pt, X_DRAFTS.find(p => p.id === 'california').pt);
  assert.equal(view.posts.length, X_DRAFTS.filter(p => !p.from).length);
  r = await xDraftMark(env, admin, {action: 'undo', id: 'california', lang: 'zh'}, deps);
  assert.equal(r.status, 200);
  view = await xDraftsView(env.DB, deps.now());
  assert.equal(view.posts.find(p => p.id === 'california').posted.zh, 0);
});

test('only unlocked admins can mark, and only listed posts and languages', async () => {
  const env = {DB: fakeDb()};
  assert.equal((await xDraftMark(env, {admin: false, id: 's', userId: 2}, {action: 'posted', id: 'ad-free', lang: 'en'}, deps)).status, 403);
  assert.equal((await xDraftMark(env, null, {action: 'posted', id: 'ad-free', lang: 'en'}, deps)).status, 403);
  assert.equal((await xDraftMark(env, admin, {action: 'posted', id: 'nope', lang: 'en'}, deps)).status, 400);
  assert.equal((await xDraftMark(env, admin, {action: 'posted', id: 'ad-free', lang: 'fr'}, deps)).status, 400);
  assert.equal((await xDraftMark(env, admin, {action: 'delete', id: 'ad-free', lang: 'en'}, deps)).status, 400);
  assert.equal(env.DB.state.size, 0);
  // Admin access that ended mid-request: the statement's own check stops the write.
  const locked = {DB: fakeDb({admin: false})};
  assert.equal((await xDraftMark(locked, admin, {action: 'posted', id: 'ad-free', lang: 'en'}, deps)).status, 403);
});

test('"LarkPoint is ad-free" is offered no more since ads went on', async () => {
  const adsOn = Date.UTC(2026, 11, 20, 13, 27) / 1000, at = async t => (await xDraftsView(fakeDb(), t)).posts;
  assert.ok((await at(adsOn - 1)).some(p => p.id === 'ad-free'));
  for (const t of [adsOn, adsOn + 60 * 86400]) for (const post of await at(t)) for (const text of Object.values(post.texts))
    assert.doesNotMatch(text, /ad-free|no ads|anuncios|anúncios|广告/i, post.id);
  assert.equal((await xDraftMark({DB: fakeDb()}, admin, {action: 'posted', id: 'ad-free', lang: 'en'}, {...deps, now: () => adsOn})).status, 400);
});

test('Year in Feathers posts show up only once the page has appeared, and the most-read one stops on Jan 8', async () => {
  const year = X_DRAFTS.filter(p => p.id.startsWith('year-'));
  assert.deepEqual(year.map(p => p.id), ['year-in-feathers', 'year-most-read', 'year-thanks']);
  for (const post of year) {
    assert.equal(post.from, YEAR_REVEAL, post.id);
    for (const lang of LANGS) assert.ok(post[lang].endsWith('larkpointnews.com/year/2026'), `${post.id} ${lang} links to the page`);
  }
  const ids = async t => (await xDraftsView(fakeDb(), t)).posts.map(p => p.id);
  assert.ok(!(await ids(YEAR_REVEAL - 1)).some(id => id.startsWith('year-')));
  assert.deepEqual((await ids(YEAR_REVEAL)).filter(id => id.startsWith('year-')), ['year-in-feathers', 'year-most-read', 'year-thanks']);
  const jan8 = Date.UTC(2027, 0, 8, 8) / 1000;   // midnight Pacific
  assert.ok((await ids(jan8 - 1)).includes('year-most-read'));
  assert.deepEqual((await ids(jan8)).filter(id => id.startsWith('year-')), ['year-in-feathers', 'year-thanks']);
  assert.equal(xDraftShown({}, 0), true);
  // A post that isn't shown yet can't be marked posted either.
  const early = {...deps, now: () => YEAR_REVEAL - 60}, onTime = {...deps, now: () => YEAR_REVEAL + 60};
  assert.equal((await xDraftMark({DB: fakeDb()}, admin, {action: 'posted', id: 'year-thanks', lang: 'es'}, early)).status, 400);
  assert.equal((await xDraftMark({DB: fakeDb()}, admin, {action: 'posted', id: 'year-thanks', lang: 'es'}, onTime)).status, 200);
});
