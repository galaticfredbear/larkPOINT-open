// LarkPoint uptime check: a separate Worker that opens the site every 5 minutes (see wrangler.jsonc), keeps response
// times and outages in KV for Review → Site health, and emails the owner when the site is down 2 checks in a row and
// again when it's back. Setup: README.md here.
import {STATE, MAX_EMAILS_PER_DAY, checkSite, checkPicture, nextPicture, pictureDue, nextState, email, dayKey} from './check.js';
import {sendOwnerEmail} from '../../mail.js';

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(run(env, event.scheduledTime || Date.now()));
  },
};

// Straight from this Worker when it has its own Resend secrets (that works even if the site's Worker is broken),
// otherwise through the site's Worker (the OwnerAlert entrypoint in worker.js).
export async function deliver(env, mail) {
  let why = 'no way to send email is set up';
  if (env.RESEND_API_KEY && env.ADMIN_EMAIL_TO) {
    const r = await sendOwnerEmail(env, mail.subject, mail.text);
    if (r.ok) return r;
    why = r.why;
  }
  if (env.SITE) {
    try {
      const r = await env.SITE.send(mail.subject, mail.text);
      if (r?.ok) return {ok: true};
      why = r?.why || 'the site could not send it';
    } catch {
      why = 'the site\'s Worker did not answer';
    }
  }
  return {ok: false, why};
}

export async function run(env, t = Date.now(), deps = {}) {
  if (!env.UPTIME) return {skipped: 'the UPTIME KV namespace is not bound'};
  if (!env.SITE_URL) return {skipped: 'the SITE_URL secret is not set'};
  const prev = await env.UPTIME.get(STATE, 'json');
  const check = await checkSite(env.SITE_URL, deps);
  const {state, change} = nextState(prev, check, t);
  // Share pictures, once an hour while the site is up (no email either way).
  if (check.ok && pictureDue(state.picture, t)) state.picture = nextPicture(state.picture, await checkPicture(env.SITE_URL, deps), t);
  const today = dayKey(t);
  if (state.sent.day !== today) state.sent = {day: today, n: 0};
  if (state.owed) {
    if (state.sent.n >= MAX_EMAILS_PER_DAY) {
      state.mailProblem = `more than ${MAX_EMAILS_PER_DAY} emails today, so the rest were skipped`;
      state.owed = null;
    } else {
      const r = await (deps.deliver || deliver)(env, email(state.owed, state));
      if (r.ok) {
        state.sent.n++;
        state.lastEmail = {at: t, kind: state.owed};
        state.owed = null;
        state.mailProblem = '';
      } else state.mailProblem = r.why; // tried again at the next check
    }
  }
  state.delivery = env.RESEND_API_KEY && env.ADMIN_EMAIL_TO ? 'own' : 'site';
  await env.UPTIME.put(STATE, JSON.stringify(state));
  console.log(JSON.stringify({uptime: {ok: check.ok, ms: check.ms, why: check.why, change, status: state.status,
    ...(state.picture?.at === t ? {picture: {ok: state.picture.ok ?? null, why: state.picture.why || state.picture.skipped || ''}} : {})}}));
  return {check, change, state};
}
