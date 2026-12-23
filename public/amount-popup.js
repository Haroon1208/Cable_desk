import {parseUnpaidAmount} from './money.js';

export function createAmountPrompt(){
  const dialog=document.createElement('dialog');dialog.id='amount-dialog';
  dialog.innerHTML=`<form id="amount-form"><div class="modal-header"><div><div class="eyebrow">PAYMENT DETAILS</div><h2>Unpaid amount</h2></div><button type="button" class="icon-button" data-amount-cancel aria-label="Close">✕</button></div><div class="transfer-body"><p class="transfer-intro" id="amount-customer"></p><label class="field">Kitni amount unpaid hai? (₹)<input id="unpaid-input" type="text" inputmode="decimal" autocomplete="off" maxlength="11" placeholder="e.g. 350 or 350.50" required></label><p class="form-hint">Enter the total outstanding amount, not an additional charge. Cancel karne par koi change save nahi hoga.</p><p id="amount-error" class="transfer-error" role="alert"></p></div><div class="modal-footer"><button type="button" class="button secondary" data-amount-cancel>Cancel</button><button class="button primary" type="submit">Save amount</button></div></form>`;
  document.body.append(dialog);
  let resolve=null;
  function finish(value){
    const callback=resolve;resolve=null;
    dialog.close();callback?.(value);
  }
  const input=dialog.querySelector('#unpaid-input');
  dialog.querySelectorAll('[data-amount-cancel]').forEach(b=>b.onclick=()=>finish(null));
  dialog.addEventListener('cancel',e=>{e.preventDefault();finish(null);});
  dialog.querySelector('form').onsubmit=e=>{
    e.preventDefault();
    try{finish(parseUnpaidAmount(input.value));}
    catch(error){dialog.querySelector('#amount-error').textContent=error.message;input.focus();}
  };
  return ({name='',amount=null}={})=>new Promise(callback=>{
    if(resolve){callback(null);return;}
    resolve=callback;
    dialog.querySelector('#amount-customer').textContent=name;
    dialog.querySelector('#amount-error').textContent='';
    input.value=Number(amount)>0?String(amount):'';
    dialog.showModal();input.focus();input.select();
  });
}
