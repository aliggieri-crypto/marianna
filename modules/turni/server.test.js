'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const D=require('./domain'),S=require('./server');
const digest=text=>crypto.createHash('sha256').update(text,'utf8').digest('hex');
const now=Date.parse('2026-12-15T07:00:00Z');
const at=h=>D.instant('2026-12-16T'+h+'+01:00');
const create={id:'create',type:'createShift',entityId:'shift-a',personId:'staff-a',start:'2026-12-16T09:30+01:00',end:'2026-12-16T13:00+01:00',mode:'agreed'};
const admin='adminTurniCommandTest',owner='turniCommandTest',staff='staffTurniCommandTest';
const denied={ok:false,code:'ACCESS_DENIED'};
function fixture(){
  let state=D.empty(),roster=['staff-a','staff-b'],time=now,enabled=true,revoked=new Set();
  const stats={verify:0,reads:0,commands:0,recovery:0};
  const identities={admin:{role:'admin',identity:'test-admin@example.invalid'},owner:{role:'owner',identity:'test-owner@example.invalid'},a:{role:'staff',identity:'staff-a'},b:{role:'staff',identity:'staff-b'}};
  const server=S.create({
    repository:{
      execute(actor,command,clock,people){stats.commands++;const r=D.apply(state,actor,command,clock,people);state=r.state;return r;},
      view(actor,people){stats.reads++;return {data:D.view(state,actor,people),writeBlocked:false};},
      inspectRecovery(actor,people){stats.recovery++;assert.equal(actor.role,'admin');return {status:'clean',version:state.version};}
    },
    verify(action,envelope){
      stats.verify++;
      if(!envelope||envelope.action!==action||!identities[envelope.token]||revoked.has(envelope.token))throw Error('private credential detail');
      return {...identities[envelope.token],payload:envelope.payload};
    },
    activeStaff:()=>roster.slice(),clock:()=>time,digest,enabled:()=>enabled
  });
  const call=(action,token,payload={},signedAction=action)=>server.handle(action,{action:signedAction,token,payload});
  return {call,server,stats,state:()=>state,roster:v=>roster=v,clock:v=>time=v,enabled:v=>enabled=v,revoke:v=>revoked.add(v)};
}
test('missing verifier, disabled feature, unknown route and invalid signature fail closed',()=>{
  assert.throws(()=>S.create({}),e=>e.code==='SERVER_NOT_CONFIGURED');
  const f=fixture();
  assert.deepEqual(f.call(admin,'invalid',{command:create}),denied);
  assert.deepEqual(f.call(admin,'admin',{command:create},staff),denied);
  assert.deepEqual(f.call('constructor','admin'),denied);
  f.enabled(false);assert.deepEqual(f.call(admin,'admin',{command:create}),denied);
  assert.equal(f.stats.commands,0);assert.equal(f.stats.reads,0);
});
test('role is bound to signed action, never payload, and manager IDs exclude raw emails',()=>{
  const f=fixture();
  assert.deepEqual(f.call(admin,'a',{command:create}),denied);
  assert.deepEqual(f.call(owner,'admin',{command:create}),denied);
  assert.deepEqual(f.call(staff,'owner',{command:create}),denied);
  assert.equal(f.call(admin,'admin',{command:create,role:'admin'}).code,'INVALID_COMMAND');
  assert.equal(f.call(admin,'admin',{command:{...create,actorId:'staff-b'}}).code,'INVALID_COMMAND_FIELDS');
  assert.equal(f.call(admin,'admin',{command:create}).ok,true);
  assert.match(f.state().journal[0].actorId,/^mgr-[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(f.state()).includes('example.invalid'));
  assert.equal(f.call(owner,'owner',{command:{...create,id:'owner-create',entityId:'shift-b',personId:'staff-b'}}).ok,true);
});
test('staff sees own shifts only and cannot create an agreed shift or another person proposal',()=>{
  const f=fixture();f.call(admin,'admin',{command:create});
  const read=f.call('staffTurniViewTest','a');
  assert.equal(read.ok,true);assert.equal(read.data.shifts.length,1);assert.equal(read.data.journal,undefined);
  assert.equal(f.call('staffTurniViewTest','b').data.shifts.length,0);
  assert.deepEqual(f.call(staff,'a',{command:{...create,id:'new',entityId:'other'}}),denied);
  assert.deepEqual(f.call(staff,'b',{command:{...create,id:'new',entityId:'other',mode:'proposed'}}),denied);
  assert.equal(f.call(staff,'b',{command:{...create,id:'new',entityId:'other',personId:'staff-b',mode:'proposed'}}).ok,true);
});
test('staff clock comes only from server; missing and other-person records have same error',()=>{
  const f=fixture();f.call(admin,'admin',{command:create});
  const punch={id:'punch',type:'clockIn',entityId:'shift-a',expectedRevision:1};
  assert.deepEqual(f.call(staff,'b',{command:punch}),denied);
  assert.deepEqual(f.call(staff,'b',{command:{...punch,entityId:'missing'}}),denied);
  assert.equal(f.call(staff,'a',{command:{...punch,clockAt:at('09:29')}}).code,'INVALID_COMMAND_FIELDS');
  f.clock(at('09:30')+12000);
  assert.equal(f.call(staff,'a',{command:punch}).ok,true);
  assert.equal(f.state().shifts[0].attendance.inAt,at('09:30')+12000);
});
test('each call reauthenticates and reads active roster; revocation blocks read and write',()=>{
  const f=fixture();f.call(admin,'admin',{command:create});
  assert.equal(f.call('staffTurniViewTest','a').ok,true);
  f.roster(['staff-b']);
  assert.deepEqual(f.call('staffTurniViewTest','a'),denied);
  f.roster(['staff-a','staff-b']);f.revoke('a');
  assert.deepEqual(f.call('staffTurniViewTest','a'),denied);
  assert.deepEqual(f.call(staff,'a',{command:{id:'punch',type:'clockIn',entityId:'shift-a',expectedRevision:1}}),denied);
  assert.equal(f.stats.reads,1);
});
test('private performance, notifications, recovery mutation and unknown commands not dispatched',()=>{
  const f=fixture();
  for(const [route,token] of [[admin,'admin'],[owner,'owner'],[staff,'a']]){
    for(const type of ['linkPerformance','voidPerformanceLink','claimNotice','noticeOutcome','recover','unknown']){
      assert.deepEqual(f.call(route,token,{command:{id:'fake',type}}),denied);
    }
  }
  assert.equal(f.stats.commands,0);
  assert.deepEqual(f.call('adminTurniRecoveryTest','owner'),denied);
  assert.deepEqual(f.call('adminTurniRecoveryTest','a'),denied);
  assert.deepEqual(f.call('adminTurniRecoveryTest','admin'),{ok:true,data:{status:'clean',version:0}});
  assert.equal(f.stats.recovery,1);
});
test('strict request shape and 2000-character signed body limit',()=>{
  const f=fixture();
  assert.equal(f.call('staffTurniViewTest','a',{personId:'staff-b'}).code,'INVALID_COMMAND');
  assert.equal(f.call(admin,'admin',{command:{...create,reason:'x'.repeat(2100)}}).code,'INVALID_COMMAND');
  assert.equal(f.stats.commands,0);
});
test('replay of same authorized command not duplicated; changed actor replay denied',()=>{
  const f=fixture();
  assert.equal(f.call(admin,'admin',{command:create}).ok,true);
  assert.equal(f.call(admin,'admin',{command:create}).replayed,true);
  assert.deepEqual(f.call(owner,'owner',{command:create}),denied);
  assert.equal(f.state().shifts.length,1);
});
