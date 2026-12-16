'use strict';
// Private diagnostic staging specification only. No installation, execution,
// log export, Apps Script API deployment, manifest change or write authority.
const Stage=require('./staging-plan'),Probe=require('./staging-probe');
const roles=['central','admin','personal','staff'],unit='TurniStageOwnerProbePrivateTest|SERVER_JS';
const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
const hex=(s,n)=>typeof s==='string'&&new RegExp('^[a-f0-9]{'+n+'}$').test(s);
function prepare({environment,commit,request,role,binding,observed,backup,now,expires},digest){
 check(environment==='TEST'&&roles.includes(role)&&hex(commit,40)&&hex(request,32)&&Number.isSafeInteger(now)&&Number.isSafeInteger(expires)&&expires>now&&expires-now<=1800000,'DIAG_BINDING');
 check(binding?.environment==='TEST'&&binding.role===role&&binding.project===observed?.project&&hex(binding.owner,64)&&hex(binding.project,64),'DIAG_IDENTITY');
 check(observed?.version===Stage.versions[role]&&hex(observed.deployment,64)&&hex(observed.metadata,64)&&observed.web&&observed.head,'DIAG_BASELINE');
 const web=Stage.sourceDigest(observed.web,digest),head=Stage.sourceDigest(observed.head,digest);
 check(backup?.verified===true&&Number.isSafeInteger(backup.version)&&backup.version>=observed.version&&backup.digest===head&&Stage.sourceDigest(backup.source,digest)===head,'DIAG_BACKUP');
 check(typeof observed.head['appsscript|JSON']==='string'&&typeof observed.web['appsscript|JSON']==='string','DIAG_MANIFEST');
 check(!Object.hasOwn(observed.head,unit)&&!Object.values(observed.head).some(s=>/\bturniStageOwnerProbeTest_\b|\bturniStageOwnerProbeBoundTest_\b/.test(s)),'DIAG_COLLISION');
 const source=Probe.source(binding);
 // Return only sanitized proof from the existing owner/project checks. No
 // RPC, log, secret, public entry point or new OAuth scope is introduced.
 const envelope={environment,role,request,expires};
 const wrapper='function turniStageOwnerProbeBoundTest_(){const e='+JSON.stringify(envelope)+';const n=Date.now();if(n>=e.expires)throw Error("DIAG_EXPIRED");const proof=turniStageOwnerProbeTest_();const t=Date.now();if(t>=e.expires||t<n)throw Error("DIAG_EXPIRED");return {environment:e.environment,role:e.role,request:e.request,observedAt:t,proof:proof};}\n';
 const temporary={...observed.head,[unit]:source+wrapper},temporaryDigest=Stage.sourceDigest(temporary,digest);
 check(temporary['appsscript|JSON']===observed.head['appsscript|JSON'],'DIAG_MANIFEST');
 const body={environment,operation:'TURNI_PRIVATE_DIAGNOSTIC',commit,request,role,project:binding.project,deployment:observed.deployment,metadata:observed.metadata,version:observed.version,web,head,temporaryDigest,headBackup:backup.version,expires,createdAt:now,unit,executable:false,requiresSeparateAuthorization:true};
 return {plan:{...body,fingerprint:digest(JSON.stringify(body))},temporary,restore:{...backup.source}};
}
function validate(p,d){
 check(p?.environment==='TEST'&&p.operation==='TURNI_PRIVATE_DIAGNOSTIC'&&p.executable===false&&p.requiresSeparateAuthorization===true,'DIAG_PLAN');
 const {fingerprint,...body}=p;
 check(hex(fingerprint,64)&&d(JSON.stringify(body))===fingerprint,'DIAG_PLAN_DIGEST');
}
function inspect(p,o,d){
 validate(p,d);
 if(!o||o.project!==p.project||o.deployment!==p.deployment||o.metadata!==p.metadata||o.version!==p.version||o.web!==p.web)return 'DIAG_POINTER_DRIFT';
 if(o.head===p.head)return 'DIAG_ORIGINAL_HEAD_OBSERVED';
 if(o.head===p.temporaryDigest)return 'DIAG_TEMPORARY_HEAD_OBSERVED';
 return 'DIAG_UNKNOWN_HEAD';
}
function evidence(p,e,now,d){
 validate(p,d);
 check(e&&e.environment==='TEST'&&e.role===p.role&&e.request===p.request&&Number.isSafeInteger(now)&&now<p.expires&&Number.isSafeInteger(e.observedAt)&&e.observedAt>=p.createdAt&&e.observedAt<=now&&now-e.observedAt<=120000,'DIAG_STALE_EVIDENCE');
 const q=e.proof;
 check(q?.environment==='TEST'&&q.role===p.role&&q.off===true&&q.flags&&Object.keys(q.flags).sort().join(',')===[...Stage.flags].sort().join(',')&&Object.values(q.flags).every(v=>v===null||v==='false'),'DIAG_FLAGS_NOT_OFF');
 if(p.role==='central'){
  check(q.archive?.width===22&&q.archive.headerVerified===true&&hex(q.archive.legacyDigest,64)&&q.maintenance?.idle===true&&q.triggerCount===1,'DIAG_CENTRAL_EVIDENCE');
  check(q.archive.structure&&['merges','protections','charts','conditionalFormats','namedRanges'].every(k=>Number.isSafeInteger(q.archive.structure[k])&&q.archive.structure[k]>=0),'DIAG_STRUCTURE_EVIDENCE');
 }
 // Syntactic and consistency check ONLY. This is not a signature, attestation
 // of real execution, or a substitute for an authenticated owner result.
 return {consistent:true,executable:false,requiresIndependentOriginVerification:true};
}
module.exports={prepare,inspect,evidence,unit};
