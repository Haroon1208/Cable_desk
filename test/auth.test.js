import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createAuth} from '../auth.mjs';
const token=cookie=>cookie.split(';')[0];

test('owner registration, login, session validation, logout, and duplicate owner rejection', async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'cabledesk-auth-'));
  const auth=createAuth(dir);
  try{
    assert.equal(auth.registrationOpen(),true);
    const registration=await auth.register({name:'Owner',email:'Owner@Example.COM',password:'correct horse battery',securityQuestion:'q3',securityAnswer:'Sultanpur'});
    assert.equal(registration.user.email,'owner@example.com');
    assert.match(registration.cookie,/^cabledesk_session=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Strict/);
    const session=token(registration.cookie);
    assert.deepEqual(auth.user({headers:{cookie:session}}),{id:1,name:'Owner',email:'owner@example.com'});
    assert.equal(auth.registrationOpen(),false);
    await assert.rejects(()=>auth.register({name:'Second',email:'second@example.com',password:'another long password'}),/already exists/);
    const login=await auth.login({email:'Owner@Example.COM',password:'correct horse battery'},'127.0.0.1');
    assert.deepEqual(login.user,{id:1,name:'Owner',email:'owner@example.com'});
    assert.ok(token(login.cookie)!==session);
    await assert.rejects(()=>auth.login({email:'owner@example.com',password:'incorrect password'},'127.0.0.1'),/incorrect/);
    auth.logout({headers:{cookie:session}});
    assert.equal(auth.user({headers:{cookie:session}}),null);
    const relogin=await auth.login({email:'Owner@Example.COM',password:'correct horse battery'},'127.0.0.1');
    assert.deepEqual(relogin.user,{id:1,name:'Owner',email:'owner@example.com'});
  }finally{auth.close();await rm(dir,{recursive:true,force:true});}
});
test('invalid registration values do not create an account', async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'cabledesk-auth-'));
  const auth=createAuth(dir);
  try{
    await assert.rejects(()=>auth.register({name:'O',email:'owner@example.com',password:'correct horse battery'}));
    assert.equal(auth.registrationOpen(),true);
    await assert.rejects(()=>auth.register({name:'Owner',email:'invalid',password:'correct horse battery'}));
    assert.equal(auth.registrationOpen(),true);
    await assert.rejects(()=>auth.register({name:'Owner',email:'owner@example.com',password:'short'}));
    assert.equal(auth.registrationOpen(),true);
    assert.equal(auth.user({headers:{cookie:'abcdef'}}),null);
  }finally{auth.close();await rm(dir,{recursive:true,force:true});}
});
test('password recovery verifies the security question and replaces the password',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'cabledesk-auth-'));
  const auth=createAuth(dir);
  try{
    const registration=await auth.register({name:'Owner',email:'owner@example.com',password:'original long password',securityQuestion:'q3',securityAnswer:'  Sultanpur  '});
    const session=token(registration.cookie);
    const challenge=await auth.resetPassword({email:'Owner@Example.COM'},'127.0.0.1');
    assert.deepEqual(challenge,{question:{id:'q3',label:'What is your home village or area?'}});
    await assert.rejects(()=>auth.resetPassword({email:'nobody@example.com'},'127.0.0.1'),/does not match/);
    await assert.rejects(()=>auth.resetPassword({email:'owner@example.com',answer:'wrong village',password:'a brand new password'},'127.0.0.1'),/incorrect/);
    const reset=await auth.resetPassword({email:'owner@example.com',answer:' SULTANPUR ',password:'a brand new password'},'127.0.0.1');
    assert.deepEqual(reset,{ok:true});
    assert.equal(auth.user({headers:{cookie:session}}),null);
    await assert.rejects(()=>auth.login({email:'owner@example.com',password:'original long password'},'127.0.0.1'),/incorrect/);
    const login=await auth.login({email:'owner@example.com',password:'a brand new password'},'127.0.0.1');
    assert.deepEqual(login.user,{id:1,name:'Owner',email:'owner@example.com'});
  }finally{auth.close();await rm(dir,{recursive:true,force:true});}
});
test('registration without a security question is rejected',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'cabledesk-auth-'));
  const auth=createAuth(dir);
  try{
    await assert.rejects(()=>auth.register({name:'Owner',email:'owner@example.com',password:'correct horse battery'}),/security question/i);
    assert.equal(auth.registrationOpen(),true);
    await assert.rejects(()=>auth.register({name:'Owner',email:'owner@example.com',password:'correct horse battery',securityQuestion:'q9',securityAnswer:'answer'}),/security question/i);
    assert.equal(auth.registrationOpen(),true);
    await assert.rejects(()=>auth.register({name:'Owner',email:'owner@example.com',password:'correct horse battery',securityQuestion:'q1',securityAnswer:'a'}),/security question/i);
    assert.equal(auth.registrationOpen(),true);
  }finally{auth.close();await rm(dir,{recursive:true,force:true});}
});
test('existing databases gain recovery columns and the local recovery tool repairs them',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'cabledesk-auth-'));
  const {DatabaseSync}=await import('node:sqlite');
  const legacy=new DatabaseSync(path.join(dir,'auth.sqlite'));
  legacy.exec(`CREATE TABLE owner (id INTEGER PRIMARY KEY CHECK(id = 1), name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, expires_at INTEGER NOT NULL);`);
  legacy.prepare('INSERT INTO owner(id,name,email,salt,password_hash) VALUES(1,?,?,?,?)').run('Legacy','legacy@example.com','salt0','hash0');
  legacy.close();
  const auth=createAuth(dir);
  try{
    assert.equal(auth.registrationOpen(),false);
    assert.deepEqual(auth.ownerProfile(),{name:'Legacy',email:'legacy@example.com',securityQuestion:null});
    await assert.rejects(()=>auth.resetPassword({email:'legacy@example.com'},'127.0.0.1'),/Reset Password\.cmd/);
    await auth.recover({password:'a fresh long password',securityQuestion:'q1',securityAnswer:'Asha'});
    assert.equal(auth.ownerProfile().securityQuestion,'q1');
    assert.equal(auth.ownerProfile().email,'legacy@example.com');
    const login=await auth.login({email:'legacy@example.com',password:'a fresh long password'},'127.0.0.1');
    assert.deepEqual(login.user,{id:1,name:'Legacy',email:'legacy@example.com'});
    const challenge=await auth.resetPassword({email:'legacy@example.com'},'127.0.0.1');
    assert.equal(challenge.question.id,'q1');
  }finally{auth.close();await rm(dir,{recursive:true,force:true});}
});
