'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const D=require('./domain'),R=require('./repository'),P=require('./sheets-port');
const digest=text=>crypto.createHash('sha256').update(text,'utf8').digest('hex');
const copy=x=>JSON.parse(JSON.stringify(x));
const title='Marianna – archivio test prestazioni (non usare per dati reali)';
const archiveId='synthetic-test-archive';
const roster=['staff-a','staff-b'],admin={role:'admin',id:'admin-a'},a={role:'staff',id:'staff-a'},b={role:'staff',id:'staff-b'};
const now=Date.parse('2026-12-15T07:00:00Z'),at=h=>D.instant('2026-12-16T'+h+'+01:00');
const create={id:'create',type:'createShift',entityId:'shift-a',personId:a.id,start:'2026-12-16T09:30+01:00',end:'2026-12-16T13:00+01:00',mode:'agreed'};
const punch={id:'punch',type:'clockIn',entityId:'shift-a',expectedRevision:1};
const err=(fn,code)=>assert.throws(fn,e=>e.code===code);
function fixture(){
  const initial=P.initialRows(R,D,digest);
  const ids=Object.fromEntries(Object.keys(initial).map((n,i)=>[n,100+i]));
  let data=Object.fromEntries(Object.entries(initial).map(([k,v])=>[k,copy(v)]));
  data.legacy=[['Prestazioni'],['synthetic legacy data']];
  let held=false,allowed=true,lockBusy=false,bookTitle=title,zone='Europe/Rome',bookId=archiveId,mode='ok',faultCall=2;
  const formulaCells=new Set();
  const stats={batches:[],locks:0,releases:0,flushes:0};
  const sheet=(key)=>({
    getSheetId:()=>ids[key],
    getLastColumn:()=>Math.max(...data[key].map(r=>r.length)),
    getLastRow:()=>data[key].length,
    getRange(row,col,n,w){
      assert.ok(held);
      return {
        getValues:()=>Array.from({length:n},(_,i)=>Array.from({length:w},(_,j)=>data[key][row-1+i]?.[col-1+j]??'')),
        getFormulas:()=>Array.from({length:n},(_,i)=>Array.from({length:w},(_,j)=>formulaCells.has([key,row-1+i,col-1+j].join(':'))?'=1+1':''))
      };
    }
  });
  const services={
    LockService:{getScriptLock:()=>({tryLock(){
      if(lockBusy)return false;
      assert.equal(held,false);held=true;stats.locks++;return true;
    },hasLock:()=>held,releaseLock(){assert.equal(held,true);held=false;stats.releases++;}})},
    SpreadsheetApp:{openById(id){
      assert.ok(held);assert.equal(id,archiveId);
      return {getId:()=>bookId,getName:()=>bookTitle,getSpreadsheetTimeZone:()=>zone,
        getSheetByName(name){const key=Object.keys(P.names).find(k=>P.names[k]===name);return key&&data[key]?sheet(key):null;}};
    },flush(){assert.ok(held);stats.flushes++;}},
    Sheets:{Spreadsheets:{batchUpdate(body,id){
      assert.ok(held);assert.equal(id,archiveId);
      const call=stats.batches.push(copy(body));
      if(mode==='before'&&call===faultCall)throw Error('transport before write');
      const next=copy(data);
      for(const request of body.requests){
        const op=request.updateCells||request.appendCells;
        assert.ok(op);assert.equal(op.fields,'userEnteredValue');
        const key=Object.keys(ids).find(k=>ids[k]===(op.start?.sheetId??op.sheetId));
        assert.ok(key);assert.notEqual(key,'legacy');
        const decode=row=>row.values.map(c=>{
          const v=c.userEnteredValue;
          assert.equal(Object.keys(v).length,1);
          assert.ok('stringValue' in v||'numberValue' in v);
          return v.stringValue??v.numberValue;
        });
        if(request.appendCells)next[key].push(...op.rows.map(decode));
        else op.rows.forEach((row,i)=>{
          const index=op.start.rowIndex+i;
          next[key][index]??=[];
          decode(row).forEach((value,j)=>{next[key][index][op.start.columnIndex+j]=value;});
        });
      }
      data=next;
      if(mode==='after'&&call===faultCall)throw Error('transport after write');
      return {};
    }}}
  };
  const config={environment:'TEST',archiveId,archiveTitle:title,sheetIds:{...ids},assertWriter:()=>allowed};
  const port=(over={})=>P.create(R,services,{...config,...over},digest);
  return {port,repo:()=>R.create(D,port(),digest),stats,config,services,
    data:()=>copy(data),alter:fn=>fn(data),formula:key=>formulaCells.add(key),
    allow:v=>allowed=v,busy:v=>lockBusy=v,title:v=>bookTitle=v,zone:v=>zone=v,identity:v=>bookId=v,
    fault:(v,n=2)=>{mode=v;faultCall=n;}};
}
test('initial six tables are separate and have valid empty digest',()=>{
  const f=fixture(),p=f.port();
  assert.equal(Object.keys(P.names).length,6);
  assert.deepEqual(p.exclusive(()=>R.decode(p.load(),digest)),{...D.empty(),notificationLedger:[]});
  assert.equal(f.stats.batches.length,0);
});
test('single central lock; denied lock or unauthorized writer cannot access storage',()=>{
  const f=fixture(),p=f.port();
  err(()=>p.load(),'CENTRAL_LOCK_REQUIRED');
  err(()=>p.exclusive(()=>p.exclusive(()=>{})),'NESTED_CENTRAL_LOCK');
  f.busy(true);err(()=>p.exclusive(()=>{}),'CENTRAL_LOCK_BUSY');
  f.busy(false);f.allow(false);err(()=>f.repo().view(admin,roster),'CENTRAL_WRITER_NOT_AUTHORIZED');
  assert.equal(f.stats.batches.length,0);assert.equal(f.stats.locks,f.stats.releases);
});
test('TEST archive, title, timezone, and sheet binding are mandatory',()=>{
  const f=fixture();
  err(()=>f.port({environment:'PROD'}),'ARCHIVE_NOT_AUTHORIZED');
  err(()=>f.port({archiveTitle:'wrong'}),'ARCHIVE_NOT_AUTHORIZED');
  f.identity('other');err(()=>f.repo().view(admin,roster),'ARCHIVE_NOT_AUTHORIZED');f.identity(archiveId);
  f.title('other');err(()=>f.repo().view(admin,roster),'ARCHIVE_NOT_AUTHORIZED');f.title(title);
  f.zone('UTC');err(()=>f.repo().view(admin,roster),'ARCHIVE_NOT_AUTHORIZED');f.zone('Europe/Rome');
  const bad={...f.config.sheetIds,meta:999};
  const p=f.port({sheetIds:bad});err(()=>p.exclusive(()=>p.load()),'INVALID_SHEET_BINDING');
  assert.equal(f.stats.batches.length,0);
});

test('schema mismatch, missing sheet, formulas and corruption stop before writes',()=>{
  const f=fixture();f.alter(x=>x.shifts[0][0]='wrong');
  err(()=>f.repo().execute(admin,create,now,roster),'INVALID_SHEET_SCHEMA');
  f.alter(x=>x.shifts[0][0]='Chiave');f.formula('shifts:0:0');
  err(()=>f.repo().execute(admin,create,now,roster),'FORMULA_IN_STORAGE');
  const g=fixture();g.alter(x=>delete x.shifts);
  err(()=>g.repo().view(admin,roster),'INVALID_SHEET_BINDING');
  const h=fixture();h.alter(x=>x.meta[1][2]='0'.repeat(64));
  err(()=>h.repo().execute(admin,create,now,roster),'STORAGE_DIGEST_MISMATCH');
  assert.equal(f.stats.batches.length+g.stats.batches.length+h.stats.batches.length,0);
});
test('begin, atomic records plus marker, finish; no legacy writes and no replay duplication',()=>{
  const f=fixture(),r=f.repo(),legacy=f.data().legacy;
  assert.equal(r.execute(admin,create,now,roster).replayed,false);
  assert.equal(f.stats.batches.length,3);
  assert.equal(f.stats.batches[0].requests.length,1);
  assert.equal(f.stats.batches[1].requests.length,4);
  const d=f.data();assert.equal(d.meta[1][1],1);assert.equal(d.meta[1][3],'create');assert.equal(d.meta[1][4],'');
  assert.deepEqual(d.legacy,legacy);
  assert.equal(f.repo().execute(admin,create,now,roster).replayed,true);
  assert.equal(f.stats.batches.length,3);
  assert.equal(r.view(a,roster).data.shifts.length,1);assert.equal(r.view(b,roster).data.shifts.length,0);
  assert.equal(r.view(a,roster).data.receipts,undefined);
});
test('update existing row by stable key, append history; physical row order not identity',()=>{
  const f=fixture(),r=f.repo();
  r.execute(admin,create,now,roster);
  r.execute(admin,{...create,id:'other',entityId:'shift-b',personId:b.id},now,roster);
  f.alter(x=>{[x.shifts[1],x.shifts[2]]=[x.shifts[2],x.shifts[1]];});
  r.execute(a,punch,at('09:30'),roster);
  const rows=f.data().shifts;
  assert.equal(rows[1][0],'shift-b');assert.equal(rows[2][0],'shift-a');
  assert.equal(JSON.parse(rows[2][2]).attendance.inAt,at('09:30'));
  assert.equal(f.data().journal.length,4);
  assert.equal(f.stats.batches[7].requests.filter(x=>x.updateCells).length,2);
});
test('staff denied before any mutation; literal formula-like reason stays stringValue',()=>{
  const f=fixture(),r=f.repo();
  err(()=>r.execute(b,create,now,roster),'FORBIDDEN');assert.equal(f.stats.batches.length,0);
  r.execute(admin,create,now,roster);
  r.execute(a,{id:'imp',type:'reportImpediment',entityId:'shift-a',expectedRevision:1,reason:'=1+1'},now,roster);
  assert.equal(JSON.parse(f.data().shifts[1][2]).impediment.reason,'=1+1');
  assert.ok(JSON.stringify(f.stats.batches).includes('stringValue'));
  assert.ok(!JSON.stringify(f.stats.batches).includes('formulaValue'));
});
test('lost commit response reconciled without resubmitting batch',()=>{
  const f=fixture();f.fault('after');
  const r=f.repo().execute(admin,create,now,roster);
  assert.equal(r.recovered,true);assert.equal(f.stats.batches.length,3);
  assert.equal(f.data().meta[1][4],'');
  assert.equal(f.repo().execute(admin,create,now,roster).replayed,true);
  assert.equal(f.stats.batches.length,3);
});
test('uncertain commit with old snapshot blocks mutation across fresh port instances',()=>{
  const f=fixture();f.fault('before');
  err(()=>f.repo().execute(admin,create,now,roster),'STORAGE_RECONCILIATION_REQUIRED');
  assert.equal(f.data().meta[1][1],0);assert.ok(f.data().meta[1][4]);
  assert.equal(f.repo().view(admin,roster).writeBlocked,true);
  assert.equal(f.repo().recover().status,'reviewRequired');
  err(()=>f.repo().execute(admin,create,now,roster),'STORAGE_RECONCILIATION_REQUIRED');
  assert.equal(f.stats.batches.length,2);
});
test('lost begin response never reaches commit, even if intent was stored',()=>{
  const f=fixture();f.fault('after',1);
  assert.throws(()=>f.repo().execute(admin,create,now,roster),/transport after write/);
  assert.equal(f.stats.batches.length,1);assert.equal(f.data().meta[1][1],0);
  assert.equal(f.repo().recover().status,'reviewRequired');
});
test('lost finish response does not duplicate already committed operation',()=>{
  const f=fixture();f.fault('after',3);
  assert.throws(()=>f.repo().execute(admin,create,now,roster),/transport after write/);
  assert.equal(f.data().meta[1][1],1);assert.equal(f.data().meta[1][4],'');
  assert.equal(f.repo().execute(admin,create,now,roster).replayed,true);
  assert.equal(f.stats.batches.length,3);
});
test('changed baseline and intent mismatch rejected before batch',()=>{
  const f=fixture(),p=f.port(),image=f.repo().view(admin,roster);
  assert.equal(image.data.version,0);
  p.exclusive(()=>{
    const s=p.load(),next=D.apply(D.empty(),admin,create,now,roster).state,encoded=R.encode(next,digest);
    const intent={operationId:'create',fromVersion:s.version,fromDigest:s.digest,toVersion:encoded.version,toDigest:encoded.digest};
    err(()=>p.begin({...intent,fromVersion:1}),'STALE_STORAGE_BASELINE');
    p.begin(intent);
    err(()=>p.commit({...intent,operationId:'other'},R.diff(s,encoded)),'STORAGE_INTENT_MISMATCH');
    err(()=>p.finish(intent),'STORAGE_COMMIT_UNVERIFIED');
  });
  assert.equal(f.stats.batches.length,1);
});

const cfg={reminderMinutes:60,graceMinutes:30,activeFrom:now},admins=[admin.id];
const link={id:'link',type:'linkPerformance',entityId:'shift-a',expectedRevision:1,performanceId:'perf-a'};
const evidence=({shiftId,personId,performanceId})=>({id:performanceId,shiftId,personId,status:'registered'});
test('internal verified performance is persisted; ordinary execute cannot forge evidence',()=>{
  const f=fixture(),r=f.repo();r.execute(admin,create,now,roster);
  err(()=>r.execute(a,link,at('13:00'),roster),'VERIFIED_PERFORMANCE_REQUIRED');
  let reads=0;
  err(()=>r.recordPerformance(b,link,at('13:00'),roster,()=>{reads++;return {}; }),'FORBIDDEN');
  assert.equal(reads,0);
  err(()=>r.recordPerformance(a,link,at('13:00'),roster,()=>({id:'perf-a',shiftId:'other',personId:a.id,status:'registered'})),'INVALID_PERFORMANCE_EVIDENCE');
  assert.equal(f.stats.batches.length,3);
  const out=r.recordPerformance(a,link,at('13:00'),roster,evidence);
  assert.equal(out.replayed,false);assert.equal(r.view(a,roster).data.shifts[0].attendance.status,'registered');
  assert.equal(f.repo().recordPerformance(a,link,at('13:00'),roster,evidence).replayed,true);
  assert.equal(f.stats.batches.length,6);
  assert.equal(r.planNotifications(at('13:30'),cfg,admins,roster).reviews.length,0);
});
test('notification claim and outcome persist per channel; replay gives no delivery permit',()=>{
  const f=fixture(),r=f.repo();r.execute(admin,create,now,roster);
  const time=at('13:30'),key=r.planNotifications(time,cfg,admins,roster).candidates[0].key;
  const first=r.claimNotice(1,key,time,cfg,admins,roster);
  assert.equal(first.deliveryAllowed,true);assert.equal(first.notice.key,key);
  const replay=f.repo().claimNotice(1,key,time,cfg,admins,roster);
  assert.equal(replay.deliveryAllowed,false);assert.equal(replay.notice,null);assert.equal(replay.replayed,true);
  const result=r.noticeOutcome(2,key,'sent',time+1);
  assert.equal(result.replayed,false);
  assert.equal(f.repo().noticeOutcome(3,key,'sent',time+2).replayed,true);
  assert.equal(f.data().notificationLedger.length,2);
  assert.equal(JSON.parse(f.data().notificationLedger[1][2]).status,'sent');
  assert.equal(f.stats.batches.length,9);
  assert.equal(r.view(a,roster).data.notificationLedger,undefined);
});
test('lost notification claim response does not authorize delivery even after exact reconciliation',()=>{
  const f=fixture(),r=f.repo();r.execute(admin,create,now,roster);
  const time=at('13:30'),key=r.planNotifications(time,cfg,admins,roster).candidates[0].key;
  f.fault('after',5);
  const recovered=r.claimNotice(1,key,time,cfg,admins,roster);
  assert.equal(recovered.deliveryAllowed,false);assert.equal(recovered.recovered,true);
  assert.equal(recovered.notice,null);
  assert.equal(f.repo().claimNotice(2,key,time,cfg,admins,roster).deliveryAllowed,false);
  assert.equal(f.stats.batches.length,6);
});
test('uncertain storage disables internal notification planning and all new mutations',()=>{
  const f=fixture();f.fault('before');
  err(()=>f.repo().execute(admin,create,now,roster),'STORAGE_RECONCILIATION_REQUIRED');
  err(()=>f.repo().planNotifications(at('13:30'),cfg,admins,roster),'STORAGE_RECONCILIATION_REQUIRED');
  err(()=>f.repo().recordPerformance(a,link,at('13:30'),roster,evidence),'STORAGE_RECONCILIATION_REQUIRED');
  assert.equal(f.stats.batches.length,2);
});

test('oversized batch fails in preflight before writing intent',()=>{
  const f=fixture(),p=f.port();
  p.exclusive(()=>{
    const before=p.load(),next=D.empty();next.version=1;
    // synthetic large records: within cell limit individually, not batch limit
    next.shifts=Array.from({length:16},(_,i)=>({id:'large-'+i,notes:'x'.repeat(39000)}));
    const after=R.encode(next,digest),changes=R.diff(before,after);
    const intent={operationId:'large',fromVersion:0,fromDigest:before.digest,toVersion:1,toDigest:after.digest};
    err(()=>p.preflight(intent,changes),'STORAGE_BATCH_TOO_LARGE');
    assert.equal(p.pending(),null);
  });
  assert.equal(f.stats.batches.length,0);
});
test('capacity preflight is invoked before durable intent by repository',()=>{
  const f=fixture(),port=f.port();
  const wrapped={...port,preflight(){throw Object.assign(Error('limit'),{code:'STORAGE_CAPACITY_EXCEEDED'});}};
  err(()=>R.create(D,wrapped,digest).execute(admin,create,now,roster),'STORAGE_CAPACITY_EXCEEDED');
  assert.equal(f.stats.batches.length,0);
  assert.equal(f.data().meta[1][4],'');
});
test('notification plan returns version bound to same locked snapshot',()=>{
  const f=fixture(),r=f.repo();r.execute(admin,create,now,roster);
  const time=at('13:30'),plan=r.planNotifications(time,cfg,admins,roster);
  assert.equal(plan.version,1);
  assert.equal(r.claimNotice(plan.version,plan.candidates[0].key,time,cfg,admins,roster).deliveryAllowed,true);
  assert.equal(r.planNotifications(time,cfg,admins,roster).version,2);
});
test('recovery diagnostic only for manager, no private intent data or automatic clear',()=>{
  const f=fixture();f.fault('before');
  const r=f.repo();
  err(()=>r.execute(admin,create,now,roster),'STORAGE_RECONCILIATION_REQUIRED');
  err(()=>r.inspectRecovery(a,roster),'FORBIDDEN');
  assert.deepEqual(r.inspectRecovery(admin,roster),{status:'baselineObserved',version:0,writeBlocked:true,operatorReviewRequired:true});
  assert.equal(f.stats.batches.length,2);assert.ok(f.data().meta[1][4]);
});
test('recovery inspection identifies exact committed marker without clearing it',()=>{
  const f=fixture();f.fault('before',3);
  assert.throws(()=>f.repo().execute(admin,create,now,roster),/transport before write/);
  const r=f.repo();
  assert.deepEqual(r.inspectRecovery(admin,roster),{status:'commitObserved',version:1,writeBlocked:true,operatorReviewRequired:false});
  assert.ok(f.data().meta[1][4]);assert.equal(f.stats.batches.length,3);
  f.fault('ok');assert.equal(r.recover().status,'committed');
  assert.deepEqual(r.inspectRecovery(admin,roster),{status:'clean',version:1});
});

test('bell snapshot accepts only an already held lock, never acquires it or writes',()=>{
 const f=fixture(),p=f.port(),lock=f.services.LockService.getScriptLock();
 err(()=>p.readForBell(lock),'CENTRAL_LOCK_REQUIRED');
 assert.equal(lock.tryLock(),true);
 try{
  assert.deepEqual(p.readForBell(lock),{...D.empty(),notificationLedger:[]});
  assert.equal(f.stats.locks,1);assert.equal(f.stats.batches.length,0);
  f.allow(false);err(()=>p.readForBell(lock),'CENTRAL_WRITER_NOT_AUTHORIZED');f.allow(true);
  f.alter(x=>x.meta[1][4]=JSON.stringify({operationId:'fixture',fromVersion:0,toVersion:1,fromDigest:'a'.repeat(64),toDigest:'b'.repeat(64)}));
  err(()=>p.readForBell(lock),'STORAGE_RECONCILIATION_REQUIRED');
 }finally{lock.releaseLock();}
 assert.equal(f.stats.releases,1);assert.equal(f.stats.batches.length,0);
});
