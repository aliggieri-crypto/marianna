'use strict';
// Candidate-only readback of explicit intervals. Do not remove the composed
// archive schema guard until the extended writer, UI and other readers pass.
function once(s,a,b){
 if(typeof s!=='string'||s.split(a).length!==2)throw Error('EVIDENCE_ANCHOR_MISMATCH: '+a.slice(0,100));
 return s.replace(a,b);
}
function patch(sources){
 const out={...sources};let h=out['performance-handoff.js'],a=out['legacy-adapter.js'],e=out['legacy-evidence.js'],q=out['notice-policy.js'],b=out['apps-script-bridge.js'];
 h=once(h,'  return out;\n }\n function create(',[
 "  const explicit=Object.hasOwn(v,'startLocal')||Object.hasOwn(v,'endLocal');",
 "  if(explicit){",
 "   const iso=/^\\d{4}-\\d{2}-\\d{2}T(?:[01]\\d|2[0-3]):[0-5]\\d\\+(?:01|02):00$/;",
 "   check(typeof v.startLocal==='string'&&typeof v.endLocal==='string'&&iso.test(v.startLocal)&&iso.test(v.endLocal)&&v.startLocal.slice(0,10)===out.date&&v.startLocal.slice(11,16)===out.start&&v.endLocal.slice(11,16)===out.end&&Date.parse(v.endLocal)>Date.parse(v.startLocal),'INVALID_COMMAND');",
 "   out.startLocal=v.startLocal;out.endLocal=v.endLocal;",
 "  }","  return out;"," }"," function create("].join('\n'));
 a=once(a,'effectiveRows,verifyFence=null})','effectiveRows,verifyFence=null,readServiceRows,validateServiceInterval})');
 a=once(a,'readPlans,effectiveRows].every','readPlans,effectiveRows,readServiceRows,validateServiceInterval].every');
 a=once(a,"return n===1?[]:sh.getRange(2,1,n-1,width).getValues();","return width===22?readServiceRows(sh):n===1?[]:sh.getRange(2,1,n-1,width).getValues();");
 a=once(a,"check(Array.isArray(v)&&v.length===22,'INVALID_PERFORMANCE_EVIDENCE');","check(Array.isArray(v)&&[22,24].includes(v.length),'INVALID_PERFORMANCE_EVIDENCE');\n   const interval=validateServiceInterval(v,date(v[2]),String(v[5]),String(v[6]));\n   check(v.length===22?!interval:!!interval,'INVALID_PERFORMANCE_EVIDENCE');");
 a=once(a,"verificationStatus:String(v[14]||'')};","verificationStatus:String(v[14]||''),...(interval?{startLocal:interval.startLocal,endLocal:interval.endLocal}:{})};");
 const f="sh.getRange(hits[0]+2,1,1,22).getFormulas()[0]";
 if(a.split(f).length!==4)throw Error('EVIDENCE_ANCHOR_MISMATCH');
 a=a.split(f).join('sh.getRange(hits[0]+2,1,1,sh.getLastColumn()).getFormulas()[0]');
 a=once(a,"const auditRows=rows(audit,6).filter(r=>String(r[4])===q.performanceId&&String(r[1])==='REGISTRA_PRESTAZIONE_TEST').map(r=>({id:String(r[4]),operation:String(r[1]),identity:String(r[2]),role:String(r[3])}));","const auditRows=rows(audit,6).map((r,i)=>({r,i})).filter(({r})=>String(r[4])===q.performanceId&&String(r[1])==='REGISTRA_PRESTAZIONE_TEST').map(({r,i})=>{check(!audit.getRange(i+2,1,1,6).getFormulas()[0].some(Boolean),'INVALID_PERFORMANCE_EVIDENCE');return {id:String(r[4]),operation:String(r[1]),identity:String(r[2]),role:String(r[3])};});");
 // Extended choices remain explicit, with a fingerprint of both instants.
 a=once(a,"const event=audits[events[0]],identity=String(event[2]||'').trim().toLowerCase();","if(raw.startLocal!==undefined||current.some(r=>r.startLocal!==undefined)){check(q.preview===true&&current.length===1&&raw.startLocal!==undefined&&H.canonical(H.normalized(raw))===H.canonical(H.normalized(current[0])),'PERFORMANCE_DRAFT_REVIEW_REQUIRED');}\n   const event=audits[events[0]],identity=String(event[2]||'').trim().toLowerCase();");
 a=once(a,"state:row.verificationStatus,fingerprint}};","state:row.verificationStatus,fingerprint,...(row.startLocal!==undefined?{startLocal:row.startLocal,endLocal:row.endLocal}:{})}};");
 a=once(a,"state:r.verificationStatus});","state:r.verificationStatus,...(r.startLocal!==undefined?{startLocal:r.startLocal,endLocal:r.endLocal}:{})});");
 h=once(h,"check(d.legacyFields,'PERFORMANCE_DRAFT_REVIEW_REQUIRED');return d.legacyFields;","const fields=d.legacyFields||integration.extendedFields?.(d);check(fields,'PERFORMANCE_DRAFT_REVIEW_REQUIRED');return fields;");
 h=once(h,"const matchesCorrection=(f,p)=>!f||p&&p.date===f.date&&p.start===f.start&&p.end===f.end;","const matchesCorrection=(f,p)=>!f||p&&['date','start','end','startLocal','endLocal'].every(k=>p[k]===f[k]);");
 h=once(h,".map(({performanceId,date,start,end,activity,state})=>({performanceId,date,start,end,activity,state}))",".map(({performanceId,date,start,end,activity,state,startLocal,endLocal})=>({performanceId,date,start,end,activity,state,...(startLocal!==undefined?{startLocal,endLocal}:{})}))");
 h=once(h,"const {performanceId,date,start,end,activity,state:verificationState,fingerprint}=e.preview;","const {performanceId,date,start,end,activity,state:verificationState,fingerprint,startLocal,endLocal}=e.preview;");
 h=once(h,"activity,state:verificationState,fingerprint};","activity,state:verificationState,fingerprint,...(startLocal!==undefined?{startLocal,endLocal}:{})};");
 h=once(h,"if(confirmed)check(e?.preview?.fingerprint===request.fingerprint,'PERFORMANCE_SAVE_REVIEW_REQUIRED');","if(e?.preview?.startLocal!==undefined)check(confirmed,'PERFORMANCE_SAVE_REVIEW_REQUIRED');\n    if(confirmed)check(e?.preview?.fingerprint===request.fingerprint,'PERFORMANCE_SAVE_REVIEW_REQUIRED');");
 a=once(a,'const f=sheet.getRange(2,1,data.length,width).getFormulas();','const actualWidth=width===22?sheet.getLastColumn():width;\n     const f=sheet.getRange(2,1,data.length,actualWidth).getFormulas();');
 a=once(a,"r.length===width),'INVALID_PERFORMANCE_EVIDENCE');","r.length===actualWidth),'INVALID_PERFORMANCE_EVIDENCE');");
 e=once(e,'  const payload=H.normalized(row);',"  const payload=H.normalized(row);\n  if(payload.startLocal!==undefined||now.startLocal!==undefined)check(H.canonical(payload)===H.canonical(H.normalized(now)),'INVALID_PERFORMANCE_EVIDENCE');");
 q=once(q,"   if(r.date<first||r.date>last)continue;","   const explicit=Object.hasOwn(r,'startLocal')||Object.hasOwn(r,'endLocal');\n   if(!explicit&&(r.date<first||r.date>last))continue;");
 q=once(q,"   if(r.status==='Annullato')continue;",[
 "   if(explicit){",
 "    let x,y;try{if(typeof r.startLocal!=='string'||typeof r.endLocal!=='string'||r.startLocal.slice(0,10)!==r.date||r.startLocal.slice(11,16)!==r.start||r.endLocal.slice(11,16)!==r.end)return 'ambiguous';x=D.instant(r.startLocal);y=D.instant(r.endLocal);if(x>=y)return 'ambiguous';}catch(e){return 'ambiguous';}",
 "    if(r.status==='Annullato'){if(r.annulmentVerified!==true)return 'ambiguous';continue;}",
 "    if(!['In attesa','Da verificare','Approvato','Verificato','Rifiutato'].includes(r.status))return 'ambiguous';",
 "    if(x<b&&y>a)overlap=true;",
 "    continue;",
 "   }",
 "   if(r.status==='Annullato')continue;"].join('\n'));
 const anchor='readPlans:notifRegistroPrestazioniTest_,effectiveRows:righeEffettiveRettificheTest_});';
 if(b.split(anchor).length!==3)throw Error('EVIDENCE_ANCHOR_MISMATCH');
 b=b.split(anchor).join('readPlans:notifRegistroPrestazioniTest_,effectiveRows:righeEffettiveRettificheTest_,readServiceRows:turniExtendedRows_,validateServiceInterval:turniServiceInterval_});');
 b=once(b,"const all=n>1?sh.getRange(2,1,n-1,22).getValues():[],plans=notifRegistroPrestazioniTest_(b);","const all=turniExtendedRows_(sh),plans=notifRegistroPrestazioniTest_(b);");
 b=once(b,"status:String(v[14])};","status:String(v[14]),...(v.length===24?{startLocal:v[22],endLocal:v[23]}:{})};");
 // Reuse the same annulment proof as the link reconciler, with a single
 // snapshot of rows/audit/plans. No independent inference from status.
 a=once(a,"function readLinkedStatus(q){","function readLinkedStatus(q,snapshot=null){");
 a=once(a,"const {b,sh,audit}=sheets(),all=rows(sh,22),audits=rows(audit,6),plans=readPlans(b);","const {b,sh,audit,all,audits,plans}=snapshot||(()=>{const t=sheets();return {...t,all:rows(t.sh,22),audits:rows(t.audit,6),plans:readPlans(t.b)};})();");
 a=once(a,"  function unused(id){",[
 "  function verifiedAnnulments(personId){",
 "   const t=sheets(),all=rows(t.sh,22),audits=rows(t.audit,6),plans=readPlans(t.b),snapshot={...t,all,audits,plans};",
 "   const candidates=all.filter(r=>String(r[3])===personId&&String(r[14])==='Annullato');",
 "   const verified=[];",
 "   // Bound the per-run proof workload. Unchecked rows remain ambiguous.",
 "   for(const r of candidates.slice(-20)){try{const id=String(r[0]);if(readLinkedStatus({performanceId:id,shiftId:id,personId},snapshot).status==='annulled')verified.push(id);}catch(e){/* no affirmative proof */}}",
 "   return verified;",
 "  }",
 "  function unused(id){"].join('\n'));
 a=once(a,"    readLinkedStatus(q){check(verified()","    verifiedAnnulments(personId){check(role==='admin'&&verified(),'FORBIDDEN');return verifiedAnnulments(personId);},\n    readLinkedStatus(q){check(verified()");
 // A raw annulment cannot suppress a missing-service notice without proof,
 // for ordinary as well as extended records.
 q=once(q,"   if(r.status==='Annullato')continue;","   if(r.status==='Annullato'){if(r.annulmentVerified!==true)return 'ambiguous';continue;}");
 b=once(b,"const {D,R,P,V,N,Q}=turniBuildModulesTest_(),digest=","const {D,R,P,V,N,Q,H,L,A}=turniBuildModulesTest_(),digest=");
 b=once(b,"  return righeEffettiveRettificheTest_(all,plans).filter(r=>String(r[3]).trim().toLowerCase()===personId).map(r=>{",[
 "  const actor={role:'admin',id:'mgr-'+digest('turni-manager-v1:'+owner)};",
 "  const proof=A.create({H,E:L,digest,archive:book,authorized:(role,id)=>{lease.assertActive();return bound()&&role==='admin'&&id===owner&&directory().has(actor.id);},",
 "   validate(){throw Error('READ_ONLY');},save(){throw Error('READ_ONLY');},normalizeRow:normalizzaRigaCorrezionePrestazioneTest_,date:dataPonte_,cents:denaroPonte_,readPlans:notifRegistroPrestazioniTest_,effectiveRows:righeEffettiveRettificheTest_,readServiceRows:turniExtendedRows_,validateServiceInterval:turniServiceInterval_});",
 "  const verified=all.some(r=>String(r[3])===personId&&String(r[14])==='Annullato')?new Set(proof.make(owner,'admin',actor).verifiedAnnulments(personId)):new Set();",
 "  return righeEffettiveRettificheTest_(all,plans).filter(r=>String(r[3]).trim().toLowerCase()===personId).map(r=>{"].join('\n'));
 b=once(b,"status:String(v[14]),...(v.length===24?","status:String(v[14]),...(verified.has(String(v[0]))?{annulmentVerified:true}:{}),...(v.length===24?");
 out['performance-handoff.js']=h;out['legacy-adapter.js']=a;out['legacy-evidence.js']=e;out['notice-policy.js']=q;out['apps-script-bridge.js']=b;
 return out;
}
module.exports={patch};
