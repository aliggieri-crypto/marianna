'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const D=require('./domain');
const roster=['staff-a','staff-b'],a={id:'staff-a',role:'staff'},owner={id:'owner-a',role:'owner'},admin={id:'manager-a',role:'admin'};
const adminIds=[admin.id,'manager-b'];
const now=Date.parse('2026-12-15T07:00:00Z'),t=(h,date='2026-12-16')=>date+'T'+h+'+01:00',at=h=>D.instant(t(h));
const cfg={reminderMinutes:60,graceMinutes:30,activeFrom:now};
const apply=(s,actor,c,clock=now)=>D.apply(s,actor,c,clock,roster).state;
const shift=(over={})=>apply(D.empty(),admin,{id:'create',type:'createShift',entityId:'shift-a',personId:a.id,start:t('09:30'),end:t('10:42'),mode:'agreed',...over});
const punch=(s,type,clock)=>apply(s,a,{id:type,type,entityId:'shift-a',expectedRevision:s.shifts[0].revision},clock);
const plan=(s,clock,config=cfg,recipients=adminIds,people=roster)=>D.notificationPlan(s,clock,config,recipients,people);
const err=(fn,code)=>assert.throws(fn,e=>e.code===code);
const verified=(s,type='linkPerformance')=>D.recordVerifiedPerformance(s,owner,{id:type,type,entityId:'shift-a',expectedRevision:s.shifts[0].revision,performanceId:'perf-a'},at('13:00'),roster,{id:'perf-a',shiftId:'shift-a',personId:a.id,status:type==='linkPerformance'?'registered':'annulled'}).state;
const close=(s,actor=owner,over={})=>apply(s,actor,{id:'close',type:'resolveNoService',entityId:'shift-a',expectedRevision:s.shifts[0].revision,reason:'synthetic review',...over},at('12:00'));
test('reminder begins at exact 60-minute boundary; staff only',()=>{
  const s=shift();assert.equal(plan(s,at('08:30')-1).candidates.length,0);
  const p=plan(s,at('08:30'));assert.equal(p.candidates.length,2);
  assert.ok(p.candidates.every(x=>x.kind==='reminder'&&x.recipientId===a.id));
  assert.deepEqual(p.candidates.map(x=>x.channel),['email','portal']);
  assert.equal(plan(s,at('09:30')).candidates.length,0);
  assert.equal(plan(s,at('08:30'),{...cfg,reminderMinutes:0}).candidates.length,0);
  assert.equal(plan(s,at('08:30'),cfg,adminIds,['staff-b']).candidates.length,0);
});
test('reminder suppressed for early entry, impediment, proposed or cancelled shift',()=>{
  const s=shift();assert.equal(plan(punch(s,'clockIn',at('08:45')),at('08:46')).candidates.length,0);
  const imp=apply(s,a,{id:'imp',type:'reportImpediment',entityId:'shift-a',expectedRevision:1,reason:'synthetic'});
  assert.equal(plan(imp,at('08:45')).candidates.length,0);
  const p=shift({mode:'proposed'});assert.equal(plan(p,at('08:45')).candidates.length,0);
  assert.equal(plan(p,at('11:12')).candidates.length,0);
  const c=apply(s,admin,{id:'cancel',type:'cancelShift',entityId:'shift-a',expectedRevision:1,reason:'synthetic'});
  assert.equal(plan(c,at('11:12')).candidates.length,0);
});
test('exact end plus grace; separate recipient/channel keys',()=>{
  const s=shift();assert.equal(plan(s,at('11:12')-1).candidates.length,0);
  const p=plan(s,at('11:12'));assert.equal(p.reviews[0].reason,'missingPerformance');
  assert.equal(p.candidates.length,4);assert.deepEqual([...new Set(p.candidates.map(x=>x.recipientId))],adminIds);
  assert.equal(new Set(p.candidates.map(x=>x.key)).size,4);
  assert.equal(plan(s,at('10:42'),{...cfg,graceMinutes:0}).reviews.length,1);
});
test('review differentiates missing exit, unsaved draft and annulled performance',()=>{
  const s=punch(shift(),'clockIn',at('09:30'));
  assert.equal(plan(s,at('11:12')).reviews[0].reason,'missingClockOut');
  const o=punch(s,'clockOut',at('10:42'));assert.equal(plan(o,at('11:12')).reviews[0].reason,'draftNotSaved');
  const linked=verified(o);assert.equal(plan(linked,at('13:00')).reviews.length,0);
  assert.equal(plan(verified(linked,'voidPerformanceLink'),at('13:01')).reviews[0].reason,'performanceAnnulled');
});
test('claim CAS, dedup and final outcome',()=>{
  const s=shift(),time=at('11:12'),key=plan(s,time).candidates[0].key;
  const r=D.claimNotification(s,s.version,key,time,cfg,adminIds,roster).state;
  assert.equal(r.version,s.version+1);assert.equal(r.notificationLedger[0].status,'claimed');
  assert.equal(s.notificationLedger,undefined);assert.equal(plan(r,time).candidates.length,3);
  assert.equal(plan(r,time).reviews.length,1);
  err(()=>D.claimNotification(r,s.version,key,time,cfg,adminIds,roster),'STALE_STATE');
  err(()=>D.claimNotification(r,r.version,key,time,cfg,adminIds,roster),'NOTICE_NOT_ELIGIBLE');
  const sent=D.recordNotificationOutcome(r,r.version,key,'sent',time+1).state;
  assert.equal(sent.notificationLedger[0].status,'sent');
  assert.equal(D.recordNotificationOutcome(sent,sent.version,key,'sent',time+2).replayed,true);
  err(()=>D.recordNotificationOutcome(sent,sent.version,key,'uncertain',time+2),'NOTICE_OUTCOME_FINAL');
});
test('uncertain transport not retried; ledger private',()=>{
  const s=shift(),time=at('11:12'),key=plan(s,time).candidates[0].key;
  const r=D.claimNotification(s,s.version,key,time,cfg,adminIds,roster).state;
  const u=D.recordNotificationOutcome(r,r.version,key,'uncertain',time+1).state;
  assert.equal(u.notificationLedger[0].status,'uncertain');
  assert.ok(!plan(u,time+60000).candidates.some(x=>x.key===key));
  assert.equal(D.view(u,a,roster).notificationLedger,undefined);
  assert.equal(D.view(u,owner,roster).notificationLedger,undefined);
});
test('late checkout does not duplicate review; manual link resolves; annulment reopens',()=>{
  const s=shift(),time=at('11:12'),key=plan(s,time).candidates[0].key;
  const r=D.claimNotification(s,s.version,key,time,cfg,adminIds,roster).state;
  const p=punch(r,'clockOut',time+1);
  assert.equal(plan(p,time+2).reviews[0].reason,'missingClockIn');
  assert.ok(!plan(p,time+2).candidates.some(x=>x.key===key));
  const l=verified(p);assert.equal(plan(l,at('13:00')).candidates.length,0);
  assert.equal(plan(l,at('13:00')).reviews.length,0);
  assert.equal(plan(verified(l,'voidPerformanceLink'),at('13:01')).candidates.length,4);
});
test('no stale claim after registration or cancellation',()=>{
  const s=shift(),time=at('11:12'),key=plan(s,time).candidates[0].key;
  const l=verified(s);err(()=>D.claimNotification(l,l.version,key,at('13:01'),cfg,adminIds,roster),'NOTICE_NOT_ELIGIBLE');
  const c=apply(s,owner,{id:'cancel',type:'cancelShift',entityId:'shift-a',expectedRevision:1,reason:'synthetic'});
  err(()=>D.claimNotification(c,c.version,key,time,cfg,adminIds,roster),'NOTICE_NOT_ELIGIBLE');
});
test('manager closes nonperformed shift with reason and can reopen',()=>{
  const s=shift();err(()=>close(s,a),'FORBIDDEN');err(()=>close(s,owner,{reason:''}),'INVALID_REASON');
  err(()=>close(verified(s)),'PERFORMANCE_ALREADY_LINKED');
  const c=close(s);assert.equal(c.shifts[0].status,'confirmed');
  assert.equal(c.shifts[0].noService.actorId,owner.id);
  assert.equal(D.view(c,a,roster).shifts[0].attendance.status,'notPerformed');
  assert.equal(plan(c,at('12:00')).reviews.length,0);
  err(()=>punch(c,'clockOut',at('12:00')),'REVIEW_CLOSED');
  err(()=>verified(c),'REVIEW_CLOSED');
  const r=close(c,admin,{id:'reopen',type:'reopenReview'});
  assert.equal(r.shifts[0].reviewCycle,1);assert.equal(plan(r,at('12:00')).reviews.length,1);
  assert.equal(verified(r).shifts[0].performance.status,'registered');
});
test('cutover prevents historical sends and config validated',()=>{
  const s=shift();assert.equal(plan(s,at('12:00'),{...cfg,activeFrom:at('11:00')}).candidates.length,0);
  err(()=>plan(s,at('12:00'),{...cfg,graceMinutes:-1}),'INVALID_NOTICE_CONFIG');
  err(()=>plan(s,at('12:00'),{...cfg,activeFrom:undefined}),'INVALID_NOTICE_CONFIG');
  err(()=>plan(s,at('12:00'),cfg,[admin.id,admin.id]),'INVALID_RECIPIENTS');
});
test('night shift reminder and review cross midnight',()=>{
  const s=shift({start:t('22:00'),end:t('06:00','2026-12-17')});
  assert.equal(plan(s,at('21:00')).candidates.length,2);
  assert.equal(plan(s,D.instant(t('06:29','2026-12-17'))).reviews.length,0);
  assert.equal(plan(s,D.instant(t('06:30','2026-12-17'))).reviews.length,1);
});

const Q=require('./notice-policy'),crypto=require('node:crypto');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
test('maintenance policy requires the same active marker and stops during pause or replacement',()=>{
 const id='a'.repeat(32);let s={pause:null,active:{id}};
 const lease=Q.lease(()=>s,id);lease.assertActive();
 s={pause:{id:'b'.repeat(32)},active:{id}};err(()=>lease.assertActive(),'NOTICE_GUARD_REQUIRED');
 s={pause:null,active:{id:'b'.repeat(32)}};err(()=>lease.assertActive(),'NOTICE_GUARD_REQUIRED');
 s={pause:null,active:null};err(()=>lease.assertActive(),'NOTICE_GUARD_REQUIRED');
});
test('partial channel activation cannot consume portal or reminder claims',()=>{
 assert.deepEqual(Q.settings({enabled:false}),{enabled:false});
 const config=Q.settings({...cfg,enabled:true});
 assert.equal(plan(shift(),at('08:30'),config).candidates.length,0);
 const p=plan(shift(),at('11:12'),config);
 assert.equal(p.candidates.length,2);assert.ok(p.candidates.every(x=>x.channel==='email'&&x.kind==='review'));
 assert.equal(p.reviews.length,1);
 err(()=>Q.settings({...cfg,enabled:true,activeFrom:0}),'INVALID_NOTICE_CONFIG');
});
test('admin recipients are pseudonymous and only immediate existing preferences permit this channel',()=>{
 const emails=['a@example.invalid','b@example.invalid'],d=Q.adminDirectory(emails,hash);
 assert.equal(d.size,2);assert.ok([...d.keys()].every(id=>/^mgr-[a-f0-9]{64}$/.test(id)));
 assert.equal(d.get('mgr-'+hash('turni-manager-v1:'+emails[0])),emails[0]);
 err(()=>Q.adminDirectory([emails[0],emails[0]],hash),'INVALID_RECIPIENTS');
 const prefs={mode:'immediate',actors:[a.id],categories:['prestazioni']};
 assert.equal(Q.eligiblePreferences(prefs,a.id),true);
 for(const p of [{...prefs,mode:'daily'},{...prefs,mode:'off'},{...prefs,actors:[]},{...prefs,categories:[]}])assert.equal(Q.eligiblePreferences(p,a.id),false);
});
test('possible manual service, pending save or invalid times prevent a missing-service email',()=>{
 const row=shift().shifts[0],record={id:'perf-a',personId:a.id,date:'2026-12-16',start:'09:45',end:'10:00',status:'Approvato'};
 assert.equal(Q.absence(D,row,[]),true);
 assert.equal(Q.absence(D,row,[record]),false);
 assert.equal(Q.absence(D,row,[record],[record.id]),false);
 assert.equal(Q.absence(D,row,[{...record,personId:'staff-b'}]),true);
 assert.equal(Q.absence(D,row,[{...record,start:'10:42',end:'11:00'}]),true);
 assert.equal(Q.absence(D,row,[{...record,status:'Annullato'}]),true);
 for(const r of [{...record,start:'invalid'},{...record,status:'unknown'},{...record,date:'2026-02-31'}])assert.equal(Q.absence(D,row,[r]),false);
 assert.equal(Q.absence(D,{...row,performanceIntent:{id:'pending'}},[]),false);
 assert.equal(Q.absence(D,row,[{...record,start:'07:00',end:'08:00'},{...record,start:'07:00',end:'08:00'}]),false);
 const early=punch(shift(),'clockIn',at('08:45')).shifts[0];
 assert.equal(Q.absence(D,early,[{...record,start:'08:50',end:'09:00'}]),false);
});
test('overnight and ambiguous service evidence do not lead to automatic linking or a false alert',()=>{
 const row=shift({start:t('22:00'),end:t('06:00','2026-12-17')}).shifts[0];
 const r={id:'p',personId:a.id,date:'2026-12-17',start:'05:00',end:'05:15',status:'In attesa'};
 assert.equal(Q.absence(D,row,[r]),false);
 const dst={...row,start:D.instant('2027-10-31T01:00+02:00'),end:D.instant('2027-10-31T04:00+01:00')};
 assert.equal(Q.absence(D,dst,[{...r,date:'2027-10-31',start:'02:10',end:'02:20'}]),false);
});

const B=require('./bell');
test('bell projects own shift events and due notices only, with stable recipient keys and no transport claims',()=>{
 const s=shift(),names={'staff-a':'Fixture A','staff-b':'Fixture B'},time=at('08:30');
 const staffA=B.project(D,s,a,roster,names,time,cfg,hash);
 assert.equal(staffA.length,2);
 assert.ok(staffA.some(e=>e.title==='Turno confermato'));
 assert.ok(staffA.some(e=>e.title==='Promemoria del prossimo turno'));
 assert.ok(staffA.every(e=>e.section==='turniplan'&&e.turni===true&&/^[a-f0-9]{64}$/.test(e.key)));
 assert.deepEqual(B.project(D,s,{role:'staff',id:'staff-b'},roster,names,time,cfg,hash),[]);
 assert.deepEqual(B.project(D,s,a,roster,names,time+1,cfg,hash).map(e=>e.key),staffA.map(e=>e.key));
 const m=B.project(D,s,admin,roster,names,at('11:12'),cfg,hash);
 assert.equal(m.length,1);assert.equal(m[0].title,'Turno da verificare');
 assert.ok(m[0].detail.includes('Fixture A'));assert.equal(s.notificationLedger,undefined);
 assert.ok(!JSON.stringify(staffA).includes('Fixture B'));
 assert.deepEqual(B.project(D,s,a,roster,names,time,{...cfg,activeFrom:time+1},hash),[]);
});
test('bell shows manager responses and cancellations without leaking reasons or another collaborator',()=>{
 const proposed=apply(D.empty(),a,{id:'staff-proposal',type:'createShift',entityId:'shift-a',personId:a.id,start:t('09:30'),end:t('10:42'),mode:'proposed'});
 const names={'staff-a':'Fixture A','staff-b':'Fixture B'},time=at('08:00');
 assert.equal(B.project(D,proposed,a,roster,names,time,cfg,hash).length,0);
 assert.equal(B.project(D,proposed,admin,roster,names,time,cfg,hash)[0].title,'Nuova proposta di turno');
 const accepted=apply(proposed,admin,{id:'accept',type:'respondShift',entityId:'shift-a',expectedRevision:1,accept:true});
 const moved=apply(accepted,admin,{id:'replace',type:'replaceAgreedShift',entityId:'shift-a',expectedRevision:2,replacementId:'shift-b',personId:'staff-b',start:t('09:30'),end:t('10:42'),reason:'PRIVATE'});
 const x=B.project(D,moved,a,roster,names,at('08:30'),cfg,hash),y=B.project(D,moved,{role:'staff',id:'staff-b'},roster,names,at('08:30'),cfg,hash);
 assert.ok(x.some(e=>e.title==='Turno sostituito'));assert.ok(y.some(e=>e.title==='Turno sostituito'));
 assert.ok(!JSON.stringify(x).includes('PRIVATE'));assert.ok(!JSON.stringify(x).includes('Fixture B'));
 assert.ok(!JSON.stringify(y).includes('Fixture A'));assert.ok(!x.some(e=>e.title.includes('Promemoria')));
 assert.ok(y.some(e=>e.title.includes('Promemoria')));
});
test('bell aggregates weekly series and distinguishes current pending registration from a missing service',()=>{
 const s=apply(D.empty(),admin,{id:'series',type:'createWeeklySeries',entityId:'series-a',personId:a.id,start:t('09:30'),end:t('10:42'),mode:'agreed',count:3,skip:[],choices:[]});
 const names={'staff-a':'Fixture A','staff-b':'Fixture B'},p=B.project(D,s,a,roster,names,at('08:00'),cfg,hash);
 assert.equal(p.length,1);assert.ok(p[0].detail.includes('3 turni'));
 const x=shift();x.shifts[0].performanceIntent={id:'fixture-reservation'};
 const due=B.project(D,x,admin,roster,names,at('11:12'),cfg,hash);
 assert.equal(due[0].title,'Registrazione della prestazione da verificare');
 assert.equal(B.project(D,verified(shift()),admin,roster,names,at('13:00'),cfg,hash).length,0);
});

test('staff reminders require a separate channel and explicitly configured unique active recipient',()=>{
 const staffOnly=Q.settings({...cfg,enabled:true,adminReview:false,staffReminders:true});
 assert.equal(plan(shift(),at('11:12'),staffOnly).candidates.length,0);
 const upcoming=plan(shift(),at('08:30'),staffOnly).candidates;
 assert.equal(upcoming.length,1);assert.equal(upcoming[0].channel,'email');assert.equal(upcoming[0].recipientId,a.id);
 const d=Q.staffDirectory({'staff-a':'a@example.invalid'},roster,['admin@example.invalid']);
 assert.equal(d.get(a.id),'a@example.invalid');assert.equal(d.has('staff-b'),false);
 for(const x of [{'other':'a@example.invalid'},{'staff-a':'bad'},{'staff-a':'admin@example.invalid'},{'staff-a':'a@example.invalid','staff-b':'a@example.invalid'},{}])err(()=>Q.staffDirectory(x,roster,['admin@example.invalid']),'INVALID_RECIPIENTS');
});

test('availability bell is scoped to invited staff and managers; journal mail projection contains no due reminders',()=>{
 const names={'staff-a':'Fixture A','staff-b':'Fixture B'};
 const s=apply(shift(),admin,{id:'req-open',type:'openAvailability',entityId:'request-a',from:'2026-12-16',to:'2026-12-20',recipients:[a.id]});
 const t0=at('08:30'),x=B.project(D,s,a,roster,names,t0,cfg,hash);
 assert.ok(x.some(e=>e.title==='Richiesta di disponibilità'&&e.target.kind==='request'&&e.target.id==='request-a'));
 assert.ok(x.some(e=>e.title==='Promemoria del prossimo turno'&&e.target.kind==='shift'&&e.target.id==='shift-a'));
 assert.ok(x.every(e=>e.mailActor===undefined));
 assert.deepEqual(B.project(D,s,{role:'staff',id:'staff-b'},roster,names,t0,cfg,hash),[]);
 const answered=apply(s,a,{id:'req-answer',type:'answerAvailability',entityId:'request-a',expectedRevision:0,status:'unavailable',slots:[]});
 const mail=B.project(D,answered,admin,roster,names,at('12:00'),cfg,hash,true);
 assert.equal(mail.length,1);assert.equal(mail[0].title,'Disponibilità aggiornata');assert.equal(mail[0].mailActor,a.id);
 assert.deepEqual(mail[0].target,{kind:'request',id:'request-a'});
 const closed=apply(answered,admin,{id:'req-close',type:'closeAvailability',entityId:'request-a',expectedRevision:2,cancel:true});
 const notice=B.project(D,closed,a,roster,names,t0,cfg,hash);
 assert.ok(notice.some(e=>e.title==='Richiesta di disponibilità annullata'));
 assert.ok(!notice.some(e=>e.title==='Disponibilità aggiornata'));
});

test('review reason distinguishes missing entrance, same-minute punches, night and DST without changing attendance',()=>{
 const missing=punch(shift(),'clockOut',at('10:42'));
 assert.equal(D.reviewReason(missing.shifts[0]),'missingClockIn');
 assert.equal(plan(missing,at('11:12')).reviews[0].reason,'missingClockIn');
 const cases=[
  ['2026-12-16T09:30+01:00','2026-12-16T09:30+01:00',1000,'timeCorrectionRequired'],
  ['2026-12-16T23:00+01:00','2026-12-17T01:00+01:00',0,'overnightReview'],
  ['2027-10-31T02:10+02:00','2027-10-31T02:40+01:00',0,'dstReview'],
  ['2027-03-28T01:30+01:00','2027-03-28T03:30+02:00',0,'dstReview']
 ];
 for(const [start,end,extra,reason] of cases){
  const row={...shift().shifts[0],attendance:{inAt:D.instant(start),outAt:D.instant(end)+extra}};
  const before=JSON.stringify(row);
  assert.equal(D.reviewReason(row),reason);
  assert.equal(D.attendanceView(row).reviewReason,reason);
  assert.equal(JSON.stringify(row),before);
 }
 const row=shift().shifts[0];
 for(const phase of ['reserved','notWritten','armed',undefined]){
  assert.equal(D.reviewReason({...row,performanceIntent:{phase}}),['reserved','notWritten'].includes(phase)?'performanceNotWritten':'performanceSaveUncertain');
 }
});
test('review messages distinguish authoritative overlap and pending attempt, but ambiguous evidence remains suppressed',()=>{
 const row=shift().shifts[0],notice={kind:'review',channel:'email',shiftId:row.id,personId:row.personId,recipientId:admin.id};
 const record={id:'manual',personId:row.personId,date:'2026-12-16',start:'09:45',end:'10:00',status:'Approvato'};
 const opts={directory:new Map([[admin.id,'fixture@example.invalid']]),prefs:()=>({mode:'immediate',actors:[row.personId],categories:['prestazioni']})};
 const classify=(r,records,anomalies=true)=>Q.reviewMessage(D,notice,{row:r,linkedIds:[]},{...opts,records:()=>records,anomalies});
 assert.equal(classify(row,[]),'review');
 assert.equal(classify(row,[record]),'possibleManual');
 assert.equal(classify(row,[record],false),null);
 assert.equal(classify(row,[record,{...record,id:'invalid',start:'bad'}]),null);
 assert.equal(classify({...row,performanceIntent:{phase:'armed'}},[]),'uncertain');
 assert.equal(classify({...row,performanceIntent:{phase:'notWritten'}},[]),'notWritten');
 assert.equal(classify({...row,performanceIntent:{phase:'reserved'}},[],false),null);
 assert.equal(Q.absence(D,row,[record]),false);
});

test('accepting a replacement notifies the original staff member without revealing the replacement identity',()=>{
 const s=shift(),other={role:'staff',id:'staff-b'},names={'staff-a':'Fixture A','staff-b':'Fixture B'};
 const proposed=apply(s,admin,{id:'propose-replace',type:'proposeShiftChange',entityId:'shift-a',expectedRevision:1,replacementId:'replacement',personId:other.id,start:t('09:30'),end:t('10:42'),reason:'PRIVATE'});
 const accepted=apply(proposed,other,{id:'accept-replacement',type:'respondShift',entityId:'replacement',expectedRevision:1,accept:true});
 const notice=B.project(D,accepted,a,roster,names,at('08:00'),cfg,hash).find(e=>e.title==='Turno sostituito');
 assert.ok(notice);assert.equal(notice.target.id,'shift-a');
 assert.ok(!JSON.stringify(notice).includes('Fixture B'));assert.ok(!JSON.stringify(notice).includes('PRIVATE'));
 assert.ok(!B.project(D,accepted,other,roster,names,at('08:00'),cfg,hash).some(e=>e.title==='Turno sostituito'));
});

test('staff change mail is recipient-specific, stable, cutover-bound and contains only generic text',()=>{
 const other={role:'staff',id:'staff-b'},s=shift();
 const proposed=apply(s,admin,{id:'replace-mail',type:'proposeShiftChange',entityId:'shift-a',expectedRevision:1,replacementId:'replacement',personId:other.id,start:t('09:30'),end:t('10:42'),reason:'PRIVATE'},now+1000);
 const accepted=apply(proposed,other,{id:'accept-mail',type:'respondShift',entityId:'replacement',expectedRevision:1,accept:true},now+2000);
 const time=at('08:00'),x=B.staffMail(D,accepted,a.id,roster,time,cfg,hash),y=B.staffMail(D,accepted,other.id,roster,time,cfg,hash);
 assert.ok(x.some(e=>e.title==='Turno sostituito'));
 assert.ok(!y.some(e=>e.title==='Turno sostituito'));
 assert.ok(x.every(e=>!y.some(f=>e.key===f.key)));
 for(const e of [...x,...y]){
  assert.deepEqual(Object.keys(e).sort(),['description','key','time','title']);
  assert.doesNotMatch(JSON.stringify(e),/PRIVATE|staff-a|staff-b|replacement|09:30|10:42/);
 }
 assert.deepEqual(B.staffMail(D,accepted,a.id,roster,time+1,cfg,hash),x);
 assert.deepEqual(B.staffMail(D,accepted,a.id,roster,time,{...cfg,activeFrom:now+2001},hash),[]);
 assert.throws(()=>B.staffMail(D,accepted,'unknown',roster,time,cfg,hash));
});
