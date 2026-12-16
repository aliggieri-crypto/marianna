'use strict';
// Separate, offline central TEST diagnostic candidate. Not a publisher.
// Reuse the already authenticated maintenance command; no new URL, OAuth
// scope, public RPC, property write, mail, or release authority.
const Probe=require('./staging-probe'),Stage=require('./staging-plan');
const key='ControlloManutenzioneTest|SERVER_JS',unit='TurniStageRemoteDiagnosticTest|SERVER_JS',manifest='appsscript|JSON';
const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
const once=(s,a,b)=>{check(typeof s==='string'&&s.split(a).length===2,'REMOTE_DIAG_ANCHOR');return s.replace(a,b);};
function prepare(web,head,binding,digest){
 check(binding?.environment==='TEST'&&binding.role==='central','REMOTE_DIAG_BINDING');
 check(web&&head&&typeof web[manifest]==='string'&&typeof head[manifest]==='string'&&typeof web[key]==='string'&&head[key]===web[key],'REMOTE_DIAG_BASELINE');
 check(!Object.hasOwn(web,unit)&&!Object.hasOwn(head,unit)&&![...Object.values(web),...Object.values(head)].some(s=>/\bturniStageRemoteProbeTest_\b/.test(s)),'REMOTE_DIAG_COLLISION');
 let helper=Probe.source(binding);
 // The owner-editor probe remains unchanged. This different private helper
 // is reachable only after the existing HMAC request has been authenticated.
 // The web app executes as its owner, so active-user email is not required.
 helper=once(helper,'function turniStageOwnerProbeTest_(){','function turniStageRemoteProbeTest_(){');
 helper=once(helper,"const active=text(Session.getActiveUser().getEmail()),effective=text(Session.getEffectiveUser().getEmail());\n check(active&&active===effective&&digest(active)===binding.owner&&digest(ScriptApp.getScriptId())===binding.project,'PROBE_OWNER_OR_PROJECT');",
 "const effective=text(Session.getEffectiveUser().getEmail());\n check(effective&&digest(effective)===binding.owner&&digest(ScriptApp.getScriptId())===binding.project,'PROBE_OWNER_OR_PROJECT');");

 // Classify missing/denied Google services without changing authorization,
 // falling back to weaker checks, or exposing the original exception.
 helper=once(helper,'const effective=text(Session.getEffectiveUser().getEmail());',
 "let effective,scriptId;try{effective=text(Session.getEffectiveUser().getEmail());scriptId=ScriptApp.getScriptId();}catch(e){throw Error('PROBE_IDENTITY_ACCESS');}");
 helper=once(helper,'digest(ScriptApp.getScriptId())===binding.project','digest(scriptId)===binding.project');
 helper=once(helper,'const metadata=api.Sheets.Spreadsheets.get(book.getId(),',
 "check(api.Sheets&&api.Sheets.Spreadsheets&&typeof api.Sheets.Spreadsheets.get==='function','PROBE_SHEETS_SERVICE');\n   const sheetsRead=(phase,options)=>{try{return api.Sheets.Spreadsheets.get(book.getId(),options);}catch(e){throw Error(phase);}};\n   const metadata=sheetsRead('PROBE_METADATA_ACCESS',");
 helper=once(helper,'const data=api.Sheets.Spreadsheets.get(book.getId(),',"const data=sheetsRead('PROBE_GRID_ACCESS',");
 helper=once(helper,'result.triggerCount=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()===\'inviaNotificheProgrammateTest\').length;',
 "try{result.triggerCount=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='inviaNotificheProgrammateTest').length;}catch(e){throw Error('PROBE_TRIGGER_ACCESS');}");
 helper=once(helper,'LockService,Sheets,archivioPonte:',"LockService,Sheets:typeof Sheets==='undefined'?null:Sheets,archivioPonte:");
 let s=web[key];
 s=once(s,"['status','pause','resume'].includes(cmd.action)","['status','pause','resume','diagnostic'].includes(cmd.action)");
 s=once(s,"const fields={status:'action',pause:'action,expires,id',resume:'action,id'};","const fields={status:'action',pause:'action,expires,id',resume:'action,id',diagnostic:'action'};");
 s=once(s,"(cmd.action!=='status'&&!notifMaintenanceIdTest_(cmd.id))","(!['status','diagnostic'].includes(cmd.action)&&!notifMaintenanceIdTest_(cmd.id))");
 const authenticated="if(!notifRemoteEqualTest_(r.signature,notifRemoteMacTest_(signed,key)))deny();";
 s=once(s,authenticated,authenticated+"\n if(cmd.action==='diagnostic'){\n  let payload;\n  try {\n   payload=JSON.stringify(turniStageRemoteProbeTest_());\n   if(payload.length>2048)throw Error('PROBE_PAYLOAD_LIMIT');\n  }catch(err){\n   const code=String(err&&err.message||'');\n   const allowed=['PROBE_BINDING','PROBE_DIGEST','PROBE_OWNER_OR_PROJECT','PROBE_ENVIRONMENT','PROBE_ARCHIVE','PROBE_BUSY','PROBE_ACTIVE','PROBE_SCHEMA','PROBE_HEADERS','PROBE_METADATA','PROBE_GRID','PROBE_DRIFT','PROBE_IDENTITY_ACCESS','PROBE_SHEETS_SERVICE','PROBE_METADATA_ACCESS','PROBE_GRID_ACCESS','PROBE_TRIGGER_ACCESS','PROBE_RUNTIME','PROBE_PAYLOAD_LIMIT'];\n   payload=JSON.stringify({diagnosticError:allowed.includes(code)?code:'PROBE_RUNTIME'});\n  }\n  return {ok:true,protocol:c.protocol,environment:c.environment,nonce:r.nonce,payload,signature:notifRemoteMacTest_([c.protocol,c.environment,r.nonce,r.timestamp,payload].join('\\n'),key)};\n }");
 const w={...web,[key]:s,[unit]:helper},h={...head,[key]:s,[unit]:helper};
 for(const [old,out] of [[web,w],[head,h]]){
  check(out[manifest]===old[manifest]&&Object.keys(out).length===Object.keys(old).length+1,'REMOTE_DIAG_SCOPE');
  for(const k of Object.keys(old))if(k!==key)check(out[k]===old[k],'REMOTE_DIAG_SCOPE');
 }
 return {web:w,head:h,scope:[key,unit],webDigest:Stage.sourceDigest(w,digest),headDigest:Stage.sourceDigest(h,digest),executable:false,releaseAllowed:false,requiresSeparateAuthorization:true};
}
module.exports={prepare,key,unit};
