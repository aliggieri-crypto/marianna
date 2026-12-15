'use strict';
// Offline patch builder for review only. Never invoke the release engine here.
// Input native sources must be obtained and verified independently. No I/O.
const TurniCandidate=(()=>{
 const roles=['central','admin','personal','staff'];
 const bridgeFiles=['domain.js','repository.js','sheets-port.js','server.js','export.js','integration.js','runtime-probe.js','performance-handoff.js','legacy-evidence.js','legacy-adapter.js','notice-dispatch.js','notice-policy.js','bell.js','apps-script-bridge.js'];
 const files=[...bridgeFiles,'portal-tools.js','portal-ui.js'];
 const portalPatch=require('./portal-patch');
 const managerAdmin=['adminTurniViewTest','adminTurniCommandTest','adminTurniRecoveryTest','adminTurniReportTest','adminTurniDraftTest','adminTurniReconcileTest','adminTurniAssociationOptionsTest','adminTurniAssociationPreviewTest','adminTurniAssociateTest','adminTurniRetireTest'];
 const managerOwner=['turniViewTest','turniCommandTest','turniReportTest','turniDraftTest','turniReconcileTest','turniAssociationOptionsTest','turniAssociationPreviewTest','turniAssociateTest','turniRetireTest'];
 const staff=['staffTurniViewTest','staffTurniCommandTest','staffTurniReportTest','staffTurniDraftTest','staffTurniSaveTest','staffTurniReconcileTest','staffTurniBellTest'];
 const all=[...managerAdmin,...managerOwner,...staff];
 const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
 const once=(source,anchor,replacement)=>{
  check(typeof source==='string'&&source.includes(anchor)&&source.indexOf(anchor)===source.lastIndexOf(anchor),'CANDIDATE_ANCHOR_MISMATCH');
  return source.replace(anchor,replacement);
 };
 const appendActions=(source,anchor,actions)=>once(source,anchor,anchor+','+actions.map(x=>"'"+x+"'").join(','));
 const key=(name,type='SERVER_JS')=>name+'|'+type;
 const centralKey=key('Codice'),adminKey=key('PonteAdminClientTest'),ownerKey=key('Codice'),staffKey=key('Codice'),helperKey=key('TurniBridgeCandidateTest');
 const manifest=key('appsscript','JSON');
 const deltaExpected={central:[key('AttivaCorrezioniTest'),key('VerificaCanaleCorrezioniTest'),manifest],admin:[],personal:[],staff:[key('VerificaCanaleCorrezioniTest')]};
 function diff(a,b){return [...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>a[k]!==b[k]).sort();}
 function wrapper(name,actions,call,staffMode=false){
  const map=Object.fromEntries(actions.map(a=>[a.match(/(View|Command|Recovery|Report|Draft|Save|Reconcile|AssociationOptions|AssociationPreview|Associate|Bell|Retire)Test$/)[1].toLowerCase(),a]));
  return '\n\n// Turni TEST: explicit route map; existing transport authenticates every call.\nfunction '+name+'('+(staffMode?'token,':'')+'operation,payload){\n'+
   ' const map='+JSON.stringify(map)+';\n'+
   ' if(!Object.prototype.hasOwnProperty.call(map,operation)||!payload||typeof payload!==\'object\'||Array.isArray(payload))throw Error(\'Operazione turni non valida.\');\n'+
   ' if(JSON.stringify(payload).length>2000)throw Error(\'Richiesta troppo grande.\');\n'+
   ' return '+call+'('+(staffMode?'token,':'')+'map[operation],payload);\n}\n';
 }
 function helper(sources){
  for(const n of files)check(typeof sources[n]==='string'&&sources[n].length>0,'CANDIDATE_MODULE_MISSING');
  // Globals are initialized only after the new route and flag have passed.
  return 'function turniBuildModulesTest_(){\n'+bridgeFiles.slice(0,-1).map(n=>sources[n]).join('\n;\n')+
   '\nreturn {D:TurniDomain,R:TurniRepository,P:TurniSheetsPort,S:TurniServer,E:TurniExport,I:TurniIntegration,V:TurniRuntimeProbe,H:TurniPerformanceHandoff,L:TurniLegacyEvidence,A:TurniLegacyAdapter,N:TurniNoticeDispatch,Q:TurniNoticePolicy,B:TurniBell};\n}\n'+sources[bridgeFiles.at(-1)];
 }
 function patch(input,sources){
  const out=Object.fromEntries(roles.map(r=>[r,{...input[r]}]));
  const c=out.central;
  check(!Object.hasOwn(c,helperKey),'CANDIDATE_UNIT_COLLISION');
  let s=c[centralKey];
  const maintenance="if(req&&req.action==='maintenanceNotificationsV1')return rispostaPonte_(notifRemoteCommandTest_(req));";
  s=once(s,maintenance,maintenance+'\n    if(req&&req.action===\'staffTurniBellTest\')return rispostaPonte_(turniStaffBellTest_(req));\n    if(req&&'+JSON.stringify(all)+'.includes(req.action))return rispostaPonte_(turniDispatchCentraleTest_(req));');
  s=appendActions(s,"'auditLeggiTest','homeMariannaTest'",[...managerAdmin,...managerOwner]);
  const staffGuard="!['staffRegistraPrestazioneTest','staffAnteprimaSegnalazioneTest','staffSalvaSegnalazioneTest'].includes(req.action)";
  s=once(s,staffGuard,"!["+["staffRegistraPrestazioneTest","staffAnteprimaSegnalazioneTest","staffSalvaSegnalazioneTest",...staff].map(x=>"'"+x+"'").join(',')+"].includes(req.action)");
  c[centralKey]=s;c[helperKey]=helper(sources);
  // Preserve all legacy callers. Only the private turni coordinator supplies
  // a fourth callback, checked while the existing registrar owns its lock.
  const registrationKey=key('RegistrazionePrestazioniPonteTest');
  let registration=c[registrationKey];
  registration=once(registration,'function registraPrestazioneManualePonteTest_(p,email,role){','function registraPrestazioneManualePonteTest_(p,email,role,turniGuard){');
  registration=once(registration,"    if(staff&&props.getProperty('STAFF_CENTRAL_WRITES_TEST')!=='true')throw Error('Registrazione centrale non disponibile.');","    if(turniGuard!==undefined&&(typeof turniGuard!=='function'||turniGuard(lock)!==true))throw Error('Registrazione turno non disponibile.');\n    if(staff&&props.getProperty('STAFF_CENTRAL_WRITES_TEST')!=='true')throw Error('Registrazione centrale non disponibile.');");
  c[registrationKey]=registration;
  const noticeKey=key('NotifichePonteTest');
  const runAnchor='return notifMaintenanceRunTest_(props,inviaNotificheCorpoTest_);';
  c[noticeKey]=once(c[noticeKey],runAnchor,"return notifMaintenanceRunTest_(props,()=>{const result=inviaNotificheCorpoTest_();try{turniSyncLinkedTest_();turniNoticeTickTest_();}catch(e){console.error('Avvisi turni TEST non confermati.');}try{turniStaffJournalTickTest_();}catch(e){console.error('Variazioni turni TEST non confermate.');}return result;});");
  // Journal notices join the existing recipient-specific mail selection.
  // Never inject them into the shared notification source or due-review path.
  c[noticeKey]=once(c[noticeKey],'unseen=events.filter(e=>e.actor!==who&&!handled.has(who+\'|\'+e.key));','unseen=events.concat(turniJournalMailEventsTest_(book,who,lock)).sort((a,b)=>a.time-b.time).filter(e=>e.actor!==who&&!handled.has(who+\'|\'+e.key));');
  c[noticeKey]=once(c[noticeKey],'events.filter(e=>e.actor!==who&&!handled.has(who+\'|\'+e.key)).forEach(e=>{','events.concat(turniJournalMailEventsTest_(book,who,lock,true)).filter(e=>e.actor!==who&&!handled.has(who+\'|\'+e.key)).forEach(e=>{');
  // Count staff journal backlog using its own stable identity and cutover.
  // Recovery is editor-owner only, under the same lock as the legacy check.
  c[noticeKey]=once(c[noticeKey],"  const triggers=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='inviaNotificheProgrammateTest');","  pending+=turniStaffJournalBacklogTest_(book,lock,handled);\n  const triggers=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='inviaNotificheProgrammateTest');");
  // Bell-only events never enter notifEventsTest_, which feeds legacy mail.
  const commonKey=key('NotificheComuniTest');let common=c[commonKey];
  common=once(common,'function notifViewTest_(e,role,read){','function notifViewTest_(e,role,read){\n if(e.turni===true)return {id:e.key,at:new Date(e.time).toISOString(),title:e.title,detail:e.detail,read,section:\'turniplan\',...(e.target?{target:e.target}:{})};');
  common=once(common,'function notifListCoreTest_(book,role,identity,probe){','function notifListCoreTest_(book,role,identity,probe,turniRows){');
  common=once(common,'const all=notifEventsTest_(book,lookups).filter(e=>notifVisibleTest_(e,role,identity));','const all=notifEventsTest_(book,lookups).filter(e=>notifVisibleTest_(e,role,identity)).concat(turniRows===undefined?turniBellEventsTest_(book,role,identity):turniRows);');
  common=once(common,'function notifMarkCoreTest_(book,role,identity,id,all){','function notifMarkCoreTest_(book,role,identity,id,all,maxAt){');
  common=once(common,'const events=notifEventsTest_(book).filter(e=>notifVisibleTest_(e,role,identity));','const turniRows=turniBellEventsTest_(book,role,identity,lock);\n  const events=notifEventsTest_(book).filter(e=>notifVisibleTest_(e,role,identity)).concat(turniRows);');
  common=once(common,'(all||e.key===id)&&!read.has(e.key)','(all||e.key===id)&&!read.has(e.key)&&(!all||maxAt===undefined||e.time<=maxAt)');
  common=once(common,'return notifListCoreTest_(book,role,identity,false);','return notifListCoreTest_(book,role,identity,false,turniRows);');
  c[commonKey]=common;
  out.admin[adminKey]=appendActions(out.admin[adminKey],"'adminAuditLeggiTest','adminNotificheTest'",managerAdmin)+wrapper('turniAdminCandidateTest',managerAdmin,'chiamaPonteAdminTest_');
  out.personal[ownerKey]=appendActions(out.personal[ownerKey],"'auditLeggiTest','homeMariannaTest'",managerOwner)+wrapper('turniMariannaCandidateTest',managerOwner,'chiamaPressioneMariannaPonteTest_');
  out.staff[staffKey]=appendActions(out.staff[staffKey],"'staffAnteprimaSegnalazioneTest','staffSalvaSegnalazioneTest'",staff)+wrapper('turniStaffCandidateTest',staff,'chiamaSegnalazioneCentraleTest_',true);
  out.staff[staffKey]=once(out.staff[staffKey],"return notifListCoreTest_(archivioPersonaleTest_(),'staff',person);","return PropertiesService.getScriptProperties().getProperty('TURNI_BELL_CLIENT_TEST')==='true'?chiamaSegnalazioneCentraleTest_(token,'staffTurniBellTest',{action:'list'}):notifListCoreTest_(archivioPersonaleTest_(),'staff',person);");
  out.staff[staffKey]=once(out.staff[staffKey],"return notifMarkCoreTest_(archivioPersonaleTest_(),'staff',person,String(id||''),all===true);","return PropertiesService.getScriptProperties().getProperty('TURNI_BELL_CLIENT_TEST')==='true'?chiamaSegnalazioneCentraleTest_(token,'staffTurniBellTest',{action:'mark',id:String(id||''),all:all===true}):notifMarkCoreTest_(archivioPersonaleTest_(),'staff',person,String(id||''),all===true);");
  for(const r of ['admin','personal','staff']){const k=portalPatch.keys[r];out[r][k]=portalPatch.patch(out[r][k],r,portalPatch.clientSource(sources));}
  for(const r of roles)check(out[r][manifest]===input[r][manifest],'CANDIDATE_MANIFEST_CHANGED');
  return out;
 }
 function prepare(published,editor,sources){
  for(const r of roles){
   check(published[r]&&editor[r]&&typeof published[r][manifest]==='string'&&typeof editor[r][manifest]==='string','CANDIDATE_BASELINE_MISSING');
   check(JSON.stringify(diff(published[r],editor[r]))===JSON.stringify([...deltaExpected[r]].sort()),'CANDIDATE_EDITOR_DELTA_CHANGED');
  }
  // Patch the published baseline and editor separately. The known owner-only
  // additions and manifest delta stay exclusively in the editor candidate.
  const web=patch(published,sources),head=patch(editor,sources);
  for(const r of roles){
   check(JSON.stringify(diff(web[r],head[r]))===JSON.stringify(diff(published[r],editor[r])),'CANDIDATE_DELTA_NOT_PRESERVED');
   for(const k of deltaExpected[r])check(web[r][k]===published[r][k]&&head[r][k]===editor[r][k],'CANDIDATE_DELTA_MODIFIED');
  }
  const changes=Object.fromEntries(roles.map(r=>[r,diff(published[r],web[r])]));
  return {web,head,changes,executable:false,releaseAllowed:false,blockers:['PROTECTED_CENTRAL_UNIT','UNRECONCILED_EDITOR','RELEASE_CLEARANCE','LIVE_TEST_REQUIRED']};
 }
 return Object.freeze({prepare,files});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniCandidate;
