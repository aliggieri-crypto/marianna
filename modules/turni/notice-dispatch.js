'use strict';
// Private runner. No trigger or transport is installed. The guard must be
// the existing maintenance lease and serialize delivery with revocation.
const TurniNoticeDispatch=(()=>{
 const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
 function create({repository,clock,config,recipients,withGuard,verifyFresh,deliver,preflight=null}){
  check(repository&&[clock,config,recipients,withGuard,verifyFresh,deliver].every(f=>typeof f==='function'),'SERVER_NOT_CONFIGURED');
  check(preflight===null||typeof preflight==='function','SERVER_NOT_CONFIGURED');
  function run(limit=10){
   check(Number.isSafeInteger(limit)&&limit>=1&&limit<=50,'INVALID_LIMIT');
   const outcome={attempted:0,sent:0,uncertain:0,skipped:0};
   return withGuard(lease=>{
    const omitted=new Set();
    check(lease&&typeof lease.assertActive==='function','NOTICE_GUARD_REQUIRED');
    for(let i=0;i<limit;i++){
     lease.assertActive();
     const cfg=config(),r=recipients();
     if(!cfg||cfg.enabled!==true)break;
     const plan=repository.planNotifications(clock(),cfg,r.adminIds,r.roster);
     const available=plan.candidates.filter(c=>!omitted.has(c.key));
     if(!available.length)break;
     const offset=preflight?Math.floor(clock()/60000)%available.length:0;
     const candidate=available[offset];
     omitted.add(candidate.key);
     const claim=repository.claimNotice(plan.version,candidate.key,clock(),cfg,r.adminIds,r.roster,preflight?(notice,context)=>{
       lease.assertActive();return preflight(notice,lease,context)===true;
     }:null);
     if(!claim.deliveryAllowed){outcome.skipped++;continue;}
     let status='uncertain';
     try{
      lease.assertActive();
      // Must independently verify current shift, recipient, channel,
      // maintenance state and absence of registered performance under
      // the appropriate writer/maintenance coordination.
      const freshConfig=config(),freshRecipients=recipients();
      const effect=repository.deliverClaimedNotice(candidate.key,clock(),freshConfig,freshRecipients.adminIds,freshRecipients.roster,(notice,context)=>{
       lease.assertActive();
       if(config()?.enabled!==true||verifyFresh(notice,lease,context)!==true){outcome.skipped++;return false;}
       outcome.attempted++;
       return deliver(notice,lease,context)===true;
      });
      if(!effect.eligible)outcome.skipped++;
      if(effect.sent){status='sent';outcome.sent++;}
     }catch(e){/* do not resend */}
     if(status==='uncertain')outcome.uncertain++;
     try{
      const latest=repository.planNotifications(clock(),cfg,r.adminIds,r.roster);
      repository.noticeOutcome(latest.version,candidate.key,status,clock());
     }catch(e){
      // A durable claimed entry stays closed to duplicate delivery even
      // when the outcome write cannot be reconciled automatically.
      break;
     }
    }
    return outcome;
   });
  }
  return Object.freeze({run});
 }
 return Object.freeze({create});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniNoticeDispatch;
