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
  central:{'RegistrazionePrestazioniPonteTest|SERVER_JS':read('backend/RegistrazionePrestazioniPonteTest.gs'),'Codice|SERVER_JS':read('backend/PonteArchivioPrivatoTest.gs'),[m]:'{"runtimeVersion":"V8"}','NotifichePonteTest|SERVER_JS':read('backend/NotifichePonteTest.gs'),'NotificheComuniTest|SERVER_JS':read('backend/NotificheComuniTest.gs')},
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
 assert.deepEqual(r.changes,{central:['Codice|SERVER_JS','NotificheComuniTest|SERVER_JS','NotifichePonteTest|SERVER_JS','RegistrazionePrestazioniPonteTest|SERVER_JS','TurniBridgeCandidateTest|SERVER_JS'],admin:['Admin|HTML','PonteAdminClientTest|SERVER_JS'],personal:['Codice|SERVER_JS','PonteMarianna|HTML'],staff:['AreaPersonale|HTML','Codice|SERVER_JS']});
 for(const role of Object.keys(web)){assert.equal(r.web[role][m],web[role][m]);assert.equal(r.head[role][m],head[role][m]);}
 assert.ok(r.web.central['NotifichePonteTest|SERVER_JS'].includes('const result=inviaNotificheCorpoTest_();try{turniSyncLinkedTest_();turniNoticeTickTest_();}'));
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
  turniSyncLinkedTest_(){assert.ok(marker);},
  turniStaffJournalTickTest_(){assert.ok(marker);},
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
 assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(turniSyncLinkedTest_())',ctx)),{disabled:true});
});

test('candidate admin email wiring uses the existing marker, fresh preferences and authoritative service rows',()=>{
 const Q=require('./notice-policy'),D=require('./domain'),N=require('./notice-dispatch'),crypto=require('node:crypto');
 const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
 const owner='a@example.invalid',email='b@example.invalid',id='fixture-archive',title='Marianna – archivio test prestazioni (non usare per dati reali)';
 const personId='sara',row={id:'fixture-shift',personId,start:D.instant('2026-12-16T09:00+01:00'),end:D.instant('2026-12-16T10:00+01:00')};
 const review={key:'fixture-notice',shiftId:row.id,personId,recipientId:'mgr-'+digest('turni-manager-v1:'+email),kind:'review',channel:'email'};
 const fixture=({paused=false,mode='immediate',overlap=false,quota=10,enabled=true,reminder=false,anomalies=false,phase=null,staffRecipients={'sara':'staff@example.invalid'}}={})=>{
  const notice=reminder?{...review,kind:'reminder',recipientId:personId}:review;
  const settings={TURNI_NOTICE_ANOMALIES_TEST:anomalies?'true':'false',TURNI_NOTICE_EMAIL_TEST:enabled&&!reminder?'true':'false',TURNI_NOTICE_STAFF_EMAIL_TEST:enabled&&reminder?'true':'false',TURNI_STAFF_REMINDER_RECIPIENTS_TEST:JSON.stringify(staffRecipients),TURNI_ENABLED_TEST:'true',TURNI_PERFORMANCE_ENABLED_TEST:'true',STAFF_CENTRAL_WRITES_TEST:'true',ENVIRONMENT:'DEV',ADMIN_EMAIL:owner,SPREADSHEET_ID:id,TURNI_ARCHIVE_ID_TEST:id,SHIFT_CORRECTIONS_DEV_ARCHIVE_ID:id,TURNI_SHEET_IDS_TEST:'{}',TURNI_NOTICE_CONFIG_TEST:JSON.stringify({activeFrom:1,reminderMinutes:60,graceMinutes:30})};
  const marker={pause:paused?{}:null,active:{id:'a'.repeat(32)}},props={getProperty:k=>settings[k]??null};
  let calls=0,claims=0,sent=[],claimed=false,writer;
  const rows=overlap?[['fixture-performance',null,'2026-12-16',personId,null,'09:15','09:45',null,null,null,null,null,null,null,'Approvato']]:[];
  const sh={getParent:()=>book,getLastRow:()=>1+rows.length,getRange:()=>({getValues:()=>rows,getFormulas:()=>rows.map(()=>Array(15).fill(''))})};
  const book={getId:()=>id,getName:()=>title,getSpreadsheetTimeZone:()=> 'Europe/Rome',getSheetByName:()=>({})};
  const context={row:phase?{...row,performanceIntent:{phase}}:row,linkedIds:[]};
  const repository={
   planNotifications(){assert.equal(writer(),true);return {version:0,candidates:claimed?[]:[notice]};},
   claimNotice(v,k,t,cfg,admins,roster,eligible){assert.equal(writer(),true);if(!eligible(notice,context))return {deliveryAllowed:false};claimed=true;claims++;return {deliveryAllowed:true};},
   deliverClaimedNotice(k,t,cfg,admins,roster,deliver){assert.equal(writer(),true);return {eligible:true,sent:deliver(notice,context)};},
   noticeOutcome(v,k,status){assert.equal(status,'sent');}
  };
  const ctx=vm.createContext({PropertiesService:{getScriptProperties:()=>props},Session:{getEffectiveUser:()=>({getEmail:()=>owner})},
   notifMaintenanceReadTest_:()=>marker,turniBuildModulesTest_:()=>({D,Q,N,V:{digestFromUtilities:()=>digest,check(){}},R:{create:()=>repository},P:{create(r,s,c){writer=c.assertWriter;return {};}}}),
   Utilities:{},SpreadsheetApp:{},Sheets:{},LockService:{},archivioPonte_:()=>book,
   notifAdminRecipientsTest_:()=>[owner,email],leggiPersoneRegistrazioneAdminPonteTest_:()=>[{id:personId}],
   schedeRegistrazioneAdminPonteTest_:()=>({shifts:sh}),notifRegistroPrestazioniTest_:()=>[],
   righeEffettiveRettificheTest_:a=>a,normalizzaRigaCorrezionePrestazioneTest_:r=>r,dataPonte_:v=>v,
   notifPrefsTest_:()=>({mode,actors:[personId],categories:['prestazioni']}),
   MailApp:{getRemainingDailyQuota:()=>quota,sendEmail(p){calls++;sent.push(p);}}
  });
  const src=read('modules/turni/apps-script-bridge.js');vm.runInContext(src,ctx);
  const result=JSON.parse(vm.runInContext('JSON.stringify(turniNoticeTickTest_())',ctx));
  return {result,calls,claims,sent};
 };
 const ok=fixture();assert.equal(ok.calls,1);assert.equal(ok.claims,1);assert.equal(ok.result.sent,1);
 const staff=fixture({reminder:true});assert.equal(staff.calls,1);assert.equal(staff.claims,1);assert.equal(staff.sent[0].to,'staff@example.invalid');assert.match(staff.sent[0].subject,/Promemoria turno/);
 for(const scenario of [{reminder:true,paused:true},{reminder:true,overlap:true},{reminder:true,quota:0},{reminder:true,enabled:false}]){const x=fixture(scenario);assert.equal(x.calls,0);assert.equal(x.claims,0);}
 assert.throws(()=>fixture({reminder:true,staffRecipients:{sara:email}}));
 assert.equal(ok.sent[0].to,email);assert.ok(!ok.sent[0].body.includes(personId));
 for(const [scenario,title] of [[{anomalies:true,overlap:true},'Possibile prestazione già registrata'],[{anomalies:true,phase:'armed'},'Registrazione da verificare'],[{anomalies:true,phase:'notWritten'},'Tentativo non eseguito da verificare']]){const x=fixture(scenario);assert.equal(x.calls,1);assert.equal(x.claims,1);assert.equal(x.sent[0].subject,'[Marianna TEST] '+title);assert.ok(!x.sent[0].body.includes(personId));}
 assert.equal(fixture({phase:'armed'}).calls,0);assert.equal(fixture({phase:'armed',anomalies:true,mode:'off'}).calls,0);
 for(const scenario of [{paused:true},{enabled:false},{mode:'daily'},{mode:'off'},{overlap:true},{quota:0}]){
  const x=fixture(scenario);assert.equal(x.calls,0);assert.equal(x.claims,0);
 }
});

test('native bell candidate merges role-scoped turni events and marks them under the same lock, without adding them to legacy mail',()=>{
 const r=prepared(),src=r.web.central['NotificheComuniTest|SERVER_JS'];
 const begin=src.indexOf('function notifRecipientTest_('),end=src.indexOf('/** Solo editor proprietario ponte TEST.',begin);
 assert.ok(begin>=0&&end>begin);
 const legacy={key:'a'.repeat(64),time:1,title:'Legacy',actorName:'A',description:'D',category:'gestione',section:'audit'};
 const turni={key:'b'.repeat(64),time:2,title:'Turno da verificare',detail:'Dettaglio',turni:true,section:'turniplan'};
 let locked=false,readRows=[],projections=0,appends=0;
 const lock={tryLock(){assert.equal(locked,false);locked=true;return true;},hasLock:()=>locked,releaseLock(){locked=false;}};
 const book={getSheetByName:()=>({appendRow(r){assert.ok(locked);readRows.push(r);appends++;}})};
 const ctx=vm.createContext({book,LockService:{getScriptLock:()=>lock},NOTIF_TEST:{reads:'reads'},PropertiesService:{getScriptProperties:()=>({getProperty:()=> 'false'})},
  notifRowsTest_:()=>readRows,notifEventsTest_:()=>[legacy],notifVisibleTest_:()=>true,
  turniBellEventsTest_(b,role,identity,held){projections++;if(held){assert.equal(held,lock);assert.ok(locked);}return identity==='manager@example.invalid'?[turni]:[];}});
 vm.runInContext(src.slice(begin,end),ctx);
 const run=expr=>JSON.parse(vm.runInContext('JSON.stringify('+expr+')',ctx));
 let list=run("notifListCoreTest_(book,'admin','manager@example.invalid',false)");
 assert.equal(list.total,2);assert.equal(list.entries[0].section,'turniplan');assert.equal(list.entries[0].detail,'Dettaglio');assert.equal(list.entries[0].correction,undefined);
 const other=run("notifListCoreTest_(book,'admin','other@example.invalid',false)");assert.equal(other.total,1);
 assert.throws(()=>run("notifMarkCoreTest_(book,'admin','other@example.invalid','"+turni.key+"',false)"));
 const marked=run("notifMarkCoreTest_(book,'admin','manager@example.invalid','"+turni.key+"',false)");
 assert.equal(marked.entries.find(e=>e.id===turni.key).read,true);assert.equal(appends,1);assert.equal(locked,false);
 run("notifMarkCoreTest_(book,'admin','manager@example.invalid','"+turni.key+"',false)");assert.equal(appends,1);
 assert.equal(run("notifMarkCoreTest_(book,'admin','manager@example.invalid','',true,1)").unread,0);
 assert.equal(projections,6);
 // The scheduler source still consumes only legacy events.
 assert.ok(r.web.central['NotifichePonteTest|SERVER_JS'].includes('events=notifEventsTest_(book).slice().reverse()'));
});
test('staff bell bridge derives identity from signed envelope, bounds mark-all replay and retains disabled legacy path',()=>{
 const r=prepared();let called=[];
 const ctx=vm.createContext({archivioPonte_:()=>({}),verificaFirmaStaffCentraleTest_:req=>({person:req.person,payload:req.data}),
  notifListCoreTest_:(b,role,person)=>{called.push([role,person]);return {test:true,entries:[]};},
  notifMarkCoreTest_:(b,role,person,id,all,at)=>{called.push([role,person,id,all,at]);return {test:true,entries:[]};}});
 vm.runInContext(read('modules/turni/apps-script-bridge.js'),ctx);
 const run=body=>JSON.parse(vm.runInContext('JSON.stringify(turniStaffBellTest_('+JSON.stringify(body)+'))',ctx));
 const base={action:'staffTurniBellTest',person:'sara',timestamp:123};
 assert.equal(run({...base,data:{person:'sara',action:'list'}}).ok,true);
 assert.equal(run({...base,data:{person:'sara',action:'mark',id:'',all:true}}).ok,true);
 assert.equal(run({...base,data:{person:'sara',action:'mark',id:'',all:true,role:'admin'}}).ok,false);
 assert.deepEqual(called,[['staff','sara'],['staff','sara','',true,123]]);
 const staff=r.web.staff['Codice|SERVER_JS'];
 assert.ok(staff.includes("getProperty('TURNI_BELL_CLIENT_TEST')==='true'?chiamaSegnalazioneCentraleTest_"));
 assert.ok(r.web.central['Codice|SERVER_JS'].includes("req.action==='staffTurniBellTest'"));
});

test('journal mail uses the existing daily digest and immediate selection without duplicate or cross-recipient events',()=>{
 const r=prepared(),src=r.web.central['NotifichePonteTest|SERVER_JS'];
 const begin=src.indexOf('function inviaNotificheCorpoTest_(){'),end=src.indexOf('/** Ripristino protetto',begin);
 assert.ok(begin>=0&&end>begin);
 const who='a@example.invalid',other='b@example.invalid';
 const legacy={key:'a'.repeat(64),time:1,actor:'legacy',actorRole:'amministratore',category:'gestione',actorName:'Legacy',title:'Evento legacy',description:'Legacy'};
 const event=(key,title)=>({key:key.repeat(64),time:2,actor:'turni-system',actorRole:'amministratore',category:'gestione',actorName:'Calendario turni',title,description:'Consulta il calendario'});
 let rows=[],sent=[],held=false,mode='daily',hour=18,quota=10;
 let failFlush=false,failSend=false,attempts=0;
 const lock={tryLock(){assert.equal(held,false);held=true;return true;},releaseLock(){held=false;},hasLock:()=>held};
 const log={getLastRow:()=>1+rows.length,getMaxRows:()=>1000,getRange(start,col,n,width){return {setValues(values){assert.equal(values.length,n);for(let i=0;i<n;i++){const pos=start-2+i;if(col===1)rows[pos]=values[i].slice();else{rows[pos][2]=values[i][0];rows[pos][3]=values[i][1];}}}};}};
 const book={getSheetByName:()=>log};
 const ctx=vm.createContext({archivioPonte_:()=>book,notifAdminRecipientsTest_:()=>[who,other],LockService:{getScriptLock:()=>lock},
  NOTIF_TEST:{mail:'mail',prefs:'prefs'},notifRowsTest_:(b,n)=>n==='mail'?rows.map(r=>r.slice()):[],notifEventsTest_:()=>[legacy],
  turniJournalMailEventsTest_(b,recipient,l){assert.ok(held&&l===lock);return recipient===who?[event('b','Turno confermato')]:[event('c','Turno annullato')];},
  notifPrefsTest_:(b,recipient)=>({mode:recipient===who?mode:'off'}),
  notifMailAllowedTest_:(e,p)=>p.mode!=='off',notifTimeTest_:v=>new Date(v).getTime(),
  Utilities:{formatDate(d,z,f){return f==='HH'?String(hour):f==='yyyy-MM-dd'?'2026-12-15':'15/12/2026 19:00';}},
  SpreadsheetApp:{flush(){assert.ok(held);if(failFlush)throw Error('fixture flush failure');}},MailApp:{getRemainingDailyQuota:()=>quota,sendEmail(p){assert.equal(held,false);attempts++;if(failSend)throw Error('fixture ambiguous delivery');sent.push(p);}},console:{error(){}}});
 vm.runInContext(src.slice(begin,end),ctx);
 const run=()=>vm.runInContext('inviaNotificheCorpoTest_()',ctx);
 run();assert.equal(sent.length,0);
 hour=19;run();assert.equal(sent.length,1);assert.equal(sent[0].to,who);assert.match(sent[0].subject,/Riepilogo notifiche \(2\)/);assert.match(sent[0].body,/Turno confermato/);assert.doesNotMatch(sent[0].body,/Turno annullato/);
 run();assert.equal(sent.length,1);
 mode='immediate';run();assert.equal(sent.length,1);
 assert.ok(rows.some(x=>x[0]===other&&x[1]==='c'.repeat(64)&&x[2]==='ESCLUSA'));
 assert.ok(src.includes('turniJournalMailEventsTest_(book,who,lock,true)'));
 // Fresh synthetic registries: quota exhaustion, ambiguous send and
 // failed persistence must never cause unreserved delivery or retry.
 rows=[];sent=[];attempts=0;quota=0;mode='immediate';
 run();assert.equal(attempts,0);assert.ok(!rows.some(x=>x[0]===who));
 quota=10;failSend=true;run();assert.equal(attempts,2);
 assert.equal(rows.filter(x=>x[0]===who&&x[2]==='DA_VERIFICARE').length,2);
 failSend=false;run();assert.equal(attempts,2);assert.equal(sent.length,0);
 rows=[];attempts=0;failFlush=true;
 assert.throws(run,/fixture flush failure/);assert.equal(attempts,0);assert.equal(held,false);

});
test('journal mail projection defaults off before archive access',()=>{
 const ctx=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})}});
 vm.runInContext(read('modules/turni/apps-script-bridge.js'),ctx);
 assert.equal(vm.runInContext("JSON.stringify(turniJournalMailEventsTest_(null,'fixture',null))",ctx),'[]');
});

test('journal email cutover is independent of the bell and excludes past events',()=>{
 const D=require('./domain'),B=require('./bell'),Q=require('./notice-policy'),crypto=require('node:crypto');
 const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
 const who='a@example.invalid',actor={role:'admin',id:'mgr-'+digest('turni-manager-v1:'+who)},other={role:'owner',id:'manager-fixture'};
 const base=Date.parse('2026-12-15T07:00:00Z'),roster=['sara'];
 const config={activeFrom:base,graceMinutes:30,reminderMinutes:60};
 let state=D.empty();
 for(const [i,at] of [base,base+60000].entries())state=D.apply(state,other,{id:'event-'+i,type:'createShift',entityId:'shift-'+i,personId:'sara',start:'2026-12-16T0'+(8+i)+':00+01:00',end:'2026-12-16T'+(9+i<10?'0':'')+(9+i)+':00+01:00',mode:'agreed'},at,roster).state;
 const lock={hasLock:()=>true},archiveId='fixture',title='Marianna – archivio test prestazioni (non usare per dati reali)';
 const settings={TURNI_JOURNAL_EMAIL_TEST:'true',TURNI_JOURNAL_EMAIL_FROM_TEST:String(base+60000),TURNI_ENABLED_TEST:'true',ENVIRONMENT:'DEV',TURNI_ARCHIVE_ID_TEST:archiveId,SPREADSHEET_ID:archiveId,TURNI_SHEET_IDS_TEST:'{}',TURNI_NOTICE_CONFIG_TEST:JSON.stringify(config)};
 const book={getId:()=>archiveId,getName:()=>title,getSpreadsheetTimeZone:()=> 'Europe/Rome',getSheetByName:()=>({})};
 const ctx=vm.createContext({book,lock,PropertiesService:{getScriptProperties:()=>({getProperty:k=>settings[k]??null})},notifAdminRecipientsTest_:()=>[who,'b@example.invalid'],
 NOTIF_TEST:{actors:['marianna','amministratore','sara']},leggiPersoneRegistrazioneAdminPonteTest_:()=>[{id:'sara',name:'Private name'}],Utilities:{},SpreadsheetApp:{},Sheets:{},LockService:{},
 turniBuildModulesTest_:()=>({D,B,Q,R:{},P:{create(r,s,c){assert.equal(c.assertWriter(),true);return {readForBell:l=>{assert.equal(l,lock);return state;}};}},V:{digestFromUtilities:()=>digest,check(){}}}),
 Date:class extends Date{static now(){return base+120000;}},console:{error(){}}});
 vm.runInContext(read('modules/turni/apps-script-bridge.js'),ctx);
 const run=expr=>JSON.parse(vm.runInContext('JSON.stringify('+expr+')',ctx));
 const mail=run("turniJournalMailEventsTest_(book,'"+who+"',lock,true)");
 assert.equal(mail.length,1);assert.equal(mail[0].title,'Turno confermato');assert.equal(mail[0].category,'gestione');assert.equal(mail[0].actorRole,'marianna');
 assert.doesNotMatch(JSON.stringify(mail),/Private name|shift-1|target|personId/);
 settings.TURNI_JOURNAL_EMAIL_FROM_TEST='';
 assert.deepEqual(run("turniJournalMailEventsTest_(book,'"+who+"',lock)"),[]);
 assert.throws(()=>run("turniJournalMailEventsTest_(book,'"+who+"',lock,true)"));
});

test('all three generated portals preserve legacy labels and show exact overnight and autumn intervals',()=>{
 const r=prepared();
 for(const [role,key] of [['admin','Admin|HTML'],['personal','PonteMarianna|HTML'],['staff','AreaPersonale|HTML']]){
  const html=r.web[role][key],start=html.lastIndexOf('function turniHistoryInterval_('),end=html.indexOf('\n',start);
  assert.ok(start>=0&&end>start);
  const ctx=vm.createContext({});
  vm.runInContext(html.slice(start,end),ctx);
  const fmt=(row)=>{ctx.row=row;return vm.runInContext("turniHistoryInterval_(row,'15/12/2026 · 09:00–10:00')",ctx);};
  assert.equal(fmt({}),'15/12/2026 · 09:00–10:00');
  const night={startLocal:'2026-12-15T22:00+01:00',endLocal:'2026-12-16T06:00+01:00'};
  assert.equal(fmt(night),'15/12/2026 22:00 (UTC+01:00) – 16/12/2026 06:00 (UTC+01:00)');
  assert.equal(fmt({compensation:night}),fmt(night));
  assert.equal(fmt({...night,compensation:{}}),fmt(night));
  assert.equal(fmt({startLocal:'',endLocal:''}),'Intervallo da verificare');
  assert.equal(fmt({startLocal:null,endLocal:null}),'Intervallo da verificare');
  assert.equal(fmt({startLocal:'2026-10-25T02:30+02:00',endLocal:'2026-10-25T02:30+01:00'}),'25/10/2026 02:30 (UTC+02:00) – 25/10/2026 02:30 (UTC+01:00)');
  assert.equal(fmt({startLocal:night.startLocal}),'Intervallo da verificare');
  assert.equal(fmt({startLocal:night.endLocal,endLocal:night.startLocal}),'Intervallo da verificare');
  if(role==='staff'){
   const fn=html.match(/const fmt=v=>v\?[^;]+;/)?.[0];
   assert.ok(fn);
   vm.runInContext("const dateIt=x=>x.split('-').reverse().join('/');"+fn,ctx);
   ctx.before={date:'2026-12-15',start:'22:00',end:'06:00',activity:'Pulizie',mezzo:'',status:'Approvato',...night};
   assert.equal(vm.runInContext('fmt(before)',ctx),fmt(night)+' · Pulizie · Approvato');
   ctx.before={date:'2026-12-15',start:'09:00',end:'10:00',activity:'Pulizie',mezzo:'',status:'Approvato'};
   assert.equal(vm.runInContext('fmt(before)',ctx),'15/12/2026 · 09:00–10:00 · Pulizie · Approvato');
   const original=html.match(/'Originale: '\+(turniHistoryInterval_\(\{startLocal:a\.originalStartLocal,endLocal:a\.originalEndLocal\},dateIt\(a\.originalDate\)\+' · '\+a\.originalStart\+'–'\+a\.originalEnd\))/)?.[1];
   assert.ok(original);
   ctx.a={originalDate:'2026-12-15',originalStart:'22:00',originalEnd:'06:00',originalStartLocal:night.startLocal,originalEndLocal:night.endLocal};
   assert.equal(vm.runInContext(original,ctx),fmt(night));
   assert.ok(html.includes("turniHistoryInterval_(a,dateIt(a.date)+' · '+a.start+'–'+a.end)"));
  }
 }
});

test('staff journal delivery reserves under lock, never retries uncertain claims and rechecks recipient',()=>{
 const rows=[],sent=[],first={key:'a'.repeat(64),title:'Turno confermato',description:'Consulta il tuo portale TEST.'};
 let enabled=false,held=false,failSend=false,failFlush=false,reads=0,change=false,attempts=0,quota=10;
 const lock={tryLock(){assert.equal(held,false);held=true;return true;},releaseLock(){held=false;},hasLock:()=>held};
 const log={getLastRow:()=>1+rows.length,getMaxRows:()=>1000,getRange(i,c,n,w){return {setValues(v){assert.ok(held);assert.equal(n,1);if(c===1)rows[i-2]=v[0].slice();else{rows[i-2][2]=v[0][0];rows[i-2][3]=v[0][1];}}};}};
 const book={getSheetByName:()=>log};
 const ctx=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:()=>enabled?'true':null})},LockService:{getScriptLock:()=>lock},archivioPonte_:()=>book,NOTIF_TEST:{mail:'mail'},notifRowsTest_:()=>rows,
 SpreadsheetApp:{flush(){assert.ok(held);if(failFlush)throw Error('fixture flush');}},MailApp:{getRemainingDailyQuota:()=>quota,sendEmail(p){assert.ok(held);attempts++;if(failSend)throw Error('fixture send');sent.push(p);}},console:{error(){}}});
 vm.runInContext(read('modules/turni/apps-script-bridge.js'),ctx);
 ctx.turniStaffJournalMailTest_=(b,l)=>{assert.equal(b,book);assert.equal(l,lock);reads++;return [{person:'sara',who:change&&reads>=3?'changed@example.invalid':'staff@example.invalid',events:[first]}];};
 const run=()=>JSON.parse(vm.runInContext('JSON.stringify(turniStaffJournalTickTest_())',ctx));
 assert.deepEqual(run(),{disabled:true});assert.equal(reads,0);
 enabled=true;quota=0;assert.deepEqual(run(),{attempted:0,sent:0});assert.equal(rows.length,0);
 quota=10;reads=0;assert.deepEqual(run(),{attempted:1,sent:1});assert.equal(sent[0].to,'staff@example.invalid');assert.equal(rows[0][0],'staff-turni:sara');assert.equal(rows[0][2],'INVIATA');
 assert.deepEqual(run(),{attempted:0,sent:0});assert.equal(attempts,1);
 rows.length=0;failSend=true;assert.deepEqual(run(),{attempted:1,sent:0});assert.equal(rows[0][2],'DA_VERIFICARE');
 failSend=false;assert.deepEqual(run(),{attempted:0,sent:0});assert.equal(attempts,2);
 rows.length=0;reads=0;change=true;assert.deepEqual(run(),{attempted:1,sent:0});assert.equal(rows[0][2],'DA_VERIFICARE');assert.equal(attempts,2);
 rows.length=0;change=false;failFlush=true;assert.throws(run,/fixture flush/);assert.equal(attempts,2);assert.equal(held,false);
});

test('staff journal projection uses dedicated TEST config and active owner lease, not existing mail addresses',()=>{
 const D=require('./domain'),B=require('./bell'),Q=require('./notice-policy'),crypto=require('node:crypto');
 const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
 const owner='a@example.invalid',id='fixture-archive',title='Marianna – archivio test prestazioni (non usare per dati reali)',base=Date.parse('2026-12-15T07:00:00Z'),roster=['sara','sonia'];
 const state=D.apply(D.empty(),{role:'admin',id:'manager-fixture'},{id:'fixture-new',type:'createShift',entityId:'fixture-shift',personId:'sara',start:'2026-12-16T09:00+01:00',end:'2026-12-16T10:00+01:00',mode:'agreed'},base,roster).state;
 const settings={TURNI_STAFF_JOURNAL_EMAIL_TEST:'true',TURNI_STAFF_JOURNAL_EMAIL_FROM_TEST:String(base),TURNI_STAFF_JOURNAL_RECIPIENTS_TEST:JSON.stringify({sara:'staff@example.invalid',sonia:'otherstaff@example.invalid'}),TURNI_ENABLED_TEST:'true',STAFF_CENTRAL_WRITES_TEST:'true',ENVIRONMENT:'DEV',ADMIN_EMAIL:owner,SPREADSHEET_ID:id,TURNI_ARCHIVE_ID_TEST:id,TURNI_SHEET_IDS_TEST:'{}',TURNI_NOTICE_CONFIG_TEST:JSON.stringify({activeFrom:base,reminderMinutes:60,graceMinutes:30})};
 const lock={hasLock:()=>true},book={getId:()=>id,getName:()=>title,getSpreadsheetTimeZone:()=> 'Europe/Rome',getSheetByName:()=>({})};
 const marker={pause:null,active:{id:'a'.repeat(32)}};let reads=0,activeOwner=owner;
 const ctx=vm.createContext({book,lock,PropertiesService:{getScriptProperties:()=>({getProperty:k=>settings[k]??null})},Session:{getEffectiveUser:()=>({getEmail:()=>owner}),getActiveUser:()=>({getEmail:()=>activeOwner})},notifMaintenanceReadTest_:()=>marker,notifAdminRecipientsTest_:()=>[owner,'b@example.invalid'],leggiPersoneRegistrazioneAdminPonteTest_:()=>roster.map(id=>({id})),Utilities:{},SpreadsheetApp:{},Sheets:{},LockService:{},
 turniBuildModulesTest_:()=>({D,B,Q,R:{},P:{create(r,s,c){assert.equal(c.assertWriter(),true);return {readForBell:l=>{assert.equal(l,lock);reads++;return state;}};}},V:{digestFromUtilities:()=>digest,check(){}}}),
 Date:class extends Date{static now(){return base+60000;}}});
 vm.runInContext(read('modules/turni/apps-script-bridge.js'),ctx);
 const run=()=>JSON.parse(vm.runInContext('JSON.stringify(turniStaffJournalMailTest_(book,lock))',ctx));
 const groups=run();assert.equal(groups.length,2);assert.equal(groups[0].who,'staff@example.invalid');assert.equal(groups[0].events.length,1);assert.equal(groups[1].events.length,0);
 settings.TURNI_STAFF_JOURNAL_EMAIL_FROM_TEST=String(base+1);assert.equal(run()[0].events.length,0);
 settings.TURNI_STAFF_JOURNAL_RECIPIENTS_TEST=JSON.stringify({sara:owner});assert.throws(run);
 settings.TURNI_STAFF_JOURNAL_RECIPIENTS_TEST=JSON.stringify({sara:'staff@example.invalid'});marker.pause={};assert.throws(run,/TURNI_MAIL_GUARD/);
 marker.pause=null;marker.active=null;
 settings.TURNI_STAFF_JOURNAL_EMAIL_FROM_TEST=String(base);
 assert.throws(run,/TURNI_MAIL_GUARD/);
 const backlog=keys=>vm.runInContext('turniStaffJournalBacklogTest_(book,lock,new Set('+JSON.stringify(keys)+'))',ctx);
 assert.equal(backlog([]),1);assert.equal(backlog(['staff-turni:sara|'+groups[0].events[0].key]),0);
 assert.equal(backlog(['staff-turni:sonia|'+groups[0].events[0].key]),1);
 activeOwner='other@example.invalid';assert.throws(()=>backlog([]),/TURNI_MAIL_GUARD/);activeOwner=owner;
 marker.active={id:'a'.repeat(32)};assert.throws(()=>backlog([]),/TURNI_MAIL_GUARD/);marker.active=null;
 marker.pause={};assert.throws(()=>backlog([]),/TURNI_MAIL_GUARD/);
 settings.TURNI_STAFF_JOURNAL_EMAIL_TEST='false';assert.deepEqual(run(),[]);assert.equal(backlog([]),0);assert.equal(reads,5);
});

test('approval hotfix comparisons and cross-portal notification refresh survive turni composition',()=>{
 const r=prepared(),a=r.web.admin['Admin|HTML'],p=r.web.personal['PonteMarianna|HTML'];
 const slice=(s,x,y)=>{const i=s.indexOf(x),j=s.indexOf(y,i+1);assert.ok(i>=0&&j>i,x);return s.slice(i,j);};
 const ac=vm.createContext({}),pc=vm.createContext({});
 for(const [html,before,after,ctx] of [[a,'function adminEqualPrestazioneData_(','function setBusy(',ac],[p,'function mariannaEqualReviewData_(','function samePaymentItems_(',pc]]){
  vm.runInContext(slice(html,before,after),ctx);
  for(const [,script] of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))new vm.Script(script);
 }
 const row={id:'fixture',date:'2026-12-15',start:'22:00',end:'06:00',status:'In attesa',paid:'Non saldato',startLocal:'2026-12-15T22:00+01:00',endLocal:'2026-12-16T06:00+01:00',compensation:{totalCents:8000,rateCents:1000}};
 const reordered=Object.fromEntries(Object.entries(row).reverse());
 assert.equal(ac.adminSamePrestazione_({test:true,rows:[reordered]},row),true);
 assert.equal(pc.mariannaSamePendingReview_({test:true,pending:[reordered]},row),true);
 for(const changed of [{...row,status:'Approvato'},{...row,endLocal:'2026-12-16T07:00+01:00'}]){
  assert.equal(ac.adminSamePrestazione_({test:true,rows:[changed]},row),false);
  assert.equal(pc.mariannaSamePendingReview_({test:true,pending:[changed]},row),false);
 }
 const doc={hidden:false,querySelector:()=>null};let adminLoads=0,personalLoads=0;
 Object.assign(ac,{document:doc,$:()=>({hidden:false}),busy:false,scrittureVisteEconomicheAdmin_:0,load:()=>{adminLoads++;vm.runInContext('adminApprovalRefreshPending_=false',ac);}});
 Object.assign(pc,{document:doc,tab:'turniplan',simplePayBusy:false,simpleReviewBusy:false,mariannaWrites:0,simpleLoad:()=>{personalLoads++;vm.runInContext('mariannaApprovalRefreshPending_=false',pc);}});
 vm.runInContext("const adminSessionReads_=new Map([['prestazioni',{}],['pressione',{}]]);"+slice(a,'function adminReadForget_(','function adminInvalidateSession_('),ac);
 vm.runInContext(slice(p,'const mariannaReadViews=new Map();','function mariannaInvalidateReads_(')+"mariannaReadViews.set('home',{});mariannaReadViews.set('review',{});mariannaReadViews.set('budget',{});",pc);
 const notice={id:'turni-event',section:'turniplan',title:'Turno confermato',read:false,target:{kind:'shift',id:'fixture'}};
 ac.adminObserveApprovals_([notice]);pc.mariannaObserveApprovals_([notice]);ac.adminApprovalTryRefresh_();pc.mariannaApprovalTryRefresh_();
 assert.equal(adminLoads,0);assert.equal(personalLoads,0);
 ac.adminObserveApprovals_([{...notice,id:'approval',section:'prestazioni',title:'Prestazione approvata'}]);ac.adminApprovalTryRefresh_();
 pc.mariannaObserveApprovals_([{...notice,id:'approval',section:'review',title:'Prestazione approvata'}]);pc.mariannaApprovalTryRefresh_();
 assert.equal(adminLoads,1);assert.equal(personalLoads,0);
 pc.tab='review';pc.mariannaApprovalTryRefresh_();assert.equal(personalLoads,1);
 assert.equal(vm.runInContext("adminSessionReads_.has('pressione')",ac),true);
 assert.equal(vm.runInContext("mariannaReadViews.has('budget')",pc),true);
});

test('native trigger restoration blocks staff backlog and uncertain mail without sending or modifying the ledger',()=>{
 const r=prepared(),src=r.web.central['NotifichePonteTest|SERVER_JS'];
 let rows=[],pending=1,created=0,held=false,projectionFailure=false;
 const lock={tryLock(){assert.equal(held,false);held=true;return true;},releaseLock(){held=false;},hasLock(){return held;}};
 const book={},who='admin@example.invalid';
 const ctx=vm.createContext({notifOwnerEditorTest_:()=>book,notifAdminRecipientsTest_:()=>[who],LockService:{getScriptLock:()=>lock},NOTIF_TEST:{mail:'mail',prefs:'prefs'},
 notifRowsTest_:(b,n)=>n==='mail'?rows:[],notifEventsTest_:()=>[],notifPrefsTest_:()=>({mode:'off'}),turniJournalMailEventsTest_:()=>[],
 turniStaffJournalBacklogTest_:(b,l,handled)=>{assert.equal(b,book);assert.equal(l,lock);assert.ok(held);if(projectionFailure)throw Error('fixture projection');return pending;},
 ScriptApp:{getProjectTriggers:()=>Array.from({length:created},()=>({getHandlerFunction:()=> 'inviaNotificheProgrammateTest'})),newTrigger(){assert.ok(held);return {timeBased(){return this;},everyMinutes(){return this;},create(){created++;}};}},
 MailApp:{getRemainingDailyQuota:()=>10,sendEmail(){throw Error('unexpected send');}},console:{log(){}}});
 vm.runInContext(src,ctx);
 ctx.notifOwnerEditorTest_=()=>book;ctx.notifAdminRecipientsTest_=()=>[who];ctx.notifPrefsTest_=()=>({mode:'off'});
 const run=()=>JSON.parse(vm.runInContext('JSON.stringify(ripristinaNotificheTest())',ctx));
 let result=run();assert.equal(result.arretratiInviabili,1);assert.equal(result.esito,'BLOCCATO_ARRETRATI_O_STATI_INCERTI');assert.equal(created,0);
 pending=0;rows=[['staff-turni:sara','fixture','DA_VERIFICARE',new Date()]];result=run();assert.equal(result.statiIncerti,1);assert.equal(created,0);
 rows=[];projectionFailure=true;assert.throws(run,/fixture projection/);assert.equal(held,false);assert.equal(created,0);
 projectionFailure=false;result=run();assert.equal(result.esito,'RIATTIVATO');assert.equal(created,1);
 assert.equal(run().esito,'TRIGGER_GIA_PRESENTE_VERIFICARE');assert.equal(created,1);assert.equal(held,false);
});
