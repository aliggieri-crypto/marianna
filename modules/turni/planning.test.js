'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const D=require('./domain');
const roster=['staff-a','staff-b'],a={id:'staff-a',role:'staff'},b={id:'staff-b',role:'staff'},admin={id:'admin-a',role:'admin'},owner={id:'owner-a',role:'owner'};
const now=Date.parse('2026-12-15T07:00:00Z'),t=(h,date='2026-12-16')=>date+'T'+h+'+01:00',at=h=>D.instant(t(h));
const apply=(s,actor,c,clock=now)=>D.apply(s,actor,c,clock,roster).state;
const err=(fn,code)=>assert.throws(fn,e=>e.code===code);
const shift=(s=D.empty(),over={})=>apply(s,admin,{id:'create',type:'createShift',entityId:'shift-a',personId:a.id,start:t('09:30'),end:t('13:00'),mode:'agreed',...over});
const change=(s,over={},actor=owner,clock=now)=>apply(s,actor,{id:'change',type:'proposeShiftChange',entityId:'shift-a',expectedRevision:1,replacementId:'shift-b',personId:a.id,start:t('10:00'),end:t('14:00'),reason:'synthetic',...over},clock);
const respond=(s,actor=a,over={},clock=now)=>apply(s,actor,{id:'respond',type:'respondShift',entityId:'shift-b',expectedRevision:1,accept:true,...over},clock);
const cancel=(s,over={})=>apply(s,admin,{id:'cancel',type:'cancelShift',entityId:'shift-a',expectedRevision:1,reason:'synthetic',...over});
const request=(s,slots,status='available')=>{
  s=apply(s,owner,{id:'req',type:'openAvailability',entityId:'req-a',from:'2026-12-16',to:'2026-12-17',recipients:[a.id]});
  return slots===null?s:apply(s,a,{id:'answer',type:'answerAvailability',entityId:'req-a',expectedRevision:0,status,slots});
};
const slot=(start,end)=>({start:t(start),end:t(end)});
const indicator=(s,key='req-a',actor=owner)=>D.planningIndicators(s,actor,'shift-a',key,roster);
const needs=(start,end,minimum=1)=>[{...slot(start,end),minimum}];
const coverage=(s,n,actor=owner)=>D.coverage(s,actor,n,roster);
const series=(s=D.empty(),over={},actor=admin)=>apply(s,actor,{id:'series-cmd',type:'createWeeklySeries',entityId:'series-a',personId:a.id,start:t('09:30'),end:t('13:00'),mode:'agreed',count:3,skip:[],...over});
test('pending time change preserves original confirmation until staff accepts',()=>{
  const original=shift(),s=change(original);
  assert.equal(s.shifts[0].status,'confirmed');assert.equal(s.shifts[1].status,'proposed');
  assert.equal(D.upcoming(s,owner,now,roster).next[0].id,'shift-a');
  err(()=>change(s,{id:'another',replacementId:'shift-c'}),'CHANGE_PENDING');
  err(()=>cancel(s),'CHANGE_PENDING');
  const next=respond(s);
  assert.equal(next.shifts[0].status,'cancelled');assert.equal(next.shifts[0].replacedBy,'shift-b');
  assert.equal(next.shifts[1].status,'confirmed');assert.equal(next.shifts[1].supersedes,'shift-a');
  assert.equal(next.shifts[1].confirmation.actorId,a.id);
  assert.equal(next.journal.at(-1).originalBefore.status,'confirmed');
  assert.equal(original.shifts[0].status,'confirmed');
});
test('replacement proposed to different staff, only recipient can confirm, no other identity exposed',()=>{
  const s=change(shift(),{personId:b.id});
  const v=D.view(s,b,roster);
  assert.equal(v.shifts.length,1);assert.equal(v.shifts[0].changeProposal,true);
  assert.equal(JSON.stringify(v).includes(a.id),false);
  err(()=>respond(s,a),'FORBIDDEN');err(()=>respond(s,owner),'FORBIDDEN');
  const n=respond(s,b);assert.equal(n.shifts[1].personId,b.id);assert.equal(n.shifts[0].status,'cancelled');
});
test('declining or withdrawing change preserves original and frees proposed interval',()=>{
  const s=change(shift()),declined=respond(s,a,{accept:false});
  assert.equal(declined.shifts[0].status,'confirmed');
  assert.equal(declined.shifts[1].status,'declined');
  assert.equal(change(declined,{id:'new-change',replacementId:'shift-c'}).shifts.length,3);
  const withdrawn=cancel(s,{entityId:'shift-b'});
  assert.equal(withdrawn.shifts[0].status,'confirmed');
  assert.equal(cancel(withdrawn,{id:'cancel-original'}).shifts[0].status,'cancelled');
});
test('pending change cannot overwrite fresh original activity or changed revision',()=>{
  const s=change(shift());
  const punched=apply(s,a,{id:'punch',type:'clockIn',entityId:'shift-a',expectedRevision:1},at('09:00'));
  err(()=>respond(punched),'STALE_CHANGE');
  const impeded=apply(s,a,{id:'imp',type:'reportImpediment',entityId:'shift-a',expectedRevision:1,reason:'synthetic'});
  err(()=>respond(impeded),'STALE_CHANGE');
  err(()=>respond(s,a,{},at('09:30')),'CHANGE_ALREADY_STARTED');
  err(()=>change(shift(),{},owner,at('09:30')),'CHANGE_ALREADY_STARTED');
});
test('change checks conflict with other shifts and refuses staff mutation or identical interval',()=>{
  const s=shift(shift(),{id:'other',entityId:'other',start:t('13:00'),end:t('15:00')});
  err(()=>change(s),'SHIFT_OVERLAP');
  err(()=>change(shift(),{},a),'FORBIDDEN');
  err(()=>change(shift(),{start:t('09:30'),end:t('13:00')}),'NO_CHANGE');
});
test('availability full across adjacent free slots, partial and outside',()=>{
  const s=shift();
  assert.equal(indicator(request(s,[slot('09:30','11:00'),slot('11:00','13:00')])).availability,'full');
  assert.equal(indicator(request(s,[slot('09:30','11:00'),slot('11:30','13:00')])).availability,'partial');
  assert.equal(indicator(request(s,[slot('13:00','15:00')])).availability,'outside');
  assert.equal(indicator(request(s,[],'unavailable')).availability,'outside');
});
test('no response, cancelled request or no selected request is unknown',()=>{
  const s=shift(),r=request(s,null);
  assert.equal(indicator(s,null).availability,'unknown');assert.equal(indicator(r).availability,'unknown');
  const answered=request(s,[slot('09:00','14:00')]);
  const cancelled=apply(answered,owner,{id:'close',type:'closeAvailability',entityId:'req-a',expectedRevision:2,cancel:true});
  assert.equal(indicator(cancelled).availability,'unknown');
  err(()=>indicator(answered,'req-a',a),'FORBIDDEN');
});
test('simultaneous confirmed other staff shown only to managers with intersection',()=>{
  const s=shift(shift(),{id:'other',entityId:'other',personId:b.id,start:t('11:00'),end:t('14:00')});
  assert.deepEqual(indicator(s,null).concurrent,[{shiftId:'other',personId:b.id,start:at('11:00'),end:at('13:00'),impediment:false}]);
  assert.equal(D.view(s,a,roster).shifts.length,1);
});
test('coverage reports only explicit needs and merges gaps with equal headcount',()=>{
  const s=shift();
  assert.deepEqual(coverage(s,[]),[]);
  assert.deepEqual(coverage(s,needs('09:00','14:00'))[0].gaps,[
    {start:at('09:00'),end:at('09:30'),count:0,missing:1},
    {start:at('13:00'),end:at('14:00'),count:0,missing:1}
  ]);
  assert.deepEqual(coverage(s,needs('09:30','13:00'))[0].gaps,[]);
  err(()=>coverage(s,needs('09:00','14:00'),a),'FORBIDDEN');
  err(()=>coverage(s,needs('09:00','14:00',0)),'INVALID_COVERAGE');
});
test('coverage counts distinct confirmed staff, excludes proposed, impeded and no-service',()=>{
  const base=shift(),s=shift(base,{id:'other',entityId:'other',personId:b.id,start:t('11:00'),end:t('13:00')});
  assert.deepEqual(coverage(s,needs('09:30','13:00',2))[0].gaps,[{start:at('09:30'),end:at('11:00'),count:1,missing:1}]);
  const proposed=shift(base,{id:'other',entityId:'other',personId:b.id,mode:'proposed'});
  assert.equal(coverage(proposed,needs('09:30','13:00',2))[0].gaps[0].missing,1);
  const imp=apply(base,a,{id:'imp',type:'reportImpediment',entityId:'shift-a',expectedRevision:1,reason:'synthetic'});
  assert.equal(coverage(imp,needs('09:30','13:00'))[0].gaps[0].count,0);
  const closed=apply(base,owner,{id:'no',type:'resolveNoService',entityId:'shift-a',expectedRevision:1,reason:'synthetic'},at('14:00'));
  assert.equal(coverage(closed,needs('09:30','13:00'))[0].gaps[0].count,0);
});
test('weekly recurrence preserves local clock across spring DST, supports overnight',()=>{
  const p=D.weeklyPreview('2027-03-21T09:00+01:00','2027-03-21T13:00+01:00',3);
  assert.deepEqual(p.map(x=>x.startLocal),['2027-03-21T09:00+01:00','2027-03-28T09:00+02:00','2027-04-04T09:00+02:00']);
  const night=D.weeklyPreview('2027-03-20T22:00+01:00','2027-03-21T06:00+01:00',2);
  assert.equal((night[1].end-night[1].start)/3600000,7);
});
test('nonexistent spring occurrence requires explicit skip; autumn overlap explicit offset',()=>{
  err(()=>D.weeklyPreview('2027-03-21T02:30+01:00','2027-03-21T04:00+01:00',2),'NONEXISTENT_SERIES_TIME');
  assert.equal(D.weeklyPreview('2027-03-21T02:30+01:00','2027-03-21T04:00+01:00',2,[1]).length,1);
  err(()=>D.weeklyPreview('2027-10-24T02:30+02:00','2027-10-24T04:00+02:00',2),'AMBIGUOUS_SERIES_TIME');
  const p=D.weeklyPreview('2027-10-24T02:30+02:00','2027-10-24T04:00+02:00',2,[],[{index:1,startOffset:'+01:00'}]);
  assert.equal(p[1].startLocal,'2027-10-31T02:30+01:00');
});
test('weekly creation atomic, stable IDs, skipped occurrence and replay',()=>{
  const s=series(D.empty(),{skip:[1]});
  assert.deepEqual(s.shifts.map(x=>x.id),['series-a-0','series-a-2']);
  assert.ok(s.shifts.every(x=>x.seriesId==='series-a'&&x.status==='confirmed'));
  assert.equal(series(s,{skip:[1]}).version,s.version);
  err(()=>series(s,{id:'new'}),'DUPLICATE_SERIES');
  const busy=shift(D.empty(),{start:t('10:00','2026-12-23'),end:t('11:00','2026-12-23')});
  err(()=>series(busy),'SHIFT_OVERLAP');assert.equal(busy.shifts.length,1);
  err(()=>series(D.empty(),{},a),'FORBIDDEN');
});
test('series occurrence may be proposed individually and cancelled independently',()=>{
  const s=series(D.empty(),{mode:'proposed'});
  const next=respond(s,a,{entityId:'series-a-0'});
  assert.equal(next.shifts[0].status,'confirmed');assert.equal(next.shifts[1].status,'proposed');
  const c=cancel(next,{entityId:'series-a-1'});
  assert.equal(c.shifts[1].status,'cancelled');assert.equal(c.shifts[2].status,'proposed');
  err(()=>D.weeklyPreview(t('09:00'),t('13:00'),53),'INVALID_SERIES_COUNT');
  err(()=>D.weeklyPreview(t('09:00'),t('13:00'),1,[0]),'EMPTY_SERIES');
});
