// History tools (history.js, history/all.js). Run from the project folder; add a place (usa, europe, uk) for only its moments:
//   node tools/history.mjs links    checks that every moment's source links still open (over the network, so it isn't
//                                   part of npm test). A few official sites refuse scripts: open those in a browser.
//   node tools/history.mjs check    the same checks npm test runs, with each problem on its own line
import {existsSync} from 'node:fs';
import {historyProblems} from '../history.js';
import {TIMELINES} from '../history/all.js';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const saved = file => existsSync(new URL('../public/history/img/' + file, import.meta.url));
const command = process.argv[2], lists = Object.entries(TIMELINES).filter(([country]) => !process.argv[3] || country === process.argv[3]);

if (command === 'links') {
  let bad = 0;
  for (const m of lists.flatMap(([, moments]) => moments)) for (const s of m.sources) {
    let status;
    try { status = (await fetch(s.url, {headers: {'User-Agent': UA}, redirect: 'follow', signal: AbortSignal.timeout(30000)})).status; }
    catch (e) { status = 'no answer (' + (e.cause?.code || e.name) + ')'; }
    if (status !== 200) bad++;
    console.log(`${status === 200 ? 'ok  ' : 'FAIL'} ${status} ${m.id} ${s.url}`);
  }
  console.log(bad ? `${bad} ${bad === 1 ? 'link needs' : 'links need'} a look.` : 'Every source opens.');
  process.exitCode = bad ? 1 : 0;
} else if (command === 'check') {
  const problems = lists.flatMap(([country, moments]) => historyProblems(moments, {fileExists: saved, country}));
  for (const p of problems) console.log(p);
  console.log(problems.length ? `${problems.length} problems.` : `All ${lists.reduce((n, [, moments]) => n + moments.length, 0)} moments pass.`);
  process.exitCode = problems.length ? 1 : 0;
} else {
  console.log('Usage: node tools/history.mjs links | check');
  process.exitCode = 1;
}
