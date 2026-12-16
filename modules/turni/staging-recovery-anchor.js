'use strict';
const {plainParagraphs}=require('./staging-doc-body');
// A separate, pre-provisioned private Docs file anchors recovery progress.
// Only opaque digests and a sequence are stored. No live transport, credential,
// sharing change, initialization or repair capability is provided here.
const {canonical}=require('./staging-recovery-journal');
const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
const clone=x=>JSON.parse(JSON.stringify(x));
const equal=(a,b)=>canonical(a)===canonical(b);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]+$/.test(x);
const HEADER='MARIANNA TURNI STAGE RECOVERY ANCHOR V1';
const FORWARD_HEADER='MARIANNA TURNI STAGE FORWARD ANCHOR V1';
const tab=x=>typeof x==='string'&&/^[A-Za-z0-9_.-]+$/.test(x);
function progress({documentId,title,tabId,tabTitle,journalDocumentId,forwardDocumentId,binding,initialHead,transport},forward){
 const header=forward?FORWARD_HEADER:HEADER,maxSequence=forward?32:5;
 check([documentId,journalDocumentId,forwardDocumentId].every(id)&&tab(tabId)&&documentId!==journalDocumentId&&documentId!==forwardDocumentId&&journalDocumentId!==forwardDocumentId&&typeof title==='string'&&title.length>0&&typeof tabTitle==='string'&&tabTitle.length>0,'ANCHOR_BINDING');
 check(hex(binding)&&hex(initialHead)&&typeof transport?.get==='function'&&typeof transport?.batchUpdate==='function','ANCHOR_BINDING');
 const initial={binding,sequence:0,head:initialHead};
 const path='/v1/documents/'+documentId;
 let previous=[],blocked=false;
 const flatten=tabs=>(tabs||[]).flatMap(t=>[t,...flatten(t.childTabs)]);
 function valid(v,i){
  return v&&Object.keys(v).sort().join(',')==='binding,head,sequence'&&v.binding===binding&&v.sequence===i&&hex(v.head);
 }
 async function observe(){
  const raw=await transport.get(path+'?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS');
  check(raw?.documentId===documentId&&raw.title===title&&typeof raw.revisionId==='string'&&raw.revisionId.length>0,'ANCHOR_IDENTITY');
  const matches=flatten(raw.tabs).filter(t=>t.tabProperties?.title===tabTitle||t.tabProperties?.tabId===tabId);
  check(matches.length===1&&matches[0].tabProperties.tabId===tabId&&matches[0].tabProperties.title===tabTitle,'ANCHOR_TAB');
  const content=plainParagraphs(matches[0].documentTab?.body?.content);
  check(Array.isArray(content)&&content.length>0&&content.every(p=>Array.isArray(p.paragraph?.elements)&&p.paragraph.elements.every(e=>typeof e.textRun?.content==='string')),'ANCHOR_TEXT');
  const lines=content.flatMap(p=>p.paragraph.elements).map(e=>e.textRun.content).join('').split('\n').filter(l=>l.trim());
  check(lines[0]===header&&lines.length>=2&&lines.length<=maxSequence+2,'ANCHOR_HEADER');
  const entries=lines.slice(1).map((l,i)=>{
   check(l.startsWith('ANCHOR '),'ANCHOR_TEXT');
   const e=JSON.parse(l.slice(7));
   check(valid(e,i)&&l==='ANCHOR '+canonical(e),'ANCHOR_CHAIN');
   return e;
  });
  check(equal(entries[0],initial)&&new Set(entries.map(e=>e.head)).size===entries.length,'ANCHOR_CHAIN');
  check(entries.length>=previous.length&&equal(entries.slice(0,previous.length),previous),'ANCHOR_TRUNCATED');
  previous=clone(entries);
  return {entries,revision:raw.revisionId};
 }
 async function read(key){
  check(key===binding,'ANCHOR_BINDING');
  return clone((await observe()).entries.at(-1));
 }
 async function compareAndSet(key,expected,next){
  check(!blocked,'ANCHOR_RECONCILE_ONLY');
  try{
   check(key===binding,'ANCHOR_BINDING');
   const before=await observe(),last=before.entries.at(-1);
   check(equal(last,expected),'ANCHOR_CAS');
   check(valid(next,last.sequence+1)&&next.sequence<=maxSequence&&!before.entries.some(e=>e.head===next.head),'ANCHOR_CHAIN');
   const wanted=[...before.entries,clone(next)];
   // A revision conflict or a lost response must never be retried automatically.
   await transport.batchUpdate(path+':batchUpdate',{writeControl:{requiredRevisionId:before.revision},requests:[{insertText:{endOfSegmentLocation:{tabId},text:'\nANCHOR '+canonical(next)+'\n'}}]});
   check(equal((await observe()).entries,wanted),'ANCHOR_READBACK');
   return true;
  }catch(e){blocked=true;throw e;}
 }
 return Object.freeze({read,compareAndSet});
}
const create=config=>progress(config,false);
const createForward=config=>progress(config,true);
module.exports={create,createForward,HEADER,FORWARD_HEADER};
