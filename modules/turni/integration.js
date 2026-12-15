'use strict';
// Candidate composition for the central TEST bridge, not a public endpoint.
// The actual signed guards, allowlists and portal callers remain unchanged.
const TurniIntegration=(()=>{
 const fail=code=>{throw Object.assign(Error(code),{code});};
 const check=(v,code)=>{if(!v)fail(code);};
 const roles=Object.freeze({
  adminTurniViewTest:'admin',adminTurniCommandTest:'admin',adminTurniRecoveryTest:'admin',adminTurniReportTest:'admin',adminTurniDraftTest:'admin',adminTurniReconcileTest:'admin',adminTurniAssociationOptionsTest:'admin',adminTurniAssociationPreviewTest:'admin',adminTurniAssociateTest:'admin',adminTurniRetireTest:'admin',
  turniViewTest:'owner',turniCommandTest:'owner',turniReportTest:'owner',turniDraftTest:'owner',turniReconcileTest:'owner',turniAssociationOptionsTest:'owner',turniAssociationPreviewTest:'owner',turniAssociateTest:'owner',turniRetireTest:'owner',
  staffTurniViewTest:'staff',staffTurniCommandTest:'staff',staffTurniReportTest:'staff',staffTurniDraftTest:'staff',staffTurniSaveTest:'staff',staffTurniReconcileTest:'staff'
 });
 const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
 const localFmt=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const local=ms=>{const p=Object.fromEntries(localFmt.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;};
 // Do not infer activity, money, dates or missing punches.
 function draftForLegacy(D,draft){
  const base={...draft,legacyFields:null,blockReason:null};
  if(draft.missingStart)return {...base,blockReason:'MISSING_START'};
  if(draft.requiresTimeCorrection)return {...base,blockReason:'TIME_CORRECTION_REQUIRED'};
  const a=local(draft.proposedStart),b=local(draft.proposedEnd);
  const offset=(s,ms)=>['+01:00','+02:00'].find(o=>{try{return D.instant(s+o)===ms;}catch(e){return false;}});
  const startOffset=offset(a,draft.proposedStart),endOffset=offset(b,draft.proposedEnd);
  if(!startOffset||!endOffset)return {...base,blockReason:'TIME_CORRECTION_REQUIRED'};
  base.actualInterval={start:a+startOffset,end:b+endOffset,minutes:(draft.proposedEnd-draft.proposedStart)/60000};
  if(a.slice(0,10)!==b.slice(0,10))return {...base,blockReason:'OVERNIGHT_REVIEW'};
  const offsets=s=>['+01:00','+02:00'].filter(o=>{try{D.instant(s+o);return true;}catch(e){return false;}});
  if(offsets(a).length!==1||offsets(b).length!==1||offsets(a)[0]!==offsets(b)[0])
   return {...base,blockReason:'DST_REVIEW'};
  if(a.slice(11)>=b.slice(11))return {...base,blockReason:'TIME_CORRECTION_REQUIRED'};
  if(a.slice(0,4)<'2020'||a.slice(0,4)>'2100')return {...base,blockReason:'DATE_REVIEW'};
  return {...base,legacyFields:{person:draft.personId,date:a.slice(0,10),start:a.slice(11),end:b.slice(11)}};
 }
 function create({D,R,S,E,port,digest,clock,enabled,verifyManager,verifyStaff,stillAuthorized,readPeople,performance=null}){
  check([digest,clock,enabled,verifyManager,verifyStaff,stillAuthorized,readPeople].every(f=>typeof f==='function'),'SERVER_NOT_CONFIGURED');
  // One invocation gets one request-local context. No global mutable identity.
  function handle(action,request){
   if(!own(roles,action)||!request||request.action!==action||enabled()!==true)return {ok:false,code:'ACCESS_DENIED'};
   const role=roles[action];
   let identity,payload,roster,names;
   try{
    if(role==='staff'){
     // Existing staff signature covers person both in envelope and data.
     const verified=verifyStaff(request);
     check(verified&&verified.person===request.person&&verified.payload&&verified.payload.person===verified.person,'FORBIDDEN');
     identity=verified.person;
     const {person,...body}=verified.payload;payload=body;
    }else{
     // Existing manager guard normalizes req.email and returns signed data.
     payload=verifyManager(request);
     identity=request.email;
    }
    check(typeof identity==='string'&&identity.length>0&&identity.length<=254,'FORBIDDEN');
    check(payload&&typeof payload==='object'&&!Array.isArray(payload),'FORBIDDEN');
    const people=readPeople();
    check(Array.isArray(people)&&people.every(p=>p&&typeof p.id==='string'&&typeof p.name==='string'),'FORBIDDEN');
    roster=people.map(p=>p.id);names=Object.fromEntries(people.map(p=>[p.id,p.name]));
    check(new Set(roster).size===roster.length&&roster.every(x=>/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(x)),'FORBIDDEN');
    check(role!=='staff'||roster.includes(identity),'FORBIDDEN');
    // Recheck identity, feature guard and roster after acquiring the central
    // lock, before even recovering a prior intent. No nonce consumption twice.
    const recheck=()=>{
     check(enabled()===true&&stillAuthorized(role,identity)===true,'FORBIDDEN');
     const fresh=readPeople().map(p=>p.id).sort();
     check(JSON.stringify(fresh)===JSON.stringify([...roster].sort()),'FORBIDDEN');
    };
    const lockedPort={...port,exclusive:fn=>port.exclusive(()=>{recheck();return fn();})};
    const repository=R.create(D,lockedPort,digest);
    const perfEnabled=()=>performance?.enabled(role,identity)===true;
    if(action.endsWith('SaveTest')||action.endsWith('ReconcileTest')||action.endsWith('AssociationOptionsTest')||action.endsWith('AssociationPreviewTest')||action.endsWith('AssociateTest')||action.endsWith('RetireTest')){
     check(perfEnabled()&&JSON.stringify(payload).length<=1800,'INVALID_COMMAND');
     const actor={role,id:role==='staff'?identity:'mgr-'+digest('turni-manager-v1:'+identity.trim().toLowerCase())};
     const handoff=performance.make(identity,role,actor,repository);
     let result;
     if(action.endsWith('SaveTest')){
      check(role==='staff'&&Object.keys(payload).sort().join(',')==='expectedRevision,operationId,payload,shiftId','INVALID_COMMAND');
      check(payload.payload&&payload.payload.person===identity,'FORBIDDEN');
      result=handoff.submit(actor,roster,payload);
     }else if(action.endsWith('RetireTest')){
      check(role!=='staff','FORBIDDEN');
      result=handoff.retire(actor,roster,payload);
     }else if(action.endsWith('AssociationOptionsTest')){
      check(role!=='staff','FORBIDDEN');
      result=handoff.listManual(actor,roster,payload);
     }else if(action.endsWith('AssociationPreviewTest')){
      check(role!=='staff','FORBIDDEN');
      result=handoff.previewManual(actor,roster,payload);
     }else if(action.endsWith('AssociateTest')){
      check(role!=='staff'&&Object.keys(payload).sort().join(',')==='expectedRevision,fingerprint,operationId,performanceId,shiftId','INVALID_COMMAND');
      result=handoff.associateManual(actor,roster,payload);
     }else{
      check(Object.keys(payload).join(',')==='shiftId'&&typeof payload.shiftId==='string','INVALID_COMMAND');
      result=handoff.reconcile(actor,roster,payload.shiftId);
     }
     return {ok:true,role,data:result};
    }
    if(action.endsWith('ReportTest')||action.endsWith('DraftTest')){
     check(JSON.stringify(payload).length<=2000,'INVALID_COMMAND');
     const actor={role,id:role==='staff'?identity:'mgr-'+digest('turni-manager-v1:'+identity.trim().toLowerCase())};
     let data;
     if(action.endsWith('DraftTest')){
      check(Object.keys(payload).join(',')==='shiftId'&&typeof payload.shiftId==='string','INVALID_COMMAND');
      data=repository.readProjection(actor,roster,state=>{
       const draft=draftForLegacy(D,D.performanceDraft(state,actor,payload.shiftId,roster));
       const row=state.shifts.find(s=>s.id===payload.shiftId);
       return {...draft,canSubmit:role==='staff'&&perfEnabled()&&!!draft.legacyFields&&!row.performanceIntent&&!lockedPort.pending()};
      });
     }else{
      check(Object.keys(payload).every(k=>['from','to','personId','status'].includes(k)),'INVALID_COMMAND');
      data=repository.readProjection(actor,roster,state=>{
       const r=E.report(D,state,actor,roster,names,payload,clock());
       // Only the report model; no raw journal, snapshot or receipt.
       return {period:r.period,generated:r.generated,person:r.person,status:r.status,sheets:r.sheets};
      });
     }
     return {ok:true,role,data};
    }
    const server=S.create({repository,verify:()=>({role,identity,payload}),activeStaff:()=>roster,clock,digest,enabled});
    const result=server.handle(action,request);
    if(result.ok&&action.endsWith('ViewTest')){
     const manager=role!=='staff';
     const shifts=result.data.shifts.map(s=>({
      id:s.id,personId:s.personId,start:s.start,end:s.end,revision:s.revision,status:s.status,
      proposerRole:s.proposerRole,changeProposal:manager?Boolean(s.changeOf):s.changeProposal,
      ...(manager?{reservationState:s.performanceIntent?(['reserved','notWritten'].includes(s.performanceIntent.phase)?'closable':'uncertain'):null}:{}),
      impediment:s.impediment?{reason:s.impediment.reason,alternative:s.impediment.alternative||null}:null,
      attendance:manager?D.attendanceView(s):s.attendance
     })).map(s=>({...s,attendance:{status:s.attendance.status,clockInAt:s.attendance.clockInAt,clockOutAt:s.attendance.clockOutAt,reviewReason:s.attendance.reviewReason||null,correction:s.attendance.correction?{status:s.attendance.correction.status,start:s.attendance.correction.start,end:s.attendance.correction.end,reason:s.attendance.correction.reason,...(s.attendance.correction.decisionReason?{decisionReason:s.attendance.correction.decisionReason}:{})}:null}}));
     return {...result,data:{...result.data,shifts},context:{serverNow:clock(),personId:manager?null:identity,
      performanceEnabled:perfEnabled(),people:people.filter(p=>manager||p.id===identity).map(p=>({id:p.id,name:p.name}))}};
    }
    return result;
   }catch(e){
    return {ok:false,code:['INVALID_COMMAND','INVALID_PERIOD','INVALID_FILTER','CLOCK_OUT_REQUIRED','PERFORMANCE_ALREADY_LINKED','REVIEW_CLOSED'].includes(e?.code)?e.code:'ACCESS_DENIED'};
   }
  }
  return Object.freeze({handle});
 }
 return Object.freeze({create,draftForLegacy});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniIntegration;
