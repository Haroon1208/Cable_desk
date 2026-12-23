const response=await fetch('/api/auth/me',{headers:{Accept:'application/json'},credentials:'same-origin'});
const profile=document.querySelector('.profile');
const profileName=document.querySelector('.profile strong');
const profileAvatar=document.querySelector('.profile .avatar');
// Auth is OFF for now: /api/auth/me returns 404, so open the workspace directly
// without a sign-out button. CABLEDESK_AUTH=on restores the full owner session.
if(response.status===404){
  if(profileName)profileName.textContent='Cable operator';
  if(profileAvatar)profileAvatar.textContent='OP';
}else{
  if(response.status!==200){window.location.replace('/login');throw new Error('Session required.');}
  const data=await response.json();
  const name=data.user?.name||'Operator';
  if(profileName)profileName.textContent=name;
  if(profileAvatar)profileAvatar.textContent=name.split(/\s+/).slice(0,2).map(part=>part[0]||'').join('').toUpperCase();
  const small=profile?.querySelector('small');
  if(small)small.textContent='Owner profile';
  if(profile&&!profile.querySelector('#logout')){
    const button=document.createElement('button');
    button.id='logout';button.className='logout-button';
    button.setAttribute('aria-label','Sign out of CableDesk');button.textContent='Sign out';
    profile.appendChild(button);
    button.addEventListener('click',async()=>{
      button.disabled=true;
      try{await fetch('/api/auth/logout',{method:'POST',headers:{Accept:'application/json'}});}finally{window.location.replace('/login');}
    });
  }
}
