// Run with: npm test
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {wordsOf, storyTerms, interestChanges, mergeInterests, tagScores, rankStories, preferenceRank, withTagSettings, TAG_SETTING, relevance, guestLabel, faded, HALF_LIFE, NOTIFY_MIN} from '../signals.js';
import {encryptPayload, vapidFrom, vapidReady, vapidAuthorization, allowedEndpoint, validSubscription, b64u, unb64u} from '../push.js';

const enc = new TextEncoder();

test('story keywords: content words only, title words count double, at most 12', () => {
  const terms = storyTerms({title: 'Nvidia chips face new export rules',
    summary: 'The rules say Nvidia must report where its chips go. Nvidia said it will comply, the company told reporters on Monday.'});
  const map = new Map(terms);
  assert.equal(map.get('nvidia'), 3);        // title 2, plus two more mentions, capped at 3
  assert.equal(map.get('chip'), 2.5);
  assert.ok(!map.has('company'));   // generic words don't describe what a reader likes
  for (const filler of ['the', 'said', 'new', 'monday', 'told']) assert.ok(!map.has(filler), filler);
  assert.ok(terms.length <= 12);
});

test('possessives and plurals are folded into one word', () => {
  assert.deepEqual(wordsOf("Trump's tariffs on chipmakers"), ['trump', 'tariff', 'chipmaker']);
  assert.deepEqual(wordsOf('Series, news and gas prices in 2026'), ['series', 'gas', 'price']);
});

test('reactions move interests, and changing a reaction only moves the difference', () => {
  const terms = [['nvidia', 2], ['chip', 1]];
  assert.deepEqual(interestChanges(terms, null, 'loved'), [['nvidia', 3], ['chip', 1.5]]);
  assert.deepEqual(interestChanges(terms, 'loved', 'liked'), [['nvidia', -2], ['chip', -1]]);
  assert.deepEqual(interestChanges(terms, 'liked', null), [['nvidia', -1], ['chip', -0.5]]);
  assert.deepEqual(interestChanges(terms, 'liked', 'liked'), []);
});

test('interests fade by half every 45 days', () => {
  assert.equal(faded(4, 0, HALF_LIFE), 2);
  assert.deepEqual(mergeInterests([{term: 'nvidia', weight: 4, updated_at: 0}], [['nvidia', 1], ['space', 2]], HALF_LIFE),
    [['nvidia', 3], ['space', 2]]);
});

test('ranking: liked topics rise, hated topics sink, older stories slide down', () => {
  const now = Date.parse('2026-12-02T12:00:00Z') / 1000;
  const s = (id, category, date, terms, reaction = null) => ({id, category, date, terms, reaction});
  const stories = [
    s(1, 'World', '2026-12-02', [['kharkiv', 2], ['missile', 2]]),
    s(2, 'Tech', '2026-12-01', [['nvidia', 2], ['chip', 1]]),
    s(3, 'Deals', '2026-12-02', [['sale', 2]]),
    s(4, 'Tech', '2026-11-20', [['nvidia', 2]])];
  const tags = tagScores([{category: 'Tech', reaction: 'loved'}, {category: 'Deals', reaction: 'hated'}]);
  const interests = new Map([['nvidia', 3], ['chip', 1.5], ['sale', -3]]);
  const ranked = rankStories(stories, tags, interests, now);
  assert.deepEqual(ranked.map(x => x.story.id), [2, 1, 4, 3]);
  assert.deepEqual(ranked[0].because, ['nvidia', 'chip']);
  assert.deepEqual(ranked[1].because, []);
  // A story the reader already reacted to never shows a "For you" reason.
  assert.deepEqual(rankStories([{...stories[1], reaction: 'liked'}], tags, interests, now)[0].because, []);
});

test('notifications need a real match, not just a liked tag', () => {
  const tags = tagScores([{category: 'Tech', reaction: 'liked'}]);
  assert.ok(relevance({category: 'Tech', terms: [['phone', 2]]}, tags, new Map()).match < NOTIFY_MIN);
  assert.ok(relevance({category: 'Tech', terms: [['nvidia', 2]]}, tags, new Map([['nvidia', 3]])).match >= NOTIFY_MIN);
});

test('most/least preferred: own reactions first, then matches, ignoring age; ties go to the newest', () => {
  const tags = new Map([['Tech', 3]]), interests = new Map([['rocket', 4]]);
  const stories = [
    {id: 1, category: 'World', date: '2026-12-01', terms: [], reaction: 'loved'},
    {id: 2, category: 'Tech', date: '2026-10-01', terms: [['chip', 2]]},          // old, but a liked tag
    {id: 3, category: 'Science & Space', date: '2026-12-02', terms: [['rocket', 2]]},
    {id: 4, category: 'Deals', date: '2026-12-02', terms: [], reaction: 'hated'},
    {id: 5, category: 'Deals', date: '2026-12-01', terms: []},
    {id: 6, category: 'Deals', date: '2026-12-02', terms: []}];
  // Loved (6) > strong keyword match (4) > liked tag (1.8) > no match (0, newest first) > hated (-6).
  assert.deepEqual(preferenceRank(stories, tags, interests, 1).map(x => x.story.id), [1, 3, 2, 6, 5, 4]);
  assert.deepEqual(preferenceRank(stories, tags, interests, -1).map(x => x.story.id), [4, 6, 5, 2, 3, 1]);
  // A story the reader already reacted to doesn't get a "For you" reason.
  assert.deepEqual(preferenceRank(stories, tags, interests, 1).find(x => x.story.id === 1).because, []);
});

test('tag settings: More lifts a tag, Less sinks it, Normal leaves reactions alone', () => {
  const fromReactions = tagScores([{category: 'Tech', reaction: 'liked'}]);
  const tags = withTagSettings(fromReactions, [{category: 'Tech', level: 1}, {category: 'Deals', level: -1}]);
  assert.equal(tags.get('Tech'), 1 + TAG_SETTING);
  assert.equal(tags.get('Deals'), -TAG_SETTING);
  assert.equal(fromReactions.get('Tech'), 1, 'the reaction scores are not changed in place');
  // More on its own is enough to recommend a tag's new stories (and qualify them for notifications).
  const more = relevance({category: 'Sports', terms: []}, withTagSettings(new Map(), [{category: 'Sports', level: 1}]), new Map());
  assert.ok(more.match >= NOTIFY_MIN);
  assert.deepEqual(more.because, ['Sports']);
  const now = Date.parse('2026-12-02T12:00:00Z') / 1000;
  const ranked = rankStories([{id: 1, category: 'Deals', date: '2026-12-02', terms: []}, {id: 2, category: 'Tech', date: '2026-12-01', terms: []}], tags, new Map(), now);
  assert.deepEqual(ranked.map(x => x.story.id), [2, 1]);
});

test('readers without an account get an obvious throwaway bot name', () => {
  assert.equal(guestLabel('00'.repeat(32)), 'LARKHIDED-bot-AAAAAA');
  assert.equal(guestLabel('ff'.repeat(32)), 'LARKHIDED-bot-999999');
  assert.match(guestLabel('3fa85f6457174562b3fc2c963f66afa6'.repeat(2)), /^LARKHIDED-bot-[A-Z2-9]{6}$/);
});

// The browser side of RFC 8291, written independently of push.js, to prove messages decrypt.
async function decryptAsBrowser(body, browserKeys, authSecret) {
  const salt = body.slice(0, 16), rs = new DataView(body.buffer, body.byteOffset).getUint32(16), idlen = body[20];
  const serverPublic = body.slice(21, 21 + idlen), cipher = body.slice(21 + idlen);
  const serverKey = await crypto.subtle.importKey('raw', serverPublic, {name: 'ECDH', namedCurve: 'P-256'}, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({name: 'ECDH', public: serverKey}, browserKeys.privateKey, 256));
  const browserPublic = new Uint8Array(await crypto.subtle.exportKey('raw', browserKeys.publicKey));
  const hk = async (s, ikm, info, n) => new Uint8Array(await crypto.subtle.deriveBits({name: 'HKDF', hash: 'SHA-256', salt: s, info},
    await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
  const keyInfo = new Uint8Array([...enc.encode('WebPush: info\0'), ...browserPublic, ...serverPublic]);
  const ikm = await hk(authSecret, shared, keyInfo, 32);
  const cek = await hk(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hk(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const plain = new Uint8Array(await crypto.subtle.decrypt({name: 'AES-GCM', iv: nonce},
    await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), cipher));
  assert.equal(plain[plain.length - 1], 2, 'last-record delimiter');
  return {text: new TextDecoder().decode(plain.slice(0, -1)), rs, idlen};
}

test('notifications are encrypted for the browser (RFC 8291 aes128gcm) and decrypt back', async () => {
  const browser = await crypto.subtle.generateKey({name: 'ECDH', namedCurve: 'P-256'}, true, ['deriveBits']);
  const browserPublic = new Uint8Array(await crypto.subtle.exportKey('raw', browser.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const message = JSON.stringify({title: 'New for you · Tech', body: 'Nvidia and Cerebras team up', url: '/#story/7'});
  const body = await encryptPayload(message, b64u(browserPublic), b64u(auth));
  const out = await decryptAsBrowser(body, browser, auth);
  assert.equal(out.text, message);
  assert.equal(out.rs, 4096);
  assert.equal(out.idlen, 65);
  // Each message uses a fresh key and salt.
  const again = await encryptPayload(message, b64u(browserPublic), b64u(auth));
  assert.notDeepEqual(again.slice(0, 86), body.slice(0, 86));
});

test('VAPID: the signed token verifies with the public key and names the push service, never a personal address', async () => {
  const pair = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const vapid = await vapidReady({VAPID_KEY: `'${JSON.stringify(jwk)}'`});   // pasted with quotes still works
  assert.ok(vapid?.publicKey);
  const header = await vapidAuthorization(vapid, 'https://fcm.googleapis.com/fcm/send/abc', 'https://larkpoint.example', 1_800_000_000);
  const [, token, key] = header.match(/^vapid t=([^,]+), k=(.+)$/);
  const [h, c, sig] = token.split('.');
  const claims = JSON.parse(new TextDecoder().decode(unb64u(c)));
  assert.deepEqual(claims, {aud: 'https://fcm.googleapis.com', exp: 1_800_000_000 + 43200, sub: 'https://larkpoint.example'});
  const publicKey = await crypto.subtle.importKey('raw', unb64u(key), {name: 'ECDSA', namedCurve: 'P-256'}, false, ['verify']);
  assert.ok(await crypto.subtle.verify({name: 'ECDSA', hash: 'SHA-256'}, publicKey, unb64u(sig), enc.encode(h + '.' + c)));
});

test('a missing or broken VAPID_KEY simply turns notifications off', async () => {
  assert.equal(vapidFrom({}), null);
  assert.deepEqual(vapidFrom({VAPID_KEY: 'not json'}), {invalid: true});
  assert.deepEqual(vapidFrom({VAPID_KEY: '{"kty":"EC","crv":"P-256"}'}), {invalid: true});
  assert.equal(await vapidReady({VAPID_KEY: '{"kty":"EC"}'}), null);
});

test('only real browser push services can receive notifications from the Worker', async () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x',
    'https://web.push.apple.com/QOn', 'https://wns2-par02p.notify.windows.com/w/?token=x']) assert.ok(allowedEndpoint(ok), ok);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://evil.example/x',
    'https://fcm.googleapis.com.evil.example/x', 'https://127.0.0.1/x', 'javascript:alert(1)', 'https://user:pw@fcm.googleapis.com/x',
    'https://fcm.googleapis.com/' + 'a'.repeat(1100)]) assert.ok(!allowedEndpoint(bad), bad);
  // Local tests can point at a fake push service only through a variable that production never sets.
  assert.ok(allowedEndpoint('http://127.0.0.1:9999/push/1', {PUSH_TEST_ORIGIN: 'http://127.0.0.1:9999'}));
  assert.ok(!allowedEndpoint('http://127.0.0.1:9999/push/1'));
  const browser = await crypto.subtle.generateKey({name: 'ECDH', namedCurve: 'P-256'}, true, ['deriveBits']);
  const keys = {p256dh: b64u(await crypto.subtle.exportKey('raw', browser.publicKey)), auth: b64u(crypto.getRandomValues(new Uint8Array(16)))};
  assert.ok(validSubscription({endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys}));
  assert.ok(!validSubscription({endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: {...keys, auth: 'short'}}));
  assert.ok(!validSubscription({endpoint: 'https://evil.example/x', keys}));
});
