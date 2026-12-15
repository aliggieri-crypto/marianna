'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const D=require('./domain'),S=require('./service-interval');
const row=(date='2026-12-15',start='09:30',end='10:42')=>['fixture-id','timestamp',date,'staff-a','Fixture',start,end,1.2,'Accompagnamento','Treno',5,20,'','','In attesa','','Area personale TEST','','','','','Non saldato'];
test('legacy 22-column and blank 24-column records retain wall-clock minutes including historical DST',()=>{
 const r=row('2027-03-28','01:30','03:30');assert.equal(S.read(D,r).minutes,120);
 assert.deepEqual(S.read(D,[...r,'','']),S.read(D,r));
 assert.throws(()=>S.read(D,row('2026-12-15','22:00','06:00')));
});
test('single explicit overnight/DST row stores both dates and actual elapsed minutes without altering economic fields',()=>{
 for(const [a,b,m] of [
  ['2026-12-15T22:00+01:00','2026-12-16T06:00+01:00',480],
  ['2027-03-28T01:30+01:00','2027-03-28T03:30+02:00',60],
  ['2027-10-31T01:30+02:00','2027-10-31T03:30+01:00',180],
  ['2027-10-31T02:30+02:00','2027-10-31T02:30+01:00',60]
 ]){
  const original=row(),r=S.extend(D,original,a,b),p=S.read(D,r);
  assert.equal(r.length,24);assert.equal(p.minutes,m);assert.equal(p.date,a.slice(0,10));assert.equal(p.endDate,b.slice(0,10));
  assert.equal(p.startLocal,a);assert.equal(p.endLocal,b);assert.equal(r[7],m/60);
  assert.deepEqual(r.slice(8,22),original.slice(8,22));assert.equal(original.length,22);
 }
});
test('partial, inconsistent, forged duration and nonexistent explicit local time fail closed',()=>{
 const r=S.extend(D,row(),'2026-12-15T22:00+01:00','2026-12-16T06:00+01:00');
 for(const [i,v] of [[22,''],[2,'2026-12-16'],[5,'21:00'],[6,'07:00'],[7,7]]){const x=r.slice();x[i]=v;assert.throws(()=>S.read(D,x));}
 assert.throws(()=>S.explicit(D,'2027-03-28T02:30+01:00','2027-03-28T03:30+02:00'));
 assert.throws(()=>S.explicit(D,'2027-10-31T02:30+01:00','2027-10-31T02:30+02:00'));
});
test('explicit interval overlap includes next date and adjacent boundary, rejects ambiguous old local times',()=>{
 const a=S.explicit(D,'2026-12-15T22:00+01:00','2026-12-16T06:00+01:00');
 assert.equal(S.overlap(D,a,S.read(D,row('2026-12-16','05:00','07:00'))),true);
 assert.equal(S.overlap(D,a,S.read(D,row('2026-12-16','06:00','07:00'))),false);
 assert.equal(S.overlap(D,a,S.explicit(D,'2026-12-14T23:00+01:00','2026-12-15T23:00+01:00')),true);
 const dst=S.explicit(D,'2027-10-31T01:30+02:00','2027-10-31T03:30+01:00');
 assert.throws(()=>S.overlap(D,dst,S.read(D,row('2027-10-31','02:10','02:20'))),e=>e.code==='LEGACY_INTERVAL_AMBIGUOUS');
});
