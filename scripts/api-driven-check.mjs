import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {startTestServer} from './auth-server-test-support.mjs';

const {base,close}=await startTestServer();
const browser=await chromium.launch({channel:'msedge',headless:true});
const context=await browser.newContext();
const page=await context.newPage();
let gets=0;
page.on('request',r=>{
  if(r.url().endsWith('/api/customers')&&r.method()==='GET')gets++;
});
try{
  // Fresh owner, exactly like the app's first registration.
  await page.goto(base+'/');
  await expect(page).toHaveURL(/\/login$/);
  await page.locator('[name=name]').fill('API Driven Tester');
  await page.locator('[name=email]').fill(`api-driven-${Date.now()}@example.com`);
  await page.locator('[name=password]').fill('strong-api-driven-password');
  await page.locator('[name=securityQuestion]').selectOption('q3');
  await page.locator('[name=securityAnswer]').fill('Sultanpur');
  await page.locator('#auth-submit').click();
  await page.locator('.customer-row').first().waitFor();

  // The list is read from the API (which seeds itself from the Excel import),
  // not from the static data.json file.
  assert.ok(gets>=1,'the dashboard reads the list from /api/customers');
  const rowCount=await page.locator('.customer-row').count();
  assert.ok(rowCount>100,`the seeded import rendered (${rowCount} rows)`);

  // Change one record and wait until the server has accepted the write.
  const first=page.locator('.customer-row').first();
  const id=await first.locator('select[data-field="status"]').getAttribute('data-id');
  const put=page.waitForRequest(r=>r.url().endsWith('/api/customers')&&r.method()==='PUT');
  await first.locator('select[data-field="status"]').selectOption('Active');
  await put;
  await expect(page.locator('#toast')).toContainText('Status saved.');

  // Wipe the browser completely — the list and the edit must come back from the server.
  await page.evaluate(()=>localStorage.clear());
  gets=0;
  await page.reload();
  await page.locator('.customer-row').first().waitFor();
  assert.ok(gets>=1,'after clearing local storage the list is read from the API again');
  const status=await page.locator(`select[data-field="status"][data-id="${id}"]`).inputValue();
  assert.equal(status,'Active','the edit survived a full local-storage wipe, so the server holds it');

  // A second session in the same browser sees the same server data.
  const other=await context.newPage();
  other.on('pageerror',error=>console.log('SECOND PAGE ERROR:',error.message));
  await other.goto(base+'/');
  try{
    await other.locator('.customer-row').first().waitFor({timeout:15000});
  }catch(error){
    console.log('SECOND PAGE URL:',other.url());
    console.log('SECOND PAGE BODY:',(await other.locator('body').innerText()).slice(0,600));
    throw error;
  }
  assert.equal(await other.locator(`select[data-field="status"][data-id="${id}"]`).inputValue(),'Active','a second session sees the same server data');
  await other.close();

  console.log(`API-driven checks passed: list served by /api/customers (${rowCount} rows), edits survive a localStorage wipe, a second session sees the same data.`);
}finally{await browser.close();await close();}
