import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {addDays,todayISO} from '../public/domain.js';
import {startTestServer} from './auth-server-test-support.mjs';

await mkdir('screenshots',{recursive:true});
const {base,close}=await startTestServer();
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
  await page.goto(base+'/');
  await expect(page).toHaveURL(/\/login$/);
  await page.locator('[name=name]').fill('Dashboard Tester');
  await page.locator('[name=email]').fill(`ui-${Date.now()}@example.com`);
  await page.locator('[name=password]').fill('strong-ui-test-password');
  await page.locator('[name=securityQuestion]').selectOption('q3');await page.locator('[name=securityAnswer]').fill('Sultanpur');await page.locator('#auth-submit').click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('.customer-row')).toHaveCount(280);
  assert.equal(await page.locator('#lane-filter option').count(),28);
  await page.screenshot({path:'screenshots/desktop.png'});
  for(const width of [800,390]){
    await page.setViewportSize({width,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    if(width===390)await page.screenshot({path:'screenshots/mobile.png'});
  }
  await page.locator('#search').fill('PT BUSHAN LAL');
  assert.equal(await page.locator('.customer-row').count(),1);
  await page.locator('[data-renew]').first().click();
  assert.ok(await page.locator('#editor').isVisible());
  await page.locator('[name=start]').fill(todayISO());
  await page.locator('[name=start]').dispatchEvent('change');
  assert.equal(await page.locator('[name=end]').inputValue(),addDays(todayISO(),30));
  await page.locator('[name=end]').fill(addDays(todayISO(),1));
  await page.locator('[name=payment]').selectOption('Paid');
  await page.locator('[name=status]').selectOption('Active');
  await page.getByRole('button',{name:'Save changes',exact:true}).click();
  assert.equal(await page.locator('#tomorrow-count').textContent(),'1');
  await page.reload();await expect(page).toHaveURL(/\/$/);await expect(page.locator('.customer-row')).toHaveCount(280);
  await page.locator('#search').fill('PT BUSHAN LAL');
  await expect(page.locator('.customer-row [data-field=payment]')).toHaveValue('Paid');
  await expect(page.locator('.customer-row [data-field=status]')).toHaveValue('Active');
  await page.locator('.customer-row [data-field=status]').selectOption('Deactive');
  assert.equal(await page.locator('#tomorrow-count').textContent(),'0');
  await page.locator('#search').fill('Gali no. 1');
  assert.equal(await page.locator('.customer-row').count(),41);
  assert.deepEqual(errors,[]);
}finally{await browser.close();await close();}
console.log('Browser checks passed: authentication, import, lane counts, mobile/tablet layout, custom-date renewal, auto dates, payment/status persistence, reminders, search; no browser errors.');
