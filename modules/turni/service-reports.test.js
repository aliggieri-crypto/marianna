'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const D=require('./domain'),I=require('./service-interval'),R=require('./service-readers'),J=require('./service-journal'),C=require('./service-corrections'),P=require('./service-reports');
const read=f=>fs.readFileSync(path.resolve(__dirname,'../..',f),'utf8'),backend=n=>read('backend/'+n+'.gs');
const names=['PonteArchivioPrivatoTest','PagamentiCentraliPonteTest','ReportPrestazioniPonteTest','RettificheSaldateTest'];
const r=R.patch(Object.fromEntries(names.map(n=>[n+'.gs',backend(n)])));
const c=C.patch(backend('RegistrazionePrestazioniPonteTest'),backend('CorrezioniPrestazioniTest'),backend('FlussoCorrezioniPrestazioniTest'));
const j=J.patch(backend('ArchivioCorrezioniPrestazioniTest'),backend('NotificheComuniTest'),r.sources['RettificheSaldateTest.gs'],c.flow);
const p=P.patch(r.sources['ReportPrestazioniPonteTest.gs'],backend('Prestazioni'),r.sources['PonteArchivioPrivatoTest.gs']);
const head=['ID prestazione','Data inserimento','Data servizio','ID persona','Persona','Ora inizio','Ora fine','Ore','Attività','Mezzo','Costo biglietti (€)','Forfait (€)','Compenso ore (€)','Totale (€)','Stato verifica','Segnalazione duplicato','Fonte registrazione','ID utente approvatore','Data approvazione','Note','ID saldo','Stato pagamento'];
const id='11111111-1111-4111-8111-111111111111',payId='mpay-22222222-2222-4222-8222-222222222222';
const old=(id='old',person='sara')=>[id,'timestamp','2026-12-15',person,person==='sara'?'Sara':'Sonia','09:00','10:00',1,'Assistenza','',0,0,'','','Approvato','','Area personale TEST','','','','','Non saldato'];
const night=()=>I.extend(D,old(id),'2026-12-15T22:00+01:00','2026-12-16T06:00+01:00');
function sheet(rows,head){
 return {getLastColumn:()=>head.length,getLastRow:()=>rows.length+1,
  getRange(r,c,n=1,w=1){return {getDisplayValues:()=>[head.slice(c-1,c-1+w)],getDisplayValue:()=>head[c-1],getValues:()=>rows.slice(r-2,r-2+n).map(x=>x.slice(c-1,c-1+w)),getFormulas:()=>rows.slice(r-2,r-2+n).map(()=>Array(w).fill(''))};}
 };
}
function context(role,rows,{payments=[],details=[],plans=[],today='2026-12-20'}={}){
 const book={getSheetByName:n=>sheets[n]},sheets={
  Prestazioni:sheet(rows,[...head,...R.headers]),
  Persone:sheet([['sara','Sara','Assistenza',10,'sì',25,'',''],['sonia','Sonia','Assistenza',10,'sì',25,'','']],['ID persona','Nome','Tipo attività','Tariffa oraria (€)','Attivo','Forfait accompagnamento (€)','','']),
  Pagamenti:sheet(payments,['ID pagamento','Data pagamento','Persona','Periodo dal','Periodo al','Ore saldate','Totale liquidato (€)','Confermato da','Data conferma','Note','Fonte pagamento']),
  'Dettaglio saldi':sheet(details,['ID pagamento','ID prestazione','Compenso saldato (€)','Data associazione']),
  'Monte ore assistenti':sheet([['sara','2026-01-01',1200,'timestamp','fixture'],['sonia','2026-01-01',1200,'timestamp','fixture']],['ID persona','Decorrenza','Minuti settimanali','Data registrazione','Registrato da'])
 };
 const ctx=vm.createContext({Date:class extends Date{static now(){return Date.parse('2027-01-03T00:00:00Z');}},book,console,Utilities:{formatDate:(v,z,f)=>f==='yyyy-MM-dd'?today:String(v)}});
 vm.runInContext(R.runtimeSource(read('modules/turni/domain.js'),read('modules/turni/service-interval.js'))+J.runtimeSource()+P.runtimeSource(),ctx);
 vm.runInContext(j.common,ctx);
 if(role==='staff')vm.runInContext(p.staff,ctx);
 else{vm.runInContext(p.centralArchive,ctx);vm.runInContext(p.centralReport,ctx);const reg=backend('RegistrazionePrestazioniPonteTest'),a=reg.indexOf('function calcolaCompensoPrestazionePonteTest_('),b=reg.indexOf('/** Configurazione riservata',a);vm.runInContext(reg.slice(a,b),ctx);}
 Object.assign(ctx,{archivioPonte_:()=>book,archivioPersonaleTest_:()=>book,controlloDatePonte_:v=>({from:v.from,to:v.to}),dataPonte_:v=>String(v),denaroPonte_:v=>Math.round(Number(v)*100),notifRegistroPrestazioniTest_:()=>plans,identitaLinkPersonale_:()=> 'sara'});
 return ctx;
}
function call(ctx,code,vars={}){Object.assign(ctx,vars);return JSON.parse(vm.runInContext('JSON.stringify('+code+')',ctx));}
test('report candidates remain isolated and preserve exact source anchors',()=>{
 assert.equal(p.deployable,false);assert.equal(p.writerAllowed,false);
 for(const s of [p.staff,p.centralReport,p.centralArchive])new vm.Script(s);
 assert.throws(()=>P.patch(r.sources['ReportPrestazioniPonteTest.gs'].replace('const original=sh.getLastRow()>1?','const original=false?'),backend('Prestazioni'),r.sources['PonteArchivioPrivatoTest.gs']),/REPORT_ANCHOR_MISMATCH/);
});
test('central and staff reports expose same explicit interval, preserve historical hours, no other staff records',()=>{
 const rows=[night(),[...old(),'',''],[...old('other','sonia'),'','']];
 for(const role of ['central','staff']){
  const ctx=context(role,rows);
  const input={person:'sara',from:'2026-12-15',to:'2026-12-16',filter:'all'};
  const report=call(ctx,'datiReportPrestazioniPonteTest_(input)',{input});
  assert.equal(report.rows.length,2);assert.equal(report.totals.minutes,540);assert.equal(report.totals.approvedDue,9000);
  assert.equal(report.rows[1].endDate,'2026-12-16');assert.equal(report.rows[0].endLocal,undefined);
  const text=call(ctx,'testoReportPrestazioniPonteTest_(report)',{report}).body;
  assert.match(text,/15\/12\/2026 22:00 \(UTC\+01:00\) – 16\/12\/2026 06:00 \(UTC\+01:00\)/);
  assert.match(text,/15\/12\/2026 09:00–10:00/);
  const html=call(ctx,'htmlReportPrestazioniPonteTest_(report)',{report});
  assert.match(html,/16\/12\/2026 06:00 \(UTC\+01:00\)/);
  assert.doesNotMatch(text,/Sonia/);
  if(role==='staff'){
   const cached=call(ctx,'datiReportPrestazioniPonteTest_(input,letturaRiepilogoPersonale_(book),[])',{input});
   assert.deepEqual(cached,report);
  }
 }
});
test('monte ore uses chronological minutes and skips a future end date in both copies',()=>{
 for(const role of ['central','staff']){
  const rows=[night(),[...old(),'','']];
  let ctx=context(role,rows,{today:'2026-12-16'});
  const input={person:'sara',from:'2026-12-14',to:'2026-12-20'};
  let result=call(ctx,'leggiMonteOrePonteTest_(input)',{input}).people[0];
  assert.equal(result.total.actual,540);assert.equal(result.total.approved,540);
  ctx=context(role,rows,{today:'2026-12-15'});
  result=call(ctx,'leggiMonteOrePonteTest_(input)',{input}).people[0];
  assert.equal(result.total.actual,60);
 }
});
test('payment history retains paid cents, displays actual end and duration, staff cached reader preserves extension',()=>{
 const n=night();Object.assign(n,{12:80,13:80,20:payId,21:'Saldato'});
 const rows=[n],payments=[[payId,'2026-12-16','sara','2026-12-15','2026-12-15',8,80,'fixture','timestamp','CONFERMATO_TEST','Contanti']],details=[[payId,id,80,'timestamp']];
 for(const role of ['central','staff']){
  const ctx=context(role,rows,{payments,details});
  const input={person:'sara',from:'2026-12-16',to:'2026-12-16',source:'all'};
  if(role==='central')ctx.auditRecordTest_=()=>null;
  const h=call(ctx,'storicoPagamentiPonteTest_(input)',{input});
  assert.equal(h.entries.length,1);assert.equal(h.totalCents,8000);assert.equal(h.entries[0].breakdownValid,true);
  const item=h.entries[0].items[0];assert.equal(item.minutes,480);assert.equal(item.cents,8000);assert.equal(item.endLocal,'2026-12-16T06:00+01:00');
  if(role==='staff'){
   assert.deepEqual(call(ctx,'storicoPagamentiPonteTest_(input,letturaRiepilogoPersonale_(book),[])',{input}),h);
   const detail=call(ctx,'dettaglioPagamentoPersonale_(payment)',{payment:h.entries[0]});
   assert.equal(detail.breakdownValid,true);assert.equal(detail.cents,8000);
   assert.equal(detail.items.length,1);assert.equal(detail.items[0].minutes,480);
   assert.equal(detail.items[0].startLocal,'2026-12-15T22:00+01:00');
   assert.equal(detail.items[0].endLocal,'2026-12-16T06:00+01:00');
   assert.equal(detail.items[0].endDate,'2026-12-16');
   const legacy={...h.entries[0],items:h.entries[0].items.map(({startLocal,endLocal,endDate,...i})=>i)};
   const oldDetail=call(ctx,'dettaglioPagamentoPersonale_(payment)',{payment:legacy});
   assert.equal(oldDetail.items[0].startLocal,undefined);assert.equal(oldDetail.items[0].cents,8000);
  }
 }
});

test('approved start-day attribution: month, week and configuration boundary, both portal copies',()=>{
 for(const [start,end,day,next] of [
  ['2026-12-31T22:00+01:00','2027-01-01T06:00+01:00','2026-12-31','2027-01-01'],
  ['2026-12-20T22:00+01:00','2026-12-21T06:00+01:00','2026-12-20','2026-12-21']
 ]){
  const n=I.extend(D,old(id),start,end);
  for(const role of ['central','staff']){
   const ctx=context(role,[n],{today:'2027-01-02'});
   for(const [date,expected] of [[day,480],[next,0]]){
    const input={person:'sara',from:date,to:date,filter:'all'};
    const report=call(ctx,'datiReportPrestazioniPonteTest_(input)',{input});
    assert.equal(report.rows.length,expected?1:0);
    assert.equal(report.totals.minutes,expected);
    assert.equal(report.totals.approvedDue,expected?8000:0);
    const m={person:'sara',from:date,to:date};
    const monte=call(ctx,'leggiMonteOrePonteTest_(m)',{m}).people[0];
    assert.equal(monte.total.actual,expected);
   }
   const m={person:'sara',from:day,to:next};
   const monte=call(ctx,'leggiMonteOrePonteTest_(m)',{m}).people[0];
   assert.equal(monte.total.actual,480);
   if(day==='2026-12-20')assert.deepEqual(monte.weeks.map(w=>w.actual),[480,0]);
   // A change in weekly target on the end date does not move worked minutes.
   const rows=[{id,person:'sara',date:day,activity:'Assistenza',state:'Approvato',minutes:480,endDate:next}];
   const history=[{from:day,minutes:700},{from:next,minutes:1400}];
   const result=call(ctx,'monteCalcola_("sara",m.from,m.to,"2027-01-02",history,rows)',{m,history,rows});
   assert.equal(result.total.expected,300);
   assert.equal(result.total.actual,480);
  }
 }
});

test('monte ore excludes an explicit interval until its exact end instant',()=>{
 for(const role of ['central','staff']){
  const ctx=context(role,[night()],{today:'2026-12-16'});
  const input={person:'sara',from:'2026-12-15',to:'2026-12-16'};
  for(const [now,expected] of [['2026-12-16T04:59:59Z',0],['2026-12-16T05:00:00Z',480]]){
   ctx.Date=class extends Date{static now(){return Date.parse(now);}};
   assert.equal(call(ctx,'leggiMonteOrePonteTest_(input)',{input}).people[0].total.actual,expected);
  }
 }
});

test('report and monte ore reconcile elapsed minutes at both Rome daylight saving transitions',()=>{
 for(const [start,end,day,minutes,cents] of [
  ['2026-03-29T01:30+01:00','2026-03-29T03:30+02:00','2026-03-29',60,1000],
  ['2026-10-25T02:30+02:00','2026-10-25T02:30+01:00','2026-10-25',60,1000],
  ['2026-10-24T22:00+02:00','2026-10-25T06:00+01:00','2026-10-24',540,9000]
 ]){
  const n=I.extend(D,old(id),start,end);
  for(const role of ['central','staff']){
   const ctx=context(role,[n]);
   const input={person:'sara',from:day,to:day,filter:'all'};
   const report=call(ctx,'datiReportPrestazioniPonteTest_(input)',{input});
   assert.equal(report.rows.length,1);assert.equal(report.totals.minutes,minutes);
   assert.equal(report.totals.approvedDue,cents);
   const m={person:'sara',from:day,to:day};
   assert.equal(call(ctx,'leggiMonteOrePonteTest_(m)',{m}).people[0].total.actual,minutes);
   const text=call(ctx,'testoReportPrestazioniPonteTest_(report)',{report}).body;
   assert.ok(text.includes('(UTC'+start.slice(-6)+')'));
   assert.ok(text.includes('(UTC'+end.slice(-6)+')'));
  }
 }
});
