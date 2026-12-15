'use strict';
// Candidate adapter to the existing TEST registration service.
// Private, no route or Apps Script trigger. The caller derives identity
// from the signed guard and holds the central writer lock for evidence reads.
const TurniLegacyAdapter=(()=>{
 const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
 const roleMap={admin:'amministratore',owner:'marianna',staff:'assistente'};
 function create({H,E,digest,archive,authorized,validate,save,normalizeRow,date,cents,readPlans,effectiveRows,verifyFence=null}){
  check([digest,archive,authorized,validate,save,normalizeRow,date,cents,readPlans,effectiveRows].every(f=>typeof f==='function'),'SERVER_NOT_CONFIGURED');
  function rows(sh,width){const n=sh.getLastRow();check(Number.isSafeInteger(n)&&n>=1&&n<=30001,'LEGACY_ARCHIVE_LIMIT');return n===1?[]:sh.getRange(2,1,n-1,width).getValues();}
  function sheets(){
   const b=archive(),sh=b.getSheetByName('Prestazioni'),audit=b.getSheetByName('Audit');
   check(sh&&audit&&b.getSheetByName('Registro correzioni prestazioni'),'LEGACY_SCHEMA_REQUIRED');
   return {b,sh,audit};
  }
  function entry(r){
   const v=normalizeRow(r);
   check(Array.isArray(v)&&v.length===22,'INVALID_PERFORMANCE_EVIDENCE');
   return {id:String(v[0]),person:String(v[3]),date:date(v[2]),start:String(v[5]),end:String(v[6]),activity:String(v[8]),mezzo:String(v[9]||''),ticketCents:cents(v[10]),withForfait:v[8]==='Accompagnamento',notes:String(v[19]||''),source:String(v[16]),verificationStatus:String(v[14]||'')};
  }
  function readAuthoritative(q){
   const {b,sh,audit}=sheets(),all=rows(sh,22),hits=[];
   for(let i=0;i<all.length;i++)if(String(all[i][0])===q.performanceId)hits.push(i);
   check(hits.length===1,'PERFORMANCE_SAVE_REVIEW_REQUIRED');
   check(!sh.getRange(hits[0]+2,1,1,22).getFormulas()[0].some(Boolean),'INVALID_PERFORMANCE_EVIDENCE');
   const plans=readPlans(b);
   // A correction can overwrite the original fields in Prestazioni.
   // Do not guess its previous version from an unverified history chain.
   check(!plans.some(p=>p.event.shiftId===q.performanceId&&p.event.action==='CORREGGI'),'PERFORMANCE_SAVE_REVIEW_REQUIRED');
   const raw=entry(all[hits[0]]),effective=effectiveRows(all,plans).filter(r=>String(r[0])===q.performanceId).map(entry);
   const auditRows=rows(audit,6).filter(r=>String(r[4])===q.performanceId&&String(r[1])==='REGISTRA_PRESTAZIONE_TEST').map(r=>({id:String(r[4]),operation:String(r[1]),identity:String(r[2]),role:String(r[3])}));
   // Manual append may have escaped formula-like notes. Only accept an
   // alternate representation if it matches the reserved digest exactly.
   let original=raw;
   if(digest(H.canonical(H.normalized(raw)))!==q.expectedDigest&&q.originalActorRole!=='staff'&&/^'[\s]*[=+@\-]/.test(raw.notes))
    original={...raw,notes:raw.notes.slice(1)};
   return E.verify(H,digest,q,[original],effective,auditRows);
  }
  // Explicit manager-selected ID only. No search by person/time, no write to
  // Prestazioni, no automatic inference of a corrected registration.
  function readManualAssociation(q){
   check(q&&q.operation==='linkPerformance'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(q.performanceId),'INVALID_PERFORMANCE_EVIDENCE');
   const {b,sh,audit}=sheets(),all=rows(sh,22),audits=rows(audit,6);
   const hits=all.map((r,i)=>String(r[0])===q.performanceId?i:-1).filter(i=>i>=0);
   const events=audits.map((r,i)=>String(r[4])===q.performanceId&&String(r[1])==='REGISTRA_PRESTAZIONE_TEST'?i:-1).filter(i=>i>=0);
   check(hits.length===1&&events.length===1,'PERFORMANCE_SAVE_REVIEW_REQUIRED');
   check(!sh.getRange(hits[0]+2,1,1,22).getFormulas()[0].some(Boolean)&&!audit.getRange(events[0]+2,1,1,6).getFormulas()[0].some(Boolean),'INVALID_PERFORMANCE_EVIDENCE');
   const plans=readPlans(b);
   check(!plans.some(p=>p.event.shiftId===q.performanceId&&p.event.action==='CORREGGI'),'PERFORMANCE_SAVE_REVIEW_REQUIRED');
   const raw=entry(all[hits[0]]),current=effectiveRows(all,plans).filter(r=>String(r[0])===q.performanceId).map(entry);
   const event=audits[events[0]],identity=String(event[2]||'').trim().toLowerCase();
   const sources={amministratore:'Admin manuale TEST',marianna:'Marianna manuale TEST',assistente:'Area personale TEST'};
   const role=String(event[3]);
   check(Object.hasOwn(sources,role)&&raw.source===sources[role]&&identity.length>0&&(role!=='assistente'||identity===q.personId),'INVALID_PERFORMANCE_EVIDENCE');
   check(raw.person===q.personId&&current.length===1&&current[0].person===q.personId&&['In attesa','Approvato'].includes(raw.verificationStatus)&&['In attesa','Approvato'].includes(current[0].verificationStatus),'PERFORMANCE_SAVE_REVIEW_REQUIRED');
   // The manager's explicit association is distinct from a reservation.
   // Return only the evidence needed by the domain, never the legacy row.
   const result={id:q.performanceId,personId:q.personId,shiftId:q.shiftId,origin:'explicitManualAssociation',status:'registered'};
   if(q.preview===true){
    const row=current[0],fingerprint=digest(H.canonical({payload:H.normalized(row),source:row.source,state:row.verificationStatus,registrationRole:role,registrationActor:identity}));
    check(/^[a-f0-9]{64}$/.test(fingerprint),'INVALID_PERFORMANCE_EVIDENCE');
    return {...result,preview:{performanceId:row.id,date:row.date,start:row.start,end:row.end,activity:row.activity,state:row.verificationStatus,fingerprint}};
   }
   return result;
  }
  // Search is a bounded, role-scoped choice list, never an association.
  // Every chosen ID still requires the separate verified preview and commit.
  function readManualCandidates(q){
   check(q&&typeof q.personId==='string'&&typeof q.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(q.date)&&Array.isArray(q.excludedIds),'INVALID_COMMAND');
   const {b,sh}=sheets(),all=rows(sh,22),plans=readPlans(b),excluded=new Set(q.excludedIds);
   for(const p of plans)if(p.event.action==='CORREGGI')excluded.add(p.event.shiftId);
   const seen=new Set(),duplicates=new Set();
   for(const row of all){const id=String(row[0]);if(seen.has(id))duplicates.add(id);seen.add(id);}
   const out=[];
   for(const row of all){
    const id=String(row[0]);
    if(String(row[3])!==q.personId||excluded.has(id)||duplicates.has(id)||!['In attesa','Approvato'].includes(String(row[14]))||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))continue;
    const r=entry(row);
    if(r.date!==q.date)continue;
    out.push({performanceId:id,date:r.date,start:r.start,end:r.end,activity:r.activity,state:r.verificationStatus});
    check(out.length<=20,'PERFORMANCE_SAVE_REVIEW_REQUIRED');
   }
   return out.sort((a,b)=>a.start.localeCompare(b.start)||a.performanceId.localeCompare(b.performanceId));
  }
  // Existing link: identity remains stable after a correction or adjustment.
  // Never perform an economic operation or infer an annulment from absence.
  function readLinkedStatus(q){
   check(q&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(q.performanceId),'INVALID_PERFORMANCE_EVIDENCE');
   const {b,sh,audit}=sheets(),all=rows(sh,22),audits=rows(audit,6),plans=readPlans(b);
   const hits=all.map((r,i)=>String(r[0])===q.performanceId?i:-1).filter(i=>i>=0);
   const events=audits.map((r,i)=>String(r[4])===q.performanceId&&String(r[1])==='REGISTRA_PRESTAZIONE_TEST'?i:-1).filter(i=>i>=0);
   check(hits.length===1&&events.length===1,'PERFORMANCE_SAVE_REVIEW_REQUIRED');
   check(!sh.getRange(hits[0]+2,1,1,22).getFormulas()[0].some(Boolean)&&!audit.getRange(events[0]+2,1,1,6).getFormulas()[0].some(Boolean),'INVALID_PERFORMANCE_EVIDENCE');
   const raw=entry(all[hits[0]]),current=effectiveRows(all,plans).filter(r=>String(r[0])===q.performanceId).map(entry);
   const event=audits[events[0]],identity=String(event[2]||'').trim().toLowerCase(),role=String(event[3]);
   const sources={amministratore:'Admin manuale TEST',marianna:'Marianna manuale TEST',assistente:'Area personale TEST'};
   check(Object.hasOwn(sources,role)&&raw.source===sources[role]&&identity.length>0&&(role!=='assistente'||identity===q.personId),'INVALID_PERFORMANCE_EVIDENCE');
   check(raw.person===q.personId&&current.length===1&&current[0].person===q.personId&&current[0].source===raw.source&&current[0].verificationStatus===raw.verificationStatus,'INVALID_PERFORMANCE_EVIDENCE');
   const base={id:q.performanceId,personId:q.personId,shiftId:q.shiftId};
   const voids=plans.filter(p=>p.event.shiftId===q.performanceId&&p.event.action==='CORREGGI'&&p.event.operation==='ANNULLA');
   if(['In attesa','Da verificare','Approvato','Verificato','Rifiutato'].includes(raw.verificationStatus)){
    check(voids.length===0,'PERFORMANCE_SAVE_REVIEW_REQUIRED');
    return {...base,status:'registered'};
   }
   check(raw.verificationStatus==='Annullato'&&voids.length===1,'PERFORMANCE_SAVE_REVIEW_REQUIRED');
   const v=voids[0].event,after=entry(v.after),before=entry(v.before);
   check(v.role==='amministratore'&&v.person===q.personId&&before.id===base.id&&before.person===q.personId&&before.verificationStatus!=='Annullato'&&after.id===base.id&&after.person===q.personId&&after.verificationStatus==='Annullato'&&after.source===raw.source&&H.canonical(H.normalized(after))===H.canonical(H.normalized(raw)),'INVALID_PERFORMANCE_EVIDENCE');
   const traces=audits.map((r,i)=>String(r[4])===base.id&&String(r[1])==='FLUSSO_PRESTAZIONI_TEST'&&String(r[5])==='CORREGGI · ANNULLA · '+v.requestId?i:-1).filter(i=>i>=0);
   check(traces.length===1&&!audit.getRange(traces[0]+2,1,1,6).getFormulas()[0].some(Boolean),'PERFORMANCE_SAVE_REVIEW_REQUIRED');
   const trace=audits[traces[0]],who=String(v.actor||'').trim().toLowerCase();
   check(who.length>0&&String(trace[2]||'').trim().toLowerCase()===who&&String(trace[3])==='amministratore','INVALID_PERFORMANCE_EVIDENCE');
   return {...base,status:'annulled'};
  }
  function unused(id){
   const {sh,audit}=sheets();
   return !rows(sh,22).some(r=>String(r[0])===id)&&!rows(audit,6).some(r=>String(r[4])===id);
  }
  function retirable(id){
   const {b,sh,audit}=sheets();
   for(const [sheet,width,column] of [[sh,22,0],[audit,6,4]]){
    const data=rows(sheet,width);
    if(data.some(r=>String(r[column]).toLowerCase()===id.toLowerCase()))return false;
    if(data.length){
     const f=sheet.getRange(2,1,data.length,width).getFormulas();
     check(f.length===data.length&&f.every(r=>Array.isArray(r)&&r.length===width),'INVALID_PERFORMANCE_EVIDENCE');
     if(f.some(r=>r[column]))return false;
    }
   }
   return !readPlans(b).some(p=>String(p.event.shiftId).toLowerCase()===id.toLowerCase());
  }
  function make(identity,role,actor){
   const verified=()=>authorized(role,identity)===true;
   check(Object.hasOwn(roleMap,role)&&actor.role===role&&verified(),'FORBIDDEN');
   return Object.freeze({
    authorize(a){return a.id===actor.id&&a.role===role&&verified();},
    validateLegacy(p,a){check(a.id===actor.id&&a.role===role&&verified(),'FORBIDDEN');if(role==='staff')check(p.person===identity,'FORBIDDEN');return validate(p);},
    assertUnused(id,a){check(a.id===actor.id&&a.role===role&&verified(),'FORBIDDEN');return unused(id);},
    saveLegacy(p,a,fence){
     check(a.id===actor.id&&a.role===role&&verified(),'FORBIDDEN');archive();
     const result=save(p,identity,roleMap[role],lock=>verified()&&unused(p.id)&&(verifyFence===null||typeof verifyFence==='function'&&fence?.performanceId===p.id&&fence.payloadDigest===digest(H.canonical(H.normalized(p)))&&verifyFence(lock,fence,a,p.person)===true));
     // The existing registrar returns this shape only BEFORE any write.
     // Exceptions or lost responses are always ambiguous.
     if(result&&Object.keys(result).sort().join(',')==='conflict,message,test'&&result.test===true&&result.conflict===true&&typeof result.message==='string')return {status:'definitelyNotWritten'};
     return result;
    },
    assertRetirable(id,a){check(role!=='staff'&&a.id===actor.id&&a.role===role&&verified(),'FORBIDDEN');return retirable(id);},
    readAuthoritative(q){check(verified(),'FORBIDDEN');return readAuthoritative(q);},
    readManualAssociation(q){check(role!=='staff'&&verified(),'FORBIDDEN');return readManualAssociation(q);},
    readManualCandidates(q){check(role!=='staff'&&verified(),'FORBIDDEN');return readManualCandidates(q);},
    readLinkedStatus(q){check(verified()&&(role!=='staff'||q.personId===identity),'FORBIDDEN');return readLinkedStatus(q);}
   });
  }
  return Object.freeze({make});
 }
 return Object.freeze({create});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniLegacyAdapter;
