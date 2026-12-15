'use strict';
// Candidate-only orchestration. Use the existing reservation / arm / readback
// protocol. Explicit fields are immutable from the authorized draft.
function once(s,a,b){
 if(typeof s!=='string'||s.split(a).length!==2)throw Error('EXTENDED_HANDOFF_ANCHOR_MISMATCH: '+a.slice(0,100));
 return s.replace(a,b);
}
function patch(sources){
 const out={...sources};let i=out['integration.js'],h=out['performance-handoff.js'],b=out['apps-script-bridge.js'];
 i=once(i,' function create({D,R,S,E,port,digest,clock,enabled,verifyManager,verifyStaff,stillAuthorized,readPeople,performance=null}){',[
 " function extendedFields(base){",
 "  const x=base.actualInterval;",
 "  if(!['OVERNIGHT_REVIEW','DST_REVIEW'].includes(base.blockReason)||!x||!Number.isSafeInteger(x.minutes)||x.minutes<=0||x.start.slice(0,10)<'2020-01-01'||x.end.slice(0,10)>'2100-12-31')return null;",
 "  return {person:base.personId,date:x.start.slice(0,10),start:x.start.slice(11,16),end:x.end.slice(11,16),startLocal:x.start,endLocal:x.end};",
 " }",
 " function create({D,R,S,E,port,digest,clock,enabled,verifyManager,verifyStaff,stillAuthorized,readPeople,performance=null}){"].join('\n'));
 i=once(i,"return {...draft,canSubmit:role==='staff'&&perfEnabled()&&!!draft.legacyFields&&!row.performanceIntent&&!lockedPort.pending()};","const explicit=role==='staff'&&performance?.extendedEnabled?.(role,identity)===true?extendedFields(draft):null;\n       return {...draft,...(explicit?{extendedFields:explicit,blockReason:null}:{}),canSubmit:role==='staff'&&perfEnabled()&&!!(draft.legacyFields||explicit)&&draft.proposedEnd<=clock()&&!row.performanceIntent&&!lockedPort.pending()};");
 i=once(i,'return Object.freeze({create,draftForLegacy});','return Object.freeze({create,draftForLegacy,extendedFields});');
 h=once(h,'assertRetirable=null})','assertRetirable=null,allowExtended=()=>false})');
 h=once(h,'   const payload=normalized(validateLegacy({...request.payload},actor)),digestValue=hash(payload);',[
 "   const explicit=Object.hasOwn(request.payload,'startLocal')||Object.hasOwn(request.payload,'endLocal');",
 "   check(!explicit||actor.role==='staff'&&allowExtended(actor)===true,'FORBIDDEN');",
 "   const payload=normalized(validateLegacy({...request.payload},actor)),digestValue=hash(payload);",
 "   check(explicit===Object.hasOwn(payload,'startLocal'),'INVALID_COMMAND');"].join('\n'));
 h=once(h,"    check(base.legacyFields,'PERFORMANCE_DRAFT_REVIEW_REQUIRED');\n    check(payload.person===draft.personId&&payload.date===base.legacyFields.date,'INVALID_COMMAND');\n    if(draft.approvedCorrection)check(payload.start===base.legacyFields.start&&payload.end===base.legacyFields.end,'ATTENDANCE_REVIEW_REQUIRED');",[
 "    if(explicit){",
 "     const fields=integration.extendedFields(base);",
 "     check(allowExtended(actor)===true&&fields&&draft.proposedEnd<=clock(),'PERFORMANCE_DRAFT_REVIEW_REQUIRED');",
 "     check(Object.keys(fields).every(k=>payload[k]===fields[k]),'ATTENDANCE_REVIEW_REQUIRED');",
 "    }else{",
 "     check(base.legacyFields,'PERFORMANCE_DRAFT_REVIEW_REQUIRED');",
 "     check(payload.person===draft.personId&&payload.date===base.legacyFields.date,'INVALID_COMMAND');",
 "     if(draft.approvedCorrection)check(payload.start===base.legacyFields.start&&payload.end===base.legacyFields.end,'ATTENDANCE_REVIEW_REQUIRED');",
 "    }"].join('\n'));
 h=once(h,"    check(startOffsets.length===1&&endOffsets.length===1&&startOffsets[0]===endOffsets[0]&&payload.start<payload.end,'PERFORMANCE_DRAFT_REVIEW_REQUIRED');","    if(!explicit)check(startOffsets.length===1&&endOffsets.length===1&&startOffsets[0]===endOffsets[0]&&payload.start<payload.end,'PERFORMANCE_DRAFT_REVIEW_REQUIRED');");
 h=once(h,"    check(authorize(actor)===true,'FORBIDDEN');\n    // No outer repository lock","    check(authorize(actor)===true&&(!explicit||allowExtended(actor)===true),'FORBIDDEN');\n    // No outer repository lock");
 h=once(h,"row=>authorize(actor)===true&&row.performanceIntent?.payloadDigest===digestValue&&assertUnused(payload.id,actor)===true","row=>authorize(actor)===true&&(!explicit||allowExtended(actor)===true)&&row.performanceIntent?.payloadDigest===digestValue&&assertUnused(payload.id,actor)===true");
 // Keep actual composed archive gate in place. The additional flag and schema
 // preflight are necessary but NOT sufficient for activation.
 b=once(b,'    const performance={enabled:perfEnabled,make(identity,role,actor,repository){',[
 "    const extendedEnabled=(role,identity)=>role==='staff'&&perfEnabled(role,identity)&&props.getProperty('TURNI_EXTENDED_WRITE_TEST')==='true'&&schedeRegistrazioneAdminPonteTest_().shifts.getLastColumn()===24;",
 "    const performance={enabled:perfEnabled,extendedEnabled,make(identity,role,actor,repository){"].join('\n'));
 b=once(b,'        validate:validaRegistrazionePrestazioneAdminPonteTest_,\n        save:registraPrestazioneManualePonteTest_,',[
 "        validate:p=>{if(Object.hasOwn(p,'startLocal')||Object.hasOwn(p,'endLocal')){if(!extendedEnabled(role,identity))throw Error('TURNI_CONFIG');return validaPrestazioneIntervalloEstesoTest_(p);}return validaRegistrazionePrestazioneAdminPonteTest_(p);},",
 "        save:(p,who,r,guard)=>{if(Object.hasOwn(p,'startLocal')||Object.hasOwn(p,'endLocal')){if(!extendedEnabled(role,identity))throw Error('TURNI_CONFIG');return registraPrestazioneEstesaTurniTest_(p,who,r,guard);}return registraPrestazioneManualePonteTest_(p,who,r,guard);},"].join('\n'));
 b=once(b,"return H.create({repository,domain:D,integration:I,digest,clock:()=>Date.now(),...adapter.make(identity,role,actor)});","return H.create({repository,domain:D,integration:I,digest,clock:()=>Date.now(),allowExtended:a=>a.id===actor.id&&a.role===role&&extendedEnabled(role,identity),...adapter.make(identity,role,actor)});");
 out['integration.js']=i;out['performance-handoff.js']=h;out['apps-script-bridge.js']=b;return out;
}
module.exports={patch};
