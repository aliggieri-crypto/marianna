'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const D=require('./domain'),R=require('./repository'),P=require('./sheets-port'),I=require('./install-plan');
const digest=s=>crypto.createHash('sha256').update(s,'utf8').digest('hex');
const original={environment:'TEST',title:'Marianna – archivio test prestazioni (non usare per dati reali)',timezone:'Europe/Rome',sheets:[{name:'Prestazioni',id:10},{name:'Persone',id:11},{name:'Audit',id:12}]};
const ids=Object.fromEntries(Object.keys(P.names).map((k,i)=>[k,100+i]));
const plan=()=>I.prepare(D,R,P,digest,original,ids);
const err=(fn,code)=>assert.throws(fn,e=>e.code===code);
test('offline plan adds only six new sheets, headers and empty digest, no existing sheet mutation',()=>{
 const p=plan();
 assert.equal(p.requests.length,12);assert.equal(p.executable,false);assert.equal(p.requiresSeparateAuthorization,true);
 assert.deepEqual(p.preserved,original.sheets);
 const expected=P.initialRows(R,D,digest);
 for(let i=0;i<6;i++){
  const key=Object.keys(ids)[i],add=p.requests[i*2].addSheet.properties,update=p.requests[i*2+1].updateCells;
  assert.equal(add.sheetId,ids[key]);assert.equal(add.title,P.names[key]);assert.equal(update.start.sheetId,ids[key]);
  assert.deepEqual(update.rows.map(r=>r.values.map(c=>c.userEnteredValue.stringValue??c.userEnteredValue.numberValue)),expected[key]);
 }
 assert.equal(p.initialDigest,R.encode(D.empty(),digest).digest);
});
test('refuses PROD, wrong archive, timezone, collisions and duplicate ID bindings',()=>{
 err(()=>I.prepare(D,R,P,digest,{...original,environment:'PROD'},ids),'ARCHIVE_NOT_AUTHORIZED');
 err(()=>I.prepare(D,R,P,digest,{...original,title:'other'},ids),'ARCHIVE_NOT_AUTHORIZED');
 err(()=>I.prepare(D,R,P,digest,{...original,timezone:'UTC'},ids),'ARCHIVE_NOT_AUTHORIZED');
 err(()=>I.prepare(D,R,P,digest,original,{...ids,meta:10}),'INSTALL_COLLISION');
 err(()=>I.prepare(D,R,P,digest,original,{...ids,meta:ids.shifts}),'INVALID_SHEET_BINDING');
 err(()=>I.prepare(D,R,P,digest,{...original,sheets:[...original.sheets,{id:20,name:'turni META'}]},ids),'INSTALL_COLLISION');
});
test('observation distinguishes no addition, full schema, partial and changed legacy without retry',()=>{
 const p=plan(),added=Object.keys(ids).map(k=>({id:ids[k],name:P.names[k]}));
 assert.equal(I.inspect(p,original),'NO_ADDITIONS_OBSERVED');
 assert.equal(I.inspect(p,{...original,sheets:[...original.sheets,...added]}),'SCHEMA_PRESENT_VERIFY_CONTENT');
 assert.equal(I.inspect(p,{...original,sheets:[...original.sheets,added[0]]}),'REVIEW_REQUIRED');
 assert.equal(I.inspect(p,{...original,sheets:[...original.sheets,{id:ids.meta,name:'other'}]}),'REVIEW_REQUIRED');
 assert.equal(I.inspect(p,{...original,sheets:original.sheets.slice(1)}),'LEGACY_INVENTORY_CHANGED');
});
test('readiness never derives consent from a green suite; backups, parity and live checks required',()=>{
 const e={environment:'TEST',baseline:Object.fromEntries(Object.entries({central:59,admin:82,personal:75,staff:35}).map(([r,v])=>[r,{version:v,fresh:true,editorReconciled:true,backupVerified:true,rollbackVerified:true}]))};
 assert.equal(I.readiness(e).ready,false);assert.ok(I.readiness(e).missing.includes('TEST_CONSENT'));
 for(const k of ['archiveBackupVerified','schemaReviewed','runtimeVerified','authVerified','parityVerified','releasePathVerified','writerIsolationVerified','specificTestConsent'])e[k]=true;
 assert.deepEqual(I.readiness(e),{ready:true,missing:[]});
 e.baseline.admin.version=81;e.baseline.personal.version=74;
 assert.deepEqual(I.readiness(e),{ready:false,missing:['BASELINE_admin','BASELINE_personal']});
 e.baseline.admin.version=82;e.baseline.personal.version=75;
 e.baseline.staff.editorReconciled=false;
 assert.deepEqual(I.readiness(e),{ready:false,missing:['BASELINE_staff']});
 assert.equal(I.readiness({...e,environment:'PROD'}).ready,false);
});
