// Real readers and story views, for the admin's Readers page (readers.js). The page (public/app.js) sends a count only
// after a story has been on screen for 5 seconds and someone clicked, touched, scrolled or typed, and never from a browser
// driven by automation or one that has been signed in to the owner's account. Here, anything that says it's a bot, a
// crawler, a link preview, a monitor or a script is turned away, and so is the owner's account.
// Guests are counted with no name or ID: the page sends only the story's number and how many different stories this
// browser opened today, and the count goes into a total for the day. An account gets one row a day with how many stories
// it opened (not which ones), shown to the admin next to its username and deleted with the account. Kept 30 days.
export const VIEWS_KEPT_DAYS = 30;
export const VIEWS_SHOWN_DAYS = 7;
export const VIEW_LIMIT = 200;          // counts per network every 10 minutes; past that they're dropped
export const MOST_OPENED = 500;         // an account's count for a day stops here
// What makes a story "most active": every view, plus more for reacting and commenting, which take more than a look.
export const SCORE = {view: 1, reaction: 3, comment: 5};
export const ACTIVE_SHOWN = 10;

// Real browsers all start their User-Agent with "Mozilla/5.0 (". Crawlers that run pages (search engines, AI crawlers,
// page-speed tools, headless browsers) say who they are after it, usually with a +https:// address about themselves.
const BOT_AGENT = /bot(?:[/\-;)_]|$)|\+https?:|crawl|spider|slurp|scrap|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|phantomjs|puppeteer|playwright|selenium|webdriver|preview|externalhit|google-|googleother|feedfetch|python|curl\/|wget|axios|node-fetch|undici|go-http|java\/|okhttp|httpclient|libwww|larkpoint-/i;
export const isBot = agent => typeof agent !== 'string' || agent.length > 512 || !agent.startsWith('Mozilla/5.0 (') || BOT_AGENT.test(agent);

// Days are Pacific, like the rest of the site's schedule: "2026-12-05".
const DAY = new Intl.DateTimeFormat('en-US', {timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit'});
export function pacificDay(seconds) {
  const p = Object.fromEntries(DAY.formatToParts(new Date(seconds * 1000)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
// The last n Pacific days, newest first, ending with the day of `seconds` (calendar days, so 23- and 25-hour days are
// counted once each).
export function lastDays(seconds, n) {
  const [y, m, d] = pacificDay(seconds).split('-').map(Number);
  return Array.from({length: n}, (_, i) => new Date(Date.UTC(y, m - 1, d - i)).toISOString().slice(0, 10));
}
// The oldest day still kept.
export const keptFrom = seconds => lastDays(seconds, VIEWS_KEPT_DAYS).at(-1);

// The writes for one count: the story's views for the day, and either the account's day or the guests' total for the
// day (n is this browser's number of different stories today; only the 1st, 2nd and 3rd move the guests' totals).
export function viewWrites(db, {day, story, n, userId}) {
  const writes = [db.prepare(`INSERT INTO story_views(day,story_id,views) VALUES(?,?,1)
    ON CONFLICT(day,story_id) DO UPDATE SET views=views+1`).bind(day, story)];
  if (userId) writes.push(db.prepare(`INSERT INTO account_views(user_id,day,opened) VALUES(?,?,?)
    ON CONFLICT(user_id,day) DO UPDATE SET opened=max(opened,excluded.opened)`).bind(userId, day, Math.min(n, MOST_OPENED)));
  else if (n >= 1 && n <= 3) writes.push(db.prepare(`INSERT INTO guest_days(day,opened${n}) VALUES(?,1)
    ON CONFLICT(day) DO UPDATE SET opened${n}=opened${n}+1`).bind(day));
  return writes;
}
// Housekeeping (the daily cron, readers.js): drop days older than 30.
export const viewCleanup = (db, seconds) => ['story_views', 'guest_days', 'account_views']
  .map(table => db.prepare(`DELETE FROM ${table} WHERE day<?`).bind(keptFrom(seconds)));
