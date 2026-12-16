'use strict';
const {plainParagraphs}=require('./staging-doc-body');
// Private Google Docs journal protocol for staging recovery. Transport is
// injected: no credentials, live entry point, permission grant or Google call.
// The supplied transport must be bound to the approved private document.
const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
const clone=x=>JSON.parse(JSON.stringify(x));
function normalize(x){return Array.isArray(x)?x.map(normalize):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,normalize(x[k])])):x;}
const canonical=x=>JSON.stringify(normalize(x));
const equal=(a,b)=>canonical(a)===canonical(b);
const hex=(x,n)=>typeof x==='string'&&new RegExp('^[a-f0-9]{'+n+'}$').test(x);
const HEADER='MARIANNA TURNI STAGE RECOVERY V1';
function phases(q){return [...(q.role===null?['baseline_verified']:['restore_intent','restore_verified']),...(q.resumeRequired?['resume_intent','resume_verified']:[]),'recovery_complete'];}
function validate(q,a,forward,entries,d){
 const {fingerprint,...body}=q;
 check(q.environment==='TEST'&&q.operation==='TURNI_STAGE_RECOVERY'&&q.executable===false&&q.releaseAllowed===false&&q.writerAllowed===false&&q.requiresSeparateAuthorization===true&&fingerprint===d(canonical(body)),'RECOVERY_DOC_PLAN');
 check(q.role===null||['central','admin','personal','staff'].includes(q.role),'RECOVERY_DOC_PLAN');
 check(typeof q.resumeRequired==='boolean'&&(q.role===null||q.resumeRequired),'RECOVERY_DOC_PLAN');
 check(a&&Object.keys(a).sort().join(',')===['environment','operation','fingerprint','request','recoveryRequest','issued','expires'].sort().join(',')&&a.environment==='TEST'&&a.operation===q.operation&&a.fingerprint===fingerprint&&a.request===q.request&&hex(a.recoveryRequest,32)&&a.recoveryRequest!==q.request&&Number.isSafeInteger(a.issued)&&Number.isSafeInteger(a.expires)&&a.expires>a.issued&&a.expires-a.issued<=1800000,'RECOVERY_DOC_CLEARANCE');
 check(Array.isArray(forward)&&d(canonical(forward))===q.forwardDigest,'RECOVERY_DOC_FORWARD');
 const path=phases(q);let prev=fingerprint;
 check(Array.isArray(entries)&&entries.length<=path.length,'RECOVERY_DOC_CHAIN');
 for(let i=0;i<entries.length;i++){
  const e=entries[i];
  check(e&&Object.keys(e).sort().join(',')===['sequence','phase','fingerprint','recoveryRequest','previous','digest'].sort().join(',')&&e.sequence===i+1&&e.phase===path[i]&&e.fingerprint===fingerprint&&e.recoveryRequest===a.recoveryRequest&&e.previous===prev,'RECOVERY_DOC_CHAIN');
  const {digest,...record}=e;
  check(hex(digest,64)&&digest===d(canonical(record)),'RECOVERY_DOC_CHAIN');prev=digest;
 }
}
function create({documentId,title,tabId,tabTitle,plan,approval,forward,digest,transport,anchor,readForward}){
 check(typeof documentId==='string'&&/^[A-Za-z0-9_-]+$/.test(documentId)&&typeof tabId==='string'&&/^[A-Za-z0-9_.-]+$/.test(tabId)&&typeof title==='string'&&title.length>0&&typeof tabTitle==='string'&&tabTitle.length>0,'RECOVERY_DOC_BINDING');
 check(typeof digest==='function'&&typeof transport?.get==='function'&&typeof transport?.batchUpdate==='function','RECOVERY_DOC_TRANSPORT');
 check(typeof anchor?.read==='function'&&typeof anchor?.compareAndSet==='function'&&typeof readForward==='function','RECOVERY_DOC_INDEPENDENT_STORE');
 const q=clone(plan),a=clone(approval),f=clone(forward);
 validate(q,a,f,[],digest);
 let blocked=false,previous=[];
 const path='/v1/documents/'+documentId;
 const initial=[HEADER,'PLAN '+canonical(q),'CLEARANCE '+canonical(a),'FORWARD '+canonical(f)];
 const binding=digest(canonical({documentId,tabId,plan:q.fingerprint,clearance:a,forwardDigest:q.forwardDigest}));
 const checkpoint=entries=>({binding,sequence:entries.length,head:entries.at(-1)?.digest??q.fingerprint});
 async function verifyForward(){check(equal(await readForward(),f),'RECOVERY_DOC_FORWARD_SOURCE');}
 async function verifyAnchor(entries){check(equal(await anchor.read(binding),checkpoint(entries)),'RECOVERY_DOC_ANCHOR_MISMATCH');}
 function flatten(tabs){return (tabs||[]).flatMap(t=>[t,...flatten(t.childTabs)]);}
 async function readDocument(){
  const raw=await transport.get(path+'?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS');
  check(raw?.documentId===documentId&&raw.title===title&&typeof raw.revisionId==='string'&&raw.revisionId.length>0,'RECOVERY_DOC_IDENTITY');
  const matches=flatten(raw.tabs).filter(t=>t.tabProperties?.title===tabTitle||t.tabProperties?.tabId===tabId);
  check(matches.length===1&&matches[0].tabProperties.tabId===tabId&&matches[0].tabProperties.title===tabTitle,'RECOVERY_DOC_TAB');
  const content=plainParagraphs(matches[0].documentTab?.body?.content);
  check(Array.isArray(content)&&content.length>0&&content.every(p=>Array.isArray(p.paragraph?.elements)&&p.paragraph.elements.every(e=>typeof e.textRun?.content==='string')),'RECOVERY_DOC_TEXT');
  const lines=content.flatMap(p=>p.paragraph.elements).map(e=>e.textRun.content).join('').split('\n').filter(l=>l.trim());
  check(lines.length>=4&&equal(lines.slice(0,4),initial),'RECOVERY_DOC_HEADER');
  const entries=lines.slice(4).map(l=>{check(l.startsWith('CHECKPOINT '),'RECOVERY_DOC_TEXT');return JSON.parse(l.slice(11));});
  validate(q,a,f,entries,digest);
  check(entries.length>=previous.length&&equal(entries.slice(0,previous.length),previous),'RECOVERY_DOC_TRUNCATED');
  previous=clone(entries);
  return {entries,revision:raw.revisionId};
 }
 async function read(){
  await verifyForward();
  const state=await readDocument();
  await verifyAnchor(state.entries);
  return state;
 }
 async function appendRecovery(expected,entry){
  check(!blocked,'RECOVERY_DOC_RECONCILE_ONLY');
  try{
   const before=await read();
   check(equal(before.entries,expected),'RECOVERY_DOC_CAS');
   const next=[...before.entries,clone(entry)];
   validate(q,a,f,next,digest);
   // Reserve progress in a separate durable store BEFORE the Docs append.
   // A crash between stores is a reconciliation stop, never permission to retry.
   const prior=checkpoint(before.entries),reserved=checkpoint(next);
   check(await anchor.compareAndSet(binding,clone(prior),clone(reserved))===true,'RECOVERY_DOC_ANCHOR_CAS');
   await verifyAnchor(next);await verifyForward();
   await transport.batchUpdate(path+':batchUpdate',{writeControl:{requiredRevisionId:before.revision},requests:[{insertText:{endOfSegmentLocation:{tabId},text:'\nCHECKPOINT '+canonical(entry)+'\n'}}]});
   check(equal((await read()).entries,next),'RECOVERY_DOC_READBACK');
   return true;
  }catch(e){blocked=true;throw e;}
 }
 return Object.freeze({approval:async()=>{await read();return clone(a);},forwardJournal:async()=>{await read();return clone(f);},recoveryJournal:async()=>clone((await read()).entries),appendRecovery});
}
module.exports={create,HEADER,canonical};
