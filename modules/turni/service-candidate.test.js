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
 const initial=Object.fromEntries(roles.map(role=>[role,{version:Stage.versions[role],project:hash(role+'project'),deployment:hash(role+'deployment'),metadata:hash(role+'meta'),web:web[role],head:head[role]}]));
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
 assert.deepEqual(p.steps.filter(s=>s.operation==='RESTORE_CANDIDATE_HEAD_DELTA').map(s=>s.role),['central','staff']);
 assert.equal(p.steps.length,14);
 assert.doesNotMatch(JSON.stringify(p),/POINT_DEPLOYMENT|EXTEND_PRESTAZIONI|ENABLE_FLAG|RESUME_TRIGGER/);
 for(const role of Object.keys(p.targets)){
  const a=p.snapshots[role],b=p.targets[role],stage={version:a.version+10,digest:b.web};
  const state={project:a.project,deployment:a.deployment,metadata:a.metadata,version:a.version,web:a.web,head:a.head};
  assert.equal(Stage.inspectRole(p,role,state,null),'BASELINE_OBSERVED');
  assert.equal(Stage.inspectRole(p,role,{...state,head:b.web},null),'EDITOR_STAGED_VERSION_UNCERTAIN');
  assert.equal(Stage.inspectRole(p,role,{...state,head:b.head},stage),'STAGED_VERIFIED');
  assert.equal(Stage.inspectRole(p,role,{...state,head:b.web},stage),b.restoreHead?'HEAD_DELTA_RESTORE_REQUIRED':'STAGED_VERIFIED');
  assert.equal(Stage.inspectRole(p,role,state,stage),'BASELINE_HEAD_WITH_STAGED_VERSION');
  assert.equal(Stage.inspectRole(p,role,{...state,version:stage.version},stage),'UNEXPECTED_TARGET_OR_POINTER');
  assert.equal(Stage.inspectRole(p,role,state,{...stage,digest:hash('unknown')}),'VERSION_RECONCILIATION_REQUIRED');
  assert.equal(Stage.inspectRole(p,role,{...state,head:hash('unknown')},stage),'UNKNOWN_EDITOR_STATE');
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
 assert.deepEqual(Stage.checkGate(p,gate),{verified:true,executable:false});
 assert.throws(()=>Stage.checkGate(p,{...gate,now:x.guard.expires}),/STAGE_NOT_QUIESCENT/);
 assert.throws(()=>Stage.checkGate(p,{...gate,legacyDigest:hash('changed')}),/STAGE_GATE_BINDING/);
 assert.throws(()=>Stage.checkGate(p,{...gate,guard:{...x.guard,quiescent:false}}),/STAGE_NOT_QUIESCENT/);
});
