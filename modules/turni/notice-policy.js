'use strict';
// Private policy for the existing maintenance run; no trigger or I/O.
// All callbacks must be read-only except the explicitly authorized transport.
const TurniNoticePolicy=(()=>{
 const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
 const clockRx=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
 const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const local=ms=>{const p=Object.fromEntries(fmt.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;};
 function lease(readMarker,id){
  check(typeof readMarker==='function'&&typeof id==='string'&&/^[a-f0-9]{32}$/.test(id),'NOTICE_GUARD_REQUIRED');
  return Object.freeze({assertActive(){const s=readMarker();check(s&&s.pause===null&&s.active?.id===id,'NOTICE_GUARD_REQUIRED');}});
 }
 function settings(raw){
  if(!raw||raw.enabled!==true)return {enabled:false};
  const {activeFrom,reminderMinutes,graceMinutes}=raw;
  check(Number.isSafeInteger(activeFrom)&&activeFrom>0&&Number.isFinite(new Date(activeFrom).getTime())&&[reminderMinutes,graceMinutes].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=10080),'INVALID_NOTICE_CONFIG');
  // Each transport channel has an independent, explicitly configured gate.
  // Bell projection does not consume transport claims.
  return {enabled:true,activeFrom,reminderMinutes,graceMinutes,channelsByKind:{review:raw.adminReview===false?[]:['email'],reminder:raw.staffReminders===true?['email']:[]}};
 }
 function adminDirectory(emails,digest){
  check(Array.isArray(emails)&&emails.length===2&&new Set(emails).size===2&&typeof digest==='function','INVALID_RECIPIENTS');
  const byId=new Map();
  for(const email of emails){
   check(typeof email==='string'&&email===email.trim().toLowerCase()&&/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email),'INVALID_RECIPIENTS');
   const hash=digest('turni-manager-v1:'+email);
   check(/^[a-f0-9]{64}$/.test(hash),'INVALID_RECIPIENTS');
   byId.set('mgr-'+hash,email);
  }
  check(byId.size===emails.length,'INVALID_RECIPIENTS');
  return byId;
 }
 function staffDirectory(raw,roster,adminEmails=[]){
  check(raw&&typeof raw==='object'&&!Array.isArray(raw)&&Array.isArray(roster)&&Array.isArray(adminEmails),'INVALID_RECIPIENTS');
  const out=new Map(),used=new Set(adminEmails.map(x=>String(x).toLowerCase()));
  for(const [person,email] of Object.entries(raw)){
   check(roster.includes(person)&&typeof email==='string'&&email===email.trim().toLowerCase()&&email.length<=254&&/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)&&!used.has(email),'INVALID_RECIPIENTS');
   used.add(email);out.set(person,email);
  }
  check(out.size>0,'INVALID_RECIPIENTS');return out;
 }
 function eligiblePreferences(p,person){
  // Use only existing admin preferences. No reuse of report addresses.
  return !!p&&p.mode==='immediate'&&Array.isArray(p.actors)&&p.actors.includes(person)&&Array.isArray(p.categories)&&p.categories.includes('prestazioni');
 }
 function evidence(D,row,records,linkedIds=[]){
  check(row&&typeof row.personId==='string'&&Number.isSafeInteger(row.start)&&Number.isSafeInteger(row.end)&&row.start<row.end&&Array.isArray(records)&&Array.isArray(linkedIds),'INVALID_NOTICE_EVIDENCE');
  if(row.performanceIntent)return 'reservation'; // pending registration, no false missing-service email
  // Compare the programmed interval and known punches. Uncertain local times
  // or malformed records on relevant dates suppress the alert, never link.
  const approved=row.attendanceCorrection?.status==='approved'?row.attendanceCorrection:null;
  const a=Math.min(row.start,row.attendance?.inAt??row.start,approved?.start??row.start),b=Math.max(row.end,row.attendance?.outAt??row.end,approved?.end??row.end);
  const first=local(a).slice(0,10),last=local(b).slice(0,10);
  const seen=new Set();let overlap=false;
  for(const r of records){
   if(!r||r.personId!==row.personId)continue;
   if(typeof r.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.date))return 'ambiguous';
   const dateMs=Date.parse(r.date+'T00:00:00Z');
   if(!Number.isFinite(dateMs)||new Date(dateMs).toISOString().slice(0,10)!==r.date)return 'ambiguous';
   if(r.date<first||r.date>last)continue;
   if(typeof r.id!=='string'||!r.id||seen.has(r.id))return 'ambiguous';
   seen.add(r.id);
   if(r.status==='Annullato')continue;
   if(!['In attesa','Da verificare','Approvato','Verificato','Rifiutato'].includes(r.status)||!clockRx.test(r.start)||!clockRx.test(r.end)||r.start>=r.end)return 'ambiguous';
   const resolve=t=>['+01:00','+02:00'].flatMap(o=>{try{return [D.instant(r.date+'T'+t+o)];}catch(e){return [];}});
   const starts=resolve(r.start),ends=resolve(r.end);
   if(starts.length!==1||ends.length!==1||starts[0]>=ends[0])return 'ambiguous';
   if(starts[0]<b&&ends[0]>a)overlap=true;
  }
  return overlap?'overlap':'absent';
 }
 function absence(D,row,records,linkedIds=[]){return evidence(D,row,records,linkedIds)==='absent';}
 // The existing alert key is shared: these are alternate explanations, not
 // a second automatic mail for a previously claimed review.
 function reviewMessage(D,notice,context,{directory,prefs,records,anomalies=false}){
  if(notice.kind!=='review'||notice.channel!=='email'||!context||context.row.id!==notice.shiftId||context.row.personId!==notice.personId)return null;
  const who=directory.get(notice.recipientId);
  if(!who||!eligiblePreferences(prefs(who),notice.personId))return null;
  const state=evidence(D,context.row,records(),context.linkedIds);
  if(state==='absent')return 'review';
  if(!anomalies)return null;
  if(state==='reservation')return context.row.performanceIntent&&['reserved','notWritten'].includes(context.row.performanceIntent.phase)?'notWritten':'uncertain';
  if(state==='overlap')return 'possibleManual';
  return null; // malformed or ambiguous evidence cannot establish an overlap
 }
 function eligible(D,notice,context,{directory,prefs,records}){
  if(notice.kind!=='review'||notice.channel!=='email'||!context||context.row.id!==notice.shiftId||context.row.personId!==notice.personId)return false;
  const who=directory.get(notice.recipientId);
  return !!who&&eligiblePreferences(prefs(who),notice.personId)&&absence(D,context.row,records(),context.linkedIds);
 }
 return Object.freeze({lease,settings,adminDirectory,staffDirectory,eligiblePreferences,evidence,absence,reviewMessage,eligible});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniNoticePolicy;
