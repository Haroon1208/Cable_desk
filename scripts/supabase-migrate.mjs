import process from 'node:process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {createStore} from '../store.mjs';
import {createSupabaseStore} from '../supabase-store.mjs';

// One-time push of the current local SQLite customer data into Supabase.
// Safe: refuses to overwrite a non-empty Supabase table unless --force is passed.
const root=path.resolve(fileURLToPath(new URL('./',import.meta.url)),'..');
try{process.loadEnvFile(path.join(root,'.env'));}catch{}
const local=createStore(path.join(root,'private'));
const cloud=createSupabaseStore({url:process.env.SUPABASE_URL,key:process.env.SUPABASE_SERVICE_ROLE_KEY});

try{
  const from=local.load();
  const existing=(await cloud.load()).records;
  if(existing.length&&!process.argv.includes('--force')){
    console.log(`Supabase already has ${existing.length} records; nothing changed. Use --force to replace.`);
    process.exitCode=0;
  }else{
    await cloud.apply({added:from.records,sha256:from.sha256});
    const importMeta=local.getMeta('import');
    if(importMeta)await cloud.setMeta('import',importMeta);
    const to=await cloud.load();
    assert.equal(to.records.length,from.records.length,'record count matches');
    assert.deepEqual(to.records,from.records,'every record matches the local copy exactly');
    assert.equal(to.sha256,from.sha256,'source Excel hash matches');
    console.log(`Migrated ${to.records.length} records to Supabase; exact match verified (sha256=${to.sha256}).`);
  }
}finally{local.close();cloud.close();}
