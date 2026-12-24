// Shorts (#shorts in public/app.js): the news desk's stories one per screen. The news desk list already has each story's
// headline and summary; this adds the two parts the list leaves out, what remains unclear and the sources, for a few
// stories at a time as the reader scrolls.
//   GET /api/shorts?ids=12,11,9      up to SHORTS_BATCH public stories, in the order asked
// Read-only: it needs no account, records nothing and answers the same for everyone (story text and source links only).
import {PUBLIC} from './readers.js';

export const SHORTS_BATCH = 10;
const SOURCE_TEXT = 300;   // longest source name or caption sent, in characters

// "12,11,abc,12,-3" → [12, 11]: positive whole numbers only, each once, at most SHORTS_BATCH.
export function shortsIds(value) {
  const ids = [];
  for (const part of String(value ?? '').split(',', SHORTS_BATCH * 4)) {
    const id = /^\d{1,12}$/.test(part.trim()) ? Number(part.trim()) : 0;
    if (id > 0 && !ids.includes(id)) ids.push(id);
    if (ids.length === SHORTS_BATCH) break;
  }
  return ids;
}

// Only https links leave the server, as the story page shows them; a source without one keeps its name.
export function shortsSources(text) {
  let list;
  try { list = JSON.parse(text || '[]'); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.filter(s => s && typeof s === 'object').map(s => {
    let url = '';
    try { const u = new URL(String(s.url || '')); if (u.protocol === 'https:') url = u.href; } catch { /* no link */ }
    return {name: String(s.name || '').slice(0, SOURCE_TEXT), url, note: String(s.note || '').slice(0, SOURCE_TEXT)};
  }).filter(s => s.name || s.url);
}

export async function shortsDetails(db, ids) {
  if (!ids.length) return [];
  const rows = (await db.prepare(`SELECT s.id,s.unclear,s.sources FROM stories s WHERE s.id IN (${ids.map(() => '?').join(',')}) AND ${PUBLIC}`)
    .bind(...ids).all()).results || [];
  const byId = new Map(rows.map(r => [r.id, r]));
  return ids.filter(id => byId.has(id)).map(id => {
    const r = byId.get(id);
    return {id, unclear: String(r.unclear || ''), sources: shortsSources(r.sources)};
  });
}
