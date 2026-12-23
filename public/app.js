import {todayISO, addDays, daysLeft, laneLabel, dueRecords} from './domain.js';
import {setupTransfers} from './transfer-ui.js';
import {parseUnpaidAmount,moneyLabel} from './money.js';
import {createAmountPrompt} from './amount-popup.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const key = 'cabledesk-sheet1-v1';
const syncedKey = 'cabledesk-synced-v1';
let records = [], source, view = 'all', tab = 'all', grouped = true, editing = null, mode = '';
let storageOK = true;
let synced = null;
const requestAmount=createAmountPrompt();
const dateLabel = d => d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}) : 'Not confirmed';
const initials = name => name.split(/\s+/).slice(0,2).map(x=>x[0]||'').join('');
function toast(message) { $('#toast').textContent=message; $('#toast').classList.add('show'); clearTimeout(toast.timer); toast.timer=setTimeout(()=>$('#toast').classList.remove('show'),4200); }
function writeLocal(stamp){
  try {
    localStorage.setItem(key,JSON.stringify({
      sha256:source?.sha256,records,savedAt:stamp??Date.now(),
      source:source?{source:source.source,sheet:source.sheet,importedAt:source.importedAt}:undefined
    }));
    return true;
  }
  catch { return false; }
}
function readLocal(){
  try { return JSON.parse(localStorage.getItem(key)||'null'); } catch { return null; }
}
function localIsUsable(stored){
  return Boolean(stored)&&(stored.sha256===null||typeof stored.sha256==='string')&&Array.isArray(stored.records)&&stored.records.every(r=>r&&typeof r.id==='string'&&typeof r.name==='string'&&typeof r.box==='string'&&typeof r.address==='string'&&typeof r.payment==='string'&&typeof r.status==='string'&&Array.isArray(r.history));
}
// Snapshot of the list as the server last confirmed it, kept so offline edits
// (including deletions) can be sent as a precise diff once the server is back.
function writeSynced(){
  try { localStorage.setItem(syncedKey,JSON.stringify({sha256:source?.sha256,records:synced||[]})); } catch {}
}
function readSynced(){
  try { return JSON.parse(localStorage.getItem(syncedKey)||'null'); } catch { return null; }
}
// Only records that actually changed are sent, so two windows editing different
// customers never overwrite each other's work.
function changesSinceSync(){
  if(!synced)return {added:[...records],updated:[],deleted:[]};
  const before=new Map(synced.map(r=>[r.id,r]));
  const after=new Map(records.map(r=>[r.id,r]));
  const added=[],updated=[];
  for(const [id,record] of after){
    const previous=before.get(id);
    if(!previous)added.push(record);
    else if(JSON.stringify(previous)!==JSON.stringify(record))updated.push(record);
  }
  return {added,updated,deleted:[...before.keys()].filter(id=>!after.has(id))};
}
async function pushChanges(){
  const changes=changesSinceSync();
  if(!changes.added.length&&!changes.updated.length&&!changes.deleted.length){storageOK=true;return true;}
  try{
    const response=await fetch('/api/customers',{method:'PUT',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({...changes,sha256:source.sha256})});
    if(!response.ok){
      const data=await response.json().catch(()=>({}));
      throw new Error(data.error||`the server replied ${response.status}`);
    }
    const data=await response.json().catch(()=>({}));
    synced=structuredClone(records);
    writeSynced();
    writeLocal(Number(data.updatedAt)||Date.now());
    storageOK=true;
    return true;
  }catch(error){
    storageOK=false;
    toast(`Saved on this device, but the server sync failed (${error.message}). It will retry on the next change or after a reload.`);
    return false;
  }
}
let syncQueue=Promise.resolve(true);
function syncToServer(){
  syncQueue=syncQueue.then(pushChanges,pushChanges);
  return syncQueue;
}
async function save() {
  const localOK=writeLocal();
  render();
  const serverOK=await syncToServer();
  if(!serverOK&&!localOK)toast('Could not save anywhere! Export a backup right now.');
  return serverOK;
}
function areaSort(a,b) {
  const rank=s=>/^G\/\d+$/i.test(s)?0:/^L\/\d+$/i.test(s)?1:2;
  return rank(a)-rank(b)||a.localeCompare(b,undefined,{numeric:true});
}
function areas() { return [...new Set(records.map(r=>r.address))].sort(areaSort); }
function badge(r) {
  if (!r.end) return '<span class="date-note muted">Date review needed</span>';
  const n=daysLeft(r.end);
  return `<span class="date-note ${n<0?'red':n<=1?'orange':'green'}">${n<0?`${-n}d overdue`:n===0?'Expires today':n===1?'Expires tomorrow':`${n} days left`}</span>`;
}
function optionList(values,selected) { return values.map(v=>`<option${v===selected?' selected':''}>${esc(v)}</option>`).join(''); }
function filtered() {
  const q=$('#search').value.trim().toLowerCase(), lane=$('#lane-filter').value, payment=$('#payment-filter').value;
  return records.filter(r=>{
    if(q && ![r.name,r.box,r.oldBox,r.mobile,r.address,laneLabel(r.address)].join(' ').toLowerCase().includes(q)) return false;
    if(lane && r.address!==lane || payment && r.payment!==payment) return false;
    if(view==='review' && r.start && r.end) return false;
    if(view==='reminders' && !(r.status!=='Deactive' && r.end && daysLeft(r.end)<=1)) return false;
    if(tab==='due') return r.status!=='Deactive' && r.end && daysLeft(r.end)<=1;
    return tab==='all' || r.status===tab;
  });
}
function rowHTML(r,index) {
  const phone=String(r.mobile||'').trim();
  const digits=phone.replace(/\D/g,'');
  const phoneHTML=digits.length>=10?`<a href="tel:${esc(digits)}">${esc(phone)}</a>`:`<span class="muted">${esc(phone||'No mobile')}</span>`;
  return `<article class="customer-row">
    <div class="customer-identity"><div class="customer-avatar tone-${index%4}">${esc(initials(r.name))}</div><div><button class="customer-name" data-detail="${esc(r.id)}">${esc(r.name)}</button><div class="customer-meta">${esc(r.format||'—')} <span class="mobile-address">· ${esc(laneLabel(r.address))}</span></div></div></div>
    <div class="phone-cell"><span class="mobile-label">Mobile</span>${phoneHTML}</div>
    <div class="box-cell"><span class="mobile-label">Box no.</span><strong>${esc(r.box||r.oldBox||'Not provided')}</strong><small>${esc(r.address)} · #${esc(r.serial)}</small></div>
    <div class="dates-cell"><span class="mobile-label">Subscription</span><span>${r.end?esc(dateLabel(r.end)):'<span class="muted">Needs date review</span>'}</span>${badge(r)}</div>
    <div class="status-cell"><label class="sr-only" for="pay-${r.id}">Payment for ${esc(r.name)}</label><select id="pay-${r.id}" data-field="payment" data-id="${esc(r.id)}" class="status-select ${r.payment.toLowerCase().replace(' ','-')}">${optionList(['Not set','Paid','Unpaid'],r.payment)}</select>${r.payment==='Unpaid'?`<button class="unpaid-amount" data-amount="${esc(r.id)}" aria-label="Edit unpaid amount for ${esc(r.name)}">${Number(r.unpaidAmount)>0?esc(moneyLabel(r.unpaidAmount)):'＋ Add amount'} <span>✎</span></button>`:''}</div>
    <div class="status-cell"><label class="sr-only" for="status-${r.id}">Activation for ${esc(r.name)}</label><select id="status-${r.id}" data-field="status" data-id="${esc(r.id)}" class="status-select ${r.status.toLowerCase().replace(' ','-')}">${optionList(['Not set','Active','Deactive'],r.status)}</select></div>
    <button class="renew-button" data-renew="${esc(r.id)}">↻ Renew</button>
  </article>`;
}
function render() {
  const active=records.filter(r=>r.status==='Active').length, unpaid=records.filter(r=>r.payment==='Unpaid').length;
  const tomorrow=records.filter(r=>r.status!=='Deactive'&&daysLeft(r.end)===1);
  const due=dueRecords(records);
  const stats=[
    ['Total connections',records.length,'Across '+areas().length+' lanes & areas','▣','purple','all'],
    ['Active boxes',active,records.filter(r=>r.status==='Not set').length+' activation statuses to confirm','↗','green','Active'],
    ['Unpaid subscriptions',unpaid,records.filter(r=>r.payment==='Not set').length+' payment statuses to confirm','₹','rose','Unpaid'],
    ['Expiring tomorrow',tomorrow.length,'A little reminder goes a long way','◷','amber','due']
  ];
  $('#stats').innerHTML=stats.map(([label,n,note,icon,color,filter])=>`<button class="stat-card" data-stat="${filter}"><div><span>${label}</span><span class="stat-icon ${color}">${icon}</span></div><strong>${n}<small>${filter==='all'?'customers':'boxes'}</small></strong><p><i class="${color}"></i>${note}</p></button>`).join('');
  $('#nav-count').textContent=records.length; $('#nav-due').textContent=due.length;
  $('#tomorrow-count').textContent=tomorrow.length;
  $('#bell-dot').hidden=!due.length;
  $('#reminder-list').innerHTML=due.length?due.slice(0,3).map(r=>`<button class="reminder-item" data-renew="${r.id}"><span>${esc(r.name)}<small>${esc(laneLabel(r.address))} · ${esc(r.box)}</small></span><b>${daysLeft(r.end)<0?'Overdue':daysLeft(r.end)===0?'Today':'Tomorrow'} ↗</b></button>`).join(''):`<div class="reminder-empty"><span>✓</span><strong>No confirmed renewals due</strong><small>Confirm imported dates to start tracking.</small></div>`;
  const counts=areas().map(a=>({a,n:records.filter(r=>r.address===a).length})).sort((a,b)=>b.n-a.n);
  $('#area-list').innerHTML=counts.slice(0,5).map(({a,n})=>`<button class="area-row" data-area="${esc(a)}"><span class="area-dot"></span><span>${esc(laneLabel(a))}</span><b>${n}</b><span class="area-bar"><i></i></span></button>`).join('');
  // Avoid inline styles under the restrictive content security policy.
  document.querySelectorAll('.area-bar i').forEach((el,i)=>el.style.width=`${Math.round(counts[i].n/counts[0].n*100)}%`);
  const items=filtered();
  $('#list-count').textContent=items.length;
  $('#result-count').textContent=`Showing ${items.length} of ${records.length} connections`;
  $('#list-title').firstChild.textContent=view==='review'?'Date review ':view==='reminders'?'Renewal reminders ':'Your connections ';
  if(!items.length) { $('#customer-list').innerHTML='<div class="empty"><span>⌕</span><h3>No connections here</h3><p>Try another search or filter. Imported dates need confirmation before reminders appear.</p><button class="button secondary" id="clear-filters">Clear filters</button></div>'; return; }
  const groups=grouped?[...new Set(items.map(r=>r.address))].sort(areaSort).map(a=>({label:laneLabel(a),code:a,rows:items.filter(r=>r.address===a)})):[{label:'All connections',code:'',rows:items}];
  $('#customer-list').innerHTML=groups.map(g=>`<section class="lane-group"><div class="lane-heading"><span class="lane-symbol">⌘</span><h3>${esc(g.label)}</h3><span class="lane-count">${g.rows.length} connections</span><small>${esc(g.code)}</small></div><div class="table-head"><span>Customer</span><span>Mobile</span><span>Set-top box</span><span>Expiry date</span><span>Payment</span><span>Connection</span><span></span></div>${g.rows.map(rowHTML).join('')}</section>`).join('');
}
function switchView(next) {
  view=next; tab='all'; $('#search').value=''; $('#payment-filter').value=''; $('#lane-filter').value='';
  if(next==='lanes') grouped=true;
  const names={all:'Overview',customers:'All customers',lanes:'Lanes & areas',reminders:'Renewal reminders',review:'Import review'};
  $('#crumb').textContent=names[next];
  $('#page-title').innerHTML=next==='all'?'A little more organised.<span>Every day.</span>':`${names[next]}<span>${next==='review'?'A clear starting point.':'Your network, simplified.'}</span>`;
  document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===next));
  document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('selected',b.dataset.tab==='all'));
  $('#group-view').classList.toggle('selected',grouped); $('#flat-view').classList.toggle('selected',!grouped);
  render();
}
function input(label,name,value='',type='text',required=false) {
  return `<label class="field">${label}<input name="${name}" type="${type}" value="${esc(value)}" ${required?'required':''} ${type==='text'?'maxlength="160"':''}></label>`;
}
function showEditor(id,kind) {
  editing=records.find(r=>r.id===id); mode=kind;
  const r=editing;
  $('#modal-title').textContent=kind==='add'?'Add a connection':kind==='renew'?'Renew subscription':'Connection details';
  $('#modal-eyebrow').textContent=r?r.name:'GROW YOUR NETWORK';
  const identity=kind==='add'||kind==='detail'?`<div class="form-grid">${input('Customer name','name',r?.name,'text',true)}${input('Mobile number','mobile',r?.mobile,'tel')}${input('Set-top box number','box',r?.box,'text',true)}${input('Lane / address (e.g. G/1)','address',r?.address,'text',true)}${input('Old box number','oldBox',r?.oldBox)}<label class="field">Format<select name="format">${optionList(['SD','HD'],r?.format||'SD')}</select></label></div>`:'';
  const start=kind==='renew'?todayISO():r?.start||'';
  const end=kind==='renew'?addDays(start,30):r?.end||'';
  $('#modal-body').innerHTML=`
    ${r?`<div class="connection-summary"><span class="customer-avatar tone-0">${esc(initials(r.name))}</span><div><strong>${esc(r.name)}</strong><small>${esc(r.box)} · ${esc(laneLabel(r.address))}</small></div></div>`:''}
    ${identity}
    <div class="form-section-title">Subscription dates <span>You are in control</span></div>
    <div class="form-grid">${input('Start date — choose your date','start',start,'date',kind==='renew')}<label class="field">Duration (auto-fills end date)<select id="duration" name="duration"><option value="30">30 days</option><option value="28">28 days</option><option value="90">90 days</option><option value="365">365 days</option><option value="custom">Custom dates</option></select></label>${input('End date — editable','end',end,'date',kind==='renew')}<label class="field">Payment<select name="payment">${optionList(['Not set','Paid','Unpaid'],r?.payment||'Not set')}</select></label><label class="field">Connection status<select name="status">${optionList(['Not set','Active','Deactive'],r?.status||'Not set')}</select></label></div>
    <input type="hidden" name="unpaidAmount" value="${esc(r?.unpaidAmount??'')}"><button type="button" id="editor-amount" class="editor-amount"${r?.payment!=='Unpaid'?' hidden':''}></button>
    <p class="form-hint">Start + duration se end date auto-fill hoti hai. Dono dates aap badal sakte hain. Renewal does not automatically mark payment Paid or activate the real box.</p>
    ${r?.sourceRow||r?.importedFrom?`<details class="original-data"><summary>Original file values · ${r.sourceRow?`Sheet1, row ${r.sourceRow}`:esc(r.importedFrom)+' · '+esc(r.importedSheet)}</summary><dl><dt>H · DATE</dt><dd>${esc(r.originalH||'Blank')} ${r.recordedH?'('+dateLabel(r.recordedH)+')':''}</dd><dt>I · Column1</dt><dd>${esc(r.originalI||'Blank')} ${r.recordedI?'('+dateLabel(r.recordedI)+')':''}</dd><dt>J · Column2</dt><dd>${esc(r.originalJ||'Blank')}</dd></dl><p>Column meanings are unconfirmed. DIS / COMP and all original values are preserved, not interpreted as statuses.</p></details>`:''}
    ${r?.history?.length?`<details class="original-data"><summary>Recent activity (${r.history.length})</summary>${r.history.slice(-8).reverse().map(h=>`<p>${esc(new Date(h.at).toLocaleString('en-IN'))} · ${esc(h.action)}${h.start?` · ${esc(h.start)} → ${esc(h.end)}`:''}</p>`).join('')}</details>`:''}`;
  const form=$('#editor-form');
  let previousPayment=form.elements.payment.value;
  const updateAmountLabel=()=>{
    $('#editor-amount').hidden=form.elements.payment.value!=='Unpaid';
    $('#editor-amount').textContent=Number(form.elements.unpaidAmount.value)>0?`Unpaid: ${moneyLabel(Number(form.elements.unpaidAmount.value))} · Edit amount`:'＋ Add unpaid amount';
  };
  const editAmount=async()=>{
    const amount=await requestAmount({name:r?.name||form.elements.name?.value||'New customer',amount:form.elements.unpaidAmount.value});
    if(amount===null)return false;
    form.elements.unpaidAmount.value=String(amount);updateAmountLabel();return true;
  };
  form.elements.payment.onchange=async()=>{
    if(form.elements.payment.value==='Unpaid'&&!await editAmount())form.elements.payment.value=previousPayment;
    previousPayment=form.elements.payment.value;updateAmountLabel();
  };
  $('#editor-amount').onclick=editAmount;updateAmountLabel();
  form.elements.start.addEventListener('change',()=>{if(form.elements.duration.value!=='custom'&&form.elements.start.value)form.elements.end.value=addDays(form.elements.start.value,form.elements.duration.value);});
  form.elements.duration.addEventListener('change',()=>{if(form.elements.duration.value!=='custom'&&form.elements.start.value)form.elements.end.value=addDays(form.elements.start.value,form.elements.duration.value);});
  form.elements.end.addEventListener('change',()=>{form.elements.duration.value='custom';});
  $('#editor').showModal();
}
$('#editor-form').addEventListener('submit',async e=>{
  e.preventDefault();
  const form=e.currentTarget;
  const values=Object.fromEntries(new FormData(form));
  if((values.start&&!values.end)||(!values.start&&values.end)) return toast('Please select both start and end dates.');
  if(values.start && values.end<values.start) return toast('End date cannot be before start date.');
  for(const k of ['name','box','address']) if(k in values&&!values[k].trim()) return toast('Name, box number and address cannot be blank.');
  if(values.box && records.some(r=>r.id!==editing?.id&&r.box.replace(/\s/g,'')===values.box.replace(/\s/g,''))) return toast('This box number already exists. Please review it first.');
  let unpaidAmount=values.payment==='Paid'?0:null;
  if(values.payment==='Unpaid'){
    try{unpaidAmount=parseUnpaidAmount(values.unpaidAmount);}
    catch{
      unpaidAmount=await requestAmount({name:editing?.name||values.name||'Customer',amount:values.unpaidAmount});
      if(unpaidAmount===null)return;
      form.elements.unpaidAmount.value=String(unpaidAmount);
    }
  }
  if(mode==='add') {
    editing={id:crypto.randomUUID(),serial:Math.max(...records.map(r=>Number(r.serial)||0))+1,oldBox:'',originalH:'',originalI:'',originalJ:'',history:[]};
    records.push(editing);
  }
  const {duration,unpaidAmount:ignoredAmount,...fields}=values;
  Object.assign(editing,Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.trim()])));
  editing.unpaidAmount=unpaidAmount;
  editing.history.push({at:new Date().toISOString(),action:mode==='renew'?'Subscription renewed':mode==='add'?'Connection added':'Details updated',start:editing.start,end:editing.end,payment:editing.payment,status:editing.status,unpaidAmount});
  populateAreas(); $('#editor').close(); if(await save())toast('Saved. Original Excel is unchanged.');
});
function populateAreas() {
  const current=$('#lane-filter').value;
  $('#lane-filter').innerHTML='<option value="">All lanes</option>'+areas().map(a=>`<option value="${esc(a)}">${esc(laneLabel(a))}</option>`).join('');
  $('#lane-filter').value=current;
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button'); if(!b)return;
  if(b.dataset.view)switchView(b.dataset.view);
  if(b.dataset.renew)showEditor(b.dataset.renew,'renew');
  if(b.dataset.detail)showEditor(b.dataset.detail,'detail');
  if(b.dataset.amount)changePayment(records.find(r=>r.id===b.dataset.amount),'Unpaid');
  if(b.dataset.area){ switchView('lanes'); $('#lane-filter').value=b.dataset.area; render(); $('#customer-list').scrollIntoView({behavior:'smooth',block:'start'}); }
  if(b.dataset.tab){tab=b.dataset.tab;document.querySelectorAll('[data-tab]').forEach(el=>el.classList.toggle('selected',el===b));render();}
  if(b.dataset.stat){switchView('all');if(['Active','due'].includes(b.dataset.stat)){tab=b.dataset.stat;document.querySelectorAll('[data-tab]').forEach(el=>el.classList.toggle('selected',el.dataset.tab===tab));}if(b.dataset.stat==='Unpaid')$('#payment-filter').value='Unpaid';render();}
  if(b.id==='clear-filters')switchView('all');
});
async function changePayment(r,payment){
  const previous=r.payment,previousAmount=r.unpaidAmount??null;
  let amount=payment==='Paid'?0:null;
  if(payment==='Unpaid'){
    amount=await requestAmount({name:r.name,amount:r.unpaidAmount});
    if(amount===null)return render();
  }
  r.payment=payment;r.unpaidAmount=amount;
  r.history.push({at:new Date().toISOString(),action:`payment: ${previous} → ${payment}${payment==='Unpaid'?` · ${moneyLabel(amount)} outstanding`:''}`,previousUnpaidAmount:previousAmount,unpaidAmount:amount});
  if(await save())toast(payment==='Unpaid'?`${moneyLabel(amount)} unpaid amount saved.`:'Payment status saved.');
}
document.addEventListener('change',async e=>{
  const el=e.target;
  if(!el.dataset.field)return;
  const r=records.find(r=>r.id===el.dataset.id);
  if(el.dataset.field==='payment'){const payment=el.value;el.value=r.payment;await changePayment(r,payment);return;}
  const previous=r[el.dataset.field]; r[el.dataset.field]=el.value;
  r.history.push({at:new Date().toISOString(),action:`${el.dataset.field}: ${previous} → ${el.value}`});
  if(await save())toast('Status saved.');
});
$('#search').addEventListener('input',render);
$('#lane-filter').addEventListener('change',render); $('#payment-filter').addEventListener('change',render);
$('#group-view').onclick=()=>{grouped=true;$('#group-view').classList.add('selected');$('#flat-view').classList.remove('selected');render();};
$('#flat-view').onclick=()=>{grouped=false;$('#flat-view').classList.add('selected');$('#group-view').classList.remove('selected');render();};
$('#close-editor').onclick=$('#cancel-editor').onclick=()=>$('#editor').close();
$('#add-customer').onclick=()=>showEditor(null,'add');
$('#bell').onclick=()=>switchView('reminders');
$('#show-areas').onclick=()=>switchView('lanes');
setupTransfers({
  getRecords:()=>records,getFiltered:filtered,getSource:()=>source,toast,
  commit:async(incoming,metadata)=>{
    if(!source)throw new Error('Wait for the app to finish loading.');
    let serial=records.reduce((n,r)=>Math.max(n,Number(r.serial)||0),0);
    const at=new Date().toISOString();
    const next=[...records,...incoming.map(({importRow,...r})=>({
      ...r,id:crypto.randomUUID(),serial:++serial,
      importedFrom:metadata.fileName,importedSheet:metadata.sheet,
      importedRow:importRow,history:[{at,action:`Imported from ${metadata.fileName} (${metadata.sheet})`}]
    }))];
    const previous=records;
    records=next;
    if(!writeLocal()){
      records=previous;
      throw new Error('Not enough browser storage. Nothing was imported. Export a backup and try a smaller file.');
    }
    const confirmed=await syncToServer();
    populateAreas();switchView('all');
    return confirmed;
  }
});
function notifyDue(force=false) {
  if(!('Notification'in window)||Notification.permission!=='granted')return;
  const due=dueRecords(records).filter(r=>daysLeft(r.end)===1);
  if(!due.length){if(force)toast('Alerts enabled. No confirmed boxes expire tomorrow.');return;}
  const fingerprint=todayISO()+':'+due.map(r=>r.id+':'+r.end).sort().join(',');
  try {
    if(!force&&localStorage.getItem('cabledesk-notified')===fingerprint)return;
    new Notification('CableDesk · Renewal reminder',{body:`${due.length} box(es) expire tomorrow. Open CableDesk to review.`,icon:'/icon.svg',tag:'cabledesk-renewals'});
    localStorage.setItem('cabledesk-notified',fingerprint);
  } catch { if(force)toast('Browser alerts are unavailable. Use the reminder panel.'); }
}
$('#enable-notifications').onclick=async()=>{
  if(!('Notification'in window))return toast('This browser does not support alerts. Use the reminder panel.');
  try {
    const permission=await Notification.requestPermission();
    if(permission==='granted'){toast('Alerts enabled while this app is open.');notifyDue(true);}
    else toast('Alerts are blocked. You can allow them in browser site settings.');
  } catch { toast('Browser alerts unavailable. Use the reminder panel.'); }
};
$('#today-label').textContent=new Date().toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'long',year:'numeric'});
try {
  // The server is the single source of truth: the list is read from the API and
  // every change is pushed back to it. Local storage is only an offline copy.
  let serverState=null, serverDown=false;
  try{
    const reply=await fetch('/api/customers',{headers:{Accept:'application/json'}});
    if(reply.ok)serverState=await reply.json();else serverDown=reply.status>=500;
  }catch{serverDown=true;}
  if(serverState&&Array.isArray(serverState.records)){
    const info=serverState.source||{};
    source={source:info.source,sheet:info.sheet,importedAt:info.importedAt,sha256:serverState.sha256,records:serverState.records};
    records=structuredClone(serverState.records);
    synced=structuredClone(records);
    writeLocal(Number(serverState.updatedAt)||Date.now());
    writeSynced();
  }else{
    // Offline fallback: the last copy this device confirmed with the server,
    // otherwise the original read-only import file.
    const stored=readLocal();
    if(localIsUsable(stored)){
      source={...(stored.source||{}),sha256:stored.sha256,records:stored.records};
      records=structuredClone(stored.records);
      const snapshot=readSynced();
      synced=snapshot&&(snapshot.sha256===stored.sha256)&&Array.isArray(snapshot.records)?snapshot.records:null;
      toast('The server is unreachable. Showing the last saved copy; changes will sync when it is back.');
    }else{
      // Keep anything unreadable so an old import is never lost for good.
      if(stored){try{localStorage.setItem(`${key}-backup`,JSON.stringify(stored));}catch{}}
      const response=await fetch('/data.json');if(!response.ok)throw new Error('Import unavailable');
      source=await response.json(); records=structuredClone(source.records);
      synced=null;
      if(serverDown)toast('The server is unreachable. Showing the original import; changes will sync when it is back.');
    }
  }
  populateAreas();render();notifyDue();
  await syncToServer();
  setInterval(()=>{render();notifyDue();},60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){render();notifyDue();}});
} catch(error) { $('#customer-list').innerHTML='<div class="empty">Could not load customer data. Please restart CableDesk.</div>';console.error(error); }
