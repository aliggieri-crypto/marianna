const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const context=vm.createContext({dataPonte_:v=>String(v),denaroPonte_:v=>{const n=Number(v||0);if(!Number.isFinite(n)||n<0)throw Error('money');return Math.round(n*100)},controlloDatePonte_:p=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(p.from)||new Date(p.from).toISOString().slice(0,10)!==p.from)throw Error('date');return p}});
for(const file of ['RegistrazionePrestazioniPonteTest.gs','CorrezioniPrestazioniTest.gs'])vm.runInContext(fs.readFileSync('backend/'+file,'utf8'),context);
const plan=(r,e,c)=>context.pianoCorrezionePrestazioneTest_(r,e,c);
const id='11111111-1111-4111-8111-111111111111';
const row=()=>[id,'2026-01-01','2026-01-02','sara','Test','09:00','12:00',3,'Assistenza','',0,0,'','','Approvato','','TEST','admin','2026-01-02','','','Non saldato'];
const edit=()=>({activity:'Assistenza',date:'2026-01-02',start:'09:00',end:'13:00',mezzo:'',notes:'',ticketCents:0,withForfait:false});
const ctx=()=>({role:'amministratore',reason:'Test',operation:'MODIFICA',hasPaymentDetail:false,otherRows:[],rateCents:1000,forfaitCents:1500});
const paid=()=>{const r=row();r[12]=30;r[13]=30;r[20]='payment-test';r[21]='Saldato';return r};
const pc=()=>({...ctx(),operation:'RETTIFICA',confirmedPaymentId:'payment-test',paidCents:3000,historicalRateCents:1000,previousAdjustmentCents:0,hasPaymentDetail:true});
test('unpaid correction recalculates and resets approval without mutating input',()=>{const r=row(),before=JSON.stringify(r),p=plan(r,edit(),ctx());assert.equal(p.calculation.totalCents,4000);assert.equal(p.after[14],'In attesa');assert.equal(p.after[17],'');assert.equal(p.after[7],4);assert.equal(p.requiresNewAdminDecision,true);assert.equal(JSON.stringify(r),before)});
test('roles, reason, invalid dates, unknown fields and overlapping shifts rejected',()=>{for(const role of ['marianna','sara','sonia',''])assert.throws(()=>plan(row(),edit(),{...ctx(),role}));assert.throws(()=>plan(row(),edit(),{...ctx(),reason:' '}));assert.throws(()=>plan(row(),{...edit(),date:'2026-02-30'},ctx()));assert.throws(()=>plan(row(),{...edit(),person:'sonia'},ctx()));const other=row();other[0]='other';other[5]='12:30';other[6]='14:00';assert.throws(()=>plan(row(),edit(),{...ctx(),otherRows:[other]}),/sovrapposta/)});
test('cancel keeps original, cancelled rows cannot be modified',()=>{const r=row(),p=plan(r,{}, {...ctx(),operation:'ANNULLA'});assert.equal(p.after[0],id);assert.equal(p.after[14],'Annullato');assert.equal(r[14],'Approvato');assert.throws(()=>plan(p.after,edit(),ctx()));});
test('paid shift cannot be directly changed or cancelled; inconsistent references rejected',()=>{assert.throws(()=>plan(paid(),edit(),ctx()));assert.throws(()=>plan(paid(),{}, {...pc(),operation:'ANNULLA'}));assert.throws(()=>plan(paid(),edit(),{...pc(),confirmedPaymentId:'wrong'}));assert.throws(()=>plan(row(),edit(),{...ctx(),hasPaymentDetail:true}));});
test('paid adjustments are positive, negative or zero and preserve payment',()=>{const r=paid(),original=JSON.stringify(r);for(const [end,delta,direction] of [['13:00',1000,'DA_CORRISPONDERE'],['11:00',-1000,'DA_RECUPERARE']]){const p=plan(r,{...edit(),end},pc());assert.equal(p.after,null);assert.equal(p.deltaCents,delta);assert.equal(p.direction,direction);assert.equal(p.paymentId,'payment-test');assert.equal(p.editable.length,0)}assert.equal(plan(r,{...edit(),end:'12:00',notes:'Corrected'},pc()).deltaCents,0);assert.equal(plan(r,edit(),{...pc(),previousAdjustmentCents:500}).deltaCents,500);assert.equal(JSON.stringify(r),original);assert.throws(()=>plan(r,edit(),{...pc(),historicalRateCents:null}));});
test('existing accompaniment forfait stays frozen; new accompaniment uses configured forfait',()=>{const r=row(),e={...edit(),activity:'Accompagnamento',mezzo:'Treno',withForfait:true,ticketCents:300};assert.equal(plan(r,e,ctx()).calculation.totalCents,1800);r[8]='Accompagnamento';r[9]='Autobus';r[11]=12;assert.equal(plan(r,e,ctx()).calculation.totalCents,1500);});

const crypto=require('node:crypto');
context.correzioneDigestTest_=data=>crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
vm.runInContext(fs.readFileSync('backend/FlussoCorrezioniPrestazioniTest.gs','utf8'),context);
const workflow=(s,c,a)=>context.pianoFlussoPrestazioniTest_(s,c,a,'2026-12-12T10:00:00Z');
const admin={id:'admin@example.invalid',role:'amministratore'},sara={id:'sara',role:'staff'},sonia={id:'sonia',role:'staff'};
const req=n=>'22222222-2222-4222-8222-'+String(n).padStart(12,'0');
const snap=()=>({row:row(),revision:'r1',events:[],reports:[],calculationContext:ctx()});
const reportCmd=()=>({action:'SEGNALA',requestId:req(1),shiftId:id,revision:'r1',category:'DATA_ORARIO',description:'Orario da verificare'});
const correction=()=>({action:'CORREGGI',requestId:req(2),shiftId:id,revision:'r1',operation:'MODIFICA',edit:edit(),reason:'Correzione orario',reportId:'',reportRevision:null});
const decision=(action)=>({action,requestId:req(3),shiftId:id,revision:'r1',reportId:req(1),reportRevision:1,reason:'Verifica effettuata'});
test('staff may report only their own shifts; new report never mutates shift and notifies admins',()=>{
 const s=snap(),before=JSON.stringify(s),p=workflow(s,reportCmd(),sara);
 assert.equal(p.report.status,'IN_ATTESA');assert.equal(p.shift,null);assert.equal(p.notifications[0].role,'admin');assert.equal(JSON.stringify(s),before);
 for(const a of [sonia,admin,{id:'marianna',role:'marianna'}])assert.throws(()=>workflow(s,reportCmd(),a));
 assert.throws(()=>workflow(s,{...reportCmd(),description:' '},sara));
 assert.throws(()=>workflow({...s,reports:[p.report]},{...reportCmd(),requestId:req(4)},sara),/già una segnalazione/);
});
test('request retry is idempotent and changed payload or stale revision rejected',()=>{
 const s=snap(),p=workflow(s,reportCmd(),sara),next={...s,revision:'r2',events:[p.event],reports:[p.report]};
 assert.equal(workflow(next,reportCmd(),sara).duplicate,true);
 assert.throws(()=>workflow(next,{...reportCmd(),description:'Changed'},sara),/già utilizzato/);
 assert.throws(()=>workflow(next,correction(),admin),/cambiata/);
});
test('report lifecycle, revision checks and acceptance only as part of correction plan',()=>{
 const s=snap(),p=workflow(s,reportCmd(),sara);s.reports=[p.report];s.events=[p.event];
 const examined=workflow(s,decision('ESAMINA'),admin);assert.equal(examined.report.status,'IN_ESAME');
 assert.throws(()=>workflow(s,decision('RESPINGI'),sara));
 const rejected=workflow(s,decision('RESPINGI'),admin);assert.equal(rejected.report.status,'RESPINTA');assert.equal(rejected.shift,null);
 assert.equal(rejected.notifications[0].target,'sara');
 s.reports=[examined.report];assert.throws(()=>workflow(s,decision('RESPINGI'),admin),/cambiata/);
 const cmd={...correction(),reportId:req(1),reportRevision:2};
 const c=workflow(s,cmd,admin);assert.equal(c.report.status,'ACCOLTA');assert.equal(c.report.correctionId,cmd.requestId);assert.equal(c.shift.after[14],'In attesa');
 assert.equal(c.shift.requiresNewAdminDecision,true);assert.ok(c.notifications.some(n=>n.role==='marianna'));
 assert.throws(()=>workflow(s,{...cmd,edit:{...edit(),start:'14:00'}},admin));
 assert.equal(s.reports[0].status,'IN_ESAME');
});
test('correction and cancellation only by admin; paid correction is a separate pending adjustment',()=>{
 const s=snap();assert.throws(()=>workflow(s,correction(),sara));assert.throws(()=>workflow(s,correction(),{id:'marianna',role:'marianna'}));
 const cancel=workflow(s,{...correction(),operation:'ANNULLA',edit:{}},admin);assert.equal(cancel.shift.after[14],'Annullato');assert.equal(s.row[14],'Approvato');
 const p=workflow({...s,row:paid(),calculationContext:pc()},{...correction(),operation:'RETTIFICA'},admin);
 assert.equal(p.shift,null);assert.equal(p.adjustment.deltaCents,1000);assert.equal(p.adjustment.status,'PENDENTE');assert.equal(p.adjustment.paymentId,'payment-test');
 assert.throws(()=>workflow({...s,row:paid(),calculationContext:pc()},correction(),admin));
});
test('history projection limits staff to own corrections, hides report and actor internals',()=>{
 const s=snap(),p=workflow(s,correction(),admin);const entries=[p.event,{...p.event,person:'sonia'},workflow(s,reportCmd(),sara).event];
 const own=context.storicoFlussoPrestazioniTest_(entries,sara);assert.equal(own.length,1);assert.equal(own[0].person,'sara');assert.equal(own[0].actor,undefined);assert.equal(own[0].fingerprint,undefined);
 assert.equal(context.storicoFlussoPrestazioniTest_(entries,{id:'marianna',role:'marianna'}).length,2);
 assert.equal(context.storicoFlussoPrestazioniTest_(entries,admin)[0].actor,admin.id);
 assert.throws(()=>context.storicoFlussoPrestazioniTest_(entries,{id:'other',role:'staff'}));
});

vm.runInContext(fs.readFileSync('backend/ArchivioCorrezioniTest.gs','utf8'),context);
vm.runInContext(fs.readFileSync('backend/ArchivioCorrezioniPrestazioniTest.gs','utf8'),context);
// The real economic adapter defines the digest via Apps Script Utilities.
// Use its same JSON/SHA256 contract in this isolated test environment.
context.correzioneDigestTest_=data=>crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
const jrow=p=>[p.event.requestId,p.event.shiftId,p.event.person,p.event.at,p.event.action,p.event.fingerprint,JSON.stringify(p)];
const fakeSheet=id=>({getSheetId:()=>id});
test('immutable journal reconstructs report revisions and preserves all events',()=>{
 const s=snap(),p=workflow(s,reportCmd(),sara);s.reports=[p.report];s.events=[p.event];
 const examined=workflow(s,decision('ESAMINA'),admin);s.reports=[examined.report];s.events.push(examined.event);
 const accepted=workflow(s,{...correction(),reportId:req(1),reportRevision:2},admin);
 const list=[p,examined,accepted].map(jrow),reg=context.leggiRegistroPrestazioniTest_(list);
 assert.equal(reg.events.length,3);assert.equal(reg.reports.length,1);assert.equal(reg.reports[0].revision,3);
 assert.equal(reg.reports[0].status,'ACCOLTA');assert.equal(reg.reports[0].correctionId,req(2));assert.equal(reg.notifications.length,4);
 assert.throws(()=>context.leggiRegistroPrestazioniTest_([list[0],list[0]]),/incoerente/);
 assert.throws(()=>context.leggiRegistroPrestazioniTest_([list[2]]),/incoerente/);
 assert.throws(()=>context.leggiRegistroPrestazioniTest_([[...list[0].slice(0,5),'wrong',list[0][6]]]),/incoerente/);
});
test('revision covers raw shift and append-only history, not unrelated shifts',()=>{
 const s=snap(),p=workflow(s,reportCmd(),sara),hash=(row,events)=>context.revisioneArchivioPrestazioniTest_(row,events);
 const v=hash(s.row,[]);assert.notEqual(v,hash(s.row,[p.event]));
 assert.equal(v,hash(s.row,[{...p.event,shiftId:'other'}]));
 const changed=s.row.slice();changed[14]='Rifiutato';assert.notEqual(v,hash(changed,[]));
});
test('atomic batch changes only editable cells, appends journal and audit, preserves original and formula-like notes as text',()=>{
 const s=snap(),p=workflow(s,{...correction(),edit:{...edit(),notes:'=1+1'}},admin);
 const batch=context.richiesteArchivioPrestazioniTest_(p,{sh:fakeSheet(10),index:5},fakeSheet(11),fakeSheet(12));
 assert.equal(batch.at(-2).appendCells.sheetId,11);assert.equal(batch.at(-1).appendCells.sheetId,12);
 const journal=JSON.parse(batch.at(-2).appendCells.rows[0].values[6].userEnteredValue.stringValue);
 assert.equal(journal.event.before[14],'Approvato');assert.equal(journal.shift.after[14],'In attesa');
 const changes=batch.slice(0,-2).map(x=>x.updateCells);assert.ok(changes.every(x=>x.start.sheetId===10&&x.start.rowIndex===5));
 assert.equal(changes.find(x=>x.start.columnIndex===19).rows[0].values[0].userEnteredValue.stringValue,'=1+1');
 assert.ok(changes.every(x=>![0,1,3,4,15,16,20,21].includes(x.start.columnIndex)));
 assert.throws(()=>context.richiesteArchivioPrestazioniTest_({...p,shift:{...p.shift,editable:[0,...p.shift.editable]}},{sh:fakeSheet(10),index:5},fakeSheet(11),fakeSheet(12)),/Ambito/);
 const cancel=workflow(s,{...correction(),operation:'ANNULLA',edit:{}},admin);
 const cb=context.richiesteArchivioPrestazioniTest_(cancel,{sh:fakeSheet(10),index:5},fakeSheet(11),fakeSheet(12));
 assert.ok(cb.every(x=>!x.deleteDimension));assert.equal(cancel.event.before[0],id);
});
test('report and paid adjustment batches never update shift or payment cells; writes still disabled',()=>{
 const s=snap(),report=workflow(s,reportCmd(),sara),paidPlan=workflow({...s,row:paid(),calculationContext:pc()},{...correction(),operation:'RETTIFICA'},admin);
 for(const p of [report,paidPlan]){
  const batch=context.richiesteArchivioPrestazioniTest_(p,null,fakeSheet(11),fakeSheet(12));
  assert.equal(batch.length,2);assert.ok(batch.every(x=>x.appendCells));
 }
 assert.throws(()=>context.salvaArchivioPrestazioniTest_(),/non abilitate/);
});
test('archive access rejects non-admin, wrong environment and wrong archive without any writes',()=>{
 const props={ENVIRONMENT:'DEV',SHIFT_CORRECTIONS_DEV_ARCHIVE_ID:'fake-test'};
 context.PropertiesService={getScriptProperties:()=>({getProperty:k=>props[k]})};
 context.adminEmailConsentitaMulti_=(_p,who)=>who===admin.id;
 context.archivioPonte_=()=>({getId:()=> 'fake-test',getName:()=> 'Archivio TEST Prestazioni'});
 assert.ok(context.contestoArchivioPrestazioniTest_(admin.id));
 assert.throws(()=>context.contestoArchivioPrestazioniTest_('staff@example.invalid'));
 props.ENVIRONMENT='PROD';assert.throws(()=>context.contestoArchivioPrestazioniTest_(admin.id));
 props.ENVIRONMENT='DEV';props.SHIFT_CORRECTIONS_DEV_ARCHIVE_ID='other';assert.throws(()=>context.contestoArchivioPrestazioniTest_(admin.id));
});

test('both report implementations exclude cancelled hours and amounts, keep actual settlements, reject inconsistent cancellation',()=>{
 const schema=context.schemaFlussoPrestazioniTest_();
 const cancelled=row();cancelled[0]='cancelled';cancelled[14]='Annullato';
 const active=row();active[0]='active';
 const settled=paid();settled[0]='paid';
 const payHeaders=['ID pagamento','Data pagamento','Persona','Periodo dal','Periodo al','Ore saldate','Totale liquidato (€)','Confermato da','Data conferma','Note','Fonte pagamento'];
 const records={Prestazioni:[schema.shifts,[active,cancelled,settled]],Persone:[schema.people,[['sara','Sara','Assistenza',10,'Sì',15]]],Pagamenti:[payHeaders,[['payment-test','2026-01-03','sara','2026-01-01','2026-01-02',3,30,'admin','2026-01-03','CONFERMATO_TEST','Poste']]],'Dettaglio saldi':[schema.details,[['payment-test','paid',30,'2026-01-03']]]};
 const book={getSheetByName:n=>{const [head,rows]=records[n];return {getLastRow:()=>rows.length+1,getRange:(r,c,h,w)=>({getDisplayValues:()=>[head.slice(0,w)],getValues:()=>rows.map(v=>v.slice(0,w))})}}};
 for(const file of ['ReportPrestazioniPonteTest.gs','Prestazioni.gs']){
  const src=fs.readFileSync('backend/'+file,'utf8'),start=src.indexOf('function datiReportPrestazioniPonteTest_('),end=src.indexOf('function riepilogoEconomicoReportPonteTest_',start);
  assert.ok(start>=0&&end>start);
  const c=vm.createContext({notifRegistroPrestazioniTest_:()=>[],dettagliRettificheReportTest_:()=>[],archivioPonte_:()=>book,controlloDatePonte_:p=>p,dataPonte_:v=>String(v),denaroPonte_:v=>Math.round(Number(v)*100),calcolaCompensoPrestazionePonteTest_:(r,m,rate)=>({workCents:m*rate/60,forfaitCents:0,refundCents:0,totalCents:m*rate/60})});
  vm.runInContext(src.slice(start,end),c);
  const p={person:'sara',from:'2026-01-01',to:'2026-01-31',filter:'all'};
  const result=c.datiReportPrestazioniPonteTest_(p);
  assert.equal(result.rows.length,2,file);assert.equal(result.totals.minutes,360);assert.equal(result.totals.approvedDue,3000);assert.equal(result.totals.paid,3000);
  assert.equal(c.datiReportPrestazioniPonteTest_({...p,filter:'unpaid'}).rows.length,1);
  cancelled[20]='payment-test';assert.throws(()=>c.datiReportPrestazioniPonteTest_(p),/annullata con saldo/);cancelled[20]='';
 }
});
test('both monte ore implementations preserve active hours and ignore cancelled shifts',()=>{
 for(const file of ['ReportPrestazioniPonteTest.gs','Prestazioni.gs']){
  const src=fs.readFileSync('backend/'+file,'utf8'),start=src.indexOf('function monteDataValida_('),end=src.indexOf('function leggiMonteOrePonteTest_(',start);
  assert.ok(start>=0&&end>start);
  const c=vm.createContext({});vm.runInContext(src.slice(start,end),c);
  const active={id:'a',person:'sara',date:'2026-01-02',activity:'Assistenza',state:'Approvato',minutes:180};
  const cancelled={...active,id:'b',state:'Annullato',minutes:240};
  const result=c.monteCalcola_('sara','2026-01-01','2026-01-07','2026-01-10',[{from:'2025-12-01',minutes:420}],[active,cancelled]);
  assert.equal(result.total.actual,180);assert.equal(result.total.approved,180);assert.equal(result.total.invalid,0);
 }
});
test('cancelled shifts do not block a replacement; active overlaps remain rejected',()=>{
 const other=row();other[0]='other';other[14]='Annullato';other[5]='12:30';other[6]='14:00';
 assert.equal(plan(row(),edit(),{...ctx(),otherRows:[other]}).calculation.totalCents,4000);
 other[14]='Approvato';assert.throws(()=>plan(row(),edit(),{...ctx(),otherRows:[other]}),/sovrapposta/);
 const registration=fs.readFileSync('backend/RegistrazionePrestazioniPonteTest.gs','utf8'),staff=fs.readFileSync('backend/Prestazioni.gs','utf8');
 assert.match(registration,/const overlaps=effectiveRows\.some\(function\(r\)\{\s*if\(String\(r\[14\][^\n]+Annullato/);
 assert.match(staff,/getRange\(2, 1, count - 1, 15\)/);assert.match(staff,/for \(const row of existing\) \{\s*if\(String\(row\[14\][^\n]+Annullato/);
});

test('central Marianna decision blocks corrected shifts under lock but preserves ordinary approvals',()=>{
 const source=fs.readFileSync('backend/PonteArchivioPrivatoTest.gs','utf8');
 const section=(a,b)=>source.slice(source.indexOf('function '+a+'('),source.indexOf('function '+b+'('));
 const corrected=workflow(snap(),correction(),admin),j=[jrow(corrected)],ordinary=row();ordinary[14]='In attesa';
 const head=context.schemaFlussoPrestazioniTest_(),writes=[];
 const sheet={getLastRow:()=>2,getRange:(r,c,h,w)=>({getDisplayValues:()=>[head.shifts],getValues:()=>[ordinary],setValue:v=>writes.push(v),setValues:v=>writes.push(v)})};
 const journal={getLastColumn:()=>7,getLastRow:()=>j.length+1,getRange:(r,c,h,w)=>({getDisplayValues:()=>[head.journal],getValues:()=>j.map(x=>x.slice(0,w))})};
 const audit={getRange:()=>({getDisplayValues:()=>[head.audit]}),appendRow:v=>writes.push(v)};
 const det={getRange:()=>({getDisplayValue:()=> 'ID prestazione'}),getLastRow:()=>1};
 let active=true,locked=false;
 const book={getSheetByName:n=>n==='Registro correzioni prestazioni'?(active?journal:null):n==='Prestazioni'?sheet:n==='Audit'?audit:n==='Dettaglio saldi'?det:null};
 const c=vm.createContext({archivioPonte_:()=>book,PONTE_PRIVATO_TEST:{sheets:{shifts:'Prestazioni'}},LockService:{getScriptLock:()=>({tryLock:()=>{locked=true;return true},releaseLock:()=>{locked=false}})},PropertiesService:{getScriptProperties:()=>({getProperty:()=> 'false'})},SpreadsheetApp:{flush(){}}});
 vm.runInContext(section('correzioniRiservateAdminTest_','leggiTurniPonte_')+section('decidiTurnoPonteTest_','anteprimaPagamentoPonteTest_'),c);
 const cmd={id,expectedStatus:'In attesa',decision:'Approvato'};
 assert.throws(()=>c.decidiTurnoPonteTest_(cmd,'marianna@example.invalid'),/riservata agli amministratori/);assert.equal(writes.length,0);assert.equal(locked,false);
 active=false;assert.equal(c.decidiTurnoPonteTest_(cmd,'marianna@example.invalid').status,'Approvato');assert.equal(writes.length,3);assert.equal(locked,false);
 active=true;j.push(j[0]);assert.throws(()=>c.correzioniRiservateAdminTest_(book),/incoerente/);
});
test('corrected pending shifts are omitted from Marianna action queue, but remain in general hours',()=>{
 const source=fs.readFileSync('backend/PonteArchivioPrivatoTest.gs','utf8');
 const start=source.indexOf('function homeMariannaPonteTest_(');
 const corrected=row();corrected[14]='In attesa';const ordinary=row();ordinary[0]='ordinary';ordinary[14]='In attesa';
 const head=context.schemaFlussoPrestazioniTest_().shifts;
 const sh={getLastRow:()=>3,getRange:()=>({getDisplayValues:()=>[head],getValues:()=>[corrected,ordinary]})};
 const c=vm.createContext({Utilities:{formatDate:()=> '2026-01-03'},archivioPonte_:()=>({getSheetByName:()=>sh}),tariffeSchedePrestazioni_:()=>new Map(),auditIndiceTest_:()=>({payments:new Map()}),auditRigheTest_:()=>[],dataPonte_:v=>String(v),correzioniRiservateAdminTest_:()=>new Set([id]),dettaglioSchedaPrestazione_:()=>({}),auditPrestazioneTest_:()=>({}),anteprimaPagamentoPonteTest_:p=>({name:p.person,totalCents:0,items:[],excluded:[],canConfirm:false}),budgetMensilePonteTest_:()=>({months:[]}),homeDisponibilitaTest_:()=>null});
 vm.runInContext(source.slice(start),c);
 const r=c.homeMariannaPonteTest_({});assert.equal(r.adminPending,1);assert.equal(r.pendingCount,1);assert.equal(r.pending[0].id,'ordinary');assert.equal(r.counts.sara.hourPending,1);
});

test('administrator preview command contains only allowed edits, revision and motivation',()=>{
 const html=fs.readFileSync('backend/Admin.html','utf8'),start=html.indexOf('function shiftCorrSummary_('),end=html.indexOf('function shiftCorrHistory_(',start);
 assert.ok(start>=0&&end>start);const c=vm.createContext({});vm.runInContext(html.slice(start,end),c);
 const values=row(),data={test:true,id,revision:'r1',canPreview:true,values};
 const edit=c.shiftCorrEdit_(values);assert.equal(edit.ticketCents,0);assert.equal(edit.withForfait,false);
 const cmd=c.shiftCorrCommand_(data,'MODIFICA',edit,'  Orario errato  ',req(2));
 assert.equal(cmd.reason,'Orario errato');assert.equal(cmd.shiftId,id);assert.equal(cmd.revision,'r1');assert.equal(cmd.reportRevision,null);
 assert.equal(Object.keys(c.shiftCorrCommand_(data,'ANNULLA',edit,'Errore',req(2)).edit).length,0);
 assert.throws(()=>c.shiftCorrCommand_(data,'MODIFICA',edit,' ',req(2)));
 assert.throws(()=>c.shiftCorrCommand_({...data,canPreview:false},'MODIFICA',edit,'Errore',req(2)));
 assert.throws(()=>c.shiftCorrCommand_(data,'RETTIFICA',edit,'Errore',req(2)));
});
test('read-only preview response is bound to the exact request and has no save capability',()=>{
 const source=fs.readFileSync('backend/ArchivioCorrezioniPrestazioniTest.gs','utf8');
 const c=vm.createContext({anteprimaArchivioPrestazioniTest_:(who,cmd)=>workflow(snap(),cmd,{role:'amministratore',id:who})});
 vm.runInContext(source.slice(source.indexOf('function scritturePrestazioniAbilitateTest_(')),c);
 const cmd=correction(),p=c.anteprimaInterfacciaPrestazioniTest_(admin.id,JSON.stringify(cmd));
 assert.equal(p.canSave,false);assert.equal(p.requestId,cmd.requestId);assert.equal(p.revision,cmd.revision);assert.equal(p.calculation.totalCents,4000);
 assert.throws(()=>c.anteprimaInterfacciaPrestazioniTest_(admin.id,JSON.stringify({...cmd,revision:'stale'})),/cambiata/);
 assert.throws(()=>c.anteprimaInterfacciaPrestazioniTest_(admin.id,JSON.stringify({...cmd,operation:'RETTIFICA'})));
 assert.throws(()=>c.anteprimaInterfacciaPrestazioniTest_(admin.id,JSON.stringify({...cmd,reportId:req(1),reportRevision:1})));
});
test('admin correction routes use signed bridge and expose only a gated save operation',()=>{
 const client=fs.readFileSync('backend/PonteAdminClientTest.gs','utf8'),server=fs.readFileSync('backend/ArchivioAdminMultiTest.gs','utf8');
 const start=client.indexOf('function leggiCorrezionePrestazioneTest('),c=vm.createContext({chiamaArchivioAdminMultiTest_:(op,args)=>({op,args})});vm.runInContext(client.slice(start),c);
 assert.equal(c.leggiCorrezionePrestazioneTest(id).op,'leggiCorrezionePrestazioneTest');assert.equal(c.anteprimaCorrezionePrestazioneTest('{}').op,'anteprimaCorrezionePrestazioneTest');
 assert.match(server,/case 'leggiCorrezionePrestazioneTest':[^\n]+leggiArchivioPrestazioniTest_\(identity,/);
 assert.match(server,/case 'anteprimaCorrezionePrestazioneTest':[^\n]+anteprimaInterfacciaPrestazioniTest_\(identity,/);
 assert.match(server,/case 'salvaCorrezionePrestazioneTest':[^\n]+salvaArchivioPrestazioniTest_\(identity,/);
 assert.equal(c.salvaCorrezionePrestazioneTest('{}','digest',true).op,'salvaCorrezionePrestazioneTest');
 assert.throws(()=>context.salvaArchivioPrestazioniTest_(),/non abilitate/);
});

test('administrator reports queue counts open requests and preserves closed decisions',()=>{
 const source=fs.readFileSync('backend/ArchivioCorrezioniPrestazioniTest.gs','utf8');
 const start=source.indexOf('function proiezioneSegnalazioniAdminTest_('),end=source.indexOf('function anteprimaDecisioneSegnalazioneTest_(',start);
 const c=vm.createContext({});vm.runInContext(source.slice(start,end),c);
 const r=c.proiezioneSegnalazioniAdminTest_({reports:[{id:'a',status:'IN_ATTESA'},{id:'b',status:'IN_ESAME'},{id:'c',status:'RESPINTA'}]});
 assert.equal(r.openCount,2);assert.equal(r.entries.length,3);assert.equal(r.entries[2].id,'c');assert.equal(r.canSave,false);
 assert.throws(()=>c.proiezioneSegnalazioniAdminTest_({reports:Array.from({length:501},()=>({status:'IN_ATTESA'}))}));
});
test('staff report preview denies cross-person access, revoked token and cancelled shifts',()=>{
 const source=fs.readFileSync('backend/Prestazioni.gs','utf8'),start=source.indexOf('function datiSegnalazionePersonaleTest(');
 const own=row(),other=row();other[0]='22222222-2222-4222-8222-222222222222';other[3]='sonia';
 const head=context.schemaFlussoPrestazioniTest_().shifts;
 const sh={getLastRow:()=>3,getRange:()=>({getDisplayValues:()=>[head],getValues:()=>[own,other]})};
 const c=vm.createContext({identitaLinkPersonale_:t=>{if(t==='sara-token')return 'Sara';if(t==='sonia-token')return 'Sonia';throw Error('Accesso non autorizzato.')},archivioPersonaleTest_:()=>({getSheetByName:()=>sh}),dataPonte_:v=>String(v)});
 vm.runInContext(source.slice(start),c);
 const p=c.anteprimaSegnalazionePersonaleTest('sara-token',id,'DATA_ORARIO',' Orario errato ');
 assert.equal(p.person,'sara');assert.equal(p.description,'Orario errato');assert.equal(p.canSave,false);
 assert.throws(()=>c.datiSegnalazionePersonaleTest('sara-token',other[0]),/non disponibile/);
 assert.throws(()=>c.datiSegnalazionePersonaleTest('sonia-token',id),/non disponibile/);
 assert.throws(()=>c.datiSegnalazionePersonaleTest('revoked',id),/non autorizzato/);
 assert.throws(()=>c.anteprimaSegnalazionePersonaleTest('sara-token',id,'DATA_ORARIO',' '));
 own[14]='Annullato';assert.throws(()=>c.datiSegnalazionePersonaleTest('sara-token',id),/non disponibile/);
});
test('administrator report decisions bind both revisions and require a reason',()=>{
 const html=fs.readFileSync('backend/Admin.html','utf8'),start=html.indexOf('function shiftReportDecisionCommand_('),end=html.indexOf('function shiftReportsRender_(',start);
 const c=vm.createContext({});vm.runInContext(html.slice(start,end),c);
 const report={id:req(1),shiftId:id,revision:2},shift={test:true,id,revision:'r2'};
 const p=c.shiftReportDecisionCommand_(report,shift,'RESPINGI',' Motivo ',req(2));
 assert.equal(p.reportRevision,2);assert.equal(p.revision,'r2');assert.equal(p.reason,'Motivo');
 assert.throws(()=>c.shiftReportDecisionCommand_(report,shift,'ACCOGLI','Motivo',req(2)));
 assert.throws(()=>c.shiftReportDecisionCommand_(report,{...shift,id:'other'},'RESPINGI','Motivo',req(2)));
 assert.throws(()=>c.shiftReportDecisionCommand_(report,shift,'ESAMINA',' ',req(2)));
});
test('all modified inline scripts and server modules parse without execution',()=>{
 for(const file of ['Admin.html','AreaPersonale.html','PonteMarianna.html']){
  const html=fs.readFileSync('backend/'+file,'utf8'),scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length,file);for(const [,script] of scripts)new vm.Script(script,{filename:file});
 }
 for(const file of ['Prestazioni.gs','ArchivioAdminMultiTest.gs','PonteAdminClientTest.gs','ArchivioCorrezioniPrestazioniTest.gs','FlussoCorrezioniPrestazioniTest.gs','PonteArchivioPrivatoTest.gs','ReportPrestazioniPonteTest.gs','RegistrazionePrestazioniPonteTest.gs'])new vm.Script(fs.readFileSync('backend/'+file,'utf8'),{filename:file});
});

function notifCorrectionContext(){
 const c=vm.createContext({});vm.runInContext(fs.readFileSync('backend/NotificheComuniTest.gs','utf8'),c);c.notifHashTest_=v=>crypto.createHash('sha256').update(v).digest('hex');return c;
}
test('committed correction notices have explicit recipient scope, stable keys and no approval request to Marianna',()=>{
 const c=notifCorrectionContext(),s=snap(),p=workflow(s,reportCmd(),sara),corr=workflow(s,correction(),admin);
 const events=c.notifCorrezioniPrestazioniTest_([p,corr],0);
 assert.equal(events.length,4);const visible=(role,id)=>events.filter(e=>c.notifVisibleTest_(e,role,id));
 assert.equal(visible('admin','other@example.invalid').length,2);assert.equal(visible('admin',admin.id).length,1);
 assert.equal(visible('staff','sara').length,1);assert.equal(visible('staff','sonia').length,0);
 const m=visible('marianna','marianna')[0];assert.match(m.mariannaDetail,/Non devi approvarla/);
 assert.equal(c.notifViewTest_(m,'marianna',false).section,'audit');
 const staff=c.notifViewTest_(visible('staff','sara')[0],'staff',false);assert.equal(staff.section,'correzioni');assert.equal(staff.correction,true);
 assert.equal(events[0].key,c.notifCorrezioniPrestazioniTest_([p,corr],0)[0].key);
 assert.equal(c.notifCorrezioniPrestazioniTest_([p,corr],Date.parse('2026-12-13')).length,0);
});
test('staff history retains cancelled rows and report decisions without cross-person or raw internal data',()=>{
 const c=notifCorrectionContext(),s=snap(),p=workflow(s,reportCmd(),sara);
 s.reports=[p.report];s.events=[p.event];const rejected=workflow(s,decision('RESPINGI'),admin);
 const cancelled=workflow(s,{...correction(),operation:'ANNULLA',edit:{}},admin);
 const other={...cancelled,event:{...cancelled.event,person:'sonia'}};
 const own=c.storicoCorrezioniVisibileTest_([p,rejected,cancelled,other],'staff','sara');
 assert.equal(own.corrections.length,1);assert.equal(own.corrections[0].after.status,'Annullato');assert.equal(own.reports.length,1);assert.equal(own.reports[0].status,'RESPINTA');
 assert.equal(own.corrections[0].actor,undefined);assert.equal(own.corrections[0].fingerprint,undefined);assert.equal(own.corrections[0].before[17],undefined);
 const m=c.storicoCorrezioniVisibileTest_([p,rejected,cancelled,other],'marianna','');assert.equal(m.corrections.length,2);assert.equal(m.reports.length,0);
 assert.throws(()=>c.storicoCorrezioniVisibileTest_([p],'staff','other'));
});
test('journal reader validates identity and unique committed records, optional absent sheet preserves baseline',()=>{
 const c=notifCorrectionContext(),p=workflow(snap(),reportCmd(),sara),head=context.schemaFlussoPrestazioniTest_().journal,rows=[jrow(p)];
 const book={getSheetByName:()=>({getLastColumn:()=>7,getLastRow:()=>rows.length+1,getRange:()=>({getDisplayValues:()=>[head],getValues:()=>rows})})};
 assert.equal(c.notifRegistroPrestazioniTest_(book).length,1);
 assert.equal(c.notifRegistroPrestazioniTest_({getSheetByName:()=>null}).length,0);
 rows.push(rows[0]);assert.throws(()=>c.notifRegistroPrestazioniTest_(book),/incoerente/);
});
test('staff history endpoint verifies token before and after read and only passes authenticated scope',()=>{
 const source=fs.readFileSync('backend/Prestazioni.gs','utf8'),c=vm.createContext({identitaLinkPersonale_:()=> 'Sara',archivioPersonaleTest_:()=>({}),notifRegistroPrestazioniTest_:()=>[],storicoCorrezioniVisibileTest_:(p,role,identity)=>{assert.equal(role,'staff');assert.equal(identity,'sara');return {corrections:[],reports:[]}}});
 vm.runInContext(source.slice(source.indexOf('function storicoCorrezioniPersonaleTest(')),c);
 assert.equal(c.storicoCorrezioniPersonaleTest('token').person,'sara');
 let calls=0;c.identitaLinkPersonale_=()=>++calls===1?'Sara':'Sonia';assert.throws(()=>c.storicoCorrezioniPersonaleTest('token'),/non autorizzato/);
});

vm.runInContext(fs.readFileSync('backend/RettificheSaldateTest.gs','utf8'),context);
const paidRecord=()=>{const r=paid();r[14]='Approvato';return r;};
const paymentRows=()=>[['payment-test','2026-01-03','sara','2026-01-01','2026-01-02',3,30,'admin','2026-01-03','CONFERMATO_TEST','Contanti']];
const detailRows=()=>[['payment-test',id,30,'2026-01-03']];
const paidPlan=(end='13:00',n=20)=>workflow({...snap(),row:paidRecord(),calculationContext:pc()},{...correction(),operation:'RETTIFICA',requestId:req(n),edit:{...edit(),end}},admin);
const settlementCommand=(p,n=21)=>({requestId:req(n),adjustmentId:p.adjustment.id,revision:context.correzioneDigestTest_(p.adjustment),account:'Contanti',date:'2026-12-12',reference:'Ricevuta test '+n,confirmed:true});
const settle=(plans,cmd,a=admin)=>context.pianoRegolamentoRettificaTest_(plans,cmd,a,'2026-12-12T11:00:00Z','2026-12-12');
test('paid correction reconciles original confirmed payment, details and unique historical rate',()=>{
 const r=paidRecord(),p=paymentRows(),d=detailRows(),s=[r];
 const v=context.riconciliaRettificaSaldataTest_(r,p,d,s);
 assert.equal(v.paidCents,3000);assert.equal(v.confirmedPaymentId,'payment-test');assert.equal(v.historicalRateCents,1000);
 assert.throws(()=>context.riconciliaRettificaSaldataTest_(r,[...p,...p],d,s),/non confermato/);
 assert.throws(()=>context.riconciliaRettificaSaldataTest_(r,p,[...d,...d],s),/non univoco/);
 assert.throws(()=>context.riconciliaRettificaSaldataTest_(r,p,d,[...s,...s]));
 p[0][6]=31;assert.throws(()=>context.riconciliaRettificaSaldataTest_(r,p,d,s),/Totale pagamento/);
 const short=r.slice();short[6]='09:01';short[12]=0.17;assert.throws(()=>context.rettificaTariffaStoricaTest_(short),/non univoca/);
 const accompaniment=r.slice();accompaniment[8]='Accompagnamento';accompaniment[12]=0;assert.equal(context.rettificaTariffaStoricaTest_(accompaniment),null);
});
test('positive and negative settlements use original obligation exactly and are not new ordinary wages',()=>{
 for(const [end,direction,amount] of [['13:00','Uscita',1000],['11:00','Entrata',1000]]){
  const p=paidPlan(end),cmd=settlementCommand(p),before=JSON.stringify(p),s=settle([p],cmd);
  assert.equal(s.settlement.direction,direction);assert.equal(s.settlement.cents,amount);assert.equal(s.settlement.paymentId,'payment-test');
  assert.equal(s.shift,null);assert.equal(s.canSave,false);assert.equal(JSON.stringify(p),before);
  const rec=context.statoRettificheSaldateTest_([p,s]).records[0];assert.equal(rec.status,'REGOLATA');
  const summary=context.riepilogoRettificheSaldateTest_([p,s],'2026-12-01','2026-12-31');
  assert.equal(summary.paidAdjustmentCents,direction==='Uscita'?1000:0);assert.equal(summary.recoveredAdjustmentCents,direction==='Entrata'?1000:0);
  assert.equal(summary.pendingPayCents,0);assert.equal(summary.pendingRecoverCents,0);
  assert.equal(context.riepilogoRettificheSaldateTest_([p,s],'2026-01-01','2026-01-31').settlements.length,0);
 }
});
test('settlement requires admin, real confirmation, valid date, exact revision and unique request',()=>{
 const p=paidPlan(),cmd=settlementCommand(p),s=settle([p],cmd);
 assert.equal(settle([p,s],cmd).duplicate,true);
 assert.throws(()=>settle([p,s],{...cmd,account:'Postepay'}),/già utilizzato/);
 assert.throws(()=>settle([p,s],{...cmd,requestId:req(22)}),/già regolata/);
 assert.throws(()=>settle([p],cmd,sara),/non autorizzato/);
 assert.throws(()=>settle([p],{...cmd,confirmed:false}));
 assert.throws(()=>settle([p],{...cmd,date:'2026-12-13'}));
 assert.throws(()=>settle([p],{...cmd,revision:'old'}),/cambiata/);
 assert.throws(()=>settle([p],{...cmd,amount:2000}));
 assert.throws(()=>context.statoRettificheSaldateTest_([p,s,{...s,event:{...s.event,requestId:req(99)},settlement:{...s.settlement,id:req(99)}}]),/duplicato/);
});
test('pending obligations never affect cash totals; settled adjustments enter cumulative basis exactly once',()=>{
 const p=paidPlan(),cmd=settlementCommand(p),s=settle([p],cmd);
 const pending=context.riepilogoRettificheSaldateTest_([p],'2026-12-01','2026-12-31');
 assert.equal(pending.pendingPayCents,1000);assert.equal(pending.paidAdjustmentCents,0);
 assert.throws(()=>context.contestoRettifichePrecedentiTest_([p],id,'payment-test',3000),/Regola prima/);
 const prior=context.contestoRettifichePrecedentiTest_([p,s],id,'payment-test',3000);
 assert.equal(prior.previousAdjustmentCents,1000);
 assert.throws(()=>context.contestoRettifichePrecedentiTest_([p,s],id,'wrong',3000),/non riconciliate/);
 const zero=workflow({...snap(),row:paidRecord(),calculationContext:pc()},{...correction(),operation:'RETTIFICA',requestId:req(40),edit:{...edit(),end:'12:00',notes:'Note corrette'}},admin);
 assert.equal(zero.adjustment.status,'NESSUNA_DIFFERENZA');assert.throws(()=>settle([zero],settlementCommand(zero)),/senza differenza/);
});

test('settled adjustments yield one cash movement each, pending obligations yield none, audit key is unique',()=>{
 const p=paidPlan('13:00',60),n=paidPlan('11:00',61),pending=paidPlan('14:00',62);
 const s=settle([p],settlementCommand(p,63)),t=settle([n],settlementCommand(n,64));
 const plans=[p,n,pending,s,t],rows=context.movimentiRettificheSaldateTest_(plans);
 assert.equal(rows.length,2);assert.equal(new Set(rows.map(r=>r.id)).size,2);
 assert.equal(rows.find(r=>r.direction==='Uscita').cents,1000);assert.equal(rows.find(r=>r.direction==='Entrata').cents,1000);
 assert.ok(rows.every(r=>r.rettifica&&!r.reimbursement&&r.auditEvent==='REGOLA_RETTIFICA_PRESTAZIONE_TEST'));
 assert.equal(context.movimentiRettificheSaldateTest_([p,n,pending]).length,0);
 const batch=context.richiesteArchivioPrestazioniTest_(s,null,{getSheetId:()=>11},{getSheetId:()=>12});
 assert.equal(batch.length,2);const audit=batch[1].appendCells.rows[0].values.map(v=>v.userEnteredValue.stringValue);
 assert.equal(audit[1],'REGOLA_RETTIFICA_PRESTAZIONE_TEST');assert.equal(audit[4],s.event.requestId);
});
test('economic movement reader includes settled adjustments only on read paths and rejects duplicate external ids',()=>{
 const source=fs.readFileSync('backend/ArchivioAdminMultiTest.gs','utf8');
 const start=source.indexOf('function intestazioniMovimentiEsterniTest_('),end=source.indexOf('function scriviMovimentoEsternoPonteTest_(',start);
 const p=paidPlan('13:00',70),s=settle([p],settlementCommand(p,71));
 const records=context.movimentiRettificheSaldateTest_([p,s]);let ordinary=[];
 const c=vm.createContext({dataPonte_:String,denaroPonte_:v=>Math.round(Number(v)*100),controlloDatePonte_:p=>p,notifRegistroPrestazioniTest_:()=>[p,s],movimentiRettificheSaldateTest_:()=>records});
 vm.runInContext(source.slice(start,end),c);
 const head=c.intestazioniMovimentiEsterniTest_(),book={getSheetByName:()=>({getLastRow:()=>ordinary.length+1,getRange:()=>({getDisplayValues:()=>[head],getValues:()=>ordinary})})};
 assert.equal(c.leggiMovimentiEsterniTest_(book).length,0);
 assert.equal(c.leggiMovimentiEsterniTest_(book,true).length,1);
 assert.match(c.descrizioneMovimentoEsternoTest_(records[0]),/Rettifica prestazione/);
 ordinary=[[records[0].id,'2026-12-12','Uscita','Contanti','Sara','Contanti','Altro movimento',10,'','admin','2026-12-12']];
 assert.throws(()=>c.leggiMovimentiEsterniTest_(book,true),/duplicato/);
});
test('monthly budget includes additional paid adjustments once and discloses recovery without changing pension basis',()=>{
 const source=fs.readFileSync('backend/BudgetMensilePonteTest.gs','utf8');
 const headers={
  Pensioni:['ID pensione','Tipologia','Importo mensile previsto (€)','Decorrenza dal','Decorrenza al','Stato','Note'],
  'Entrate ricevute':['ID entrata','Data accredito','Tipologia','Importo ricevuto (€)','Periodo di riferimento','Arretrati (€)','Note'],
  Spese:['ID spesa','Data registrazione','Data spesa','Categoria','Descrizione','Importo (€)','Registrato da','Note','Fonte pagamento'],
  Pagamenti:['ID pagamento','Data pagamento','Persona','Periodo dal','Periodo al','Ore saldate','Totale liquidato (€)','Confermato da','Data conferma','Note','Fonte pagamento']};
 const data={Pensioni:[['p','Pensione',1000,'2026-01-01','','Attiva','']],'Entrate ricevute':[['i','2026-12-01','Pensione',1000,'2026-12',0,'']],Spese:[['e','2026-12-01','2026-12-01','Altro','Test',20,'admin','','Contanti']],Pagamenti:[['p1','2026-12-01','sara','2026-12-01','2026-12-01',3,30,'admin','2026-12-01','CONFERMATO_TEST','Contanti']]};
 const book={getSheetByName:n=>({getLastRow:()=>data[n].length+1,getRange:()=>({getDisplayValues:()=>[headers[n]],getValues:()=>data[n]})})};
 const p=paidPlan('13:00',80),n=paidPlan('11:00',81),s=settle([p],settlementCommand(p,82)),t=settle([n],settlementCommand(n,83));let moves=[];
 const c=vm.createContext({archivioPonte_:()=>book,PropertiesService:{getScriptProperties:()=>({getProperty:()=> 'false'})},Utilities:{formatDate:()=> '2026-12-12'},controlloDatePonte_:x=>x,dataPonte_:String,denaroPonte_:v=>Math.round(Number(v||0)*100),leggiMovimentiEsterniTest_:(_b,flag)=>{assert.equal(flag,true);return moves},console:{log(){}}});
 vm.runInContext(source,c);
 const read=()=>c.budgetMensileMotoreTest_({from:'2026-12-01',to:'2026-12-31'}).months[0];
 const before=read();moves=context.movimentiRettificheSaldateTest_([p,n,s,t]);const after=read();
 assert.equal(after.paidCents,before.paidCents+1000);assert.equal(after.outgoingCents,before.outgoingCents+1000);assert.equal(after.expenseCents,before.expenseCents);
 assert.equal(after.pensionReceivedCents,before.pensionReceivedCents);assert.equal(after.adjustmentPaidCents,1000);assert.equal(after.adjustmentRecoveredCents,1000);
});

test('archive schema uses all eight actual person columns and confirmed payment headers',()=>{
 const s=context.schemaFlussoPrestazioniTest_();
 assert.equal(s.people.length,8);assert.equal(s.people[6],'Codice personale (hash)');assert.equal(s.people[7],'Data aggiornamento');
 assert.equal(s.payments.length,11);assert.equal(s.payments[9],'Note');assert.equal(s.payments[10],'Fonte pagamento');
 assert.equal(s.journal.length,7);
});
test('private atomic adapter verifies exactly one committed journal and audit, even after ambiguous transport error',()=>{
 const p=workflow(snap(),correction(),admin),location={sh:fakeSheet(10),index:5},journal=fakeSheet(11),audit=fakeSheet(12);
 for(const ambiguous of [false,true]){
  let count=0,halts=0,state=null;
  const adapter={apply(requests){count++;assert.equal(requests.at(-2).appendCells.sheetId,11);assert.equal(requests.at(-1).appendCells.sheetId,12);state={envelopes:[p],row:p.shift.after,auditCount:1};if(ambiguous)throw Error('timeout');},read:()=>state,halt:()=>halts++};
  const result=context.eseguiPianoArchivioPrestazioniTest_(p,location,journal,audit,adapter);
  assert.equal(result.verified,true);assert.equal(result.recovered,ambiguous);assert.equal(count,1);assert.equal(halts,0);
 }
});
test('missing or partial atomic readback blocks further operations and never retries a write',()=>{
 const p=workflow(snap(),correction(),admin);
 for(const state of [null,{envelopes:[],auditCount:0},{envelopes:[p],auditCount:1,row:p.event.before},{envelopes:[p,p],auditCount:2,row:p.shift.after}]){
  let count=0,halted=0;
  const adapter={apply(){count++;throw Error('timeout');},read:()=>state,halt:id=>{assert.equal(id,p.event.requestId);halted++;}};
  assert.throws(()=>context.eseguiPianoArchivioPrestazioniTest_(p,{sh:fakeSheet(10),index:5},fakeSheet(11),fakeSheet(12),adapter),/Archivio bloccato/);
  assert.equal(count,1);assert.equal(halted,1);
 }
 assert.throws(()=>context.salvaArchivioPrestazioniTest_(),/non abilitate/);
});

test('dedicated staff bridge verifies the exact signed action and person, excludes admin key and stale requests',()=>{
 const source=fs.readFileSync('backend/PonteArchivioPrivatoTest.gs','utf8');
 const props={STAFF_CENTRAL_WRITES_TEST:'true',STAFF_CENTRAL_SECRET_TEST:'s'.repeat(64),BRIDGE_SECRET:'a'.repeat(64)};
 const sign=(message,key)=>Array.from(crypto.createHmac('sha256',key).update(message).digest());
 const c=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]})},Utilities:{computeHmacSha256Signature:sign},confrontoHexPonte_:(a,b)=>a===b});
 vm.runInContext(source.slice(source.indexOf('function verificaFirmaStaffCentraleTest_(')),c);
 const req={version:1,person:'sara',action:'staffRegistraPrestazioneTest',data:{person:'sara',id},timestamp:Date.now(),nonce:id};
 const signed=x=>({...x,signature:Buffer.from(sign(['staff-central-v1',x.timestamp,x.nonce,x.person,x.action,JSON.stringify(x.data)].join('\n'),props.STAFF_CENTRAL_SECRET_TEST)).toString('hex')});
 const valid=signed(req);assert.equal(c.verificaFirmaStaffCentraleTest_(valid).person,'sara');
 assert.throws(()=>c.verificaFirmaStaffCentraleTest_({...valid,data:{...valid.data,person:'sonia'}}));
 assert.throws(()=>c.verificaFirmaStaffCentraleTest_(signed({...req,action:'adminOperazioneArchivioTest'})));
 assert.throws(()=>c.verificaFirmaStaffCentraleTest_(signed({...req,timestamp:Date.now()-121000})));
 assert.throws(()=>c.verificaFirmaStaffCentraleTest_({...valid,email:'admin@example.invalid'}));
 props.STAFF_CENTRAL_SECRET_TEST=props.BRIDGE_SECRET;assert.throws(()=>c.verificaFirmaStaffCentraleTest_(signed(req)));
 props.STAFF_CENTRAL_SECRET_TEST='s'.repeat(64);props.STAFF_CENTRAL_WRITES_TEST='false';assert.throws(()=>c.verificaFirmaStaffCentraleTest_(valid));
});
test('central staff writer uses same lock as existing roles and commits row and audit atomically',()=>{
 const src=fs.readFileSync('backend/RegistrazionePrestazioniPonteTest.gs','utf8');
 const a=src.indexOf('function registraPrestazioneManualePonteTest_('),b=src.indexOf('function diagnosticaRegistrazionePrestazioniAdminTest(',a);
 let held=false,batches=0,rows=[],auditRows=[];
 const props={STAFF_CENTRAL_WRITES_TEST:'true',SPREADSHEET_ID:'fake',SHIFT_CORRECTIONS_DEV_ARCHIVE_ID:'fake'};
 const book={getId:()=> 'fake',getName:()=> 'Archivio TEST Prestazioni'};
 const sh={getParent:()=>book,getSheetId:()=>1,getLastRow:()=>rows.length+1,getRange:()=>({getValues:()=>rows}),appendRow:()=>{throw Error('direct write')}};
 const audit={getSheetId:()=>2,getLastRow:()=>auditRows.length+1,getRange:()=>({getValues:()=>auditRows}),appendRow:()=>{throw Error('direct audit')}};
 const c=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]})},LockService:{getScriptLock:()=>({tryLock(){assert.equal(held,false);held=true;return true},releaseLock(){held=false}})},notifRegistroPrestazioniTest_:()=>[],righeEffettiveRettificheTest_:r=>r,schedeRegistrazioneAdminPonteTest_:()=>{assert.equal(held,true);return {shifts:sh,people:{},audit}},leggiPersoneRegistrazioneAdminPonteTest_:()=>[{id:'sara',name:'Sara',forfaitCents:1500}],validaRegistrazionePrestazioneAdminPonteTest_:p=>({...p,minutes:180}),dataPonte_:String,denaroPonte_:v=>Math.round(Number(v||0)*100),SpreadsheetApp:{flush(){}},correzioneAppendTest_:(sh,rows)=>({sheet:sh.getSheetId(),rows}),Sheets:{Spreadsheets:{batchUpdate:(p,id)=>{assert.equal(held,true);assert.equal(id,'fake');assert.equal(p.requests.length,2);batches++;rows.push(p.requests[0].rows[0]);auditRows.push(p.requests[1].rows[0]);}}}});
 vm.runInContext(src.slice(a,b),c);
 const p={id,person:'sara',date:'2026-01-02',start:'09:00',end:'12:00',activity:'Assistenza',mezzo:'',notes:'=1+1',ticketCents:0,withForfait:false};
 assert.equal(c.registraPrestazioneManualePonteTest_(p,'sara','assistente').duplicate,false);
 assert.equal(rows[0][16],'Area personale TEST');assert.equal(rows[0][14],'In attesa');assert.equal(rows[0][19],p.notes);assert.equal(auditRows[0][3],'assistente');
 assert.equal(c.registraPrestazioneManualePonteTest_(p,'sara','assistente').duplicate,true);assert.equal(batches,1);
 assert.throws(()=>c.registraPrestazioneManualePonteTest_(p,'sonia','assistente'));
 assert.equal(c.registraPrestazioneManualePonteTest_({...p,id:req(99)},'sara','assistente').conflict,true);
 assert.equal(held,false);assert.equal(batches,1);
 props.STAFF_CENTRAL_WRITES_TEST='false';assert.throws(()=>c.registraPrestazioneManualePonteTest_(p,'sara','assistente'));
});
test('staff forwarding sends no personal access token or admin secret and never falls back on uncertain response',()=>{
 const src=fs.readFileSync('backend/Prestazioni.gs','utf8'),start=src.indexOf('function registraPersonaleCentraleTest_(');
 const props={STAFF_CENTRAL_URL_TEST:'https://script.google.com/macros/s/test/exec',STAFF_CENTRAL_SECRET_TEST:'s'.repeat(64),BRIDGE_SECRET:'a'.repeat(64),SPREADSHEET_ID:'fake'};
 let count=0,fail=false;
 const c=vm.createContext({MARIANNA:{testSpreadsheetId:'fake',allowedPeople:['Sara','Sonia']},pageResult_:(ok,message,kind)=>({ok,message,kind}),Utilities:{getUuid:()=>req(1),computeHmacSha256Signature:(m,k)=>Array.from(crypto.createHmac('sha256',k).update(m).digest())},UrlFetchApp:{fetch(url,opt){count++;const request=JSON.parse(opt.payload);assert.equal(request.person,'sara');assert.equal(request.action,'staffRegistraPrestazioneTest');assert.equal(request.token,undefined);assert.equal(request.email,undefined);if(fail)throw Error('timeout');return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({ok:true,test:true,data:{test:true,id,duplicate:false}})};}}});
 vm.runInContext(src.slice(start),c);
 const config={getProperty:k=>props[k]},p={id,person:'sara'};
 assert.equal(c.registraPersonaleCentraleTest_(config,'Sara',p).ok,true);
 fail=true;assert.equal(c.registraPersonaleCentraleTest_(config,'Sara',p).ok,false);assert.equal(count,2);
 assert.equal(c.registraPersonaleCentraleTest_(config,'Sonia',p).ok,false);assert.equal(count,2);
 assert.match(src,/if\(mode==='true'\)return registraPersonaleCentraleTest_/);
});
test('staff retry identity is retained only for an identical payload and cleared after completion',()=>{
 const html=fs.readFileSync('backend/AreaPersonale.html','utf8'),start=html.indexOf('let staffRegistrationAttempt_=null;'),end=html.indexOf("$('workForm').addEventListener('submit'",start);let seq=0;
 const c=vm.createContext({window:{crypto:true},crypto:{randomUUID:()=>req(++seq)}});vm.runInContext(html.slice(start,end),c);
 assert.equal(c.staffRegistrationId_({data:'2026-12-12'}),req(1));assert.equal(c.staffRegistrationId_({data:'2026-12-12'}),req(1));
 assert.equal(c.staffRegistrationId_({data:'2026-12-13'}),req(2));assert.match(html,/if\(r.ok\)\{staffRegistrationAttempt_=null;/);
});


test('write activation requires DEV, central routing, explicit integration verification and no uncertainty fence',()=>{
 const source=fs.readFileSync('backend/ArchivioCorrezioniPrestazioniTest.gs','utf8'),start=source.indexOf('function scritturePrestazioniAbilitateTest_(');
 const props={ENVIRONMENT:'DEV',STAFF_CENTRAL_WRITES_TEST:'true',SHIFT_CORRECTIONS_ENABLED_TEST:'true',SHIFT_CORRECTIONS_CENTRAL_VERIFIED_TEST:'true'};
 const c=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]})}});
 vm.runInContext(source.slice(start),c);
 assert.equal(c.scritturePrestazioniAbilitateTest_(),true);
 for(const k of Object.keys(props)){const v=props[k];delete props[k];assert.equal(c.scritturePrestazioniAbilitateTest_(),false);assert.throws(()=>c.salvaArchivioPrestazioniTest_(),/non abilitate/);props[k]=v;}
 props.SHIFT_CORRECTIONS_UNCERTAIN_TEST=req(4);assert.equal(c.scritturePrestazioniAbilitateTest_(),false);
});
test('preview fingerprint ignores timestamps but detects any altered compensation, field or report decision',()=>{
 const p=workflow(snap(),correction(),admin),hash=context.improntaAnteprimaPrestazioniTest_(p);
 const later={...p,event:{...p.event,at:'2026-12-12T18:00:00Z'}};
 assert.equal(context.improntaAnteprimaPrestazioniTest_(later),hash);
 assert.notEqual(context.improntaAnteprimaPrestazioniTest_({...p,event:{...p.event,calculation:{...p.event.calculation,totalCents:999}}}),hash);
 const after=p.shift.after.slice();after[19]='different';
 assert.notEqual(context.improntaAnteprimaPrestazioniTest_({...p,shift:{...p.shift,after}}),hash);
 const r=workflow(snap(),reportCmd(),sara),state=snap();state.events=[r.event];state.reports=[r.report];
 const decisionPlan=workflow(state,decision('RESPINGI'),admin);
 assert.notEqual(context.improntaAnteprimaPrestazioniTest_(decisionPlan),context.improntaAnteprimaPrestazioniTest_({...decisionPlan,report:{...decisionPlan.report,status:'ACCOLTA'}}));
});
test('confirmed correction writer holds lock, persists fence before batch, verifies row and exact journal, and never retries ambiguous commit',()=>{
 const source=fs.readFileSync('backend/ArchivioCorrezioniPrestazioniTest.gs','utf8');
 const props={ENVIRONMENT:'DEV',STAFF_CENTRAL_WRITES_TEST:'true',SHIFT_CORRECTIONS_ENABLED_TEST:'true',SHIFT_CORRECTIONS_CENTRAL_VERIFIED_TEST:'true'};
 const cmd=correction(),plan=workflow(snap(),cmd,admin);let locked=false,batches=0,journal=[],audit=[],current=plan.event.before,fail=false;
 const table=(id,data)=>({getSheetId:()=>id,getLastRow:()=>data().length+1,getRange:()=>({getValues:()=>data()})});
 const sh=table(10,()=>[current]),js=table(11,()=>journal),as=table(12,()=>audit),book={getId:()=> 'fake'};
 const c=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k],setProperty:(k,v)=>props[k]=v,deleteProperty:k=>delete props[k]})},
 LockService:{getScriptLock:()=>({tryLock:()=>{assert.equal(locked,false);locked=true;return true},releaseLock:()=>{locked=false}})},
 SpreadsheetApp:{flush(){}},Sheets:{Spreadsheets:{batchUpdate:(payload,bookId)=>{assert.equal(locked,true);assert.equal(props.SHIFT_CORRECTIONS_UNCERTAIN_TEST,cmd.requestId);assert.equal(bookId,'fake');batches++;if(fail)throw Error('transport');current=plan.shift.after;for(const x of payload.requests.filter(x=>x.appendCells)){const cells=x.appendCells.rows[0].values.map(v=>v.userEnteredValue.stringValue??v.userEnteredValue.numberValue);(x.appendCells.sheetId===11?journal:audit).push(cells);}}}},
 pianoFlussoPrestazioniTest_:(state,request,actor)=>{assert.equal(locked,true);assert.equal(actor.id,admin.id);assert.equal(request.requestId,cmd.requestId);return journal.length?{duplicate:true}:plan;},
 correzioneDigestTest_:v=>context.correzioneDigestTest_(v),correzioneAppendTest_:context.correzioneAppendTest_,correzioneCellTest_:context.correzioneCellTest_});
 vm.runInContext(source,c);
 c.contestoArchivioPrestazioniTest_=who=>{assert.equal(who,admin.id);return book;};
 c.snapshotArchivioPrestazioniTest_=()=>({snapshot:snap(),location:{sh,index:1},journal:js,audit:as});
 const digest=c.improntaAnteprimaPrestazioniTest_(plan);
 assert.throws(()=>c.salvaArchivioPrestazioniTest_(admin.id,JSON.stringify(cmd),digest,false),/Conferma/);
 assert.throws(()=>c.salvaArchivioPrestazioniTest_(admin.id,JSON.stringify(cmd),'a'.repeat(64),true),/Anteprima cambiata/);
 assert.equal(batches,0);
 assert.equal(c.salvaArchivioPrestazioniTest_(admin.id,JSON.stringify(cmd),digest,true).verified,true);
 assert.equal(batches,1);assert.equal(props.SHIFT_CORRECTIONS_UNCERTAIN_TEST,undefined);assert.equal(locked,false);
 assert.equal(c.salvaArchivioPrestazioniTest_(admin.id,JSON.stringify(cmd),digest,true).duplicate,true);assert.equal(batches,1);
 journal=[];audit=[];current=plan.event.before;fail=true;
 assert.throws(()=>c.salvaArchivioPrestazioniTest_(admin.id,JSON.stringify(cmd),digest,true),/Archivio bloccato/);
 assert.equal(batches,2);assert.equal(props.SHIFT_CORRECTIONS_UNCERTAIN_TEST,cmd.requestId);assert.equal(locked,false);
 assert.throws(()=>c.salvaArchivioPrestazioniTest_(admin.id,JSON.stringify(cmd),digest,true),/non abilitate/);assert.equal(batches,2);
});


test('central staff report preview binds actual revision, rejects other owner and cannot save while disabled',()=>{
 const source=fs.readFileSync('backend/ArchivioCorrezioniPrestazioniTest.gs','utf8');let held=false,state=snap();
 const c=vm.createContext({LockService:{getScriptLock:()=>({tryLock:()=>{held=true;return true},releaseLock:()=>{held=false}})},pianoFlussoPrestazioniTest_:(s,cmd,actor)=>workflow(s,cmd,actor)});
 vm.runInContext(source,c);
 c.contestoArchivioPrestazioniTest_=(person,role)=>{assert.equal(role,'staff');return {};};
 c.snapshotArchivioPrestazioniTest_=()=>{assert.equal(held,true);return {snapshot:state};};
 const data={person:'sara',shiftId:id,requestId:req(91),category:'DATA_ORARIO',description:'Orario errato'};
 const result=c.anteprimaSegnalazioneCentraleTest_('sara',data);
 assert.equal(result.command.revision,state.revision);assert.equal(result.canSave,false);assert.equal(held,false);
 assert.throws(()=>c.anteprimaSegnalazioneCentraleTest_('sonia',{...data,person:'sonia'}),/non autorizzato/);
 const p=workflow(state,result.command,sara);state={...state,events:[p.event],reports:[p.report]};
 assert.throws(()=>c.anteprimaSegnalazioneCentraleTest_('sara',{...data,requestId:req(92)}),/già una segnalazione/);
 assert.equal(held,false);
 assert.throws(()=>c.salvaSegnalazioneCentraleTest_('sara',{person:'sara',command:JSON.stringify(result.command),digest:'a'.repeat(64),confirmed:true}),/non abilitate/);
});
test('signed staff report save invokes only staff transaction; role and command cannot be changed',()=>{
 const source=fs.readFileSync('backend/ArchivioCorrezioniPrestazioniTest.gs','utf8');const c=vm.createContext({});
 vm.runInContext(source,c);
 let calls=0;c.salvaFlussoPrestazioniCentraleTest_=(identity,role,json,digest,confirmed)=>{calls++;assert.equal(identity,'sara');assert.equal(role,'staff');assert.equal(JSON.parse(json).action,'SEGNALA');return {verified:true};};
 const data={person:'sara',command:JSON.stringify(reportCmd()),digest:'a'.repeat(64),confirmed:true};
 assert.equal(c.salvaSegnalazioneCentraleTest_('sara',data).verified,true);
 assert.throws(()=>c.salvaSegnalazioneCentraleTest_('sonia',data));assert.equal(calls,1);
 const props={ENVIRONMENT:'DEV',STAFF_CENTRAL_WRITES_TEST:'true',SHIFT_CORRECTIONS_ENABLED_TEST:'true',SHIFT_CORRECTIONS_CENTRAL_VERIFIED_TEST:'true'};
 c.PropertiesService={getScriptProperties:()=>({getProperty:k=>props[k]})};c.contestoArchivioPrestazioniTest_=()=>({});
 vm.runInContext(source.slice(source.indexOf('function salvaFlussoPrestazioniCentraleTest_('),source.indexOf('/** Admin-only preview input.')),c);
 assert.throws(()=>c.salvaFlussoPrestazioniCentraleTest_('sara','staff',JSON.stringify(correction()),data.digest,true),/Operazione non disponibile/);
 assert.throws(()=>c.salvaFlussoPrestazioniCentraleTest_(admin.id,'amministratore',data.command,data.digest,true),/Operazione non disponibile/);
});
test('admin acceptance command binds report revision, and linked paid correction retains original payment',()=>{
 const html=fs.readFileSync('backend/Admin.html','utf8'),start=html.indexOf('function shiftCorrCommand_('),end=html.indexOf('function shiftCorrHistory_(',start),c=vm.createContext({});
 vm.runInContext(html.slice(start,end),c);
 const state=snap(),p=workflow(state,reportCmd(),sara);state.reports=[p.report];state.events=[p.event];
 const data={test:true,id,revision:state.revision,canPreview:true};
 const cmd=c.shiftCorrCommand_(data,'MODIFICA',edit(),'Correggi',req(94),p.report);
 assert.equal(cmd.reportId,p.report.id);assert.equal(cmd.reportRevision,1);assert.equal(workflow(state,cmd,admin).report.status,'ACCOLTA');
 assert.throws(()=>c.shiftCorrCommand_(data,'MODIFICA',edit(),'Correggi',req(94),{...p.report,shiftId:req(98)}));
 const paidState={...state,row:paid(),calculationContext:pc()};
 const paidCmd=c.shiftCorrCommand_({...data,canPreview:false,canAdjust:true},'RETTIFICA',edit(),'Correggi',req(95),p.report);
 const paidPlan=workflow(paidState,paidCmd,admin);
 assert.equal(paidPlan.report.status,'ACCOLTA');assert.equal(paidPlan.shift,null);assert.equal(paidPlan.adjustment.deltaCents,1000);
 assert.equal(paidState.row[21],'Saldato');
});
test('paid archive preview requires reconciled historical payment and blocks repeated corrections except replay',()=>{
 const s={snapshot:{...snap(),row:paid(),calculationContext:ctx()},paidContext:()=>({...pc(),previousIds:[]})};
 const cmd={...correction(),operation:'RETTIFICA'};
 context.preparaContestoRettificaArchivioTest_(s,cmd);
 assert.equal(s.snapshot.calculationContext.historicalRateCents,1000);
 assert.equal(workflow(s.snapshot,cmd,admin).adjustment.deltaCents,1000);
 s.paidContext=()=>({...pc(),previousIds:[req(96)]});
 assert.throws(()=>context.preparaContestoRettificaArchivioTest_(s,cmd),/Rettifica precedente/);
 s.snapshot.events=[{requestId:cmd.requestId}];assert.doesNotThrow(()=>context.preparaContestoRettificaArchivioTest_(s,cmd));
});

test('adjustment queue keeps pending positive and negative sums separate and lists regulated obligations',()=>{
 const p=paidPlan('13:00',100),n=paidPlan('11:00',101),q=paidPlan('14:00',102),s=settle([q],settlementCommand(q,103));
 const r=context.proiezioneRettificheAdminTest_([p,n,q,s]);
 assert.equal(r.pendingPayCents,1000);assert.equal(r.pendingRecoverCents,1000);assert.equal(r.pendingCount,2);assert.equal(r.closedCount,1);assert.equal(r.canSave,false);
 assert.equal(r.entries[2].status,'REGOLATA');assert.equal(r.entries[2].settlement.cents,2000);
 assert.equal(r.entries[0].revision,context.correzioneDigestTest_(n.adjustment));
});
test('settlement UI requires explicit attestation and cannot provide its own amount',()=>{
 const html=fs.readFileSync('backend/Admin.html','utf8'),start=html.indexOf('function shiftAdjustmentCommand_('),end=html.indexOf('function shiftAdjustRender_(',start),c=vm.createContext({});
 vm.runInContext(html.slice(start,end),c);
 const a={id:req(100),status:'PENDENTE',revision:'r',deltaCents:-1000};
 const cmd=c.shiftAdjustmentCommand_(a,'2026-12-12','Contanti',' Ricevuta ',req(104),true);
 assert.equal(cmd.reference,'Ricevuta');assert.equal(cmd.cents,undefined);assert.equal(cmd.confirmed,true);
 assert.throws(()=>c.shiftAdjustmentCommand_(a,'2026-12-12','Contanti','Ricevuta',req(104),false));
 assert.throws(()=>c.shiftAdjustmentCommand_({...a,status:'REGOLATA'},'2026-12-12','Contanti','Ricevuta',req(104),true));
});
test('settlement archive confirms exact preview and original payment, commits only journal and audit, and fences ambiguous response',()=>{
 const source=fs.readFileSync('backend/ArchivioCorrezioniPrestazioniTest.gs','utf8');
 const props={ENVIRONMENT:'DEV',STAFF_CENTRAL_WRITES_TEST:'true',SHIFT_CORRECTIONS_ENABLED_TEST:'true',SHIFT_CORRECTIONS_CENTRAL_VERIFIED_TEST:'true'};
 const original=paidPlan('13:00',105),cmd=settlementCommand(original,106),json=JSON.stringify(cmd);let plans=[original],audit=[],locked=false,batches=0,fail=false,changed=false,external=[];
 const journal=fakeSheet(11),as={getSheetId:()=>12,getLastRow:()=>audit.length+1,getRange:()=>({getValues:()=>audit})},book={getId:()=> 'fake'};
 const c=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k],setProperty:(k,v)=>props[k]=v,deleteProperty:k=>delete props[k]})},
 LockService:{getScriptLock:()=>({tryLock:()=>{assert.equal(locked,false);locked=true;return true},releaseLock:()=>{locked=false}})},
 Utilities:{formatDate:()=> '2026-12-12'},SpreadsheetApp:{flush(){}},Sheets:{Spreadsheets:{batchUpdate:(payload,bookId)=>{assert.equal(locked,true);assert.equal(props.SHIFT_CORRECTIONS_UNCERTAIN_TEST,cmd.requestId);assert.equal(bookId,'fake');assert.equal(payload.requests.length,2);batches++;if(fail)throw Error('transport');for(const x of payload.requests){const cells=x.appendCells.rows[0].values.map(v=>v.userEnteredValue.stringValue??v.userEnteredValue.numberValue);if(x.appendCells.sheetId===11)plans.push(JSON.parse(cells[6]));else audit.push(cells);}}}},
 pianoRegolamentoRettificaTest_: (p,command,actor,now,today)=>context.pianoRegolamentoRettificaTest_(p,command,actor,now,today),
 correzioneDigestTest_:v=>context.correzioneDigestTest_(v),correzioneAppendTest_:context.correzioneAppendTest_,correzioneCellTest_:context.correzioneCellTest_,leggiMovimentiEsterniTest_:()=>external});
 vm.runInContext(source,c);
 c.contestoArchivioPrestazioniTest_=who=>{assert.equal(who,admin.id);return book;};
 c.leggiPianiRettificheArchivioTest_=()=>({journal,plans});
 c.snapshotArchivioPrestazioniTest_=()=>({snapshot:{row:changed?row():original.event.before},originalPayment:()=>({confirmedPaymentId:'payment-test'}),audit:as});
 const preview=c.anteprimaRegolamentoArchivioTest_(admin.id,json);assert.equal(preview.settlement.cents,1000);assert.equal(batches,0);
 assert.throws(()=>c.salvaRegolamentoArchivioTest_(admin.id,json,preview.previewDigest,false),/Conferma/);
 changed=true;assert.throws(()=>c.salvaRegolamentoArchivioTest_(admin.id,json,preview.previewDigest,true),/originale cambiato/);changed=false;
 external=[{id:cmd.requestId}];assert.throws(()=>c.salvaRegolamentoArchivioTest_(admin.id,json,preview.previewDigest,true),/già presente/);external=[];
 assert.throws(()=>c.salvaRegolamentoArchivioTest_(admin.id,json,'a'.repeat(64),true),/Anteprima cambiata/);
 assert.equal(batches,0);
 assert.equal(c.salvaRegolamentoArchivioTest_(admin.id,json,preview.previewDigest,true).verified,true);
 assert.equal(batches,1);assert.equal(plans.length,2);assert.equal(audit.length,1);assert.equal(props.SHIFT_CORRECTIONS_UNCERTAIN_TEST,undefined);
 assert.equal(c.salvaRegolamentoArchivioTest_(admin.id,json,preview.previewDigest,true).duplicate,true);assert.equal(batches,1);
 plans=[original];audit=[];fail=true;
 assert.throws(()=>c.salvaRegolamentoArchivioTest_(admin.id,json,preview.previewDigest,true),/Archivio bloccato/);
 assert.equal(batches,2);assert.equal(locked,false);assert.equal(props.SHIFT_CORRECTIONS_UNCERTAIN_TEST,cmd.requestId);
 assert.throws(()=>c.salvaRegolamentoArchivioTest_(admin.id,json,preview.previewDigest,true),/non abilitate/);assert.equal(batches,2);
});


test('cumulative paid correction can return to original hours and calculates difference from money already settled',()=>{
 const first=paidPlan('13:00',120),settlement=settle([first],settlementCommand(first,121)),original=paidRecord();
 const plans=[first,settlement],prior=context.contestoRettifichePrecedentiTest_(plans,id,'payment-test',3000);
 assert.equal(prior.previousAdjustmentCents,1000);assert.equal(prior.effectiveBefore[6],'13:00');
 const state={...snap(),row:original,calculationContext:{...pc(),...prior}};
 const cmd={...correction(),requestId:req(122),operation:'RETTIFICA',edit:{...edit(),end:'12:00'}};
 const second=workflow(state,cmd,admin);
 assert.equal(second.adjustment.deltaCents,-1000);assert.equal(second.event.before[6],'12:00');assert.equal(second.event.effectiveBefore[6],'13:00');assert.equal(second.adjustment.previousIds[0],first.adjustment.id);
 assert.equal(context.verificaCatenaRettificheTest_([...plans,second],original)[6],'12:00');
 assert.throws(()=>context.verificaCatenaRettificheTest_([first,second],original),/non regolata/);
 assert.throws(()=>context.verificaCatenaRettificheTest_([...plans,{...second,adjustment:{...second.adjustment,previousIds:[]}}],original),/Catena/);
 assert.throws(()=>workflow(state,{...cmd,edit:{...edit(),end:'13:00'}},admin),/Nessuna variazione/);
 assert.equal(original[13],30);
});
test('operational projection applies corrected times once and preserves historical cash; report shows cumulative difference independently',()=>{
 const c=notifCorrectionContext();c.dataPonte_=String;c.denaroPonte_=v=>Math.round(Number(v)*100);
 const first=paidPlan('13:00',123),original=paidRecord();
 const rows=c.righeEffettiveRettificheTest_([original],[first]);
 assert.equal(rows[0][6],'13:00');assert.equal(rows[0][13],30);assert.equal(original[6],'12:00');
 const overlaps=row();overlaps[0]=req(124);
 assert.throws(()=>plan(overlaps,{...edit(),start:'12:30',end:'13:30'},{...ctx(),otherRows:rows}),/sovrapposta/);
 const report=c.dettagliRettificheReportTest_([first],'sara','2026-01-01','2026-01-31','all');
 assert.equal(report.length,1);assert.equal(report[0].historicalCents,3000);assert.equal(report[0].correctedCents,4000);assert.equal(report[0].pendingDeltaCents,1000);
 assert.equal(c.dettagliRettificheReportTest_([first],'sonia','2026-01-01','2026-01-31','all').length,0);
 const s=settle([first],settlementCommand(first,125));const settled=c.dettagliRettificheReportTest_([first,s],'sara','2026-01-01','2026-01-31','all')[0];assert.equal(settled.settledDeltaCents,1000);assert.equal(settled.pendingDeltaCents,0);
 assert.throws(()=>c.righeEffettiveRettificheTest_([], [first]),/mancante/);
});

test('settlement history separates actual receipt and recovery by person, payment date and source without leaking references',()=>{
 const c=notifCorrectionContext(),p=paidPlan('13:00',130),s=settle([p],settlementCommand(p,131));
 const prior=context.contestoRettifichePrecedentiTest_([p,s],id,'payment-test',3000);
 const q=workflow({...snap(),row:paidRecord(),calculationContext:{...pc(),...prior}},{...correction(),requestId:req(132),operation:'RETTIFICA',edit:{...edit(),end:'12:00'}},admin);
 const t=settle([p,s,q],settlementCommand(q,133));
 const plans=[p,s,q,t],h=c.storicoRegolamentiVisibiliTest_(plans,'sara','2026-12-01','2026-12-31','all');
 assert.equal(h.entries.length,2);assert.equal(h.paidCents,1000);assert.equal(h.recoveredCents,1000);
 assert.ok(h.entries.every(x=>x.reference===undefined&&x.actor===undefined&&x.person==='sara'));
 assert.equal(c.storicoRegolamentiVisibiliTest_(plans,'sonia','2026-12-01','2026-12-31','all').entries.length,0);
 assert.equal(c.storicoRegolamentiVisibiliTest_(plans,'sara','2026-01-01','2026-01-31','all').entries.length,0);
 assert.equal(c.storicoRegolamentiVisibiliTest_(plans,'sara','2026-12-01','2026-12-31','Poste').entries.length,0);
 assert.throws(()=>c.storicoRegolamentiVisibiliTest_([p,{...s,settlement:{...s.settlement,cents:1001}}],'sara','2026-12-01','2026-12-31','all'),/Regolamento incoerente/);
});
test('personal summary uses same committed journal for reports and payment history, does not drop correction details',()=>{
 const source=fs.readFileSync('backend/Prestazioni.gs','utf8'),start=source.indexOf('function riepilogoPersonaleTest('),end=source.indexOf('function dettaglioPagamentoPersonale_',start);
 const plans=[{test:true}],read=()=>[],book={};let reads=0,revoked=false;
 const rettifiche=[{id:'sample'}],regolamenti={entries:[{person:'sara',cents:1000}],paidCents:1000,recoveredCents:0};
 const c=vm.createContext({identitaLinkPersonale_:()=>revoked?'Sonia':'Sara',periodoPersonale_:(from,to)=>({from,to}),archivioPonte_:()=>book,letturaRiepilogoPersonale_:()=>read,notifRegistroPrestazioniTest_:b=>{assert.equal(b,book);reads++;return plans;},
 datiReportPrestazioniPonteTest_:(p,r,j)=>{assert.equal(p.person,'sara');assert.equal(r,read);assert.equal(j,plans);return {person:'sara',rows:[],totals:{paid:3000},rettifiche};},
 storicoPagamentiPonteTest_:(p,r,j)=>{assert.equal(p.person,'sara');assert.equal(r,read);assert.equal(j,plans);return {person:'sara',entries:[],totalCents:3000,regolamenti};},dettaglioPagamentoPersonale_:x=>x});
 vm.runInContext(source.slice(start,end),c);
 const r=c.riepilogoPersonaleTest('test','2026-12-01','2026-12-31');assert.equal(r.rettifiche,rettifiche);assert.equal(r.regolamenti,regolamenti);assert.equal(r.paymentTotal,3000);assert.equal(reads,1);
});

test('staff-specific notification module preserves ordinary notification keys and new journal scope without Sheets advanced service',()=>{
 const source=fs.readFileSync('backend/NotificheAssistentiTest.gs','utf8'),staff=vm.createContext({});
 vm.runInContext(source,staff);
 const central=notifCorrectionContext(),shift=row(),at='2026-01-03T10:00:00Z';
 const paidRow=paidRecord(),p=paidPlan('13:00',140),settlement=settle([p],settlementCommand(p,141)),plans=[p,settlement];
 const data={Audit:[[at,'MODIFICA_STATO_PRESTAZIONE','admin@example.invalid','amministratore',id,'In attesa → Approvato']],Prestazioni:[shift],Pagamenti:paymentRows(),'Trasferimenti liquidità':[],'Movimenti esterni':[],Spese:[],'Monte ore assistenti':[],'Verifiche movimenti':[],'Letture notifiche':[]};
 for(const c of [central,staff]){
  c.notifHashTest_=v=>crypto.createHash('sha256').update(v).digest('hex');
  c.notifRowsTest_=(_,n)=>data[n]||[];c.notifStartTest_=()=>0;c.dataPonte_=String;c.denaroPonte_=v=>Math.round(Number(v)*100);
  c.notifRegistroPrestazioniTest_=()=>plans;
 }
 for(const person of ['sara','sonia']){
  assert.equal(JSON.stringify(staff.notifListCoreTest_({},'staff',person)),JSON.stringify(central.notifListCoreTest_({},'staff',person,false)));
  assert.equal(JSON.stringify(staff.storicoCorrezioniVisibileTest_(plans,'staff',person)),JSON.stringify(central.storicoCorrezioniVisibileTest_(plans,'staff',person)));
  assert.equal(JSON.stringify(staff.storicoRegolamentiVisibiliTest_(plans,person,'2026-12-01','2026-12-31','all')),JSON.stringify(central.storicoRegolamentiVisibiliTest_(plans,person,'2026-12-01','2026-12-31','all')));
 }
 assert.equal(JSON.stringify(staff.righeEffettiveRettificheTest_([paidRow],plans)),JSON.stringify(central.righeEffettiveRettificheTest_([paidRow],plans)));
 assert.doesNotMatch(source,/Sheets\.Spreadsheets|function diagnosticaNotificheTest\(/);
});
