'use strict';
// Manual owner editor invocation, never publish this temporary unit.
// The private probe checks active/effective identity before the only log.
// The log contains sanitized classifications and hashes, not cell values.
const D=require('./staging-diagnostic-plan'),S=require('./staging-plan');
const name='turniStageOwnerProbeRunTest';
function prepare(input,digest){
 const r=D.prepare(input,digest);
 if(Object.values(input.observed.head).some(s=>new RegExp('\\b'+name+'\\b').test(s)))throw Error('DIAG_COLLISION');
 const temporary={...r.temporary,[D.unit]:r.temporary[D.unit]+
   'function '+name+'(){const proof=turniStageOwnerProbeBoundTest_();console.log("MARIANNA_DIAG_RESULT "+JSON.stringify(proof));return proof;}\n'};
 const {fingerprint,...base}=r.plan;
 const p={...base,temporaryDigest:S.sourceDigest(temporary,digest),executionMode:'OWNER_EDITOR_ONLY'};
 return {plan:{...p,fingerprint:digest(JSON.stringify(p))},temporary,restore:r.restore};
}
module.exports={prepare,name,unit:D.unit};
