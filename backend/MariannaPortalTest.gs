/**
 * Marianna — portale riservato di prova. PROGETTO APPS SCRIPT SEPARATO.
 * NON aggiungere al backend pubblico né al progetto delle approvazioni.
 *
 * Proprietà private: SPREADSHEET_ID, PORTAL_USER_EMAIL.
 * Se Session.getActiveUser().getEmail() è vuota: accesso NEGATO.
 * Per la prova si può impostare PORTAL_USER_EMAIL uguale al proprio account
 * e distribuire SOLO IO, per vedere i diritti limitati senza invitare Marianna.
 * Non usare "Chiunque" per provare le autorizzazioni.
 */
const MP_TEST = Object.freeze({
  sheets: {expense:'Spese', categories:'Categorie spese', income:'Entrate ricevute',
    pension:'Pensioni', audits:'Audit', balances:'Saldi Poste', cash:'Saldi contanti'},
  sources: ['Poste','Contanti','Non specificato'],
  maxCents:100000000
});

function doGet() {
  checkMarianna_();
  return HtmlService.createHtmlOutputFromFile('Marianna')
    .setTitle('Marianna · area personale TEST')
    .addMetaTag('viewport','width=device-width, initial-scale=1');
}

function verificaAccessoMariannaTest() {
  const who=checkMarianna_();
  const book=archivioMarianna_();
  console.log('Portale limitato di TEST configurato.');
  console.log('Identità autorizzata: '+who);
  console.log('Archivio di prova: '+book.getName());
  return true;
}

function checkMarianna_() {
  const props=PropertiesService.getScriptProperties();
  const expected=String(props.getProperty('PORTAL_USER_EMAIL')||'').trim().toLowerCase();
  const active=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase();
  if(!expected||!active||expected!==active)
    throw new Error('Accesso non autorizzato: identità Google non verificata.');
  return active;
}
function archivioMarianna_() {
  const id=PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if(!id)throw new Error('Archivio non configurato.');
  const book=SpreadsheetApp.openById(id);
  if(!/archivio test prestazioni/i.test(book.getName()))
    throw new Error('Protezione attiva: solo archivio TEST.');
  return book;
}
function schedaMarianna_(book,name,columns,headers) {
  const sheet=book.getSheetByName(name);
  if(!sheet)throw new Error('Manca la scheda '+name);
  const values=sheet.getRange(1,1,1,columns).getDisplayValues()[0];
  Object.keys(headers).forEach(function(n) {
    const idx=Number(n);
    if(values[idx]!==headers[n])throw new Error('Schema non conforme: '+name);
  });
  return sheet;
}
function rowsMarianna_(sheet,cols) {
  const last=sheet.getLastRow();
  return last<2?[]:sheet.getRange(2,1,last-1,cols).getValues()
    .filter(function(r){return String(r[0]||'').trim();});
}
function euroCentsMarianna_(value) {
  const str=String(value===undefined||value===null?'':value).trim();
  if(!/^\d{1,8}([.,]\d{1,2})?$/.test(str))throw new Error('Importo non valido.');
  const cents=Math.round(Number(str.replace(',','.'))*100);
  if(!Number.isSafeInteger(cents)||cents<=0||cents>MP_TEST.maxCents)
    throw new Error('Importo fuori limite.');
  return cents;
}
function dateMarianna_(value) {
  if(value instanceof Date)
    return Utilities.formatDate(value,'Europe/Rome','yyyy-MM-dd');
  const str=String(value||'').trim();
  if(/^\d{2}\/\d{2}\/\d{4}$/.test(str)) {
    const s=str.split('/');
    return s[2]+'-'+s[1]+'-'+s[0];
  }
  return str;
}
function validDateMarianna_(v) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const parts=v.split('-').map(Number);
  const d=new Date(Date.UTC(parts[0],parts[1]-1,parts[2]));
  return d.getUTCFullYear()===parts[0]&&d.getUTCMonth()===parts[1]-1&&d.getUTCDate()===parts[2]&&parts[0]>=2020&&parts[0]<=2100;
}
function readCentsMarianna_(v) {
  const n=Number(String(v===null||v===undefined||v===''?0:v).replace(',','.'));
  if(!Number.isFinite(n))throw new Error('Importo non valido nell’archivio.');
  return Math.round(n*100);
}
function getPortaleMariannaTest(start,end) {
  const user=checkMarianna_();
  if(!validDateMarianna_(start)||!validDateMarianna_(end)||start>end)
    throw new Error('Periodo non valido.');
  const book=archivioMarianna_();
  const c=schedaMarianna_(book,MP_TEST.sheets.categories,5,{0:'ID categoria',1:'Nome categoria',2:'Attiva'});
  const e=schedaMarianna_(book,MP_TEST.sheets.expense,9,{0:'ID spesa',2:'Data spesa',3:'Categoria',5:'Importo (€)',8:'Fonte pagamento'});
  const cat=rowsMarianna_(c,5).filter(function(r){return String(r[2]).trim().toLowerCase()==='sì';})
    .map(function(r){return {id:String(r[0]),name:String(r[1]),order:Number(r[3])||1000};})
    .sort(function(a,b){return a.order-b.order;});
  let total=0;
  const recent=rowsMarianna_(e,9).map(function(r){
    return {date:dateMarianna_(r[2]),category:String(r[3]),description:String(r[4]),
      cents:readCentsMarianna_(r[5]),source:String(r[8]||'Non specificato')};
  }).filter(function(r){return r.date>=start&&r.date<=end;})
    .sort(function(a,b){return b.date.localeCompare(a.date);});
  recent.forEach(function(r){total+=r.cents;});
  return {role:'marianna',user:user,categories:cat,expenseCents:total,
    expenses:recent.slice(0,100),extraExpenses:Math.max(0,recent.length-100),
    start:start,end:end,test:true,
    permissions:{viewExpenses:true,createExpenses:true,approveShifts:false,
      settlePayments:false,editCategories:false,editPension:false,editUsers:false}};
}

/** Unica operazione di scrittura consentita alla persona con ruolo Marianna. */
function salvaSpesaMariannaTest(id,date,categoryId,description,amount,source,notes) {
  const who=checkMarianna_();
  const key=String(id||'').trim();
  if(!/^mexp-[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(key))
    throw new Error('Identificativo non valido.');
  if(!validDateMarianna_(date))throw new Error('Data non valida.');
  const cents=euroCentsMarianna_(amount);
  const desc=String(description||'').trim(),note=String(notes||'').trim();
  if(!desc||desc.length>180||note.length>400||/^[=+@]/.test(desc)||/^[=+@]/.test(note))
    throw new Error('Descrizione o note non valide.');
  if(MP_TEST.sources.indexOf(source)<0)throw new Error('Fonte pagamento non valida.');
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('Archivio occupato, riprova.');
  try {
    const book=archivioMarianna_();
    const c=schedaMarianna_(book,MP_TEST.sheets.categories,5,{0:'ID categoria',1:'Nome categoria',2:'Attiva'});
    const categories=rowsMarianna_(c,5);
    const chosen=categories.filter(function(r){
      return String(r[0])===String(categoryId)&&String(r[2]).trim().toLowerCase()==='sì';
    });
    if(chosen.length!==1)throw new Error('Categoria non disponibile.');
    const e=schedaMarianna_(book,MP_TEST.sheets.expense,9,{0:'ID spesa',2:'Data spesa',8:'Fonte pagamento'});
    const prev=rowsMarianna_(e,9).filter(function(r){return String(r[0])===key;});
    if(prev.length){
      if(prev.length!==1||dateMarianna_(prev[0][2])!==date||
        String(prev[0][3])!==String(chosen[0][1])||String(prev[0][4])!==desc||
        readCentsMarianna_(prev[0][5])!==cents||
        String(prev[0][8]||'Non specificato')!==source||String(prev[0][7]||'')!==note)
        throw new Error('ID duplicato con dati differenti.');
      return {id:key,duplicate:true};
    }
    const now=new Date();
    e.appendRow([key,now,date,String(chosen[0][1]),desc,cents/100,who,note,source]);
    const audit=schedaMarianna_(book,MP_TEST.sheets.audits,6,{0:'Data e ora',1:'Operazione'});
    audit.appendRow([now,'SPESA_MARIANNA_TEST',who,'marianna',key,
      desc+' · '+(cents/100).toFixed(2)+' euro · '+source]);
    return {id:key,duplicate:false};
  }finally{lock.releaseLock();}
}
