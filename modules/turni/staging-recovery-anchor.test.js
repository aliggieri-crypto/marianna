'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Anchor=require('./staging-recovery-anchor');
const {canonical}=require('./staging-recovery-journal');
function fixture(){
 const binding='a'.repeat(64),initial={binding,sequence:0,head:'b'.repeat(64)},next={binding,sequence:1,head:'c'.repeat(64)};
 const seed=Anchor.HEADER+'\nANCHOR '+canonical(initial)+'\n';
 let text=seed,revision=1,writes=0,mode='';
 const tab=(title='Progress',id='t.0')=>({tabProperties:{tabId:id,title},documentTab:{body:{content:[{paragraph:{elements:[{textRun:{content:text}}]}}]}}});
 const transport={
  get:async path=>{
   assert.equal(path,'/v1/documents/anchor-fixture?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS');
   return {documentId:mode==='wrongDoc'?'other':'anchor-fixture',title:'Private progress',revisionId:String(revision),tabs:mode==='duplicateTab'?[tab(),tab('Progress','other-tab')]:[tab()]};
  },
  batchUpdate:async(path,body)=>{
   assert.equal(path,'/v1/documents/anchor-fixture:batchUpdate');
   writes++;
   assert.equal(body.writeControl.requiredRevisionId,String(revision));
   assert.equal(body.requests.length,1);
   const request=body.requests[0].insertText;
   assert.deepEqual(request.endOfSegmentLocation,{tabId:'t.0'});
   if(mode==='conflict')throw Error('revision conflict');
   if(mode!=='noApply'){text+=request.text;revision++;}
   if(mode==='lost')throw Error('lost response');
   return {};
  }
 };
 const config={documentId:'anchor-fixture',title:'Private progress',tabId:'t.0',tabTitle:'Progress',journalDocumentId:'journal-fixture',forwardDocumentId:'forward-fixture',binding,initialHead:initial.head,transport};
 return {config,binding,initial,next,seed,create:()=>Anchor.create(config),setMode:v=>{mode=v;},setText:v=>{text=v;revision++;},writes:()=>writes};
}
test('separate anchor stores exact ordered progress and reads it after restart',async()=>{
 const f=fixture(),a=f.create();
 assert.deepEqual(await a.read(f.binding),f.initial);
 assert.equal(await a.compareAndSet(f.binding,f.initial,f.next),true);
 assert.deepEqual(await f.create().read(f.binding),f.next);
 const next2={...f.next,sequence:2,head:'d'.repeat(64)};
 assert.equal(await f.create().compareAndSet(f.binding,f.next,next2),true);
 assert.deepEqual(await a.read(f.binding),next2);
 assert.equal(f.writes(),2);
});
test('separate anchor refuses same destination, missing seed, wrong binding and ambiguous tab',async()=>{
 const f=fixture();
 assert.throws(()=>Anchor.create({...f.config,documentId:f.config.journalDocumentId}),/ANCHOR_BINDING/);
 assert.throws(()=>Anchor.create({...f.config,documentId:f.config.forwardDocumentId}),/ANCHOR_BINDING/);
 await assert.rejects(()=>f.create().read('e'.repeat(64)),/ANCHOR_BINDING/);
 f.setMode('wrongDoc');await assert.rejects(()=>f.create().read(f.binding),/ANCHOR_IDENTITY/);
 f.setMode('duplicateTab');await assert.rejects(()=>f.create().read(f.binding),/ANCHOR_TAB/);
 f.setMode('');f.setText(Anchor.HEADER+'\n');await assert.rejects(()=>f.create().read(f.binding),/ANCHOR_HEADER/);
 assert.equal(f.writes(),0);
});
test('separate anchor stops on CAS conflict, lost response or positive response without append',async()=>{
 for(const mode of ['conflict','lost','noApply']){
  const f=fixture(),a=f.create();
  f.setMode(mode);
  await assert.rejects(()=>a.compareAndSet(f.binding,f.initial,f.next));
  f.setMode('');
  assert.deepEqual(await f.create().read(f.binding),mode==='lost'?f.next:f.initial);
  await assert.rejects(()=>a.compareAndSet(f.binding,f.initial,f.next),/ANCHOR_RECONCILE_ONLY/);
  assert.equal(f.writes(),1);
 }
});
test('separate anchor rejects stale expected state, skipped sequence, changed head history and truncation',async()=>{
 const f=fixture(),a=f.create();
 await assert.rejects(()=>a.compareAndSet(f.binding,f.initial,{...f.next,sequence:2}),/ANCHOR_CHAIN/);
 const b=f.create();
 assert.equal(await b.compareAndSet(f.binding,f.initial,f.next),true);
 await assert.rejects(()=>f.create().compareAndSet(f.binding,f.initial,f.next),/ANCHOR_CAS/);
 f.setText(f.seed+'ANCHOR '+canonical({...f.next,head:f.initial.head})+'\n');
 await assert.rejects(()=>f.create().read(f.binding),/ANCHOR_CHAIN/);
 f.setText(f.seed);await assert.rejects(()=>b.read(f.binding),/ANCHOR_TRUNCATED/);
 assert.equal(f.writes(),1);
});

 test('forward progress reuses native adapter with distinct header and all 32 checkpoints',async()=>{
 const f=fixture();f.setText(f.seed.replace(Anchor.HEADER,Anchor.FORWARD_HEADER));
 const a=Anchor.createForward(f.config);let last=f.initial;
 await assert.rejects(()=>f.create().read(f.binding),/ANCHOR_HEADER/);
 for(let i=1;i<=32;i++){
  const next={binding:f.binding,sequence:i,head:i.toString(16).padStart(64,'0')};
  assert.equal(await a.compareAndSet(f.binding,last,next),true);last=next;
 }
 assert.deepEqual(await Anchor.createForward(f.config).read(f.binding),last);
 await assert.rejects(()=>a.compareAndSet(f.binding,last,{...last,sequence:33,head:'f'.repeat(64)}),/ANCHOR_CHAIN/);
 assert.equal(f.writes(),32);
 });
