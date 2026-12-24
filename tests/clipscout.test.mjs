// The clip scout and the video guard (clipscout.js): more licensed clips for Shorts, offered for the owner to add, and
// only clips YouTube still lets LarkPoint play.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {feedShorts, titleWords, matchScore, scoutTitleOk, scoutRun, guardRun, clipsRun, clipsView, madeForKids, shortsFeed,
  SCOUT_CHANNELS, SCOUT_MAX, GUARD_EVERY, CHECKS_KEPT, CLIPS_KEY} from '../clipscout.js';
import {parseVideo} from '../videos.js';

const ROOT = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, ROOT), 'utf8');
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
const T = Math.floor(Date.now() / 1000);                          // the run's time
const DAY = new Date((T - 86400) * 1000).toISOString().slice(0, 10);   // the stories' date, a day before T
// This file's own stories use ids far above the drafts the migrations add (those reached 800 on Dec 15, 2026, and an
// id the migrations had already used made 3 tests fail with "UNIQUE constraint failed: stories.id").
const S = 9000000;
function addStory(DB, s) {
  DB.db.prepare(`INSERT INTO stories(id,category,title,date,summary,unclear,sources,status,batch,created_at,reviewed_at,expires_at,removed,dedupe_key,video,facts)
    VALUES(?,'World',?,?,'A summary.','Unknown.',?,?,'test',?,?,?,?,?,?,?)`)
    .run(s.id, s.title, s.date || DAY, JSON.stringify((s.sources || ['Example News']).map(name => ({name, url: 'https://example.com/' + s.id, note: ''}))),
      s.status || 'published', s.created ?? T - 3600, s.reviewed ?? T - 3600, s.expires ?? T + 86400 * 20, s.removed ? 1 : 0, 'clip/' + s.id,
      s.video ? JSON.stringify(s.video) : null, s.facts ? JSON.stringify(s.facts) : null);
}
const entry = (id, title, published, {link} = {}) => `<entry><id>yt:video:${id}</id><yt:videoId>${id}</yt:videoId><yt:channelId>x</yt:channelId>
  <title>${title}</title><link rel="alternate" href="${link || `https://www.youtube.com/shorts/${id}`}"/><author><name>x</name></author>
  <published>${new Date(published * 1000).toISOString()}</published><updated>x</updated></entry>`;
const feed = entries => `<?xml version="1.0" encoding="UTF-8"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015"><title>Short videos</title>${entries.join('')}</feed>`;
const ID = n => `vid${String(n).padStart(8, '0')}`;    // 11 characters, like a real id

// A stand-in YouTube: feeds by channel id, oEmbed answers by video id ({status, width, height, author_name, title}),
// and the Data API's Made for Kids answers. Every request is kept.
function fakeYouTube({feeds = {}, oembed = {}, kids = {}} = {}) {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({host: u.hostname, path: u.pathname, url: String(url), ua: init.headers?.['User-Agent'] || ''});
    if (u.hostname === 'www.youtube.com' && u.pathname === '/feeds/videos.xml') {
      const channel = SCOUT_CHANNELS.find(c => 'UUSH' + c.id.slice(2) === u.searchParams.get('playlist_id'));
      const body = channel && feeds[channel.name];
      return body ? new Response(body, {status: 200}) : new Response('', {status: 404});
    }
    if (u.hostname === 'www.youtube.com' && u.pathname === '/oembed') {
      const id = new URL(u.searchParams.get('url')).pathname.split('/').pop();
      const a = oembed[id] || {status: 404};
      return a.status === 200 ? new Response(JSON.stringify({width: 360, height: 640, ...a}), {status: 200}) : new Response('', {status: a.status});
    }
    if (u.hostname === 'www.googleapis.com') {
      const ids = u.searchParams.get('id').split(',');
      return new Response(JSON.stringify({items: ids.map(id => ({id, status: {madeForKids: kids[id] === true}}))}), {status: 200});
    }
    return new Response('', {status: 404});
  };
  return {fetchFn, calls};
}
const ok = (author, title) => ({status: 200, author_name: author, title});

test('clip scout: a channel\'s Shorts feed, only Shorts, with YouTube\'s own titles', () => {
  const xml = feed([entry(ID(1), '2 planes collide on JFK tarmac &amp; 3 hurt, officials say', T - 600),
    entry(ID(2), 'A long video', T - 600, {link: `https://www.youtube.com/watch?v=${ID(2)}`}),
    entry(ID(3), 'Mayor&#39;s &quot;plan&quot; &#x2014; explained', T - 900),
    entry('short', 'Bad id', T - 600)]);
  assert.deepEqual(feedShorts(xml), [{id: ID(1), title: '2 planes collide on JFK tarmac & 3 hurt, officials say', published: T - 600},
    {id: ID(3), title: `Mayor's "plan" ${String.fromCodePoint(0x2014)} explained`, published: T - 900}]);
  assert.deepEqual(feedShorts('not xml'), []);
  assert.deepEqual(feedShorts(null), []);
  assert.equal(shortsFeed('UCBi2mrWuNuyYy4gbM6fU18Q'), 'https://www.youtube.com/feeds/videos.xml?playlist_id=UUSHBi2mrWuNuyYy4gbM6fU18Q');
  // Every channel on the list has a real-looking id and a kind; official channels are only offered to stories citing them.
  for (const c of SCOUT_CHANNELS) assert.match(c.id, /^UC[A-Za-z0-9_-]{22}$/, c.name);
  assert.ok(SCOUT_CHANNELS.every(c => ['outlet', 'official'].includes(c.kind)));
  assert.equal(new Set(SCOUT_CHANNELS.map(c => c.id)).size, SCOUT_CHANNELS.length);
});

test('clip scout: a Short matches a story by shared words and names, not by one famous name', () => {
  assert.ok(matchScore('Two planes collide on JFK tarmac, injuring 3', '2 planes collide on JFK tarmac, resulting in 3 injuries, officials say').ok);
  assert.ok(matchScore('Starlings fill the sky over Rome in a vast murmuration', 'Mesmerizing murmuration dances in skies above Rome').ok);
  assert.ok(!matchScore('Trump signs order limiting state AI rules', 'Trump speaks at a rally in Pennsylvania').ok, 'one shared name is not enough');
  assert.ok(!matchScore('Newsom signs wildfire insurance bill', 'Mesmerizing murmuration dances in skies above Rome').ok);
  assert.ok(matchScore('Trump signs order limiting state AI rules', 'Trump signs AI executive order').ok, 'four shared words, AI a name');
  const w = titleWords('NASA launches Artemis II to the Moon, says officials');
  assert.ok(w.names.has('nasa') && w.names.has('artemis') && w.names.has('ii') && w.names.has('moon') && w.words.has('launch'));
  assert.ok(!w.words.has('says') && !w.words.has('officials') && !w.words.has('the'));
  // The moment itself, never an outlet talking about it.
  for (const bad of ['What to know about the storm', 'The tariff fight, explained', 'Why did the bridge fall?', 'Interview with the governor', 'Watch live: launch'])
    assert.equal(scoutTitleOk(bad), false, bad);
  assert.equal(scoutTitleOk('Firefighters battle a blaze above Malibu'), true);
});

function scene() {
  const DB = fakeD1();
  addStory(DB, {id: S + 801, title: 'Two planes collide on JFK tarmac, injuring 3', sources: ['ABC News', 'Reuters']});
  addStory(DB, {id: S + 802, title: 'Starlings fill the sky over Rome in a vast murmuration', sources: ['CBS News']});
  addStory(DB, {id: S + 803, title: 'NASA launches Artemis II crew toward the Moon', sources: ['NASA', 'Associated Press']});
  addStory(DB, {id: S + 804, title: 'Artemis II crew reaches the Moon, NASA says', sources: ['Reuters']});               // official channel, not cited
  addStory(DB, {id: S + 805, title: 'Snow closes I-80 over Donner Pass for hours', sources: ['KCRA 3'],
    video: {id: ID(99), source: 'KCRA 3', channel: 'KCRA 3', title: 'Snow on I-80'}});                              // has a video
  addStory(DB, {id: S + 806, title: 'Flooding swamps Venice as tides rise past the Piazza', sources: ['BBC News']});    // has a waiting offer
  DB.db.prepare("INSERT INTO video_offers(story_id,youtube,source,channel,title,created_at) VALUES (?,?,'BBC News','BBC News','Venice floods',?)").run(S + 806, ID(98), T - 99);
  addStory(DB, {id: S + 807, title: 'Wildfire forces evacuations near Malibu canyon homes', sources: ['KTLA 5'], status: 'pending'});   // not public
  addStory(DB, {id: S + 808, title: 'Bridge collapse in Baltimore halts the port', sources: ['NBC News'], reviewed: T - 5 * 86400, created: T - 5 * 86400});
  addStory(DB, {id: S + 809, title: 'Volcano erupts on Iceland Reykjanes peninsula again', sources: ['Sky News']});
  addStory(DB, {id: S + 810, title: 'Tornado tears through Oklahoma City suburbs overnight', sources: ['Fox News']});
  const yt = fakeYouTube({
    feeds: {
      'ABC News': feed([entry(ID(1), '2 planes collide on JFK tarmac, resulting in 3 injuries, officials say', T - 7200),
        entry(ID(2), 'Mesmerizing murmuration dances in skies above Rome', T - 5000),
        entry(ID(3), 'Bridge collapse in Baltimore halts port traffic', T - 7200)]),
      'NASA': feed([entry(ID(4), 'Artemis II crew launches toward the Moon aboard NASA rocket', T - 3000),
        entry(ID(5), 'Artemis II crew reaches the Moon in NASA flyby', T - 2000)]),
      'BBC News': feed([entry(ID(6), 'Venice flooding swamps Piazza San Marco as tides rise', T - 4000)]),
      'Sky News': feed([entry(ID(7), 'Iceland volcano erupts again on Reykjanes peninsula', T - 4000)]),
      'Fox News': feed([entry(ID(8), 'Tornado tears through Oklahoma City suburbs', T - 80 * 3600)]),     // too old
      'CBS News': feed([entry(ID(98), 'Venice floods', T - 4000)]),                                   // already offered
    },
    oembed: {[ID(1)]: ok('ABC News', '2 planes collide on JFK tarmac, resulting in 3 injuries, officials say'),
      [ID(2)]: ok('ABC News', 'Mesmerizing murmuration dances in skies above Rome'),
      [ID(4)]: ok('NASA', 'Artemis II crew launches toward the Moon aboard NASA rocket'),
      [ID(5)]: ok('NASA', 'Artemis II crew reaches the Moon in NASA flyby'),
      [ID(7)]: {status: 401},                                                                         // its owner turned off embedding
      [ID(99)]: ok('KCRA 3', 'Snow on I-80')},
  });
  return {DB, yt, env: {DB}};
}
const offers = DB => DB.db.prepare('SELECT story_id,youtube,source,channel,title,uncited,found_by,note,status FROM video_offers WHERE found_by=\'scout\' ORDER BY story_id').all().map(r => ({...r}));

test('clip scout: offers the best match for each recent story, cited or uncited, and nothing it may not', async () => {
  const {DB, yt, env} = scene();
  const r = await scoutRun(env, {t: T, fetchFn: yt.fetchFn});
  assert.equal(r.feeds, 6);
  const got = offers(DB);
  assert.deepEqual(got.map(o => [o.story_id, o.youtube, o.source, o.uncited]), [
    [S + 801, ID(1), 'ABC News', 0],          // ABC News is one of its sources
    [S + 802, ID(2), 'ABC News', 1],          // another established outlet: uncited, so Shorts says "No cite found"
    [S + 803, ID(4), 'NASA', 0],              // an official channel, for a story that cites it
  ]);
  // 804 doesn't cite NASA (official channels are never uncited), 805 has a video, 806 has an offer waiting, 807 isn't
  // public, 808 is older than 3 days, 809's Short may not be played on other sites (401), 810's Short is too old.
  assert.ok(got.every(o => o.found_by === 'scout' && o.status === 'pending' && /^Matched “/.test(o.note)));
  assert.match(got[0].note, /“jfk”/);
  // Only YouTube was asked, like a browser; no key means no Made for Kids lookup.
  assert.ok(yt.calls.every(c => c.host === 'www.youtube.com' && /Chrome/.test(c.ua)));
  assert.ok(!yt.calls.some(c => c.path === '/oembed' && c.url.includes(ID(8))));
  // A second run offers nothing new: each video once, and stories with a waiting offer are left alone.
  assert.equal((await scoutRun(env, {t: T + 3 * 3600, fetchFn: yt.fetchFn})).offers, 0);
  assert.equal(offers(DB).length, 3);
});

test('clip scout: a horizontal video, a question title or a Made for Kids video is never offered, and offers stay within SCOUT_MAX', async () => {
  const {DB, env} = scene();
  const wide = fakeYouTube({feeds: {'ABC News': feed([entry(ID(1), '2 planes collide on JFK tarmac, resulting in 3 injuries, officials say', T - 7200),
    entry(ID(2), 'Did starlings over Rome form the biggest murmuration ever?', T - 5000)]),
    'NASA': feed([entry(ID(4), 'Artemis II crew launches toward the Moon aboard NASA rocket', T - 3000)])},
    oembed: {[ID(1)]: {...ok('ABC News', 'JFK planes'), width: 640, height: 360}, [ID(4)]: ok('NASA', 'Artemis II crew launches toward the Moon aboard NASA rocket')},
    kids: {[ID(4)]: true}});
  await scoutRun({...env, YOUTUBE_API_KEY: ' test-key '}, {t: T, fetchFn: wide.fetchFn});
  assert.deepEqual(offers(DB), []);
  const google = wide.calls.filter(c => c.host === 'www.googleapis.com');
  assert.equal(google.length, 1);
  assert.match(google[0].url, /part=status&id=.*&key=test-key$/);
  assert.equal(await madeForKids({}, wide.fetchFn, [ID(4)]), null);    // no key: not looked up
  assert.ok(SCOUT_MAX >= 1 && SCOUT_MAX <= 10);
});

test('video guard: refreshes what LarkPoint keeps, and takes off a video YouTube no longer lets it play', async () => {
  const DB = fakeD1();
  const v = n => ({id: ID(n), source: 'ABC News', channel: 'ABC News', title: 'Old title ' + n});
  for (const n of [1, 2, 3, 4, 5]) addStory(DB, {id: S + 900 + n, title: 'Story ' + n, sources: ['ABC News'], video: v(n)});
  DB.db.prepare("INSERT INTO video_checks(story_id,youtube,title,checked_at,status) VALUES (?,?,'Old title 5',?,'ok')").run(S + 905, ID(5), T - 3600);   // checked an hour ago
  const yt = fakeYouTube({oembed: {[ID(1)]: ok('ABC News', 'New title #shorts'), [ID(2)]: {status: 404}, [ID(3)]: {status: 401}, [ID(4)]: {status: 503},
    [ID(5)]: {status: 404}}});
  const r = await guardRun({DB}, {t: T, fetchFn: yt.fetchFn});
  assert.deepEqual(r, {checked: 4, removed: 2});
  const video = id => parseVideo(DB.db.prepare('SELECT video FROM stories WHERE id=?').get(id).video);
  assert.equal(video(S + 901).title, 'New title #shorts');        // refreshed from YouTube
  assert.equal(video(S + 902), null);                             // gone from YouTube: off the story
  assert.equal(video(S + 903), null);                             // its owner turned off playing it elsewhere
  assert.equal(video(S + 904).title, 'Old title 4');              // no answer: kept, asked again next run
  assert.equal(video(S + 905).title, 'Old title 5');              // checked an hour ago: not asked again yet
  const checks = Object.fromEntries(DB.db.prepare('SELECT story_id,status,removed_at FROM video_checks').all().map(r => [r.story_id, [r.status, r.removed_at]]));
  assert.deepEqual(checks, {[S + 901]: ['ok', 0], [S + 902]: ['gone', T], [S + 903]: ['blocked', T], [S + 905]: ['ok', 0]});
  assert.ok(!yt.calls.some(c => c.url.includes(ID(5))));
  // A day later, the same videos are asked about again; Made for Kids (with a key) comes off too.
  const kids = fakeYouTube({oembed: {[ID(1)]: ok('ABC News', 'New title #shorts'), [ID(4)]: ok('ABC News', 'Old title 4'), [ID(5)]: ok('ABC News', 'Old title 5')},
    kids: {[ID(4)]: true}});
  assert.deepEqual(await guardRun({DB, YOUTUBE_API_KEY: 'k'}, {t: T + GUARD_EVERY + 60, fetchFn: kids.fetchFn}), {checked: 3, removed: 1});
  assert.equal(video(S + 904), null);
  assert.equal(DB.db.prepare('SELECT status FROM video_checks WHERE story_id=?').get(S + 904).status, 'kids');
  // YouTube asking to slow down (429) stops the run.
  addStory(DB, {id: S + 911, title: 'Story 11', sources: ['ABC News'], video: v(11)});
  addStory(DB, {id: S + 912, title: 'Story 12', sources: ['ABC News'], video: v(12)});
  const slow = fakeYouTube({oembed: {[ID(12)]: {status: 429}, [ID(11)]: ok('ABC News', 'x')}});   // the newest story is asked first
  assert.deepEqual(await guardRun({DB}, {t: T + 2 * GUARD_EVERY, fetchFn: slow.fetchFn}), {checked: 0, removed: 0});
  assert.equal(slow.calls.filter(c => c.path === '/oembed').length, 1);
});

test('clips run: the guard, then the scout, what they did kept for Review, old notes deleted', async () => {
  const {DB, yt, env} = scene();
  DB.db.prepare("INSERT INTO video_checks(story_id,youtube,title,checked_at,status,removed_at) VALUES (1,'x','x',?,'gone',?)").run(T - CHECKS_KEPT - 10, T - CHECKS_KEPT - 10);
  await clipsRun(env, {t: T, fetchFn: yt.fetchFn});
  const last = JSON.parse(DB.db.prepare('SELECT value FROM app_state WHERE key=?').get(CLIPS_KEY).value);
  assert.deepEqual({...last, at: undefined}, {at: undefined, offers: 3, feeds: 6, channels: SCOUT_CHANNELS.length, checked: 1, removed: 0, kids: false});
  assert.equal(DB.db.prepare('SELECT COUNT(*) AS n FROM video_checks WHERE story_id=1').get().n, 0);
  const view = await clipsView(env, T);
  assert.equal(view.run.offers, 3);
  assert.equal(view.kids, false);
  assert.deepEqual(view.removed, []);
});

test('clips: its own 3-hour cron, Review → Videos shows the scout and the guard, and the key stays a secret', () => {
  const worker = read('worker.js'), wrangler = JSON.parse(read('wrangler.json')), app = read('public/app.js'), review = read('videoreview.js');
  assert.match(worker, /const CLIPS_CRON = '13 \*\/3 \* \* \*';/);
  assert.ok(wrangler.triggers.crons.includes('13 */3 * * *'));
  assert.match(worker, /if\(event\.cron===CLIPS_CRON\) return ctx\.waitUntil\(clipsRun\(env,\{t:Math\.floor\(\(event\.scheduledTime\|\|Date\.now\(\)\)\/1000\)\}\)\.catch\(log\)\);/);
  // Before the 20-minute job, so the two never run in the same invocation.
  assert.ok(worker.indexOf('if(event.cron===CLIPS_CRON)') < worker.indexOf('if(event.cron===NOTIFY_CRON) {'));
  assert.ok(!('YOUTUBE_API_KEY' in (wrangler.vars || {})));
  assert.match(review, /o\.found_by,o\.note,/);
  assert.match(review, /clips: await clipsView\(env\)\};/);
  assert.match(app, /o\.found_by === 'scout' && el\('p',`Found by the clip scout/);
  assert.match(app, /page\.append\(clipsPanel\(data\.clips\)\);/);
  assert.match(read('README.md'), /YOUTUBE_API_KEY/);
  // The drafts tool's offers stay what they were: found_by defaults to 'run'.
  assert.match(read('migrations/0481_clip_scout.sql'), /ADD COLUMN found_by TEXT NOT NULL DEFAULT 'run'/);
});
