'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const D=require('./domain'),I=require('./service-interval'),R=require('./service-readers'),C=require('./service-corrections'),J=require('./service-journal'),P=require('./service-reports'),G=require('./service-guards');
const read=f=>fs.readFileSync(path.resolve(__dirname,'../..',f),'utf8'),backend=n=>read('backend/'+n+'.gs');
const registration=backend('RegistrazionePrestazioniPonteTest');
const sources=R.patch(Object.fromEntries(['PonteArchivioPrivatoTest','PagamentiCentraliPonteTest','ReportPrestazioniPonteTest','RettificheSaldateTest'].map(n=>[n+'.gs',backend(n)])));
const corrections=C.patch(registration,backend('CorrezioniPrestazioniTest'),backend('FlussoCorrezioniPrestazioniTest'));
const j=J.patch(backend('ArchivioCorrezioniPrestazioniTest'),backend('NotificheComuniTest'),sources.sources['RettificheSaldateTest.gs'],corrections.flow);
const reports=P.patch(sources.sources['ReportPrestazioniPonteTest.gs'],backend('Prestazioni'),sources.sources['PonteArchivioPrivatoTest.gs']);
const g=G.patch(registration,reports.staff,reports.centralArchive,backend('ArchivioAdminMultiTest'));
const head=['ID prestazione','Data inserimento','Data servizio','ID persona','Persona','Ora inizio','Ora fine','Ore','Attività','Mezzo','Costo biglietti (€)','Forfait (€)','Compenso ore (€)','Totale (€)','Stato verifica','Segnalazione duplicato','Fonte registrazione','ID utente approvatore','Data approvazione','Note','ID saldo','Stato pagamento'];
const id='11111111-1111-4111-8111-111111111111',next='22222222-2222-4222-8222-222222222222';
const old=()=>[id,'timestamp','2026-12-15','sara','Sara','09:00','10:00',1,'Assistenza','',0,0,'','','Approvato','','Admin manuale TEST','','','','','Non saldato'];
const night=()=>I.extend(D,old(),'2026-12-15T22:00+01:00','2026-12-16T06:00+01:00');
function fixture(rows){
 const mutations=[],auditRows=[],payRows=[],detailRows=[];
 const book={getSheetByName:n=>sheets[n],getName:()=> 'archivio test prestazioni',getId:()=> 'fixture-archive'};
 function sheet(name,rows,head){
  return {getName:()=>name,getParent:()=>book,getLastColumn:()=>head.length,getLastRow:()=>rows.length+1,appendRow:r=>{rows.push(Array.from(r));mutations.push(name);},
   getRange(r,c,n=1,w=1){return {getDisplayValues:()=>[head.slice(c-1,c-1+w)],getDisplayValue:()=>head[c-1],getValues:()=>rows.slice(r-2,r-2+n).map(x=>Array.from({length:w},(_,i)=>x[c-1+i]??'')),getFormulas:()=>rows.slice(r-2,r-2+n).map(()=>Array(w).fill(''))};}};
 }
 const sheets={
  Prestazioni:sheet('Prestazioni',rows,[...head,...R.headers]),
  Persone:sheet('Persone',[['sara','Sara','Assistenza',10,'sì',25,'',''],['sonia','Sonia','Assistenza',10,'sì',25,'','']],['ID persona','Nome','Tipo attività','Tariffa oraria (€)','Attivo','Forfait accompagnamento (€)','','']),
  Audit:sheet('Audit',auditRows,['Data e ora','Operazione','Identità verificata','Ruolo','ID oggetto','Dettaglio']),
  Pagamenti:sheet('Pagamenti',payRows,['ID pagamento','Data pagamento','Persona','Periodo dal','Periodo al','Ore saldate','Totale liquidato (€)','Confermato da','Data conferma','Note','Fonte pagamento']),
  'Dettaglio saldi':sheet('Dettaglio saldi',detailRows,['ID pagamento','ID prestazione','Compenso saldato (€)','Data associazione'])
 };
 let held=false;
 const ctx=vm.createContext({Date:class extends Date{static now(){return Date.parse('2027-01-03T00:00:00Z');}},book,console,Utilities:{formatDate:(v,z,f)=>String(v)},PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},LockService:{getScriptLock:()=>({tryLock(){assert.equal(held,false);held=true;return true;},releaseLock(){held=false;}})},SpreadsheetApp:{flush(){assert.ok(held);}}});
 vm.runInContext(R.runtimeSource(read('modules/turni/domain.js'),read('modules/turni/service-interval.js'))+C.runtimeSource()+J.runtimeSource(),ctx);
 vm.runInContext(j.common,ctx);vm.runInContext(g.registration,ctx);
 Object.assign(ctx,{archivioPonte_:()=>book,controlloDatePonte_:p=>p,dataPonte_:v=>String(v),denaroPonte_:v=>Math.round(Number(v)*100),adminEmailConsentitaMulti_:()=>true,notifRegistroPrestazioniTest_:()=>[]});
 return {ctx,book,rows,mutations,auditRows};
}
function call(ctx,code,vars={}){Object.assign(ctx,vars);return JSON.parse(vm.runInContext('JSON.stringify('+code+')',ctx));}
test('legacy registration and new-schema protections are isolated and source anchors checked',()=>{
 assert.equal(g.deployable,false);assert.equal(g.writerAllowed,false);
 for(const s of [g.registration,g.staff,g.archive,g.admin])new vm.Script(s);
 assert.throws(()=>G.patch(registration.replace('if(same.length!==1||staff','if(false||staff'),reports.staff,reports.centralArchive,backend('ArchivioAdminMultiTest')),/GUARD_ANCHOR_MISMATCH/);
});
test('existing native registrar rejects ordinary service overlapping extended night, accepts adjacent legacy service',()=>{
 const f=fixture([night()]);
 const p={id:next,person:'sara',date:'2026-12-16',start:'05:30',end:'06:30',activity:'Assistenza',mezzo:'',notes:'',ticketCents:0,withForfait:false};
 const run=()=>call(f.ctx,"registraPrestazioneManualePonteTest_(p,'fixture@example.invalid','amministratore')",{p});
 assert.equal(run().conflict,true);assert.equal(f.mutations.length,0);
 p.start='06:00';p.end='07:00';assert.equal(run().duplicate,false);assert.equal(f.rows.length,2);assert.equal(f.rows[1].length,22);
 assert.equal(run().duplicate,true);assert.equal(f.rows.length,2);assert.equal(f.auditRows.length,1);
 p.id=id;p.date='2026-12-15';p.start='22:00';p.end='23:00';
 assert.throws(run,/Identificativo già utilizzato/);
});
test('staff local fallback refuses any extended schema before reading or writing rows',()=>{
 const f=fixture([night()]);
 vm.runInContext(g.staff,f.ctx);
 const id=vm.runInContext('MARIANNA.testSpreadsheetId',f.ctx);
 Object.assign(f.ctx,{identitaLinkPersonale_:()=> 'Sara',PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='SPREADSHEET_ID'?id:k==='STAFF_CENTRAL_WRITES_TEST'?'false':null})},SpreadsheetApp:{openById:()=>({getId:()=>id,getName:()=> 'archivio test prestazioni',getSheetByName:()=>({getLastColumn:()=>24,getRange(){throw Error('must not read or write');}})})}});
 const p={attivita:'Assistenza',data:'2026-12-16',ingresso:'06:00',uscita:'07:00',mezzo:'',note:'',rimborso:''};
 const result=call(f.ctx,"registraPersonaleInterno_('fixture',p,'fixture')",{p});
 assert.equal(result.ok,false);assert.match(result.message,/Registrazione locale non disponibile/);assert.equal(f.mutations.length,0);
});

test('admin balance reader replaces stale preloaded projection and retains actual duration',()=>{
 const f=fixture([night()]);
 const src=g.admin;
 function section(start,end){const a=src.indexOf(start),b=src.indexOf(end,a+1);assert.ok(a>=0&&b>a);return src.slice(a,b);}
 vm.runInContext(section('function isoDate_(value)','function calcoloSchedaPrestazione_')+
 section('function lettureCompensiTest_','function elencoPersoneSaldoTest(')+
 section('function calcolaSaldoTest_','/**\n * Pensioni ricorrenti'),f.ctx);
 Object.assign(f.ctx,{checkAdmin_:()=> 'fixture',SALDI_TEST:{persone:'Persone',pagamenti:'Pagamenti',dettagli:'Dettaglio saldi',centsLimit:100000000},getPrestazioniSheet_:()=>f.book.getSheetByName('Prestazioni'),preloaded:[['Prestazioni|22',[night().slice(0,22)]]]});
 const calculate=()=>call(f.ctx,"calcolaSaldoTest_('sara','2026-12-15','2026-12-16',null,lettureCompensiTest_(getPrestazioniSheet_(),true,null,preloaded))");
 f.ctx.Date=class extends Date{static now(){return Date.parse('2026-12-16T04:59:59Z');}};
 const early=calculate();assert.equal(early.totalHours,0);assert.equal(early.totalCents,0);assert.ok(early.blocked.some(x=>x.reason==='Prestazione non conclusa'));
 f.ctx.Date=class extends Date{static now(){return Date.parse('2026-12-16T05:00:00Z');}};
 const result=calculate();
 assert.equal(result.totalHours,8);assert.equal(result.totalCents,8000);assert.equal(result.items.length,1);assert.equal(result.items[0].endLocal,'2026-12-16T06:00+01:00');
 assert.deepEqual(result.blocked,[]);
});

test('both central decision paths enforce actual end before any mutation',()=>{
 for(const role of ['marianna','amministratore']){
  const n=night();n[14]='In attesa';
  const f=fixture([n]),sh=f.book.getSheetByName('Prestazioni'),get=sh.getRange;
  sh.getRange=(r,c,n=1,w=1)=>{
   const base=get(r,c,n,w);
   const set=values=>{assert.equal(r,2);assert.equal(values.length,n);for(let i=0;i<n;i++)for(let j=0;j<w;j++)f.rows[r-2+i][c-1+j]=values[i][j];f.mutations.push('Prestazioni');};
   return {...base,setValue:v=>set([[v]]),setValues:set};
  };
  vm.runInContext(g.archive,f.ctx);
  Object.assign(f.ctx,{archivioPonte_:()=>f.book,dataPonte_:v=>String(v),correzioniRiservateAdminTest_:()=>new Set()});
  const data=role==='marianna'?{id,expectedStatus:'In attesa',decision:'Approvato'}:{id,status:'Approvato'};
  const run=()=>call(f.ctx,role==='marianna'?"decidiTurnoPonteTest_(data,'fixture@example.invalid')":"aggiornaStatoAdminCentralePonteTest_(data,'fixture@example.invalid')",{data});
  f.ctx.Date=class extends Date{static now(){return Date.parse('2026-12-16T04:59:59Z');}};
  assert.throws(run,/Prestazione non conclusa/);assert.equal(f.mutations.length,0);assert.equal(n[14],'In attesa');
  f.ctx.Date=class extends Date{static now(){return Date.parse('2026-12-16T05:00:00Z');}};
  assert.equal(run().changed,true);assert.equal(n[14],'Approvato');assert.equal(f.auditRows.length,1);assert.equal(f.auditRows[0][3],role);
  assert.equal(n[22],'2026-12-15T22:00+01:00');assert.equal(n[23],'2026-12-16T06:00+01:00');
 }
});

test('home separates unfinished explicit shifts from pending and approved services',()=>{
 const pending=night();pending[14]='In attesa';
 const approved=night();approved[0]=next;approved[14]='Approvato';
 const f=fixture([pending,approved]);
 vm.runInContext(g.archive,f.ctx);
 Object.assign(f.ctx,{archivioPonte_:()=>f.book,dataPonte_:v=>String(v),Utilities:{formatDate:()=> '2026-12-16'},
 auditIndiceTest_:()=>({payments:new Map()}),auditRigheTest_:()=>[],auditPrestazioneTest_:()=>null,
 correzioniRiservateAdminTest_:()=>new Set(),homeDisponibilitaTest_:()=>null});
 const run=()=>call(f.ctx,'homeMariannaPonteTest_({})');
 f.ctx.Date=class extends Date{static now(){return Date.parse('2026-12-16T04:59:59Z');}};
 const early=run();assert.equal(early.futurePending,1);assert.equal(early.futureApproved,1);assert.equal(early.pendingCount,0);
 f.ctx.Date=class extends Date{static now(){return Date.parse('2026-12-16T05:00:00Z');}};
 const done=run();assert.equal(done.futurePending,0);assert.equal(done.futureApproved,0);assert.equal(done.pendingCount,1);
 assert.equal(done.pending[0].compensation.durationMinutes,480);
});
