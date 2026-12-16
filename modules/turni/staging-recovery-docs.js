'use strict';
const {plainParagraphs}=require('./staging-doc-body');
// Offline composition for the three-document recovery protocol.
// The injected HTTP request must enforce TLS, authenticated identity, no
// redirects and exactly one attempt. No credential acquisition or live CLI.
const RecoveryDoc=require('./staging-recovery-journal');
const Anchor=require('./staging-recovery-anchor');
const {canonical}=RecoveryDoc;
const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
const clone=x=>JSON.parse(JSON.stringify(x));
const equal=(a,b)=>canonical(a)===canonical(b);
const hex=(x,n)=>typeof x==='string'&&new RegExp('^[a-f0-9]{'+n+'}$').test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]+$/.test(x);
const tab=x=>typeof x==='string'&&/^[A-Za-z0-9_.-]+$/.test(x);
const HEADER='MARIANNA TURNI STAGE FORWARD V1';
const QUERY='?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS';
const BASE='https://docs.googleapis.com';
function config(c){
 check(c&&id(c.documentId)&&tab(c.tabId)&&typeof c.title==='string'&&c.title.length>0&&typeof c.tabTitle==='string'&&c.tabTitle.length>0,'RECOVERY_BINDING');
 return {documentId:c.documentId,title:c.title,tabId:c.tabId,tabTitle:c.tabTitle};
}
function transportFor(c,request,prefix){
 const path='/v1/documents/'+c.documentId;
 const call=async(method,suffix,body)=>{
  const response=await request({method,url:BASE+path+suffix,...(body===undefined?{}:{body:clone(body)})});
  check(response&&response.status===200&&response.body&&typeof response.body==='object','RECOVERY_HTTP_STATUS');
  return response.body;
 };
 const get=async url=>{
  check(url===path+QUERY,'RECOVERY_HTTP_DESTINATION');
  return call('GET',QUERY);
 };
 if(prefix===null)return Object.freeze({get});
 const batchUpdate=async(url,body)=>{
  check(url===path+':batchUpdate','RECOVERY_HTTP_DESTINATION');
  check(body&&Object.keys(body).sort().join(',')==='requests,writeControl'&&Object.keys(body.writeControl||{}).join(',')==='requiredRevisionId'&&typeof body.writeControl.requiredRevisionId==='string'&&body.writeControl.requiredRevisionId.length>0,'RECOVERY_HTTP_CAS');
  check(Array.isArray(body.requests)&&body.requests.length===1&&Object.keys(body.requests[0]).join(',')==='insertText','RECOVERY_HTTP_APPEND');
  const item=body.requests[0].insertText;
  check(item&&Object.keys(item).sort().join(',')==='endOfSegmentLocation,text'&&equal(item.endOfSegmentLocation,{tabId:c.tabId})&&typeof item.text==='string'&&item.text.length<=4096,'RECOVERY_HTTP_APPEND');
  const lines=item.text.split('\n');
  check(lines.length===3&&lines[0]===''&&lines[2]===''&&lines[1].startsWith(prefix),'RECOVERY_HTTP_APPEND');
  const json=JSON.parse(lines[1].slice(prefix.length));
  check(lines[1]===prefix+canonical(json),'RECOVERY_HTTP_APPEND');
  return call('POST',':batchUpdate',body);
 };
 return Object.freeze({get,batchUpdate});
}
// Read the original staging journal, not the copy in the recovery document.
// Preserve original JSON field order, used by the forward hash-chain evaluator.
function forwardReader(c,transport,plan,expected,digest){
 const p=clone(plan),f=clone(expected);
 check(hex(p.stage,64)&&hex(p.request,32)&&Array.isArray(f)&&f.length<=32&&digest(canonical(f))===p.forwardDigest,'RECOVERY_FORWARD_BINDING');
 const headers=[HEADER,'STAGE '+p.stage,'REQUEST '+p.request];
 const flatten=tabs=>(tabs||[]).flatMap(t=>[t,...flatten(t.childTabs)]);
 return async()=>{
  const raw=await transport.get('/v1/documents/'+c.documentId+QUERY);
  check(raw?.documentId===c.documentId&&raw.title===c.title,'RECOVERY_FORWARD_IDENTITY');
  const tabs=flatten(raw.tabs).filter(t=>t.tabProperties?.title===c.tabTitle||t.tabProperties?.tabId===c.tabId);
  check(tabs.length===1&&tabs[0].tabProperties.tabId===c.tabId&&tabs[0].tabProperties.title===c.tabTitle,'RECOVERY_FORWARD_TAB');
  const content=plainParagraphs(tabs[0].documentTab?.body?.content);
  check(Array.isArray(content)&&content.length>0&&content.every(x=>Array.isArray(x.paragraph?.elements)&&x.paragraph.elements.every(e=>typeof e.textRun?.content==='string')),'RECOVERY_FORWARD_TEXT');
  const lines=content.flatMap(x=>x.paragraph.elements).map(e=>e.textRun.content).join('').split('\n').filter(l=>l.trim());
  check(lines.length===headers.length+f.length&&equal(lines.slice(0,3),headers),'RECOVERY_FORWARD_HEADER');
  const entries=lines.slice(3).map((line,i)=>{
   check(line.startsWith('CHECKPOINT '),'RECOVERY_FORWARD_TEXT');
   const entry=JSON.parse(line.slice(11));
   check(entry?.plan===p.stage&&entry.seq===i+1&&line==='CHECKPOINT '+JSON.stringify(f[i])&&JSON.stringify(entry)===JSON.stringify(f[i]),'RECOVERY_FORWARD_CHANGED');
   return entry;
  });
  check(digest(canonical(entries))===p.forwardDigest,'RECOVERY_FORWARD_CHANGED');
  return entries;
 };
}
function compose({recovery,anchor,forward,plan,approval,entries,digest,request},verifyForward){
 check(typeof request==='function'&&typeof digest==='function','RECOVERY_BINDING');
 const r=config(recovery),a=config(anchor),f=config(forward);
 check(new Set([r.documentId,a.documentId,f.documentId]).size===3,'RECOVERY_DISTINCT_DOCUMENTS');
 const q=clone(plan),g=clone(approval),j=clone(entries);
 const binding=digest(canonical({documentId:r.documentId,tabId:r.tabId,plan:q.fingerprint,clearance:g,forwardDigest:q.forwardDigest}));
 const independent=Anchor.create({...a,journalDocumentId:r.documentId,forwardDocumentId:f.documentId,binding,initialHead:q.fingerprint,transport:transportFor(a,request,'ANCHOR ')});
 const readOriginal=forwardReader(f,transportFor(f,request,null),q,j,digest);
 const readForward=async()=>{const observed=await readOriginal();if(verifyForward)await verifyForward(observed);return observed;};
 return RecoveryDoc.create({...r,plan:q,approval:g,forward:j,digest,transport:transportFor(r,request,'CHECKPOINT '),anchor:independent,readForward});
}
// The original three-document factory remains available for offline protocol fixtures.
// Operational composition must also read the separate forward progress anchor.
const create=config=>compose(config);
function createAnchored(options){
 const {forward,forwardProgress,recovery,anchor,stagePlan,plan,digest,request}=options;
 const f=config(forward),p=config(forwardProgress),r=config(recovery),a=config(anchor);
 check(new Set([f.documentId,p.documentId,r.documentId,a.documentId]).size===4,'RECOVERY_DISTINCT_DOCUMENTS');
 check(stagePlan?.fingerprint===plan?.stage&&stagePlan?.request===plan?.request,'RECOVERY_FORWARD_BINDING');
 const readOnly=async args=>{
  check(args.method==='GET'&&args.body===undefined,'RECOVERY_FORWARD_READ_ONLY');
  return request(args);
 };
 // Lazy import avoids the shared forward header dependency during module loading.
 const original=require('./staging-forward-docs').createBound({forward:f,progress:p,recoveryDocumentId:r.documentId,plan:stagePlan,digest,request:readOnly,authorize:async()=>false});
 return compose(options,async entries=>{
  check(JSON.stringify(await original.read())===JSON.stringify(entries),'RECOVERY_FORWARD_ANCHOR_CHANGED');
 });
}
module.exports={create,createAnchored,HEADER};
