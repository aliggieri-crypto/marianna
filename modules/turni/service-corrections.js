'use strict';
// Pure candidate for correction planning. The durable correction journal,
// Sheets commit adapter and UI have NOT been upgraded. Do not publish.
const R=require('./service-readers');
function once(s,a,b){
 if(typeof s!=='string'||s.split(a).length!==2)throw Error('CORRECTION_ANCHOR_MISMATCH: '+a.slice(0,100));
 return s.replace(a,b);
}
function input(D,S,p){
 if(!Object.prototype.hasOwnProperty.call(p,'startLocal')&&!Object.prototype.hasOwnProperty.call(p,'endLocal'))return null;
 const x=S.explicit(D,p.startLocal,p.endLocal);
 if(x.date!==p.date||x.start!==p.start||x.end!==p.end||x.date<'2020-01-01'||x.endDate>'2100-12-31')throw Error('Intervallo prestazione incoerente.');
 return x;
}
function conflicts(D,S,existing,edit){
 if(!existing||!edit)throw Error('Intervallo mancante.');
 if(existing.kind==='explicit')return S.overlap(D,existing,edit);
 if(edit.kind==='explicit')return S.overlap(D,edit,existing);
 return existing.date===edit.date&&edit.start<existing.end&&existing.start<edit.end;
}
function runtimeSource(){
 return 'function turniCorrectionInput_(p){return ('+input.toString()+')(D,S,p);}\n'+
 'function turniCorrectionOverlap_(row,v,date,clock){const d=date(row[2]),a=clock(row[5]),b=clock(row[6]);const x=turniServiceInterval_(row,d,a,b),y=turniCorrectionInput_(v);if(!x&&!y){return d===v.date&&(!/^(?:[01]\\d|2[0-3]):[0-5]\\d$/.test(a)||!/^(?:[01]\\d|2[0-3]):[0-5]\\d$/.test(b)||a>=b||v.start<b&&v.end>a);}\n'+
 'const legacy=(day,start,end)=>{if(!/^(?:[01]\\d|2[0-3]):[0-5]\\d$/.test(start)||!/^(?:[01]\\d|2[0-3]):[0-5]\\d$/.test(end)||start>=end)throw Error("Intervallo storico non valido.");return {kind:"legacy",date:day,start,end};};\n'+
 'return ('+conflicts.toString()+')(D,S,x||legacy(d,a,b),y||legacy(v.date,v.start,v.end));}\n';
}
function patch(registration,correction,flow){
 // Copy the existing validator into a separate private, extended validator.
 // Never replace the validator used by the unmodified legacy registrar.
 const start=registration.indexOf('function validaRegistrazionePrestazioneAdminPonteTest_(p){'),end=registration.indexOf('function schedeRegistrazioneAdminPonteTest_',start);
 if(start<0||end<=start)throw Error('VALIDATOR_ANCHOR_MISMATCH');
 let validator=registration.slice(start,end);
 validator=once(validator,'function validaRegistrazionePrestazioneAdminPonteTest_(p){','function validaPrestazioneIntervalloEstesoTest_(p){');
 validator=once(validator,"'activity,date,end,id,mezzo,notes,person,start,ticketCents,withForfait'].includes","'activity,date,end,id,mezzo,notes,person,start,ticketCents,withForfait',\n    'activity,date,end,endLocal,id,notes,person,start,startLocal,ticketCents,withForfait',\n    'activity,date,end,endLocal,id,mezzo,notes,person,start,startLocal,ticketCents,withForfait'].includes");
 validator=once(validator,'const a=minutes(start),b=minutes(end);','const a=minutes(start),b=minutes(end),interval=turniCorrectionInput_(p);');
 validator=once(validator,'a===null||b===null||b<=a||','a===null||b===null||(!interval&&b<=a)||');
 validator=once(validator,'withForfait:withForfait,minutes:b-a};','withForfait:withForfait,minutes:interval?interval.minutes:b-a,...(interval?{startLocal:interval.startLocal,endLocal:interval.endLocal}:{})};');
 let c=correction;
 c=once(c,"!Array.isArray(row)||row.length!==22||!ctx","!Array.isArray(row)||![22,24].includes(row.length)||!ctx");
 c=once(c,'effectiveBefore.length!==22||','![22,24].includes(effectiveBefore.length)||');
 c=once(c,'  const reasonText=reason;','  const originalInterval=turniServiceInterval_(before,dataPonte_(before[2]),clock(before[5]),clock(before[6]));\n  const effectiveInterval=turniServiceInterval_(effectiveBefore,dataPonte_(effectiveBefore[2]),clock(effectiveBefore[5]),clock(effectiveBefore[6]));\n  if(originalInterval&&!effectiveInterval)throw Error("Intervallo storico esteso mancante.");\n  const reasonText=reason;');
 c=once(c,"if(!edit||Object.keys(edit).sort().join(',')!=='activity,date,end,mezzo,notes,start,ticketCents,withForfait')","if(!edit||!['activity,date,end,mezzo,notes,start,ticketCents,withForfait','activity,date,end,endLocal,mezzo,notes,start,startLocal,ticketCents,withForfait'].includes(Object.keys(edit).sort().join(',')))");
 c=once(c,'const v=validaRegistrazionePrestazioneAdminPonteTest_(Object.assign({},edit,{id,person}));','const v=validaPrestazioneIntervalloEstesoTest_(Object.assign({},edit,{id,person}));\n  const explicit=turniCorrectionInput_(v);\n  if(effectiveInterval&&!explicit)throw Error("Date e fusi completi obbligatori per prestazione estesa.");');
 c=once(c,"if(!Array.isArray(r)||r.length!==22)throw Error('Schema prestazioni non valido.');\n    if(String(r[0])===id||String(r[14])==='Annullato'||String(r[3]).trim().toLowerCase()!==person||dataPonte_(r[2])!==v.date)return false;\n    const a=clock(r[5]),b=clock(r[6]),valid=/^([01]\\d|2[0-3]):[0-5]\\d$/;\n    return !valid.test(a)||!valid.test(b)||a>=b||v.start<b&&v.end>a;","if(!Array.isArray(r)||![22,24].includes(r.length))throw Error('Schema prestazioni non valido.');\n    if(String(r[0])===id||String(r[14])==='Annullato'||String(r[3]).trim().toLowerCase()!==person)return false;\n    return turniCorrectionOverlap_(r,v,dataPonte_,clock);");
 c=once(c,'after[8]=v.activity;','if(explicit){after[22]=explicit.startLocal;after[23]=explicit.endLocal;}\n  after[8]=v.activity;');
 c=once(c,'const fields=[2,5,6,7,8,9,10,11,19];','const fields=[2,5,6,7,8,9,10,11,19,...(explicit?[22,23]:[])];');
 const f=once(flow,'snapshot.row.length!==22||','![22,24].includes(snapshot.row.length)||');
 return Object.freeze({validator,correction:c,flow:f,deployable:false,writerAllowed:false});
}
module.exports={patch,runtimeSource,input,conflicts};
