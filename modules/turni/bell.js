'use strict';
// Private read-only projection of turni notifications into the existing bell.
// The journal is authoritative; never return notes, actor identities or raw rows.
const TurniBell=(()=>{
 const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
 const fmt=new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const period=r=>fmt.format(new Date(r.start))+' – '+fmt.format(new Date(r.end));
 const titles={shiftCreated:'Nuovo turno',weeklySeriesCreated:'Nuova serie di turni',shiftResponded:'Risposta alla proposta',shiftChangeProposed:'Proposta di modifica del turno',shiftCancelled:'Turno annullato',shiftReplaced:'Turno sostituito',impedimentReported:'Impedimento segnalato',attendanceCorrectionRequested:'Richiesta correzione timbrature',attendanceCorrectionApproved:'Correzione timbrature approvata',attendanceCorrectionRejected:'Correzione timbrature rifiutata'};
 function project(D,state,actor,roster,names,now,cfg,digest,journalOnly=false){
  check(actor&&['admin','owner','staff'].includes(actor.role)&&typeof digest==='function'&&Number.isSafeInteger(now)&&cfg&&Number.isSafeInteger(cfg.activeFrom)&&cfg.activeFrom>0,'INVALID_NOTICE_CONFIG');
  D.view(state,actor,roster);
  if(now<cfg.activeFrom)return [];
  const staff=actor.role==='staff',events=[],keys=new Set(),byId=new Map(state.shifts.map(r=>[r.id,r]));
  function add(id,time,title,detail,target,mailActor=null){
   const key=digest(JSON.stringify(['turni-bell-v1',actor.role,actor.id,id]));
   check(/^[a-f0-9]{64}$/.test(key)&&!keys.has(key),'INVALID_NOTICE_EVIDENCE');
   check(target&&['shift','request'].includes(target.kind)&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(target.id),'INVALID_NOTICE_EVIDENCE');
   keys.add(key);events.push({key,time,title,detail,section:'turniplan',turni:true,target,...(journalOnly?{mailActor}:{})});
  }
  for(const e of state.journal){
   if(e.actorId===actor.id)continue;
   const at=Date.parse(e.at);if(!Number.isFinite(at)||at<cfg.activeFrom||at>now)continue;
   const mailActor=e.actorRole==='staff'?e.actorId:e.actorRole==='owner'?'marianna':e.actorRole==='admin'?'amministratore':null;
   if(['availabilityOpened','availabilityAnswered','availabilityClosed'].includes(e.kind)){
    const r=e.next,current=state.requests.find(q=>q.id===e.entityId);
    if(!r||!current||!Array.isArray(r.responses)||!Array.isArray(current.responses))continue;
    if(staff&&(e.actorRole==='staff'||!current.responses.some(a=>a.personId===actor.id)))continue;
    if(e.kind==='availabilityAnswered'&&(!roster.includes(e.actorId)||staff))continue;
    const title=e.kind==='availabilityOpened'?'Richiesta di disponibilità':e.kind==='availabilityAnswered'?'Disponibilità aggiornata':r.status==='cancelled'?'Richiesta di disponibilità annullata':'Richiesta di disponibilità chiusa';
    const detail=(e.kind==='availabilityAnswered'?(names[e.actorId]||'Collaboratrice')+' · ':'')+r.from+' – '+r.to;
    add(['journal',e.id,e.kind],at,title,detail,{kind:'request',id:r.id},mailActor);continue;
   }
   if(!Object.hasOwn(titles,e.kind))continue;
   const rows=e.kind==='weeklySeriesCreated'?e.next:[e.next,e.replacement,e.originalAfter].filter(Boolean);
   check(Array.isArray(rows),'INVALID_NOTICE_EVIDENCE');
   const visible=rows.filter(r=>r&&roster.includes(r.personId)&&(!staff||r.personId===actor.id));
   if(!visible.length)continue;
   // A replacement accepted by another staff member can cancel this
   // member's original shift. Only that original row is visible to her.
   if(staff&&e.actorRole==='staff'&&!(e.kind==='shiftResponded'&&e.originalAfter?.personId===actor.id&&e.originalAfter.status==='cancelled'&&e.next?.id!==e.originalAfter.id))continue;
   const r=visible[0],current=byId.get(r.id);
   if(!current)continue;
   const title=e.kind==='shiftResponded'&&r.id!==e.next.id?'Turno sostituito':e.kind==='shiftCreated'?(r.status==='confirmed'?'Turno confermato':'Nuova proposta di turno'):e.kind==='shiftResponded'?(r.status==='confirmed'?'Turno confermato':'Proposta di turno rifiutata'):titles[e.kind];
   let detail;
   if(e.kind==='weeklySeriesCreated')detail=visible.length+' turni '+(r.status==='confirmed'?'confermati':'proposti')+' · dal '+fmt.format(new Date(r.start));
   else detail=period(r);
   if(!staff)detail=(names[r.personId]||'Collaboratrice')+' · '+detail;
   if(e.kind==='shiftReplaced'&&visible.length>1)detail+=' · Consulta il nuovo turno nel calendario.';
   if(current.status!==r.status)detail+=' · Stato aggiornato nel calendario.';
   add(['journal',e.id,e.kind],at,title,detail,{kind:'shift',id:r.id},mailActor);
  }
  // The current actionable notices are derived without creating a transport
  // claim. Read status uses the existing per-recipient notification ledger.
  if(journalOnly)return events.sort((a,b)=>a.time-b.time||a.key.localeCompare(b.key));
  const plan=D.notificationPlan({...state,notificationLedger:[]},now,{...cfg,channelsByKind:{review:['portal'],reminder:['portal']}},actor.role==='admin'?[actor.id]:[],roster);
  for(const n of plan.candidates){
   if(n.channel!=='portal'||n.recipientId!==actor.id||(staff?n.kind!=='reminder':n.kind!=='review'))continue;
   const r=byId.get(n.shiftId);if(!r)continue;
   const reviewTitles={attendanceCorrectionPending:'Correzione timbrature in attesa di verifica',performanceSaveUncertain:'Registrazione della prestazione da verificare',performanceNotWritten:'Tentativo non eseguito da sbloccare',missingClockIn:'Entrata non timbrata',missingClockOut:'Uscita non timbrata',overnightReview:'Turno oltre mezzanotte da verificare',dstReview:'Cambio ora da verificare',timeCorrectionRequired:'Orari effettivi da verificare',performanceAnnulled:'Prestazione collegata annullata',draftNotSaved:'Bozza da completare'};
   const title=staff?'Promemoria del prossimo turno':reviewTitles[n.reason]||'Turno da verificare';
   const detail=(staff?'':(names[r.personId]||'Collaboratrice')+' · ')+period(r)+(staff?'':' · Controlla il calendario e le prestazioni.');
   add(['due',n.key],n.due,title,detail,{kind:'shift',id:r.id});
  }
  return events.sort((a,b)=>b.time-a.time||a.key.localeCompare(b.key));
 }
 // Separate, opt-in staff mail projection. Use the same recipient-specific
 // journal key as the bell, but never include names, times, notes or links.
 function staffMail(D,state,person,roster,now,cfg,digest){
  check(roster.includes(person),'INVALID_RECIPIENTS');
  const titles=new Set(['Nuova proposta di turno','Turno confermato','Nuova serie di turni','Proposta di modifica del turno','Turno annullato','Turno sostituito']);
  return project(D,state,{role:'staff',id:person},roster,{},now,cfg,digest,true)
   .filter(e=>e.target.kind==='shift'&&titles.has(e.title))
   .map(e=>({key:e.key,time:e.time,title:e.title,description:'È presente un aggiornamento dei tuoi turni. Accedi al tuo portale personale TEST, sezione I miei turni.'}));
 }
 return Object.freeze({project,staffMail});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniBell;
