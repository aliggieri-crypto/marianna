/**
 * Marianna — pannello amministratore di TEST.
 * Progetto Apps Script SEPARATO dal servizio pubblico Prestazioni.gs.
 * Distribuire come app web: esegui come "Me", accesso "Solo io".
 *
 * Impostare nelle proprietà script (non in GitHub):
 * SPREADSHEET_ID = ID dell'ARCHIVIO DI PROVA
 * ADMIN_EMAIL = email dell'amministratore
 *
 * Non aggiungere queste funzioni al progetto Apps Script pubblico!
 */

const ADMIN_TEST = Object.freeze({
  sheet: 'Prestazioni',
  audit: 'Audit',
  statuses: ['Approvato', 'Da verificare', 'Rifiutato'],
  headers: ['ID prestazione', 'Data servizio', 'Persona', 'Ora inizio',
    'Ora fine', 'Stato verifica', 'ID utente approvatore', 'Data approvazione',
    'Stato pagamento'],
  indexes: [0, 2, 4, 5, 6, 14, 17, 18, 21]
});

function doGet() {
  checkAdmin_();
  return HtmlService.createHtmlOutputFromFile('Admin')
    .setTitle('Marianna · approvazioni TEST')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * Eseguire prima del deployment. Non modifica alcun dato.
 */
function verificaAdminTest() {
  const who = checkAdmin_();
  const sheet = getPrestazioniSheet_();
  const book = sheet.getParent();
  if (!book.getSheetByName(ADMIN_TEST.audit)) {
    throw new Error('Manca la scheda Audit.');
  }
  console.log('Configurazione amministratore di TEST verificata.');
  console.log('Accesso autorizzato per: ' + who);
  console.log('Archivio: ' + book.getName());
  console.log('Registrazioni presenti: ' + Math.max(0, sheet.getLastRow() - 1));
}

function getPrestazioniTest() {
  const who = checkAdmin_();
  const sheet = getPrestazioniSheet_();
  const last = sheet.getLastRow();
  if (last < 2) return { user: who, rows: [], test: true };
  const raw = sheet.getRange(2, 1, last - 1, 22).getValues();
  const rates=tariffeSchedePrestazioni_(sheet.getParent());
  const result = raw.map(function(row) {
    return {
      id: String(row[0] || ''),
      date: isoDate_(row[2]),
      person: String(row[4] || ''),
      start: clock_(row[5]),
      end: clock_(row[6]),
      hours: row[7] === '' ? '' : String(row[7]),
      activity: String(row[8] || ''),
      compensation:dettaglioSchedaPrestazione_(row,clock_(row[5]),clock_(row[6]),rates.get(String(row[3]||'').trim().toLowerCase())??null),
      status: String(row[14] || 'In attesa'),
      source: String(row[16] || ''),
      note: String(row[19] || ''),
      paid: String(row[21] || ''),
      approvedAt: isoDateTime_(row[18])
    };
  }).filter(function(p) { return p.id; });
  result.sort(function(a,b){
    const clock=function(v){const m=/^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(v||'').trim());return m?m[1].padStart(2,'0')+':'+m[2]:'';};
    return b.date.localeCompare(a.date)||clock(b.start).localeCompare(clock(a.start))||clock(b.end).localeCompare(clock(a.end))||a.person.localeCompare(b.person,'it')||a.id.localeCompare(b.id);
  });
  return { user: who, rows: result, test: true };
}

function aggiornaStatoTest(id,status) {
  checkAdmin_();
  return chiamaPonteAdminTest_('adminAggiornaStatoTest',{
    id:String(id||''),status:String(status||'')
  });
}

function checkAdmin_() {
  const props = PropertiesService.getScriptProperties();
  const expected = String(props.getProperty('ADMIN_EMAIL') || '').toLowerCase().trim();
  const active = String(Session.getActiveUser().getEmail() || '').toLowerCase().trim();
  if (!expected || !active || active !== expected) {
    throw new Error('Accesso non autorizzato. Verifica le impostazioni del progetto.');
  }
  return active;
}

function getPrestazioniSheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('Manca SPREADSHEET_ID nelle proprietà script.');
  const book = SpreadsheetApp.openById(id);
  if (!/archivio test prestazioni/i.test(book.getName())) {
    throw new Error('Protezione attiva: collegare soltanto la copia di test.');
  }
  const sheet = book.getSheetByName(ADMIN_TEST.sheet);
  if (!sheet) throw new Error('Scheda Prestazioni mancante.');
  const values = sheet.getRange(1, 1, 1, 22).getDisplayValues()[0];
  ADMIN_TEST.indexes.forEach(function(index, i) {
    if (values[index] !== ADMIN_TEST.headers[i]) {
      throw new Error('Colonna ' + (index + 1) + ' non conforme: ' + values[index]);
    }
  });
  return sheet;
}

function isoDate_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, 'Europe/Rome', 'yyyy-MM-dd');
  }
  const s = String(value || '').trim();
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  return match ? match[3] + '-' + match[2] + '-' + match[1] : s;
}

function clock_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, 'Europe/Rome', 'HH:mm');
  }
  const str = String(value || '').trim();
  const match = /^(\d{1,2}:\d{2})(?::\d{2})?$/.exec(str);
  return match ? match[1].padStart(5, '0') : str;
}

function isoDateTime_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, 'Europe/Rome', 'dd/MM/yyyy HH:mm');
  }
  return String(value || '');
}

function calcoloSchedaPrestazione_(row,minutes,rate){
  if(!Number.isSafeInteger(minutes)||minutes<=0)throw new Error('Durata non valida.');
  const activity=String(row[8]||'').trim();
  const refund=denaroSchedaPrestazione_(row[10]),forfait=denaroSchedaPrestazione_(row[11]);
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


function denaroSchedaPrestazione_(v){const n=centsSaldoTest_(v,true);if(n===null)throw Error('Importo non valido.');return n;}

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
