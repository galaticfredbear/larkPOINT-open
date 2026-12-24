# Translating LarkPoint's interface

LarkPoint's buttons, menus and headings can be shown in **Spanish (U.S.)**, **Portuguese (Brazil)** and **Chinese
(Simplified)**. Stories are written in English; a story can also have a Claude translation, which the owner approves first
(see [Translated stories](#translated-stories)).

## The files

| Language | File | Code on the page |
|---|---|---|
| Spanish (U.S.) | `public/i18n/es.json` | `es-US` |
| Portuguese (Brazil) | `public/i18n/pt-BR.json` | `pt-BR` |
| Chinese (Simplified) | `public/i18n/zh-Hans.json` | `zh-Hans` |

Each file has a `strings` list: the English text on the left, its translation on the right. **They were drafted by Claude (an AI)
and have not been checked by a translator.** A new language starts with `"reviewed": false`.

## What readers see

- **Spanish, Portuguese and Chinese are live** (since 2026-12-11): the owner accepted all three Claude drafts for readers
  without a separate translator check. A person fluent in each language should still read them; fixes go in the files.
- In another language, a **Feedback on this translation** link sits under the Language menu. Readers can write in any
  language; the editor sees the original and an automatic English translation (Workers AI, `feedbacktr.js`) in
  Review → Feedback. Feedback sent from the regular form while the page is in another language is translated too.
- While a file says `"reviewed": false`, **readers never see that language**. The page stays in English for everyone.
- The owner can preview a draft: unlock admin access, then pick the language at the bottom of any page (it's marked
  "draft, admin preview"). This is the way to check the words in place, next to the real buttons.
- When the translator is happy with a file, change it to `"reviewed": true`. That language then appears in the
  **Language** menu at the bottom of every page, for everyone.
- A reader's choice is kept in their own browser only. LarkPoint never guesses a language from where someone is.

## How to check a file

1. Read each pair. Fix the translation on the right; never change the English on the left (it's how the site finds it).
2. Keep anything in `{curly brackets}` exactly as it is, like `{n}` (a number) or `{title}` (a story's headline). You can
   move it within the sentence.
3. Keep arrows and symbols (`→`, `←`, `↑`, `☀`, `▶`, `🔖`) where they are.
4. Plain, friendly words, like the English. Spanish uses the informal "tú"; Portuguese uses "você".
5. Keep names as they are: **LarkPoint**, **Flybys** (Chinese adds 短视频, "short videos"), and agency names such as **CAL FIRE**, **Caltrans** and **CHP**.
6. Run `npm test`. It checks that every English text has a translation and that the `{slots}` and symbols match.

## Words to keep the same everywhere

| English | Spanish | Portuguese | Chinese |
|---|---|---|---|
| U.S. & World (the desk) | EE. UU. y el mundo | EUA e mundo | 美国与世界 |
| California (the desk) | California | Califórnia | 加州 |
| Key facts | Datos clave | Fatos principais | 关键事实 |
| What happened | Qué pasó | O que aconteceu | 发生了什么 |
| What remains unclear | Lo que aún no está claro | O que ainda não está claro | 尚不清楚的部分 |
| Today's brief | Resumen de hoy | Resumo de hoje | 今日简报 |

These are drafts too: change them if a better word fits, and keep the files consistent with each other.

## What isn't translated yet

The files cover the news desk, the story cards, the story page (headings, sources, sharing, Listen, reactions, comments,
reader notes and the report form), a story's sources page, Today's brief, Flybys, Saved stories, RSS feeds, the reader
sign-in and account screens (create an account, change password, delete account), Preferences, About (its text is in
`public/pages.js`), the Wanna support? page, the header and footer links, and the notices (offline, maintenance, a story that isn't found). Still
English: Privacy, Terms, Review and the admin sign-in. Privacy and Terms are legal text, so they should be translated by a person, not drafted
by Claude. The analytics consent banner is translated (the owner's choice, Dec 12, 2026); its link says the Privacy page
is in English. Tag names (like CA Health) stay in English, also the owner's choice that day, so they match the feed and
page addresses. The stories themselves stay in English unless one has an approved translation (below); English story text is marked
as English on the page, so screen readers read it with an English voice. The wording check on reader notes reads English words, so
its box is translated but the flagged words and what to try instead stay English (also marked as English). More text
gets added to the files over time, and `npm test` lists anything new that needs a translation, and fails if a reader
page hands English text straight to the page. `npm run a11y` opens the reader pages in each language at
phone width, and fails on text a file translates that still shows in English, and on pages that scroll sideways.

## Translated stories

Since 2026-12-19 a public story can have a **Claude (an AI) translation** into Spanish, Portuguese or Chinese: its title,
summary, "What remains unclear" and key facts. Sources stay as they are.

- Each translation waits in **Review → Translations**, beside the English, until the owner approves or rejects it.
- Readers who picked that language then see it on the story page, labeled **"Translated by Claude (an AI) from the
  English original"**, with a button for the English (and one back to the translation). The text is marked with its own
  language, so screen readers use the right voice.
- If the English story changes later (an edit or a correction), its translations stop showing and readers get the
  English, until a new translation is approved. Review marks a translation whose English changed.
- **Making a batch:** write `{"translations": [...]}` with each story exactly as the database has it (`story`: id,
  title, summary, unclear and facts as stored) and its translation (`lang`: `es`, `pt` or `zh`, then title, summary,
  unclear and facts). Run `node tools/translations.mjs check FILE.json`, fix every error, and look at each warning (a
  number in the English the translation doesn't have). Then `node tools/translations.mjs sql FILE.json` prints the SQL
  that adds them to Review as pending; run it with D1. The table is `story_translations`
  (`migrations/0569_story_translations.sql`, rules in `translations.js`).
- Translate the meaning, plainly, with the same rules as the interface: keep every name, number, date and quote, and the
  words in the table above. Spanish uses "tú", Portuguese "você".
- Still English for now: the story cards on the news desk, Flybys, Today's brief, a story's sources page, Listen, and
  the posts about stories on X.
- On Bluesky, a story's own post is in English. Once its translations are approved (and none still waits), its Spanish,
  Portuguese and Chinese posts go out too, one right after another, each saying it's a Claude translation and linking
  that language's page (`?lang=es`, `pt` or `zh`, which opens the page in that language for that visit only).
