import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import writeExcel from 'write-excel-file/node';
import {jsPDF} from 'jspdf';
import {autoTable} from 'jspdf-autotable';
import {startTestServer} from './auth-server-test-support.mjs';

await mkdir('test-output',{recursive:true});
const headers=['Name','Box No','Address','Mobile','Start Date','End Date','Payment','Status','Unpaid Amount'];
const values=['Import Test','TEST-NEW-001','G/9','9000000001','2026-12-18','2027-01-17','Unpaid','Active','350.50'];
await writeExcel([headers.map(value=>({value,type:String})),values.map(value=>({value,type:String}))]).toFile('test-output/sample.xlsx');
const pdf=new jsPDF({orientation:'landscape'});
autoTable(pdf,{head:[headers],body:[[...values.slice(0,1),'TEST-PDF-002',...values.slice(2)]]});
await writeFile('test-output/sample.pdf',Buffer.from(pdf.output('arraybuffer')));
const emptyPdf=new jsPDF();
await writeFile('test-output/scanned.pdf',Buffer.from(emptyPdf.output('arraybuffer')));
const testServer=await startTestServer();const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1000}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
try{
  await page.goto(testServer.base+'/');
  await page.locator('[name=name]').fill('Transfer Tester');await page.locator('[name=email]').fill(`transfer-${Date.now()}@example.com`);await page.locator('[name=password]').fill('strong-transfer-password');await page.locator('[name=securityQuestion]').selectOption('q3');await page.locator('[name=securityAnswer]').fill('Sultanpur');await page.locator('#auth-submit').click();await page.locator('.customer-row').first().waitFor();
  await page.locator('.customer-row').first().waitFor();
  async function exportFile(format,name){
    await page.locator('#export').click();
    await page.locator('#export-format').selectOption(format);
    const promise=page.waitForEvent('download');
    await page.locator('#transfer-confirm').click();
    const file=await promise;await file.saveAs(`test-output/${name}`);
    await page.locator('#transfer-dialog').waitFor({state:'hidden'});
  }
  async function importPreview(file){
    await page.locator('#import').click();
    await page.locator('#import-file').setInputFiles(`test-output/${file}`);
    await Promise.race([
      page.locator('.import-totals').waitFor({timeout:60000}),
      page.locator('#transfer-error').filter({hasText:/\S/}).waitFor({timeout:60000}).then(async()=>{throw new Error(`${file}: ${await page.locator('#transfer-error').textContent()} | ${errors.join('; ')}`);})
    ]);
  }
  await exportFile('xlsx','register.xlsx');
  await exportFile('pdf','register.pdf');
  await exportFile('json','backup.json');
  assert.equal(JSON.parse(await readFile('test-output/backup.json','utf8')).records.length,280);
  for(const file of ['register.xlsx','register.pdf']){
    await importPreview(file);
    const totals=await page.locator('.import-totals').textContent();
    assert.ok(totals.includes('0 new boxes'),totals);
    assert.ok(totals.includes('280 duplicates skipped'),`${file}: ${totals}`);
    assert.ok(totals.includes('0 invalid rows'),`${file}: ${totals}`);
    assert.equal(await page.locator('#transfer-confirm').isDisabled(),true);
    await page.locator('#transfer-dialog [data-close]').first().click();
  }
  for(const [file,count] of [['sample.xlsx',281],['sample.pdf',282]]){
    await importPreview(file);
    assert.match(await page.locator('.import-totals').textContent(),/1 new boxes/);
    await page.locator('#transfer-confirm').click();
    assert.equal(await page.locator('.customer-row').count(),count);
  }
  await page.reload();await page.locator('.customer-row').first().waitFor();
  assert.equal(await page.locator('.customer-row').count(),282);
  const importedAmounts=await page.evaluate(()=>JSON.parse(localStorage.getItem('cabledesk-sheet1-v1')).records.filter(r=>r.box.startsWith('TEST-')).map(r=>r.unpaidAmount));
  assert.deepEqual(importedAmounts,[350.5,350.5]);
  await page.locator('#import').click();
  await page.locator('#import-file').setInputFiles('test-output/scanned.pdf');
  await page.locator('#transfer-error').filter({hasText:'scanned'}).waitFor();
  assert.equal(await page.locator('#transfer-confirm').isDisabled(),true);
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:'test-output/mobile-import.png'});
  assert.deepEqual(errors,[]);
  console.log('Transfer browser checks passed: Excel/PDF/JSON export, 280-row Excel/PDF roundtrip, duplicate protection, new Excel/PDF imports, reload persistence, scanned-PDF warning, mobile layout, no browser errors.');
}finally{await browser.close();await testServer.close();}
