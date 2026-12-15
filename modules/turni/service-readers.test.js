'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const D=require('./domain'),S=require('./service-interval'),R=require('./service-readers');
const read=f=>fs.readFileSync(path.resolve(__dirname,'../..',f),'utf8');
const sourceNames=['PonteArchivioPrivatoTest.gs','PagamentiCentraliPonteTest.gs','ReportPrestazioniPonteTest.gs','RettificheSaldateTest.gs'];
const sources=Object.fromEntries(sourceNames.map(n=>[n,read('backend/'+n)]));
const candidate=R.patch(sources);
const legacy=(id='fixture-1')=>[id,'timestamp','2026-12-15','sara','Fixture','09:00','10:00',1,'Assistenza','',0,0,'','','Approvato','','Area personale TEST','','','','','Non saldato'];
const night=()=>S.extend(D,legacy(),'2026-12-15T22:00+01:00','2026-12-16T06:00+01:00');
function sheet(rows,head,formulas=[]){
 return {getLastColumn:()=>head.length,getLastRow:()=>rows.length+1,
  getRange(r,c,n=1,w=1){return {getDisplayValues:()=>[head.slice(c-1,c-1+w)],getDisplayValue:()=>head[c-1],
   getValues:()=>rows.slice(r-2,r-2+n).map(x=>x.slice(c-1,c-1+w)),
   getFormulas:()=>rows.slice(r-2,r-2+n).map((_,i)=>(formulas[i]||Array(head.length).fill('')).slice(c-1,c-1+w))};}
 };
}
const head=['ID prestazione','Data inserimento','Data servizio','ID persona','Persona','Ora inizio','Ora fine','Ore','Attività','Mezzo','Costo biglietti (€)','Forfait (€)','Compenso ore (€)','Totale (€)','Stato verifica','Segnalazione duplicato','Fonte registrazione','ID utente approvatore','Data approvazione','Note','ID saldo','Stato pagamento'];
const money=v=>Math.round(Number(v)*100);
function context(rows,extended=true){
 const book={getSheetByName:n=>sheets[n]},sheets={
  'Prestazioni':sheet(rows,extended?[...head,...R.headers]:head),
  'Persone':sheet([['sara','Fixture','Assistenza',10,'sì',25,'','']],['ID persona','Nome','Tipo attività','Tariffa oraria (€)','Attivo','Forfait accompagnamento (€)','','']),
  'Pagamenti':sheet([],['ID pagamento','Data pagamento','Persona','Periodo dal','Periodo al','Ore saldate','Totale liquidato (€)','','','Note','Fonte pagamento']),
  'Dettaglio saldi':sheet([],['ID pagamento','ID prestazione','Compenso saldato (€)','Data associazione'])
 };
 const ctx=vm.createContext({book,archivioPonte_:()=>book,controlloDatePonte_:p=>({from:p.from,to:p.to}),dataPonte_:v=>String(v),denaroPonte_:money,
 PropertiesService:{getScriptProperties:()=>({getProperty:()=> 'true'})},notifRegistroPrestazioniTest_:()=>[],dettagliRettificheReportTest_:()=>[],console});
 vm.runInContext(R.runtimeSource(read('modules/turni/domain.js'),read('modules/turni/service-interval.js')),ctx);
 // Execute actual Git implementations, without providing any live credentials.
 for(const n of ['PonteArchivioPrivatoTest.gs','ReportPrestazioniPonteTest.gs','RettificheSaldateTest.gs'])vm.runInContext(candidate.sources[n],ctx);
 const registration=read('backend/RegistrazionePrestazioniPonteTest.gs');
 const start=registration.indexOf('function calcolaCompensoPrestazionePonteTest_('),end=registration.indexOf('/** Configurazione riservata',start);
 vm.runInContext(registration.slice(start,end),ctx);
 // The native source also declares the archive accessor and shared helpers.
 // Replace only its I/O boundary, not the tested calculation functions.
 Object.assign(ctx,{archivioPonte_:()=>book,controlloDatePonte_:p=>({from:p.from,to:p.to}),dataPonte_:v=>String(v),denaroPonte_:money});
 return ctx;
}
const call=(ctx,src)=>JSON.parse(vm.runInContext('JSON.stringify('+src+')',ctx));
test('candidate is separate and non-deployable, exact anchor checks prevent source drift',()=>{
 assert.equal(candidate.deployable,false);assert.equal(candidate.writerAllowed,false);
 for(const n of sourceNames){assert.notEqual(candidate.sources[n],sources[n]);new vm.Script(candidate.sources[n]);}
 assert.throws(()=>R.patch({...sources,'PonteArchivioPrivatoTest.gs':sources['PonteArchivioPrivatoTest.gs'].replace('const a=timeMinutes(start),b=timeMinutes(end);','const a=0,b=1;')}),/READER_ANCHOR_MISMATCH/);
});
test('read adapter preserves old row shape, rejects partial schema and formula-based interval',()=>{
 const old=legacy(),n=night(),h=[...head,...R.headers];
 assert.deepEqual(R.readRows(sheet([[...old,'',''],n],h)),[old,n]);
 assert.deepEqual(R.readRows(sheet([old],head)),[old]);
 assert.throws(()=>R.readRows(sheet([n],[...head,'Inizio servizio ISO'])));
 assert.throws(()=>R.readRows(sheet([n],[...head,'Other','Fine servizio ISO'])));
 const bad=n.slice();bad[23]='';assert.throws(()=>R.readRows(sheet([bad],h)));
 const f=Array(24).fill('');f[22]='=NOW()';assert.throws(()=>R.readRows(sheet([n],h,[f])));
 f[22]='';f[7]='=1';assert.throws(()=>R.readRows(sheet([n],h,[f])));
});
test('actual payment preview uses exact minutes, single forfait and no historic repricing',()=>{
 const n=night(),old=legacy('fixture-2'),ac=S.extend(D,legacy('fixture-3'),'2026-12-16T22:00+01:00','2026-12-17T06:00+01:00');
 Object.assign(ac,{8:'Accompagnamento',9:'Treno',10:5,11:25});
 const ctx=context([n,[...old,'',''],ac]);
 const result=call(ctx,"anteprimaPagamentoPonteTest_({person:'sara',from:'2026-12-15',to:'2026-12-17'})");
 assert.equal(result.items.length,3);assert.equal(result.minutes,1020);
 assert.equal(result.totalCents,12000);assert.equal(result.items[0].minutes,480);assert.equal(result.items[0].workCents,8000);
 assert.equal(result.items[2].workCents,0);assert.equal(result.items[2].forfaitCents,2500);assert.equal(result.items[2].refundCents,500);
});
test('report keeps historical civil minutes and exposes end date and offsets for explicit DST',()=>{
 const n=S.extend(D,legacy(),'2027-10-31T01:30+02:00','2027-10-31T03:30+01:00');
 const old=legacy('old');old[2]='2027-10-31';old[5]='01:30';old[6]='03:30';old[7]=2;
 const ctx=context([n,[...old,'','']]);
 const result=call(ctx,"datiReportPrestazioniPonteTest_({person:'sara',from:'2027-10-31',to:'2027-10-31',filter:'all'})");
 assert.equal(result.rows.length,2);assert.equal(result.totals.minutes,300);
 assert.equal(result.rows[0].minutes,180);assert.equal(result.rows[0].endLocal,'2027-10-31T03:30+01:00');
 assert.equal(result.rows[1].minutes,120);assert.equal(result.rows[1].endLocal,undefined);
 assert.equal(result.totals.approvedDue,5000);
});
test('paid historical rate recovery uses actual explicit duration, rejects tampered hours',()=>{
 const n=night();n[12]=80;n[13]=80;
 const ctx=context([n]);ctx.row=n;
 assert.equal(call(ctx,'rettificaMinutiTest_(row)'),480);
 assert.equal(call(ctx,'rettificaTariffaStoricaTest_(row)'),1000);
 n[7]=7;assert.throws(()=>call(ctx,'rettificaMinutiTest_(row)'),/SERVICE_DURATION_MISMATCH/);
});
