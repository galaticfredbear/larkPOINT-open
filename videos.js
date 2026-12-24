// Source videos for Shorts (#shorts in public/app.js). A story can carry one short video: a YouTube Short posted on the
// own channel of one of the story's listed sources (or, marked "uncited", of another established outlet; see below),
// showing the story directly. Not an interview,
// a Q&A, a question or a reaction. Shorts are vertical and short (most run about a minute), which is how "about a
// minute" is checked: YouTube's public oEmbed answer gives a video's shape but not its length.
//
// Where videos come from. Every one is checked against YouTube's oEmbed answer by the drafts tool, never typed in by hand:
//   - a new draft can carry one ("video" in the drafts file), approved or removed along with the draft;
//   - a published story can be offered one (a migrations/NNNN_videos_YYYYMMDD.sql file). The offer waits in
//     Review > Videos until the admin adds it to the story or dismisses it (videoreview.js).
//   - "uncited": an offer can also come from an established outlet the story doesn't cite, when none of its sources has
//     a fitting Short (footage of the moment itself, never an outlet's opinion). It must still be that outlet's own
//     channel. Shorts shows it with a warning, "No cite found", and a way for the video's owner to come forward.
// Privacy: nothing loads from YouTube until a reader taps Play, and then only from YouTube's privacy-enhanced address.
// Plain JavaScript with no file or network access, shared by the Worker, the drafts rules and the drafts tool.

// The only address a video plays from (the page's Content-Security-Policy allows frames from it and nothing else).
export const VIDEO_ORIGIN = 'https://www.youtube-nocookie.com';
const ID = /^[A-Za-z0-9_-]{11}$/;
const clean = v => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : '';

// A YouTube video id from a Shorts, watch, youtu.be or embed link, or null.
export function youtubeId(raw) {
  let u;
  try { u = new URL(String(raw ?? '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.replace(/^\/|\/$/g, '');
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const m = u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)\/?$/);
    id = m ? m[1] : u.pathname === '/watch' ? u.searchParams.get('v') : null;
  }
  return id && ID.test(id) ? id : null;
}
export const shortsPage = id => `https://www.youtube.com/shorts/${id}`;
export const oembedAddress = id => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(shortsPage(id))}`;
export const embedAddress = id => `${VIDEO_ORIGIN}/embed/${id}?autoplay=1&playsinline=1&rel=0`;

// The video must be the source telling the news, so titles that ask, interview or react are refused.
const NOT_REPORTING = /\bq\s*(&|and)\s*a\b|\bama\b|\binterview(s|ed|ing)?\b|\breact(s|ed|ing|ion|ions)?\b|\byou asked\b|\bask (me|us|a|an|the|our)\b|\bquiz\b/i;
export function titleProblems(title) {
  const t = clean(title);
  if (t.length < 3) return ['it has no title'];
  if (t.includes('?')) return ['its title asks a question; the video must be the source reporting the story directly'];
  if (NOT_REPORTING.test(t)) return ['its title looks like an interview, a Q&A or a reaction; the video must be the source reporting the story directly'];
  return [];
}

// Is this YouTube channel the source's own? Names are compared word by word ("NBC News" and "NBC News NOW", "BBC" and
// "BBC News", "Reuters via Yahoo Finance" and "Reuters"); the shorter name must appear whole inside the longer one and
// include a real name, not only words like "News" or "TV".
const GENERIC = new Set(['news', 'tv', 'live', 'now', 'daily', 'today', 'official', 'channel', 'media', 'network', 'video', 'videos',
  'online', 'and', 'of', 'via', 'us', 'uk', 'world', 'com', 'org', 'net']);
const words = s => clean(String(s ?? '')).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .split(/[^a-z0-9]+/).filter(w => w && w !== 'the');
export function sameChannel(source, channel) {
  const a = words(source), b = words(channel);
  if (!a.length || !b.length) return false;
  if (a.join('') === b.join('')) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (!short.some(w => w.length >= 3 && !GENERIC.has(w))) return false;
  for (let i = 0; i + short.length <= long.length; i++) if (short.every((w, k) => long[i + k] === w)) return true;
  return false;
}

// A draft's "video": {"url": "https://www.youtube.com/shorts/<id>", "source": "<one of the draft's source names>"}.
// Checked offline here; the drafts tool then asks YouTube about it (judgeVideo) before anything is written.
export function draftVideo(raw, sources) {
  if (raw === undefined || raw === null) return {errors: [], video: null};
  if (typeof raw !== 'object' || Array.isArray(raw))
    return {errors: ['video must look like {"url": "https://www.youtube.com/shorts/<id>", "source": "<source name>"}.'], video: null};
  const errors = [];
  const id = youtubeId(raw.url);
  if (!id) errors.push('video: url must be a YouTube Shorts link like https://www.youtube.com/shorts/<id>.');
  const source = clean(raw.source).toLowerCase();
  const match = (Array.isArray(sources) ? sources : []).find(s => clean(s?.name).toLowerCase() === source && source);
  if (!match) errors.push(`video: source must be one of this story's source names (${(sources || []).map(s => `"${clean(s?.name)}"`).join(', ')}).`);
  return {errors, video: errors.length ? null : {id, source: clean(match.name)}};
}

// An uncited offer's "source" is the outlet that posted the video, and it must not be one of the story's sources (an
// offer from one of them is a normal offer). Checked offline here; judgeVideo then checks the channel is the outlet's own.
export function uncitedVideo(raw, sources) {
  const errors = [];
  const id = youtubeId(raw?.url);
  if (!id) errors.push('video: url must be a YouTube Shorts link like https://www.youtube.com/shorts/<id>.');
  const source = clean(raw?.source).slice(0, 120);
  if (words(source).join('').length < 2) errors.push('video: source must be the name of the outlet that posted the video.');
  const cited = (Array.isArray(sources) ? sources : []).find(s => sameChannel(s?.name, source));
  if (source && cited) errors.push(`video: "${source}" is this story's source "${clean(cited.name)}", so offer it without "uncited".`);
  return {errors, video: errors.length ? null : {id, source, uncited: true}};
}

// YouTube's oEmbed answer about a video ({status, title, author_name, width, height}) → what's wrong with it as this
// story's video, and the video to store. A 401 means the owner turned off playing it on other sites.
export function judgeVideo(video, facts) {
  const status = Number(facts?.status) || 0;
  if (status === 401 || status === 403) return {errors: ['its owner turned off playing it on other websites']};
  if (status === 400 || status === 404) return {errors: ['YouTube has no such public video (it may be private or deleted)']};
  if (status !== 200) return {errors: [`YouTube didn't answer the check (${status || 'no answer'}). Try again later`]};
  const errors = [];
  const title = clean(facts.title).slice(0, 200), channel = clean(facts.author_name).slice(0, 120);
  if (!(Number(facts.height) > Number(facts.width))) errors.push('it isn\'t a vertical Short. Only Shorts are short enough (about a minute)');
  if (!sameChannel(video.source, channel)) errors.push(`it's from the YouTube channel "${channel || '?'}", not ${video.source}'s own channel`);
  errors.push(...titleProblems(title));
  return {errors, video: {id: video.id, source: video.source, channel, title, ...(video.uncited === true ? {uncited: true} : {})}};
}

// A stored video (stories.video, JSON) as it's sent to the page, or null.
export function parseVideo(text) {
  if (!text) return null;
  let v;
  try { v = JSON.parse(text); } catch { return null; }
  if (!v || typeof v !== 'object' || !ID.test(String(v.id || ''))) return null;
  const source = clean(v.source).slice(0, 120);
  if (!source) return null;
  const video = {id: v.id, source, channel: clean(v.channel).slice(0, 120), title: clean(v.title).slice(0, 200)};
  return v.uncited === true ? {...video, uncited: true} : video;
}
export const videoJson = v => JSON.stringify({id: v.id, source: v.source, channel: v.channel, title: v.title, ...(v.uncited ? {uncited: true} : {})});
