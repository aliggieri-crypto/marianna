const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const gate=fs.readFileSync('backend/ManutenzioneNotificheTest.gs','utf8');
const remote=fs.readFileSync('backend/ControlloManutenzioneTest.gs','utf8');
const bridge=fs.readFileSync('backend/PonteArchivioPrivatoTest.gs','utf8');
const key='c'.repeat(64),A='a'.repeat(32),N='1'.repeat(32),P='MARIANNA_NOTIF_MAINT_V1';
const mac=(text,k)=>crypto.createHmac('sha256',k).update(text).digest('hex');
function setup(){
 let now=1000000,held=false,reads=0,seq=0;
 const values=new Map([['NOTIF_MAINTENANCE_KEY_TEST',key],['BRIDGE_SECRET','d'.repeat(64)],['STAFF_CENTRAL_SECRET_TEST','e'.repeat(64)]]);
 const props={getProperty:k=>values.has(k)?values.get(k):null,setProperty:(k,v)=>values.set(k,v)};
 const lock={tryLock(){if(held)return false;held=true;return true},releaseLock(){held=false}};
 const ctx=vm.createContext({PropertiesService:{getScriptProperties:()=>props},LockService:{getScriptLock:()=>lock},
  Date:class extends Date{static now(){return now}},Utilities:{getUuid:()=>String(++seq).padStart(32,'0'),
  computeHmacSha256Signature:(text,k)=>Array.from(Buffer.from(mac(text,k),'hex'))},console});
 vm.runInContext(gate+'\n'+remote+'\n'+bridge,ctx);
 ctx.archivioPonte_=()=>{reads++;return {}};
 ctx.rispostaPonte_=x=>x;
 function request(command,timestamp=now,k=key,nonce=N){
  return {action:'maintenanceNotificationsV1',protocol:P,environment:'TEST',timestamp,nonce,command,signature:mac([P,'TEST',timestamp,nonce,command.action,command.id||'',command.expires||''].join('\n'),k)};
 }
 function call(r){return ctx.notifRemoteCommandTest_(r)}
 const status=()=>JSON.parse(call(request({action:'status'})).payload);
 return {ctx,props,values,request,call,status,advance:n=>now+=n,now:()=>now,reads:()=>reads};
}
test('real dispatcher routes only dedicated maintenance command; signed response binds nonce and timestamp',()=>{
 const f=setup(),r=f.request({action:'status'}),out=f.ctx.doPost({postData:{contents:JSON.stringify(r)}});
 assert.equal(JSON.parse(out.payload).state,'RUNNING_IDLE');
 assert.equal(out.signature,mac([P,'TEST',N,r.timestamp,out.payload].join('\n'),key));
 assert.equal(out.nonce,N);
});
test('missing key, reused portal key, bad signature, wrong environment and tampered command fail before archive',()=>{
 for(const mode of ['missing','reused','bad','prod','tampered','expired','extra']){
  const f=setup(),r=f.request({action:'pause',id:A,expires:f.now()+1000});
  if(mode==='missing')f.values.delete('NOTIF_MAINTENANCE_KEY_TEST');
  if(mode==='reused')f.values.set('NOTIF_MAINTENANCE_KEY_TEST','d'.repeat(64));
  if(mode==='bad')r.signature='0'.repeat(64);
  if(mode==='prod')r.environment='PROD';
  if(mode==='tampered')r.command.id='b'.repeat(32);
  if(mode==='expired')f.advance(61000);
  if(mode==='extra')r.extra=true;
  assert.throws(()=>f.call(r),/non autorizzato/);assert.equal(f.reads(),0);
 }
});
test('persistent replay rejection survives resume and a later pause; sequence and state saved together',()=>{
 const f=setup(),old=f.request({action:'pause',id:A,expires:f.now()+10000});
 assert.equal(JSON.parse(f.call(old).payload).quiescent,true);
 assert.throws(()=>f.call(old),/non autorizzato/);
 f.advance(1);const resume=f.request({action:'resume',id:A});f.call(resume);
 f.advance(1);f.call(f.request({action:'pause',id:'b'.repeat(32),expires:f.now()+10000}));
 assert.throws(()=>f.call(resume),/non autorizzato/);
 assert.equal(f.status().request,'b'.repeat(32));
 assert.equal(JSON.parse(f.values.get('NOTIF_MAINTENANCE_STATE_V1')).lastRemote,f.now());
});
test('remote pause during sending never acknowledges quiescence until full work ends',()=>{
 const f=setup();
 f.ctx.notifMaintenanceRunTest_(f.props,()=>{
  const r=f.call(f.request({action:'pause',id:A,expires:f.now()+10000}));
  assert.equal(JSON.parse(r.payload).state,'DRAINING');
  f.advance(1);assert.throws(()=>f.call(f.request({action:'resume',id:A})),/ancora attiva/);
 });
 assert.equal(f.status().quiescent,true);
 f.advance(1);f.call(f.request({action:'resume',id:A}));assert.equal(f.status().state,'RUNNING_IDLE');
});
