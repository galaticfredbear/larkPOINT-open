// Feedback from a page in another language (feedbacktr.js): the editor gets an English translation, and the original
// is always kept. A missing AI binding, an error or a slow answer never stops the feedback from being saved.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {feedbackLang, toEnglish, feedbackInEnglish, TRANSLATE_MODEL} from '../feedbacktr.js';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('feedbackLang: only the site\'s other interface languages', () => {
  for (const code of ['es', 'pt', 'zh']) assert.equal(feedbackLang(code), code);
  for (const v of ['en', 'fr', '', null, undefined, 'toString', '__proto__', 7]) assert.equal(feedbackLang(v), null);
});

test('toEnglish asks Workers AI for an English translation', async () => {
  const calls = [];
  const env = {AI: {run: async (model, input) => { calls.push([model, input]); return {translated_text: ' The button is wrong '}; }}};
  assert.equal(await toEnglish(env, 'pt', 'O botão está errado'), 'The button is wrong');
  assert.deepEqual(calls, [[TRANSLATE_MODEL, {text: 'O botão está errado', source_lang: 'pt', target_lang: 'en'}]]);
});

test('toEnglish gives null when it can\'t help', async () => {
  const same = {AI: {run: async (m, i) => ({translated_text: i.text})}};
  const broken = {AI: {run: async () => { throw new Error('down'); }}};
  const odd = {AI: {run: async () => ({})}};
  assert.equal(await toEnglish({}, 'pt', 'Olá'), null, 'no binding');
  assert.equal(await toEnglish(same, 'en', 'Hello'), null, 'English needs nothing');
  assert.equal(await toEnglish(same, 'pt', 'LarkPoint'), null, 'unchanged text');
  assert.equal(await toEnglish(broken, 'es', 'Hola'), null, 'error');
  assert.equal(await toEnglish(odd, 'zh', '你好'), null, 'no text in the answer');
});

test('feedbackInEnglish translates the title and the message', async () => {
  const env = {AI: {run: async (m, i) => ({translated_text: 'EN: ' + i.text})}};
  assert.deepEqual(await feedbackInEnglish(env, 'es', 'Título', 'Mensaje largo'), {title_en: 'EN: Título', message_en: 'EN: Mensaje largo'});
});

test('the worker saves the original with its language and the English, and Review shows both', () => {
  const worker = read('worker.js'), app = read('public/app.js'), migration = read('migrations/0348_feedback_translation.sql');
  assert.match(worker, /const lang=feedbackLang\(data\.lang\), aboutTranslation=lang && data\.about==='translation' \? 1 : 0;/);
  assert.match(worker, /INSERT INTO feedback\(title,message,user_id,created_at,lang,about_translation,title_en,message_en\)/);
  assert.match(worker, /f\.lang,f\.about_translation,f\.title_en,f\.message_en,u\.username FROM feedback f/);
  for (const column of ['lang', 'about_translation', 'title_en', 'message_en']) assert.match(migration, new RegExp(`ADD COLUMN ${column} `));
  // The form sends the reader's interface language, and the link only shows in another language.
  assert.match(app, /\.\.\.\(other \? \{lang,\.\.\.\(translating \? \{about:'translation'\} : \{\}\)\} : \{\}\)/);
  assert.match(app, /if \(language\(\) !== 'en' && !document\.querySelector\('#translation-feedback'\)\)/);
  assert.match(app, /In English \(automatic translation\):/);
});
