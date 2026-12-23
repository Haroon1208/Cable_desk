document.querySelector('#logout')?.addEventListener('click',async()=>{
  const button=document.querySelector('#logout');button.disabled=true;
  try{await fetch('/api/auth/logout',{method:'POST',headers:{Accept:'application/json'}});}finally{window.location.replace('/login');}
});
