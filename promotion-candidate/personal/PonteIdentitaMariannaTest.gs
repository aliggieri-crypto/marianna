/**
 * Marianna — portale identità di TEST, senza accesso diretto allo spreadsheet.
 * Apps Script separato: Esegui come «Utente che accede all'app web».
 * Non installare insieme a MariannaPortalTest.gs (vecchio prototipo),
 * che contiene un proprio doGet e accesso diretto ai fogli.
 *
 * Proprietà riservate del progetto:
 *  PORTAL_USER_EMAIL, BRIDGE_SECRET, BRIDGE_URL
 * Non usare come esecutore «Me».
 */
function doGet(){
  verificaIdentitaPonte_();
  const output=HtmlService.createHtmlOutputFromFile('PonteMarianna').addMetaTag('viewport','width=device-width, initial-scale=1');
  try{output.setTitle('Gestionale Marianna - Marianna');}catch(e){}
  try{output.setFaviconUrl('https://raw.githubusercontent.com/aliggieri-crypto/marianna/4a5a69b6531ce7a6ea6b129546c0225ebf4dee62/assets/favicon-prod.png');}catch(e){console.warn('Favicon non disponibile.');}
  return output;
}
function verificaIdentitaPonte_(){
  const props=PropertiesService.getScriptProperties();
  if(props.getProperty('ENVIRONMENT')!=='PROD')throw Error('Ambiente operativo non configurato.');
  const expected=String(props.getProperty('PORTAL_USER_EMAIL')||'').trim().toLowerCase();
  const current=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase();
  if(!expected||!current||current!==expected)
    throw new Error('Accesso non autorizzato: seleziona l’account Google di Marianna.');
  return current;
}
function leggiDatiMariannaPonteTest(kind,from,to){
  const email=verificaIdentitaPonte_();
  const map={spese:'riepilogoSpese',turni:'turniDaVerificare',budget:'budgetMensileTest'};
  if(!Object.prototype.hasOwnProperty.call(map,kind))
    throw new Error('Operazione non autorizzata.');
  const valid=function(s){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
    const a=s.split('-').map(Number),d=new Date(Date.UTC(a[0],a[1]-1,a[2]));
    return d.getUTCFullYear()===a[0]&&d.getUTCMonth()===a[1]-1&&d.getUTCDate()===a[2];
  };
  if(!valid(from)||!valid(to)||from>to)throw new Error('Periodo non valido.');
  const props=PropertiesService.getScriptProperties();
  const url=String(props.getProperty('BRIDGE_URL')||'').trim();
  const secret=String(props.getProperty('BRIDGE_SECRET')||'');
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||
     secret.length<64)throw new Error('Servizio privato non configurato.');
  const timestamp=Date.now(),nonce=Utilities.getUuid(),action=map[kind];
  const data={from:from,to:to};
  const signed='PROD\n'+String(timestamp)+'\n'+nonce+'\n'+email+'\n'+action+'\n'+JSON.stringify(data);
  const signature=Utilities.computeHmacSha256Signature(signed,secret).map(function(x){
    return ('0'+(x&255).toString(16)).slice(-2);
  }).join('');
  const response=UrlFetchApp.fetch(url,{
    method:'post',contentType:'application/json',muteHttpExceptions:true,
    payload:JSON.stringify({version:2,email:email,action:action,data:data,
      timestamp:timestamp,nonce:nonce,signature:signature}),
    followRedirects:true
  });
  if(response.getResponseCode()!==200)
    throw new Error('Il servizio dati non è raggiungibile.');
  let obj;
  try{obj=JSON.parse(response.getContentText())}
  catch(e){throw new Error('Risposta del servizio dati non valida.')}
  if(!obj||obj.ok!==true||obj.environment!=='PROD'||obj.test!==true)
    throw new Error('Accesso ai dati negato dal servizio privato.');
  return obj.data;
}

/**
 * Conferma iniziale di un turno nell'archivio fittizio.
 * L'utente viene riverificato server-side a ogni invocazione.
 */
function decidiTurnoMariannaPonteTest(id,expectedStatus,decision){
  const email=verificaIdentitaPonte_();
  const data={id:String(id||''),expectedStatus:String(expectedStatus||''),
    decision:String(decision||'')};
  if(!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(data.id)||
    !['In attesa','Da verificare'].includes(data.expectedStatus)||
    !['Approvato','Rifiutato'].includes(data.decision))
    throw new Error('Scelta non valida.');
  const props=PropertiesService.getScriptProperties();
  const url=String(props.getProperty('BRIDGE_URL')||'').trim();
  const secret=String(props.getProperty('BRIDGE_SECRET')||'');
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||
     secret.length<64)throw new Error('Servizio privato non configurato.');
  const timestamp=Date.now(),nonce=Utilities.getUuid(),action='decidiTurnoTest';
  const signed='PROD\n'+String(timestamp)+'\n'+nonce+'\n'+email+'\n'+action+'\n'+JSON.stringify(data);
  const signature=Utilities.computeHmacSha256Signature(signed,secret).map(function(x){
    return ('0'+(x&255).toString(16)).slice(-2);
  }).join('');
  const response=UrlFetchApp.fetch(url,{
    method:'post',contentType:'application/json',muteHttpExceptions:true,
    payload:JSON.stringify({version:2,email:email,action:action,data:data,
      timestamp:timestamp,nonce:nonce,signature:signature}),followRedirects:true
  });
  if(response.getResponseCode()!==200)
    throw new Error('Il servizio dati non è raggiungibile.');
  let obj;
  try{obj=JSON.parse(response.getContentText())}
  catch(e){throw new Error('Risposta del servizio dati non valida.')}
  if(!obj||obj.ok!==true||obj.environment!=='PROD'||obj.test!==true)
    throw new Error('Operazione rifiutata. Ricarica i turni e verifica lo stato.');
  return obj.data;
}

/** Anteprima dei pagamenti di prova. Non registra né modifica pagamenti. */
function anteprimaPagamentoMariannaPonteTest(person,from,to){
  const email=verificaIdentitaPonte_();
  const data={person:String(person||''),from:String(from||''),to:String(to||'')};
  if(!['sara','sonia'].includes(data.person)||
    !/^\d{4}-\d{2}-\d{2}$/.test(data.from)||
    !/^\d{4}-\d{2}-\d{2}$/.test(data.to)||data.from>data.to)
    throw new Error('Dati di pagamento non validi.');
  const props=PropertiesService.getScriptProperties();
  const url=String(props.getProperty('BRIDGE_URL')||'').trim();
  const secret=String(props.getProperty('BRIDGE_SECRET')||'');
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||
    secret.length<64)throw new Error('Servizio privato non configurato.');
  const timestamp=Date.now(),nonce=Utilities.getUuid(),action='anteprimaPagamentoTest';
  const signed='PROD\n'+String(timestamp)+'\n'+nonce+'\n'+email+'\n'+action+'\n'+JSON.stringify(data);
  const signature=Utilities.computeHmacSha256Signature(signed,secret).map(function(x){
    return ('0'+(x&255).toString(16)).slice(-2);
  }).join('');
  const response=UrlFetchApp.fetch(url,{
    method:'post',contentType:'application/json',muteHttpExceptions:true,
    payload:JSON.stringify({version:2,email:email,action:action,data:data,
      timestamp:timestamp,nonce:nonce,signature:signature}),followRedirects:true
  });
  if(response.getResponseCode()!==200)
    throw new Error('Il servizio dati non è raggiungibile.');
  let obj;
  try{obj=JSON.parse(response.getContentText())}
  catch(e){throw new Error('Risposta del servizio dati non valida.')}
  if(!obj||obj.ok!==true||obj.environment!=='PROD'||obj.test!==true||!obj.data||typeof obj.data.canConfirm!=='boolean')
    throw new Error('Anteprima non disponibile. Riprova.');
  return obj.data;
}

/**
 * Conferma contabile TEST: l'account Google viene riverificato.
 * Il servizio centrale ricalcola il totale e controlla i turni sotto lock.
 * Un requestId stabile impedisce ripetizioni dopo timeout.
 */
function confermaPagamentoMariannaPonteTest(requestId,person,from,to,ids,cents,source,paymentDate){
  const email=verificaIdentitaPonte_();
  const data={
    requestId:String(requestId||''),person:String(person||''),
    from:String(from||''),to:String(to||''),ids:ids,
    expectedCents:Number(cents),source:String(source||''),paymentDate:String(paymentDate||'')
  };
  if(!/^mpay-[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(data.requestId)||
     !['sara','sonia'].includes(data.person)||
     !['Postepay','Contanti'].includes(data.source)||
     !/^\d{4}-\d{2}-\d{2}$/.test(data.paymentDate)||
     !/^\d{4}-\d{2}-\d{2}$/.test(data.from)||
     !/^\d{4}-\d{2}-\d{2}$/.test(data.to)||
     data.from>data.to||
     !Array.isArray(data.ids)||data.ids.length<1||data.ids.length>40||
     !Number.isSafeInteger(data.expectedCents)||data.expectedCents<=0)
    throw new Error('Dati pagamento non validi.');
  const props=PropertiesService.getScriptProperties();
  const url=String(props.getProperty('BRIDGE_URL')||'').trim();
  const secret=String(props.getProperty('BRIDGE_SECRET')||'');
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||
     secret.length<64)throw new Error('Servizio privato non configurato.');
  const timestamp=Date.now(),nonce=Utilities.getUuid(),action='confermaPagamentoTest';
  const signed='PROD\n'+String(timestamp)+'\n'+nonce+'\n'+email+'\n'+action+'\n'+JSON.stringify(data);
  const signature=Utilities.computeHmacSha256Signature(signed,secret).map(function(x){
    return ('0'+(x&255).toString(16)).slice(-2);
  }).join('');
  const response=UrlFetchApp.fetch(url,{
    method:'post',contentType:'application/json',muteHttpExceptions:true,
    payload:JSON.stringify({version:2,email:email,action:action,data:data,
      timestamp:timestamp,nonce:nonce,signature:signature}),followRedirects:true
  });
  if(response.getResponseCode()!==200)
    throw new Error('Servizio pagamenti non raggiungibile. Controllare lo storico prima di riprovare.');
  let obj;
  try{obj=JSON.parse(response.getContentText())}
  catch(e){throw new Error('Risposta servizio pagamenti non valida.');}
  if(!obj||obj.ok!==true||obj.environment!=='PROD'||obj.test!==true)
    throw new Error('Pagamento non confermato. Verificare lo storico prima di riprovare.');
  return obj.data;
}

/** Comunicazione firmata per le operazioni Spese. */
function chiamaSpeseMariannaPonteTest_(action,data){
  const email=verificaIdentitaPonte_();
  const registration=['opzioniRegistrazionePrestazioneTest','registraPrestazioneTest'].includes(action);
  if(!['elencoCategorieSpeseTest','registraSpesaTest','registraEntrataEsternaMariannaTest','registraSpostamentoMariannaTest','notificheMariannaTest','opzioniRegistrazionePrestazioneTest','registraPrestazioneTest'].includes(action))
    throw new Error('Operazione non autorizzata.');
  const props=PropertiesService.getScriptProperties();
  const url=String(props.getProperty('BRIDGE_URL')||'').trim();
  const key=String(props.getProperty('BRIDGE_SECRET')||'');
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||
     key.length<64)throw new Error('Servizio privato non configurato.');
  const timestamp=Date.now(),nonce=Utilities.getUuid();
  const signed='PROD\n'+String(timestamp)+'\n'+nonce+'\n'+email+'\n'+action+'\n'+JSON.stringify(data);
  const signature=Utilities.computeHmacSha256Signature(signed,key).map(function(x){
    return ('0'+(x&255).toString(16)).slice(-2);
  }).join('');
  const response=UrlFetchApp.fetch(url,{
    method:'post',contentType:'application/json',muteHttpExceptions:true,
    payload:JSON.stringify({version:2,email:email,action:action,data:data,
      timestamp:timestamp,nonce:nonce,signature:signature}),followRedirects:true
  });
  if(response.getResponseCode()!==200)
    throw new Error(registration?'Servizio prestazioni non raggiungibile.':'Servizio spese non raggiungibile.');
  let obj;
  try{obj=JSON.parse(response.getContentText());}
  catch(e){throw new Error(registration?'Risposta servizio prestazioni non valida.':'Risposta servizio spese non valida.');}
  if(!obj||obj.ok!==true||obj.environment!=='PROD'||obj.test!==true||!obj.data)
    throw new Error(registration?'Registrazione non autorizzata o non conclusa. Verifica le prestazioni prima di riprovare.':'Operazione spese non autorizzata o non conclusa. Verifica prima di riprovare.');
  return obj.data;
}
function categorieSpeseMariannaPonteTest(){
  return chiamaSpeseMariannaPonteTest_('elencoCategorieSpeseTest',{});
}
/**
 * Salvataggio solo in archivio TEST; tutti i valori vengono ricontrollati
 * dal ponte proprietario, che rifiuta la scrittura se disabilitata.
 */
function registraSpesaMariannaPonteTest(requestId,date,categoryId,description,amountCents,notes,source){
  verificaIdentitaPonte_();
  const data={requestId:String(requestId||''),date:String(date||''),
    categoryId:String(categoryId||''),description:String(description||'').trim(),
    amountCents:Number(amountCents),notes:String(notes||'').trim(),source:String(source||'')};
  if(!/^mexp-[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(data.requestId)||
    !/^\d{4}-\d{2}-\d{2}$/.test(data.date)||
    !data.categoryId||data.categoryId.length>100||
    !data.description||data.description.length>180||data.notes.length>400||
    !Number.isSafeInteger(data.amountCents)||data.amountCents<=0||
    data.amountCents>100000000||!['Postepay','Contanti'].includes(data.source))
    throw new Error('Compila correttamente tutti i campi della spesa.');
  return chiamaSpeseMariannaPonteTest_('registraSpesaTest',data);
}

/** Registrazione manuale nell'archivio TEST: identità verificata e controllo centrale. */
function opzioniRegistrazionePrestazioneMariannaTest(){
  const result=chiamaSpeseMariannaPonteTest_('opzioniRegistrazionePrestazioneTest',{});
  if(result.test!==true||!Array.isArray(result.people)||
     !result.people.every(function(p){return p&&['sara','sonia'].includes(p.id)&&
       typeof p.name==='string'&&Number.isSafeInteger(p.forfaitCents)&&p.forfaitCents>=0;}))
    throw new Error('Elenco assistenti non valido.');
  return result;
}
function registraPrestazioneMariannaTest(id,person,date,start,end,activity,ticketCents,withForfait,notes,mezzo){
  verificaIdentitaPonte_();
  const data={id:String(id||''),person:String(person||''),date:String(date||''),
    start:String(start||''),end:String(end||''),activity:String(activity||''),
    ticketCents:ticketCents,withForfait:withForfait,notes:String(notes||'').trim(),mezzo:String(mezzo||'')};
  const clock=/^([01]\d|2[0-3]):[0-5]\d$/;
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(data.id)||
     !['sara','sonia'].includes(data.person)||!/^\d{4}-\d{2}-\d{2}$/.test(data.date)||
     !clock.test(data.start)||!clock.test(data.end)||data.start>=data.end||
     !['Pulizie','Assistenza','Accompagnamento','Altro'].includes(data.activity)||
     !Number.isSafeInteger(data.ticketCents)||data.ticketCents<0||data.ticketCents>100000||
     typeof data.withForfait!=='boolean'||(data.activity==='Accompagnamento'?(!data.withForfait||!['Treno','Autobus','Automobile'].includes(data.mezzo)):(data.withForfait||!!data.mezzo||data.ticketCents!==0))||
     data.notes.length>160)
    throw new Error('Controlla assistente, data, orari, attività e rimborsi.');
  const result=chiamaSpeseMariannaPonteTest_('registraPrestazioneTest',data);
  if(result.test!==true)throw new Error('Risposta registrazione non valida.');
  if(result.conflict===true)return {test:true,conflict:true,message:String(result.message||'Prestazione già presente o sovrapposta. Nessuna nuova registrazione.')};
  if(result.id!==data.id||typeof result.duplicate!=='boolean')
    throw new Error('Registrazione non verificata. Controlla l’elenco prima di riprovare.');
  return result;
}

function chiamaStoricoMariannaPonteTest_(data){
  const email=verificaIdentitaPonte_();
  const action='storicoPagamentiTest';
  const props=PropertiesService.getScriptProperties();
  const url=String(props.getProperty('BRIDGE_URL')||'').trim();
  const key=String(props.getProperty('BRIDGE_SECRET')||'');
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||
     key.length<64)throw new Error('Servizio privato non configurato.');
  const timestamp=Date.now(),nonce=Utilities.getUuid();
  const signed='PROD\n'+String(timestamp)+'\n'+nonce+'\n'+email+'\n'+action+'\n'+JSON.stringify(data);
  const signature=Utilities.computeHmacSha256Signature(signed,key).map(function(x){
    return ('0'+(x&255).toString(16)).slice(-2);
  }).join('');
  const response=UrlFetchApp.fetch(url,{
    method:'post',contentType:'application/json',muteHttpExceptions:true,
    payload:JSON.stringify({version:2,email:email,action:action,data:data,
      timestamp:timestamp,nonce:nonce,signature:signature}),followRedirects:true
  });
  if(response.getResponseCode()!==200)
    throw new Error('Storico pagamenti non disponibile. Riprova.');
  let obj;
  try{obj=JSON.parse(response.getContentText());}
  catch(e){throw new Error('Storico pagamenti non disponibile. Riprova.');}
  if(!obj||obj.ok!==true||obj.environment!=='PROD'||obj.test!==true||!obj.data)
    throw new Error('Storico pagamenti non disponibile. Riprova.');
  return obj.data;
}

function storicoPagamentiMariannaTest(person,from,to,source){return chiamaStoricoMariannaPonteTest_({person:String(person),from:String(from),to:String(to),source:String(source)});}

function chiamaReportMariannaPonteTest_(data){
  const email=verificaIdentitaPonte_();
  const action='reportPrestazioniTest';
  const props=PropertiesService.getScriptProperties();
  const url=String(props.getProperty('BRIDGE_URL')||'').trim();
  const key=String(props.getProperty('BRIDGE_SECRET')||'');
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||
     key.length<64)throw new Error('Servizio privato non configurato.');
  const timestamp=Date.now(),nonce=Utilities.getUuid();
  const signed='PROD\n'+String(timestamp)+'\n'+nonce+'\n'+email+'\n'+action+'\n'+JSON.stringify(data);
  const signature=Utilities.computeHmacSha256Signature(signed,key).map(function(x){
    return ('0'+(x&255).toString(16)).slice(-2);
  }).join('');
  const response=UrlFetchApp.fetch(url,{
    method:'post',contentType:'application/json',muteHttpExceptions:true,
    payload:JSON.stringify({version:2,email:email,action:action,data:data,
      timestamp:timestamp,nonce:nonce,signature:signature}),followRedirects:true
  });
  if(response.getResponseCode()!==200)
    throw new Error('Report non disponibile. Riprova.');
  let obj;
  try{obj=JSON.parse(response.getContentText());}
  catch(e){throw new Error('Report non disponibile. Riprova.');}
  if(!obj||obj.ok!==true||obj.environment!=='PROD'||obj.test!==true||!obj.data)
    throw new Error('Report non disponibile. Riprova.');
  return obj.data;
}

function generaReportMariannaTest(person,from,to,filter){
  verificaIdentitaPonte_();
  person=String(person||'');from=String(from||'');to=String(to||'');filter=String(filter||'all');
  if(!['sara','sonia'].includes(person)||!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||
    from>to||(Date.parse(to)-Date.parse(from))/86400000>366||
    !['all','approved','pending','paid','unpaid','rejected'].includes(filter))
    throw new Error('Seleziona assistente, periodo (massimo un anno) e stato validi.');
  const report=chiamaReportMariannaPonteTest_({person:person,from:from,to:to,filter:filter});
  const filename='Prestazioni_'+(person==='sara'?'Sara':'Sonia')+'_'+from+'_'+to+'.pdf';
  if(!report||report.test!==true||report.person!==person||report.filename!==filename||
    report.mimeType!=='application/pdf'||typeof report.base64!=='string'||
    !report.base64.startsWith('JVBERi0')||report.base64.length>10666668||
    !Number.isSafeInteger(report.count)||report.count<0||report.count>500)
    throw new Error('Risposta PDF non valida.');
  return mailReportAutorizza_(Object.assign({},report,{recipient:recapitiReportMariannaTest_(person)}),'prestazioni:'+person+':'+verificaIdentitaPonte_());
}

function recapitiReportMariannaTest_(person){
  if(!['sara','sonia'].includes(person))throw new Error('Assistente non valida.');
  const props=PropertiesService.getScriptProperties(),prefix='REPORT_'+person.toUpperCase();
  const rawPhone=String(props.getProperty(prefix+'_WHATSAPP')||'').trim();
  const phone=rawPhone.replace(/[\s().-]/g,'').replace(/^\+/,'');
  const email=String(props.getProperty(prefix+'_EMAIL')||'').trim();
  return {person:person,
    phone:/^[1-9]\d{6,14}$/.test(phone)?phone:'',
    email:/^[A-Za-z0-9.!#$%&'*+/=?^_~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(email)&&email.length<=254?email:''};
}

function chiamaMonteOreMariannaPonteTest_(data){
  const email=verificaIdentitaPonte_();
  const action='monteOreTest';
  const props=PropertiesService.getScriptProperties();
  const url=String(props.getProperty('BRIDGE_URL')||'').trim();
  const key=String(props.getProperty('BRIDGE_SECRET')||'');
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||
     key.length<64)throw new Error('Servizio privato non configurato.');
  const timestamp=Date.now(),nonce=Utilities.getUuid();
  const signed='PROD\n'+String(timestamp)+'\n'+nonce+'\n'+email+'\n'+action+'\n'+JSON.stringify(data);
  const signature=Utilities.computeHmacSha256Signature(signed,key).map(function(x){
    return ('0'+(x&255).toString(16)).slice(-2);
  }).join('');
  const response=UrlFetchApp.fetch(url,{
    method:'post',contentType:'application/json',muteHttpExceptions:true,
    payload:JSON.stringify({version:2,email:email,action:action,data:data,
      timestamp:timestamp,nonce:nonce,signature:signature}),followRedirects:true
  });
  if(response.getResponseCode()!==200)
    throw new Error('Monte ore non disponibile. Riprova.');
  let obj;
  try{obj=JSON.parse(response.getContentText());}
  catch(e){throw new Error('Monte ore non disponibile. Riprova.');}
  if(!obj||obj.ok!==true||obj.environment!=='PROD'||obj.test!==true||!obj.data)
    throw new Error('Monte ore non disponibile. Riprova.');
  return obj.data;
}

function monteOreMariannaTest(person,from,to){return chiamaMonteOreMariannaPonteTest_({person,from,to});}

function chiamaPressioneMariannaPonteTest_(action,data){
  const email=verificaIdentitaPonte_();
  if(!['pressioneLeggiTest','pressioneSalvaTest','pressionePdfTest','auditLeggiTest','homeMariannaTest'].includes(action))throw Error('Operazione non consentita.');
  const props=PropertiesService.getScriptProperties();
  const url=String(props.getProperty('BRIDGE_URL')||'').trim();
  const key=String(props.getProperty('BRIDGE_SECRET')||'');
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||
     key.length<64)throw new Error('Servizio privato non configurato.');
  const timestamp=Date.now(),nonce=Utilities.getUuid();
  const signed='PROD\n'+String(timestamp)+'\n'+nonce+'\n'+email+'\n'+action+'\n'+JSON.stringify(data);
  const signature=Utilities.computeHmacSha256Signature(signed,key).map(function(x){
    return ('0'+(x&255).toString(16)).slice(-2);
  }).join('');
  const response=UrlFetchApp.fetch(url,{
    method:'post',contentType:'application/json',muteHttpExceptions:true,
    payload:JSON.stringify({version:2,email:email,action:action,data:data,
      timestamp:timestamp,nonce:nonce,signature:signature}),followRedirects:true
  });
  if(response.getResponseCode()!==200)
    throw new Error('Diario pressione non disponibile. Riprova.');
  let obj;
  try{obj=JSON.parse(response.getContentText());}
  catch(e){throw new Error('Diario pressione non disponibile. Riprova.');}
  if(!obj||obj.ok!==true||obj.environment!=='PROD'||obj.test!==true||!obj.data)
    throw new Error('Diario pressione non disponibile. Riprova.');
  return obj.data;
}

function pressioneLeggiMariannaTest(from,to,period){return chiamaPressioneMariannaPonteTest_('pressioneLeggiTest',{from,to,period});}
function pressioneSalvaMariannaTest(p){return chiamaPressioneMariannaPonteTest_('pressioneSalvaTest',p);}
function pressionePdfMariannaTest(from,to,period,mode){const who=verificaIdentitaPonte_();const report=chiamaPressioneMariannaPonteTest_('pressionePdfTest',{from,to,period,mode});return mailReportAutorizza_(Object.assign({},report,{contacts:mailReportContattiSanitari_()}),'pressione:'+who);}

/** Condivisione PDF TEST. Autorizzazione firmata sul file esatto, mai salvato su Drive. */
function mailReportEmailValida_(s){return typeof s==='string'&&s.length<=254&&/^[A-Za-z0-9.!#$%&'*+/=?^_~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(s);}
function mailReportHex_(b){return b.map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');}
function mailReportDigest_(s){return mailReportHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s,Utilities.Charset.UTF_8));}
function mailReportSecret_(){
 const props=PropertiesService.getScriptProperties(),lock=LockService.getScriptLock();lock.waitLock(10000);
 try{let s=props.getProperty('REPORT_MAIL_SIGNING_TEST');if(!s){s=Utilities.getUuid()+Utilities.getUuid();props.setProperty('REPORT_MAIL_SIGNING_TEST',s);}return s;}finally{lock.releaseLock();}
}
function mailReportEqual_(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
function mailReportPdfValido_(r){return r&&r.test===true&&r.mimeType==='application/pdf'&&typeof r.filename==='string'&&/^(Prestazioni_(Sara|Sonia)|Pressione_Marianna)_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.pdf$/.test(r.filename)&&typeof r.base64==='string'&&r.base64.length<=10666668&&r.base64.startsWith('JVBERi0');}
function mailReportFirma_(data,key){return mailReportHex_(Utilities.computeHmacSha256Signature(JSON.stringify([data.scope,data.filename,data.digest,data.expires,data.nonce]),key));}
function mailReportAutorizza_(report,scope){
 if(!mailReportPdfValido_(report))throw Error('PDF non valido.');
 const data={scope,filename:report.filename,digest:mailReportDigest_(report.base64),expires:Date.now()+30*60000,nonce:Utilities.getUuid()};
 return Object.assign({},report,{mailTicket:{data,signature:mailReportFirma_(data,mailReportSecret_())}});
}
function mailReportInvia_(scope,recipient,filename,base64,ticket,verify,draft){
 if(!draft||typeof draft!=='object'||Object.keys(draft).sort().join(',')!=='body,confirmed,subject'||draft.confirmed!==true||typeof draft.subject!=='string'||!draft.subject.trim()||draft.subject.length>200||/[\x00-\x1f\x7f]/.test(draft.subject)||typeof draft.body!=='string'||draft.body.length>10000||/\x00/.test(draft.body))throw Error('Conferma e contenuto email non validi.');
 if(!mailReportEmailValida_(recipient)||!mailReportPdfValido_({test:true,mimeType:'application/pdf',filename,base64})||!ticket||!ticket.data)throw Error('Dati invio non validi.');
 const t=ticket.data;
 if(Object.keys(t).sort().join(',')!=='digest,expires,filename,nonce,scope'||t.scope!==scope||t.filename!==filename||!Number.isSafeInteger(t.expires)||Date.now()>t.expires||t.expires>Date.now()+30*60000||!/^[a-f0-9-]{36}$/i.test(t.nonce)||!mailReportEqual_(t.digest,mailReportDigest_(base64))||!mailReportEqual_(ticket.signature,mailReportFirma_(t,mailReportSecret_())))throw Error('Autorizzazione PDF scaduta o non valida. Prepara nuovamente il report.');
 const bytes=Utilities.base64Decode(base64);
 if(bytes.length>8000000||bytes.length<5||String.fromCharCode.apply(null,bytes.slice(0,5))!=='%PDF-')throw Error('Allegato non valido.');
 const lock=LockService.getScriptLock();lock.waitLock(15000);
 try{
  verify();const props=PropertiesService.getScriptProperties(),day=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd'),stored=JSON.parse(props.getProperty('REPORT_MAIL_STATE_TEST')||'{}');
  // Un ticket puo essere spedito una sola volta, anche con due schede aperte.
  const entries=Array.isArray(stored.entries)?stored.entries.filter(x=>x.day===day||Number.isSafeInteger(x.expires)&&x.expires>=Date.now()):[];
  const todayEntries=entries.filter(x=>x.day===day);
  if(entries.some(x=>x.nonce===t.nonce))throw Error('Invio già richiesto. Verifica la posta prima di preparare un altro PDF.');
  if(todayEntries.filter(x=>x.scope===scope).length>=5||todayEntries.length>=20)throw Error('Limite giornaliero di invio raggiunto.');
  if(MailApp.getRemainingDailyQuota()<1)throw Error('Quota email esaurita.');
  const subject=draft.subject.trim();
  const body=draft.body+'\n\nDocumento riservato. Non inoltrare senza autorizzazione.';
  entries.push({scope,nonce:t.nonce,day,expires:t.expires});props.setProperty('REPORT_MAIL_STATE_TEST',JSON.stringify({day,entries}));
  MailApp.sendEmail({to:recipient,subject,body,attachments:[Utilities.newBlob(bytes,'application/pdf',filename)],name:'Gestionale Marianna'});
  return {test:true,sent:true};
 }finally{lock.releaseLock();}
}

function mailReportContattiSanitari_(){
 const raw=PropertiesService.getScriptProperties().getProperty('REPORT_HEALTH_CONTACTS_TEST')||'[]';
 let list;try{list=JSON.parse(raw);}catch(e){throw Error('Rubrica sanitaria non valida.');}
 if(!Array.isArray(list)||list.length>30||list.some(r=>!r||typeof r.name!=='string'||!r.name.trim()||r.name.length>100||!mailReportEmailValida_(r.email)))throw Error('Rubrica sanitaria non valida.');
 return list.map(r=>({name:r.name,email:r.email}));
}

function inviaReportMariannaTest(kind,person,recipient,filename,base64,ticket,draft){
 const who=verificaIdentitaPonte_();
 if(!mailReportEmailValida_(recipient))throw Error('Inserisci un solo indirizzo email valido.');
 const verify=()=>{if(verificaIdentitaPonte_()!==who)throw Error('Accesso non autorizzato.');};verify();
 if(kind==='prestazioni'&&['sara','sonia'].includes(person))return mailReportInvia_('prestazioni:'+person+':'+who,recipient,filename,base64,ticket,verify,draft);
 if(kind==='pressione'&&person==='')return mailReportInvia_('pressione:'+who,recipient,filename,base64,ticket,verify,draft);
 throw Error('Invio non consentito.');
}
function verificaAutorizzazioneEmailMariannaTest(){verificaIdentitaPonte_();return {test:true,mailAvailable:MailApp.getRemainingDailyQuota()>0};}

function auditMariannaTest(from,to){return chiamaPressioneMariannaPonteTest_('auditLeggiTest',{from,to});}

function homeMariannaTest(){return chiamaPressioneMariannaPonteTest_('homeMariannaTest',{});}

function registraEntrataEsternaMariannaTest(id,date,person,channel,reason,amount,notes){
  verificaIdentitaPonte_();
  const data={id:String(id||''),date:String(date||''),person:String(person||'').trim(),channel:String(channel||''),reason:String(reason||''),amount:String(amount||''),notes:String(notes||'').trim()};
  if(!/^eco-[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(data.id)||!data.person||data.person.length>120||data.notes.length>400||!['Contanti','Bonifico','Ricarica Postepay'].includes(data.channel))throw Error('Controlla i dati dei soldi ricevuti.');
  const r=chiamaSpeseMariannaPonteTest_('registraEntrataEsternaMariannaTest',data);
  if(!r||r.test!==true||r.id!==data.id||typeof r.duplicate!=='boolean')throw Error('Esito non confermato.');return r;
}

function registraSpostamentoMariannaTest(id,date,kind,amount,person,reason,notes){
 verificaIdentitaPonte_();
 const data={id:String(id||''),date:String(date||''),kind:String(kind||''),amount:String(amount||''),person:String(person||'').trim(),reason:String(reason||''),notes:String(notes||'').trim()};
 if(!['ricarica','prelievo','prelievo_libretto','bonifico'].includes(data.kind))throw Error('Operazione non valida.');
 const r=chiamaSpeseMariannaPonteTest_('registraSpostamentoMariannaTest',data);
 if(!r||r.test!==true||r.id!==data.id||typeof r.duplicate!=='boolean')throw Error('Esito non confermato.');return r;
}

function notificheMariannaTest(){return chiamaSpeseMariannaPonteTest_('notificheMariannaTest',{action:'list'});}
function leggiNotificaMariannaTest(id,all){return chiamaSpeseMariannaPonteTest_('notificheMariannaTest',{action:'mark',id:String(id||''),all:all===true});}
