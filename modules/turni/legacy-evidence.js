'use strict';
// Private normalized evidence check. The future Apps Script adapter supplies
// raw and effective legacy records and matching audit entries under the
// central writer lock, using existing legacy date/clock/cents helpers.
const TurniLegacyEvidence=(()=>{
 const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
 const roleMap={admin:'amministratore',owner:'marianna',staff:'assistente'};
 const sourceMap={admin:'Admin manuale TEST',owner:'Marianna manuale TEST',staff:'Area personale TEST'};
 function verify(H,digest,query,raw,effective,audit){
  check(query&&Array.isArray(raw)&&Array.isArray(effective)&&Array.isArray(audit),'INVALID_PERFORMANCE_EVIDENCE');
  const id=query.performanceId,role=query.originalActorRole,person=query.personId;
  check(Object.hasOwn(roleMap,role),'INVALID_PERFORMANCE_EVIDENCE');
  const rows=raw.filter(r=>r.id===id),current=effective.filter(r=>r.id===id),events=audit.filter(r=>r.id===id&&r.operation==='REGISTRA_PRESTAZIONE_TEST');
  check(rows.length===1&&current.length===1&&events.length===1,'PERFORMANCE_SAVE_REVIEW_REQUIRED');
  const row=rows[0],now=current[0],event=events[0];
  check(row.person===person&&now.person===person&&row.source===sourceMap[role]&&event.role===roleMap[role],'INVALID_PERFORMANCE_EVIDENCE');
  const actor=String(event.identity||'').trim().toLowerCase();
  check(actor.length>0&&(role==='staff'?actor:'mgr-'+digest('turni-manager-v1:'+actor))===query.originalActorId,'INVALID_PERFORMANCE_EVIDENCE');
  // Never infer service identity by interval alone. Corrections can change
  // effective times; link only if the original exact registration is proved,
  // and do not link an already annulled record as active.
  check(now.verificationStatus!=='Annullato'&&typeof now.verificationStatus==='string'&&now.verificationStatus.length>0,'PERFORMANCE_SAVE_REVIEW_REQUIRED');
  const payload=H.normalized(row);
  check(digest(H.canonical(payload))===query.expectedDigest,'INVALID_PERFORMANCE_EVIDENCE');
  return {id,personId:person,shiftId:query.shiftId,payloadDigest:query.expectedDigest,origin:'reservedSave',status:'registered'};
 }
 return Object.freeze({verify});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniLegacyEvidence;
