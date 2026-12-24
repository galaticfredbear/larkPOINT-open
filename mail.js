// Email to the site's owner through Resend: the RESEND_API_KEY and ADMIN_EMAIL_TO secrets, the same ones the admin code
// uses. Shared by the website (auth.js, and the OwnerAlert entrypoint in worker.js) and the uptime check (uptime/).
export const MAIL_FROM = 'LarkPoint <onboarding@resend.dev>';

// Values pasted into the dashboard can carry spaces, quotes or a "NAME=" prefix.
export function cleanSecret(value,name) {
  if (typeof value!=='string') return '';
  let v=value.trim().replace(new RegExp('^'+name+'\\s*=\\s*'),'');
  if (v.length>1 && (v[0]==='"'||v[0]==="'") && v.endsWith(v[0])) v=v.slice(1,-1);
  return v.trim();
}
export function cleanEmail(value) {
  let v=cleanSecret(value,'ADMIN_EMAIL_TO').replace(/^mailto:/i,'');
  const inside=v.match(/<([^<>]+)>\s*$/);
  return (inside ? inside[1] : v).trim();
}
export const isResendKey = key => /^re_[A-Za-z0-9_-]{8,}$/.test(key);
export const isEmail = to => /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(to);
// Whether owner emails can go out (both secrets look right), without sending anything or saying what they are.
export const ownerMailReady = env => isResendKey(cleanSecret(env?.RESEND_API_KEY,'RESEND_API_KEY')) && isEmail(cleanEmail(env?.ADMIN_EMAIL_TO));

// A plain-text alert to the owner. Returns {ok: true} or {ok: false, why} (never the address or the key).
export async function sendOwnerEmail(env,subject,text,fetcher=fetch) {
  const apiKey=cleanSecret(env?.RESEND_API_KEY,'RESEND_API_KEY'), to=cleanEmail(env?.ADMIN_EMAIL_TO);
  if (!isResendKey(apiKey) || !isEmail(to)) return {ok:false,why:'owner email (RESEND_API_KEY and ADMIN_EMAIL_TO) is not set up'};
  const plain=(value,max)=>String(value??'').replace(/[\x00-\x09\x0b-\x1f\x7f]/g,' ').slice(0,max);
  try {
    const res=await fetcher('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
      body:JSON.stringify({from:MAIL_FROM,to:[to],subject:plain(subject,120).replace(/\n/g,' '),text:plain(text,4000)})});
    await res.body?.cancel().catch(()=>{});
    return res.ok ? {ok:true} : {ok:false,why:`Resend answered ${res.status}`};
  } catch {
    return {ok:false,why:'could not reach Resend'};
  }
}
