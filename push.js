// Web Push: browser notifications for readers who turn them on.
// Messages are encrypted for the reader's browser (RFC 8291, "aes128gcm") and signed with the site's
// VAPID key (RFC 8292), so the push service in between (Google, Mozilla, Apple, Microsoft) can't read them.
// The VAPID private key is a Worker secret (VAPID_KEY), created in the browser on /setup.
import {logError} from './logs.js';

const enc = new TextEncoder();

export function b64u(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64u(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text)) throw new TypeError('Not base64url.');
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}
function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
}

// Reads the VAPID_KEY secret (a private EC P-256 key as JSON). Returns null when unset, {invalid:true} when unreadable.
// Tolerates surrounding whitespace, single quotes, or a pasted "VAPID_KEY=" prefix, like ADMIN_CREDENTIAL.
export function vapidFrom(env) {
  let v = env.VAPID_KEY;
  if (v == null || v === '') return null;
  try {
    if (typeof v === 'string') {
      v = v.trim().replace(/^VAPID_KEY\s*=\s*/, '');
      if (v.length > 1 && v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1);
      v = JSON.parse(v);
      if (typeof v === 'string') v = JSON.parse(v);
    }
  } catch { return {invalid: true}; }
  const part = s => typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s);
  if (!v || v.kty !== 'EC' || v.crv !== 'P-256' || !part(v.x) || !part(v.y) || !part(v.d)) return {invalid: true};
  const publicKey = concat(new Uint8Array([4]), unb64u(v.x), unb64u(v.y));
  return {jwk: {kty: 'EC', crv: 'P-256', x: v.x, y: v.y, d: v.d}, publicKey: b64u(publicKey)};
}

// Imports the signing key once per Worker instance; null when the secret is missing or not a usable key.
let cached = {raw: undefined, ready: null};
export async function vapidReady(env) {
  if (cached.raw === env.VAPID_KEY && cached.ready) return cached.ready;
  const v = vapidFrom(env);
  let ready = null;
  if (v && !v.invalid) {
    try {
      const key = await crypto.subtle.importKey('jwk', v.jwk, {name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign']);
      ready = {key, publicKey: v.publicKey};
    } catch { ready = null; }
  }
  cached = {raw: env.VAPID_KEY, ready: Promise.resolve(ready)};
  return cached.ready;
}

// Only real browser push services. Stops anyone from making the Worker send requests to other addresses.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];
export function allowedEndpoint(raw, env = {}) {
  if (typeof raw !== 'string' || raw.length > 1024) return false;
  try {
    const u = new URL(raw);
    if (u.username || u.password || u.hash) return false;
    // Local tests only: a fake push service on the developer's own machine (the variable is never set in production).
    const test = typeof env.PUSH_TEST_ORIGIN === 'string' && env.PUSH_TEST_ORIGIN && u.origin === env.PUSH_TEST_ORIGIN;
    return test || (u.protocol === 'https:' && !u.port && PUSH_HOSTS.some(r => r.test(u.hostname)));
  } catch { return false; }
}

// Checks the keys a browser gave us when it subscribed.
export function validSubscription(s, env) {
  if (!s || typeof s !== 'object' || !allowedEndpoint(s.endpoint, env) || !s.keys || typeof s.keys !== 'object') return false;
  try {
    const p256dh = unb64u(s.keys.p256dh), auth = unb64u(s.keys.auth);
    return p256dh.length === 65 && p256dh[0] === 4 && auth.length === 16;
  } catch { return false; }
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name: 'HKDF', hash: 'SHA-256', salt, info}, key, length * 8));
}

// RFC 8291 message encryption with the aes128gcm content coding (RFC 8188), as one record.
// `fixed` lets tests supply the server key pair and salt.
export async function encryptPayload(payload, p256dhB64, authB64, fixed = {}) {
  const uaPublic = unb64u(p256dhB64), authSecret = unb64u(authB64);
  const asKeys = fixed.keys || await crypto.subtle.generateKey({name: 'ECDH', namedCurve: 'P-256'}, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', asKeys.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, {name: 'ECDH', namedCurve: 'P-256'}, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({name: 'ECDH', public: uaKey}, asKeys.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = fixed.salt || crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const body = typeof payload === 'string' ? enc.encode(payload) : payload;
  // 0x02 marks the last (and only) record.
  const cipher = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv: nonce}, key, concat(body, new Uint8Array([2]))));
  const header = new Uint8Array(21 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, cipher);
}

// "Authorization: vapid t=<JWT>, k=<public key>" for one push service. Signed tokens are reused within a run.
export async function vapidAuthorization(vapid, endpoint, subject, now, cache = new Map()) {
  const aud = new URL(endpoint).origin;
  if (cache.has(aud)) return cache.get(aud);
  const part = obj => b64u(enc.encode(JSON.stringify(obj)));
  const unsigned = part({typ: 'JWT', alg: 'ES256'}) + '.' + part({aud, exp: now + 12 * 3600, sub: subject});
  const signature = await crypto.subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, vapid.key, enc.encode(unsigned));
  const value = `vapid t=${unsigned}.${b64u(signature)}, k=${vapid.publicKey}`;
  cache.set(aud, value);
  return value;
}

// Sends one notification. Returns {ok, gone} where gone means the browser unsubscribed (delete it).
export async function sendPush(sub, message, {vapid, subject, now, cache, env}) {
  if (!allowedEndpoint(sub.endpoint, env)) return {ok: false, gone: true};
  try {
    const body = await encryptPayload(JSON.stringify(message), sub.p256dh, sub.auth);
    const res = await fetch(sub.endpoint, {method: 'POST', body, headers: {
      Authorization: await vapidAuthorization(vapid, sub.endpoint, subject, now, cache),
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'normal'}});
    return {ok: res.status >= 200 && res.status < 300, gone: res.status === 404 || res.status === 410, status: res.status};
  } catch (e) {
    console.error('Push failed', logError(e).slice(0, 120));
    return {ok: false, gone: false};
  }
}
