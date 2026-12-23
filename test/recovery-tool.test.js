import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createAuth} from '../auth.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const oldPassword='original long password';
const newPassword='a fresh new password';

async function makeOwner(){
  const dir=await mkdtemp(path.join(tmpdir(),'cabledesk-recovery-'));
  const auth=createAuth(dir);
  await auth.register({name:'Owner',email:'owner@example.com',password:oldPassword,securityQuestion:'q1',securityAnswer:'Asha'});
  auth.close();
  return dir;
}
function runTool(dir,answers){
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[path.join(root,'scripts','reset-password.mjs')],{
      cwd:root,env:{...process.env,CABLEDESK_PRIVATE_DIR:dir},stdio:['pipe','pipe','pipe'],
    });
    let stdout='',stderr='';
    child.stdout.on('data',chunk=>{stdout+=chunk;});
    child.stderr.on('data',chunk=>{stderr+=chunk;});
    child.on('error',reject);
    child.on('close',code=>resolve({code,stdout,stderr}));
    child.stdin.end(`${answers.join('\n')}\n`);
  });
}
async function checkLogin(dir,email,password,shouldWork){
  const auth=createAuth(dir);
  try{
    if(shouldWork){
      const login=await auth.login({email,password},'127.0.0.1');
      assert.deepEqual(login.user,{id:1,name:'Owner',email});
    }else{
      await assert.rejects(()=>auth.login({email,password},'127.0.0.1'),/incorrect/);
    }
  }finally{auth.close();}
}

test('the recovery tool changes the email, password and security question',async()=>{
  const dir=await makeOwner();
  try{
    const result=await runTool(dir,['new-owner@example.com',newPassword,newPassword,'3','Sultanpur']);
    assert.equal(result.code,0,result.stdout+result.stderr);
    assert.match(result.stdout,/Done\. All signed-in sessions were closed\./);
    await checkLogin(dir,'new-owner@example.com',oldPassword,false);
    await checkLogin(dir,'new-owner@example.com',newPassword,true);
    await checkLogin(dir,'owner@example.com',newPassword,false);
    const auth=createAuth(dir);
    try{
      const profile=auth.ownerProfile();
      assert.equal(profile.email,'new-owner@example.com');
      assert.equal(profile.securityQuestion,'q3');
      const challenge=await auth.resetPassword({email:'new-owner@example.com'},'127.0.0.1');
      assert.equal(challenge.question.label,'What is your home village or area?');
    }finally{auth.close();}
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('the recovery tool aborts without changing anything when the input is wrong',async()=>{
  const dir=await makeOwner();
  try{
    const mismatched=await runTool(dir,['',newPassword,'different password','1','Asha']);
    assert.equal(mismatched.code,1);
    assert.match(mismatched.stdout,/Passwords do not match/);
    const shortPassword=await runTool(dir,['','short','short','1','Asha']);
    assert.equal(shortPassword.code,1);
    assert.match(shortPassword.stdout,/10-128 characters/);
    const badQuestion=await runTool(dir,['',newPassword,newPassword,'99','Asha']);
    assert.equal(badQuestion.code,1);
    assert.match(badQuestion.stdout,/Invalid question number/);
    const shortAnswer=await runTool(dir,['',newPassword,newPassword,'1','a']);
    assert.equal(shortAnswer.code,1);
    assert.match(shortAnswer.stdout,/at least 2 characters/);
    const truncated=await runTool(dir,['']);
    assert.equal(truncated.code,1);
    assert.match(truncated.stdout,/Input ended/);
    await checkLogin(dir,'owner@example.com',oldPassword,true);
    const auth=createAuth(dir);
    try{
      assert.equal(auth.ownerProfile().email,'owner@example.com');
      assert.equal(auth.ownerProfile().securityQuestion,'q1');
    }finally{auth.close();}
  }finally{await rm(dir,{recursive:true,force:true});}
});
