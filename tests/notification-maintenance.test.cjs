const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const gate=fs.readFileSync('backend/ManutenzioneNotificheTest.gs','utf8');
const notifications=fs.readFileSync('backend/NotifichePonteTest.gs','utf8');
const KEY='NOTIF_MAINTENANCE_STATE_V1',A='a'.repeat(32),B='b'.repeat(32);
function fixture(){
 let now=1000000,held=false,busy=false,failWrite=false,failReadback=false,seq=0,active='owner@example.invalid',effective=active,archiveOk=true;
 const values=new Map([['ADMIN_EMAIL',active]]),trace=[];
 const props={getProperty:k=>values.has(k)?values.get(k):null,setProperty(k,v){if(failWrite)throw Error('write failed');values.set(k,failReadback?'{}':v);trace.push('write');}};
 const lock={tryLock(){if(held||busy)return false;held=true;return true;},releaseLock(){assert.ok(held);held=false;}};
 const context=vm.createContext({PropertiesService:{getScriptProperties:()=>props},
  Session:{getActiveUser:()=>({getEmail:()=>active}),getEffectiveUser:()=>({getEmail:()=>effective})},
  LockService:{getScriptLock:()=>lock},Date:class extends Date{static now(){return now;}},
  Utilities:{getUuid:()=>String(++seq).padStart(32,'0')},
  archivioPonte_:()=>{if(!archiveOk)throw Error('not TEST');trace.push('archive');return {};},console});
 vm.runInContext(gate,context);
 const cmd=(action,extra={})=>context.notifMaintenanceTransitionTest_(props,{action,...extra});
 const owner=(action,extra={})=>context.notifMaintenanceOwnerCommandTest_({action,...extra});
 return {context,props,values,trace,cmd,owner,run:fn=>context.notifMaintenanceRunTest_(props,fn),
  begin:()=>context.notifMaintenanceBeginTest_(props),finish:id=>context.notifMaintenanceFinishTest_(props,id),
  pause:(id=A,expires=now+1000)=>cmd('pause',{id,expires}),
  advance:n=>now+=n,now:()=>now,busy:v=>busy=v,failWrite:v=>failWrite=v,failReadback:v=>failReadback=v,
  identity:(a,e)=>{active=a;effective=e;},archiveOk:v=>archiveOk=v,held:()=>held};
}
test('idle pause is quiescent, scheduled ticks skip all work, matching resume restores it',()=>{
 const f=fixture();assert.equal(f.cmd('status').state,'RUNNING_IDLE');
 assert.equal(f.pause().quiescent,true);let work=0;
 for(let i=0;i<30;i++){f.advance(60000);assert.equal(f.run(()=>work++).skipped,true);}
 assert.equal(work,0);assert.equal(f.cmd('status').expired,true);assert.equal(f.cmd('status').state,'PAUSED');
 assert.throws(()=>f.cmd('resume',{id:B}),/non corrispondente/);
 assert.equal(f.cmd('resume',{id:A}).state,'RUNNING_IDLE');f.run(()=>work++);assert.equal(work,1);
});
test('pause during an execution drains through email and final log, never a premature ack',()=>{
 const f=fixture();
 f.run(()=>{
  assert.equal(f.held(),false);assert.equal(f.cmd('status').state,'RUNNING_ACTIVE');
  assert.equal(f.pause().state,'DRAINING');assert.equal(f.cmd('status').quiescent,false);
  assert.throws(()=>f.cmd('resume',{id:A}),/ancora attiva/);
  assert.equal(f.run(()=>assert.fail('duplicate execution')).skipped,true);
  f.trace.push('send');assert.equal(f.cmd('status').quiescent,false);
  f.trace.push('final log');assert.equal(f.cmd('status').quiescent,false);
 });
 assert.equal(f.cmd('status').state,'PAUSED');assert.equal(f.cmd('status').quiescent,true);
 assert.ok(f.trace.indexOf('send')<f.trace.indexOf('final log'));
 f.cmd('resume',{id:A});assert.equal(f.cmd('status').state,'RUNNING_IDLE');
});
test('pause retries are idempotent; another request or expired new command cannot replace it',()=>{
 const f=fixture(),expires=f.now()+1000;f.pause(A,expires);const writes=f.trace.length;
 f.pause(A,expires);assert.equal(f.trace.length,writes);
 assert.throws(()=>f.pause(B,expires),/altra richiesta/);assert.throws(()=>f.pause(A,expires+1),/altra richiesta/);
 f.cmd('resume',{id:A});assert.throws(()=>f.pause(B,f.now()),/Scadenza/);
 assert.throws(()=>f.pause(B,f.now()+1800001),/Scadenza/);
});
test('forced termination and stale active record fail closed without automatic replay',()=>{
 const f=fixture(),run=f.begin();assert.ok(run);f.advance(30*60000);
 assert.equal(f.cmd('status').active.stale,true);assert.equal(f.run(()=>assert.fail('unsafe replay')).skipped,true);
 f.pause();assert.equal(f.cmd('status').quiescent,false);
 assert.throws(()=>f.cmd('resume',{id:A}),/ancora attiva/);
 assert.throws(()=>f.finish(B),/non corrispondente/);
 assert.equal(f.cmd('status').active.id,run);
 // Only a genuinely returning execution clears its own marker.
 f.finish(run);assert.equal(f.cmd('status').quiescent,true);
});
test('ordinary work exception releases its marker; lock contention skips without work',()=>{
 const f=fixture();assert.throws(()=>f.run(()=>{throw Error('synthetic work failure')}),/synthetic work failure/);
 assert.equal(f.cmd('status').state,'RUNNING_IDLE');
 f.busy(true);assert.equal(f.run(()=>assert.fail('lock busy')).skipped,true);assert.throws(()=>f.pause(),/lock occupato/);
 f.busy(false);assert.equal(f.cmd('status').state,'RUNNING_IDLE');
});
test('corrupt property, failed start write and failed readback cannot start email work',()=>{
 for(const bad of ['', '{}','null','{"v":1,"active":null,"pause":{"id":"a","since":1,"expires":2}}']){
  const f=fixture();f.values.set(KEY,bad);assert.throws(()=>f.run(()=>assert.fail('corrupt state')),/non valido/);
 }
 const f=fixture();f.failWrite(true);assert.throws(()=>f.run(()=>assert.fail('write failed')),/write failed/);
 f.failWrite(false);f.failReadback(true);assert.throws(()=>f.run(()=>assert.fail('unconfirmed write')),/non confermato/);
});
test('failed cleanup preserves active marker and blocks future sends',()=>{
 const f=fixture();assert.throws(()=>f.run(()=>{f.failWrite(true);}),/write failed/);
 f.failWrite(false);assert.equal(f.cmd('status').state,'RUNNING_ACTIVE');
 assert.equal(f.run(()=>assert.fail('uncertain cleanup')).skipped,true);
});
test('owner-only TEST control rejects delegate, mismatch and wrong archive before property mutation',()=>{
 const f=fixture();f.identity('delegate@example.invalid','delegate@example.invalid');
 assert.throws(()=>f.owner('pause',{id:A,expires:f.now()+1000}),/proprietario/);
 f.identity('owner@example.invalid','delegate@example.invalid');assert.throws(()=>f.owner('status'),/proprietario/);
 f.identity('owner@example.invalid','owner@example.invalid');f.archiveOk(false);assert.throws(()=>f.owner('status'),/not TEST/);
 f.archiveOk(true);assert.equal(f.owner('pause',{id:A,expires:f.now()+1000}).quiescent,true);
});
test('actual TEST handler retains name, checks owner and encloses entire original send routine',()=>{
 const f=fixture();vm.runInContext(notifications,f.context);
 let calls=0;f.context.inviaNotificheCorpoTest_=()=>{
  calls++;assert.equal(f.cmd('status').state,'RUNNING_ACTIVE');f.pause();assert.equal(f.cmd('status').state,'DRAINING');
 };
 f.context.inviaNotificheProgrammateTest();assert.equal(calls,1);assert.equal(f.cmd('status').quiescent,true);
 f.context.inviaNotificheProgrammateTest();assert.equal(calls,1);
 f.cmd('resume',{id:A});f.identity('owner@example.invalid','delegate@example.invalid');assert.throws(()=>f.context.inviaNotificheProgrammateTest(),/non autorizzata/);
 assert.equal(calls,1);
 assert.match(notifications,/newTrigger\('inviaNotificheProgrammateTest'\)/);
 assert.match(notifications,/function inviaNotificheCorpoTest_\(\)[\s\S]*MailApp\.sendEmail[\s\S]*setValues\(b\.rows\.map/);
});
