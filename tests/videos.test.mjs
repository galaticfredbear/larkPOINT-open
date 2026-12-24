// Source videos for Shorts: the shared rules (videos.js), Review >
// Videos (videoreview.js) against an in-memory copy of the real database, and the page's player (public/app.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {youtubeId, titleProblems, sameChannel, draftVideo, uncitedVideo, judgeVideo, parseVideo, videoJson, embedAddress, VIDEO_ORIGIN} from '../videos.js';
import {videosArea, videoAdmin, VIDEOS_WAITING} from '../videoreview.js';
import {today} from '../draftrules.js';

const ROOT = new URL('../', import.meta.url);
const ADMIN_CHECK = /const ADMIN_CHECK = '([^']+)'/.exec(readFileSync(new URL('worker.js', ROOT), 'utf8'))[1];
const ID = 'SkquhVyG1L8';

test('videos: YouTube ids from Shorts, watch, youtu.be and embed links only', () => {
  for (const url of [`https://www.youtube.com/shorts/${ID}`, `https://youtube.com/shorts/${ID}/`, `https://m.youtube.com/shorts/${ID}?feature=share`,
    `https://www.youtube.com/watch?v=${ID}&t=3`, `https://youtu.be/${ID}`, `https://www.youtube.com/embed/${ID}`, `https://www.youtube-nocookie.com/embed/${ID}`,
    `https://www.youtube.com/live/${ID}`]) assert.equal(youtubeId(url), ID, url);
  for (const url of [`http://www.youtube.com/shorts/${ID}`, `https://www.youtube.com.evil.example/shorts/${ID}`, `https://evil.example/shorts/${ID}`,
    `https://www.youtube.com/shorts/${ID}/extra`, 'https://www.youtube.com/shorts/short', `https://www.youtube.com/shorts/${ID}x`,
    `https://user:pw@www.youtube.com/shorts/${ID}`, `https://www.youtube.com:8443/shorts/${ID}`, `https://www.youtube.com/channel/${ID}`,
    'javascript:alert(1)', '', null, undefined, 42]) assert.equal(youtubeId(url), null, String(url));
});

test('videos: a title that asks, interviews or reacts is refused; plain reporting passes', () => {
  for (const t of ['Measles cases closing in on 7,000 nationwide, CDC says', 'FAA asks airlines to inspect older jets', 'Utah beats Texas Tech for the Big 12 title #shorts'])
    assert.deepEqual(titleProblems(t), [], t);
  for (const t of ['Will measles keep spreading?', 'Is this the end of Bitcoin?', 'Q&A: what the recall means', 'Q and A with the mayor',
    'AMA with our reporter', 'Interview: the MI6 chief', 'Fans react to the Fortnite concert', 'Our reaction to the jobs report', 'You asked: is it safe to fly',
    'Ask a doctor: flu shots', 'Pop quiz on the Golden Globes', '', '  '])
    assert.equal(titleProblems(t).length, 1, t);
});

test('videos: a channel matches a source only on a real name', () => {
  for (const [source, channel] of [['ABC News', 'ABC News'], ['BBC', 'BBC News'], ['NBC News', 'NBC News NOW'], ['Reuters via Yahoo Finance', 'Reuters'],
    ['The Hill', 'The Hill'], ['PBS NewsHour (AP)', 'PBS NewsHour'], ['8 News Now', '8NewsNow'], ['Space.com', 'SPACE.com'], ['Epic / Fortnite: Chapter finale', 'Fortnite'],
    ['MI6', 'MI6 - Secret Intelligence Service'], ['Associated Press', 'The Associated Press'], ['Le Monde', 'Le Monde']])
    assert.ok(sameChannel(source, channel), `${source} / ${channel}`);
  for (const [source, channel] of [['Fox News', 'Fox Business'], ['AP', 'Associated Press'], ['NBC News', 'News'], ['CBS News', 'CBS Evening News'],
    ['Reuters', 'Fan Clips'], ['ABC News', 'Australia Fans'], ['Al Jazeera', 'Middle East Eye'],
    ['', 'Reuters'], ['Reuters', ''], ['US News', 'News US']])
    assert.ok(!sameChannel(source, channel), `${source} / ${channel}`);
});

test('videos: a draft names a YouTube link and one of its own sources', () => {
  const sources = [{name: 'ABC News', url: 'https://abcnews.com/a', note: 'n'}, {name: 'Fox News', url: 'https://foxnews.com/b', note: 'n'}];
  assert.deepEqual(draftVideo(undefined, sources), {errors: [], video: null});
  assert.deepEqual(draftVideo(null, sources), {errors: [], video: null});
  assert.equal(draftVideo('https://youtu.be/' + ID, sources).errors.length, 1);
  assert.equal(draftVideo([], sources).errors.length, 1);
  assert.deepEqual(draftVideo({url: `https://www.youtube.com/shorts/${ID}`, source: ' abc news '}, sources), {errors: [], video: {id: ID, source: 'ABC News'}});
  assert.match(draftVideo({url: `https://www.youtube.com/shorts/${ID}`, source: 'CBS News'}, sources).errors.join(), /"ABC News", "Fox News"/);
  assert.equal(draftVideo({url: 'https://vimeo.com/123', source: 'ABC News'}, sources).errors.length, 1);
  assert.equal(draftVideo({url: 'nope', source: ''}, sources).errors.length, 2);
});

test('videos: an uncited offer names an outlet the story does not cite', () => {
  const sources = [{name: 'Reuters', url: 'https://reuters.com/a', note: 'n'}, {name: 'NBC News', url: 'https://nbcnews.com/b', note: 'n'}];
  const url = `https://www.youtube.com/shorts/${ID}`;
  assert.deepEqual(uncitedVideo({url, source: ' C-SPAN '}, sources), {errors: [], video: {id: ID, source: 'C-SPAN', uncited: true}});
  // One of the story's own sources, by name or by channel, is a normal offer instead.
  assert.match(uncitedVideo({url, source: 'reuters'}, sources).errors.join(), /this story's source "Reuters", so offer it without "uncited"/);
  assert.match(uncitedVideo({url, source: 'NBC News NOW'}, sources).errors.join(), /source "NBC News"/);
  assert.match(uncitedVideo({url, source: ' '}, sources).errors.join(), /name of the outlet/);
  assert.match(uncitedVideo({url: 'https://vimeo.com/1', source: 'C-SPAN'}, sources).errors.join(), /Shorts link/);
  assert.equal(uncitedVideo(null, sources).errors.length, 2);
  assert.deepEqual(uncitedVideo({url, source: 'ABC News'}, undefined).errors, []);
  // YouTube's answer still has to come from that outlet's own channel, and the mark is kept.
  const facts = {status: 200, title: 'Kennedy says he would vote to subpoena Lutnick', author_name: 'C-SPAN', width: 113, height: 200};
  assert.deepEqual(judgeVideo({id: ID, source: 'C-SPAN', uncited: true}, facts),
    {errors: [], video: {id: ID, source: 'C-SPAN', channel: 'C-SPAN', title: facts.title, uncited: true}});
  assert.match(judgeVideo({id: ID, source: 'C-SPAN', uncited: true}, {...facts, author_name: 'News Forge'}).errors.join(), /not C-SPAN's own channel/);
});

test('videos: YouTube\'s answer decides; the title and channel come from it', () => {
  const asked = {id: ID, source: 'ABC News'};
  const facts = {status: 200, title: 'Measles cases closing in on 7,000 nationwide, CDC says', author_name: 'ABC News', width: 113, height: 200};
  assert.deepEqual(judgeVideo(asked, facts), {errors: [], video: {id: ID, source: 'ABC News', channel: 'ABC News', title: facts.title}});
  assert.match(judgeVideo(asked, {status: 401}).errors[0], /turned off/);
  assert.match(judgeVideo(asked, {status: 404}).errors[0], /no such public video/);
  assert.match(judgeVideo(asked, {status: 0}).errors[0], /didn't answer/);
  assert.match(judgeVideo(asked, {...facts, width: 200, height: 113}).errors.join(), /vertical Short/);
  assert.match(judgeVideo(asked, {...facts, author_name: 'Middle East Eye'}).errors.join(), /"Middle East Eye", not ABC News's own channel/);
  assert.match(judgeVideo(asked, {...facts, title: 'Is measles back?'}).errors.join(), /asks a question/);
  assert.equal(judgeVideo(asked, {...facts, title: 'Is measles back?', author_name: 'Someone', width: 300, height: 200}).errors.length, 3);
});

test('videos: a stored video is read back clean, or not at all', () => {
  const v = {id: ID, source: 'ABC News', channel: 'ABC News', title: 'Measles cases closing in on 7,000 nationwide'};
  assert.deepEqual(parseVideo(videoJson(v)), v);
  assert.equal(videoJson(v), JSON.stringify(v));                       // a cited video is stored exactly as before
  assert.deepEqual(parseVideo(videoJson({...v, uncited: true})), {...v, uncited: true});
  assert.deepEqual(parseVideo(JSON.stringify({...v, uncited: 'yes'})), v);   // only a real true marks it uncited
  assert.deepEqual(parseVideo(videoJson({...v, uncited: false})), v);
  assert.deepEqual(parseVideo(JSON.stringify({...v, extra: 'not sent', title: 'x'.repeat(500)})), {...v, title: 'x'.repeat(200)});
  for (const bad of [null, '', 'not json', '[]', '{}', JSON.stringify({...v, id: 'bad id'}), JSON.stringify({...v, source: ''}), JSON.stringify({...v, id: '<script>'})])
    assert.equal(parseVideo(bad), null, String(bad));
  assert.equal(embedAddress(ID), `${VIDEO_ORIGIN}/embed/${ID}?autoplay=1&playsinline=1&rel=0`);
  assert.equal(VIDEO_ORIGIN, 'https://www.youtube-nocookie.com');
});

// ---- The drafts tool ---------------------------------------------------------------------------------------------
const draftDoc = video => ({batch: today(), stories: [{
  category: 'Health', title: 'Measles cases near 7,000 in the CDC\'s latest weekly count', date: today(),
  summary: 'The CDC counted 6,943 measles cases this year in its latest weekly update, up more than 900 from the week before. Most cases are in children who were not vaccinated, and health officials say the outbreaks are still growing in several states.',
  unclear: 'It is not yet clear how many of the newest cases are linked to the outbreaks in Indiana and New York.',
  sources: [{name: 'CDC', url: 'https://www.cdc.gov/measles/data-research/index.html', note: 'The weekly count of measles cases this year.'},
    {name: 'ABC News', url: 'https://abcnews.go.com/Health/measles-cases-test-story/story?id=1', note: 'The jump of more than 900 cases in one week.'}],
  ...(video === undefined ? {} : {video})}]});

// ---- Review > Videos (videoreview.js) ------------------------------------------------------------------------------
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const rows = (sql, args) => db.prepare(sql).all(...args).map(r => ({...r}));
  const run = (sql, args) => ({results: [], meta: {changes: Number(db.prepare(sql).run(...args).changes)}});
  const statement = (sql, args = []) => ({sql, args, bind: (...v) => statement(sql, v),
    first: async () => rows(sql, args)[0] ?? null, all: async () => ({results: rows(sql, args), meta: {}}), run: async () => run(sql, args)});
  return {db, prepare: sql => statement(sql), batch: async list => {
    db.exec('BEGIN');
    try { const out = list.map(s => run(s.sql, s.args)); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
  }};
}
const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
const deps = {json, error: (message, status) => json({error: message}, status), ADMIN_CHECK};
function setup() {
  const DB = fakeD1();
  // Offers that migrations added for real stories aren't part of these tests.
  DB.db.exec('DELETE FROM video_offers;');
  DB.db.exec(`INSERT INTO users(id,username,salt,verifier) VALUES('owner-0123456789','deskowner','s','v'),('reader-0123456789','reader1','s','v');
    INSERT INTO sessions(id,user_id,expires,admin_until) VALUES('admin-session','owner-0123456789',unixepoch()+3600,unixepoch()+600),
      ('locked-session','owner-0123456789',unixepoch()+3600,0);`);
  const story = (id, extra = {}) => DB.db.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,batch,created_at,reviewed_at,expires_at,removed,dedupe_key,video)
    VALUES(?,'Health',?,'2026-12-06','A summary.','Still unknown.','[]',?,'test',unixepoch(),unixepoch(),?,?,?,?)`)
    .run(id, 'Story ' + id, extra.status || 'published', extra.expires ?? Math.floor(Date.now() / 1000) + 86400, extra.removed ? 1 : 0, 'videos/' + id, extra.video ?? null);
  story(1000901); story(1000902, {video: videoJson({id: 'CCCCCCCCCCC', source: 'ABC News', channel: 'ABC News', title: 'Older clip'})});
  story(1000903, {expires: 1000}); story(1000904, {status: 'pending', video: videoJson({id: ID, source: 'ABC News', channel: 'ABC News', title: 'Draft clip'})});
  const offer = (storyId, youtube, uncited = 0) => Number(DB.db.prepare(`INSERT INTO video_offers(story_id,youtube,source,channel,title,uncited,created_at) VALUES(?,?,'ABC News','ABC News','Measles cases near 7,000',?,unixepoch()) RETURNING id`)
    .get(storyId, youtube, uncited).id);
  return {DB, env: {DB}, admin: {id: 'admin-session', userId: 'owner-0123456789', admin: true}, offer};
}
const call = async (env, session, data) => { const res = await videoAdmin(env, session, data, deps); return {status: res.status, body: await res.json()}; };
const storyVideo = (DB, id) => DB.db.prepare('SELECT video FROM stories WHERE id=?').get(id).video;

test('review videos: the migration, the waiting count and the area list', async () => {
  const {DB, env, offer} = setup();
  const a = offer(1000901, ID), b = offer(1000902, ID), c = offer(1000903, ID);
  assert.throws(() => offer(1000901, ID), /UNIQUE/);
  assert.equal(DB.db.prepare(VIDEOS_WAITING).get().n, 2);   // the offer on a story that left the site isn't counted
  const {items} = await videosArea(env);
  assert.deepEqual(items.map(i => i.id).sort(), [a, b, c].sort());
  const second = items.find(i => i.id === b);
  assert.deepEqual(second.current, {id: 'CCCCCCCCCCC', source: 'ABC News', channel: 'ABC News', title: 'Older clip'});
  assert.equal(items.find(i => i.id === c).live, false);
  assert.equal(items.find(i => i.id === a).live, true);
  assert.equal(items.find(i => i.id === a).current, null);
  assert.throws(() => DB.db.exec(`UPDATE video_offers SET status='shown' WHERE id=${a}`), /CHECK/);
  assert.throws(() => DB.db.exec(`UPDATE video_offers SET uncited=2 WHERE id=${a}`), /CHECK/);
  assert.equal(items.find(i => i.id === a).uncited, false);
});

test('review videos: an uncited offer stays marked uncited on its story, so Shorts shows "No cite found"', async () => {
  const {DB, env, admin, offer} = setup();
  const a = offer(1000901, ID, 1);
  assert.equal((await videosArea(env)).items.find(i => i.id === a).uncited, true);
  assert.equal((await call(env, admin, {action: 'add', id: a})).status, 200);
  assert.deepEqual(parseVideo(storyVideo(DB, 1000901)), {id: ID, source: 'ABC News', channel: 'ABC News', title: 'Measles cases near 7,000', uncited: true});
  assert.equal(DB.db.prepare('SELECT status FROM video_offers WHERE id=?').get(a).status, 'added');
});

test('review videos: add, dismiss and remove, each for the admin only', async () => {
  const {DB, env, admin, offer} = setup();
  const a = offer(1000901, ID), b = offer(1000902, ID), gone = offer(1000903, ID), twice = offer(1000901, 'DDDDDDDDDDD');
  assert.equal((await call(env, null, {action: 'add', id: a})).status, 401);
  assert.equal((await call(env, {...admin, admin: false}, {action: 'add', id: a})).status, 403);
  assert.equal((await call(env, admin, {action: 'publish', id: a})).status, 400);
  assert.equal((await call(env, admin, {action: 'add', id: 'x'})).status, 400);
  assert.equal((await call(env, admin, [1])).status, 400);
  // A session whose admin access ran out can't change anything, even if the page still thinks it's unlocked.
  assert.equal((await call(env, {id: 'locked-session', userId: 'owner-0123456789', admin: true}, {action: 'add', id: a})).status, 403);
  assert.equal(storyVideo(DB, 1000901), null);
  assert.equal(DB.db.prepare('SELECT status FROM video_offers WHERE id=?').get(a).status, 'pending');
  assert.deepEqual((await call(env, admin, {action: 'add', id: a})).body, {ok: true, story: 1000901});
  assert.deepEqual(parseVideo(storyVideo(DB, 1000901)), {id: ID, source: 'ABC News', channel: 'ABC News', title: 'Measles cases near 7,000'});
  assert.equal(DB.db.prepare('SELECT status FROM video_offers WHERE id=?').get(a).status, 'added');
  assert.equal((await call(env, admin, {action: 'add', id: a})).status, 409);           // already decided
  assert.equal((await call(env, admin, {action: 'add', id: gone})).status, 409);        // its story left the site
  assert.equal((await call(env, admin, {action: 'add', id: b})).status, 200);           // replaces the older video
  assert.equal(parseVideo(storyVideo(DB, 1000902)).id, ID);
  assert.equal((await call(env, admin, {action: 'dismiss', id: twice})).status, 200);
  assert.equal(DB.db.prepare('SELECT status FROM video_offers WHERE id=?').get(twice).status, 'dismissed');
  assert.equal(parseVideo(storyVideo(DB, 1000901)).id, ID);                                 // dismissing leaves the story alone
  assert.equal((await call(env, admin, {action: 'dismiss', id: twice})).status, 409);
  assert.equal((await call(env, admin, {action: 'remove', story: 1000904})).status, 200);   // a draft's video
  assert.equal(storyVideo(DB, 1000904), null);
  assert.equal((await call(env, admin, {action: 'remove', story: 1000904})).status, 409);
  assert.equal((await call(env, admin, {action: 'remove', story: 'x'})).status, 400);
  assert.equal((await call(env, {id: 'locked-session', userId: 'owner-0123456789', admin: true}, {action: 'remove', story: 1000901})).status, 409);
  assert.equal(parseVideo(storyVideo(DB, 1000901)).id, ID);
  assert.equal((await call(env, admin, {action: 'remove', story: 1000901})).status, 200);
  assert.equal(storyVideo(DB, 1000901), null);
});

// ---- The Worker and the page ---------------------------------------------------------------------------------------
test('videos: the Worker allows frames from YouTube\'s privacy-enhanced address only, and sends videos only parsed', () => {
  const worker = readFileSync(new URL('worker.js', ROOT), 'utf8');
  assert.match(worker, /'frame-src':VIDEO_ORIGIN,/);
  assert.match(worker, /'\/api\/videos':'POST'/);
  assert.match(worker, /if\(path==='\/api\/videos'\) return videoAdmin\(env,session,data,\{json,error,ADMIN_CHECK\}\);/);
  // Every place a story's video leaves the Worker goes through parseVideo. Review > Reports only learns whether there is
  // one, and Shorts (/api/feed?video=1) only asks for the stories that have one.
  assert.equal((worker.match(/s\.video\b(?! IS NOT NULL(?:\) AS has_video,|'))/g) || []).length, 3);
  assert.equal((worker.match(/s\.video\b/g) || []).length, 5);
  assert.match(worker, /if \(videos\) filter\.sql = \(filter\.sql \? filter\.sql \+ ' AND ' : ''\) \+ 's\.video IS NOT NULL';/);
  assert.match(worker, /const publicRow = \(\{terms,unclear,video,facts,\.\.\.story\}\) => \{\n  const clip = parseVideo\(video\);/);
  assert.match(worker, /video:parseVideo\(row\.video\)/);
  assert.match(worker, /video:parseVideo\(r\.video\)/);
});

test('videos: Shorts makes a player only for the video on screen, after a tap or Autoplay, following YouTube\'s rules for embedded players', () => {
  const app = readFileSync(new URL('public/app.js', ROOT), 'utf8');
  assert.equal(/const VIDEO_ORIGIN = '([^']+)'/.exec(app)[1], VIDEO_ORIGIN);
  assert.equal(/const YOUTUBE_TERMS = '([^']+)'/.exec(app)[1], 'https://www.youtube.com/t/terms');
  // One place makes a frame: startClip(), which only sync() calls.
  assert.equal((app.match(/el\('iframe'\)/g) || []).length, 1);
  assert.deepEqual(app.match(/startClip\([^)]*\)/g), ['startClip(item, v)', 'startClip(on,stories[current].video)']);
  const clip = app.slice(app.indexOf('function startClip('), app.indexOf('function endClip('));
  assert.ok(clip.includes("el('iframe')"));
  assert.match(clip, /player\.src = `\$\{VIDEO_ORIGIN\}\/embed\/\$\{encodeURIComponent\(v\.id\)\}\?autoplay=1&playsinline=1&rel=0`;/);
  assert.match(clip, /player\.referrerPolicy = 'strict-origin-when-cross-origin';/);
  assert.match(clip, /player\.title = /);
  // One player on the page at a time, for the video on screen only. It starts once all of it is on screen (YouTube's
  // minimum is more than half), after a tap on Play or with Autoplay on, and it's taken away, which stops the video,
  // once less than half of it is on screen, another video is, the tab is hidden or the reader leaves Shorts.
  const sync = app.slice(app.indexOf('  function sync() {'), app.indexOf('  const watcher = new IntersectionObserver('));
  assert.match(sync, /if \(item !== on \|\| document\.hidden \|\| \(seen\.get\(item\) \|\| 0\) < SEEN_HALF\) endClip\(item\);/);
  assert.match(sync, /\(autoplay === true \|\| once === on\) && \(seen\.get\(on\) \|\| 0\) >= SEEN_ALL\)/);
  assert.ok(Number(/const SEEN_ALL = ([\d.]+);/.exec(app)[1]) >= 0.95);
  assert.equal(Number(/const SEEN_HALF = ([\d.]+);/.exec(app)[1]), 0.5);
  assert.match(app, /document\.addEventListener\('visibilitychange',sync\);/);
  assert.match(app, /shortsClose = \(\) => \{\n    for \(const item of list\.querySelectorAll\('\.short\[data-playing\]'\)\) endClip\(item\);/);
  assert.match(app, /item\.querySelector\('\.vbox'\)\.replaceChildren\(clipCovers\.get\(item\)\);/);
  // Autoplay starts off on every visit and lives only in the page (never stored); the first Play turns it on.
  assert.match(app, /let autoplay = null, once = null;/);
  assert.match(app, /if \(autoplay === null\) \{ autoplay = true; showAuto\(\); \}/);
  // YouTube named as the source, a link to YouTube's Terms of Service, and "Your video?" for the video's owner, all
  // under the player (in the reader's interface language, through i18n.js; "YouTube" itself is never translated).
  const short = app.slice(app.indexOf('function shortItem('), app.indexOf('function fillShort('));
  assert.match(short, /el\('span',tf\('On YouTube: \{channel\}',\{channel:v\.channel \|\| v\.source\}\),'meta'\)/);
  assert.match(short, /outLink\(t\('YouTube Terms of Service'\),YOUTUBE_TERMS,'videolink'\),v\.uncited \? noCite\(story\) : owner\)/);
  assert.match(short, /button\(t\('Your video\?'\),\(\) => askRemoval\(story\),'textbtn videolink'\)/);
  assert.doesNotMatch(app, /i\.ytimg\.com|img\.youtube|youtube\.com\/iframe_api/);
  assert.doesNotMatch(app, /\bplayVideo\b|\bstopVideo\b|videoControls|enablejsapi/);
});

test('videos: the player is never under 200 x 200 pixels and nothing is drawn over it', () => {
  const css = readFileSync(new URL('public/style.css', ROOT), 'utf8');
  const box = /\.vbox\{([^}]*)\}/.exec(css)[1];
  assert.match(box, /width:max\(200px,min\(100cqw,100cqh \* 9 \/ 16\)\)/);
  assert.match(box, /height:min\(100cqh,max\(200px,100cqw \* 16 \/ 9\)\)/);
  assert.match(box, /min-height:200px/);
  assert.doesNotMatch(box, /overflow|border-radius|opacity|filter|transform|clip|position/);
  assert.match(css, /\.vbox iframe\{display:block;width:100%;height:100%;border:0\}/);
  // Nothing else goes in the player's place or on top of it: the words about the video sit under it, and the story
  // slides in beside it (the two sides scroll; neither is laid over the other).
  assert.doesNotMatch(css, /\.vbox(::?(before|after)| \.|>)/);
  for (const name of ['vstage', 'vside', 'sside', 'sides', 'vcredit']) {
    const rule = new RegExp(`\\.${name}\\{([^}]*)\\}`).exec(css)[1];
    assert.doesNotMatch(rule, /position:(absolute|fixed|sticky)|transform|z-index|margin-[a-z]*:-/, name);
  }
  const app = readFileSync(new URL('public/app.js', ROOT), 'utf8');
  assert.match(app, /block\(el\('div',null,'vstage'\),block\(el\('div',null,'vbox'\),cover\)\)/);
});

test('videos: "Your video?" opens the story\'s report form filled in for the owner, and the admin can take the video off', () => {
  const app = readFileSync(new URL('public/app.js', ROOT), 'utf8');
  const request = /const OWNER_REQUEST = '([^']+)';/.exec(app)[1];
  // Sent as "Something else", which needs at least 10 characters of details and allows up to 1,000.
  assert.ok(request.length >= 10 && request.length <= 1000);
  assert.match(app, /function askRemoval\(story, message = OWNER_REQUEST\) \{\n  removalAsked = \{story:story\.id,at:Date\.now\(\),message\};/);
  assert.match(app, /show\(reportPanel\(story,back\('\.reportbtn'\),\{reason:'other',message\}\),'textarea'\);/);
  assert.match(app, /if \(removalAsked\?\.story === story\.id && Date\.now\(\) - removalAsked\.at < 15000\) \{\n      const \{message\} = removalAsked;\n      removalAsked = null;/);
  const worker = readFileSync(new URL('worker.js', ROOT), 'utf8');
  assert.match(worker, /const REPORT_REASONS = \[[^\]]*'other'[^\]]*\];/);
  // Review > Reports offers "Take the video off" on a story that has one.
  assert.match(app, /s\.has_video \? button\('Take the video off',async \(\) => \{/);
  assert.match(app, /await api\('videos',\{action:'remove',story:s\.story_id\}\);/);
});

// YouTube's guide (developers.google.com/youtube/terms/developer-policies-guide): "video metadata such as thumbnail and
// title must be visible to the viewer and unmodified".
test('videos: the cover shows the video\'s own title, unmodified, at every size', () => {
  const app = readFileSync(new URL('public/app.js', ROOT), 'utf8');
  const css = readFileSync(new URL('public/style.css', ROOT), 'utf8');
  const videoTitle = new Function(/\nconst videoTitle = [^\n]+/.exec(app)[0] + '\nreturn videoTitle;')();
  assert.equal(videoTitle({title: 'Starship scrubbed after a leak #news #shorts'}), 'Starship scrubbed after a leak #news #shorts');
  assert.equal(videoTitle({title: ''}), 'Video');
  assert.equal(videoTitle(null), 'Video');
  assert.match(app, /el\('p',videoTitle\(v\),'videotitle'\)/);
  assert.doesNotMatch(css, /\.videotitle[^{}]*\{[^}]*(?:display:none|line-clamp|text-overflow)/, 'never hidden or cut');
});

test('videos: an uncited video says "No cite found" in Shorts and in the player, with "If it\'s yours, enter here" for its owner', () => {
  const app = readFileSync(new URL('public/app.js', ROOT), 'utf8');
  const credit = /const OWNER_CREDIT = '([^']+)';/.exec(app)[1];
  assert.ok(credit.length >= 10 && credit.length <= 1000);
  const noCite = app.slice(app.indexOf('function noCite('), app.indexOf('const sidesOf = '));
  assert.match(noCite, /el\('span',t\('⚠ No cite found\.'\),'nocitewarn'\)/);
  assert.match(noCite, /button\(t\('If it\\'s yours, enter here'\),\(\) => askRemoval\(story,OWNER_CREDIT\),'textbtn videolink'\)/);
  // Under the video in Shorts, in place of "Your video?", whether or not it's playing.
  const short = app.slice(app.indexOf('function shortItem('), app.indexOf('function fillShort('));
  assert.match(short, /outLink\(t\('YouTube Terms of Service'\),YOUTUBE_TERMS,'videolink'\),v\.uncited \? noCite\(story\) : owner\)\)\);/);
  // The admin sees it marked in Review > Videos and on the story.
  assert.match(app, /o\.uncited && el\('p',`⚠ Uncited: /);
  assert.match(app, /v\.uncited && el\('span','⚠ Uncited: /);
  const css = readFileSync(new URL('public/style.css', ROOT), 'utf8');
  assert.match(css, /\.nocitewarn\{color:var\(--pending-head\);font-weight:700\}/);
});
