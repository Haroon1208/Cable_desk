import path from 'node:path';
import readline from 'node:readline/promises';
import {fileURLToPath} from 'node:url';
import {stdin as input,stdout as output} from 'node:process';
import {createAuth,AuthError,SECURITY_QUESTIONS} from '../auth.mjs';

// Local recovery tool: changes the owner email, password and security question
// directly in the private database, without needing the current password.
// It reads from the console when double-clicked, and from piped input otherwise.
const base=fileURLToPath(new URL('../',import.meta.url));
const directory=process.env.CABLEDESK_PRIVATE_DIR||path.join(base,'private');

function createConsoleAsk(){
  return function ask(prompt,{hidden=false,defaultValue=''}={}){
    const suffix=defaultValue?` [${defaultValue}]`:'';
    output.write(`${prompt}${suffix}: `);
    input.setRawMode(true);
    input.resume();
    input.setEncoding('utf8');
    let value='';
    return new Promise(resolve=>{
      const cleanup=()=>{input.setRawMode(false);input.pause();input.removeListener('data',onData);};
      const onData=chunk=>{
        for(const character of String(chunk)){
          if(character==='\r'||character==='\n'){cleanup();output.write('\n');resolve(value||defaultValue);return;}
          if(character==='\u0003'){cleanup();output.write('\n');process.exit(130);}
          if(character==='\u007f'||character==='\b'){if(value){value=value.slice(1);output.write('\b \b');}continue;}
          if(character<' '&&character!=='\t')continue;
          value+=character;output.write(hidden?'*':character);
        }
      };
      input.on('data',onData);
    });
  };
}
// Lines are captured as soon as they arrive so piped answers are never dropped,
// and waiting only starts once a question is actually asked.
function createPipedAsk(){
  const buffered=[],waiters=[];
  let ended=false;
  const reader=readline.createInterface({input});
  reader.on('line',line=>{const waiter=waiters.shift();if(waiter)waiter(line);else buffered.push(line);});
  reader.on('close',()=>{ended=true;while(waiters.length)waiters.shift()(null);});
  return async function ask(prompt,{defaultValue=''}={}){
    const suffix=defaultValue?` [${defaultValue}]`:'';
    output.write(`${prompt}${suffix}: `);
    const line=buffered.length?buffered.shift():ended?null:await new Promise(resolve=>waiters.push(resolve));
    if(line===null)throw new Error('Input ended before the recovery finished. Nothing was changed.');
    return line.trim()||defaultValue;
  };
}
const ask=input.isTTY?createConsoleAsk():createPipedAsk();

async function runRecovery(){
  const auth=createAuth(directory);
  try{
    const profile=auth.ownerProfile();
    console.log('');
    console.log('Iqbal Cable Network - account recovery');
    console.log('======================================');
    if(!profile){
      console.log('No owner account exists yet. Open the app and register first.');
      return;
    }
    console.log(`Current account : ${profile.name} <${profile.email}>`);
    const currentQuestion=SECURITY_QUESTIONS.find(item=>item.id===profile.securityQuestion);
    console.log(`Security question: ${currentQuestion?currentQuestion.label:'not set'}`);
    console.log('');
    console.log('Press Enter to keep the value shown in [brackets].');
    const email=await ask('New email address',{defaultValue:profile.email});
    const password=await ask('New password (10-128 characters)',{hidden:true});
    const confirmation=await ask('Repeat the new password',{hidden:true});
    if(password!==confirmation){console.log('\nPasswords do not match. Nothing was changed.');process.exitCode=1;return;}
    if(password.length<10||password.length>128){console.log('\nPassword must be 10-128 characters. Nothing was changed.');process.exitCode=1;return;}
    console.log('\nSecurity questions:');
    SECURITY_QUESTIONS.forEach((item,index)=>console.log(`  ${index+1}. ${item.label}`));
    const currentIndex=SECURITY_QUESTIONS.findIndex(item=>item.id===profile.securityQuestion);
    const choice=await ask('Choose a question number',{defaultValue:String(currentIndex>=0?currentIndex+1:1)});
    const question=SECURITY_QUESTIONS[Number(choice)-1];
    if(!question){console.log('\nInvalid question number. Nothing was changed.');process.exitCode=1;return;}
    const answer=await ask(`Your answer for "${question.label}"`);
    if(answer.trim().length<2){console.log('\nAnswer must be at least 2 characters. Nothing was changed.');process.exitCode=1;return;}
    await auth.recover({email,password,securityQuestion:question.id,securityAnswer:answer});
    console.log('\nDone. All signed-in sessions were closed.');
    console.log(`Email    : ${email}`);
    console.log('Password : updated');
    console.log('Use these details on the sign-in page.');
  }catch(error){
    if(error instanceof AuthError)console.log(`\n${error.message}`);
    else console.log(`\nCould not update the account: ${error.message}`);
    process.exitCode=1;
  }finally{
    auth.close();
  }
}
await runRecovery();
