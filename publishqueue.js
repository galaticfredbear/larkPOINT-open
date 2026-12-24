// The publish queue: approving drafts in Review doesn't put them all on the site at the same moment. Each one goes live
// a few seconds after the one before it, in the order they were approved: the first 1 to 3 seconds after approval, then
// 2 to 3 seconds apart, so two stories never go live in the same second. A story's go-live time is its reviewed_at, and
// readers, the feeds, the sitemaps, notifications and search engines see it only once that time has come (readers.js
// PUBLIC). About 40 drafts approved at once are all live within 2 minutes; a bigger batch takes longer (200 take about
// 8 minutes). Bluesky (blueskyauto.js) and the X poster (a separate Worker, through the RSS feed) only ever see live
// stories, so neither posts one that's still waiting.

export const FIRST_STEP = [1, 3];   // seconds after approval, for the first story when nothing else is waiting to go live
export const NEXT_STEP = [2, 3];    // seconds after the go-live time of the story queued just before it

const pick = ([min, max], random = Math.random) => min + Math.floor(random() * (max - min + 1));
// The two numbers one approval needs: the gap after a story that's still waiting, and the delay when nothing is waiting.
export const goLiveSteps = (random = Math.random) => [pick(NEXT_STEP, random), pick(FIRST_STEP, random)];

// One draft's approval (bind: the gap, the first delay, the story id; worker.js adds its admin check). Its go-live time is
// the latest go-live time of any published story plus the gap, when that time is still to come, or else now plus the
// first delay. Review runs one statement per draft, in order, in one batch: each reads the queue as it stands then, and
// the database runs one write at a time, so two approvals (even at the same moment, from two tabs) never share a second.
export const approveOne = lifetime => `UPDATE stories SET status='published',
    reviewed_at=(SELECT CASE WHEN q.t>unixepoch() THEN q.t+?1 ELSE unixepoch()+?2 END
      FROM (SELECT coalesce(max(reviewed_at),0) AS t FROM stories WHERE status='published') q),
    expires_at=unixepoch()+${lifetime}
  WHERE status='pending' AND removed=0 AND id=?3`;
// When the last of these stories goes live (unix seconds), for Review's "they go live over the next N seconds".
export const liveBy = ids => `SELECT max(reviewed_at) AS at FROM stories WHERE status='published' AND id IN (${ids.map(() => '?').join(',')})`;
// Review > New drafts: the approved stories still waiting to go live, next first, and Cancel on one of them, which puts
// it back in New drafts as long as it hasn't gone live yet (worker.js adds "AND id IN (...)" and the admin check).
export const QUEUED = "SELECT id,category,title,reviewed_at FROM stories WHERE status='published' AND removed=0 AND reviewed_at>unixepoch() ORDER BY reviewed_at,id LIMIT 500";
export const UNQUEUE = "UPDATE stories SET status='pending',reviewed_at=0 WHERE status='published' AND removed=0 AND reviewed_at>unixepoch()";
