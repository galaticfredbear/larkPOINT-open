// Names that would pass for LarkPoint's own people (staffnames.js): new accounts can't take one, and accounts that
// already exist keep theirs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {looksLikeStaff} from '../staffnames.js';
import {READY, site} from './helpers/worker.mjs';

test('staff names: whatever reads as LarkPoint\'s own is one, however it\'s spelled', () => {
  for (const name of ['admin', 'the-admin', 'admin_7', 'siteadmin', 'administrator', 'adm1n', '4dmin', 'a_d_m_i_n', 'larkpoint', 'lark_point', 'larkpointnews', 'l4rkp0int', '1arkpoint', 'larkpoint-support',
    'moderator', 'm0derator2', 'mod', 'mods', 'mod_team', 'staff', 'news-staff', 'official', 'official_news', 'editor', 'the-editor', 'support', 'support-team', 'help_desk', 'owner', 'root', 'system', 'security', 'webmaster', 'Admin', 'Ádmin', 'Lark Point'])
    assert.equal(looksLikeStaff(name), true, name);
});
test('staff names: ordinary names with those letters inside are fine', () => {
  for (const name of ['robin', 'lark', 'larkspur', 'lark_fan', 'badminton_fan', 'flagstaff', 'modern_art', 'model_t', 'officer_owl', 'supporter_1', 'support_ukraine', 'editorial', 'dog-owner', 'root_beer', 'system_of_a_down', 'rooter', 'security_guy_joe', 'wren2026', '', null])
    assert.equal(looksLikeStaff(name), false, String(name));
});

test('staff names: a new account can\'t take one and hears why; signing in with an older one still works as before', {skip: !READY}, async () => {
  const s = await site(), make = username => s.ask('/api/auth/register', {body: {username, salt: 'a'.repeat(32), proof: 'b'.repeat(64)}});
  const refused = await make('LarkPoint_Admin');
  assert.equal(refused.status, 400);
  assert.equal(refused.body.error, 'That name looks like LarkPoint\'s own. Choose another username.');
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM users WHERE username LIKE '%admin%'").get().n, 0);
  assert.equal((await make('badminton_fan')).status, 200);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM users WHERE username='badminton_fan'").get().n, 1);
  s.db.prepare("INSERT INTO users(id,username,salt,verifier) VALUES('older','admin_anna','c','d')").run();
  const older = await s.ask('/api/auth/login', {body: {username: 'admin_anna', proof: 'b'.repeat(64)}});
  assert.doesNotMatch(older.body.error, /looks like/, 'only the password decides');
});
