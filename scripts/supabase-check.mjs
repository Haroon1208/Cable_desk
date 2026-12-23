import process from 'node:process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const base=fileURLToPath(new URL('./',import.meta.url));
try{process.loadEnvFile(path.resolve(base,'..','.env'));}catch{}
const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;

async function main(){
  if(!url||!key||key.includes('PASTE_'))throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
  const rest=url.replace(/\/+$/,'')+'/rest/v1';
  const headers={'apikey':key,'Authorization':`Bearer ${key}`,'Content-Type':'application/json'};
  const count=async(table,col)=>{
    const res=await fetch(`${rest}/${table}?select=${col}`,{method:'HEAD',headers:{...headers,'Prefer':'count=exact'}});
    if(!res.ok)throw new Error(`${table}: HTTP ${res.status} — ${(await res.text()).slice(0,160)}`);
    return Number(res.headers.get('content-range')?.split('/').pop()||0);
  };
  const customers=await count('customers','id');
  const meta=await count('meta','key');
  // Probe write access without leaving anything behind.
  const probe={id:'__cabledesk_probe__',sort_order:-1,data:{name:'probe'}};
  const insert=await fetch(rest+'/customers',{method:'POST',headers:{...headers,'Prefer':'resolution=merge-duplicates,return=minimal'},body:JSON.stringify([probe])});
  if(!insert.ok)throw new Error(`write probe: HTTP ${insert.status} — ${(await insert.text()).slice(0,160)}`);
  const del=await fetch(rest+'/customers?id=eq.__cabledesk_probe__',{method:'DELETE',headers:{...headers,'Prefer':'return=minimal'}});
  if(!del.ok)throw new Error(`delete probe: HTTP ${del.status} — ${(await del.text()).slice(0,160)}`);
  console.log(`Supabase OK: customers=${customers}, meta=${meta}, read/write/delete verified.`);
}

try{await main();}
catch(error){
  console.error('Supabase check FAILED:',error.message);
  if(/HTTP 404/.test(error.message))console.error('-> Run supabase/migrations/0001_init.sql in Supabase SQL Editor first.');
  process.exitCode=1;
}
