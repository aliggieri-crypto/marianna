const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('backend/Admin.html','utf8');
test('all inline admin scripts parse as JavaScript',()=>{
 const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
 assert.ok(scripts.length>1);for(const [,script] of scripts)new vm.Script(script);
});
function setup(){
 let day='2026-12-12',minutes=0;const fields=new Map(),calls=[];
 const $=id=>{if(!fields.has(id))fields.set(id,{value:id.toLowerCase().endsWith('dal')?'2026-12-01':'2026-12-12',textContent:'',disabled:false,replaceChildren(){},addEventListener(){}});return fields.get(id)};
 const c=vm.createContext({$: $,monteToday:()=>day,Date:{now:()=>minutes*60000},clearTimeout(){},setTimeout(){return 1},statusSaldo(){},movInvalidate(){},saldoPreview:null,saldoSequence:0,saldoWriting:false});
 const a=html.indexOf('const visteEconomicheAdmin_='),b=html.indexOf('let rows=[],busy=false;',a);
 assert.ok(a>=0&&b>a);vm.runInContext(html.slice(a,b),c);
 const run=s=>vm.runInContext(s,c);c.record=name=>calls.push(name);
 return {run,calls,fields,$,time:m=>minutes=m,day:d=>day=d};
}
test('economic navigation uses confirmed DOM and deduplicates reads for every economic view',()=>{
 const s=setup();
 for(const name of ['quadro','budget','liquidita','spese','pensioni','monte']){
  const n=JSON.stringify(name),key='filtriVistaEconomicaAdmin_(visteEconomicheAdmin_['+n+']).key';
  s.run('adminEconomicNavigate_('+n+',()=>record('+n+'))');assert.equal(s.calls.at(-1),name);
  s.run('statoVisteEconomicheAdmin_['+n+'].pending={key:'+key+',day:monteToday()}');
  const count=s.calls.length;s.run('adminEconomicNavigate_('+n+',()=>record('+n+'))');assert.equal(s.calls.length,count);
  s.run('Object.assign(statoVisteEconomicheAdmin_['+n+'],{pending:null,confirmed:true,key:'+key+',day:monteToday()})');
  for(const m of [1,5,15,30]){s.time(m);s.run('adminEconomicNavigate_('+n+',()=>record('+n+'))');assert.equal(s.calls.length,count);}
  s.run('invalidaVistaEconomicaAdmin_('+n+')');s.run('adminEconomicNavigate_('+n+',()=>record('+n+'))');assert.equal(s.calls.length,count+1);
 }
});
test('session reads expire only on changed day, filters, failure or write epoch',()=>{
 const s=setup();for(const name of ['prestazioni','movimenti','pressione','audit']){
  const n=JSON.stringify(name);
  s.run('var ticket=adminReadStart_('+n+',adminReadKey_(["a"]))');
  assert.equal(s.run('adminCanReuse_('+n+',adminReadKey_(["a"]))'),true);
  assert.equal(s.run('adminReadFinish_('+n+',ticket,true)'),true);
  for(const m of [1,5,15,30]){s.time(m);assert.equal(s.run('adminCanReuse_('+n+',adminReadKey_(["a"]))'),true);}
  assert.equal(s.run('adminCanReuse_('+n+',adminReadKey_(["b"]))'),false);
  s.day('2026-12-13');assert.equal(s.run('adminCanReuse_('+n+',adminReadKey_(["a"]))'),false);s.day('2026-12-12');
  s.run('adminInvalidateSession_()');assert.equal(s.run('adminReadFinish_('+n+',ticket,true)'),false);
  s.run('ticket=adminReadStart_('+n+',adminReadKey_(["a"]))');assert.equal(s.run('adminReadFinish_('+n+',ticket,false)'),false);
  assert.equal(s.run('adminCanReuse_('+n+',adminReadKey_(["a"]))'),false);
 }
});
test('approval preflight refuses changed, missing and duplicate records',()=>{
 const c=vm.createContext({});const a=html.indexOf('function adminEqualPrestazioneData_('),b=html.indexOf('function setBusy(',a);vm.runInContext(html.slice(a,b),c);
 const p={id:'a',status:'In attesa',paid:'Non saldato',compensation:{totalCents:100}};
 const eq=(rows)=>c.adminSamePrestazione_({test:true,rows},p);
 assert.equal(eq([p]),true);assert.equal(eq([]),false);assert.equal(eq([p,p]),false);assert.equal(eq([{...p,status:'Approvato'}]),false);assert.equal(eq([{...p,compensation:{totalCents:200}}]),false);
 assert.match(html,/await adminFreshRead_\('getPrestazioniTest'\)/);
});
test('manual refresh remains unconditional; payment preview and read epochs invalidate on writes',()=>{
 for(const [id,fn] of [['quadroAggiorna','quadroLoad'],['budgetAdminAggiorna','budgetAdminLoad'],['ecoAggiorna','ecoLoad'],['liqAggiorna','liqLoad'],['penCalcola','penLoad'],['movRefresh','movLoad'],['reload','load'],['auditRefresh','auditLoad']])assert.ok(html.includes("$('#"+id+"').addEventListener('click',"+fn+")"));
 assert.match(html,/adminReadEpoch_\+\+;adminSessionReads_\.clear\(\);saldoPreview=null;\+\+saldoSequence/);
 assert.match(html,/scrittureVisteEconomicheAdmin_\+\+;\s+adminInvalidateSession_\(\)/);
 assert.match(html,/scrittureVisteEconomicheAdmin_--;\s+adminInvalidateSession_\(\)/);
 assert.match(html,/if\(tab==='pressione'\)\{if\(!pressBusy&&!adminCanReuse_/);
});

test('approval preflight ignores serialization key order but not actual data changes',()=>{
 const c=vm.createContext({});const a=html.indexOf('function adminEqualPrestazioneData_('),b=html.indexOf('function setBusy(',a);assert.ok(a>=0&&b>a);vm.runInContext(html.slice(a,b),c);
 const p={id:'synthetic-1',person:'Collaboratrice test',date:'2026-01-01',start:'09:30',end:'11:30',activity:'Pulizie',status:'In attesa',paid:'Non saldato',note:'',compensation:{durationMinutes:120,rateCents:1000,totalCents:2000,breakdownValid:true},trace:{registration:{name:'Test',at:'2026-01-01'},decision:null,payment:null}};
 const reordered={trace:{payment:null,decision:null,registration:{at:'2026-01-01',name:'Test'}},compensation:{breakdownValid:true,totalCents:2000,rateCents:1000,durationMinutes:120},note:'',paid:'Non saldato',status:'In attesa',activity:'Pulizie',end:'11:30',start:'09:30',date:'2026-01-01',person:'Collaboratrice test',id:'synthetic-1'};
 const eq=(rows,test=true)=>c.adminSamePrestazione_({test,rows},p);
 assert.notEqual(JSON.stringify(p),JSON.stringify(reordered));assert.equal(eq([reordered]),true);
 for(const field of ['date','start','end','activity','status','paid','note','person'])assert.equal(eq([{...reordered,[field]:'changed'}]),false,field);
 for(const field of ['durationMinutes','rateCents','totalCents','breakdownValid'])assert.equal(eq([{...reordered,compensation:{...reordered.compensation,[field]:null}}]),false,field);
 assert.equal(eq([{...reordered,trace:{...reordered.trace,decision:{name:'Admin'}}}]),false);
 assert.equal(eq([{...reordered,compensation:{...reordered.compensation,totalCents:'2000'}}]),false);
 const missing={...reordered};delete missing.note;assert.equal(eq([missing]),false);
 assert.equal(eq([{...reordered,unknown:true}]),false);assert.equal(eq([reordered,reordered]),false);assert.equal(eq([],true),false);assert.equal(eq([reordered],false),false);
 assert.equal(c.adminEqualPrestazioneData_([1,2],[2,1]),false);assert.equal(c.adminEqualPrestazioneData_([1,2],{0:1,1:2}),false);
});

test('approval flow calls write exactly once for equal reordered data, never for changed data or invalidated epoch',async()=>{
 const p={id:'synthetic-1',person:'Collaboratrice test',date:'2026-01-01',status:'In attesa',paid:'Non saldato',compensation:{totalCents:2000,breakdownValid:true}};
 const fresh={compensation:{breakdownValid:true,totalCents:2000},paid:'Non saldato',status:'In attesa',date:p.date,person:p.person,id:p.id};
 for(const scenario of ['equal','changed','epoch','duplicate']){
  const writes=[],feedback=[];
  const c=vm.createContext({busy:false,scrittureVisteEconomicheAdmin_:0,adminReadEpoch_:0,descrizioneCompensoScheda:()=>({valid:true,total:'test'}),confermaInterna_:async()=>true,setBusy:()=>{},shiftCardStatus_:(_p,msg)=>feedback.push(msg),adminReadForget_:()=>{},load:()=>{},scritturaEconomicaAdmin_:(_success,_failure,invoke)=>invoke({aggiornaStatoTest:(...args)=>writes.push(args)})});
  c.adminFreshRead_=async()=>{if(scenario==='epoch')c.adminReadEpoch_++;return {test:true,rows:scenario==='duplicate'?[fresh,fresh]:[{...fresh,...(scenario==='changed'?{status:'Rifiutato'}:{})}]};};
  const a=html.indexOf('function adminEqualPrestazioneData_('),b=html.indexOf('function setBusy(',a),d=html.indexOf('async function changeState(',b),e=html.indexOf("$('#reload').addEventListener",d);
  assert.ok(a>=0&&b>a&&d>b&&e>d);vm.runInContext(html.slice(a,b)+html.slice(d,e),c);
  await c.changeState(p,'Approvato');
  assert.deepEqual(writes,scenario==='equal'?[[p.id,'Approvato']]:[]);
  if(scenario!=='equal')assert.ok(feedback.some(s=>s.includes('Dati cambiati')));
 }
});
