// Review → Add a story: the site owner types in a story by hand. It goes through the same checks as the scheduled
// drafts runs and the bots (draftrules.js, via bot.js), then lands as a pending draft in Review → New drafts, or is
// published straight away if the owner chose "Save and publish".
//
// The owner can choose "Save anyway" after seeing what the checks found. Then only the basics are enforced
// (manualBasics below): a listed tag, a title, a summary, what remains unclear, a real date and 1–5 https sources.
// The site never publishes anything the owner didn't submit, and nothing here touches stories that already exist.
// Key facts are optional, and any of them may be left out. A draft without any gets LarkPoint's own (autofacts.js),
// marked for Review; a story published straight away doesn't, because the owner hasn't seen them.
import {checkDraft} from './bot.js';
import {autoFacts, ownerFacts} from './autofacts.js';
import {categoryName, clean, cleanUrl, day, factsJson, urlKey} from './draftrules.js';

export const MANUAL_BATCH = 'manual';
const FIELDS = ['category', 'title', 'date', 'summary', 'unclear', 'sources'];
const MAX_SOURCES = 5;

// The fields the form sends, as plain values. Anything else is ignored.
export function manualInput(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const k of FIELDS) {
    if (k === 'sources') {
      if (!Array.isArray(s.sources)) return {error: 'Add at least one source.'};
      out.sources = s.sources.slice(0, MAX_SOURCES + 1).map(x => ({name: String(x?.name ?? ''), url: String(x?.url ?? ''), note: String(x?.note ?? '')}))
        .filter(x => x.name.trim() || x.url.trim() || x.note.trim());
    } else {
      if (typeof s[k] !== 'string') return {error: `Fill in ${k === 'category' ? 'the tag' : k === 'unclear' ? 'what remains unclear' : 'the ' + k}.`};
      out[k] = s[k];
    }
  }
  return {story: out, facts: s.facts ?? null};
}

// The minimum a hand-written story needs when the owner skips the other checks. Returns {problems, story}.
export function manualBasics(input, now = Date.now()) {
  const problems = [];
  const category = categoryName(input.category);
  if (!category) problems.push('Choose one of the site\'s tags.');
  const title = clean(input.title), summary = clean(input.summary), unclear = clean(input.unclear);
  if (!title || title.length > 200) problems.push('Give it a title of up to 200 characters.');
  if (!summary || summary.length > 2000) problems.push('Write what happened, up to 2,000 characters.');
  if (!unclear || unclear.length > 1000) problems.push('Say what remains unclear, up to 1,000 characters.');
  const date = String(input.date || '').trim(), d = day(date);
  if (d === null) problems.push('Use a real date, like 2026-12-08.');
  else if (d > now + 86400000) problems.push('The date can\'t be in the future.');
  const sources = [], keys = new Set();
  const list = Array.isArray(input.sources) ? input.sources : [];
  if (!list.length || list.length > MAX_SOURCES) problems.push(`Add 1–${MAX_SOURCES} sources.`);
  list.slice(0, MAX_SOURCES).forEach((src, i) => {
    const where = `Source ${i + 1}`, found = {errors: [], warnings: []};
    const name = clean(src.name), note = clean(src.note);
    if (!name || name.length > 80) problems.push(`${where}: give the publisher's name (up to 80 characters).`);
    if (note.length > 300) problems.push(`${where}: keep the note to 300 characters.`);
    const url = cleanUrl(src.url, found, where);
    problems.push(...found.errors);
    if (!url || found.errors.length) return;
    const key = urlKey(url);
    if (keys.has(key)) problems.push(`${where}: same link twice.`);
    keys.add(key);
    sources.push({name, url, note});
  });
  if (problems.length) return {problems};
  return {problems, story: {category, title, date, summary, unclear, sources, dedupe_key: urlKey(sources[0].url)}};
}

// POST /api/review {action:'create', story:{...}, publish, skipChecks}.
// publish: approve it right away, through the same approve path as Review (deps.approve).
// Admin only, checked four times: the API refuses signed-out requests (401) and sessions without admin access unlocked
// (403) before calling this; this function refuses again unless deps.session is an unlocked admin session; and the
// INSERT itself only runs if the sessions table agrees the admin unlock is still current (deps.adminCheck).
export async function createManualStory(env, data, deps) {
  if (deps.session?.admin !== true || typeof deps.session.id !== 'string' || typeof deps.session.userId !== 'string')
    return deps.error('Unlock admin access first.', 403);
  const input = manualInput(data?.story);
  if (input.error) return deps.error(input.error, 400);
  const own = ownerFacts(input.facts, input.story), wrong = own.error ? [own.error] : [];
  let story, warnings = [];
  if (data.skipChecks === true) {
    const basic = manualBasics(input.story);
    if (basic.problems.length || wrong.length) return deps.json({error: 'Fix these first.', problems: [...basic.problems, ...wrong]}, 400);
    story = basic.story;
  } else {
    const checked = await checkDraft(env, input.story);
    if (checked.problems.length || wrong.length)
      return deps.json({error: 'The checks found problems. Fix them, or save anyway.', problems: [...checked.problems, ...wrong], warnings: checked.warnings, canSkip: true}, 400);
    story = checked.story;
    warnings = checked.warnings;
  }
  const found = own.facts || data.publish === true ? null : await autoFacts(env, story), facts = own.facts || found;
  if (found) warnings = [...warnings, 'LarkPoint filled in the key facts from your story. Check them on its page.'];
  else if (!facts) warnings = [...warnings, 'No key facts yet, so "In the news" can\'t show it. Open it and choose Fill in from the story.'];
  let row;
  try {
    // deps.adminCheck re-checks the admin session in the same statement, like every other admin write.
    row = await env.DB.prepare(`INSERT INTO stories(category,title,date,summary,unclear,sources,status,batch,created_at,dedupe_key,facts,facts_auto)
      SELECT ?,?,?,?,?,?,'pending',?,unixepoch(),?,?,? WHERE 1=1${deps.adminCheck} RETURNING id`)
      .bind(story.category, story.title, story.date, story.summary, story.unclear, JSON.stringify(story.sources), MANUAL_BATCH, story.dedupe_key,
        facts && factsJson(facts), found ? 1 : 0, deps.session.id, deps.session.userId).first();
  } catch (e) {
    if (/UNIQUE/i.test(String(e?.message || e))) return deps.error('Source 1 was already used as the main source of another story. Put a different article first.', 409);
    throw e;
  }
  if (!row) return deps.error('Unlock admin access first.', 403);
  let status = 'pending';
  if (data.publish === true) {
    const done = await deps.approve(row.id);
    if (done) status = 'published';
  }
  return deps.json({ok: true, id: row.id, status, warnings});
}
