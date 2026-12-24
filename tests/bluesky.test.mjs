// Review → Post to Bluesky (bluesky.js): the words of each post (Bluesky's 300-grapheme limit, the right language, the
// right story's link), the marks the owner makes with one tap, and that Post to X is left exactly as it was.
// The database is an in-memory copy with every migration applied, like tests/manual.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {BSKY_LIMIT, BSKY_INTENT, BSKY_LANGS, STORY_LANGS, STORY_DAYS, LOG_DAYS, graphemes, fit, storyUrl, shownUrl, storyPostText,
  blueskyView, blueskyAction, blueskyCleanup} from '../bluesky.js';
import {X_DRAFTS, X_DRAFT_LANGS, xDraftShown, xDraftMark} from '../xdrafts.js';
import {YEAR_REVEAL} from '../public/pages.js';

const ROOT = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, ROOT), 'utf8');
const ADMIN_CHECK = /const ADMIN_CHECK = '([^']+)'/.exec(read('worker.js'))[1];
const BASE = 'https://larkpointnews.com';
const LANGS = BSKY_LANGS.map(([code]) => code);
const REAL = Math.floor(Date.now() / 1000);

// ---- Which language a text is written in: its own letters and short everyday words. Brand names and links don't count.
const HINTS = {
  en: {words: ['the', 'and', 'our', 'your', 'is', 'are', 'of', 'to', 'for', 'with', 'now', 'you', 'just', 'that', 'what', 'we',
    'more', 'new', 'every', 'before', 'thank', 'read', 'news', 'from', 'in', 'on', 'at', 'it', 'big', 'see'], letters: ''},
  es: {words: ['el', 'los', 'las', 'del', 'y', 'un', 'una', 'tu', 'nuestro', 'nuestra', 'nuestros', 'ya', 'es', 'más', 'solo', 'qué',
    'gracias', 'desde', 'aquí', 'noticias', 'idioma', 'también', 'muchos', 'nos', 'vemos', 'lee', 'elige', 'cualquier', 'leemos'], letters: 'ñ¿¡'},
  pt: {words: ['os', 'do', 'da', 'dos', 'das', 'e', 'em', 'um', 'uma', 'você', 'é', 'mais', 'só', 'já', 'nosso', 'nossa', 'nossos',
    'obrigado', 'até', 'notícias', 'também', 'muitos', 'leia', 'escolha', 'qualquer', 'lemos', 'agora', 'sua', 'fala', 'vem'], letters: 'ãõçêôà'},
};
function language(text) {
  const plain = String(text).replace(/\b[\w.-]+\.com\S*/g, ' ').replace(/LarkPoint|Español|Português \(Brasil\)|中文 ?[（(]简体[）)]/g, ' ');
  const han = (plain.match(/\p{Script=Han}/gu) || []).length, latin = (plain.match(/\p{Script=Latin}/gu) || []).length;
  if (han > latin) return 'zh';
  const words = plain.toLowerCase().match(/\p{L}+/gu) || [];
  const score = Object.fromEntries(Object.entries(HINTS).map(([lang, {words: list, letters}]) =>
    [lang, words.filter(w => list.includes(w)).length + 2 * [...plain.toLowerCase()].filter(ch => letters.includes(ch)).length]));
  const best = Object.entries(score).sort((a, b) => b[1] - a[1]);
  return best[0][1] > best[1][1] ? best[0][0] : 'unsure';
}

test('bluesky: the language check itself tells the four languages apart', () => {
  assert.equal(language('Our news drafts get a human check before they go live.'), 'en');
  assert.equal(language('Nuestros borradores de noticias pasan por una revisión humana antes de publicarse.'), 'es');
  assert.equal(language('Nossos rascunhos de notícias passam por uma revisão humana antes de ir ao ar.'), 'pt');
  assert.equal(language('我们的新闻草稿在上线前都会经过人工审核。'), 'zh');
  assert.equal(language('LarkPoint larkpointnews.com'), 'unsure');
});

test('bluesky: counts what a reader sees as one character, and cuts text at a word', () => {
  assert.equal(BSKY_LIMIT, 300);
  assert.equal(graphemes('abc'), 3);
  assert.equal(graphemes('🪶'), 1);
  const cp = (...points) => String.fromCodePoint(...points);   // built from code points, so no invisible characters in this file
  assert.equal(graphemes(cp(0x1F469, 0x200D, 0x1F469, 0x200D, 0x1F467)), 1);   // one family emoji made of 5 code points
  assert.equal(graphemes(cp(0x1F1FA, 0x1F1F8)), 1);   // a flag is 2 code points
  assert.equal(graphemes('羽毛年鉴'), 4);
  assert.equal(graphemes('e' + cp(0x301)), 1);         // e + a combining accent
  assert.equal(fit('short text', 50), 'short text');
  assert.equal(fit('one two three four five six', 15), 'one two three…');
  assert.ok(graphemes(fit('一'.repeat(400), 120)) <= 120);
  assert.equal(fit('  spaced\n\nout  ', 20), 'spaced out');
});

test('bluesky: a story post is its headline, first sentence and link, within 300 graphemes', () => {
  const url = storyUrl(BASE, 4321);
  assert.equal(url, 'https://larkpointnews.com/story/4321');
  const text = storyPostText({title: 'City library adds late-night hours', summary: 'The library said Monday it will stay open until 11 p.m. on weekdays. More details came later.'}, url);
  assert.equal(text, 'City library adds late-night hours\n\nThe library said Monday it will stay open until 11 p.m. on weekdays.\n\nlarkpointnews.com/story/4321');
  assert.equal(shownUrl(url), 'larkpointnews.com/story/4321');
  // Long headlines and summaries, emoji and Chinese all stay within the limit, and the link always comes last, whole.
  const long = 'Lawmakers approve a sweeping change to the state budget after weeks of talks '.repeat(5);
  for (const story of [{title: long, summary: long}, {title: 'Short', summary: long}, {title: long, summary: ''}, {title: '', summary: long},
    {title: '🪶'.repeat(320), summary: '🌎 '.repeat(200)}, {title: '加州'.repeat(200), summary: '法院。'.repeat(150)}, {title: '', summary: ''}]) {
    const post = storyPostText(story, url);
    assert.ok(graphemes(post) <= BSKY_LIMIT, `${graphemes(post)} graphemes: ${post.slice(0, 40)}`);
    assert.ok(post.endsWith('\n\n' + shownUrl(url)));
    assert.equal(post.split('story/4321').length, 2);
  }
});

test('bluesky: one-tap story posts are in English, as TRANSLATING.md says; approved translations get their own automatic posts', () => {
  assert.deepEqual(STORY_LANGS, ['en']);
  assert.match(read('TRANSLATING.md'), /Still English for now: [\s\S]*?the posts about stories on X\./);
  assert.match(read('TRANSLATING.md'), /its Spanish,\s+Portuguese and Chinese posts go out too/);
});

test('bluesky: every post about LarkPoint fits Bluesky, in each language, and is written in that language', () => {
  assert.deepEqual(LANGS, ['en', 'es', 'pt', 'zh']);
  assert.deepEqual(BSKY_LANGS, X_DRAFT_LANGS);
  for (const post of X_DRAFTS) for (const lang of LANGS) {
    const text = post[lang];
    assert.ok(graphemes(text) <= BSKY_LIMIT, `${post.id} ${lang} is ${graphemes(text)} graphemes`);
    assert.equal(language(text), lang, `${post.id} ${lang} reads as ${language(text)}: ${text}`);
  }
});

test('bluesky: the compose link is Bluesky\'s own, and the app fills it with the text as it is', () => {
  assert.equal(BSKY_INTENT, 'https://bsky.app/intent/compose?text=');
  const app = read('public/app.js');
  assert.ok(app.includes(`const BSKY_INTENT = '${BSKY_INTENT}';`));
  assert.ok(app.includes('go.href = BSKY_INTENT + encodeURIComponent(box.value.trim());'));
  assert.ok(app.includes(`const BSKY_LIMIT = ${BSKY_LIMIT};`));
});

// ---- The database: a copy with every migration applied, and a small stand-in for D1.
function database() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec('DELETE FROM stories');
  db.exec(`INSERT INTO users(id,username,salt,verifier) VALUES('owner-0123456789','deskowner','s','v');
    INSERT INTO sessions(id,user_id,expires,admin_until) VALUES('admin-session','owner-0123456789',unixepoch()+3600,unixepoch()+600),
      ('locked-session','owner-0123456789',unixepoch()+3600,0);`);
  return db;
}
function d1(db) {
  const plain = r => r ? {...r} : null;
  const stmt = (sql, args = []) => ({sql, args, bind: (...a) => stmt(sql, a),
    first: async () => plain(db.prepare(sql).get(...args)),
    all: async () => ({results: db.prepare(sql).all(...args).map(plain)}),
    run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  return {prepare: sql => stmt(sql), batch: async list => list.map(s => ({results: db.prepare(s.sql).all(...s.args).map(plain)}))};
}
let nextId = 100;
function story(db, {reviewed = REAL - 3600, status = 'published', expires = REAL + 30 * 86400, removed = 0, title} = {}) {
  const id = nextId++;
  db.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,reviewed_at,created_at,removed,expires_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, 'Tech', title || `Story number ${id} gets a headline`, '2026-12-14',
    `The first sentence of story ${id} is right here. A second one follows.`, 'Unclear.', '[]', status, reviewed, reviewed, removed, expires);
  return id;
}
const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
const error = (message, status) => json({error: message}, status);
const ADMIN = {id: 'admin-session', userId: 'owner-0123456789', admin: true};
function setup() {
  const db = database();
  const env = {DB: d1(db), BLUESKY_IDENTIFIER: 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa'};
  const act = async (data, session = ADMIN, t = REAL) => {
    const res = await blueskyAction(env, session, data, {json, error, ADMIN_CHECK, now: () => t, base: BASE});
    return {status: res.status, body: await res.json()};
  };
  const rows = () => db.prepare('SELECT kind,ref,lang,title,text,status,how FROM bluesky_posts ORDER BY id').all().map(r => ({...r}));
  return {db, env, act, rows};
}

test('bluesky: Review lists new stories (newest first) with posts that link to that same story', async () => {
  const {db, env} = setup();
  const old = story(db, {reviewed: REAL - (STORY_DAYS * 86400 + 60)});
  const a = story(db, {reviewed: REAL - 7200, title: 'Older of the two'});
  const b = story(db, {reviewed: REAL - 600, title: 'Newer of the two'});
  story(db, {status: 'pending'});
  story(db, {removed: 1});
  story(db, {expires: REAL - 60});
  const view = await blueskyView(env, {base: BASE, t: REAL});
  assert.deepEqual(view.stories.map(s => s.id), [b, a]);
  assert.ok(!view.stories.some(s => s.id === old));
  for (const s of view.stories) {
    assert.equal(s.url, `${BASE}/story/${s.id}`);
    assert.equal(s.lang, 'en');
    assert.ok(s.text.startsWith(s.title + '\n\n'));
    assert.ok(s.text.includes(`story ${s.id} is right here`));
    assert.ok(s.text.endsWith('\n\n' + shownUrl(s.url)));
    assert.ok(s.text.endsWith(`\n\nlarkpointnews.com/story/${s.id}`));
    assert.ok(graphemes(s.text) <= BSKY_LIMIT);
  }
  assert.equal(view.profile, 'https://bsky.app/profile/did:plc:aaaaaaaaaaaaaaaaaaaaaaaa');
  assert.equal((await blueskyView({DB: env.DB}, {base: BASE, t: REAL})).profile, null);
  // Posts about LarkPoint: the ones shown now, each language with no Bluesky mark yet.
  assert.deepEqual(view.about.posts.map(p => p.id), X_DRAFTS.filter(p => xDraftShown(p, REAL)).map(p => p.id));
  for (const p of view.about.posts) assert.deepEqual(p.marks, {en: null, es: null, pt: null, zh: null});
  assert.deepEqual(view.log, []);
});

test('bluesky: marking a story posted takes it off the list and logs it once', async () => {
  const {db, env, act, rows} = setup();
  const id = story(db);
  const ok = await act({action: 'posted', kind: 'story', ref: String(id), lang: 'en', text: '  Edited text  '});
  assert.equal(ok.status, 200);
  assert.deepEqual(rows(), [{kind: 'story', ref: String(id), lang: 'en', title: `Story number ${id} gets a headline`, text: 'Edited text', status: 'posted', how: 'tap'}]);
  const view = await blueskyView(env, {base: BASE, t: REAL});
  assert.deepEqual(view.stories, []);
  assert.equal(view.log.length, 1);
  assert.equal(view.log[0].url, `${BASE}/story/${id}`);
  // A second mark can't add a second row (the unique index), and says why.
  const again = await act({action: 'posted', kind: 'story', ref: id, lang: 'en'});
  assert.equal(again.status, 409);
  assert.equal(rows().length, 1);
  assert.throws(() => db.prepare("INSERT INTO bluesky_posts(kind,ref,lang,status,how,created_at) VALUES('story',?,'en','posted','auto',1)").run(String(id)),
    /UNIQUE constraint failed/);
  // Undo puts it back on the list.
  assert.equal((await act({action: 'undo', kind: 'story', ref: id, lang: 'en'})).status, 200);
  assert.deepEqual(rows(), []);
  assert.deepEqual((await blueskyView(env, {base: BASE, t: REAL})).stories.map(s => s.id), [id]);
});

test('bluesky: skipped and failed posts can still be posted; posted and in-flight ones can\'t be marked again', async () => {
  const {db, act, rows} = setup();
  const id = story(db);
  assert.equal((await act({action: 'skip', kind: 'story', ref: id, lang: 'en'})).status, 200);
  assert.equal(rows()[0].status, 'skipped');
  assert.equal((await act({action: 'posted', kind: 'story', ref: id, lang: 'en'})).status, 200);
  assert.equal(rows()[0].status, 'posted');
  // Automatic rows: a failed one can be posted by hand; one being sent or already posted can't be touched or undone.
  const auto = (status) => { const s = story(db); db.prepare("INSERT INTO bluesky_posts(kind,ref,lang,status,how,created_at,error) VALUES('story',?,'en',?,'auto',?,'x')").run(String(s), status, REAL); return s; };
  const failed = auto('failed'), sending = auto('sending'), posted = auto('posted');
  assert.equal((await act({action: 'posted', kind: 'story', ref: failed, lang: 'en'})).status, 200);
  assert.deepEqual({...db.prepare('SELECT status,how,error FROM bluesky_posts WHERE ref=?').get(String(failed))}, {status: 'posted', how: 'tap', error: null});
  const busy = await act({action: 'posted', kind: 'story', ref: sending, lang: 'en'});
  assert.equal(busy.status, 409);
  assert.match(busy.body.error, /being posted automatically/);
  assert.match((await act({action: 'skip', kind: 'story', ref: posted, lang: 'en'})).body.error, /already posted automatically/);
  const undo = await act({action: 'undo', kind: 'story', ref: posted, lang: 'en'});
  assert.equal(undo.status, 409);
  assert.match(undo.body.error, /Only marks made here can be undone/);
  assert.equal(db.prepare('SELECT status FROM bluesky_posts WHERE ref=?').get(String(posted)).status, 'posted');
  // A story posted some other way and found on LarkPoint's Bluesky account counts as posted too.
  const found = story(db);
  db.prepare("INSERT INTO bluesky_posts(kind,ref,lang,status,how,created_at) VALUES('story',?,'en','posted','found',?)").run(String(found), REAL);
  assert.match((await act({action: 'posted', kind: 'story', ref: found, lang: 'en'})).body.error, /already on LarkPoint's Bluesky account/);
  assert.equal((await act({action: 'undo', kind: 'story', ref: found, lang: 'en'})).status, 409);
  assert.throws(() => db.prepare("INSERT INTO bluesky_posts(kind,ref,lang,status,how,created_at) VALUES('story','1','en','posted','robot',1)").run(), /CHECK constraint failed/);
});

test('bluesky: only a story still on the site, in English, and only listed posts about LarkPoint can be marked', async () => {
  const {db, act, rows} = setup();
  const id = story(db), gone = story(db, {removed: 1}), draft = story(db, {status: 'pending'});
  for (const lang of ['es', 'pt', 'zh', 'fr', undefined]) assert.equal((await act({action: 'posted', kind: 'story', ref: id, lang})).status, 400, String(lang));
  assert.equal((await act({action: 'posted', kind: 'story', ref: gone, lang: 'en'})).status, 400);
  assert.equal((await act({action: 'posted', kind: 'story', ref: draft, lang: 'en'})).status, 400);
  assert.equal((await act({action: 'posted', kind: 'story', ref: 'x1', lang: 'en'})).status, 400);
  assert.equal((await act({action: 'post', kind: 'story', ref: id, lang: 'en'})).status, 400);
  assert.equal((await act({action: 'posted', kind: 'about', ref: 'no-such-post', lang: 'en'})).status, 400);
  // A post about something that isn't live yet (Year in Feathers before its day) can't be marked before then.
  const later = X_DRAFTS.find(p => p.from === YEAR_REVEAL);
  assert.equal((await act({action: 'posted', kind: 'about', ref: later.id, lang: 'es'}, ADMIN, YEAR_REVEAL - 60)).status, 400);
  assert.equal((await act({action: 'posted', kind: 'about', ref: later.id, lang: 'es'}, ADMIN, YEAR_REVEAL + 60)).status, 200);
  assert.deepEqual(rows().map(r => [r.kind, r.ref, r.lang, r.text]), [['about', later.id, 'es', later.es]]);
});

test('bluesky: posts about LarkPoint are marked per language, apart from X', async () => {
  const {db, env, act, rows} = setup();
  const post = X_DRAFTS.find(p => xDraftShown(p, REAL));
  assert.equal((await act({action: 'posted', kind: 'about', ref: post.id, lang: 'zh'})).status, 200);
  assert.deepEqual(rows(), [{kind: 'about', ref: post.id, lang: 'zh', title: post.topic, text: post.zh, status: 'posted', how: 'tap'}]);
  const view = await blueskyView(env, {base: BASE, t: REAL});
  const shown = view.about.posts.find(p => p.id === post.id);
  assert.equal(shown.marks.zh.status, 'posted');
  assert.equal(shown.marks.en, null);
  assert.equal(shown.texts.zh, post.zh);
  // Nothing was marked for X, and marking it on X doesn't mark it for Bluesky.
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_state WHERE key LIKE 'xdraft:%'").get().n, 0);
  const res = await xDraftMark(env, ADMIN, {action: 'posted', id: post.id, lang: 'en'}, {json, error, ADMIN_CHECK, now: () => REAL});
  assert.equal(res.status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_state WHERE key LIKE 'xdraft:%'").get().n, 1);
  assert.equal(rows().length, 1);
  assert.equal((await blueskyView(env, {base: BASE, t: REAL})).about.posts.find(p => p.id === post.id).marks.en, null);
  // Undo takes only the Bluesky mark off.
  assert.equal((await act({action: 'undo', kind: 'about', ref: post.id, lang: 'zh'})).status, 200);
  assert.deepEqual(rows(), []);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_state WHERE key LIKE 'xdraft:%'").get().n, 1);
});

test('bluesky: marks need unlocked admin access, checked in the same statement', async () => {
  const {db, act, rows} = setup();
  const id = story(db);
  assert.equal((await act({action: 'posted', kind: 'story', ref: id, lang: 'en'}, {id: 'admin-session', userId: 'owner-0123456789', admin: false})).status, 403);
  assert.equal((await act({action: 'posted', kind: 'story', ref: id, lang: 'en'}, null)).status, 403);
  // The session looked unlocked when the request came in, but its admin access has ended in the database.
  const stale = {id: 'locked-session', userId: 'owner-0123456789', admin: true};
  const res = await act({action: 'posted', kind: 'story', ref: id, lang: 'en'}, stale);
  assert.equal(res.status, 403);
  assert.match(res.body.error, /Admin access ended/);
  assert.deepEqual(rows(), []);
  await act({action: 'posted', kind: 'story', ref: id, lang: 'en'});
  assert.equal((await act({action: 'undo', kind: 'story', ref: id, lang: 'en'}, stale)).status, 403);
  assert.equal(rows().length, 1);
  assert.ok(read('worker.js').includes("if(path==='/api/bluesky') return (AUTO_ACTIONS.includes(data.action) ? blueskyAutoAction : blueskyAction)(env,session,data,{json,error,ADMIN_CHECK,now,base:siteBase(env,new URL(req.url))});"));
  assert.ok(read('worker.js').includes("'/api/bluesky':'POST'"));
});

test('bluesky: the log is newest first, and the daily cleanup deletes rows older than 90 days', async () => {
  const {db, env} = setup();
  const add = (ref, created) => db.prepare("INSERT INTO bluesky_posts(kind,ref,lang,title,status,how,created_at) VALUES('story',?,'en',?,'posted','tap',?)")
    .run(ref, 'Title ' + ref, created);
  add('1', REAL - LOG_DAYS * 86400 - 3600);
  add('2', REAL - 86400);
  add('3', REAL - 60);
  assert.deepEqual((await blueskyView(env, {base: BASE, t: REAL})).log.map(r => r.ref), ['3', '2', '1']);
  await blueskyCleanup(env.DB).run();
  assert.deepEqual((await blueskyView(env, {base: BASE, t: REAL})).log.map(r => r.ref), ['3', '2']);
  assert.match(read('worker.js'), /errorCleanup\(env\.DB\)\.run\(\),\n {6}blueskyCleanup\(env\.DB\)\.run\(\)\]\)\.catch\(log\)\);/);
});

test('bluesky: Post to X is left exactly as it was', () => {
  const app = read('public/app.js');
  // Review → Slides (tests/carousel.test.mjs) follows the Bluesky page and has its own checks.
  const start = app.indexOf('// Review → Post to X:'), mid = app.indexOf('// Review → Post to Bluesky'), end = app.indexOf('// Review → Slides');
  assert.ok(start > 0 && mid > start && end > mid);
  const x = app.slice(start, mid), bsky = app.slice(mid, end);
  // The X cards: no Bluesky in them, and "Already posted" where the owner's script presses it.
  assert.doesNotMatch(x, /bsky|bluesky/i);
  assert.equal(x.split("'Already posted'").length - 1, 2);
  assert.ok(x.includes("button('Already posted',() => mark('posted'),'textbtn')"));
  assert.ok(x.includes("el('article',null,'panel xpost')"));
  // The Bluesky page has its own words and classes, so nothing on it looks like an X card.
  assert.doesNotMatch(bsky, /Already posted|\bxpost\b|'xdraft|X_INTENT|api\('x(post|draft)'/);
  assert.ok(app.includes("['x','Post to X'],['bluesky','Post to Bluesky'],"));
  assert.match(read('worker.js'), /if\(area==='x'\) return json\(\{area,counts,total:0,\.\.\.await xQueue\(env\),drafts:await xDraftsView\(env\.DB,now\(\)\)\}\);/);
  // One-tap posting signs in to nothing: only automatic posting (blueskyauto.js) talks to Bluesky.
  assert.doesNotMatch(read('bluesky.js'), /createSession|BLUESKY_APP_PASSWORD|fetch\(/);
});
