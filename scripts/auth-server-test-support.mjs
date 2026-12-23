import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {createAuth} from '../auth.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import {rm} from 'node:fs/promises';
import path from 'node:path';
const freePort=()=>new Promise((resolve,reject)=>{const server=createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const {port}=server.address();server.close(()=>resolve(port));});});
export async function startTestServer(){
  const port=await freePort(),dir=path.resolve(`test-output/isolated-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const auth=createAuth(dir);
  const childEnv={...process.env,PORT:String(port),CABLEDESK_PRIVATE_DIR:dir,CABLEDESK_STORE:'sqlite',CABLEDESK_AUTH:'on'};
  delete childEnv.SUPABASE_URL;delete childEnv.SUPABASE_SERVICE_ROLE_KEY;
  const server=spawn(process.execPath,['server.mjs'],{env:childEnv,stdio:'ignore',detached:true});
  server.unref();await delay(450);
  const close=async()=>{try{process.kill(-server.pid,'SIGTERM');}catch{}auth.close();await delay(500);for(let tries=0;tries<10;tries++){try{await rm(dir,{recursive:true,force:true});return;}catch(error){if(error.code!=='EBUSY')throw error;await delay(300);}}};
  return {port,base:`http://localhost:${port}`,close};
}
