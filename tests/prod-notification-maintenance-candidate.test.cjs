const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),crypto=require('node:crypto');
const {candidate}=require('../tools/prod-notification-maintenance-candidate.cjs');
const c=candidate(),key='c'.repeat(64),A='a'.repeat(32),N='1'.repeat(32),P='MARIANNA_NOTIF_MAINT_PROD_V1',owner='owner@example.invalid';
const stateKey='NOTIF_MAINTENANCE_STATE_PROD_V1',keyName='NOTIF_MAINTENANCE_KEY_PROD';
const mac=(text,k)=>crypto.createHmac('sha256',k).update(text).digest('hex');
function setup(){
 let now=1000000,held=false,reads=0,writes=0,seq=0,effective=owner;
 const values=new Map([['ENVIRONMENT','PROD'],[keyName,key],['BRIDGE_SECRET','d'.repeat(64)],['STAFF_CENTRAL_SECRET_PROD','e'.repeat(64)],['NOTIF_MAINTENANCE_KEY_TEST','f'.repeat(64)],['ADMIN_EMAIL',owner],['SPREADSHEET_ID','fixture'],['PROD_ARCHIVE_ID','fixture']]);
 const props={getProperty:k=>values.has(k)?values.get(k):null,setProperty(k,v){writes++;values.set(k,v)}};
 const lock={tryLock(){if(held)return false;held=true;return true},releaseLock(){assert.ok(held);held=false}};
 const ctx=vm.createContext({PropertiesService:{getScriptProperties:()=>props},LockService:{getScriptLock:()=>lock},
 Date:class extends Date{static now(){return now}},Utilities:{getUuid:()=>String(++seq).padStart(32,'0'),computeHmacSha256Signature:(text,k)=>Array.from(Buffer.from(mac(text,k),'hex'))},
 Session:{getEffectiveUser:()=>({getEmail:()=>effective}),getActiveUser:()=>({getEmail:()=>effective})},
 SpreadsheetApp:{openById:id=>{reads++;assert.equal(id,'fixture');return {getId:()=>id,getName:()=> 'Marianna – archivio operativo'}}},
 console:{error(){},log(){}}});
 vm.runInContext([c.gate,c.remote,c.bridge,c.sender].join('\n'),ctx);
 ctx.rispostaPonte_=x=>x;
 function request(command,{timestamp=now,k=key,nonce=N,env='PROD',protocol=P,action='maintenanceNotificationsProdV1'}={}){
  return {action,protocol,environment:env,timestamp,nonce,command,signature:mac([protocol,env,timestamp,nonce,command.action,command.id||'',command.expires||''].join('\n'),k)};
 }
 const call=r=>ctx.doPost({postData:{contents:JSON.stringify(r)}});
 const status=()=>JSON.parse(call(request({action:'status'})).payload);
 return {ctx,props,values,request,call,status,advance:n=>now+=n,now:()=>now,reads:()=>reads,writes:()=>writes,identity:v=>effective=v};
}
test('candidate keeps exact original sender body, trigger name, restoration and existing routes',()=>{
 assert.equal(c.sender.replace(c.handlerNew,c.handlerOld),c.original.sender);
 assert.equal(c.bridge.replace(c.anchor+c.route,c.anchor),c.original.bridge);
 assert.equal((c.sender.match(/function inviaNotificheProgrammateTest_\(/g)||[]).length,1);
 assert.ok(c.sender.includes("newTrigger('inviaNotificheProgrammateTest_')"));
 assert.ok(c.sender.includes("'[Marianna] '"));
 assert.ok(!c.sender.includes("newTrigger('inviaNotificheProgrammateTest')"));
 assert.ok(c.gate.includes(stateKey)&&!c.gate.includes("key:'NOTIF_MAINTENANCE_STATE_V1'"));
});
test('signed PROD status is read only, requires actual archive guard and does not use TEST state',()=>{
 const f=setup();f.values.set('NOTIF_MAINTENANCE_STATE_V1','invalid TEST state');
 const r=f.request({action:'status'}),out=f.call(r);
 assert.equal(out.environment,'PROD');assert.equal(out.protocol,P);assert.equal(JSON.parse(out.payload).state,'RUNNING_IDLE');
 assert.equal(out.signature,mac([P,'PROD',N,r.timestamp,out.payload].join('\n'),key));assert.equal(f.writes(),0);
 assert.equal(f.reads(),1);
});
test('reject wrong environment, TEST protocol/action, absent or reused keys, invalid signature and wrong archive without writes',()=>{
 for(const mode of ['env','test-protocol','test-action','key-missing','key-bridge','key-staff','key-test','wrong-signature','archive','expired','extra']){
  const f=setup(),cmd={action:'pause',id:A,expires:f.now()+10000};let r=f.request(cmd);
  if(mode==='env')f.values.set('ENVIRONMENT','TEST');
  if(mode==='test-protocol')r=f.request(cmd,{env:'TEST',protocol:'MARIANNA_NOTIF_MAINT_V1'});
  if(mode==='test-action')r=f.request(cmd,{action:'maintenanceNotificationsV1'});
  if(mode==='key-missing')f.values.delete(keyName);
  if(mode==='key-bridge'||mode==='key-staff'||mode==='key-test'){const k=f.values.get({'key-bridge':'BRIDGE_SECRET','key-staff':'STAFF_CENTRAL_SECRET_PROD','key-test':'NOTIF_MAINTENANCE_KEY_TEST'}[mode]);f.values.set(keyName,k);r=f.request(cmd,{k});}
  if(mode==='wrong-signature')r.signature='0'.repeat(64);
  if(mode==='archive')f.values.set('PROD_ARCHIVE_ID','wrong');
  if(mode==='expired')f.advance(61000);
  if(mode==='extra')r.extra=true;
  assert.equal(f.call(r).ok,false,mode);assert.equal(f.writes(),0,mode);assert.equal(f.reads(),0,mode);
 }
});
test('original private trigger runs without remote key; pause drains whole work, resume restores without trigger mutation',()=>{
 const f=setup();f.values.delete(keyName);let calls=0;
 f.ctx.inviaNotificheCorpoProd_=()=>{calls++;};f.ctx.inviaNotificheProgrammateTest_();assert.equal(calls,1);
 f.values.set(keyName,key);
 f.ctx.inviaNotificheCorpoProd_=()=>{
  calls++;const r=f.call(f.request({action:'pause',id:A,expires:f.now()+10000}));
  assert.equal(JSON.parse(r.payload).state,'DRAINING');assert.equal(f.status().quiescent,false);
  f.advance(1);assert.equal(f.call(f.request({action:'resume',id:A})).ok,false);
  assert.equal(f.ctx.inviaNotificheProgrammateTest_().skipped,true);
 };
 f.ctx.inviaNotificheProgrammateTest_();assert.equal(calls,2);assert.equal(f.status().state,'PAUSED');
 assert.equal(f.ctx.inviaNotificheProgrammateTest_().skipped,true);
 f.advance(1);const r=f.request({action:'resume',id:A});assert.equal(JSON.parse(f.call(r).payload).state,'RUNNING_IDLE');
 assert.equal(f.call(r).ok,false);f.ctx.inviaNotificheCorpoProd_=()=>{calls++;};f.ctx.inviaNotificheProgrammateTest_();assert.equal(calls,3);
});
test('trigger rejects empty owner, wrong environment and unauthorized effective identity before marker',()=>{
 for(const mode of ['empty','env','other']){
  const f=setup();if(mode==='empty')f.values.delete('ADMIN_EMAIL');if(mode==='env')f.values.set('ENVIRONMENT','TEST');if(mode==='other')f.identity('other@example.invalid');
  f.ctx.inviaNotificheCorpoProd_=()=>assert.fail('work started');
  assert.throws(()=>f.ctx.inviaNotificheProgrammateTest_(),/non autorizzata/);assert.equal(f.writes(),0);
 }
});
test('ordinary bridge dispatch remains routed through original authorization, separate from maintenance',()=>{
 const f=setup();let auth=0;
 f.ctx.verificaFirmaPonte_=r=>{auth++;assert.equal(r.action,'homeMariannaTest');return r.data};
 f.ctx.homeMariannaPonteTest_=p=>({fixture:p.marker});
 const out=f.call({action:'homeMariannaTest',data:{marker:'ordinary'}});
 assert.equal(auth,1);assert.equal(out.environment,'PROD');assert.equal(out.data.fixture,'ordinary');assert.equal(f.writes(),0);
});
test('expired pause never resumes itself; stale marker and invalid persistent state fail closed',()=>{
 const f=setup();f.call(f.request({action:'pause',id:A,expires:f.now()+1000}));f.advance(2000);
 assert.equal(f.status().expired,true);assert.equal(f.ctx.inviaNotificheProgrammateTest_().skipped,true);
 f.call(f.request({action:'resume',id:A}));f.values.set(stateKey,'{}');
 assert.throws(()=>f.ctx.inviaNotificheProgrammateTest_(),/non valido/);assert.equal(f.call(f.request({action:'status'})).ok,false);
});
