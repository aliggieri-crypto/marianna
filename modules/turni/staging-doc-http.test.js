'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const Http=require('./staging-doc-http');
const url='https://docs.googleapis.com/v1/documents/forward-fixture?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS';
const writeUrl='https://docs.googleapis.com/v1/documents/recovery-fixture:batchUpdate';
const body={writeControl:{requiredRevisionId:'revision-fixture'},requests:[{insertText:{endOfSegmentLocation:{tabId:'t.0'},text:'\nCHECKPOINT {}\n'}}]};
function fixture(mode='ok'){
 let calls=[];
 const send=(options,cb)=>{
  const req=new EventEmitter();
  req.destroy=()=>{};
  req.end=payload=>{
   calls.push({options,payload});
   queueMicrotask(()=>{
    if(mode==='timeout')return;
    if(mode==='requestError'){req.emit('error',Error('sensitive fixture error'));return;}
    const r=new EventEmitter();r.destroy=()=>{};
    r.statusCode=mode==='redirect'?302:mode==='quota'?429:200;
    cb(r);
    if(r.statusCode===200){
     r.emit('data',Buffer.from(mode==='invalid'?'bad JSON':mode==='large'?'x'.repeat(100):'{"documentId":"fixture"}'));
     r.emit('end');
    }
   });
  };return req;
 };
 const request=Http.create({documents:[{documentId:'forward-fixture',tabId:'t.0',access:'read',token:'fixture-read'},{documentId:'recovery-fixture',tabId:'t.0',access:'append',token:'fixture-write'}],send,timeoutMs:mode==='timeout'?10:1000,maxBytes:mode==='large'?32:1024});
 return {request,calls};
}
test('Docs HTTPS binds host, exact route and token per document and sends one guarded append',async()=>{
 const f=fixture();
 assert.equal((await f.request({method:'GET',url})).status,200);
 assert.equal((await f.request({method:'POST',url:writeUrl,body})).status,200);
 assert.equal(f.calls.length,2);
 assert.equal(f.calls[0].options.hostname,'docs.googleapis.com');
 assert.equal(f.calls[0].options.rejectUnauthorized,true);
 assert.equal(f.calls[0].options.agent,false);
 assert.equal(f.calls[0].options.headers.Authorization,'Bearer fixture-read');
 assert.equal(f.calls[1].options.headers.Authorization,'Bearer fixture-write');
 assert.deepEqual(JSON.parse(f.calls[1].payload),body);
});
test('Docs HTTPS denies unknown hosts, wrong query, read-only writes and unguarded mutations before I/O',async()=>{
 const f=fixture();
 const cases=[
 {method:'GET',url:url.replace('docs.googleapis.com','other.invalid')},
 {method:'GET',url:url.replace('forward-fixture','unknown')},
 {method:'GET',url:url.replace('?includeTabsContent=true','?includeTabsContent=false')},
 {method:'POST',url:writeUrl.replace('recovery-fixture','forward-fixture'),body},
 {method:'POST',url:writeUrl,body:{requests:body.requests}},
 {method:'POST',url:writeUrl,body:{...body,requests:[{insertText:{...body.requests[0].insertText,endOfSegmentLocation:{tabId:'t.other'}}}]}},
 {method:'POST',url:writeUrl,body:{...body,requests:[{deleteContentRange:{range:{startIndex:1,endIndex:2}}}]}},
 {method:'GET',url:url+'#fragment'}
 ];
 for(const item of cases)await assert.rejects(()=>f.request(item),/DOC_HTTP_/);
 assert.equal(f.calls.length,0);
});
test('Docs HTTPS never follows redirects or retries quota or uncertain failures',async()=>{
 for(const mode of ['redirect','quota','requestError','invalid','large','timeout']){
  const f=fixture(mode);
  if(mode==='redirect'||mode==='quota')assert.deepEqual(await f.request({method:'POST',url:writeUrl,body}),{status:mode==='redirect'?302:429,body:{}});
  else await assert.rejects(()=>f.request({method:'POST',url:writeUrl,body}),e=>e.message.startsWith('DOC_HTTP_')&&!e.message.includes('sensitive'));
  assert.equal(f.calls.length,1,mode);
 }
});
