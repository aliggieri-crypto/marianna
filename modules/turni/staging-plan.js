'use strict';
// Offline specification for the FIRST, disabled TEST staging only.
// No transport, Google service, credential, trigger, or write authority.
// The ordinary release engine rejects this scope and divergent HEADs.
const C=require('./service-candidate');
const roles=['central','admin','personal','staff'];
const versions=Object.freeze({central:59,admin:82,personal:75,staff:35});
const flags=Object.freeze(['TURNI_ENABLED_TEST','TURNI_PERFORMANCE_ENABLED_TEST','TURNI_EXTENDED_WRITE_TEST','TURNI_SYNC_ENABLED_TEST','TURNI_BELL_ENABLED_TEST','TURNI_BELL_CLIENT_TEST','TURNI_JOURNAL_EMAIL_TEST','TURNI_STAFF_JOURNAL_EMAIL_TEST','TURNI_NOTICE_EMAIL_TEST','TURNI_NOTICE_STAFF_EMAIL_TEST','TURNI_NOTICE_ANOMALIES_TEST']);
const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
const hex=(s,n)=>typeof s==='string'&&new RegExp('^[a-f0-9]{'+n+'}$').test(s);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sorted=o=>Object.keys(o).sort();
const scope=(a,b)=>[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>a[k]!==b[k]).sort();
const sourceDigest=(units,digest)=>{
 check(units&&typeof units==='object'&&!Array.isArray(units)&&Object.values(units).every(v=>typeof v==='string'),'STAGE_SOURCE');
 const h=digest(JSON.stringify(sorted(units).map(k=>[k,units[k]])));
 check(hex(h,64),'STAGE_DIGEST');return h;
};
function disabled(observation){
 check(observation&&equal(sorted(observation),[...roles].sort()),'STAGE_FLAGS_MISSING');
 for(const role of roles){
  const values=observation[role];
  check(values&&equal(sorted(values),[...flags].sort()),'STAGE_FLAGS_MISSING');
  for(const key of flags)check(values[key]===null||values[key]==='false','STAGE_FLAG_NOT_OFF');
 }
}
function maintenance(m,request,now){
 check(m&&m.state==='PAUSED'&&m.quiescent===true&&m.active===null&&m.request===request&&m.expired===false&&Number.isSafeInteger(m.expires)&&m.expires>now&&m.expires-now<=1800000,'STAGE_NOT_QUIESCENT');
}
function prepare(input,sources,digest){
 maintenance(input.guard,input.request,input.now);
 return materialize({...input,expires:input.guard.expires},sources,digest);
}
// Read-only planning against real RUNNING status. The result is deliberately
// identical to prepare() for the same approved expiry and sources; it is NOT
// evidence of a pause or permission to write.
function prepareReview(input,sources,digest){
 const m=input.guard;
 check(m&&m.request===null&&m.expires===null&&m.expired===false&&m.quiescent===false&&
  (m.state==='RUNNING_IDLE'&&m.active===null||m.state==='RUNNING_ACTIVE'&&m.active?.stale===false),'STAGE_NOT_RUNNING');
 return materialize(input,sources,digest);
}
function materialize({environment,commit,request,initial,backups,configuration,archive,expires,now,stageRole},sources,digest){
 check(environment==='TEST'&&hex(commit,40)&&hex(request,32)&&Number.isSafeInteger(now),'STAGE_BINDING');
 check(initial&&equal(sorted(initial),[...roles].sort()),'STAGE_ROLES');
 check(backups&&equal(sorted(backups),[...roles].sort()),'STAGE_BACKUPS');
 check(stageRole===undefined||roles.includes(stageRole),'STAGE_ROLE_SCOPE');
 disabled(configuration);
 // Distinguish the existing 22-column archive from the separate schema migration.
 check(archive&&archive.environment==='TEST'&&archive.width===22&&archive.headerVerified===true&&archive.backupVerified===true&&hex(archive.fingerprint,64)&&hex(archive.legacyDigest,64),'STAGE_ARCHIVE');
 check(Number.isSafeInteger(expires)&&expires>now&&expires-now<=1800000,'STAGE_PLANNED_EXPIRY');
 const web={},head={},snapshots={};
 for(const role of roles){
  const x=initial[role],b=backups[role];
  check(x&&x.version===versions[role]&&hex(x.project,64)&&hex(x.deployment,64)&&hex(x.metadata,64),'STAGE_BASELINE');
  const w=sourceDigest(x.web,digest),h=sourceDigest(x.head,digest);
  // Both backups must be verified by independent native readback, not just
  // a backup ID supplied by the release requester. A mismatched HEAD blocks.
  check(b&&b.verified===true&&b.webVersion===x.version&&b.webDigest===w&&Number.isSafeInteger(b.headVersion)&&b.headVersion>0&&b.headDigest===h&&Number.isSafeInteger(x.latestVersion)&&x.latestVersion>=Math.max(x.version,b.headVersion),'STAGE_BACKUP_MISMATCH');
  web[role]=x.web;head[role]=x.head;
  snapshots[role]={project:x.project,deployment:x.deployment,metadata:x.metadata,version:x.version,latestVersion:x.latestVersion,web:w,head:h,headBackup:b.headVersion};
 }
 check(new Set(roles.map(r=>snapshots[r].project)).size===4&&new Set(roles.map(r=>snapshots[r].deployment)).size===4,'STAGE_DUPLICATE_TARGET');
 const result=C.prepare(web,head,sources);
 check(!result.executable&&!result.releaseAllowed&&!result.writerAllowed,'STAGE_CANDIDATE_GATE');
 const targets={},steps=[];
 for(const role of roles){
  const w=result.web[role],h=result.head[role],old=snapshots[role],wd=sourceDigest(w,digest),hd=sourceDigest(h,digest);
  check(wd!==old.web&&hd!==old.head,'STAGE_EMPTY_SCOPE');
  targets[role]={web:wd,futureHead:hd,units:scope(web[role],w),editorDelta:hd!==wd};
  if(stageRole===undefined||stageRole===role)steps.push({role,operation:'STAGE_WEB_IN_EDITOR',before:old.head,after:wd},
             {role,operation:'CREATE_NATIVE_VERSION',editor:wd,readback:wd},
             {role,operation:'RESTORE_ORIGINAL_HEAD',before:wd,after:old.head,backup:old.headBackup},
             {role,operation:'VERIFY_STAGED_ROLE',published:old.web,editor:old.head,version:old.version});
 }
 // No deployment pointer operation, schema mutation, property change or resume.
 // A separate, authorized procedure must reconcile all observed states first.
 const plan={environment,operation:'TURNI_DISABLED_STAGE',commit,request,archive:archive.fingerprint,legacyDigest:archive.legacyDigest,
  expires,snapshots,targets,steps,...(stageRole===undefined?{}:{stageRole}),executable:false,releaseAllowed:false,writerAllowed:false,requiresSeparateAuthorization:true};
 return {...plan,fingerprint:digest(JSON.stringify(plan))};
}
function validatePlan(plan,digest){
 check(plan?.operation==='TURNI_DISABLED_STAGE'&&plan.environment==='TEST'&&plan.executable===false&&plan.releaseAllowed===false&&plan.writerAllowed===false&&typeof digest==='function','STAGE_PLAN');
 const {fingerprint,...body}=plan;
 check(hex(fingerprint,64)&&digest(JSON.stringify(body))===fingerprint,'STAGE_PLAN_DIGEST');
}
function inspectRole(plan,role,observed,staged,digest){
 validatePlan(plan,digest);
 check(roles.includes(role),'STAGE_PLAN');
 const a=plan.snapshots[role],b=plan.targets[role],x=observed;
 if(!x||x.project!==a.project||x.deployment!==a.deployment||x.metadata!==a.metadata||x.version!==a.version||x.web!==a.web)return 'UNEXPECTED_TARGET_OR_POINTER';
 if(staged!==null&&(!staged||!Number.isSafeInteger(staged.version)||staged.version<=a.latestVersion||staged.digest!==b.web))return 'VERSION_RECONCILIATION_REQUIRED';
 if(x.head===a.head&&staged===null)return 'BASELINE_OBSERVED';
 if(x.head===b.web&&staged===null)return 'EDITOR_STAGED_VERSION_UNCERTAIN';
 if(staged&&x.head===a.head)return 'STAGED_VERIFIED';
 if(staged&&x.head===b.web)return 'ORIGINAL_HEAD_RESTORE_REQUIRED';
 return 'UNKNOWN_EDITOR_STATE';
}
// Validate fresh gate evidence before a future executor can even consider an
// operation. A successful check is not clearance and cannot authorize a write.
function checkGate(plan,{environment,request,fingerprint,archive,legacyDigest,configuration,guard,now},digest){
 validatePlan(plan,digest);
 check(environment==='TEST'&&request===plan.request&&fingerprint===plan.fingerprint&&archive===plan.archive&&legacyDigest===plan.legacyDigest,'STAGE_GATE_BINDING');
 check(Number.isSafeInteger(now)&&guard?.expires===plan.expires,'STAGE_GATE_EXPIRY');
 disabled(configuration);maintenance(guard,request,now);
 return {verified:true,executable:false};
}
module.exports={prepare,prepareReview,inspectRole,checkGate,validatePlan,sourceDigest,flags,versions};
