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

const punch=(s,actor,type,clock,over={})=>cmd(s,actor,{
  id:type+'-cmd',type,entityId:'shift-a',expectedRevision:s.shifts[0].revision,...over
},clock);
const at=(h)=>D.instant(t(h));
const verified=(s,actor,over={},ev={})=>{
  const c={id:'link-cmd',type:'linkPerformance',entityId:'shift-a',
    expectedRevision:s.shifts[0].revision,performanceId:'perf-a',...over};
  return D.recordVerifiedPerformance(s,actor,c,at('13:00'),roster,{
    id:c.performanceId,shiftId:c.entityId,personId:a.id,
    status:c.type==='voidPerformanceLink'?'annulled':'registered',...ev});
};
test('clock in/out stores trusted raw timestamps and leaves accounting untouched',()=>{
  const s=shift(),inAt=at('09:30')+12000,outAt=at('10:42')+23000;
  const r=punch(s,a,'clockIn',inAt).state;
  assert.equal(D.view(r,a,roster).shifts[0].attendance.status,'clockedIn');
  const next=punch(r,a,'clockOut',outAt).state;
  const draft=D.performanceDraft(next,a,'shift-a',roster);
  assert.equal(draft.clockInAt,inAt);assert.equal(draft.clockOutAt,outAt);
  assert.equal((draft.proposedEnd-draft.proposedStart)/60000,72);
  assert.equal(draft.requiresTimeCorrection,false);
  assert.equal(next.shifts[0].performance,undefined);
  assert.equal(D.view(next,a,roster).shifts[0].attendance.status,'draftRequired');
  assert.equal(s.shifts[0].attendance,undefined);
});
test('forgotten entry can open draft but does not invent planned start',()=>{
  const s=punch(shift(),a,'clockOut',at('10:42')).state;
  const draft=D.performanceDraft(s,a,'shift-a',roster);
  assert.equal(draft.proposedStart,null);assert.equal(draft.missingStart,true);
  assert.equal(draft.requiresTimeCorrection,true);
  err(()=>punch(s,a,'clockIn',at('11:00')),'ALREADY_CLOCKED');
});
test('same minute punches require correction; backwards clock blocked',()=>{
  const s=punch(shift(),a,'clockIn',at('09:30')+1000).state;
  err(()=>punch(s,a,'clockOut',at('09:30')),'INVALID_CLOCK_ORDER');
  const next=punch(s,a,'clockOut',at('09:30')+2000).state;
  assert.equal(D.performanceDraft(next,a,'shift-a',roster).requiresTimeCorrection,true);
});
test('punch authorization, revision and confirmed shift gate',()=>{
  const s=shift();
  err(()=>punch(s,b,'clockIn',at('09:30')),'FORBIDDEN');
  err(()=>punch(s,admin,'clockIn',at('09:30')),'FORBIDDEN');
  err(()=>punch(s,a,'clockIn',at('09:30'),{expectedRevision:0}),'STALE_REVISION');
  err(()=>punch(s,a,'clockIn',at('09:30'),{clockAt:at('09:29')}),'INVALID_COMMAND_FIELDS');
  err(()=>punch(shift(D.empty(),admin,{mode:'proposed'}),a,'clockIn',at('09:30')),'INVALID_TRANSITION');
  err(()=>D.performanceDraft(s,a,'shift-a',roster),'CLOCK_OUT_REQUIRED');
});
test('punch replay is safe; distinct double click cannot overwrite timestamp',()=>{
  const s=shift(),r=punch(s,a,'clockIn',at('09:30'));
  const replay=punch(r.state,a,'clockIn',at('09:31'),{expectedRevision:1});
  assert.equal(replay.replayed,true);assert.equal(replay.state.version,r.state.version);
  assert.equal(replay.state.shifts[0].attendance.inAt,at('09:30'));
  err(()=>punch(r.state,a,'clockIn',at('09:31'),{id:'another-punch'}),'ALREADY_CLOCKED');
});
test('punch survives overnight, actual timestamps separate from planned',()=>{
  const s=shift(D.empty(),admin,{start:t('22:00'),end:t('06:00','2026-12-17')});
  const first=D.instant(t('21:58')),last=D.instant(t('06:07','2026-12-17'));
  const next=punch(punch(s,a,'clockIn',first).state,a,'clockOut',last).state;
  const draft=D.performanceDraft(next,a,'shift-a',roster);
  assert.equal((draft.proposedEnd-draft.proposedStart)/60000,489);
  assert.equal(next.shifts[0].start,D.instant(t('22:00')));
});
test('existing form save must be independently verified by trusted adapter',()=>{
  const s=punch(shift(),a,'clockOut',at('10:42')).state;
  const c={id:'link-cmd',type:'linkPerformance',entityId:'shift-a',expectedRevision:2,performanceId:'perf-a'};
  err(()=>cmd(s,a,c),'VERIFIED_PERFORMANCE_REQUIRED');
  err(()=>verified(s,a,{}, {status:'pending'}),'INVALID_PERFORMANCE_EVIDENCE');
  err(()=>verified(s,a,{}, {personId:b.id}),'INVALID_PERFORMANCE_EVIDENCE');
  err(()=>verified(s,a,{}, {shiftId:'other-shift'}),'INVALID_PERFORMANCE_EVIDENCE');
  err(()=>verified(s,b),'FORBIDDEN');
  const next=verified(s,a).state;
  assert.deepEqual(next.shifts[0].performance,{id:'perf-a',status:'registered'});
  assert.equal(D.view(next,a,roster).shifts[0].attendance.status,'registered');
  err(()=>D.performanceDraft(next,a,'shift-a',roster),'PERFORMANCE_ALREADY_LINKED');
});
test('manual manager registration can link without punches and does not invent them',()=>{
  const s=verified(shift(),owner).state;
  assert.equal(s.shifts[0].attendance,undefined);
  assert.equal(D.view(s,a,roster).shifts[0].attendance.status,'registered');
  err(()=>punch(s,a,'clockIn',at('09:30')),'PERFORMANCE_ALREADY_LINKED');
  err(()=>verified(s,admin,{id:'link-b',performanceId:'perf-b'}),'PERFORMANCE_ALREADY_LINKED');
});
test('performance link idempotency and unique across shifts',()=>{
  const s=verified(shift(),admin).state;
  const replay=verified(s,admin,{expectedRevision:1});
  assert.equal(replay.replayed,true);assert.equal(replay.state.version,s.version);
  const two=shift(s,admin,{id:'second-shift',entityId:'shift-b',start:t('11:00'),end:t('12:00')});
  err(()=>verified(two,admin,{id:'another-link',entityId:'shift-b',expectedRevision:1}),'PERFORMANCE_ID_ALREADY_USED');
});
test('annulled performance preserves schedule and requires review; replacement link retains history',()=>{
  const s=verified(shift(),admin).state;
  const voided=verified(s,admin,{id:'void',type:'voidPerformanceLink'}).state;
  assert.equal(voided.shifts[0].status,'confirmed');
  assert.equal(D.view(voided,a,roster).shifts[0].attendance.status,'reviewRequired');
  err(()=>verified(voided,admin,{id:'reuse'}),'PERFORMANCE_ID_ALREADY_USED');
  const next=verified(voided,owner,{id:'corrected',performanceId:'perf-b'}).state;
  assert.deepEqual(next.shifts[0].performanceHistory,[{id:'perf-a',status:'annulled'}]);
  assert.equal(next.shifts[0].performance.id,'perf-b');
  err(()=>verified(next,admin,{id:'bad-void',type:'voidPerformanceLink',performanceId:'perf-a'}),'PERFORMANCE_LINK_MISMATCH');
});
test('cancel and replace do not discard attendance or linked performance',()=>{
  const s=punch(shift(),a,'clockIn',at('09:30')).state;
  const cancel={id:'cancel-punch',type:'cancelShift',entityId:'shift-a',expectedRevision:2,reason:'synthetic'};
  err(()=>cmd(s,admin,cancel),'ATTENDANCE_REVIEW_REQUIRED');
  const replace={id:'replace-punch',type:'replaceAgreedShift',entityId:'shift-a',expectedRevision:2,
    replacementId:'shift-b',personId:b.id,start:t('09:30'),end:t('10:42'),reason:'synthetic'};
  err(()=>cmd(s,owner,replace),'ATTENDANCE_REVIEW_REQUIRED');
  err(()=>cmd(verified(shift(),admin).state,owner,cancel),'ATTENDANCE_REVIEW_REQUIRED');
});
test('staff cannot see others attendance or draft',()=>{
  const s=punch(shift(),a,'clockOut',at('10:42')).state;
  assert.equal(D.view(s,b,roster).shifts.length,0);
  err(()=>D.performanceDraft(s,b,'shift-a',roster),'FORBIDDEN');
});

test('missing entrance declaration is explicit, manager decides, raw punch stays immutable',()=>{
 const end=D.instant(t('10:42')),late=end+60000;
 const original=cmd(shift(),a,{id:'miss-out',type:'clockOut',entityId:'shift-a',expectedRevision:1},end).state;
 const request={id:'missing-declare',type:'requestAttendanceCorrection',entityId:'shift-a',expectedRevision:2,start:t('09:30'),end:t('10:42'),reason:'Timbratura dimenticata'};
 err(()=>cmd(original,b,request,late),'FORBIDDEN');
 err(()=>cmd(original,admin,request,late),'FORBIDDEN');
 err(()=>cmd(original,a,{...request,end:t('10:41')},late),'INVALID_CLOCK_ORDER');
 const pending=cmd(original,a,request,late).state;
 assert.equal(D.attendanceView(pending.shifts[0]).reviewReason,'attendanceCorrectionPending');
 assert.deepEqual(pending.shifts[0].attendance,original.shifts[0].attendance);
 err(()=>D.performanceDraft(pending,a,'shift-a',roster),'ATTENDANCE_REVIEW_REQUIRED');
 const approve={id:'missing-approve',type:'decideAttendanceCorrection',entityId:'shift-a',expectedRevision:3,accept:true};
 err(()=>cmd(pending,a,approve,late),'FORBIDDEN');
 err(()=>cmd(pending,owner,{...approve,expectedRevision:2},late),'STALE_REVISION');
 const approved=cmd(pending,owner,approve,late).state;
 const draft=D.performanceDraft(approved,a,'shift-a',roster);
 assert.equal(draft.approvedCorrection,true);assert.equal(draft.proposedStart,D.instant(t('09:30')));
 assert.equal(draft.proposedEnd,end);assert.equal(draft.clockInAt,null);
 assert.deepEqual(approved.shifts[0].attendance,original.shifts[0].attendance);
 assert.equal(D.view(approved,b,roster).shifts.length,0);
 assert.equal(cmd(approved,owner,approve,late).replayed,true);
 err(()=>cmd(approved,owner,{id:'close-corrected',type:'resolveNoService',entityId:'shift-a',expectedRevision:4,reason:'x'},late),'ATTENDANCE_REVIEW_REQUIRED');
 const revoked=cmd(approved,owner,{...approve,id:'revoke-correction',expectedRevision:4,accept:false,reason:'Orario da ricontrollare'},late).state;
 assert.equal(revoked.shifts[0].attendanceCorrection.status,'rejected');assert.equal(revoked.journal.at(-1).previous.attendanceCorrection.status,'approved');
 assert.equal(cmd(revoked,a,{...request,id:'request-again',expectedRevision:5},late).state.shifts[0].attendanceCorrection.status,'pending');
});
test('forgotten exit and both punches missing require past explicit interval; never overwrite a real punch',()=>{
 const s=shift(),end=D.instant(t('10:42')),late=end+60000;
 const entry=cmd(s,a,{id:'only-in',type:'clockIn',entityId:'shift-a',expectedRevision:1},D.instant(t('09:30'))+27000).state;
 const req={id:'exit-declare',type:'requestAttendanceCorrection',entityId:'shift-a',expectedRevision:2,start:t('09:30'),end:t('10:42'),reason:'Uscita dimenticata'};
 err(()=>cmd(entry,a,req,end-1),'ATTENDANCE_REVIEW_REQUIRED');
 err(()=>cmd(entry,a,{...req,start:t('09:31')},late),'INVALID_CLOCK_ORDER');
 err(()=>cmd(entry,a,{...req,end:t('11:00')},late),'INVALID_CLOCK_ORDER');
 const pending=cmd(entry,a,req,late).state;
 err(()=>cmd(pending,a,{id:'late-punch',type:'clockOut',entityId:'shift-a',expectedRevision:3},late),'ATTENDANCE_REVIEW_REQUIRED');
 const approved=cmd(pending,admin,{id:'approve-exit',type:'decideAttendanceCorrection',entityId:'shift-a',expectedRevision:3,accept:true},late).state;
 assert.equal(D.performanceDraft(approved,a,'shift-a',roster).clockOutAt,null);
 assert.equal(D.performanceDraft(approved,a,'shift-a',roster).proposedEnd,end);
 assert.equal(approved.shifts[0].attendance.inAt,entry.shifts[0].attendance.inAt);
 const both=cmd(s,a,{...req,id:'both-declare',expectedRevision:1},late).state;
 assert.equal(both.shifts[0].attendance,undefined);
 assert.equal(both.shifts[0].attendanceCorrection.status,'pending');
});
test('correction approval rejects overlap with another approved interval and rejects forged manual evidence',()=>{
 const end=D.instant(t('10:42')),late=end+3600000;
 const req={id:'c1',type:'requestAttendanceCorrection',entityId:'shift-a',expectedRevision:1,start:t('09:30'),end:t('10:42'),reason:'Prova'};
 const s=cmd(shift(),a,req,late).state;
 const approve={id:'a1',type:'decideAttendanceCorrection',entityId:'shift-a',expectedRevision:2,accept:true};
 const approved=cmd(s,admin,approve,late).state;
 const other=cmd(approved,admin,{id:'create-other',type:'createShift',entityId:'other-shift',personId:a.id,start:t('11:00'),end:t('11:30'),mode:'agreed'},late).state;
 const pending=cmd(other,a,{...req,id:'c2',entityId:'other-shift',start:t('10:00'),end:t('11:30')},late).state;
 err(()=>cmd(pending,admin,{...approve,id:'a2',entityId:'other-shift'},late),'SHIFT_OVERLAP');
 const link={id:'link-false',type:'linkPerformance',entityId:'shift-a',expectedRevision:3,performanceId:'test-perf'};
 err(()=>D.recordVerifiedPerformance(approved,admin,link,late,roster,{id:'test-perf',shiftId:'shift-a',personId:a.id,status:'registered',origin:'explicitManualAssociation'}),'INVALID_PERFORMANCE_EVIDENCE');
});
