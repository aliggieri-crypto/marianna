const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const gate=fs.readFileSync('backend/ManutenzioneNotificheTest.gs','utf8');
const notifications=fs.readFileSync('backend/NotifichePonteTest.gs','utf8');
const owner='owner@example.invalid',other='delegate@example.invalid',request='a'.repeat(32);
function fixture(){
 const at=Date.UTC(2026,11,14,12),rows=[],sent=[],trace=[],prefs=new Map();
 let held=false,seq=0,quota=100,failSend=false,failFlush=false,failFinal=false;
 const values=new Map([['ADMIN_EMAIL',owner],['ADMIN_EXTRA_EMAILS',other]]);
 const props={getProperty:k=>values.has(k)?values.get(k):null,setProperty:(k,v)=>values.set(k,v)};
 const lock={tryLock(){if(held)return false;held=true;return true;},releaseLock(){assert.ok(held);held=false;}};
 const event=(key,actor='staff@example.invalid',category='prestazioni')=>({key,actor,actorRole:'sara',actorName:'Test',category,title:'Evento '+key,description:'Fixture sintetica',time:at});
 const events=[event('one')];
 const log={getLastRow:()=>rows.length+1,getMaxRows:()=>1000,
  getRange(r,c,n,w){return {setValues(data){
   assert.equal(n,data.length);
   if(c===1){assert.ok(held);assert.equal(r,rows.length+2);assert.equal(w,4);data.forEach(x=>rows.push(Array.from(x)));trace.push('claim');}
   else{assert.equal(c,3);assert.equal(w,2);if(failFinal)throw Error('fixture final write');data.forEach((x,i)=>rows[r-2+i].splice(2,2,...x));trace.push('final');}
  }};}};
 const book={getSheetByName:n=>{assert.equal(n,'Registro invii notifiche');return log;}};
 const context=vm.createContext({
  NOTIF_TEST:{mail:'Registro invii notifiche',prefs:'Preferenze notifiche',actors:['sara'],categories:['prestazioni','pagamenti']},
  Date:class extends Date{constructor(...a){super(...(a.length?a:[at]));}static now(){return at;}},
  PropertiesService:{getScriptProperties:()=>props},Session:{getEffectiveUser:()=>({getEmail:()=>owner})},
  LockService:{getScriptLock:()=>lock},
  Utilities:{getUuid:()=>String(++seq).padStart(32,'0'),formatDate:(_d,_tz,fmt)=>fmt==='HH'?'20':fmt==='yyyy-MM-dd'?'2026-12-14':'14/12/2026 20:00'},
  archivioPonte_:()=>book,adminEmailValidaMulti_:()=>true,adminEmailConsentitaMulti_:()=>true,
  notifRowsTest_:(_b,n)=>n==='Registro invii notifiche'?rows.map(x=>x.slice()):[],
  notifEventsTest_:()=>events.slice(),notifRecipientTest_:(_r,who)=>who,notifTimeTest_:v=>Number(v),
  SpreadsheetApp:{flush(){assert.ok(held);trace.push('flush');if(failFlush)throw Error('fixture flush');}},
  MailApp:{getRemainingDailyQuota:()=>quota,sendEmail(m){
   assert.equal(held,false);assert.equal(context.notifMaintenanceTransitionTest_(props,{action:'status'}).state,'RUNNING_ACTIVE');
   assert.ok(rows.some(x=>x[0]===m.to&&x[2]==='IN_CORSO'));assert.ok(trace.includes('flush'));
   sent.push(m);trace.push('send');if(failSend)throw Error('fixture send uncertainty');
  }},console:{error:()=>{},log:()=>{}}
 });
 vm.runInContext(gate,context);vm.runInContext(notifications,context);
 context.notifPrefsTest_=(_b,who)=>prefs.get(who)||{mode:'immediate',actors:['sara'],categories:['prestazioni','pagamenti']};
 const cmd=(action,extra={})=>context.notifMaintenanceTransitionTest_(props,{action,...extra});
 return {rows,sent,trace,events,event,prefs,cmd,tick:()=>context.inviaNotificheProgrammateTest(),
 pause:()=>cmd('pause',{id:request,expires:at+60000}),resume:()=>cmd('resume',{id:request}),
 failSend:v=>failSend=v,failFlush:v=>failFlush=v,failFinal:v=>failFinal=v,quota:v=>quota=v};
}
test('real notification handler: paused events retained, resume sends once per recipient, repeated ticks do not duplicate',()=>{
 const f=fixture();assert.equal(f.pause().quiescent,true);assert.equal(f.tick().skipped,true);
 assert.equal(f.rows.length,0);assert.equal(f.sent.length,0);f.resume();f.tick();
 assert.equal(f.sent.length,2);assert.equal(f.rows.length,2);assert.ok(f.rows.every(r=>r[2]==='INVIATA'));
 assert.ok(f.sent.every(x=>x.subject==='[Marianna TEST] Evento one'));
 f.tick();assert.equal(f.sent.length,2);assert.equal(f.cmd('status').state,'RUNNING_IDLE');
 assert.ok(f.trace.indexOf('claim')<f.trace.indexOf('flush')&&f.trace.indexOf('flush')<f.trace.indexOf('send'));
});
test('ambiguous send is recorded and never automatically resent',()=>{
 const f=fixture();f.failSend(true);f.tick();assert.equal(f.sent.length,2);assert.ok(f.rows.every(r=>r[2]==='DA_VERIFICARE'));
 f.failSend(false);f.tick();assert.equal(f.sent.length,2);assert.equal(f.rows.length,2);
});
test('failed reservation flush prevents all sends; uncertain claims are not replayed',()=>{
 const f=fixture();f.failFlush(true);assert.throws(()=>f.tick(),/fixture flush/);assert.equal(f.sent.length,0);
 assert.ok(f.rows.every(r=>r[2]==='IN_CORSO'));f.failFlush(false);f.tick();assert.equal(f.sent.length,0);
});
test('failed final log leaves uncertain reservation and blocks replay',()=>{
 const f=fixture();f.failFinal(true);f.tick();assert.equal(f.sent.length,2);assert.ok(f.rows.every(r=>r[2]==='IN_CORSO'));
 f.failFinal(false);f.tick();assert.equal(f.sent.length,2);
});
test('quota exhaustion leaves eligible events pending; disabled preferences exclude without sending',()=>{
 const f=fixture();f.quota(0);f.prefs.set(other,{mode:'off',actors:['sara'],categories:['prestazioni']});f.tick();
 assert.equal(f.sent.length,0);assert.equal(f.rows.length,1);assert.equal(f.rows[0][0],other);assert.equal(f.rows[0][2],'ESCLUSA');
 f.quota(100);f.tick();assert.equal(f.sent.length,1);assert.equal(f.sent[0].to,owner);
});
test('daily digest groups multiple events and excludes own events',()=>{
 const f=fixture();f.events.push(f.event('two'),f.event('own',owner));f.prefs.set(owner,{mode:'daily',actors:['sara'],categories:['prestazioni']});
 f.prefs.set(other,{mode:'off',actors:['sara'],categories:['prestazioni']});f.tick();
 assert.equal(f.sent.length,1);assert.equal(f.sent[0].subject,'[Marianna TEST] Riepilogo notifiche (2)');
 assert.equal(f.rows.filter(r=>r[0]===owner).length,2);f.tick();assert.equal(f.sent.length,1);
});
