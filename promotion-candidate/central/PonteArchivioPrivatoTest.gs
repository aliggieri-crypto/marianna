/**
 * Marianna — archivio privato PROD, servizio proprietario con richieste firmate.
 * INSTALLARE IN UN NUOVO PROGETTO STANDALONE, NON in quello pubblico.
 * App web: esegui come Me; accesso Chiunque (necessario al ponte).
 * Non pubblicare prima di configurare le proprietà private.
 * Ogni richiesta deve avere firma HMAC, data recente, nonce non riusato
 * e identità corrispondente a PORTAL_USER_EMAIL.
 * Le scritture sono autorizzate per ruolo e controllate lato server.
 */
const PONTE_PRIVATO_TEST = Object.freeze({
  sheets: {expenses:'Spese',shifts:'Prestazioni',people:'Persone'},
  maxAgeMs:120000,
  actions:['riepilogoSpese','turniDaVerificare','decidiTurnoTest','anteprimaPagamentoTest','confermaPagamentoTest','adminConfermaPagamentoTest','adminAggiornaStatoTest','elencoCategorieSpeseTest','registraSpesaTest','registraEntrataEsternaMariannaTest','registraSpostamentoMariannaTest','adminRegistraSpesaTest','budgetMensileTest','adminBudgetMensileTest','reportPrestazioniTest','adminReportPrestazioniTest','adminOpzioniRegistrazionePrestazioneTest','adminRegistraPrestazioneTest','opzioniRegistrazionePrestazioneTest','registraPrestazioneTest','adminImpostaForfaitTest','storicoPagamentiTest','adminStoricoPagamentiTest','adminMonteOreTest','monteOreTest','adminImpostaMonteOreTest','adminPressioneLeggiTest','adminPressioneSalvaTest','adminPressionePdfTest','pressioneLeggiTest','pressioneSalvaTest','pressionePdfTest','adminOperazioneArchivioTest','adminAuditLeggiTest','adminNotificheTest','notificheMariannaTest','auditLeggiTest','homeMariannaTest']
});

function doGet(){
  return ContentService.createTextOutput('Servizio privato. Nessun dato disponibile.')
    .setMimeType(ContentService.MimeType.TEXT);
}
function doPost(e){
  try{
    const req=JSON.parse(String(e&&e.postData&&e.postData.contents||''));
    // Separate service identity and key: staff never use the administrative bridge.
    if(req&&['staffRegistraPrestazioneTest','staffAnteprimaSegnalazioneTest','staffSalvaSegnalazioneTest'].includes(req.action)){
      const verified=verificaFirmaStaffCentraleTest_(req);
      archivioPonte_();
      const data=req.action==='staffRegistraPrestazioneTest'?registraPrestazioneManualePonteTest_(verified.payload,verified.person,'assistente'):
        req.action==='staffAnteprimaSegnalazioneTest'?anteprimaSegnalazioneCentraleTest_(verified.person,verified.payload):
        salvaSegnalazioneCentraleTest_(verified.person,verified.payload);
      return rispostaPonte_({ok:true,test:true,data,environment:'PROD'});
    }
    const p=verificaFirmaPonte_(req);
    archivioPonte_();
    let response;
    if(req.action==='adminNotificheTest')response=notifAdminActionTest_(p,req.email);
    else if(req.action==='notificheMariannaTest')response=notifMariannaActionTest_(p,req.email);
    else if(req.action==='homeMariannaTest')response=homeMariannaPonteTest_(p);
    else if(req.action==='adminAuditLeggiTest'||req.action==='auditLeggiTest')response=auditElencoTest_(p,req.action.startsWith('admin')?'admin':'marianna');
    else if(req.action==='adminOperazioneArchivioTest')response=eseguiArchivioAdminMultiTest_(p,req.email);
    else if(req.action==='riepilogoSpese')response=leggiSpesePonte_(p);
    else if(req.action==='turniDaVerificare')response=leggiTurniPonte_(p);
    else if(req.action==='decidiTurnoTest')response=decidiTurnoPonteTest_(p,req.email);
    else if(req.action==='anteprimaPagamentoTest')response=anteprimaPagamentoPonteTest_(p);
    else if(req.action==='storicoPagamentiTest'||req.action==='adminStoricoPagamentiTest')response=storicoPagamentiPonteTest_(p);
    else if(req.action==='adminMonteOreTest'||req.action==='monteOreTest')response=leggiMonteOrePonteTest_(p);
    else if(req.action==='adminPressioneLeggiTest'||req.action==='pressioneLeggiTest')response=pressioneLeggiPonteTest_(p);
    else if(req.action==='adminPressioneSalvaTest'||req.action==='pressioneSalvaTest')response=pressioneSalvaPonteTest_(p,req.action.startsWith('admin')?'admin':'marianna',req.email);
    else if(req.action==='adminPressionePdfTest'||req.action==='pressionePdfTest')response=pressionePdfPonteTest_(p);
    else if(req.action==='adminImpostaMonteOreTest')response=impostaMonteOrePonteTest_(p,req.email);
    else if(req.action==='confermaPagamentoTest')response=confermaPagamentoCentralePonteTest_(p,req.email,'marianna');
    else if(req.action==='adminConfermaPagamentoTest')response=confermaPagamentoCentralePonteTest_(p,req.email,'amministratore');
    else if(req.action==='adminAggiornaStatoTest')response=aggiornaStatoAdminCentralePonteTest_(p,req.email);
    else if(req.action==='elencoCategorieSpeseTest')response=elencoCategorieSpesePonteTest_();
    else if(req.action==='registraSpesaTest')response=registraSpesaPonteTest_(p,req.email,'marianna');
    else if(req.action==='registraEntrataEsternaMariannaTest')response=registraEntrataEsternaMariannaPonteTest_(p,req.email);
    else if(req.action==='registraSpostamentoMariannaTest')response=registraSpostamentoMariannaPonteTest_(p,req.email);
    else if(req.action==='adminRegistraSpesaTest')response=registraSpesaPonteTest_(p,req.email,'amministratore');
    else if(req.action==='budgetMensileTest'||req.action==='adminBudgetMensileTest')
      response=budgetMensilePonteTest_(p);
    else if(req.action==='reportPrestazioniTest'||req.action==='adminReportPrestazioniTest')
      response=generaReportPrestazioniPonteTest_(p);
    else if(req.action==='adminOpzioniRegistrazionePrestazioneTest')
      response=opzioniRegistrazionePrestazioneAdminPonteTest_();
    else if(req.action==='adminRegistraPrestazioneTest')
      response=registraPrestazioneAdminPonteTest_(p,req.email);
    else if(req.action==='opzioniRegistrazionePrestazioneTest')
      response=opzioniRegistrazionePrestazioneAdminPonteTest_();
    else if(req.action==='registraPrestazioneTest')
      response=registraPrestazioneMariannaPonteTest_(p,req.email);
    else if(req.action==='adminImpostaForfaitTest')
      response=impostaForfaitAccompagnamentoPonteTest_(p,req.email);
    else throw new Error('Operazione non disponibile.');
    return rispostaPonte_({ok:true,data:response,test:true,environment:'PROD'});
  }catch(err){
    // Do not log request content, identities or server error details.
    console.error('Richiesta al servizio privato rifiutata.');
    return rispostaPonte_({ok:false,error:'Richiesta non autorizzata o non valida.'});
  }
}
function rispostaPonte_(obj){
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
function verificaFirmaPonte_(req){
  if(!req||typeof req!=='object'||Array.isArray(req))
    throw new Error('Messaggio malformato.');
  const props=PropertiesService.getScriptProperties();
  if(props.getProperty('ENVIRONMENT')!=='PROD')throw Error('Ambiente operativo non configurato.');
  const secret=String(props.getProperty('BRIDGE_SECRET')||'');
  const adminAction=String(req.action||'').startsWith('admin');
  const expectedEmail=String(props.getProperty('PORTAL_USER_EMAIL')||'').trim().toLowerCase();
  const email=String(req.email||'').trim().toLowerCase();
  if(secret.length<64||!(adminAction?adminEmailConsentitaMulti_(props,email):expectedEmail&&email===expectedEmail))
    throw new Error('Configurazione o identità non valida.');
  if(req.version!==2||PONTE_PRIVATO_TEST.actions.indexOf(req.action)<0)
    throw new Error('Azione non consentita.');
  if(!Number.isSafeInteger(req.timestamp)||
    Math.abs(Date.now()-req.timestamp)>PONTE_PRIVATO_TEST.maxAgeMs)
    throw new Error('Data richiesta fuori finestra.');
  const nonce=String(req.nonce||'');
  if(!/^[a-f0-9-]{36}$/i.test(nonce))
    throw new Error('Nonce non valido.');
  const payload=req.data;
  if(!payload||typeof payload!=='object'||Array.isArray(payload))
    throw new Error('Dati richiesta non validi.');
  const body=JSON.stringify(payload);
  if(body.length>2000)throw new Error('Messaggio troppo grande.');
  const sig=String(req.signature||'');
  const signed='PROD\n'+String(req.timestamp)+'\n'+nonce+'\n'+email+'\n'+req.action+'\n'+body;
  const expected=Utilities.computeHmacSha256Signature(signed,secret).map(function(x){
    return ('0'+(x&255).toString(16)).slice(-2);
  }).join('');
  if(!/^[a-f0-9]{64}$/i.test(sig)||!confrontoHexPonte_(sig,expected))
    throw new Error('Firma non valida.');
  // Protezione contro il riutilizzo delle richieste firmate.
  const cache=CacheService.getScriptCache();
  const key='bridge_read_'+nonce;
  const nonceLock=LockService.getScriptLock();
  if(!nonceLock.tryLock(5000))throw new Error('Servizio occupato.');
  try{
    if(cache.get(key))throw new Error('Richiesta ripetuta.');
    cache.put(key,'1',180);
  }finally{nonceLock.releaseLock();}
  req.email=email;
  return payload;
}
function confrontoHexPonte_(a,b){
  if(a.length!==b.length)return false;
  let diff=0;
  for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
function archivioPonte_(){
  const props=PropertiesService.getScriptProperties();
  if(props.getProperty('ENVIRONMENT')!=='PROD')throw Error('Ambiente operativo non configurato.');
  const id=String(props.getProperty('SPREADSHEET_ID')||'');
  const expected=String(props.getProperty('PROD_ARCHIVE_ID')||'');
  if(!id||id!==expected||id==='1JFQe0cWCl1ZOqbFTdcpelgO_-AuzmrNX8tWEYgy4Ilo')throw Error('Archivio operativo non autorizzato.');
  const book=SpreadsheetApp.openById(id);
  if(book.getId()!==expected||book.getName()!=='Marianna – archivio operativo')throw Error('Archivio operativo non autorizzato.');
  return book;
}
function controlloDatePonte_(p){
  const from=String(p.from||''),to=String(p.to||'');
  const valid=function(s){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
    const a=s.split('-').map(Number),d=new Date(Date.UTC(a[0],a[1]-1,a[2]));
    return d.getUTCFullYear()===a[0]&&d.getUTCMonth()===a[1]-1&&d.getUTCDate()===a[2];
  };
  if(!valid(from)||!valid(to)||from>to)throw new Error('Periodo errato.');
  return {from:from,to:to};
}
function dataPonte_(v){
  if(v instanceof Date)return Utilities.formatDate(v,'Europe/Rome','yyyy-MM-dd');
  const s=String(v||'').trim();
  const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  return m?m[3]+'-'+m[2]+'-'+m[1]:s;
}
function denaroPonte_(v){
  const n=Number(String(v===undefined||v===null||v===''?0:v).replace(',','.'));
  if(!Number.isFinite(n)||n<0||n>1000000)throw new Error('Importo non valido.');
  return Math.round(n*100);
}
function leggiSpesePonte_(input){
  const d=controlloDatePonte_(input),book=archivioPonte_();
  const sheet=book.getSheetByName(PONTE_PRIVATO_TEST.sheets.expenses);
  if(!sheet)throw new Error('Scheda Spese assente.');
  const header=sheet.getRange(1,1,1,9).getDisplayValues()[0];
  if(header[0]!=='ID spesa'||header[2]!=='Data spesa'||header[5]!=='Importo (€)')
    throw new Error('Schema Spese errato.');
  const n=sheet.getLastRow(),raw=n>1?sheet.getRange(2,1,n-1,9).getValues():[];
  let expenseCents=0,paidCents=0;
  const entries=[];
  raw.forEach(function(r){
    const date=dataPonte_(r[2]);
    if(!String(r[0]||'').trim()||date<d.from||date>d.to)return;
    const cents=denaroPonte_(r[5]);expenseCents+=cents;
    entries.push({kind:'expense',date:date,category:String(r[3]||''),description:String(r[4]||''),
      cents:cents,source:String(r[8]||'Non specificato'),actor:auditRecordTest_(r[6],r[1])});
  });
  const external=leggiMovimentiEsterniTest_(book,true).filter(r=>r.date>=d.from&&r.date<=d.to);
  external.filter(r=>r.reimbursement).forEach(r=>{
    expenseCents+=r.cents;entries.push({kind:'expense',date:r.date,category:'Rimborso spesa anticipata',description:r.person+' · '+r.note,cents:r.cents,source:r.account,actor:auditRecordTest_(r.who,r.at)});
  });
  const pay=book.getSheetByName('Pagamenti');
  if(!pay)throw new Error('Scheda Pagamenti assente.');
  const head=pay.getRange(1,1,1,11).getDisplayValues()[0];
  if(head[0]!=='ID pagamento'||head[1]!=='Data pagamento'||head[2]!=='Persona'||
     head[6]!=='Totale liquidato (€)'||head[9]!=='Note'||head[10]!=='Fonte pagamento')
    throw new Error('Schema Pagamenti errato.');
  const last=pay.getLastRow(),rows=last>1?pay.getRange(2,1,last-1,11).getValues():[];
  const seen=new Set(),paidByPerson=new Map();
  rows.forEach(function(r){
    const id=String(r[0]||'').trim(),date=dataPonte_(r[1]);
    if(!id||date<d.from||date>d.to||String(r[9]||'').trim()!=='CONFERMATO_TEST')return;
    if(seen.has(id))throw new Error('ID pagamento duplicato: verificare archivio.');
    seen.add(id);
    const cents=denaroPonte_(r[6]);paidCents+=cents;
    const person=String(r[2]||'').trim()||'Non specificato';
    const key=person.toLocaleLowerCase('it-IT');
    const prev=paidByPerson.get(key)||{person:person,cents:0};
    prev.cents+=cents;paidByPerson.set(key,prev);
    entries.push({kind:'payment',date:date,category:'Compensi assistenti',description:person,
      cents:cents,source:String(r[10]||'Non specificato'),actor:auditRecordTest_(r[7],r[8]||r[1])});
  });
  external.filter(r=>r.rettifica&&r.direction==='Uscita').forEach(r=>{
    const key=r.person.toLocaleLowerCase('it-IT'),prev=paidByPerson.get(key)||{person:r.person,cents:0};
    prev.cents+=r.cents;paidByPerson.set(key,prev);paidCents+=r.cents;
    entries.push({kind:'payment',date:r.date,category:'Rettifica prestazione',description:r.person,cents:r.cents,source:r.account,actor:auditRecordTest_(r.who,r.at),rettifica:true});
  });
  const recovered=external.filter(r=>r.rettifica&&r.direction==='Entrata').reduce((n,r)=>n+r.cents,0);
  entries.sort(function(a,b){return b.date.localeCompare(a.date);});
  return {from:d.from,to:d.to,count:entries.length,expenseCents:expenseCents,paidCents:paidCents,
    ...(recovered?{adjustmentRecoveredCents:recovered}:{}),
    paidByPerson:Array.from(paidByPerson.values()).sort(function(a,b){return a.person.localeCompare(b.person,'it');}),
    totalCents:expenseCents+paidCents,entries:entries.slice(0,100),extra:Math.max(0,entries.length-100)};
}
/** Pending corrected shifts are for administrators only. Read narrow journal columns once per request.
 * Missing journal is allowed on the pre-migration baseline, but not after activation.
 */
function correzioniRiservateAdminTest_(book){
 const sh=book.getSheetByName('Registro correzioni prestazioni');
 if(!sh){
  if(PropertiesService.getScriptProperties().getProperty('SHIFT_CORRECTIONS_ENABLED_PROD')==='true')throw Error('Registro correzioni mancante.');
  return new Set();
 }
 const headers=['ID richiesta','ID prestazione','ID persona','Data e ora ISO','Azione','Impronta richiesta','Evento JSON'];
 if(sh.getLastColumn()!==headers.length||sh.getRange(1,1,1,headers.length).getDisplayValues()[0].some((v,i)=>v!==headers[i]))throw Error('Registro correzioni non conforme.');
 const n=sh.getLastRow();if(n>30001)throw Error('Registro correzioni troppo grande.');
 const rows=n>1?sh.getRange(2,1,n-1,5).getValues():[],seen=new Set(),ids=new Set();
 for(const r of rows){
  if(!r[0]||!r[1]||seen.has(String(r[0]))||!['sara','sonia'].includes(String(r[2]))||!['CORREGGI','SEGNALA','ESAMINA','RESPINGI','REGOLA'].includes(String(r[4])))throw Error('Registro correzioni incoerente.');
  seen.add(String(r[0]));
  if(r[4]==='CORREGGI')ids.add(String(r[1]));
 }
 return ids;
}
function leggiTurniPonte_(input){
  const d=controlloDatePonte_(input);
  const book=archivioPonte_(),sh=book.getSheetByName(PONTE_PRIVATO_TEST.sheets.shifts);
  if(!sh)throw new Error('Scheda Prestazioni assente.');
  const head=sh.getRange(1,1,1,22).getDisplayValues()[0];
  if(head[0]!=='ID prestazione'||head[2]!=='Data servizio'||head[14]!=='Stato verifica')
    throw new Error('Schema Prestazioni errato.');
  const n=sh.getLastRow(),raw=n>1?sh.getRange(2,1,n-1,22).getValues():[];
  const rates=tariffeSchedePrestazioni_(book),traceIndex=auditIndiceTest_(book),reserved=correzioniRiservateAdminTest_(book);
  const result=[];
  raw.forEach(function(r){
    const person=String(r[3]||'').trim().toLowerCase();
    const date=dataPonte_(r[2]);
    if((person!=='sara'&&person!=='sonia')||date<d.from||date>d.to)return;
    const time=function(v){return v instanceof Date?Utilities.formatDate(v,'Europe/Rome','HH:mm'):String(v||'')};
    result.push({id:String(r[0]),date:date,person:String(r[4]||''),
      start:time(r[5]),end:time(r[6]),status:String(r[14]||'In attesa'),
      paid:String(r[21]||''),activity:String(r[8]||''),note:String(r[19]||''),trace:auditPrestazioneTest_(r,traceIndex),adminOnly:reserved.has(String(r[0]))&&['In attesa','Da verificare'].includes(String(r[14]||'In attesa').trim()),
      compensation:dettaglioSchedaPrestazione_(r,time(r[5]),time(r[6]),rates.get(person)??null)});
  });
  result.sort(function(a,b){
    const clock=function(v){const m=/^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(v||'').trim());return m?m[1].padStart(2,'0')+':'+m[2]:'';};
    return b.date.localeCompare(a.date)||clock(b.start).localeCompare(clock(a.start))||clock(b.end).localeCompare(clock(a.end))||a.person.localeCompare(b.person,'it')||a.id.localeCompare(b.id);
  });
  return {from:d.from,to:d.to,count:result.length,entries:result.slice(0,100),
    extra:Math.max(0,result.length-100)};
}

/** Eseguire una sola volta nel progetto proprietario: crea segreto casuale.
 * Copiare BRIDGE_SECRET dal log privato una sola volta nel progetto identità.
 * Non pubblicare né inviare la chiave in chat.
 */
function inizializzaSegretoPonteTest_(){
  const props=PropertiesService.getScriptProperties();
  const id=props.getProperty('SPREADSHEET_ID');
  if(!id||!props.getProperty('PORTAL_USER_EMAIL'))
    throw new Error('Impostare SPREADSHEET_ID e PORTAL_USER_EMAIL prima di iniziare.');
  archivioPonte_();
  if(props.getProperty('BRIDGE_SECRET'))
    throw new Error('Segreto già creato: non rigenerare.');
  const secret=Utilities.getUuid().replace(/-/g,'')+
    Utilities.getUuid().replace(/-/g,'')+
    Utilities.getUuid().replace(/-/g,'');
  props.setProperty('BRIDGE_SECRET',secret);
  console.log('Segreto generato. Copialo esclusivamente nell’altro progetto Apps Script:');
  console.log(secret);
}

/**
 * Decisione nell'archivio di TEST.
 * Una sola decisione iniziale per ciascun turno; i turni saldati,
 * già approvati o rifiutati non sono modificabili.
 * Non usare come coordinatore di produzione mentre l'admin è
 * distribuito in un altro progetto con un diverso ScriptLock.
 */
function decidiTurnoPonteTest_(data,identity){
  const id=String(data.id||'').trim();
  const expected=String(data.expectedStatus||'').trim();
  const outcome=String(data.decision||'').trim();
  if(!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id)||
     !['In attesa','Da verificare'].includes(expected)||
     !['Approvato','Rifiutato'].includes(outcome))
    throw new Error('Dati della decisione non validi.');
  if(Object.keys(data).sort().join(',')!=='decision,expectedStatus,id')
    throw new Error('Parametri non ammessi.');

  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('Operazione occupata: riprovare.');
  try{
    const book=archivioPonte_();
    const sheet=book.getSheetByName(PONTE_PRIVATO_TEST.sheets.shifts);
    const audit=book.getSheetByName('Audit');
    const det=book.getSheetByName('Dettaglio saldi');
    if(!sheet||!audit||!det)throw new Error('Manca una scheda richiesta.');
    const header=sheet.getRange(1,1,1,22).getDisplayValues()[0];
    const expectedHeaders={0:'ID prestazione',3:'ID persona',14:'Stato verifica',
      17:'ID utente approvatore',18:'Data approvazione',20:'ID saldo',21:'Stato pagamento'};
    Object.keys(expectedHeaders).forEach(function(col){
      if(header[Number(col)]!==expectedHeaders[col])throw new Error('Schema turni cambiato.');
    });
    const ha=audit.getRange(1,1,1,6).getDisplayValues()[0];
    if(ha[0]!=='Data e ora'||ha[1]!=='Operazione'||
       ha[2]!=='Identità verificata'||ha[4]!=='ID oggetto')
      throw new Error('Schema storico cambiato.');
    if(det.getRange(1,2).getDisplayValue()!=='ID prestazione')
      throw new Error('Schema dettagli saldo cambiato.');
    const last=sheet.getLastRow();
    if(last<2)throw new Error('Turno non trovato.');
    const rows=sheet.getRange(2,1,last-1,22).getValues();
    const matching=[];
    rows.forEach(function(r,i){if(String(r[0]||'').trim()===id)
      matching.push({row:i+2,data:r});});
    if(matching.length!==1)throw new Error('Turno non trovato oppure duplicato.');
    const item=matching[0],r=item.data;
    if(correzioniRiservateAdminTest_(book).has(id))throw Error('Prestazione corretta: decisione riservata agli amministratori.');
    const person=String(r[3]||'').trim().toLowerCase();
    if(person!=='sara'&&person!=='sonia')
      throw new Error('Turno non autorizzato.');
    if(String(r[20]||'').trim()||
      !['','Non saldato'].includes(String(r[21]||'').trim()))
      throw new Error('Turno già pagato o bloccato.');
    if(det.getLastRow()>1){
      const ids=det.getRange(2,2,det.getLastRow()-1,1).getValues();
      if(ids.some(function(x){return String(x[0]||'').trim()===id;}))
        throw new Error('Turno già collegato a un pagamento.');
    }
    const current=String(r[14]||'In attesa').trim();
    if(current!==expected||!['In attesa','Da verificare'].includes(current))
      throw new Error('Lo stato del turno è cambiato: aggiorna la pagina.');
    const now=new Date();
    // In questo progetto una decisione scrive solo i campi O, R, S.
    sheet.getRange(item.row,15).setValue(outcome);
    sheet.getRange(item.row,18,1,2).setValues([[identity,now]]);
    SpreadsheetApp.flush();
    audit.appendRow([now,'MODIFICA_STATO_PRESTAZIONE',identity,'marianna',id,
      current+' → '+outcome+' (portale TEST)']);
    return {changed:true,id:id,status:outcome,test:true};
  }finally{lock.releaseLock();}
}

/**
 * Anteprima SOLA LETTURA di un pagamento, non registra movimenti.
 * Il prezzo viene ricalcolato dalla tariffa delle Persone, dalle ore
 * e dai rimborsi. I turni già associati a Dettaglio saldi sono esclusi.
 */
function anteprimaPagamentoPonteTest_(p){
  const period=controlloDatePonte_(p);
  const person=String(p.person||'').trim().toLowerCase();
  if(!['sara','sonia'].includes(person) ||
    Object.keys(p).sort().join(',')!=='from,person,to')
    throw new Error('Dati anteprima non validi.');
  const book=archivioPonte_();
  const people=book.getSheetByName('Persone');
  const shifts=book.getSheetByName('Prestazioni');
  const details=book.getSheetByName('Dettaglio saldi');
  const pays=book.getSheetByName('Pagamenti');
  if(!people||!shifts||!details||!pays)
    throw new Error('Schede di pagamento non trovate.');
  const h=people.getRange(1,1,1,8).getDisplayValues()[0];
  if(h[0]!=='ID persona'||h[1]!=='Nome'||h[3]!=='Tariffa oraria (€)')
    throw new Error('Schema Persone errato.');
  const ph=shifts.getRange(1,1,1,22).getDisplayValues()[0];
  if(ph[0]!=='ID prestazione'||ph[3]!=='ID persona'||ph[14]!=='Stato verifica'||
     ph[20]!=='ID saldo'||ph[21]!=='Stato pagamento')
    throw new Error('Schema Prestazioni errato.');
  if(details.getRange(1,2).getDisplayValue()!=='ID prestazione')
    throw new Error('Schema Dettaglio saldi errato.');
  const prs=people.getLastRow()>1?people.getRange(2,1,people.getLastRow()-1,8).getValues():[];
  const pRows=prs.filter(function(row){return String(row[0]||'').toLowerCase()===person;});
  if(pRows.length!==1||String(pRows[0][4]||'').toLowerCase()!=='sì')
    throw new Error('Persona non configurata o non attiva.');
  const rate=denaroPonte_(pRows[0][3]);
  const referenced=new Set(details.getLastRow()>1?
    details.getRange(2,2,details.getLastRow()-1,1).getValues()
      .map(function(r){return String(r[0]||'').trim();}):[]);
  const rows=shifts.getLastRow()>1?
    shifts.getRange(2,1,shifts.getLastRow()-1,22).getValues():[];
  const clock=function(v){
    if(v instanceof Date)return Utilities.formatDate(v,'Europe/Rome','HH:mm');
    const text=String(v||'').trim();
    const m=/^(\d{1,2}):(\d{2})$/.exec(text);
    return m?m[1].padStart(2,'0')+':'+m[2]:text;
  };
  const timeMinutes=function(t){
    const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(t);
    return m?Number(m[1])*60+Number(m[2]):null;
  };
  let cents=0,minutes=0;
  const items=[],excluded=[];
  rows.forEach(function(r){
    if(String(r[3]||'').trim().toLowerCase()!==person)return;
    const date=dataPonte_(r[2]);
    if(date<period.from||date>period.to)return;
    const id=String(r[0]||'').trim(),status=String(r[14]||'In attesa');
    const paid=String(r[21]||'').trim();
    if(status==='Annullato'){
      if(String(r[20]||'').trim()||referenced.has(id)||!['','Non saldato'].includes(paid))excluded.push({id:id,date:date,reason:'Annullamento con saldo da verificare'});
      return;
    }
    if(status!=='Approvato'){
      excluded.push({id:id,date:date,reason:'Non approvato ('+status+')'});
      return;
    }
    if(String(r[20]||'').trim()||paid==='Saldato'||referenced.has(id)){
      excluded.push({id:id,date:date,reason:'Già saldato'});
      return;
    }
    if(paid&&paid!=='Non saldato'){
      excluded.push({id:id,date:date,reason:'Stato pagamento da verificare'});
      return;
    }
    const start=clock(r[5]),end=clock(r[6]);
    const a=timeMinutes(start),b=timeMinutes(end);
    if(a===null||b===null||b<=a){
      excluded.push({id:id,date:date,reason:'Orari non validi'});
      return;
    }
    let calculation;
    try{calculation=calcolaCompensoPrestazionePonteTest_(r,b-a,rate);}
    catch(e){excluded.push({id:id,date:date,reason:'Compenso da verificare: '+String(e.message||e)});return;}
    const amount=calculation.totalCents;
    if(amount<=0||amount>100000000){
      excluded.push({id:id,date:date,reason:'Importo non valido'});
      return;
    }
    items.push({id:id,date:date,start:start,end:end,
      minutes:b-a,cents:amount,activity:String(r[8]),mezzo:String(r[9]||''),workCents:calculation.workCents,forfaitCents:calculation.forfaitCents,refundCents:calculation.refundCents});
    cents+=amount;minutes+=b-a;
  });
  const ids=items.map(function(x){return x.id;});
  if(new Set(ids).size!==ids.length)
    throw new Error('Identificativi dei turni duplicati.');
  return {person:person,name:String(pRows[0][1]||''),from:period.from,to:period.to,
    rateCents:rate,totalCents:cents,minutes:minutes,
    items:items,excluded:excluded,test:true,
    canConfirm:PropertiesService.getScriptProperties().getProperty('PAYMENTS_ENABLED_TEST')==='true'&&
      pays.getRange(1,11).getDisplayValue()==='Fonte pagamento'};
}

/** Tutte le modifiche allo stato admin passano dallo stesso ScriptLock
 * delle conferme dei pagamenti. Non è richiamabile come Marianna.
 */
function aggiornaStatoAdminCentralePonteTest_(p,email){
  if(!p||Object.keys(p).sort().join(',')!=='id,status')throw new Error('Dati non validi.');
  const id=String(p.id||''),status=String(p.status||'');
  if(!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id)||
    !['Approvato','Da verificare','Rifiutato'].includes(status))
    throw new Error('Aggiornamento non autorizzato.');
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('Archivio occupato.');
  try{
    const book=archivioPonte_(),sh=book.getSheetByName('Prestazioni'),
      details=book.getSheetByName('Dettaglio saldi'),audit=book.getSheetByName('Audit');
    if(!sh||!details||!audit)throw new Error('Schede non disponibili.');
    const h=sh.getRange(1,1,1,22).getDisplayValues()[0];
    if(h[0]!=='ID prestazione'||h[14]!=='Stato verifica'||
      h[20]!=='ID saldo'||h[21]!=='Stato pagamento')
      throw new Error('Schema turni non previsto.');
    const matches=[];
    const rows=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,22).getValues():[];
    rows.forEach(function(r,i){if(String(r[0])===id)matches.push({row:i+2,data:r});});
    if(matches.length!==1)throw new Error('Turno mancante o duplicato.');
    const current=matches[0].data;
    if(String(current[20]||'').trim()||
      !['','Non saldato'].includes(String(current[21]||'')))
      throw new Error('Turno già saldato o bloccato.');
    if(details.getLastRow()>1&&
      details.getRange(2,2,details.getLastRow()-1,1).getValues()
        .some(function(r){return String(r[0])===id;}))
      throw new Error('Turno già associato a un pagamento.');
    const previous=String(current[14]||'In attesa');
    if(!['In attesa','Approvato','Da verificare','Rifiutato'].includes(previous))
      throw new Error('Stato non riconosciuto.');
    if(previous===status)return {changed:false,status:status};
    const now=new Date();
    audit.appendRow([now,'MODIFICA_STATO_PRESTAZIONE',email,'amministratore',id,
      previous+' → '+status+' (servizio centrale TEST)']);
    sh.getRange(matches[0].row,15).setValue(status);
    sh.getRange(matches[0].row,18,1,2).setValues([[email,now]]);
    return {changed:true,status:status};
  }finally{lock.releaseLock();}
}

function denaroSchedaPrestazione_(v){return denaroPonte_(v);}
function calcoloSchedaPrestazione_(r,m,rate){return calcolaCompensoPrestazionePonteTest_(r,m,rate);}

function tariffeSchedePrestazioni_(book){
 const sh=book.getSheetByName('Persone');
 if(!sh)throw Error('Scheda Persone assente.');
 const h=sh.getRange(1,1,1,4).getDisplayValues()[0];
 if(h[0]!=='ID persona'||h[3]!=='Tariffa oraria (€)')throw Error('Schema tariffe non valido.');
 const n=sh.getLastRow(),rs=n>1?sh.getRange(2,1,n-1,4).getValues():[],rates=new Map();
 rs.forEach(r=>{const key=String(r[0]||'').trim().toLowerCase();if(!key)return;
 let rate=null;try{if(r[3]!==''&&r[3]!=null)rate=denaroSchedaPrestazione_(r[3]);}catch(e){}
 rates.set(key,rates.has(key)?null:rate);
 });
 return rates;
}
function dettaglioSchedaPrestazione_(row,start,end,rate){
 const time=s=>{const m=/^([01]\d|2[0-3]):([0-5]\d)(?::\d{2})?$/.exec(String(s));return m?+m[1]*60+ +m[2]:null;};
 const a=time(start),b=time(end),minutes=a!==null&&b!==null&&b>a?b-a:null;
 const paid=String(row[21]||'').trim()==='Saldato';
 const out={mezzo:String(row[9]||''),durationMinutes:minutes,rateCents:paid?null:rate,workCents:null,forfaitCents:null,refundCents:null,totalCents:null,breakdownValid:false,paid:paid};
 try{
  if(paid){
   if(row[12]===''||row[12]==null||row[13]===''||row[13]==null)throw Error('Storico incompleto');
   out.totalCents=denaroSchedaPrestazione_(row[13]);
   const w=denaroSchedaPrestazione_(row[12]),f=denaroSchedaPrestazione_(row[11]),r=denaroSchedaPrestazione_(row[10]);
   if(w+f+r!==out.totalCents)throw Error('Storico da verificare');
   out.workCents=w;out.forfaitCents=f;out.refundCents=r;
  }else{
   const v=calcoloSchedaPrestazione_(row,minutes,rate);
   Object.assign(out,v);
  }
  out.breakdownValid=true;
 }catch(e){}
 return out;
}


/** Storico di sola lettura: periodo riferito alla data effettiva del pagamento. */
function storicoPagamentiPonteTest_(p){
 if(!p||Object.keys(p).sort().join(',')!=='from,person,source,to'||!['all','sara','sonia'].includes(p.person)||!['all','Poste','Postepay','Contanti','unknown'].includes(p.source))throw Error('Filtri non validi.');
 const period=controlloDatePonte_(p),book=archivioPonte_();
 function read(name,headers){
  const sh=book.getSheetByName(name);if(!sh)throw Error('Scheda assente: '+name);
  const h=sh.getRange(1,1,1,headers.length).getDisplayValues()[0];
  if(headers.some((v,i)=>v!==null&&h[i]!==v))throw Error('Schema non valido: '+name);
  return sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,headers.length).getValues():[];
 }
 const pay=read('Pagamenti',['ID pagamento','Data pagamento','Persona','Periodo dal','Periodo al','Ore saldate','Totale liquidato (€)',null,null,'Note','Fonte pagamento']);
 const detail=read('Dettaglio saldi',['ID pagamento','ID prestazione','Compenso saldato (€)','Data associazione']);
 const shifts=read('Prestazioni',['ID prestazione',null,'Data servizio','ID persona',null,'Ora inizio','Ora fine',null,'Attività','Mezzo','Costo biglietti (€)','Forfait (€)','Compenso ore (€)','Totale (€)',null,null,null,null,null,null,'ID saldo','Stato pagamento']);
 const byId=new Map(),byPay=new Map(),usage=new Map();
 shifts.forEach(r=>{const id=String(r[0]);byId.set(id,byId.has(id)?null:r);});
 detail.forEach(r=>{const id=String(r[0]),sid=String(r[1]);if(!byPay.has(id))byPay.set(id,[]);byPay.get(id).push(r);usage.set(sid,(usage.get(sid)||0)+1);});
 const seen=new Set(),entries=[];
 pay.forEach(r=>{
  if(String(r[9]).trim()!=='CONFERMATO_TEST')return;
  const id=String(r[0]||'').trim(),date=dataPonte_(r[1]),person=String(r[2]||'').trim().toLowerCase();
  if(!['sara','sonia'].includes(person)||p.person!=='all'&&p.person!==person||date<period.from||date>period.to)return;
  if(!id||seen.has(id))throw Error('Identificativo pagamento duplicato o mancante.');seen.add(id);
  const source=['Poste','Postepay','Contanti'].includes(String(r[10]).trim())?String(r[10]).trim():'Non specificato';
  if(p.source!=='all'&&(p.source==='unknown'?source!=='Non specificato':source!==p.source))return;
  if(r[6]===''||r[6]==null)throw Error('Importo storico mancante.');
  const cents=denaroPonte_(r[6]);
  const ds=byPay.get(id)||[],items=[];
  let breakdownValid=ds.length>0;
  try{
   ds.forEach(d=>{
    const sid=String(d[1]),s=byId.get(sid);
    if(!s||usage.get(sid)!==1||String(s[20])!==id||String(s[21])!=='Saldato'||String(s[3]).trim().toLowerCase()!==person||s[12]===''||s[13]==='')throw Error('Dettaglio storico incompleto.');
    const w=denaroPonte_(s[12]),f=denaroPonte_(s[11]),refund=denaroPonte_(s[10]),total=denaroPonte_(d[2]);
    if(w+f+refund!==total||denaroPonte_(s[13])!==total)throw Error('Dettaglio storico incoerente.');
    const time=v=>v instanceof Date?Utilities.formatDate(v,'Europe/Rome','HH:mm'):String(v||'').trim();
    const mins=v=>{const m=/^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(v);return m?+m[1]*60+ +m[2]:null;};
    const start=time(s[5]),end=time(s[6]),a=mins(start),b=mins(end);
    if(a===null||b===null||b<=a)throw Error('Orari storici incompleti.');
    items.push({id:sid,date:dataPonte_(s[2]),activity:String(s[8]),mezzo:String(s[9]||''),start,end,minutes:b-a,workCents:w,forfaitCents:f,refundCents:refund,cents:total});
   });
   if(items.reduce((a,x)=>a+x.cents,0)!==cents)throw Error('Totale storico non riconciliato.');
  }catch(e){breakdownValid=false;}
  entries.push({id,date,person,name:person==='sara'?'Sara':'Sonia',source,from:dataPonte_(r[3]),to:dataPonte_(r[4]),cents,breakdownValid,actor:auditRecordTest_(r[7],r[8]||r[1]),items:breakdownValid?items:[]});
 });
 entries.sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
 if(entries.length>500)throw Error('Troppi pagamenti: riduci il periodo.');
 const regolamenti=storicoRegolamentiVisibiliTest_(notifRegistroPrestazioniTest_(book),p.person,period.from,period.to,p.source);
 return {test:true,person:p.person,source:p.source,from:period.from,to:period.to,entries,totalCents:entries.reduce((a,x)=>a+x.cents,0),...(regolamenti.entries.length?{regolamenti}:{})};
}


/** Diagnostica manuale dall'editor del ponte TEST. Non modifica il foglio e non stampa credenziali. */
function diagnosticaMonteOreTest_(){
  const props=PropertiesService.getScriptProperties();
  const email=String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase();
  const caller=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase();
  if(!email||caller!==email)throw new Error('Eseguire la diagnostica dall’editor come amministratore.');
  const result={versioneDiagnostica:'MONTE-1',letturaPresente:typeof leggiMonteOrePonteTest_==='function',
    scritturaPresente:typeof impostaMonteOrePonteTest_==='function',
    azioneLetturaPresente:PONTE_PRIVATO_TEST.actions.includes('adminMonteOreTest'),
    azioneScritturaPresente:PONTE_PRIVATO_TEST.actions.includes('adminImpostaMonteOreTest')};
  function erroreSicuro(e){
    return String(e&&e.message||e||'Errore sconosciuto')
      .replace(/https?:\/\/[^\s]+/gi,'[URL]')
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,'[email]')
      .replace(/[A-Za-z0-9_-]{30,}/g,'[omesso]').slice(0,350);
  }
  try{
    const book=archivioPonte_();
    result.archivioTest='OK';
    result.schedaMonteOrePresente=!!book.getSheetByName('Monte ore assistenti');
  }catch(e){result.archivioTest=erroreSicuro(e);}
  const data={person:'all',from:'2026-10-01',to:'2026-12-30'};
  if(result.letturaPresente){
    try{
      const r=leggiMonteOrePonteTest_(data);
      result.letturaDiretta=r&&r.test===true&&Array.isArray(r.people)&&r.people.length===2?'OK':'Risposta inattesa';
    }catch(e){result.letturaDiretta=erroreSicuro(e);}
  }
  try{
    const secret=String(props.getProperty('BRIDGE_SECRET')||'');
    if(secret.length<64)throw new Error('Configurazione firma non valida');
    const action='adminMonteOreTest',timestamp=Date.now(),nonce=Utilities.getUuid();
    const signed='PROD\n'+String(timestamp)+'\n'+nonce+'\n'+email+'\n'+action+'\n'+JSON.stringify(data);
    const signature=Utilities.computeHmacSha256Signature(signed,secret).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
    const req={version:2,email,action,data,timestamp,nonce,signature};
    const r=JSON.parse(doPost({postData:{contents:JSON.stringify(req)}}).getContent());
    result.richiestaFirmataLocale=r.ok===true&&r.test===true?'OK':'Rifiutata (vedere eventuale errore precedente nel log)';
  }catch(e){result.richiestaFirmataLocale=erroreSicuro(e);}
  console.log(JSON.stringify(result,null,2));
  return result;
}

function adminEmailValidaMulti_(email){return typeof email==='string'&&email.length<=254&&/^[A-Za-z0-9.!#$%&'*+/=?^_~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(email);}
function adminEmailConsentitaMulti_(props,email){
 const owner=String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase();
 const additional=String(props.getProperty('ADMIN_EXTRA_EMAILS')||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
 if(!adminEmailValidaMulti_(owner)||additional.length>20||additional.some(s=>!adminEmailValidaMulti_(s)))throw Error('Configurazione amministratori non valida.');
 return adminEmailValidaMulti_(email)&&(email===owner||additional.includes(email));
}


/** Tracciabilità TEST: soltanto dati già registrati, niente identificazioni presunte. */
// Execution-local lazy cache; never CacheService, never persisted across requests.
let auditIdentitaLocaleTest_;
function auditIdentitaConfigTest_(){
 if(auditIdentitaLocaleTest_)return auditIdentitaLocaleTest_;
 const props=PropertiesService.getScriptProperties();
 let names={};
 try{names=JSON.parse(props.getProperty('AUDIT_NAMES_TEST')||'{}');}catch(e){}
 auditIdentitaLocaleTest_={names,props,portalEmail:undefined};
 return auditIdentitaLocaleTest_;
}
function auditPortalEmailTest_(){
 const c=auditIdentitaConfigTest_();
 if(c.portalEmail===undefined)c.portalEmail=String(c.props.getProperty('PORTAL_USER_EMAIL')||'').trim().toLowerCase();
 return c.portalEmail;
}
function auditNomeTest_(identity){
 const s=String(identity||'').trim();if(!s)return 'Non disponibile';
 if(['sara','sonia'].includes(s.toLowerCase()))return s[0].toUpperCase()+s.slice(1).toLowerCase();
 try{const names=auditIdentitaConfigTest_().names,k=s.toLowerCase();if(Object.prototype.hasOwnProperty.call(names,k)&&typeof names[k]==='string'&&names[k].trim()&&names[k].length<=100)return names[k].trim();}catch(e){}
 return s;
}
function auditOraTest_(v){return v instanceof Date?Utilities.formatDate(v,'Europe/Rome','dd/MM/yyyy HH:mm:ss'):String(v||'').trim();}
function auditRigheTest_(book,name,cols){const sh=book.getSheetByName(name);if(!sh)return [];const n=sh.getLastRow();if(n>30001)throw Error('Archivio tracciabilità troppo grande.');return n>1?sh.getRange(2,1,n-1,cols).getValues():[];}
function auditRecordTest_(who,at){return {name:auditNomeTest_(who),at:auditOraTest_(at)};}
function auditIndiceTest_(book){
 const a=auditRigheTest_(book,'Audit',6),reg=new Map(),pay=new Map(),state=new Map();
 a.forEach(r=>{const op=String(r[1]),id=String(r[4]);if(op==='REGISTRA_PRESTAZIONE_TEST')reg.set(id,r);if(op==='MODIFICA_STATO_PRESTAZIONE')state.set(id,r);if(op==='CONFERMA_PAGAMENTO_TEST')pay.set(id,r);});
 const payments=new Map();auditRigheTest_(book,'Pagamenti',11).forEach(r=>{if(String(r[9])==='CONFERMATO_TEST')payments.set(String(r[0]),r);});
 return {reg,pay,state,payments};
}
function auditPrestazioneTest_(row,index){
 const id=String(row[0]),r=index.reg.get(id),st=index.state.get(id),p=index.payments.get(String(row[20])),pa=index.pay.get(String(row[20]));
 const own=String(row[16])==='Area personale'&&['sara','sonia'].includes(String(row[3]).toLowerCase());
 let registration=r?auditRecordTest_(r[2],r[0]):auditRecordTest_(own?row[4]:'',row[1]);
 // La vecchia versione multi-admin poteva attribuire registrazioni admin a Marianna.
 if(r&&String(r[3])==='amministratore'&&String(r[2]).trim().toLowerCase()===auditPortalEmailTest_())registration=auditRecordTest_('',r[0]);
 return {registration,decision:row[17]||st?auditRecordTest_(row[17]||(st&&st[2]),st&&String(st[2]).trim()===String(row[17]).trim()?st[0]:row[18]):null,payment:String(row[21])==='Saldato'?auditRecordTest_(p&&p[7]||pa&&pa[2],pa&&pa[0]||p&&p[8]||p&&p[1]):null};
}
function auditElencoTest_(p,role){
 if(!p||Object.keys(p).sort().join(',')!=='from,to')throw Error('Filtri non validi.');
 const period=controlloDatePonte_(p);if((Date.parse(period.to)-Date.parse(period.from))/86400000>366)throw Error('Seleziona al massimo un anno.');
 const book=archivioPonte_(),rows=auditRigheTest_(book,'Audit',6),entries=[],seen=new Set();
 const allowed=new Set(['REGISTRA_PRESTAZIONE_TEST','MODIFICA_STATO_PRESTAZIONE','CONFERMA_PAGAMENTO_TEST','REGISTRA_SPESA_TEST','REGISTRA_PRESSIONE_TEST','IMPOSTA_FORFAIT_TEST','IMPOSTA_MONTE_ORE_TEST']);
 const stamps=new Map(),days=new Map();
 function add(at,operation,who,actorRole,id,detail){
  if(role==='marianna'&&!allowed.has(operation))return;
  const key=at instanceof Date?at.getTime():null;
  let stamp,day;
  if(key!==null&&stamps.has(key)){stamp=stamps.get(key);day=days.get(key);}
  else{
   stamp=auditOraTest_(at);const m=/^(\d{2})\/(\d{2})\/(\d{4})/.exec(stamp);day=m?m[3]+'-'+m[2]+'-'+m[1]:stamp.slice(0,10);
   if(key!==null){stamps.set(key,stamp);days.set(key,day);}
  }
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<period.from||day>period.to)return;
  if(operation==='REGISTRA_PRESTAZIONE_TEST'&&actorRole==='amministratore'&&String(who).trim().toLowerCase()===auditPortalEmailTest_())who='';
  entries.push({at:stamp,day,operation,name:auditNomeTest_(who),role:String(actorRole||''),id:String(id||''),detail:String((typeof detail==='function'?detail():detail)||'')});
 }
 rows.forEach(r=>{seen.add(String(r[1])+'|'+String(r[4]));add(r[0],String(r[1]),r[2],String(r[3]),r[4],r[5]);});
 if(role==='marianna'){
  const history=storicoCorrezioniVisibileTest_(notifRegistroPrestazioniTest_(book),'marianna','').corrections;
  for(const h of history){
   const fmt=v=>v?[v.date,v.start+'–'+v.end,v.activity,v.mezzo,v.status].filter(Boolean).join(' · '):'Non disponibile';
   const day=Utilities.formatDate(new Date(h.at),'Europe/Rome','yyyy-MM-dd');
   if(day<period.from||day>period.to)continue;
   entries.push({at:auditOraTest_(new Date(h.at)),day,operation:'CORREZIONE_PRESTAZIONE_TEST',name:'Amministratore',role:'amministratore',id:h.id,
    detail:(h.person==='sara'?'Sara':'Sonia')+' · '+(h.operation==='ANNULLA'?'Annullamento':h.operation==='RETTIFICA'?'Rettifica':'Modifica')+' · Prima: '+fmt(h.before)+' · Dopo: '+fmt(h.after)+'. Nessuna nuova approvazione richiesta.'});
  }
 }

 // Le registrazioni dell'area personale hanno l'identità assistente già salvata nella riga.
 auditRigheTest_(book,'Prestazioni',22).forEach(r=>{if(String(r[16])==='Area personale'&&['sara','sonia'].includes(String(r[3]).toLowerCase())&&!seen.has('REGISTRA_PRESTAZIONE_TEST|'+r[0]))add(r[1],'REGISTRA_PRESTAZIONE_TEST',r[4],'assistente',r[0],()=>String(r[4])+' · '+dataPonte_(r[2])+' · '+String(r[8]));});
 auditRigheTest_(book,'Monte ore assistenti',5).forEach(r=>{if(r[0]&&r[1]&&r[3])add(r[3],'IMPOSTA_MONTE_ORE_TEST',r[4],'amministratore',String(r[0])+' '+dataPonte_(r[1]),()=>String(r[0])+' · '+Number(r[2])+' minuti settimanali · decorrenza '+dataPonte_(r[1]));});
 entries.sort((a,b)=>b.day.localeCompare(a.day)||b.at.localeCompare(a.at));
 return {test:true,from:period.from,to:period.to,total:entries.length,entries:entries.slice(0,200)};
}


/** Pagina iniziale di Marianna: solo lettura, nessuna nuova regola contabile.
 * Riepilogo dei lavori fino a oggi e di tutti gli importi approvati da pagare,
 * anche dei mesi precedenti. Nessun saldo bancario o dato patrimoniale.
 */
function homeDisponibilitaTest_(month,due,complete){
 if(!month||month.budgetBasis!=='planned'||!Number.isSafeInteger(month.budgetBaseCents)||month.budgetBaseCents<=0||!Number.isSafeInteger(month.outgoingCents)||month.outgoingCents<0||!Number.isSafeInteger(due)||due<0||!complete)return null;
 return {remaining:Math.max(0,month.budgetBaseCents-month.outgoingCents-due),over:Math.max(0,month.outgoingCents+due-month.budgetBaseCents)};
}
function homeMariannaPonteTest_(p){
 if(!p||Object.keys(p).length)throw Error('Parametri non validi.');
 const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd'),[y,m]=today.split('-').map(Number);
 const first=today.slice(0,7)+'-01',last=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10),previous=new Date(Date.UTC(y,m-2,1)).toISOString().slice(0,10);
 const book=archivioPonte_(),sh=book.getSheetByName('Prestazioni');
 if(!sh)throw Error('Archivio non disponibile.');
 const head=sh.getRange(1,1,1,22).getDisplayValues()[0];if(head[0]!=='ID prestazione'||head[3]!=='ID persona'||head[14]!=='Stato verifica'||head[20]!=='ID saldo'||head[21]!=='Stato pagamento')throw Error('Struttura prestazioni non valida.');
 const n=sh.getLastRow();if(n>30001)throw Error('Archivio troppo grande.');
 const rows=n>1?sh.getRange(2,1,n-1,22).getValues():[],rates=tariffeSchedePrestazioni_(book),index=auditIndiceTest_(book);
 const reserved=correzioniRiservateAdminTest_(book),pending=[],ids=new Set(),counts={sara:{accomp:0,accompPending:0,hourPending:0},sonia:{accomp:0,accompPending:0,hourPending:0}};let futurePending=0,futureApproved=0,anomalies=0,adminPending=0,earliest=today;
 const validDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
 const time=v=>v instanceof Date?Utilities.formatDate(v,'Europe/Rome','HH:mm'):String(v||'').trim();
 const refs=new Set(auditRigheTest_(book,'Dettaglio saldi',4).map(r=>String(r[1]||'').trim()));
 rows.forEach(r=>{
  if(!r.some(v=>v!==''&&v!=null))return;
  const person=String(r[3]||'').trim().toLowerCase(),date=dataPonte_(r[2]),id=String(r[0]||'').trim(),status=String(r[14]||'In attesa').trim(),paid=String(r[21]||'').trim();
  if(!['sara','sonia'].includes(person)||!validDate(date)||!id||ids.has(id)||!['In attesa','Da verificare','Approvato','Rifiutato','Annullato'].includes(status)||!['','Non saldato','Saldato'].includes(paid)){anomalies++;return;}ids.add(id);
  if(status==='Annullato'){
   if(paid==='Saldato'||String(r[20]||'').trim()||refs.has(id))anomalies++;
   return;
  }
  const linked=!!String(r[20]||'').trim()||refs.has(id);
  if(paid==='Saldato'||linked){const payId=String(r[20]||'').trim();if(paid!=='Saldato'||!payId||!refs.has(id)||!index.payments.has(payId)||status!=='Approvato')anomalies++;else if(date>=first&&date<=today&&String(r[8])==='Accompagnamento')counts[person].accomp++;return;}
  if(date>today){if(['In attesa','Da verificare'].includes(status)&&!reserved.has(id))futurePending++;if(status==='Approvato')futureApproved++;return;}
  if(date<earliest)earliest=date;
  const isPending=['In attesa','Da verificare'].includes(status),isAccomp=String(r[8])==='Accompagnamento';
  if(isAccomp&&date>=first&&status!=='Rifiutato')counts[person].accomp++;
  if(isPending&&reserved.has(id)){adminPending++;return;}
  if(isPending){if(isAccomp)counts[person].accompPending++;else counts[person].hourPending++;}
  if(!isPending)return;
  const start=time(r[5]),end=time(r[6]);
  pending.push({id,date,person:person==='sara'?'Sara':'Sonia',start,end,activity:String(r[8]||''),note:String(r[19]||''),status,paid,compensation:dettaglioSchedaPrestazione_(r,start,end,rates.get(person)??null),trace:auditPrestazioneTest_(r,index)});
 });
 pending.sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start)||a.id.localeCompare(b.id));
 const people=['sara','sonia'].map(person=>{
  try{const r=anteprimaPagamentoPonteTest_({person,from:earliest,to:today});
   const blocked=r.excluded.filter(x=>!String(x.reason).startsWith('Non approvato')&&x.reason!=='Già saldato').length;
   if(!Number.isSafeInteger(r.totalCents)||r.totalCents<0)throw Error('Importo non valido.');
   return {person,name:r.name,cents:r.totalCents,count:r.items.length,blocked,available:true,canConfirm:r.canConfirm===true};
  }catch(e){return {person,name:person==='sara'?'Sara':'Sonia',cents:null,count:null,blocked:null,available:false,canConfirm:false};}
 });
 const due=people.reduce((s,r)=>s+(r.cents||0),0),complete=anomalies===0&&people.every(r=>r.available&&r.blocked===0);
 let month=null,prior=null;
 try{const result=budgetMensilePonteTest_({from:previous,to:last});month=result.months.find(x=>x.month===first.slice(0,7))||null;prior=result.months.find(x=>x.month===previous.slice(0,7))||null;}catch(e){}
 return {test:true,today,from:earliest,to:today,month,prior,pendingCount:pending.length,pending:pending.slice(0,100),adminPending,futurePending,futureApproved,anomalies,people,due,complete,counts,available:homeDisponibilitaTest_(month,due,complete)};
}

/** Dedicated server-to-server staff scope. No token, email or admin action accepted. */
function verificaFirmaStaffCentraleTest_(req){
 const props=PropertiesService.getScriptProperties(),key=String(props.getProperty('STAFF_CENTRAL_SECRET_PROD')||'');
 if(props.getProperty('ENVIRONMENT')!=='PROD'||props.getProperty('STAFF_CENTRAL_WRITES_PROD')!=='true'||key.length<64||key===String(props.getProperty('BRIDGE_SECRET')||''))throw Error('Servizio personale non disponibile.');
 if(!req||Object.keys(req).sort().join(',')!=='action,data,nonce,person,signature,timestamp,version'||req.version!==2||!['staffRegistraPrestazioneTest','staffAnteprimaSegnalazioneTest','staffSalvaSegnalazioneTest'].includes(req.action)||
    !['sara','sonia'].includes(req.person)||!Number.isSafeInteger(req.timestamp)||Math.abs(Date.now()-req.timestamp)>120000||
    typeof req.nonce!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(req.nonce)||
    !req.data||typeof req.data!=='object'||Array.isArray(req.data)||req.data.person!==req.person||
    typeof req.signature!=='string'||!/^[0-9a-f]{64}$/.test(req.signature))throw Error('Richiesta personale non valida.');
 const body=JSON.stringify(req.data);if(body.length>2000)throw Error('Richiesta personale non valida.');
 const signed=['staff-central-v2-PROD',req.timestamp,req.nonce,req.person,req.action,body].join('\n');
 const expected=Utilities.computeHmacSha256Signature(signed,key).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
 if(!confrontoHexPonte_(req.signature,expected))throw Error('Firma personale non valida.');
 const cache=CacheService.getScriptCache(),nonceKey='bridge_staff_prod_'+req.nonce;
 const nonceLock=LockService.getScriptLock();if(!nonceLock.tryLock(5000))throw Error('Servizio occupato.');
 try{if(cache.get(nonceKey))throw Error('Richiesta ripetuta.');cache.put(nonceKey,'1',180);}finally{nonceLock.releaseLock();}
 return {person:req.person,payload:req.data};
}

function diagnosticaCollegamentoProd(){
  const props=PropertiesService.getScriptProperties();
  const email=String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase();
  if(!email||String(Session.getActiveUser().getEmail()||'').trim().toLowerCase()!==email||
      String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase()!==email)
    throw Error('Eseguire dall’editor del proprietario.');
  const result={};
  function prova(name,fn){
    try{fn();result[name]='OK';}
    catch(e){result[name]=String(e&&e.message||e).replace(/https?:\/\/[^\s]+/gi,'[URL]').replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,'[email]').replace(/[A-Za-z0-9_-]{30,}/g,'[omesso]').slice(0,200);}
  }
  const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
  const data={from:today.slice(0,7)+'-01',to:today};
  prova('archivio',()=>archivioPonte_());
  prova('budgetDiretto',()=>{const r=budgetMensilePonteTest_(data);if(!r||!Array.isArray(r.months))throw Error('Risposta inattesa');});
  prova('opzioniPrestazioni',()=>{const r=opzioniRegistrazionePrestazioneAdminPonteTest_();if(!r||!r.people||!r.people.length)throw Error('Nessuna assistente attiva');});
  prova('firmaLocale',()=>{
    const action='adminBudgetMensileTest',timestamp=Date.now(),nonce=Utilities.getUuid(),secret=String(props.getProperty('BRIDGE_SECRET')||'');
    const signed='PROD\n'+timestamp+'\n'+nonce+'\n'+email+'\n'+action+'\n'+JSON.stringify(data);
    const signature=Utilities.computeHmacSha256Signature(signed,secret).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
    verificaFirmaPonte_({version:2,email,action,data,timestamp,nonce,signature});
  });
  console.log(JSON.stringify(result));
  return result;
}
