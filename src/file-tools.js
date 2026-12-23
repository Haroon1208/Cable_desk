import readExcel from 'read-excel-file/browser';
import writeExcel from 'write-excel-file/browser';
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import * as pdfjs from 'pdfjs-dist/build/pdf.mjs';
import { fields, mapHeaders, findHeader, cellText } from '../public/transfer-core.js';

pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdf.worker.mjs';
export async function readWorkbook(file) {
  return readExcel(file,{worker:false});
}
export async function readPdf(file) {
  const task=pdfjs.getDocument({
    data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,
    cMapUrl:'/vendor/cmaps/',cMapPacked:true,standardFontDataUrl:'/vendor/standard_fonts/'
  });
  try {
    const doc=await task.promise;
    if(doc.numPages>100)throw new Error('PDF is too long. Maximum 100 pages per import.');
    const rows=[];let headers=null;let hasText=false;
    for(let n=1;n<=doc.numPages;n++){
      const page=await doc.getPage(n);
      const content=await page.getTextContent();
      const lines=[];
      for(const item of content.items){
        if(!item.str?.trim())continue;
        hasText=true;
        let line=lines.find(l=>Math.abs(l.y-item.transform[5])<2.5);
        if(!line){line={y:item.transform[5],items:[]};lines.push(line);}
        line.items.push({text:item.str.trim(),x:item.transform[4]});
      }
      lines.sort((a,b)=>b.y-a.y);
      let columns=null;
      for(const line of lines){
        const items=line.items.sort((a,b)=>a.x-b.x);
        const texts=items.map(i=>i.text);
        const mapping=mapHeaders(texts);
        if(mapping.name>=0&&mapping.box>=0){
          if(!headers){headers=texts;rows.push(headers);}
          // Headers on every page are required to avoid guessing column positions.
          columns=items; continue;
        }
        if(!columns)continue;
        const cells=Array(columns.length).fill('');
        for(const item of items){
          let col=0;
          for(let c=0;c<columns.length;c++)if(item.x>=columns[c].x-3)col=c;
          cells[col]+=(cells[col]?' ':'')+item.text;
        }
        // Skip footer and wrapped continuation lines without a box identifier.
        const m=mapHeaders(columns.map(c=>c.text));
        if(!cells[m.box]||!cells[m.name])continue;
        if(columns.map(c=>c.text).join('|')!==headers.join('|'))throw new Error('PDF column layout differs between pages. Please import an Excel version.');
        rows.push(cells);
      }
    }
    if(!hasText)throw new Error('This PDF is scanned / image-only. OCR is not included. Please use a text-table PDF or Excel (.xlsx).');
    if(!headers||rows.length<2)throw new Error('No readable customer table found. PDF needs separate columns with Name and Box No / New Box No headers. Please use Excel if the layout is complex.');
    return [{sheet:'PDF table',data:rows}];
  } finally {await task.destroy();}
}
export async function excelBlob(records) {
  const rows=[
    fields.map(([,label])=>({value:label,type:String,fontWeight:'bold',backgroundColor:'#7050db',color:'#ffffff'})),
    ...records.map(r=>fields.map(([key])=>({value:String(r[key]??''),type:String})))
  ];
  return writeExcel(rows,{sheet:'Connections',columns:fields.map(([key])=>({width:key==='name'?32:key==='address'?24:20}))},{worker:false}).toBlob();
}
export function pdfBlob(records) {
  const doc=new jsPDF({orientation:'landscape',unit:'mm',format:'a3'});
  doc.setFontSize(17);doc.setTextColor('#7050db');doc.text('Iqbal Cable Network',12,15);
  doc.setFontSize(9);doc.setTextColor('#80748e');
  doc.text(`Customer register | ${records.length} connections | Exported ${new Date().toLocaleDateString('en-IN')}`,12,22);
  autoTable(doc,{
    startY:28,margin:{left:12,right:12,bottom:16},
    head:[fields.map(([,label])=>label)],
    body:records.map(r=>fields.map(([key])=>String(r[key]??''))),
    theme:'grid',styles:{fontSize:7,cellPadding:2.1,overflow:'linebreak'},
    headStyles:{fillColor:[112,80,219],fontSize:7},
    alternateRowStyles:{fillColor:[249,247,253]},
    rowPageBreak:'avoid',
    didDrawPage:()=>{doc.setFontSize(8);doc.setTextColor('#a094ac');doc.text('Iqbal Cable Network | Private customer records',12,doc.internal.pageSize.getHeight()-7);}
  });
  return doc.output('blob');
}
export {findHeader,cellText};
