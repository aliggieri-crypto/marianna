/**
 * Admin TEST — client del servizio centrale firmato TEST.
 * File da aggiungere a Marianna – approvazioni TEST.
 * Proprietà riservate: ADMIN_BRIDGE_URL, ADMIN_BRIDGE_SECRET,
 * ADMIN_EMAIL. Mai pubblicare le chiavi.
 * Richiede checkAdmin_() da AdminTest.gs.
 */
function chiamaPonteAdminTest_(action,data,trace,probe){
  // Misure locali, solo per il collaudo riservato al proprietario.
  const measure=(name,fn)=>{
    if(!probe)return fn();
    const start=Date.now();let ok=false;
    try{const value=fn();ok=true;return value;}
    finally{probe.phases.push({fase:name,ms:Date.now()-start,ok});}
  };
  const who=measure('identita',()=>checkAdmin_());
  if(!['adminConfermaPagamentoTest','adminAggiornaStatoTest','adminRegistraSpesaTest','adminBudgetMensileTest','adminReportPrestazioniTest','adminOpzioniRegistrazionePrestazioneTest','adminRegistraPrestazioneTest','adminImpostaForfaitTest','adminStoricoPagamentiTest','adminMonteOreTest','adminImpostaMonteOreTest','adminPressioneLeggiTest','adminPressioneSalvaTest','adminPressionePdfTest','adminOperazioneArchivioTest','adminAuditLeggiTest','adminNotificheTest'].includes(action))
    throw new Error('Operazione non consentita.');
  const config=measure('configurazione',()=>{
    const props=PropertiesService.getScriptProperties();
    return {url:String(props.getProperty('ADMIN_BRIDGE_URL')||'').trim(),
      key:String(props.getProperty('ADMIN_BRIDGE_SECRET')||'')};
  });
  const url=config.url,key=config.key;
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||
     key.length<64)throw new Error('Servizio pagamenti admin non configurato.');
  const signedRequest=measure('firma',()=>{
    const timestamp=Date.now(),nonce=Utilities.getUuid();
    const signed=String(timestamp)+'\n'+nonce+'\n'+who+'\n'+action+'\n'+JSON.stringify(data);
    const signature=Utilities.computeHmacSha256Signature(signed,key).map(function(x){
      return ('0'+(x&255).toString(16)).slice(-2);
    }).join('');
    return {timestamp,nonce,signature};
  });
  const {timestamp,nonce,signature}=signedRequest;
  if(probe)probe.nonce=nonce;
  const fetchResponse=()=>UrlFetchApp.fetch(url,{
    method:'post',contentType:'application/json',muteHttpExceptions:true,
    payload:JSON.stringify({version:1,email:who,action:action,data:data,
      timestamp:timestamp,nonce:nonce,signature:signature}),followRedirects:true
  });
  const response=measure('http',()=>trace?budgetTraceMeasureTest_(trace,'admin_urlfetch',fetchResponse):fetchResponse());
  if(response.getResponseCode()!==200)
    throw new Error('Servizio centrale non raggiungibile.');
  let obj;
  try{obj=measure('decodifica',()=>JSON.parse(response.getContentText()));}
  catch(e){throw new Error('Risposta servizio centrale non leggibile.');}
  if(!obj||obj.ok!==true||obj.test!==true)
    throw new Error('Operazione rifiutata dal servizio centrale. Controlla il registro prima di riprovare.');
  if(probe){
    const d=obj.diagnostica;
    if(d&&d.nonce===nonce&&d.operation===data.operation&&[d.authMs,d.operationMs,d.totalMs].every(x=>Number.isSafeInteger(x)&&x>=0)&&d.authMs+d.operationMs===d.totalMs)
      probe.ponte={authMs:d.authMs,operationMs:d.operationMs,totalMs:d.totalMs};
  }
  return obj.data;
}

/** Collaudo in sola lettura, solo proprietario. Non restituisce dati dell'archivio. */
function diagnosticaComunicazioneAdminTest(mode){
  const start=Date.now();
  checkAdminOwner_();
  if(!['locale','archivio','budget'].includes(mode))throw Error('Prova non consentita.');
  const probe={modo:mode,phases:[],ponte:null,ok:false};
  probe.ownerMs=Date.now()-start;
  try{
    if(mode==='locale'){probe.ok=true;return probe;}
    const operation=mode==='archivio'?'verificaAdminTest':'budgetAdminCompletoTest';
    let args=[];
    if(mode==='budget'){
      const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
      args=[today.slice(0,7)+'-01',today,'b-'+Utilities.getUuid().toLowerCase()];
    }
    const result=chiamaPonteAdminTest_('adminOperazioneArchivioTest',{operation,args},undefined,probe);
    if(!result||result.test!==true||(mode==='archivio'&&result.archiveOk!==true)||
      (mode==='budget'&&(!Array.isArray(result.months)||result.months.length!==1||!result.outstandingAll)))throw Error('Risposta non conforme.');
    probe.ok=true;
  }catch(e){
    // Mai trasmettere il testo libero dell'eccezione: potrebbe contenere dati.
    const msg=String(e&&e.message||e);
    probe.errore=/DEADLINE_EXCEEDED/i.test(msg)?'deadline':/rifiutata/i.test(msg)?'rifiuto_ponte':'errore';
  }finally{
    probe.adminMs=Date.now()-start;
    console.log(JSON.stringify({diagnostica:'comunicazione-dev',...probe}));
  }
  return probe;
}

/** Diagnostica locale: NON stampa URL, identità o segreti. */
function verificaConfigurazionePonteAdminTest(){
  checkAdminOwner_();
  const props=PropertiesService.getScriptProperties();
  const rawUrl=String(props.getProperty('ADMIN_BRIDGE_URL')||'');
  const rawSecret=String(props.getProperty('ADMIN_BRIDGE_SECRET')||'');
  const url=rawUrl.trim();
  const report={
    urlPresente:rawUrl.length>0,
    urlFormatoCorretto:/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url),
    urlHaSpaziEsterni:rawUrl!==url,
    chiavePresente:rawSecret.length>0,
    chiaveLunghezzaValida:rawSecret.length>=64,
    chiaveHaSpaziEsterni:rawSecret!==rawSecret.trim()
  };
  console.log(JSON.stringify(report));
  return report;
}

/**
 * Riparazione una tantum della URL nel SOLO progetto amministrativo TEST.
 * Non stampa indirizzi/chiavi e non modifica il segreto.
 */
function ripristinaUrlPonteAdminTest(){
  checkAdminOwner_();
  const url='https://script.google.com/macros/s/AKfycbwBk7nT0NKw06LStBExjnO_D7n8Q_Kwl9Y0ygktSH5GpMczKTAyJuwKS8dEF0EG-7g/exec';
  PropertiesService.getScriptProperties().setProperty('ADMIN_BRIDGE_URL',url);
  const check=verificaConfigurazionePonteAdminTest();
  if(!check.urlPresente||!check.urlFormatoCorretto)
    throw new Error('Impostazione indirizzo non riuscita.');
  console.log('Indirizzo del ponte configurato correttamente.');
  return {ok:true};
}

/** Budget amministrativo: stessa base del portale personale, compensi in sola lettura. */
function budgetTraceLogTest_(trace,phase,ms,status){
  console.log(JSON.stringify({diagnostica:'budget-dev-e2e',trace:trace,fase:phase,ms:ms,esito:status}));
}
function budgetTraceMeasureTest_(trace,phase,fn){
  const start=Date.now();let status='ok';
  budgetTraceLogTest_(trace,phase,0,'inizio');
  try{return fn();}catch(e){status=/DEADLINE_EXCEEDED/i.test(String(e&&e.message||e))?'deadline':'errore';throw e;}
  finally{budgetTraceLogTest_(trace,phase,Date.now()-start,status);}
}
function leggiBudgetAdminTest(from,to,trace){
  trace=typeof trace==='string'&&/^b-[a-z0-9-]{8,64}$/.test(trace)?trace:'b-'+Utilities.getUuid().toLowerCase();
  return budgetTraceMeasureTest_(trace,'admin_totale',()=>{
  budgetTraceMeasureTest_(trace,'admin_identita',()=>checkAdmin_());
  from=String(from||'');to=String(to||'');
  if(!validDateSaldoTest_(from)||!validDateSaldoTest_(to)||from>to)
    throw new Error('Seleziona un periodo valido.');
  const count=(+to.slice(0,4)- +from.slice(0,4))*12+
    (+to.slice(5,7)- +from.slice(5,7))+1;
  if(count>36)throw new Error('Seleziona al massimo 36 mesi.');

  const budget=budgetTraceMeasureTest_(trace,'admin_chiamata_ponte',()=>chiamaPonteAdminTest_('adminOperazioneArchivioTest',{operation:'budgetAdminCompletoTest',args:[from,to,trace]},trace));
  if(!budget||budget.test!==true||budget.from!==from||budget.to!==to||
    !validDateSaldoTest_(budget.asOf)||!Array.isArray(budget.months)||
    budget.months.length!==count||budget.months.some(function(m){return m.budgetBasis!=='planned';}))
    throw new Error('Motore del budget non aggiornato o risposta non valida.');

  if(!budget.outstandingAll||!Number.isSafeInteger(budget.outstandingAll.totalCents)||budget.months.some(m=>!m.outstanding))
    throw new Error('Riepilogo compensi non valido.');
  return budget;
  });
}

/** Verifica manuale: non modifica l'archivio e non stampa importi. */
function diagnosticaBudgetAdminTest(){
  const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
  const from=today.slice(0,7)+'-01';
  const data=leggiBudgetAdminTest(from,today);
  const m=data.months[0];
  if(!m||m.month!==today.slice(0,7)||!data.outstandingAll||
    (m.budgetBaseCents!==null&&m.projectedNetCents!==m.budgetBaseCents-m.outgoingCents-data.outstandingAll.totalCents))
    throw new Error('Risposta budget admin non coerente.');
  console.log('TEST OK: budget amministratore e compensi da saldare verificati. Nessun dato modificato.');
}


/** Richiede un singolo PDF TEST al ponte firmato. Nessun dato scritto o inviato. */
function generaReportAdminTest(person,from,to,filter){
  checkAdmin_();
  person=String(person||'');from=String(from||'');to=String(to||'');filter=String(filter||'all');
  if(!['sara','sonia'].includes(person)||!validDateSaldoTest_(from)||!validDateSaldoTest_(to)||
    from>to||(Date.parse(to)-Date.parse(from))/86400000>366||
    !['all','approved','pending','paid','unpaid','rejected'].includes(filter))
    throw new Error('Seleziona assistente, periodo (massimo un anno) e stato validi.');
  const report=chiamaPonteAdminTest_('adminReportPrestazioniTest',{person:person,from:from,to:to,filter:filter});
  const filename='Prestazioni_'+(person==='sara'?'Sara':'Sonia')+'_'+from+'_'+to+'_TEST.pdf';
  if(!report||report.test!==true||report.person!==person||report.filename!==filename||
    report.mimeType!=='application/pdf'||typeof report.base64!=='string'||
    !report.base64.startsWith('JVBERi0')||report.base64.length>10666668||
    !Number.isSafeInteger(report.count)||report.count<0||report.count>500)
    throw new Error('Risposta PDF non valida.');
  return mailReportAutorizza_(Object.assign({},report,{recipient:recapitiReportAdminTest_(person)}),'prestazioni:'+person+':'+checkAdmin_());
}
/** Verifica il tragitto completo admin - ponte - PDF, senza log di dati personali. */
function diagnosticaReportAdminTest(){
  const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
  ['sara','sonia'].forEach(function(person){
    generaReportAdminTest(person,today.slice(0,7)+'-01',today,'all');
  });
  console.log('TEST OK: report PDF ricevuti dal ponte amministratore. Nessun dato modificato o inviato.');
}


/** Accesso amministrativo al registro esistente. Nessun PIN delle assistenti. */
function opzioniInserimentoAdminTest(){
  checkAdmin_();
  const r=chiamaPonteAdminTest_('adminOpzioniRegistrazionePrestazioneTest',{});
  if(!r||r.test!==true||!Array.isArray(r.people)||r.people.some(function(p){
    return !['sara','sonia'].includes(p.id)||typeof p.name!=='string'||
      !Number.isSafeInteger(p.forfaitCents)||p.forfaitCents<0;
  }))throw new Error('Elenco assistenti non valido.');
  return r;
}
function inserisciPrestazioneAdminTest(p){
  checkAdmin_();
  if(!p||!['activity,date,end,id,notes,person,start,ticketCents,withForfait','activity,date,end,id,mezzo,notes,person,start,ticketCents,withForfait'].includes(Object.keys(p).sort().join(',')))
    throw new Error('Parametri non validi.');
  const result=chiamaPonteAdminTest_('adminRegistraPrestazioneTest',p);
  if(!result||result.test!==true||
    (result.conflict!==true&&(result.id!==p.id||typeof result.duplicate!=='boolean')))
    throw new Error('Registrazione non confermata: verifica il registro prima di riprovare.');
  return result;
}
function diagnosticaInserimentoAdminTest(){
  const r=opzioniInserimentoAdminTest();
  if(!r.people.length)throw new Error('Nessuna assistente attiva.');
  console.log('TEST OK: collegamento amministratore per registrazione prestazioni verificato. Nessun dato modificato.');
}


/** Recapiti privati, mai inseriti nel repository o nel PDF. */
function recapitiReportAdminTest_(person){
  if(!['sara','sonia'].includes(person))throw new Error('Assistente non valida.');
  const props=PropertiesService.getScriptProperties(),prefix='REPORT_'+person.toUpperCase();
  const rawPhone=String(props.getProperty(prefix+'_WHATSAPP')||'').trim();
  const phone=rawPhone.replace(/[\s().-]/g,'').replace(/^\+/,'');
  const email=String(props.getProperty(prefix+'_EMAIL')||'').trim();
  return {person:person,
    phone:/^[1-9]\d{6,14}$/.test(phone)?phone:'',
    email:/^[A-Za-z0-9.!#$%&'*+/=?^_~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(email)&&email.length<=254?email:''};
}

function impostaForfaitAdminTest(person,cents){
  checkAdmin_();
  if(!['sara','sonia'].includes(person)||!Number.isSafeInteger(cents)||cents<=0||cents>100000)throw new Error('Forfait non valido.');
  const r=chiamaPonteAdminTest_('adminImpostaForfaitTest',{person:person,cents:cents});
  if(!r||r.test!==true||r.person!==person||r.forfaitCents!==cents)throw new Error('Modifica non confermata.');
  return r;
}

function storicoPagamentiAdminTest(person,from,to,source){checkAdmin_();return chiamaPonteAdminTest_('adminStoricoPagamentiTest',{person:String(person),from:String(from),to:String(to),source:String(source)});}

function monteOreAdminTest(person,from,to){checkAdmin_();return chiamaPonteAdminTest_('adminMonteOreTest',{person,from,to});}
function salvaMonteOreAdminTest(person,from,minutes){checkAdmin_();return chiamaPonteAdminTest_('adminImpostaMonteOreTest',{person,from,minutes});}

function pressioneLeggiAdminTest(from,to,period){checkAdmin_();return chiamaPonteAdminTest_('adminPressioneLeggiTest',{from,to,period});}
function pressioneSalvaAdminTest(p){checkAdmin_();return chiamaPonteAdminTest_('adminPressioneSalvaTest',p);}
function pressionePdfAdminTest(from,to,period,mode){const who=checkAdmin_();const report=chiamaPonteAdminTest_('adminPressionePdfTest',{from,to,period,mode});return mailReportAutorizza_(Object.assign({},report,{contacts:mailReportContattiSanitari_()}),'pressione:'+who);}

/** Condivisione PDF TEST. Autorizzazione firmata sul file esatto, mai salvato su Drive. */
function mailReportEmailValida_(s){return typeof s==='string'&&s.length<=254&&/^[A-Za-z0-9.!#$%&'*+/=?^_~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(s);}
function mailReportHex_(b){return b.map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');}
function mailReportDigest_(s){return mailReportHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s,Utilities.Charset.UTF_8));}
function mailReportSecret_(){
 const props=PropertiesService.getScriptProperties(),lock=LockService.getScriptLock();lock.waitLock(10000);
 try{let s=props.getProperty('REPORT_MAIL_SIGNING_TEST');if(!s){s=Utilities.getUuid()+Utilities.getUuid();props.setProperty('REPORT_MAIL_SIGNING_TEST',s);}return s;}finally{lock.releaseLock();}
}
function mailReportEqual_(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
function mailReportPdfValido_(r){return r&&r.test===true&&r.mimeType==='application/pdf'&&typeof r.filename==='string'&&/^(Prestazioni_(Sara|Sonia)|Pressione_Marianna)_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}_TEST\.pdf$/.test(r.filename)&&typeof r.base64==='string'&&r.base64.length<=10666668&&r.base64.startsWith('JVBERi0');}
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
  if(todayEntries.filter(x=>x.scope===scope).length>=5||todayEntries.length>=20)throw Error('Limite giornaliero TEST raggiunto.');
  if(MailApp.getRemainingDailyQuota()<1)throw Error('Quota email esaurita.');
  const subject='[TEST] '+draft.subject.trim().replace(/^\[TEST\]\s*/i,'');
  const body=draft.body+'\n\nDocumento di prova con dati fittizi. Non è un documento sanitario o contabile definitivo. Non inoltrare senza autorizzazione.';
  entries.push({scope,nonce:t.nonce,day,expires:t.expires});props.setProperty('REPORT_MAIL_STATE_TEST',JSON.stringify({day,entries}));
  MailApp.sendEmail({to:recipient,subject,body,attachments:[Utilities.newBlob(bytes,'application/pdf',filename)],name:'Marianna – ambiente TEST'});
  return {test:true,sent:true};
 }finally{lock.releaseLock();}
}

function mailReportContattiSanitari_(){
 const raw=PropertiesService.getScriptProperties().getProperty('REPORT_HEALTH_CONTACTS_TEST')||'[]';
 let list;try{list=JSON.parse(raw);}catch(e){throw Error('Rubrica sanitaria non valida.');}
 if(!Array.isArray(list)||list.length>30||list.some(r=>!r||typeof r.name!=='string'||!r.name.trim()||r.name.length>100||!mailReportEmailValida_(r.email)))throw Error('Rubrica sanitaria non valida.');
 return list.map(r=>({name:r.name,email:r.email}));
}

function inviaReportAdminTest(kind,person,recipient,filename,base64,ticket,draft){
 const who=checkAdmin_();
 if(!mailReportEmailValida_(recipient))throw Error('Inserisci un solo indirizzo email valido.');
 const verify=()=>{if(checkAdmin_()!==who)throw Error('Accesso non autorizzato.');};verify();
 if(kind==='prestazioni'&&['sara','sonia'].includes(person))return mailReportInvia_('prestazioni:'+person+':'+who,recipient,filename,base64,ticket,verify,draft);
 if(kind==='pressione'&&person==='')return mailReportInvia_('pressione:'+who,recipient,filename,base64,ticket,verify,draft);
 throw Error('Invio non consentito.');
}
function verificaAutorizzazioneEmailAdminTest(){checkAdmin_();return {test:true,mailAvailable:MailApp.getRemainingDailyQuota()>0};}

/** Solo operazioni nominative autorizzate, nessun accesso al foglio dal portale. */
function chiamaArchivioAdminMultiTest_(operation,args){checkAdmin_();return chiamaPonteAdminTest_('adminOperazioneArchivioTest',{operation,args});}

function auditAdminTest(from,to){return chiamaPonteAdminTest_('adminAuditLeggiTest',{from,to});}

function notificheAdminTest(){return chiamaPonteAdminTest_('adminNotificheTest',{action:'list'});}
function leggiNotificaAdminTest(id,all){return chiamaPonteAdminTest_('adminNotificheTest',{action:'mark',id:String(id||''),all:all===true});}
function preferenzeNotificheAdminTest(prefs){return chiamaPonteAdminTest_('adminNotificheTest',{action:'prefs',prefs});}

/** Correzioni: accesso solo tramite il ponte amministrativo firmato. */
function correzioniLeggiTest(kind,id){return chiamaArchivioAdminMultiTest_('correzioniLeggiTest',[kind,id]);}
function correzioniSalvaTest(kind,id,revision,requestId,operation,json,reason){return chiamaArchivioAdminMultiTest_('correzioniSalvaTest',[kind,id,revision,requestId,operation,json,reason]);}
function correzioniStoricoTest(from,to){return chiamaArchivioAdminMultiTest_('correzioniStoricoTest',[from,to]);}
/** Prestazioni: anteprima amministrativa, nessun endpoint di salvataggio. */
function leggiCorrezionePrestazioneTest(id){return chiamaArchivioAdminMultiTest_('leggiCorrezionePrestazioneTest',[id]);}
function anteprimaCorrezionePrestazioneTest(json){return chiamaArchivioAdminMultiTest_('anteprimaCorrezionePrestazioneTest',[json]);}
function elencoSegnalazioniPrestazioniTest(){return chiamaArchivioAdminMultiTest_('elencoSegnalazioniPrestazioniTest',[]);}
function anteprimaDecisioneSegnalazioneTest(json){return chiamaArchivioAdminMultiTest_('anteprimaDecisioneSegnalazioneTest',[json]);}
function salvaCorrezionePrestazioneTest(json,digest,confirmed){return chiamaArchivioAdminMultiTest_('salvaCorrezionePrestazioneTest',[json,digest,confirmed]);}
function elencoRettificheTest(){return chiamaArchivioAdminMultiTest_('elencoRettificheTest',[]);}
function anteprimaRegolamentoRettificaTest(json){return chiamaArchivioAdminMultiTest_('anteprimaRegolamentoRettificaTest',[json]);}
function salvaRegolamentoRettificaTest(json,digest,confirmed){return chiamaArchivioAdminMultiTest_('salvaRegolamentoRettificaTest',[json,digest,confirmed]);}
