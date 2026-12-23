import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import path from 'node:path';

export class StoreError extends Error {
  constructor(status,message){super(message);this.status=status;}
}

const MAX_ITEMS=50000;
const isText=value=>typeof value==='string';

// Every record travels as its exact JSON document, so no field is ever dropped
// or silently retyped when the Excel import grows new columns.
function validateBatch(list,label){
  if(!Array.isArray(list))throw new StoreError(400,`${label} must be a list.`);
  if(list.length>MAX_ITEMS)throw new StoreError(413,'Too many records in one request.');
  for(const [index,record] of list.entries()){
    if(!record||typeof record!=='object'||Array.isArray(record))throw new StoreError(400,`Record ${index+1} is not a valid customer.`);
    if(!isText(record.id)||!record.id.trim())throw new StoreError(400,`Record ${index+1} is missing an id.`);
    if(!isText(record.name))throw new StoreError(400,`Record ${index+1} is missing a name.`);
    if(record.history!==undefined&&!Array.isArray(record.history))throw new StoreError(400,`Record ${index+1} has an invalid history.`);
  }
}

export function createStore(directory){
  mkdirSync(directory,{recursive:true});
  const db=new DatabaseSync(path.join(directory,'store.sqlite'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY, sort_order INTEGER NOT NULL, data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS customers_order ON customers(sort_order);
  `);
  db.exec('PRAGMA busy_timeout = 3000');

  const readMeta=key=>db.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value??null;
  const writeMeta=db.prepare('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');

  function load(){
    const records=[];
    for(const row of db.prepare('SELECT data FROM customers ORDER BY sort_order, rowid').all()){
      try{records.push(JSON.parse(row.data));}
      catch{throw new StoreError(500,'Stored customer data is damaged. Restore an Export backup.');}
    }
    return {records,sha256:readMeta('sha256'),updatedAt:Number(readMeta('updatedAt')||0)};
  }

  function apply({added=[],updated=[],deleted=[],sha256}={}){
    validateBatch(added,'Added records');
    validateBatch(updated,'Updated records');
    if(!Array.isArray(deleted))throw new StoreError(400,'Deleted records must be a list.');
    if(deleted.length>MAX_ITEMS)throw new StoreError(413,'Too many deletions in one request.');
    if(deleted.some(id=>!isText(id)||!id.trim()))throw new StoreError(400,'Every deleted record needs an id.');
    if(sha256!==undefined&&sha256!==null&&!isText(sha256))throw new StoreError(400,'Invalid source hash.');

    const upserts=[...updated,...added];
    const existing=db.prepare('SELECT sort_order FROM customers WHERE id = ?');
    const write=db.prepare('INSERT INTO customers(id,sort_order,data) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data = excluded.data');
    const remove=db.prepare('DELETE FROM customers WHERE id = ?');
    const highest=db.prepare('SELECT COALESCE(MAX(sort_order),0) AS value FROM customers');

    const run=()=>{
      // New records append after everything already stored, matching records.push().
      let nextOrder=highest.get().value;
      for(const record of upserts){
        const held=existing.get(record.id);
        if(!held)nextOrder+=1;
        write.run(record.id,held?held.sort_order:nextOrder,JSON.stringify(record));
      }
      for(const id of deleted)remove.run(id);
      writeMeta.run('updatedAt',String(Date.now()));
      if(sha256!==undefined&&sha256!==null)writeMeta.run('sha256',sha256);
    };
    // A single transaction keeps a half-written customer list impossible.
    db.exec('BEGIN');
    try{run();db.exec('COMMIT');}
    catch(error){db.exec('ROLLBACK');throw error;}
    const count=db.prepare('SELECT COUNT(*) AS value FROM customers').get().value;
    return {updatedAt:Number(readMeta('updatedAt')||0),count};
  }

  function reset(){db.exec('DELETE FROM customers;');}

  // Small key/value notes about the list, e.g. which Excel file it came from.
  function setMeta(key,value){writeMeta.run(key,String(value));}
  function getMeta(key){return readMeta(key);}

  return {load,apply,reset,setMeta,getMeta,close:()=>db.close()};
}
