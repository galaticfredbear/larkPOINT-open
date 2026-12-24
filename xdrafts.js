// Review → Post to X → "Posts about LarkPoint": ready-made X posts about the site itself (new languages, new desks,
// how review works), each in English, Spanish, Portuguese (Brazil) and Chinese (Simplified). They are written by
// Claude in a chat with the owner and kept here, not in the database, so they need no migration. Only unlocked
// admins can see them (they come with the Review data). Nothing here posts to X: the owner copies a post, or opens
// X with it filled in, and presses Post there. "Mark posted" is kept in app_state as xdraft:<id>:<lang> keys.
//
// Rules for new posts: nothing that isn't live yet.
// Each text must fit X's 280 (tests/xdrafts.test.mjs checks it, counting a bare link as 23 like X does).
// A post about something that goes live later says when with `from` (unix seconds): Review shows it from then on, and
// `until` hides one that would no longer be true.
import {YEAR, YEAR_REVEAL} from './public/pages.js';

export const X_DRAFT_LANGS = [['en', 'English'], ['es', 'Español'], ['pt', 'Português (Brasil)'], ['zh', '中文（简体）']];
export const X_DRAFT_SET = 'LarkPoint update, December 2026';

export const X_DRAFTS = [
  {id: 'languages', topic: 'Three new languages',
    en: 'LarkPoint now speaks your language 🌎 Read the news in Español, Português (Brasil) and 中文 (简体). Pick one from the Language menu at the bottom of any page. larkpointnews.com',
    es: 'LarkPoint ya habla tu idioma 🌎 Lee las noticias en Español, Português (Brasil) y 中文 (简体). Elige uno en el menú Idioma, al final de cualquier página. larkpointnews.com',
    pt: 'O LarkPoint agora fala a sua língua 🌎 Leia as notícias em Español, Português (Brasil) e 中文 (简体). Escolha um no menu Idioma, no fim de qualquer página. larkpointnews.com',
    zh: 'LarkPoint 现在说你的语言了 🌎 新闻现可用 Español、Português (Brasil) 和中文（简体）阅读。在任意页面底部的“语言”菜单中选择即可。 larkpointnews.com'},
  {id: 'translation-feedback', topic: 'Translation feedback',
    en: 'Spotted a translation that sounds off? Use "Feedback on this translation" under the Language menu, in any language. We read every note.',
    es: '¿Viste una traducción que suena rara? Usa «Comentarios sobre esta traducción», debajo del menú Idioma, en el idioma que quieras. Leemos cada mensaje.',
    pt: 'Viu uma tradução que soa estranha? Use “Comentário sobre esta tradução”, logo abaixo do menu Idioma, em qualquer língua. Lemos todas as mensagens.',
    zh: '发现哪里翻译得不对劲？请点“语言”菜单下方的“对此翻译的反馈”，用任何语言写都可以。每条留言我们都会认真阅读。'},
  {id: 'california', topic: 'California desk',
    en: 'New on LarkPoint: a California desk 🐻🌴 Courts, the governor, the legislature, disasters and more, all in one place. larkpointnews.com/california',
    es: 'Novedad en LarkPoint: una sección de California 🐻🌴 Tribunales, el gobernador, la legislatura, desastres y más, todo en un solo lugar. larkpointnews.com/california',
    pt: 'Novidade no LarkPoint: uma editoria da Califórnia 🐻🌴 Tribunais, o governador, o Legislativo, desastres e muito mais, tudo em um só lugar. larkpointnews.com/california',
    zh: 'LarkPoint 新上线：加州新闻专区 🐻🌴 法院、州长、州议会、灾害等等，一站看全。 larkpointnews.com/california'},
  {id: 'human-review', topic: 'Human review',
    en: 'Our news drafts get a human check before they go live. No auto-publishing, just real review. larkpointnews.com',
    es: 'Nuestros borradores de noticias pasan por una revisión humana antes de publicarse. Nada se publica solo: la revisión es real. larkpointnews.com',
    pt: 'Nossos rascunhos de notícias passam por uma revisão humana antes de ir ao ar. Nada é publicado sozinho: a revisão é de verdade. larkpointnews.com',
    zh: '我们的新闻草稿在上线前都会经过人工审核。不自动发布，每一篇都有人认真把关。 larkpointnews.com'},
  // True until ads went on (ads.js, for readers who say yes).
  {id: 'ad-free', topic: 'Ad-free', until: Date.UTC(2026, 11, 20, 13, 27) / 1000,
    en: 'LarkPoint is ad-free, and that\'s on purpose. Just the news.',
    es: 'LarkPoint no tiene anuncios, y es a propósito. Solo las noticias.',
    pt: 'O LarkPoint não tem anúncios, e isso é de propósito. Só as notícias.',
    zh: 'LarkPoint 没有广告，这是我们特意的选择。只有新闻。'},
  {id: 'this-week', topic: 'This week',
    en: 'Behind the scenes this week: three new languages, a California desk and a lot of bug squashing. More soon 🪶',
    es: 'Tras bambalinas esta semana: tres idiomas nuevos, una sección de California y muchos errores corregidos. Pronto habrá más 🪶',
    pt: 'Nos bastidores desta semana: três idiomas novos, uma editoria da Califórnia e muitos bugs corrigidos. Vem mais por aí 🪶',
    zh: '本周幕后：新增三种语言，上线加州新闻专区，还修好了一大堆 bug。更多更新，敬请期待 🪶'},
  // Year in Feathers (/year/2026): only once the page has appeared.
  {id: 'year-in-feathers', topic: 'Year in Feathers 2026', from: YEAR_REVEAL,
    en: 'Year in Feathers 2026 🪶 LarkPoint\'s first year in numbers: stories published, sources cited, corrections and our busiest news day. We only hatched in November, so it\'s a quick read. larkpointnews.com/year/2026',
    es: 'El año en plumas 2026 🪶 El primer año de LarkPoint en números: noticias publicadas, fuentes citadas, correcciones y nuestro día con más noticias. Salimos del cascarón en noviembre, así que se lee rápido. larkpointnews.com/year/2026',
    pt: 'O ano em penas 2026 🪶 O primeiro ano do LarkPoint em números: notícias publicadas, fontes citadas, correções e o nosso dia com mais notícias. Saímos da casca em novembro, então a leitura é rápida. larkpointnews.com/year/2026',
    zh: '2026 羽毛年鉴 🪶 LarkPoint 第一年的数字：发布的新闻、引用的来源、更正，还有新闻最多的一天。我们 11 月才破壳而出，所以很快就能看完。 larkpointnews.com/year/2026'},
  // Stories leave the site after 30 days, so the most-read list shrinks in January: this one stops on Jan 8.
  {id: 'year-most-read', topic: 'Most read in 2026', from: YEAR_REVEAL, until: Date.UTC(YEAR + 1, 0, 8, 8) / 1000,
    en: 'What did LarkPoint readers open most in 2026? The list is in Year in Feathers: in order only, never with view counts 🪶 larkpointnews.com/year/2026',
    es: '¿Qué fue lo que más abrieron los lectores de LarkPoint en 2026? La lista está en El año en plumas: solo en orden, nunca con número de visitas 🪶 larkpointnews.com/year/2026',
    pt: 'O que os leitores do LarkPoint mais abriram em 2026? A lista está em O ano em penas: só em ordem, nunca com número de visualizações 🪶 larkpointnews.com/year/2026',
    zh: '2026 年 LarkPoint 的读者最常打开哪些新闻？答案在《羽毛年鉴》里：只按顺序排列，从不显示阅读次数 🪶 larkpointnews.com/year/2026'},
  {id: 'year-thanks', topic: 'Thanks for reading in 2026', from: YEAR_REVEAL,
    en: 'Thank you for reading LarkPoint in 2026 🪶 A person checked every story before it went live, and every story lists its sources. See you in 2027! larkpointnews.com/year/2026',
    es: 'Gracias por leer LarkPoint en 2026 🪶 Una persona revisó cada noticia antes de publicarla, y cada noticia muestra sus fuentes. ¡Nos vemos en 2027! larkpointnews.com/year/2026',
    pt: 'Obrigado por ler o LarkPoint em 2026 🪶 Uma pessoa revisou cada notícia antes de ela ir ao ar, e cada notícia mostra as suas fontes. Até 2027! larkpointnews.com/year/2026',
    zh: '感谢你在 2026 年阅读 LarkPoint 🪶 每篇新闻上线前都由真人审核，每篇新闻都列出了来源。2027 年见！ larkpointnews.com/year/2026'},
];
// Whether Review shows a post at t (unix seconds).
export const xDraftShown = (post, t) => !(post.from > t) && !(post.until <= t);

const PREFIX = 'xdraft:';
const LANG_CODES = X_DRAFT_LANGS.map(([code]) => code);
export const xDraftKey = (id, lang) => `${PREFIX}${id}:${lang}`;

// The posts shown at t, with, for each language, when it was marked posted (unix seconds) or 0.
export async function xDraftsView(db, t = Math.floor(Date.now() / 1000)) {
  const rows = (await db.prepare("SELECT key,value FROM app_state WHERE key LIKE 'xdraft:%'").all()).results || [];
  const marked = new Map(rows.map(r => [r.key, Number(r.value) || 0]));
  return {set: X_DRAFT_SET, langs: X_DRAFT_LANGS,
    posts: X_DRAFTS.filter(p => xDraftShown(p, t)).map(p => ({id: p.id, topic: p.topic,
      texts: Object.fromEntries(LANG_CODES.map(l => [l, p[l]])),
      posted: Object.fromEntries(LANG_CODES.map(l => [l, marked.get(xDraftKey(p.id, l)) || 0]))}))};
}

// POST /api/xdraft {action:'posted'|'undo', id, lang}. deps: json, error, ADMIN_CHECK and now from worker.js.
// Every write re-checks admin access in the same statement, like the other Review writes.
export async function xDraftMark(env, session, data, {json, error, ADMIN_CHECK, now}) {
  if (!session?.admin) return error('Unlock admin access first.', 403);
  const post = X_DRAFTS.find(p => p.id === data?.id && xDraftShown(p, now()));
  if (!post || !LANG_CODES.includes(data.lang) || !['posted', 'undo'].includes(data.action)) return error('Choose a listed post, language and action.', 400);
  const key = xDraftKey(post.id, data.lang), admin = [session.id, session.userId];
  const stmt = data.action === 'posted'
    ? env.DB.prepare('INSERT INTO app_state(key,value) SELECT ?,? WHERE 1=1' + ADMIN_CHECK + ' ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(key, String(now()), ...admin)
    : env.DB.prepare('DELETE FROM app_state WHERE key=?' + ADMIN_CHECK).bind(key, ...admin);
  const changes = (await stmt.run()).meta.changes;
  if (!changes && data.action === 'posted') return error('Admin access ended. Unlock it again and retry.', 403);
  return json({ok: true});
}
