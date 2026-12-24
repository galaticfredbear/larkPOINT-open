// Page error reports (public/errors.js sends them), for Review → Site health. When one of the site's own scripts breaks
// in a reader's browser, the page sends what the error says, the script's path, line and column. Here they're cleaned
// again and counted per Pacific day: one row per message, script and line, with how many times it happened that day.
// No account, username, IP address, cookie or page address is stored, and nothing links a row to a reader.
// Kept 14 days. Bots and scripts are turned away (views.js), and each network can send a limited number.
import {configFor, rateLimit, mac} from './auth.js';
import {isBot, pacificDay, lastDays} from './views.js';
import {cleanErrorText, validScriptPath, networkNoise, ERROR_TEXT_MAX} from './public/errors.js';

export const ERRORS_KEPT_DAYS = 14;
export const ERRORS_SHOWN_DAYS = 7;
export const ERROR_LIMIT = 30;        // reports per network every 10 minutes; past that they're dropped
export const ERRORS_PER_DAY = 200;    // different errors kept a day; past that only ones already seen are counted
export const ERRORS_SHOWN = 10;

const line = n => Number.isSafeInteger(n) && n >= 0 && n <= 10000000 ? n : null;
// A report as the page sent it → what's stored, or null if it isn't a usable report.
export function errorReport(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const message = cleanErrorText(data.message), path = data.path, at = line(data.line), column = line(data.column ?? 0);
  if (!message || networkNoise(message) || !validScriptPath(path) || at === null || column === null) return null;
  return {message, path, line: at, column};
}

// The write for one report: a new row for the day, or one more on the row that's there. A day that already has
// ERRORS_PER_DAY different errors only counts the ones it has.
export const errorWrite = (db, {day, message, path, line, column}) => db.prepare(`INSERT INTO client_errors(day,message,path,line,col,count)
  SELECT ?1,?2,?3,?4,?5,1 WHERE (SELECT count(*) FROM client_errors WHERE day=?1)<${ERRORS_PER_DAY}
    OR EXISTS(SELECT 1 FROM client_errors WHERE day=?1 AND message=?2 AND path=?3 AND line=?4)
  ON CONFLICT(day,message,path,line) DO UPDATE SET count=min(count+1,1000000000)`).bind(day, message, path, line, column);

// POST /api/client-error. Always an empty answer, whatever happened, so it tells the sender nothing.
export async function clientError(req, env, data, done, t = Math.floor(Date.now() / 1000)) {
  const report = errorReport(data), c = configFor(env);
  if (!report || !c || c.invalid || isBot(req.headers.get('User-Agent'))) return done();
  if (!await rateLimit(env, 'client-error:' + mac(c, 'rate:' + (req.headers.get('CF-Connecting-IP') || 'local')), ERROR_LIMIT, 600)) return done();
  await errorWrite(env.DB, {day: pacificDay(t), ...report}).run();
  return done();
}

// Review → Site health: the most frequent errors of the last 7 days.
export async function errorSummary(db, t = Math.floor(Date.now() / 1000)) {
  const days = lastDays(t, ERRORS_SHOWN_DAYS);
  const rows = (await db.prepare(`SELECT message,path,line,max(col) AS col,sum(count) AS count,count(*) AS days,max(day) AS last
    FROM client_errors WHERE day>=? GROUP BY message,path,line ORDER BY count DESC,last DESC LIMIT ${ERRORS_SHOWN}`).bind(days.at(-1)).all()).results;
  return rows.map(r => ({message: r.message, path: r.path, line: r.line, column: r.col, count: r.count, days: r.days, last: r.last}));
}

// Review → Site health → "Fixed": once a fix is live, the admin drops that error's reports, every day of them. If it
// happens again, it's counted again from zero. `check` is the statement's own admin check (worker.js ADMIN_CHECK) and
// `admin` its values. null when the error isn't one Site health could have listed.
export function errorFixed(db, data, check, ...admin) {
  const message = typeof data?.message === 'string' ? data.message : '', path = data?.path, at = line(data?.line);
  if (!message || message.length > ERROR_TEXT_MAX || !validScriptPath(path) || at === null) return null;
  return db.prepare('DELETE FROM client_errors WHERE message=? AND path=? AND line=?' + check).bind(message, path, at, ...admin);
}

// Housekeeping (the daily cron): drop days older than 14.
export const errorCleanup = (db, t = Math.floor(Date.now() / 1000)) =>
  db.prepare('DELETE FROM client_errors WHERE day<?').bind(lastDays(t, ERRORS_KEPT_DAYS).at(-1));
