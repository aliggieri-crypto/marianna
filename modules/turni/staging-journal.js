'use strict';
// Offline journal and transition evaluator. No transport, persistence, I/O,
// credentials, clearance issuer, automatic recovery, or write authority.
// Future protected executor must supply independently authenticated evidence
// and durably compare-and-append intent BEFORE any external side effect.
const Stage=require('./staging-plan');
const roles=['central','admin','personal','staff'];
const ops=['STAGE_WEB_IN_EDITOR','CREATE_NATIVE_VERSION','RESTORE_ORIGINAL_HEAD','VERIFY_STAGED_ROLE'];
const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const marker=(p,r)=>'turni-stage:'+p.request+':'+r;
function bound(p,g,d){
 Stage.checkGate(p,g,d);
 check(p.steps.length===16&&p.steps.every((s,i)=>s.role===roles[Math.floor(i/4)]&&s.operation===ops[i%4]),'STAGE_JOURNAL_PLAN');
}
function replay(p,j,d){
 check(Array.isArray(j)&&j.length<=32,'STAGE_JOURNAL');
 let prev=p.fingerprint,done=0,pending=false,versions={};
 for(let i=0;i<j.length;i++){
  const e=j[i],s=p.steps[done];
  check(e&&s&&e.plan===p.fingerprint&&e.seq===i+1&&e.prev===prev&&e.role===s.role&&e.operation===s.operation,'STAGE_JOURNAL_ORDER');
  const {digest,...body}=e;
  check(hex(digest)&&d(JSON.stringify(body))===digest,'STAGE_JOURNAL_DIGEST');
  check(e.kind===(pending?'VERIFIED':'INTENT'),'STAGE_JOURNAL_ORDER');
  check(Object.keys(e).sort().join(',')===['digest','kind','operation','plan','prev','role','seq','version'].sort().join(','),'STAGE_JOURNAL_FIELDS');
  if(!pending)check(e.version===null,'STAGE_JOURNAL_VERSION');
  else if(s.operation==='CREATE_NATIVE_VERSION'){
   check(Number.isSafeInteger(e.version)&&e.version>p.snapshots[s.role].latestVersion,'STAGE_JOURNAL_VERSION');
   versions[s.role]=e.version;
  }else check(e.version===null,'STAGE_JOURNAL_VERSION');
  prev=digest;
  if(pending)done++;
  pending=!pending;
 }
 return {done,pending,versions,prev};
}
function append(p,j,state,kind,version,d){
 const s=p.steps[state.done];
 const entry={plan:p.fingerprint,seq:j.length+1,prev:state.prev,kind,role:s.role,operation:s.operation,version};
 return [...j,{...entry,digest:d(JSON.stringify(entry))}];
}
// Exact web pointer, editor digest and version inventory per role. The
// adapter must obtain a complete native inventory and read exact candidate
// content, not trust a POST response or a supplied version number.
function observed(p,all,state,after=false){
 check(all&&Object.keys(all).sort().join(',')===[...roles].sort().join(','),'STAGE_OBSERVATIONS');
 const count=state.done+(after?1:0),versions={...state.versions};
 for(let i=0;i<roles.length;i++){
  const r=roles[i],a=p.snapshots[r],b=p.targets[r],o=all[r],phase=Math.max(0,Math.min(4,count-i*4));
  check(o&&o.project===a.project&&o.deployment===a.deployment&&o.metadata===a.metadata&&o.version===a.version&&o.web===a.web,'STAGE_POINTER_DRIFT');
  check(o.head===(phase===1||phase===2?b.web:a.head),'STAGE_EDITOR_DRIFT');
  check(o.inventoryComplete===true&&o.headBackupVerified===true&&o.headBackup===a.headBackup&&o.headBackupDigest===a.head&&Array.isArray(o.matches),'STAGE_INVENTORY_UNVERIFIED');
  if(phase<2){
   check(o.latest===a.latestVersion&&o.matches.length===0,'STAGE_VERSION_DRIFT');
  }else{
   const v=o.matches[0];
   check(o.matches.length===1&&v&&v.marker===marker(p,r)&&v.digest===b.web&&v.independentReadback===true&&Number.isSafeInteger(v.version)&&v.version>a.latestVersion&&o.latest===v.version,'STAGE_VERSION_UNCERTAIN');
   if(versions[r]!==undefined)check(versions[r]===v.version,'STAGE_VERSION_DRIFT');
   else{
    check(after&&state.done%4===1&&p.steps[state.done].role===r,'STAGE_VERSION_UNCERTAIN');
    versions[r]=v.version;
   }
  }
 }
 return versions;
}
function review(p,g,j,all,d){
 bound(p,g,d);const s=replay(p,j,d);
 if(s.pending)return {state:'RECONCILE_ONLY',operation:p.steps[s.done].operation,role:p.steps[s.done].role,executable:false};
 observed(p,all,s);
 if(s.done===16)return {state:'STAGED_VERIFIED',executable:false,releaseAllowed:false,writerAllowed:false};
 return {state:'NEXT_INTENT_REVIEW',role:p.steps[s.done].role,operation:p.steps[s.done].operation,executable:false};
}
function intent(p,g,j,all,d){
 const r=review(p,g,j,all,d);
 check(r.state==='NEXT_INTENT_REVIEW','STAGE_NO_NEW_INTENT');
 return append(p,j,replay(p,j,d),'INTENT',null,d);
}
function confirm(p,g,j,all,d){
 bound(p,g,d);const s=replay(p,j,d);
 check(s.pending,'STAGE_NO_PENDING_INTENT');
 const v=observed(p,all,s,true);
 return append(p,j,s,'VERIFIED',p.steps[s.done].operation==='CREATE_NATIVE_VERSION'?v[p.steps[s.done].role]:null,d);
}
// Recovery classification only. Never dispatch a restore automatically.
// A pending intent is never removed or reissued, even if the old HEAD remains.
// A future distinct recovery clearance must bind current and backup digests.
function recovery(p,g,j,all,d){
 bound(p,g,d);const s=replay(p,j,d);
 check(s.pending,'STAGE_NO_PENDING_INTENT');
 const role=p.steps[s.done].role,a=p.snapshots[role],b=p.targets[role],o=all?.[role];
 let state='STOP_UNKNOWN';
 if(o&&o.project===a.project&&o.deployment===a.deployment&&o.metadata===a.metadata&&o.version===a.version&&o.web===a.web&&o.headBackupVerified===true&&o.headBackup===a.headBackup&&o.headBackupDigest===a.head){
  if(o.head===a.head)state='ORIGINAL_HEAD_OBSERVED_NO_REPLAY';
  else if(o.head===b.web)state='RESTORE_REVIEW_REQUIRED';
 }
 return {state,role,executable:false,requiresSeparateAuthorization:true};
}
module.exports={review,intent,confirm,recovery,marker};
