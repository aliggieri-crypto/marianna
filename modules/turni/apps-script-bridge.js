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
        verifyFence:(lock,fence,a,person)=>{
          if(!perfEnabled(role,identity)||a.id!==actor.id||a.role!==role||!readPeople().some(p=>p.id===person))return false;
          const state=port.readForBell(lock),row=state.shifts.find(s=>s.id===fence.shiftId),p=row?.performanceIntent;
          return !!row&&row.status==='confirmed'&&row.personId===person&&p?.phase==='armed'&&p.id===fence.performanceId&&p.payloadDigest===fence.payloadDigest&&p.actorId===a.id&&p.actorRole===a.role&&!row.noService&&(!row.performance||row.performance.status==='annulled');
        },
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
 const adminMail=props.getProperty('TURNI_NOTICE_EMAIL_TEST')==='true',staffMail=props.getProperty('TURNI_NOTICE_STAFF_EMAIL_TEST')==='true';
 if(!adminMail&&!staffMail)return {disabled:true};
 const anomalyMail=props.getProperty('TURNI_NOTICE_ANOMALIES_TEST')==='true';
 const staffRaw=String(props.getProperty('TURNI_STAFF_REMINDER_RECIPIENTS_TEST')||'');
 const owner=String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase();
 if(!owner||String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase()!==owner)throw Error('TURNI_NOTICE_AUTH');
 const marker=notifMaintenanceReadTest_(props);
 if(marker.pause||!marker.active)return {paused:true};
 const archiveId=String(props.getProperty('TURNI_ARCHIVE_ID_TEST')||''),sheetBinding=String(props.getProperty('TURNI_SHEET_IDS_TEST')||''),raw=String(props.getProperty('TURNI_NOTICE_CONFIG_TEST')||'');
 const {D,R,P,V,N,Q}=turniBuildModulesTest_(),digest=V.digestFromUtilities(Utilities);
 const lease=Q.lease(()=>notifMaintenanceReadTest_(props),marker.active.id);
 const bound=()=>(props.getProperty('TURNI_NOTICE_ANOMALIES_TEST')==='true')===anomalyMail&&(props.getProperty('TURNI_NOTICE_EMAIL_TEST')==='true')===adminMail&&(props.getProperty('TURNI_NOTICE_STAFF_EMAIL_TEST')==='true')===staffMail&&
  (!staffMail||String(props.getProperty('TURNI_STAFF_REMINDER_RECIPIENTS_TEST')||'')===staffRaw)&&props.getProperty('TURNI_ENABLED_TEST')==='true'&&
  props.getProperty('TURNI_PERFORMANCE_ENABLED_TEST')==='true'&&props.getProperty('STAFF_CENTRAL_WRITES_TEST')==='true'&&
  props.getProperty('ENVIRONMENT')==='DEV'&&archiveId.length>0&&props.getProperty('TURNI_ARCHIVE_ID_TEST')===archiveId&&
  props.getProperty('SPREADSHEET_ID')===archiveId&&props.getProperty('SHIFT_CORRECTIONS_DEV_ARCHIVE_ID')===archiveId&&
  props.getProperty('TURNI_SHEET_IDS_TEST')===sheetBinding&&props.getProperty('TURNI_NOTICE_CONFIG_TEST')===raw&&
  String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase()===owner;
 if(!bound())return {disabled:true};
 lease.assertActive();V.check(D,R,P,Utilities);
 const parsed=JSON.parse(raw);
 if(!parsed||Object.keys(parsed).sort().join(',')!=='activeFrom,graceMinutes,reminderMinutes')throw Error('TURNI_NOTICE_CONFIG');
 const cfg=Q.settings({...parsed,enabled:true,adminReview:adminMail,staffReminders:staffMail});
 const title='Marianna – archivio test prestazioni (non usare per dati reali)';
 const book=()=>{const b=archivioPonte_();if(!bound()||b.getId()!==archiveId||b.getName()!==title||b.getSpreadsheetTimeZone()!=='Europe/Rome')throw Error('TURNI_ARCHIVE');return b;};
 const directory=()=>Q.adminDirectory(notifAdminRecipientsTest_(),digest);
 const recipients=()=>({adminIds:adminMail?[...directory().keys()]:[],roster:leggiPersoneRegistrazioneAdminPonteTest_(book().getSheetByName('Persone')).map(p=>p.id)});
 const staffDirectory=roster=>staffMail?Q.staffDirectory(JSON.parse(staffRaw),roster,[...directory().values()]):new Map();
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
  const r=recipients();if(!r.roster.includes(notice.personId))return false;
  if(notice.kind==='reminder')return staffMail&&notice.channel==='email'&&notice.personId===notice.recipientId&&staffDirectory(r.roster).has(notice.recipientId)&&Q.absence(D,context.row,records(notice.personId),context.linkedIds);
  if(!adminMail||!r.adminIds.includes(notice.recipientId))return false;
  return !!reviewMessage(notice,context);
 }
 function reviewMessage(notice,context){
  return Q.reviewMessage(D,notice,context,{directory:directory(),prefs:who=>notifPrefsTest_(book(),who),records:()=>records(notice.personId),anomalies:anomalyMail});
 }
 const runner=N.create({repository,clock:()=>Date.now(),config:()=>({...cfg,enabled:bound()}),recipients,
  withGuard:work=>{lease.assertActive();return work(lease);},preflight:eligible,verifyFresh:eligible,
  deliver(notice,guard,context){
   guard.assertActive();if(!bound())return false;
   const reminder=notice.kind==='reminder',r=recipients();
   if(!r.roster.includes(notice.personId))return false;
   const who=reminder?staffDirectory(r.roster).get(notice.recipientId):directory().get(notice.recipientId);
   if(!who||(reminder?(!staffMail||notice.personId!==notice.recipientId):(!adminMail||!Q.eligiblePreferences(notifPrefsTest_(book(),who),notice.personId)))||MailApp.getRemainingDailyQuota()<1)return false;
   const type=reminder?'reminder':reviewMessage(notice,context);
   if(!type)return false;
   guard.assertActive();if(!bound())return false;
   // No personal links, names, notes, economic or medical data in messages.
   const copy={reminder:['Promemoria turno','Hai un turno in programma. Accedi al tuo portale personale, sezione I miei turni, per controllare gli orari.'],
    review:['Turno da verificare','Nel calendario TEST è presente un turno da verificare. Accedi al portale amministratori, sezione Turni, per controllare lo stato. Nessuna prestazione è stata generata automaticamente.'],
    uncertain:['Registrazione da verificare','Un tentativo di registrazione ha esito incerto. Controlla Turni nel portale TEST. Non avviare un nuovo invio prima della verifica.'],
    notWritten:['Tentativo non eseguito da verificare','Un tentativo risulta non inviato o rifiutato prima del salvataggio. Controlla Turni nel portale TEST e verifica prima di sbloccare.'],
    possibleManual:['Possibile prestazione già registrata','Un turno coincide in parte o interamente con una prestazione presente in archivio. Verifica nel portale TEST; nessuna associazione automatica è stata effettuata.']};
   const message=copy[type];if(!message)return false;
   MailApp.sendEmail({to:who,subject:'[Marianna TEST] '+message[0],body:message[1],name:'Gestionale Marianna TEST'});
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

// Bell projection only. Never feed these events into the legacy mail planner.
// Caller holds the central script lock during mark; list acquires it here.
function turniBellEventsTest_(book,role,identity,heldLock,journalOnly=false){
 const props=PropertiesService.getScriptProperties(),flag=journalOnly?'TURNI_JOURNAL_EMAIL_TEST':'TURNI_BELL_ENABLED_TEST';
 if(props.getProperty(flag)!=='true')return [];
 if(journalOnly&&(role!=='admin'||!heldLock||!heldLock.hasLock()))throw Error('TURNI_MAIL_GUARD');
 const mailFrom=journalOnly?String(props.getProperty('TURNI_JOURNAL_EMAIL_FROM_TEST')||''):'';
 if(journalOnly&&(!/^\d{13}$/.test(mailFrom)||!Number.isSafeInteger(Number(mailFrom))||Number(mailFrom)<=0))throw Error('TURNI_MAIL_CUTOVER');
 let lock=heldLock,acquired=false;
 try{
  const archiveId=String(props.getProperty('TURNI_ARCHIVE_ID_TEST')||''),sheetBinding=String(props.getProperty('TURNI_SHEET_IDS_TEST')||''),raw=String(props.getProperty('TURNI_NOTICE_CONFIG_TEST')||'');
  const bound=()=>props.getProperty(flag)==='true'&&(!journalOnly||String(props.getProperty('TURNI_JOURNAL_EMAIL_FROM_TEST')||'')===mailFrom)&&props.getProperty('TURNI_ENABLED_TEST')==='true'&&props.getProperty('ENVIRONMENT')==='DEV'&&archiveId.length>0&&props.getProperty('TURNI_ARCHIVE_ID_TEST')===archiveId&&props.getProperty('SPREADSHEET_ID')===archiveId&&props.getProperty('TURNI_SHEET_IDS_TEST')===sheetBinding&&props.getProperty('TURNI_NOTICE_CONFIG_TEST')===raw;
  const authorized=()=>role==='admin'?notifAdminRecipientsTest_().includes(identity):role==='marianna'?identity===String(props.getProperty('PORTAL_USER_EMAIL')||'').trim().toLowerCase():role==='staff'&&['sara','sonia'].includes(identity)&&props.getProperty('STAFF_CENTRAL_WRITES_TEST')==='true'&&String(props.getProperty('STAFF_CENTRAL_SECRET_TEST')||'').length>=64&&props.getProperty('STAFF_CENTRAL_SECRET_TEST')!==props.getProperty('BRIDGE_SECRET');
  if(!bound()||!authorized()){if(journalOnly)throw Error('TURNI_MAIL_GUARD');return [];}
  if(!lock){lock=LockService.getScriptLock();if(!lock.tryLock(1000))return [];acquired=true;}
  if(!lock.hasLock()||!bound()||!authorized()){if(journalOnly)throw Error('TURNI_MAIL_GUARD');return [];}
  const title='Marianna – archivio test prestazioni (non usare per dati reali)';
  if(book.getId()!==archiveId||book.getName()!==title||book.getSpreadsheetTimeZone()!=='Europe/Rome')throw Error('TURNI_ARCHIVE');
  const {D,R,P,V,Q,B}=turniBuildModulesTest_(),digest=V.digestFromUtilities(Utilities);
  V.check(D,R,P,Utilities);
  const parsed=JSON.parse(raw);
  if(!parsed||Object.keys(parsed).sort().join(',')!=='activeFrom,graceMinutes,reminderMinutes')throw Error('TURNI_NOTICE_CONFIG');
  const cfg=Q.settings({...parsed,enabled:true});
  if(journalOnly)cfg.activeFrom=Math.max(cfg.activeFrom,Number(mailFrom));
  const people=leggiPersoneRegistrazioneAdminPonteTest_(book.getSheetByName('Persone')),roster=people.map(p=>p.id),names=Object.fromEntries(people.map(p=>[p.id,p.name]));
  const actor={role:role==='marianna'?'owner':role,id:role==='staff'?identity:'mgr-'+digest('turni-manager-v1:'+identity.trim().toLowerCase())};
  const port=P.create(R,{SpreadsheetApp,Sheets,LockService},{environment:'TEST',archiveId,archiveTitle:title,sheetIds:JSON.parse(sheetBinding),assertWriter:()=>bound()&&authorized()},digest);
  const state=port.readForBell(lock);
  if(!bound()||!authorized()){if(journalOnly)throw Error('TURNI_MAIL_GUARD');return [];}
  return B.project(D,state,actor,roster,names,Date.now(),cfg,digest,journalOnly);
 }catch(e){if(journalOnly)throw Error('TURNI_MAIL_PROJECTION');console.error('Avvisi turni TEST non disponibili.');return [];}
 finally{if(acquired)lock.releaseLock();}
}
// For the existing admin mail engine and its recovery check only. Historical
// journal events are stable; due reviews continue through their own guard.
function turniJournalMailEventsTest_(book,who,lock,strict=false){
 const props=PropertiesService.getScriptProperties();
 if(props.getProperty('TURNI_JOURNAL_EMAIL_TEST')!=='true')return [];
 if(!notifAdminRecipientsTest_().includes(who)||!lock||!lock.hasLock())throw Error('TURNI_MAIL_GUARD');
 try{
  const rows=turniBellEventsTest_(book,'admin',who,lock,true);
  return rows.filter(e=>NOTIF_TEST.actors.includes(e.mailActor)).map(e=>({key:e.key,time:e.time,actor:'turni-system',actorRole:e.mailActor,category:'gestione',actorName:'Calendario turni',title:e.title,description:'È presente un aggiornamento. Consulta la sezione Turni del portale TEST.'}));
 }catch(e){if(strict)throw Error('TURNI_MAIL_PROJECTION');console.error('Aggiornamenti turni TEST non disponibili.');return [];}
}
// Separate staff journal channel. No reuse of report or reminder addresses.
// Read-only projection; the existing native mail ledger reserves delivery.
function turniStaffJournalMailTest_(book,lock,recovery=false){
 const props=PropertiesService.getScriptProperties(),flag='TURNI_STAFF_JOURNAL_EMAIL_TEST';
 if(props.getProperty(flag)!=='true')return [];
 if(!lock||!lock.hasLock())throw Error('TURNI_MAIL_GUARD');
 const from=String(props.getProperty('TURNI_STAFF_JOURNAL_EMAIL_FROM_TEST')||''),directoryRaw=String(props.getProperty('TURNI_STAFF_JOURNAL_RECIPIENTS_TEST')||'');
 if(!/^\d{13}$/.test(from)||!Number.isSafeInteger(Number(from))||Number(from)<=0)throw Error('TURNI_MAIL_CUTOVER');
 const archiveId=String(props.getProperty('TURNI_ARCHIVE_ID_TEST')||''),sheetBinding=String(props.getProperty('TURNI_SHEET_IDS_TEST')||''),raw=String(props.getProperty('TURNI_NOTICE_CONFIG_TEST')||'');
 const owner=String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase();
 const marker=notifMaintenanceReadTest_(props);
 if(!owner||String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase()!==owner||marker.pause||(recovery===true?marker.active!==null||String(Session.getActiveUser().getEmail()||'').trim().toLowerCase()!==owner:!marker.active))throw Error('TURNI_MAIL_GUARD');
 const {D,R,P,V,Q,B}=turniBuildModulesTest_(),digest=V.digestFromUtilities(Utilities);
 const lease=recovery===true?{assertActive(){const current=notifMaintenanceReadTest_(props);if(current.pause!==null||current.active!==null||current.lastRemote!==marker.lastRemote||String(Session.getActiveUser().getEmail()||'').trim().toLowerCase()!==owner||String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase()!==owner)throw Error('TURNI_MAIL_GUARD');}}:Q.lease(()=>notifMaintenanceReadTest_(props),marker.active.id);
 const bound=()=>{lease.assertActive();return props.getProperty(flag)==='true'&&String(props.getProperty('TURNI_STAFF_JOURNAL_EMAIL_FROM_TEST')||'')===from&&String(props.getProperty('TURNI_STAFF_JOURNAL_RECIPIENTS_TEST')||'')===directoryRaw&&props.getProperty('TURNI_ENABLED_TEST')==='true'&&props.getProperty('STAFF_CENTRAL_WRITES_TEST')==='true'&&props.getProperty('ENVIRONMENT')==='DEV'&&archiveId.length>0&&props.getProperty('TURNI_ARCHIVE_ID_TEST')===archiveId&&props.getProperty('SPREADSHEET_ID')===archiveId&&props.getProperty('TURNI_SHEET_IDS_TEST')===sheetBinding&&props.getProperty('TURNI_NOTICE_CONFIG_TEST')===raw&&String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase()===owner;};
 const title='Marianna – archivio test prestazioni (non usare per dati reali)';
 if(!bound()||book.getId()!==archiveId||book.getName()!==title||book.getSpreadsheetTimeZone()!=='Europe/Rome')throw Error('TURNI_MAIL_GUARD');
 V.check(D,R,P,Utilities);
 const parsed=JSON.parse(raw);
 if(!parsed||Object.keys(parsed).sort().join(',')!=='activeFrom,graceMinutes,reminderMinutes')throw Error('TURNI_NOTICE_CONFIG');
 const cfg=Q.settings({...parsed,enabled:true});cfg.activeFrom=Math.max(cfg.activeFrom,Number(from));
 const roster=leggiPersoneRegistrazioneAdminPonteTest_(book.getSheetByName('Persone')).map(p=>p.id);
 const directory=Q.staffDirectory(JSON.parse(directoryRaw),roster,notifAdminRecipientsTest_());
 const port=P.create(R,{SpreadsheetApp,Sheets,LockService},{environment:'TEST',archiveId,archiveTitle:title,sheetIds:JSON.parse(sheetBinding),assertWriter:bound},digest);
 const state=port.readForBell(lock),now=Date.now();
 if(!bound()||!lock.hasLock())throw Error('TURNI_MAIL_GUARD');
 return [...directory].map(([person,who])=>({person,who,events:B.staffMail(D,state,person,roster,now,cfg,digest)}));
}
// Read-only recovery check: no claim, no send, no trigger operation.
// The ordinary send path still requires an active maintenance lease.
function turniStaffJournalBacklogTest_(book,lock,handled){
 const props=PropertiesService.getScriptProperties();
 if(props.getProperty('TURNI_STAFF_JOURNAL_EMAIL_TEST')!=='true')return 0;
 if(typeof turniServiceSchemaGuardTest_==='function')turniServiceSchemaGuardTest_(book);
 if(!lock||!lock.hasLock()||!(handled instanceof Set))throw Error('TURNI_MAIL_GUARD');
 const groups=turniStaffJournalMailTest_(book,lock,true),pending=new Set();
 for(const g of groups)for(const e of g.events){
  const key='staff-turni:'+g.person+'|'+e.key;
  if(!handled.has(key))pending.add(key);
 }
 return pending.size;
}
// Reuse the existing mail ledger, with a stable staff identity rather than
// the mutable email address. Claim and flush before attempting delivery.
function turniStaffJournalTickTest_(){
 const props=PropertiesService.getScriptProperties();
 if(props.getProperty('TURNI_STAFF_JOURNAL_EMAIL_TEST')!=='true')return {disabled:true};
 const lock=LockService.getScriptLock();
 if(!lock.tryLock(1000))return {busy:true};
 try{
  const book=archivioPonte_(),log=book.getSheetByName(NOTIF_TEST.mail);
  if(typeof turniServiceSchemaGuardTest_==='function')turniServiceSchemaGuardTest_(book);
  const rows=notifRowsTest_(book,NOTIF_TEST.mail,4),handled=new Set(rows.map(r=>String(r[0])+'|'+String(r[1])));
  const groups=turniStaffJournalMailTest_(book,lock);
  let attempted=0,sent=0;
  for(const g of groups)for(const e of g.events){
   const recipient='staff-turni:'+g.person,key=recipient+'|'+e.key;
   if(handled.has(key)||attempted>=3||MailApp.getRemainingDailyQuota()<1)continue;
   // Check authorization, directory, cutover and event again under lock.
   const fresh=turniStaffJournalMailTest_(book,lock).find(x=>x.person===g.person&&x.who===g.who);
   if(!fresh||!fresh.events.some(x=>x.key===e.key))continue;
   const index=log.getLastRow()+1,capacity=log.getMaxRows();
   if(index>capacity)log.insertRowsAfter(capacity,index-capacity);
   log.getRange(index,1,1,4).setValues([[recipient,e.key,'IN_CORSO',new Date()]]);
   SpreadsheetApp.flush();handled.add(key);attempted++;
   let status='DA_VERIFICARE';
   try{
    const latest=turniStaffJournalMailTest_(book,lock).find(x=>x.person===g.person&&x.who===g.who);
    if(latest&&latest.events.some(x=>x.key===e.key)&&MailApp.getRemainingDailyQuota()>0){
     MailApp.sendEmail({to:g.who,subject:'[Marianna TEST] '+e.title,body:e.description,name:'Gestionale Marianna TEST'});status='INVIATA';sent++;
    }
   }catch(e){console.error('Invio variazione turno TEST non confermato.');}
   log.getRange(index,3,1,2).setValues([[status,new Date()]]);
   SpreadsheetApp.flush();
  }
  return {attempted,sent};
 }finally{lock.releaseLock();}
}
// Staff bell is routed through the existing dedicated signed transport only
// when the separate client flag is enabled. No browser identity accepted.
function turniStaffBellTest_(req){
 try{
  const verified=verificaFirmaStaffCentraleTest_(req);
  if(req.action!=='staffTurniBellTest'||verified.person!==req.person||verified.payload?.person!==verified.person)throw Error('TURNI_BELL_AUTH');
  const {person,action,id,all}=verified.payload;
  const keys=Object.keys(verified.payload).sort().join(',');
  const book=archivioPonte_();
  let data;
  if(action==='list'&&keys==='action,person')data=notifListCoreTest_(book,'staff',person);
  else if(action==='mark'&&keys==='action,all,id,person'&&typeof id==='string'&&typeof all==='boolean')data=notifMarkCoreTest_(book,'staff',person,id,all,req.timestamp);
  else throw Error('TURNI_BELL_COMMAND');
  return {ok:true,test:true,data};
 }catch(e){return {ok:false,test:true,error:'Notifiche non disponibili.'};}
}
