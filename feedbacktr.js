// Feedback sent from a page in another language: the editor reads it in English. Workers AI (m2m100, the AI binding)
// translates the title and message once, when the feedback arrives. The original is always kept and shown too; if the
// translation fails or the binding is missing, the editor just sees the original.
export const FEEDBACK_LANGS = {es: 'Spanish', pt: 'Portuguese (Brazil)', zh: 'Chinese (Simplified)'};
export const TRANSLATE_MODEL = '@cf/meta/m2m100-1.2b';
const TRANSLATE_TIMEOUT = 8000;   // milliseconds; feedback is saved either way

// The interface language a reader sent ('es', 'pt' or 'zh'), or null for English or anything else.
export const feedbackLang = value => Object.hasOwn(FEEDBACK_LANGS, value) ? value : null;

// One text into English, or null when it can't be translated right now.
export async function toEnglish(env, lang, text) {
  if (!env?.AI || !feedbackLang(lang) || !text) return null;
  let timer;
  try {
    const answer = await Promise.race([
      env.AI.run(TRANSLATE_MODEL, {text, source_lang: lang, target_lang: 'en'}),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), TRANSLATE_TIMEOUT); })]);
    const out = typeof answer?.translated_text === 'string' ? answer.translated_text.trim() : '';
    return out && out !== text.trim() ? out : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// The title and message in English: {title_en, message_en}, each null when there is nothing to show.
export async function feedbackInEnglish(env, lang, title, message) {
  const [title_en, message_en] = await Promise.all([toEnglish(env, lang, title), toEnglish(env, lang, message)]);
  return {title_en, message_en};
}
