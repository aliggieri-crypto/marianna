'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const D=require('./domain');
const roster=['staff-a','staff-b'];
const admin={id:'manager-a',role:'admin'}, owner={id:'owner-a',role:'owner'},
  a={id:'staff-a',role:'staff'}, b={id:'staff-b',role:'staff'};
const now=Date.parse('2026-12-15T07:00:00Z');
const t=(h,date='2026-12-16')=>date+'T'+h+'+01:00';
const cmd=(s,actor,c,clock=now)=>D.apply(s,actor,c,clock,roster);
const err=(fn,code)=>assert.throws(fn,e=>e.code===code);
const shift=(s=D.empty(),actor=admin,over={})=>cmd(s,actor,{
  id:'cmd-shift',type:'createShift',entityId:'shift-a',personId:a.id,start:t('09:30'),end:t('10:42'),mode:'agreed',...over
}).state;
const req=(s=D.empty(),actor=owner,over={})=>cmd(s,actor,{
  id:'cmd-request',type:'openAvailability',entityId:'request-a',from:'2026-12-16',to:'2026-12-17',recipients:[a.id,b.id],...over
}).state;
const answer=(s,actor=a,over={})=>cmd(s,actor,{
  id:'cmd-answer',type:'answerAvailability',entityId:'request-a',expectedRevision:0,status:'available',
  slots:[{start:t('09:30'),end:t('10:42')},{start:t('16:00'),end:t('19:00')}],...over
}).state;
const response=(s,actor,over={})=>cmd(s,actor,{
  id:'cmd-response',type:'respondShift',entityId:'shift-a',expectedRevision:1,accept:true,...over
}).state;
test('exact elapsed minutes, not rounding',()=>{
  const x=D.interval(t('09:30'),t('10:42')); assert.equal((x.end-x.start)/60000,72);
});
test('overnight and half-open intervals',()=>{
  const x=D.interval(t('22:00'),t('06:00','2026-12-17'));
  assert.equal((x.end-x.start)/3600000,8);
  assert.equal(D.overlaps(x,D.interval(t('06:00','2026-12-17'),t('08:00','2026-12-17'))),false);
});
test('Rome DST spring gap and offset mismatch rejected',()=>{
  err(()=>D.instant('2027-03-28T02:30+01:00'),'INVALID_LOCAL_TIME');
  err(()=>D.instant('2026-12-16T09:30+02:00'),'INVALID_LOCAL_TIME');
});
test('Rome DST autumn repeated hour disambiguated',()=>{
  assert.equal((D.instant('2027-10-31T02:30+01:00')-D.instant('2027-10-31T02:30+02:00'))/3600000,1);
});
test('invalid date, time and reversed range rejected',()=>{
  err(()=>D.instant('2026-02-30T09:00+01:00'),'INVALID_DATE');
  err(()=>D.instant('2026-12-16T90:30+01:00'),'INVALID_TIME');
  err(()=>D.interval(t('10:42'),t('09:30')),'INVALID_INTERVAL');
});
test('owner can request multiple recipients, staff cannot',()=>{
  const s=req(); assert.equal(s.requests[0].responses.length,2);
  assert.ok(s.requests[0].responses.every(x=>x.status==='pending'));
  err(()=>req(D.empty(),a),'FORBIDDEN');
});
test('free multiple slots and independent answer revisions',()=>{
  const s=req(),s1=answer(s),s2=answer(s1,b,{id:'cmd-b',status:'unavailable',slots:[]});
  assert.equal(s.requests[0].responses[0].status,'pending');
  assert.equal(s2.requests[0].responses[0].slots.length,2);
  assert.equal(s2.requests[0].responses[1].status,'unavailable');
  assert.equal(s2.requests[0].revision,3);
  assert.equal(s2.journal.length,3);
});
test('invalid availability and wrong recipients blocked',()=>{
  const s=req(D.empty(),owner,{recipients:[a.id]});
  err(()=>answer(s,b),'FORBIDDEN');
  err(()=>answer(s,a,{slots:[]}),'INVALID_RESPONSE');
  err(()=>answer(s,a,{slots:[{start:t('09:00','2026-12-15'),end:t('10:00','2026-12-15')}]}),'OUTSIDE_PERIOD');
  err(()=>answer(s,a,{slots:[{start:t('09:00'),end:t('11:00')},{start:t('10:00'),end:t('12:00')}]}),'AVAILABILITY_OVERLAP');
});
test('changing availability does not cancel agreed shifts',()=>{
  const s=answer(req(shift()));
  const s2=answer(s,a,{id:'change-answer',expectedRevision:1,status:'unavailable',slots:[]});
  assert.equal(s2.requests[0].responses[0].status,'unavailable');
  assert.equal(s2.shifts[0].status,'confirmed');
  err(()=>answer(s2,a,{id:'stale-answer'}),'STALE_REVISION');
});
test('closed request and elapsed deadline reject answers',()=>{
  const s=req(D.empty(),owner,{deadline:t('08:01','2026-12-15')});
  err(()=>cmd(s,a,{id:'late',type:'answerAvailability',entityId:'request-a',expectedRevision:0,status:'unavailable',slots:[]},now+120000),'REQUEST_CLOSED');
  const closed=cmd(req(),admin,{id:'close',type:'closeAvailability',entityId:'request-a',expectedRevision:1,cancel:false}).state;
  err(()=>answer(closed),'REQUEST_CLOSED');
});
test('recorded verbal agreement confirmed by manager, not attributed to staff',()=>{
  const s=shift(); assert.equal(s.shifts[0].status,'confirmed');
  assert.equal(s.shifts[0].confirmation.mode,'recordedAgreement');
  assert.equal(s.shifts[0].confirmation.actorId,admin.id);
  err(()=>shift(D.empty(),a),'FORBIDDEN');
});
test('manager proposal confirmed only by its recipient',()=>{
  const s=shift(D.empty(),owner,{mode:'proposed'});
  err(()=>response(s,b),'FORBIDDEN');err(()=>response(s,admin),'FORBIDDEN');
  const s2=response(s,a);assert.equal(s2.shifts[0].status,'confirmed');
  assert.equal(s2.shifts[0].confirmation.actorId,a.id);
});
test('staff proposal confirmed only by manager',()=>{
  const s=shift(D.empty(),a,{mode:'proposed'});
  err(()=>response(s,a),'FORBIDDEN');
  assert.equal(response(s,owner).shifts[0].status,'confirmed');
  err(()=>shift(D.empty(),a,{personId:b.id,mode:'proposed'}),'FORBIDDEN');
});
test('declining a proposal releases interval',()=>{
  const s=response(shift(D.empty(),admin,{mode:'proposed'}),a,{accept:false});
  assert.equal(s.shifts[0].status,'declined');
  assert.equal(shift(s,admin,{id:'new',entityId:'shift-new'}).shifts.length,2);
});
test('same-person overlap blocked, adjacency and different people allowed',()=>{
  const s=shift();
  err(()=>shift(s,admin,{id:'conflict',entityId:'shift-b',start:t('10:00'),end:t('11:00')}),'SHIFT_OVERLAP');
  assert.equal(shift(s,admin,{id:'next',entityId:'shift-b',start:t('10:42'),end:t('12:00')}).shifts.length,2);
  assert.equal(shift(s,admin,{id:'other',entityId:'shift-b',personId:b.id}).shifts.length,2);
});
test('impediment preserves confirmed shift and revision',()=>{
  const s=shift(),c={id:'imp',type:'reportImpediment',entityId:'shift-a',expectedRevision:1,reason:'synthetic',alternative:{start:t('14:00'),end:t('15:00')}};
  err(()=>cmd(s,b,c),'FORBIDDEN');
  const next=cmd(s,a,c).state;
  assert.equal(next.shifts[0].status,'confirmed');assert.equal(next.shifts[0].revision,2);
  assert.equal(next.shifts[0].impediment.alternative.start,D.instant(t('14:00')));
  err(()=>cmd(next,a,{...c,id:'imp-stale'}),'STALE_REVISION');
});
test('manager cancels and preserves original record',()=>{
  const s=shift(),c={id:'cancel',type:'cancelShift',entityId:'shift-a',expectedRevision:1,reason:'synthetic'};
  err(()=>cmd(s,a,c),'FORBIDDEN');
  const next=cmd(s,owner,c).state;
  assert.equal(next.shifts[0].status,'cancelled');
  assert.equal(next.journal.at(-1).previous.status,'confirmed');
  assert.equal(shift(next,admin,{id:'reuse',entityId:'shift-new'}).shifts.length,2);
});
test('agreed replacement atomic with linked history and fresh confirmation',()=>{
  const s=shift(),c={id:'replace',type:'replaceAgreedShift',entityId:'shift-a',expectedRevision:1,replacementId:'shift-b',personId:b.id,start:t('09:30'),end:t('10:42'),reason:'synthetic'};
  const next=cmd(s,owner,c).state;
  assert.equal(next.shifts[0].replacedBy,'shift-b');assert.equal(next.shifts[0].status,'cancelled');
  assert.equal(next.shifts[1].supersedes,'shift-a');assert.equal(next.shifts[1].confirmation.actorId,owner.id);
  assert.equal(s.shifts[0].status,'confirmed');
  const busy=shift(s,admin,{id:'busy',entityId:'busy',personId:b.id});
  err(()=>cmd(busy,owner,c),'SHIFT_OVERLAP');assert.equal(busy.shifts[0].status,'confirmed');
});
test('duplicate command exactly replayed and changed actor/payload rejected',()=>{
  const c={id:'one',type:'createShift',entityId:'shift-a',personId:a.id,start:t('09:30'),end:t('10:42'),mode:'agreed'};
  const initial=D.empty(),r=cmd(initial,admin,c),repeat=cmd(r.state,admin,{...c});
  assert.equal(repeat.replayed,true);assert.equal(repeat.state.version,1);assert.equal(repeat.state.journal.length,1);
  assert.deepEqual(repeat.result,r.result);assert.equal(initial.version,0);
  err(()=>cmd(r.state,owner,c),'COMMAND_ID_CONFLICT');err(()=>cmd(r.state,admin,{...c,end:t('11:00')}),'COMMAND_ID_CONFLICT');
  err(()=>cmd(r.state,admin,{...c,id:'two'}),'DUPLICATE_ID');
});
test('staff projection excludes other responses, other shifts, receipts and journal',()=>{
  let s=answer(req(shift()));
  s=answer(s,b,{id:'answer-b',status:'unavailable',slots:[]});
  s=shift(s,admin,{id:'shift-b-cmd',entityId:'shift-b',personId:b.id});
  const v=D.view(s,a,roster);
  assert.equal(v.shifts.length,1);assert.equal(v.requests[0].response.personId,a.id);
  assert.equal(JSON.stringify(v).includes(b.id),false);
  assert.equal(v.receipts,undefined);assert.equal(v.journal,undefined);
  assert.equal(D.view(s,owner,roster).shifts.length,2);
  err(()=>D.view(s,a,[b.id]),'FORBIDDEN');
});
test('upcoming distinguishes scheduled now from actual presence, and filters by role',()=>{
  const s=shift(shift(),admin,{id:'next',entityId:'next',personId:b.id,start:t('11:00'),end:t('12:00')});
  const at=D.instant(t('10:00'));
  assert.equal(D.upcoming(s,owner,at,roster).scheduledNow[0].id,'shift-a');
  assert.equal(D.upcoming(s,owner,at,roster).next[0].id,'next');
  assert.equal(D.upcoming(s,a,at,roster).next.length,0);
  assert.equal(D.upcoming(s,owner,D.instant(t('10:42')),roster).scheduledNow.length,0);
});
test('unknown actor, person and extra untrusted payload fields rejected',()=>{
  err(()=>shift(D.empty(),{role:'staff',id:'inactive'}),'FORBIDDEN');
  err(()=>shift(D.empty(),admin,{personId:'missing'}),'UNKNOWN_STAFF');
  err(()=>shift(D.empty(),admin,{actorRole:'owner'}),'INVALID_COMMAND_FIELDS');
});
