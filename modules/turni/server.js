'use strict';

/** Internal central dispatcher. NOT an Apps Script web entrypoint.
 * verify is supplied by the existing authenticated server routes, not by
 * client data. It must authenticate the exact signed action and payload,
 * check the existing account/link policy, and return a verified identity.
 * No verifier, user account, token, or new public route is installed here.
 */
const TurniServer=(()=>{
  const fail=code=>{throw Object.assign(new Error(code),{code});};
  const check=(v,code)=>{if(!v)fail(code);};
  const object=x=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
  const keys=(x,allowed)=>object(x)&&Object.keys(x).sort().join(',')===allowed.slice().sort().join(',');
  const routes=Object.freeze({
    adminTurniViewTest:['admin','view'],adminTurniCommandTest:['admin','command'],adminTurniRecoveryTest:['admin','recovery'],
    turniViewTest:['owner','view'],turniCommandTest:['owner','command'],
    staffTurniViewTest:['staff','view'],staffTurniCommandTest:['staff','command']
  });
  const staffCommands=new Set(['answerAvailability','createShift','respondShift','reportImpediment','clockIn','clockOut','requestAttendanceCorrection']);
  const managerCommands=new Set(['openAvailability','closeAvailability','createShift','createWeeklySeries','respondShift','proposeShiftChange','cancelShift','replaceAgreedShift','resolveNoService','reopenReview','decideAttendanceCorrection']);
  const safeErrors=new Set(['INVALID_DATE','INVALID_TIME','INVALID_LOCAL_TIME','INVALID_INTERVAL','INVALID_PERIOD',
    'INVALID_RESPONSE','INVALID_SLOT','OUTSIDE_PERIOD','AVAILABILITY_OVERLAP','INVALID_REASON','INVALID_MODE',
    'INVALID_COMMAND','INVALID_COMMAND_FIELDS','STALE_REVISION','SHIFT_OVERLAP','REQUEST_CLOSED','ALREADY_CLOCKED',
    'INVALID_CLOCK_ORDER','PERFORMANCE_ALREADY_LINKED','REVIEW_CLOSED','ATTENDANCE_REVIEW_REQUIRED','CHANGE_PENDING',
    'STALE_CHANGE','CHANGE_ALREADY_STARTED','NO_CHANGE','INVALID_SERIES_COUNT','INVALID_SERIES_SPAN',
    'INVALID_SERIES_EXCEPTION','NONEXISTENT_SERIES_TIME','AMBIGUOUS_SERIES_TIME','INVALID_SERIES_OFFSET','EMPTY_SERIES',
    'PERFORMANCE_SAVE_REVIEW_REQUIRED','STORAGE_CAPACITY_EXCEEDED','STORAGE_RECORD_TOO_LARGE','STORAGE_BATCH_TOO_LARGE','STORAGE_RECONCILIATION_REQUIRED']);
  const accessErrors=new Set(['FORBIDDEN','NOT_FOUND_OR_DUPLICATE','COMMAND_ID_CONFLICT','UNKNOWN_STAFF','DUPLICATE_ID','DUPLICATE_SERIES']);
  function create({repository,verify,activeStaff,clock,digest,enabled}){
    check(repository&&[verify,activeStaff,clock,digest,enabled].every(x=>typeof x==='function'),'SERVER_NOT_CONFIGURED');
    function handle(action,envelope){
      let role=null,authorized=false;
      try{
        check(Object.prototype.hasOwnProperty.call(routes,action),'FORBIDDEN');
        const [expected,operation]=routes[action];
        check(enabled()===true,'SERVICE_UNAVAILABLE');
        // verifier must bind returned body to the exact authenticated action;
        // never read role, email or clock from the submitted command.
        const identity=verify(action,envelope);
        check(keys(identity,['role','identity','payload'])&&identity.role===expected&&
          typeof identity.identity==='string'&&identity.identity.length>0&&identity.identity.length<=254,'FORBIDDEN');
        role=expected;
        const roster=activeStaff();
        check(Array.isArray(roster)&&new Set(roster).size===roster.length&&
          roster.every(x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(x)),'SERVICE_UNAVAILABLE');
        let id=identity.identity;
        if(role==='staff')check(roster.includes(id),'FORBIDDEN');
        else{
          // Avoid persisting the manager's email in turni journal records.
          const h=digest('turni-manager-v1:'+id.trim().toLowerCase());
          check(/^[a-f0-9]{64}$/.test(h),'SERVICE_UNAVAILABLE');
          id='mgr-'+h;
        }
        authorized=true;
        const actor={role,id},payload=identity.payload;
        check(object(payload)&&JSON.stringify(payload).length<=2000,'INVALID_COMMAND');
        if(operation==='view'){
          check(keys(payload,[]),'INVALID_COMMAND');
          const result=repository.view(actor,roster);
          return {ok:true,role,data:result.data,writeBlocked:result.writeBlocked};
        }
        if(operation==='recovery'){
          check(keys(payload,[]),'INVALID_COMMAND');
          return {ok:true,data:repository.inspectRecovery(actor,roster)};
        }
        check(keys(payload,['command'])&&object(payload.command),'INVALID_COMMAND');
        const c=payload.command;
        check((role==='staff'?staffCommands:managerCommands).has(c.type),'FORBIDDEN');
        if(role==='staff'&&c.type==='createShift')check(c.personId===id&&c.mode==='proposed','FORBIDDEN');
        const result=repository.execute(actor,c,clock(),roster);
        return {ok:true,result:result.result,replayed:result.replayed};
      }catch(e){
        // No stack, token, identifier, raw store, or exception text in replies.
        const code=e&&e.code;
        if(!authorized||accessErrors.has(code))return {ok:false,code:'ACCESS_DENIED'};
        if(safeErrors.has(code))return {ok:false,code};
        return {ok:false,code:'SERVICE_UNAVAILABLE'};
      }
    }
    return Object.freeze({handle});
  }
  return Object.freeze({create});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniServer;
