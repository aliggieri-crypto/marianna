'use strict';
// Candidate contract only. Never write a 24-column row to the live archive
// until every reader, correction and accounting path is upgraded and tested.
// Columns 1..22 retain their meaning. Columns 23..24 are complete Rome
// timestamps. Blank/absent extension means historical wall-clock semantics.
const TurniServiceInterval=(()=>{
 const check=(v,code='INVALID_SERVICE_INTERVAL')=>{if(!v)throw Object.assign(Error(code),{code});};
 const clockRx=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
 function date(s){
  check(typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s));
  const n=Date.parse(s+'T00:00:00Z');check(Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s);return s;
 }
 const minute=s=>{check(typeof s==='string'&&clockRx.test(s));return +s.slice(0,2)*60+ +s.slice(3);};
 function explicit(D,start,end){
  check(typeof start==='string'&&typeof end==='string'&&['+01:00','+02:00'].includes(start.slice(-6))&&['+01:00','+02:00'].includes(end.slice(-6)));
  const span=D.interval(start,end),minutes=(span.end-span.start)/60000;
  check(Number.isSafeInteger(minutes)&&minutes>0);
  return {kind:'explicit',date:date(start.slice(0,10)),endDate:date(end.slice(0,10)),start:start.slice(11,16),end:end.slice(11,16),startLocal:start,endLocal:end,startMs:span.start,endMs:span.end,minutes};
 }
 function read(D,row){
  check(Array.isArray(row)&&[22,24].includes(row.length),'INVALID_SERVICE_SCHEMA');
  const day=date(row[2]),start=row[5],end=row[6],a=minute(start),b=minute(end);
  const x=row[22],y=row[23],blank=v=>v===undefined||v===null||v==='';
  if(blank(x)&&blank(y)){
   // Do not recalculate historical records from DST or infer midnight.
   check(b>a);return {kind:'legacy',date:day,endDate:day,start,end,minutes:b-a};
  }
  check(!blank(x)&&!blank(y),'INVALID_SERVICE_SCHEMA');
  const result=explicit(D,x,y);
  check(result.date===day&&result.start===start&&result.end===end,'SERVICE_INTERVAL_MISMATCH');
  check(typeof row[7]==='number'&&row[7]===Math.round(result.minutes/60*100)/100,'SERVICE_DURATION_MISMATCH');
  return result;
 }
 function extend(D,row,start,end){
  check(Array.isArray(row)&&row.length===22,'INVALID_SERVICE_SCHEMA');
  const p=explicit(D,start,end),next=row.slice();
  // No changes to activity, tariff, forfait, reimbursement or payment fields.
  next[2]=p.date;next[5]=p.start;next[6]=p.end;next[7]=Math.round(p.minutes/60*100)/100;
  next.push(p.startLocal,p.endLocal);return next;
 }
 function overlap(D,a,b){
  // For a new explicit interval, check physical overlap with the whole legacy
  // record, including the previous service date. Ambiguity fails closed; old
  // accounting semantics are untouched.
  check(a?.kind==='explicit'&&b&&['legacy','explicit'].includes(b.kind));
  if(b.kind==='explicit')return a.startMs<b.endMs&&b.startMs<a.endMs;
  if(b.date<a.date||b.date>a.endDate)return false; // legacy validated same-day
  const candidates=t=>['+01:00','+02:00'].flatMap(o=>{try{return [D.instant(b.date+'T'+t+o)];}catch(e){return [];}});
  const starts=candidates(b.start),ends=candidates(b.end);
  check(starts.length===1&&ends.length===1&&starts[0]<ends[0],'LEGACY_INTERVAL_AMBIGUOUS');
  return a.startMs<ends[0]&&starts[0]<a.endMs;
 }
 return Object.freeze({explicit,read,extend,overlap});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniServiceInterval;
