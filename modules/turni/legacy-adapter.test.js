'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const A=require('./legacy-adapter'),H=require('./performance-handoff'),E=require('./legacy-evidence');
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
const id='11111111-1111-4111-8111-111111111111',actor={role:'staff',id:'sara'};
const p={id,person:'sara',date:'2026-12-15',start:'09:30',end:'10:42',activity:'Assistenza',mezzo:'',notes:'=nota',ticketCents:0,withForfait:false};
function fixture(verifyFence=null){
 let rows=[],audit=[],plans=[],formula=false,allowed=true,locked=false,calls=0,conflict=false;
 const sheet=(data,width)=>({getLastRow:()=>data.length+1,getRange(r,c,n,w){assert.equal(w,width);return {getValues:()=>data.slice(r-2,r-2+n),getFormulas:()=>Array.from({length:n},()=>Array(width).fill(formula?'=1':''))};}});
 const adapter=A.create({H,E,digest,archive:()=>({getSheetByName:n=>n==='Prestazioni'?sheet(rows,22):n==='Audit'?sheet(audit,6):n==='Registro correzioni prestazioni'?{}:null}),
  authorized:(role,identity)=>allowed&&((role==='staff'&&identity==='sara')||(role==='admin'&&identity==='manager@example.invalid')||(role==='owner'&&identity==='owner@example.invalid')),validate:x=>({...x,minutes:72}),
  save(x,who,role,guard){calls++;assert.equal(who,'sara');assert.equal(role,'assistente');locked=true;try{if(!guard({hasLock:()=>locked}))throw Error('guard');if(conflict)return {test:true,conflict:true,message:'Fixture conflict'};rows.push([x.id,'timestamp',x.date,x.person,'A',x.start,x.end,1.2,x.activity,x.mezzo,x.ticketCents/100,0,'','','In attesa','','Area personale TEST','','',x.notes,'','Non saldato']);audit.push(['timestamp','REGISTRA_PRESTAZIONE_TEST',who,role,x.id,'']);}finally{locked=false;}},
  normalizeRow:x=>x,date:x=>x,cents:x=>Math.round(Number(x||0)*100),readPlans:()=>plans,effectiveRows:x=>x,verifyFence});
 const api=adapter.make('sara','staff',actor);
 const q={performanceId:id,personId:'sara',shiftId:'shift',originalActorRole:'staff',originalActorId:'sara',expectedDigest:digest(H.canonical(H.normalized(p)))};
 const manager=adapter.make('manager@example.invalid','admin',{role:'admin',id:'manager-a'});
 const owner=adapter.make('owner@example.invalid','owner',{role:'owner',id:'manager-b'});
 return {api,manager,owner,q,rows,audit,plans,formula:v=>formula=v,allow:v=>allowed=v,calls:()=>calls,locked:()=>locked,conflict:v=>conflict=v};
}
test('legacy adapter saves through existing registrar callback, proves exact row/audit and prevents reused IDs',()=>{
 const f=fixture();assert.equal(f.api.assertUnused(id,actor),true);f.api.saveLegacy(p,actor);
 assert.equal(f.calls(),1);assert.equal(f.locked(),false);
 assert.equal(f.api.assertUnused(id,actor),false);
 assert.equal(f.api.readAuthoritative(f.q).status,'registered');
 assert.throws(()=>f.api.saveLegacy(p,actor),/guard/);assert.equal(f.rows.length,1);
});
test('legacy adapter blocks formula, wrong source/person, duplicate audit, correction before link and revoked access',()=>{
 const f=fixture();f.api.saveLegacy(p,actor);
 f.formula(true);assert.throws(()=>f.api.readAuthoritative(f.q));f.formula(false);
 f.rows[0][16]='Admin manuale TEST';assert.throws(()=>f.api.readAuthoritative(f.q));f.rows[0][16]='Area personale TEST';
 f.audit.push(f.audit[0]);assert.throws(()=>f.api.readAuthoritative(f.q));f.audit.pop();
 f.plans.push({event:{shiftId:id,action:'CORREGGI'}});assert.throws(()=>f.api.readAuthoritative(f.q));f.plans.pop();
 f.rows[0][14]='Annullato';assert.throws(()=>f.api.readAuthoritative(f.q));f.rows[0][14]='In attesa';
 f.allow(false);assert.throws(()=>f.api.assertUnused(id,actor));assert.throws(()=>f.api.readAuthoritative(f.q));
});

test('explicit manual association: manager or owner proves an existing exact ID without another save',()=>{
 const f=fixture();f.api.saveLegacy(p,actor);
 const q={performanceId:id,shiftId:'shift',personId:'sara',operation:'linkPerformance'};
 const expected={id,shiftId:'shift',personId:'sara',origin:'explicitManualAssociation',status:'registered'};
 assert.deepEqual(f.manager.readManualAssociation(q),expected);
 assert.deepEqual(f.owner.readManualAssociation(q),expected);
 f.rows[0][16]='Admin manuale TEST';f.audit[0][2]='manager@example.invalid';f.audit[0][3]='amministratore';
 assert.deepEqual(f.manager.readManualAssociation(q),expected);
 assert.equal(f.calls(),1);assert.equal(f.rows.length,1);
});
test('explicit association fails closed for unauthorized, mismatched, uncertain or annulled evidence',()=>{
 const f=fixture();f.api.saveLegacy(p,actor);
 const q={performanceId:id,shiftId:'shift',personId:'sara',operation:'linkPerformance'};
 assert.throws(()=>f.api.readManualAssociation(q),/FORBIDDEN/);
 assert.throws(()=>f.manager.readManualAssociation({...q,personId:'sonia'}));
 assert.throws(()=>f.manager.readManualAssociation({...q,performanceId:'unknown'}));
 assert.throws(()=>f.manager.readManualAssociation({...q,operation:'voidPerformanceLink'}));
 f.audit.push(f.audit[0]);assert.throws(()=>f.manager.readManualAssociation(q));f.audit.pop();
 f.rows.push(f.rows[0]);assert.throws(()=>f.manager.readManualAssociation(q));f.rows.pop();
 f.formula(true);assert.throws(()=>f.manager.readManualAssociation(q));f.formula(false);
 f.audit[0][2]='sonia';assert.throws(()=>f.manager.readManualAssociation(q));f.audit[0][2]='sara';
 f.plans.push({event:{shiftId:id,action:'CORREGGI'}});assert.throws(()=>f.manager.readManualAssociation(q));f.plans.pop();
 f.rows[0][14]='Annullato';assert.throws(()=>f.manager.readManualAssociation(q));f.rows[0][14]='In attesa';
 f.allow(false);assert.throws(()=>f.manager.readManualAssociation(q),/FORBIDDEN/);
 assert.equal(f.calls(),1);
});

test('association preview fingerprints the current normalized data, not merely the ID',()=>{
 const f=fixture();f.api.saveLegacy(p,actor);
 const q={performanceId:id,shiftId:'shift',personId:'sara',operation:'linkPerformance',preview:true};
 const before=f.manager.readManualAssociation(q).preview;
 assert.equal(before.date,p.date);assert.equal(before.start,p.start);assert.match(before.fingerprint,/^[a-f0-9]{64}$/);
 f.rows[0][19]='Different note';
 const after=f.manager.readManualAssociation(q).preview;
 assert.notEqual(after.fingerprint,before.fingerprint);
 assert.equal(after.notes,undefined);assert.equal(after.registrationActor,undefined);
});
test('existing link survives corrections, but annulment requires coherent row, event and audit',()=>{
 const f=fixture();f.api.saveLegacy(p,actor);
 const q={performanceId:id,shiftId:'shift',personId:'sara'};
 assert.equal(f.api.readLinkedStatus(q).status,'registered');
 assert.throws(()=>f.api.readLinkedStatus({...q,personId:'sonia'}),/FORBIDDEN/);
 f.plans.push({event:{shiftId:id,action:'CORREGGI',operation:'MODIFICA'}});
 f.rows[0][5]='09:45';
 assert.equal(f.manager.readLinkedStatus(q).status,'registered');
 const before=f.rows[0].slice();f.rows[0][14]='Annullato';const after=f.rows[0].slice();
 assert.throws(()=>f.manager.readLinkedStatus(q));
 const requestId='void-fixture',actorId='manager@example.invalid';
 f.plans.push({event:{requestId,shiftId:id,person:'sara',actor:actorId,role:'amministratore',action:'CORREGGI',operation:'ANNULLA',before,after}});
 assert.throws(()=>f.manager.readLinkedStatus(q));
 f.audit.push(['timestamp','FLUSSO_PRESTAZIONI_TEST',actorId,'amministratore',id,'CORREGGI · ANNULLA · '+requestId]);
 assert.equal(f.manager.readLinkedStatus(q).status,'annulled');
 f.audit.push(f.audit.at(-1));assert.throws(()=>f.manager.readLinkedStatus(q));f.audit.pop();
 f.rows[0][5]='09:46';assert.throws(()=>f.manager.readLinkedStatus(q));
 assert.equal(f.calls(),1);
});

test('choice list only returns same person/date, excludes used IDs, duplicates and corrected rows',()=>{
 const f=fixture();f.api.saveLegacy(p,actor);
 const q={personId:'sara',date:p.date,excludedIds:[]};
 const q2='22222222-2222-4222-8222-222222222222',q3='33333333-3333-4333-8333-333333333333';
 const other=f.rows[0].slice();other[0]=q2;other[3]='sonia';f.rows.push(other);
 const later=f.rows[0].slice();later[0]=q3;later[2]='2026-12-16';f.rows.push(later);
 assert.deepEqual(f.manager.readManualCandidates(q),[{performanceId:id,date:p.date,start:p.start,end:p.end,activity:p.activity,state:'In attesa'}]);
 assert.deepEqual(f.manager.readManualCandidates({...q,excludedIds:[id]}),[]);
 assert.deepEqual(f.manager.readManualCandidates({...q,date:'2026-12-16'}).map(x=>x.performanceId),[q3]);
 assert.throws(()=>f.api.readManualCandidates(q),/FORBIDDEN/);
 f.rows.push(f.rows[0]);assert.deepEqual(f.manager.readManualCandidates(q),[]);f.rows.pop();
 f.plans.push({event:{shiftId:id,action:'CORREGGI'}});assert.deepEqual(f.manager.readManualCandidates(q),[]);
});

test('retirement evidence requires no row, audit, correction or formula identifiers and manager authorization',()=>{
 const f=fixture(),m={role:'admin',id:'manager-a'};
 assert.equal(f.manager.assertRetirable(id,m),true);
 assert.throws(()=>f.api.assertRetirable(id,actor),/FORBIDDEN/);
 f.plans.push({event:{shiftId:id.toUpperCase(),action:'CORREGGI'}});assert.equal(f.manager.assertRetirable(id,m),false);f.plans.pop();
 f.audit.push(['t','OTHER','x','r','unrelated','']);f.formula(true);assert.equal(f.manager.assertRetirable(id,m),false);f.formula(false);
 f.audit.push(['t','OTHER','x','r',id,'']);assert.equal(f.manager.assertRetirable(id,m),false);f.audit.pop();
 f.api.saveLegacy(p,actor);assert.equal(f.manager.assertRetirable(id,m),false);
});
test('legacy guard verifies exact durable arm under registrar lock and only explicit conflict proves no write',()=>{
 let allowed=false,checks=0;
 const f=fixture((lock,fence,a,person)=>{assert.equal(lock.hasLock(),true);assert.equal(f.locked(),true);assert.equal(fence.shiftId,'shift');assert.equal(a.id,'sara');assert.equal(person,'sara');checks++;return allowed;});
 const fence={shiftId:'shift',performanceId:id,payloadDigest:digest(H.canonical(H.normalized(p)))};
 assert.throws(()=>f.api.saveLegacy(p,actor,fence),/guard/);assert.equal(f.rows.length,0);
 allowed=true;assert.throws(()=>f.api.saveLegacy(p,actor,{...fence,payloadDigest:'0'.repeat(64)}),/guard/);
 assert.equal(checks,1);
 f.conflict(true);assert.deepEqual(f.api.saveLegacy(p,actor,fence),{status:'definitelyNotWritten'});assert.equal(f.rows.length,0);assert.equal(f.audit.length,0);
 f.conflict(false);f.api.saveLegacy(p,actor,fence);assert.equal(f.rows.length,1);
});
