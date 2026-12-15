'use strict';
// Private coordinator, not a public route. No credentials, Google calls or
// accounting calculations. All effects are supplied by reviewed server ports.
const TurniPerformanceHandoff=(()=>{
 const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
 const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
 function canonical(x){
  if(x===null||typeof x==='string'||typeof x==='boolean'||Number.isSafeInteger(x))return JSON.stringify(x);
  check(x&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype,'INVALID_COMMAND');
  return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
 }
 function normalized(v){
  check(v&&typeof v==='object','INVALID_COMMAND');
  const keys=['id','person','date','start','end','activity','notes','mezzo','ticketCents','withForfait'];
  const out=Object.fromEntries(keys.map(k=>[k,v[k]]));
  check(uuid(out.id)&&keys.slice(1,8).every(k=>typeof out[k]==='string')&&Number.isSafeInteger(out.ticketCents)&&typeof out.withForfait==='boolean','INVALID_COMMAND');
  return out;
 }
 function create({repository,domain,integration,digest,clock,authorize,validateLegacy,assertUnused,saveLegacy,readAuthoritative,readManualAssociation=null,readLinkedStatus=null,readManualCandidates=null,assertRetirable=null}){
  check(repository&&[digest,clock,authorize,validateLegacy,assertUnused,saveLegacy,readAuthoritative].every(f=>typeof f==='function'),'SERVER_NOT_CONFIGURED');
  const hash=v=>{const h=digest(canonical(v));check(/^[a-f0-9]{64}$/.test(h),'INVALID_DIGEST');return h;};
  function reconcile(actor,roster,shiftId){
   check(authorize(actor)===true,'FORBIDDEN');
   const row=repository.inspectPerformanceReservation(actor,shiftId,roster);
   if(!row.intent){
    if(row.performance?.status==='annulled')return {status:'annulled'};
    if(row.performance?.status!=='registered')return {status:'noReservation'};
    if(typeof readLinkedStatus!=='function')return {status:'linked'};
    try{
     const query={shiftId,personId:row.personId,performanceId:row.performance.id};
     const verify=q=>{
      check(authorize(actor)===true,'FORBIDDEN');
      const e=readLinkedStatus(q);
      check(e&&e.id===q.performanceId&&e.personId===q.personId&&e.shiftId===q.shiftId&&['registered','annulled'].includes(e.status),'INVALID_PERFORMANCE_EVIDENCE');
      return e;
     };
     const evidence=repository.readProjection(actor,roster,state=>{
      const current=state.shifts.find(s=>s.id===shiftId);
      check(current&&current.revision===row.revision&&current.performance?.id===query.performanceId&&current.performance.status==='registered','PERFORMANCE_SAVE_REVIEW_REQUIRED');
      return verify(query);
     });
     if(evidence.status==='registered')return {status:'linked'};
     repository.recordPerformance(actor,{id:'handoff-void-'+query.performanceId,type:'voidPerformanceLink',entityId:shiftId,expectedRevision:row.revision,performanceId:query.performanceId},clock(),roster,verify);
     return {status:'annulled'};
    }catch(e){return {status:'reviewRequired'};}
   }
   const p=row.intent;
   if(actor.role==='staff')check(p.actorId===actor.id&&p.actorRole===actor.role,'FORBIDDEN');
   try{
    repository.recordPerformance(actor,{id:'handoff-link-'+p.id,type:'linkPerformance',entityId:shiftId,expectedRevision:row.revision,performanceId:p.id},clock(),roster,query=>{
     check(authorize(actor)===true,'FORBIDDEN');
     // Must prove exact original registration + audit, not infer from matching time.
     const e=readAuthoritative({...query,expectedDigest:p.payloadDigest,originalActorId:p.actorId,originalActorRole:p.actorRole});
     check(e&&e.id===p.id&&e.personId===row.personId&&e.payloadDigest===p.payloadDigest&&e.origin==='reservedSave'&&e.status==='registered','PERFORMANCE_SAVE_REVIEW_REQUIRED');
     return {...e,shiftId};
    });
    return {status:'linked'};
   }catch(e){return {status:'reviewRequired'};}
  }
  function submit(actor,roster,request){
   check(authorize(actor)===true,'FORBIDDEN');
   check(request&&typeof request.shiftId==='string'&&uuid(request.operationId)&&request.payload&&uuid(request.payload.id),'INVALID_COMMAND');
   const current=repository.inspectPerformanceReservation(actor,request.shiftId,roster);
   // A previous reservation is resolved only through readback. Never send
   // another save, even after restart or when the authoritative row is absent.
   if(current.intent)return reconcile(actor,roster,request.shiftId);
   if(current.performance?.status==='registered')return reconcile(actor,roster,request.shiftId);
   const payload=normalized(validateLegacy({...request.payload},actor)),digestValue=hash(payload);
   check(payload.id===request.payload.id,'INVALID_COMMAND');
   const command={id:request.operationId,type:'reservePerformanceSave',entityId:request.shiftId,expectedRevision:request.expectedRevision,performanceId:payload.id,payloadDigest:digestValue};
   const reserved=repository.reservePerformance(actor,command,clock(),roster,draft=>{
    check(authorize(actor)===true,'FORBIDDEN');
    const base=integration.draftForLegacy(domain,draft);
    // Unsupported raw night/DST/missing punches remain manual-review cases.
    // Same-day minute corrections are allowed, with legacy validation and
    // explicit confirmation from the form, without changing raw timestamps.
    check(base.legacyFields,'PERFORMANCE_DRAFT_REVIEW_REQUIRED');
    check(payload.person===draft.personId&&payload.date===base.legacyFields.date,'INVALID_COMMAND');
    if(draft.approvedCorrection)check(payload.start===base.legacyFields.start&&payload.end===base.legacyFields.end,'ATTENDANCE_REVIEW_REQUIRED');
    check(hash(normalized(validateLegacy({...payload},actor)))===digestValue,'INVALID_COMMAND');
    check(assertUnused(payload.id,actor)===true,'PERFORMANCE_ID_ALREADY_USED');
    const offsets=t=>['+01:00','+02:00'].filter(o=>{try{domain.instant(payload.date+'T'+t+o);return true;}catch(e){return false;}});
    const startOffsets=offsets(payload.start),endOffsets=offsets(payload.end);
    check(startOffsets.length===1&&endOffsets.length===1&&startOffsets[0]===endOffsets[0]&&payload.start<payload.end,'PERFORMANCE_DRAFT_REVIEW_REQUIRED');
    return {kind:'validatedPerformanceSave',id:payload.id,shiftId:draft.shiftId,personId:draft.personId,payloadDigest:digestValue};
   });
   if(!reserved.saveAllowed)return reconcile(actor,roster,request.shiftId);
   try{
    const arm=repository.fencePerformance(actor,{id:'handoff-arm-'+payload.id,type:'armPerformanceSave',entityId:request.shiftId,expectedRevision:reserved.result.revision,performanceId:payload.id},clock(),roster,row=>authorize(actor)===true&&row.performanceIntent?.payloadDigest===digestValue&&assertUnused(payload.id,actor)===true);
    if(!arm.saveAllowed)return reconcile(actor,roster,request.shiftId);
    check(authorize(actor)===true,'FORBIDDEN');
    // No outer repository lock during legacy call; it owns its writer lock.
    // The durable arm prevents closure while a delayed call may still write.
    const result=saveLegacy(payload,actor,{shiftId:request.shiftId,performanceId:payload.id,payloadDigest:digestValue});
    if(result?.status==='definitelyNotWritten'){
     const row=repository.inspectPerformanceReservation(actor,request.shiftId,roster);
     repository.fencePerformance(actor,{id:'handoff-no-write-'+payload.id,type:'markPerformanceNotWritten',entityId:request.shiftId,expectedRevision:row.revision,performanceId:payload.id},clock(),roster,r=>authorize(actor)===true&&r.performanceIntent?.payloadDigest===digestValue&&assertUnused(payload.id,actor)===true);
    }
   }catch(e){/* Readback only. No automatic retry. */}
   return reconcile(actor,roster,request.shiftId);
  }
  // Only reservations proven never dispatched, or explicitly refused before
  // any legacy write, can be closed. An absent row after an armed attempt is
  // NOT proof that a remote write cannot still arrive.
  function retire(actor,roster,request){
   check(actor&&['admin','owner'].includes(actor.role)&&authorize(actor)===true,'FORBIDDEN');
   check(typeof assertRetirable==='function','SERVER_NOT_CONFIGURED');
   check(request&&Object.keys(request).sort().join(',')==='expectedRevision,operationId,reason,shiftId'&&uuid(request.operationId)&&typeof request.shiftId==='string'&&Number.isSafeInteger(request.expectedRevision)&&typeof request.reason==='string'&&request.reason.trim().length>0&&request.reason.length<=500,'INVALID_COMMAND');
   const row=repository.inspectPerformanceReservation(actor,request.shiftId,roster);
   check(row.intent&&['reserved','notWritten'].includes(row.intent.phase)&&row.revision===request.expectedRevision,'PERFORMANCE_SAVE_REVIEW_REQUIRED');
   repository.fencePerformance(actor,{id:request.operationId,type:'retirePerformanceSave',entityId:request.shiftId,expectedRevision:row.revision,performanceId:row.intent.id,reason:request.reason},clock(),roster,r=>authorize(actor)===true&&['reserved','notWritten'].includes(r.performanceIntent?.phase)&&assertRetirable(r.performanceIntent.id,actor)===true);
   return {status:'retired'};
  }
  // Private manager operations. The preview is read-only and the confirmed
  // fingerprint is checked again inside the writer lock.
  function correctionFields(row){
   check(row.attendanceCorrection?.status!=='pending','ATTENDANCE_REVIEW_REQUIRED');
   if(row.attendanceCorrection?.status!=='approved')return null;
   const p=row.attendanceCorrection;
   const d=integration.draftForLegacy(domain,{personId:row.personId,proposedStart:p.start,proposedEnd:p.end,missingStart:false,requiresTimeCorrection:false});
   check(d.legacyFields,'PERFORMANCE_DRAFT_REVIEW_REQUIRED');return d.legacyFields;
  }
  const matchesCorrection=(f,p)=>!f||p&&p.date===f.date&&p.start===f.start&&p.end===f.end;
  function listManual(actor,roster,request){
   check(actor&&['admin','owner'].includes(actor.role)&&authorize(actor)===true,'FORBIDDEN');
   check(typeof readManualCandidates==='function','SERVER_NOT_CONFIGURED');
   check(request&&Object.keys(request).sort().join(',')==='date,expectedRevision,shiftId'&&typeof request.shiftId==='string'&&Number.isSafeInteger(request.expectedRevision)&&typeof request.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(request.date)&&request.date>='2020-01-01'&&request.date<='2100-12-31','INVALID_COMMAND');
   const ms=Date.parse(request.date+'T00:00:00Z');
   check(Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===request.date,'INVALID_COMMAND');
   return repository.readProjection(actor,roster,state=>{
    check(authorize(actor)===true,'FORBIDDEN');
    const row=state.shifts.find(s=>s.id===request.shiftId);
    check(row&&row.revision===request.expectedRevision&&row.status==='confirmed'&&!row.noService&&!row.performanceIntent&&(!row.performance||row.performance.status==='annulled'),'PERFORMANCE_SAVE_REVIEW_REQUIRED');
    const excludedIds=state.shifts.flatMap(s=>[s.performanceIntent?.id,s.performance?.id,...(s.performanceHistory||[]).map(p=>p.id),...(s.retiredPerformanceIds||[])]).filter(Boolean);
    const correction=correctionFields(row);
    const list=readManualCandidates({personId:row.personId,date:request.date,excludedIds});
    check(Array.isArray(list)&&list.length<=20&&list.every(p=>p&&uuid(p.performanceId)&&p.date===request.date&&!excludedIds.includes(p.performanceId)&&['start','end','activity','state'].every(k=>typeof p[k]==='string')),'INVALID_PERFORMANCE_EVIDENCE');
    return {shiftId:row.id,revision:row.revision,personId:row.personId,date:request.date,options:list.filter(p=>matchesCorrection(correction,p)).map(({performanceId,date,start,end,activity,state})=>({performanceId,date,start,end,activity,state}))};
   });
  }
  function previewManual(actor,roster,request){
   check(actor&&['admin','owner'].includes(actor.role)&&authorize(actor)===true,'FORBIDDEN');
   check(typeof readManualAssociation==='function','SERVER_NOT_CONFIGURED');
   check(request&&Object.keys(request).sort().join(',')==='expectedRevision,performanceId,shiftId'&&uuid(request.performanceId)&&typeof request.shiftId==='string'&&Number.isSafeInteger(request.expectedRevision),'INVALID_COMMAND');
   return repository.readProjection(actor,roster,state=>{
    check(authorize(actor)===true,'FORBIDDEN');
    const row=state.shifts.find(s=>s.id===request.shiftId);
    check(row&&row.revision===request.expectedRevision&&row.status==='confirmed'&&!row.noService&&!row.performanceIntent&&(!row.performance||row.performance.status==='annulled'),'PERFORMANCE_SAVE_REVIEW_REQUIRED');
    check(!state.shifts.some(s=>s.performanceIntent?.id===request.performanceId||s.performance?.id===request.performanceId||(s.performanceHistory||[]).some(p=>p.id===request.performanceId)||(s.retiredPerformanceIds||[]).includes(request.performanceId)),'PERFORMANCE_ID_ALREADY_USED');
    const e=readManualAssociation({shiftId:row.id,personId:row.personId,performanceId:request.performanceId,operation:'linkPerformance',preview:true});
    check(e&&e.id===request.performanceId&&e.personId===row.personId&&e.shiftId===row.id&&e.origin==='explicitManualAssociation'&&e.status==='registered'&&e.preview?.performanceId===e.id&&/^[a-f0-9]{64}$/.test(e.preview.fingerprint),'INVALID_PERFORMANCE_EVIDENCE');
    check(matchesCorrection(correctionFields(row),e.preview),'ATTENDANCE_REVIEW_REQUIRED');
    const {performanceId,date,start,end,activity,state:verificationState,fingerprint}=e.preview;
    return {shiftId:row.id,revision:row.revision,personId:row.personId,performanceId,date,start,end,activity,state:verificationState,fingerprint};
   });
  }
  function associateManual(actor,roster,request){
   check(actor&&['admin','owner'].includes(actor.role)&&authorize(actor)===true,'FORBIDDEN');
   check(typeof readManualAssociation==='function','SERVER_NOT_CONFIGURED');
   check(request&&['expectedRevision,operationId,performanceId,shiftId','expectedRevision,fingerprint,operationId,performanceId,shiftId'].includes(Object.keys(request).sort().join(','))&&uuid(request.operationId)&&uuid(request.performanceId)&&typeof request.shiftId==='string'&&Number.isSafeInteger(request.expectedRevision),'INVALID_COMMAND');
   repository.recordPerformance(actor,{id:request.operationId,type:'linkPerformance',entityId:request.shiftId,expectedRevision:request.expectedRevision,performanceId:request.performanceId},clock(),roster,(q,row)=>{
    check(authorize(actor)===true,'FORBIDDEN');
    const correction=correctionFields(row);
    const confirmed=Object.hasOwn(request,'fingerprint');
    if(confirmed)check(typeof request.fingerprint==='string'&&/^[a-f0-9]{64}$/.test(request.fingerprint),'INVALID_COMMAND');
    const e=readManualAssociation(confirmed||correction?{...q,preview:true}:q);
    check(matchesCorrection(correction,e?.preview),'ATTENDANCE_REVIEW_REQUIRED');
    if(confirmed)check(e?.preview?.fingerprint===request.fingerprint,'PERFORMANCE_SAVE_REVIEW_REQUIRED');
    check(e&&e.id===q.performanceId&&e.personId===q.personId&&e.shiftId===q.shiftId&&e.origin==='explicitManualAssociation'&&e.status==='registered','INVALID_PERFORMANCE_EVIDENCE');
    return correction?{...e,approvedInterval:{start:row.attendanceCorrection.start,end:row.attendanceCorrection.end}}:e;
   });
   return {status:'linked'};
  }
  // Private scheduler-only reconciliation: select existing links from the
  // authoritative annulment journal, never reserve or create a performance.
  function syncAnnulments(actor,roster,readAnnulmentIds,limit=3){
   check(actor&&actor.role==='admin'&&authorize(actor)===true,'FORBIDDEN');
   check(typeof readAnnulmentIds==='function'&&typeof readLinkedStatus==='function'&&Number.isSafeInteger(limit)&&limit>=1&&limit<=10,'INVALID_COMMAND');
   const candidates=repository.readProjection(actor,roster,state=>{
    check(authorize(actor)===true,'FORBIDDEN');
    const ids=readAnnulmentIds();
    check(Array.isArray(ids)&&ids.length<=30000&&ids.every(id=>typeof id==='string'),'INVALID_PERFORMANCE_EVIDENCE');
    const wanted=new Set(ids);
    return state.shifts.filter(s=>s.status==='confirmed'&&!s.performanceIntent&&s.performance?.status==='registered'&&wanted.has(s.performance.id))
     .map(s=>({shiftId:s.id,personId:s.personId,revision:s.revision,performanceId:s.performance.id}));
   });
   const result={checked:0,annulled:0,reviewRequired:0};
   const offset=candidates.length?Math.floor(clock()/60000)%candidates.length:0;
   const selected=candidates.slice(offset).concat(candidates.slice(0,offset)).slice(0,limit);
   for(const c of selected){
    check(authorize(actor)===true,'FORBIDDEN');result.checked++;
    try{
     repository.recordPerformance(actor,{id:'handoff-void-'+c.performanceId,type:'voidPerformanceLink',entityId:c.shiftId,expectedRevision:c.revision,performanceId:c.performanceId},clock(),roster,q=>{
      check(authorize(actor)===true,'FORBIDDEN');
      const e=readLinkedStatus(q);
      check(e&&e.id===q.performanceId&&e.shiftId===q.shiftId&&e.personId===q.personId&&e.status==='annulled','PERFORMANCE_SAVE_REVIEW_REQUIRED');
      return e;
     });
     result.annulled++;
    }catch(e){result.reviewRequired++;}
   }
   return result;
  }
  return Object.freeze({submit,reconcile,retire,listManual,previewManual,associateManual,syncAnnulments});
 }
 return Object.freeze({create,normalized,canonical});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniPerformanceHandoff;
