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
