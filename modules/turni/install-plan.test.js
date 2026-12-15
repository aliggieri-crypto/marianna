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

const observation=(gridColumns=22)=>({...original,performance:{id:10,gridColumns,gridRows:4,lastColumn:22,legacyHeaders:[...I.legacyHeaders],legacyDigest:digest('fixture-legacy'),reservedCells:gridColumns===22?[]:Array.from({length:4},()=>Array(Math.min(gridColumns-22,2)).fill(null)),mergeFree:true,protectionFree:true}});
test('extension plan independently writes only W1:X1 and appends missing grid columns',()=>{
 assert.deepEqual(I.extensionHeaders,require('./service-readers').headers);
 for(const width of [22,23,24,26]){
  const input=observation(width),before=JSON.stringify(input),p=I.prepareExtension(input);
  assert.equal(JSON.stringify(input),before);assert.equal(p.executable,false);assert.equal(p.requiresSeparateAuthorization,true);assert.equal(p.operation,'EXTEND_PRESTAZIONI');
  assert.equal(p.requests.length,width<24?2:1);
  if(width<24)assert.deepEqual(p.requests[0],{appendDimension:{sheetId:10,dimension:'COLUMNS',length:24-width}});
  assert.deepEqual(p.requests.at(-1),{updateCells:{start:{sheetId:10,rowIndex:0,columnIndex:22},rows:[{values:I.extensionHeaders.map(stringValue=>({userEnteredValue:{stringValue}}))}],fields:'userEnteredValue'}});
  assert.equal(p.expectedGridColumns,Math.max(24,width));
  assert.equal(I.inspectExtension(p,input),'NO_EXTENSION_OBSERVED');
  const observed=observation(p.expectedGridColumns);observed.performance.lastColumn=24;
  observed.performance.reservedCells[0]=I.extensionHeaders.map(stringValue=>({userEnteredValue:{stringValue}}));
  assert.equal(I.inspectExtension(p,observed),'EXTENSION_PRESENT_VERIFY_CONTENT');
  observed.performance.reservedCells[2][0]={userEnteredValue:{stringValue:'unexpected'}};
  assert.equal(I.inspectExtension(p,observed),'REVIEW_REQUIRED');
  observed.performance.legacyDigest=digest('changed');
  assert.equal(I.inspectExtension(p,observed),'LEGACY_INVENTORY_CHANGED');
 }
});
test('extension refuses unknown schemas, missing observations, reserved formulas and collisions, never authorizes retry',()=>{
 const bad=(edit,code)=>{const x=observation(24);edit(x);err(()=>I.prepareExtension(x),code);};
 bad(x=>x.environment='PROD','ARCHIVE_NOT_AUTHORIZED');
 bad(x=>x.performance.id=11,'SERVICE_SHEET_BINDING');
 bad(x=>x.performance.legacyHeaders[14]='Other','SERVICE_LEGACY_SCHEMA');
 bad(x=>x.performance.legacyDigest='bad','SERVICE_LEGACY_SCHEMA');
 bad(x=>x.performance.reservedCells.pop(),'SERVICE_RESERVED_OBSERVATION');
 bad(x=>x.performance.reservedCells[2][1]={userEnteredValue:{formulaValue:'=A1'}},'SERVICE_EXTENSION_COLLISION');
 bad(x=>x.performance.reservedCells[0][0]={note:'existing'},'SERVICE_EXTENSION_COLLISION');
 bad(x=>x.performance.mergeFree=false,'SERVICE_RESERVED_REVIEW');
 bad(x=>x.performance.protectionFree=false,'SERVICE_RESERVED_REVIEW');
 bad(x=>x.performance.lastColumn=24,'SERVICE_EXTENSION_COLLISION');
 const p=I.prepareExtension(observation(22)),partial=observation(24);
 assert.equal(I.inspectExtension(p,partial),'REVIEW_REQUIRED');
 partial.sheets.pop();assert.equal(I.inspectExtension(p,partial),'LEGACY_INVENTORY_CHANGED');
});
