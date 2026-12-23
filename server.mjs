import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createAuth,AuthError} from './auth.mjs';
import {createStore,StoreError} from './store.mjs';
import {createSupabaseStore} from './supabase-store.mjs';

const base=fileURLToPath(new URL('./',import.meta.url));
// Load .env (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY) if present. Values already
// set in the process environment take precedence; tests force CABLEDESK_STORE=sqlite.
try{process.loadEnvFile(path.join(base,'.env'));}catch{}
const root=path.resolve(base,'public');
const port=Number(process.env.PORT)||5173;
// Render injects PORT and RENDER_EXTERNAL_HOSTNAME. Bind 0.0.0.0 there so the
// load balancer can reach the service; keep 127.0.0.1 for local development.
const onRender=Boolean(process.env.RENDER)||Boolean(process.env.RENDER_EXTERNAL_HOSTNAME);
const bindHost=process.env.CABLEDESK_BIND||(onRender?'0.0.0.0':'127.0.0.1');
const allowedHosts=new Set([`localhost:${port}`,`127.0.0.1:${port}`]);
if(process.env.RENDER_EXTERNAL_HOSTNAME)allowedHosts.add(process.env.RENDER_EXTERNAL_HOSTNAME.toLowerCase().split(',')[0].trim());
for(const item of (process.env.ALLOWED_HOSTS||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean))allowedHosts.add(item);
const privateDir=process.env.CABLEDESK_PRIVATE_DIR||path.join(base,'private');
// Login is OFF for now (no local auth.sqlite, no Supabase Auth). Set
// CABLEDESK_AUTH=on to restore first-owner registration + password recovery.
const authEnabled=process.env.CABLEDESK_AUTH==='on';
const auth=authEnabled?createAuth(privateDir):null;
const useSupabase=process.env.CABLEDESK_STORE!=='sqlite'&&Boolean(process.env.SUPABASE_URL&&process.env.SUPABASE_SERVICE_ROLE_KEY);
// Render's disk is ephemeral: without Supabase the deployed app would show an
// empty list. Fail loudly instead of starting with the wrong database.
if(onRender&&!useSupabase){
  console.error('Render deployment requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the Render dashboard environment.');
  process.exit(1);
}
if(onRender&&!authEnabled){
  console.warn('WARNING: auth is OFF — anyone with this URL can view and edit customer data. Set CABLEDESK_AUTH=on to require owner login.');
}
const store=useSupabase
  ?createSupabaseStore({url:process.env.SUPABASE_URL,key:process.env.SUPABASE_SERVICE_ROLE_KEY})
  :createStore(privateDir);
console.log(`CableDesk store: ${useSupabase?'Supabase (cloud)':'local SQLite'} | auth: ${authEnabled?'on':'off'}`);
// First run: copy the read-only Excel import into the store, so the app reads
// everything from the API from then on. The original Excel file is never touched.
async function seedFromImport(){
  let data;
  try{data=JSON.parse(await readFile(path.join(root,'data.json'),'utf8'));}
  catch{return;}
  if(!Array.isArray(data.records)||!data.records.length)return;
  if(!await store.getMeta('import'))await store.setMeta('import',JSON.stringify({source:data.source??'',sheet:data.sheet??'',importedAt:data.importedAt??''}));
  if(!(await store.load()).records.length)await store.apply({added:data.records,sha256:data.sha256});
}
try{await seedFromImport();}
catch(error){console.warn('CableDesk startup seed skipped:',error.message);}
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.ico':'image/x-icon'};
const publicFiles=new Set(['/login','/register','/auth.html','/auth-page.js','/auth.css','/style.css','/fonts.css','/icon.svg','/logo.png','/logo-icon.png']);
const baseOrigins=new Set([`http://localhost:${port}`,`http://127.0.0.1:${port}`]);
// Cross-origin React frontend origins. Scoped to this project's own hosts
// (plus any extra origins in CABLEDESK_ALLOWED_ORIGINS) because auth is off.
const corsOrigins=new Set([
  'https://haroon1208.github.io',
  'https://cable-desk-frontend.netlify.app',
  'http://localhost:5174','http://127.0.0.1:5174',
  ...(process.env.CABLEDESK_ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean),
]);
const corsAllowed=origin=>corsOrigins.has(origin)||
  /^https:\/\/deploy-preview-\d+--cable-desk-frontend\.netlify\.app$/.test(origin);
const securityHeaders={
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
};
function json(res,status,body,headers={}){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...headers}).end(JSON.stringify(body));
}
async function readJson(req,maxBytes=8192){
  if(!req.headers['content-type']?.startsWith('application/json'))throw new AuthError(415,'Use JSON for this request.');
  let body='';
  for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>maxBytes)throw new AuthError(413,'Request is too large.');}
  try{const data=JSON.parse(body);if(!data||typeof data!=='object'||Array.isArray(data))throw new Error();return data;}
  catch{throw new AuthError(400,'Invalid request.');}
}
http.createServer(async(req,res)=>{
  for(const [name,value] of Object.entries(securityHeaders))res.setHeader(name,value);
  try{
    const host=String(req.headers['x-forwarded-host']||req.headers.host||'').toLowerCase().split(',')[0].trim();
    // On Render the proxy sets X-Forwarded-Host to the requested hostname, so
    // custom domains work automatically; outside Render only allowedHosts wins.
    const hostOK=allowedHosts.has(host)||(onRender&&(host.endsWith('.onrender.com')||Boolean(req.headers['x-forwarded-host'])));
    if(!hostOK)return json(res,403,{error:'Invalid host.'});
    const allowedOrigins=new Set(baseOrigins);
    // Render sends x-forwarded-proto: https; allow either scheme for the same host.
    if(host){allowedOrigins.add(`https://${host}`);allowedOrigins.add(`http://${host}`);}
    const url=new URL(req.url,`http://${host||'localhost'}`);
    const pathname=decodeURIComponent(url.pathname);
    const origin=req.headers.origin||'';
    const corsOK=Boolean(origin)&&corsAllowed(origin)&&pathname.startsWith('/api/');
    if(corsOK){
      res.setHeader('Access-Control-Allow-Origin',origin);
      res.setHeader('Vary','Origin');
      res.setHeader('Access-Control-Allow-Methods','GET,PUT,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers','Content-Type');
      if(req.method==='OPTIONS'){res.writeHead(204).end();return;}
    }
    if(origin&&!allowedOrigins.has(origin)&&!corsOK)return json(res,403,{error:'Invalid request origin.'});
    // Health check for Render. No auth, no database dependency.
    if(req.method==='GET'&&pathname==='/api/health')return json(res,200,{ok:true,store:useSupabase?'supabase':'sqlite',auth:authEnabled});
    if(pathname.startsWith('/api/auth/')){
      if(!authEnabled)return json(res,404,{error:'Not found.'});
      if(req.method==='GET'&&pathname==='/api/auth/state')return json(res,200,auth.state());
      if(req.method==='GET'&&pathname==='/api/auth/me'){
        const user=auth.user(req);return json(res,user?200:401,user?{user}:{error:'Please sign in.'});
      }
      if(req.method==='POST'&&pathname==='/api/auth/logout')return json(res,200,{ok:true},{'Set-Cookie':auth.logout(req)});
      if(req.method==='POST'&&['/api/auth/register','/api/auth/login','/api/auth/reset'].includes(pathname)){
        const data=await readJson(req);
        const action=pathname.slice('/api/auth/'.length);
        if(action==='reset')return json(res,200,await auth.resetPassword(data,req.socket.remoteAddress));
        const result=action==='register'?await auth.register(data):await auth.login(data,req.socket.remoteAddress);
        return json(res,200,{user:result.user},{'Set-Cookie':result.cookie});
      }
      return json(res,404,{error:'Not found.'});
    }
    if(pathname==='/api/customers'){
      if(auth&&!auth.user(req))return json(res,401,{error:'Please sign in.'});
      if(req.method==='GET'){
        let source=null;
        try{source=JSON.parse((await store.getMeta('import'))||'null');}catch{}
        return json(res,200,{...(await store.load()),source});
      }
      if(req.method==='PUT'){
        const data=await readJson(req,8*1024*1024);
        return json(res,200,{ok:true,...(await store.apply(data))});
      }
      return json(res,405,{error:'Method not allowed.'});
    }
    if(!['GET','HEAD'].includes(req.method))return json(res,405,{error:'Method not allowed.'});
    if(!authEnabled){
      // The raw import contains customer personal information; never serve it
      // publicly when the login guard is off.
      if(pathname==='/data.json')return json(res,403,{error:'Forbidden.'});
      if(['/login','/register','/auth.html'].includes(pathname)){res.writeHead(302,{Location:'/'}).end();return;}
    }else{
      const user=auth.user(req);
      if(!publicFiles.has(pathname)&&!user){
        if(pathname.endsWith('.json'))return json(res,401,{error:'Please sign in.'});
        res.writeHead(302,{Location:'/login'}).end();return;
      }
      if(['/login','/register','/auth.html'].includes(pathname)&&user){res.writeHead(302,{Location:'/'}).end();return;}
    }
    const target=['/login','/register'].includes(pathname)?'/auth.html':pathname==='/'?'/index.html':pathname;
    const file=path.resolve(root,'.'+target);
    if(!file.startsWith(root+path.sep))return json(res,403,{error:'Forbidden.'});
    const body=await readFile(file);
    res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});
    res.end(req.method==='HEAD'?undefined:body);
  }catch(error){
    if(error instanceof AuthError||error instanceof StoreError)return json(res,error.status,{error:error.message});
    if(error.code==='ENOENT'||error.code==='EISDIR')return json(res,404,{error:'Not found.'});
    console.error('Request failed:',error.message);json(res,500,{error:'Something went wrong. Please try again.'});
  }
}).listen(port,bindHost,()=>console.log(`CableDesk: http://localhost:${port} (bind ${bindHost})`));
