'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const T=require('./candidate'),C=require('./service-candidate'),D=require('./domain'),I=require('./service-interval');
const read=f=>fs.readFileSync(path.resolve(__dirname,'../..',f),'utf8'),backend=n=>read('backend/'+n+'.gs'),k=n=>n+'|SERVER_JS',m='appsscript|JSON';
const sources=Object.fromEntries(C.files.map(n=>[n,read('modules/turni/'+n)]));
function fixture(){
 const web={central:{[k('Codice')]:backend('PonteArchivioPrivatoTest'),[m]:'{}'},admin:{'Admin|HTML':read('backend/Admin.html'),[k('PonteAdminClientTest')]:backend('PonteAdminClientTest'),[m]:'{}'},personal:{'PonteMarianna|HTML':read('backend/PonteMarianna.html'),[k('Codice')]:backend('PonteIdentitaMariannaTest'),[m]:'{}'},staff:{'AreaPersonale|HTML':read('backend/AreaPersonale.html'),[k('Codice')]:backend('Prestazioni'),[k('NotificheComuniTest')]:backend('NotificheComuniTest'),[m]:'{}'}};
 for(const n of ['RegistrazionePrestazioniPonteTest','PagamentiCentraliPonteTest','ReportPrestazioniPonteTest','RettificheSaldateTest','CorrezioniPrestazioniTest','FlussoCorrezioniPrestazioniTest','ArchivioCorrezioniPrestazioniTest','NotificheComuniTest','NotifichePonteTest','ArchivioAdminMultiTest'])web.central[k(n)]=backend(n);
 const head=JSON.parse(JSON.stringify(web));Object.assign(head.central,{[k('AttivaCorrezioniTest')]:'// owner helper',[k('VerificaCanaleCorrezioniTest')]:'// review helper',[m]:'{"runtimeVersion":"V8"}'});
 head.staff[k('VerificaCanaleCorrezioniTest')]='// private staff helper';
 return {web,head};
}
test('combined candidate composes all accounting builders with existing turni candidate, no release authorization',()=>{
 const {web,head}=fixture(),before=JSON.stringify({web,head}),r=C.prepare(web,head,sources);
 assert.equal(JSON.stringify({web,head}),before);
 assert.equal(r.executable,false);assert.equal(r.releaseAllowed,false);assert.equal(r.writerAllowed,false);
 assert.ok(r.blockers.includes('EXTENDED_WRITER_RUNTIME_NOT_VERIFIED'));
 assert.deepEqual(r.changes.central.map(x=>x.split('|')[0]),['ArchivioAdminMultiTest','ArchivioCorrezioniPrestazioniTest','Codice','CorrezioniPrestazioniTest','FlussoCorrezioniPrestazioniTest','NotificheComuniTest','NotifichePonteTest','PagamentiCentraliPonteTest','RegistrazionePrestazioniPonteTest','ReportPrestazioniPonteTest','RettificheSaldateTest','TurniBridgeCandidateTest','TurniServiceCandidateTest']);
 assert.deepEqual(r.changes.staff,['AreaPersonale|HTML',k('Codice'),k('NotificheComuniTest'),k('TurniServiceCandidateTest')]);
 for(const role of Object.keys(web)){
  assert.equal(r.web[role][m],web[role][m]);assert.equal(r.head[role][m],head[role][m]);
  for(const candidate of [r.web[role],r.head[role]]){
   const units=Object.entries(candidate).filter(([n])=>n.endsWith('|SERVER_JS'));
   for(const [n,s] of units)new vm.Script(s);
   new vm.Script(units.map(([n,s])=>s).join('\n;\n'));
  }
 }
 assert.equal(r.head.central[k('AttivaCorrezioniTest')],head.central[k('AttivaCorrezioniTest')]);
 assert.equal(r.head.staff[k('VerificaCanaleCorrezioniTest')],head.staff[k('VerificaCanaleCorrezioniTest')]);
});
test('scoped helper is lazy, does not create generic globals, calculates chronological duration in both projects',()=>{
 const {web,head}=fixture(),r=C.prepare(web,head,sources);
 const row=I.extend(D,['fixture','ts','2026-12-15','sara','Sara','09:00','10:00',1,'Assistenza','',0,0,'','','Approvato','','Area personale TEST','','','','','Non saldato'],'2026-12-15T22:00+01:00','2026-12-16T06:00+01:00');
 for(const role of ['central','staff']){
  const ctx=vm.createContext({Intl:undefined,row,dataPonte_:v=>String(v)});
  vm.runInContext(r.web[role][k('TurniServiceCandidateTest')],ctx);
  assert.equal(vm.runInContext('typeof turniServiceCacheTest_',ctx),'undefined');
  assert.equal(vm.runInContext('typeof D+":"+typeof S+":"+typeof headers',ctx),'undefined:undefined:undefined');
  ctx.Intl=Intl;
  assert.equal(vm.runInContext("turniServiceDuration_(row,0,row[2],row[5],row[6])",ctx),480);
  assert.equal(vm.runInContext("turniServiceRuntimeTest_()===turniServiceRuntimeTest_()",ctx),true);
  assert.equal(vm.runInContext("typeof D+':'+typeof S+':'+typeof headers",ctx),'undefined:undefined:undefined');
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(turniServiceHeadersTest_())',ctx)),['Inizio servizio ISO','Fine servizio ISO']);
 }
});
test('unknown unit drift or helper collision fails closed, existing builder unchanged',()=>{
 const {web,head}=fixture();
 delete web.central[k('ArchivioAdminMultiTest')];delete head.central[k('ArchivioAdminMultiTest')];
 assert.throws(()=>C.prepare(web,head,sources),e=>e.code==='SERVICE_CANDIDATE_UNIT_MISSING');
 const f=fixture();f.web.staff[k('TurniServiceCandidateTest')]='x';f.head.staff[k('TurniServiceCandidateTest')]='x';
 assert.throws(()=>C.prepare(f.web,f.head,sources),e=>e.code==='SERVICE_CANDIDATE_COLLISION');
 assert.equal(T.prepare(web,head,sources).releaseAllowed,false);
});
test('combined candidate fences extended archive before turni or correction write, even if ordinary flags are true',()=>{
 const {web,head}=fixture(),r=C.prepare(web,head,sources);
 let width=24,called=0;
 const book={getSheetByName:n=>({getLastColumn:()=>width})};
 const ctx=vm.createContext({book,scritturePrestazioniAbilitateTest_:()=>true,contestoArchivioPrestazioniTest_:()=>book,LockService:{getScriptLock(){called++;throw Error('must not acquire');}}});
 vm.runInContext(r.web.central[k('TurniServiceCandidateTest')],ctx);
 assert.throws(()=>vm.runInContext('turniServiceSchemaGuardTest_(book)',ctx),/TURNI_EXTENDED_SCHEMA_BLOCKED/);
 const source=r.web.central[k('ArchivioCorrezioniPrestazioniTest')],a=source.indexOf('function salvaFlussoPrestazioniCentraleTest_('),b=source.indexOf('/** Admin-only preview input.',a);
 vm.runInContext(source.slice(a,b),ctx);
 assert.throws(()=>vm.runInContext("salvaFlussoPrestazioniCentraleTest_('fixture','amministratore','{}','',true)",ctx),/TURNI_EXTENDED_SCHEMA_BLOCKED/);
 assert.equal(called,0);
 width=22;assert.doesNotThrow(()=>vm.runInContext('turniServiceSchemaGuardTest_(book)',ctx));
 ctx.cmd=JSON.stringify({action:'CORREGGI',operation:'RETTIFICA',edit:{startLocal:'2026-12-15T22:00+01:00',endLocal:'2026-12-16T06:00+01:00'}});
 assert.throws(()=>vm.runInContext("salvaFlussoPrestazioniCentraleTest_('fixture','amministratore',cmd,'a'.repeat(64),true)",ctx),/TURNI_EXTENDED_SCHEMA_BLOCKED/);
 assert.equal(called,0);

 const bridge=r.web.central[k('TurniBridgeCandidateTest')];
 assert.equal((bridge.match(/turniServiceSchemaGuardTest_\(/g)||[]).length,7);
 assert.ok(bridge.includes("if(typeof turniServiceSchemaGuardTest_==='function')turniServiceSchemaGuardTest_(book);"));
 assert.equal((bridge.match(/readServiceRows:turniExtendedRows_/g)||[]).length,3);
 assert.ok(bridge.includes('proof.make(owner,\'admin\',actor).verifiedAnnulments(personId)'));
 assert.ok(bridge.includes('out.startLocal=v.startLocal;out.endLocal=v.endLocal;'));
 assert.ok(bridge.includes('return registraPrestazioneEstesaTurniTest_(p,who,r,guard);'));
 assert.ok(r.web.central[k('RegistrazionePrestazioniPonteTest')].includes('function registraPrestazioneEstesaTurniTest_('));
 assert.ok(bridge.includes("props.getProperty('TURNI_EXTENDED_WRITE_TEST')==='true'"));
});

const Stage=require('./staging-plan'),hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
function stageInput(){
 const {web,head}=fixture(),roles=Object.keys(web),now=1000,request='a'.repeat(32);
 const initial=Object.fromEntries(roles.map(role=>[role,{version:Stage.versions[role],latestVersion:Stage.versions[role]+5,project:hash(role+'project'),deployment:hash(role+'deployment'),metadata:hash(role+'meta'),web:web[role],head:head[role]}]));
 const backups=Object.fromEntries(roles.map(role=>[role,{verified:true,webVersion:Stage.versions[role],webDigest:Stage.sourceDigest(web[role],hash),headVersion:Stage.versions[role]+5,headDigest:Stage.sourceDigest(head[role],hash)}]));
 return {environment:'TEST',commit:'b'.repeat(40),request,initial,backups,configuration:Object.fromEntries(roles.map(r=>[r,Object.fromEntries(Stage.flags.map(f=>[f,null]))])),archive:{environment:'TEST',width:22,headerVerified:true,backupVerified:true,fingerprint:hash('archive'),legacyDigest:hash('legacy')},guard:{state:'PAUSED',quiescent:true,active:null,request,expired:false,expires:now+1000},now};
}
test('disabled staging binds native web and HEAD separately, never publishes or activates',()=>{
 const input=stageInput(),before=JSON.stringify(input),p=Stage.prepare(input,sources,hash);
 assert.equal(JSON.stringify(input),before);
 assert.equal(p.executable,false);assert.equal(p.releaseAllowed,false);assert.equal(p.writerAllowed,false);
 assert.equal(p.requiresSeparateAuthorization,true);assert.match(p.fingerprint,/^[a-f0-9]{64}$/);
 assert.deepEqual(Stage.prepare(input,sources,hash),p);
 assert.deepEqual(Object.keys(p.targets),['central','admin','personal','staff']);
 assert.deepEqual(p.steps.filter(s=>s.operation==='RESTORE_ORIGINAL_HEAD').map(s=>s.role),['central','admin','personal','staff']);
 assert.deepEqual(Object.keys(p.targets).filter(r=>p.targets[r].editorDelta),['central','staff']);
 assert.equal(p.steps.length,16);
 assert.doesNotMatch(JSON.stringify(p),/POINT_DEPLOYMENT|EXTEND_PRESTAZIONI|ENABLE_FLAG|RESUME_TRIGGER/);
 for(const role of Object.keys(p.targets)){
  const a=p.snapshots[role],b=p.targets[role],stage={version:a.version+10,digest:b.web};
  const state={project:a.project,deployment:a.deployment,metadata:a.metadata,version:a.version,web:a.web,head:a.head};
  assert.equal(Stage.inspectRole(p,role,state,null,hash),'BASELINE_OBSERVED');
  assert.equal(Stage.inspectRole(p,role,{...state,head:b.web},null,hash),'EDITOR_STAGED_VERSION_UNCERTAIN');
  assert.equal(Stage.inspectRole(p,role,{...state,head:b.web},stage,hash),'ORIGINAL_HEAD_RESTORE_REQUIRED');
  assert.equal(Stage.inspectRole(p,role,state,stage,hash),'STAGED_VERIFIED');
  assert.equal(Stage.inspectRole(p,role,{...state,version:stage.version},stage,hash),'UNEXPECTED_TARGET_OR_POINTER');
  assert.equal(Stage.inspectRole(p,role,state,{...stage,version:a.latestVersion},hash),'VERSION_RECONCILIATION_REQUIRED');
  assert.equal(Stage.inspectRole(p,role,state,{...stage,digest:hash('unknown')},hash),'VERSION_RECONCILIATION_REQUIRED');
  assert.equal(Stage.inspectRole(p,role,{...state,head:hash('unknown')},stage,hash),'UNKNOWN_EDITOR_STATE');
 }
});
test('disabled staging refuses missing or live flags, drift, wrong environment and uncertain maintenance',()=>{
 const bad=(edit,code)=>{const x=stageInput();edit(x);assert.throws(()=>Stage.prepare(x,sources,hash),e=>e.code===code);};
 bad(x=>x.environment='PROD','STAGE_BINDING');
 bad(x=>x.initial.admin.version=81,'STAGE_BASELINE');
 bad(x=>x.backups.central.headDigest=x.backups.central.webDigest,'STAGE_BACKUP_MISMATCH');
 bad(x=>x.backups.staff.verified=false,'STAGE_BACKUP_MISMATCH');
 bad(x=>x.archive.width=24,'STAGE_ARCHIVE');
 bad(x=>x.configuration.staff.TURNI_BELL_CLIENT_TEST='true','STAGE_FLAG_NOT_OFF');
 bad(x=>delete x.configuration.central.TURNI_EXTENDED_WRITE_TEST,'STAGE_FLAGS_MISSING');
 bad(x=>x.guard.active={id:'fixture'},'STAGE_NOT_QUIESCENT');
 bad(x=>x.guard.request='c'.repeat(32),'STAGE_NOT_QUIESCENT');
 const x=stageInput(),p=Stage.prepare(x,sources,hash);
 const gate={environment:'TEST',request:x.request,fingerprint:p.fingerprint,archive:x.archive.fingerprint,legacyDigest:x.archive.legacyDigest,configuration:x.configuration,guard:x.guard,now:x.now};
 assert.deepEqual(Stage.checkGate(p,gate,hash),{verified:true,executable:false});
 assert.throws(()=>Stage.checkGate(p,{...gate,now:x.guard.expires},hash),/STAGE_NOT_QUIESCENT/);
 assert.throws(()=>Stage.checkGate(p,{...gate,legacyDigest:hash('changed')},hash),/STAGE_GATE_BINDING/);
 assert.throws(()=>Stage.checkGate(p,{...gate,guard:{...x.guard,quiescent:false}},hash),/STAGE_NOT_QUIESCENT/);
 const tampered=JSON.parse(JSON.stringify(p));tampered.steps[0].after=hash('tampered');
 assert.throws(()=>Stage.checkGate(tampered,gate,hash),/STAGE_PLAN_DIGEST/);
 bad(x=>x.initial.staff.latestVersion=35,'STAGE_BACKUP_MISMATCH');
 bad(x=>x.guard.expires=x.now+1800001,'STAGE_NOT_QUIESCENT');
});

const Probe=require('./staging-probe'),install=require('./install-plan');
function probeFixture(role='central'){
 const owner='owner@example.invalid',project='test-project-'+role,archive='test-archive',title='Marianna – archivio test prestazioni (non usare per dati reali)',headers=[...install.legacyHeaders];
 const binding={environment:'TEST',role,owner:hash(owner),project:hash(project),...(role==='central'?{archive:hash(archive),headers}:{})};
 const props={ENVIRONMENT:'DEV'},marker={pause:null,active:null,lastRemote:0};let active=owner,effective=owner,script=project,held=false,reads=0,gridReads=0;
 const sheet={getMaxColumns:()=>22,getLastColumn:()=>22,getMaxRows:()=>1000,getSheetId:()=>10,getRange:()=>({getDisplayValues:()=>[headers]})};
 const book={getId:()=>archive,getName:()=>title,getSpreadsheetTimeZone:()=> 'Europe/Rome',getSheetByName:n=>n==='Prestazioni'?sheet:null};
 const meta={spreadsheetId:archive,properties:{title,timeZone:'Europe/Rome'},sheets:[{properties:{sheetId:10,title:'Prestazioni',gridProperties:{columnCount:22,rowCount:1000}}}]};
 const grid={spreadsheetId:archive,sheets:[{properties:{sheetId:10},data:[{rowData:[{values:headers.map(stringValue=>({userEnteredValue:{stringValue}}))},{values:[{userEnteredValue:{stringValue:'fixture-only'}}]}]}]}]};
 const ctx=vm.createContext({Session:{getActiveUser:()=>({getEmail:()=>active}),getEffectiveUser:()=>({getEmail:()=>effective})},ScriptApp:{getScriptId:()=>script,getProjectTriggers:()=>[{getHandlerFunction:()=> 'inviaNotificheProgrammateTest'}]},
 PropertiesService:{getScriptProperties:()=>{reads++;return {getProperty:k=>props[k]??null};}},Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(a,s)=>Array.from(require('node:crypto').createHash('sha256').update(s).digest())},
 LockService:{getScriptLock:()=>({tryLock(){assert.equal(held,false);held=true;return true;},releaseLock(){held=false;}})},archivioPonte_:()=>book,notifMaintenanceReadTest_:()=>marker,
 Sheets:{Spreadsheets:{get(id,opt){
  assert.equal(id,archive);assert.ok(held);gridReads++;
  // Reject malformed field masks rather than returning fixture data for any request.
  let depth=0;for(const ch of opt.fields){if(ch==='(')depth++;if(ch===')')depth--;assert.ok(depth>=0,'unbalanced fields');}
  assert.equal(depth,0,'unbalanced fields');
  if(opt.includeGridData){
   assert.equal(opt.fields,'spreadsheetId,sheets(properties(sheetId),data(startRow,startColumn,rowData(values(userEnteredValue,note,dataValidation))))');
   assert.equal(JSON.stringify(opt.ranges),JSON.stringify(["'Prestazioni'!A1:V1000"]));
   return grid;
  }
  assert.equal(opt.fields,'spreadsheetId,properties(title,timeZone),namedRanges,sheets(properties(sheetId,title,gridProperties),merges,protectedRanges,charts,conditionalFormats)');
  return meta;
 }}}});
 vm.runInContext(Probe.source(binding),ctx);
 return {binding,props,marker,sheet,meta,grid,ctx,held:()=>held,reads:()=>reads,gridReads:()=>gridReads,wrongOwner:()=>{active='other@example.invalid';},wrongProject:()=>{script='other-project';},
 run:()=>JSON.parse(vm.runInContext('JSON.stringify(turniStageOwnerProbeTest_())',ctx))};
}
test('owner-only staging probe observes all flags and precise archive metadata without exposing rows or property values',()=>{
 const x=probeFixture(),result=x.run();
 assert.equal(result.off,true);assert.equal(result.archive.width,22);assert.equal(result.archive.headerVerified,true);
 assert.match(result.archive.legacyDigest,/^[a-f0-9]{64}$/);assert.equal(result.triggerCount,1);assert.equal(result.runtime,null);
 assert.equal(x.held(),false);assert.equal(x.gridReads(),2);assert.doesNotMatch(JSON.stringify(result),/fixture-only|owner@example.invalid|test-project|test-archive/);
 x.props.TURNI_ENABLED_TEST='unexpected-private-value';const flagged=x.run();
 assert.equal(flagged.off,false);assert.equal(flagged.flags.TURNI_ENABLED_TEST,'NOT_OFF');assert.doesNotMatch(JSON.stringify(flagged),/unexpected-private-value/);
 x.grid.sheets[0].data[0].rowData[1].values[0].note='changed';assert.notEqual(x.run().archive.legacyDigest,result.archive.legacyDigest);
 for(const role of ['admin','personal','staff']){
  const y=probeFixture(role);assert.equal(y.run().off,true);assert.equal(y.gridReads(),0);
 }
});
test('staging probe refuses unauthorized identity, wrong project, active trigger, incomplete metadata and schema drift',()=>{
 let x=probeFixture();x.wrongOwner();assert.throws(x.run,/PROBE_OWNER_OR_PROJECT/);assert.equal(x.reads(),0);
 x=probeFixture();x.wrongProject();assert.throws(x.run,/PROBE_OWNER_OR_PROJECT/);assert.equal(x.reads(),0);
 x=probeFixture();x.marker.active={id:'fixture'};assert.throws(x.run,/PROBE_ACTIVE/);assert.equal(x.held(),false);
 x=probeFixture();x.sheet.getMaxColumns=()=>24;assert.throws(x.run,/PROBE_SCHEMA/);assert.equal(x.held(),false);
 x=probeFixture();x.meta.sheets=[];assert.throws(x.run,/PROBE_METADATA/);assert.equal(x.held(),false);
 x=probeFixture();x.grid.sheets[0].data[0].rowData=[];assert.throws(x.run,/PROBE_GRID/);assert.equal(x.held(),false);
 assert.throws(()=>Probe.source({...probeFixture().binding,environment:'PROD'}),/PROBE_BINDING/);
 assert.throws(()=>Probe.source({...probeFixture().binding,headers:[]}),/PROBE_HEADERS/);
});

const Journal=require('./staging-journal');
function journalFixture(stageRole){
 const x=stageInput(),p=Stage.prepare({...x,stageRole},sources,hash);
 const gate={environment:'TEST',request:x.request,fingerprint:p.fingerprint,archive:p.archive,legacyDigest:p.legacyDigest,configuration:x.configuration,guard:x.guard,now:x.now};
 const all=Object.fromEntries(Object.entries(p.snapshots).map(([role,a])=>[role,{project:a.project,deployment:a.deployment,metadata:a.metadata,version:a.version,web:a.web,head:a.head,inventoryComplete:true,headBackupVerified:true,headBackup:a.headBackup,headBackupDigest:a.head,latest:a.latestVersion,matches:[]}]));
 return {p,gate,all};
}
function simulatedStep(p,all,step){
 const a=p.snapshots[step.role],b=p.targets[step.role],o=all[step.role];
 switch(step.operation){
  case 'STAGE_WEB_IN_EDITOR':o.head=b.web;break;
  case 'CREATE_NATIVE_VERSION':o.latest=a.latestVersion+1;o.matches=[{marker:Journal.marker(p,step.role),version:o.latest,digest:b.web,independentReadback:true}];break;
  case 'RESTORE_ORIGINAL_HEAD':o.head=a.head;break;
  case 'VERIFY_STAGED_ROLE':break;
  default:throw Error('fixture operation');
 }
}
test('protected staging journal simulates all sixteen steps with four exact HEAD restorations, no deployment operation',()=>{
 const {p,gate,all}=journalFixture();let j=[];
 for(const step of p.steps){
  const r=Journal.review(p,gate,j,all,hash);
  assert.deepEqual(r,{state:'NEXT_INTENT_REVIEW',role:step.role,operation:step.operation,executable:false});
  const old=j;j=Journal.intent(p,gate,j,all,hash);assert.equal(j.length,old.length+1);
  assert.equal(Journal.review(p,gate,j,all,hash).state,'RECONCILE_ONLY');
  assert.throws(()=>Journal.intent(p,gate,j,all,hash),/STAGE_NO_NEW_INTENT/);
  simulatedStep(p,all,step);j=Journal.confirm(p,gate,j,all,hash);
 }
 assert.equal(j.length,32);assert.equal(Journal.review(p,gate,j,all,hash).state,'STAGED_VERIFIED');
 assert.equal(j.filter(e=>e.kind==='VERIFIED'&&e.operation==='RESTORE_ORIGINAL_HEAD').length,4);
 for(const [role,o] of Object.entries(all)){assert.equal(o.head,p.snapshots[role].head);assert.equal(o.version,p.snapshots[role].version);}
 assert.throws(()=>Journal.intent(p,gate,j,all,hash),/STAGE_NO_NEW_INTENT/);
});
test('staging journal reconciles a lost version response only from independent unique inventory, never retries',()=>{
 const {p,gate,all}=journalFixture();let j=Journal.intent(p,gate,[],all,hash);
 assert.throws(()=>Journal.confirm(p,gate,j,all,hash),/STAGE_EDITOR_DRIFT/);
 assert.equal(Journal.recovery(p,gate,j,all,hash).state,'ORIGINAL_HEAD_OBSERVED_NO_REPLAY');
 simulatedStep(p,all,p.steps[0]);j=Journal.confirm(p,gate,j,all,hash);
 j=Journal.intent(p,gate,j,all,hash);
 assert.equal(Journal.recovery(p,gate,j,all,hash).state,'RESTORE_REVIEW_REQUIRED');
 assert.throws(()=>Journal.confirm(p,gate,j,all,hash),/STAGE_VERSION_UNCERTAIN/);
 simulatedStep(p,all,p.steps[1]);const o=all.central;
 o.matches[0].independentReadback=false;assert.throws(()=>Journal.confirm(p,gate,j,all,hash),/STAGE_VERSION_UNCERTAIN/);
 o.matches[0].independentReadback=true;o.matches.push({...o.matches[0]});assert.throws(()=>Journal.confirm(p,gate,j,all,hash),/STAGE_VERSION_UNCERTAIN/);
 o.matches.pop();const verified=Journal.confirm(p,gate,j,all,hash);
 assert.equal(verified.at(-1).version,o.latest);assert.equal(Journal.review(p,gate,verified,all,hash).operation,'RESTORE_ORIGINAL_HEAD');
});
test('staging journal blocks drift in other roles, corrupted checkpoints, backup mismatch, expiry and changed configuration',()=>{
 const {p,gate,all}=journalFixture();
 all.staff.web=hash('changed');assert.throws(()=>Journal.intent(p,gate,[],all,hash),/STAGE_POINTER_DRIFT/);all.staff.web=p.snapshots.staff.web;
 all.staff.headBackupDigest=hash('bad');assert.throws(()=>Journal.intent(p,gate,[],all,hash),/STAGE_INVENTORY_UNVERIFIED/);all.staff.headBackupDigest=p.snapshots.staff.head;
 let j=Journal.intent(p,gate,[],all,hash);
 const tampered=JSON.parse(JSON.stringify(j));tampered[0].role='staff';assert.throws(()=>Journal.review(p,gate,tampered,all,hash),/STAGE_JOURNAL_ORDER/);
 const broken=JSON.parse(JSON.stringify(j));broken[0].digest=hash('bad');assert.throws(()=>Journal.review(p,gate,broken,all,hash),/STAGE_JOURNAL_DIGEST/);
 simulatedStep(p,all,p.steps[0]);
 assert.throws(()=>Journal.confirm(p,{...gate,now:p.expires},j,all,hash),/STAGE_NOT_QUIESCENT/);
 assert.throws(()=>Journal.confirm(p,{...gate,configuration:{...gate.configuration,staff:{...gate.configuration.staff,TURNI_ENABLED_TEST:'true'}}},j,all,hash),/STAGE_FLAG_NOT_OFF/);
 all.central.head=hash('unknown');assert.equal(Journal.recovery(p,gate,j,all,hash).state,'STOP_UNKNOWN');
 all.central.head=p.targets.central.web;all.personal.latest++;assert.throws(()=>Journal.confirm(p,gate,j,all,hash),/STAGE_VERSION_DRIFT/);
});


test('staging recovery reviews expired clearance and interruption between verified checkpoints without allowing writes',()=>{
 const {p,gate,all}=journalFixture();
 const expired={...gate,now:p.expires,guard:{...gate.guard,expired:true}};
 let j=Journal.intent(p,gate,[],all,hash);
 assert.equal(Journal.recovery(p,expired,j,all,hash).state,'ORIGINAL_HEAD_OBSERVED_NO_REPLAY');
 simulatedStep(p,all,p.steps[0]);
 assert.equal(Journal.recovery(p,expired,j,all,hash).state,'RESTORE_REVIEW_REQUIRED');
 j=Journal.confirm(p,gate,j,all,hash);
 assert.deepEqual(Journal.recovery(p,expired,j,all,hash),{state:'RESTORE_REVIEW_REQUIRED',role:'central',executable:false,requiresSeparateAuthorization:true,replayAllowed:false});
 assert.throws(()=>Journal.intent(p,expired,j,all,hash),/STAGE_NOT_QUIESCENT/);
 j=Journal.intent(p,gate,j,all,hash);simulatedStep(p,all,p.steps[1]);
 assert.equal(Journal.recovery(p,expired,j,all,hash).state,'RESTORE_REVIEW_REQUIRED');
 j=Journal.confirm(p,gate,j,all,hash);
 assert.equal(Journal.recovery(p,expired,j,all,hash).state,'RESTORE_REVIEW_REQUIRED');
 j=Journal.intent(p,gate,j,all,hash);simulatedStep(p,all,p.steps[2]);
 assert.equal(Journal.recovery(p,expired,j,all,hash).state,'ORIGINAL_HEAD_OBSERVED_NO_REPLAY');
 assert.throws(()=>Journal.confirm(p,expired,j,all,hash),/STAGE_NOT_QUIESCENT/);
});
test('staging recovery rejects unrelated role drift, unverified inventory and mismatched evidence after expiration',()=>{
 const {p,gate,all}=journalFixture();let j=Journal.intent(p,gate,[],all,hash);
 simulatedStep(p,all,p.steps[0]);j=Journal.confirm(p,gate,j,all,hash);
 const expired={...gate,now:p.expires,guard:{...gate.guard,expired:true}};
 for(const field of ['web','head','headBackupDigest','latest','inventoryComplete']){
  const old=all.staff[field];all.staff[field]=field==='latest'?old+1:field==='inventoryComplete'?false:hash('unexpected');
  assert.equal(Journal.recovery(p,expired,j,all,hash).state,'STOP_UNKNOWN');all.staff[field]=old;
 }
 assert.equal(Journal.recovery(p,{...expired,request:'b'.repeat(32)},j,all,hash).state,'STOP_UNKNOWN');
 j=Journal.intent(p,gate,j,all,hash);simulatedStep(p,all,p.steps[1]);
 all.central.matches[0].independentReadback=false;
 assert.equal(Journal.recovery(p,expired,j,all,hash).state,'STOP_UNKNOWN');
 all.central.matches[0].independentReadback=true;
 all.central.matches.push({...all.central.matches[0]});
 assert.equal(Journal.recovery(p,expired,j,all,hash).state,'STOP_UNKNOWN');
});
test('staging recovery review recognizes complete or untouched snapshots without granting execution',()=>{
 const {p,gate,all}=journalFixture();let j=[];
 const expired={...gate,now:p.expires};
 assert.equal(Journal.recovery(p,expired,j,all,hash).state,'ORIGINAL_HEAD_OBSERVED_NO_REPLAY');
 for(const step of p.steps){j=Journal.intent(p,gate,j,all,hash);simulatedStep(p,all,step);j=Journal.confirm(p,gate,j,all,hash);}
 assert.deepEqual(Journal.recovery(p,expired,j,all,hash),{state:'STAGED_VERIFIED',role:null,executable:false,requiresSeparateAuthorization:true,replayAllowed:false});
 assert.throws(()=>Journal.intent(p,expired,j,all,hash),/STAGE_NOT_QUIESCENT/);
});


const Recovery=require('./staging-recovery');
function recoveryFixture(staged=true,options={}){
 const {p,gate,all}=journalFixture(),copy=x=>JSON.parse(JSON.stringify(x));
 let j=[];
 if(staged){j=Journal.intent(p,gate,j,all,hash);simulatedStep(p,all,p.steps[0]);j=Journal.confirm(p,gate,j,all,hash);}
 const g={...gate,now:p.expires,guard:{...gate.guard,expired:true}};
 let status={...g.guard},observations=copy(all),entries=[],calls=[],now=p.expires+1;
 const q=Recovery.prepare(p,g,j,observations,status,hash);
 let approval={environment:'TEST',operation:q.operation,fingerprint:q.fingerprint,request:q.request,recoveryRequest:'c'.repeat(32),issued:now,expires:now+1000};
 const backups=fixture().head;
 const port={
  approval:async()=>copy(approval),forwardJournal:async()=>copy(j),recoveryJournal:async()=>copy(entries),
  observe:async()=>copy(observations),status:async()=>copy(status),
  appendRecovery:async(expected,entry)=>{if(JSON.stringify(expected)!==JSON.stringify(entries)||options.rejectAppend===entry.phase)return false;entries.push(copy(entry));return true;},
  readBackup:async(role,version)=>{assert.equal(version,p.snapshots[role].headBackup);return options.badBackup?{}:copy(backups[role]);},
  restore:async(role,files)=>{calls.push('restore:'+role);assert.equal(Stage.sourceDigest(files,hash),p.snapshots[role].head);
   if(!options.restoreNotApplied)observations[role].head=p.snapshots[role].head;
   if(options.restoreLost||options.restoreNotApplied)throw Error('uncertain');},
  resume:async(request)=>{calls.push('resume');assert.equal(request,p.request);
   if(!options.resumeNotApplied)status={state:'RUNNING_IDLE',request:null,expires:null,expired:false,active:null,quiescent:false};
   if(options.resumeLost||options.resumeNotApplied)throw Error('uncertain');}
 };
 return {p,g,q,port,calls,entries:()=>copy(entries),observations:()=>copy(observations),
  changeApproval:v=>{approval={...approval,...v};},changeStatus:v=>{status={...status,...v};},
  changeHead:()=>{observations.staff.head=hash('drift');},expire:()=>{now=approval.expires;},
  run:()=>Recovery.execute(p,g,q,port,hash,()=>now)};
}
test('staging recovery coordinator restores exact HEAD and resumes a matching expired pause after lost responses',async()=>{
 const x=recoveryFixture(true,{restoreLost:true,resumeLost:true});
 assert.deepEqual(await x.run(),{state:'RECOVERED',releaseAllowed:false,writerAllowed:false,executable:false});
 assert.deepEqual(x.calls,['restore:central','resume']);
 assert.deepEqual(x.entries().map(e=>e.phase),['restore_intent','restore_verified','resume_intent','resume_verified','recovery_complete']);
 assert.deepEqual(x.observations(),x.q.after);
 await assert.rejects(x.run,/RECOVERY_JOURNAL_OR_CLEARANCE_CHANGED/);assert.equal(x.calls.length,2);
});
test('staging recovery coordinator resumes baseline without touching editor',async()=>{
 const x=recoveryFixture(false);assert.equal((await x.run()).state,'RECOVERED');
 assert.deepEqual(x.calls,['resume']);assert.deepEqual(x.entries().map(e=>e.phase),['baseline_verified','resume_intent','resume_verified','recovery_complete']);
});
test('staging recovery coordinator stops before any mutation on expired distinct clearance, drift, wrong pause, missing backup or rejected intent',async()=>{
 for(const scenario of ['expired','drift','pause','backup','intent','scope']){
  const x=recoveryFixture(true,{badBackup:scenario==='backup',rejectAppend:scenario==='intent'?'restore_intent':null});
  if(scenario==='expired')x.expire();if(scenario==='drift')x.changeHead();
  if(scenario==='pause')x.changeStatus({request:'d'.repeat(32)});
  if(scenario==='scope')x.changeApproval({environment:'PROD'});
  await assert.rejects(x.run,/RECOVERY_|STAGE_/);assert.deepEqual(x.calls,[],scenario);
 }
});
test('staging recovery coordinator never replays an unconfirmed restore or resume, and never resumes with unresolved HEAD',async()=>{
 for(const options of [{restoreNotApplied:true},{resumeNotApplied:true}]){
  const x=recoveryFixture(true,options);
  await assert.rejects(x.run,/RECOVERY_SNAPSHOT_DRIFT|RECOVERY_MAINTENANCE_MISMATCH/);
  const expected=options.restoreNotApplied?['restore:central']:['restore:central','resume'];
  assert.deepEqual(x.calls,expected);
  await assert.rejects(x.run,/RECOVERY_JOURNAL_OR_CLEARANCE_CHANGED/);assert.deepEqual(x.calls,expected);
 }
});


const RecoveryDoc=require('./staging-recovery-journal');
async function recoveryDocumentFixture(options={}){
 const x=recoveryFixture(true),approval=await x.port.approval(),forward=await x.port.forwardJournal();
 let revision=1,writes=0,mode=options.mode||'',text=[RecoveryDoc.HEADER,'PLAN '+RecoveryDoc.canonical(x.q),'CLEARANCE '+RecoveryDoc.canonical(approval),'FORWARD '+RecoveryDoc.canonical(forward)].join('\n')+'\n';
 const transport={
  get:async url=>{
   assert.equal(url,'/v1/documents/fixture-doc?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS');
   return {documentId:mode==='wrongDoc'?'other-doc':'fixture-doc',title:'Private fixture',revisionId:String(revision),tabs:[{tabProperties:{tabId:'unrelated',title:'Unrelated'},documentTab:{body:{content:[]}}},{tabProperties:{tabId:'t.0',title:'Recovery'},documentTab:{body:{content:[{paragraph:{elements:[{textRun:{content:text}}]}}]}}}]};
  },
  batchUpdate:async(url,body)=>{
   assert.equal(url,'/v1/documents/fixture-doc:batchUpdate');
   assert.equal(body.requests.length,1);
   const request=body.requests[0].insertText;
   assert.deepEqual(request.endOfSegmentLocation,{tabId:'t.0'});
   assert.equal(Object.keys(request).sort().join(','),'endOfSegmentLocation,text');
   writes++;
   if(mode==='conflict')revision++;
   if(body.writeControl.requiredRevisionId!==String(revision))throw Error('fixture revision conflict');
   if(mode==='notApplied')throw Error('fixture timeout');
   text+=request.text;revision++;
   if(mode==='lostResponse')throw Error('fixture timeout after append');
   return {};
  }
 };
 const binding=hash(RecoveryDoc.canonical({documentId:'fixture-doc',tabId:'t.0',plan:x.q.fingerprint,clearance:approval,forwardDigest:x.q.forwardDigest}));
 let anchored={binding,sequence:0,head:x.q.fingerprint},actualForward=JSON.parse(JSON.stringify(forward)),anchorWrites=0;
 const anchor={read:async key=>{assert.equal(key,binding);return JSON.parse(JSON.stringify(anchored));},compareAndSet:async(key,expected,next)=>{assert.equal(key,binding);anchorWrites++;if(mode==='anchorConflict'||RecoveryDoc.canonical(expected)!==RecoveryDoc.canonical(anchored))return false;anchored=JSON.parse(JSON.stringify(next));if(mode==='anchorLost')throw Error('fixture anchor response lost');return true;}};
 const create=()=>RecoveryDoc.create({documentId:'fixture-doc',title:'Private fixture',tabId:'t.0',tabTitle:'Recovery',plan:x.q,approval,forward,digest:hash,transport,anchor,readForward:async()=>JSON.parse(JSON.stringify(actualForward))});
 const journal=create();
 return {x,journal,create,writes:()=>writes,anchorWrites:()=>anchorWrites,setMode:v=>{mode=v;},getText:()=>text,setText:v=>{text=v;revision++;},setForward:v=>{actualForward=v;},setAnchor:v=>{anchored=v;},
  run:(j=journal)=>Recovery.execute(x.p,x.g,x.q,{...x.port,...j},hash,()=>approval.issued)};
}
test('recovery document adapter integrates coordinator, exact tab CAS, checkpoint chain and restart rejection',async()=>{
 const f=await recoveryDocumentFixture();
 assert.equal((await f.run()).state,'RECOVERED');
 assert.deepEqual(f.x.calls,['restore:central','resume']);
 assert.equal(f.writes(),5);
 assert.deepEqual((await f.create().recoveryJournal()).map(e=>e.phase),['restore_intent','restore_verified','resume_intent','resume_verified','recovery_complete']);
 await assert.rejects(()=>f.run(f.create()),/RECOVERY_JOURNAL_OR_CLEARANCE_CHANGED/);
 assert.equal(f.writes(),5);assert.equal(f.x.calls.length,2);
});
test('recovery document adapter blocks effects after CAS conflict or ambiguous journal write',async()=>{
 for(const mode of ['conflict','notApplied','lostResponse']){
  const f=await recoveryDocumentFixture({mode});
  await assert.rejects(()=>f.run(),/fixture/);
  assert.deepEqual(f.x.calls,[]);assert.equal(f.writes(),1);
  f.setMode('');
  if(mode==='lostResponse')assert.equal((await f.journal.recoveryJournal()).length,1);
  else await assert.rejects(()=>f.journal.recoveryJournal(),/RECOVERY_DOC_ANCHOR_MISMATCH/);
  await assert.rejects(()=>f.journal.appendRecovery([],{}),/RECOVERY_DOC_RECONCILE_ONLY/);
  await assert.rejects(()=>f.run(f.create()),/RECOVERY_JOURNAL_OR_CLEARANCE_CHANGED|RECOVERY_DOC_ANCHOR_MISMATCH/);
  assert.equal(f.writes(),1);
 }
});
test('recovery document adapter rejects identity, altered header, corrupt chain and observed truncation',async()=>{
 const f=await recoveryDocumentFixture();
 f.setMode('wrongDoc');await assert.rejects(()=>f.run(),/RECOVERY_DOC_IDENTITY/);
 f.setMode('');const initial=f.getText();
 f.setText(initial.replace('MARIANNA TURNI STAGE RECOVERY V1','OTHER'));
 await assert.rejects(()=>f.run(),/RECOVERY_DOC_HEADER/);
 f.setText(initial);assert.equal((await f.run()).state,'RECOVERED');
 const complete=f.getText();
 f.setText(complete.replace('"phase":"restore_intent"','"phase":"resume_intent"'));
 await assert.rejects(()=>f.create().recoveryJournal(),/RECOVERY_DOC_CHAIN/);
 f.setText(initial);await assert.rejects(()=>f.journal.recoveryJournal(),/RECOVERY_DOC_TRUNCATED/);
 await assert.rejects(()=>f.run(f.create()),/RECOVERY_DOC_ANCHOR_MISMATCH/);
 assert.equal(f.writes(),5);assert.equal(f.anchorWrites(),5);
});

test('recovery journal independent anchor blocks restart after an ambiguous reservation and missing anchor',async()=>{
 const f=await recoveryDocumentFixture({mode:'anchorLost'});
 await assert.rejects(()=>f.run(),/fixture anchor response lost/);
 assert.equal(f.writes(),0);assert.equal(f.anchorWrites(),1);assert.deepEqual(f.x.calls,[]);
 f.setMode('');
 await assert.rejects(()=>f.run(f.create()),/RECOVERY_DOC_ANCHOR_MISMATCH/);
 assert.equal(f.anchorWrites(),1);
 const missing=await recoveryDocumentFixture();missing.setAnchor(null);
 await assert.rejects(()=>missing.run(),/RECOVERY_DOC_ANCHOR_MISMATCH/);
 assert.equal(missing.writes(),0);assert.deepEqual(missing.x.calls,[]);
});
test('recovery journal independently verifies original forward records and stops on anchor CAS conflict',async()=>{
 const f=await recoveryDocumentFixture();
 f.setForward([]);
 await assert.rejects(()=>f.run(),/RECOVERY_DOC_FORWARD_SOURCE/);
 assert.equal(f.anchorWrites(),0);assert.equal(f.writes(),0);
 const conflict=await recoveryDocumentFixture({mode:'anchorConflict'});
 await assert.rejects(()=>conflict.run(),/RECOVERY_DOC_ANCHOR_CAS/);
 assert.equal(conflict.writes(),0);assert.deepEqual(conflict.x.calls,[]);
});

const BoundDocs=require('./staging-recovery-docs');
const RecoveryAnchor=require('./staging-recovery-anchor');
async function boundDocsFixture(){
 const x=recoveryFixture(true),approval=await x.port.approval(),entries=await x.port.forwardJournal();
 const make=(key,title,tabTitle)=>({documentId:key+'-fixture',title,tabId:'t.'+key,tabTitle});
 const recovery=make('recovery','Recovery fixture','Recovery'),anchor=make('anchor','Anchor fixture','Anchor'),forward=make('forward','Forward fixture','Forward');
 const binding=hash(RecoveryDoc.canonical({documentId:recovery.documentId,tabId:recovery.tabId,plan:x.q.fingerprint,clearance:approval,forwardDigest:x.q.forwardDigest}));
 const initialTexts={
  recovery:[RecoveryDoc.HEADER,'PLAN '+RecoveryDoc.canonical(x.q),'CLEARANCE '+RecoveryDoc.canonical(approval),'FORWARD '+RecoveryDoc.canonical(entries)].join('\n')+'\n',
  anchor:RecoveryAnchor.HEADER+'\nANCHOR '+RecoveryDoc.canonical({binding,sequence:0,head:x.q.fingerprint})+'\n',
  forward:[BoundDocs.HEADER,'STAGE '+x.q.stage,'REQUEST '+x.q.request,...entries.map(e=>'CHECKPOINT '+JSON.stringify(e))].join('\n')+'\n'
 };
 const forwardProgress=make('progress','Forward progress fixture','Progress');
 const forwardBinding=hash(RecoveryDoc.canonical({documentId:forward.documentId,tabId:forward.tabId,plan:x.p.fingerprint,request:x.p.request,purpose:'TURNI_STAGE_FORWARD'}));
 initialTexts.progress=RecoveryAnchor.FORWARD_HEADER+'\nANCHOR '+RecoveryDoc.canonical({binding:forwardBinding,sequence:0,head:x.p.fingerprint})+'\n'+entries.map((e,i)=>'ANCHOR '+RecoveryDoc.canonical({binding:forwardBinding,sequence:i+1,head:e.digest})).join('\n')+'\n';
 const states=Object.fromEntries(Object.entries({recovery,anchor,forward,progress:forwardProgress}).map(([key,c])=>[key,{c,text:initialTexts[key],revision:1}]));
 let mode='',requests=[];
 const request=async({method,url,body})=>{
  const parsed=new URL(url);assert.equal(parsed.origin,'https://docs.googleapis.com');
  const match=/^\/v1\/documents\/(recovery|anchor|forward|progress)-fixture(:batchUpdate)?$/.exec(parsed.pathname);
  assert.ok(match);const key=match[1],s=states[key],c=s.c;
  if(method==='GET'){
   assert.equal(parsed.search,'?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS');
   if(mode==='forwardDenied'&&key==='forward')return {status:403,body:{}};
   return {status:200,body:{documentId:c.documentId,title:c.title,revisionId:String(s.revision),tabs:[{tabProperties:{tabId:c.tabId,title:c.tabTitle},documentTab:{body:{content:[{endIndex:1,sectionBreak:{sectionStyle:{sectionType:'CONTINUOUS'}}},{paragraph:{elements:[{textRun:{content:s.text}}]}}]}}}]}};
  }
  assert.equal(method,'POST');assert.equal(match[2],':batchUpdate');if(mode!=='forwardWriter'){assert.notEqual(key,'forward');assert.notEqual(key,'progress');}
  assert.equal(parsed.search,'');assert.equal(body.writeControl.requiredRevisionId,String(s.revision));assert.equal(body.requests.length,1);
  const t=body.requests[0].insertText;assert.deepEqual(t.endOfSegmentLocation,{tabId:c.tabId});
  requests.push(key);
  if(mode==='anchorConflict'&&key==='anchor')return {status:409,body:{}};
  s.text+=t.text;s.revision++;
  if(mode==='anchorLost'&&key==='anchor')throw Error('fixture lost response');
  if(mode==='forwardDriftAfterAnchor'&&key==='anchor')states.forward.text=initialTexts.forward.split('\n').slice(0,3).join('\n')+'\n';
  return {status:200,body:{}};
 };
 const config={recovery,anchor,forward,forwardProgress,stagePlan:x.p,plan:x.q,approval,entries,digest:hash,request};
 const create=()=>BoundDocs.create(config);
 return {x,config,create,states,initialTexts,requests,setMode:v=>{mode=v;},
  run:()=>Recovery.execute(x.p,x.g,x.q,{...x.port,...create()},hash,()=>approval.issued)};
}
test('bound three-document recovery composes actual anchor, forward reader and coordinator end to end',async()=>{
 const f=await boundDocsFixture();
 assert.equal((await f.run()).state,'RECOVERED');
 assert.deepEqual(f.x.calls,['restore:central','resume']);
 assert.deepEqual(f.requests,Array.from({length:5},()=>['anchor','recovery']).flat());
 assert.equal((await f.create().recoveryJournal()).length,5);
 await assert.rejects(f.run,/RECOVERY_JOURNAL_OR_CLEARANCE_CHANGED/);
 assert.equal(f.requests.length,10);
 f.states.recovery.text=f.initialTexts.recovery;
 await assert.rejects(f.run,/RECOVERY_DOC_ANCHOR_MISMATCH/);
 assert.equal(f.requests.length,10);
});
test('bound recovery stops on altered or unavailable original forward source and duplicate destinations',async()=>{
 const f=await boundDocsFixture();
 assert.throws(()=>BoundDocs.create({...f.config,forward:{...f.config.forward,documentId:f.config.recovery.documentId}}),/RECOVERY_DISTINCT_DOCUMENTS/);
 f.setMode('forwardDenied');await assert.rejects(f.run,/RECOVERY_HTTP_STATUS/);
 f.setMode('');f.states.forward.text=f.states.forward.text.replace('CHECKPOINT ','CHANGED ');
 await assert.rejects(f.run,/RECOVERY_FORWARD_TEXT/);
 assert.deepEqual(f.requests,[]);assert.deepEqual(f.x.calls,[]);
});
test('bound recovery reconciles neither failed anchor CAS nor uncertain write or forward drift',async()=>{
 for(const mode of ['anchorConflict','anchorLost','forwardDriftAfterAnchor']){
  const f=await boundDocsFixture();f.setMode(mode);
  await assert.rejects(f.run);
  assert.deepEqual(f.requests,['anchor']);assert.deepEqual(f.x.calls,[]);
  f.setMode('');
  if(mode!=='anchorConflict'){
   await assert.rejects(f.run,/RECOVERY_DOC_ANCHOR_MISMATCH|RECOVERY_FORWARD_HEADER/);
   assert.deepEqual(f.requests,['anchor']);
  }
 }
});

test('native Docs leading section break is accepted but later breaks or mixed elements are not ignored',()=>{
 const {plainParagraphs}=require('./staging-doc-body'),p={paragraph:{elements:[{textRun:{content:'fixture'}}]}},b={endIndex:1,sectionBreak:{sectionStyle:{sectionType:'CONTINUOUS'}}};
 assert.deepEqual(plainParagraphs([b,p]),[p]);assert.deepEqual(plainParagraphs([p,b]),[p,b]);
 assert.deepEqual(plainParagraphs([{...b,paragraph:p.paragraph},p]),[{...b,paragraph:p.paragraph},p]);
 assert.deepEqual(plainParagraphs([{...b,endIndex:2},p]),[{...b,endIndex:2},p]);
});

const ForwardDocs=require('./staging-forward-docs');
function forwardDocsFixture(){
 const {p,gate,all}=journalFixture(),copy=x=>JSON.parse(JSON.stringify(x));
 const documentId='stage-forward-fixture',title='Forward fixture',tabId='t.0',tabTitle='Forward';
 const binding=hash(RecoveryDoc.canonical({documentId,tabId,plan:p.fingerprint,request:p.request,purpose:'TURNI_STAGE_FORWARD'}));
 const initial=[ForwardDocs.HEADER,'STAGE '+p.fingerprint,'REQUEST '+p.request].join('\n')+'\n';
 let text=initial,revision=1,anchored={binding,sequence:0,head:p.fingerprint},mode='',writes=0,authorizations=0;
 const anchor={read:async key=>{assert.equal(key,binding);return copy(anchored);},compareAndSet:async(key,expected,next)=>{assert.equal(key,binding);if(JSON.stringify(expected)!==JSON.stringify(anchored)||mode==='anchorConflict')return false;anchored=copy(next);return true;}};
 const request=async({method,url,body})=>{
  const u=new URL(url);assert.equal(u.origin,'https://docs.googleapis.com');
  if(method==='GET'){
   assert.equal(u.pathname,'/v1/documents/'+documentId);
   return {status:200,body:{documentId,title,revisionId:String(revision),tabs:[{tabProperties:{tabId,title:tabTitle},documentTab:{body:{content:[{endIndex:1,sectionBreak:{}},{paragraph:{elements:[{textRun:{content:text}}]}}]}}}]}};
  }
  assert.equal(method,'POST');assert.equal(u.pathname,'/v1/documents/'+documentId+':batchUpdate');writes++;
  if(mode==='conflict'||body.writeControl.requiredRevisionId!==String(revision))return {status:400,body:{}};
  const item=body.requests[0].insertText;assert.deepEqual(item.endOfSegmentLocation,{tabId});
  text+=item.text;revision++;
  if(mode==='lost')throw Error('fixture lost response');
  return {status:200,body:{}};
 };
 const authorize=async()=>{authorizations++;return mode!=='denied'&&!(mode==='revoked'&&authorizations===2);};
 const create=()=>ForwardDocs.create({documentId,title,tabId,tabTitle,plan:p,digest:hash,request,anchor,authorize});
 return {p,gate,all,create,initial,setText:v=>{text=v;},setMode:v=>{mode=v;},writes:()=>writes};
}
test('forward document writer persists exact intent and verified chain in original wire format for all roles',async()=>{
 const f=forwardDocsFixture(),writer=f.create();let j=[];
 for(const step of f.p.steps){
  j=await writer.appendIntent(j,f.gate,f.all);
  simulatedStep(f.p,f.all,step);
  j=await writer.appendVerified(j,f.gate,f.all);
 }
 assert.equal(j.length,32);assert.equal(f.writes(),32);
 assert.deepEqual(await f.create().read(),j);
 assert.equal(Journal.review(f.p,f.gate,j,f.all,hash).state,'STAGED_VERIFIED');
 f.setText(f.initial);
 await assert.rejects(()=>f.create().read(),/FORWARD_ANCHOR_MISMATCH/);
});
test('forward writer refuses expired gate, unapproved writes, stale prefix and conflicting anchor',async()=>{
 for(const scenario of ['expired','denied','anchorConflict','revoked']){
  const f=forwardDocsFixture(),writer=f.create();f.setMode(scenario);
  const gate=scenario==='expired'?{...f.gate,now:f.p.expires}:f.gate;
  await assert.rejects(()=>writer.appendIntent([],gate,f.all));assert.equal(f.writes(),0);
  await assert.rejects(()=>writer.appendIntent([],f.gate,f.all),/FORWARD_RECONCILE_ONLY/);
 }
 const f=forwardDocsFixture(),writer=f.create();await writer.appendIntent([],f.gate,f.all);
 await assert.rejects(()=>f.create().appendIntent([],f.gate,f.all),/FORWARD_CAS/);assert.equal(f.writes(),1);
});
test('forward writer never retries ambiguous document append and requires reconciliation of anchor mismatch',async()=>{
 for(const mode of ['conflict','lost']){
  const f=forwardDocsFixture(),writer=f.create();f.setMode(mode);
  await assert.rejects(()=>writer.appendIntent([],f.gate,f.all));assert.equal(f.writes(),1);
  f.setMode('');
  await assert.rejects(()=>writer.appendIntent([],f.gate,f.all),/FORWARD_RECONCILE_ONLY/);
  if(mode==='conflict')await assert.rejects(()=>f.create().read(),/FORWARD_ANCHOR_MISMATCH/);
  else{const entries=await f.create().read();assert.equal(entries.length,1);await assert.rejects(()=>f.create().appendIntent(entries,f.gate,f.all),/STAGE_NO_NEW_INTENT/);}
  assert.equal(f.writes(),1);
 }
});

const Diagnostic=require('./staging-diagnostic-plan');
function diagnosticFixture(role='central'){
 const x=stageInput(),q=probeFixture(role),a=x.initial[role];
 const observed={...a,project:q.binding.project};
 const backup={verified:true,version:a.latestVersion,digest:Stage.sourceDigest(a.head,hash),source:a.head};
 const now=1000,expires=3000;
 return {q,observed,input:{environment:'TEST',commit:x.commit,request:x.request,role,binding:q.binding,observed,backup,now,expires}};
}
test('temporary diagnostic is one private unit only, restores exact HEAD and does not change manifest or web',()=>{
 for(const role of ['central','admin','personal','staff']){
  const {input,observed}=diagnosticFixture(role),old=JSON.stringify(observed),r=Diagnostic.prepare(input,hash),p=r.plan;
  assert.equal(JSON.stringify(observed),old);assert.equal(p.executable,false);assert.equal(p.requiresSeparateAuthorization,true);
  assert.deepEqual(Object.keys(r.temporary).filter(k=>!Object.hasOwn(observed.head,k)),[Diagnostic.unit]);
  for(const k of Object.keys(observed.head))assert.equal(r.temporary[k],observed.head[k]);
  assert.deepEqual(r.restore,observed.head);
  new vm.Script(r.temporary[Diagnostic.unit]);
  assert.doesNotMatch(r.temporary[Diagnostic.unit],/\b(?:doGet|doPost|UrlFetchApp|MailApp|console\.log|Logger\.log)\b/);
  const o={project:p.project,deployment:p.deployment,metadata:p.metadata,version:p.version,web:p.web,head:p.head};
  assert.equal(Diagnostic.inspect(p,o,hash),'DIAG_ORIGINAL_HEAD_OBSERVED');
  assert.equal(Diagnostic.inspect(p,{...o,head:p.temporaryDigest},hash),'DIAG_TEMPORARY_HEAD_OBSERVED');
  assert.equal(Diagnostic.inspect(p,{...o,head:hash('unexpected')},hash),'DIAG_UNKNOWN_HEAD');
  assert.equal(Diagnostic.inspect(p,{...o,version:99},hash),'DIAG_POINTER_DRIFT');
 }
});
test('bound private probe refuses wrong owner, expired challenge, mismatched backup and stale or active evidence',()=>{
 const {q,input}=diagnosticFixture(),r=Diagnostic.prepare(input,hash),p=r.plan;
 q.ctx.Date={now:()=>2000};
 vm.runInContext(r.temporary[Diagnostic.unit],q.ctx);
 const run=()=>JSON.parse(vm.runInContext('JSON.stringify(turniStageOwnerProbeBoundTest_())',q.ctx));
 const result=run();assert.equal(result.request,input.request);assert.equal(result.observedAt,2000);
 assert.deepEqual(Diagnostic.evidence(p,result,2000,hash),{consistent:true,executable:false,requiresIndependentOriginVerification:true});
 assert.throws(()=>Diagnostic.evidence(p,{...result,request:'b'.repeat(32)},2000,hash),/DIAG_STALE_EVIDENCE/);
 assert.throws(()=>Diagnostic.evidence(p,result,3000,hash),/DIAG_STALE_EVIDENCE/);
 assert.throws(()=>Diagnostic.evidence(p,{...result,proof:{...result.proof,off:false}},2000,hash),/DIAG_FLAGS_NOT_OFF/);
 assert.throws(()=>Diagnostic.evidence(p,{...result,proof:{...result.proof,triggerCount:2}},2000,hash),/DIAG_CENTRAL_EVIDENCE/);
 q.ctx.Date={now:()=>3000};assert.throws(run,/DIAG_EXPIRED/);
 q.ctx.Date={now:()=>2000};q.wrongOwner();assert.throws(run,/PROBE_OWNER_OR_PROJECT/);
 assert.throws(()=>Diagnostic.prepare({...input,environment:'PROD'},hash),/DIAG_BINDING/);
 assert.throws(()=>Diagnostic.prepare({...input,backup:{...input.backup,source:{...input.backup.source,'unexpected|SERVER_JS':'x'}}},hash),/DIAG_BACKUP/);
 assert.throws(()=>Diagnostic.prepare({...input,expires:input.now+1800001},hash),/DIAG_BINDING/);
 assert.throws(()=>Diagnostic.inspect({...p,head:hash('tamper')},{},hash),/DIAG_PLAN_DIGEST/);
});

const ManualDiagnostic=require('./staging-manual-diagnostic');
test('manual owner diagnostic logs only a sanitized bound proof after identity verification, never from a published route',()=>{
 const {q,input,observed}=diagnosticFixture(),r=ManualDiagnostic.prepare(input,hash),p=r.plan;
 assert.equal(p.executionMode,'OWNER_EDITOR_ONLY');assert.equal(p.executable,false);
 assert.equal(p.temporaryDigest,Stage.sourceDigest(r.temporary,hash));
 for(const k of Object.keys(observed.head))assert.equal(r.temporary[k],observed.head[k]);
 assert.deepEqual(r.restore,observed.head);
 const logs=[];q.ctx.console={log:x=>logs.push(x)};q.ctx.Date={now:()=>2000};
 vm.runInContext(r.temporary[ManualDiagnostic.unit],q.ctx);
 const run=()=>JSON.parse(vm.runInContext('JSON.stringify(turniStageOwnerProbeRunTest())',q.ctx));
 const result=run();assert.equal(logs.length,1);assert.equal(logs[0],'MARIANNA_DIAG_RESULT '+JSON.stringify(result));
 assert.doesNotMatch(logs[0],/fixture-only|owner@example.invalid|test-project|test-archive/);
 assert.equal(Diagnostic.evidence(p,result,2000,hash).consistent,true);
 q.wrongOwner();assert.throws(run,/PROBE_OWNER_OR_PROJECT/);assert.equal(logs.length,1);
});

const RemoteDiagnostic=require('./staging-remote-diagnostic');
function remoteDiagnosticFixture(){
 const q=probeFixture(),crypto=require('node:crypto'),k=RemoteDiagnostic.key,old={[k]:backend('ControlloManutenzioneTest'),'appsscript|JSON':'{}'},head={...old,'appsscript|JSON':'{"executionApi":{"access":"MYSELF"}}','PrivateFixture|SERVER_JS':'// retained'};
 const patch=RemoteDiagnostic.prepare(old,head,q.binding,hash),now=100000,key='a'.repeat(64),protocol='MARIANNA_NOTIF_MAINT_V1';
 let writes=0,opens=0;const actual=q.ctx.archivioPonte_;
 q.props.NOTIF_MAINTENANCE_KEY_TEST=key;
 q.ctx.archivioPonte_=()=>{opens++;return actual();};
 q.ctx.PropertiesService={getScriptProperties:()=>({getProperty:k=>q.props[k]??null,setProperty:(k,v)=>{writes++;q.props[k]=v;}})};
 q.ctx.Utilities.computeHmacSha256Signature=(s,k)=>Array.from(crypto.createHmac('sha256',k).update(s).digest());
 q.ctx.Date={now:()=>now};
 // The real maintenance source provides strict field/ID/time checks,
 // the same lock, state parser and legacy status transitions.
 vm.runInContext(backend('ManutenzioneNotificheTest'),q.ctx);
 vm.runInContext(patch.web[k]+'\n'+patch.web[RemoteDiagnostic.unit],q.ctx);
 const mac=(parts,secret=key)=>crypto.createHmac('sha256',secret).update(parts.join('\n')).digest('hex');
 const request=(command={action:'diagnostic'},timestamp=now,secret=key)=>{
  const nonce='b'.repeat(32);
  return {action:'maintenanceNotificationsV1',protocol,environment:'TEST',timestamp,nonce,command,signature:mac([protocol,'TEST',timestamp,nonce,command.action,command.id||'',command.expires||''],secret)};
 };
 const run=(r=request())=>{q.ctx.req=r;return JSON.parse(vm.runInContext('JSON.stringify(notifRemoteCommandTest_(req))',q.ctx));};
 return {q,old,head,patch,request,run,mac,now,writes:()=>writes,opens:()=>opens};
}
test('signed TEST central diagnostic returns only classified proof, preserves both manifests and leaves legacy status intact',()=>{
 const f=remoteDiagnosticFixture(),{q,patch,old,head}=f;
 assert.equal(patch.executable,false);assert.equal(patch.releaseAllowed,false);
 assert.equal(patch.web['appsscript|JSON'],old['appsscript|JSON']);
 assert.equal(patch.head['appsscript|JSON'],head['appsscript|JSON']);
 assert.equal(patch.head['PrivateFixture|SERVER_JS'],head['PrivateFixture|SERVER_JS']);
 assert.deepEqual(patch.scope,[RemoteDiagnostic.key,RemoteDiagnostic.unit]);
 q.ctx.Session.getActiveUser=()=>({getEmail:()=>''});
 const req=f.request(),response=f.run(req),proof=JSON.parse(response.payload);
 assert.equal(response.signature,f.mac([req.protocol,req.environment,req.nonce,req.timestamp,response.payload]));
 assert.equal(proof.off,true);assert.equal(proof.archive.width,22);assert.equal(proof.triggerCount,1);
 assert.equal(q.gridReads(),2);assert.equal(f.writes(),0);assert.equal(q.held(),false);
 assert.doesNotMatch(response.payload,/fixture-only|owner@example.invalid|test-project|test-archive/);
 q.props.TURNI_ENABLED_TEST='private-value';const notOff=JSON.parse(f.run().payload);
 assert.equal(notOff.flags.TURNI_ENABLED_TEST,'NOT_OFF');assert.doesNotMatch(JSON.stringify(notOff),/private-value/);
 const status=JSON.parse(f.run(f.request({action:'status'})).payload);
 assert.equal(status.state,'RUNNING_IDLE');assert.equal(f.writes(),0);
 const id='c'.repeat(32),pause=JSON.parse(f.run(f.request({action:'pause',id,expires:f.now+1000})).payload);
 assert.equal(pause.state,'PAUSED');assert.equal(f.writes(),1);
});
test('remote diagnostic fails closed before reading the archive for invalid HMAC, stale timestamp, wrong environment or extra command fields',()=>{
 const f=remoteDiagnosticFixture();
 for(const req of [f.request({action:'diagnostic'},f.now,'d'.repeat(64)),f.request({action:'diagnostic'},1),{...f.request(),environment:'PROD'},f.request({action:'diagnostic',extra:true})]){
  assert.throws(()=>f.run(req),/Controllo manutenzione non autorizzato/);
 }
 assert.equal(f.opens(),0);assert.equal(f.q.gridReads(),0);assert.equal(f.writes(),0);
 f.q.ctx.Session.getEffectiveUser=()=>({getEmail:()=>'other@example.invalid'});
 const rejected=f.run();assert.deepEqual(JSON.parse(rejected.payload),{diagnosticError:'PROBE_OWNER_OR_PROJECT'});assert.equal(f.opens(),0);assert.equal(f.writes(),0);
 assert.throws(()=>RemoteDiagnostic.prepare(f.old,f.head,{...f.q.binding,environment:'PROD'},hash),/REMOTE_DIAG_BINDING/);
 assert.throws(()=>RemoteDiagnostic.prepare(f.old,{...f.head,[RemoteDiagnostic.key]:'drift'},f.q.binding,hash),/REMOTE_DIAG_BASELINE/);
});

test('role inventory for the candidate shows centralized flags and the one staff client flag, without inferring actual property values',()=>{
 const {web,head}=fixture(),r=C.prepare(web,head,sources);
 const names=units=>[...new Set(Object.values(units).flatMap(s=>s.match(/\bTURNI_[A-Z_]+_TEST\b/g)||[]))].sort();
 assert.deepEqual(names(r.web.admin),[]);
 assert.deepEqual(names(r.web.personal),[]);
 assert.deepEqual(names(r.web.staff),['TURNI_BELL_CLIENT_TEST']);
 assert.ok(Stage.flags.filter(k=>k!=='TURNI_BELL_CLIENT_TEST').every(k=>names(r.web.central).includes(k)));
});

test('authenticated diagnostic failure returns a signed allowlisted code without leaking internal details or writing state',()=>{
 const f=remoteDiagnosticFixture(),req=f.request();
 f.q.ctx.Sheets=undefined;
 const response=f.run(req);
 assert.deepEqual(JSON.parse(response.payload),{diagnosticError:'PROBE_SHEETS_SERVICE'});
 assert.equal(response.signature,f.mac([req.protocol,req.environment,req.nonce,req.timestamp,response.payload]));
 assert.equal(f.writes(),0);
 assert.equal(f.q.held(),false);
 assert.doesNotMatch(response.payload,/TypeError|undefined|fixture-only/);
});

test('real bridge router preserves authenticated diagnostic classifications and rejects invalid authentication',()=>{
 const f=remoteDiagnosticFixture(),{q}=f;
 q.ctx.ContentService={MimeType:{JSON:'json'},createTextOutput:s=>({setMimeType(){return this;},getContent:()=>s})};
 q.ctx.console={error:()=>{}};
 // Load the actual router, retaining the synthetic archive boundary.
 const archive=q.ctx.archivioPonte_;
 vm.runInContext(backend('PonteArchivioPrivatoTest'),q.ctx);
 q.ctx.archivioPonte_=archive;
 const run=req=>{q.ctx.req=req;return JSON.parse(vm.runInContext('doPost({postData:{contents:JSON.stringify(req)}}).getContent()',q.ctx));};
 const req=f.request();
 const result=run(req);
 assert.equal(JSON.parse(result.payload).archive.width,22);
 assert.equal(result.signature,f.mac([req.protocol,req.environment,req.nonce,req.timestamp,result.payload]));
 q.ctx.Sheets=undefined;
 const failed=run(req);
 assert.deepEqual(JSON.parse(failed.payload),{diagnosticError:'PROBE_SHEETS_SERVICE'});
 assert.equal(failed.signature,f.mac([req.protocol,req.environment,req.nonce,req.timestamp,failed.payload]));
 const bad=run({...req,signature:'0'.repeat(64)});
 assert.equal(bad.ok,false);assert.equal(bad.payload,undefined);
 assert.equal(f.writes(),0);assert.equal(q.held(),false);
});
test('remote probe separates identity, metadata, grid and trigger access failures without leaking messages',()=>{
 for(const [code,modify] of [
  ['PROBE_IDENTITY_ACCESS',q=>{q.ctx.ScriptApp.getScriptId=()=>{throw Error('private-detail');};}],
  ['PROBE_METADATA_ACCESS',q=>{q.ctx.Sheets.Spreadsheets.get=()=>{throw Error('private-detail');};}],
  ['PROBE_GRID_ACCESS',q=>{const get=q.ctx.Sheets.Spreadsheets.get;let n=0;q.ctx.Sheets.Spreadsheets.get=(...a)=>{if(++n===2)throw Error('private-detail');return get(...a);};}],
  ['PROBE_TRIGGER_ACCESS',q=>{q.ctx.ScriptApp.getProjectTriggers=()=>{throw Error('private-detail');};}]
 ]){
  const f=remoteDiagnosticFixture(),req=f.request();modify(f.q);
  const out=f.run(req);
  assert.deepEqual(JSON.parse(out.payload),{diagnosticError:code});
  assert.equal(out.signature,f.mac([req.protocol,req.environment,req.nonce,req.timestamp,out.payload]));
  assert.doesNotMatch(out.payload,/private-detail/);assert.equal(f.writes(),0);assert.equal(f.q.held(),false);
 }
});

test('owner probe rejects historical malformed grid field mask and accepts corrected mask',()=>{
 const q=probeFixture();
 const malformed=Probe.source(q.binding).replace('rowData(values(userEnteredValue,note,dataValidation))))','rowData(values(userEnteredValue,note,dataValidation)))');
 assert.notEqual(malformed,Probe.source(q.binding));
 vm.runInContext(malformed,q.ctx);
 assert.throws(q.run,/unbalanced fields/);assert.equal(q.held(),false);
 vm.runInContext(Probe.source(q.binding),q.ctx);
 assert.equal(q.run().archive.headerVerified,true);assert.equal(q.held(),false);
});

test('anchored recovery independently verifies the forward writer progress and never writes forward documents',async()=>{
 const f=await boundDocsFixture(),port=BoundDocs.createAnchored(f.config);
 assert.deepEqual(await port.forwardJournal(),f.config.entries);
 assert.equal((await Recovery.execute(f.x.p,f.x.g,f.x.q,{...f.x.port,...port},hash,()=>f.config.approval.issued)).state,'RECOVERED');
 assert.deepEqual(f.requests,Array.from({length:5},()=>['anchor','recovery']).flat());
 assert.deepEqual(f.x.calls,['restore:central','resume']);
 assert.equal(f.states.progress.text,f.initialTexts.progress);
});
test('anchored recovery blocks stale forward progress, wrong plan and shared destinations before effects',async()=>{
 const f=await boundDocsFixture();
 assert.throws(()=>BoundDocs.createAnchored({...f.config,forwardProgress:f.config.anchor}),/RECOVERY_DISTINCT_DOCUMENTS/);
 assert.throws(()=>BoundDocs.createAnchored({...f.config,stagePlan:{...f.x.p,request:'0'.repeat(32)}}),/RECOVERY_FORWARD_BINDING/);
 f.states.progress.text=f.initialTexts.progress.split('\n').slice(0,2).join('\n')+'\n';
 const port=BoundDocs.createAnchored(f.config);
 await assert.rejects(()=>Recovery.execute(f.x.p,f.x.g,f.x.q,{...f.x.port,...port},hash,()=>f.config.approval.issued),/FORWARD_ANCHOR_MISMATCH/);
 assert.deepEqual(f.requests,[]);assert.deepEqual(f.x.calls,[]);
});

test('bound forward writer and native-style progress adapter persist all 32 checkpoints in two distinct documents',async()=>{
 const f=await boundDocsFixture(),{p,gate,all}=journalFixture();
 assert.equal(p.fingerprint,f.x.p.fingerprint);
 f.states.forward.text=f.initialTexts.forward.split('\n').slice(0,3).join('\n')+'\n';
 f.states.progress.text=f.initialTexts.progress.split('\n').slice(0,2).join('\n')+'\n';
 f.setMode('forwardWriter');
 const create=()=>ForwardDocs.createBound({forward:f.config.forward,progress:f.config.forwardProgress,recoveryDocumentId:f.config.recovery.documentId,plan:p,digest:hash,request:f.config.request,authorize:async()=>true});
 let entries=[];const writer=create();
 for(const step of p.steps){
  entries=await writer.appendIntent(entries,gate,all);
  simulatedStep(p,all,step);
  entries=await writer.appendVerified(entries,gate,all);
 }
 assert.equal(entries.length,32);
 assert.deepEqual(await create().read(),entries);
 assert.deepEqual(f.requests,Array.from({length:32},()=>['progress','forward']).flat());
 assert.equal(Journal.review(p,gate,entries,all,hash).state,'STAGED_VERIFIED');
 assert.equal(f.states.recovery.text,f.initialTexts.recovery);
});

test('pre-pause review binds the same exact plan without asserting a pause',()=>{
 const x=stageInput(),p=Stage.prepare(x,sources,hash);
 const running={state:'RUNNING_IDLE',active:null,request:null,expires:null,expired:false,quiescent:false};
 assert.deepEqual(Stage.prepareReview({...x,expires:p.expires,guard:running},sources,hash),p);
 assert.throws(()=>Stage.prepare({...x,guard:running},sources,hash),/STAGE_NOT_QUIESCENT/);
 assert.throws(()=>Stage.prepareReview({...x,expires:p.expires},sources,hash),/STAGE_NOT_RUNNING/);
 assert.throws(()=>Stage.prepareReview({...x,expires:x.now+1800001,guard:running},sources,hash),/STAGE_PLANNED_EXPIRY/);
});


test('single-role staging keeps all four baselines guarded and only permits its own three mutations',()=>{
 for(const role of ['central','admin','personal','staff']){
  const {p,gate,all}=journalFixture(role);let j=[];
  assert.equal(p.stageRole,role);assert.equal(p.steps.length,4);
  assert.ok(p.steps.every(s=>s.role===role));
  const other=Object.keys(all).find(r=>r!==role);
  all[other].head=hash('unexpected');
  assert.throws(()=>Journal.intent(p,gate,j,all,hash),/STAGE_EDITOR_DRIFT/);
  all[other].head=p.snapshots[other].head;
  for(const step of p.steps){
   j=Journal.intent(p,gate,j,all,hash);
   simulatedStep(p,all,step);j=Journal.confirm(p,gate,j,all,hash);
  }
  assert.equal(j.length,8);
  assert.equal(Journal.review(p,gate,j,all,hash).state,'STAGED_VERIFIED');
  assert.equal(Journal.recovery(p,gate,j,all,hash).state,'STAGED_VERIFIED');
  assert.throws(()=>Journal.intent(p,gate,j,all,hash),/STAGE_NO_NEW_INTENT/);
  for(const [r,o] of Object.entries(all)){
   assert.equal(o.head,p.snapshots[r].head);
   assert.equal(o.version,p.snapshots[r].version);
   assert.equal(o.matches.length,r===role?1:0);
  }
 }
 assert.throws(()=>journalFixture('PROD'),/STAGE_ROLE_SCOPE/);
});
test('single-role recovery recognizes candidate HEAD only inside the selected role',()=>{
 const {p,gate,all}=journalFixture('admin');
 const j=Journal.intent(p,gate,[],all,hash);simulatedStep(p,all,p.steps[0]);
 assert.equal(Journal.recovery(p,gate,j,all,hash).role,'admin');
 assert.equal(Journal.recovery(p,gate,j,all,hash).state,'RESTORE_REVIEW_REQUIRED');
 all.staff.head=p.targets.staff.web;
 assert.equal(Journal.recovery(p,gate,j,all,hash).state,'STOP_UNKNOWN');
});
