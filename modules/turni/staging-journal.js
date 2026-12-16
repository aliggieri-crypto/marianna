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
function planBound(p,d){
 Stage.validatePlan(p,d);
 const selected=p.stageRole===undefined?roles:[p.stageRole];
 check(selected.every(r=>roles.includes(r))&&p.steps.length===selected.length*4&&p.steps.every((s,i)=>s.role===selected[Math.floor(i/4)]&&s.operation===ops[i%4]),'STAGE_JOURNAL_PLAN');
}
function bound(p,g,d){Stage.checkGate(p,g,d);planBound(p,d);}
function replay(p,j,d){
 check(Array.isArray(j)&&j.length<=p.steps.length*2,'STAGE_JOURNAL');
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
  const r=roles[i],a=p.snapshots[r],b=p.targets[r],o=all[r],start=p.steps.findIndex(s=>s.role===r),phase=start<0?0:Math.max(0,Math.min(4,count-start));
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
 if(s.done===p.steps.length)return {state:'STAGED_VERIFIED',executable:false,releaseAllowed:false,writerAllowed:false};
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
// Recovery review does not depend on an unexpired forward clearance.
// It cannot append intent, execute a write, resume maintenance or authorize
// recovery. Full snapshots and a distinct recovery authorization are needed.
function recovery(p,g,j,all,d){
 planBound(p,d);const s=replay(p,j,d);
 const result=(state,role=null)=>({state,role,executable:false,requiresSeparateAuthorization:true,replayAllowed:false});
 if(!g||g.environment!=='TEST'||g.request!==p.request||g.fingerprint!==p.fingerprint||g.archive!==p.archive||g.legacyDigest!==p.legacyDigest||!Number.isSafeInteger(g.now))return result('STOP_UNKNOWN');
 if(!all||Object.keys(all).sort().join(',')!==[...roles].sort().join(','))return result('STOP_UNKNOWN');
 const pending=s.pending?p.steps[s.done]:null;
 // A crash can also occur BETWEEN verified checkpoints, while the
 // candidate is still in HEAD. Inspect every role, not just pending intent.
 let stagedRole=null;
 for(let i=0;i<roles.length;i++){
  const r=roles[i],a=p.snapshots[r],b=p.targets[r],o=all[r],start=p.steps.findIndex(s=>s.role===r),phase=start<0?0:Math.max(0,Math.min(4,s.done-start)),isPending=pending?.role===r;
  if(!o||o.project!==a.project||o.deployment!==a.deployment||o.metadata!==a.metadata||o.version!==a.version||o.web!==a.web||o.inventoryComplete!==true||o.headBackupVerified!==true||o.headBackup!==a.headBackup||o.headBackupDigest!==a.head||!Array.isArray(o.matches))return result('STOP_UNKNOWN',r);
  const oldHead=o.head===a.head,newHead=o.head===b.web;
  if(!oldHead&&!newHead)return result('STOP_UNKNOWN',r);
  const candidateMayBeInHead=phase===1||phase===2||isPending&&pending.operation==='STAGE_WEB_IN_EDITOR';
  const restoreMayHaveApplied=isPending&&pending.operation==='RESTORE_ORIGINAL_HEAD';
  if(newHead&&!candidateMayBeInHead||oldHead&&candidateMayBeInHead&&!restoreMayHaveApplied&&!(isPending&&pending.operation==='STAGE_WEB_IN_EDITOR'))return result('STOP_UNKNOWN',r);
  const known=s.versions[r],mayCreate=isPending&&pending.operation==='CREATE_NATIVE_VERSION';
  if(known!==undefined||mayCreate&&o.matches.length){
   const v=o.matches[0];
   if(o.matches.length!==1||!v||v.marker!==marker(p,r)||v.digest!==b.web||v.independentReadback!==true||!Number.isSafeInteger(v.version)||v.version<=a.latestVersion||o.latest!==v.version||known!==undefined&&v.version!==known)return result('STOP_UNKNOWN',r);
  }else if(o.latest!==a.latestVersion||o.matches.length!==0)return result('STOP_UNKNOWN',r);
  if(newHead){if(stagedRole!==null)return result('STOP_UNKNOWN',r);stagedRole=r;}
 }
 if(stagedRole!==null)return result('RESTORE_REVIEW_REQUIRED',stagedRole);
 if(pending)return result('ORIGINAL_HEAD_OBSERVED_NO_REPLAY',pending.role);
 return result(s.done===p.steps.length?'STAGED_VERIFIED':'ORIGINAL_HEAD_OBSERVED_NO_REPLAY');
}
function validateChain(p,j,d){planBound(p,d);return replay(p,j,d);}
module.exports={review,intent,confirm,recovery,marker,validateChain};
