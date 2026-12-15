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
