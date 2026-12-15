'use strict';
// Staged accounting reader candidate, deliberately NOT wired into candidate.js
// or a deployment workflow. The extended writer stays disabled until all
// remaining consumers and correction journal formats are reconciled.
const S=require('./service-interval'),D=require('./domain');
const headers=['Inizio servizio ISO','Fine servizio ISO'];
const blank=v=>v===undefined||v===null||v==='';
function extended(row,date,start,end){
 if(!Array.isArray(row)||![22,24].includes(row.length))throw Error('Schema prestazione non valido.');
 if(blank(row[22])&&blank(row[23]))return null;
 const n=row.slice();n[2]=date;n[5]=start;n[6]=end;
 return S.read(D,n);
}
function duration(row,legacyMinutes,date,start,end){
 const p=extended(row,date,start,end);return p?p.minutes:legacyMinutes;
}
function readRows(sheet){
 const n=sheet.getLastRow(),width=sheet.getLastColumn();
 if(width!==22&&width!==24)throw Error('Schema prestazioni non valido.');
 if(width===24&&JSON.stringify(sheet.getRange(1,23,1,2).getDisplayValues()[0])!==JSON.stringify(headers))throw Error('Estensione prestazioni non riconosciuta.');
 if(n<2)return [];
 const rows=sheet.getRange(2,1,n-1,width).getValues();
 if(width===22)return rows;
 const formulas=sheet.getRange(2,1,n-1,24).getFormulas();
 if(rows.length!==n-1||formulas.length!==rows.length||rows.some(r=>r.length!==24)||formulas.some(r=>r.length!==24||r[22]||r[23]))throw Error('Estensione prestazioni con formule o incompleta.');
 return rows.map((r,i)=>{
  if(blank(r[22])&&blank(r[23]))return r.slice(0,22);
  if(blank(r[22])||blank(r[23])||[0,2,3,5,6,7].some(k=>formulas[i][k]))throw Error('Intervallo esteso da verificare.');
  return r;
 });
}
function once(s,a,b){
 if(typeof s!=='string'||s.split(a).length!==2)throw Error('READER_ANCHOR_MISMATCH: '+a.slice(0,100));
 return s.replace(a,b);
}
// Only pure, separately reviewed patches. Keep original wall-clock expression
// as fallback; don't silently change handling of old malformed data.
function patch(sources){
 const out={...sources};
 let s=out['PonteArchivioPrivatoTest.gs'];
 s=once(s,'const rows=shifts.getLastRow()>1?\n    shifts.getRange(2,1,shifts.getLastRow()-1,22).getValues():[];', 'const rows=turniExtendedRows_(shifts);');
 s=once(s,'const a=timeMinutes(start),b=timeMinutes(end);\n    if(a===null||b===null||b<=a){','const a=timeMinutes(start),b=timeMinutes(end),interval=turniServiceInterval_(r,date,start,end),elapsed=interval?interval.minutes:a!==null&&b!==null&&b>a?b-a:null;\n    if(elapsed===null){');
 s=once(s,'    if(elapsed===null){',"    if(interval&&interval.endMs>Date.now()){excluded.push({id:id,date:date,reason:'Prestazione non conclusa'});return;}\n    if(elapsed===null){");
 s=once(s,'calcolaCompensoPrestazionePonteTest_(r,b-a,rate)','calcolaCompensoPrestazionePonteTest_(r,elapsed,rate)');
 s=once(s,'minutes:b-a,cents:amount','minutes:elapsed,cents:amount,...(interval?{endDate:interval.endDate,startLocal:interval.startLocal,endLocal:interval.endLocal}:{})');
 s=once(s,'cents+=amount;minutes+=b-a;','cents+=amount;minutes+=elapsed;');
 // The legacy settlement must not pay before the actual end day. Leave
 // its original period attribution intact; no second payment or split.
 out['PonteArchivioPrivatoTest.gs']=s;
 s=out['PagamentiCentraliPonteTest.gs'];
 s=once(s,'const rows=prest.getLastRow()>1?\n      prest.getRange(2,1,prest.getLastRow()-1,22).getValues():[];','const rows=turniExtendedRows_(prest);');
 s=once(s,"if(dataPonte_(row[2])>paymentDate)throw Error('La data del pagamento precede una prestazione selezionata.');","const interval=turniServiceInterval_(row,dataPonte_(row[2]),turniServiceClock_(row[5]),turniServiceClock_(row[6]));\n      if((interval?interval.endDate:dataPonte_(row[2]))>paymentDate)throw Error('La data del pagamento precede una prestazione selezionata.');\n      if(interval&&interval.endMs>Date.now())throw Error('Prestazione non conclusa.');\n      if(interval&&interval.minutes!==item.minutes)throw Error('Durata prestazione cambiata.');");
 s=once(s,"if(startTime===null||endTime===null||endTime<=startTime)","if(turniServiceDuration_(raw,startTime!==null&&endTime!==null&&endTime>startTime?endTime-startTime:null,dataPonte_(raw[2]),turniServiceClock_(raw[5]),turniServiceClock_(raw[6]))===null)");
 out['PagamentiCentraliPonteTest.gs']=s;
 // Report model and monte ore, central copy; staff sharedRead and historical
 // correction overlays remain a separate mandatory gate.
 s=out['ReportPrestazioniPonteTest.gs'];
 s=once(s,'const n=sh.getLastRow();\n    return n>1?sh.getRange(2,1,n-1,headers.length).getValues():[];','const n=sh.getLastRow();\n    if(name===\'Prestazioni\')return turniExtendedRows_(sh);\n    return n>1?sh.getRange(2,1,n-1,headers.length).getValues():[];');
 s=once(s,'const a=mins(start),b=mins(end),minutes=a!==null&&b!==null&&b>a?b-a:null;','const a=mins(start),b=mins(end),interval=turniServiceInterval_(r,day,start,end),minutes=interval?interval.minutes:a!==null&&b!==null&&b>a?b-a:null;');
 s=once(s,'result.push({date:day,start:start,end:end,minutes:minutes,','result.push({date:day,start:start,end:end,minutes:minutes,...(interval?{endDate:interval.endDate,startLocal:interval.startLocal,endLocal:interval.endLocal}:{}),');
 out['ReportPrestazioniPonteTest.gs']=s;
 s=out['RettificheSaldateTest.gs'];
 s=once(s,"const n=clock(row[6])-clock(row[5]);if(!Number.isSafeInteger(n)||n<=0)throw Error('Orari storici non validi.');return n;","const n=turniServiceDuration_(row,clock(row[6])-clock(row[5]),dataPonte_(row[2]),String(row[5]),String(row[6]));if(!Number.isSafeInteger(n)||n<=0)throw Error('Orari storici non validi.');return n;");
 out['RettificheSaldateTest.gs']=s;
 return Object.freeze({sources:out,deployable:false,writerAllowed:false});
}
// Standalone generated helper for the offline VM. Do not install it yet.
function runtimeSource(domainSource,intervalSource){
 if(typeof domainSource!=='string'||typeof intervalSource!=='string')throw Error('Sorgente mancante.');
 return domainSource+'\n;\n'+intervalSource+'\n;\n'+
 'const D=TurniDomain,S=TurniServiceInterval,headers='+JSON.stringify(headers)+',blank='+blank.toString()+';\n'+
 [extended,duration,readRows].map(f=>f.toString()).join('\n')+
 '\nfunction turniExtendedRows_(sh){return readRows(sh);}\n'+
 'function turniServiceInterval_(r,d,a,b){return extended(r,d,a,b);}\n'+
 'function turniServiceDuration_(r,m,d,a,b){return duration(r,m,d,a,b);}\n'+
 "function turniServiceClock_(v){if(v instanceof Date)return Utilities.formatDate(v,'Europe/Rome','HH:mm');const m=/^(\\d{1,2}):(\\d{2})(?::\\d{2})?$/.exec(String(v||'').trim());return m?m[1].padStart(2,'0')+':'+m[2]:null;}\n";
}
module.exports={headers,extended,duration,readRows,patch,runtimeSource};
