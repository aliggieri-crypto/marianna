/**
 * Admin TEST — client del SOLO servizio centrale pagamenti e stati.
 * File da aggiungere a Marianna – approvazioni TEST.
 * Proprietà riservate: ADMIN_BRIDGE_URL, ADMIN_BRIDGE_SECRET,
 * ADMIN_EMAIL. Mai pubblicare le chiavi.
 * Richiede checkAdmin_() da AdminTest.gs.
 */
function chiamaPonteAdminTest_(action,data){
  const who=checkAdmin_();
  if(!['adminConfermaPagamentoTest','adminAggiornaStatoTest','adminRegistraSpesaTest'].includes(action))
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
