'use strict';
// Candidate protections for ordinary writes and admin reader paths. Still
// not connected to the native release builder; no extended writer.
function once(s,a,b){
 if(typeof s!=='string'||s.split(a).length!==2)throw Error('GUARD_ANCHOR_MISMATCH: '+a.slice(0,100));
 return s.replace(a,b);
}
function patch(registration,staff,archive,admin){
 let r=registration,s=staff,a=archive,m=admin;
 r=once(r,'const n=sh.getLastRow(),rows=n>1?sh.getRange(2,1,n-1,22).getValues():[];','const n=sh.getLastRow(),rows=turniExtendedRows_(sh);');
 r=once(r,'if(same.length!==1||staff&&previousAudit.length!==1||String(r[16])!==source||','if(same.length!==1||r.length!==22||staff&&previousAudit.length!==1||String(r[16])!==source||');
 r=once(r,"if(String(r[3]||'').trim().toLowerCase()!==v.person||dataPonte_(r[2])!==v.date)return false;\n      const a=clock(r[5]),b=clock(r[6]);\n      return !a||!b||a>=b||v.start<b&&v.end>a;","if(String(r[3]||'').trim().toLowerCase()!==v.person)return false;\n      return turniCorrectionOverlap_(r,v,dataPonte_,clock);");
 // Local fallback has a different lock. It must not write in a 24-column
 // archive, even if a stale client still selects local mode.
 s=once(s,"if (!sheet) return pageResult_(false, 'Archivio non disponibile.');","if (!sheet) return pageResult_(false, 'Archivio non disponibile.');\n      if(sheet.getLastColumn()!==22)return pageResult_(false,'Registrazione locale non disponibile: utilizzare il servizio centrale.');");
 a=once(a,'const rows=sheet.getRange(2,1,last-1,22).getValues();','const rows=turniExtendedRows_(sheet);');
 a=once(a,'const item=matching[0],r=item.data;','const item=matching[0],r=item.data;\n    const interval=turniServiceInterval_(r,dataPonte_(r[2]),turniServiceClock_(r[5]),turniServiceClock_(r[6]));if(interval&&interval.endMs>Date.now())throw Error(\'Prestazione non conclusa.\');');
 a=once(a,'const rows=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,22).getValues():[];\n    rows.forEach(function(r,i){if(String(r[0])===id)','const rows=turniExtendedRows_(sh);\n    rows.forEach(function(r,i){if(String(r[0])===id)');
 a=once(a,'const current=matches[0].data;','const current=matches[0].data;\n    const interval=turniServiceInterval_(current,dataPonte_(current[2]),turniServiceClock_(current[5]),turniServiceClock_(current[6]));if(interval&&interval.endMs>Date.now())throw Error(\'Prestazione non conclusa.\');');
 // Home retains the existing future counters but uses the actual end instant.
 a=once(a,'const rows=n>1?sh.getRange(2,1,n-1,22).getValues():[],rates=tariffeSchedePrestazioni_(book),index=auditIndiceTest_(book);','const rows=turniExtendedRows_(sh),rates=tariffeSchedePrestazioni_(book),index=auditIndiceTest_(book);');
 a=once(a,"if(date>today){if(['In attesa','Da verificare'].includes(status)","const interval=turniServiceInterval_(r,date,turniServiceClock_(r[5]),turniServiceClock_(r[6]));if(date>today||interval&&interval.endMs>Date.now()){if(['In attesa','Da verificare'].includes(status)");
 m=once(m,'const raw = sheet.getRange(2, 1, last - 1, 22).getValues();','const raw = turniExtendedRows_(sheet);');
 m=once(m,'const a=time(start),b=time(end),minutes=a!==null&&b!==null&&b>a?b-a:null;','const a=time(start),b=time(end),interval=turniServiceInterval_(row,isoDate_(row[2]),turniServiceClock_(row[5]),turniServiceClock_(row[6])),minutes=interval?interval.minutes:a!==null&&b!==null&&b>a?b-a:null;');
 m=once(m,'durationMinutes:minutes,rateCents:','durationMinutes:minutes,...(interval?{endDate:interval.endDate,startLocal:interval.startLocal,endLocal:interval.endLocal}:{}),rateCents:');
 // Retain original batch path for old schemas. In a new schema the
 // preloaded A:V projection is not authoritative, discard just that cache.
 m=once(m,"const book=sheet.getParent(),cache=new Map(preloaded||[]);","const book=sheet.getParent(),cache=new Map(preloaded||[]);\n  const extendedSchema=sheet.getLastColumn()!==22;");
 m=once(m,"if(!preloaded&&(probe?probe.mode==='batch':useBatch&&PropertiesService.getScriptProperties().getProperty('COMPENSI_BATCH_TEST')!=='false')){","if(!extendedSchema&&!preloaded&&(probe?probe.mode==='batch':useBatch&&PropertiesService.getScriptProperties().getProperty('COMPENSI_BATCH_TEST')!=='false')){");
 m=once(m,"const key=sh.getName()+'|'+cols;\n    if(!cache.has(key)){","const key=sh.getName()+'|'+cols;\n    if(sh.getName()==='Prestazioni'&&cols===22&&extendedSchema){const k='Prestazioni|extended';if(!cache.has(k))cache.set(k,turniExtendedRows_(sh));return cache.get(k);}\n    if(!cache.has(key)){");
 m=once(m,'const startMin = minutesSaldoTest_(begin), endMin = minutesSaldoTest_(end);\n    if (startMin === null || endMin === null || endMin <= startMin) {','const startMin = minutesSaldoTest_(begin), endMin = minutesSaldoTest_(end),interval=turniServiceInterval_(row,day,turniServiceClock_(row[5]),turniServiceClock_(row[6]));\n    const elapsed=interval?interval.minutes:startMin!==null&&endMin!==null&&endMin>startMin?endMin-startMin:null;\n    if (elapsed===null) {');
 m=once(m,'const minutes = endMin - startMin;','if(interval&&interval.endMs>Date.now()){blocked.push({id:id,date:day,reason:\'Prestazione non conclusa\'});return;}\n    const minutes = elapsed;');
 m=once(m,'person: name, start: begin, end: end, minutes: minutes,','person: name, start: begin, end: end, minutes: minutes,...(interval?{endDate:interval.endDate,startLocal:interval.startLocal,endLocal:interval.endLocal}:{}),');
 return Object.freeze({registration:r,staff:s,archive:a,admin:m,deployable:false,writerAllowed:false});
}
module.exports={patch};
