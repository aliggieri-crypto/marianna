/**
 * Admin TEST — client del servizio centrale firmato TEST.
 * File da aggiungere a Marianna – approvazioni TEST.
 * Proprietà riservate: ADMIN_BRIDGE_URL, ADMIN_BRIDGE_SECRET,
 * ADMIN_EMAIL. Mai pubblicare le chiavi.
 * Richiede checkAdmin_() da AdminTest.gs.
 */
function chiamaPonteAdminTest_(action,data){
  const who=checkAdmin_();
  if(!['adminConfermaPagamentoTest','adminAggiornaStatoTest','adminRegistraSpesaTest','adminBudgetMensileTest','adminReportPrestazioniTest','adminOpzioniRegistrazionePrestazioneTest','adminRegistraPrestazioneTest','adminImpostaForfaitTest','adminStoricoPagamentiTest','adminMonteOreTest','adminImpostaMonteOreTest','adminPressioneLeggiTest','adminPressioneSalvaTest','adminPressionePdfTest'].includes(action))
    throw new Error('Operazione non consentita.');
  const props=PropertiesService.getScriptProperties();
  const url=String(props.getProperty('ADMIN_BRIDGE_URL')||'').trim();
  const key=String(props.getProperty('ADMIN_BRIDGE_SECRET')||'');
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||
     key.length<64)throw new Error('Servizio pagamenti admin non configurato.');
  const timestamp=Date.now(),nonce=Utilities.getUuid();
  const signed=String(timestamp)+'\n'+nonce+'\n'+who+'\n'+action+'\n'+JSON.stringify(data);
  const signature=Utilities.computeHmacSha256Signature(signed,key).map(function(x){
    return ('0'+(x&255).toString(16)).slice(-2);
  }).join('');
  const response=UrlFetchApp.fetch(url,{
    method:'post',contentType:'application/json',muteHttpExceptions:true,
    payload:JSON.stringify({version:1,email:who,action:action,data:data,
      timestamp:timestamp,nonce:nonce,signature:signature}),followRedirects:true
  });
  if(response.getResponseCode()!==200)
    throw new Error('Servizio centrale non raggiungibile.');
  let obj;
  try{obj=JSON.parse(response.getContentText());}
  catch(e){throw new Error('Risposta servizio centrale non leggibile.');}
  if(!obj||obj.ok!==true||obj.test!==true)
    throw new Error('Operazione rifiutata dal servizio centrale. Controlla il registro prima di riprovare.');
  return obj.data;
}

/** Diagnostica locale: NON stampa URL, identità o segreti. */
function verificaConfigurazionePonteAdminTest(){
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
  checkAdmin_();
  const url='https://script.google.com/macros/s/AKfycbwBk7nT0NKw06LStBExjnO_D7n8Q_Kwl9Y0ygktSH5GpMczKTAyJuwKS8dEF0EG-7g/exec';
  PropertiesService.getScriptProperties().setProperty('ADMIN_BRIDGE_URL',url);
  const check=verificaConfigurazionePonteAdminTest();
  if(!check.urlPresente||!check.urlFormatoCorretto)
    throw new Error('Impostazione indirizzo non riuscita.');
  console.log('Indirizzo del ponte configurato correttamente.');
  return {ok:true};
}

/** Budget amministrativo: stessa base del portale personale, compensi in sola lettura. */
function leggiBudgetAdminTest(from,to){
  checkAdmin_();
  from=String(from||'');to=String(to||'');
  if(!validDateSaldoTest_(from)||!validDateSaldoTest_(to)||from>to)
    throw new Error('Seleziona un periodo valido.');
  const count=(+to.slice(0,4)- +from.slice(0,4))*12+
    (+to.slice(5,7)- +from.slice(5,7))+1;
  if(count>36)throw new Error('Seleziona al massimo 36 mesi.');
  const budget=chiamaPonteAdminTest_('adminBudgetMensileTest',{from:from,to:to});
  if(!budget||budget.test!==true||budget.from!==from||budget.to!==to||
    !validDateSaldoTest_(budget.asOf)||!Array.isArray(budget.months)||
    budget.months.length!==count||budget.months.some(function(m){return m.budgetBasis!=='planned';}))
    throw new Error('Motore del budget non aggiornato o risposta non valida.');
  // Riuso delle regole della sezione Pagamenti: solo approvati, non saldati.
  // Il riepilogo è lo stato attuale del debito, non uno snapshot storico.
  const dueByMonth=Object.create(null);
  const overall={totalCents:0,itemCount:0,blockedCount:0,people:[]};
  const today=budget.asOf;
  function bucket(key){
    if(!dueByMonth[key])dueByMonth[key]={totalCents:0,itemCount:0,blockedCount:0,people:[]};
    return dueByMonth[key];
  }
  elencoPersoneSaldoTest().forEach(function(person){
    const summary=calcolaSaldoTest_(person.id,'2020-01-01',today,null);
    const perMonth=Object.create(null);
    function personMonth(key){
      if(!perMonth[key])perMonth[key]={name:summary.person,cents:0,items:0,blocked:0};
      return perMonth[key];
    }
    summary.items.forEach(function(item){
      const key=item.date.slice(0,7),p=personMonth(key),b=bucket(key);
      p.cents+=item.cents;p.items++;b.totalCents+=item.cents;b.itemCount++;
    });
    summary.blocked.forEach(function(item){
      const key=item.date.slice(0,7);personMonth(key).blocked++;bucket(key).blockedCount++;
    });
    Object.keys(perMonth).forEach(function(key){bucket(key).people.push(perMonth[key]);});
    overall.totalCents+=summary.totalCents;
    overall.itemCount+=summary.items.length;overall.blockedCount+=summary.blocked.length;
    if(summary.items.length||summary.blocked.length)overall.people.push({
      name:summary.person,cents:summary.totalCents,items:summary.items.length,blocked:summary.blocked.length
    });
  });
  const current=today.slice(0,7);
  budget.months.forEach(function(m){
    m.outstanding=dueByMonth[m.month]||{totalCents:0,itemCount:0,blockedCount:0,people:[]};
    // Nel mese in corso ipotizziamo il pagamento di tutti i debiti maturati, anche dei mesi precedenti.
    const due=m.month===current?overall:m.outstanding;
    m.projectedNetCents=m.budgetBaseCents===null?null:m.budgetBaseCents-m.outgoingCents-due.totalCents;
    m.projectionBlockedCount=due.blockedCount;
  });
  budget.outstandingAll=overall;
  return budget;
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
  return Object.assign({},report,{recipient:recapitiReportAdminTest_(person)});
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
function pressionePdfAdminTest(from,to,period,mode){checkAdmin_();return chiamaPonteAdminTest_('adminPressionePdfTest',{from,to,period,mode});}
