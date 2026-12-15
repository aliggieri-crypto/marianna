'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const D=require('./domain'),R=require('./repository'),S=require('./server'),E=require('./export'),V=require('./service-evidence'),X=require('./service-handoff');
const names=['performance-handoff.js','legacy-adapter.js','legacy-evidence.js','notice-policy.js','apps-script-bridge.js','integration.js'];
const src=Object.fromEntries(names.map(n=>[n,fs.readFileSync(path.join(__dirname,n),'utf8')]));
const patched=X.patch(V.patch(src));
function load(n){const m={exports:{}};new Function('module',patched[n])(m);return m.exports;}
const I=load('integration.js'),H=load('performance-handoff.js');
const digest=s=>crypto.createHash('sha256').update(s,'utf8').digest('hex');
const copy=x=>JSON.parse(JSON.stringify(x));
const now=Date.parse('2026-12-20T10:00:00+01:00');
const admin={id:'fixture-admin',role:'admin'},a={id:'staff-a',role:'staff'},roster=['staff-a','staff-b'];
function fixture(withPerformance=true,noWrite=false,start='2026-12-15T22:00+01:00',end='2026-12-16T06:00+01:00'){
 let extended=true,lost=false;
 let state=D.empty();
 const add=(actor,command,clock=now)=>{state=D.apply(state,actor,command,clock,roster).state;};
 for(const [id,personId] of [['one','staff-a'],['two','staff-b']])
  add(admin,{id:'create-'+id,type:'createShift',entityId:id,personId,start,end,mode:'agreed'});
 add(a,{id:'in',type:'clockIn',entityId:'one',expectedRevision:1},D.instant(start));
 add(a,{id:'out',type:'clockOut',entityId:'one',expectedRevision:2},D.instant(end));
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
 const performance={enabled:()=>withPerformance&&allowed&&enabled,extendedEnabled:()=>extended&&withPerformance&&allowed&&enabled,make(identity,role,actor,repository){
  return H.create({repository,domain:D,integration:I,digest,clock:()=>now,authorize:()=>allowed&&enabled&&withPerformance,allowExtended:()=>extended,
   validateLegacy:p=>p,assertUnused:()=>{assert.ok(locked);return !saved;},assertRetirable:()=>{assert.ok(locked);return !saved;},
   saveLegacy(p){assert.equal(locked,false);stats.saves++;if(noWrite)return {status:'definitelyNotWritten'};saved=copy(p);if(lost)throw Error('response lost');},
   readAuthoritative(q){assert.ok(locked);if(!saved)return null;return {id:saved.id,personId:saved.person,shiftId:q.shiftId,payloadDigest:digest(H.canonical(H.normalized(saved))),origin:'reservedSave',status:'registered'};},
   readManualCandidates(q){assert.ok(locked);assert.equal(q.personId,'staff-a');return ['11111111-1111-4111-8111-111111111111'].filter(id=>!q.excludedIds.includes(id)).map(performanceId=>({performanceId,date:q.date,start:'22:00',end:'06:00',startLocal:'2026-12-15T22:00+01:00',endLocal:'2026-12-16T06:00+01:00',activity:'Assistenza',state:'Approvato',privateNotes:'never expose'}));},
   readManualAssociation(q){assert.ok(locked);assert.equal(q.preview,true);return {id:q.performanceId,personId:q.personId,shiftId:q.shiftId,origin:'explicitManualAssociation',status:'registered',preview:{performanceId:q.performanceId,date:'2026-12-15',start:'22:00',end:'06:00',startLocal:'2026-12-15T22:00+01:00',endLocal:'2026-12-16T06:00+01:00',activity:'Assistenza',state:'Approvato',fingerprint:legacyFingerprint}};}
  });
 }};
 const app=I.create({D,R,S,E,port,digest,clock:()=>now,enabled:()=>enabled,performance,
  verifyManager(req){stats.verifies++;if(req.signature!=='fixture-manager'||req.action.startsWith('admin')!==(req.email==='admin@example.invalid'))throw Error('private');return req.data;},
  verifyStaff(req){stats.verifies++;if(req.signature!=='fixture-staff')throw Error('private');return {person:req.person,payload:req.data};},
  stillAuthorized:()=>{assert.ok(locked);return allowed;},readPeople:()=>copy(people)});
 const staff=(action,data={},person='staff-a')=>app.handle(action,{action,person,signature:'fixture-staff',data:{person,...data}});
 const manage=(action,data={},email='admin@example.invalid')=>app.handle(action,{action,email,signature:'fixture-manager',data});
 return {app,staff,manage,stats,changeLegacy:()=>legacyFingerprint='b'.repeat(64),allow:v=>allowed=v,enable:v=>enabled=v,people:v=>people=v,extended:v=>extended=v,lost:()=>lost=true,saved:()=>saved};
}

const uuid=()=>crypto.randomUUID();
function request(f){const d=f.staff('staffTurniDraftTest',{shiftId:'one'}).data;return {shiftId:'one',expectedRevision:d.revision,operationId:uuid(),payload:{id:uuid(),...d.extendedFields,activity:'Assistenza',notes:'',mezzo:'',ticketCents:0,withForfait:false}};}
test('authorized staff sees exact overnight draft and one save, replay or lost response only reconciles',()=>{
 for(const lost of [false,true]){
  const f=fixture(),d=f.staff('staffTurniDraftTest',{shiftId:'one'}).data;
  assert.equal(d.canSubmit,true);assert.equal(d.actualInterval.minutes,480);assert.equal(d.legacyFields,null);
  assert.deepEqual(d.extendedFields,{person:'staff-a',date:'2026-12-15',start:'22:00',end:'06:00',startLocal:'2026-12-15T22:00+01:00',endLocal:'2026-12-16T06:00+01:00'});
  const p=request(f);if(lost)f.lost();
  assert.equal(f.staff('staffTurniSaveTest',p).data.status,'linked');assert.deepEqual(f.saved(),p.payload);
  assert.equal(f.staff('staffTurniSaveTest',p).data.status,'linked');assert.equal(f.stats.saves,1);
 }
});
test('extended draft and save require independent flag and exact interval, no reservation for modified offset or date',()=>{
 const f=fixture(),p=request(f);f.extended(false);
 const d=f.staff('staffTurniDraftTest',{shiftId:'one'}).data;assert.equal(d.canSubmit,false);assert.equal(d.extendedFields,undefined);
 assert.equal(f.staff('staffTurniSaveTest',p).ok,false);assert.equal(f.stats.commits,0);f.extended(true);
 for(const payload of [{...p.payload,end:'07:00',endLocal:'2026-12-16T07:00+01:00'},{...p.payload,startLocal:'2026-12-15T22:00+02:00'},{...p.payload,endLocal:undefined}]){
  assert.equal(f.staff('staffTurniSaveTest',{...p,payload}).ok,false);
 }
 assert.equal(f.stats.saves,0);assert.equal(f.stats.commits,0);
 assert.equal(f.staff('staffTurniSaveTest',p,'staff-b').ok,false);
});
test('repeated autumn hour remains exact, ordinary drafts retain prior format',()=>{
 const f=fixture(true,false,'2026-10-25T02:10+02:00','2026-10-25T02:40+01:00');
 const d=f.staff('staffTurniDraftTest',{shiftId:'one'}).data;assert.equal(d.actualInterval.minutes,90);
 const p=request(f);assert.equal(f.staff('staffTurniSaveTest',p).data.status,'linked');
 assert.equal(f.saved().startLocal,'2026-10-25T02:10+02:00');
 const g=fixture(true,false,'2026-12-15T09:30+01:00','2026-12-15T10:42+01:00');
 const q=g.staff('staffTurniDraftTest',{shiftId:'one'}).data;assert.equal(q.canSubmit,true);assert.equal(q.extendedFields,undefined);assert.equal(q.legacyFields.start,'09:30');
});
test('prewrite refusal does not automatically retry extended request',()=>{
 const f=fixture(true,true),p=request(f);assert.equal(f.staff('staffTurniSaveTest',p).data.status,'reviewRequired');
 assert.equal(f.staff('staffTurniSaveTest',p).data.status,'reviewRequired');assert.equal(f.stats.saves,1);
});

test('manager extended association projects exact instants, requires current fingerprint, no legacy save',()=>{
 const f=fixture(),id='11111111-1111-4111-8111-111111111111',base={shiftId:'one',expectedRevision:3,performanceId:id};
 const options=f.manage('adminTurniAssociationOptionsTest',{shiftId:'one',expectedRevision:3,date:'2026-12-15'}).data.options;
 assert.equal(options.length,1);assert.equal(options[0].endLocal,'2026-12-16T06:00+01:00');assert.equal(Object.hasOwn(options[0],'privateNotes'),false);
 const p=f.manage('adminTurniAssociationPreviewTest',base).data;assert.equal(p.startLocal,'2026-12-15T22:00+01:00');assert.equal(p.endLocal,'2026-12-16T06:00+01:00');
 const command={...base,operationId:uuid(),fingerprint:p.fingerprint};
 assert.equal(f.staff('staffTurniAssociateTest',command).ok,false);
 f.changeLegacy();assert.equal(f.manage('adminTurniAssociateTest',command).ok,false);assert.equal(f.stats.commits,0);
 const fresh=f.manage('adminTurniAssociationPreviewTest',base).data;
 assert.equal(f.manage('adminTurniAssociateTest',{...command,fingerprint:fresh.fingerprint}).data.status,'linked');assert.equal(f.stats.saves,0);
});

test('approved forgotten punches on night constrain manual association to exact approved interval',()=>{
 for(const end of ['06:00','07:00']){
  const f=fixture(true,false,'2026-12-15T09:30+01:00','2026-12-15T10:42+01:00');
  const start='2026-12-15T22:00+01:00',finish='2026-12-16T'+end+'+01:00';
  const create={id:'prior-shift',type:'createShift',entityId:'prior',personId:'staff-a',start,end:finish,mode:'agreed'};
  assert.equal(f.manage('adminTurniCommandTest',{command:create}).ok,true);
  assert.equal(f.staff('staffTurniCommandTest',{command:{id:'declared-night',type:'requestAttendanceCorrection',entityId:'prior',expectedRevision:1,start,end:finish,reason:'Timbrature dimenticate'}}).ok,true);
  assert.equal(f.manage('turniCommandTest',{command:{id:'approved-night',type:'decideAttendanceCorrection',entityId:'prior',expectedRevision:2,accept:true}},'owner@example.invalid').ok,true);
  const base={shiftId:'prior',expectedRevision:3,performanceId:'11111111-1111-4111-8111-111111111111'};
  const list=f.manage('adminTurniAssociationOptionsTest',{shiftId:'prior',expectedRevision:3,date:'2026-12-15'}).data.options;
  const preview=f.manage('adminTurniAssociationPreviewTest',base);
  if(end==='07:00'){assert.deepEqual(list,[]);assert.equal(preview.ok,false);continue;}
  assert.equal(list.length,1);assert.equal(preview.data.endLocal,finish);
  assert.equal(f.manage('adminTurniAssociateTest',{...base,operationId:uuid(),fingerprint:preview.data.fingerprint}).data.status,'linked');
  const row=f.staff('staffTurniViewTest').data.shifts.find(s=>s.id==='prior');
  assert.equal(row.attendance.clockInAt,null);assert.equal(row.attendance.clockOutAt,null);assert.equal(row.attendance.status,'registered');assert.equal(f.stats.saves,0);
 }
});
