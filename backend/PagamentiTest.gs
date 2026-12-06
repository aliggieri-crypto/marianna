/**
 * Marianna — pagamenti nel solo ambiente TEST.
 * NUOVO file PagamentiTest.gs da aggiungere al progetto amministrativo privato.
 * Dipende dalle funzioni checkAdmin_(), getPrestazioniSheet_(), isoDate_()
 * di AdminTest.gs. NON copiare nel progetto pubblico del personale.
 *
 * Tutti i pagamenti qui registrati sono FITTIZI e modificano soltanto
 * la copia di test del foglio Google.
 */
const SALDI_TEST = Object.freeze({
  persone: 'Persone',
  pagamenti: 'Pagamenti',
  dettagli: 'Dettaglio saldi',
  audit: 'Audit',
  centsLimit: 100000000
});

function elencoPersoneSaldoTest() {
  checkAdmin_();
  const book = getPrestazioniSheet_().getParent();
  const sh = book.getSheetByName(SALDI_TEST.persone);
  if (!sh) throw new Error('Scheda Persone mancante.');
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 5).getValues()
    .filter(function(row) { return String(row[0]).trim(); })
    .map(function(row) {
      return {
        id: String(row[0]).trim(),
        name: String(row[1] || '').trim(),
        active: String(row[4] || '').trim().toLowerCase() === 'sì'
      };
    });
}

function riepilogoSaldoTest(personId, from, to) {
  checkAdmin_();
  return calcolaSaldoTest_(personId, from, to, null);
}

/**
 * Il client deve passare esattamente gli ID appena visti in anteprima.
 * Il server rilegge TUTTO sotto lock e blocca saldi già registrati,
 * variazioni, tariffe ignote e operazioni incomplete.
 */
/**
 * Unica registrazione: il progetto amministrativo non scrive più i saldi
 * direttamente in Prestazioni/Pagamenti/Dettaglio saldi.
 * Il servizio centrale riscrive e verifica tutto sotto un unico lock.
 */
function confermaPagamentoTest(personId,from,to,ids,expectedCents,source){
  checkAdmin_();
  if(!['Poste','Contanti'].includes(source))
    throw new Error('Indica la fonte del pagamento.');
  const requestId='mpay-'+Utilities.getUuid();
  const data={requestId:requestId,person:String(personId||''),
    from:String(from||''),to:String(to||''),ids:ids,
    expectedCents:Number(expectedCents),source:String(source)};
  return chiamaPonteAdminTest_('adminConfermaPagamentoTest',data);
}

function calcolaSaldoTest_(personId, from, to, expectedIds) {
  checkAdmin_();
  const person = String(personId || '').trim().toLowerCase();
  const periodStart = String(from || '').trim();
  const periodEnd = String(to || '').trim();
  if (!validDateSaldoTest_(periodStart) || !validDateSaldoTest_(periodEnd) ||
      periodStart > periodEnd) throw new Error('Seleziona un periodo valido.');

  const sheet = getPrestazioniSheet_();
  const book = sheet.getParent();
  const people = book.getSheetByName(SALDI_TEST.persone);
  const payment = book.getSheetByName(SALDI_TEST.pagamenti);
  const detail = book.getSheetByName(SALDI_TEST.dettagli);
  if (!people || !payment || !detail) throw new Error('Schede contabili non disponibili.');

  const peopleData = people.getLastRow() < 2 ? [] :
    people.getRange(2, 1, people.getLastRow() - 1, 8).getValues();
  const personRows = peopleData.filter(function(r) {
    return String(r[0] || '').trim().toLowerCase() === person;
  });
  if (personRows.length !== 1) throw new Error('Persona non riconosciuta.');
  const name = String(personRows[0][1] || '').trim();
  const rate = centsSaldoTest_(personRows[0][3]);

  // Tariffe di Sara e Sonia confermate nel foglio Persone dall'amministratore.
  const rateConfirmed = rate !== null && rate > 0;
  const last = sheet.getLastRow();
  const raw = last > 1 ? sheet.getRange(2, 1, last - 1, 22).getValues() : [];
  const allPaidDetails = detail.getLastRow() > 1
    ? detail.getRange(2, 1, detail.getLastRow() - 1, 4).getValues() : [];
  const referenced = new Set(allPaidDetails.map(function(r) { return String(r[1] || '').trim(); }));
  const items = [], blocked = [];
  raw.forEach(function(row, idx) {
    if (String(row[3] || '').trim().toLowerCase() !== person) return;
    const day = isoDate_(row[2]);
    if (day < periodStart || day > periodEnd) return;
    if (String(row[14] || '').trim() !== 'Approvato') return;
    const id = String(row[0] || '').trim();
    if (!id) return;
    const state = String(row[21] || '').trim();
    const payId = String(row[20] || '').trim();
    if (state === 'Saldato' || payId || referenced.has(id)) return;
    if (state && state !== 'Non saldato') {
      blocked.push({ id: id, date: day, reason: 'Stato di pagamento non riconosciuto' }); return;
    }
    const begin = clock_(row[5]), end = clock_(row[6]);
    const startMin = minutesSaldoTest_(begin), endMin = minutesSaldoTest_(end);
    if (startMin === null || endMin === null || endMin <= startMin) {
      blocked.push({ id: id, date: day, reason: 'Orari non validi' }); return;
    }
    const minutes = endMin - startMin;
    const accompaniment=String(row[8]||'').trim()==='Accompagnamento';
    const workCents = accompaniment?0:rateConfirmed?Math.round(minutes * rate / 60):null;
    const ticketCents = centsSaldoTest_(row[10], true);
    const forfaitCents = centsSaldoTest_(row[11], true);
    if (workCents===null||ticketCents===null||forfaitCents===null||
       (accompaniment?(!['Treno','Automobile','Autobus'].includes(String(row[9]||'').trim())||forfaitCents<=0||row[10]===''||row[10]===null||row[10]===undefined):forfaitCents!==0)) {
      blocked.push({ id: id, date: day, reason: 'Compenso, mezzo o rimborsi da verificare' }); return;
    }
    const cents = workCents + ticketCents + forfaitCents;
    if (!Number.isSafeInteger(cents) || cents <= 0 || cents > SALDI_TEST.centsLimit) {
      blocked.push({ id: id, date: day, reason: 'Importo fuori limite' }); return;
    }
    items.push({ id: id, row: idx + 2, date: day,
      person: name, start: begin, end: end, minutes: minutes,
      workCents: workCents, extrasCents: ticketCents + forfaitCents, forfaitCents:forfaitCents, refundCents:ticketCents, activity:String(row[8]||''),mezzo:String(row[9]||''), cents: cents
    });
  });
  // Non permettere di confermare il pagamento se ci sono voci da chiarire.
  const ids = items.map(function(x) { return x.id; });
  if (new Set(ids).size !== ids.length) {
    throw new Error('Identificativi duplicati in Prestazioni.');
  }
  if (expectedIds !== null) {
    if (!Array.isArray(expectedIds) || expectedIds.length !== ids.length ||
        new Set(expectedIds).size !== expectedIds.length ||
        expectedIds.some(function(x) { return ids.indexOf(String(x)) < 0; })) {
      throw new Error('Le prestazioni sono cambiate. Aggiorna il riepilogo.');
    }
  }
  const totalCents = items.reduce(function(a, x) { return a + x.cents; }, 0);
  if (!Number.isSafeInteger(totalCents) || totalCents > SALDI_TEST.centsLimit) {
    throw new Error('Importo complessivo fuori limite.');
  }
  return {
    person: name, personId: person, from: periodStart, to: periodEnd,
    items: items.map(function(x) { return x; }), blocked: blocked,
    totalCents: totalCents, totalHours: Math.round(items.reduce(function(a, x) { return a + x.minutes; }, 0) / 60 * 100) / 100,
    test: true
  };
}

function validDateSaldoTest_(str) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const parts = str.split('-').map(Number);
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return date.getUTCFullYear() === parts[0] &&
    date.getUTCMonth() === parts[1] - 1 &&
    date.getUTCDate() === parts[2] &&
    parts[0] >= 2020 && parts[0] <= 2100;
}

function centsSaldoTest_(value, allowEmpty) {
  if ((value === '' || value === null || value === undefined) && allowEmpty) return 0;
  if (value === '' || value === null || value === undefined) return null;
  let str = String(value).trim();
  if (/^\d+(?:,\d{1,2})?$/.test(str)) str = str.replace(',', '.');
  const num = Number(str);
  if (!Number.isFinite(num) || num < 0 || num > SALDI_TEST.centsLimit / 100) return null;
  return Math.round(num * 100);
}

function minutesSaldoTest_(clock) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) return null;
  const p = clock.split(':').map(Number);
  return p[0] * 60 + p[1];
}
