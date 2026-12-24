// The check after each deploy (tools/deploy.mjs). Once the new version is live, the deploy opens the homepage, the newest
// story, that story's share picture and /api/health, the same pages that get checked by hand after a deploy. The result
// is printed in the build log and kept in app_state for Review → Site health. A failed check only warns: the site is
// already live by then, and the build stays green. Its User-Agent says it's a tool, so it's never counted as a reader
// (views.js).
export const CHECK_KEY = 'deploy_check';
export const CHECK_AGENT = 'larkpoint-deploy-check/1.0';
export const CHECK_TIMEOUT = 15000;   // milliseconds for one request
export const CHECK_TRIES = 3;         // tries for each page, a few seconds apart, while the new version reaches every server
const WAIT = 4000;                    // milliseconds before the 2nd try, twice that before the 3rd

// The newest story in the RSS feed (newest first): its number, or 0 if the feed has none.
export function newestStory(xml) {
  const m = /<item>[\s\S]*?<link>[^<]*\/story\/(\d{1,9})<\/link>/.exec(String(xml ?? ''));
  return m ? Number(m[1]) : 0;
}

// What gets checked, in order. Without a story, the story and its picture can't be checked (judged as failed).
export function checkList(host, story) {
  const site = `https://${host}`;
  return [
    {name: 'Homepage', url: `${site}/`, expect: 'page'},
    {name: story ? `Story ${story}` : 'Newest story', url: story ? `${site}/story/${story}` : '', expect: 'page'},
    {name: 'Share picture', url: story ? `${site}/og/story/${story}.png` : '', expect: 'png'},
    {name: 'Health', url: `${site}/api/health`, expect: 'health'},
  ];
}

const PNG = [0x89, 0x50, 0x4e, 0x47];
// Whether an answer is right. answer: {status, type, text?, bytes?, json?}. Returns '' when it is, or what's wrong.
export function judge(expect, answer) {
  const {status, type = ''} = answer;
  if (status >= 300 && status < 400) return `got ${status} (a redirect)${expect === 'png' ? ' instead of the picture' : ''}`;
  if (status !== 200) return `got ${status} instead of 200`;
  if (expect === 'page') {
    if (!type.includes('text/html')) return `got ${type || 'no content type'} instead of a page`;
    if (!/<title>[^<]*LarkPoint[^<]*<\/title>/.test(answer.text ?? '')) return 'the page has no LarkPoint title';
    return '';
  }
  if (expect === 'png') {
    if (!type.startsWith('image/png')) return `got ${type || 'no content type'} instead of a PNG`;
    const b = answer.bytes ?? [];
    return PNG.every((x, i) => b[i] === x) ? '' : 'the picture isn\'t a PNG file';
  }
  if (expect === 'health') {
    const j = answer.json;
    if (!j || j.ok !== true) return 'the site says its database isn\'t answering';
    return typeof j.version === 'string' && j.version ? '' : 'no version listed';
  }
  return 'unknown check';
}

// Plain text for the build log and the database: printable characters only, cut short.
const plain = (value, max) => String(value ?? '').replace(/[^\x20-\x7e]/g, '').slice(0, max);
const why = error => error?.name === 'TimeoutError' || error?.name === 'AbortError'
  ? `no answer within ${CHECK_TIMEOUT / 1000} seconds` : `couldn't connect (${plain(error?.cause?.code || error?.name || 'error', 40)})`;

// One request, read the way its check needs.
async function ask(fetcher, url, expect) {
  const res = await fetcher(url, {redirect: 'manual', signal: AbortSignal.timeout(CHECK_TIMEOUT),
    headers: {'User-Agent': CHECK_AGENT, 'Cache-Control': 'no-cache'}});
  const answer = {status: res.status, type: res.headers.get('Content-Type') || ''};
  if (res.status === 200) {
    if (expect === 'png') answer.bytes = [...new Uint8Array(await res.arrayBuffer()).subarray(0, 8)];
    else if (expect === 'health') answer.json = await res.json().catch(() => null);
    else answer.text = await res.text();
  } else await res.body?.cancel();
  return answer;
}

// Runs every check, each with up to 3 tries. fetcher and wait are swapped out in the tests.
export async function runChecks({host, commit = '', fetcher = globalThis.fetch,
  wait = ms => new Promise(done => setTimeout(done, ms)), clock = Date.now}) {
  let story = 0, version = '';
  for (let attempt = 1; attempt <= CHECK_TRIES && !story; attempt++) {
    if (attempt > 1) await wait(WAIT * (attempt - 1));
    try {
      const res = await fetcher(`https://${host}/feed.xml`, {signal: AbortSignal.timeout(CHECK_TIMEOUT), headers: {'User-Agent': CHECK_AGENT}});
      if (res.ok) story = newestStory(await res.text());
      else await res.body?.cancel();
    } catch { /* the story checks below say what's wrong */ }
  }
  const checks = [];
  for (const c of checkList(host, story)) {
    let result = {name: c.name, ok: false, status: 0, ms: 0, problem: 'no public story found in the RSS feed'};
    for (let attempt = 1; c.url && attempt <= CHECK_TRIES; attempt++) {
      if (attempt > 1) await wait(WAIT * (attempt - 1));
      const started = clock();
      try {
        const answer = await ask(fetcher, c.url, c.expect);
        const problem = judge(c.expect, answer);
        result = {name: c.name, ok: !problem, status: answer.status, ms: Math.round(clock() - started), problem};
        if (c.expect === 'health' && answer.json?.version) version = plain(answer.json.version, 36);
      } catch (error) {
        result = {name: c.name, ok: false, status: 0, ms: Math.round(clock() - started), problem: why(error)};
      }
      if (result.ok) break;
    }
    checks.push(result);
  }
  return {at: Math.floor(clock() / 1000), passed: checks.every(c => c.ok), commit: /^[0-9a-f]{7,40}$/.test(commit) ? commit.slice(0, 7) : '',
    story, version, checks};
}

// The build log's summary.
export function checkLines(result, host) {
  const lines = [`Live site check (https://${host}): ${result.passed ? 'passed' : 'FAILED'}`];
  for (const c of result.checks)
    lines.push(`  ${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.ok ? (c.status ? `${c.status} in ${c.ms} ms` : `ok in ${c.ms} ms`) : c.problem}`);
  if (!result.passed) lines.push('Warning: the site is deployed, but the check above failed. Open the failing page to see what readers get.');
  return lines;
}

// Only these fields, checked and cut to size, go into the database and come back out of it.
export function cleanCheck(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.checks)) return null;
  const int = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max ? n : 0;
  const checks = value.checks.slice(0, 8).map(c => ({name: plain(c?.name, 40), ok: c?.ok === true, status: int(c?.status, 999),
    ms: int(c?.ms, 3600000), problem: plain(c?.problem, 120)}));
  return {at: int(value.at, 1e11), passed: value.passed === true && checks.length > 0 && checks.every(c => c.ok),
    commit: /^[0-9a-f]{7}$/.test(value.commit) ? value.commit : '', story: int(value.story, 1e9), version: plain(value.version, 36), checks};
}
// The SQL that keeps the result (run by tools/deploy.mjs with wrangler d1 execute).
export function storeCheck(result) {
  const value = JSON.stringify(cleanCheck(result)).replace(/'/g, "''");
  return `INSERT INTO app_state(key,value) VALUES('${CHECK_KEY}','${value}') ON CONFLICT(key) DO UPDATE SET value=excluded.value`;
}
// Reading it back for Review → Site health: null if there's none yet or it can't be read.
export function readCheck(value) {
  try { return cleanCheck(JSON.parse(value)); } catch { return null; }
}
