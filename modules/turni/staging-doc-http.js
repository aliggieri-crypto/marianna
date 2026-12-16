'use strict';
// A single-attempt Docs HTTPS transport. Tokens must be supplied by an
// independently authorized caller; no OAuth refresh, redirects or retry.
// No network invocation on import or construction.
const https=require('node:https');
const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]+$/.test(x);
const tab=x=>typeof x==='string'&&/^[A-Za-z0-9_.-]+$/.test(x);
const QUERY='?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS';
function create({documents,send=https.request,timeoutMs=15000,maxBytes=2097152}){
 check(Array.isArray(documents)&&documents.length>0&&typeof send==='function'&&Number.isSafeInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=30000&&Number.isSafeInteger(maxBytes)&&maxBytes>0&&maxBytes<=4194304,'DOC_HTTP_CONFIG');
 const routes=new Map();
 for(const x of documents){
  check(id(x?.documentId)&&tab(x.tabId)&&!routes.has(x.documentId)&&['read','append'].includes(x.access)&&typeof x.token==='string'&&/^[\x21-\x7e]+$/.test(x.token),'DOC_HTTP_BINDING');
  routes.set(x.documentId,{access:x.access,token:x.token,tabId:x.tabId});
 }
 return async({method,url,body})=>{
  check(typeof url==='string','DOC_HTTP_DESTINATION');
  const match=/^https:\/\/docs\.googleapis\.com\/v1\/documents\/([A-Za-z0-9_-]+)(.*)$/.exec(url);
  check(match&&routes.has(match[1]),'DOC_HTTP_DESTINATION');
  const r=routes.get(match[1]),suffix=match[2];
  check(method==='GET'&&suffix===QUERY&&body===undefined||method==='POST'&&suffix===':batchUpdate'&&r.access==='append'&&body&&typeof body==='object','DOC_HTTP_METHOD');
  if(method==='POST'){
   check(Object.keys(body).sort().join(',')==='requests,writeControl'&&Object.keys(body.writeControl||{}).join(',')==='requiredRevisionId'&&typeof body.writeControl.requiredRevisionId==='string'&&body.writeControl.requiredRevisionId.length>0,'DOC_HTTP_CAS');
   check(Array.isArray(body.requests)&&body.requests.length===1&&Object.keys(body.requests[0]).join(',')==='insertText','DOC_HTTP_APPEND');
   const item=body.requests[0].insertText;
   check(item&&Object.keys(item).sort().join(',')==='endOfSegmentLocation,text'&&Object.keys(item.endOfSegmentLocation||{}).join(',')==='tabId'&&item.endOfSegmentLocation.tabId===r.tabId&&typeof item.text==='string'&&item.text.length<=4096,'DOC_HTTP_APPEND');
  }
  const bytes=body===undefined?null:Buffer.from(JSON.stringify(body),'utf8');
  return new Promise((resolve,reject)=>{
   let req,timer,settled=false;
   const finish=(error,value)=>{
    if(settled)return;settled=true;clearTimeout(timer);
    if(error)reject(Object.assign(Error(error),{code:error}));else resolve(value);
   };
   const abort=code=>{finish(code);if(req&&typeof req.destroy==='function')req.destroy();};
   timer=setTimeout(()=>abort('DOC_HTTP_TIMEOUT'),timeoutMs);
   try{
    req=send({protocol:'https:',hostname:'docs.googleapis.com',port:443,path:'/v1/documents/'+match[1]+suffix,method,agent:false,rejectUnauthorized:true,
     headers:{Authorization:'Bearer '+r.token,Accept:'application/json',...(bytes?{'Content-Type':'application/json','Content-Length':bytes.length}:{})}},res=>{
     const status=res.statusCode;
     // Never follow Location or include a provider error body in logs.
     if(status!==200){finish(null,{status,body:{}});res.destroy();return;}
     const chunks=[];let size=0;
     res.on('data',chunk=>{
      if(settled)return;const b=Buffer.from(chunk);size+=b.length;
      if(size>maxBytes){abort('DOC_HTTP_RESPONSE_LIMIT');res.destroy();return;}chunks.push(b);
     });
     res.on('error',()=>abort('DOC_HTTP_RESPONSE'));
     res.on('aborted',()=>abort('DOC_HTTP_RESPONSE'));
     res.on('end',()=>{
      if(settled)return;
      try{const parsed=JSON.parse(Buffer.concat(chunks).toString('utf8'));check(parsed&&typeof parsed==='object'&&!Array.isArray(parsed),'DOC_HTTP_RESPONSE');finish(null,{status,body:parsed});}
      catch(e){finish('DOC_HTTP_RESPONSE');}
     });
    });
    req.on('error',()=>finish('DOC_HTTP_REQUEST'));
    req.end(bytes??undefined);
   }catch(e){abort('DOC_HTTP_REQUEST');}
  });
 };
}
module.exports={create};
