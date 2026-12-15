'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const D=require('./domain'),R=require('./repository'),P=require('./sheets-port'),V=require('./runtime-probe');
const digest=text=>crypto.createHash('sha256').update(text,'utf8').digest('hex');
const utilities={DigestAlgorithm:{SHA_256:'SHA_256'},Charset:{UTF_8:'UTF-8'},computeDigest(algorithm,text,charset){
  assert.equal(algorithm,'SHA_256');assert.equal(charset,'UTF-8');
  return Array.from(crypto.createHash('sha256').update(text,'utf8').digest(),x=>x>127?x-256:x);
}};
test('runtime probe checks signed byte digest and Europe/Rome time semantics',()=>{
  assert.equal(V.digestFromUtilities(utilities)('è – turno'),digest('è – turno'));
  assert.deepEqual(V.check(D,R,P,utilities),{ok:true,timezone:'Europe/Rome',schemaVersion:1});
  assert.throws(()=>V.check(D,R,P,{...utilities,computeDigest:()=>Array(32).fill(0)}),/TURNI_RUNTIME_DIGEST_MISMATCH/);
  assert.throws(()=>V.digestFromUtilities({}),/TURNI_RUNTIME_UNAVAILABLE/);
});
test('all modules load with shared global context without CommonJS or Google services',()=>{
  const context=vm.createContext({Utilities:utilities});
  for(const name of ['domain.js','repository.js','sheets-port.js','server.js','runtime-probe.js']){
    vm.runInContext(fs.readFileSync(path.join(__dirname,name),'utf8'),context,{filename:name});
  }
  const result=vm.runInContext('JSON.stringify(TurniRuntimeProbe.check(TurniDomain,TurniRepository,TurniSheetsPort,Utilities))',context);
  assert.deepEqual(JSON.parse(result),{ok:true,timezone:'Europe/Rome',schemaVersion:1});
});
test('synthetic codec volume: one thousand shifts plus audit and receipts; one changed record',()=>{
  const state=D.empty();state.version=1000;
  const start=Date.parse('2026-01-01T08:00:00Z');
  for(let i=0;i<1000;i++){
    const id='shift-'+i,operation='operation-'+i;
    state.shifts.push({id,personId:'staff-a',start:start+i*86400000,end:start+i*86400000+14400000,status:'confirmed',revision:1});
    state.journal.push({id:operation,kind:'shiftCreated',entityId:id});
    state.receipts.push({id:operation,actorId:'staff-a',result:{entityId:id}});
  }
  const before=R.encode(state,digest),read=R.decode(before,digest);
  assert.equal(read.shifts.length,1000);assert.equal(read.journal.length,1000);assert.equal(read.receipts.length,1000);
  read.shifts[999].revision++;read.version++;
  const delta=R.diff(before,R.encode(read,digest));
  assert.equal(delta.shifts.upserts.length,1);assert.equal(delta.journal.upserts.length,0);assert.equal(delta.receipts.upserts.length,0);
  assert.equal(delta.shifts.upserts[0].key,'shift-999');
});
