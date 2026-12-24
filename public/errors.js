// Page error reports, for Review → Site health (clienterrors.js on the server). If one of LarkPoint's own scripts breaks
// in this browser, a short note goes to the site so it can be fixed: what the error says (at most 300 characters, with
// anything like a web address, an email address or a long number taken out first) and the script's path, line and
// column. Never the page's address, cookies or anything about you. Errors from browser extensions and other sites'
// scripts are left alone, and so are network hiccups. At most 5 notes per page, each one once.
// The server cleans every note again with these same functions.
export const ERROR_TEXT_MAX = 300;
export const REPORTS_PER_PAGE = 5;

export function cleanErrorText(text) {
  return String(text ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\b[a-z][a-z0-9+.-]{1,30}:\/\/\S*/gi, '(address)')
    .replace(/\b(?:blob|data|javascript|about|mailto|tel):\S+/gi, '(address)')
    .replace(/[^\s@<>()'"`,;:]+@[^\s@<>()'"`,;:]+\.[a-z]{2,}/gi, '(email)')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '(number)')
    .replace(/\?[^\s'"`)]+/g, '?…')
    .replace(/(?:\+\d{1,3}[\s.-]?)?\(?\d{2,4}\)?[\s.-]\d{3}[\s.-]\d{3,4}\b/g, '(number)')
    .replace(/\b[0-9a-f]{16,}\b/gi, '(id)')
    .replace(/[A-Za-z0-9_-]{32,}/g, '(id)')
    .replace(/\d{5,}/g, '(number)')
    .replace(/^Uncaught\s+(?:\(in promise\)\s+)?/i, '')
    .replace(/\s+/g, ' ').trim().slice(0, ERROR_TEXT_MAX);
}

// The path of one of this site's own scripts ("/app.js"), or null for anything else (extensions, other sites, inline).
const SCRIPT_PATH = /^\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]{0,59}\/){0,3}[A-Za-z0-9_-][A-Za-z0-9._-]{0,59}\.js$/;
export const validScriptPath = path => typeof path === 'string' && path.length <= 100 && SCRIPT_PATH.test(path) && !path.includes('..');
export function scriptPath(file, origin) {
  try {
    const url = new URL(String(file ?? ''));
    return url.origin === origin && validScriptPath(url.pathname) ? url.pathname : null;
  } catch { return null; }
}

// A dropped connection or a phone going offline isn't a bug in the site.
const NETWORK = /^(?:TypeError: )?(?:Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed|The network connection was lost\.?|The Internet connection appears to be offline\.?|Network request failed)$|^AbortError\b|aborted/i;
export const networkNoise = text => NETWORK.test(text);

const whole = n => Number.isSafeInteger(Number(n)) && Number(n) >= 0 ? Math.min(Number(n), 10000000) : 0;

// In the browser only (the server imports this file for the functions above).
if (typeof window !== 'undefined' && typeof document !== 'undefined' && typeof fetch === 'function') {
  const sent = new Set();
  const send = (message, file, line, column) => {
    try {
      const path = scriptPath(file, location.origin), text = cleanErrorText(message);
      if (!path || !text || networkNoise(text) || navigator.onLine === false || sent.size >= REPORTS_PER_PAGE) return;
      const report = {message: text, path, line: whole(line), column: whole(column)};
      const key = `${text}|${path}|${report.line}`;
      if (sent.has(key)) return;
      sent.add(key);
      fetch('/api/client-error', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(report),
        credentials: 'omit', keepalive: true}).catch(() => {});
    } catch { /* a report must never cause another error */ }
  };
  addEventListener('error', e => {
    if (e instanceof ErrorEvent && e.filename) send(e.message || (e.error && String(e.error)), e.filename, e.lineno, e.colno);
  });
  // A promise that failed with nobody handling it: the first line of its stack that's one of this site's scripts.
  addEventListener('unhandledrejection', e => {
    const reason = e.reason;
    const text = reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);
    for (const m of String(reason?.stack ?? '').matchAll(/(https?:\/\/[^\s()@]+?):(\d+):(\d+)/g))
      if (scriptPath(m[1], location.origin)) return send(text, m[1], m[2], m[3]);
  });
}
