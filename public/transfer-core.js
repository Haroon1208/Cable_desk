import {parseUnpaidAmount} from './money.js';
export const fields = [
  ['name','Name',['name','customername','customer']],
  ['box','Box No',['boxno','newboxno','settopboxnumber','settopbox','stbno','stbnumber','boxnumber']],
  ['address','Address',['address','lane','area','gali']],
  ['mobile','Mobile',['mobile','mobilenumber','mobno','phone','phonenumber']],
  ['start','Start Date',['startdate','subscriptionstart','subscriptionstartdate']],
  ['end','End Date',['enddate','expirydate','expirationdate','subscriptionenddate']],
  ['payment','Payment',['payment','paymentstatus','paidunpaid']],
  ['unpaidAmount','Unpaid Amount',['unpaidamount','outstandingamount','amountdue']],
  ['status','Status',['status','connectionstatus','activationstatus','activedeactive']],
  ['format','Format',['format','boxtype']],
  ['oldBox','Old Box',['oldbox','oldboxno','oldboxnumber']],
  ['originalH','Original H',['originalh','date']],
  ['originalI','Original I',['originali','column1']],
  ['originalJ','Original J',['originalj','column2']]
];
export const normalise = value => String(value??'').toLowerCase().replace(/[^a-z0-9]/g,'');
export const boxKey = value => String(value??'').replace(/\s+/g,'').toUpperCase();
export function cellText(value) {
  return value instanceof Date ? value.toISOString().slice(0,10) : String(value??'').trim();
}
export function mapHeaders(headers) {
  return Object.fromEntries(fields.map(([key,label,aliases])=>[key,headers.findIndex(h=>aliases.includes(normalise(h)))]));
}
export function findHeader(rows) {
  const i=rows.slice(0,30).findIndex(row=>{
    const m=mapHeaders(row);return m.name>=0&&m.box>=0;
  });
  return i<0?0:i;
}
export function parseDate(value) {
  const text=cellText(value);
  if(!text)return '';
  let year,month,day;
  if(/^\d{4}-\d{2}-\d{2}$/.test(text)) [year,month,day]=text.split('-').map(Number);
  else if(/^\d{1,2}[/. -]\d{1,2}[/. -]\d{4}$/.test(text)) [day,month,year]=text.split(/[/. -]/).map(Number);
  else throw new Error('Date must be YYYY-MM-DD or DD/MM/YYYY');
  const date=new Date(Date.UTC(year,month-1,day));
  if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)throw new Error('Invalid date');
  return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
}
export function prepareImport(rows, mapping, existing) {
  const seen=new Set(existing.map(r=>boxKey(r.box)).filter(Boolean));
  const result={accepted:[],duplicates:0,invalid:[],warnings:0};
  rows.forEach((row,i)=>{
    if(!row.some(v=>cellText(v)))return;
    const r=Object.fromEntries(fields.map(([key])=>[key,mapping[key]>=0?cellText(row[mapping[key]]):'']));
    try {
      if(!r.name||!r.box||!r.address)throw new Error('Name, box number or address missing');
      if([r.name,r.box,r.address,r.mobile,r.oldBox].some(s=>s.length>160))throw new Error('A value is too long (maximum 160 characters)');
      if(seen.has(boxKey(r.box))){result.duplicates++;return;}
      r.start=parseDate(r.start);r.end=parseDate(r.end);
      if(Boolean(r.start)!==Boolean(r.end))throw new Error('Both start and end dates are required, or leave both unmapped');
      if(r.start&&r.end<r.start)throw new Error('End date is before start date');
      const payment={paid:'Paid',unpaid:'Unpaid',notset:'Not set','':'Not set'}[normalise(r.payment)];
      const status={active:'Active',deactive:'Deactive',inactive:'Deactive',notset:'Not set','':'Not set'}[normalise(r.status)];
      if(!payment||!status)throw new Error('Unknown payment or activation status');
      r.payment=payment;r.status=status;
      if(r.unpaidAmount&&Number(r.unpaidAmount)!==0){
        if(payment!=='Unpaid')throw new Error('Outstanding amount requires Unpaid payment status');
        r.unpaidAmount=parseUnpaidAmount(r.unpaidAmount);
      }else r.unpaidAmount=payment==='Paid'?0:null;
      if(!r.start||payment==='Not set'||status==='Not set')result.warnings++;
      seen.add(boxKey(r.box)); result.accepted.push({...r,importRow:i+1});
    } catch(e) { result.invalid.push({row:i+1,reason:e.message}); }
  });
  return result;
}
