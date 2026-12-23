import test from 'node:test';
import assert from 'node:assert/strict';
import {startTestServer} from '../scripts/auth-server-test-support.mjs';

const record=(id,extra={})=>({
  id,serial:id,name:`Customer ${id}`,oldBox:'',box:`BOX ${id}`,address:'G/1',mobile:'9000000000',
  format:'SD',originalH:'',originalI:'',originalJ:'',recordedH:'',recordedI:'',
  payment:'Not set',status:'Not set',start:'',end:'',history:[],sourceRow:1,...extra,
});

async function withServer(run){
  const {base,close}=await startTestServer();
  const jar=new Map();
  const call=async(method,path,body)=>{
    const headers={Accept:'application/json'};
    if(body!==undefined)headers['Content-Type']='application/json';
    if(jar.size)headers.Cookie=[...jar].map(([k,v])=>`${k}=${v}`).join('; ');
    const response=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    for(const cookie of response.headers.getSetCookie?.()||[]){
      const pair=cookie.split(';')[0],index=pair.indexOf('=');
      const name=pair.slice(0,index).trim();
      if(/Expires=Thu, 01 Jan 1970/.test(cookie))jar.delete(name);
      else jar.set(name,pair.slice(index+1).trim());
    }
    let data=null;
    try{data=await response.json();}catch{}
    return {status:response.status,data};
  };
  // A fresh owner, exactly like the app's first registration.
  const registered=await call('POST','/api/auth/register',{name:'API Tester',email:`api-${Date.now()}@example.com`,password:'strong-api-password',securityQuestion:'q3',securityAnswer:'Sultanpur'});
  assert.equal(registered.status,200);
  try{return await run(call,base);}finally{await close();}
}

test('customers require a session and round-trip through the API',()=>withServer(async call=>{
  // The server seeds itself from the read-only Excel import on first run.
  const seeded=await call('GET','/api/customers');
  assert.equal(seeded.status,200);
  assert.ok(seeded.data.records.length>0,'the Excel import is seeded into the store');
  assert.equal(typeof seeded.data.source?.source,'string','the source file name travels with the list');
  const seedCount=seeded.data.records.length;

  const put=await call('PUT','/api/customers',{added:[record('a',{name:'Alpha'}),record('b',{name:'Beta'})],updated:[],deleted:[],sha256:'hash-1'});
  assert.equal(put.status,200);
  assert.equal(put.data.ok,true);
  assert.equal(put.data.count,seedCount+2);

  const read=await call('GET','/api/customers');
  assert.equal(read.status,200);
  assert.deepEqual(read.data.records.slice(-2).map(r=>r.id),['a','b']);
  assert.equal(read.data.sha256,'hash-1');
  assert.ok(read.data.updatedAt>0);

  // Update in place, append, delete — the order must match the app's list.
  const beta=read.data.records.at(-1);
  const changed={...beta,name:'Beta changed',payment:'Paid'};
  const second=await call('PUT','/api/customers',{added:[record('c',{name:'Gamma'})],updated:[changed],deleted:['a'],sha256:'hash-1'});
  assert.equal(second.status,200);
  const after=await call('GET','/api/customers');
  assert.equal(after.data.records.length,seedCount+2);
  assert.deepEqual(after.data.records.slice(-2).map(r=>r.id),['b','c']);
  assert.equal(after.data.records.at(-2).name,'Beta changed');
  assert.ok(!after.data.records.some(r=>r.id==='a'));
  assert.ok(after.data.updatedAt>=read.data.updatedAt);
}));

test('the customers API rejects bad payloads and signed-out callers',()=>withServer(async call=>{
  assert.equal((await call('PUT','/api/customers',{added:'nope'})).status,400);
  assert.equal((await call('PUT','/api/customers',{added:[{name:'no id'}]})).status,400);
  assert.equal((await call('PUT','/api/customers',{added:[{id:'x'}]})).status,400);
  assert.equal((await call('PUT','/api/customers',{added:[],updated:[],deleted:[42]})).status,400);
  const logout=await call('POST','/api/auth/logout',{});
  assert.equal(logout.status,200);
  // Once the session cookie is gone the customer list is refused.
  const blocked=await call('GET','/api/customers');
  assert.equal(blocked.status,401);
  const blockedWrite=await call('PUT','/api/customers',{added:[]});
  assert.equal(blockedWrite.status,401);
}));
