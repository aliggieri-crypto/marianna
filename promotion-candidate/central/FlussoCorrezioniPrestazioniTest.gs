/**
 * DEV: modello transazionale per il nuovo flusso prestazioni.
 * Funzioni private, nessun endpoint, nessun accesso a fogli o servizi.
 * L'adattatore centrale dovrà autenticare actor, leggere snapshot sotto lock,
 * verificare revisioni e applicare l'intero piano con una scrittura atomica.
 * Non attivare senza adeguamento dei lettori, dei pagamenti e dei portali.
 */
function pianoFlussoPrestazioniTest_(snapshot,cmd,actor,now){
  const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
  const validText=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max&&!/[\u0000-\u001f]/.test(v);
  if(!actor||!validText(actor.id,254)||!['amministratore','staff'].includes(actor.role)||
     (actor.role==='staff'&&!['sara','sonia'].includes(actor.id)))throw Error('Accesso non autorizzato.');
  if(!snapshot||!Array.isArray(snapshot.row)||snapshot.row.length!==22||
     !Array.isArray(snapshot.events)||!Array.isArray(snapshot.reports)||!validText(snapshot.revision,128)||
     !cmd||!uuid.test(cmd.requestId)||!uuid.test(cmd.shiftId)||cmd.shiftId!==String(snapshot.row[0])||
     !validText(cmd.revision,128)||!validText(now,40)||!Number.isFinite(Date.parse(now)))throw Error('Richiesta non valida.');
  const id=cmd.shiftId,person=String(snapshot.row[3]).trim().toLowerCase();
  if(!['sara','sonia'].includes(person)||actor.role==='staff'&&actor.id!==person)throw Error('Accesso non autorizzato.');
  const kind=cmd.action;
  const shapes={
    SEGNALA:['action','requestId','shiftId','revision','category','description'],
    ESAMINA:['action','requestId','shiftId','revision','reportId','reportRevision','reason'],
    RESPINGI:['action','requestId','shiftId','revision','reportId','reportRevision','reason'],
    CORREGGI:['action','requestId','shiftId','revision','operation','edit','reason','reportId','reportRevision']
  };
  if(!Object.prototype.hasOwnProperty.call(shapes,kind)||Object.keys(cmd).sort().join('|')!==shapes[kind].slice().sort().join('|')||
     (actor.role==='staff'?kind!=='SEGNALA':kind==='SEGNALA'))throw Error('Operazione non autorizzata.');
  const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
  const fingerprint=correzioneDigestTest_([actor.role,actor.id,canonical(cmd)]);
  const hits=snapshot.events.filter(e=>e.requestId===cmd.requestId);
  if(hits.length){
    if(hits.length!==1||hits[0].fingerprint!==fingerprint)throw Error('Identificativo richiesta già utilizzato.');
    return {duplicate:true,eventId:cmd.requestId,shiftId:id};
  }
  if(cmd.revision!==snapshot.revision)throw Error('Prestazione cambiata: aggiornare.');
  const reports=snapshot.reports;
  const event={requestId:cmd.requestId,shiftId:id,person,actor:actor.id,role:actor.role,at:now,action:kind,fingerprint,revision:snapshot.revision};
  const result={duplicate:false,event,shift:null,report:null,adjustment:null,notifications:[]};
  const notify=(role,target,type)=>result.notifications.push({role,target,type,eventId:cmd.requestId,shiftId:id});
  function openReport(){
    const match=reports.filter(x=>x.id===cmd.reportId&&x.shiftId===id&&x.person===person);
    if(match.length!==1||!['IN_ATTESA','IN_ESAME'].includes(match[0].status)||
       match[0].revision!==cmd.reportRevision)throw Error('Segnalazione cambiata o non disponibile.');
    return match[0];
  }
  function reportNext(report,status,reason){
    if(!Number.isSafeInteger(report.revision)||report.revision<1||report.revision>=Number.MAX_SAFE_INTEGER)
      throw Error('Revisione segnalazione non valida.');
    return Object.assign({},report,{status,revision:report.revision+1,decisionAt:now,decisionBy:actor.id,decisionReason:reason});
  }
  if(kind==='SEGNALA'){
    if(String(snapshot.row[14])==='Annullato')throw Error('Prestazione annullata.');
    if(!['DATA_ORARIO','ATTIVITA','RIMBORSI','NOTE','ALTRO'].includes(cmd.category)||!validText(cmd.description,500))throw Error('Segnalazione non valida.');
    if(reports.some(x=>x.shiftId===id&&x.person===person&&['IN_ATTESA','IN_ESAME'].includes(x.status)))throw Error('Esiste già una segnalazione aperta.');
    result.report={id:cmd.requestId,shiftId:id,person,category:cmd.category,description:cmd.description.trim(),status:'IN_ATTESA',revision:1,createdAt:now,shiftRevision:snapshot.revision};
    notify('admin','*','NUOVA_SEGNALAZIONE');return result;
  }
  if(!validText(cmd.reason,500))throw Error('Motivazione obbligatoria.');
  event.reason=cmd.reason.trim();
  if(kind==='ESAMINA'||kind==='RESPINGI'){
    const report=openReport();
    if(kind==='ESAMINA'&&report.status!=='IN_ATTESA')throw Error('Segnalazione già in esame.');
    result.report=reportNext(report,kind==='ESAMINA'?'IN_ESAME':'RESPINTA',event.reason);
    if(kind==='RESPINGI')notify('staff',person,'SEGNALAZIONE_RESPINTA');
    return result;
  }
  if(!['MODIFICA','ANNULLA','RETTIFICA'].includes(cmd.operation)||!snapshot.calculationContext)throw Error('Correzione non valida.');
  if(cmd.reportId===''&&cmd.reportRevision!==null)throw Error('Segnalazione non valida.');
  const report=cmd.reportId===''?null:openReport();
  const context=Object.assign({},snapshot.calculationContext,{role:'amministratore',reason:event.reason,operation:cmd.operation});
  const plan=pianoCorrezionePrestazioneTest_(snapshot.row,cmd.edit,context);
  event.operation=cmd.operation;event.before=plan.before;if(plan.effectiveBefore)event.effectiveBefore=plan.effectiveBefore;event.after=plan.after;event.corrected=plan.corrected||null;event.calculation=plan.calculation||null;
  if(plan.after!==null){
    result.shift={id,expectedRevision:snapshot.revision,after:plan.after,editable:plan.editable,requiresNewAdminDecision:plan.requiresNewAdminDecision};
  }else{
    result.adjustment={id:cmd.requestId,shiftId:id,person,paymentId:plan.paymentId,deltaCents:plan.deltaCents,direction:plan.direction,
      status:plan.deltaCents===0?'NESSUNA_DIFFERENZA':'PENDENTE',previousIds:(context.previousIds||[]).slice(),corrected:plan.corrected,calculation:plan.calculation,reason:event.reason,createdAt:now};
  }
  if(report){
    result.report=Object.assign(reportNext(report,'ACCOLTA',event.reason),{correctionId:cmd.requestId});
    notify('staff',person,'SEGNALAZIONE_ACCOLTA');
  }
  notify('staff',person,'PRESTAZIONE_CORRETTA');notify('marianna','*','PRESTAZIONE_CORRETTA');
  // Event, report, adjustment, shift and notifications are one commit, never separate success responses.
  return result;
}

/** Privacy projection for the new journal; caller must authenticate even read-only roles. */
function storicoFlussoPrestazioniTest_(events,actor){
  if(!Array.isArray(events)||!actor||!['amministratore','marianna','staff'].includes(actor.role)||
     typeof actor.id!=='string'||!actor.id.trim()||actor.role==='staff'&&!['sara','sonia'].includes(actor.id))throw Error('Accesso non autorizzato.');
  return events.filter(e=>e&&e.action==='CORREGGI'&&(actor.role!=='staff'||e.person===actor.id)).map(e=>{
    if(actor.role==='amministratore')return JSON.parse(JSON.stringify(e));
    const safe=row=>Array.isArray(row)?{date:row[2],start:row[5],end:row[6],hours:row[7],activity:row[8],mezzo:row[9],ticket:row[10],forfait:row[11],status:row[14]}:null;
    return {shiftId:e.shiftId,person:e.person,at:e.at,operation:e.operation,before:safe(e.effectiveBefore||e.before),after:safe(e.after||e.corrected)};
  });
}
