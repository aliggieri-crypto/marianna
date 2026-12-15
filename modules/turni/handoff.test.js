'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const D=require('./domain'),R=require('./repository'),I=require('./integration'),H=require('./performance-handoff'),N=require('./notice-dispatch');
const digest=x=>crypto.createHash('sha256').update(x).digest('hex'),copy=x=>JSON.parse(JSON.stringify(x));
const roster=['staff-a','staff-b'],admin={role:'admin',id:'manager-a'},staff={role:'staff',id:'staff-a'},other={role:'staff',id:'staff-b'};
const at=t=>D.instant('2026-12-16T'+t+'+01:00');
const perf='11111111-1111-4111-8111-111111111111',op='22222222-2222-4222-8222-222222222222';
function fixture(punched=true){
 let state=D.empty(),intent=null,lock=false,now=at('12:00'),lost=false;
 const apply=(a,c,t)=>{state=D.apply(state,a,c,t,roster).state;};
 apply(admin,{id:'create',type:'createShift',entityId:'shift',personId:staff.id,start:'2026-12-16T09:30+01:00',end:'2026-12-16T10:42+01:00',mode:'agreed'},at('07:00'));
 if(punched){apply(staff,{id:'in',type:'clockIn',entityId:'shift',expectedRevision:1},at('09:30'));apply(staff,{id:'out',type:'clockOut',entityId:'shift',expectedRevision:2},at('10:42'));}
 let image={...R.encode(state,digest),lastCommit:'seed'};
 const port={exclusive(fn){assert.equal(lock,false);lock=true;try{return fn();}finally{lock=false;}},
  load(){assert.ok(lock);return copy(image);},pending(){assert.ok(lock);return copy(intent);},
  begin(p){assert.equal(intent,null);intent=copy(p);return true;},commit(p,changes){
   assert.deepEqual(p,intent);for(const n of R.names){const m=new Map(image.tables[n].map(x=>[x.key,x]));for(const row of changes[n].upserts)m.set(row.key,copy(row));image.tables[n]=[...m.values()];}
   Object.assign(image,{version:p.toVersion,digest:p.toDigest,lastCommit:p.operationId});if(lost){lost=false;throw Error('response lost');}return true;
  },finish(){intent=null;return true;}};
 const repository=R.create(D,port,digest);
 return {repository,clock:()=>now,time:t=>now=t,lose:()=>lost=true,locked:()=>lock,state:()=>R.decode(image,digest)};
}
function handoff(f,mode='ok'){
 let calls=0,evidence=null,allowed=true,retirable=true;
 const create=()=>H.create({repository:f.repository,domain:D,integration:I,digest,clock:f.clock,
  authorize:()=>allowed,assertRetirable(){assert.ok(f.locked());return retirable;},assertUnused(){assert.ok(f.locked());return true;},validateLegacy(p){assert.equal(p.activity,'Assistenza');assert.equal(p.start,'09:30');assert.equal(p.end,'10:42');return {...p,minutes:72};},
  saveLegacy(p){assert.equal(f.locked(),false);calls++;assert.equal(f.state().shifts[0].performanceIntent.phase,'armed');if(mode==='before')throw Error('unknown');if(mode==='conflict')return {status:'definitelyNotWritten'};
   const i=f.state().shifts[0].performanceIntent;
   evidence={id:p.id,personId:p.person,payloadDigest:mode==='wrong'?'0'.repeat(64):i.payloadDigest,origin:'reservedSave',status:'registered'};
   if(mode==='after')throw Error('lost response');},
  readAuthoritative(q){assert.ok(f.locked());assert.equal(q.performanceId,perf);return evidence;}});
 const request={shiftId:'shift',expectedRevision:3,operationId:op,payload:{id:perf,person:staff.id,date:'2026-12-16',start:'09:30',end:'10:42',activity:'Assistenza',notes:'',ticketCents:0,withForfait:false,mezzo:''}};
 return {create,request,calls:()=>calls,allow:v=>allowed=v,evidence:v=>evidence=v,retirable:v=>retirable=v};
}
test('durable reservation, one save outside lock, exact authoritative link and restart replay',()=>{
 const f=fixture(),h=handoff(f);assert.deepEqual(h.create().submit(staff,roster,h.request),{status:'linked'});
 assert.equal(h.calls(),1);assert.equal(f.state().shifts[0].performance.id,perf);
 assert.equal(f.state().shifts[0].performanceIntent,undefined);
 assert.equal(f.state().journal.filter(e=>e.kind==='performanceSaveReserved').length,1);
 assert.deepEqual(h.create().submit(staff,roster,h.request),{status:'linked'});assert.equal(h.calls(),1);
});
test('lost legacy response after write reconciles without second save',()=>{
 const f=fixture(),h=handoff(f,'after');assert.equal(h.create().submit(staff,roster,h.request).status,'linked');assert.equal(h.calls(),1);
});
test('absent or mismatched evidence stays pending and blocks resending or closing as no service',()=>{
 for(const mode of ['before','wrong']){
  const f=fixture(),h=handoff(f,mode);
  assert.equal(h.create().submit(staff,roster,h.request).status,'reviewRequired');
  assert.equal(h.create().submit(staff,roster,{...h.request,operationId:crypto.randomUUID()}).status,'reviewRequired');assert.equal(h.calls(),1);
  assert.equal(f.state().shifts[0].performance,undefined);
  assert.throws(()=>f.repository.execute(admin,{id:'no-service',type:'resolveNoService',entityId:'shift',expectedRevision:f.state().shifts[0].revision,reason:'review'},f.clock(),roster),e=>e.code==='PERFORMANCE_SAVE_REVIEW_REQUIRED');
  assert.throws(()=>h.create().reconcile(other,roster,'shift'));
 }
});
test('recovered storage reservation never grants a second external save permit',()=>{
 const f=fixture(),h=handoff(f);f.lose();
 assert.equal(h.create().submit(staff,roster,h.request).status,'reviewRequired');assert.equal(h.calls(),0);
 assert.equal(h.create().submit(staff,roster,h.request).status,'reviewRequired');assert.equal(h.calls(),0);
});
test('private reservation cannot be injected into ordinary commands, nor unauthorized or stale submit',()=>{
 const f=fixture(),h=handoff(f);
 assert.throws(()=>f.repository.execute(staff,{id:op,type:'reservePerformanceSave',entityId:'shift',expectedRevision:3,performanceId:perf,payloadDigest:'0'.repeat(64)},f.clock(),roster),e=>e.code==='VERIFIED_PERFORMANCE_REQUIRED');
 assert.throws(()=>h.create().submit(other,roster,h.request));
 assert.throws(()=>h.create().submit(staff,roster,{...h.request,expectedRevision:1}),e=>e.code==='STALE_REVISION');
 h.allow(false);assert.throws(()=>h.create().submit(staff,roster,h.request),e=>e.code==='FORBIDDEN');assert.equal(h.calls(),0);
});
function notice(f,mode='ok'){
 let attempts=0,guard=false,enabled=true;
 const cfg={enabled:true,activeFrom:at('07:00'),reminderMinutes:60,graceMinutes:30};
 const app=()=>N.create({repository:f.repository,clock:f.clock,config:()=>({...cfg,enabled}),recipients:()=>({adminIds:[admin.id],roster}),
  withGuard(fn){if(mode==='paused')return {paused:true};guard=true;try{return fn({assertActive(){assert.ok(guard);}});}finally{guard=false;}},
  verifyFresh(){assert.ok(guard);return mode!=='stale';},deliver(){assert.ok(guard);assert.ok(f.locked());attempts++;if(mode==='uncertain')throw Error('unknown');return true;}});
 return {app,attempts:()=>attempts,disable:()=>enabled=false};
}
test('notification runner guarded delivery per channel once, restart does not resend',()=>{
 const f=fixture(false);f.time(at('09:00'));const n=notice(f);
 assert.equal(n.app().run().sent,2);assert.equal(n.attempts(),2);
 assert.equal(n.app().run().attempted,0);assert.equal(n.attempts(),2);
});
test('paused, disabled, stale or uncertain notification never blindly retries',()=>{
 for(const mode of ['paused','stale','uncertain']){
  const f=fixture(false);f.time(at('09:00'));const n=notice(f,mode);n.app().run();n.app().run();
  assert.equal(n.attempts(),mode==='uncertain'?2:0);
  assert.equal(f.state().notificationLedger.length,mode==='paused'?0:2);
 }
 const f=fixture(false);f.time(at('09:00'));const n=notice(f);n.disable();n.app().run();assert.equal(n.attempts(),0);
});

test('legacy evidence requires original exact row and audit, unique ID, current non-annulled record',()=>{
 const E=require('./legacy-evidence'),payload=handoff(fixture()).request.payload;
 const row={...payload,source:'Area personale TEST',verificationStatus:'In attesa'};
 const audit={id:payload.id,operation:'REGISTRA_PRESTAZIONE_TEST',role:'assistente',identity:'staff-a'};
 const q={performanceId:payload.id,personId:staff.id,shiftId:'shift',originalActorId:staff.id,originalActorRole:'staff',expectedDigest:digest(H.canonical(H.normalized(payload)))};
 assert.equal(E.verify(H,digest,q,[row],[{...row,start:'09:45'}],[audit]).status,'registered');
 for(const [raw,effective,events] of [
  [[row,row],[row],[audit]],[[row],[{...row,verificationStatus:'Annullato'}],[audit]],[[{...row,notes:'changed'}],[row],[audit]],[[row],[row],[]],[[row],[row],[{...audit,identity:'staff-b'}]],[[{...row,id:'different'}],[row],[audit]]
 ])assert.throws(()=>E.verify(H,digest,q,raw,effective,events));
});

test('notification permit is single-use, cannot be recovered or spent in another instance, stale event suppressed',()=>{
 const f=fixture(false),r=f.repository,cfg={enabled:true,activeFrom:at('07:00'),reminderMinutes:60,graceMinutes:30},admins=[admin.id];f.time(at('09:00'));
 const p=r.planNotifications(f.clock(),cfg,admins,roster),key=p.candidates[0].key;
 assert.equal(r.claimNotice(p.version,key,f.clock(),cfg,admins,roster).deliveryAllowed,true);
 r.execute(staff,{id:'impediment',type:'reportImpediment',entityId:'shift',expectedRevision:1,reason:'test'},f.clock(),roster);
 let sent=0;const transport=()=>{sent++;return true;};
 assert.deepEqual(r.deliverClaimedNotice(key,f.clock(),cfg,admins,roster,transport),{eligible:false,sent:false});
 assert.throws(()=>r.deliverClaimedNotice(key,f.clock(),cfg,admins,roster,transport),e=>e.code==='NOTICE_PERMIT_REQUIRED');
 assert.equal(sent,0);
});

test('explicit association is a manager-only link, never a new legacy save',()=>{
 const f=fixture(),req={shiftId:'shift',expectedRevision:3,operationId:op,performanceId:perf};
 let reads=0;
 const h=H.create({repository:f.repository,domain:D,integration:I,digest,clock:f.clock,
  authorize:()=>true,validateLegacy(){assert.fail('validate not required');},assertUnused(){assert.fail('reserve not required');},
  saveLegacy(){assert.fail('no legacy write');},readAuthoritative(){assert.fail('not a reserved save');},
  readManualAssociation(q){assert.ok(f.locked());reads++;return {id:q.performanceId,personId:q.personId,shiftId:q.shiftId,origin:'explicitManualAssociation',status:'registered'};}});
 assert.throws(()=>h.associateManual(staff,roster,req),/FORBIDDEN/);
 assert.equal(reads,0);
 assert.throws(()=>h.associateManual(admin,roster,{...req,expectedRevision:2}),/STALE_REVISION/);
 assert.equal(h.associateManual(admin,roster,req).status,'linked');
 assert.equal(f.state().shifts[0].performance.id,perf);
 assert.equal(f.state().shifts[0].performanceIntent,undefined);
 assert.equal(h.associateManual(admin,roster,req).status,'linked');
 assert.equal(f.state().journal.filter(e=>e.kind==='performanceLinked').length,1);
 f.repository.execute(admin,{id:'create-second',type:'createShift',entityId:'second',personId:staff.id,start:'2026-12-16T13:00+01:00',end:'2026-12-16T14:00+01:00',mode:'agreed'},f.clock(),roster);
 assert.throws(()=>h.associateManual(admin,roster,{...req,shiftId:'second',expectedRevision:1,operationId:crypto.randomUUID()}),/PERFORMANCE_ID_ALREADY_USED/);
});
test('explicit association cannot bypass a pending reservation or accept unverified evidence',()=>{
 const f=fixture(),pending=handoff(f,'before');
 assert.equal(pending.create().submit(staff,roster,pending.request).status,'reviewRequired');
 let valid=true,allow=true;
 const h=H.create({repository:f.repository,domain:D,integration:I,digest,clock:f.clock,
  authorize:()=>allow,validateLegacy(){assert.fail('no validation');},assertUnused(){assert.fail('no reserve');},
  saveLegacy(){assert.fail('no save');},readAuthoritative(){assert.fail('no reserved read');},
  readManualAssociation(q){assert.ok(f.locked());return {id:q.performanceId,personId:valid?q.personId:'staff-b',shiftId:q.shiftId,origin:'explicitManualAssociation',status:'registered'};}});
 const req={shiftId:'shift',expectedRevision:f.state().shifts[0].revision,operationId:crypto.randomUUID(),performanceId:perf};
 assert.throws(()=>h.associateManual(admin,roster,req),/INVALID_PERFORMANCE_EVIDENCE/);
 valid=false;assert.throws(()=>h.associateManual(admin,roster,req),/INVALID_PERFORMANCE_EVIDENCE/);
 allow=false;assert.throws(()=>h.associateManual(admin,roster,req),/FORBIDDEN/);
 assert.equal(f.state().shifts[0].performanceIntent.id,perf);
 assert.equal(f.state().shifts[0].performance,undefined);
});

test('linked service reconciliation preserves turn and punches, voids only the link with verified evidence',()=>{
 const f=fixture(),h=handoff(f);assert.equal(h.create().submit(staff,roster,h.request).status,'linked');
 const original=f.state().shifts[0];let mode='registered',calls=0;
 const app=H.create({repository:f.repository,domain:D,integration:I,digest,clock:f.clock,
  authorize:()=>true,validateLegacy(){assert.fail('no validate');},assertUnused(){assert.fail('no reserve');},saveLegacy(){assert.fail('no save');},readAuthoritative(){assert.fail('no reservation');},
  readLinkedStatus(q){assert.ok(f.locked());calls++;if(mode==='unknown')throw Error('missing');return {id:q.performanceId,shiftId:q.shiftId,personId:q.personId,status:mode};}});
 assert.equal(app.reconcile(staff,roster,'shift').status,'linked');
 assert.equal(f.state().shifts[0].revision,original.revision);
 mode='unknown';assert.equal(app.reconcile(admin,roster,'shift').status,'reviewRequired');
 assert.equal(f.state().shifts[0].performance.status,'registered');
 mode='annulled';assert.equal(app.reconcile(admin,roster,'shift').status,'annulled');
 const after=f.state().shifts[0];assert.equal(after.performance.status,'annulled');
 assert.equal(after.status,original.status);assert.deepEqual(after.attendance,original.attendance);
 assert.equal(after.revision,original.revision+1);assert.equal(h.calls(),1);
 assert.equal(app.reconcile(staff,roster,'shift').status,'annulled');assert.equal(calls,4);
});

test('notification preflight skips without durable claim, checks freshness again before delivery',()=>{
 const f=fixture(false);f.time(at('09:00'));let allow=false,attempts=0,pre=0,fresh=0;
 const cfg={enabled:true,activeFrom:at('07:00'),reminderMinutes:60,graceMinutes:30};
 const app=()=>N.create({repository:f.repository,clock:f.clock,config:()=>cfg,recipients:()=>({adminIds:[admin.id],roster}),
  withGuard(fn){return fn({assertActive(){}});},
  preflight(n,l,c){assert.ok(f.locked());assert.equal(c.row.id,n.shiftId);pre++;return allow;},
  verifyFresh(n,l,c){assert.ok(f.locked());assert.equal(c.row.personId,n.personId);fresh++;return true;},
  deliver(){assert.ok(f.locked());attempts++;return true;}});
 assert.equal(app().run().attempted,0);assert.equal(pre,2);assert.equal(fresh,0);
 assert.equal((f.state().notificationLedger||[]).length,0);
 allow=true;assert.equal(app().run().sent,2);assert.equal(fresh,2);assert.equal(attempts,2);
 assert.equal(app().run().attempted,0);
});

test('automatic annulment reconciliation selects only journal hints and requires fresh authoritative proof',()=>{
 const f=fixture(),h=handoff(f);assert.equal(h.create().submit(staff,roster,h.request).status,'linked');
 const original=f.state().shifts[0];let mode='registered',hints=[],allowed=true,reads=0;
 const app=H.create({repository:f.repository,domain:D,integration:I,digest,clock:f.clock,
  authorize:()=>allowed,validateLegacy(){assert.fail('no validation');},assertUnused(){assert.fail('no reservation');},saveLegacy(){assert.fail('no save');},readAuthoritative(){assert.fail('no reservation');},
  readLinkedStatus(q){assert.ok(f.locked());reads++;if(mode==='unknown')throw Error('uncertain');return {id:q.performanceId,shiftId:q.shiftId,personId:q.personId,status:mode};}});
 const read=()=>{assert.ok(f.locked());return hints;};
 assert.throws(()=>app.syncAnnulments(staff,roster,read),/FORBIDDEN/);
 assert.deepEqual(app.syncAnnulments(admin,roster,read),{checked:0,annulled:0,reviewRequired:0});assert.equal(reads,0);
 hints=[perf];assert.deepEqual(app.syncAnnulments(admin,roster,read),{checked:1,annulled:0,reviewRequired:1});
 mode='unknown';assert.equal(app.syncAnnulments(admin,roster,read).reviewRequired,1);
 assert.deepEqual(f.state().shifts[0],original);
 mode='annulled';assert.deepEqual(app.syncAnnulments(admin,roster,read),{checked:1,annulled:1,reviewRequired:0});
 assert.equal(f.state().shifts[0].performance.status,'annulled');assert.deepEqual(f.state().shifts[0].attendance,original.attendance);assert.equal(h.calls(),1);
 assert.equal(app.syncAnnulments(admin,roster,read).checked,0);
 allowed=false;assert.throws(()=>app.syncAnnulments(admin,roster,read),/FORBIDDEN/);
});

test('retire a never-armed reservation after recovered commit and reject stale operations or reuse of retired UUID',()=>{
 const f=fixture(),h=handoff(f);f.lose();
 assert.equal(h.create().submit(staff,roster,h.request).status,'reviewRequired');assert.equal(h.calls(),0);
 const old=f.state().shifts[0];assert.equal(old.performanceIntent.phase,'reserved');
 const close={shiftId:old.id,expectedRevision:old.revision,operationId:crypto.randomUUID(),reason:'Verifica archivio'};
 assert.throws(()=>h.create().retire(staff,roster,close),/FORBIDDEN/);
 assert.throws(()=>h.create().retire(admin,roster,{...close,expectedRevision:3}),/PERFORMANCE_SAVE_REVIEW_REQUIRED/);
 h.retirable(false);assert.throws(()=>h.create().retire(admin,roster,close),/PERFORMANCE_SAVE_REVIEW_REQUIRED/);
 h.retirable(true);assert.equal(h.create().retire(admin,roster,close).status,'retired');
 const row=f.state().shifts[0];assert.equal(row.performanceIntent,undefined);assert.deepEqual(row.retiredPerformanceIds,[perf]);assert.deepEqual(row.attendance,old.attendance);
 assert.throws(()=>f.repository.fencePerformance(staff,{id:'handoff-arm-'+perf,type:'armPerformanceSave',entityId:'shift',expectedRevision:old.revision,performanceId:perf},f.clock(),roster,()=>true),/PERFORMANCE_SAVE_REVIEW_REQUIRED/);
 assert.throws(()=>h.create().submit(staff,roster,{...h.request,expectedRevision:row.revision,operationId:crypto.randomUUID()}),/PERFORMANCE_ID_ALREADY_USED/);
 assert.equal(h.calls(),0);
 const next={...h.request,operationId:crypto.randomUUID(),expectedRevision:row.revision,payload:{...h.request.payload,id:crypto.randomUUID()}};
 assert.equal(h.create().submit(staff,roster,next).status,'reviewRequired'); // fixture readback knows only original ID
 assert.equal(h.calls(),1);assert.notEqual(f.state().shifts[0].performanceIntent.id,perf);
});
test('explicit no-write conflict permits closure, unknown send cannot be closed even with absent legacy row',()=>{
 for(const mode of ['conflict','before','wrong']){
  const f=fixture(),h=handoff(f,mode);assert.equal(h.create().submit(staff,roster,h.request).status,'reviewRequired');assert.equal(h.calls(),1);
  const old=f.state().shifts[0],close={shiftId:'shift',expectedRevision:old.revision,operationId:crypto.randomUUID(),reason:'Verifica'};
  assert.equal(old.performanceIntent.phase,mode==='conflict'?'notWritten':'armed');
  if(mode==='conflict')assert.equal(h.create().retire(admin,roster,close).status,'retired');
  else{assert.throws(()=>h.create().retire(admin,roster,close),/PERFORMANCE_SAVE_REVIEW_REQUIRED/);assert.deepEqual(f.state().shifts[0],old);}
  assert.equal(h.calls(),1);
 }
});
test('arm and retire are mutually exclusive and ordinary commands cannot change fence phase',()=>{
 const f=fixture(),h=handoff(f);f.lose();h.create().submit(staff,roster,h.request);
 const old=f.state().shifts[0],c={id:'handoff-arm-'+perf,type:'armPerformanceSave',entityId:'shift',expectedRevision:old.revision,performanceId:perf};
 assert.throws(()=>f.repository.execute(staff,c,f.clock(),roster),/VERIFIED_PERFORMANCE_REQUIRED/);
 assert.throws(()=>f.repository.fencePerformance(admin,c,f.clock(),roster,()=>true),/FORBIDDEN/);
 assert.equal(f.repository.fencePerformance(staff,c,f.clock(),roster,()=>true).saveAllowed,true);
 assert.equal(f.repository.fencePerformance(staff,c,f.clock(),roster,()=>true).saveAllowed,false);
 const row=f.state().shifts[0];
 assert.throws(()=>h.create().retire(admin,roster,{shiftId:'shift',expectedRevision:row.revision,operationId:crypto.randomUUID(),reason:'Verifica'}),/PERFORMANCE_SAVE_REVIEW_REQUIRED/);
 assert.equal(h.calls(),0);
});
