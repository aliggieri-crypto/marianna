'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const W=require('./service-writer');
const D=require('./domain'),I=require('./service-interval'),R=require('./service-readers'),C=require('./service-corrections'),J=require('./service-journal'),P=require('./service-reports'),G=require('./service-guards');
const read=f=>fs.readFileSync(path.resolve(__dirname,'../..',f),'utf8'),backend=n=>read('backend/'+n+'.gs');
const registration=backend('RegistrazionePrestazioniPonteTest');
const sources=R.patch(Object.fromEntries(['PonteArchivioPrivatoTest','PagamentiCentraliPonteTest','ReportPrestazioniPonteTest','RettificheSaldateTest'].map(n=>[n+'.gs',backend(n)])));
const corrections=C.patch(registration,backend('CorrezioniPrestazioniTest'),backend('FlussoCorrezioniPrestazioniTest'));
const j=J.patch(backend('ArchivioCorrezioniPrestazioniTest'),backend('NotificheComuniTest'),sources.sources['RettificheSaldateTest.gs'],corrections.flow);
const reports=P.patch(sources.sources['ReportPrestazioniPonteTest.gs'],backend('Prestazioni'),sources.sources['PonteArchivioPrivatoTest.gs']);
const g=G.patch(registration,reports.staff,reports.centralArchive,backend('ArchivioAdminMultiTest'));
const guarded=g.registration.replace('function registraPrestazioneManualePonteTest_(p,email,role){','function registraPrestazioneManualePonteTest_(p,email,role,turniGuard){').replace("    if(staff&&props.getProperty('STAFF_CENTRAL_WRITES_TEST')!=='true')throw Error('Registrazione centrale non disponibile.');","    if(turniGuard!==undefined&&(typeof turniGuard!=='function'||turniGuard(lock)!==true))throw Error('Registrazione turno non disponibile.');\n    if(staff&&props.getProperty('STAFF_CENTRAL_WRITES_TEST')!=='true')throw Error('Registrazione centrale non disponibile.');");
const writer=W.patch(guarded);
const head=['ID prestazione','Data inserimento','Data servizio','ID persona','Persona','Ora inizio','Ora fine','Ore','Attività','Mezzo','Costo biglietti (€)','Forfait (€)','Compenso ore (€)','Totale (€)','Stato verifica','Segnalazione duplicato','Fonte registrazione','ID utente approvatore','Data approvazione','Note','ID saldo','Stato pagamento'];
const id='11111111-1111-4111-8111-111111111111',next='22222222-2222-4222-8222-222222222222';
const old=()=>[id,'timestamp','2026-12-15','sara','Sara','09:00','10:00',1,'Assistenza','',0,0,'','','Approvato','','Admin manuale TEST','','','','','Non saldato'];
const night=()=>I.extend(D,old(),'2026-12-15T22:00+01:00','2026-12-16T06:00+01:00');
function fixture(rows){
 const mutations=[],auditRows=[],payRows=[],detailRows=[];
 const book={getSheetByName:n=>sheets[n],getName:()=> 'Marianna – archivio test prestazioni (non usare per dati reali)',getId:()=> 'fixture-archive',getSpreadsheetTimeZone:()=> 'Europe/Rome'};
 function sheet(name,rows,head){
  return {getSheetId:()=>name==='Prestazioni'?1:name==='Audit'?2:3,getName:()=>name,getParent:()=>book,getLastColumn:()=>head.length,getLastRow:()=>rows.length+1,appendRow:r=>{rows.push(Array.from(r));mutations.push(name);},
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
 const ctx=vm.createContext({book,console,Utilities:{formatDate:(v,z,f)=>String(v)},PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},LockService:{getScriptLock:()=>({tryLock(){assert.equal(held,false);held=true;return true;},releaseLock(){held=false;}})},SpreadsheetApp:{flush(){assert.ok(held);}}});
 vm.runInContext(R.runtimeSource(read('modules/turni/domain.js'),read('modules/turni/service-interval.js'))+C.runtimeSource()+J.runtimeSource(),ctx);
 vm.runInContext(j.common,ctx);vm.runInContext(g.registration,ctx);
 Object.assign(ctx,{archivioPonte_:()=>book,controlloDatePonte_:p=>p,dataPonte_:v=>String(v),denaroPonte_:v=>Math.round(Number(v)*100),adminEmailConsentitaMulti_:()=>true,notifRegistroPrestazioniTest_:()=>[]});
 const props={TURNI_EXTENDED_WRITE_TEST:'true',TURNI_ENABLED_TEST:'true',TURNI_PERFORMANCE_ENABLED_TEST:'true',STAFF_CENTRAL_WRITES_TEST:'true',ENVIRONMENT:'DEV',TURNI_ARCHIVE_ID_TEST:'fixture-archive',SPREADSHEET_ID:'fixture-archive',SHIFT_CORRECTIONS_DEV_ARCHIVE_ID:'fixture-archive'};
 let guard=true,guards=0,batches=0,lost=false,plans=[];
 const fixed=Date.parse('2026-12-20T12:00:00Z');
 class FixedDate extends Date{constructor(...a){super(...(a.length?a:[fixed]));}static now(){return fixed;}}
 Object.assign(ctx,{Date:FixedDate,PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]})},notifRegistroPrestazioniTest_:()=>plans,
  Sheets:{Spreadsheets:{batchUpdate(body,archiveId){assert.ok(held);assert.equal(archiveId,'fixture-archive');assert.equal(body.requests.length,2);batches++;
   for(const req of body.requests){const a=req.appendCells;assert.equal(a.fields,'userEnteredValue');assert.equal(a.rows.length,1);const values=a.rows[0].values.map(x=>x.userEnteredValue.numberValue??x.userEnteredValue.stringValue);if(a.sheetId===1)rows.push(values);else if(a.sheetId===2)auditRows.push(values);else throw Error('unexpected sheet');}
   if(lost)throw Error('response lost');
  }}},gate(lock){assert.ok(held);guards++;return typeof guard==='function'?guard(guards):guard;}});
 const native=backend('ArchivioCorrezioniTest'),a=native.indexOf('function correzioneCellTest_('),b=native.indexOf('function correzioneBatchTest_(',a);
 vm.runInContext(native.slice(a,b)+'\n'+corrections.validator+'\n'+writer.writer,ctx);
 return {ctx,book,rows,mutations,auditRows,props,batches:()=>batches,guards:()=>guards,locked:()=>held,guard:v=>guard=v,lost:()=>lost=true,plans};
}
function call(ctx,code,vars={}){Object.assign(ctx,vars);return JSON.parse(vm.runInContext('JSON.stringify('+code+')',ctx));}

const payload=()=>({id:next,person:'sara',date:'2026-12-15',start:'22:00',end:'06:00',startLocal:'2026-12-15T22:00+01:00',endLocal:'2026-12-16T06:00+01:00',activity:'Assistenza',mezzo:'',notes:'=fixture',ticketCents:0,withForfait:false});
const run=(f,p=payload(),identity='sara',role='assistente')=>call(f.ctx,"registraPrestazioneEstesaTurniTest_(p,identity,role,gate)",{p,identity,role});
test('private extended writer atomically saves one 24-field row and matching audit, retains raw notes and leaves economics unapproved',()=>{
 const f=fixture([]),p=payload();
 assert.equal(writer.deployable,false);assert.equal(writer.writerAllowed,false);
 assert.equal(run(f,p).hours,8);
 assert.equal(f.rows.length,1);assert.equal(f.auditRows.length,1);assert.equal(f.batches(),1);assert.equal(f.guards(),2);assert.equal(f.locked(),false);
 const row=f.rows[0];assert.equal(row.length,24);assert.equal(row[7],8);assert.equal(row[14],'In attesa');assert.equal(row[19],'=fixture');assert.equal(row[21],'Non saldato');assert.deepEqual(Array.from(row.slice(22)),[p.startLocal,p.endLocal]);
 assert.equal(f.auditRows[0][4],p.id);
 assert.throws(()=>run(f,p),/Identificativo già utilizzato/);assert.equal(f.batches(),1);
});
test('private writer refuses disabled flags, missing guard, unauthorized person, future interval and changed guard without any writes',()=>{
 for(const key of ['TURNI_EXTENDED_WRITE_TEST','TURNI_ENABLED_TEST','TURNI_PERFORMANCE_ENABLED_TEST','STAFF_CENTRAL_WRITES_TEST','ENVIRONMENT','TURNI_ARCHIVE_ID_TEST','SPREADSHEET_ID','SHIFT_CORRECTIONS_DEV_ARCHIVE_ID']){
  const f=fixture([]);delete f.props[key];assert.throws(()=>run(f));assert.equal(f.batches(),0);assert.equal(f.locked(),false);
 }
 const f=fixture([]);assert.throws(()=>run(f,payload(),'sonia'));assert.throws(()=>run(f,payload(),'sara','amministratore'));
 assert.throws(()=>call(f.ctx,"registraPrestazioneEstesaTurniTest_(p,'sara','assistente')",{p:payload()}));
 assert.throws(()=>run(f,{...payload(),date:'2026-12-20',startLocal:'2026-12-20T22:00+01:00',endLocal:'2026-12-21T06:00+01:00'}));
 f.guard(n=>n===1);assert.throws(()=>run(f));assert.equal(f.batches(),0);assert.equal(f.locked(),false);
});
test('overlap, audit-only UUID, historical correction and schema mismatch never generate an extended write',()=>{
 let f=fixture([night()]);assert.equal(run(f).conflict,true);assert.equal(f.batches(),0);
 f=fixture([]);f.auditRows.push(['timestamp','REGISTRA_PRESTAZIONE_TEST','sara','assistente',next,'']);assert.throws(()=>run(f));assert.equal(f.batches(),0);
 f=fixture([]);f.plans.push({event:{shiftId:next}});assert.throws(()=>run(f));assert.equal(f.batches(),0);
 f=fixture([]);const sh=f.book.getSheetByName('Prestazioni');sh.getLastColumn=()=>22;assert.throws(()=>run(f));assert.equal(f.batches(),0);
});
test('lost atomic response is not retried and autumn repeated hour is stored exactly once',()=>{
 const f=fixture([]),p={...payload(),date:'2026-10-25',start:'02:10',end:'02:40',startLocal:'2026-10-25T02:10+02:00',endLocal:'2026-10-25T02:40+01:00',activity:'Accompagnamento',mezzo:'Treno',ticketCents:500,withForfait:true};
 f.lost();assert.throws(()=>run(f,p),/response lost/);assert.equal(f.batches(),1);assert.equal(f.rows[0][7],1.5);assert.equal(f.rows[0][10],5);assert.equal(f.rows[0][11],25);
 assert.throws(()=>run(f,p),/Identificativo già utilizzato/);assert.equal(f.batches(),1);assert.equal(f.auditRows.length,1);
});
