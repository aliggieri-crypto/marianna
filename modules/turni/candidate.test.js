'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const C=require('./candidate');
const root=path.resolve(__dirname,'../..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const sources=Object.fromEntries(C.files.map(n=>[n,read('modules/turni/'+n)]));
const m='appsscript|JSON';
function fixture(){
 const web={
  central:{'RegistrazionePrestazioniPonteTest|SERVER_JS':read('backend/RegistrazionePrestazioniPonteTest.gs'),'Codice|SERVER_JS':read('backend/PonteArchivioPrivatoTest.gs'),[m]:'{"runtimeVersion":"V8"}','NotifichePonteTest|SERVER_JS':read('backend/NotifichePonteTest.gs')},
  admin:{'Admin|HTML':read('backend/Admin.html'),'PonteAdminClientTest|SERVER_JS':read('backend/PonteAdminClientTest.gs'),[m]:'{}'},
  personal:{'PonteMarianna|HTML':read('backend/PonteMarianna.html'),'Codice|SERVER_JS':read('backend/PonteIdentitaMariannaTest.gs'),[m]:'{}'},
  staff:{'AreaPersonale|HTML':read('backend/AreaPersonale.html'),'Codice|SERVER_JS':read('backend/Prestazioni.gs'),[m]:'{}'}
 };
 const head=JSON.parse(JSON.stringify(web));
 Object.assign(head.central,{'AttivaCorrezioniTest|SERVER_JS':'// private owner helper','VerificaCanaleCorrezioniTest|SERVER_JS':'// private review helper',[m]:'{"runtimeVersion":"V8","extra":"private delta"}'});
 head.staff['VerificaCanaleCorrezioniTest|SERVER_JS']='// private staff helper';
 return {web,head};
}
const prepared=()=>{const {web,head}=fixture();return C.prepare(web,head,sources);};
test('offline candidate preserves manifests, maintenance route and all editor-only units separately',()=>{
 const {web,head}=fixture(),before=JSON.stringify({web,head}),r=C.prepare(web,head,sources);
 assert.equal(JSON.stringify({web,head}),before);
 assert.equal(r.executable,false);assert.equal(r.releaseAllowed,false);
 assert.ok(r.blockers.includes('PROTECTED_CENTRAL_UNIT'));
 assert.deepEqual(r.changes,{central:['Codice|SERVER_JS','NotifichePonteTest|SERVER_JS','RegistrazionePrestazioniPonteTest|SERVER_JS','TurniBridgeCandidateTest|SERVER_JS'],admin:['Admin|HTML','PonteAdminClientTest|SERVER_JS'],personal:['Codice|SERVER_JS','PonteMarianna|HTML'],staff:['AreaPersonale|HTML','Codice|SERVER_JS']});
 for(const role of Object.keys(web)){assert.equal(r.web[role][m],web[role][m]);assert.equal(r.head[role][m],head[role][m]);}
 assert.ok(r.web.central['NotifichePonteTest|SERVER_JS'].includes('const result=inviaNotificheCorpoTest_();try{turniNoticeTickTest_();}'));
 assert.equal(r.web.staff['VerificaCanaleCorrezioniTest|SERVER_JS'],undefined);
 assert.equal(r.head.staff['VerificaCanaleCorrezioniTest|SERVER_JS'],head.staff['VerificaCanaleCorrezioniTest|SERVER_JS']);
 assert.ok(r.web.central['Codice|SERVER_JS'].includes("if(req&&req.action==='maintenanceNotificationsV1')return rispostaPonte_(notifRemoteCommandTest_(req));"));
 for(const role of Object.keys(r.web))for(const [k,v] of Object.entries(r.web[role]))if(k.endsWith('|SERVER_JS'))new vm.Script(v);
});
test('unknown editor delta and changed anchor fail closed, no baseline replacement',()=>{
 const {web,head}=fixture();head.admin['extra|SERVER_JS']='x';
 assert.throws(()=>C.prepare(web,head,sources),e=>e.code==='CANDIDATE_EDITOR_DELTA_CHANGED');
 delete head.admin['extra|SERVER_JS'];
 for(const a of [web,head])a.central['Codice|SERVER_JS']=a.central['Codice|SERVER_JS'].replace("if(req&&req.action==='maintenanceNotificationsV1')","if(false)");
 assert.throws(()=>C.prepare(web,head,sources),e=>e.code==='CANDIDATE_ANCHOR_MISMATCH');
});
test('central helper is lazy, disabled by default even if Intl or Sheets is absent',()=>{
 const r=prepared(),ctx=vm.createContext({Intl:undefined,PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})}});
 vm.runInContext(r.web.central['TurniBridgeCandidateTest|SERVER_JS'],ctx);
 const result=vm.runInContext("JSON.stringify(turniDispatchCentraleTest_({action:'adminTurniViewTest'}))",ctx);
 assert.deepEqual(JSON.parse(result),{ok:false,test:true,error:'Modulo turni non disponibile.'});
});
test('enabled flag alone does not permit archive access or invoke authentication',()=>{
 const r=prepared(),ctx=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='TURNI_ENABLED_TEST'?'true':null})}});
 vm.runInContext(r.web.central['TurniBridgeCandidateTest|SERVER_JS'],ctx);
 assert.equal(JSON.parse(vm.runInContext("JSON.stringify(turniDispatchCentraleTest_({action:'staffTurniViewTest'}))",ctx)).ok,false);
});
test('new portal wrappers expose only role-specific actions and delegate auth to existing transport',()=>{
 const r=prepared();
 for(const [role,k,name,call,args] of [
  ['admin','PonteAdminClientTest|SERVER_JS','turniAdminCandidateTest','chiamaPonteAdminTest_'," 'view',{}"],
  ['personal','Codice|SERVER_JS','turniMariannaCandidateTest','chiamaPressioneMariannaPonteTest_'," 'view',{}"],
  ['staff','Codice|SERVER_JS','turniStaffCandidateTest','chiamaSegnalazioneCentraleTest_',"'fixture-token','view',{}"]
 ]){
  const src=r.web[role][k],start=src.lastIndexOf('function '+name+'(');
  const calls=[],ctx=vm.createContext({[call]:(...a)=>{calls.push(a);return {ok:true};}});
  vm.runInContext(src.slice(start),ctx);
  vm.runInContext(name+'('+args+')',ctx);
  assert.equal(calls.length,1);
  assert.equal(calls[0][role==='staff'?1:0],role==='admin'?'adminTurniViewTest':role==='staff'?'staffTurniViewTest':'turniViewTest');
  assert.throws(()=>vm.runInContext(name+'('+(role==='staff'?"'fixture-token',":"")+"'maintenanceNotificationsV1',{})",ctx));
  assert.equal(calls.length,1);
 }
});

test('portal UI patches preserve original navigation and add one section with fixed authenticated transport',()=>{
 const r=prepared();
 for(const [role,key,fn] of [['admin','Admin|HTML','turniAdminCandidateTest'],['personal','PonteMarianna|HTML','turniMariannaCandidateTest'],['staff','AreaPersonale|HTML','turniStaffCandidateTest']]){
  const html=r.web[role][key];assert.equal(html.split('id="turniPortalRoot"').length,2);assert.ok(html.includes(fn));assert.ok(!html.includes('Anteprima ruolo'));
  const src=html.slice(html.lastIndexOf('<script>')+8,html.lastIndexOf('</script>'));new vm.Script(src);
 }
 const {web,head}=fixture();for(const a of [web,head])a.staff['AreaPersonale|HTML']=a.staff['AreaPersonale|HTML'].replace('const sectionNames={','const missingNames={');
 assert.throws(()=>C.prepare(web,head,sources),e=>e.code==='PORTAL_ANCHOR_MISMATCH');
});

test('legacy registration guard only applies to the private optional callback, under the existing lock',()=>{
 const r=prepared(),src=r.web.central['RegistrazionePrestazioniPonteTest|SERVER_JS'];
 const begin=src.indexOf('function registraPrestazioneManualePonteTest_('),end=src.indexOf('function diagnosticaRegistrazionePrestazioniAdminTest(',begin);
 assert.ok(begin>=0&&end>begin);
 let locked=false,checked=0,reads=0;
 const props={getProperty:k=>k==='STAFF_CENTRAL_WRITES_TEST'?'true':''};
 const ctx=vm.createContext({PropertiesService:{getScriptProperties:()=>props},validaRegistrazionePrestazioneAdminPonteTest_:p=>p,
   LockService:{getScriptLock:()=>({tryLock(){locked=true;return true;},releaseLock(){locked=false;}})},
   schedeRegistrazioneAdminPonteTest_(){reads++;throw Error('fixture stop');},
   gate(){assert.equal(locked,true);checked++;return false;}});
 vm.runInContext(src.slice(begin,end),ctx);
 assert.throws(()=>vm.runInContext("registraPrestazioneManualePonteTest_({person:'sara'},'sara','assistente',gate)",ctx),/Registrazione turno non disponibile/);
 assert.equal(checked,1);assert.equal(reads,0);assert.equal(locked,false);
 assert.throws(()=>vm.runInContext("registraPrestazioneManualePonteTest_({person:'sara'},'sara','assistente')",ctx),/fixture stop/);
 assert.equal(reads,1);assert.equal(locked,false);
});

test('notification hook remains in existing maintenance execution and preserves legacy return',()=>{
 const r=prepared(),src=r.web.central['NotifichePonteTest|SERVER_JS'];
 const begin=src.indexOf('function inviaNotificheProgrammateTest(){'),end=src.indexOf('function inviaNotificheCorpoTest_(){',begin);
 assert.ok(begin>=0&&end>begin);
 let marker=false,legacy=0,tick=0,logs=0,fail=false;
 const ctx=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='ADMIN_EMAIL'?'a@example.invalid':null})},
  Session:{getEffectiveUser:()=>({getEmail:()=> 'a@example.invalid'})},
  notifMaintenanceRunTest_(props,fn){assert.equal(marker,false);marker=true;try{return fn();}finally{marker=false;}},
  inviaNotificheCorpoTest_(){assert.ok(marker);legacy++;return 'legacy-result';},
  turniNoticeTickTest_(){assert.ok(marker);tick++;if(fail)throw Error('private');},
  console:{error(){logs++;}}});
 vm.runInContext(src.slice(begin,end),ctx);
 assert.equal(vm.runInContext('inviaNotificheProgrammateTest()',ctx),'legacy-result');
 fail=true;assert.equal(vm.runInContext('inviaNotificheProgrammateTest()',ctx),'legacy-result');
 assert.equal(legacy,2);assert.equal(tick,2);assert.equal(logs,1);assert.equal(marker,false);
});
test('new scheduler helper disabled before any identity, archive or MailApp access',()=>{
 const r=prepared(),ctx=vm.createContext({Intl:undefined,PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})}});
 vm.runInContext(r.web.central['TurniBridgeCandidateTest|SERVER_JS'],ctx);
 assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(turniNoticeTickTest_())',ctx)),{disabled:true});
});
