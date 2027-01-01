const http=require('http'),fs=require('fs'),crypto=require('crypto');
const {DatabaseSync}=require('node:sqlite');
const E=process.env,DIR=E.DATA_DIR||'/data',ADMIN=E.ADMIN_ENABLED!=='false';
const OFFICIAL='https://api.nuvio.tv';
// With admin off, sign-in is limited to one server
const LOCK=E.NUVIO_SERVER?new URL(E.NUVIO_SERVER).origin:ADMIN?'':OFFICIAL;
if(ADMIN&&(E.ADMIN_PASSWORD||'').length<10)throw new Error('ADMIN_PASSWORD must be at least 10 characters (or set ADMIN_ENABLED=false)');
const keyFile=DIR+'/secret.key';
if(!fs.existsSync(keyFile))fs.writeFileSync(keyFile,crypto.randomBytes(32),{mode:0o600});
const KEY=fs.readFileSync(keyFile);
const db=new DatabaseSync(DIR+'/app.db');
db.exec('CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,expires INTEGER,data TEXT);CREATE TABLE IF NOT EXISTS state(user TEXT PRIMARY KEY,data TEXT)');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const seal=o=>{const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',KEY,iv),b=Buffer.concat([c.update(JSON.stringify(o)),c.final()]);return Buffer.concat([iv,c.getAuthTag(),b]).toString('base64')};
const open=s=>{const b=Buffer.from(s,'base64'),d=crypto.createDecipheriv('aes-256-gcm',KEY,b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return JSON.parse(Buffer.concat([d.update(b.subarray(28)),d.final()]))};
const fail=(status,msg,extra)=>Object.assign(new Error(msg),{status,extra});

// ADMIN_ENABLED and ADMIN_PASSWORD changes invalidate old sessions
const STAMP=sha(ADMIN+':'+(E.ADMIN_PASSWORD||''));
function getSession(req){
  const id=/(?:^|; )sid=([a-f0-9]{64})/.exec(req.headers.cookie||'')?.[1];if(!id)return null;
  const row=db.prepare('SELECT * FROM sessions WHERE id=? AND expires>?').get(sha(id),Date.now());
  if(!row)return null;const data=open(row.data);return data.stamp===STAMP?{id:row.id,data}:null;
}
const save=s=>db.prepare('UPDATE sessions SET data=? WHERE id=?').run(seal(s.data),s.id);
const drop=s=>s&&db.prepare('DELETE FROM sessions WHERE id=?').run(s.id);
function newSession(res,old,data,remember){
  drop(old);db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());
  const id=crypto.randomBytes(32).toString('hex'),ttl=remember?30*864e5:12*36e5;
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(sha(id),Date.now()+ttl,seal({...data,stamp:STAMP}));
  res.setHeader('Set-Cookie',`sid=${id}; HttpOnly; SameSite=Strict; Path=/${remember?'; Max-Age='+ttl/1000:''}${E.COOKIE_SECURE==='true'?'; Secure':''}`);
}

const tries=new Map();
function limit(req){
  const k=req.socket.remoteAddress,now=Date.now(),a=(tries.get(k)||[]).filter(t=>now-t<9e5);
  if(a.length>=10)throw fail(429,'Too many attempts, try again in 15 minutes');
  a.push(now);tries.set(k,a);
}
const call=(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(20000)}).catch(()=>{throw fail(502,'Could not reach the Nuvio server')});
async function token(a,grant,body){
  const r=await call(a.backend+'/auth/v1/token?grant_type='+grant,{method:'POST',headers:{apikey:a.key,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const j=await r.json().catch(()=>({}));
  if(!r.ok)throw fail(401,j.error_description||j.msg||j.message||'Sign-in failed');
  Object.assign(a,{access:j.access_token,refresh:j.refresh_token||a.refresh,exp:Date.now()+(j.expires_in||3600)*1000,userId:j.user?.id||a.userId,email:j.user?.email||a.email});
}
const refreshing=new Map();
function refresh(s){
  if(!refreshing.has(s.id))refreshing.set(s.id,(async()=>{
    const cur=open(db.prepare('SELECT data FROM sessions WHERE id=?').get(s.id).data);
    await token(cur.auth,'refresh_token',{refresh_token:cur.auth.refresh});s.data=cur;save(s);return cur.auth;
  })().finally(()=>refreshing.delete(s.id)));
  return refreshing.get(s.id);
}
const RPC=new Set(['sync_pull_library','sync_push_library_items','sync_delete_library_items','get_avatar_catalog','sync_pull_profiles','sync_pull_watch_progress','sync_pull_watched_items','sync_push_watched_items','sync_delete_watched_items','sync_push_watch_progress','sync_delete_watch_progress']);
const userKey=a=>sha(a.backend+'|'+(a.userId||a.email));

async function api(req,res,url,body){
  let s=getSession(req);
  const adminOk=!ADMIN||!!s?.data.admin,p=url.pathname;
  if(p==='/api/status'){
    const a=adminOk&&s?.data.auth,row=a&&db.prepare('SELECT data FROM state WHERE user=?').get(userKey(a));
    return {adminOk,locked:!!LOCK,signedIn:!!a,email:a?.email,server:a?.server||LOCK,avatarBase:a?a.backend+'/storage/v1/object/public/avatars/':'',state:row?open(row.data):{}};
  }
  if(req.method!=='POST'||req.headers['x-app']!=='1')throw fail(403,'Forbidden');
  if(p==='/api/admin'){
    limit(req);
    if(!ADMIN||!crypto.timingSafeEqual(Buffer.from(sha(String(body.password))),Buffer.from(sha(E.ADMIN_PASSWORD||''))))throw fail(401,'Wrong admin password');
    newSession(res,s,{admin:true},false);return {};
  }
  if(!adminOk)throw fail(401,'Admin sign-in required');
  if(p==='/api/login'){
    limit(req);
    let server;try{const u=String(body.server||OFFICIAL);server=LOCK||new URL(/^https?:\/\//i.test(u)?u:'https://'+u).origin}catch{throw fail(400,'Invalid server URL')}
    const j=await fetch(server+'/.well-known/nuvio',{signal:AbortSignal.timeout(10000)}).then(r=>r.ok?r.json():null).catch(()=>null);
    const key=j?.publishable_key||body.key;
    if(!key)throw fail(400,'Enter the publishable key for this server',{needKey:true});
    const auth={server,key,backend:String(j?.backend_url||server).replace(/\/+$/,'')};
    await token(auth,'password',{email:body.email,password:body.password});
    newSession(res,s,{admin:s?.data.admin,auth},body.remember);return {};
  }
  const a=s?.data.auth;if(!a)throw fail(401,'Not signed in');
  if(p==='/api/logout'){
    call(a.backend+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:a.key,Authorization:'Bearer '+a.access}}).catch(()=>{});
    if(s.data.admin)newSession(res,s,{admin:true},false);else drop(s);return {};
  }
  if(p==='/api/state'){
    db.prepare('INSERT INTO state VALUES(?,?) ON CONFLICT(user) DO UPDATE SET data=excluded.data').run(userKey(a),seal(body));return {};
  }
  const fn=p.slice('/api/rpc/'.length);
  if(!p.startsWith('/api/rpc/')||!RPC.has(fn))throw fail(404,'Not found');
  let au=a.exp-Date.now()<60000?await refresh(s):a;
  const go=()=>call(au.backend+'/rest/v1/rpc/'+fn+url.search,{method:'POST',headers:{apikey:au.key,Authorization:'Bearer '+au.access,'Content-Type':'application/json'},body:JSON.stringify(body)});
  let r=await go();
  if(r.status===401){au=await refresh(s);r=await go()}
  const t=await r.text();let j=null;try{j=t?JSON.parse(t):null}catch{j=t}
  if(!r.ok)throw fail(r.status===401?401:502,j?.message||j?.error||'Request failed ('+r.status+')');
  return j;
}

http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Cache-Control','no-store');
  try{
    const url=new URL(req.url,'http://x');
    if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(fs.readFileSync(__dirname+'/public/index.html'))}
    const asset={'/manifest.webmanifest':'application/manifest+json','/icon-192.png':'image/png','/icon-512.png':'image/png'}[url.pathname];
    if(asset){res.setHeader('Content-Type',asset);return res.end(fs.readFileSync(__dirname+'/public'+url.pathname))}
    if(!url.pathname.startsWith('/api/'))throw fail(404,'Not found');
    const chunks=[];let n=0;
    for await(const c of req){n+=c.length;if(n>2e6)throw fail(413,'Too large');chunks.push(c)}
    let body={};try{if(n)body=JSON.parse(Buffer.concat(chunks))}catch{throw fail(400,'Bad JSON')}
    const out=await api(req,res,url,body||{});
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify(out));
  }catch(e){
    if(!e.status)console.error(e);
    res.writeHead(e.status||500,{'Content-Type':'application/json'});
    res.end(JSON.stringify({message:e.status?e.message:'Server error',...e.extra}));
  }
}).listen(+E.PORT||8080);
