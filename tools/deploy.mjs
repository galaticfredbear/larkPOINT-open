// `npm run deploy`: create the D1 database if it does not exist yet, apply
// migrations, then deploy the Worker. Runs the same way in Cloudflare Workers
// Builds and on Windows, macOS or Linux (no shell commands involved).
import {execFileSync, spawn} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {readdirSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {noticeOn, noticeOff, NOTICE_LEAD, CODE_KEY, offSite, noticeNeeded, storeCode} from '../maintenance.js';
import {runChecks, checkLines, storeCheck} from '../deploycheck.js';

// Workers Builds runs this for pushes to ANY branch. Only main may change the live database or deploy to production.
const branch = process.env.WORKERS_CI_BRANCH;
if (branch && branch !== 'main') {
  console.log(`Branch "${branch}" is not main: skipping database migrations and the production deploy.`);
  process.exit(0);
}

const require = createRequire(import.meta.url);
const pkg = require.resolve('wrangler/package.json');
const bin = resolve(dirname(pkg), require(pkg).bin.wrangler);

function wrangler(args, capture = false, env = process.env) {
  return new Promise((accept, reject) => {
    const child = spawn(process.execPath, [bin, ...args], {env, stdio: ['inherit', capture ? 'pipe' : 'inherit', 'inherit']});
    let out = '';
    if (capture) child.stdout.on('data', chunk => { out += chunk; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? accept(out) : reject(new Error(`"wrangler ${args.join(' ')}" failed.`)));
  });
}

const config = JSON.parse(readFileSync(new URL('../wrangler.json', import.meta.url), 'utf8'));
const db = config.d1_databases?.[0];
if (!db?.database_name || !db.binding) throw new Error('wrangler.json needs a D1 database with "binding" and "database_name".');

let created = false;
if (!db.database_id) {
  const out = await wrangler(['d1', 'list', '--json'], true);
  const list = JSON.parse(out.slice(out.indexOf('[')));
  if (list.some(d => d.name === db.database_name)) {
    console.log(`Found D1 database "${db.database_name}".`);
  } else {
    console.log(`D1 database "${db.database_name}" not found. Creating it now (free plan).`);
    await wrangler(['d1', 'create', db.database_name, '--update-config=false']);
    created = true;
  }
}

// A fingerprint of every file that reaches the site (maintenance.js says which don't), read from disk. Null when git
// isn't there to list them (a deploy from the ZIP), so the notice shows.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function siteCode() {
  try {
    const files = execFileSync('git', ['ls-files', '-z'], {cwd: ROOT, encoding: 'utf8'}).split('\0').filter(f => f && !offSite(f)).sort();
    const hash = createHash('sha256');
    for (const file of files) hash.update(file + '\0').update(readFileSync(resolve(ROOT, file))).update('\0');
    return files.length ? hash.digest('hex') : null;
  } catch { return null; }
}
// Whether readers could notice this deploy: the site's files changed since the last deploy, or a migration that isn't a
// drafts run's waits to be applied. If the live database can't say, they could.
async function readersNotice(code) {
  if (!code) return true;
  try {
    const sql = `SELECT (SELECT value FROM app_state WHERE key='${CODE_KEY}') AS code,(SELECT json_group_array(name) FROM d1_migrations) AS done`;
    const out = await wrangler(['d1', 'execute', db.binding, '--remote', '--yes', '--json', '--command', sql], true);
    const row = JSON.parse(out.slice(out.indexOf('[')))[0].results[0];
    const done = new Set(JSON.parse(row.done));
    const dir = resolve(ROOT, db.migrations_dir || 'migrations');
    const pending = readdirSync(dir).filter(name => name.endsWith('.sql') && !done.has(name))
      .map(name => ({name, sql: readFileSync(resolve(dir, name), 'utf8')}));
    return noticeNeeded({code, deployed: row.code, pending});
  } catch (error) {
    console.log(`Couldn't check what this deploy changes (${error.message}), so the maintenance notice shows.`);
    return true;
  }
}

// "Short maintenance happening" (maintenance.js): the site shows the notice for about 90 seconds before anything changes,
// and it's turned off once everything is deployed. If it can't be turned on, the deploy goes ahead without it. A brand-new
// database doesn't have the table for it yet, so the very first deploy skips it, and so does a deploy readers can't
// notice (only drafts waiting for review, docs or tests changed).
const code = siteCode();
let notice = null;
if (!created && !await readersNotice(code)) {
  console.log('Nothing readers see changes in this deploy (only drafts waiting for review, docs or tests), so no maintenance notice.');
} else if (!created) {
  const on = noticeOn(process.env.WORKERS_CI_BUILD_UUID || randomUUID());
  try {
    await wrangler(['d1', 'execute', db.binding, '--remote', '--yes', '--command', on.sql]);
    notice = on;
    console.log(`Maintenance notice is on. The new version goes live in ${NOTICE_LEAD} seconds.`);
    await sleep(NOTICE_LEAD * 1000);
  } catch (error) {
    console.log(`Warning: the maintenance notice could not be turned on (${error.message}). Deploying without it.`);
  }
}

let deployed = false;
try {
  // A brand-new database can take a moment to become visible; retry a few times.
  for (let attempt = 1; ; attempt++) {
    try {
      await wrangler(['d1', 'migrations', 'apply', db.binding, '--remote']);
      break;
    } catch (error) {
      if (!created || attempt >= 4) throw error;
      console.log('Waiting for the new database to be ready…');
      await sleep(5000 * attempt);
    }
  }

  await wrangler(['deploy']);
  deployed = true;
  // Remembered for the next deploy's check above. If it can't be saved, the next deploy just shows the notice.
  if (code) {
    try {
      await wrangler(['d1', 'execute', db.binding, '--remote', '--yes', '--command', storeCode(code)]);
    } catch (error) {
      console.log(`Warning: this deploy's fingerprint wasn't saved (${error.message}). The next deploy shows the maintenance notice.`);
    }
  }

  // Separate Workers, with "npm run deploy -- --extras" only: the uptime check (uptime/) and the
  // share pictures (cards/). If one fails, the website is already deployed, so this only warns.
  // Workers Builds tells wrangler which Worker the build is for (WRANGLER_CI_OVERRIDE_NAME, WRANGLER_CI_MATCH_TAG), and
  // with those set wrangler would deploy these under the website's name, replacing the website. So their deploys run
  // without them, and each names its Worker.
  const extraEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('WRANGLER_CI_')));
  if (process.argv.includes('--extras')) for (const [config, name, what] of [
    ['uptime/wrangler.jsonc', 'larkpoint-uptime', 'the uptime check'],
    ['cards/wrangler.jsonc', 'larkpoint-cards', 'the share pictures'],
  ]) {
    try {
      await wrangler(['deploy', '--config', config, '--name', name], false, extraEnv);
    } catch (error) {
      console.log(`Warning: ${what} was not deployed (${error.message}). The website deploy above is done.`);
    }
  }
} finally {
  // Off again, whether the deploy worked or not. A newer build's notice is left alone (maintenance.js).
  if (notice) {
    try {
      await wrangler(['d1', 'execute', db.binding, '--remote', '--yes', '--command', noticeOff(notice.until)]);
      console.log('Maintenance notice is off.');
    } catch (error) {
      console.log(`Warning: the maintenance notice could not be turned off (${error.message}). It switches itself off by ${new Date(notice.until * 1000).toISOString()}.`);
    }
  }
}

// The check after the deploy (deploycheck.js): the homepage, the newest story, its share picture and /api/health, as a
// reader's browser would get them. It runs once everything above is deployed and the notice is off. A failure only
// warns, and the result is kept for Review → Site health. A brand-new database has nothing to check yet.
if (deployed && !created) {
  const host = config.vars?.SITE_HOST;
  if (!host) console.log('No SITE_HOST in wrangler.json, so the live site isn\'t checked.');
  else {
    const result = await runChecks({host, commit: process.env.WORKERS_CI_COMMIT_SHA || ''});
    for (const line of checkLines(result, host)) console.log(line);
    try {
      await wrangler(['d1', 'execute', db.binding, '--remote', '--yes', '--command', storeCheck(result)]);
    } catch (error) {
      console.log(`Warning: the check's result wasn't saved for Review → Site health (${error.message}).`);
    }
  }
}
