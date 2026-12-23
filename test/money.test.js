import test from 'node:test';
import assert from 'node:assert/strict';
import {parseUnpaidAmount,moneyLabel} from '../public/money.js';
import {mapHeaders,prepareImport} from '../public/transfer-core.js';
test('unpaid amount must be a positive INR amount with at most two decimals',()=>{
  assert.equal(parseUnpaidAmount('350.50'),350.5);
  assert.equal(parseUnpaidAmount('0.01'),0.01);
  assert.match(moneyLabel(350.5),/350\.5/);
  for(const value of ['',null,'0','-50','Infinity','1e3','350.555','100000000','abc'])assert.throws(()=>parseUnpaidAmount(value));
});
test('imports preserve outstanding amount and reject negative or conflicting payment amounts',()=>{
  const mapping=mapHeaders(['Name','Box No','Address','Payment','Unpaid Amount']);
  const plan=prepareImport([
    ['Test','STB1','G/1','Unpaid','350.50'],
    ['Wrong','STB2','G/2','Paid','100'],
    ['Negative','STB3','G/2','Unpaid','-5'],
    ['Unconfirmed','STB4','G/2','Unpaid','']
  ],mapping,[]);
  assert.equal(plan.accepted.length,2);assert.equal(plan.invalid.length,2);
  assert.equal(plan.accepted[0].unpaidAmount,350.5);
  assert.equal(plan.accepted[1].unpaidAmount,null);
});
