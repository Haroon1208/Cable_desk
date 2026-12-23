import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, daysLeft, laneLabel, dueRecords } from '../public/domain.js';
import { readFileSync } from 'node:fs';

test('30-day renewal handles year and leap-year boundaries',()=>{
  assert.equal(addDays('2026-12-18',30),'2027-01-17');
  assert.equal(addDays('2028-02-01',28),'2028-02-29');
});
test('date calculations are independent of daylight saving',()=>{
  assert.equal(daysLeft('2026-12-19','2026-12-18'),1);
  assert.equal(daysLeft('2026-12-17','2026-12-18'),-1);
  assert.equal(daysLeft('','2026-12-18'),null);
});
test('only G codes are renamed to gali, other addresses stay unchanged',()=>{
  assert.equal(laneLabel('G/1'),'Gali no. 1');
  assert.equal(laneLabel('C/O BOSE'),'C/O BOSE');
});
test('reminders exclude deactive and unconfirmed boxes',()=>{
  const records=[{id:1,status:'Active',end:'2026-12-19'},{id:2,status:'Deactive',end:'2026-12-19'},{id:3,status:'Not set',end:''},{id:4,status:'Active',end:'2026-12-20'},{id:5,status:'Active',end:'2026-12-17'}];
  assert.deepEqual(dueRecords(records,'2026-12-18').map(r=>r.id),[5,1]);
});
test('import contains Sheet1 only, preserves original values, does not guess statuses',()=>{
  const data=JSON.parse(readFileSync(new URL('../public/data.json',import.meta.url)));
  assert.equal(data.sheet,'Sheet1');
  assert.equal(data.records.length,280);
  assert.equal(new Set(data.records.map(r=>r.id)).size,280);
  assert.ok(data.records.every(r=>r.id.startsWith('sheet1-')&&r.start===''&&r.end===''&&r.payment==='Not set'&&r.status==='Not set'));
  assert.equal(data.records.filter(r=>r.originalH.toUpperCase()==='DIS').length,32);
  assert.equal(data.sha256,'70aced3b29a1a275b08c5cfafdf95b560e88c0d1c22303c979dbb83306f76ee0');
});
