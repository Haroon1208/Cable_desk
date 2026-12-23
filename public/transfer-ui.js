import {fields,mapHeaders,findHeader,cellText,prepareImport} from './transfer-core.js';
import {todayISO} from './domain.js';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let library;
function fileTools(){return library||=import('/vendor/file-tools.js').catch(e=>{library=null;throw e;});}
function download(blob,name){
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}
export function setupTransfers({getRecords,getFiltered,getSource,commit,toast}){
  const dialog=document.createElement('dialog');dialog.id='transfer-dialog';document.body.append(dialog);
  let sheets=[],fileName='',plan=null,busy=false,revision=0;
  const $=s=>dialog.querySelector(s);
  function shell(title,body,action){
    dialog.innerHTML=`<div class="modal-header"><div><div class="eyebrow">IQBAL CABLE NETWORK</div><h2>${title}</h2></div><button class="icon-button" data-close aria-label="Close">✕</button></div><div class="transfer-body">${body}<p class="transfer-error" role="alert" id="transfer-error"></p></div><div class="modal-footer"><button class="button secondary" data-close>Cancel</button><button class="button primary" id="transfer-confirm">${action}</button></div>`;
    dialog.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>{if(!busy){revision++;dialog.close();}});
    dialog.oncancel=e=>{if(busy)e.preventDefault();else revision++;};
    if(!dialog.open)dialog.showModal();
  }
  const error=message=>{$('#transfer-error').textContent=message;};
  const unlock=()=>{busy=false;$('#transfer-confirm').disabled=false;};
  document.querySelector('#import').onclick=()=>{
    plan=null;sheets=[];fileName='';
    shell('Import customers',`
      <p class="transfer-intro">Excel ya PDF choose karein. Preview check karne ke baad hi naye records add honge.</p>
      <label class="upload-box"><span>↑</span><strong>Choose Excel or PDF</strong><small>.xlsx or text-table .pdf · maximum 10 MB</small><input id="import-file" type="file" accept=".xlsx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
      <p class="form-hint">Existing boxes will be skipped, not overwritten. Scanned / photo PDFs need OCR and are not supported. Your source file is never modified.</p>
      <div id="import-controls"></div><div id="import-preview"></div>`,
      'Add new connections');
    $('#transfer-confirm').disabled=true;
    $('#import-file').onchange=async e=>{
      const file=e.target.files[0];if(!file)return;
      const version=++revision;
      plan=null;sheets=[];$('#transfer-confirm').disabled=true;$('#import-controls').innerHTML='';$('#import-preview').innerHTML='';error('');
      if(file.size>10*1024*1024)return error('File is too large. Maximum size is 10 MB.');
      if(!/\.(xlsx|pdf)$/i.test(file.name))return error('Please choose an Excel .xlsx file or a PDF. Legacy .xls files must first be saved as .xlsx.');
      $('#import-preview').textContent='Reading file locally…';
      try{
        const tools=await fileTools();
        const parsed=/\.pdf$/i.test(file.name)?await tools.readPdf(file):await tools.readWorkbook(file);
        if(version!==revision||!dialog.open)return;
        sheets=parsed;fileName=file.name;
        if(!sheets.length)throw new Error('No sheets found.');
        $('#import-controls').innerHTML=`<div class="form-grid"><label class="field">Sheet to import<select id="import-sheet">${sheets.map((s,i)=>`<option value="${i}">${esc(s.sheet)}</option>`).join('')}</select></label><label class="field">Header row<select id="header-row"></select></label></div><div id="column-mapping"></div>`;
        const defaultSheet=sheets.findIndex(s=>s.sheet==='Sheet1');
        $('#import-sheet').value=String(defaultSheet<0?0:defaultSheet);
        $('#import-sheet').onchange=selectSheet;$('#header-row').onchange=mapColumns;
        selectSheet();
      }catch(e){if(version===revision&&dialog.open){$('#import-preview').innerHTML='';error(e.message||'Could not read this file. Try Excel .xlsx.');}}
    };
    $('#transfer-confirm').onclick=async()=>{
      if(!plan?.accepted.length||busy)return;
      try{
        busy=true;$('#transfer-confirm').disabled=true;
        // Re-check against current records so duplicates cannot slip in while preview is open.
        const fresh=makePlan();
        if(!fresh.accepted.length)throw new Error('No new valid boxes to import.');
        const confirmed=await commit(fresh.accepted,{fileName,sheet:sheets[Number($('#import-sheet').value)].sheet});
        revision++;dialog.close();
        toast(`${fresh.accepted.length} connections added. ${fresh.duplicates} duplicates skipped.${confirmed===false?' Server sync will retry later.':''}`);
      }catch(e){error(e.message);}
      finally{busy=false;if(dialog.open)$('#transfer-confirm').disabled=!plan?.accepted.length;}
    };
  };
  function selectedRows(){return sheets[Number($('#import-sheet').value)].data;}
  function selectSheet(){
    const rows=selectedRows();
    if(rows.length>10001){$('#header-row').innerHTML='';$('#column-mapping').innerHTML='';$('#import-preview').innerHTML='';plan=null;$('#transfer-confirm').disabled=true;error('Maximum 10,000 data rows per import. Please split this sheet.');return;}
    $('#header-row').innerHTML=rows.slice(0,30).map((r,i)=>`<option value="${i}">Row ${i+1}: ${esc(r.map(cellText).join(' · ').slice(0,90))}</option>`).join('');
    $('#header-row').value=String(findHeader(rows));mapColumns();
  }
  function mapColumns(){
    const headers=selectedRows()[Number($('#header-row').value)]||[];
    const guesses=mapHeaders(headers);
    $('#column-mapping').innerHTML=`<div class="form-section-title">Match your columns <span>* Required</span></div><div class="mapping-grid">${fields.map(([key,label])=>`<label class="field">${esc(label)}${['name','box','address'].includes(key)?' *':''}<select data-map="${key}"><option value="-1">Do not import</option>${headers.map((h,i)=>`<option value="${i}" ${guesses[key]===i?'selected':''}>${i+1}. ${esc(cellText(h)||'Unnamed column')}</option>`).join('')}</select></label>`).join('')}</div><p class="form-hint">Dates: YYYY-MM-DD or DD/MM/YYYY. DATE / Column1 stay in Original H / I until you explicitly map them. PDF extraction may miss wrapped text—check the preview carefully; use Excel for complex tables.</p>`;
    dialog.querySelectorAll('[data-map]').forEach(el=>el.onchange=preview);
    preview();
  }
  function makePlan(){
    const mapping=Object.fromEntries([...dialog.querySelectorAll('[data-map]')].map(el=>[el.dataset.map,Number(el.value)]));
    if(['name','box','address'].some(key=>mapping[key]<0))throw new Error('Select columns for Name, Box No and Address.');
    const mapped=Object.values(mapping).filter(i=>i>=0);
    if(new Set(mapped).size!==mapped.length)throw new Error('Each source column can be mapped only once.');
    return prepareImport(selectedRows().slice(Number($('#header-row').value)+1),mapping,getRecords());
  }
  function preview(){
    error('');plan=null;$('#transfer-confirm').disabled=true;
    try{
      plan=makePlan();
      $('#import-preview').innerHTML=`<div class="import-totals"><strong>${plan.accepted.length} new boxes</strong><span>${plan.duplicates} duplicates skipped</span><span>${plan.invalid.length} invalid rows skipped</span></div>
      ${plan.warnings?`<p class="form-hint">${plan.warnings} new records have unconfirmed dates or statuses. These can be set after import.</p>`:''}
      ${plan.invalid.length?`<details class="original-data"><summary>Review skipped rows (${plan.invalid.length})</summary>${plan.invalid.slice(0,50).map(r=>`<p>File row ${Number($('#header-row').value)+r.row+1}: ${esc(r.reason)}</p>`).join('')}</details>`:''}
      <div class="preview-scroll"><table class="preview-table"><thead><tr><th>Name</th><th>Box No</th><th>Address</th><th>Mobile</th><th>Start</th><th>End</th><th>Payment</th><th>Unpaid Amount (INR)</th><th>Status</th></tr></thead><tbody>${plan.accepted.slice(0,20).map(r=>`<tr>${['name','box','address','mobile','start','end','payment','unpaidAmount','status'].map(k=>`<td>${esc(r[k]??'—')}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="form-hint">Preview shows the first ${Math.min(20,plan.accepted.length)} new records. Only the selected sheet will be added.</p>`;
      $('#transfer-confirm').disabled=!plan.accepted.length;
    }catch(e){$('#import-preview').innerHTML='';error(e.message);}
  }
  document.querySelector('#export').onclick=()=>{
    shell('Export your records',`
      <p class="transfer-intro">Apne records ki Excel, PDF ya complete JSON backup copy download karein.</p>
      <div class="form-grid"><label class="field">File format<select id="export-format"><option value="xlsx">Excel (.xlsx)</option><option value="pdf">PDF (.pdf)</option><option value="json">Complete backup (.json)</option></select></label><label class="field">Records to export<select id="export-scope"><option value="all">All connections (${getRecords().length})</option><option value="filtered">Current filtered results (${getFiltered().length})</option></select></label></div>
      <p class="form-hint">Excel/PDF includes customer details, subscription dates, payment/status and original H/I/J values. JSON also includes activity history. Exports contain private customer data—share carefully.</p>`,
      '↓ Download file');
    $('#transfer-confirm').onclick=async()=>{
      if(busy)return;
      const format=$('#export-format').value;
      const data=structuredClone($('#export-scope').value==='filtered'?getFiltered():getRecords());
      if(!data.length)return error('There are no records to export.');
      error('');busy=true;$('#transfer-confirm').disabled=true;$('#transfer-confirm').textContent='Preparing download…';
      try{
        let blob;
        if(format==='json')blob=new Blob([JSON.stringify({app:'CableDesk',version:1,exportedAt:new Date().toISOString(),source:getSource().source,sha256:getSource().sha256,records:data},null,2)],{type:'application/json'});
        else {
          const tools=await fileTools();
          blob=format==='xlsx'?await tools.excelBlob(data):tools.pdfBlob(data);
        }
        download(blob,`Iqbal-Cable-Network-${todayISO()}.${format}`);
        dialog.close();toast(`${format.toUpperCase()} exported. Original file is unchanged.`);
      }catch(e){error(e.message||'Export failed. Please try again.');}
      finally{unlock();$('#transfer-confirm').textContent='↓ Download file';}
    };
  };
}
