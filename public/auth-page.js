const $=s=>document.querySelector(s);
const headings={
  login:['WELCOME BACK','Sign in to your workspace','Enter your operator account details to continue.'],
  register:['ONE-TIME SETUP','Create your workspace','First registration becomes the owner account.'],
  reset:['PASSWORD RECOVERY','Reset your password','Answer your security question, then choose a new password.'],
};
const submitLabels={login:'Sign in',register:'Create account & continue',reset:'Continue'};
let mode='login',busy=false,resetStep=1,questions=[];
const error=message=>{$('#auth-error').textContent=message||'';};
const note=message=>{$('#auth-note').textContent=message||'';};
const resetError=message=>{$('#reset-error').textContent=message||'';};

async function loadState(){
  try{
    const response=await fetch('/api/auth/state',{headers:{Accept:'application/json'}});if(!response.ok)throw new Error();
    const state=await response.json();
    questions=Array.isArray(state.securityQuestions)?state.securityQuestions:[];
    fillQuestions();
    setMode(state.registrationOpen?'register':'login');
  }catch{error('Could not check the workspace setup. Please refresh the page.');}
}
function fillQuestions(){
  const select=$('#security-question');
  if(select.options.length)return;
  for(const item of questions){
    const option=document.createElement('option');
    option.value=item.id;option.textContent=item.label;select.append(option);
  }
}
function setMode(next){
  mode=next;error('');resetError('');
  const [eyebrow,title,copy]=headings[next];
  $('#auth-heading').innerHTML=`<div class="eyebrow">${eyebrow}</div><h2>${title}</h2><p>${copy}</p>`;
  const resetting=next==='reset';
  $('#auth-form').hidden=resetting;
  $('#reset-form').hidden=!resetting;
  $('.auth-switch').hidden=resetting;
  $('#forgot-row').hidden=resetting||next!=='login';
  if(resetting){
    $('#reset-submit').textContent=resetStep===1?'Continue':'Reset password';
    return;
  }
  note('');
  const form=$('#auth-form');
  $('#auth-submit').textContent=submitLabels[next];
  form.elements.name.parentElement.hidden=next!=='register';
  form.elements.name.required=next==='register';
  form.elements.securityQuestion.parentElement.hidden=next!=='register';
  form.elements.securityAnswer.parentElement.hidden=next!=='register';
  form.elements.securityQuestion.required=next==='register';
  form.elements.securityAnswer.required=next==='register';
  form.elements.password.autocomplete=next==='register'?'new-password':'current-password';
  $('#remember-row').hidden=next!=='login';
  $('#setup-note').hidden=next!=='register';
  $('#login-tab').classList.toggle('active',next==='login');
  $('#register-tab').classList.toggle('active',next==='register');
}
function setResetStep(step){
  resetStep=step;
  const askingPassword=step===2;
  $('#reset-question-block').hidden=!askingPassword;
  $('#reset-password').required=askingPassword;
  $('#reset-confirm').required=askingPassword;
  $('#reset-submit').textContent=askingPassword?'Reset password':'Continue';
}
$('#login-tab').onclick=()=>setMode('login');
$('#register-tab').onclick=()=>setMode('register');
$('#forgot-password').onclick=()=>{
  $('#reset-form').reset();setResetStep(1);
  setMode('reset');$('#reset-email').focus();
};
$('#reset-back').onclick=()=>{$('#reset-form').reset();setResetStep(1);setMode('login');};
function toggleSecret(input,button){
  input.type=input.type==='password'?'text':'password';
  button.textContent=input.type==='password'?'Show':'Hide';
}
$('#toggle-password').onclick=()=>toggleSecret($('#auth-form').elements.password,$('#toggle-password'));
$('#toggle-reset-password').onclick=()=>toggleSecret($('#reset-password'),$('#toggle-reset-password'));

$('#auth-form').onsubmit=async e=>{
  e.preventDefault();if(busy)return;error('');note('');
  const button=$('#auth-submit');busy=true;button.disabled=true;button.textContent='Please wait…';
  try{
    const form=new FormData(e.currentTarget);
    const body=Object.fromEntries(form);body.remember=mode==='login'&&form.get('remember')==='on';
    if(mode==='register')delete body.remember;
    const response=await fetch(`/api/auth/${mode}`,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body)});
    const data=await response.json().catch(()=>({error:'Unexpected response.'}));
    if(!response.ok)throw new Error(data.error||'Could not complete the request.');
    window.location.assign('/');return;
  }catch(err){error(err.message);busy=false;button.disabled=false;button.textContent=submitLabels[mode];}
};

$('#reset-form').onsubmit=async e=>{
  e.preventDefault();if(busy)return;resetError('');
  const button=$('#reset-submit');busy=true;button.disabled=true;button.textContent='Please wait…';
  try{
    const body={email:$('#reset-email').value.trim()};
    if(resetStep===2){
      body.answer=$('#reset-answer').value.trim();
      body.password=$('#reset-password').value;
      if(!body.answer)throw new Error('Type your security answer.');
      if(body.password!==$('#reset-confirm').value)throw new Error('Both new passwords must match.');
      if(body.password.length<10)throw new Error('Use a password with 10–128 characters.');
    }
    const response=await fetch('/api/auth/reset',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body)});
    const data=await response.json().catch(()=>({error:'Unexpected response.'}));
    if(!response.ok)throw new Error(data.error||'Could not complete the request.');
    if(resetStep===1){
      $('#reset-question').textContent=data.question.label;
      setResetStep(2);
      button.disabled=false;
      $('#reset-answer').focus();
      return;
    }
    const email=$('#reset-email').value.trim();
    $('#reset-form').reset();setResetStep(1);
    button.disabled=false;
    setMode('login');
    $('#reset-email').value=email;
    note('Password updated. Sign in with your new password.');
  }catch(err){
    resetError(err.message);busy=false;button.disabled=false;
    button.textContent=resetStep===1?'Continue':'Reset password';
  }finally{busy=false;}
};

setMode('login');
loadState();
