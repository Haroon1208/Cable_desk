import test from 'node:test';
import assert from 'node:assert/strict';
import {mapHeaders,findHeader,parseDate,prepareImport} from '../public/transfer-core.js';

test('original Excel headers never imply confirmed subscription dates',()=>{
  const headers=['SNO','NAME','OLD BOX NO','NEW BOX NO','ADDRESS','MOB NO','FORMAT','DATE','Column1','Column2'];
  const m=mapHeaders(headers);
  assert.equal(m.start,-1);assert.equal(m.end,-1);
  assert.equal(m.originalH,7);assert.equal(m.originalI,8);
  assert.equal(findHeader([['GTPL SET TOP BOX'],headers]),1);
});
test('dates use strict ISO or Indian day-first format',()=>{
  assert.equal(parseDate('19/12/2026'),'2026-12-19');
  assert.equal(parseDate('2028-02-29'),'2028-02-29');
  assert.equal(parseDate(''),'');
  assert.throws(()=>parseDate('2026-02-30'));
  assert.throws(()=>parseDate('46300'));
});
test('duplicates are skipped, missing details and invalid dates rejected',()=>{
  const headers=['Name','Box No','Address','Start Date','End Date','Payment','Status'];
  const rows=[
    ['Existing','12 34','G/1','','','',''],
    ['New','5678','G/2','18/12/2026','19/12/2026','paid','active'],
    ['Duplicate','56 78','G/3','','','',''],
    ['Invalid','9000','G/2','2026-12-20','2026-12-19','Paid','Active'],
    ['Missing address','9001','','','','',''],
    ['Unknown status','9002','G/1','','','','DIS']
  ];
  const plan=prepareImport(rows,mapHeaders(headers),[{box:'1234'}]);
  assert.equal(plan.accepted.length,1);assert.equal(plan.duplicates,2);assert.equal(plan.invalid.length,3);
  assert.equal(plan.accepted[0].start,'2026-12-18');
  assert.equal(plan.accepted[0].payment,'Paid');
});
test('DIS and COMP remain raw source notes, not guessed activation/payment',()=>{
  const row=['New','5678','G/2','DIS','COMP'];
  const plan=prepareImport([row],mapHeaders(['Name','Box No','Address','DATE','Column1']),[]);
  assert.equal(plan.accepted[0].originalH,'DIS');
  assert.equal(plan.accepted[0].originalI,'COMP');
  assert.equal(plan.accepted[0].status,'Not set');
  assert.equal(plan.accepted[0].start,'');
});
