/** Area personale: nessun PIN, autenticazione a link revocabile. Installare solo nel progetto bound del foglio TEST. */
const MARIANNA = Object.freeze({
  sheet: 'Prestazioni',
  // Accesso limitato all'archivio operativo configurato nelle proprietà private.

  allowedPeople: ['Sara', 'Sonia'],
  allowedActivities: ['Pulizie', 'Assistenza', 'Accompagnamento', 'Altro']
});


function prodArchiveId_(){
 const props=PropertiesService.getScriptProperties();
 if(props.getProperty('ENVIRONMENT')!=='PROD')throw Error('Ambiente operativo non configurato.');
 const id=String(props.getProperty('PROD_ARCHIVE_ID')||'');
 if(!id||id==='1JFQe0cWCl1ZOqbFTdcpelgO_-AuzmrNX8tWEYgy4Ilo')throw Error('Archivio operativo non autorizzato.');
 return id;
}
function staffUrlProd_(){
 const url=String(PropertiesService.getScriptProperties().getProperty('STAFF_URL')||'').trim();
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||url==='https://script.google.com/macros/s/AKfycbyBauQmRiHP0C4v4Q_SV4t41sCDb8JguTL8i2_T4Em7ktI9zA89t1x_MiTEiZ_qyCHb/exec')throw Error('Configurare il collegamento operativo del personale.');
 return url;
}
function archivioPersonaleTest_(){
 const id=PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
 if(id!==prodArchiveId_())throw Error('Archivio operativo non autorizzato.');
 const book=SpreadsheetApp.openById(id);
 if(book.getId()!==prodArchiveId_()||book.getName()!=='Marianna – archivio operativo')throw Error('Archivio non autorizzato.');
 return book;
}
function verificaEditorPersonale_(){
 const book=SpreadsheetApp.getActiveSpreadsheet();
 const active=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase();
 const effective=String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase();
 if(!book||book.getId()!==prodArchiveId_()||book.getName()!=='Marianna – archivio operativo'||!active||active!==effective||!book.getOwner()||String(book.getOwner().getEmail()).trim().toLowerCase()!==active)
  throw Error('Eseguire esclusivamente nell’editor del proprietario dell’archivio operativo.');
 return book;
}
function creaLinkPersonale_(people,initial){
 const book=verificaEditorPersonale_(),props=PropertiesService.getScriptProperties(),staffUrl=staffUrlProd_();
 const lock=LockService.getScriptLock();lock.waitLock(15000);
 try{
  if(initial&&people.some(p=>props.getProperty('STAFF_LINK_'+p.toUpperCase())))throw Error('Link già configurati. Per sostituirli usa la funzione di rigenerazione individuale.');
  let salt=props.getProperty('STAFF_LINK_SALT');
  if(!salt){salt=Utilities.getUuid()+Utilities.getUuid();props.setProperty('STAFF_LINK_SALT',salt);}
  props.setProperty('SPREADSHEET_ID',book.getId());
  people.forEach(p=>{
   const token=(Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'').toLowerCase();
   props.setProperty('STAFF_LINK_'+p.toUpperCase(),digestHex_(salt+':'+token));
   console.log(p+': '+staffUrl+'#accesso='+token);
  });
  props.deleteProperty('ALLOW_SHORT_TEST_PINS');props.deleteProperty('SARA_CODE_HASH');props.deleteProperty('SONIA_CODE_HASH');
 }finally{lock.releaseLock();}
}
function configuraLinkPersonaleTest(){creaLinkPersonale_(['Sara','Sonia'],true);}
function rigeneraLinkSaraTest(){creaLinkPersonale_(['Sara'],false);}
function rigeneraLinkSoniaTest(){creaLinkPersonale_(['Sonia'],false);}
function revocaLinkPersonale_(person){
 verificaEditorPersonale_();const lock=LockService.getScriptLock();lock.waitLock(15000);
 try{PropertiesService.getScriptProperties().deleteProperty('STAFF_LINK_'+person.toUpperCase());}finally{lock.releaseLock();}
}
function revocaLinkSaraTest(){revocaLinkPersonale_('Sara');}
function revocaLinkSoniaTest(){revocaLinkPersonale_('Sonia');}
function identitaLinkPersonale_(token){
 if(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID')!==prodArchiveId_())throw Error('Archivio operativo non autorizzato.');
 if(typeof token!=='string'||! /^[a-f0-9]{64}$/.test(token))throw Error('Collegamento non valido o revocato.');
 const props=PropertiesService.getScriptProperties(),salt=props.getProperty('STAFF_LINK_SALT');
 if(!salt||salt.length<32)throw Error('Collegamento non valido o revocato.');
 const digest=digestHex_(salt+':'+token);
 const found=MARIANNA.allowedPeople.filter(p=>sameHex_(props.getProperty('STAFF_LINK_'+p.toUpperCase())||'',digest));
 if(found.length!==1)throw Error('Collegamento non valido o revocato.');
 return found[0];
}
function doGet(e){
 prodArchiveId_();
 // Cosmetic hint only. The existing fragment token remains the sole access credential.
 const hint=e&&e.parameter&&e.parameter.profilo;
 const name=hint==='sara'?'Sara':hint==='sonia'?'Sonia':'Collaboratori';
 const output=HtmlService.createHtmlOutputFromFile('AreaPersonale').addMetaTag('viewport','width=device-width, initial-scale=1');
 try{output.setTitle('Gestionale Marianna - '+name);}catch(e){}
 try{output.setFaviconUrl('https://raw.githubusercontent.com/aliggieri-crypto/marianna/4a5a69b6531ce7a6ea6b129546c0225ebf4dee62/assets/favicon-prod.png');}catch(e){console.warn('Favicon non disponibile.');}
 return output;
}
function doPost(){return ContentService.createTextOutput('Usa esclusivamente il nuovo collegamento personale.');}
function verificaLinkPersonaleTest(token){
 const person=identitaLinkPersonale_(token);archivioPersonaleTest_();return {test:true,person:person};
}
function periodoPersonale_(from,to){
 if(!isValidIsoDate_(from)||!isValidIsoDate_(to)||from>to||(Date.parse(to)-Date.parse(from))/86400000>366)throw Error('Seleziona un periodo valido, di massimo un anno.');
 return {from:from,to:to};
}
function riepilogoPersonaleTest(token,from,to){
 const person=identitaLinkPersonale_(token).toLowerCase(),period=periodoPersonale_(from,to);
 const book=archivioPonte_(),read=letturaRiepilogoPersonale_(book),plans=notifRegistroPrestazioniTest_(book);
 const report=datiReportPrestazioniPonteTest_({person:person,from:period.from,to:period.to,filter:'all'},read,plans);
 const history=storicoPagamentiPonteTest_({person:person,from:period.from,to:period.to,source:'all'},read,plans);
 if(report.person!==person||history.person!==person||identitaLinkPersonale_(token).toLowerCase()!==person)throw Error('Accesso non autorizzato.');
 return {test:true,person:person,from:from,to:to,rows:report.rows,totals:report.totals,
 payments:history.entries.map(dettaglioPagamentoPersonale_),paymentTotal:history.totalCents,
 ...(report.rettifiche?{rettifiche:report.rettifiche}:{}),...(history.regolamenti?{regolamenti:history.regolamenti}: {})};
}

function dettaglioPagamentoPersonale_(p){
 const out={date:p.date,from:p.from,to:p.to,cents:p.cents,source:p.source,breakdownValid:false,items:[]};
 if(!p.breakdownValid||!Array.isArray(p.items)||!p.items.length)return out;
 const valid=p.items.every(i=>[i.workCents,i.forfaitCents,i.refundCents,i.cents,i.minutes].every(v=>Number.isSafeInteger(v)&&v>=0)&&i.minutes>0&&i.workCents+i.forfaitCents+i.refundCents===i.cents);
 if(!valid||p.items.reduce((s,i)=>s+i.cents,0)!==p.cents)return out;
 out.breakdownValid=true;
 out.items=p.items.map(i=>({date:i.date,start:i.start,end:i.end,activity:i.activity,mezzo:i.mezzo,minutes:i.minutes,workCents:i.workCents,forfaitCents:i.forfaitCents,refundCents:i.refundCents,cents:i.cents})).sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
 return out;
}

function pdfPersonaleTest(token,from,to){
 const person=identitaLinkPersonale_(token).toLowerCase(),period=periodoPersonale_(from,to);
 const r=generaReportPrestazioniPonteTest_({person:person,from:period.from,to:period.to,filter:'all'});
 if(r.person!==person||identitaLinkPersonale_(token).toLowerCase()!==person)throw Error('Accesso non autorizzato.');
 return mailReportAutorizza_({test:true,person:r.person,filename:r.filename,base64:r.base64,mimeType:r.mimeType,message:r.message,recipient:mailReportRecapitoPersonale_(person)},'personale:'+person);
}
function registraPersonaleTest(token,p,requestId){return registraPersonaleInterno_(token,p,requestId);}
function pageResult_(ok,message,kind){return {test:true,ok:ok,message:message,conflict:kind==='duplicate'};}

function registraPersonaleInterno_(token,p,requestId) {
  try {
    if(!p||Object.keys(p).sort().join(',')!=='attivita,data,ingresso,mezzo,note,rimborso,uscita')throw Error('Richiesta non valida.');
    const person=identitaLinkPersonale_(token);
    const props = PropertiesService.getScriptProperties();
    const sheetId = props.getProperty('SPREADSHEET_ID');
    if (!sheetId) {
      return pageResult_(false, 'Servizio non ancora configurato.');
    }
    // Fail-closed: nessuna registrazione se l'ID del foglio cambia.
    if (sheetId !== prodArchiveId_()) {
      return pageResult_(false, 'Archivio non autorizzato. Registrazione bloccata.');
    }

    // Campo esca antispam, da aggiungere al modulo quando sarà operativo.
    if (p.website) return pageResult_(false, 'Richiesta non valida.');

    const date = String(p.data || '').trim();
    const start = String(p.ingresso || '').trim();
    const end = String(p.uscita || '').trim();
    const activity = String(p.attivita || '').trim();
    const accomp=activity==='Accompagnamento';
    const mezzo=String(p.mezzo||'').trim();
    const rawRefund=String(p.rimborso===undefined?'':p.rimborso).trim().replace(',','.');
    if(accomp?(!['Treno','Autobus','Automobile'].includes(mezzo)||
       !/^\d{1,4}(?:\.\d{1,2})?$/.test(rawRefund)||Number(rawRefund)>1000):
       (!!mezzo||rawRefund!=='')){
      return pageResult_(false,'Controlla il mezzo di trasporto e il rimborso; inserisci 0 se non ci sono spese.');
    }
    const refund=accomp?Math.round(Number(rawRefund)*100):0;
    const note = String(p.note || '').trim().slice(0, 160);

    if (!MARIANNA.allowedPeople.includes(person) ||
        !MARIANNA.allowedActivities.includes(activity) ||
        !isValidIsoDate_(date) ||
        !isValidClock_(start) ||
        !isValidClock_(end) ||
        minutes_(end) <= minutes_(start)) {
      return pageResult_(false, 'Controlla i campi e riprova.');
    }

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) {
      return pageResult_(false, 'Servizio occupato. Riprova.');
    }
    try {
      if(identitaLinkPersonale_(token)!==person)throw Error('Accesso revocato.');
      const mode=props.getProperty('STAFF_CENTRAL_WRITES_PROD');
      if(mode==='true')return registraPersonaleCentraleTest_(props,person,{id:requestId||Utilities.getUuid(),person:person.toLowerCase(),date,start,end,activity,mezzo,notes:note,ticketCents:refund,withForfait:accomp});
      if(mode&&mode!=='false'||props.getProperty('SHIFT_CORRECTIONS_ENABLED_PROD')==='true')return pageResult_(false,'Registrazione temporaneamente non disponibile.');
      const book = SpreadsheetApp.openById(sheetId);
      if (book.getId() !== prodArchiveId_() ||
          book.getName()!=='Marianna – archivio operativo') {
        return pageResult_(false, 'Archivio non autorizzato. Registrazione bloccata.');
      }
      const sheet = book.getSheetByName(MARIANNA.sheet);
      if (!sheet) return pageResult_(false, 'Archivio non disponibile.');
      const head = sheet.getRange(1, 1, 1, 22).getDisplayValues()[0];
      if (head[0] !== 'ID prestazione' ||
          head[2] !== 'Data servizio' ||
          head[9] !== 'Mezzo' || head[10] !== 'Costo biglietti (€)' || head[11] !== 'Forfait (€)' ||
          head[14] !== 'Stato verifica') {
        return pageResult_(false, 'La struttura dell’archivio non è corretta.');
      }
      const count = sheet.getLastRow();
      const existing = count > 1
        ? sheet.getRange(2, 1, count - 1, 15).getValues()
        : [];

      // Schema attuale: C=data servizio, E=persona, F/G=orari.
      for (const row of existing) {
        if(String(row[14]||'').trim()==='Annullato')continue;
        const oldDate = dateValue_(row[2]);
        const oldPerson = String(row[4] || '').trim();
        const oldStart = timeValue_(row[5]);
        const oldEnd = timeValue_(row[6]);
        if (oldPerson !== person || oldDate !== date) continue;
        if (!isValidClock_(oldStart) || !isValidClock_(oldEnd) || minutes_(oldStart)>=minutes_(oldEnd)) return pageResult_(false,'Esiste una prestazione con orari da verificare. Nessuna nuova registrazione.','duplicate');
        if (minutes_(start) < minutes_(oldEnd) &&
            minutes_(end) > minutes_(oldStart)) {
          // Il controllo avviene sotto lock sul server: la prestazione
          // duplicata o sovrapposta non viene mai registrata.
          return pageResult_(false,
            'Esiste già una prestazione della stessa assistente in questo giorno e in un orario coincidente. Nessuna nuova prestazione è stata registrata.',
            'duplicate');
        }
      }

      let forfait=0;
      {
        const ps=book.getSheetByName('Persone');
        if(!ps||ps.getRange(1,6).getDisplayValue()!=='Forfait accompagnamento (€)')
          return pageResult_(false,'Configurazione forfait non disponibile.');
        const pn=ps.getLastRow(),pr=pn>1?ps.getRange(2,1,pn-1,6).getValues():[];
        const matching=pr.filter(r=>String(r[0]||'').trim().toLowerCase()===person.toLowerCase());
        const raw=matching.length===1?String(matching[0][5]||'').trim().replace(',','.'):'';
        forfait=accomp?Math.round(Number(raw)*100):0;
        if(matching.length!==1||String(matching[0][4]||'').trim().toLowerCase()!=='sì'||
           (accomp&&(!Number.isSafeInteger(forfait)||forfait<=0||forfait>100000)))
          return pageResult_(false,'Assistente non attiva o forfait non configurato. Chiedi all’amministratore.');
      }
      const now = new Date();
      const uid = Utilities.getUuid();
      const hours = Math.round(((minutes_(end) - minutes_(start)) / 60) * 100) / 100;
      // Non calcolare compensi finché l'amministratore non ha approvato,
      // e finché tutte le tariffe (in particolare Sonia) non sono definite.
      const fields = Array(22).fill('');
      fields[0] = uid;
      fields[1] = now;
      fields[2] = date;
      fields[3] = person.toLowerCase();
      fields[4] = person;
      fields[5] = start;
      fields[6] = end;
      fields[7] = hours;
      fields[8] = activity;
      fields[9] = mezzo;
      fields[10] = refund/100;
      fields[11] = forfait/100;
      fields[14] = 'In attesa';
      fields[16] = 'Area personale';
      fields[19] = safeSheetText_(note);
      fields[21] = 'Non saldato';
      sheet.appendRow(fields);
      SpreadsheetApp.flush();
      return pageResult_(true,
        'Prestazione inviata. Rimane in attesa di verifica e approvazione.');
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    console.error('Registrazione personale non riuscita.');
    return pageResult_(false, 'Non è stato possibile registrare la prestazione.');
  }
}


function dateValue_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, 'Europe/Rome', 'yyyy-MM-dd');
  }
  const s = String(value || '').trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
    const [day, month, year] = s.split('/');
    return year + '-' + month + '-' + day;
  }
  return s;
}

function timeValue_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, 'Europe/Rome', 'HH:mm');
  }
  const s = String(value || '').trim();
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s);
  return match ? match[1].padStart(2, '0') + ':' + match[2] : s;
}

function minutes_(clock) {
  const values = clock.split(':').map(Number);
  return values[0] * 60 + values[1];
}

function isValidClock_(clock) {
  if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(clock)) return false;
  return true;
}

function isValidIsoDate_(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d &&
    y >= 2020 && y <= 2100;
}

function safeSheetText_(value) {
  // Previene formule Sheets inserite come testo dall'esterno.
  return /^[\s]*[=+@\-]/.test(value) ? "'" + value : value;
}

function digestHex_(input) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input)
    .map(function(byte) { return ('0' + (byte & 255).toString(16)).slice(-2); })
    .join('');
}

function sameHex_(a, b) {
  const x = String(a).toLowerCase();
  const y = String(b).toLowerCase();
  if (x.length !== 64 || y.length !== 64) return false;
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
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

function storicoPagamentiPonteTest_(p,sharedRead,journalPlans){
 if(!p||Object.keys(p).sort().join(',')!=='from,person,source,to'||!['all','sara','sonia'].includes(p.person)||!['all','Poste','Postepay','Contanti','unknown'].includes(p.source))throw Error('Filtri non validi.');
 const period=controlloDatePonte_(p),book=sharedRead?null:archivioPonte_();
 function read(name,headers){
  if(sharedRead)return sharedRead(name,headers);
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
  entries.push({id,date,person,name:person==='sara'?'Sara':'Sonia',source,from:dataPonte_(r[3]),to:dataPonte_(r[4]),cents,breakdownValid,items:breakdownValid?items:[]});
 });
 entries.sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
 if(entries.length>500)throw Error('Troppi pagamenti: riduci il periodo.');
 const regolamenti=storicoRegolamentiVisibiliTest_(journalPlans||notifRegistroPrestazioniTest_(book||archivioPonte_()),p.person,period.from,period.to,p.source);
 return {test:true,person:p.person,source:p.source,from:period.from,to:period.to,entries,totalCents:entries.reduce((a,x)=>a+x.cents,0),...(regolamenti.entries.length?{regolamenti}:{})};
}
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
function archivioPonte_(){return archivioPersonaleTest_();}
function datiReportPrestazioniPonteTest_(p,sharedRead,journalPlans){
  const period=controlloDatePonte_(p);
  const person=String(p.person||'').trim().toLowerCase();
  const filter=String(p.filter||'all');
  if(!['sara','sonia'].includes(person)||
    !['all','approved','pending','paid','unpaid','rejected'].includes(filter))
    throw new Error('Selezione report non valida.');
  const days=(Date.parse(period.to)-Date.parse(period.from))/86400000;
  if(days>366)throw new Error('Seleziona al massimo un anno.');
  const book=sharedRead?null:archivioPonte_();
  function read(name,headers){
    if(sharedRead)return sharedRead(name,headers);
    const sh=book.getSheetByName(name);
    if(!sh)throw new Error('Scheda report assente: '+name);
    const head=sh.getRange(1,1,1,headers.length).getDisplayValues()[0];
    if(headers.some(function(x,i){return x!==null&&x!==head[i];}))
      throw new Error('Struttura report non conforme: '+name);
    const n=sh.getLastRow();
    return n>1?sh.getRange(2,1,n-1,headers.length).getValues():[];
  }
  const people=read('Persone',['ID persona','Nome',null,'Tariffa oraria (€)'])
    .filter(function(r){return String(r[0]).trim().toLowerCase()===person;});
  if(people.length!==1)throw new Error('Assistente non riconosciuta.');
  const name=String(people[0][1]||'').trim();
  if(!name)throw new Error('Nome assistente non configurato.');
  function money(v,emptyZero){
    if(v===''||v===null||v===undefined)return emptyZero?0:null;
    try{return denaroPonte_(v);}catch(e){return null;}
  }
  const rate=money(people[0][3],false);
  const rows=read('Prestazioni',[
    'ID prestazione','Data inserimento','Data servizio','ID persona','Persona',
    'Ora inizio','Ora fine','Ore','Attività','Mezzo','Costo biglietti (€)',
    'Forfait (€)','Compenso ore (€)','Totale (€)','Stato verifica',
    'Segnalazione duplicato','Fonte registrazione','ID utente approvatore',
    'Data approvazione','Note','ID saldo','Stato pagamento'
  ]);
  const paid=read('Pagamenti',[
    'ID pagamento','Data pagamento','Persona','Periodo dal','Periodo al',
    'Ore saldate','Totale liquidato (€)','Confermato da','Data conferma','Note','Fonte pagamento'
  ]);
  const confirmed=new Set(paid.filter(function(r){
    return String(r[9]).trim()==='CONFERMATO_TEST'&&String(r[2]).trim().toLowerCase()===person;
  }).map(function(r){return String(r[0]).trim();}));
  const details=read('Dettaglio saldi',['ID pagamento','ID prestazione','Compenso saldato (€)','Data associazione']);
  const detailById=Object.create(null);
  details.forEach(function(r){
    const id=String(r[1]||'').trim();
    if(!id)return;
    if(!detailById[id])detailById[id]=[];
    detailById[id].push(r);
  });
  const result=[],seen=new Set();
  rows.forEach(function(r){
    if(String(r[3]||'').trim().toLowerCase()!==person)return;
    const day=dataPonte_(r[2]),id=String(r[0]||'').trim();
    if(!id||day<period.from||day>period.to)return;
    if(seen.has(id))throw new Error('Prestazioni duplicate: verificare l’archivio.');
    seen.add(id);
    const state=String(r[14]||'In attesa').trim();
    const payment=String(r[21]||'').trim(),payId=String(r[20]||'').trim();
    const ds=detailById[id]||[];
    if(state==='Annullato'){
      if(payId||ds.length||!['','Non saldato'].includes(payment))throw Error('Prestazione annullata con saldo da riconciliare.');
      return; // Rimane nel registro storico, non nei report operativi.
    }
    const isPaid=payment==='Saldato'&&payId&&confirmed.has(payId)&&
      ds.length===1&&String(ds[0][0]).trim()===payId&&money(ds[0][2],false)!==null;
    const anomalous=!isPaid&&(!!payId||ds.length>0||!!payment&&payment!=='Non saldato');
    if(filter==='approved'&&state!=='Approvato'||filter==='pending'&&!['In attesa','Da verificare'].includes(state)||
      filter==='paid'&&!isPaid||filter==='unpaid'&&(isPaid||anomalous)||
      filter==='rejected'&&state!=='Rifiutato')return;
    const clock=function(v){return v instanceof Date?Utilities.formatDate(v,'Europe/Rome','HH:mm'):String(v||'').trim();};
    const start=clock(r[5]),end=clock(r[6]);
    function mins(s){const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(s);return m?+m[1]*60+ +m[2]:null;}
    const a=mins(start),b=mins(end),minutes=a!==null&&b!==null&&b>a?b-a:null;
    const ticket=money(r[10],true),extra=money(r[11],true);
    let work=null,refunds=ticket,total=null,workCents=null,forfaitCents=null;
    if(isPaid){
      total=money(ds[0][2],false);
      // Conserva il totale storico; il compenso include il forfait già contabilizzato.
      work=total!==null&&ticket!==null&&total>=ticket?total-ticket:null;
      const historicalWork=money(r[12],false);
      if(historicalWork!==null&&extra!==null&&ticket!==null&&historicalWork+extra+ticket===total){workCents=historicalWork;forfaitCents=extra;}
    }else{
      try{const a=calcolaCompensoPrestazionePonteTest_(r,minutes,rate);
        work=a.workCents+a.forfaitCents;refunds=a.refundCents;total=a.totalCents;workCents=a.workCents;forfaitCents=a.forfaitCents;
      }catch(e){work=null;total=null;}
    }
    result.push({id:id,date:day,start:start,end:end,minutes:minutes,
      activity:(String(r[8]||'')+(String(r[9]||'')?' · '+String(r[9]):'')).slice(0,250),state:state,
      payment:isPaid?'Saldato':anomalous?'Da verificare':'Non saldato',
      work:work,refunds:refunds,total:total,paid:!!isPaid,workCents:workCents,forfaitCents:forfaitCents,
      accompaniment:String(r[8]||'').trim()==='Accompagnamento'});
  });
  result.sort(function(a,b){return a.date.localeCompare(b.date)||a.start.localeCompare(b.start);});
  if(result.length>500)throw new Error('Troppe prestazioni: riduci il periodo.');
  const totals={minutes:0,paid:0,approvedDue:0,unquantified:0};
  result.forEach(function(r){
    if(r.minutes!==null)totals.minutes+=r.minutes;
    if(r.paid)totals.paid+=r.total;
    else if(r.state==='Approvato'&&r.payment==='Non saldato'&&r.total!==null)totals.approvedDue+=r.total;
    else if(r.state==='Approvato')totals.unquantified++;
  });
  const rettifiche=dettagliRettificheReportTest_(journalPlans||notifRegistroPrestazioniTest_(book||archivioPonte_()),person,period.from,period.to,filter);
  return {person:person,name:name,from:period.from,to:period.to,filter:filter,rows:result,totals:totals,...(rettifiche.length?{rettifiche}:{})};
}

function riepilogoEconomicoReportPonteTest_(report){
 const blank=()=>({count:0,work:0,forfait:0,refund:0,unknown:0,total:0,service:0,accomp:0,missingDuration:0});
 const paid=blank(),due=blank();let pending=0,rejected=0,unquantified=0;
 report.rows.forEach(r=>{
  const group=r.paid?paid:r.state==='Approvato'&&r.payment==='Non saldato'&&Number.isSafeInteger(r.total)?due:null;
  if(!group){if(r.state==='Approvato')unquantified++;else if(r.state==='Rifiutato')rejected++;else if(['In attesa','Da verificare'].includes(r.state))pending++;return;}
  group.count++;group.total+=r.total;
  if(Number.isSafeInteger(r.minutes)&&r.minutes>=0)group[r.accompaniment?'accomp':'service']+=r.minutes;else group.missingDuration++;
  if([r.workCents,r.forfaitCents,r.refunds].every(v=>Number.isSafeInteger(v)&&v>=0)&&r.workCents+r.forfaitCents+r.refunds===r.total){
   group.work+=r.workCents;group.forfait+=r.forfaitCents;group.refund+=r.refunds;
  }else group.unknown+=r.total;
 });
 return {paid,due,pending,rejected,unquantified};
}
function htmlReportPrestazioniPonteTest_(report){
 const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
 const date=s=>String(s||'').split('-').reverse().join('/');
 const euro=c=>Number.isSafeInteger(c)&&c>=0?(c/100).toFixed(2).replace('.',',')+' €':'n.d.';
 const hours=m=>Number.isSafeInteger(m)&&m>=0?Math.floor(m/60)+' h '+String(m%60).padStart(2,'0')+' min':'n.d.';
 const labels={all:'Tutte',approved:'Approvate',pending:'In attesa o da verificare',paid:'Saldate',unpaid:'Non saldate',rejected:'Rifiutate'};
 const sum=riepilogoEconomicoReportPonteTest_(report),p=sum.paid,d=sum.due;
 const td=v=>'<td>'+esc(v)+'</td>';
 const rows=report.rows.map(r=>{
  const valid=[r.workCents,r.forfaitCents,r.refunds].every(v=>Number.isSafeInteger(v)&&v>=0)&&r.workCents+r.forfaitCents+r.refunds===r.total;
  const status=r.paid?'Saldato':r.payment;
  return '<tr>'+[date(r.date),r.start+' – '+r.end,r.activity,hours(r.minutes)+(r.accompaniment?' (inf.)':' (ore)'),r.state,status,valid?euro(r.workCents):'n.d.',valid?euro(r.forfaitCents):'n.d.',valid?euro(r.refunds):'n.d.',euro(r.total)].map(td).join('')+'</tr>';
 }).join('');
 const totals=[
 ['Prestazioni',p.count,d.count,p.count+d.count],
 ['Ore retribuite (servizi a ore)',hours(p.service),hours(d.service),hours(p.service+d.service)],
 ['Durata informativa accompagnamenti',hours(p.accomp),hours(d.accomp),hours(p.accomp+d.accomp)],
 ['Compensi orari',euro(p.work),euro(d.work),euro(p.work+d.work)],
 ['Forfait accompagnamenti',euro(p.forfait),euro(d.forfait),euro(p.forfait+d.forfait)],
 ['Rimborsi trasporto',euro(p.refund),euro(d.refund),euro(p.refund+d.refund)]
 ];
 if(p.unknown||d.unknown)totals.push(['Importi senza dettaglio riconciliato',euro(p.unknown),euro(d.unknown),euro(p.unknown+d.unknown)]);
 totals.push(['Totale',euro(p.total),euro(d.total),euro(p.total+d.total)]);
 return '<!doctype html><html lang="it"><head><meta charset="UTF-8"><style>'+
 '@page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;font-size:10px;color:#322a2b}h1{font-size:23px;margin:6px 0;color:#54121e}h2{font-size:14px;color:#54121e;margin:12px 0 5px}p{margin:5px 0;line-height:1.4}table{width:100%;border-collapse:collapse;table-layout:fixed;margin:8px 0 12px}thead{display:table-header-group}tr{page-break-inside:avoid}th,td{border:1px solid #e3d6cf;padding:5px;text-align:left;overflow-wrap:break-word;vertical-align:top}th{background:#fceacc;color:#54121e}.test{color:#8e1f2f;font-weight:bold}.note{font-size:9px;color:#675358}.totals tr:last-child td{font-weight:bold;background:#fff1c8}.totals{page-break-inside:avoid}</style></head><body>'+
 '<p class="test">Documento riservato</p><h1>Riepilogo delle prestazioni</h1><h2>'+esc(report.name)+'</h2>'+
 '<p>Periodo: '+esc(date(report.from))+' – '+esc(date(report.to))+' | Selezione: '+esc(labels[report.filter])+' | Prestazioni: '+report.rows.length+'</p>'+
 '<h2>Riepilogo economico</h2><table class="totals"><thead><tr><th style="width:40%">Voce</th><th>Saldato</th><th>Approvato da saldare (stima)</th><th>Totale</th></tr></thead><tbody>'+
 totals.map(r=>'<tr>'+r.map(td).join('')+'</tr>').join('')+'</tbody></table>'+
 '<p>In attesa o da verificare: '+sum.pending+' | Rifiutate: '+sum.rejected+' | Approvate con importo o pagamento da verificare: '+sum.unquantified+'</p>'+
 ((p.missingDuration+d.missingDuration)?'<p>Durate non disponibili per '+(p.missingDuration+d.missingDuration)+' prestazioni incluse nei totali economici.</p>':'')+
 '<h2>Dettaglio prestazioni</h2><table><thead><tr><th style="width:9%">Data</th><th style="width:12%">Orari</th><th style="width:17%">Attività</th><th style="width:11%">Durata</th><th style="width:11%">Verifica</th><th style="width:11%">Pagamento</th><th style="width:9%">Compenso ore</th><th style="width:8%">Forfait</th><th style="width:6%">Rimborsi</th><th style="width:6%">Totale</th></tr></thead><tbody>'+
 (rows||'<tr><td colspan="10">Nessuna prestazione nel periodo selezionato.</td></tr>')+'</tbody></table>'+
 ((report.rettifiche||[]).length?'<h2>Rettifiche delle prestazioni saldate</h2><p>Il dettaglio seguente è separato dai totali storici sopra riportati. Il monte ore utilizza i dati corretti.</p>'+report.rettifiche.map(a=>'<p>'+esc(date(a.originalDate)+' '+a.originalStart+'–'+a.originalEnd+' · '+a.originalActivity)+' → '+esc(date(a.date)+' '+a.start+'–'+a.end+' · '+a.activity)+' | Storico '+esc(euro(a.historicalCents))+' | Corretto '+esc(euro(a.correctedCents))+' | Differenza regolata '+esc((a.settledDeltaCents/100).toFixed(2)+' €')+' | Pendente '+esc((a.pendingDeltaCents/100).toFixed(2)+' €')+'</p>').join(''):'')+
 monteOreReportHtml_(report)+
 '<p class="note">Inf. = durata informativa, non retribuita a ore. n.d. = dato non disponibile o dettaglio non riconciliato. Le prestazioni in attesa, rifiutate o con anomalie non rientrano nei totali economici; gli importi delle prestazioni non saldate sono indicativi. Il documento non è una ricevuta di pagamento.</p></body></html>';
}
function blobReportPrestazioniPonteTest_(report){
 const filename='Prestazioni_'+(report.person==='sara'?'Sara':'Sonia')+'_'+report.from+'_'+report.to+'.pdf';
 return HtmlService.createHtmlOutput(htmlReportPrestazioniPonteTest_(report)).getAs('application/pdf').setName(filename);
}

/** Testo derivato dalla stessa selezione del PDF, senza note o dati di altre assistenti. */
function testoReportPrestazioniPonteTest_(report){
 const euro=c=>Number.isSafeInteger(c)&&c>=0?(c/100).toFixed(2).replace('.',',')+' €':'n.d.';
 const date=s=>String(s).split('-').reverse().join('/');
 const hours=m=>m===null?'n.d.':Math.floor(m/60)+' h '+(m%60)+' min';
 const labels={all:'Tutte',approved:'Approvate',pending:'In attesa o da verificare',paid:'Saldate',unpaid:'Non saldate',rejected:'Rifiutate'};
 const lines=['Documento riservato','Ciao '+report.name+',','Riepilogo prestazioni dal '+date(report.from)+' al '+date(report.to)+'.','Selezione: '+labels[report.filter],''];
 const sum={work:0,forfait:0,refund:0,unknown:0,paid:0,due:0,service:0,accomp:0,unquantified:0,pending:0};
 report.rows.forEach(r=>{
  const valid=Number.isSafeInteger(r.workCents)&&Number.isSafeInteger(r.forfaitCents)&&Number.isSafeInteger(r.refunds)&&r.workCents+r.forfaitCents+r.refunds===r.total;
  const eligible=r.paid||r.state==='Approvato'&&r.payment==='Non saldato'&&r.total!==null;
  if(eligible){
   if(r.minutes!==null)sum[r.accompaniment?'accomp':'service']+=r.minutes;
   if(valid){sum.work+=r.workCents;sum.forfait+=r.forfaitCents;sum.refund+=r.refunds;}else sum.unknown+=r.total;
   if(r.paid)sum.paid+=r.total;else sum.due+=r.total;
  }else if(r.state==='Approvato')sum.unquantified++;
  else if(['In attesa','Da verificare'].includes(r.state))sum.pending++;
  const detail=valid?(r.accompaniment?'Forfait '+euro(r.forfaitCents)+(r.workCents?' + compenso storico '+euro(r.workCents):''):'Compenso ore '+euro(r.workCents))+(r.accompaniment||r.refunds?' + rimborso '+euro(r.refunds):''):'Dettaglio economico da verificare';
  lines.push(date(r.date)+' '+r.start+'–'+r.end+' | '+r.activity+' | '+(r.accompaniment?'Durata informativa ':'Durata ')+hours(r.minutes)+' | '+detail+' | Totale '+euro(r.total)+' | '+r.state+', '+r.payment+(r.paid?'':r.state==='Approvato'&&r.payment==='Non saldato'?' (stima)':' (non liquidabile al momento)'));
 });
 if(!report.rows.length)lines.push('Nessuna prestazione nel periodo selezionato.');
 lines.push('','Riepilogo economico (solo saldate e approvate da saldare)','Ore retribuite: '+hours(sum.service),'Durata informativa accompagnamenti: '+hours(sum.accomp),'Compensi orari: '+euro(sum.work),'Forfait: '+euro(sum.forfait),'Rimborsi: '+euro(sum.refund));
 if(sum.unknown)lines.push('Importi senza dettaglio riconciliato: '+euro(sum.unknown));
 lines.push('Totale: '+euro(sum.paid+sum.due),'Già saldato: '+euro(sum.paid),'Da saldare (stima): '+euro(sum.due));
 if(sum.unquantified)lines.push('Prestazioni approvate da verificare: '+sum.unquantified);
 if(sum.pending)lines.push('Prestazioni in attesa o da verificare escluse dal totale: '+sum.pending);
 if((report.rettifiche||[]).length){lines.push('','Rettifiche (separate dai totali storici; monte ore sui dati corretti)');for(const a of report.rettifiche)lines.push(date(a.originalDate)+' '+a.originalStart+'–'+a.originalEnd+' · '+a.originalActivity+' → '+date(a.date)+' '+a.start+'–'+a.end+' · '+a.activity+' | Storico '+euro(a.historicalCents)+' | Corretto '+euro(a.correctedCents)+' | Regolato '+(a.settledDeltaCents/100).toFixed(2)+' € | Pendente '+(a.pendingDeltaCents/100).toFixed(2)+' €');}
 lines.push('','Grazie!','Il riepilogo non è una ricevuta di pagamento.');
 return {subject:'Riepilogo prestazioni – '+report.name+' – '+date(report.from)+' - '+date(report.to),body:lines.join('\n')};
}

function generaReportPrestazioniPonteTest_(p){
  const report=datiReportPrestazioniPonteTest_(p),blob=blobReportPrestazioniPonteTest_(report);
  const bytes=blob.getBytes();
  if(bytes.length<5||String.fromCharCode.apply(null,bytes.slice(0,5))!=='%PDF-')
    throw new Error('Conversione PDF non riuscita.');
  if(bytes.length>8000000)throw new Error('PDF troppo grande: riduci il periodo.');
  return {test:true,person:report.person,filename:blob.getName(),count:report.rows.length,
    mimeType:'application/pdf',base64:Utilities.base64Encode(bytes),message:testoReportPrestazioniPonteTest_(report)};
}


/** Monte ore TEST: monitoraggio indipendente da compensi, approvazioni e pagamenti. */
function monteDataValida_(s){
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<'2020-01-01'||s>'2100-12-31')return false;
 const d=new Date(s+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===s;
}
function monteGiorno_(s,n){return new Date(Date.parse(s+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);}
function monteLunedi_(s){return monteGiorno_(s,-((new Date(s+'T00:00:00Z').getUTCDay()+6)%7));}
function monteStoria_(book,person){
 const sh=book.getSheetByName('Monte ore assistenti');if(!sh)return [];
 const header=['ID persona','Decorrenza','Minuti settimanali','Data registrazione','Registrato da'];
 if(header.some((v,i)=>sh.getRange(1,1,1,5).getDisplayValues()[0][i]!==v))throw Error('Schema monte ore non valido.');
 const rows=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,5).getValues():[];
 const seen=new Set(),out=[];
 rows.forEach(r=>{
  if(String(r[0]).trim().toLowerCase()!==person)return;
  const from=dataPonte_(r[1]),minutes=Number(r[2]);
  if(!monteDataValida_(from)||r[2]===''||!Number.isSafeInteger(minutes)||minutes<0||minutes>10080||seen.has(from))throw Error('Storico monte ore non valido.');
  seen.add(from);out.push({from,minutes});
 });
 return out.sort((a,b)=>a.from.localeCompare(b.from));
}
function monteCalcola_(person,from,to,today,history,rows){
 if(!monteDataValida_(from)||!monteDataValida_(to)||from>to||(Date.parse(to)-Date.parse(from))/86400000>366)throw Error('Periodo non valido (massimo 367 giorni).');
 const weeks=[],map=new Map();let numerator=0,rounded=0;
 for(let day=from;day<=to;day=monteGiorno_(day,1)){
  const monday=monteLunedi_(day);
  if(!map.has(monday)){const w={week:monday,from:day,to:day,expected:0,actual:0,approved:0,pending:0,accomp:0,pendingAccomp:0,unknownDays:0,invalid:0};map.set(monday,w);weeks.push(w);}
  const w=map.get(monday);w.to=day;
  const rate=history.filter(h=>h.from<=day).pop();
  if(!rate){w.unknownDays++;continue;}
  numerator+=rate.minutes;const n=Math.round(numerator/7);w.expected+=n-rounded;rounded=n;
 }
 const seen=new Set();
 rows.forEach(r=>{
  if(r.person!==person||r.date<from||r.date>to||r.date>today||!['Approvato','In attesa','Da verificare'].includes(r.state))return;
  const w=map.get(monteLunedi_(r.date));if(!w)return;
  if(!r.id||seen.has(r.id)||!Number.isSafeInteger(r.minutes)||r.minutes<=0||!['Pulizie','Assistenza','Altro','Accompagnamento'].includes(r.activity)){w.invalid++;return;}
  seen.add(r.id);
  if(r.activity==='Accompagnamento')w[r.state==='Approvato'?'accomp':'pendingAccomp']+=r.minutes;
  else {w.actual+=r.minutes;w[r.state==='Approvato'?'approved':'pending']+=r.minutes;}
 });
 const total={expected:0,startedExpected:0,actual:0,approved:0,pending:0,accomp:0,pendingAccomp:0,unknownDays:0,invalid:0,missing:0,currentRemaining:0,futureExpected:0,extra:0};
 weeks.forEach(w=>{
  // A week is not overdue until its calendar Sunday has passed.
  w.phase=w.from>today?'future':monteGiorno_(w.week,6)<today?'closed':'current';
  w.complete=!w.unknownDays&&!w.invalid;
  const remaining=Math.max(0,w.expected-w.actual);
  w.missing=w.complete&&w.phase==='closed'?remaining:null;
  w.currentRemaining=w.complete&&w.phase==='current'?remaining:null;
  w.futureExpected=w.complete&&w.phase==='future'?w.expected:null;
  w.extra=w.complete&&w.phase!=='future'?Math.max(0,w.actual-w.expected):null;
  ['expected','actual','approved','pending','accomp','pendingAccomp','unknownDays','invalid'].forEach(k=>total[k]+=w[k]);
  if(w.phase!=='future')total.startedExpected+=w.expected;
  if(w.complete){total.missing+=w.missing||0;total.currentRemaining+=w.currentRemaining||0;total.futureExpected+=w.futureExpected||0;total.extra+=w.extra||0;}
  if(w.unknownDays)w.expected=null;
 });
 total.complete=!total.unknownDays&&!total.invalid;
 if(total.unknownDays)total.expected=null;
 total.net=total.complete?total.actual-total.startedExpected:null;
 if(!total.complete){total.startedExpected=null;total.missing=null;total.currentRemaining=null;total.futureExpected=null;total.extra=null;}
 const current=history.filter(h=>h.from<=today).pop()||null;
 return {person,name:person==='sara'?'Sara':'Sonia',from,to,today,current,history:history.slice().reverse(),weeks,total};
}
function leggiMonteOrePonteTest_(p){
 if(!p||Object.keys(p).sort().join(',')!=='from,person,to'||!['all','sara','sonia'].includes(p.person)||!monteDataValida_(p.from)||!monteDataValida_(p.to)||p.from>p.to||(Date.parse(p.to)-Date.parse(p.from))/86400000>366)throw Error('Filtri monte ore non validi.');
 const book=archivioPonte_(),sh=book.getSheetByName('Prestazioni');
 if(!sh)throw Error('Archivio prestazioni assente.');
 const h=sh.getRange(1,1,1,15).getDisplayValues()[0];
 if([[0,'ID prestazione'],[2,'Data servizio'],[3,'ID persona'],[5,'Ora inizio'],[6,'Ora fine'],[8,'Attività'],[14,'Stato verifica']].some(x=>h[x[0]]!==x[1]))throw Error('Schema prestazioni non valido.');
 const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
 const time=v=>v instanceof Date?Utilities.formatDate(v,'Europe/Rome','HH:mm'):String(v||'').trim();
 const mins=v=>{const m=/^([01]\d|2[0-3]):([0-5]\d)(?::00)?$/.exec(v);return m?+m[1]*60+ +m[2]:null;};
 const people=p.person==='all'?['sara','sonia']:[p.person];
 const original=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,22).getValues():[];
 const raw=righeEffettiveRettificheTest_(original,notifRegistroPrestazioniTest_(book));
 const rows=raw.filter(r=>people.includes(String(r[3]).trim().toLowerCase())).map(r=>{
  const a=mins(time(r[5])),b=mins(time(r[6]));return {id:String(r[0]||''),person:String(r[3]).trim().toLowerCase(),date:dataPonte_(r[2]),activity:String(r[8]).trim(),state:String(r[14]||'In attesa').trim(),minutes:a!==null&&b!==null&&b>a?b-a:null};
 });
 return {test:true,monteVersion:3,from:p.from,to:p.to,today,people:people.map(person=>monteCalcola_(person,p.from,p.to,today,monteStoria_(book,person),rows))};
}
function monteOreReportHtml_(report){
 try{
  const x=leggiMonteOrePonteTest_({person:report.person,from:report.from,to:report.to}).people[0],t=x.total;
  const h=m=>Number.isSafeInteger(m)?Math.floor(Math.abs(m)/60)+' h '+String(Math.abs(m)%60).padStart(2,'0')+' min':'n.d.';
  const signed=m=>m===null?'n.d.':(m<0?'−':m>0?'+':'')+h(m);
  const date=d=>d.split('-').reverse().join('/');
  const state={closed:'Conclusa',current:'In corso',future:'Futura'};
  const page=report.rows.length>=8||x.weeks.length>=4?'page-break-before:always;':'';
  return '<div style="'+page+'"><div style="page-break-inside:avoid"><h2>Monte ore – tutte le prestazioni del periodo</h2><p>Periodo completo: '+h(t.expected)+' previste | Lavorate registrate: '+h(t.actual)+' | Di cui approvate: '+h(t.approved)+' | Di cui non ancora approvate: '+h(t.pending)+'</p>'+
   '<p>Ore mancanti nelle settimane concluse: '+h(t.missing)+' | Ore ancora da effettuare nella settimana in corso: '+h(t.currentRemaining)+' | Ore programmate nelle settimane future: '+h(t.futureExpected)+'</p>'+
   '<p>Ore eccedenti nelle settimane iniziate: '+h(t.extra)+' | Differenza rispetto al monte ore delle settimane iniziate: '+signed(t.net)+'</p>'+
   '<p>Accompagnamenti registrati, fuori monte ore: '+h(t.accomp+t.pendingAccomp)+' (di cui non ancora approvati: '+h(t.pendingAccomp)+')</p></div>'+
   '<table><thead><tr><th>Settimana (intervallo selezionato)</th><th>Stato</th><th>Previste</th><th>Lavorate registrate</th><th>Di cui approvate</th><th>Di cui non ancora approvate</th><th>Mancanti (concluse)</th><th>Da effettuare / programmate</th><th>Eccedenti</th></tr></thead><tbody>'+x.weeks.map(w=>'<tr>'+[date(w.from)+' – '+date(w.to),state[w.phase],h(w.expected),h(w.actual),h(w.approved),h(w.pending),w.phase==='closed'?h(w.missing):'—',w.phase==='future'?h(w.futureExpected):w.phase==='current'?h(w.currentRemaining):'—',w.phase==='future'?'—':h(w.extra)].map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+
   '<p class="note">Situazione al '+date(x.today)+'. Una settimana da lunedì a domenica è conclusa solo dal lunedì successivo. Le ore future non sono mancanze; le ore ancora da effettuare nella settimana in corso non sono deficit definitivi. Obiettivi proporzionati ai giorni selezionati; minuti arrotondati cumulativamente. Le ore non ancora approvate sono incluse a titolo informativo; prestazioni rifiutate, annullate e accompagnamenti esclusi. Nessun blocco, riporto o effetto sui compensi. Il monte ore è indipendente dal filtro delle prestazioni nel report.'+(t.unknownDays?' Giorni senza configurazione: '+t.unknownDays+'.':'')+(t.invalid?' Prestazioni da verificare: '+t.invalid+'.':'')+'</p></div>';
 }catch(e){return '<h2>Monte ore</h2><p>Riepilogo monte ore non disponibile.</p>';}
}

function monteOrePersonaleTest(token,from,to){const person=identitaLinkPersonale_(token).toLowerCase();const r=leggiMonteOrePonteTest_({person,from,to});if(identitaLinkPersonale_(token).toLowerCase()!==person)throw Error('Accesso non autorizzato.');return r;}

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
function mailReportInvia_(scope,recipient,filename,base64,ticket,verify){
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
  const subject='Documento riservato – '+(filename.startsWith('Pressione_')?'diario pressione':'report prestazioni');
  const body='Documento riservato in allegato. Non inoltrare senza autorizzazione.';
  entries.push({scope,nonce:t.nonce,day,expires:t.expires});props.setProperty('REPORT_MAIL_STATE_TEST',JSON.stringify({day,entries}));
  MailApp.sendEmail({to:recipient,subject,body,attachments:[Utilities.newBlob(bytes,'application/pdf',filename)],name:'Gestionale Marianna'});
  return {test:true,sent:true};
 }finally{lock.releaseLock();}
}

function mailReportRecapitoPersonale_(person){
 if(!['sara','sonia'].includes(person))throw Error('Accesso non autorizzato.');
 const email=String(PropertiesService.getScriptProperties().getProperty('REPORT_'+person.toUpperCase()+'_EMAIL')||'').trim();
 return {email:mailReportEmailValida_(email)?email:''};
}
function inviaReportPersonaleTest(token,recipient,filename,base64,ticket,confirmed){
 if(confirmed!==true)throw Error('Conferma esplicita necessaria.');
 const person=identitaLinkPersonale_(token).toLowerCase();
 const verify=()=>{if(identitaLinkPersonale_(token).toLowerCase()!==person||mailReportRecapitoPersonale_(person).email!==recipient)throw Error('Accesso non autorizzato o recapito modificato.');};verify();
 return mailReportInvia_('personale:'+person,recipient,filename,base64,ticket,verify);
}
function verificaAutorizzazioneEmailPersonaleTest(){verificaEditorPersonale_();return {test:true,mailAvailable:MailApp.getRemainingDailyQuota()>0};}

function notifichePersonaleTest(token){const person=identitaLinkPersonale_(token).toLowerCase();return notifListCoreTest_(archivioPersonaleTest_(),'staff',person);}
function leggiNotificaPersonaleTest(token,id,all){const person=identitaLinkPersonale_(token).toLowerCase();return notifMarkCoreTest_(archivioPersonaleTest_(),'staff',person,String(id||''),all===true);}

/** Request-local read reuse, only for the authenticated personal summary. */
function letturaRiepilogoPersonale_(book){
 const cache=new Map();
 return function(name,headers){
  let entry=cache.get(name);
  if(!entry||entry.head.length<headers.length){
   const sh=book.getSheetByName(name);if(!sh)throw Error('Scheda assente: '+name);
   const head=sh.getRange(1,1,1,headers.length).getDisplayValues()[0],n=sh.getLastRow();
   entry={head,rows:n>1?sh.getRange(2,1,n-1,headers.length).getValues():[]};cache.set(name,entry);
  }
  if(headers.some((v,i)=>v!==null&&v!==entry.head[i]))throw Error('Schema non valido: '+name);
  return entry.rows.map(row=>row.slice(0,headers.length));
 };
}


/** Read-only staff report preparation. Identity comes exclusively from personal token.
 * The central signed writer is not connected yet. Never store reports in this project.
 */
function datiSegnalazionePersonaleTest(token,id){
 const person=identitaLinkPersonale_(token).toLowerCase();
 if(typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('Prestazione non disponibile.');
 const book=archivioPersonaleTest_(),sh=book.getSheetByName('Prestazioni');
 if(!sh)throw Error('Archivio non disponibile.');
 const h=sh.getRange(1,1,1,22).getDisplayValues()[0];
 if(h[0]!=='ID prestazione'||h[2]!=='Data servizio'||h[3]!=='ID persona'||h[5]!=='Ora inizio'||h[6]!=='Ora fine'||h[8]!=='Attività'||h[14]!=='Stato verifica')throw Error('Schema non valido.');
 const n=sh.getLastRow();if(n>30001)throw Error('Archivio troppo grande.');
 const rows=n>1?sh.getRange(2,1,n-1,22).getValues():[];
 const hits=rows.filter(r=>String(r[0])===id);
 if(hits.length!==1||String(hits[0][3]).trim().toLowerCase()!==person||String(hits[0][14]).trim()==='Annullato')throw Error('Prestazione non disponibile.');
 const r=hits[0],time=v=>v instanceof Date?Utilities.formatDate(v,'Europe/Rome','HH:mm'):String(v||'').trim();
 if(identitaLinkPersonale_(token).toLowerCase()!==person)throw Error('Accesso non autorizzato.');
 return {test:true,id,person,date:dataPonte_(r[2]),start:time(r[5]),end:time(r[6]),activity:String(r[8]),state:String(r[14]||'In attesa'),canSave:false};
}
function anteprimaSegnalazionePersonaleTest(token,id,category,description){
 const d=datiSegnalazionePersonaleTest(token,id);
 if(!['DATA_ORARIO','ATTIVITA','RIMBORSI','NOTE','ALTRO'].includes(category)||typeof description!=='string'||!description.trim()||description.trim().length>500||/[\u0000-\u001f]/.test(description.trim()))throw Error('Categoria o descrizione non valida.');
 return {test:true,id:d.id,person:d.person,category,description:description.trim(),canSave:false};
}

/** Own correction and report history, including cancelled shifts absent from ordinary report. */
function storicoCorrezioniPersonaleTest(token){
 const person=identitaLinkPersonale_(token).toLowerCase(),book=archivioPersonaleTest_();
 const history=storicoCorrezioniVisibileTest_(notifRegistroPrestazioniTest_(book),'staff',person);
 if(identitaLinkPersonale_(token).toLowerCase()!==person)throw Error('Accesso non autorizzato.');
 return {test:true,person,corrections:history.corrections.slice(0,200),reports:history.reports.slice(0,200),extra:Math.max(0,history.corrections.length-200)+Math.max(0,history.reports.length-200)};
}

/** Called only after token verification, with local lock held through the remote write.
 * Never send the personal access token or use the administrator secret.
 * Once central mode is selected, do not fall back to the local spreadsheet.
 */
function registraPersonaleCentraleTest_(props,person,data){
 const url=String(props.getProperty('STAFF_CENTRAL_URL_PROD')||'').trim(),key=String(props.getProperty('STAFF_CENTRAL_SECRET_PROD')||'');
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||key.length<64||key===String(props.getProperty('BRIDGE_SECRET')||'')||
    props.getProperty('SPREADSHEET_ID')!==prodArchiveId_()||!MARIANNA.allowedPeople.includes(person)||data.person!==person.toLowerCase()||
    typeof data.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(data.id))return pageResult_(false,'Servizio centrale non configurato.');
 const timestamp=Date.now(),nonce=Utilities.getUuid(),action='staffRegistraPrestazioneTest',body=JSON.stringify(data);
 const signed=['staff-central-v2-PROD',timestamp,nonce,data.person,action,body].join('\n');
 const signature=Utilities.computeHmacSha256Signature(signed,key).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
 try{
  const response=UrlFetchApp.fetch(url,{method:'post',contentType:'application/json',muteHttpExceptions:true,followRedirects:true,
    payload:JSON.stringify({version:2,person:data.person,action,data,timestamp,nonce,signature})});
  if(response.getResponseCode()!==200)throw Error('Risposta non confermata.');
  const result=JSON.parse(response.getContentText()),r=result&&result.data;
  if(!result||result.ok!==true||result.environment!=='PROD'||result.test!==true||!r||r.test!==true)throw Error('Esito non confermato.');
  if(r.conflict===true)return pageResult_(false,'Esiste già una prestazione sovrapposta oppure i dati sono da verificare. Nessuna nuova registrazione.','duplicate');
  if(r.id!==data.id||typeof r.duplicate!=='boolean')throw Error('Esito non confermato.');
  return pageResult_(true,'Prestazione inviata. Rimane in attesa di verifica e approvazione.');
 }catch(e){return pageResult_(false,'Invio non confermato. Controlla il riepilogo prima di riprovare.');}
}


/** Staff-only central report RPC. Hold the local identity/revocation lock during
 * the call; no access token or admin secret is sent to the central service. */
function chiamaSegnalazioneCentraleTest_(token,action,input){
 if(!['staffAnteprimaSegnalazioneTest','staffSalvaSegnalazioneTest'].includes(action))throw Error('Operazione non autorizzata.');
 const lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw Error('Servizio occupato.');
 try{
  const person=identitaLinkPersonale_(token).toLowerCase(),props=PropertiesService.getScriptProperties();
  const url=String(props.getProperty('STAFF_CENTRAL_URL_PROD')||'').trim(),key=String(props.getProperty('STAFF_CENTRAL_SECRET_PROD')||'');
  if(props.getProperty('STAFF_CENTRAL_WRITES_PROD')!=='true'||props.getProperty('SPREADSHEET_ID')!==prodArchiveId_()||
    !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||key.length<64||key===String(props.getProperty('BRIDGE_SECRET')||''))throw Error('Servizio centrale non disponibile.');
  const data=Object.assign({},input,{person}),timestamp=Date.now(),nonce=Utilities.getUuid(),body=JSON.stringify(data);
  if(body.length>2000)throw Error('Richiesta troppo grande.');
  const signed=['staff-central-v2-PROD',timestamp,nonce,person,action,body].join('\n');
  const signature=Utilities.computeHmacSha256Signature(signed,key).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
  const response=UrlFetchApp.fetch(url,{method:'post',contentType:'application/json',muteHttpExceptions:true,followRedirects:true,
    payload:JSON.stringify({version:2,person,action,data,timestamp,nonce,signature})});
  if(response.getResponseCode()!==200)throw Error('Risposta non confermata.');
  const result=JSON.parse(response.getContentText());
  if(!result||result.ok!==true||result.environment!=='PROD'||result.test!==true||!result.data||result.data.test!==true)throw Error('Operazione non confermata.');
  if(identitaLinkPersonale_(token).toLowerCase()!==person)throw Error('Accesso non autorizzato.');
  return result.data;
 }finally{lock.releaseLock();}
}
function preparaInvioSegnalazionePersonaleTest(token,id,category,description,requestId){
 const local=anteprimaSegnalazionePersonaleTest(token,id,category,description);
 if(PropertiesService.getScriptProperties().getProperty('STAFF_CENTRAL_WRITES_PROD')!=='true')return local;
 return chiamaSegnalazioneCentraleTest_(token,'staffAnteprimaSegnalazioneTest',{shiftId:id,category,description:local.description,requestId});
}
function inviaSegnalazionePersonaleTest(token,command,digest,confirmed){
 if(typeof command!=='string'||command.length>1600||confirmed!==true||typeof digest!=='string'||!/^[0-9a-f]{64}$/.test(digest))throw Error('Conferma non valida.');
 const cmd=JSON.parse(command);
 if(!cmd||cmd.action!=='SEGNALA')throw Error('Operazione non disponibile.');
 return chiamaSegnalazioneCentraleTest_(token,'staffSalvaSegnalazioneTest',{command,digest,confirmed});
}
