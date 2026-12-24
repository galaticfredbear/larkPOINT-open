// Where readers come from (arrivals.js and public/arrivals.js): the kind of site a visit came from, one count per visit
// with only that name sent, never bots, the owner, admins, Global Privacy Control or "No trackers", and 60 days kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {randomBytes, randomUUID} from 'node:crypto';
import {SOURCES, SOURCE_NAMES, VIA, arrivalSource} from '../public/arrivals.js';
import {countArrival, arrivalsView, arrivalsCleanup, arrivalWrite, ARRIVAL_LIMIT, ARRIVALS_KEPT_DAYS, ARRIVALS_PREFIX} from '../arrivals.js';
import {lastDays, pacificDay} from '../views.js';

const ROOT = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, ROOT), 'utf8');
const REAL = Math.floor(Date.now() / 1000);
const HOST = 'larkpointnews.com';

test('arrivals: the kind of site comes from a ?via= tag, or else the linking page\'s address', () => {
  const from = (referrer, via) => arrivalSource({via, referrer, host: HOST});
  assert.equal(from('', 'bsky'), 'bluesky');
  assert.equal(from('https://example.com/', 'BSKY'), 'bluesky');      // the tag wins over the address
  assert.equal(from('', 'discord'), 'discord');                         // LarkPoint's own Discord posts (discordtopics.js)
  assert.equal(from('https://t.co/abc', 'unknown-tag'), 'x');           // an unknown tag is ignored
  const cases = {
    'https://bsky.app/': 'bluesky', 'https://bsky.app/profile/larkpointnews.com/post/3n4': 'bluesky', 'https://t.co/AbC': 'x',
    'https://x.com/LarkPoint': 'x', 'https://mobile.twitter.com/': 'x', 'https://www.threads.net/@x': 'threads',
    'https://mastodon.social/@x': 'mastodon', 'https://mstdn.social/': 'mastodon', 'https://fosstodon.org/': 'mastodon',
    'https://l.facebook.com/l.php': 'facebook', 'https://m.facebook.com/': 'facebook', 'https://l.instagram.com/': 'instagram',
    'https://www.reddit.com/r/news/': 'reddit', 'https://out.reddit.com/t3_x': 'reddit', 'https://news.ycombinator.com/item?id=1': 'hackernews',
    'https://www.linkedin.com/feed/': 'linkedin', 'https://lnkd.in/abc': 'linkedin', 'https://m.youtube.com/': 'youtube', 'https://www.tiktok.com/': 'tiktok',
    'https://discord.com/channels/1/2': 'discord', 'https://ptb.discord.com/': 'discord', 'https://discordapp.com/': 'discord', 'android-app://com.discord/': 'discord',
    'https://notdiscord.com/': 'other', 'https://discord.com.evil.example/': 'other',
    'https://www.google.com/': 'search', 'https://www.google.co.uk/': 'search', 'https://news.google.com/': 'search', 'https://duckduckgo.com/': 'search',
    'https://www.bing.com/search?q=larkpoint': 'search', 'https://search.brave.com/': 'search',
    'https://example.com/a-page': 'other', 'https://googleusercontent.com/': 'other', 'https://notbsky.app/': 'other', 'https://fakex.com/': 'other',
    'http://old-blog.example.org/': 'other', 'ftp://files.example.com/': 'other', 'not an address': 'other',
    'android-app://com.twitter.android/': 'x', 'android-app://xyz.blueskyweb.app/': 'bluesky', 'android-app://com.reddit.frontpage/': 'reddit',
    'android-app://com.google.android.googlequicksearchbox/': 'search', 'android-app://com.example.reader/': 'other',
    '': 'direct',
  };
  for (const [referrer, source] of Object.entries(cases)) assert.equal(from(referrer), source, referrer || '(none)');
  // A page opened from another LarkPoint page isn't a new arrival.
  assert.equal(from('https://larkpointnews.com/story/12'), null);
  assert.equal(from('https://www.larkpointnews.com/'), null);
  assert.equal(arrivalSource({referrer: 'https://larkpointnews.com/', host: 'www.larkpointnews.com'}), null);
  assert.equal(arrivalSource({referrer: 'https://larkpointnews.com.evil.example/', host: HOST}), 'other');
  // Every answer is one of the names the server accepts, and each has a label for Review.
  for (const source of [...Object.values(cases), ...Object.values(VIA)]) assert.ok(SOURCES.includes(source), source);
  for (const source of SOURCES) assert.equal(typeof SOURCE_NAMES[source], 'string', source);
  assert.equal(new Set(SOURCES).size, SOURCES.length);
});

// ---- The server: an in-memory copy of the database and an owner credential like the real one.
const credential = () => ({adminId: randomUUID(), ownerId: randomUUID(), ownerName: 'deskowner', key: randomBytes(32).toString('hex'),
  mainSalt: randomBytes(16).toString('hex'), adminSalt: randomBytes(16).toString('hex'), mainVerifier: randomBytes(32).toString('hex'),
  adminVerifier: randomBytes(32).toString('hex')});
function setup() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('migrations/', ROOT);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const plain = r => r ? {...r} : null;
  const stmt = (sql, args = []) => ({sql, args, bind: (...a) => stmt(sql, a),
    first: async () => plain(db.prepare(sql).get(...args)),
    all: async () => ({results: db.prepare(sql).all(...args).map(plain)}),
    run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  const config = credential();
  const env = {DB: {prepare: sql => stmt(sql), batch: async list => list.map(s => ({results: db.prepare(s.sql).all(...s.args).map(plain)}))},
    ADMIN_CREDENTIAL: JSON.stringify(config)};
  const error = (message, status) => new Response(JSON.stringify({error: message}), {status});
  const BROWSER = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
  const send = async (from, {headers = {}, session = null, ip = '203.0.113.7'} = {}) => {
    const req = new Request('https://larkpointnews.com/api/arrival', {method: 'POST', headers: {'User-Agent': BROWSER, 'CF-Connecting-IP': ip, ...headers}});
    return (await countArrival(req, env, session, {from}, {error, t: REAL})).status;
  };
  const today = () => JSON.parse(db.prepare('SELECT value FROM app_state WHERE key=?').get(ARRIVALS_PREFIX + pacificDay(REAL))?.value || '{}');
  return {db, env, config, send, today};
}

test('arrivals: a visit adds 1 to its kind of site for the Pacific day, and nothing else is kept', async () => {
  const {db, send, today} = setup();
  assert.equal(await send('bluesky'), 204);
  assert.equal(await send('bluesky'), 204);
  assert.equal(await send('x'), 204);
  assert.deepEqual(today(), {bluesky: 2, x: 1});
  // Only the totals row: no address, agent or anything else about the visit (the rate limit keeps a keyed hash only).
  const kept = db.prepare("SELECT key,value FROM app_state WHERE key LIKE 'arrivals:%'").all().map(r => ({...r}));
  assert.deepEqual(kept.map(r => r.key), [ARRIVALS_PREFIX + pacificDay(REAL)]);
  const limits = db.prepare('SELECT id FROM auth_limits').all().map(r => r.id);
  assert.ok(limits.length >= 1 && limits.every(id => /^arrive:[0-9a-f]{64}$/.test(id)), limits.join());
  assert.ok(!JSON.stringify(limits).includes('203.0.113.7'));
  // Names outside the list are refused, so nothing from the request ever becomes a key in the totals.
  for (const bad of ['evil', "x'", '$.a', 'BLUESKY', '', null, 42]) assert.equal(await send(bad), 400, String(bad));
  assert.deepEqual(today(), {bluesky: 2, x: 1});
});

test('arrivals: bots, the owner, admins, Global Privacy Control and "No trackers" aren\'t counted', async () => {
  const {env, config, send, today} = setup();
  assert.equal(await send('reddit', {headers: {'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'}}), 204);
  assert.equal(await send('reddit', {headers: {'User-Agent': 'curl/8.5.0'}}), 204);
  assert.equal(await send('reddit', {headers: {'Sec-GPC': '1'}}), 204);
  assert.equal(await send('reddit', {headers: {Cookie: 'a=1; __Host-lark_consent=no'}}), 204);
  assert.equal(await send('reddit', {session: {userId: config.ownerId, admin: false}}), 204);
  assert.equal(await send('reddit', {session: {userId: 'someone-else', admin: true}}), 204);
  assert.deepEqual(today(), {});
  // A reader who chose "Allow analytics", or a signed-in reader, is counted like anyone else.
  assert.equal(await send('reddit', {headers: {Cookie: '__Host-lark_consent=yes'}}), 204);
  assert.equal(await send('reddit', {session: {userId: 'reader-1', admin: false}}), 204);
  assert.deepEqual(today(), {reddit: 2});
  // No owner credential set up: nothing is counted.
  delete env.ADMIN_CREDENTIAL;
  assert.equal(await send('reddit'), 204);
  assert.deepEqual(today(), {reddit: 2});
});

test('arrivals: one network can add at most 100 visits every 10 minutes', async () => {
  const {send, today} = setup();
  for (let i = 0; i < ARRIVAL_LIMIT + 5; i++) await send('search');
  await send('search', {ip: '198.51.100.9'});
  assert.deepEqual(today(), {search: ARRIVAL_LIMIT + 1});
});

test('arrivals: Site health shows the last 7 days per kind of site and 30-day totals, busiest first', async () => {
  const {db, env} = setup();
  const days = lastDays(REAL, 61);
  const put = (day, counts) => db.prepare('INSERT INTO app_state(key,value) VALUES(?,?)').run(ARRIVALS_PREFIX + day, JSON.stringify(counts));
  put(days[0], {bluesky: 3, direct: 1});
  put(days[1], {x: 5, bluesky: 1});
  put(days[10], {search: 2});
  put(days[40], {reddit: 9});                                     // older than 30 days: not in the totals
  db.prepare('INSERT INTO app_state(key,value) VALUES(?,?)').run(ARRIVALS_PREFIX + days[3], 'not json');
  const view = await arrivalsView(env.DB, REAL);
  assert.deepEqual(view.days, days.slice(0, 7));
  assert.deepEqual(view.sources.map(s => [s.source, s.total]), [['x', 5], ['bluesky', 4], ['search', 2], ['direct', 1]]);
  assert.deepEqual(view.sources.find(s => s.source === 'bluesky').days, [3, 1, 0, 0, 0, 0, 0]);
  assert.equal(view.sources[0].name, 'X');
  assert.equal(view.total, 12);
  assert.deepEqual(await arrivalsView(setup().env.DB, REAL), {days: days.slice(0, 7), sources: [], total: 0});
  // The daily cleanup keeps 60 days and nothing else in app_state is touched.
  db.prepare("INSERT INTO app_state(key,value) VALUES('arrivalsx','keep'),('bluesky:on','1')").run();
  put(days[59], {x: 1});
  put(days[60], {x: 1});
  await arrivalsCleanup(env.DB, REAL).run();
  const keys = db.prepare("SELECT key FROM app_state WHERE key LIKE 'arrivals%' OR key='bluesky:on' ORDER BY key").all().map(r => r.key);
  assert.ok(keys.includes(ARRIVALS_PREFIX + days[59]) && !keys.includes(ARRIVALS_PREFIX + days[60]));
  assert.ok(keys.includes('arrivalsx') && keys.includes('bluesky:on') && keys.includes(ARRIVALS_PREFIX + days[40]));
  assert.equal(ARRIVALS_KEPT_DAYS, 60);
  // The count itself is one statement that adds 1, starting from nothing.
  await arrivalWrite(env.DB, '2026-12-01', 'tiktok').run();
  await arrivalWrite(env.DB, '2026-12-01', 'tiktok').run();
  assert.equal(db.prepare('SELECT value FROM app_state WHERE key=?').get(ARRIVALS_PREFIX + '2026-12-01').value, '{"tiktok":2}');
});

test('arrivals: wired into the app, the server, Site health, the daily cleanup and the privacy page', () => {
  const app = read('public/app.js'), worker = read('worker.js'), sw = read('public/sw.js');
  assert.ok(worker.includes("'/api/view':'POST','/api/arrival':'POST',"));
  assert.ok(worker.includes("if(path==='/api/arrival') return countArrival(req,env,session,data,{error});"));
  assert.ok(worker.includes('...await uptimeView(env),arrivals:await arrivalsView(env.DB,now())'));
  assert.match(worker, /else ctx\.waitUntil\(Promise\.all\(\[cleanup\(env\),cleanupSignals\(env\),arrivalsCleanup\(env\.DB\)\.run\(\),/);
  // The app sends only the kind's name, once per visit, after the same signs of a person as story views.
  assert.match(app, /body:JSON\.stringify\(\{from\}\)/);
  const viewEvents = app.match(/for \(const type of (\[[^\]]+\])\)\n  addEventListener\(type,\(\) => \{ human = true; \}/)[1];
  assert.equal(app.match(/const ARRIVAL_EVENTS = (\[[^\]]+\]);/)[1], viewEvents);
  // The mapping loads only when needed, so the offline copy of the app doesn't depend on it.
  assert.match(app, /import\('\.\/arrivals\.js'\)/);
  // Site health's table scrolls sideways on a phone, so its box takes keyboard focus, like the Readers page's tables.
  assert.ok(app.includes("wrap.setAttribute('aria-label','Where readers come from, the last 7 days');"));
  assert.doesNotMatch(app, /^import [^;]*'\.\/arrivals\.js'/m);
  assert.doesNotMatch(sw, /arrivals/);
  // A ?via= tag is taken out of the address bar as soon as the page starts.
  assert.match(app, /url\.searchParams\.delete\('via'\);\n    history\.replaceState\(history\.state,'',url\.pathname \+ url\.search \+ url\.hash\);/);
  assert.match(read('blueskyauto.js'), /createdAt: new Date\(t \* 1000\)\.toISOString\(\), via: 'bsky'\}\);/);
  const privacy = read('public/pages.js');
  assert.match(privacy, /Where readers come from: once per visit[^']*Global Privacy Control or you chose No trackers\. The totals are kept 60 days/);
  assert.match(privacy, /end in \?via=bsky/);
  assert.match(privacy, /Discord server in \?via=discord/);
  assert.match(privacy, /Visit counted: a note in this tab\\'s storage \(not a cookie\)/);
});
