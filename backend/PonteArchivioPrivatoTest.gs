/**
 * Marianna — archivio privato di TEST, servizio proprietario di sola lettura.
 * INSTALLARE IN UN NUOVO PROGETTO STANDALONE, NON in quello pubblico.
 * App web: esegui come Me; accesso Chiunque (necessario al ponte).
 * Non pubblicare prima di configurare le proprietà private.
 * Ogni richiesta deve avere firma HMAC, data recente, nonce non riusato
 * e identità corrispondente a PORTAL_USER_EMAIL.
 * Nessun metodo di scrittura: prima fase di verifica del collegamento.
 */
const PONTE_PRIVATO_TEST = Object.freeze({
  sheets: {expenses:'Spese',shifts:'Prestazioni',people:'Persone'},
  maxAgeMs:120000,
  actions:['riepilogoSpese','turniDaVerificare']
});

function doGet(){
  return ContentService.createTextOutput('Servizio privato di prova. Nessun dato disponibile.')
    .setMimeType(ContentService.MimeType.TEXT);
}
function doPost(e){
  try{
    const req=JSON.parse(String(e&&e.postData&&e.postData.contents||''));
    const p=verificaFirmaPonte_(req);
    let response;
    if(req.action==='riepilogoSpese')response=leggiSpesePonte_(p);
    else if(req.action==='turniDaVerificare')response=leggiTurniPonte_(p);
    else throw new Error('Operazione non disponibile.');
    return rispostaPonte_({ok:true,data:response,test:true});
  }catch(err){
    // Mai esporre stack, segreti, nomi di proprietà o dati protetti nel messaggio.
    console.error('Richiesta al servizio privato rifiutata: '+String(err.message||'errore'));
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
  const secret=String(props.getProperty('BRIDGE_SECRET')||'');
  const expectedEmail=String(props.getProperty('PORTAL_USER_EMAIL')||'').trim().toLowerCase();
  const email=String(req.email||'').trim().toLowerCase();
  if(secret.length<64||!expectedEmail||email!==expectedEmail)
    throw new Error('Configurazione o identità non valida.');
  if(req.version!==1||PONTE_PRIVATO_TEST.actions.indexOf(req.action)<0)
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
  const signed=String(req.timestamp)+'\n'+nonce+'\n'+email+'\n'+req.action+'\n'+body;
  const expected=Utilities.computeHmacSha256Signature(signed,secret).map(function(x){
    return ('0'+(x&255).toString(16)).slice(-2);
  }).join('');
  if(!/^[a-f0-9]{64}$/i.test(sig)||!confrontoHexPonte_(sig,expected))
    throw new Error('Firma non valida.');
  // Replay protection per richieste di lettura. Nessuna scrittura in questa versione.
  const cache=CacheService.getScriptCache();
  const key='bridge_read_'+nonce;
  if(cache.get(key))throw new Error('Richiesta ripetuta.');
  cache.put(key,'1',180);
  return payload;
}
function confrontoHexPonte_(a,b){
  if(a.length!==b.length)return false;
  let diff=0;
  for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
function archivioPonte_(){
  const id=PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if(!id)throw new Error('Archivio non impostato.');
  const book=SpreadsheetApp.openById(id);
  if(!/archivio test prestazioni/i.test(book.getName()))
    throw new Error('Collegare solo il foglio test.');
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
  const d=controlloDatePonte_(input);
  const sheet=archivioPonte_().getSheetByName(PONTE_PRIVATO_TEST.sheets.expenses);
  if(!sheet)throw new Error('Scheda Spese assente.');
  const header=sheet.getRange(1,1,1,9).getDisplayValues()[0];
  if(header[0]!=='ID spesa'||header[2]!=='Data spesa'||header[5]!=='Importo (€)')
    throw new Error('Schema Spese errato.');
  const n=sheet.getLastRow(),raw=n>1?sheet.getRange(2,1,n-1,9).getValues():[];
  let count=0,totalCents=0;
  const entries=[];
  raw.forEach(function(r){
    const date=dataPonte_(r[2]);
    if(date<d.from||date>d.to)return;
    const cents=denaroPonte_(r[5]);totalCents+=cents;count++;
    entries.push({date:date,category:String(r[3]||''),description:String(r[4]||''),
      cents:cents,source:String(r[8]||'Non specificato')});
  });
  entries.sort(function(a,b){return b.date.localeCompare(a.date);});
  return {from:d.from,to:d.to,count:count,totalCents:totalCents,
    entries:entries.slice(0,100),extra:Math.max(0,count-100)};
}
function leggiTurniPonte_(input){
  const d=controlloDatePonte_(input);
  const sh=archivioPonte_().getSheetByName(PONTE_PRIVATO_TEST.sheets.shifts);
  if(!sh)throw new Error('Scheda Prestazioni assente.');
  const head=sh.getRange(1,1,1,22).getDisplayValues()[0];
  if(head[0]!=='ID prestazione'||head[2]!=='Data servizio'||head[14]!=='Stato verifica')
    throw new Error('Schema Prestazioni errato.');
  const n=sh.getLastRow(),raw=n>1?sh.getRange(2,1,n-1,22).getValues():[];
  const result=[];
  raw.forEach(function(r){
    const person=String(r[3]||'').trim().toLowerCase();
    const date=dataPonte_(r[2]);
    if((person!=='sara'&&person!=='sonia')||date<d.from||date>d.to)return;
    const time=function(v){return v instanceof Date?Utilities.formatDate(v,'Europe/Rome','HH:mm'):String(v||'')};
    result.push({id:String(r[0]),date:date,person:String(r[4]||''),
      start:time(r[5]),end:time(r[6]),status:String(r[14]||'In attesa'),
      paid:String(r[21]||''),activity:String(r[8]||'')});
  });
  result.sort(function(a,b){return b.date.localeCompare(a.date);});
  return {from:d.from,to:d.to,count:result.length,entries:result.slice(0,100),
    extra:Math.max(0,result.length-100)};
}

/** Eseguire una sola volta nel progetto proprietario: crea segreto casuale.
 * Copiare BRIDGE_SECRET dal log privato una sola volta nel progetto identità.
 * Non pubblicare né inviare la chiave in chat.
 */
function inizializzaSegretoPonteTest(){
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
