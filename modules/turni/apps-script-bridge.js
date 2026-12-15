'use strict';
// Candidate helper for the central TEST project only. This file is wrapped
// with the portable modules in a lazy factory by candidate.js. No initializer,
// public RPC, property writes, new scopes, scheduler, or installer.
function turniDispatchCentraleTest_(req){
  const props=PropertiesService.getScriptProperties();
  if(props.getProperty('TURNI_ENABLED_TEST')!=='true')
    return {ok:false,test:true,error:'Modulo turni non disponibile.'};
  try{
    const archiveId=String(props.getProperty('TURNI_ARCHIVE_ID_TEST')||'');
    const sheetBinding=String(props.getProperty('TURNI_SHEET_IDS_TEST')||'');
    const bound=()=>props.getProperty('TURNI_ENABLED_TEST')==='true'&&
      archiveId.length>0&&props.getProperty('TURNI_ARCHIVE_ID_TEST')===archiveId&&
      props.getProperty('SPREADSHEET_ID')===archiveId&&
      props.getProperty('TURNI_SHEET_IDS_TEST')===sheetBinding;
    if(!bound())throw Error('TURNI_CONFIG');
    // Initialize Intl and the other portable modules only for a turni request.
    const {D,R,P,S,E,I,V,H,L,A}=turniBuildModulesTest_();
    const digest=V.digestFromUtilities(Utilities);
    V.check(D,R,P,Utilities);
    const config={environment:'TEST',archiveId,
      archiveTitle:'Marianna – archivio test prestazioni (non usare per dati reali)',
      sheetIds:JSON.parse(sheetBinding),assertWriter:bound};
    const port=P.create(R,{SpreadsheetApp,Sheets,LockService},config,digest);
    function stillAuthorized(role,identity){
      if(!bound())return false;
      if(role==='admin')return adminEmailConsentitaMulti_(props,identity)===true;
      if(role==='owner')return identity===String(props.getProperty('PORTAL_USER_EMAIL')||'').trim().toLowerCase();
      return role==='staff'&&['sara','sonia'].includes(identity)&&props.getProperty('STAFF_CENTRAL_WRITES_TEST')==='true'&&
        String(props.getProperty('STAFF_CENTRAL_SECRET_TEST')||'').length>=64&&
        props.getProperty('STAFF_CENTRAL_SECRET_TEST')!==props.getProperty('BRIDGE_SECRET');
    }
    function readPeople(){
      if(!bound())throw Error('TURNI_CONFIG');
      const book=archivioPonte_();
      if(book.getId()!==archiveId||book.getName()!==config.archiveTitle||book.getSpreadsheetTimeZone()!=='Europe/Rome')
        throw Error('TURNI_ARCHIVE');
      const sh=book.getSheetByName('Persone');
      if(!sh)throw Error('TURNI_ROSTER');
      return leggiPersoneRegistrazioneAdminPonteTest_(sh).map(p=>({id:p.id,name:p.name}));
    }
    // Separately disabled until the legacy writer and evidence path have
    // been authorized and verified in TEST. No property is set here.
    const perfEnabled=(role,identity)=>bound()&&props.getProperty('TURNI_PERFORMANCE_ENABLED_TEST')==='true'&&
      props.getProperty('ENVIRONMENT')==='DEV'&&props.getProperty('SHIFT_CORRECTIONS_DEV_ARCHIVE_ID')===archiveId&&
      props.getProperty('STAFF_CENTRAL_WRITES_TEST')==='true'&&stillAuthorized(role,identity);
    const performance={enabled:perfEnabled,make(identity,role,actor,repository){
      const adapter=A.create({H,E:L,digest,authorized:perfEnabled,
        archive:()=>{
          if(!perfEnabled(role,identity))throw Error('TURNI_CONFIG');
          const sheets=schedeRegistrazioneAdminPonteTest_(),book=sheets.shifts.getParent();
          if(book.getId()!==archiveId||book.getName()!==config.archiveTitle||book.getSpreadsheetTimeZone()!=='Europe/Rome')throw Error('TURNI_ARCHIVE');
          return book;
        },
        validate:validaRegistrazionePrestazioneAdminPonteTest_,
        save:registraPrestazioneManualePonteTest_,
        normalizeRow:normalizzaRigaCorrezionePrestazioneTest_,date:dataPonte_,cents:denaroPonte_,
        readPlans:notifRegistroPrestazioniTest_,effectiveRows:righeEffettiveRettificheTest_});
      return H.create({repository,domain:D,integration:I,digest,clock:()=>Date.now(),...adapter.make(identity,role,actor)});
    }};
    const app=I.create({D,R,S,E,port,digest,clock:()=>Date.now(),enabled:bound,performance,
      verifyManager:verificaFirmaPonte_,verifyStaff:verificaFirmaStaffCentraleTest_,
      stillAuthorized,readPeople});
    const result=app.handle(req.action,req);
    // Keep the existing transport's outer and staff inner TEST markers.
    // Return typed errors without raw exception text or credential material.
    return result.ok?{ok:true,test:true,data:{...result,test:true}}:
      {ok:true,test:true,data:{ok:false,test:true,code:result.code}};
  }catch(e){return {ok:false,test:true,error:'Modulo turni non disponibile.'};}
}

// Called only inside the existing owner-authorized maintenance run, after
// the legacy notification body has returned. No new trigger or public route.
function turniNoticeTickTest_(){
 const props=PropertiesService.getScriptProperties();
 if(props.getProperty('TURNI_NOTICE_EMAIL_TEST')!=='true')return {disabled:true};
 const owner=String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase();
 if(!owner||String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase()!==owner)throw Error('TURNI_NOTICE_AUTH');
 const marker=notifMaintenanceReadTest_(props);
 if(marker.pause||!marker.active)return {paused:true};
 const archiveId=String(props.getProperty('TURNI_ARCHIVE_ID_TEST')||''),sheetBinding=String(props.getProperty('TURNI_SHEET_IDS_TEST')||''),raw=String(props.getProperty('TURNI_NOTICE_CONFIG_TEST')||'');
 const {D,R,P,V,N,Q}=turniBuildModulesTest_(),digest=V.digestFromUtilities(Utilities);
 const lease=Q.lease(()=>notifMaintenanceReadTest_(props),marker.active.id);
 const bound=()=>props.getProperty('TURNI_NOTICE_EMAIL_TEST')==='true'&&props.getProperty('TURNI_ENABLED_TEST')==='true'&&
  props.getProperty('TURNI_PERFORMANCE_ENABLED_TEST')==='true'&&props.getProperty('STAFF_CENTRAL_WRITES_TEST')==='true'&&
  props.getProperty('ENVIRONMENT')==='DEV'&&archiveId.length>0&&props.getProperty('TURNI_ARCHIVE_ID_TEST')===archiveId&&
  props.getProperty('SPREADSHEET_ID')===archiveId&&props.getProperty('SHIFT_CORRECTIONS_DEV_ARCHIVE_ID')===archiveId&&
  props.getProperty('TURNI_SHEET_IDS_TEST')===sheetBinding&&props.getProperty('TURNI_NOTICE_CONFIG_TEST')===raw&&
  String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase()===owner;
 if(!bound())return {disabled:true};
 lease.assertActive();V.check(D,R,P,Utilities);
 const parsed=JSON.parse(raw);
 if(!parsed||Object.keys(parsed).sort().join(',')!=='activeFrom,graceMinutes,reminderMinutes')throw Error('TURNI_NOTICE_CONFIG');
 const cfg=Q.settings({...parsed,enabled:true});
 const title='Marianna – archivio test prestazioni (non usare per dati reali)';
 const book=()=>{const b=archivioPonte_();if(!bound()||b.getId()!==archiveId||b.getName()!==title||b.getSpreadsheetTimeZone()!=='Europe/Rome')throw Error('TURNI_ARCHIVE');return b;};
 const directory=()=>Q.adminDirectory(notifAdminRecipientsTest_(),digest);
 const recipients=()=>({adminIds:[...directory().keys()],roster:leggiPersoneRegistrazioneAdminPonteTest_(book().getSheetByName('Persone')).map(p=>p.id)});
 const port=P.create(R,{SpreadsheetApp,Sheets,LockService},{environment:'TEST',archiveId,archiveTitle:title,sheetIds:JSON.parse(sheetBinding),assertWriter:()=>{lease.assertActive();return bound();}},digest);
 const repository=R.create(D,port,digest);
 function records(personId){
  const b=book(),sh=schedeRegistrazioneAdminPonteTest_().shifts;
  if(sh.getParent().getId()!==b.getId()||!b.getSheetByName('Registro correzioni prestazioni'))throw Error('TURNI_ARCHIVE');
  const n=sh.getLastRow();if(!Number.isSafeInteger(n)||n<1||n>30001)throw Error('TURNI_NOTICE_LIMIT');
  const all=n>1?sh.getRange(2,1,n-1,22).getValues():[],plans=notifRegistroPrestazioniTest_(b);
  const relevant=all.map((r,i)=>[r,i]).filter(([r])=>String(r[3]).trim().toLowerCase()===personId);
  // Only service fields are examined; normal accounting formulas elsewhere
  // must not be interpreted as service evidence.
  const formulas=n>1?sh.getRange(2,1,n-1,15).getFormulas():[];
  for(const [r,i] of relevant){const f=formulas[i];if(!f||[0,2,3,5,6,14].some(k=>f[k]))throw Error('TURNI_NOTICE_EVIDENCE');}
  return righeEffettiveRettificheTest_(all,plans).filter(r=>String(r[3]).trim().toLowerCase()===personId).map(r=>{
   const v=normalizzaRigaCorrezionePrestazioneTest_(r);
   return {id:String(v[0]),personId:String(v[3]).trim().toLowerCase(),date:dataPonte_(v[2]),start:String(v[5]),end:String(v[6]),status:String(v[14])};
  });
 }
 function eligible(notice,guard,context){
  guard.assertActive();if(!bound()||MailApp.getRemainingDailyQuota()<1)return false;
  const r=recipients();if(!r.adminIds.includes(notice.recipientId)||!r.roster.includes(notice.personId))return false;
  return Q.eligible(D,notice,context,{directory:directory(),prefs:who=>notifPrefsTest_(book(),who),records:()=>records(notice.personId)});
 }
 const runner=N.create({repository,clock:()=>Date.now(),config:()=>({...cfg,enabled:bound()}),recipients,
  withGuard:work=>{lease.assertActive();return work(lease);},preflight:eligible,verifyFresh:eligible,
  deliver(notice,guard,context){
   guard.assertActive();if(!bound())return false;
   const who=directory().get(notice.recipientId);
   if(!who||!Q.eligiblePreferences(notifPrefsTest_(book(),who),notice.personId)||MailApp.getRemainingDailyQuota()<1)return false;
   guard.assertActive();if(!bound())return false;
   // No personal links, names, notes, economic or medical data in messages.
   MailApp.sendEmail({to:who,subject:'[Marianna TEST] Turno da verificare',body:'Nel calendario TEST è presente un turno da verificare. Accedi al portale amministratori, sezione Turni, per controllare lo stato. Nessuna prestazione è stata generata automaticamente.',name:'Gestionale Marianna TEST'});
   return true;
  }});
 // Limit per maintenance run. Runtime/lock duration still requires live TEST.
 return runner.run(3);
}

// Private reconciliation under the existing maintenance marker. Only the
// turni link may change, never the legacy performance or accounting record.
function turniSyncLinkedTest_(){
 const props=PropertiesService.getScriptProperties();
 if(props.getProperty('TURNI_SYNC_ENABLED_TEST')!=='true')return {disabled:true};
 const owner=String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase();
 if(!owner||String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase()!==owner)throw Error('TURNI_SYNC_AUTH');
 const marker=notifMaintenanceReadTest_(props);
 if(marker.pause||!marker.active)return {paused:true};
 const archiveId=String(props.getProperty('TURNI_ARCHIVE_ID_TEST')||''),sheetBinding=String(props.getProperty('TURNI_SHEET_IDS_TEST')||'');
 const {D,R,P,I,V,H,L,A,Q}=turniBuildModulesTest_(),digest=V.digestFromUtilities(Utilities);
 const lease=Q.lease(()=>notifMaintenanceReadTest_(props),marker.active.id);
 const bound=()=>props.getProperty('TURNI_SYNC_ENABLED_TEST')==='true'&&props.getProperty('TURNI_ENABLED_TEST')==='true'&&
  props.getProperty('TURNI_PERFORMANCE_ENABLED_TEST')==='true'&&props.getProperty('STAFF_CENTRAL_WRITES_TEST')==='true'&&
  props.getProperty('ENVIRONMENT')==='DEV'&&archiveId.length>0&&props.getProperty('TURNI_ARCHIVE_ID_TEST')===archiveId&&
  props.getProperty('SPREADSHEET_ID')===archiveId&&props.getProperty('SHIFT_CORRECTIONS_DEV_ARCHIVE_ID')===archiveId&&
  props.getProperty('TURNI_SHEET_IDS_TEST')===sheetBinding&&String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase()===owner&&
  adminEmailConsentitaMulti_(props,owner)===true;
 if(!bound())return {disabled:true};
 lease.assertActive();V.check(D,R,P,Utilities);
 const title='Marianna – archivio test prestazioni (non usare per dati reali)';
 const book=()=>{lease.assertActive();const b=schedeRegistrazioneAdminPonteTest_().shifts.getParent();if(!bound()||b.getId()!==archiveId||b.getName()!==title||b.getSpreadsheetTimeZone()!=='Europe/Rome'||!b.getSheetByName('Registro correzioni prestazioni'))throw Error('TURNI_ARCHIVE');return b;};
 const port=P.create(R,{SpreadsheetApp,Sheets,LockService},{environment:'TEST',archiveId,archiveTitle:title,sheetIds:JSON.parse(sheetBinding),assertWriter:()=>{lease.assertActive();return bound();}},digest);
 const repository=R.create(D,port,digest),actor={role:'admin',id:'mgr-'+digest('turni-manager-v1:'+owner)};
 const authorized=(role,identity)=>{lease.assertActive();return role==='admin'&&identity===owner&&bound();};
 const adapter=A.create({H,E:L,digest,authorized,archive:book,
  validate:()=>{throw Error('TURNI_SYNC_READ_ONLY_LEGACY');},save:()=>{throw Error('TURNI_SYNC_READ_ONLY_LEGACY');},
  normalizeRow:normalizzaRigaCorrezionePrestazioneTest_,date:dataPonte_,cents:denaroPonte_,
  readPlans:notifRegistroPrestazioniTest_,effectiveRows:righeEffettiveRettificheTest_});
 const handoff=H.create({repository,domain:D,integration:I,digest,clock:()=>Date.now(),...adapter.make(owner,'admin',actor)});
 const roster=leggiPersoneRegistrazioneAdminPonteTest_(book().getSheetByName('Persone')).map(p=>p.id);
 return handoff.syncAnnulments(actor,roster,()=>notifRegistroPrestazioniTest_(book()).filter(p=>p.event.action==='CORREGGI'&&p.event.operation==='ANNULLA').map(p=>p.event.shiftId),3);
}
