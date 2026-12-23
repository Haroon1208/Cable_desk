import {StoreError} from './store.mjs';

// Supabase REST (PostgREST) driver for customer data.
// Same interface as createStore() in store.mjs, so server.mjs needs no data-model changes.
// Auth/login stays in local SQLite (private/auth.sqlite).

const MAX_ITEMS=50000;
const PAGE=1000;
const CHUNK=150;
const TIMEOUT_MS=15000;

const isText=v=>typeof v==='string';

function validateBatch(list,label){
  if(!Array.isArray(list))throw new StoreError(400,`${label} must be a list.`);
  if(list.length>MAX_ITEMS)throw new StoreError(413,`Too many records in ${label.toLowerCase()}.`);
  for(const [index,record] of list.entries()){
    if(!record||typeof record!=='object'||Array.isArray(record))throw new StoreError(400,`Record ${index+1} is not a valid customer.`);
    if(!isText(record.id)||!record.id.trim())throw new StoreError(400,`Record ${index+1} is missing an id.`);
    if(!isText(record.name))throw new StoreError(400,`Record ${index+1} is missing a name.`);
    if(record.history!==undefined&&!Array.isArray(record.history))throw new StoreError(400,`Record ${index+1} has an invalid history.`);
  }
}

function inList(ids){
  return ids.map(id=>'"'+String(id).replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"').join(',');
}

function* chunks(list,size){
  for(let i=0;i<list.length;i+=size)yield list.slice(i,i+size);
}

export function createSupabaseStore({url,key}){
  if(!url||!key)throw new Error('Supabase URL and service role key are required.');
  const base=url.replace(/\/+$/,'')+'/rest/v1';
  const headers={'apikey':key,'Authorization':`Bearer ${key}`,'Content-Type':'application/json'};

  async function call(target,{method='GET',body,prefer}={}){
    let res;
    try{
      res=await fetch(base+target,{
        method,
        headers:{...headers,...(prefer?{'Prefer':prefer}:{})},
        body:body===undefined?undefined:JSON.stringify(body),
        signal:AbortSignal.timeout(TIMEOUT_MS)
      });
    }catch(error){
      throw new StoreError(503,'Cloud database is unreachable. Changes are saved on this computer until it reconnects.');
    }
    if(!res.ok){
      const detail=(await res.text().catch(()=>'')).slice(0,180);
      if(res.status===401||res.status===403)throw new StoreError(503,'Supabase rejected the service role key. Check .env and RLS policies.');
      if(res.status===404)throw new StoreError(503,'Supabase tables are missing. Run supabase/migrations/0001_init.sql in the SQL Editor.');
      throw new StoreError(503,`Supabase request failed (${res.status}). ${detail}`);
    }
    if(res.status===204||prefer?.includes('return=minimal'))return null;
    const text=await res.text();
    if(!text)return null;
    try{return JSON.parse(text);}
    catch{throw new StoreError(503,'Supabase returned an unreadable response.');}
  }

  async function load(){
    const records=[];
    for(let offset=0;;offset+=PAGE){
      const rows=await call(`/customers?select=sort_order,data&order=sort_order.asc,id.asc&limit=${PAGE}&offset=${offset}`);
      for(const row of rows||[]){
        const doc=typeof row.data==='string'?JSON.parse(row.data):row.data;
        if(!doc||typeof doc!=='object'||Array.isArray(doc))throw new StoreError(500,'Stored customer data is damaged. Restore an Export backup.');
        records.push(doc);
      }
      if(!rows||rows.length<PAGE)break;
    }
    const rows=await call('/meta?select=key,value');
    const meta=new Map((rows||[]).map(r=>[r.key,r.value]));
    return {records,sha256:meta.get('sha256')??null,updatedAt:Number(meta.get('updatedAt')||0)};
  }

  async function writeMeta(key,value){
    await call('/meta',{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:[{key:String(key),value:String(value)}]});
  }

  async function getMeta(key){
    const rows=await call(`/meta?select=value&key=eq.${encodeURIComponent(String(key))}&limit=1`);
    return rows?.[0]?.value??null;
  }

  async function setMeta(key,value){await writeMeta(key,value);}

  async function apply({added=[],updated=[],deleted=[],sha256}={}){
    validateBatch(added,'Added records');
    validateBatch(updated,'Updated records');
    if(!Array.isArray(deleted))throw new StoreError(400,'Deleted records must be a list.');
    if(deleted.length>MAX_ITEMS)throw new StoreError(413,'Too many deletions in one request.');
    if(deleted.some(id=>!isText(id)||!id.trim()))throw new StoreError(400,'Every deleted record needs an id.');
    if(sha256!==undefined&&sha256!==null&&!isText(sha256))throw new StoreError(400,'Invalid source hash.');

    const upserts=[...updated,...added];
    if(upserts.length){
      // Preserve existing sort_order for records already in the cloud, and append
      // new ones after the highest current order — same semantics as store.mjs.
      const held=new Map();
      for(const group of chunks([...new Set(upserts.map(r=>r.id))],CHUNK)){
        const rows=await call(`/customers?select=id,sort_order&id=in.(${inList(group)})`);
        for(const row of rows||[])held.set(row.id,row.sort_order);
      }
      const highest=await call('/customers?select=sort_order&order=sort_order.desc&limit=1');
      let nextOrder=Number(highest?.[0]?.sort_order||0);
      const body=upserts.map(record=>{
        let order=held.get(record.id);
        if(order===undefined){order=++nextOrder;held.set(record.id,order);}
        return {id:record.id,sort_order:order,data:record};
      });
      for(const group of chunks(body,CHUNK)){
        await call('/customers',{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:group});
      }
    }
    if(deleted.length){
      for(const group of chunks(deleted,CHUNK)){
        await call(`/customers?id=in.(${inList(group)})`,{method:'DELETE',prefer:'return=minimal'});
      }
    }
    await writeMeta('updatedAt',Date.now());
    if(sha256!==undefined&&sha256!==null)await writeMeta('sha256',sha256);
    return {updatedAt:Date.now(),count:await countRows()};
  }

  async function countRows(){
    // Exact count for the apply() response; a cheap HEAD gives it.
    const res=await fetch(base+'/customers?select=id',{
      method:'HEAD',headers:{...headers,'Prefer':'count=exact'},signal:AbortSignal.timeout(TIMEOUT_MS)
    });
    if(!res.ok)return 0;
    return Number(res.headers.get('content-range')?.split('/').pop()||0);
  }

  async function reset(){
    await call('/customers?id=not.is.null',{method:'DELETE',prefer:'return=minimal'});
  }

  return {load,apply,reset,setMeta,getMeta,close:()=>{}};
}
