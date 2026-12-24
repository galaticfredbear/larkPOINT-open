// The "Short maintenance happening" notice. tools/deploy.mjs turns it on about 90 seconds before a deploy goes live and
// off once everything is deployed (deploys readers can't notice skip it, see noticeNeeded below). While it's on, the site shows it at the top of every page (worker.js), and open tabs
// pick it up from the LarkPoint-Maintenance header on API answers (public/app.js).
// It's one row in app_state, "<until>:<build>". The notice switches itself off at <until> (seconds), so a deploy that
// stops halfway can't leave it up for long.
export const NOTICE_KEY = 'maintenance';
export const NOTICE_HEADER = 'LarkPoint-Maintenance';
export const NOTICE_LEAD = 90;            // seconds the notice shows before the new version goes live
export const NOTICE_LONGEST = 10 * 60;    // it switches itself off after this many seconds at most
const CHECK_EVERY = 10000;                // each copy of the Worker looks at the row at most every 10 seconds
const VALUE = /^(\d{9,11}):([A-Za-z0-9-]{1,64})$/;

// When a stored notice ends (seconds), or 0 if it's off, over, unreadable or set implausibly far ahead.
export function noticeUntil(value, t = Math.floor(Date.now() / 1000)) {
  const m = VALUE.exec(String(value ?? ''));
  const until = m ? Number(m[1]) : 0;
  return until > t && until <= t + NOTICE_LONGEST + 60 ? until : 0;
}

let cached = {at: -Infinity, value: ''};
// Whether the notice is on. If the database can't answer, the notice stays off and the page works as usual.
export async function maintenanceOn(env, now = Date.now()) {
  if (now - cached.at >= CHECK_EVERY) {
    let value = '';
    try { value = (await env.DB.prepare('SELECT value FROM app_state WHERE key=?').bind(NOTICE_KEY).first())?.value ?? ''; }
    catch { /* leave it off */ }
    cached = {at: now, value};
  }
  return noticeUntil(cached.value, Math.floor(now / 1000)) > 0;
}
export const forgetNotice = () => { cached = {at: -Infinity, value: ''}; };

// For tools/deploy.mjs: the SQL that turns the notice on for one build, and off again. A newer build's notice ends later,
// so an older build finishing can't switch it off, and the newest build also clears any notice an older build left behind.
const buildName = id => String(id ?? '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 64) || 'deploy';
export function noticeOn(id, t = Math.floor(Date.now() / 1000)) {
  const until = t + NOTICE_LONGEST, value = `${until}:${buildName(id)}`;
  return {until, value, sql: `INSERT INTO app_state(key,value) VALUES('${NOTICE_KEY}','${value}') ON CONFLICT(key) DO UPDATE SET value=excluded.value`};
}
export const noticeOff = until => `UPDATE app_state SET value='' WHERE key='${NOTICE_KEY}' AND value<>''
  AND CAST(substr(value,1,instr(value,':')-1) AS INTEGER)<=${Math.floor(Number(until)) || 0}`;

// No notice when readers can't notice the deploy: a drafts run's push only adds drafts waiting for review and the run's
// report, and docs or tests change nothing on the site. tools/deploy.mjs stores a fingerprint of the files that reach the
// site after each deploy (CODE_KEY) and compares the next one with it. Anything else, or anything it can't check, shows
// the notice as usual.
export const CODE_KEY = 'deployed_code';
// Files that never reach the site: database changes (checked one by one below), tests, tools run on a computer or in the
// build, brand pictures and docs.
export const offSite = path => /^(migrations|tests|tools|brand)\//.test(path) || /\.md$/i.test(path);
// A drafts run's migration: named like one, and every line a comment, a draft that waits for review, or the run's report.
const QUIET_NAME = /^\d{4}_(drafts|run)_\d{8}_[a-z0-9_]+\.sql$/;
const quietLine = line => !line.trim() || line.startsWith('--') || line.startsWith('INSERT INTO runs(') ||
  (line.startsWith('INSERT OR IGNORE INTO stories(') && line.includes("'pending'"));
export const quietMigration = (name, sql) =>
  QUIET_NAME.test(name) && !String(sql).includes("'published'") && String(sql).split('\n').every(quietLine);
// code: this deploy's fingerprint (null if it couldn't be made), deployed: the stored one, pending: [{name, sql}].
export const noticeNeeded = ({code, deployed, pending}) =>
  !code || code !== deployed || !pending.every(m => quietMigration(m.name, m.sql));
export function storeCode(code) {
  if (!/^[0-9a-f]{64}$/.test(code)) throw new Error('Not a fingerprint.');
  return `INSERT INTO app_state(key,value) VALUES('${CODE_KEY}','${code}') ON CONFLICT(key) DO UPDATE SET value=excluded.value`;
}
