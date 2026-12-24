#!/usr/bin/env node
// Translated stories (translations.js): check a batch of Claude translations, then print the SQL that adds them to
// Review > Translations as pending. Nothing here touches the database: run the printed SQL with D1 (the Cloudflare API,
// or wrangler d1 execute DB --remote --file). The owner approves each translation in Review before readers see it.
//
//   node tools/translations.mjs check FILE.json   every translation's errors and warnings (exit 1 on an error)
//   node tools/translations.mjs sql FILE.json     the same checks, then one INSERT per translation (none on an error)
//
// FILE.json: {"translations": [{"story": {"id", "title", "summary", "unclear", "facts"}, "lang": "es" | "pt" | "zh",
//   "title", "summary", "unclear", "facts"}]}. "story" is the English story exactly as the database has it now (facts
//   as stored), so the translation shows only until the English changes. Translate every field, keep every name,
//   number, date and quote, and keep the facts' kinds and how many names and places each lists.
import fs from 'node:fs';
import {checkTranslation, translationInsert} from '../translations.js';

const [command, file] = process.argv.slice(2);
if (!['check', 'sql'].includes(command) || !file) {
  console.error('Usage: node tools/translations.mjs check|sql FILE.json');
  process.exit(2);
}
let doc;
try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.error(`Can't read ${file}: ${e.message}`); process.exit(2); }
const list = Array.isArray(doc?.translations) ? doc.translations : null;
if (!list?.length) { console.error('The file needs {"translations": [...]} with at least one translation.'); process.exit(2); }

// In sql mode only the SQL goes to the standard output, so it can be run as it is; the rest goes to the error output.
const say = command === 'sql' ? console.error : console.log;
let failed = 0;
const seen = new Set(), out = [];
for (const [i, tr] of list.entries()) {
  const {errors, warnings} = checkTranslation(tr.story, tr);
  const id = `${i + 1}. story ${tr.story?.id ?? '?'} → ${tr.lang ?? '?'}`;
  const key = `${tr.story?.id}:${tr.lang}`;
  if (seen.has(key)) errors.push('this story and language are in the file twice.');
  seen.add(key);
  if (command === 'check' || errors.length || warnings.length) {
    say(`${id}: ${errors.length ? 'ERROR' : warnings.length ? 'check the warnings' : 'OK'}`);
    for (const e of errors) say(`   ERROR ${e}`);
    for (const w of warnings) say(`   warning ${w}`);
  }
  if (errors.length) failed++;
  else out.push(translationInsert(tr.story, tr));
}
if (failed) {
  console.error(`${failed} of ${list.length} ${list.length === 1 ? 'translation has' : 'translations have'} errors.${command === 'sql' ? ' No SQL printed.' : ''}`);
  process.exit(1);
}
if (command === 'sql') console.log(out.join('\n'));
else console.log(`All ${list.length} checked.`);
