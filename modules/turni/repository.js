'use strict';

/**
 * T03a storage contract, isolated. No Google API, credentials, or real sheets.
 * A production port must hold the CENTRAL writer lock, durably record intent,
 * atomically apply the complete diff + metadata, and reread it before clearing.
 * All arguments to dispatch except command come from trusted server context.
 */
const TurniRepository = (() => {
  const fail=code=>{throw Object.assign(new Error(code),{code});};
  const check=(v,code)=>{if(!v)fail(code);};
  const clone=v=>JSON.parse(JSON.stringify(v));
  const names=Object.freeze(['requests','shifts','journal','receipts','notificationLedger']);
  const immutable=new Set(['journal','receipts']);
  const schemaVersion=1;
  function canonical(v) {
    if(v===null||typeof v==='string'||typeof v==='boolean')return JSON.stringify(v);
    if(typeof v==='number'&&Number.isSafeInteger(v))return String(v);
    if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
    check(v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype,'INVALID_STORAGE_VALUE');
    return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
  }
  function hash(digest,v) {
    const h=digest(canonical(v));
    check(typeof h==='string'&&/^[a-f0-9]{64}$/.test(h),'INVALID_DIGEST');
    return h;
  }
  function keyOf(name,record) {
    check(record&&typeof record==='object'&&!Array.isArray(record),'INVALID_STORAGE_RECORD');
    const key=name==='notificationLedger'?record.key:record.id;
    check(typeof key==='string'&&key.length>0&&key.length<=1500,'INVALID_STORAGE_KEY');
    return key;
  }
  function encode(state,digest) {
    check(state&&Number.isSafeInteger(state.version)&&state.version>=0,'INVALID_STORAGE_VERSION');
    check(Object.keys(state).every(k=>k==='version'||names.includes(k)),'INVALID_STORAGE_FIELD');
    const tables={};
    for(const n of names) {
      const records=n==='notificationLedger'?(state[n]||[]):state[n];
      check(Array.isArray(records),'INVALID_STORAGE_TABLE');
      const keys=new Set();
      tables[n]=records.map((record,ordinal)=>{
        const key=keyOf(n,record);
        check(!keys.has(key),'DUPLICATE_STORAGE_KEY');keys.add(key);
        const payload=canonical(record);
        // Keep well below the Sheets single-cell limit. Oversized records
        // require an explicit chunking design, never truncation or partial save.
        check(payload.length<=40000,'STORAGE_RECORD_TOO_LARGE');
        return {key,ordinal,payload};
      });
    }
    const body={schemaVersion,version:state.version,tables};
    return {...body,digest:hash(digest,body)};
  }
  function decode(image,digest) {
    check(image&&image.schemaVersion===schemaVersion&&Number.isSafeInteger(image.version)&&image.version>=0,'INVALID_STORAGE_SCHEMA');
    check(image.tables&&Object.keys(image.tables).sort().join(',')===[...names].sort().join(','),'INVALID_STORAGE_TABLES');
    const state={version:image.version};
    for(const n of names) {
      check(Array.isArray(image.tables[n]),'INVALID_STORAGE_TABLE');
      const rows=image.tables[n].slice().sort((a,b)=>a.ordinal-b.ordinal);
      const keys=new Set();
      state[n]=rows.map((r,i)=>{
        check(r&&Object.keys(r).sort().join(',')==='key,ordinal,payload'&&r.ordinal===i&&typeof r.payload==='string'&&r.payload.length<=40000,'INVALID_STORAGE_ROW');
        let data;
        try{data=JSON.parse(r.payload);}catch(e){fail('INVALID_STORAGE_PAYLOAD');}
        check(canonical(data)===r.payload&&keyOf(n,data)===r.key&&!keys.has(r.key),'INVALID_STORAGE_ROW');
        keys.add(r.key);return data;
      });
    }
    const expected=encode(state,digest);
    // Ordinals represent ordering, never identity. Physical row order can vary.
    check(expected.digest===image.digest,'STORAGE_DIGEST_MISMATCH');
    return state;
  }
  function diff(before,after) {
    check(after.version===before.version+1,'INVALID_TRANSITION_VERSION');
    const changes={};
    for(const n of names) {
      const old=new Map(before.tables[n].map(x=>[x.key,x]));
      const next=new Map(after.tables[n].map(x=>[x.key,x]));
      const upserts=[],deletes=[];
      for(const [key,row] of next) {
        const previous=old.get(key);
        if(!previous||canonical(previous)!==canonical(row)) {
          check(!previous||!immutable.has(n),'IMMUTABLE_HISTORY_CHANGED');
          upserts.push(clone(row));
        }
      }
      for(const key of old.keys())if(!next.has(key)) {
        // Domain transitions retain all records. Purge/migration is separate.
        deletes.push(key);
      }
      check(deletes.length===0,'STORAGE_DELETION_FORBIDDEN');
      changes[n]={upserts,deletes};
    }
    return changes;
  }
  function create(domain,port,digest) {
    for(const m of ['exclusive','load','pending','begin','commit','finish'])check(typeof port[m]==='function','INVALID_STORAGE_PORT');
    check(domain&&typeof domain.apply==='function'&&typeof digest==='function','INVALID_STORAGE_PORT');
    function read() {
      const image=port.load();
      const state=decode(image,digest);
      check(image.version===0?image.lastCommit===null:typeof image.lastCommit==='string'&&image.lastCommit.length>0,'INVALID_COMMIT_MARKER');
      return {image,state};
    }
    function recoverLocked() {
      const p=port.pending();
      if(!p)return {status:'clean'};
      check(typeof p.operationId==='string'&&p.operationId.length>0&&Number.isSafeInteger(p.fromVersion)&&p.fromVersion>=0&&p.toVersion===p.fromVersion+1&&[p.fromDigest,p.toDigest].every(h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h)),'INVALID_STORAGE_INTENT');
      const current=read().image;
      if(current.version===p.toVersion&&current.digest===p.toDigest&&current.lastCommit===p.operationId) {
        check(port.finish(clone(p))===true&&!port.pending(),'STORAGE_FINISH_UNCONFIRMED');
        return {status:'committed',operationId:p.operationId};
      }
      // Even if baseline looks unchanged, a transport error is not proof
      // that the remote write won't complete. Keep durable intent and stop.
      return {status:'reviewRequired',operationId:p.operationId};
    }
    // Only server-internal callers supply transitions and operation IDs.
    function transact(operationId,transition) {
      return port.exclusive(()=>{
        const recovery=recoverLocked();
        check(recovery.status!=='reviewRequired','STORAGE_RECONCILIATION_REQUIRED');
        const {image,state}=read();
        const result=transition(state);
        if(result.replayed)return {result:clone(result.result),replayed:true,recovered:recovery.status==='committed'};
        const before=encode(state,digest),after=encode(result.state,digest);
        const intent={operationId,fromVersion:before.version,fromDigest:before.digest,
          toVersion:after.version,toDigest:after.digest};
        const changes=diff(before,after);
        if(typeof port.preflight==='function')check(port.preflight(clone(intent),clone(changes))===true,'STORAGE_PREFLIGHT_UNCONFIRMED');
        check(port.begin(clone(intent))===true,'STORAGE_INTENT_UNCONFIRMED');
        check(canonical(port.pending())===canonical(intent),'STORAGE_INTENT_UNCONFIRMED');
        let transportError=false;
        try {
          check(port.commit(clone(intent),clone(changes))===true,'STORAGE_COMMIT_UNCONFIRMED');
        } catch(e) {transportError=true;}
        const outcome=recoverLocked();
        check(outcome.status==='committed','STORAGE_RECONCILIATION_REQUIRED');
        return {result:clone(result.result),replayed:false,recovered:transportError||recovery.status==='committed'};
      });
    }
    function execute(actor,command,now,roster) {
      return transact(command.id,state=>domain.apply(state,actor,command,now,roster));
    }
    // Private reservation: validation and authorization are repeated under lock.
    // Grant a single external save permit only after a confirmed fresh commit.
    function reservePerformance(actor,command,now,roster,validate) {
      check(typeof validate==='function'&&command?.type==='reservePerformanceSave','INVALID_COMMAND');
      const r=transact(command.id,state=>{
        const own=domain.view(state,actor,roster).shifts.find(x=>x.id===command.entityId);
        check(own,'FORBIDDEN');
        const draft=domain.performanceDraft(state,actor,own.id,roster);
        return domain.reserveVerifiedPerformanceSave(state,actor,command,now,roster,validate(draft));
      });
      return {...r,saveAllowed:!r.replayed&&!r.recovered};
    }
    // Private fence transitions share the same central writer transaction.
    // Only a freshly committed arm can authorize the single legacy attempt.
    function fencePerformance(actor,command,now,roster,verify){
      check(typeof verify==='function'&&command&&['armPerformanceSave','markPerformanceNotWritten','retirePerformanceSave'].includes(command.type),'INVALID_COMMAND');
      const r=transact(command.id,state=>{
        const own=domain.view(state,actor,roster).shifts.find(s=>s.id===command.entityId);
        check(own,'FORBIDDEN');
        const row=state.shifts.find(s=>s.id===own.id);
        const p=row.performanceIntent;
        check(p&&p.id===command.performanceId,'PERFORMANCE_SAVE_REVIEW_REQUIRED');
        check(verify(clone(row))===true,'PERFORMANCE_SAVE_REVIEW_REQUIRED');
        return domain.fenceVerifiedPerformanceSave(state,actor,command,now,roster,{kind:command.type,id:p.id,shiftId:row.id,personId:row.personId,payloadDigest:p.payloadDigest,unused:command.type==='retirePerformanceSave'});
      });
      return {...r,saveAllowed:command.type==='armPerformanceSave'&&!r.replayed&&!r.recovered};
    }
    function inspectPerformanceReservation(actor,shiftId,roster) {
      return readProjection(actor,roster,state=>{
        const row=state.shifts.find(x=>x.id===shiftId);
        check(row&&(actor.role!=='staff'||row.personId===actor.id),'FORBIDDEN');
        return {revision:row.revision,personId:row.personId,intent:row.performanceIntent||null,performance:row.performance||null};
      });
    }
    // Internal only. The reader must obtain evidence from the existing
    // authoritative performance service, never from browser parameters.
    function recordPerformance(actor,command,now,roster,readEvidence) {
      check(typeof readEvidence==='function','VERIFIED_PERFORMANCE_REQUIRED');
      check(command&&['linkPerformance','voidPerformanceLink'].includes(command.type),'INVALID_COMMAND');
      return transact(command.id,state=>{
        const own=domain.view(state,actor,roster).shifts.find(x=>x.id===command.entityId);
        check(own,'FORBIDDEN');
        const evidence=readEvidence({shiftId:own.id,personId:own.personId,performanceId:command.performanceId,operation:command.type},clone(state.shifts.find(s=>s.id===own.id)));
        return domain.recordVerifiedPerformance(state,actor,command,now,roster,evidence);
      });
    }
    // Private planner/ledger methods. Only this instance owns a fresh permit.
    const noticePermits=new Set();
    function planNotifications(now,config,adminIds,roster) {
      return port.exclusive(()=>{
        check(!port.pending(),'STORAGE_RECONCILIATION_REQUIRED');
        const {state}=read();
        return {...domain.notificationPlan(state,now,config,adminIds,roster),version:state.version};
      });
    }
    function noticeOperation(key,kind) {
      check(typeof key==='string'&&key.length>0&&key.length<=1500,'INVALID_STORAGE_KEY');
      return 'notice:'+kind+':'+hash(digest,key);
    }
    function noticeContext(state,notice){
      const row=state.shifts.find(s=>s.id===notice.shiftId);
      check(row&&row.personId===notice.personId,'INVALID_NOTICE_EVIDENCE');
      return {row:clone(row),linkedIds:state.shifts.flatMap(s=>[s.performanceIntent?.id,s.performance?.id,...(s.performanceHistory||[]).map(p=>p.id)]).filter(Boolean)};
    }
    function claimNotice(expectedVersion,key,now,config,adminIds,roster,eligible=null) {
      check(eligible===null||typeof eligible==='function','INVALID_NOTICE_EVIDENCE');
      const r=transact(noticeOperation(key,'claim'),state=>{
        if((state.notificationLedger||[]).some(x=>x.key===key))
          return {state,replayed:true,result:null};
        const claim=domain.claimNotification(state,expectedVersion,key,now,config,adminIds,roster);
        if(eligible&&eligible(clone(claim.notice),noticeContext(state,claim.notice))!==true)
          return {state,replayed:true,result:null};
        return {state:claim.state,replayed:false,result:claim.notice};
      });
      // Never hand out a second permit for the same claim or recovered attempt.
      const deliveryAllowed=!r.replayed&&!r.recovered;
      if(deliveryAllowed)noticePermits.add(key);
      return {deliveryAllowed,notice:deliveryAllowed?r.result:null,replayed:r.replayed,recovered:r.recovered};
    }
    // Spend the one-use permit before attempting an effect. Recheck the
    // claimed event against the fresh snapshot while holding the central
    // writer lock, and keep it through the bounded transport callback.
    // The callback must not re-enter this lock or call legacy lock-taking APIs.
    function deliverClaimedNotice(key,now,config,adminIds,roster,transport) {
      check(typeof transport==='function'&&noticePermits.delete(key),'NOTICE_PERMIT_REQUIRED');
      return port.exclusive(()=>{
        check(!port.pending(),'STORAGE_RECONCILIATION_REQUIRED');
        const {state}=read(),entry=(state.notificationLedger||[]).find(x=>x.key===key);
        if(!entry||entry.status!=='claimed'||config.enabled!==true)return {eligible:false,sent:false};
        const fresh={...state,notificationLedger:state.notificationLedger.filter(x=>x.key!==key)};
        const current=domain.notificationPlan(fresh,now,config,adminIds,roster).candidates.find(x=>x.key===key);
        if(!current)return {eligible:false,sent:false};
        const sent=transport(clone(current),noticeContext(state,current))===true;
        return {eligible:true,sent};
      });
    }
    function noticeOutcome(expectedVersion,key,status,now) {
      return transact(noticeOperation(key,'outcome'),state=>{
        const out=domain.recordNotificationOutcome(state,expectedVersion,key,status,now);
        return {state:out.state,replayed:out.replayed,result:{status}};
      });
    }
    function inspectRecovery(actor,roster) {
      // Read-only, authenticated manager diagnostic. Never clears intent.
      return port.exclusive(()=>{
        const {image,state}=read();
        domain.view(state,actor,roster);
        check(actor.role==='admin'||actor.role==='owner','FORBIDDEN');
        const p=port.pending();
        if(!p)return {status:'clean',version:image.version};
        const exact=image.version===p.toVersion&&image.digest===p.toDigest&&image.lastCommit===p.operationId;
        const baseline=image.version===p.fromVersion&&image.digest===p.fromDigest;
        return {status:exact?'commitObserved':baseline?'baselineObserved':'divergent',version:image.version,
          writeBlocked:true,operatorReviewRequired:!exact};
      });
    }
    // Private read projection under the same central lock. Never return the
    // raw snapshot to any portal; report/draft builders are internal only.
    function readProjection(actor,roster,project) {
      check(typeof project==='function','INVALID_PROJECTION');
      return port.exclusive(()=>{
        const {state}=read();
        domain.view(state,actor,roster);
        return clone(project(state));
      });
    }
    function view(actor,roster) {
      // Readback can be safe while blocked, but expose a flag; never the ledger.
      return port.exclusive(()=>{
        const {state}=read();
        return {data:domain.view(state,actor,roster),writeBlocked:Boolean(port.pending())};
      });
    }
    return Object.freeze({execute,view,readProjection,recordPerformance,reservePerformance,inspectPerformanceReservation,fencePerformance,planNotifications,claimNotice,deliverClaimedNotice,noticeOutcome,inspectRecovery,recover:()=>port.exclusive(recoverLocked)});
  }
  return Object.freeze({encode,decode,diff,create,schemaVersion,names});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniRepository;
