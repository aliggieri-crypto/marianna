'use strict';

/**
 * Turni T02a: pure domain, no Google services, network, storage or UI.
 * actor, roster and now are trusted inputs from the future server adapter.
 * Persist returned state atomically with CAS on state.version; never expose
 * the raw state, command receipts or journal to browser clients.
 */
const TurniDomain = (() => {
  const fail = code => { throw Object.assign(new Error(code), {code}); };
  const requireThat = (ok, code) => { if (!ok) fail(code); };
  const copy = v => JSON.parse(JSON.stringify(v));
  const id = v => {
    requireThat(typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(v), 'INVALID_ID');
    return v;
  };
  const text = v => {
    requireThat(typeof v === 'string' && v.trim().length > 0 && v.length <= 500, 'INVALID_REASON');
    return v.trim();
  };
  const day = v => {
    requireThat(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v), 'INVALID_DATE');
    const t = Date.parse(v + 'T00:00:00Z');
    requireThat(Number.isFinite(t) && new Date(t).toISOString().slice(0,10) === v &&
      v >= '2000-01-01' && v <= '2100-12-31', 'INVALID_DATE');
    return v;
  };
  const rome = new Intl.DateTimeFormat('en-GB', {
    timeZone:'Europe/Rome', year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  });
  const local = ms => {
    const p = Object.fromEntries(rome.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));
    return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;
  };
  // Explicit local offset disambiguates the autumn repeated hour. Spring
  // nonexistent local times and offsets not valid in Rome are rejected.
  function instant(v) {
    requireThat(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d[+-]\d{2}:[0-5]\d$/.test(v), 'INVALID_TIME');
    day(v.slice(0,10));
    const ms = Date.parse(v);
    requireThat(Number.isSafeInteger(ms) && local(ms) === v.slice(0,16), 'INVALID_LOCAL_TIME');
    return ms;
  }
  function interval(start,end) {
    const a=instant(start), b=instant(end);
    requireThat(a<b,'INVALID_INTERVAL');
    return {start:a,end:b};
  }
  const addDays=(date,n)=>day(new Date(Date.parse(day(date)+'T00:00:00Z')+n*86400000).toISOString().slice(0,10));
  // Weekly local-clock recurrence, finite and explicit. Ambiguous future
  // times require an offset selection; nonexistent times require an exception.
  function weeklyPreview(start,end,count,skip=[],choices=[]) {
    interval(start,end);
    requireThat(Number.isSafeInteger(count)&&count>=1&&count<=52,'INVALID_SERIES_COUNT');
    const first=start.slice(0,10),last=end.slice(0,10);
    const overnight=(Date.parse(last)-Date.parse(first))/86400000;
    requireThat(overnight===0||overnight===1,'INVALID_SERIES_SPAN');
    requireThat(Array.isArray(skip)&&new Set(skip).size===skip.length&&
      skip.every(i=>Number.isSafeInteger(i)&&i>=0&&i<count),'INVALID_SERIES_EXCEPTION');
    requireThat(Array.isArray(choices)&&new Set(choices.map(x=>x&&x.index)).size===choices.length&&
      choices.every(x=>x&&Number.isSafeInteger(x.index)&&x.index>0&&x.index<count&&!skip.includes(x.index)&&
        Object.keys(x).every(k=>['index','startOffset','endOffset'].includes(k))&&
        ['startOffset','endOffset'].every(k=>x[k]===undefined||['+01:00','+02:00'].includes(x[k]))),'INVALID_SERIES_EXCEPTION');
    function resolve(stamp,choice) {
      const valid=['+01:00','+02:00'].filter(offset=>{
        try {instant(stamp+offset);return true;}catch(e){if(e.code==='INVALID_LOCAL_TIME')return false;throw e;}
      });
      requireThat(valid.length>0,'NONEXISTENT_SERIES_TIME');
      if(choice!==undefined) requireThat(valid.includes(choice),'INVALID_SERIES_OFFSET');
      requireThat(valid.length===1||choice!==undefined,'AMBIGUOUS_SERIES_TIME');
      return stamp+(choice||valid[0]);
    }
    const items=[];
    for(let i=0;i<count;i++){
      if(skip.includes(i))continue;
      const date=addDays(first,7*i),choice=choices.find(x=>x.index===i)||{};
      const a=i===0?start:resolve(date+start.slice(10,16),choice.startOffset);
      const b=i===0?end:resolve(addDays(date,overnight)+end.slice(10,16),choice.endOffset);
      items.push({index:i,startLocal:a,endLocal:b,...interval(a,b)});
    }
    requireThat(items.length>0,'EMPTY_SERIES');
    return items;
  }
  const overlaps = (a,b) => a.start<b.end && b.start<a.end;
  const active = s => s.status==='proposed'||s.status==='confirmed';
  const empty = () => ({version:0,requests:[],shifts:[],journal:[],receipts:[]});
  const manager = a => a.role==='admin'||a.role==='owner';
  function authenticate(a,roster) {
    requireThat(a && ['admin','owner','staff'].includes(a.role),'FORBIDDEN');
    id(a.id);
    requireThat(Array.isArray(roster) && new Set(roster).size===roster.length,'INVALID_ROSTER');
    roster.forEach(id);
    if(a.role==='staff') requireThat(roster.includes(a.id),'FORBIDDEN');
  }
  function manage(a) { requireThat(manager(a),'FORBIDDEN'); }
  function own(a,staffId) { requireThat(manager(a)||a.id===staffId,'FORBIDDEN'); }
  function staff(roster,person) { id(person); requireThat(roster.includes(person),'UNKNOWN_STAFF'); return person; }
  function lookup(rows,key) {
    id(key); const matches=rows.filter(x=>x.id===key);
    requireThat(matches.length===1,'NOT_FOUND_OR_DUPLICATE'); return matches[0];
  }
  function unique(rows,key) { id(key); requireThat(!rows.some(x=>x.id===key),'DUPLICATE_ID'); }
  function revision(row,expected) { requireThat(Number.isSafeInteger(expected)&&row.revision===expected,'STALE_REVISION'); }
  function conflict(s,person,span,except,secondExcept) {
    requireThat(!s.shifts.some(x=>x.id!==except && x.id!==secondExcept && x.personId===person && active(x)&&overlaps(x,span)), 'SHIFT_OVERLAP');
  }
  function pendingChange(s,key) {
    return s.shifts.some(x=>x.status==='proposed'&&x.changeOf===key);
  }
  function changeable(row) {
    requireThat(!row.attendance&&!row.performance&&!row.noService&&!row.performanceIntent&&!row.attendanceCorrection,'ATTENDANCE_REVIEW_REQUIRED');
  }
  function canonical(v) {
    if(v===null||typeof v==='string'||typeof v==='boolean') return JSON.stringify(v);
    if(typeof v==='number'&&Number.isSafeInteger(v)) return JSON.stringify(v);
    if(Array.isArray(v)) return '['+v.map(canonical).join(',')+']';
    requireThat(v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype,'INVALID_COMMAND');
    return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
  }
  function fields(c,allowed) {
    requireThat(Object.keys(c).every(k=>['id','type',...allowed].includes(k)),'INVALID_COMMAND_FIELDS');
  }
  function mark(s,a,c,row,now,previous,kind) {
    const event={id:c.id,kind,entityId:row.id,revision:row.revision,
      actorId:a.id,actorRole:a.role,at:new Date(now).toISOString(),
      previous:previous===null?null:copy(previous),next:copy(row)};
    s.journal.push(event);
    return {entityId:row.id,revision:row.revision,status:row.status};
  }
  function execute(state,a,c,now,roster,evidence) {
    authenticate(a,roster);
    requireThat(Number.isSafeInteger(now)&&Number.isFinite(new Date(now).getTime()),'INVALID_CLOCK');
    requireThat(c&&typeof c==='object'&&!Array.isArray(c),'INVALID_COMMAND');
    id(c.id); const fingerprint=canonical(c);
    // Verified performance events use a private adapter boundary, not a browser command.
    const reservationCommand=c.type==='reservePerformanceSave';
    const fenceCommand=['armPerformanceSave','markPerformanceNotWritten','retirePerformanceSave'].includes(c.type);
    requireThat(!fenceCommand||evidence&&evidence.kind===c.type,'VERIFIED_PERFORMANCE_REQUIRED');
    const verifiedCommand=['linkPerformance','voidPerformanceLink'].includes(c.type);
    requireThat(!reservationCommand||evidence&&evidence.kind==='validatedPerformanceSave','VERIFIED_PERFORMANCE_REQUIRED');
    requireThat(!verifiedCommand||evidence!==null,'VERIFIED_PERFORMANCE_REQUIRED');
    if(verifiedCommand) {
      requireThat(evidence&&evidence.id===c.performanceId&&evidence.shiftId===c.entityId&&
        evidence.status===(c.type==='linkPerformance'?'registered':'annulled'),'INVALID_PERFORMANCE_EVIDENCE');
      id(evidence.personId);
    }
    const prior=state.receipts.find(x=>x.id===c.id);
    if(prior) {
      if(verifiedCommand) {
        const linked=lookup(state.shifts,c.entityId);
        own(a,linked.personId);
        requireThat(evidence.personId===linked.personId,'INVALID_PERFORMANCE_EVIDENCE');
      }
      requireThat(prior.actorId===a.id&&prior.actorRole===a.role&&prior.fingerprint===fingerprint,'COMMAND_ID_CONFLICT');
      return {state, result:copy(prior.result),replayed:true};
    }
    const s=copy(state); let row,prev,result;
    switch(c.type) {
      case 'openAvailability': {
        fields(c,['entityId','from','to','recipients','deadline']);
        manage(a); unique(s.requests,c.entityId); day(c.from); day(c.to);
        requireThat(c.from<=c.to,'INVALID_PERIOD');
        requireThat(Array.isArray(c.recipients)&&c.recipients.length>0&&new Set(c.recipients).size===c.recipients.length,'INVALID_RECIPIENTS');
        const recipients=c.recipients.map(x=>staff(roster,x));
        const deadline=c.deadline===undefined||c.deadline===null?null:instant(c.deadline);
        requireThat(deadline===null||deadline>now,'INVALID_DEADLINE');
        row={id:c.entityId,revision:1,status:'open',from:c.from,to:c.to,deadline,
          responses:recipients.map(personId=>({personId,revision:0,status:'pending',slots:[]}))};
        s.requests.push(row); result=mark(s,a,c,row,now,null,'availabilityOpened'); break;
      }
      case 'answerAvailability': {
        fields(c,['entityId','expectedRevision','status','slots']);
        requireThat(a.role==='staff','FORBIDDEN');
        row=lookup(s.requests,c.entityId);
        const answer=row.responses.find(x=>x.personId===a.id);
        requireThat(answer,'FORBIDDEN'); revision(answer,c.expectedRevision);
        requireThat(row.status==='open'&&(row.deadline===null||now<=row.deadline),'REQUEST_CLOSED');
        requireThat(['available','unavailable'].includes(c.status)&&Array.isArray(c.slots),'INVALID_RESPONSE');
        const slots=c.slots.map(x=>{
          requireThat(x&&Object.keys(x).sort().join(',')==='end,start','INVALID_SLOT');
          const span=interval(x.start,x.end);
          requireThat(local(span.start).slice(0,10)>=row.from&&local(span.end-1).slice(0,10)<=row.to,'OUTSIDE_PERIOD');
          return span;
        }).sort((x,y)=>x.start-y.start);
        requireThat(c.status==='available'?slots.length>0:slots.length===0,'INVALID_RESPONSE');
        requireThat(slots.every((x,i)=>i===0||!overlaps(x,slots[i-1])),'AVAILABILITY_OVERLAP');
        prev=copy(row); Object.assign(answer,{status:c.status,slots,revision:answer.revision+1});
        row.revision++; result=mark(s,a,c,row,now,prev,'availabilityAnswered');
        result.responseRevision=answer.revision; break;
      }
      case 'closeAvailability': {
        fields(c,['entityId','expectedRevision','cancel']);
        manage(a); row=lookup(s.requests,c.entityId); revision(row,c.expectedRevision);
        requireThat(row.status==='open'&&typeof c.cancel==='boolean','INVALID_TRANSITION');
        prev=copy(row); row.status=c.cancel?'cancelled':'closed'; row.revision++;
        result=mark(s,a,c,row,now,prev,'availabilityClosed'); break;
      }
      case 'createShift': {
        fields(c,['entityId','personId','start','end','mode']);
        unique(s.shifts,c.entityId); const personId=staff(roster,c.personId); own(a,personId);
        requireThat(['agreed','proposed'].includes(c.mode),'INVALID_MODE');
        if(c.mode==='agreed') manage(a);
        const span=interval(c.start,c.end); conflict(s,personId,span);
        row={id:c.entityId,personId,...span,revision:1,
          status:c.mode==='agreed'?'confirmed':'proposed',
          proposerRole:manager(a)?'manager':'staff',confirmation:c.mode==='agreed'?{mode:'recordedAgreement',actorId:a.id,at:now}:null,
          impediment:null, supersedes:null, replacedBy:null};
        s.shifts.push(row); result=mark(s,a,c,row,now,null,'shiftCreated'); break;
      }
      case 'createWeeklySeries': {
        fields(c,['entityId','personId','start','end','mode','count','skip','choices']);
        manage(a); id(c.entityId);
        requireThat(!s.shifts.some(x=>x.seriesId===c.entityId),'DUPLICATE_SERIES');
        const personId=staff(roster,c.personId);
        requireThat(['agreed','proposed'].includes(c.mode),'INVALID_MODE');
        const items=weeklyPreview(c.start,c.end,c.count,c.skip,c.choices);
        const rows=[];
        for(const item of items) {
          const key=c.entityId+'-'+item.index;
          unique(s.shifts,key); conflict(s,personId,item);
          const created={id:key,personId,start:item.start,end:item.end,revision:1,
            status:c.mode==='agreed'?'confirmed':'proposed',proposerRole:'manager',
            confirmation:c.mode==='agreed'?{mode:'recordedAgreement',actorId:a.id,at:now}:null,
            impediment:null,supersedes:null,replacedBy:null,seriesId:c.entityId,seriesIndex:item.index};
          s.shifts.push(created); rows.push(created);
        }
        s.journal.push({id:c.id,kind:'weeklySeriesCreated',entityId:c.entityId,actorId:a.id,actorRole:a.role,
          at:new Date(now).toISOString(),next:copy(rows),skip:copy(c.skip||[])});
        result={entityId:c.entityId,shiftIds:rows.map(x=>x.id),status:c.mode==='agreed'?'confirmed':'proposed'};
        break;
      }
      case 'respondShift': {
        fields(c,['entityId','expectedRevision','accept']);
        row=lookup(s.shifts,c.entityId); own(a,row.personId); staff(roster,row.personId); revision(row,c.expectedRevision);
        requireThat(row.status==='proposed'&&typeof c.accept==='boolean','INVALID_TRANSITION');
        requireThat(row.proposerRole==='manager'?a.role==='staff':manager(a),'FORBIDDEN');
        let original=null;
        if(c.accept&&row.changeOf) {
          original=lookup(s.shifts,row.changeOf);
          requireThat(original.status==='confirmed'&&original.revision===row.baseRevision,'STALE_CHANGE');
          changeable(original);
          requireThat(now<original.start&&now<row.start,'CHANGE_ALREADY_STARTED');
          conflict(s,row.personId,row,row.id,original.id);
        } else if(c.accept) conflict(s,row.personId,row,row.id);
        prev=copy(row); row.status=c.accept?'confirmed':'declined'; row.revision++;
        row.confirmation=c.accept?{mode:'digital',actorId:a.id,at:now}:null;
        result=mark(s,a,c,row,now,prev,'shiftResponded');
        if(original) {
          const priorOriginal=copy(original);
          original.status='cancelled'; original.cancellationReason=row.changeReason;
          original.replacedBy=row.id; original.revision++;
          row.supersedes=original.id;
          const ev=s.journal[s.journal.length-1];
          ev.next=copy(row); ev.originalBefore=priorOriginal; ev.originalAfter=copy(original);
        }
        break;
      }
      case 'proposeShiftChange': {
        fields(c,['entityId','expectedRevision','replacementId','personId','start','end','reason']);
        manage(a); row=lookup(s.shifts,c.entityId); revision(row,c.expectedRevision);
        requireThat(row.status==='confirmed','INVALID_TRANSITION'); changeable(row);
        requireThat(!pendingChange(s,row.id),'CHANGE_PENDING');
        unique(s.shifts,c.replacementId);
        const personId=staff(roster,c.personId),span=interval(c.start,c.end);
        requireThat(now<row.start&&now<span.start,'CHANGE_ALREADY_STARTED');
        requireThat(personId!==row.personId||span.start!==row.start||span.end!==row.end,'NO_CHANGE');
        conflict(s,personId,span,row.id);
        const replacement={id:c.replacementId,personId,...span,revision:1,status:'proposed',
          proposerRole:'manager',confirmation:null,impediment:null,supersedes:null,replacedBy:null,
          changeOf:row.id,baseRevision:row.revision,changeReason:text(c.reason)};
        if(row.seriesId) Object.assign(replacement,{seriesId:row.seriesId,seriesIndex:row.seriesIndex});
        s.shifts.push(replacement);
        result=mark(s,a,c,replacement,now,null,'shiftChangeProposed'); break;
      }
      case 'reportImpediment': {
        fields(c,['entityId','expectedRevision','reason','alternative']);
        row=lookup(s.shifts,c.entityId); own(a,row.personId);
        requireThat(a.role==='staff','FORBIDDEN'); revision(row,c.expectedRevision);
        requireThat(row.status==='confirmed','INVALID_TRANSITION');
        const alternative=c.alternative==null?null:interval(c.alternative.start,c.alternative.end);
        prev=copy(row); row.impediment={reason:text(c.reason),alternative,at:now}; row.revision++;
        result=mark(s,a,c,row,now,prev,'impedimentReported'); break;
      }
      case 'clockIn':
      case 'clockOut': {
        fields(c,['entityId','expectedRevision']);
        row=lookup(s.shifts,c.entityId); own(a,row.personId);
        requireThat(a.role==='staff','FORBIDDEN'); revision(row,c.expectedRevision);
        requireThat(row.status==='confirmed','INVALID_TRANSITION');
        requireThat(!row.attendanceCorrection||row.attendanceCorrection.status==='rejected','ATTENDANCE_REVIEW_REQUIRED');
        const attendance=row.attendance||{inAt:null,outAt:null};
        requireThat(!row.performance||row.performance.status!=='registered','PERFORMANCE_ALREADY_LINKED');
        requireThat(!row.noService,'REVIEW_CLOSED');
        prev=copy(row);
        if(c.type==='clockIn') {
          requireThat(attendance.inAt===null&&attendance.outAt===null,'ALREADY_CLOCKED');
          attendance.inAt=now;
        } else {
          requireThat(attendance.outAt===null,'ALREADY_CLOCKED');
          requireThat(attendance.inAt===null||now>attendance.inAt,'INVALID_CLOCK_ORDER');
          attendance.outAt=now;
        }
        row.attendance=attendance; row.revision++;
        result=mark(s,a,c,row,now,prev,c.type==='clockIn'?'clockedIn':'clockedOut');
        break;
      }
      case 'requestAttendanceCorrection':
      case 'decideAttendanceCorrection': {
        const request=c.type==='requestAttendanceCorrection';
        fields(c,request?['entityId','expectedRevision','start','end','reason']:['entityId','expectedRevision','accept','reason']);
        row=lookup(s.shifts,c.entityId);own(a,row.personId);revision(row,c.expectedRevision);
        requireThat(row.status==='confirmed'&&now>=row.end&&!row.noService&&!row.performanceIntent&&!row.performance,'ATTENDANCE_REVIEW_REQUIRED');
        const p=row.attendance||{inAt:null,outAt:null};
        requireThat(p.inAt===null||p.outAt===null,'ATTENDANCE_REVIEW_REQUIRED');
        prev=copy(row);
        if(request){
          requireThat(a.role==='staff'&&(!row.attendanceCorrection||row.attendanceCorrection.status==='rejected'),'FORBIDDEN');
          const span=interval(c.start,c.end);
          requireThat(span.end<=now&&(p.inAt===null||span.start===minute(p.inAt))&&(p.outAt===null||span.end===minute(p.outAt)),'INVALID_CLOCK_ORDER');
          row.attendanceCorrection={status:'pending',...span,reason:text(c.reason),requestedAt:now};
        }else{
          manage(a);const correction=row.attendanceCorrection;
          requireThat(typeof c.accept==='boolean'&&(correction?.status==='pending'||correction?.status==='approved'&&!c.accept),'ATTENDANCE_REVIEW_REQUIRED');
          if(c.accept){
            requireThat(c.reason===undefined,'INVALID_COMMAND_FIELDS');
            requireThat(correction.end<=now&&(p.inAt===null||correction.start===minute(p.inAt))&&(p.outAt===null||correction.end===minute(p.outAt)),'INVALID_CLOCK_ORDER');
            // No overlapping approved declarations or complete observations for
            // this person. Legacy service overlap is checked again on saving.
            requireThat(!s.shifts.some(x=>{
              if(x.id===row.id||x.personId!==row.personId||x.status!=='confirmed'||x.noService)return false;
              const q=x.attendanceCorrection?.status==='approved'?x.attendanceCorrection:x.attendance&&x.attendance.inAt!==null&&x.attendance.outAt!==null?{start:minute(x.attendance.inAt),end:minute(x.attendance.outAt)}:null;
              return q&&overlaps(q,correction);
            }),'SHIFT_OVERLAP');
          }else correction.decisionReason=text(c.reason);
          correction.status=c.accept?'approved':'rejected';correction.decidedAt=now;
        }
        row.revision++;result=mark(s,a,c,row,now,prev,request?'attendanceCorrectionRequested':c.accept?'attendanceCorrectionApproved':'attendanceCorrectionRejected');break;
      }
      case 'reservePerformanceSave': {
        fields(c,['entityId','expectedRevision','performanceId','payloadDigest']);
        row=lookup(s.shifts,c.entityId); own(a,row.personId); revision(row,c.expectedRevision);
        requireThat(row.status==='confirmed'&&!row.noService,'INVALID_TRANSITION');
        requireThat(row.attendance?.outAt!=null||row.attendanceCorrection?.status==='approved','CLOCK_OUT_REQUIRED');
        requireThat(row.attendanceCorrection?.status!=='pending','ATTENDANCE_REVIEW_REQUIRED');
        requireThat(!row.performance||row.performance.status==='annulled','PERFORMANCE_ALREADY_LINKED');
        requireThat(!row.performanceIntent,'PERFORMANCE_SAVE_REVIEW_REQUIRED');
        requireThat(typeof c.performanceId==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(c.performanceId)&&/^[a-f0-9]{64}$/.test(c.payloadDigest),'INVALID_COMMAND');
        requireThat(evidence.id===c.performanceId&&evidence.shiftId===row.id&&evidence.personId===row.personId&&evidence.payloadDigest===c.payloadDigest,'INVALID_PERFORMANCE_EVIDENCE');
        requireThat(!s.shifts.some(x=>x.performanceIntent&&x.performanceIntent.id===c.performanceId||x.performance&&x.performance.id===c.performanceId||(x.performanceHistory||[]).some(y=>y.id===c.performanceId)||(x.retiredPerformanceIds||[]).includes(c.performanceId)),'PERFORMANCE_ID_ALREADY_USED');
        prev=copy(row);
        row.performanceIntent={id:c.performanceId,payloadDigest:c.payloadDigest,actorId:a.id,actorRole:a.role,reservedAt:now,phase:'reserved'};
        row.revision++;result=mark(s,a,c,row,now,prev,'performanceSaveReserved');break;
      }
      case 'armPerformanceSave':
      case 'markPerformanceNotWritten':
      case 'retirePerformanceSave': {
        fields(c,['entityId','expectedRevision','performanceId',...(c.type==='retirePerformanceSave'?['reason']:[])]);
        row=lookup(s.shifts,c.entityId);own(a,row.personId);revision(row,c.expectedRevision);
        const p=row.performanceIntent;
        requireThat(row.status==='confirmed'&&p&&p.id===c.performanceId&&evidence.id===p.id&&evidence.shiftId===row.id&&evidence.personId===row.personId&&evidence.payloadDigest===p.payloadDigest,'INVALID_PERFORMANCE_EVIDENCE');
        prev=copy(row);
        if(c.type==='retirePerformanceSave'){
          manage(a);requireThat(['reserved','notWritten'].includes(p.phase),'PERFORMANCE_SAVE_REVIEW_REQUIRED');
          requireThat(evidence.unused===true,'PERFORMANCE_SAVE_REVIEW_REQUIRED');
          text(c.reason);row.retiredPerformanceIds=(row.retiredPerformanceIds||[]).concat([p.id]);delete row.performanceIntent;
        }else{
          requireThat(p.actorId===a.id&&p.actorRole===a.role,'FORBIDDEN');
          requireThat(p.phase===(c.type==='armPerformanceSave'?'reserved':'armed'),'PERFORMANCE_SAVE_REVIEW_REQUIRED');
          p.phase=c.type==='armPerformanceSave'?'armed':'notWritten';
        }
        row.revision++;result=mark(s,a,c,row,now,prev,c.type);
        if(c.type==='retirePerformanceSave')s.journal[s.journal.length-1].reason=text(c.reason);
        break;
      }
      case 'linkPerformance':
      case 'voidPerformanceLink': {
        fields(c,['entityId','expectedRevision','performanceId']);
        row=lookup(s.shifts,c.entityId); own(a,row.personId); revision(row,c.expectedRevision);
        id(c.performanceId);
        requireThat(evidence.personId===row.personId,'INVALID_PERFORMANCE_EVIDENCE');
        requireThat(row.status==='confirmed','INVALID_TRANSITION');
        prev=copy(row);
        if(c.type==='linkPerformance') {
          if(row.performanceIntent){
            requireThat(row.performanceIntent.id===c.performanceId&&row.performanceIntent.payloadDigest===evidence.payloadDigest&&evidence.origin==='reservedSave','INVALID_PERFORMANCE_EVIDENCE');
            requireThat(manager(a)||row.performanceIntent.actorId===a.id,'FORBIDDEN');
          }
          requireThat(!row.performance||row.performance.status==='annulled','PERFORMANCE_ALREADY_LINKED');
          requireThat(!row.noService,'REVIEW_CLOSED');
          requireThat(row.attendanceCorrection?.status!=='pending','ATTENDANCE_REVIEW_REQUIRED');
          if(row.attendanceCorrection?.status==='approved'&&!row.performanceIntent){const p=row.attendanceCorrection;requireThat(evidence.origin==='explicitManualAssociation'&&evidence.approvedInterval?.start===p.start&&evidence.approvedInterval?.end===p.end,'INVALID_PERFORMANCE_EVIDENCE');}
          // Check current AND historical links, so a voided ID cannot be reused.
          requireThat(!s.shifts.some(x=>x.id!==row.id&&x.performanceIntent&&x.performanceIntent.id===c.performanceId||(x.performanceHistory||[]).some(y=>y.id===c.performanceId)||
            x.performance&&x.performance.id===c.performanceId||(x.retiredPerformanceIds||[]).includes(c.performanceId)),'PERFORMANCE_ID_ALREADY_USED');
          if(row.performance) {
            row.performanceHistory=(row.performanceHistory||[]).concat([copy(row.performance)]);
          }
          row.performance={id:c.performanceId,status:'registered'};
          if(row.performanceIntent)delete row.performanceIntent;
        } else {
          requireThat(row.performance&&row.performance.id===c.performanceId&&
            row.performance.status==='registered','PERFORMANCE_LINK_MISMATCH');
          row.performance.status='annulled';
        }
        row.revision++;
        result=mark(s,a,c,row,now,prev,c.type==='linkPerformance'?'performanceLinked':'performanceLinkAnnulled');
        break;
      }
      case 'resolveNoService':
      case 'reopenReview': {
        fields(c,['entityId','expectedRevision','reason']);
        manage(a); row=lookup(s.shifts,c.entityId); revision(row,c.expectedRevision);
        requireThat(row.status==='confirmed'&&now>=row.end,'INVALID_TRANSITION');
        requireThat(!row.performance||row.performance.status!=='registered','PERFORMANCE_ALREADY_LINKED');
        prev=copy(row);
        if(c.type==='resolveNoService') {
          requireThat(!row.performanceIntent,'PERFORMANCE_SAVE_REVIEW_REQUIRED');
          requireThat(!row.attendanceCorrection||row.attendanceCorrection.status==='rejected','ATTENDANCE_REVIEW_REQUIRED');
          requireThat(!row.noService,'REVIEW_CLOSED');
          row.noService={reason:text(c.reason),actorId:a.id,at:now};
        } else {
          requireThat(row.noService,'REVIEW_NOT_CLOSED');
          text(c.reason);
          row.noService=null;
          row.reviewCycle=(row.reviewCycle||0)+1;
        }
        row.revision++;
        result=mark(s,a,c,row,now,prev,c.type);
        if(c.type==='reopenReview') s.journal[s.journal.length-1].reason=text(c.reason);
        break;
      }
      case 'cancelShift': {
        fields(c,['entityId','expectedRevision','reason']);
        manage(a); row=lookup(s.shifts,c.entityId); revision(row,c.expectedRevision);
        requireThat(active(row),'INVALID_TRANSITION');
        requireThat(!pendingChange(s,row.id),'CHANGE_PENDING');
        changeable(row);
        prev=copy(row); row.status='cancelled'; row.cancellationReason=text(c.reason); row.revision++;
        result=mark(s,a,c,row,now,prev,'shiftCancelled'); break;
      }
      case 'replaceAgreedShift': {
        fields(c,['entityId','expectedRevision','replacementId','personId','start','end','reason']);
        manage(a); row=lookup(s.shifts,c.entityId); revision(row,c.expectedRevision);
        requireThat(row.status==='confirmed','INVALID_TRANSITION');
        requireThat(!pendingChange(s,row.id),'CHANGE_PENDING');
        changeable(row);
        unique(s.shifts,c.replacementId); const personId=staff(roster,c.personId),span=interval(c.start,c.end);
        conflict(s,personId,span,row.id); prev=copy(row);
        const replacement={id:c.replacementId,personId,...span,revision:1,status:'confirmed',
          proposerRole:'manager',confirmation:{mode:'recordedAgreement',actorId:a.id,at:now},
          impediment:null,supersedes:row.id,replacedBy:null};
        row.status='cancelled'; row.cancellationReason=text(c.reason); row.replacedBy=replacement.id; row.revision++;
        if(row.seriesId) Object.assign(replacement,{seriesId:row.seriesId,seriesIndex:row.seriesIndex});
        s.shifts.push(replacement);
        result=mark(s,a,c,row,now,prev,'shiftReplaced');
        s.journal[s.journal.length-1].replacement=copy(replacement);
        result.replacementId=replacement.id; break;
      }
      default: fail('UNKNOWN_COMMAND');
    }
    s.version++; s.receipts.push({id:c.id,actorId:a.id,actorRole:a.role,fingerprint,result:copy(result)});
    return {state:s,result,replayed:false};
  }
  function apply(state,a,c,now,roster) {
    return execute(state,a,c,now,roster,null);
  }
  // Internal adapter only. Evidence must be obtained by rereading the existing
  // authorized performance service after a successful save/annulment; never
  // construct it from browser input. This does not save or annul a performance.
  function recordVerifiedPerformance(state,a,c,now,roster,evidence) {
    requireThat(c&&['linkPerformance','voidPerformanceLink'].includes(c.type),'INVALID_COMMAND');
    return execute(state,a,c,now,roster,evidence||null);
  }
  function reserveVerifiedPerformanceSave(state,a,c,now,roster,evidence) {
    requireThat(c&&c.type==='reservePerformanceSave','INVALID_COMMAND');
    return execute(state,a,c,now,roster,evidence||null);
  }
  function fenceVerifiedPerformanceSave(state,a,c,now,roster,evidence){
    requireThat(c&&['armPerformanceSave','markPerformanceNotWritten','retirePerformanceSave'].includes(c.type),'INVALID_COMMAND');
    return execute(state,a,c,now,roster,evidence||null);
  }
  const minute = ms => ms===null?null:Math.floor(ms/60000)*60000;
  function attendanceView(row) {
    const punch=row.attendance||{inAt:null,outAt:null};
    const performance=row.performance||null;
    let status='notClocked';
    if(punch.inAt!==null) status='clockedIn';
    if(punch.outAt!==null||row.attendanceCorrection?.status==='approved') status='draftRequired';
    if(row.attendanceCorrection?.status==='pending')status='reviewRequired';
    if(performance) status=performance.status==='registered'?'registered':'reviewRequired';
    if(row.performanceIntent) status='reviewRequired';
    if(row.noService) status='notPerformed';
    return {status,clockInAt:punch.inAt,clockOutAt:punch.outAt,
      performance:copy(performance),reviewReason:reviewReason(row),correction:row.attendanceCorrection?copy(row.attendanceCorrection):null};
  }
  // Explain why a confirmed shift needs review without inventing timestamps
  // or interpreting a punch as a payable service.
  function reviewReason(row) {
    if(row.status!=='confirmed'||row.noService||row.performance?.status==='registered')return null;
    if(row.performanceIntent)return ['reserved','notWritten'].includes(row.performanceIntent.phase)?'performanceNotWritten':'performanceSaveUncertain';
    if(row.performance?.status==='annulled')return 'performanceAnnulled';
    if(row.attendanceCorrection?.status==='pending')return 'attendanceCorrectionPending';
    const corrected=row.attendanceCorrection?.status==='approved'?row.attendanceCorrection:null;
    const p=corrected?{inAt:corrected.start,outAt:corrected.end}:row.attendance||{inAt:null,outAt:null};
    if(p.inAt==null&&p.outAt==null)return 'missingPerformance';
    if(p.outAt==null)return 'missingClockOut';
    if(p.inAt==null)return 'missingClockIn';
    const start=minute(p.inAt),end=minute(p.outAt);
    if(start>=end)return 'timeCorrectionRequired';
    const a=local(start),b=local(end);
    if(a.slice(0,10)!==b.slice(0,10))return 'overnightReview';
    const offsets=s=>['+01:00','+02:00'].filter(o=>{try{instant(s+o);return true;}catch(e){return false;}});
    const x=offsets(a),y=offsets(b);
    if(x.length!==1||y.length!==1||x[0]!==y[0])return 'dstReview';
    return 'draftNotSaved';
  }
  // Draft data for the existing form, not a new performance nor payable hours.
  // Raw timestamps are retained separately; the existing form uses minutes.
  function performanceDraft(state,a,shiftId,roster) {
    authenticate(a,roster);
    const row=lookup(state.shifts,shiftId); own(a,row.personId);
    requireThat(row.status==='confirmed','INVALID_TRANSITION');
    requireThat(row.attendance?.outAt!=null||row.attendanceCorrection?.status==='approved','CLOCK_OUT_REQUIRED');
    requireThat(row.attendanceCorrection?.status!=='pending','ATTENDANCE_REVIEW_REQUIRED');
    requireThat(!row.performance||row.performance.status!=='registered','PERFORMANCE_ALREADY_LINKED');
    requireThat(!row.noService,'REVIEW_CLOSED');
    const p=row.attendance||{inAt:null,outAt:null};
    const corrected=row.attendanceCorrection?.status==='approved'?row.attendanceCorrection:null;
    const start=corrected?corrected.start:minute(p.inAt),end=corrected?corrected.end:minute(p.outAt);
    return {shiftId:row.id,personId:row.personId,revision:row.revision,
      clockInAt:p.inAt,clockOutAt:p.outAt,proposedStart:start,proposedEnd:end,
      missingStart:start===null,requiresTimeCorrection:start===null||start>=end, ...(corrected?{approvedCorrection:true}:{})};
  }
  // Staff receives only its own entities, not raw receipts or other responses.
  // No manager-only cancellation reasons or identities are exposed to staff.
  function view(state,a,roster) {
    authenticate(a,roster);
    if(manager(a)) return copy({version:state.version,requests:state.requests,shifts:state.shifts});
    return copy({
      requests:state.requests.filter(x=>x.responses.some(y=>y.personId===a.id)).map(x=>({
        id:x.id,from:x.from,to:x.to,status:x.status,deadline:x.deadline,
        response:x.responses.find(y=>y.personId===a.id)
      })),
      shifts:state.shifts.filter(x=>x.personId===a.id).map(x=>({
        id:x.id,personId:x.personId,start:x.start,end:x.end,revision:x.revision,status:x.status,
        proposerRole:x.proposerRole,impediment:x.impediment,attendance:attendanceView(x),changeProposal:Boolean(x.changeOf)
      }))
    });
  }
  function upcoming(state,a,now,roster) {
    requireThat(Number.isSafeInteger(now),'INVALID_CLOCK');
    const shifts=view(state,a,roster).shifts.filter(x=>x.status==='confirmed')
      .sort((x,y)=>x.start-y.start||x.id.localeCompare(y.id));
    return {scheduledNow:shifts.filter(x=>x.start<=now&&now<x.end),
      next:shifts.filter(x=>x.start>now).slice(0,2)};
  }
  // Manager-only indicators, scoped to an explicit availability request.
  function planningIndicators(state,a,shiftId,requestId,roster) {
    authenticate(a,roster); manage(a);
    const row=lookup(state.shifts,shiftId);
    let availability='unknown';
    if(requestId!==null) {
      const r=lookup(state.requests,requestId);
      const answer=r.responses.find(x=>x.personId===row.personId);
      const inside=local(row.start).slice(0,10)>=r.from&&local(row.end-1).slice(0,10)<=r.to;
      if(r.status!=='cancelled'&&inside&&answer&&answer.status!=='pending') {
        let covered=row.start,any=false;
        for(const slot of answer.slots) {
          if(overlaps(row,slot)) any=true;
          if(slot.start<=covered&&slot.end>covered) covered=slot.end;
        }
        availability=covered>=row.end?'full':any?'partial':'outside';
      }
    }
    const concurrent=state.shifts.filter(x=>x.id!==row.id&&x.personId!==row.personId&&
      x.status==='confirmed'&&overlaps(row,x)).map(x=>({shiftId:x.id,personId:x.personId,
        start:Math.max(row.start,x.start),end:Math.min(row.end,x.end),impediment:Boolean(x.impediment)}));
    return {availability,concurrent};
  }
  // No implicit 24h assistance requirement: each requested interval is explicit.
  function coverage(state,a,needs,roster) {
    authenticate(a,roster); manage(a);
    requireThat(Array.isArray(needs)&&needs.length<=366,'INVALID_COVERAGE');
    return needs.map(n=>{
      requireThat(n&&Number.isSafeInteger(n.minimum)&&n.minimum>0&&n.minimum<=100,'INVALID_COVERAGE');
      const span=interval(n.start,n.end);
      const confirmed=state.shifts.filter(x=>x.status==='confirmed'&&!x.impediment&&!x.noService&&overlaps(x,span));
      const points=[...new Set([span.start,span.end,...confirmed.flatMap(x=>[Math.max(x.start,span.start),Math.min(x.end,span.end)])])].sort((a,b)=>a-b);
      const gaps=[];
      for(let i=0;i<points.length-1;i++){
        const start=points[i],end=points[i+1];
        const count=new Set(confirmed.filter(x=>x.start<=start&&x.end>=end).map(x=>x.personId)).size;
        if(count<n.minimum) {
          const last=gaps[gaps.length-1];
          if(last&&last.end===start&&last.count===count) last.end=end;
          else gaps.push({start,end,count,missing:n.minimum-count});
        }
      }
      return {...span,minimum:n.minimum,gaps};
    });
  }
  // Internal scheduler API: trusted configuration, clock, recipients and state.
  // No transport here. Persist claims by CAS before contacting any channel.
  function notificationPlan(state,now,config,adminIds,roster) {
    requireThat(Number.isSafeInteger(now)&&Number.isFinite(new Date(now).getTime()),'INVALID_CLOCK');
    requireThat(config&&Number.isSafeInteger(config.reminderMinutes)&&config.reminderMinutes>=0&&config.reminderMinutes<=10080&&
      Number.isSafeInteger(config.graceMinutes)&&config.graceMinutes>=0&&config.graceMinutes<=10080,'INVALID_NOTICE_CONFIG');
    // Operational cutover: don't send reminders/alerts for previously ended
    // shifts when the scheduler is enabled. Set explicitly at deployment.
    requireThat(Number.isSafeInteger(config.activeFrom)&&Number.isFinite(new Date(config.activeFrom).getTime()),'INVALID_NOTICE_CONFIG');
    for(const list of [adminIds,roster]) {
      requireThat(Array.isArray(list)&&new Set(list).size===list.length,'INVALID_RECIPIENTS');
      list.forEach(id);
    }
    const ledger=state.notificationLedger||[];
    const reviews=[],candidates=[];
    if(now<config.activeFrom) return {reviews,candidates};
    function add(row,kind,reason,due,recipients,occurrence) {
      const channels=config.channelsByKind===undefined?['email','portal']:config.channelsByKind[kind];
      requireThat(Array.isArray(channels)&&new Set(channels).size===channels.length&&channels.every(c=>['email','portal'].includes(c)),'INVALID_NOTICE_CONFIG');
      for(const recipientId of recipients) for(const channel of channels) {
        const key=JSON.stringify([row.id,row.personId,row.start,row.end,kind,occurrence,recipientId,channel]);
        if(ledger.some(x=>x.key===key)) continue;
        candidates.push({key,shiftId:row.id,personId:row.personId,kind,reason,due,recipientId,channel});
      }
    }
    for(const row of state.shifts) {
      if(row.status!=='confirmed'||row.noService||row.performance&&row.performance.status==='registered') continue;
      const att=attendanceView(row);
      const reviewCycle=row.reviewCycle||0;
      if(row.end>=config.activeFrom&&now>=row.end+config.graceMinutes*60000) {
        const reason=reviewReason(row);
        reviews.push({shiftId:row.id,personId:row.personId,reason,due:row.end+config.graceMinutes*60000});
        const occurrence=JSON.stringify([reviewCycle,row.performance?row.performance.id:null]);
        add(row,'review',reason,row.end+config.graceMinutes*60000,adminIds,occurrence);
      } else if(row.start>=config.activeFrom&&now>=row.start-config.reminderMinutes*60000&&now<row.start&&
        att.status==='notClocked'&&!row.impediment&&roster.includes(row.personId)&&config.reminderMinutes>0) {
        add(row,'reminder','upcomingShift',row.start-config.reminderMinutes*60000,[row.personId],'initial');
      }
    }
    return {reviews,candidates};
  }
  function claimNotification(state,expectedVersion,key,now,config,adminIds,roster) {
    requireThat(state.version===expectedVersion,'STALE_STATE');
    const candidate=notificationPlan(state,now,config,adminIds,roster).candidates.find(x=>x.key===key);
    requireThat(candidate,'NOTICE_NOT_ELIGIBLE');
    const s=copy(state);
    s.notificationLedger=(s.notificationLedger||[]).concat([{...candidate,status:'claimed',claimedAt:now}]);
    s.version++;
    return {state:s,notice:copy(candidate)};
  }
  function recordNotificationOutcome(state,expectedVersion,key,status,now) {
    requireThat(Number.isSafeInteger(now)&&Number.isFinite(new Date(now).getTime()),'INVALID_CLOCK');
    requireThat(['sent','uncertain'].includes(status),'INVALID_NOTICE_OUTCOME');
    requireThat(state.version===expectedVersion,'STALE_STATE');
    const matches=(state.notificationLedger||[]).filter(x=>x.key===key);
    requireThat(matches.length===1,'NOTICE_NOT_CLAIMED');
    const old=matches[0];
    requireThat(now>=old.claimedAt,'INVALID_CLOCK_ORDER');
    if(old.status===status) return {state,replayed:true};
    requireThat(old.status==='claimed','NOTICE_OUTCOME_FINAL');
    const s=copy(state),entry=s.notificationLedger.find(x=>x.key===key);
    entry.status=status; entry.finishedAt=now; s.version++;
    return {state:s,replayed:false};
  }
  return Object.freeze({empty,instant,interval,overlaps,apply,view,upcoming,
    recordVerifiedPerformance,reserveVerifiedPerformanceSave,fenceVerifiedPerformanceSave,performanceDraft,attendanceView,reviewReason,notificationPlan,claimNotification,recordNotificationOutcome,planningIndicators,coverage,weeklyPreview});
})();
if(typeof module!=='undefined'&&module.exports) module.exports=TurniDomain;
