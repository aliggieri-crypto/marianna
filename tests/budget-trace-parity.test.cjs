// Offline comparison of exact DEV and last published hotfix source.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const hot='9589f37b6990cd649cdd20a173b5f44bf6875485';
const dev=fs.readFileSync('backend/ArchivioAdminMultiTest.gs','utf8');
const reference=execFileSync('git',['show',hot+':promotion-candidate/central/ArchivioAdminMultiTest.gs'],{encoding:'utf8'});
const start='function budgetAdminCompletoTest_(from,to,trace){';
const end='/** Lettura dei compensi per le sole anteprime:';
function budgetSource(s){
 const a=s.indexOf(start),b=s.indexOf(end,a);
 assert.ok(a>=0&&b>a);return s.slice(a,b).trim();
}
function dispatchLine(s){
 const m=s.match(/^case 'budgetAdminCompletoTest':[^\n]+$/m);
 assert.ok(m);return m[0];
}
function fixture(s){
 let reads=0,uuid=0,logs=[];
 const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
 const ctx=vm.createContext({
  Utilities:{getUuid(){uuid++;return '00000000-0000-4000-8000-000000000001';}},
  budgetTraceMeasureTest_:(trace,phase,fn)=>{logs.push([trace,phase]);return fn();},
  validDateSaldoTest_:validDate,
  budgetMensilePonteTest_:({from,to})=>{reads++;return {test:true,from,to,asOf:'2026-02-15',months:[{month:'2026-01',budgetBasis:'planned',budgetBaseCents:10000,outgoingCents:1000},{month:'2026-02',budgetBasis:'planned',budgetBaseCents:20000,outgoingCents:2000}]}},
  getPrestazioniSheet_:()=>({}),lettureCompensiTest_:()=>{reads++;return {};},
  elencoPersoneSaldoTest:()=>[{id:'sara'},{id:'sonia'}],
  calcolaSaldoTest_:id=>id==='sara'?{person:'Sara',items:[{date:'2026-01-03',cents:1000},{date:'2026-02-03',cents:2000}],blocked:[],totalCents:3000}:{person:'Sonia',items:[{date:'2026-02-04',cents:500}],blocked:[{date:'2026-02-05'}],totalCents:500}
 });
 // Execute the unmodified calculation and the exact operation-specific
 // dispatcher branch. Other accounting reads are synthetic fixture functions.
 vm.runInContext(budgetSource(s)+'\nfunction dispatch(args){switch("budgetAdminCompletoTest"){'+dispatchLine(s)+'}}',ctx);
 return {call:args=>JSON.parse(JSON.stringify(ctx.dispatch(args))),reads:()=>reads,uuid:()=>uuid,logs};
}
const args=['2026-01-01','2026-02-28','b-00000000'];
test('budget calculation differs only by optional trace compatibility',()=>{
 assert.equal(budgetSource(reference).replace("  if(trace===undefined)trace='b-'+Utilities.getUuid().toLowerCase();\n",""),budgetSource(dev));
});
test('three-argument callers retain identical monthly calculations and outstanding compensation',()=>{
 const a=fixture(dev),b=fixture(reference),x=a.call(args),y=b.call(args);
 assert.deepEqual(x,y);assert.equal(x.outstandingAll.totalCents,3500);
 assert.equal(x.months[0].projectedNetCents,8000);assert.equal(x.months[1].projectedNetCents,14500);
 assert.equal(x.months[1].projectionBlockedCount,1);assert.deepEqual(a.logs,b.logs);
 assert.equal(a.reads(),2);assert.equal(b.reads(),2);
});
test('reference accepts older two-argument client; DEV requires diagnostic trace',()=>{
 const a=fixture(dev),b=fixture(reference),c=fixture(reference);
 assert.throws(()=>a.call(args.slice(0,2)),/Parametri non validi/);assert.equal(a.reads(),0);
 assert.deepEqual(b.call(args.slice(0,2)),c.call(args));
 assert.equal(b.uuid(),1);assert.equal(c.uuid(),0);
 assert.ok(b.logs.every(([trace])=>trace==='b-00000000-0000-4000-8000-000000000001'));
});
test('invalid arguments, malformed trace and invalid periods fail before accounting reads',()=>{
 for(const s of [dev,reference]){
  for(const a of [[],[args[0]],[...args,'extra'],[args[0],args[1],'bad'],['2026-02-30',args[1],args[2]],[args[1],args[0],args[2]],['2020-01-01',args[1],args[2]]]){
   const f=fixture(s);assert.throws(()=>f.call(a));assert.equal(f.reads(),0);
  }
 }
});
test('actual full dispatcher rejects unauthorized identity and wrong PROD environment before accounting reads',()=>{
 for(const [s,env,allowed] of [[dev,'DEV',false],[reference,'PROD',false],[reference,'DEV',true]]){
  const c=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='ENVIRONMENT'?env:null})},adminEmailConsentitaMulti_:()=>allowed});
  vm.runInContext(s,c);assert.throws(()=>c.eseguiArchivioAdminMultiTest_({operation:'budgetAdminCompletoTest',args},'unauthorized@example.invalid'),/Accesso non autorizzato/);
 }
});
