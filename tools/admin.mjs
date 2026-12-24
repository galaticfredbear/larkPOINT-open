// Run from the project root. Password input is hidden and never passed on a command line.
import {pbkdf2Sync,randomBytes,randomUUID,scryptSync,createHmac} from 'node:crypto';
import {readFile,appendFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {dirname,resolve} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';

const args=process.argv.slice(2);
if (args.length && (args.length!==1 || args[0]!=='--local')) throw new Error('Use --local to initialize, or no arguments to publish the credential.');
const local=args.includes('--local');
const file='.dev.vars';
let contents='';
try {contents=await readFile(file,'utf8');} catch(e){if(e.code!=='ENOENT')throw e;}
const existing=contents.match(/^ADMIN_CREDENTIAL='([^'\r\n]+)'\s*$/m);
function wrangler(args,stdin) {
  const require=createRequire(import.meta.url);
  const pkg=require.resolve('wrangler/package.json');
  const bin=resolve(dirname(pkg),require(pkg).bin.wrangler);
  return new Promise((accept,reject)=>{
    const child=spawn(process.execPath,[bin,...args],{stdio:['pipe','pipe','inherit']});
    let out='';child.stdout.on('data',chunk=>{out+=chunk;});
    child.on('error',reject);
    child.on('close',status=>status===0?accept(out):reject(new Error('Wrangler did not complete. Check wrangler login and the project folder.')));
    child.stdin.on('error',()=>{});child.stdin.end(stdin);
  });
}
if(local){
  if(existing || /^ADMIN_CREDENTIAL=/m.test(contents)) throw new Error('Local admin configuration already exists. Keep it to preserve credentials.');
  if(!process.stdin.isTTY) throw new Error('Run this command directly in an interactive terminal.');
  let hidden=false;
  const output=new Writable({write(chunk,encoding,done){if(!hidden)process.stdout.write(chunk,encoding);done();}});
  const rl=createInterface({input:process.stdin,output,terminal:true});
  async function secret(label) {
    process.stdout.write(label);
    hidden=true;
    try{return await rl.question('');}finally{hidden=false;process.stdout.write('\n');}
  }
  async function password(label) {
    const p=await secret(label);
    if(p.length<12 || p.length>128 || p!==await secret('Confirm password: ')) throw new Error('Passwords must match and be 12–128 characters long.');
    return p;
  }
  try{
    const ownerName=(await rl.question('Choose your main reader username: ')).trim().toLowerCase();
    if(!/^[a-z0-9_-]{3,32}$/.test(ownerName)) throw new Error('Use 3–32 letters, digits, underscores, or hyphens.');
    const main=await password('Main reader password (hidden): ');
    const admin=await password('Separate admin password (hidden): ');
    if(main===admin) throw new Error('Choose two different passwords.');
    const c={adminId:randomUUID(),ownerId:randomUUID(),ownerName,key:randomBytes(32).toString('hex'),mainSalt:randomBytes(16).toString('hex'),adminSalt:randomBytes(16).toString('hex')};
    const mac=value=>createHmac('sha256',Buffer.from(c.key,'hex')).update(value).digest('hex');
    const mainKey=pbkdf2Sync(main,Buffer.from(c.mainSalt,'hex'),600000,32,'sha256').toString('hex');
    const adminKey=scryptSync(admin,Buffer.from(c.adminSalt,'hex'),32,{N:32768,r:8,p:3,maxmem:64*1024*1024}).toString('hex');
    c.mainVerifier=mac('reader:'+ownerName+':'+mainKey);
    c.adminVerifier=mac('admin:'+adminKey);
    let additions='\nADMIN_CREDENTIAL=\''+JSON.stringify(c)+'\'\n';
    if(!/^ADMIN_EMAIL_TO=/m.test(contents)) {
      const address=(await rl.question('Admin email (your own Resend account address): ')).trim();
      if(!/^[^\s@'"=]+@[^\s@'"=]+\.[^\s@'"=]+$/.test(address)) throw new Error('Enter the admin email address.');
      additions+='ADMIN_EMAIL_TO='+address+'\n';
    }
    if(!/^RESEND_API_KEY=/m.test(contents)) {
      const key=(await secret('Resend API key for local email tests (hidden, Enter to skip): ')).trim();
      if(key && !/^re_[a-z0-9_-]+$/i.test(key)) throw new Error('Unexpected Resend key format.');
      if(key) additions+='RESEND_API_KEY='+key+'\n';
    }
    await appendFile(file,additions,{mode:0o600});
    console.log('Local credentials saved in .dev.vars. Sign in with your main username and password.');
  }finally{rl.close();}
}else{
  if(!existing) throw new Error('Run node tools/admin.mjs --local in this folder first.');
  const list=JSON.parse(await wrangler(['secret','list'],undefined));
  if(!Array.isArray(list)) throw new Error('Could not verify current Worker secrets.');
  if(list.some(x=>x.name==='ADMIN_CREDENTIAL')) throw new Error('ADMIN_CREDENTIAL already exists. It has been preserved.');
  await wrangler(['secret','put','ADMIN_CREDENTIAL'],existing[1]);
  console.log('Uploaded ADMIN_CREDENTIAL. Set ADMIN_EMAIL_TO and RESEND_API_KEY with wrangler secret put.');
}
