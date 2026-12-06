/**
 * Marianna - endpoint pubblico per registrare prestazioni lavorative.
 *
 * NON ancora installato o distribuito. Incollare l'intero file nel progetto
 * Apps Script associato al NUOVO archivio Google Sheets.
 *
 * Eseguire UNA SOLA VOLTA configuraAccessiPersonale() nell'editor del
 * progetto associato: genera codici casuali e proprietà riservate, senza
 * mettere alcun segreto su GitHub. I codici sono mostrati esclusivamente
 * nel log dell'editor al momento dell'attivazione, da comunicare privatamente.
 *
 * Per la prima prova utilizzare uno spreadsheet di test, NON l'archivio reale.
 *
 * Distribuzione: web app, esegui come proprietario, accesso pubblico solo
 * per l'endpoint delle prestazioni. NON esporre azioni di amministrazione.
 *
 * La verifica dei compensi, l'approvazione e i pagamenti NON fanno parte
 * di questo endpoint: saranno implementati con un backend autenticato.
 */

const MARIANNA = Object.freeze({
  sheet: 'Prestazioni',
  // Blocco di sicurezza: questo backend può usare SOLO lo spreadsheet di prova.
  // Non rimuovere per una pubblicazione definitiva: predisporre un backend separato.
  testSpreadsheetId: '1JFQe0cWCl1ZOqbFTdcpelgO_-AuzmrNX8tWEYgy4Ilo',
  allowedPeople: ['Sara', 'Sonia'],
  allowedActivities: ['Pulizie', 'Assistenza', 'Accompagnamento', 'Altro']
});

/**
 * Configurazione iniziale da eseguire MANUALMENTE nell'editor del foglio.
 * Non sovrascrive i codici esistenti: per cambiarli occorre una procedura
 * di rigenerazione deliberata.
 */
function configuraAccessiPersonale() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book || book.getId() !== MARIANNA.testSpreadsheetId ||
      !book.getSheetByName(MARIANNA.sheet)) {
    throw new Error('Protezione attiva: solo archivio test autorizzato.');
  }
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('CODE_SALT') ||
      props.getProperty('SARA_CODE_HASH') ||
      props.getProperty('SONIA_CODE_HASH')) {
    throw new Error('Accessi già configurati. Non rigenerare i codici.');
  }
  const salt = Utilities.getUuid() + Utilities.getUuid();
  const sara = Utilities.getUuid().replace(/-/g, '') +
    Utilities.getUuid().replace(/-/g, '');
  const sonia = Utilities.getUuid().replace(/-/g, '') +
    Utilities.getUuid().replace(/-/g, '');
  props.setProperties({
    'SPREADSHEET_ID': book.getId(),
    'CODE_SALT': salt,
    'SARA_CODE_HASH': digestHex_(salt + ':' + sara),
    'SONIA_CODE_HASH': digestHex_(salt + ':' + sonia)
  }, false);
  console.log('Configurazione riuscita. Copia subito i codici in un luogo privato:');
  console.log('Codice Sara: ' + sara);
  console.log('Codice Sonia: ' + sonia);
  console.log('Non pubblicare i codici, non inserirli su GitHub e non inviarli in chat.');
}


/**
 * Cambia i codici scelti dall'amministratore SOLO nella copia TEST.
 * Inserire NUOVO_CODICE_SARA e NUOVO_CODICE_SONIA nelle proprietà script,
 * eseguire questa funzione dall'editor e cancellare le due proprietà temporanee.
 * PIN a quattro cifre: consentiti solo durante la sperimentazione con dati fittizi.
 */
function impostaCodiciSceltiTest() {
  const props=PropertiesService.getScriptProperties();
  const id=props.getProperty('SPREADSHEET_ID');
  if(!id)throw new Error('Backend non configurato.');
  const book=SpreadsheetApp.openById(id);
  if(book.getId()!==MARIANNA.testSpreadsheetId ||
     !/archivio test prestazioni/i.test(book.getName()))
    throw new Error('PIN brevi vietati fuori dall\'archivio TEST autorizzato.');
  const sara=String(props.getProperty('NUOVO_CODICE_SARA')||'');
  const sonia=String(props.getProperty('NUOVO_CODICE_SONIA')||'');
  if(!/^\d{4}$/.test(sara)||!/^\d{4}$/.test(sonia)||sara===sonia)
    throw new Error('Impostare due PIN di quattro cifre distinti.');
  const salt=props.getProperty('CODE_SALT');
  if(!salt||salt.length<32)throw new Error('Eseguire prima configuraAccessiPersonale.');
  props.setProperties({
   'SARA_CODE_HASH':digestHex_(salt+':'+sara),
   'SONIA_CODE_HASH':digestHex_(salt+':'+sonia),
   'ALLOW_SHORT_TEST_PINS':'true'
  },false);
  props.deleteProperty('NUOVO_CODICE_SARA');
  props.deleteProperty('NUOVO_CODICE_SONIA');
  console.log('PIN di prova aggiornati per Sara e Sonia; valori non riportati nel log.');
}

/** Controllo manuale di configurazione; non invia dati. */
function verificaConfigurazione() {
  const props = PropertiesService.getScriptProperties();
  const sheetId = props.getProperty('SPREADSHEET_ID');
  if (!sheetId) throw new Error('Manca SPREADSHEET_ID.');
  if (sheetId !== MARIANNA.testSpreadsheetId)
    throw new Error('Protezione attiva: lo spreadsheet non è l’archivio test autorizzato.');
  const book = SpreadsheetApp.openById(sheetId);
  const sheet = book.getSheetByName(MARIANNA.sheet);
  if (!sheet) throw new Error('Manca la scheda Prestazioni.');
  const header = sheet.getRange(1, 1, 1, 22).getDisplayValues()[0];
  const required = [[0,'ID prestazione'],[2,'Data servizio'],
    [4,'Persona'],[5,'Ora inizio'],[6,'Ora fine'],[14,'Stato verifica'],
    [21,'Stato pagamento']];
  for (const [index, title] of required) {
    if (header[index] !== title) {
      throw new Error('Colonna ' + (index + 1) + ': atteso ' + title);
    }
  }
  if (!props.getProperty('SARA_CODE_HASH') ||
      !props.getProperty('SONIA_CODE_HASH')) {
    throw new Error('Codici del personale non configurati.');
  }
  console.log('Configurazione verificata. Nessun dato modificato.');
}

function doGet() {
  return HtmlService.createHtmlOutput(
    '<!doctype html><html lang="it"><meta charset="utf-8">' +
    '<title>Servizio Marianna</title><p>Endpoint prestazioni attivo. ' +
    'Apri il modulo sul sito Marianna.</p></html>'
  ).setTitle('Servizio Marianna');
}

function doPost(event) {
  try {
    const p = (event && event.parameter) || {};
    const props = PropertiesService.getScriptProperties();
    const sheetId = props.getProperty('SPREADSHEET_ID');
    const salt = props.getProperty('CODE_SALT');
    if (!sheetId || !salt || salt.length < 32) {
      return pageResult_(false, 'Servizio non ancora configurato.');
    }
    // Fail-closed: nessuna registrazione se l'ID del foglio cambia.
    if (sheetId !== MARIANNA.testSpreadsheetId) {
      return pageResult_(false, 'Archivio non autorizzato. Registrazione bloccata.');
    }

    // Campo esca antispam, da aggiungere al modulo quando sarà operativo.
    if (p.website) return pageResult_(false, 'Richiesta non valida.');

    const person = String(p.persona || '').trim();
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
    const code = String(p.codice || '');

    if (!MARIANNA.allowedPeople.includes(person) ||
        !MARIANNA.allowedActivities.includes(activity) ||
        !isValidIsoDate_(date) ||
        !isValidClock_(start) ||
        !isValidClock_(end) ||
        minutes_(end) <= minutes_(start) ||
        !code || code.length > 200 ||
        !(code.length >= 16 || (code.length === 4 &&
          props.getProperty('ALLOW_SHORT_TEST_PINS') === 'true' &&
          /archivio test prestazioni/i.test(SpreadsheetApp.openById(sheetId).getName())))) {
      return pageResult_(false, 'Controlla i campi e riprova.');
    }

    const expected = props.getProperty(person.toUpperCase() + '_CODE_HASH');
    const received = digestHex_(salt + ':' + code);
    if (!expected || !sameHex_(expected, received)) {
      return pageResult_(false, 'Codice personale non valido.');
    }

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) {
      return pageResult_(false, 'Servizio occupato. Riprova.');
    }
    try {
      const book = SpreadsheetApp.openById(sheetId);
      if (book.getId() !== MARIANNA.testSpreadsheetId ||
          !/archivio test prestazioni/i.test(book.getName())) {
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
        ? sheet.getRange(2, 1, count - 1, 7).getValues()
        : [];

      // Schema attuale: C=data servizio, E=persona, F/G=orari.
      for (const row of existing) {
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
      if(accomp){
        const ps=book.getSheetByName('Persone');
        if(!ps||ps.getRange(1,6).getDisplayValue()!=='Forfait accompagnamento (€)')
          return pageResult_(false,'Configurazione forfait non disponibile.');
        const pn=ps.getLastRow(),pr=pn>1?ps.getRange(2,1,pn-1,6).getValues():[];
        const matching=pr.filter(r=>String(r[0]||'').trim().toLowerCase()===person.toLowerCase());
        const raw=matching.length===1?String(matching[0][5]||'').trim().replace(',','.'):'';
        forfait=Math.round(Number(raw)*100);
        if(matching.length!==1||String(matching[0][4]||'').trim().toLowerCase()!=='sì'||
           !Number.isSafeInteger(forfait)||forfait<=0||forfait>100000)
          return pageResult_(false,'Forfait non configurato. Chiedi all’amministratore.');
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
      fields[16] = 'Modulo pubblico';
      fields[19] = safeSheetText_(note);
      fields[21] = 'Non saldato';
      sheet.appendRow(fields);
      return pageResult_(true,
        'Prestazione inviata. Rimane in attesa di verifica e approvazione.');
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    console.error(error);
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

function pageResult_(ok, message, kind) {
  const color = ok ? '#1b6039' : '#9d3434';
  const safe = String(message).replace(/[&<>"']/g, function(ch) {
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch];
  });
  const duplicate = kind === 'duplicate';
  const heading = duplicate ? 'Prestazione non registrata' :
    (ok ? 'Registrazione ricevuta' : 'Registrazione non riuscita');
  // La verifica dei duplicati viene fatta dal server sotto lock.
  // Questa schermata è solo un avviso: non effettua scritture.
  const alertStart = duplicate ?
    '<main class="duplicate" role="main" aria-labelledby="esitoTitolo" aria-describedby="esitoTesto">' : '';
  const alertEnd = duplicate ? '</main>' : '';
  return HtmlService.createHtmlOutput(
    '<!doctype html><html lang="it"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>Esito registrazione</title>' +
    '<style>body{font:18px/1.5 system-ui;padding:40px 18px;max-width:560px;margin:auto;color:#322a2b;background:#fcfaf5}' +
    'h1{color:' + color + '}' +
    '.duplicate{border:1px solid #eadfd8;background:#fff;border-radius:24px;text-align:center;' +
    'padding:28px 20px;margin-top:12px;box-shadow:0 12px 30px #673c3c1b}' +
    '.duplicate h1{margin-top:10px;font-size:clamp(24px,5vw,32px)}' +
    '.symbol{display:inline-grid;place-items:center;width:68px;height:68px;border-radius:50%;background:#fff1c8;color:#54121e;font-size:38px;font-weight:800}' +
    'a.home{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-height:56px;width:100%;background:#8e1f2f;color:white;text-decoration:none;' +
    'padding:13px 20px;border-radius:12px;font-weight:650;margin-top:12px;text-align:center}' +
    'a.home:focus-visible{outline:3px solid #74ae8f;outline-offset:3px}' +
    '</style>' +
    alertStart +
    (duplicate ? '<span class="symbol" aria-hidden="true">!</span>' : '') +
    '<h1 id="esitoTitolo">' + heading + '</h1>' +
    '<p id="esitoTesto">' + safe + '</p>' +
    '<p><a class="home" href="https://aliggieri-crypto.github.io/marianna/" ' +
    'target="_top" rel="noopener">Torna alla registrazione</a></p>' +
    alertEnd +
    (duplicate ? '' : '<p>Puoi anche chiudere questa finestra.</p>') +
    '</html>'
  ).setTitle('Marianna · registrazione');
}
