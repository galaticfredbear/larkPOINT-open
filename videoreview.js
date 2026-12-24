// Review > Videos (admin only): videos offered for published stories (video_offers, written by the drafts tool or by the
// clip scout in clipscout.js), and taking a video off a story or a draft. See videos.js for what a source video is and how
// each one is checked.
//   POST /api/videos  {action:'add', id}       put offer id on its story (replacing any video the story had); an uncited
//                                              offer stays marked uncited, so Shorts shows "No cite found"
//                     {action:'dismiss', id}   leave the story as it is
//                     {action:'remove', story} take the video off a story or a draft
// Every change re-checks admin access in the same statement (ADMIN_CHECK, with the session's id and user).
import {PUBLIC} from './readers.js';
import {parseVideo, videoJson} from './videos.js';
import {clipsView} from './clipscout.js';

// Offers waiting for the admin, on stories readers can see now (the Review count).
export const VIDEOS_WAITING = `SELECT COUNT(*) AS n FROM video_offers o JOIN stories s ON s.id=o.story_id WHERE o.status='pending' AND ${PUBLIC}`;

export async function videosArea(env) {
  const rows = await env.DB.prepare(`SELECT o.id,o.story_id,o.youtube,o.source,o.channel,o.title,o.uncited,o.status,o.created_at,o.decided_at,o.found_by,o.note,
      s.title AS story_title,s.category,s.video AS current,(${PUBLIC}) AS live
    FROM video_offers o JOIN stories s ON s.id=o.story_id
    ORDER BY o.status='pending' DESC,CASE WHEN o.status='pending' THEN o.created_at END,o.decided_at DESC,o.id DESC LIMIT 100`).all();
  // clips: the clip scout's and the video guard's last run, and the videos the guard took off (clipscout.js).
  return {items: rows.results.map(({current, live, uncited, ...r}) => ({...r, uncited: Number(uncited) === 1, live: Boolean(live), current: parseVideo(current)})),
    clips: await clipsView(env)};
}

// deps: json, error, ADMIN_CHECK.
export async function videoAdmin(env, session, data, deps) {
  if (!session) return deps.error('Please sign in.', 401);
  if (!session.admin) return deps.error('Unlock admin access first.', 403);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return deps.error('Expected an object.', 400);
  const admin = [session.id, session.userId], CHECK = deps.ADMIN_CHECK;
  if (data.action === 'remove') {
    const story = Number(data.story);
    if (!Number.isSafeInteger(story) || story < 1) return deps.error('Choose a listed story.', 400);
    const r = await env.DB.prepare('UPDATE stories SET video=NULL WHERE id=? AND video IS NOT NULL' + CHECK).bind(story, ...admin).run();
    if (!r.meta.changes) return deps.error('That story has no video now, or admin access is locked.', 409);
    return deps.json({ok: true});
  }
  if (data.action !== 'add' && data.action !== 'dismiss') return deps.error('Choose a listed action.', 400);
  const id = Number(data.id);
  if (!Number.isSafeInteger(id) || id < 1) return deps.error('Choose a listed video.', 400);
  if (data.action === 'dismiss') {
    const r = await env.DB.prepare("UPDATE video_offers SET status='dismissed',decided_at=unixepoch() WHERE id=? AND status='pending'" + CHECK)
      .bind(id, ...admin).run();
    if (!r.meta.changes) return deps.error('That video isn\'t waiting any more, or admin access is locked.', 409);
    return deps.json({ok: true});
  }
  const offer = await env.DB.prepare(`SELECT o.story_id,o.youtube,o.source,o.channel,o.title,o.uncited FROM video_offers o JOIN stories s ON s.id=o.story_id
    WHERE o.id=? AND o.status='pending' AND ${PUBLIC}`).bind(id).first();
  if (!offer) return deps.error('That video isn\'t waiting any more, or its story left the site.', 409);
  const video = videoJson({id: offer.youtube, source: offer.source, channel: offer.channel, title: offer.title, uncited: Number(offer.uncited) === 1});
  const [story] = await env.DB.batch([
    env.DB.prepare("UPDATE stories SET video=? WHERE id=? AND status='published' AND removed=0" + CHECK).bind(video, offer.story_id, ...admin),
    env.DB.prepare(`UPDATE video_offers SET status='added',decided_at=unixepoch() WHERE id=? AND status='pending'
      AND EXISTS (SELECT 1 FROM stories WHERE id=? AND video=?)` + CHECK).bind(id, offer.story_id, video, ...admin)]);
  if (!story.meta.changes) return deps.error('Unlock admin access first, and check the story is still on the site.', 403);
  return deps.json({ok: true, story: offer.story_id});
}
