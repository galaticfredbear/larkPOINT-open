// Older browsers still read LarkPoint (iPhones that stopped at iOS 15, older Chromebooks). The scripts the site sends
// to readers' browsers stay away from built-in methods those browsers don't have: one of them stopping a script is
// what Review → Site health → "Page errors" showed ("TEXT_SIZES.at is not a function", Safari before 15.4).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';

const dir = new URL('../public/', import.meta.url);
const scripts = readdirSync(dir).filter(name => name.endsWith('.js'));

// [pattern, what it is, the first Safari that has it]
const NEWER = [
  [/\.at\(/, 'Array/String .at()', '15.4'],
  [/\bObject\.hasOwn\(/, 'Object.hasOwn()', '15.4'],
  [/\bstructuredClone\(/, 'structuredClone()', '15.4'],
  [/\.findLast(?:Index)?\(/, '.findLast()', '15.4'],
  [/\.to(?:Sorted|Reversed|Spliced)\(/, '.toSorted() and friends', '16'],
  [/\bAbortSignal\.timeout\(/, 'AbortSignal.timeout()', '16'],
  [/\bObject\.groupBy\(|\bMap\.groupBy\(/, 'groupBy()', '17.4'],
  [/\bPromise\.withResolvers\(/, 'Promise.withResolvers()', '17.4'],
  [/\bArray\.fromAsync\(/, 'Array.fromAsync()', '16.4'],
];

test('compat: the site’s own browser scripts avoid built-ins that older browsers lack', () => {
  assert.ok(scripts.includes('app.js'), 'found the scripts');
  for (const name of scripts) {
    const lines = readFileSync(new URL(name, dir), 'utf8').split('\n');
    lines.forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '');
      for (const [pattern, what, safari] of NEWER)
        assert.doesNotMatch(code, pattern, `public/${name}:${i + 1} uses ${what} (Safari ${safari}+): ${line.trim().slice(0, 120)}`);
    });
  }
});
