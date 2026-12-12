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
function contestoArchivioPrestazioniTest_(identity,role='amministratore'){
  const props=PropertiesService.getScriptProperties();
  if(props.getProperty('ENVIRONMENT')!=='DEV'||!(role==='amministratore'?adminEmailConsentitaMulti_(props,identity):role==='staff'&&['sara','sonia'].includes(identity)&&props.getProperty('STAFF_CENTRAL_WRITES_TEST')==='true'))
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
  const historicalRows=all.filter(r=>String(r[0]).trim()).map(normalizzaRigaCorrezionePrestazioneTest_),plans=journalRows.map(r=>JSON.parse(r[6]));
  const context={otherRows:righeEffettiveRettificheTest_(historicalRows,plans),
    hasPaymentDetail:details.length>0,rateCents:denaroPonte_(people[0][3]),forfaitCents:denaroPonte_(people[0][5])};
  // Paid correction context is loaded separately, only when requested. Never infer a current rate.
  return {snapshot:{row,revision:revisioneArchivioPrestazioniTest_(raw,reg.events),events:reg.events,reports:reg.reports,calculationContext:context},
    paidContext:()=>{const p=riconciliaRettificaSaldataTest_(row,rows(sheet('Pagamenti',schema.payments),11),allDetails,historicalRows);verificaCatenaRettificheTest_(plans,row);return Object.assign({},p,contestoRettifichePrecedentiTest_(plans,id,p.confirmedPaymentId,p.paidCents));},
    originalPayment:()=>riconciliaRettificaSaldataTest_(row,rows(sheet('Pagamenti',schema.payments),11),allDetails,historicalRows),
    location:{sh,index:i+1},journal,audit,plans};
}
/** Read-only admin preview: all authoritative inputs are loaded on the server. */
function anteprimaArchivioPrestazioniTest_(identity,cmd){
  const book=contestoArchivioPrestazioniTest_(identity);
  if(!cmd||cmd.action!=='CORREGGI'||!['MODIFICA','ANNULLA','RETTIFICA'].includes(cmd.operation))throw Error('Operazione non disponibile.');
  const lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw Error('Archivio occupato.');
  try{
    const state=snapshotArchivioPrestazioniTest_(book,cmd.shiftId);
    preparaContestoRettificaArchivioTest_(state,cmd);
    return pianoFlussoPrestazioniTest_(state.snapshot,cmd,{role:'amministratore',id:identity},new Date().toISOString());
  }finally{lock.releaseLock();}
}
/** Activation is deliberately separate from deployment. No browser flag enables writes. */
function scritturePrestazioniAbilitateTest_(){
 if(typeof PropertiesService==='undefined')return false;
 const p=PropertiesService.getScriptProperties();
 return p.getProperty('ENVIRONMENT')==='DEV'&&p.getProperty('STAFF_CENTRAL_WRITES_TEST')==='true'&&
 p.getProperty('SHIFT_CORRECTIONS_ENABLED_TEST')==='true'&&p.getProperty('SHIFT_CORRECTIONS_CENTRAL_VERIFIED_TEST')==='true'&&
 !p.getProperty('SHIFT_CORRECTIONS_UNCERTAIN_TEST');
}
/** A preview fingerprint binds the actual recalculated result, not transient timestamps. */
function improntaAnteprimaPrestazioniTest_(plan){
 if(!plan||plan.duplicate||!plan.event)throw Error('Anteprima non valida.');
 const e=plan.event,r=plan.report;
 return correzioneDigestTest_([e.fingerprint,e.before||null,e.effectiveBefore||null,e.after||null,e.corrected||null,e.calculation||null,
 plan.shift,plan.adjustment?{paymentId:plan.adjustment.paymentId,deltaCents:plan.adjustment.deltaCents,previousIds:plan.adjustment.previousIds||[],status:plan.adjustment.status}:null,
 r?{id:r.id,status:r.status,revision:r.revision,reason:r.decisionReason||'',correctionId:r.correctionId||''}:null]);
}
function anteprimaConfermaPrestazioniTest_(plan){
 return scritturePrestazioniAbilitateTest_()?{canSave:true,previewDigest:improntaAnteprimaPrestazioniTest_(plan)}:{canSave:false};
}
/** Authenticated administrator route. Replan under central lock and fence any uncertain write. */
function salvaArchivioPrestazioniTest_(identity,json,digest,confirmed){return salvaFlussoPrestazioniCentraleTest_(identity,'amministratore',json,digest,confirmed);}
function salvaFlussoPrestazioniCentraleTest_(identity,role,json,digest,confirmed){
 if(!scritturePrestazioniAbilitateTest_())throw Error('Scritture correzioni prestazioni non abilitate: collaudo integrazione necessario.');
 const book=contestoArchivioPrestazioniTest_(identity,role);
 if(confirmed!==true||typeof json!=='string'||json.length>4000||typeof digest!=='string'||!/^[0-9a-f]{64}$/.test(digest))throw Error('Conferma non valida.');
 const cmd=JSON.parse(json);
 if(!cmd||!(role==='staff'?cmd.action==='SEGNALA':role==='amministratore'&&['CORREGGI','ESAMINA','RESPINGI'].includes(cmd.action))||cmd.action==='CORREGGI'&&!['MODIFICA','ANNULLA','RETTIFICA'].includes(cmd.operation))throw Error('Operazione non disponibile.');
 const lock=LockService.getScriptLock();if(!lock.tryLock(20000))throw Error('Archivio occupato.');
 try{
  if(!scritturePrestazioniAbilitateTest_())throw Error('Scritture non abilitate.');
  const state=snapshotArchivioPrestazioniTest_(book,cmd.shiftId);
  preparaContestoRettificaArchivioTest_(state,cmd);
  const plan=pianoFlussoPrestazioniTest_(state.snapshot,cmd,{role,id:identity},new Date().toISOString());
  const props=PropertiesService.getScriptProperties(),flag='SHIFT_CORRECTIONS_UNCERTAIN_TEST';
  function journalPlans(id){
   const n=state.journal.getLastRow();if(n>30001)throw Error('Registro troppo grande.');
   const rows=n>1?state.journal.getRange(2,1,n-1,7).getValues():[];
   leggiRegistroPrestazioniTest_(rows);
   return rows.filter(r=>r[0]===id).map(r=>JSON.parse(r[6]));
  }
  function auditCount(id){
   const n=state.audit.getLastRow();if(n>30001)throw Error('Registro troppo grande.');
   const rows=n>1?state.audit.getRange(2,1,n-1,6).getValues():[];
   return rows.filter(r=>r[1]==='FLUSSO_PRESTAZIONI_TEST'&&r[4]===cmd.shiftId&&String(r[5]).endsWith(' · '+id)&&r[2]===identity&&r[3]===role).length;
  }
  if(plan.duplicate){
   const existing=journalPlans(cmd.requestId);
   if(existing.length!==1||auditCount(cmd.requestId)!==1||improntaAnteprimaPrestazioniTest_(existing[0])!==digest)throw Error('Richiesta da riconciliare.');
   return {test:true,requestId:cmd.requestId,verified:true,duplicate:true};
  }
  if(improntaAnteprimaPrestazioniTest_(plan)!==digest)throw Error('Anteprima cambiata: ricalcolare.');
  if(typeof Sheets==='undefined'||!Sheets.Spreadsheets)throw Error('Servizio Sheets avanzato non configurato.');
  // Fence before transmitting. A terminated invocation must leave the gate closed.
  props.setProperty(flag,cmd.requestId);
  const result=eseguiPianoArchivioPrestazioniTest_(plan,state.location,state.journal,state.audit,{
   apply:requests=>{SpreadsheetApp.flush();Sheets.Spreadsheets.batchUpdate({requests},book.getId());},
   read:id=>{
    const row=normalizzaRigaCorrezionePrestazioneTest_(state.location.sh.getRange(state.location.index+1,1,1,22).getValues()[0]);
    return {envelopes:journalPlans(id),auditCount:auditCount(id),row};
   },
   halt:id=>props.setProperty(flag,id)
  });
  props.deleteProperty(flag);
  return Object.assign({},result,{duplicate:false});
 }finally{lock.releaseLock();}
}

/** Admin-only preview input. Never trust a client row, tariff or identity. */
function leggiArchivioPrestazioniTest_(identity,id){
  const book=contestoArchivioPrestazioniTest_(identity);
  if(typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('Prestazione non valida.');
  const lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw Error('Archivio occupato.');
  try{
    const {snapshot:s,plans}=snapshotArchivioPrestazioniTest_(book,id);
    const history=storicoFlussoPrestazioniTest_(s.events,{role:'amministratore',id:identity}).filter(e=>e.shiftId===id);
    const paid=String(s.row[21]).trim()==='Saldato'||!!String(s.row[20]).trim()||s.calculationContext.hasPaymentDetail;
    const records=statoRettificheSaldateTest_(plans).records.filter(a=>a.shiftId===id);
    const effective=records.length?verificaCatenaRettificheTest_(plans,s.row):s.row;
    return {test:true,id,revision:s.revision,values:effective,originalValues:s.row,history,canPreview:!paid&&String(s.row[14])!=='Annullato',canAdjust:paid&&s.row[21]==='Saldato'&&s.row[14]==='Approvato'&&!records.some(a=>a.status==='PENDENTE'),paid,canSave:false};
  }finally{lock.releaseLock();}
}
function anteprimaInterfacciaPrestazioniTest_(identity,json){
  if(typeof json!=='string'||json.length>4000)throw Error('Richiesta non valida.');
  const cmd=JSON.parse(json);
  if(!cmd||cmd.action!=='CORREGGI'||!['MODIFICA','ANNULLA','RETTIFICA'].includes(cmd.operation)||(cmd.reportId===''?cmd.reportRevision!==null:typeof cmd.reportId!=='string'||!Number.isSafeInteger(cmd.reportRevision)))throw Error('Operazione non disponibile.');
  const p=anteprimaArchivioPrestazioniTest_(identity,cmd);
  if(p.duplicate||!p.event||p.event.revision!==cmd.revision||(cmd.operation==='RETTIFICA'?(!p.adjustment||p.shift):!p.shift))throw Error('Anteprima non disponibile.');
  return {test:true,id:cmd.shiftId,revision:cmd.revision,requestId:cmd.requestId,operation:cmd.operation,before:p.event.effectiveBefore||p.event.before,after:p.shift?p.shift.after:p.adjustment.corrected,calculation:p.event.calculation,requiresNewAdminDecision:!!(p.shift&&p.shift.requiresNewAdminDecision),...(p.adjustment?{adjustment:{deltaCents:p.adjustment.deltaCents,direction:p.adjustment.direction,status:p.adjustment.status}}:{}),...anteprimaConfermaPrestazioniTest_(p)};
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
  return {test:true,requestId:cmd.requestId,reportId:p.report.id,status:p.report.status,...anteprimaConfermaPrestazioniTest_(p)};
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


/** Signed staff bridge only: the person is verified before accessing the archive. */
function anteprimaSegnalazioneCentraleTest_(person,data){
 const book=contestoArchivioPrestazioniTest_(person,'staff');
 if(!data||Object.keys(data).sort().join(',')!=='category,description,person,requestId,shiftId'||data.person!==person)throw Error('Richiesta non valida.');
 const lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw Error('Archivio occupato.');
 try{
  const {snapshot}=snapshotArchivioPrestazioniTest_(book,data.shiftId);
  const cmd={action:'SEGNALA',requestId:data.requestId,shiftId:data.shiftId,revision:snapshot.revision,category:data.category,description:data.description};
  const plan=pianoFlussoPrestazioniTest_(snapshot,cmd,{role:'staff',id:person},new Date().toISOString());
  if(plan.duplicate||!plan.report)throw Error('Segnalazione non disponibile.');
  return {test:true,person,id:cmd.shiftId,category:cmd.category,description:plan.report.description,command:cmd,...anteprimaConfermaPrestazioniTest_(plan)};
 }finally{lock.releaseLock();}
}
function salvaSegnalazioneCentraleTest_(person,data){
 if(!data||Object.keys(data).sort().join(',')!=='command,confirmed,digest,person'||data.person!==person||typeof data.command!=='string')throw Error('Richiesta non valida.');
 return salvaFlussoPrestazioniCentraleTest_(person,'staff',data.command,data.digest,data.confirmed);
}


/** Reconcile the original and all previous settled differences before another correction. */
function preparaContestoRettificaArchivioTest_(state,cmd){
 if(cmd.action!=='CORREGGI'||cmd.operation!=='RETTIFICA'||state.snapshot.events.some(e=>e.requestId===cmd.requestId))return;
 const paid=state.paidContext();
 if(paid.previousIds.length&&(!Array.isArray(paid.effectiveBefore)||paid.effectiveBefore.length!==22))throw Error('Rettifica precedente presente: riconciliazione necessaria.');
 // An accompaniment has no recoverable hourly rate. Do not invent one.
 if(state.snapshot.row[8]==='Accompagnamento'&&cmd.edit&&cmd.edit.activity!=='Accompagnamento')throw Error('Tariffa oraria storica non verificabile.');
 Object.assign(state.snapshot.calculationContext,paid);
}


/** Read the authoritative journal, not a client-calculated amount. */
function leggiPianiRettificheArchivioTest_(book){
 const schema=schemaFlussoPrestazioniTest_(),journal=correzioniSheetTest_(book,'Registro correzioni prestazioni',schema.journal);
 const n=journal.getLastRow();if(n>30001)throw Error('Registro troppo grande.');
 const rows=n>1?journal.getRange(2,1,n-1,7).getValues():[];
 leggiRegistroPrestazioniTest_(rows);
 const plans=rows.map(r=>JSON.parse(r[6]));
 statoRettificheSaldateTest_(plans);
 return {journal,plans};
}
function proiezioneRettificheAdminTest_(plans){
 const records=statoRettificheSaldateTest_(plans).records,open=records.filter(a=>a.status==='PENDENTE'),closed=records.filter(a=>a.status!=='PENDENTE');
 if(open.length>500)throw Error('Troppe rettifiche pendenti.');
 const project=a=>({id:a.id,shiftId:a.shiftId,person:a.person,createdAt:a.createdAt,status:a.status,direction:a.direction,deltaCents:a.deltaCents,reason:a.reason,
  revision:correzioneDigestTest_(a),serviceDate:a.corrected[2],paymentId:a.paymentId,settlement:a.settlement||null});
 return {test:true,pendingPayCents:rettificaSommaTest_(open.filter(a=>a.deltaCents>0).map(a=>a.deltaCents)),
  pendingRecoverCents:rettificaSommaTest_(open.filter(a=>a.deltaCents<0).map(a=>-a.deltaCents)),
  pendingCount:open.length,closedCount:closed.length,entries:open.slice().reverse().concat(closed.slice().reverse().slice(0,200)).map(project),canSave:scritturePrestazioniAbilitateTest_()};
}
function elencoRettificheArchivioTest_(identity){
 const book=contestoArchivioPrestazioniTest_(identity),lock=LockService.getScriptLock();
 if(!lock.tryLock(15000))throw Error('Archivio occupato.');
 try{return proiezioneRettificheAdminTest_(leggiPianiRettificheArchivioTest_(book).plans);}finally{lock.releaseLock();}
}
function improntaRegolamentoArchivioTest_(p){
 if(!p||p.duplicate||!p.event||!p.settlement)throw Error('Anteprima non valida.');
 return correzioneDigestTest_([p.event.fingerprint,p.settlement]);
}
function verificaOrigineRettificaArchivioTest_(book,plans,cmd){
 const original=plans.find(p=>p.adjustment&&p.adjustment.id===cmd.adjustmentId);
 if(!original||!original.event||!Array.isArray(original.event.before))throw Error('Rettifica originale non disponibile.');
 const a=original.adjustment,state=snapshotArchivioPrestazioniTest_(book,a.shiftId),payment=state.originalPayment();
 if(payment.confirmedPaymentId!==a.paymentId||JSON.stringify(state.snapshot.row)!==JSON.stringify(original.event.before))throw Error('Pagamento originale cambiato: riconciliare.');
 return state;
}
function regolamentoArchivioRettificheTest_(identity,json,digest,confirmed,write){
 if(write&&!scritturePrestazioniAbilitateTest_())throw Error('Scritture correzioni prestazioni non abilitate.');
 const book=contestoArchivioPrestazioniTest_(identity);
 if(typeof json!=='string'||json.length>1800||write&&(confirmed!==true||typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest)))throw Error('Conferma non valida.');
 const cmd=JSON.parse(json),lock=LockService.getScriptLock();
 if(!lock.tryLock(20000))throw Error('Archivio occupato.');
 try{
  if(write&&!scritturePrestazioniAbilitateTest_())throw Error('Scritture non abilitate.');
  const {journal,plans}=leggiPianiRettificheArchivioTest_(book);
  const now=new Date(),today=Utilities.formatDate(now,'Europe/Rome','yyyy-MM-dd');
  const plan=pianoRegolamentoRettificaTest_(plans,cmd,{role:'amministratore',id:identity},now.toISOString(),today);
  const state=verificaOrigineRettificaArchivioTest_(book,plans,cmd);
  function auditCount(id){
   const n=state.audit.getLastRow();if(n>30001)throw Error('Registro troppo grande.');
   const rows=n>1?state.audit.getRange(2,1,n-1,6).getValues():[];
   return rows.filter(r=>r[1]==='REGOLA_RETTIFICA_PRESTAZIONE_TEST'&&r[4]===id&&r[2]===identity&&r[3]==='amministratore').length;
  }
  if(plan.duplicate){
   const existing=plans.filter(p=>p.event.requestId===cmd.requestId);
   if(!write||existing.length!==1||auditCount(cmd.requestId)!==1||improntaRegolamentoArchivioTest_(existing[0])!==digest)throw Error('Regolamento da riconciliare.');
   return {test:true,requestId:cmd.requestId,verified:true,duplicate:true};
  }
  if(leggiMovimentiEsterniTest_(book).some(x=>x.id===cmd.requestId))throw Error('Identificativo movimento già presente.');
  const hash=improntaRegolamentoArchivioTest_(plan);
  if(!write)return {test:true,requestId:cmd.requestId,settlement:plan.settlement,canSave:scritturePrestazioniAbilitateTest_(),previewDigest:hash};
  if(hash!==digest)throw Error('Anteprima cambiata: ricalcolare.');
  if(typeof Sheets==='undefined'||!Sheets.Spreadsheets)throw Error('Servizio Sheets avanzato non configurato.');
  const props=PropertiesService.getScriptProperties(),flag='SHIFT_CORRECTIONS_UNCERTAIN_TEST';
  props.setProperty(flag,cmd.requestId);
  const result=eseguiPianoArchivioPrestazioniTest_(plan,null,journal,state.audit,{
   apply:requests=>{SpreadsheetApp.flush();Sheets.Spreadsheets.batchUpdate({requests},book.getId());},
   read:id=>{const p=leggiPianiRettificheArchivioTest_(book).plans;return {envelopes:p.filter(x=>x.event.requestId===id),auditCount:auditCount(id)};},
   halt:id=>props.setProperty(flag,id)
  });
  props.deleteProperty(flag);
  return Object.assign({},result,{duplicate:false});
 }finally{lock.releaseLock();}
}
function anteprimaRegolamentoArchivioTest_(identity,json){return regolamentoArchivioRettificheTest_(identity,json,'',false,false);}
function salvaRegolamentoArchivioTest_(identity,json,digest,confirmed){return regolamentoArchivioRettificheTest_(identity,json,digest,confirmed,true);}
