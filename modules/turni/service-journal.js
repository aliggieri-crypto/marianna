'use strict';
// Offline journal/persistence candidate. No release integration and no I/O
// beyond the existing adapter when exercised with synthetic sheets.
function once(s,a,b){
 if(typeof s!=='string'||s.split(a).length!==2)throw Error('JOURNAL_ANCHOR_MISMATCH: '+a.slice(0,100));
 return s.replace(a,b);
}
function rowCheck(row){
 if(!Array.isArray(row)||![22,24].includes(row.length))throw Error('Schema prestazione non valido.');
 if(row.length===24){
  if(typeof row[22]!=='string'||!row[22]||typeof row[23]!=='string'||!row[23])throw Error('Intervallo storico incompleto.');
  turniServiceInterval_(row,dataPonte_(row[2]),turniServiceClock_(row[5]),turniServiceClock_(row[6]));
 }
 return row;
}
function planCheck(p){
 const e=p.event;
 if(!e||e.action!=='CORREGGI')return;
 const rows=[e.before,e.effectiveBefore,e.after,e.corrected,p.shift?.after,p.adjustment?.corrected].filter(x=>x!=null);
 if(!rows.some(r=>Array.isArray(r)&&r.length!==22))return;
 for(const r of rows)rowCheck(r);
 if(!Array.isArray(e.before)||e.before[0]!==e.shiftId||e.before[3]!==e.person||rows.some(r=>r[0]!==e.shiftId||r[3]!==e.person))throw Error('Intervallo storico incoerente.');
 if(p.shift){
  if(p.adjustment||JSON.stringify(p.shift.after)!==JSON.stringify(e.after)||e.before.length>p.shift.after.length)throw Error('Correzione estesa incoerente.');
 }else if(p.adjustment){
  if(e.after!==null||JSON.stringify(p.adjustment.corrected)!==JSON.stringify(e.corrected)||e.before.length>e.corrected.length||(e.effectiveBefore&&e.effectiveBefore.length>e.corrected.length))throw Error('Rettifica estesa incoerente.');
 }else throw Error('Evento esteso incoerente.');
}
function runtimeSource(){
 return '\nfunction turniJournalRow_(row){return ('+rowCheck.toString()+')(row);}\n'+
 'function turniJournalPlan_(p){const rowCheck=turniJournalRow_;return ('+planCheck.toString()+')(p);}\n'+
 'function turniJournalReadRow_(sh,index){const width=sh.getLastColumn();if(![22,24].includes(width))throw Error("Schema prestazione non valido.");const raw=sh.getRange(index,1,1,width).getValues()[0];return width===24&&raw[22]===""&&raw[23]===""?raw.slice(0,22):raw;}\n';
}
function patch(archive,common,paid,flow){
 let a=archive,n=common,r=paid,f=flow;
 a=once(a,'ids.add(e.requestId);events.push(e);','turniJournalPlan_(p);\n    ids.add(e.requestId);events.push(e);');
 a=once(a,"if(!Array.isArray(row)||row.length!==22)throw Error('Schema prestazione non valido.');","turniJournalRow_(row);");
 a=once(a,'p.after.length!==22||','![22,24].includes(p.after.length)||');
 a=once(a,'e.before.length!==22||','![22,24].includes(e.before.length)||');
 a=once(a,'[2,5,6,7,8,9,10,11,12,13,14,17,18,19].includes(i)','[2,5,6,7,8,9,10,11,12,13,14,17,18,19,...(p.after.length===24?[22,23]:[])].includes(i)');
 a=once(a,'    for(const i of p.editable){','    turniJournalPlan_(plan);\n    if(p.after.length===24&&location.sh.getLastColumn()!==24)throw Error("Schema esteso non predisposto.");\n    if(p.after.length===24&&JSON.stringify(location.sh.getRange(1,23,1,2).getDisplayValues()[0])!==JSON.stringify(headers))throw Error("Schema esteso non conforme.");\n    for(const i of p.editable){');
 a=once(a,"const sh=sheet('Prestazioni',schema.shifts),all=rows(sh,22);","const width=book.getSheetByName('Prestazioni').getLastColumn();\n  const sh=sheet('Prestazioni',width===24?schema.shifts.concat(headers):schema.shifts);\n  if(sh.getLastRow()>30001)throw Error('Archivio troppo grande.');\n  const all=turniExtendedRows_(sh);");
 a=once(a,'sh.getRange(i+2,1,1,22).getFormulas()','sh.getRange(i+2,1,1,width).getFormulas()');
 a=once(a,'state.location.sh.getRange(state.location.index+1,1,1,22).getValues()[0]','turniJournalReadRow_(state.location.sh,state.location.index+1)');
 a=once(a,'paid.effectiveBefore.length!==22','![22,24].includes(paid.effectiveBefore.length)');
 // Validate even paid-only plans before constructing a journal write.
 a=once(a,'  const envelope=JSON.stringify(plan);','  turniJournalPlan_(plan);\n  const envelope=JSON.stringify(plan);');
 n=once(n,'seen.add(e.requestId);return p;','turniJournalPlan_(p);seen.add(e.requestId);return p;');
 n=once(n,"Array.isArray(r)&&r.length===22?{date:r[2],start:r[5],end:r[6],activity:r[8],mezzo:r[9],status:r[14]}:null","Array.isArray(r)&&[22,24].includes(r.length)?{date:r[2],start:r[5],end:r[6],activity:r[8],mezzo:r[9],status:r[14],...(r.length===24?{startLocal:r[22],endLocal:r[23]}:{})}:null");
 n=once(n,'row.length!==22||row[0]','![22,24].includes(row.length)||row[0]');
 n=once(n,'e.before.length!==22||','![22,24].includes(e.before.length)||');
 n=once(n,'   index.set(a.shiftId,','   turniJournalPlan_(p);\n   index.set(a.shiftId,');
 n=once(n,'const copy=r.slice();for(const i of [2,5,6,7,8,9,10,11,19])copy[i]=a.row[i];','if(a.original.length===24||a.row.length===24){const raw=turniJournalRow_(r);if(raw.length!==a.original.length||[2,5,6,7,22,23].some(i=>JSON.stringify(i===2?dataPonte_(raw[i]):i===5||i===6?turniServiceClock_(raw[i]):raw[i])!==JSON.stringify(a.original[i])))throw Error("Intervallo originale cambiato.");}\n  const copy=r.slice();for(const i of [2,5,6,7,8,9,10,11,19,...(a.row.length===24?[22,23]:[])])copy[i]=a.row[i];');
 n=once(n,'historicalCents:historical,correctedCents:','...(a.original.length===24?{originalStartLocal:a.original[22],originalEndLocal:a.original[23]}:{}),...(a.row.length===24?{startLocal:a.row[22],endLocal:a.row[23]}:{}),historicalCents:historical,correctedCents:');
 // Notifications must read the same explicit row and retain the existing
 // event key. Extended writes are atomic, so never synthesize an audit-less
 // registration event for a 24-column row.
 n=once(n,"const shifts=new Map(notifRowsTest_(book,'Prestazioni',22).filter(r=>r[0]).map(r=>[String(r[0]),r]));","const sh=book.getSheetByName('Prestazioni');\n const serviceRows=sh&&sh.getLastColumn()!==22?turniExtendedRows_(sh):notifRowsTest_(book,'Prestazioni',22);\n const shifts=new Map(serviceRows.filter(r=>r[0]).map(r=>[String(r[0]),r]));");
 n=once(n,"const base=String(shift[4])+' · '+dataPonte_(shift[2])+' · '+String(shift[8]);","const interval=turniServiceInterval_(shift,dataPonte_(shift[2]),turniServiceClock_(shift[5]),turniServiceClock_(shift[6]));\n   const serviceDate=interval?interval.startLocal+' – '+interval.endLocal:dataPonte_(shift[2]);\n   const base=String(shift[4])+' · '+serviceDate+' · '+String(shift[8]);");
 n=once(n,"shifts.forEach((r,id)=>{if(String(r[16])==='Area personale TEST'","shifts.forEach((r,id)=>{if(r.length===22&&String(r[16])==='Area personale TEST'");
 r=once(r,'row.length!==22||row[14]','![22,24].includes(row.length)||row[14]');
 r=once(r,'const id=String(row[0]),payId=','turniJournalRow_(row);\n const id=String(row[0]),payId=');
 r=once(r,'a.corrected.length!==22||','![22,24].includes(a.corrected.length)||');
 r=once(r,'   prior.push(a.id);','   turniJournalPlan_(p);\n   prior.push(a.id);');
 f=once(f,'forfait:row[11],status:row[14]}','forfait:row[11],status:row[14],...(row.length===24?{startLocal:row[22],endLocal:row[23]}:{})}');
 return Object.freeze({archive:a,common:n,paid:r,flow:f,deployable:false,writerAllowed:false});
}
module.exports={patch,runtimeSource};
