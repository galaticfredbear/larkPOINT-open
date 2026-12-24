// Year in Feathers on Bluesky (yearposts.js, sent by blueskyauto.js): one post in each language from Dec 31 at 10:00 AM
// Pacific, in order, with the X post's words and each language's page.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {Buffer} from 'node:buffer';
import {YEAR_POST_AT, YEAR_POST_UNTIL, YEAR_POST_LANGS, YEAR_POST_REF, YEAR_POST_ID, YEAR_CARD_TEXT, yearUrl, yearPostText} from '../yearposts.js';
import {YEAR, YEAR_PATH, YEAR_REVEAL, YEAR_TEXT} from '../public/pages.js';
import {X_DRAFTS} from '../xdrafts.js';
import {YEAR_KEY, YEAR_CARD_PATH} from '../cards/src/yearcard.js';
import {pacific} from '../kofiposts.js';
import {graphemes, BSKY_LIMIT, shownUrl} from '../bluesky.js';
import {blueskyRun, blueskyAutoView, ON_KEY, tokenExpiry} from '../blueskyauto.js';

const ROOT = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, ROOT), 'utf8');
const DID = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa', PASSWORD = 'abcd-efgh-ijkl-mnop', BASE = 'https://larkpointnews.com';
const COUNTED = JSON.stringify({year: YEAR, stories: 1234, sources: 5678, languages: 4, final: false});
const I18N = {es: 'es', pt: 'pt-BR', zh: 'zh-Hans'};

test('year posts: the X post\'s words in each language, ending with that language\'s page, within Bluesky\'s limit', () => {
  assert.deepEqual(YEAR_POST_LANGS, ['en', 'es', 'pt', 'zh']);
  assert.deepEqual(pacific(YEAR_POST_AT), {...pacific(YEAR_POST_AT), day: `${YEAR}-12-31`, minute: 10 * 60}, 'Dec 31 at 10:00 AM Pacific');
  assert.ok(YEAR_POST_AT > YEAR_REVEAL && YEAR_POST_UNTIL > YEAR_POST_AT);
  const x = X_DRAFTS.find(p => p.id === YEAR_POST_ID);
  for (const lang of YEAR_POST_LANGS) {
    const url = yearUrl(BASE, lang), text = yearPostText(lang, url);
    assert.equal(url, `${BASE}${YEAR_PATH}${lang === 'en' ? '' : `?lang=${lang}`}`, lang);
    assert.ok(text.endsWith(shownUrl(url)), lang);
    assert.equal(text.slice(0, -shownUrl(url).length), x[lang].slice(0, -`larkpointnews.com${YEAR_PATH}`.length), `${lang}: the X post's words`);
    assert.ok(graphemes(text) <= BSKY_LIMIT, `${lang}: ${graphemes(text)} of ${BSKY_LIMIT}`);
  }
  assert.equal(yearPostText('en', yearUrl(BASE, 'en')), x.en, 'in English, exactly the X post');
});

test('year posts: the cards\' titles are Year in Feathers\' own title in each language', () => {
  assert.equal(YEAR_CARD_TEXT.en.title, YEAR_TEXT.title.replace('{year}', YEAR));
  for (const [lang, file] of Object.entries(I18N)) {
    const strings = JSON.parse(read(`public/i18n/${file}.json`)).strings;
    assert.equal(YEAR_CARD_TEXT[lang].title, strings[YEAR_TEXT.title].replace('{year}', YEAR), lang);
  }
  for (const lang of YEAR_POST_LANGS) assert.ok(YEAR_CARD_TEXT[lang].description.length > 10, lang);
});

test('year in feathers: the page no longer says the stories are only in English, in any language', () => {
  const line = YEAR_TEXT.aboutItems.find(item => item.startsWith('Languages are'));
  assert.match(line, /Some stories are also translated into Spanish, Portuguese and Chinese\.$/);
  assert.doesNotMatch(read('public/pages.js'), /The stories themselves are in English/);
  for (const file of Object.values(I18N)) {
    const strings = JSON.parse(read(`public/i18n/${file}.json`)).strings;
    assert.ok(strings[line], `${file} translates the new line`);
    assert.ok(!Object.keys(strings).some(k => k.includes('The stories themselves are in English')), `${file}: the old line is gone`);
  }
});

// ---- A run against a pretend Bluesky, on node:sqlite with every migration.
function fakeBluesky() {
  const calls = [], records = new Map(), feed = [], access = new Set(), refresh = new Set();
  let clock = 0, serial = 0, failures = 0;
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const token = life => `${b64({alg: 'HS256'})}.${b64({sub: DID, exp: clock + life, n: ++serial})}.c2ln`;
  const reply = (status, body) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
  async function fetchFn(url, init = {}) {
    const u = new URL(url), nsid = u.pathname.replace('/xrpc/', ''), auth = String(init.headers?.Authorization || '').replace(/^Bearer /, '');
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    calls.push({nsid, body, at: clock});
    const session = () => { const s = {did: DID, handle: 'larkpointnews.com', accessJwt: token(7200), refreshJwt: token(90 * 86400), active: true};
      access.add(s.accessJwt); refresh.add(s.refreshJwt); return s; };
    if (nsid === 'com.atproto.server.createSession') return body.password === PASSWORD ? reply(200, session()) : reply(401, {error: 'AuthenticationRequired'});
    if (nsid === 'com.atproto.server.refreshSession') return refresh.delete(auth) ? reply(200, session()) : reply(400, {error: 'ExpiredToken'});
    const signedIn = access.has(auth) && tokenExpiry(auth) > clock;
    if (nsid === 'com.atproto.repo.uploadBlob') return signedIn ? reply(200, {blob: {$type: 'blob', ref: {$link: 'bafkreithumb'}, mimeType: init.headers['Content-Type'], size: body.length}}) : reply(401, {error: 'InvalidToken'});
    if (nsid === 'com.atproto.repo.getRecord') {
      const rkey = u.searchParams.get('rkey');
      return records.has(rkey) ? reply(200, {uri: `at://${DID}/app.bsky.feed.post/${rkey}`, value: records.get(rkey)}) : reply(400, {error: 'RecordNotFound'});
    }
    if (nsid === 'com.atproto.repo.createRecord') {
      if (!signedIn) return reply(401, {error: 'InvalidToken'});
      if (failures > 0) { failures--; return reply(503, {error: 'InternalServerError', message: 'try again'}); }
      records.set(body.rkey, body.record);
      feed.unshift({post: {uri: `at://${DID}/app.bsky.feed.post/${body.rkey}`, record: body.record}});
      return reply(200, {uri: `at://${DID}/app.bsky.feed.post/${body.rkey}`, cid: 'bafyrei' + body.rkey});
    }
    if (nsid === 'app.bsky.feed.getAuthorFeed') return reply(200, {feed});
    return reply(501, {error: 'MethodNotImplemented'});
  }
  return {fetchFn, calls, records, set now(t) { clock = t; }, fail(n) { failures = n; },
    posts: () => [...records.values()]};   // what Bluesky has, in the order it got them
}
function setup() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec('DELETE FROM stories');
  const plain = r => r ? {...r} : null;
  const stmt = (sql, args = []) => ({sql, args, bind: (...a) => stmt(sql, a), first: async () => plain(db.prepare(sql).get(...args)),
    all: async () => ({results: db.prepare(sql).all(...args).map(plain)}), run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  const sky = fakeBluesky(), pictures = [];
  const env = {DB: {prepare: sql => stmt(sql), batch: async list => list.map(s => ({results: db.prepare(s.sql).all(...s.args).map(plain)}))},
    SITE_HOST: 'larkpointnews.com', BLUESKY_IDENTIFIER: DID, BLUESKY_APP_PASSWORD: PASSWORD,
    CARDS: {fetch: async request => { pictures.push(new URL(request.url).pathname); return new Response(new Uint8Array([137, 80, 78, 71]), {headers: {'Content-Type': 'image/png'}}); }},
    ASSETS: {fetch: async request => { pictures.push(new URL(request.url).pathname); return new Response(new Uint8Array([255, 216, 255]), {headers: {'Content-Type': 'image/jpeg'}}); }}};
  const run = t => { sky.now = t; return blueskyRun(env, {t, fetchFn: sky.fetchFn, random: () => 0}); };
  const set = (key, value) => db.prepare('INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
  const rows = () => db.prepare(`SELECT lang,status,attempts,next_try_at FROM bluesky_posts WHERE kind='about' AND ref=? ORDER BY id`).all(YEAR_POST_REF).map(plain);
  return {db, env, sky, run, set, rows, pictures};
}

test('year run: from Dec 31 at 10 AM Pacific, once the numbers are counted, English, Spanish, Portuguese and Chinese, one right after another', async () => {
  const {env, sky, run, set, rows, pictures} = setup();
  const t = YEAR_POST_AT;
  set(ON_KEY, t - 86400);
  assert.notEqual((await run(t - 60)).why, 'year in feathers', 'not before 10:00');
  assert.notEqual((await run(t + 30)).why, 'year in feathers', 'not before the numbers are counted');
  assert.deepEqual(rows(), []);
  set(YEAR_KEY, COUNTED);
  assert.deepEqual(await run(t + 90), {posted: 4, why: 'year in feathers'});
  const posts = sky.posts();
  assert.deepEqual(posts.map(p => p.langs[0]), ['en', 'es', 'pt', 'zh'], 'in that order');
  for (const p of posts) {
    const lang = p.langs[0], url = yearUrl(BASE, lang);
    assert.equal(p.text, yearPostText(lang, url), lang);
    assert.equal(p.embed.external.uri, `${url}${lang === 'en' ? '?' : '&'}via=bsky`, lang);
    assert.equal(p.embed.external.title, YEAR_CARD_TEXT[lang].title, lang);
    assert.ok(p.embed.external.thumb, `${lang}: a card picture`);
    assert.equal(p.facets[0].features[0].uri, p.embed.external.uri, `${lang}: the link in the text`);
  }
  // The year's own picture for the English card (it's in English), the site-wide one for the others, each fetched once.
  assert.deepEqual(pictures, [YEAR_CARD_PATH, '/og-card.jpg']);
  assert.deepEqual(rows().map(r => [r.lang, r.status]), [['en', 'posted'], ['es', 'posted'], ['pt', 'posted'], ['zh', 'posted']]);
  // Once each: later runs send nothing more about the year.
  for (const later of [t + 400, t + 3600, t + 86400]) assert.notEqual((await run(later)).why, 'year in feathers');
  assert.equal(sky.posts().length, 4);
  const view = (await blueskyAutoView(env, t + 600, {fetchFn: sky.fetchFn})).year;
  assert.deepEqual({at: view.at, until: view.until, counted: view.counted, late: view.late}, {at: YEAR_POST_AT, until: YEAR_POST_UNTIL, counted: true, late: false});
  assert.deepEqual(view.posts.map(p => [p.lang, p.status, Boolean(p.link)]), [['en', 'posted', true], ['es', 'posted', true], ['pt', 'posted', true], ['zh', 'posted', true]]);
});

test('year run: never while automatic posting is off, and never after Jan 8', async () => {
  const off = setup();
  off.set(YEAR_KEY, COUNTED);
  assert.equal((await off.run(YEAR_POST_AT + 30)).why, 'off');
  assert.deepEqual(off.rows(), []);
  const late = setup();
  late.set(YEAR_KEY, COUNTED);
  late.set(ON_KEY, YEAR_POST_AT - 86400);
  assert.notEqual((await late.run(YEAR_POST_UNTIL + 30)).why, 'year in feathers');
  assert.deepEqual(late.rows(), []);
  const view = (await blueskyAutoView(late.env, YEAR_POST_UNTIL + 30, {fetchFn: late.sky.fetchFn})).year;
  assert.equal(view.late, true);
  assert.ok(view.posts.every(p => p.status === null));
  // Turned back on late on Dec 31, they still go out.
  const back = setup();
  back.set(YEAR_KEY, COUNTED);
  back.set(ON_KEY, YEAR_POST_AT + 8 * 3600);
  assert.equal((await back.run(YEAR_POST_AT + 8 * 3600 + 60)).posted, 4);
});

test('year run: a failed English post holds the others back, then the retry sends all four in order', async () => {
  const {sky, run, set, rows} = setup();
  const t = YEAR_POST_AT + 30;
  set(ON_KEY, t - 86400);
  set(YEAR_KEY, COUNTED);
  sky.fail(1);
  assert.deepEqual(await run(t), {posted: 0, why: 'failed'});
  assert.deepEqual(rows().map(r => [r.lang, r.status, r.attempts]), [['en', 'failed', 1]], 'the others wait');
  assert.equal(rows()[0].next_try_at, t + 20 * 60);
  assert.notEqual((await run(t + 300)).why, 'year in feathers', 'nothing goes out before the retry');
  assert.deepEqual(rows().map(r => r.lang), ['en']);
  assert.deepEqual(await run(t + 20 * 60), {posted: 4, why: 'year in feathers'});
  assert.deepEqual(sky.posts().map(p => p.langs[0]), ['en', 'es', 'pt', 'zh']);
  assert.deepEqual(rows().map(r => [r.lang, r.status]), [['en', 'posted'], ['es', 'posted'], ['pt', 'posted'], ['zh', 'posted']]);
});

test('year run: a post that went through before the Worker was cut off is found on Bluesky, never sent twice', async () => {
  const {db, sky, run, set, rows} = setup();
  const t = YEAR_POST_AT + 30;
  set(ON_KEY, t - 86400);
  set(YEAR_KEY, COUNTED);
  assert.equal((await run(t)).posted, 4);
  // Pretend the Spanish post's run stopped partway after Bluesky had it: the row says sending, with its record key.
  db.prepare(`UPDATE bluesky_posts SET status='sending',tried_at=? WHERE kind='about' AND ref=? AND lang='es'`).run(t, YEAR_POST_REF);
  const sent = sky.posts().length;
  await run(t + 16 * 60);
  assert.equal(sky.posts().length, sent, 'nothing sent again');
  assert.deepEqual(rows().map(r => [r.lang, r.status]), [['en', 'posted'], ['es', 'posted'], ['pt', 'posted'], ['zh', 'posted']]);
});

test('year review: a panel in Post to Bluesky, from what the server sends', () => {
  const app = read('public/app.js');
  assert.match(app, /\.\.\.\(data\.auto\.ready && bskyYearShown\(data\.auto\.year\) \? \[bskyYear\(data\.auto\.year\)\] : \[\]\)/);
  assert.match(app, /function bskyYear\(y\) \{\n  const panel = block\(el\('section',null,'panel bsky'\),el\('h2','Year in Feathers posts'\)/);
  const shown = new Function(`${/const bskyYearShown = [^\n]+/.exec(app)[0]}; return bskyYearShown;`)();
  const posts = YEAR_POST_LANGS.map(lang => ({lang, status: null}));
  assert.equal(shown(null), false);
  assert.equal(shown({late: false, posts}), true, 'until Jan 8');
  assert.equal(shown({late: true, posts}), false, 'gone after Jan 8 when nothing went out');
  assert.equal(shown({late: true, posts: [{lang: 'en', status: 'posted'}, ...posts.slice(1)]}), true, 'kept when they went out');
  // Drawn with stand-ins for the page helpers: the time, each language's line and the Bluesky links.
  const source = /const BSKY_YEAR_LANGS = [^\n]+\n/.exec(app)[0] + /function bskyYear\(y\) \{[\s\S]*?\n\}\n/.exec(app)[0];
  const node = (tag, text = null, cls = '') => ({tag, text, cls, kids: [], append(...k) { this.kids.push(...k.filter(Boolean)); return this; }});
  const block = (parent, ...kids) => parent.append(...kids);
  const draw = new Function('el', 'block', 'caTime', 'outLink', `${source}; return bskyYear;`)(node, block,
    t => `time ${t}`, (text, url) => ({tag: 'a', text, url, kids: []}));
  const texts = n => [n.text, ...n.kids.flatMap(texts)].filter(Boolean);
  const before = texts(draw({at: YEAR_POST_AT, until: YEAR_POST_UNTIL, counted: false, late: false, posts}));
  assert.ok(before.some(x => x.includes(`From time ${YEAR_POST_AT}`) && x.includes(`until time ${YEAR_POST_UNTIL}`)), before.join(' | '));
  assert.ok(before.includes('Waiting for the year\'s numbers: yearinfeathers.js counts them from an hour before the page appears.'));
  assert.deepEqual(before.filter(x => / · /.test(x)), ['English · not sent yet', 'Spanish · not sent yet', 'Portuguese · not sent yet', 'Chinese · not sent yet']);
  const after = draw({at: YEAR_POST_AT, until: YEAR_POST_UNTIL, counted: true, late: true, posts: [
    {lang: 'en', status: 'posted', link: 'https://bsky.app/profile/x/post/1'}, {lang: 'es', status: 'failed', error: 'Bluesky said 400'}, {lang: 'pt', status: null}, {lang: 'zh', status: null}]});
  assert.deepEqual(texts(after).filter(x => / · /.test(x)), ['English · posted', 'Spanish · failed: Bluesky said 400', 'Portuguese · not sent (too late now)', 'Chinese · not sent (too late now)']);
  assert.equal(JSON.stringify(after).match(/Open on Bluesky/g).length, 1, 'a link only for the one that went out');
});
