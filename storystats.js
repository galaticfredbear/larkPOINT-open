// Admin only: how one story is doing, for its Moderate panel (public/app.js). The same counts and score as the Readers
// page's "Most active stories" (readers.js): views today and over the last 7 Pacific days (views.js), reactions over the
// last 7 days (one per reader and story) and shown comments over the last 7 days. Totals only, never who.
import {lastDays, SCORE, VIEWS_SHOWN_DAYS} from './views.js';
import {REACTED} from './readers.js';

export async function storyStats(db, id, t) {
  const days = lastDays(t, VIEWS_SHOWN_DAYS), week = t - VIEWS_SHOWN_DAYS * 86400;
  const row = await db.prepare(`SELECT
      (SELECT coalesce(sum(views),0) FROM story_views WHERE story_id=? AND day=?) AS today,
      (SELECT coalesce(sum(views),0) FROM story_views WHERE story_id=? AND day>=?) AS views,
      (SELECT count(DISTINCT user_id) FROM reaction_log WHERE story_id=? AND created_at>? AND ${REACTED})
        +(SELECT count(DISTINCT guest_id) FROM guest_reactions WHERE story_id=? AND created_at>? AND ${REACTED}) AS reactions,
      (SELECT count(*) FROM comments WHERE story_id=? AND status='shown' AND created_at>?) AS comments`)
    .bind(id, days[0], id, days.at(-1), id, week, id, week, id, week).first();
  const s = {today: row?.today || 0, views: row?.views || 0, reactions: row?.reactions || 0, comments: row?.comments || 0};
  return {...s, score: s.views * SCORE.view + s.reactions * SCORE.reaction + s.comments * SCORE.comment, days: VIEWS_SHOWN_DAYS};
}

// What /api/story adds for the admin (worker.js spreads it into the story). Everyone else gets nothing, so readers and
// guests never see a count: the site has no public view or like counts.
export const adminStoryStats = async (db, session, id, t) => session?.admin ? {stats: await storyStats(db, id, t)} : {};
