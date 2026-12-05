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
  const result = raw.map(function(row) {
    return {
      id: String(row[0] || ''),
      date: isoDate_(row[2]),
      person: String(row[4] || ''),
      start: clock_(row[5]),
      end: clock_(row[6]),
      hours: row[7] === '' ? '' : String(row[7]),
      activity: String(row[8] || ''),
      status: String(row[14] || 'In attesa'),
      source: String(row[16] || ''),
      note: String(row[19] || ''),
      paid: String(row[21] || ''),
      approvedAt: isoDateTime_(row[18])
    };
  }).filter(function(p) { return p.id; });
  result.reverse();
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
