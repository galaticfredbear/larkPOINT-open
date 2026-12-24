import { ownerCredential } from './auth-client.js';

const $ = id => document.getElementById(id);
const form = $('setup'), error = $('error'), make = $('make');
const output = $('output'), result = $('result'), copied = $('copied');

// Usernames are stored in lowercase; show that while typing so sign-in later matches.
$('username').addEventListener('input', e => { e.target.value = e.target.value.toLowerCase(); });
// When keeping an existing key, the username comes from the pasted credential.
$('existing').addEventListener('input', () => {
  const keeping = Boolean($('existing').value.trim());
  $('username').required = !keeping;
  $('username').disabled = keeping;
  $('username-label').hidden = keeping;
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (make.disabled) return;
  error.textContent = '';
  if ($('main-pass').value !== $('main-confirm').value) { error.textContent = 'The main passwords do not match.'; return; }
  if ($('admin-pass').value !== $('admin-confirm').value) { error.textContent = 'The admin passwords do not match.'; return; }
  make.disabled = true;
  make.textContent = 'Working… (this can take a few seconds)';
  try {
    output.value = await ownerCredential($('username').value, $('main-pass').value, $('admin-pass').value, $('existing').value);
    for (const id of ['main-pass','main-confirm','admin-pass','admin-confirm','existing']) $(id).value = '';
    result.hidden = false;
    result.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  } catch (e) {
    error.textContent = e.message;
  } finally {
    make.disabled = false;
    make.textContent = 'Create credential';
  }
});

$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(output.value); copied.textContent = 'Copied. Paste it into the Cloudflare secret field.'; }
  catch { output.select(); copied.textContent = 'Select the text above and copy it manually.'; }
});

$('clear').addEventListener('click', () => {
  output.value = ''; result.hidden = true; form.reset(); copied.textContent = '';
});

// Notification key (VAPID): an ECDSA P-256 key pair made by the browser. Only the private key (as JSON) is shown;
// the site works out the public half from it.
$('push-make').addEventListener('click', async () => {
  const button = $('push-make');
  button.disabled = true;
  try {
    const pair = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    $('push-output').value = JSON.stringify({kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d});
    $('push-result').hidden = false;
    $('push-copied').textContent = '';
  } catch {
    $('push-copied').textContent = 'This browser could not create the key. Try a current version of Chrome, Edge, Firefox or Safari.';
    $('push-result').hidden = false;
  } finally {
    button.disabled = false;
  }
});
$('push-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('push-output').value); $('push-copied').textContent = 'Copied. Paste it into the Cloudflare secret named VAPID_KEY.'; }
  catch { $('push-output').select(); $('push-copied').textContent = 'Select the text above and copy it manually.'; }
});
$('push-clear').addEventListener('click', () => {
  $('push-output').value = ''; $('push-result').hidden = true; $('push-copied').textContent = '';
});
