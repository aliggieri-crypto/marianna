'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const T=require('./portal-tools'),D=require('./domain');
test('Italian date parsing and Rome daylight saving offsets never silently guessed',()=>{
 assert.equal(T.date('15/12/2026'),'2026-12-15');
 assert.throws(()=>T.date('31/02/2026'));
 assert.equal(T.instant('15/12/2026','09:30'),'2026-12-15T09:30+01:00');
 assert.throws(()=>T.instant('28/03/2027','02:30'));
 assert.throws(()=>T.instant('31/10/2027','02:30'));
 assert.equal(T.instant('31/10/2027','02:30','+02:00'),'2027-10-31T02:30+02:00');
 assert.throws(()=>T.instant('15/12/2026','09:30','+02:00'));
});
test('multiple availability slots and ambiguous offsets survive round trip',()=>{
 const rows=T.slots('16/12/2026 09:00 16/12/2026 10:30\n16/12/2026 15:00 16/12/2026 17:00');
 assert.equal(rows.length,2);
 const start=D.instant('2027-10-31T02:30+02:00'),end=D.instant('2027-10-31T02:30+01:00');
 assert.deepEqual(T.slots(T.slot({start,end})),[{start:'2027-10-31T02:30+02:00',end:'2027-10-31T02:30+01:00'}]);
 assert.throws(()=>T.slots('bad'));
});
test('coverage counts distinct people, only confirmed planned shifts without impediment or no service',()=>{
 const a=Date.parse('2026-12-15T09:00+01:00'),h=3600000;
 const row=(personId,start,end,extra={})=>({personId,start:a+start*h,end:a+end*h,status:'confirmed',attendance:{status:'notClocked'},...extra});
 const rows=[row('a',0,2),row('a',1,3),row('b',1,2),row('c',0,3,{status:'proposed'}),row('d',0,3,{impediment:{reason:'x'}}),row('e',0,3,{attendance:{status:'notPerformed'}})];
 assert.deepEqual(T.gaps(rows,a,a+3*h,2),[{start:a,end:a+h,count:1},{start:a+2*h,end:a+3*h,count:1}]);
 assert.deepEqual(T.gaps([],a,a+h,1),[{start:a,end:a+h,count:0}]);
 assert.throws(()=>T.gaps(rows,a,a+h,0));
});
