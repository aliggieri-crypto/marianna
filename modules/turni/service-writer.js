'use strict';
// Private extended registration candidate. No route, property write, or
// deployment. The composed archive gate still prevents its use in TEST.
function once(s,a,b){
 if(typeof s!=='string'||s.split(a).length!==2)throw Error('WRITER_ANCHOR_MISMATCH: '+a.slice(0,100));
 return s.replace(a,b);
}
function patch(registration){
 const start=registration.indexOf('function registraPrestazioneManualePonteTest_(p,email,role,turniGuard){'),end=registration.indexOf('/** Test di sola lettura',start);
 if(start<0||end<=start)throw Error('WRITER_ANCHOR_MISMATCH');
 let s=registration.slice(start,end);
 s=once(s,'function registraPrestazioneManualePonteTest_(p,email,role,turniGuard){','function registraPrestazioneEstesaTurniTest_(p,email,role,turniGuard){\n  if(role!==\'assistente\'||typeof turniGuard!==\'function\')throw Error(\'Registrazione turno non disponibile.\');');
 s=once(s,'const v=validaRegistrazionePrestazioneAdminPonteTest_(p);',[
 "const archiveId=String(props.getProperty('TURNI_ARCHIVE_ID_TEST')||'');",
 "  const bound=()=>archiveId.length>0&&props.getProperty('TURNI_ARCHIVE_ID_TEST')===archiveId&&props.getProperty('SPREADSHEET_ID')===archiveId&&props.getProperty('SHIFT_CORRECTIONS_DEV_ARCHIVE_ID')===archiveId&&props.getProperty('TURNI_EXTENDED_WRITE_TEST')==='true'&&props.getProperty('TURNI_ENABLED_TEST')==='true'&&props.getProperty('TURNI_PERFORMANCE_ENABLED_TEST')==='true'&&props.getProperty('STAFF_CENTRAL_WRITES_TEST')==='true'&&props.getProperty('ENVIRONMENT')==='DEV';",
 "  if(!bound())throw Error('Registrazione turno non disponibile.');",
 "  const v=validaPrestazioneIntervalloEstesoTest_(p),interval=turniCorrectionInput_(v);",
 "  if(!interval||interval.endMs>Date.now())throw Error('Intervallo non concluso o non valido.');"].join('\n'));
 s=once(s,"if(turniGuard!==undefined&&(typeof turniGuard!=='function'||turniGuard(lock)!==true))throw Error('Registrazione turno non disponibile.');","if(!bound()||interval.endMs>Date.now()||turniGuard(lock)!==true||!bound())throw Error('Registrazione turno non disponibile.');");
 s=once(s,'const sheets=schedeRegistrazioneAdminPonteTest_(),sh=sheets.shifts;','const sheets=schedeRegistrazioneAdminPonteTest_(),sh=sheets.shifts,book=sh.getParent();\n    if(book.getId()!==props.getProperty(\'TURNI_ARCHIVE_ID_TEST\')||book.getId()!==props.getProperty(\'SPREADSHEET_ID\')||book.getId()!==props.getProperty(\'SHIFT_CORRECTIONS_DEV_ARCHIVE_ID\')||book.getName()!==\'Marianna – archivio test prestazioni (non usare per dati reali)\'||book.getSpreadsheetTimeZone()!==\'Europe/Rome\'||sh.getLastColumn()!==24)throw Error(\'Archivio esteso non autorizzato.\');');
 s=once(s,'const n=sh.getLastRow(),rows=turniExtendedRows_(sh);','const n=sh.getLastRow();if(!Number.isSafeInteger(n)||n<1||n>30001)throw Error(\'Archivio troppo grande.\');const rows=turniExtendedRows_(sh);');
 const a=s.indexOf('    const same=rows.filter'),b=s.indexOf('    const effectiveRows=',a);
 if(a<0||b<=a)throw Error('WRITER_ANCHOR_MISMATCH');
 s=s.slice(0,a)+[
 "    const audit=sheets.audit,an=audit.getLastRow();",
 "    if(!Number.isSafeInteger(n)||n<1||n>30001||!Number.isSafeInteger(an)||an<1||an>30001)throw Error('Archivio troppo grande.');",
 "    const auditRows=an>1?audit.getRange(2,1,an-1,6).getValues():[];",
 "    const plans=notifRegistroPrestazioniTest_(book);",
 "    const sameId=x=>String(x||'').toLowerCase()===v.id.toLowerCase();",
 "    if(rows.some(r=>sameId(r[0]))||auditRows.some(r=>sameId(r[4]))||plans.some(p=>sameId(p.event.shiftId)))throw Error('Identificativo già utilizzato: riconciliare senza nuova scrittura.');",
 "    if(n>1&&sh.getRange(2,1,n-1,1).getFormulas().some(r=>r[0])||an>1&&audit.getRange(2,5,an-1,1).getFormulas().some(r=>r[0]))throw Error('Identificativi da verificare.');",
 ""].join('\n')+s.slice(b);
 s=once(s,'righeEffettiveRettificheTest_(rows,notifRegistroPrestazioniTest_(sh.getParent()))','righeEffettiveRettificheTest_(rows,plans)');
 // The existing money and overlap rules remain unchanged.
 s=once(s,"'','','In attesa','',source,'','',safe,'','Non saldato'];","'','','In attesa','',source,'','',safe,'','Non saldato',interval.startLocal,interval.endLocal];");
 const w=s.indexOf('    if(staff){'),z=s.indexOf('    return {test:true,duplicate:false',w);
 if(w<0||z<=w)throw Error('WRITER_ANCHOR_MISMATCH');
 s=s.slice(0,w)+[
 "    if(typeof Sheets==='undefined'||!Sheets.Spreadsheets)throw Error('Servizio Sheets non disponibile.');",
 "    const entry=fields.slice();entry[1]=fields[1].toISOString();entry[19]=v.notes;",
 "    const trace=[entry[1],'REGISTRA_PRESTAZIONE_TEST',identity,role,v.id,'Registrazione area personale (TEST)'];",
 "    SpreadsheetApp.flush();",
 "    if(!bound()||sh.getLastColumn()!==24||turniGuard(lock)!==true||!bound())throw Error('Registrazione turno non disponibile.');",
 "    // Exactly one atomic request. A transport exception is uncertain.",
 "    Sheets.Spreadsheets.batchUpdate({requests:[correzioneAppendTest_(sh,[entry]),correzioneAppendTest_(audit,[trace])]},book.getId());",
 ""].join('\n')+s.slice(z);
 return Object.freeze({writer:s,deployable:false,writerAllowed:false});
}
module.exports={patch};
