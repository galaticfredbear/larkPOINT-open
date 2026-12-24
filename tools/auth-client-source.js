import { scryptAsync } from '@noble/hashes/scrypt.js';
const encoder = new TextEncoder();
const hex = b => Array.from(b, n => n.toString(16).padStart(2, '0')).join('');
const bytes = h => Uint8Array.from(h.match(/../g), p => parseInt(p, 16));

async function post(action, body) {
  const response = await fetch('/api/auth/' + action, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed.');
  return result;
}
function validate(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128)
    throw new Error('Use a password between 12 and 128 characters.');
}
async function readerProof(password, salt) {
  validate(password);
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({
    name:'PBKDF2', hash:'SHA-256', iterations:600000, salt:bytes(salt)
  }, key, 256)));
}
export async function register(username, password) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return post('register', {username, salt, proof:await readerProof(password, salt)});
}
export async function login(username, password) {
  const {salt} = await post('salt', {username});
  return post('login', {username, proof:await readerProof(password, salt)});
}
// Owner setup, run only in the owner's own browser by /setup. Mirrors tools/admin.mjs --local.
// Passwords never leave the page; the result is pasted into a Cloudflare secret by hand.
async function hmac(keyHex, message) {
  const key = await crypto.subtle.importKey('raw', bytes(keyHex), {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message))));
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function readExisting(text) {
  let e;
  try { e = JSON.parse(String(text).trim().replace(/^ADMIN_CREDENTIAL\s*=\s*/, '').replace(/^'([\s\S]*)'$/, '$1')); }
  catch { throw new Error('The current credential could not be read. Paste the whole value, from { to }.'); }
  if (!e || !/^[a-f0-9]{64}$/.test(e.key || '') || !uuid.test(e.adminId || '') || !uuid.test(e.ownerId || '') || !/^[a-z0-9_-]{3,32}$/.test(e.ownerName || ''))
    throw new Error('That does not look like a LarkPoint credential.');
  return e;
}
// With `existing`, the key, IDs and username are kept, so reader accounts keep working; only the owner's
// passwords change. `created` (set 2 minutes early to allow for clock differences) signs out older owner sessions.
export async function ownerCredential(ownerName, main, admin, existing) {
  const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
  let base;
  if (existing && String(existing).trim()) {
    const e = readExisting(existing);
    base = {adminId:e.adminId, ownerId:e.ownerId, ownerName:e.ownerName, key:e.key};
  } else {
    ownerName = typeof ownerName === 'string' ? ownerName.trim().toLowerCase() : '';
    if (!/^[a-z0-9_-]{3,32}$/.test(ownerName)) throw new Error('Use a username of 3–32 lowercase letters, numbers, underscores, or hyphens.');
    base = {adminId:crypto.randomUUID(), ownerId:crypto.randomUUID(), ownerName, key:random(32)};
  }
  validate(main); validate(admin);
  if (main === admin) throw new Error('Choose two different passwords.');
  ownerName = base.ownerName;
  const c = {...base, mainSalt:random(16), adminSalt:random(16), created:Math.floor(Date.now() / 1000) - 120};
  const mainKey = await readerProof(main, c.mainSalt);
  const adminKey = await scryptAsync(encoder.encode(admin), bytes(c.adminSalt), {N:32768, r:8, p:3, dkLen:32});
  c.mainVerifier = await hmac(c.key, 'reader:' + ownerName + ':' + mainKey);
  c.adminVerifier = await hmac(c.key, 'admin:' + hex(adminKey));
  adminKey.fill(0);
  return JSON.stringify(c);
}
// Reader self-service. Both re-check the current password on the server.
export async function changePassword(username, current, next) {
  validate(current); validate(next);
  if (current === next) throw new Error('Choose a new password that is different from the current one.');
  const {salt} = await post('salt', {username});
  const proof = await readerProof(current, salt);
  const newSalt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return post('password', {proof, newSalt, newProof:await readerProof(next, newSalt)});
}
export async function deleteAccount(username, password) {
  const {salt} = await post('salt', {username});
  return post('delete', {proof:await readerProof(password, salt)});
}
export async function requestAdmin(password) {
  validate(password);
  const {salt} = await post('admin/salt', {});
  const proof = await scryptAsync(encoder.encode(password), bytes(salt), {N:32768, r:8, p:3, dkLen:32});
  try { return await post('admin/request', {proof:hex(proof)}); }
  finally { proof.fill(0); }
}
