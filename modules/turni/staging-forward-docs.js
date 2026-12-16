'use strict';
// Offline journal adapter. No deployment, network credentials or authority.
// The external anchor and fresh gate must be independently authenticated.
const Journal=require('./staging-journal');
const Anchor=require('./staging-recovery-anchor');
const {plainParagraphs}=require('./staging-doc-body');
const {canonical}=require('./staging-recovery-journal');
const HEADER=require('./staging-recovery-docs').HEADER;
const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
const clone=x=>JSON.parse(JSON.stringify(x));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]+$/.test(x);
const tab=x=>typeof x==='string'&&/^[A-Za-z0-9_.-]+$/.test(x);
function create({documentId,title,tabId,tabTitle,plan,digest,request,anchor,authorize}){
 check(id(documentId)&&tab(tabId)&&typeof title==='string'&&title.length>0&&typeof tabTitle==='string'&&tabTitle.length>0&&typeof digest==='function'&&typeof request==='function'&&typeof authorize==='function'&&typeof anchor?.read==='function'&&typeof anchor?.compareAndSet==='function','FORWARD_BINDING');
 const p=clone(plan);Journal.validateChain(p,[],digest);
 const binding=digest(canonical({documentId,tabId,plan:p.fingerprint,request:p.request,purpose:'TURNI_STAGE_FORWARD'}));
 const url='https://docs.googleapis.com/v1/documents/'+documentId;
 const headers=[HEADER,'STAGE '+p.fingerprint,'REQUEST '+p.request];
 let blocked=false,previous=[];
 const flatten=tabs=>(tabs||[]).flatMap(t=>[t,...flatten(t.childTabs)]);
 const tail=entries=>({binding,sequence:entries.length,head:entries.at(-1)?.digest??p.fingerprint});
 async function call(method,suffix,body){
  const res=await request({method,url:url+suffix,...(body===undefined?{}:{body:clone(body)})});
  check(res?.status===200&&res.body&&typeof res.body==='object','FORWARD_HTTP_STATUS');
  return res.body;
 }
 async function observe(){
  const raw=await call('GET','?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS');
  check(raw.documentId===documentId&&raw.title===title&&typeof raw.revisionId==='string'&&raw.revisionId.length>0,'FORWARD_IDENTITY');
  const tabs=flatten(raw.tabs).filter(t=>t.tabProperties?.tabId===tabId||t.tabProperties?.title===tabTitle);
  check(tabs.length===1&&tabs[0].tabProperties.tabId===tabId&&tabs[0].tabProperties.title===tabTitle,'FORWARD_TAB');
  const content=plainParagraphs(tabs[0].documentTab?.body?.content);
  check(Array.isArray(content)&&content.length>0&&content.every(x=>Array.isArray(x.paragraph?.elements)&&x.paragraph.elements.every(e=>typeof e.textRun?.content==='string')),'FORWARD_TEXT');
  const lines=content.flatMap(x=>x.paragraph.elements).map(e=>e.textRun.content).join('').split('\n').filter(l=>l.trim());
  check(lines.length>=3&&equal(lines.slice(0,3),headers),'FORWARD_HEADER');
  const entries=lines.slice(3).map(line=>{
   check(line.startsWith('CHECKPOINT '),'FORWARD_TEXT');
   const entry=JSON.parse(line.slice(11));
   check(line==='CHECKPOINT '+JSON.stringify(entry),'FORWARD_TEXT');return entry;
  });
  Journal.validateChain(p,entries,digest);
  check(entries.length>=previous.length&&equal(entries.slice(0,previous.length),previous),'FORWARD_TRUNCATED');
  previous=clone(entries);return {entries,revision:raw.revisionId};
 }
 async function checked(){
  const state=await observe();
  check(canonical(await anchor.read(binding))===canonical(tail(state.entries)),'FORWARD_ANCHOR_MISMATCH');
  return state;
 }
 async function append(kind,expected,gate,observations){
  check(!blocked,'FORWARD_RECONCILE_ONLY');
  try{
   const before=await checked();
   check(equal(before.entries,expected),'FORWARD_CAS');
   const next=(kind==='INTENT'?Journal.intent:Journal.confirm)(p,gate,before.entries,observations,digest);
   const entry=next.at(-1);
   check(await authorize({plan:clone(p),kind,entry:clone(entry),expected:clone(expected)})===true,'FORWARD_NOT_AUTHORIZED');
   check(await anchor.compareAndSet(binding,tail(before.entries),tail(next))===true,'FORWARD_ANCHOR_CAS');
   check(canonical(await anchor.read(binding))===canonical(tail(next)),'FORWARD_ANCHOR_MISMATCH');
   // Recheck authority after reservation; loss of clearance stops for review.
   check(await authorize({plan:clone(p),kind,entry:clone(entry),expected:clone(expected)})===true,'FORWARD_NOT_AUTHORIZED');
   await call('POST',':batchUpdate',{writeControl:{requiredRevisionId:before.revision},requests:[{insertText:{endOfSegmentLocation:{tabId},text:'\nCHECKPOINT '+JSON.stringify(entry)+'\n'}}]});
   check(equal((await checked()).entries,next),'FORWARD_READBACK');
   return clone(next);
  }catch(e){blocked=true;throw e;}
 }
 return Object.freeze({read:async()=>clone((await checked()).entries),appendIntent:(expected,gate,observations)=>append('INTENT',expected,gate,observations),appendVerified:(expected,gate,observations)=>append('VERIFIED',expected,gate,observations)});
}
// Reuse the native append-only progress adapter, with a separate forward
// header and a 32-checkpoint limit. The caller provisions and authorizes
// the private documents; this factory performs no I/O on construction.
function createBound({forward,progress,recoveryDocumentId,plan,digest,request,authorize}){
 check(forward&&progress&&id(recoveryDocumentId)&&new Set([forward.documentId,progress.documentId,recoveryDocumentId]).size===3&&typeof request==='function'&&typeof digest==='function','FORWARD_BINDING');
 Journal.validateChain(plan,[],digest);
 const binding=digest(canonical({documentId:forward.documentId,tabId:forward.tabId,plan:plan.fingerprint,request:plan.request,purpose:'TURNI_STAGE_FORWARD'}));
 const path='/v1/documents/'+progress.documentId;
 const call=async(method,url,body)=>{
  const response=await request({method,url:'https://docs.googleapis.com'+url,...(body===undefined?{}:{body:clone(body)})});
  check(response?.status===200&&response.body&&typeof response.body==='object','FORWARD_ANCHOR_HTTP');return response.body;
 };
 const transport={
  get:async url=>{check(url===path+'?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS','FORWARD_ANCHOR_ROUTE');return call('GET',url);},
  batchUpdate:async(url,body)=>{check(url===path+':batchUpdate','FORWARD_ANCHOR_ROUTE');return call('POST',url,body);}
 };
 const anchor=Anchor.createForward({...progress,journalDocumentId:recoveryDocumentId,forwardDocumentId:forward.documentId,binding,initialHead:plan.fingerprint,transport});
 return create({...forward,plan,digest,request,authorize,anchor});
}
module.exports={create,createBound,HEADER};
