'use strict';
// Offline patch builder for review only. Never invoke the release engine here.
// Input native sources must be obtained and verified independently. No I/O.
const TurniCandidate=(()=>{
 const roles=['central','admin','personal','staff'];
 const bridgeFiles=['domain.js','repository.js','sheets-port.js','server.js','export.js','integration.js','runtime-probe.js','apps-script-bridge.js'];
 const files=[...bridgeFiles,'portal-tools.js','portal-ui.js'];
 const portalPatch=require('./portal-patch');
 const managerAdmin=['adminTurniViewTest','adminTurniCommandTest','adminTurniRecoveryTest','adminTurniReportTest','adminTurniDraftTest'];
 const managerOwner=['turniViewTest','turniCommandTest','turniReportTest','turniDraftTest'];
 const staff=['staffTurniViewTest','staffTurniCommandTest','staffTurniReportTest','staffTurniDraftTest'];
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
  const kinds=['view','command',...(actions.length===5?['recovery']:[]),'report','draft'];
  const map=Object.fromEntries(kinds.map((k,i)=>[k,actions[i]]));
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
   '\nreturn {D:TurniDomain,R:TurniRepository,P:TurniSheetsPort,S:TurniServer,E:TurniExport,I:TurniIntegration,V:TurniRuntimeProbe};\n}\n'+sources[bridgeFiles.at(-1)];
 }
 function patch(input,sources){
  const out=Object.fromEntries(roles.map(r=>[r,{...input[r]}]));
  const c=out.central;
  check(!Object.hasOwn(c,helperKey),'CANDIDATE_UNIT_COLLISION');
  let s=c[centralKey];
  const maintenance="if(req&&req.action==='maintenanceNotificationsV1')return rispostaPonte_(notifRemoteCommandTest_(req));";
  s=once(s,maintenance,maintenance+'\n    if(req&&'+JSON.stringify(all)+'.includes(req.action))return rispostaPonte_(turniDispatchCentraleTest_(req));');
  s=appendActions(s,"'auditLeggiTest','homeMariannaTest'",[...managerAdmin,...managerOwner]);
  const staffGuard="!['staffRegistraPrestazioneTest','staffAnteprimaSegnalazioneTest','staffSalvaSegnalazioneTest'].includes(req.action)";
  s=once(s,staffGuard,"!["+["staffRegistraPrestazioneTest","staffAnteprimaSegnalazioneTest","staffSalvaSegnalazioneTest",...staff].map(x=>"'"+x+"'").join(',')+"].includes(req.action)");
  c[centralKey]=s;c[helperKey]=helper(sources);
  out.admin[adminKey]=appendActions(out.admin[adminKey],"'adminAuditLeggiTest','adminNotificheTest'",managerAdmin)+wrapper('turniAdminCandidateTest',managerAdmin,'chiamaPonteAdminTest_');
  out.personal[ownerKey]=appendActions(out.personal[ownerKey],"'auditLeggiTest','homeMariannaTest'",managerOwner)+wrapper('turniMariannaCandidateTest',managerOwner,'chiamaPressioneMariannaPonteTest_');
  out.staff[staffKey]=appendActions(out.staff[staffKey],"'staffAnteprimaSegnalazioneTest','staffSalvaSegnalazioneTest'",staff)+wrapper('turniStaffCandidateTest',staff,'chiamaSegnalazioneCentraleTest_',true);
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
