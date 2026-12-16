'use strict';
// Recovery orchestration for a disabled TEST stage. Dependency-injected only:
// no Google transport, credentials, permission issuer or live entry point.
// The caller must independently authenticate observations, enforce the scoped
// restore/resume operations and supply a durable compare-and-append journal.
const Stage=require('./staging-plan'),Journal=require('./staging-journal');
const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
const clone=x=>JSON.parse(JSON.stringify(x));
const canonical=x=>JSON.stringify(normalize(x));
function normalize(x){return Array.isArray(x)?x.map(normalize):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,normalize(x[k])])):x;}
const equal=(a,b)=>canonical(a)===canonical(b);
const hex=(x,n)=>typeof x==='string'&&new RegExp('^[a-f0-9]{'+n+'}$').test(x);
function paused(s,p){
 return s?.state==='PAUSED'&&s.request===p.request&&s.expires===p.expires&&s.active===null&&s.quiescent===true&&typeof s.expired==='boolean';
}
function running(s){
 return s?.request===null&&s.expires===null&&s.expired===false&&s.quiescent===false&&
  (s.state==='RUNNING_IDLE'&&s.active===null||s.state==='RUNNING_ACTIVE'&&s.active?.stale===false);
}
function prepare(p,g,forward,all,status,d){
 const classification=Journal.recovery(p,g,forward,all,d);
 check(classification.state!=='STOP_UNKNOWN','RECOVERY_UNKNOWN_STATE');
 const role=classification.state==='RESTORE_REVIEW_REQUIRED'?classification.role:null;
 check(paused(status,p)||role===null&&running(status),'RECOVERY_MAINTENANCE_MISMATCH');
 const after=clone(all);
 if(role!==null)after[role].head=p.snapshots[role].head;
 check(Object.keys(after).every(r=>after[r].head===p.snapshots[r].head),'RECOVERY_HEAD_NOT_ORIGINAL');
 const body={environment:'TEST',operation:'TURNI_STAGE_RECOVERY',stage:p.fingerprint,request:p.request,
  forwardDigest:d(canonical(forward)),before:clone(all),after,role,
  backup:role===null?null:p.snapshots[role].headBackup,resumeRequired:paused(status,p),
  executable:false,releaseAllowed:false,writerAllowed:false,requiresSeparateAuthorization:true};
 return {...body,fingerprint:d(canonical(body))};
}
function clearance(q,a,now,d){
 const {fingerprint,...body}=q;
 check(q.environment==='TEST'&&q.operation==='TURNI_STAGE_RECOVERY'&&q.executable===false&&q.releaseAllowed===false&&q.writerAllowed===false&&q.requiresSeparateAuthorization===true&&fingerprint===d(canonical(body)),'RECOVERY_PLAN_CHANGED');
 check(a&&Object.keys(a).sort().join(',')===['environment','operation','fingerprint','request','recoveryRequest','issued','expires'].sort().join(',')&&a.environment==='TEST'&&a.operation===q.operation&&a.fingerprint===fingerprint&&a.request===q.request&&hex(a.recoveryRequest,32)&&a.recoveryRequest!==q.request,'RECOVERY_CLEARANCE');
 check(Number.isSafeInteger(now)&&Number.isSafeInteger(a.issued)&&Number.isSafeInteger(a.expires)&&a.issued<=now&&now<a.expires&&a.expires-a.issued<=1800000,'RECOVERY_CLEARANCE_EXPIRED');
}
// An empty, distinct journal is mandatory. On uncertainty, do not restart.
// The only possible effects are restoring the exact native HEAD backup and
// resuming the matching pause. Never publish or create a version here.
async function execute(p,g,q,port,d,clock){
 const approval=clone(await port.approval());clearance(q,approval,clock(),d);
 let entries=[];
 const permit=async()=>{
  clearance(q,approval,clock(),d);
  check(equal(await port.approval(),approval)&&equal(await port.recoveryJournal(),entries),'RECOVERY_JOURNAL_OR_CLEARANCE_CHANGED');
  check(d(canonical(await port.forwardJournal()))===q.forwardDigest,'RECOVERY_FORWARD_JOURNAL_CHANGED');
 };
 const record=async(phase)=>{
  await permit();
  const entry={sequence:entries.length+1,phase,fingerprint:q.fingerprint,recoveryRequest:approval.recoveryRequest,previous:entries.at(-1)?.digest??q.fingerprint};
  entry.digest=d(canonical(entry));
  check(await port.appendRecovery(clone(entries),clone(entry))===true,'RECOVERY_INTENT_NOT_DURABLE');
  entries=[...entries,entry];
  await permit();
 };
 const expect=async(snapshot,maintenance)=>{
  await permit();
  check(equal(await port.observe(),snapshot),'RECOVERY_SNAPSHOT_DRIFT');
  check(maintenance(await port.status()),'RECOVERY_MAINTENANCE_MISMATCH');
  await permit();
 };
 await permit();
 const forward=await port.forwardJournal(),before=await port.observe(),status=await port.status();
 check(equal(prepare(p,g,forward,before,status,d),q),'RECOVERY_REVIEW_CHANGED');
 const isPaused=s=>paused(s,p);
 if(q.role!==null){
  const files=await port.readBackup(q.role,q.backup);
  check(Stage.sourceDigest(files,d)===p.snapshots[q.role].head,'RECOVERY_BACKUP_DRIFT');
  await expect(q.before,isPaused);
  await record('restore_intent');
  await expect(q.before,isPaused);
  // A lost response is reconciled only via a fresh exact read; never replay.
  try{await port.restore(q.role,clone(files));}catch(e){}
  await expect(q.after,isPaused);
  await record('restore_verified');
 }else{
  await expect(q.after,q.resumeRequired?isPaused:running);
  await record('baseline_verified');
 }
 if(q.resumeRequired){
  await record('resume_intent');
  await expect(q.after,isPaused);
  try{await port.resume(p.request);}catch(e){}
  await expect(q.after,running);
  await record('resume_verified');
 }
 await expect(q.after,running);
 await record('recovery_complete');
 return {state:'RECOVERED',releaseAllowed:false,writerAllowed:false,executable:false};
}
module.exports={prepare,execute};
