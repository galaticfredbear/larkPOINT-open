// What LarkPoint writes to Workers Logs (kept 7 days by Cloudflare). Error messages can repeat what a visitor sent,
// so quoted text, web addresses, email addresses and long IDs are replaced before anything is logged.
const EMAIL = /[^\s@"'<>()]+@[^\s@"'<>()]+/g;
const ADDRESS = /\b(?:https?|wss?):\/\/[^\s"'<>]+/gi;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const LONG_ID = /\b[0-9a-f]{24,}\b/gi;

// A bot token (lpk_…), or a query parameter named like one, in a web address. Tokens go only in the Authorization
// header (BOTS.md).
export const tokenInAddress = url => /lpk_/i.test(url.search) ||
  [...url.searchParams].some(([key, value]) => /token|key|auth|bearer/i.test(key) || /lpk_/i.test(key + value));
// Cloudflare stores each logged request's full address, query string included, beside the site's own log line. So a
// request whose address carries a reader's search words (/api/feed?q=…) or anything like a token writes no line at all.
export const keepOutOfLogs = url => url.searchParams.has('q') || tokenInAddress(url);


export function logError(e) {
  return String(e?.message || e)
    .replace(/"[^"]*"/g, '"…"')
    .replace(ADDRESS, '[address]')
    .replace(EMAIL, '[email]')
    .replace(UUID, '[id]')
    .replace(LONG_ID, '[id]')
    .slice(0, 300);
}
