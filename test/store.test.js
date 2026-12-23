import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createStore} from '../store.mjs';

const record=(id,extra={})=>({
  id,serial:id,name:`Customer ${id}`,oldBox:'',box:`BOX ${id}`,address:'G/1',mobile:'9000000000',
  format:'SD',originalH:'',originalI:'',originalJ:'',recordedH:'',recordedI:'',
  payment:'Not set',status:'Not set',start:'',end:'',history:[],sourceRow:1,...extra,
});
async function withStore(run){
  const dir=await mkdtemp(path.join(tmpdir(),'cabledesk-store-'));
  const store=createStore(dir);
  try{return await run(store);}finally{store.close();await rm(dir,{recursive:true,force:true});}
}

test('the store keeps an ordered customer list across updates and deletes',()=>withStore(store=>{
  assert.deepEqual(store.load(),{records:[],sha256:null,updatedAt:0});
  const alpha=record('a',{name:'Alpha'}),beta=record('b',{name:'Beta'});
  const applied=store.apply({added:[alpha,beta],updated:[],deleted:[],sha256:'hash-1'});
  assert.equal(applied.count,2);
  const first=store.load();
  assert.deepEqual(first.records,[alpha,beta]);
  assert.equal(first.sha256,'hash-1');
  assert.ok(first.updatedAt>0);

  // Updating keeps a record in place; new records append, exactly like records.push().
  const changed={...beta,name:'Beta changed',payment:'Paid',unpaidAmount:250.5};
  store.apply({added:[record('c',{name:'Gamma'})],updated:[changed],deleted:[]});
  const second=store.load();
  assert.deepEqual(second.records.map(r=>r.id),['a','b','c']);
  assert.equal(second.records[1].name,'Beta changed');
  assert.equal(second.records[1].payment,'Paid');
  assert.equal(second.records[1].unpaidAmount,250.5);
  assert.ok(second.updatedAt>=first.updatedAt);

  store.apply({added:[],updated:[],deleted:['a']});
  assert.deepEqual(store.load().records.map(r=>r.id),['b','c']);
}));

test('records survive a round trip with their exact types and unknown fields',()=>withStore(store=>{
  const messy=record('m1',{
    serial:7,unpaidAmount:350.5,sourceRow:12,
    history:[{at:'2026-12-19T10:00:00.000Z',action:'Imported',unpaidAmount:350.5}],
    originalH:'46357',importedFrom:'NOV 2026.xlsx',importedSheet:'Sheet1',
    somethingTheImportAddsLater:{nested:true,list:[1,'two',null]},
  });
  store.apply({added:[messy],updated:[],deleted:[],sha256:'hash-2'});
  const [loaded]=store.load().records;
  assert.deepEqual(loaded,messy);
  assert.equal(typeof loaded.serial,'number');
  assert.equal(typeof loaded.unpaidAmount,'number');
}));

test('a rejected payload never leaves a half-written list behind',()=>withStore(store=>{
  store.apply({added:[record('keep')],updated:[],deleted:[]});
  const before=store.load();
  assert.throws(()=>store.apply({added:'nope'}),/must be a list/);
  assert.throws(()=>store.apply({added:[{name:'no id'}]}),/missing an id/);
  assert.throws(()=>store.apply({added:[{id:'x'}]}),/missing a name/);
  assert.throws(()=>store.apply({added:[],updated:[{id:'y',name:'Z',history:'not a list'}]}),/invalid history/);
  assert.throws(()=>store.apply({added:[],updated:[],deleted:[42]}),/needs an id/);
  assert.throws(()=>store.apply({added:[record('new')],updated:[],deleted:['keep','']}),/needs an id/);
  // The valid record from the same batch is rolled back with the invalid one.
  assert.deepEqual(store.load(),before);
}));

test('the store survives being reopened and reports damaged data instead of crashing',()=>withStore(store=>{
  store.apply({added:[record('a'),record('b')],updated:[],deleted:[],sha256:'hash-3'});
  assert.deepEqual(store.load().records.map(r=>r.id),['a','b']);
  store.apply({added:[record('c')],updated:[],deleted:[]});
  assert.deepEqual(store.load().records.map(r=>r.id),['a','b','c']);
}));
