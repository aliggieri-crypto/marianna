'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const D=require('./domain'),R=require('./repository'),S=require('./server'),E=require('./export'),I=require('./integration');
const digest=s=>crypto.createHash('sha256').update(s,'utf8').digest('hex');
const copy=x=>JSON.parse(JSON.stringify(x));
const now=Date.parse('2026-12-15T10:00:00+01:00');
const admin={id:'fixture-admin',role:'admin'},a={id:'staff-a',role:'staff'},roster=['staff-a','staff-b'];
function fixture(withPerformance=false,noWrite=false){
 let state=D.empty();
 const add=(actor,command,clock=now)=>{state=D.apply(state,actor,command,clock,roster).state;};
 for(const [id,personId] of [['one','staff-a'],['two','staff-b']])
  add(admin,{id:'create-'+id,type:'createShift',entityId:id,personId,start:'2026-12-15T09:30+01:00',end:'2026-12-15T12:00+01:00',mode:'agreed'});
 add(a,{id:'in',type:'clockIn',entityId:'one',expectedRevision:1},Date.parse('2026-12-15T09:30+01:00'));
 add(a,{id:'out',type:'clockOut',entityId:'one',expectedRevision:2},Date.parse('2026-12-15T10:42+01:00'));
 let image={...R.encode(state,digest),lastCommit:'out'},intent=null,allowed=true,enabled=true,locked=false,people=[{id:'staff-a',name:'A'},{id:'staff-b',name:'B'}];
 const stats={reads:0,commits:0,verifies:0,saves:0};
 let saved=null,legacyFingerprint='a'.repeat(64);
 const port={
  exclusive(fn){assert.equal(locked,false);locked=true;try{return fn();}finally{locked=false;}},
  load(){assert.ok(locked);stats.reads++;return copy(image);},
  pending(){return copy(intent);},
  begin(p){intent=copy(p);return true;},
  commit(p,changes){
   assert.deepEqual(p,intent);stats.commits++;
   for(const n of R.names){const m=new Map(image.tables[n].map(x=>[x.key,x]));for(const row of changes[n].upserts)m.set(row.key,row);image.tables[n]=[...m.values()];}
   Object.assign(image,{version:p.toVersion,digest:p.toDigest,lastCommit:p.operationId});return true;
  },
  finish(){intent=null;return true;}
 };
 const performance={enabled:()=>withPerformance&&allowed&&enabled,make(identity,role,actor,repository){
  const H=require('./performance-handoff');
  return H.create({repository,domain:D,integration:I,digest,clock:()=>now,authorize:()=>allowed&&enabled&&withPerformance,
   validateLegacy:p=>p,assertUnused:()=>{assert.ok(locked);return !saved;},assertRetirable:()=>{assert.ok(locked);return !saved;},
   saveLegacy(p){assert.equal(locked,false);stats.saves++;if(noWrite)return {status:'definitelyNotWritten'};saved=copy(p);},
   readAuthoritative(q){assert.ok(locked);if(!saved)return null;return {id:saved.id,personId:saved.person,shiftId:q.shiftId,payloadDigest:digest(H.canonical(H.normalized(saved))),origin:'reservedSave',status:'registered'};},
   readManualCandidates(q){assert.ok(locked);assert.equal(q.personId,'staff-a');return ['11111111-1111-4111-8111-111111111111'].filter(id=>!q.excludedIds.includes(id)).map(performanceId=>({performanceId,date:q.date,start:'09:30',end:'10:42',activity:'Assistenza',state:'Approvato',privateNotes:'never expose'}));},
   readManualAssociation(q){assert.ok(locked);assert.equal(q.preview,true);return {id:q.performanceId,personId:q.personId,shiftId:q.shiftId,origin:'explicitManualAssociation',status:'registered',preview:{performanceId:q.performanceId,date:'2026-12-15',start:'09:30',end:'10:42',activity:'Assistenza',state:'Approvato',fingerprint:legacyFingerprint}};}
  });
 }};
 const app=I.create({D,R,S,E,port,digest,clock:()=>now,enabled:()=>enabled,performance,
  verifyManager(req){stats.verifies++;if(req.signature!=='fixture-manager'||req.action.startsWith('admin')!==(req.email==='admin@example.invalid'))throw Error('private');return req.data;},
  verifyStaff(req){stats.verifies++;if(req.signature!=='fixture-staff')throw Error('private');return {person:req.person,payload:req.data};},
  stillAuthorized:()=>{assert.ok(locked);return allowed;},readPeople:()=>copy(people)});
 const staff=(action,data={},person='staff-a')=>app.handle(action,{action,person,signature:'fixture-staff',data:{person,...data}});
 const manage=(action,data={},email='admin@example.invalid')=>app.handle(action,{action,email,signature:'fixture-manager',data});
 return {app,staff,manage,stats,changeLegacy:()=>legacyFingerprint='b'.repeat(64),allow:v=>allowed=v,enable:v=>enabled=v,people:v=>people=v};
}
test('candidate maps signed staff person and manager role, no browser actor injection',()=>{
 const f=fixture(),r=f.staff('staffTurniViewTest');
 assert.equal(r.ok,true);assert.equal(r.data.shifts.length,1);assert.equal(r.data.shifts[0].id,'one');
 assert.equal(f.manage('adminTurniViewTest').data.shifts.length,2);
 assert.equal(f.manage('turniViewTest',{},'owner@example.invalid').role,'owner');
 assert.equal(f.staff('staffTurniViewTest',{person:'staff-b'}).ok,false);
 assert.equal(f.manage('adminTurniViewTest',{},'owner@example.invalid').ok,false);
 assert.equal(f.stats.commits,0);
});
test('revocation under lock blocks even reads and commands before repository activity',()=>{
 const f=fixture();f.allow(false);
 assert.equal(f.staff('staffTurniViewTest').ok,false);
 assert.equal(f.manage('adminTurniCommandTest',{command:{id:'fake',type:'createShift'}}).ok,false);
 assert.equal(f.stats.reads,0);assert.equal(f.stats.commits,0);
 f.enable(false);assert.equal(f.manage('adminTurniViewTest').ok,false);
});
test('server reports filtered inside repository, no raw snapshot or other staff names',()=>{
 const f=fixture(),filters={from:'2026-12-15',to:'2026-12-15'},r=f.staff('staffTurniReportTest',filters);
 assert.equal(r.ok,true);assert.equal(r.data.sheets.length,5);
 assert.equal(r.data.rows,undefined);assert.equal(r.data.journal,undefined);
 assert.ok(!JSON.stringify(r.data).includes('"B"'));
 assert.equal(f.staff('staffTurniReportTest',{...filters,personId:'staff-b'}).ok,false);
 assert.equal(f.manage('adminTurniReportTest',filters).data.sheets.length,7);
 assert.equal(f.stats.commits,0);
});
test('same-day draft maps only existing form fields, no financial values or save',()=>{
 const f=fixture(),r=f.staff('staffTurniDraftTest',{shiftId:'one'});
 assert.equal(r.ok,true);assert.deepEqual(r.data.legacyFields,{person:'staff-a',date:'2026-12-15',start:'09:30',end:'10:42'});
 assert.equal(r.data.blockReason,null);assert.equal(r.data.activity,undefined);
 assert.equal(f.staff('staffTurniDraftTest',{shiftId:'two'}).ok,false);
 assert.equal(f.stats.commits,0);
});
test('overnight and DST cannot silently pass to old accounting form',()=>{
 const draft=(a,b)=>({personId:'staff-a',proposedStart:Date.parse(a),proposedEnd:Date.parse(b),missingStart:false,requiresTimeCorrection:false});
 for(const [a,b,reason] of [
  ['2026-12-15T23:00+01:00','2026-12-16T01:00+01:00','OVERNIGHT_REVIEW'],
  ['2027-03-28T01:00+01:00','2027-03-28T04:00+02:00','DST_REVIEW'],
  ['2027-10-31T02:00+02:00','2027-10-31T04:00+01:00','DST_REVIEW'],
  ['2027-10-31T01:00+02:00','2027-10-31T02:30+02:00','DST_REVIEW']
 ]){const r=I.draftForLegacy(D,draft(a,b));assert.equal(r.blockReason,reason);assert.equal(r.legacyFields,null);}
 assert.equal(I.draftForLegacy(D,{missingStart:true}).blockReason,'MISSING_START');
});
test('ordinary commands still write only turni state via existing domain and repository',()=>{
 const f=fixture(),r=f.manage('adminTurniCommandTest',{command:{id:'new',type:'createShift',entityId:'three',personId:'staff-b',start:'2026-12-16T09:00+01:00',end:'2026-12-16T12:00+01:00',mode:'agreed'}});
 assert.equal(r.ok,true);assert.equal(f.stats.commits,1);
 assert.equal(f.staff('staffTurniViewTest',{},'staff-b').data.shifts.length,2);
 assert.equal(f.manage('adminTurniCommandTest',{command:{id:'x',type:'linkPerformance'}}).ok,false);
 assert.equal(f.stats.commits,1);
});

test('linked save route requires separate feature and own signed identity, then reconciles exactly once',()=>{
 const payload={shiftId:'one',expectedRevision:3,operationId:'22222222-2222-4222-8222-222222222222',payload:{id:'11111111-1111-4111-8111-111111111111',person:'staff-a',date:'2026-12-15',start:'09:30',end:'10:42',activity:'Assistenza',notes:'',mezzo:'',ticketCents:0,withForfait:false}};
 const off=fixture();assert.equal(off.staff('staffTurniDraftTest',{shiftId:'one'}).data.canSubmit,false);
 assert.equal(off.staff('staffTurniSaveTest',payload).ok,false);assert.equal(off.stats.commits,0);
 const f=fixture(true);assert.equal(f.staff('staffTurniDraftTest',{shiftId:'one'}).data.canSubmit,true);
 assert.equal(f.staff('staffTurniSaveTest',payload,'staff-b').ok,false);
 assert.equal(f.manage('adminTurniSaveTest',payload).ok,false);
 assert.equal(f.staff('staffTurniSaveTest',payload).data.status,'linked');assert.equal(f.stats.saves,1);
 assert.equal(f.staff('staffTurniSaveTest',payload).data.status,'linked');assert.equal(f.stats.saves,1);
 assert.equal(f.manage('adminTurniReconcileTest',{shiftId:'one'}).data.status,'linked');
 assert.equal(f.staff('staffTurniViewTest').data.shifts[0].attendance.status,'registered');
 assert.equal(f.staff('staffTurniReconcileTest',{shiftId:'one'},'staff-b').ok,false);
});

test('manager preview is read-only and association requires unchanged evidence, explicit revision and role',()=>{
 const f=fixture(true),req={shiftId:'one',expectedRevision:3,performanceId:'11111111-1111-4111-8111-111111111111'};
 const off=fixture();assert.equal(off.manage('adminTurniAssociationPreviewTest',req).ok,false);
 assert.equal(f.staff('staffTurniAssociationPreviewTest',req).ok,false);
 assert.equal(f.manage('adminTurniAssociationPreviewTest',req,'owner@example.invalid').ok,false);
 const p=f.manage('adminTurniAssociationPreviewTest',req);
 assert.equal(p.ok,true);assert.equal(p.data.personId,'staff-a');assert.equal(p.data.activity,'Assistenza');assert.equal(f.stats.commits,0);
 const op={...req,operationId:'22222222-2222-4222-8222-222222222222',fingerprint:p.data.fingerprint};
 assert.equal(f.manage('adminTurniAssociateTest',{...req,operationId:op.operationId}).ok,false);
 f.changeLegacy();assert.equal(f.manage('adminTurniAssociateTest',op).ok,false);assert.equal(f.stats.commits,0);
 const fresh=f.manage('turniAssociationPreviewTest',req,'owner@example.invalid');
 assert.equal(fresh.ok,true);assert.notEqual(fresh.data.fingerprint,p.data.fingerprint);
 assert.equal(f.manage('turniAssociateTest',{...op,fingerprint:fresh.data.fingerprint},'owner@example.invalid').data.status,'linked');
 assert.equal(f.stats.commits,1);assert.equal(f.stats.saves,0);
 assert.equal(f.manage('adminTurniAssociationPreviewTest',req).ok,false);
 assert.equal(f.staff('staffTurniViewTest').data.shifts[0].attendance.status,'registered');
});

test('association options are bounded read-only choices scoped by shift, date and authenticated manager',()=>{
 const f=fixture(true),req={shiftId:'one',expectedRevision:3,date:'2026-12-15'};
 assert.equal(f.staff('staffTurniAssociationOptionsTest',req).ok,false);
 assert.equal(f.manage('adminTurniAssociationOptionsTest',{...req,personId:'staff-b'}).ok,false);
 assert.equal(f.manage('adminTurniAssociationOptionsTest',{...req,date:'2026-02-31'}).ok,false);
 assert.equal(f.manage('adminTurniAssociationOptionsTest',{...req,expectedRevision:2}).ok,false);
 const r=f.manage('adminTurniAssociationOptionsTest',req);
 assert.equal(r.ok,true);assert.equal(r.data.personId,'staff-a');assert.equal(r.data.options.length,1);
 assert.equal(r.data.options[0].privateNotes,undefined);assert.equal(f.stats.commits,0);assert.equal(f.stats.saves,0);
 const preview=f.manage('adminTurniAssociationPreviewTest',{shiftId:'one',expectedRevision:3,performanceId:r.data.options[0].performanceId});
 assert.equal(preview.ok,true);
});

test('retirement route manager-only with minimized reservation state and fresh revision',()=>{
 const f=fixture(true,true),payload={shiftId:'one',expectedRevision:3,operationId:'22222222-2222-4222-8222-222222222222',payload:{id:'11111111-1111-4111-8111-111111111111',person:'staff-a',date:'2026-12-15',start:'09:30',end:'10:42',activity:'Assistenza',notes:'',mezzo:'',ticketCents:0,withForfait:false}};
 assert.equal(f.staff('staffTurniSaveTest',payload).data.status,'reviewRequired');
 const row=f.manage('adminTurniViewTest').data.shifts.find(s=>s.id==='one');
 assert.equal(row.reservationState,'closable');assert.equal(row.performanceIntent,undefined);assert.equal(row.retiredPerformanceIds,undefined);
 assert.equal(f.staff('staffTurniViewTest').data.shifts[0].reservationState,undefined);
 const req={shiftId:'one',expectedRevision:row.revision,operationId:crypto.randomUUID(),reason:'Verifica'};
 assert.equal(f.staff('staffTurniRetireTest',req).ok,false);
 assert.equal(f.manage('adminTurniRetireTest',{...req,expectedRevision:row.revision-1}).ok,false);
 assert.equal(f.manage('adminTurniRetireTest',{...req,reason:''}).ok,false);
 assert.equal(f.manage('turniRetireTest',req,'owner@example.invalid').data.status,'retired');
 assert.equal(f.manage('adminTurniViewTest').data.shifts.find(s=>s.id==='one').reservationState,null);
 assert.equal(f.staff('staffTurniDraftTest',{shiftId:'one'}).data.canSubmit,true);
 assert.equal(f.stats.saves,1);
});

test('approved missing punches permit only the approved same-day interval through the existing guarded save',()=>{
 const f=fixture(true);
 const create={id:'prior-shift',type:'createShift',entityId:'prior',personId:'staff-a',start:'2026-12-14T09:30+01:00',end:'2026-12-14T10:42+01:00',mode:'agreed'};
 assert.equal(f.manage('adminTurniCommandTest',{command:create}).ok,true);
 const request={id:'declared',type:'requestAttendanceCorrection',entityId:'prior',expectedRevision:1,start:create.start,end:create.end,reason:'Entrata e uscita dimenticate'};
 assert.equal(f.staff('staffTurniCommandTest',{command:request},'staff-b').ok,false);
 assert.equal(f.manage('adminTurniCommandTest',{command:request}).ok,false);
 assert.equal(f.staff('staffTurniCommandTest',{command:request}).ok,true);
 const pending=f.manage('adminTurniViewTest').data.shifts.find(s=>s.id==='prior');
 assert.equal(pending.attendance.correction.status,'pending');
 assert.equal(pending.attendance.clockInAt,null);assert.equal(pending.attendance.clockOutAt,null);
 assert.equal(f.staff('staffTurniDraftTest',{shiftId:'prior'}).ok,false);
 const decision={id:'approved',type:'decideAttendanceCorrection',entityId:'prior',expectedRevision:2,accept:true};
 assert.equal(f.staff('staffTurniCommandTest',{command:decision}).ok,false);
 assert.equal(f.manage('turniCommandTest',{command:decision},'owner@example.invalid').ok,true);
 const d=f.staff('staffTurniDraftTest',{shiftId:'prior'}).data;
 assert.equal(d.canSubmit,true);assert.equal(d.approvedCorrection,true);assert.equal(d.actualInterval.minutes,72);
 assert.deepEqual(d.legacyFields,{person:'staff-a',date:'2026-12-14',start:'09:30',end:'10:42'});
 const payload={shiftId:'prior',expectedRevision:d.revision,operationId:crypto.randomUUID(),payload:{id:crypto.randomUUID(),person:'staff-a',date:'2026-12-14',start:'09:30',end:'10:42',activity:'Assistenza',notes:'',mezzo:'',ticketCents:0,withForfait:false}};
 const before=f.stats.commits;
 assert.equal(f.staff('staffTurniSaveTest',{...payload,payload:{...payload.payload,end:'10:45'}}).ok,false);
 assert.equal(f.stats.commits,before);assert.equal(f.stats.saves,0);
 assert.equal(f.staff('staffTurniSaveTest',payload).data.status,'linked');assert.equal(f.stats.saves,1);
 assert.equal(f.staff('staffTurniSaveTest',payload).data.status,'linked');assert.equal(f.stats.saves,1);
 const registered=f.staff('staffTurniViewTest').data.shifts.find(s=>s.id==='prior');
 assert.equal(registered.attendance.status,'registered');assert.equal(registered.attendance.clockInAt,null);
});
test('single chronological interval for night and DST carries explicit offsets, no legacy save until compatible',()=>{
 for(const [start,end,minutes,reason] of [
  ['2026-12-15T22:00+01:00','2026-12-16T06:00+01:00',480,'OVERNIGHT_REVIEW'],
  ['2027-03-28T01:30+01:00','2027-03-28T03:30+02:00',60,'DST_REVIEW'],
  ['2027-10-31T01:30+02:00','2027-10-31T03:30+01:00',180,'DST_REVIEW'],
  ['2027-10-31T02:30+02:00','2027-10-31T02:30+01:00',60,'DST_REVIEW']
 ]){
  const r=I.draftForLegacy(D,{personId:'staff-a',proposedStart:D.instant(start),proposedEnd:D.instant(end),missingStart:false,requiresTimeCorrection:false});
  assert.deepEqual(r.actualInterval,{start,end,minutes});
  assert.equal(r.blockReason,reason);assert.equal(r.legacyFields,null);
 }
});
