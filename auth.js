import {createHash, createHmac, randomBytes, randomInt, timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {cleanSecret,cleanEmail,isResendKey,isEmail,MAIL_FROM} from './mail.js';
import {logError} from './logs.js';
import {looksLikeStaff} from './staffnames.js';

const now = () => Math.floor(Date.now() / 1000);
const sessionAge = 7 * 24 * 3600;
// New reader accounts allowed per hour across the whole site (each address is also limited to 5 an hour).
const REGISTER_ALL_PER_HOUR = 300;
const cookieName = '__Host-lark_session';
const cookie = (value, age) => cookieName + '=' + value + '; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=' + age;
const hash = value => createHash('sha256').update(value).digest('hex');
const mac = (config, value) => createHmac('sha256', Buffer.from(config.key,'hex')).update(value).digest('hex');
const equal = (a,b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length &&
  timingSafeEqual(Buffer.from(a,'ascii'),Buffer.from(b,'ascii'));
const reply = (body,status=200,headers={}) => Response.json(body,{status,headers:{
  'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',...headers
}});
const error = (message,status) => reply({error:message},status);
const denied = () => error('The sign-in details could not be verified.',403);
const busy = () => error('Too many attempts. Wait before trying again.',429);
const ok = () => reply({ok:true});

export function sameOrigin(request) {
  return request.headers.get('Origin') === new URL(request.url).origin;
}
const INVALID = Object.freeze({invalid:true});
const isHex = (v,n) => typeof v === 'string' && v.length === n && /^[a-f0-9]+$/.test(v);
const isId = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
function validConfig(c) {
  return Boolean(c && typeof c === 'object' && isId(c.adminId) && isId(c.ownerId) && c.adminId !== c.ownerId &&
    typeof c.ownerName === 'string' && /^[a-z0-9_-]{3,32}$/.test(c.ownerName) && isHex(c.key,64) &&
    isHex(c.mainSalt,32) && isHex(c.adminSalt,32) && isHex(c.mainVerifier,64) && isHex(c.adminVerifier,64) &&
    (c.created === undefined || (Number.isSafeInteger(c.created) && c.created > 0)));
}
// Returns null when ADMIN_CREDENTIAL is not set, INVALID when it cannot be read, otherwise the parsed config.
// Accepts a Secret or Text value (a JSON string) or a JSON-type value (already an object), and tolerates
// surrounding whitespace, the single quotes used in .dev.vars, or a pasted "ADMIN_CREDENTIAL=" prefix.
export function configFor(env) {
  let c = env.ADMIN_CREDENTIAL;
  if (c == null || c === '') return null;
  try {
    if (typeof c === 'string') {
      c = c.trim().replace(/^ADMIN_CREDENTIAL\s*=\s*/, '');
      if (c.length > 1 && c.startsWith("'") && c.endsWith("'")) c = c.slice(1,-1);
      c = JSON.parse(c);
      if (typeof c === 'string') c = JSON.parse(c);
    }
  } catch { return INVALID; }
  return validConfig(c) ? c : INVALID;
}
// Ends admin access for one LarkPoint session (the account panel's lock).
export async function lockAdmin(env, sessionId) {
  await env.DB.prepare('UPDATE sessions SET admin_until=0,admin_id=NULL,challenge=NULL,code_hash=NULL WHERE id=?').bind(sessionId).run();
}
export async function getSession(request, env) {
  const token = request.headers.get('Cookie')?.match(/(?:^|; *)__Host-lark_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!token) return null;
  const s = await env.DB.prepare(`SELECT s.id,s.user_id AS userId,u.username,s.admin_until AS adminUntil,s.admin_id AS adminId,s.expires
    FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=? AND s.expires>?`).bind(hash(token),now()).first();
  if (!s) return null;
  const config = configFor(env);
  // A newer owner credential (passwords changed on /setup) signs out every older owner session.
  if (config && !config.invalid && config.created && s.userId === config.ownerId && s.expires - sessionAge < config.created) return null;
  const admin = Boolean(config && !config.invalid && s.adminId && s.adminId === config.adminId && s.adminUntil > now() && s.userId === config.ownerId);
  return {...s,admin,adminUntil:admin ? s.adminUntil : 0};
}
export {limit as rateLimit, mac};
async function limit(env,id,max,seconds) {
  const t = now();
  const allowed = await env.DB.prepare(`INSERT INTO auth_limits(id,uses,expires) VALUES(?,1,?)
    ON CONFLICT(id) DO UPDATE SET uses=CASE WHEN expires<=? THEN 1 ELSE uses+1 END,
    expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END
    WHERE expires<=? OR uses<? RETURNING uses`).bind(id,t+seconds,t,t,t,max).first();
  return Boolean(allowed);
}
async function createSession(request,env,uid) {
  const token = randomBytes(32).toString('hex');
  const old = await getSession(request,env);
  const writes = [env.DB.prepare('INSERT INTO sessions(id,user_id,expires) VALUES(?,?,?)')
    .bind(hash(token),uid,now()+sessionAge),
    // Sign-in time only (no IP address or device), kept 30 days for the admin's reader view.
    env.DB.prepare('INSERT INTO sign_ins(user_id,at) VALUES(?,?)').bind(uid,now())];
  if (old) writes.push(env.DB.prepare('DELETE FROM sessions WHERE id=?').bind(old.id));
  if (randomInt(32)===0) {
    for (const table of ['auth_limits','sessions']) {
      writes.push(env.DB.prepare('DELETE FROM '+table+' WHERE id IN (SELECT id FROM '+table+' WHERE expires<=? LIMIT 1000)').bind(now()));
    }
  }
  await env.DB.batch(writes);
  return reply({ok:true},200,{'Set-Cookie':cookie(token,sessionAge)});
}
async function reader(action,request,env,c,b) {
  const username = typeof b.username === 'string' ? b.username.trim().toLowerCase() : '';
  if (!/^[a-z0-9_-]{3,32}$/.test(username)) return error('Use a username of 3–32 letters, numbers, underscores, or hyphens.',400);
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const addr = mac(c,'rate:'+ip);
  const isOwner = username===c.ownerName;
  if (action==='salt') {
    if (!await limit(env,'salt:'+addr,40,600)) return busy();
    const u = await env.DB.prepare('SELECT salt FROM users WHERE username=?').bind(username).first();
    return reply({salt:isOwner ? c.mainSalt : u?.salt || mac(c,'salt:'+username).slice(0,32)});
  }
  if (!/^[a-f0-9]{64}$/.test(b.proof || '')) return denied();
  const verifier = mac(c,'reader:'+username+':'+b.proof);
  if (action==='register') {
    if (!await limit(env,'register:'+addr,5,3600)) return busy();
    if (!/^[a-f0-9]{32}$/.test(b.salt || '')) return error('Invalid salt.',400);
    if (isOwner) return error('Choose another username.',409);
    if (looksLikeStaff(username)) return error('That name looks like LarkPoint\'s own. Choose another username.',400);
    // A cap for the whole site as well, so scripted sign-ups spread over many addresses can't fill the reader list.
    // Reading never needs an account, so a pause here only delays new accounts.
    if (!await limit(env,'register-all',REGISTER_ALL_PER_HOUR,3600))
      return error('LarkPoint has had a lot of new accounts in the last hour. Please try again later.',429);
    const uid=crypto.randomUUID();
    const result = await env.DB.prepare('INSERT INTO users(id,username,salt,verifier) VALUES(?,?,?,?) ON CONFLICT(username) DO NOTHING')
      .bind(uid,username,b.salt,verifier).run();
    if (!result.meta.changes) return error('Choose another username.',409);
    return createSession(request,env,uid);
  }
  if (!await limit(env,'login:'+addr,20,900) || !await limit(env,'user:'+mac(c,username),8,900)) return busy();
  const u = await env.DB.prepare('SELECT id,verifier FROM users WHERE username=?').bind(username).first();
  if (isOwner && equal(c.mainVerifier,verifier) && (!u || u.id===c.ownerId)) {
    await env.DB.prepare('INSERT INTO users(id,username,salt,verifier) VALUES(?,?,?,?) ON CONFLICT DO NOTHING')
      .bind(c.ownerId,username,c.mainSalt,c.mainVerifier).run();
    // Check the ID as well as the username in case another request claimed it concurrently.
    const owner=await env.DB.prepare('SELECT id FROM users WHERE username=? AND id=?').bind(username,c.ownerId).first();
    if(owner) return createSession(request,env,owner.id);
  }
  if (isOwner || !u || !equal(u.verifier,verifier)) return denied();
  return createSession(request,env,u.id);
}
async function sendCode(env,c,s,b) {
  if (!env.RESEND_API_KEY || !env.ADMIN_EMAIL_TO) return error('Admin email delivery is not configured.',503);
  if (!await limit(env,'admin-password:'+c.ownerId,5,600)) return busy();
  if (!/^[a-f0-9]{64}$/.test(b.proof||'') || !equal(c.adminVerifier,mac(c,'admin:'+b.proof))) return denied();
  // Only the owner, after both passwords, reaches the detailed messages below.
  const apiKey=cleanSecret(env.RESEND_API_KEY,'RESEND_API_KEY');
  const to=cleanEmail(env.ADMIN_EMAIL_TO);
  if (!isResendKey(apiKey)) return error('The RESEND_API_KEY secret does not look like a Resend key (it should start with re_). Copy the key again from Resend → API Keys and replace the secret.',503);
  if (!isEmail(to)) return error('The ADMIN_EMAIL_TO secret is not a plain email address. Set it to just your address, for example name@gmail.com.',503);
  if (!await limit(env,'admin-send:'+c.ownerId,1,60) || !await limit(env,'admin-mail:'+c.ownerId,5,600)) return busy();
  const code=String(randomInt(100000000)).padStart(8,'0');
  const challenge=crypto.randomUUID();
  const verifier=mac(c,'code:'+c.adminId+':'+s.id+':'+challenge+':'+code);
  const saved=await env.DB.prepare(`UPDATE sessions SET challenge=?,code_hash=?,code_expires=?,
    attempts=0,next_try=0,admin_until=0 WHERE id=? AND user_id=? AND expires>?`)
    .bind(challenge,verifier,now()+600,s.id,c.ownerId,now()).run();
  if (!saved.meta.changes) return denied();
  let problem='';
  try {
    const sentResponse=await fetch('https://api.resend.com/emails',{method:'POST',
      headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json','Idempotency-Key':challenge},
      body:JSON.stringify({from:MAIL_FROM,to:[to],
        subject:'Your LarkPoint admin code',text:'Your LarkPoint code is '+code+'. It expires in 10 minutes. Enter it only in your original LarkPoint session.'})
    });
    if (!sentResponse.ok) {
      const detail=await sentResponse.json().catch(()=>({}));
      const said=String(detail?.message||detail?.error||detail?.name||'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,300);
      // Logs never carry email addresses; the owner still sees the full message below.
      console.error('Resend refused the admin code email',sentResponse.status,detail?.name||'',said.replace(/[^\s@"'<>()]+@[^\s@"'<>()]+/g,'[email]'));
      problem=resendHint(sentResponse.status,said)+(said?' Resend said: "'+said+'"':'')+' (HTTP '+sentResponse.status+')';
    }
  } catch (e) {
    console.error('Could not reach Resend',logError(e).slice(0,200));
    problem='Could not reach Resend. Try again in a minute.';
  }
  if (problem) {
    // A failed send invalidates this challenge.
    await env.DB.prepare('UPDATE sessions SET challenge=NULL,code_hash=NULL WHERE id=? AND challenge=?').bind(s.id,challenge).run();
    return error(('The code could not be sent. '+problem).trim(),503);
  }
  return ok();
}
function resendHint(status,said) {
  const m=said.toLowerCase();
  if (/own email address|testing emails|verify a domain/.test(m))
    return 'Resend\'s free test sender only emails the address you signed up to Resend with. Set the ADMIN_EMAIL_TO secret to exactly that address.';
  if (/api key|api_key/.test(m) || status===401)
    return 'Resend rejected the API key. In Resend create a new key with Sending access, then replace the RESEND_API_KEY secret.';
  if (/restricted|permission|not allowed/.test(m))
    return 'This Resend key is not allowed to send email. Create a key with Sending access and replace RESEND_API_KEY.';
  if (status===422 || /invalid.*(to|email)/.test(m))
    return 'Resend says ADMIN_EMAIL_TO is not a valid email address. Check that secret for typos.';
  if (status===429) return 'Resend is rate-limiting this account. Wait a minute and try again.';
  return '';
}
async function verifyCode(env,c,s,b) {
  const t=now();
  const row=await env.DB.prepare('SELECT challenge FROM sessions WHERE id=? AND code_expires>? AND attempts<5 AND expires>?')
    .bind(s.id,t,t).first();
  if (!row?.challenge) return error('Request a fresh code in this session.',403);
  // One verification per minute across all owner sessions and at most five per ten-minute window.
  if (!await limit(env,'verify-minute:'+c.ownerId,1,60) || !await limit(env,'verify-window:'+c.ownerId,5,600)) return busy();
  const candidate=typeof b.code==='string' && /^\d{8}$/.test(b.code) ? b.code : '';
  const guess=mac(c,'code:'+c.adminId+':'+s.id+':'+row.challenge+':'+candidate);
  // Compare, spend the attempt, and consume the winning code in one SQLite statement.
  const result=await env.DB.prepare(`UPDATE sessions SET attempts=attempts+1,next_try=?,
    admin_until=CASE WHEN code_hash=? THEN ? ELSE 0 END,
    admin_id=CASE WHEN code_hash=? THEN ? ELSE NULL END,
    challenge=CASE WHEN code_hash=? OR attempts>=4 THEN NULL ELSE challenge END,
    code_hash=CASE WHEN code_hash=? OR attempts>=4 THEN NULL ELSE code_hash END
    WHERE id=? AND user_id=? AND challenge=? AND next_try<=? AND attempts<5 AND code_expires>? AND expires>?
    RETURNING admin_until`).bind(t+60,guess,t+900,guess,c.adminId,guess,guess,s.id,c.ownerId,row.challenge,t,t,t).first();
  if (!result || result.admin_until<=t) return error('The code was not accepted. Wait a minute before trying again.',403);
  return ok();
}
// Reader self-service: change password or delete the account. Both require the current password.
async function accountChange(action,env,c,s,b) {
  if (!s) return denied();
  if (s.userId===c.ownerId) return error(action==='delete'
    ? 'The owner account is part of the site setup and cannot be deleted.'
    : 'Change the owner passwords on the /setup page (use "keep my existing key").',400);
  const u=await env.DB.prepare('SELECT id,username,verifier FROM users WHERE id=?').bind(s.userId).first();
  if (!u) return denied();
  if (!await limit(env,'user:'+mac(c,u.username),8,900)) return busy();
  if (!/^[a-f0-9]{64}$/.test(b.proof||'') || !equal(u.verifier,mac(c,'reader:'+u.username+':'+b.proof))) return denied();
  if (action==='delete') {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM reactions WHERE user_id=?').bind(u.id),
      env.DB.prepare('DELETE FROM tag_prefs WHERE user_id=?').bind(u.id),
      // Feedback and reports they sent stay with the admin (until they're deleted after 90 days), without their username.
      env.DB.prepare('UPDATE feedback SET user_id=NULL WHERE user_id=?').bind(u.id),
      env.DB.prepare('UPDATE reports SET user_id=NULL WHERE user_id=?').bind(u.id),
      // Their comments go, and so do their reports on other comments. Notes still waiting for review go too; approved
      // notes stay on their story (they never showed who wrote them).
      env.DB.prepare('DELETE FROM comments WHERE user_id=?').bind(u.id),
      env.DB.prepare('DELETE FROM comment_reports WHERE reporter=?').bind('u:'+u.id),
      env.DB.prepare("DELETE FROM notes WHERE user_id=? AND status<>'shown'").bind(u.id),
      env.DB.prepare('UPDATE notes SET user_id=NULL WHERE user_id=?').bind(u.id),
      env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(u.id),
      env.DB.prepare('DELETE FROM users WHERE id=?').bind(u.id)]);
    return reply({ok:true},200,{'Set-Cookie':cookie('',0)});
  }
  if (!/^[a-f0-9]{32}$/.test(b.newSalt||'') || !/^[a-f0-9]{64}$/.test(b.newProof||'')) return error('Invalid new password.',400);
  // New password; every other session of this account is signed out.
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET salt=?,verifier=? WHERE id=?').bind(b.newSalt,mac(c,'reader:'+u.username+':'+b.newProof),u.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id=? AND id<>?').bind(u.id,s.id)]);
  return ok();
}
// Daily housekeeping (cron): drop expired sessions and rate-limit records.
export async function cleanup(env) {
  const t=now();
  await env.DB.batch(['sessions','auth_limits'].map(table =>
    env.DB.prepare(`DELETE FROM ${table} WHERE id IN (SELECT id FROM ${table} WHERE expires<=? LIMIT 5000)`).bind(t)));
}
export async function handleAuth(request,env) {
  const path=new URL(request.url).pathname;
  if (!path.startsWith('/api/auth/')) return null;
  const action=path.slice('/api/auth/'.length);
  if (action==='me' && request.method==='GET') {
    const s=await getSession(request,env);
    const c=configFor(env);
    const owner=Boolean(s && c && !c.invalid && s.userId===c.ownerId);
    return reply({user:s ? {username:s.username}:null,owner,admin:s?.admin||false,adminUntil:s?.adminUntil||0});
  }
  if(request.method!=='POST') return error('Use POST for this action.',405);
  if(!sameOrigin(request) || request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json') return error('Invalid request origin or content type.',403);
  if(Number(request.headers.get('Content-Length'))>2048) return error('Request too large.',413);
  const readerStream=request.body?.getReader();
  if(!readerStream) return error('Expected JSON.',400);
  const chunks=[]; let size=0;
  while(true){
    const item=await readerStream.read();
    if(item.done) break;
    size+=item.value.byteLength;
    if(size>2048){await readerStream.cancel();return error('Request too large.',413);}
    chunks.push(item.value);
  }
  let b;
  try{b=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return error('Expected JSON.',400);}
  if(!b || typeof b!=='object' || Array.isArray(b)) return error('Expected an object.',400);
  const c=configFor(env);
  if (!c) return error('Account setup is pending: the ADMIN_CREDENTIAL secret is not set on this Worker. Guest reading is available.',503);
  if (c.invalid) return error('The ADMIN_CREDENTIAL secret could not be read. Create a new one at /setup and paste the whole value again. Guest reading is available.',503);
  if (['salt','register','login'].includes(action)) return reader(action,request,env,c,b);
  const s=await getSession(request,env);
  if (action==='logout') {
    if(s) await env.DB.prepare('DELETE FROM sessions WHERE id=?').bind(s.id).run();
    return reply({ok:true},200,{'Set-Cookie':cookie('',0)});
  }
  if (action==='logout-all') {
    if(!s) return denied();
    // Signing out everywhere also stops notifications on every browser.
    await env.DB.batch([env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(s.userId),
      env.DB.prepare('DELETE FROM push_subscriptions WHERE user_id=?').bind(s.userId)]);
    return reply({ok:true},200,{'Set-Cookie':cookie('',0)});
  }
  if (action==='password' || action==='delete') return accountChange(action,env,c,s,b);
  if (!s || s.userId!==c.ownerId || !action.startsWith('admin/')) return denied();
  if(action==='admin/salt') return reply({salt:c.adminSalt});
  if(action==='admin/request') return sendCode(env,c,s,b);
  if(action==='admin/verify') return verifyCode(env,c,s,b);
  if(action==='admin/lock'){
    await lockAdmin(env,s.id);
    return ok();
  }
  return error('Unknown action.',404);
}
