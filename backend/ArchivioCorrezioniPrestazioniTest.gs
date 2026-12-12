/**
 * DEV — private archive adapter for shift corrections.
 * Not routed to a portal. Never enable writes before all readers and writers
 * share the central archive service, including approvals and settlements.
 * The journal stores one immutable envelope per request; the shift, journal
 * and Audit are committed by a single Sheets batchUpdate.
 */
function schemaFlussoPrestazioniTest_(){
  return {
    shifts:['ID prestazione','Data inserimento','Data servizio','ID persona','Persona','Ora inizio','Ora fine','Ore','Attività','Mezzo','Costo biglietti (€)','Forfait (€)','Compenso ore (€)','Totale (€)','Stato verifica','Segnalazione duplicato','Fonte registrazione','ID utente approvatore','Data approvazione','Note','ID saldo','Stato pagamento'],
    people:['ID persona','Nome','Tipo attività','Tariffa oraria (€)','Attivo','Forfait accompagnamento (€)','Codice personale (hash)','Data aggiornamento'],
    payments:['ID pagamento','Data pagamento','Persona','Periodo dal','Periodo al','Ore saldate','Totale liquidato (€)','Confermato da','Data conferma','Note','Fonte pagamento'],
    details:['ID pagamento','ID prestazione','Compenso saldato (€)','Data associazione'],
    audit:['Data e ora','Operazione','Identità verificata','Ruolo','ID oggetto','Dettaglio'],
    journal:['ID richiesta','ID prestazione','ID persona','Data e ora ISO','Azione','Impronta richiesta','Evento JSON']
  };
}
function leggiRegistroPrestazioniTest_(rows){
  if(!Array.isArray(rows))throw Error('Registro non valido.');
  const events=[],reports=new Map(),adjustments=new Map(),notifications=[],ids=new Set();
  for(const row of rows){
    if(!Array.isArray(row)||row.length!==7||typeof row[6]!=='string')throw Error('Registro non valido.');
    const p=JSON.parse(row[6]),e=p&&p.event;
    if(!e||p.duplicate!==false||e.requestId!==row[0]||e.shiftId!==row[1]||e.person!==row[2]||e.at!==row[3]||e.action!==row[4]||e.fingerprint!==row[5]||ids.has(e.requestId)||!Array.isArray(p.notifications))
      throw Error('Registro incoerente.');
    ids.add(e.requestId);events.push(e);
    if(p.report){
      const x=p.report,prior=reports.get(x.id);
      if(x.shiftId!==e.shiftId||x.person!==e.person||!Number.isSafeInteger(x.revision)||x.revision!==(prior?prior.revision+1:1)||
        (!prior&&(x.id!==e.requestId||x.status!=='IN_ATTESA'))||
        (prior&&(!['IN_ATTESA','IN_ESAME'].includes(prior.status)||prior.person!==x.person||prior.shiftId!==x.shiftId)))
        throw Error('Revisione segnalazione incoerente.');
      reports.set(x.id,x);
    }
    if(p.adjustment){
      const x=p.adjustment;if(x.id!==e.requestId||x.shiftId!==e.shiftId||x.person!==e.person||adjustments.has(x.id))throw Error('Rettifica incoerente.');
      adjustments.set(x.id,x);
    }
    for(const n of p.notifications){
      if(n.eventId!==e.requestId||n.shiftId!==e.shiftId||!['admin','marianna','staff'].includes(n.role)||
         n.target!==(n.role==='staff'?e.person:'*'))throw Error('Destinatario incoerente.');
      notifications.push(n);
    }
  }
  return {events,reports:Array.from(reports.values()),adjustments:Array.from(adjustments.values()),notifications};
}
function revisioneArchivioPrestazioniTest_(row,events){
  return correzioneDigestTest_([row,events.filter(e=>e.shiftId===String(row[0])).map(e=>[e.requestId,e.fingerprint])]);
}
function normalizzaRigaCorrezionePrestazioneTest_(row){
  if(!Array.isArray(row)||row.length!==22)throw Error('Schema prestazione non valido.');
  return row.map((v,i)=>{
    if(v instanceof Date){
      if(!Number.isFinite(v.getTime()))throw Error('Data non valida.');
      if(i===2)return dataPonte_(v);
      if(i===5||i===6)return Utilities.formatDate(v,'Europe/Rome','HH:mm');
      return v.toISOString();
    }
    if(i===5||i===6){const m=/^(\d{1,2}):(\d{2})(?::00)?$/.exec(String(v||'').trim());if(m)return m[1].padStart(2,'0')+':'+m[2];}
    return v;
  });
}
function richiesteArchivioPrestazioniTest_(plan,location,journal,audit){
  if(!plan||plan.duplicate!==false||!plan.event||!Array.isArray(plan.notifications))throw Error('Piano non valido.');
  const e=plan.event,requests=[];
  if(plan.shift){
    const p=plan.shift;
    if(!location||p.id!==e.shiftId||p.expectedRevision!==e.revision||!Array.isArray(p.after)||p.after.length!==22||
       !Array.isArray(e.before)||e.before.length!==22||!Array.isArray(p.editable)||
       new Set(p.editable).size!==p.editable.length||p.editable.some(i=>![2,5,6,7,8,9,10,11,12,13,14,17,18,19].includes(i))||
       p.after.some((v,i)=>!p.editable.includes(i)&&JSON.stringify(v)!==JSON.stringify(e.before[i])))
      throw Error('Ambito scrittura non valido.');
    for(const i of p.editable){
      if(JSON.stringify(p.after[i])===JSON.stringify(e.before[i]))continue;
      requests.push({updateCells:{start:{sheetId:location.sh.getSheetId(),rowIndex:location.index,columnIndex:i},
        rows:[{values:[correzioneCellTest_(p.after[i])]}],fields:'userEnteredValue'}});
    }
    if(!requests.length)throw Error('Nessuna variazione.');
  }
  const envelope=JSON.stringify(plan);
  if(envelope.length>45000)throw Error('Evento troppo grande.');
  requests.push(correzioneAppendTest_(journal,[[e.requestId,e.shiftId,e.person,e.at,e.action,e.fingerprint,envelope]]));
  if(e.action==='REGOLA'){
    const x=plan.settlement;
    if(!x||plan.shift||plan.report||plan.adjustment||e.role!=='amministratore'||x.id!==e.requestId||x.shiftId!==e.shiftId||x.person!==e.person||!Number.isSafeInteger(x.cents)||x.cents<=0||!['Entrata','Uscita'].includes(x.direction)||!['Poste','Postepay','Contanti'].includes(x.account))throw Error('Regolamento non valido.');
    requests.push(correzioneAppendTest_(audit,[[e.at,'REGOLA_RETTIFICA_PRESTAZIONE_TEST',e.actor,e.role,x.id,x.direction+' · '+x.account+' · '+e.shiftId]]));
  }else{
    if(plan.settlement)throw Error('Regolamento inatteso.');
    requests.push(correzioneAppendTest_(audit,[[e.at,'FLUSSO_PRESTAZIONI_TEST',e.actor,e.role,e.shiftId,e.action+' · '+(e.operation||'')+' · '+e.requestId]]));
  }
  return requests;
}
function contestoArchivioPrestazioniTest_(identity){
  const props=PropertiesService.getScriptProperties();
  if(!adminEmailConsentitaMulti_(props,identity)||props.getProperty('ENVIRONMENT')!=='DEV')
    throw Error('Accesso non autorizzato.');
  const book=archivioPonte_();
  if(!props.getProperty('SHIFT_CORRECTIONS_DEV_ARCHIVE_ID')||book.getId()!==props.getProperty('SHIFT_CORRECTIONS_DEV_ARCHIVE_ID')||
     !/archivio test prestazioni/i.test(book.getName()))throw Error('Archivio DEV non autorizzato.');
  return book;
}
function snapshotArchivioPrestazioniTest_(book,id){
  const schema=schemaFlussoPrestazioniTest_();
  const sheet=(n,h)=>correzioniSheetTest_(book,n,h);
  const rows=(sh,w)=>{const n=sh.getLastRow();if(n>30001)throw Error('Archivio troppo grande.');return n>1?sh.getRange(2,1,n-1,w).getValues():[];};
  const sh=sheet('Prestazioni',schema.shifts),all=rows(sh,22);
  const journal=sheet('Registro correzioni prestazioni',schema.journal);
  const audit=sheet('Audit',schema.audit);
  const journalRows=rows(journal,7),reg=leggiRegistroPrestazioniTest_(journalRows);
  const hits=[];all.forEach((v,i)=>{if(String(v[0])===id)hits.push(i);});
  if(hits.length!==1)throw Error('Prestazione assente o duplicata.');
  const i=hits[0],raw=all[i],row=normalizzaRigaCorrezionePrestazioneTest_(raw);
  if(sh.getRange(i+2,1,1,22).getFormulas()[0].some(Boolean))throw Error('Prestazione con formule.');
  const allDetails=rows(sheet('Dettaglio saldi',schema.details),4),details=allDetails.filter(d=>String(d[1])===id);
  const people=rows(sheet('Persone',schema.people),8).filter(p=>String(p[0]).trim().toLowerCase()===String(row[3]).trim().toLowerCase());
  if(people.length!==1)throw Error('Configurazione persona non univoca.');
  const context={otherRows:all.filter(r=>String(r[0]).trim()).map(normalizzaRigaCorrezionePrestazioneTest_),
    hasPaymentDetail:details.length>0,rateCents:denaroPonte_(people[0][3]),forfaitCents:denaroPonte_(people[0][5])};
  // Paid correction context is loaded separately, only when requested. Never infer a current rate.
  return {snapshot:{row,revision:revisioneArchivioPrestazioniTest_(raw,reg.events),events:reg.events,reports:reg.reports,calculationContext:context},
    paidContext:()=>{const plans=journalRows.map(r=>JSON.parse(r[6]));const p=riconciliaRettificaSaldataTest_(row,rows(sheet('Pagamenti',schema.payments),11),allDetails,context.otherRows);return Object.assign({},p,contestoRettifichePrecedentiTest_(plans,id,p.confirmedPaymentId,p.paidCents));},
    location:{sh,index:i+1},journal,audit};
}
/** Read-only admin preview: all authoritative inputs are loaded on the server. */
function anteprimaArchivioPrestazioniTest_(identity,cmd){
  const book=contestoArchivioPrestazioniTest_(identity);
  if(!cmd||cmd.action!=='CORREGGI'||cmd.operation==='RETTIFICA')throw Error('Operazione non disponibile.');
  const lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw Error('Archivio occupato.');
  try{
    const state=snapshotArchivioPrestazioniTest_(book,cmd.shiftId);
    return pianoFlussoPrestazioniTest_(state.snapshot,cmd,{role:'amministratore',id:identity},new Date().toISOString());
  }finally{lock.releaseLock();}
}
/** Intentionally unavailable until readers, central writers and migration pass integration tests. */
function salvaArchivioPrestazioniTest_(){
  throw Error('Scritture correzioni prestazioni non abilitate: collaudo integrazione necessario.');
}

/** Admin-only preview input. Never trust a client row, tariff or identity. */
function leggiArchivioPrestazioniTest_(identity,id){
  const book=contestoArchivioPrestazioniTest_(identity);
  if(typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('Prestazione non valida.');
  const lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw Error('Archivio occupato.');
  try{
    const {snapshot:s}=snapshotArchivioPrestazioniTest_(book,id);
    const history=storicoFlussoPrestazioniTest_(s.events,{role:'amministratore',id:identity}).filter(e=>e.shiftId===id);
    const paid=String(s.row[21]).trim()==='Saldato'||!!String(s.row[20]).trim()||s.calculationContext.hasPaymentDetail;
    return {test:true,id,revision:s.revision,values:s.row,history,canPreview:!paid&&String(s.row[14])!=='Annullato',paid,canSave:false};
  }finally{lock.releaseLock();}
}
function anteprimaInterfacciaPrestazioniTest_(identity,json){
  if(typeof json!=='string'||json.length>4000)throw Error('Richiesta non valida.');
  const cmd=JSON.parse(json);
  if(!cmd||cmd.action!=='CORREGGI'||!['MODIFICA','ANNULLA'].includes(cmd.operation)||cmd.reportId!==''||cmd.reportRevision!==null)throw Error('Operazione non disponibile.');
  const p=anteprimaArchivioPrestazioniTest_(identity,cmd);
  if(p.duplicate||!p.shift||!p.event||p.event.revision!==cmd.revision)throw Error('Anteprima non disponibile.');
  return {test:true,id:cmd.shiftId,revision:cmd.revision,requestId:cmd.requestId,operation:cmd.operation,before:p.event.before,after:p.shift.after,calculation:p.event.calculation,requiresNewAdminDecision:p.shift.requiresNewAdminDecision,canSave:false};
}

/** Read-only report queue in the signed administrator bridge. */
function elencoSegnalazioniPrestazioniTest_(identity){
 const book=contestoArchivioPrestazioniTest_(identity),lock=LockService.getScriptLock();
 if(!lock.tryLock(15000))throw Error('Archivio occupato.');
 try{
  const schema=schemaFlussoPrestazioniTest_(),sh=correzioniSheetTest_(book,'Registro correzioni prestazioni',schema.journal);
  const n=sh.getLastRow();if(n>30001)throw Error('Registro troppo grande.');
  const reg=leggiRegistroPrestazioniTest_(n>1?sh.getRange(2,1,n-1,7).getValues():[]);
  return proiezioneSegnalazioniAdminTest_(reg);
 }finally{lock.releaseLock();}
}
function proiezioneSegnalazioniAdminTest_(reg){
 if(!reg||!Array.isArray(reg.reports))throw Error('Registro non valido.');
 const open=reg.reports.filter(x=>['IN_ATTESA','IN_ESAME'].includes(x.status)),closed=reg.reports.filter(x=>!['IN_ATTESA','IN_ESAME'].includes(x.status));
 if(open.length>500)throw Error('Troppe segnalazioni aperte.');
 return {test:true,openCount:open.length,entries:open.slice().reverse().concat(closed.slice().reverse().slice(0,100)),canSave:false};
}
/** A decision is only a simulation until persistence and notification are enabled. */
function anteprimaDecisioneSegnalazioneTest_(identity,json){
 const book=contestoArchivioPrestazioniTest_(identity);
 if(typeof json!=='string'||json.length>4000)throw Error('Richiesta non valida.');
 const cmd=JSON.parse(json);
 if(!cmd||!['ESAMINA','RESPINGI'].includes(cmd.action)||typeof cmd.shiftId!=='string')throw Error('Decisione non disponibile.');
 const lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw Error('Archivio occupato.');
 try{
  const {snapshot}=snapshotArchivioPrestazioniTest_(book,cmd.shiftId);
  const p=pianoFlussoPrestazioniTest_(snapshot,cmd,{role:'amministratore',id:identity},new Date().toISOString());
  if(p.duplicate||!p.report||p.shift||p.adjustment)throw Error('Anteprima non valida.');
  return {test:true,requestId:cmd.requestId,reportId:p.report.id,status:p.report.status,canSave:false};
 }finally{lock.releaseLock();}
}

/**
 * Private transaction adapter. Not reachable from any portal.
 * The caller must own the single central writer lock, authenticate the actor,
 * and have verified the preview and the archive deployment. Until that is
 * achieved, salvaArchivioPrestazioniTest_ remains an unconditional denial.
 * A transport error is ambiguous; verify readback, never retry the batch.
 */
function eseguiPianoArchivioPrestazioniTest_(plan,location,journal,audit,adapter){
 if(!adapter||typeof adapter.apply!=='function'||typeof adapter.read!=='function'||typeof adapter.halt!=='function')throw Error('Adattatore transazione non valido.');
 const requests=richiesteArchivioPrestazioniTest_(plan,location,journal,audit);
 const expected=JSON.stringify(plan),requestId=plan.event.requestId;
 function matches(){
  const state=adapter.read(requestId);
  if(!state||!Array.isArray(state.envelopes)||!Number.isSafeInteger(state.auditCount)||state.auditCount<0)return false;
  if(state.envelopes.length!==1||JSON.stringify(state.envelopes[0])!==expected||state.auditCount!==1)return false;
  return !plan.shift||JSON.stringify(state.row)===JSON.stringify(plan.shift.after);
 }
 let ambiguous=false;
 try{adapter.apply(requests);}catch(e){ambiguous=true;}
 try{if(matches())return {test:true,requestId,verified:true,recovered:ambiguous};}
 catch(e){ambiguous=true;}
 // Must close the write gate for this archive before any further operation.
 // Adapter must provide a durable fence; do not retry even on a missing journal.
 adapter.halt(requestId);
 throw Error('Esito scrittura non verificato. Archivio bloccato: riconciliazione necessaria.');
}
