'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const D=require('./domain'),R=require('./repository');
const digest=text=>crypto.createHash('sha256').update(text,'utf8').digest('hex');
const copy=x=>JSON.parse(JSON.stringify(x));
const roster=['staff-a','staff-b'],admin={role:'admin',id:'admin-a'},a={role:'staff',id:'staff-a'},b={role:'staff',id:'staff-b'};
const now=Date.parse('2026-12-15T07:00:00Z'),at=h=>D.instant('2026-12-16T'+h+'+01:00');
const create={id:'create',type:'createShift',entityId:'shift-a',personId:a.id,start:'2026-12-16T09:30+01:00',end:'2026-12-16T13:00+01:00',mode:'agreed'};
const punch={id:'punch',type:'clockIn',entityId:'shift-a',expectedRevision:1};
const err=(fn,code)=>assert.throws(fn,e=>e.code===code);
function fixture(){
  let image={...R.encode(D.empty(),digest),lastCommit:null},intent=null,locked=false,mode='ok';
  const stats={commits:0,begins:0,finishes:0};
  const port={
    exclusive(fn){assert.equal(locked,false);locked=true;try{return fn();}finally{locked=false;}},
    load(){assert.equal(locked,true);return copy(image);},
    pending(){assert.equal(locked,true);return copy(intent);},
    begin(p){assert.equal(locked,true);assert.equal(intent,null);stats.begins++;intent=copy(p);return mode!=='beginLost';},
    commit(p,changes){
      assert.equal(locked,true);assert.deepEqual(p,intent);stats.commits++;
      assert.equal(image.version,p.fromVersion);assert.equal(image.digest,p.fromDigest);
      if(mode==='before')throw Error('transport before write');
      const next=copy(image);
      for(const n of R.names){
        const map=new Map(next.tables[n].map(x=>[x.key,x]));
        for(const row of changes[n].upserts)map.set(row.key,copy(row));
        for(const key of changes[n].deletes)map.delete(key);
        next.tables[n]=[...map.values()];
      }
      Object.assign(next,{version:p.toVersion,digest:p.toDigest,lastCommit:p.operationId});
      R.decode(next,digest);
      image=next;
      if(mode==='after')throw Error('lost response after commit');
      if(mode==='corrupt')image.tables.shifts[0].payload='{}';
      return true;
    },
    finish(p){
      assert.equal(locked,true);assert.deepEqual(p,intent);stats.finishes++;
      if(mode==='finishLost')return false;
      intent=null;return true;
    }
  };
  return {port,stats,mode:x=>mode=x,snapshot:()=>copy(image),intent:()=>copy(intent),repository:()=>R.create(D,port,digest)};
}
test('storage round trip with separate record tables, exact hash, stable identities',()=>{
  const s=D.apply(D.empty(),admin,create,now,roster).state;
  const encoded=R.encode(s,digest),decoded=R.decode(encoded,digest);
  assert.deepEqual(decoded,{...s,notificationLedger:[]});
  assert.equal(encoded.tables.shifts[0].key,'shift-a');
  assert.equal(encoded.tables.receipts[0].key,'create');
  assert.equal(encoded.digest,R.encode(decoded,digest).digest);
});
test('physical row order may differ, logical ordinal must remain unique and contiguous',()=>{
  const one=D.apply(D.empty(),admin,create,now,roster).state;
  const two=D.apply(one,admin,{...create,id:'create-b',entityId:'shift-b',personId:b.id},now,roster).state;
  const image=R.encode(two,digest);image.tables.shifts.reverse();
  assert.deepEqual(R.decode(image,digest).shifts,two.shifts);
  image.tables.shifts[0].ordinal=0;
  err(()=>R.decode(image,digest),'INVALID_STORAGE_ROW');
});
test('digest detects unexpected payload or version change; duplicate records rejected',()=>{
  const s=D.apply(D.empty(),admin,create,now,roster).state;
  const image=R.encode(s,digest);image.version++;
  err(()=>R.decode(image,digest),'STORAGE_DIGEST_MISMATCH');
  const broken=R.encode(s,digest);broken.tables.shifts[0].payload='{}';
  err(()=>R.decode(broken,digest),'INVALID_STORAGE_KEY');
  err(()=>R.encode({...s,shifts:[s.shifts[0],s.shifts[0]]},digest),'DUPLICATE_STORAGE_KEY');
});
test('oversized records fail before intent or transport; no truncation',()=>{
  const s=D.apply(D.empty(),admin,create,now,roster).state;
  s.shifts[0].extra='x'.repeat(40001);
  err(()=>R.encode(s,digest),'STORAGE_RECORD_TOO_LARGE');
});
test('delta upserts only changed rows, history cannot be altered or removed',()=>{
  const one=D.apply(D.empty(),admin,create,now,roster).state;
  const two=D.apply(one,a,punch,at('09:30'),roster).state;
  const before=R.encode(one,digest),after=R.encode(two,digest),d=R.diff(before,after);
  assert.equal(d.shifts.upserts.length,1);assert.equal(d.requests.upserts.length,0);
  assert.equal(d.journal.upserts.length,1);assert.equal(d.receipts.upserts.length,1);
  const tampered=copy(two);tampered.journal[0].kind='changed';
  err(()=>R.diff(before,R.encode(tampered,digest)),'IMMUTABLE_HISTORY_CHANGED');
  const deleted=copy(two);deleted.shifts=[];
  err(()=>R.diff(before,R.encode(deleted,digest)),'STORAGE_DELETION_FORBIDDEN');
});
test('normal transaction and replay across new service instance do not duplicate records',()=>{
  const f=fixture(),r=f.repository();
  const first=r.execute(admin,create,now,roster);assert.equal(first.replayed,false);
  assert.equal(f.snapshot().version,1);assert.equal(f.intent(),null);
  const replay=f.repository().execute(admin,create,now,roster);
  assert.equal(replay.replayed,true);assert.equal(f.stats.commits,1);
  const next=r.execute(a,punch,at('09:30'),roster);assert.equal(next.replayed,false);
  assert.equal(f.snapshot().version,2);assert.equal(f.stats.commits,2);
  assert.equal(r.view(a,roster).data.shifts[0].attendance.status,'clockedIn');
  assert.equal(r.view(b,roster).data.shifts.length,0);
  assert.equal(r.view(a,roster).data.receipts,undefined);
});
test('invalid role, stale revision, or conflicting replay never starts a storage write',()=>{
  const f=fixture(),r=f.repository();
  err(()=>r.execute(b,create,now,roster),'FORBIDDEN');assert.equal(f.stats.begins,0);
  r.execute(admin,create,now,roster);
  err(()=>r.execute(a,{...punch,expectedRevision:99},at('09:30'),roster),'STALE_REVISION');
  err(()=>r.execute(admin,{...create,end:'2026-12-16T14:00+01:00'},now,roster),'COMMAND_ID_CONFLICT');
  assert.equal(f.stats.begins,1);
});
test('lost response after exact commit is reconciled, no second mutation',()=>{
  const f=fixture(),r=f.repository();f.mode('after');
  const result=r.execute(admin,create,now,roster);
  assert.equal(result.recovered,true);assert.equal(f.stats.commits,1);
  assert.equal(f.intent(),null);assert.equal(f.snapshot().lastCommit,'create');
  assert.equal(f.repository().execute(admin,create,now,roster).replayed,true);
  assert.equal(f.stats.commits,1);
});
test('uncertain write before commit leaves durable gate across service restarts',()=>{
  const f=fixture(),r=f.repository();f.mode('before');
  err(()=>r.execute(admin,create,now,roster),'STORAGE_RECONCILIATION_REQUIRED');
  assert.equal(f.snapshot().version,0);assert.equal(f.stats.commits,1);
  assert.equal(f.intent().operationId,'create');
  const restarted=f.repository();f.mode('ok');
  assert.equal(restarted.recover().status,'reviewRequired');
  assert.equal(restarted.view(admin,roster).writeBlocked,true);
  err(()=>restarted.execute(admin,create,now,roster),'STORAGE_RECONCILIATION_REQUIRED');
  assert.equal(f.stats.commits,1);
});
test('lost intent acknowledgement never invokes data commit',()=>{
  const f=fixture();f.mode('beginLost');
  err(()=>f.repository().execute(admin,create,now,roster),'STORAGE_INTENT_UNCONFIRMED');
  assert.equal(f.stats.commits,0);assert.equal(f.snapshot().version,0);
  assert.equal(f.repository().recover().status,'reviewRequired');
});
test('committed state with uncleared intent recovers without repeating commit',()=>{
  const f=fixture();f.mode('finishLost');
  err(()=>f.repository().execute(admin,create,now,roster),'STORAGE_FINISH_UNCONFIRMED');
  assert.equal(f.snapshot().version,1);assert.equal(f.stats.commits,1);
  f.mode('ok');
  const replay=f.repository().execute(admin,create,now,roster);
  assert.equal(replay.recovered,true);assert.equal(replay.replayed,true);
  assert.equal(f.stats.commits,1);assert.equal(f.intent(),null);
});
test('corrupt readback blocks completion and leaves intent; no success or retry',()=>{
  const f=fixture();f.mode('corrupt');
  err(()=>f.repository().execute(admin,create,now,roster),'INVALID_STORAGE_KEY');
  assert.ok(f.intent());assert.equal(f.stats.commits,1);
  err(()=>f.repository().execute(admin,create,now,roster),'INVALID_STORAGE_KEY');
  assert.equal(f.stats.commits,1);
});
