import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {startTestServer} from './auth-server-test-support.mjs';

const {base,close}=await startTestServer();
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage();
try{
  await page.goto(base+'/');
  await expect(page).toHaveURL(/\/login$/);
  await page.locator('[name=name]').fill('Sidebar Tester');
  await page.locator('[name=email]').fill(`sidebar-${Date.now()}@example.com`);
  await page.locator('[name=password]').fill('strong-sidebar-password');
  await page.locator('[name=securityQuestion]').selectOption('q3');
  await page.locator('[name=securityAnswer]').fill('Sultanpur');
  await page.locator('#auth-submit').click();
  await page.locator('.customer-row').first().waitFor();
  for(const [width,height] of [[1440,1000],[1366,768],[1280,600],[900,600],[800,500],[1440,400]]){
    await page.setViewportSize({width,height});
    const sizes=await page.evaluate(()=>{
      const side=document.querySelector('.sidebar'),scroll=document.querySelector('.sidebar-scroll');
      const bounds=el=>{const r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right};};
      return {side:bounds(side),profile:bounds(document.querySelector('.profile')),workspace:bounds(document.querySelector('.workspace')),scrollOverflow:scroll.scrollWidth>scroll.clientWidth+1};
    });
    assert.ok(sizes.profile.bottom<=height+1,`Profile stays visible at ${width}x${height}`);
    assert.ok(sizes.profile.top>=0);
    assert.equal(sizes.scrollOverflow,false,`No horizontal drawer overflow at ${width}x${height}`);
    await page.locator('[data-view=review]').scrollIntoViewIfNeeded();
    await expect(page.locator('[data-view=review]')).toBeInViewport();
    await page.locator('[data-view=review]').click();
    assert.equal(await page.locator('#crumb').textContent(),'Import review');
    await page.locator('[data-view=all]').click();
  }
  for(const width of [320,390,760]){
    await page.setViewportSize({width,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`No mobile page overflow at ${width}px`);
    await expect(page.locator('[data-view=review]')).toBeInViewport();
  }
  await page.setViewportSize({width:1366,height:600});
  await page.screenshot({path:'screenshots/sidebar-fixed.png'});
  console.log('Sidebar checks passed: profile stays visible, menu scrolls and remains clickable, no drawer overflow at desktop/laptop/short heights, mobile layout fits 320–760px.');
}finally{await browser.close();await close();}
