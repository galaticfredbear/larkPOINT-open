// Scheduled Ko-fi posts and language posts on Bluesky (kofiposts.js, blueskyauto.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Buffer} from 'node:buffer';
import {ROOT, read, ADMIN_CHECK, BASE, NOW, pacificDay, setup} from './helpers/bluesky.mjs';
import {KOFI_POOL, KOFI_KEY, KOFI_WINDOWS, kofiText, planDay, pacific, pacificTime, kofiProblem, kofiSettings, engagementByHour,
  pickText, kofiCard, kofiRecord, LANG_LABELS, LANG_POSTS, langPostText, langUrl, clockText, CARDYB, KOFI_CARD_FALLBACK} from '../kofiposts.js';
import {KOFI_URL} from '../public/pages.js';
import {graphemes, BSKY_LIMIT} from '../bluesky.js';
import {blueskyAutoView, blueskyAutoAction, ON_KEY, LANG_START_KEY} from '../blueskyauto.js';
import {englishKey} from '../translations.js';
import {MEMBER_KEY, MEMBER_EVERY, MEMBER_POSTS, MEMBER_CARD, memberText, memberUrl} from '../memberposts.js';

const enc = new TextEncoder();
const S = 1_009_300;   // story ids well above any real one (tests/storyids.test.mjs)

// ---- The pieces.
test('ko-fi posts: a pool big enough for two a day for 2 weeks, each one fitting Bluesky with the full Ko-fi address', () => {
  assert.ok(KOFI_POOL.length >= 28, `${KOFI_POOL.length} posts`);
  assert.equal(new Set(KOFI_POOL).size, KOFI_POOL.length, 'no two alike');
  for (const body of KOFI_POOL) {
    const text = kofiText(body);
    assert.ok(graphemes(text) <= BSKY_LIMIT, body);
    assert.ok(text.endsWith('\n\nhttps://ko-fi.com/yourpage'), body);
    assert.equal(text.split(KOFI_URL).length, 2, 'the address once');
    assert.match(body, /Ko-fi/);
    assert.doesNotMatch(body, /https?:|!!|\bmust\b|\bneed you\b|\burgent/i, 'calm, honest wording');
  }
});

test('ko-fi posts: around midday and late afternoon, at least 4 hours apart, a little different every day', () => {
  const twice = {mode: 'twice', windows: KOFI_WINDOWS}, firsts = new Set();
  for (let d = 1; d <= 60; d++) {
    const day = `2027-0${1 + Math.floor((d - 1) / 30)}-${String(1 + (d - 1) % 28).padStart(2, '0')}`;
    const [a, b] = planDay(day, twice);
    assert.ok(a.minute >= 11 * 60 && a.minute < 13 * 60, `${day} a ${clockText(a.minute)}`);
    assert.ok(b.minute >= 16 * 60 && b.minute < 18 * 60, `${day} b ${clockText(b.minute)}`);
    assert.ok(b.minute - a.minute >= 240, `${day}: 4 hours apart`);
    assert.deepEqual(planDay(day, twice), [a, b], 'the same all day');
    firsts.add(a.minute);
  }
  assert.ok(firsts.size >= 20, `the times vary (${firsts.size} different)`);
  const once = planDay('2027-01-05', {mode: 'once', windows: KOFI_WINDOWS});
  assert.equal(once.length, 1);
  assert.ok(once[0].minute >= 660 && once[0].minute < 780);
  assert.deepEqual(planDay('2027-01-05', {mode: 'off', windows: KOFI_WINDOWS}), []);
});

test('ko-fi posts: the hours the account\'s posts do best come up more often, when there are enough posts to tell', () => {
  const post = (hour, likes) => ({post: {record: {createdAt: new Date(pacificTime('2027-01-04', hour * 60 + 5) * 1000).toISOString()}, likeCount: likes}});
  assert.equal(engagementByHour([post(12, 9), post(11, 1)]), null, 'too few to tell');
  const feed = [...Array(8)].map(() => post(12, 30)).concat([...Array(8)].map(() => post(11, 2)));
  const weights = engagementByHour(feed);
  assert.equal(weights[12], 2);
  assert.ok(weights[11] < 0.2);
  const count = {11: 0, 12: 0};
  for (let d = 1; d <= 28; d++) for (const m of [1, 2, 3]) {
    const [a] = planDay(`2027-0${m}-${String(d).padStart(2, '0')}`, {mode: 'twice', windows: KOFI_WINDOWS}, weights);
    count[Math.floor(a.minute / 60)]++;
  }
  assert.ok(count[12] > count[11] * 1.6, JSON.stringify(count));
  assert.ok(count[11] > 0, 'still varies');
});

test('ko-fi posts: Review\'s settings are checked, never morning or night', () => {
  assert.equal(kofiProblem({mode: 'twice', windows: KOFI_WINDOWS}), null);
  assert.equal(kofiProblem({mode: 'once', windows: [[600, 660], [960, 1080]]}), null);
  assert.match(kofiProblem({mode: 'always', windows: KOFI_WINDOWS}), /off, once a day or twice a day/);
  assert.match(kofiProblem({mode: 'twice', windows: [[480, 600], [960, 1080]]}), /between 10 AM and 7 PM/);
  assert.match(kofiProblem({mode: 'twice', windows: [[660, 780], [1080, 1260]]}), /between 10 AM and 7 PM/);
  assert.match(kofiProblem({mode: 'twice', windows: [[660, 670], [960, 1080]]}), /at least 30 minutes/);
  assert.match(kofiProblem({mode: 'twice', windows: [[660, 780], [720, 840]]}), /4 hours apart/);
  assert.match(kofiProblem({mode: 'twice', windows: [[960, 1080], [660, 780]]}), /later/);
  assert.deepEqual(kofiSettings('{"mode":"weird"}'), {mode: 'off', windows: KOFI_WINDOWS});
  assert.deepEqual(kofiSettings(null).mode, 'off', 'off until the owner turns it on');
});

test('ko-fi posts: Pacific time, through both daylight-saving changes', () => {
  for (const day of ['2026-03-07', '2026-03-08', '2026-03-09', '2026-10-31', '2026-11-01', '2026-11-02', '2027-07-04'])
    for (const minute of [600, 660, 779, 960, 1139]) assert.deepEqual(pacific(pacificTime(day, minute)), {day, minute}, `${day} ${minute}`);
  assert.equal(clockText(660), '11 AM');
  assert.equal(clockText(1012), '4:52 PM');
});

test('ko-fi posts: never the same wording twice in a day, nor within 2 weeks while the pool lasts', () => {
  const pool = ['a', 'b', 'c'];
  for (let i = 0; i < 50; i++) assert.equal(pickText(['a'], ['b'], Math.random, pool), 'c');
  assert.equal(pickText(['a', 'b', 'c'], ['a'], () => 0, pool), 'b', 'when all were used recently, any but today\'s');
});

test('ko-fi posts: the full Ko-fi address as a link and a card with Ko-fi\'s title, description and picture', async () => {
  const text = kofiText(KOFI_POOL[0]), thumb = {$type: 'blob', ref: {$link: 'bafkreikofi'}};
  const r = kofiRecord({text, title: 'Support YourPage ❤️', description: 'Become a supporter of YourPage today!', thumb, createdAt: '2027-01-05T19:00:00.000Z'});
  const [facet] = r.facets;
  assert.equal(Buffer.from(enc.encode(text).slice(facet.index.byteStart, facet.index.byteEnd)).toString(), KOFI_URL);
  assert.deepEqual(facet.features, [{$type: 'app.bsky.richtext.facet#link', uri: KOFI_URL}]);
  assert.deepEqual(r.embed, {$type: 'app.bsky.embed.external', external: {uri: KOFI_URL, title: 'Support YourPage ❤️',
    description: 'Become a supporter of YourPage today!', thumb}});
  assert.deepEqual(r.langs, ['en']);
  // The card, read like the Bluesky app reads it: Bluesky's card service, then its copy of the picture.
  const asked = [];
  const cardyb = async url => {
    asked.push(url);
    if (url.startsWith(CARDYB)) return Response.json({error: '', title: 'Support YourPage ❤️', description: 'Become a supporter of YourPage today!',
      image: 'https://cardyb.bsky.app/v1/image?url=https%3A%2F%2Fstorage.ko-fi.com%2Fcover.jpg'});
    return new Response(new Uint8Array([255, 216, 255, 224]), {headers: {'Content-Type': 'image/jpeg'}});
  };
  const card = await kofiCard(cardyb);
  assert.equal(asked[0], `${CARDYB}?url=${encodeURIComponent(KOFI_URL)}`);
  assert.equal(card.title, 'Support YourPage ❤️');
  assert.equal(card.image.type, 'image/jpeg');
  assert.deepEqual(await kofiCard(async () => { throw new Error('down'); }), {...KOFI_CARD_FALLBACK, image: null}, 'plain words when it\'s down');
  const elsewhere = [];
  const odd = await kofiCard(async url => { elsewhere.push(url); return Response.json({title: 'T', description: 'D', image: 'https://evil.example/x.jpg'}); });
  assert.equal(odd.image, null);
  assert.equal(elsewhere.length, 1, 'a picture from anywhere but the card service is never fetched');
});

test('language posts: the story page\'s own Claude label, the language\'s page, and always within Bluesky\'s limit', () => {
  const files = {es: 'public/i18n/es.json', pt: 'public/i18n/pt-BR.json', zh: 'public/i18n/zh-Hans.json'};
  for (const lang of LANG_POSTS)
    assert.equal(LANG_LABELS[lang], JSON.parse(read(files[lang])).strings['Translated by Claude (an AI) from the English original.'], lang);
  assert.deepEqual(LANG_POSTS, ['es', 'pt', 'zh']);
  const url = langUrl(BASE, 42, 'es');
  assert.equal(url, 'https://larkpointnews.com/story/42?lang=es');
  assert.equal(langPostText('Sube el salario mínimo', url, 'es'),
    'Sube el salario mínimo\n\nTraducido por Claude (una IA) del original en inglés.\nlarkpointnews.com/story/42?lang=es');
  const long = langPostText('Título '.repeat(80), url, 'es');
  assert.ok(graphemes(long) <= BSKY_LIMIT);
  assert.ok(long.endsWith('…\n\nTraducido por Claude (una IA) del original en inglés.\nlarkpointnews.com/story/42?lang=es'));
  // The page in that language for this visit, without changing the reader's own choice (public/i18n.js).
  const i18n = read('public/i18n.js');
  assert.match(i18n, /const code = linkedLanguage\(\) \|\| savedLanguage\(\);/);
  const linked = /function linkedLanguage\(\) \{[\s\S]*?\n\}/.exec(i18n)[0];
  assert.match(linked, /new URLSearchParams\(location\.search\)\.get\('lang'\)/);
  assert.doesNotMatch(linked, /localStorage/);
});

// Yesterday in Pacific time: its planned times are in the past, like the stories' (readers.js only shows what's live).
const yesterday = pacific(NOW - 86400).day;

test('ko-fi run: at the planned time, one post with the pool\'s wording, the full link and Ko-fi\'s card; the day\'s two never match', async () => {
  const {sky, run, set, rows, env} = setup();
  set(ON_KEY, NOW - 3 * 86400);
  set(KOFI_KEY, JSON.stringify({mode: 'twice', windows: KOFI_WINDOWS}));
  const [a, b] = planDay(yesterday, {mode: 'twice', windows: KOFI_WINDOWS}, null);
  const at = slot => pacificTime(yesterday, slot.minute);
  assert.equal((await run(at(a) - 120)).why, 'nothing new', 'not before its time');
  const first = await run(at(a) + 30);
  assert.equal(first.why, 'ko-fi');
  const [post] = sky.posts();
  assert.ok(KOFI_POOL.map(kofiText).includes(post.text));
  assert.equal(post.facets[0].features[0].uri, KOFI_URL);
  assert.equal(post.embed.external.uri, KOFI_URL);
  assert.equal(post.embed.external.title, 'Support YourPage ❤️');
  assert.equal(post.embed.external.thumb.ref.$link, 'bafkreithumb', 'with Ko-fi\'s picture');
  assert.equal((await run(at(a) + 90)).why, 'gap', 'one post, then the gap');
  assert.equal((await run(at(a) + 3600)).why, 'nothing new', 'never twice in a slot');
  assert.equal((await run(at(b) + 30)).why, 'ko-fi');
  const [second] = sky.posts().slice(1);
  assert.notEqual(second.text, post.text, 'the day\'s two never match');
  assert.deepEqual(rows("SELECT ref,status FROM bluesky_posts WHERE kind='about' ORDER BY ref"),
    [{ref: `kofi:${yesterday}:a`, status: 'posted'}, {ref: `kofi:${yesterday}:b`, status: 'posted'}]);
  // Review shows the day and the two posts.
  const view = await blueskyAutoView(env, at(b) + 60, {fetchFn: sky.fetchFn});
  assert.deepEqual(view.kofi.today.map(p => [p.slot, p.status]), [['a', 'posted'], ['b', 'posted']]);
  assert.equal(view.kofi.recent.length, 2);
});

test('ko-fi run: off until the owner turns it on, never after its window, and never while automatic posting is off', async () => {
  const {sky, run, set} = setup();
  const [a] = planDay(yesterday, {mode: 'twice', windows: KOFI_WINDOWS});
  const at = pacificTime(yesterday, a.minute) + 30;
  set(ON_KEY, NOW - 3 * 86400);
  assert.equal((await run(at)).why, 'nothing new', 'off by default');
  set(KOFI_KEY, JSON.stringify({mode: 'once', windows: KOFI_WINDOWS}));
  assert.equal((await run(pacificTime(yesterday, 13 * 60 + 45))).why, 'nothing new', 'too late in the day for the midday one');
  set(ON_KEY, 0);
  assert.equal((await run(at)).why, 'off');
  assert.equal(sky.posts().length, 0);
});

test('ko-fi run: a Ko-fi post and a story never collide; the story waits for the gap', async () => {
  const {sky, run, set, story} = setup();
  const [a] = planDay(yesterday, {mode: 'twice', windows: KOFI_WINDOWS});
  const at = pacificTime(yesterday, a.minute) + 30;
  set(ON_KEY, at - 3600);
  set(KOFI_KEY, JSON.stringify({mode: 'twice', windows: KOFI_WINDOWS}));
  story(S + 1, at - 60);
  assert.equal((await run(at)).why, 'ko-fi', 'the Ko-fi post first, when its time has come');
  assert.equal((await run(at + 60)).why, 'gap');
  assert.equal((await run(at + 300)).why, 'posted', 'then the story, after the gap');
  assert.match(sky.posts()[1].text, new RegExp(`larkpointnews\\.com/story/${S + 1}`));
});

test('language run: once a story\'s translations are approved, its Spanish, Portuguese and Chinese posts go out one right after another', async () => {
  const {sky, run, set, story, db, rows} = setup();
  const t = NOW - 1800;
  set(ON_KEY, t - 3600);
  assert.equal((await run(t - 600)).why, 'nothing new', 'the first run marks when language posts began');
  assert.ok(Number(db.prepare('SELECT value FROM app_state WHERE key=?').get(LANG_START_KEY).value) > 0);
  story(S + 2, t - 7200);   // published before Resume: its English post never goes out automatically
  const english = {title: `Story ${S + 2} has a headline`, summary: `The first sentence of story ${S + 2}. Then more.`, unclear: 'Unclear.', facts: null};
  const add = (lang, status, reviewed) => db.prepare(`INSERT INTO story_translations(story_id,lang,title,summary,unclear,facts,en_key,status,created_at,reviewed_at)
    VALUES(?,?,?,?,?,NULL,?,?,?,?)`).run(S + 2, lang, `${lang} titular ${S + 2}`, `${lang}: la primera frase. Luego más.`, `${lang} incierto`, englishKey(english), status, t - 300, reviewed);
  add('es', 'published', t - 200);
  add('pt', 'published', t - 190);
  add('zh', 'pending', null);
  assert.equal((await run(t)).why, 'nothing new', 'one still waits for a decision');
  db.prepare("UPDATE story_translations SET status='published',reviewed_at=? WHERE lang='zh'").run(t - 10);
  const r = await run(t + 30);
  assert.deepEqual(r, {posted: 3, why: 'languages'});
  const posts = sky.posts();
  assert.deepEqual(posts.map(p => p.langs[0]), ['es', 'pt', 'zh'], 'in that order');
  const at = sky.calls.filter(c => c.nsid === 'com.atproto.repo.createRecord').map(c => c.at);
  assert.ok(at[2] - at[0] <= 10, 'within 10 seconds');
  for (const p of posts) {
    const lang = p.langs[0];
    assert.ok(p.text.includes(LANG_LABELS[lang]), lang);
    assert.ok(p.text.endsWith(`larkpointnews.com/story/${S + 2}?lang=${lang}`), lang);
    assert.equal(p.embed.external.uri, `https://larkpointnews.com/story/${S + 2}?lang=${lang}&via=bsky`);
    assert.equal(p.embed.external.title, `${lang} titular ${S + 2}`);
  }
  assert.deepEqual(rows(`SELECT lang,status FROM bluesky_posts WHERE kind='story' AND ref='${S + 2}' ORDER BY lang`),
    [{lang: 'es', status: 'posted'}, {lang: 'pt', status: 'posted'}, {lang: 'zh', status: 'posted'}]);
  assert.equal((await run(t + 600)).why, 'nothing new', 'once each');
  // Found on the account later, the posts keep their languages: the English post is still to come, not taken.
  assert.equal(rows(`SELECT COUNT(*) AS n FROM bluesky_posts WHERE kind='story' AND ref='${S + 2}' AND lang='en'`)[0].n, 0);
});

test('language run: translations approved before language posts began never go out all at once', async () => {
  const {sky, run, set, story, db} = setup();
  const t = NOW - 1800;
  set(ON_KEY, t - 3600);
  story(S + 3, t - 7200);
  db.prepare(`INSERT INTO story_translations(story_id,lang,title,summary,unclear,facts,en_key,status,created_at,reviewed_at)
    VALUES(?,?,?,?,?,NULL,'k','published',?,?)`).run(S + 3, 'es', 'titular', 'resumen.', 'x', t - 900, t - 900);
  await run(t - 600);   // marks the start
  assert.equal((await run(t)).why, 'nothing new');
  assert.equal(sky.posts().length, 0);
});

test('ko-fi review: the settings need unlocked admin access and are checked', async () => {
  const {env, sky, db} = setup();
  const json = (body, status = 200) => Response.json(body, {status}), error = (message, status) => json({error: message}, status);
  const act = async (data, session) => {
    const res = await blueskyAutoAction(env, session, data, {json, error, ADMIN_CHECK, now: () => NOW, fetchFn: sky.fetchFn});
    return {status: res.status, body: await res.json()};
  };
  const admin = {id: 'admin-session', userId: 'owner-0123456789', admin: true};
  assert.equal((await act({action: 'kofi', mode: 'twice', windows: KOFI_WINDOWS}, {...admin, admin: false})).status, 403);
  assert.equal((await act({action: 'kofi', mode: 'twice', windows: [[480, 600], [960, 1080]]}, admin)).status, 400);
  assert.equal((await act({action: 'kofi', mode: 'once', windows: KOFI_WINDOWS}, admin)).status, 200);
  assert.deepEqual(JSON.parse(db.prepare('SELECT value FROM app_state WHERE key=?').get(KOFI_KEY).value), {mode: 'once', windows: KOFI_WINDOWS});
  const view = await blueskyAutoView(env, NOW, {fetchFn: sky.fetchFn});
  assert.equal(view.kofi.mode, 'once');
  assert.equal(view.kofi.today.length, 1);
  assert.deepEqual(view.kofi.windowText, ['11 AM to 1 PM', '4 PM to 6 PM']);
  assert.ok(view.kofi.pool >= 28);
});

test('found posts: a language post found on the account keeps its language, so the English post is never marked done', () => {
  const auto = read('blueskyauto.js');
  assert.match(auto, /const lang = hit \? \(\/\[\?&\]lang=\(es\|pt\|zh\)\(\?!\[\\w-\]\)\/\.exec\(hit\.l\)\?\.\[1\] \|\| 'en'\) : null;/);
  assert.match(auto, /lang: story \? lang : about\.lang/);
  // English retries stay English (language posts retry in their own run).
  assert.match(auto, /WHERE b\.how='auto' AND b\.kind='story' AND b\.lang='en' AND b\.status='failed'/);
});

test('ko-fi review page: the settings form, today\'s times and the language posts\' panel draw from what the server sends', async () => {
  const app = read('public/app.js');
  const source = ['bskyKofi', 'bskyLangs'].map(n => new RegExp(`\\nfunction ${n}\\([a-z]\\) \\{[\\s\\S]*?\\n\\}\\n`).exec(app)[0]).join('')
    + /\nconst KOFI_HOURS = .*;\nconst hourText = .*;\n/.exec(app)[0];
  const node = (tag, text, cls) => ({tag, text, cls, children: [], attrs: {}, hidden: false, listeners: {},
    append(...c) { this.children.push(...c.filter(Boolean)); return this; }, setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(e, f) { this.listeners[e] = f; }});
  const sent = [];
  const helpers = {el: node, block: (p, ...c) => p.append(...c.filter(Boolean)), link: (l, h) => Object.assign(node('a', l), {href: h}),
    outLink: (l, h) => Object.assign(node('a', l), {href: h}), button: (l, a, c) => Object.assign(node('button', l, c), {action: a}),
    api: async (p, b) => { sent.push([p, b]); return {}; }, notify: () => {}, render: async () => {}, plural: (n, one, many) => `${n} ${n === 1 ? one : many}`,
    BSKY_HTML_LANG: {es: 'es-US', pt: 'pt-BR', zh: 'zh-Hans'}};
  const [bskyKofi, bskyLangs] = new Function(...Object.keys(helpers), source + 'return [bskyKofi, bskyLangs];')(...Object.values(helpers));
  const k = {mode: 'twice', windows: KOFI_WINDOWS, pool: 32, weighted: true, today: [{slot: 'a', time: '12:14 PM', status: 'posted'}, {slot: 'b', time: '4:52 PM', status: null}],
    recent: [{day: '2027-01-05', text: kofiText(KOFI_POOL[0]), status: 'posted', link: 'https://bsky.app/profile/x/post/y'}]};
  const panel = bskyKofi(k);
  const all = [];
  const walk = n => { if (n && typeof n === 'object') { all.push(n); (n.children || []).forEach(walk); } };
  walk(panel);
  const words = all.map(n => typeof n.text === 'string' ? n.text : '').join(' | ');
  assert.match(words, /Today: 12:14 PM \(posted\) and 4:52 PM, leaning toward the hours your posts do best\./);
  const selects = all.filter(n => n.tag === 'select');
  assert.equal(selects.length, 5, 'how often, and two hours for each window');
  assert.deepEqual(selects.slice(1).map(s => s.attrs['aria-label']), ['First window starts', 'First window ends', 'Second window starts', 'Second window ends']);
  for (const s of selects.slice(1)) assert.deepEqual(s.children.map(o => o.value), ['600', '660', '720', '780', '840', '900', '960', '1020', '1080', '1140'], '10 AM to 7 PM');
  const [mode, a1, a2, b1, b2] = selects;
  mode.value = 'twice'; a1.value = '660'; a2.value = '780'; b1.value = '960'; b2.value = '1080';
  await all.find(n => n.tag === 'button' && n.text === 'Save Ko-fi posts').action();
  assert.deepEqual(sent, [['bluesky', {action: 'kofi', mode: 'twice', windows: [[660, 780], [960, 1080]]}]]);
  const langs = bskyLangs({waiting: 2, recent: [{lang: 'es', title: 'Sube el salario', status: 'posted', link: 'https://bsky.app/x'}]});
  const texts = []; const w2 = n => { if (n && typeof n === 'object') { texts.push(n.text); (n.children || []).forEach(w2); } }; w2(langs);
  assert.ok(texts.includes('2 stories wait for its language posts, one story per run, through the same gap as stories.'));
  assert.ok(texts.includes('Sube el salario'));
});

// ---- The weekly map post (mapposts.js, Dec 22): Sundays from 2 PM Pacific, once the owner turns it on in Review.
import {MAP_POST_KEY, mapPostWeek, mapPostDay} from '../mapposts.js';
import {MAP_TITLE, MAP_DECK} from '../public/pages.js';
// The latest Sunday before today (Pacific), so its stories are still on the site.
const lastSunday = (() => { for (let d = 1; d < 8; d++) { const day = pacific(NOW - d * 86400).day; if (new Date(day + 'T12:00:00Z').getUTCDay() === 0) return day; } })();
function mapSetup() {
  const it = setup();
  // The place lists the map matches with, from the Worker's own files.
  const picture = it.env.ASSETS.fetch;
  it.env.ASSETS = {fetch: async req => {
    const path = new URL(req.url).pathname;
    return path.startsWith('/mapdata/') ? new Response(readFileSync(new URL('public' + path, ROOT))) : picture(req);
  }};
  const {from} = mapPostWeek(lastSunday);
  const week = [['Washington, D.C.'], ['Washington, D.C.', 'Ohio'], ['Ohio'], ['Online']];
  week.forEach((where, i) => it.db.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,reviewed_at,created_at,removed,expires_at,facts)
    VALUES(?,?,?,?,?,?,?,?,?,?,0,?,?)`).run(S + 50 + i, 'Tech', `Map story ${i} has a headline`, from, 'First sentence. Then more.', 'Unclear.', '[]', 'published',
    NOW - 20 * 86400, NOW - 20 * 86400, NOW + 30 * 86400, JSON.stringify({where})));
  return it;
}

test('map post run: off until the owner turns it on; then on Sunday afternoon one post with the week\'s numbers, its busiest places and the map at that week', async () => {
  const {sky, run, set, rows} = mapSetup();
  const at = pacificTime(lastSunday, 14 * 60 + 30), week = mapPostWeek(lastSunday);
  assert.equal(mapPostDay(at), lastSunday);
  set(ON_KEY, at - 3 * 86400);
  assert.equal((await run(at)).why, 'nothing new', 'off by default');
  set(MAP_POST_KEY, JSON.stringify({on: true}));
  assert.equal((await run(pacificTime(lastSunday, 13 * 60))).why, 'nothing new', 'not before 2 PM');
  const sent = await run(at);
  assert.equal(sent.why, 'map post');
  const [post] = sky.posts();
  const url = `${BASE}/map?when=range&from=${week.from}&to=${week.to}`;
  assert.equal(post.text, 'Where the news landed this past week, from a bird\'s-eye view 🐦🗺️\n\n3 of 4 LarkPoint stories had a place on the map. ' +
    `The busiest: Ohio (2) and Washington, D.C. (2).\n\nSee them all: ${url.replace('https://', '')}`);
  assert.equal(post.facets[0].features[0].uri, url + '&via=bsky');
  assert.deepEqual([post.embed.external.title, post.embed.external.description], [MAP_TITLE, MAP_DECK]);
  assert.equal(post.embed.external.thumb.ref.$link, 'bafkreithumb', 'with the site\'s picture');
  assert.equal((await run(at + 3600)).why, 'nothing new', 'once a week');
  assert.deepEqual(rows("SELECT ref,status FROM bluesky_posts WHERE kind='about'"), [{ref: `map:${lastSunday}`, status: 'posted'}]);
});

test('map post review: the switch needs unlocked admin access; Review shows it, the next Sunday and the posts', async () => {
  const {env, sky, db} = mapSetup();
  const json = (body, status = 200) => Response.json(body, {status}), error = (message, status) => json({error: message}, status);
  const act = async (data, session) => {
    const res = await blueskyAutoAction(env, session, data, {json, error, ADMIN_CHECK, now: () => NOW, fetchFn: sky.fetchFn});
    return {status: res.status, body: await res.json()};
  };
  const admin = {id: 'admin-session', userId: 'owner-0123456789', admin: true};
  assert.equal((await act({action: 'mappost', on: true}, {...admin, admin: false})).status, 403);
  assert.equal((await act({action: 'mappost', on: 'yes'}, admin)).status, 400);
  assert.equal((await blueskyAutoView(env, NOW, {fetchFn: sky.fetchFn})).mapPost.on, false, 'off by default');
  assert.equal((await act({action: 'mappost', on: true}, admin)).status, 200);
  assert.deepEqual(JSON.parse(db.prepare('SELECT value FROM app_state WHERE key=?').get(MAP_POST_KEY).value), {on: true});
  const view = (await blueskyAutoView(env, NOW, {fetchFn: sky.fetchFn})).mapPost;
  assert.equal(view.on, true);
  assert.ok(view.next > NOW && view.next - NOW <= 7 * 86400, 'the next Sunday, 2 PM Pacific');
  assert.equal(new Date((view.next - 8 * 3600) * 1000).getUTCDay(), 0);
  assert.deepEqual(view.recent, []);
});

test('map post review page: the switch and the latest posts draw from what the server sends', async () => {
  const app = read('public/app.js');
  const source = /\nfunction bskyMapPost\([a-z]\) \{[\s\S]*?\n\}\n/.exec(app)[0];
  const node = (tag, text, cls) => ({tag, text, cls, children: [], attrs: {}, hidden: false, listeners: {},
    append(...c) { this.children.push(...c.filter(Boolean)); return this; }, setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(e, f) { this.listeners[e] = f; }});
  const sent = [];
  const helpers = {el: node, block: (p, ...c) => p.append(...c.filter(Boolean)), outLink: (l, h) => Object.assign(node('a', l), {href: h}),
    button: (l, a, c) => Object.assign(node('button', l, c), {action: a}), api: async (p, b) => { sent.push([p, b]); return {}; }, notify: () => {},
    render: async () => {}, caTime: t => `time ${t}`};
  const bskyMapPost = new Function(...Object.keys(helpers), source + 'return bskyMapPost;')(...Object.values(helpers));
  const panel = bskyMapPost({on: true, next: 1798495200, recent: [{day: '2026-12-27', text: 'Where the news landed this past week…', status: 'posted', link: 'https://bsky.app/x'}]});
  const all = [];
  const walk = n => { if (n && typeof n === 'object') { all.push(n); (n.children || []).forEach(walk); } };
  walk(panel);
  const words = all.map(n => typeof n.text === 'string' ? n.text : '').join(' | ');
  assert.match(words, /On\. Next: time 1798495200\./);
  assert.match(words, /2026-12-27 · posted/);
  const pick = all.find(n => n.tag === 'select');
  pick.value = 'off';
  await all.find(n => n.tag === 'button' && n.text === 'Save the map post').action();
  assert.deepEqual(sent, [['bluesky', {action: 'mappost', on: false}]]);
});

// ---- Membership posts (memberposts.js).
test('membership posts: five, in the owner\'s order, each fitting with its link, and honest about what isn\'t built yet', () => {
  assert.equal(MEMBER_POSTS.length, 5);
  const texts = MEMBER_POSTS.map(p => memberText(p, BASE));
  for (const t of texts) {
    assert.ok(graphemes(t) <= BSKY_LIMIT, `${graphemes(t)} characters: ${t.slice(0, 40)}`);
    assert.ok(t.endsWith('\n\nlarkpointnews.com/#support'), 'each leads to the tiers');
  }
  assert.match(texts[0], /^LarkPoint memberships are here 🐦🚀/);
  assert.match(texts[1], /^Pick your craft ✈️/);
  assert.match(texts[2], /^A promise about LarkPoint memberships:/);
  assert.match(texts[3], /rainbow macaw that dances by your name/);
  assert.match(texts[4], /Bronze Duck/);
  // The $50 tier has everything in the cheaper ones, so its post can't say it does nothing else.
  assert.doesNotMatch(texts[3], /doesn't do anything/);
  // Every tier's perks are built, so nothing is "coming soon" here or on the support page.
  assert.match(texts[1], /Falcon-15 Orbiter: the Flight Log\nEagle-20 Starship: topic votes\n/);
  for (const text of texts) assert.doesNotMatch(text, /coming soon/i);
});
test('ko-fi posts: nothing in the pool that memberships made untrue', () => {
  for (const p of KOFI_POOL) assert.doesNotMatch(p, /no perks|no subscription|never changes (?:our coverage|what LarkPoint covers)|same free LarkPoint/i, p);
});
test('membership run: off until the owner turns it on; then it takes the later Ko-fi time every 3 days, in order, never an extra ask', async () => {
  const {sky, run, set, rows} = setup();
  const settings = {mode: 'twice', windows: KOFI_WINDOWS};
  set(ON_KEY, NOW - 20 * 86400);
  set(KOFI_KEY, JSON.stringify(settings));
  // Runs through a whole day, a minute after each planned time and at a few others, and returns what went out.
  const day = async back => {
    const d = pacificDay(back), before = sky.posts().length, plan = planDay(d, settings, null), why = [];
    for (const minute of [9 * 60, ...plan.map(p => p.minute + 1), 18 * 60 + 40, 21 * 60]) why.push((await run(pacificTime(d, minute))).why);
    return {d, plan, why: why.filter(w => w !== 'nothing new'), posts: sky.posts().slice(before)};
  };
  assert.deepEqual((await day(12)).why, ['ko-fi', 'ko-fi'], 'off by default');
  set(MEMBER_KEY, JSON.stringify({on: true}));
  const seen = [];
  for (let back = 11; back >= 2; back--) {
    const {plan, why, posts} = await day(back), member = (11 - back) % MEMBER_EVERY === 0;
    assert.deepEqual(why, member ? ['ko-fi', 'membership'] : ['ko-fi', 'ko-fi'], `day ${11 - back}`);
    if (!member) continue;
    assert.ok(plan[1].minute - plan[0].minute >= 4 * 60, 'at least 4 hours after the day\'s Ko-fi post');
    seen.push(posts[1].text);
    assert.equal(posts[1].facets[0].features[0].uri, 'https://larkpointnews.com/?via=bsky#support');
    assert.equal(posts[1].embed.external.title, MEMBER_CARD.title);
    assert.match(posts[1].embed.external.uri, /^https:\/\/larkpointnews\.com\/\?via=bsky#support$/);
    assert.equal(posts[1].embed.external.thumb.ref.$link, 'bafkreithumb');
  }
  assert.deepEqual(seen, MEMBER_POSTS.slice(0, 4).map(p => memberText(p, BASE)), 'the launch post first, then the others in order');
  assert.equal(rows("SELECT COUNT(*) AS n FROM bluesky_posts WHERE ref LIKE 'member:%' AND status='posted'")[0].n, 4);
});
test('membership run: with Ko-fi posts off or once a day it still goes out in the afternoon or takes that day\'s one', async () => {
  for (const [mode, why] of [['off', ['membership']], ['once', ['membership']]]) {
    const {run, set} = setup(), d = pacificDay(3), out = [];
    set(ON_KEY, NOW - 20 * 86400);
    set(KOFI_KEY, JSON.stringify({mode, windows: KOFI_WINDOWS}));
    set(MEMBER_KEY, JSON.stringify({on: true}));
    for (let minute = 9 * 60; minute <= 21 * 60; minute += 20) out.push((await run(pacificTime(d, minute))).why);
    assert.deepEqual(out.filter(w => w !== 'nothing new' && w !== 'gap'), why, mode);
  }
});
test('membership review: the switch needs unlocked admin access; Review shows the posts, and which Ko-fi time one takes', async () => {
  const {env, sky, set, db, run} = setup();
  const json = (body, status = 200) => Response.json(body, {status}), error = (message, status) => json({error: message}, status);
  const act = async (data, session) => { const res = await blueskyAutoAction(env, session, data, {json, error, ADMIN_CHECK, now: () => NOW, fetchFn: sky.fetchFn}); return res.status; };
  const admin = {id: 'admin-session', userId: 'owner-0123456789', admin: true};
  assert.equal(await act({action: 'members', on: true}, {...admin, admin: false}), 403);
  assert.equal(await act({action: 'members', on: 'yes'}, admin), 400);
  set(KOFI_KEY, JSON.stringify({mode: 'twice', windows: KOFI_WINDOWS}));
  const view = t => blueskyAutoView(env, t, {fetchFn: sky.fetchFn}), morning = pacificTime(pacific(NOW).day, 9 * 60);
  assert.deepEqual(await view(morning).then(v => [v.members.on, v.members.posts.length, v.kofi.today.some(p => p.member)]), [false, 5, false]);
  assert.equal(await act({action: 'members', on: true}, admin), 200);
  assert.deepEqual(JSON.parse(db.prepare('SELECT value FROM app_state WHERE key=?').get(MEMBER_KEY).value), {on: true});
  const on = await view(morning);
  assert.equal(on.members.next, pacific(NOW).day, 'today, if its time is still to come');
  assert.deepEqual(on.kofi.today.map(p => Boolean(p.member)), [false, true]);
  // After one has gone out, the next is 3 days later.
  const d = pacificDay(1), plan = planDay(d, {mode: 'twice', windows: KOFI_WINDOWS}, null);
  set(ON_KEY, NOW - 20 * 86400);
  assert.equal((await run(pacificTime(d, plan[1].minute + 1))).why, 'membership');
  const after = (await view(morning)).members;
  assert.deepEqual([after.recent.length, after.recent[0].status, after.next], [1, 'posted', pacific(morning + 2 * 86400).day]);
});
test('membership review page: the switch, the next day and the five posts draw from what the server sends', async () => {
  const source = /\nfunction bskyMembers\([a-z]\) \{[\s\S]*?\n\}\n/.exec(read('public/app.js'))?.[0];
  assert.ok(source, 'bskyMembers()');
  const node = (tag, text, cls) => ({tag, text, cls, children: [], listeners: {}, append(...c) { this.children.push(...c.filter(Boolean)); return this; }, setAttribute() {}, addEventListener() {}});
  const sent = [], helpers = {el: node, block: (p, ...c) => p.append(...c.filter(Boolean)), outLink: (l, h) => Object.assign(node('a', l), {href: h}),
    button: (l, a, c) => Object.assign(node('button', l, c), {action: a}), api: async (p, b) => { sent.push([p, b]); return {}; }, notify: () => {}, render: async () => {}, dateText: d => `day ${d}`};
  const panel = new Function(...Object.keys(helpers), source + 'return bskyMembers;')(...Object.values(helpers))({on: false, next: null, every: 3, posts: ['First one\n\nlink', 'Second one\n\nlink'], recent: []});
  const all = [], walk = n => { if (n && typeof n === 'object') { all.push(n); (n.children || []).forEach(walk); } };
  walk(panel);
  const words = all.map(n => typeof n.text === 'string' ? n.text : '').join(' | ');
  assert.match(words, /Off for now/);
  assert.match(words, /Publish tier/, 'it says when to turn it on');
  assert.ok(words.includes('First one') && words.includes('Second one'));
  const pick = all.find(n => n.tag === 'select');
  pick.value = 'on';
  await all.find(n => n.tag === 'button').action();
  assert.deepEqual(sent, [['bluesky', {action: 'members', on: true}]]);
});

test('membership run: turned on right after a Ko-fi post, it still waits 4 hours', async () => {
  const {run, set} = setup(), d = pacificDay(4), settings = {mode: 'twice', windows: KOFI_WINDOWS}, [, b] = planDay(d, settings, null);
  set(ON_KEY, NOW - 20 * 86400);
  set(KOFI_KEY, JSON.stringify(settings));
  assert.equal((await run(pacificTime(d, b.minute + 1))).why, 'ko-fi');
  set(MEMBER_KEY, JSON.stringify({on: true}));
  assert.equal((await run(pacificTime(d, Math.min(b.minute + 20, b.end)))).why, 'nothing new', 'not on top of it');
  const next = pacificDay(3), plan = planDay(next, settings, null);
  assert.equal((await run(pacificTime(next, plan[1].minute + 1))).why, 'membership', 'the next day instead');
});
