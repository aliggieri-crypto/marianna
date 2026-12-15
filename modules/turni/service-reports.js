'use strict';
// Candidate report adapters for the central and staff copies. No native
// publication, and no new service writer. All service-period attribution
// remains on the original service date; no automatic split across periods.
function once(s,a,b){
 if(typeof s!=='string'||s.split(a).length!==2)throw Error('REPORT_ANCHOR_MISMATCH: '+a.slice(0,100));
 return s.replace(a,b);
}
function reportIntervalText(date,start,end,startLocal,endLocal){
 const d=s=>String(s||'').split('-').reverse().join('/');
 if(!startLocal&&!endLocal)return d(date)+' '+start+'–'+end;
 const fmt=s=>d(s.slice(0,10))+' '+s.slice(11,16)+' (UTC'+s.slice(-6)+')';
 if(typeof startLocal!=='string'||typeof endLocal!=='string')throw Error('Intervallo report incompleto.');
 return fmt(startLocal)+' – '+fmt(endLocal);
}
function runtimeSource(){
 return '\nfunction turniReportIntervalText_(date,start,end,startLocal,endLocal){return ('+reportIntervalText.toString()+')(date,start,end,startLocal,endLocal);}\n';
}
function monte(s){
 s=once(s,'const original=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,22).getValues():[];','const original=turniExtendedRows_(sh);');
 s=once(s,'const a=mins(time(r[5])),b=mins(time(r[6]));return','const a=mins(time(r[5])),b=mins(time(r[6])),interval=turniServiceInterval_(r,dataPonte_(r[2]),turniServiceClock_(r[5]),turniServiceClock_(r[6]));return');
 s=once(s,'minutes:a!==null&&b!==null&&b>a?b-a:null};','minutes:interval?interval.minutes:a!==null&&b!==null&&b>a?b-a:null,...(interval?{endDate:interval.endDate,endMs:interval.endMs}: {})};');
 // Do not count a service that is still in progress (future end day).
 s=once(s,"r.date>today||!['Approvato'","r.date>today||r.endDate&&r.endDate>today||r.endMs!==undefined&&r.endMs>Date.now()||!['Approvato'");
 return s;
}
function render(s){
 s=once(s,"date(r.date),r.start+' – '+r.end,","date(r.date),r.startLocal?turniReportIntervalText_(r.date,r.start,r.end,r.startLocal,r.endLocal):r.start+' – '+r.end,");
 s=once(s,"date(r.date)+' '+r.start+'–'+r.end+' | '","turniReportIntervalText_(r.date,r.start,r.end,r.startLocal,r.endLocal)+' | '");
 const a="date(a.originalDate)+' '+a.originalStart+'–'+a.originalEnd+' · '+a.originalActivity";
 const b="date(a.date)+' '+a.start+'–'+a.end+' · '+a.activity";
 const x="turniReportIntervalText_(a.originalDate,a.originalStart,a.originalEnd,a.originalStartLocal,a.originalEndLocal)+' · '+a.originalActivity";
 const y="turniReportIntervalText_(a.date,a.start,a.end,a.startLocal,a.endLocal)+' · '+a.activity";
 if(s.split(a).length!==3||s.split(b).length!==3)throw Error('REPORT_HISTORY_ANCHOR_MISMATCH');
 return s.split(a).join(x).split(b).join(y);
}
function history(s){
 s=once(s,"return sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,headers.length).getValues():[];","if(name==='Prestazioni')return turniExtendedRows_(sh);\n  return sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,headers.length).getValues():[];");
 s=once(s,"const start=time(s[5]),end=time(s[6]),a=mins(start),b=mins(end);\n    if(a===null||b===null||b<=a)throw Error('Orari storici incompleti.');","const start=time(s[5]),end=time(s[6]),a=mins(start),b=mins(end),interval=turniServiceInterval_(s,dataPonte_(s[2]),turniServiceClock_(s[5]),turniServiceClock_(s[6]));\n    const elapsed=interval?interval.minutes:a!==null&&b!==null&&b>a?b-a:null;\n    if(elapsed===null)throw Error('Orari storici incompleti.');");
 return once(s,'start,end,minutes:b-a,workCents:w','start,end,minutes:elapsed,...(interval?{endDate:interval.endDate,startLocal:interval.startLocal,endLocal:interval.endLocal}:{}),workCents:w');
}
function patch(centralReport,staff,centralArchive){
 let c=render(monte(centralReport)),s=render(monte(history(staff))),a=history(centralArchive);
 s=once(s,"const n=sh.getLastRow();\n    return n>1?sh.getRange(2,1,n-1,headers.length).getValues():[];","const n=sh.getLastRow();\n    if(name==='Prestazioni')return turniExtendedRows_(sh);\n    return n>1?sh.getRange(2,1,n-1,headers.length).getValues():[];");
 s=once(s,'const a=mins(start),b=mins(end),minutes=a!==null&&b!==null&&b>a?b-a:null;','const a=mins(start),b=mins(end),interval=turniServiceInterval_(r,day,turniServiceClock_(r[5]),turniServiceClock_(r[6])),minutes=interval?interval.minutes:a!==null&&b!==null&&b>a?b-a:null;');
 s=once(s,'result.push({id:id,date:day,start:start,end:end,minutes:minutes,','result.push({id:id,date:day,start:start,end:end,minutes:minutes,...(interval?{endDate:interval.endDate,startLocal:interval.startLocal,endLocal:interval.endLocal}:{}),');
 s=once(s,"entry={head,rows:n>1?sh.getRange(2,1,n-1,headers.length).getValues():[]};cache.set(name,entry);","entry={head,rows:name==='Prestazioni'?turniExtendedRows_(sh):n>1?sh.getRange(2,1,n-1,headers.length).getValues():[]};cache.set(name,entry);");
 s=once(s,"return entry.rows.map(row=>row.slice(0,headers.length));","return entry.rows.map(row=>row.slice(0,name==='Prestazioni'&&headers.length===22?row.length:headers.length));");
 // Preserve the extended interval through the staff-specific payment DTO.
 s=once(s,"date:i.date,start:i.start,end:i.end,activity:i.activity,mezzo:i.mezzo,minutes:i.minutes,","date:i.date,start:i.start,end:i.end,...(i.startLocal!==undefined||i.endLocal!==undefined?{startLocal:i.startLocal,endLocal:i.endLocal,endDate:i.endDate}:{}),activity:i.activity,mezzo:i.mezzo,minutes:i.minutes,");
 // Existing authenticated read of the staff member's own service.
 s=once(s,"const rows=n>1?sh.getRange(2,1,n-1,22).getValues():[];\n const hits=rows.filter","const rows=turniExtendedRows_(sh);\n const hits=rows.filter");
 s=once(s,"return {test:true,id,person,date:dataPonte_(r[2]),start:time(r[5]),end:time(r[6]),activity:","const interval=turniServiceInterval_(r,dataPonte_(r[2]),turniServiceClock_(r[5]),turniServiceClock_(r[6]));\n return {test:true,id,person,date:dataPonte_(r[2]),start:time(r[5]),end:time(r[6]),...(interval?{endDate:interval.endDate,startLocal:interval.startLocal,endLocal:interval.endLocal}:{}),activity:");
 a=once(a,"const a=time(start),b=time(end),minutes=a!==null&&b!==null&&b>a?b-a:null;","const a=time(start),b=time(end),interval=turniServiceInterval_(row,dataPonte_(row[2]),turniServiceClock_(row[5]),turniServiceClock_(row[6])),minutes=interval?interval.minutes:a!==null&&b!==null&&b>a?b-a:null;");
 a=once(a,"durationMinutes:minutes,rateCents:","durationMinutes:minutes,...(interval?{endDate:interval.endDate,startLocal:interval.startLocal,endLocal:interval.endLocal}:{}),rateCents:");
 a=once(a,"const n=sh.getLastRow(),raw=n>1?sh.getRange(2,1,n-1,22).getValues():[];","const n=sh.getLastRow(),raw=turniExtendedRows_(sh);");
 a=once(a,"const rows=n>1?sh.getRange(2,1,n-1,22).getValues():[],rates=tariffeSchedePrestazioni_","const rows=turniExtendedRows_(sh),rates=tariffeSchedePrestazioni_");
 return Object.freeze({centralReport:c,staff:s,centralArchive:a,deployable:false,writerAllowed:false});
}
module.exports={patch,runtimeSource,reportIntervalText};
