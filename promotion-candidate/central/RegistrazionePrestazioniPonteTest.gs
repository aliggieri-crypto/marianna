/**
 * Inserimento manuale delle prestazioni: solo archivio TEST.
 * Installare nel ponte privato; chiamare esclusivamente da azioni firmate admin o Marianna.
 * Lo stato iniziale resta In attesa, il saldo Non saldato.
 */
function validaRegistrazionePrestazioneAdminPonteTest_(p){
  // I vecchi moduli restano compatibili per i servizi orari, non per gli accompagnamenti.
  if(!p||!['activity,date,end,id,notes,person,start,ticketCents,withForfait',
    'activity,date,end,id,mezzo,notes,person,start,ticketCents,withForfait'].includes(Object.keys(p).sort().join(',')))
    throw new Error('Parametri registrazione non validi.');
  const id=String(p.id||''),person=String(p.person||''),date=String(p.date||''),
    start=String(p.start||''),end=String(p.end||''),activity=String(p.activity||''),
    notes=String(p.notes||'').trim();
  const ticket=p.ticketCents,withForfait=p.withForfait;
  const mezzo=Object.prototype.hasOwnProperty.call(p,'mezzo')?String(p.mezzo||''):'';
  const accompagnamento=activity==='Accompagnamento';
  const minutes=function(s){const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(s);return m?+m[1]*60+ +m[2]:null;};
  const a=minutes(start),b=minutes(end);
  controlloDatePonte_({from:date,to:date});
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)||
    !['sara','sonia'].includes(person)||+date.slice(0,4)<2020||+date.slice(0,4)>2100||
    a===null||b===null||b<=a||!['Pulizie','Assistenza','Accompagnamento','Altro'].includes(activity)||
    notes.length>160||!Number.isSafeInteger(ticket)||ticket<0||ticket>100000||
    typeof withForfait!=='boolean'||
    (accompagnamento?(!['Treno','Automobile','Autobus'].includes(mezzo)||!withForfait):
      (!!mezzo||withForfait||ticket!==0)))
    throw new Error('Controlla assistente, data, orari, attività e rimborsi. Per l’accompagnamento servono mezzo e forfait configurato.');
  return {id:id,person:person,date:date,start:start,end:end,activity:activity,
    notes:notes,mezzo:mezzo,ticketCents:ticket,withForfait:withForfait,minutes:b-a};
}
function schedeRegistrazioneAdminPonteTest_(){
  const book=archivioPonte_();
  function sheet(name,head){
    const sh=book.getSheetByName(name);
    if(!sh)throw new Error('Scheda mancante: '+name);
    const actual=sh.getRange(1,1,1,head.length).getDisplayValues()[0];
    if(head.some(function(v,i){return v!==actual[i];}))throw new Error('Schema non valido: '+name);
    return sh;
  }
  return {
    shifts:sheet('Prestazioni',['ID prestazione','Data inserimento','Data servizio','ID persona','Persona',
      'Ora inizio','Ora fine','Ore','Attività','Mezzo','Costo biglietti (€)','Forfait (€)',
      'Compenso ore (€)','Totale (€)','Stato verifica','Segnalazione duplicato','Fonte registrazione',
      'ID utente approvatore','Data approvazione','Note','ID saldo','Stato pagamento']),
    people:sheet('Persone',['ID persona','Nome','Tipo attività','Tariffa oraria (€)','Attivo','Forfait accompagnamento (€)']),
    audit:sheet('Audit',['Data e ora','Operazione','Identità verificata','Ruolo','ID oggetto','Dettaglio'])
  };
}
function leggiPersoneRegistrazioneAdminPonteTest_(sheet){
  const n=sheet.getLastRow(),rows=n>1?sheet.getRange(2,1,n-1,6).getValues():[];
  const result=[];
  ['sara','sonia'].forEach(function(id){
    const matches=rows.filter(function(r){return String(r[0]||'').trim().toLowerCase()===id;});
    if(matches.length!==1)throw new Error('Configurazione assistenti non univoca.');
    const r=matches[0];
    if(String(r[4]||'').trim().toLowerCase()!=='sì')return;
    if(!String(r[1]||'').trim())throw new Error('Nome assistente non configurato.');
    const forfait=denaroPonte_(r[5]);
    result.push({id:id,name:String(r[1]).trim(),forfaitCents:forfait});
  });
  return result;
}
function opzioniRegistrazionePrestazioneAdminPonteTest_(){
  return {test:true,people:leggiPersoneRegistrazioneAdminPonteTest_(schedeRegistrazioneAdminPonteTest_().people)};
}
function registraPrestazioneAdminPonteTest_(p,email){
  return registraPrestazioneManualePonteTest_(p,email,'amministratore');
}
function registraPrestazioneMariannaPonteTest_(p,email){
  return registraPrestazioneManualePonteTest_(p,email,'marianna');
}
function registraPrestazioneManualePonteTest_(p,email,role){
  if(!['amministratore','marianna','assistente'].includes(role))throw new Error('Ruolo non autorizzato.');
  const source=role==='amministratore'?'Admin manuale':role==='marianna'?'Marianna manuale':'Area personale';
  const props=PropertiesService.getScriptProperties(),identity=String(email||'').trim().toLowerCase();
  if(props.getProperty('ENVIRONMENT')!=='PROD')throw Error('Ambiente operativo non configurato.');
  const expected=String(props.getProperty('PORTAL_USER_EMAIL')||'').trim().toLowerCase();
  const staff=role==='assistente';
  if(!(staff?props.getProperty('STAFF_CENTRAL_WRITES_PROD')==='true'&&['sara','sonia'].includes(identity)&&p&&p.person===identity:role==='amministratore'?adminEmailConsentitaMulti_(props,identity):expected&&identity===expected))throw new Error('Accesso non autorizzato.');
  const v=validaRegistrazionePrestazioneAdminPonteTest_(p);
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('Archivio occupato.');
  try{
    if(staff&&props.getProperty('STAFF_CENTRAL_WRITES_PROD')!=='true')throw Error('Registrazione centrale non disponibile.');
    const sheets=schedeRegistrazioneAdminPonteTest_(),sh=sheets.shifts;
    const people=leggiPersoneRegistrazioneAdminPonteTest_(sheets.people);
    const person=people.find(function(x){return x.id===v.person;});
    if(!person)throw new Error('Assistente non attiva.');
    // Congela il forfait vigente al momento della registrazione.
    const n=sh.getLastRow(),rows=n>1?sh.getRange(2,1,n-1,22).getValues():[];
    const clock=function(x){
      if(x instanceof Date)return Utilities.formatDate(x,'Europe/Rome','HH:mm');
      const m=/^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(x||'').trim());
      return m?m[1].padStart(2,'0')+':'+m[2]:null;
    };
    const safe=/^[\s]*[=+@\-]/.test(v.notes)?"'"+v.notes:v.notes;
    const same=rows.filter(function(r){return String(r[0]||'')===v.id;});
    const audit=sheets.audit,an=audit.getLastRow();
    const auditRows=an>1?audit.getRange(2,1,an-1,6).getValues():[];
    const previousAudit=auditRows.filter(function(r){return String(r[1])==='REGISTRA_PRESTAZIONE_TEST'&&String(r[4])===v.id;});
    function writeAudit(){
      if(previousAudit.length===0)audit.appendRow([new Date(),'REGISTRA_PRESTAZIONE_TEST',identity,
        role,v.id,staff?'Registrazione area personale':'Registrazione manuale']);
    }
    if(same.length){
      const r=same[0];
      if(same.length!==1||staff&&previousAudit.length!==1||String(r[16])!==source||
        String(r[3])!==v.person||dataPonte_(r[2])!==v.date||clock(r[5])!==v.start||clock(r[6])!==v.end||
        String(r[8])!==v.activity||String(r[9]||'')!==v.mezzo||denaroPonte_(r[10])!==v.ticketCents||
        (v.activity==='Accompagnamento'?denaroPonte_(r[11])<=0:denaroPonte_(r[11])!==0)||
        ![v.notes,safe].includes(String(r[19]||''))||previousAudit.length>1||
        previousAudit.some(function(a){return String(a[2]).trim().toLowerCase()!==identity||String(a[3])!==role;}))
        throw new Error('Identificativo già utilizzato: verificare archivio.');
      writeAudit();
      return {test:true,duplicate:true,id:v.id};
    }
    if(previousAudit.length)throw new Error('Registrazione da riconciliare nello storico.');
    const effectiveRows=righeEffettiveRettificheTest_(rows,notifRegistroPrestazioniTest_(sh.getParent()));
    const overlaps=effectiveRows.some(function(r){
      if(String(r[14]||'').trim()==='Annullato')return false;
      if(String(r[3]||'').trim().toLowerCase()!==v.person||dataPonte_(r[2])!==v.date)return false;
      const a=clock(r[5]),b=clock(r[6]);
      return !a||!b||a>=b||v.start<b&&v.end>a;
    });
    if(overlaps)return {test:true,conflict:true,message:'Esiste già una prestazione della stessa assistente in questo intervallo, oppure un orario da verificare. Nessuna nuova registrazione.'};
    if(v.activity==='Accompagnamento'&&person.forfaitCents<=0)
      return {test:true,conflict:true,message:'Forfait di accompagnamento non configurato per questa assistente. Nessuna registrazione.'};
    const extra=v.activity==='Accompagnamento'?person.forfaitCents:0;
    const fields=[v.id,new Date(),v.date,v.person,person.name,v.start,v.end,
      Math.round(v.minutes/60*100)/100,v.activity,v.mezzo,v.ticketCents/100,extra/100,
      '','','In attesa','',source,'','',safe,'','Non saldato'];
    if(staff){
      if(typeof Sheets==='undefined'||!Sheets.Spreadsheets)throw Error('Servizio Sheets non disponibile.');
      const book=sh.getParent();
      if(book.getId()!==props.getProperty('SPREADSHEET_ID')||book.getId()!==props.getProperty('PROD_ARCHIVE_ID')||book.getName()!=='Marianna – archivio operativo')throw Error('Archivio non autorizzato.');
      const entry=fields.slice();entry[1]=fields[1].toISOString();entry[19]=v.notes;
      const trace=[entry[1],'REGISTRA_PRESTAZIONE_TEST',identity,role,v.id,'Registrazione area personale'];
      SpreadsheetApp.flush();
      // One atomic request; never retry a transport error. A repeated request with
      // the same UUID is reconciled from the exact row and audit under this lock.
      Sheets.Spreadsheets.batchUpdate({requests:[correzioneAppendTest_(sh,[entry]),correzioneAppendTest_(audit,[trace])]},book.getId());
    }else{
      sh.appendRow(fields);
      SpreadsheetApp.flush();
      writeAudit();
    }
    return {test:true,duplicate:false,id:v.id,hours:fields[7]};
  }finally{lock.releaseLock();}
}
/** Test di sola lettura, nessuna prestazione fittizia aggiunta. */
function diagnosticaRegistrazionePrestazioniAdminTest_(){
  const options=opzioniRegistrazionePrestazioneAdminPonteTest_();
  if(!options.test||!options.people.length)throw new Error('Nessuna assistente attiva.');
  const p={id:Utilities.getUuid(),person:options.people[0].id,date:'2026-01-15',start:'09:00',
    end:'10:30',activity:'Assistenza',notes:'',ticketCents:0,withForfait:false};
  if(validaRegistrazionePrestazioneAdminPonteTest_(p).minutes!==90)throw new Error('Calcolo ore errato.');
  let rejected=false;
  try{validaRegistrazionePrestazioneAdminPonteTest_(Object.assign({},p,{end:'08:00'}));}
  catch(e){rejected=true;}
  if(!rejected)throw new Error('Orari errati non rifiutati.');
  console.log('TEST OK: archivio, assistenti e validazione registrazione manuale verificati. Nessun dato modificato.');
}

/** Calcolo unico delle prestazioni non saldate: importi in centesimi.
 * Il forfait è compenso, non rimborso; le ore di accompagnamento sono solo informative.
 * Gli accompagnamenti storici incompleti non vengono liquidati automaticamente.
 */
function calcolaCompensoPrestazionePonteTest_(row,minutes,rate){
  if(!Number.isSafeInteger(minutes)||minutes<=0)throw new Error('Durata non valida.');
  const activity=String(row[8]||'').trim();
  const refund=denaroPonte_(row[10]),forfait=denaroPonte_(row[11]);
  let work=0;
  if(activity==='Accompagnamento'){
    if(!['Treno','Automobile','Autobus'].includes(String(row[9]||'').trim())||forfait<=0||row[10]===''||row[10]===null||row[10]===undefined)
      throw new Error('Accompagnamento: mezzo o forfait da verificare.');
  }else{
    if(!['Pulizie','Assistenza','Altro'].includes(activity)||!Number.isSafeInteger(rate)||rate<=0||forfait!==0)
      throw new Error('Servizio orario: tariffa o forfait da verificare.');
    work=Math.round(minutes*rate/60);
  }
  const total=work+forfait+refund;
  if(!Number.isSafeInteger(total)||total<=0||total>100000000)throw new Error('Importo non valido.');
  return {workCents:work,forfaitCents:forfait,refundCents:refund,totalCents:total};
}

/** Configurazione riservata al solo amministratore, applicata ai nuovi accompagnamenti. */
function impostaForfaitAccompagnamentoPonteTest_(p,email){
  if(!adminEmailConsentitaMulti_(PropertiesService.getScriptProperties(),String(email||'').trim().toLowerCase()))throw new Error('Accesso non autorizzato.');
  if(!p||Object.keys(p).sort().join(',')!=='cents,person'||!['sara','sonia'].includes(p.person)||
    !Number.isSafeInteger(p.cents)||p.cents<=0||p.cents>100000)throw new Error('Forfait non valido.');
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('Archivio occupato.');
  try{
    const sheets=schedeRegistrazioneAdminPonteTest_(),sh=sheets.people,n=sh.getLastRow();
    const rows=n>1?sh.getRange(2,1,n-1,6).getValues():[];
    const found=[];rows.forEach(function(r,i){if(String(r[0]).trim().toLowerCase()===p.person)found.push(i);});
    if(found.length!==1)throw new Error('Assistente non univoca.');
    const i=found[0],old=denaroPonte_(rows[i][5]);
    if(old!==p.cents){
      sh.getRange(i+2,6).setValue(p.cents/100);
      sheets.audit.appendRow([new Date(),'IMPOSTA_FORFAIT_TEST',String(email||'').trim().toLowerCase(),'amministratore',p.person,old+' -> '+p.cents+' centesimi']);
      SpreadsheetApp.flush();
    }
    return {test:true,person:p.person,forfaitCents:p.cents};
  }finally{lock.releaseLock();}
}
