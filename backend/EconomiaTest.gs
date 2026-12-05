/**
 * Marianna — movimenti economici di TEST (progetto amministratore PRIVATO).
 * Richiede AdminTest.gs nello stesso progetto; NON pubblicare nel servizio personale.
 * Usa esclusivamente il foglio nominato "archivio test prestazioni".
 */
const ECON_TEST = Object.freeze({
  expenses: 'Spese', income: 'Entrate ricevute', balances: 'Saldi Poste',
  categories: 'Categorie spese', pensions: 'Pensioni', audit: 'Audit',
  maxCents: 100000000
});

function datiEconomiciTest(from, to) {
  checkAdmin_();
  verificaPeriodoEconomico_(from, to);
  const book = getPrestazioniSheet_().getParent();
  const cats = leggiTabEconomica_(book, ECON_TEST.categories, 5);
  const categories = cats.filter(function(r) {
    return String(r[2]).trim().toLowerCase() === 'sì';
  }).sort(function(a,b) { return Number(a[3] || 9999) - Number(b[3] || 9999); })
  .map(function(r){ return {id:String(r[0]),name:String(r[1])}; });

  const expenses = leggiTabEconomica_(book, ECON_TEST.expenses, 9)
    .map(function(r) { return {
      id:String(r[0]),date:giornoEconomico_(r[2]),category:String(r[3]),
      description:String(r[4]),cents:centesimiLettura_(r[5]),note:String(r[7]||''),
      source:String(r[8]||'Non specificato')
    }; }).filter(function(r) {return r.id && r.date >= from && r.date <= to;});

  // Solo lettura: i compensi confermati restano nel foglio Pagamenti.
  const payments=[],seenPayments=new Set(),paidByPerson=new Map();
  let paidCents=0;
  leggiTabEconomica_(book,'Pagamenti',11).forEach(function(r){
    const id=String(r[0]||'').trim(),date=giornoEconomico_(r[1]);
    if(!id||date<from||date>to||String(r[9]||'').trim()!=='CONFERMATO_TEST')return;
    if(seenPayments.has(id))throw new Error('ID pagamento duplicato: verificare archivio.');
    seenPayments.add(id);
    const cents=centesimiLettura_(r[6]);
    if(!Number.isSafeInteger(cents)||cents<0)throw new Error('Importo pagamento non valido.');
    const person=String(r[2]||'').trim()||'Non specificato';
    const key=person.toLocaleLowerCase('it-IT');
    const prev=paidByPerson.get(key)||{person:person,cents:0};
    prev.cents+=cents;paidByPerson.set(key,prev);
    paidCents+=cents;
    payments.push({id:id,date:date,person:person,cents:cents,source:String(r[10]||'Non specificato')});
  });
  payments.sort(function(a,b){return b.date.localeCompare(a.date);});
  const expenseCents=expenses.reduce(function(s,r){return s+r.cents;},0);

  const income = leggiTabEconomica_(book, ECON_TEST.income, 7)
    .map(function(r) {return {
      id:String(r[0]),date:giornoEconomico_(r[1]),kind:String(r[2]),
      cents:centesimiLettura_(r[3]),period:String(r[4]||''),
      arrearsCents:centesimiLettura_(r[5]),note:String(r[6]||'')
    };}).filter(function(r) {return r.id && r.date >= from && r.date <= to;});

  const balances = leggiTabEconomica_(book, ECON_TEST.balances, 5)
    .map(function(r) {return {
      id:String(r[0]),date:giornoEconomico_(r[1]),
      cents:centesimiLettura_(r[2]),note:String(r[4]||'')
    };}).filter(function(r) {return r.id && r.date <= to;})
    .sort(function(a,b) {return a.date.localeCompare(b.date);});
  const sortedExpenses=expenses.sort(function(a,b){return b.date.localeCompare(a.date);});
  const sortedIncome=income.sort(function(a,b){return b.date.localeCompare(a.date);});
  return {
    test:true,from:from,to:to,categories:categories,
    expenses:sortedExpenses,income:sortedIncome,
    expenseCents:expenseCents,payments:payments,paidCents:paidCents,
    paidByPerson:Array.from(paidByPerson.values()).sort(function(a,b){return a.person.localeCompare(b.person,'it');}),
    outgoingCents:expenseCents+paidCents,
    incomeCents:income.reduce(function(s,r){return s+r.cents;},0),
    lastPoste:balances.length?balances[balances.length-1]:null,
    // Il saldo Poste è una RILEVAZIONE manuale: non è derivabile dai movimenti
    // se non sono stati classificati per conto e mezzo di pagamento.
    balanceIsObserved:true
  };
}

function registraSpesaTest(id, date, categoryId, description, amount, notes, source) {
  // Unico punto di scrittura: ponte centrale, condiviso con il portale Marianna.
  // Evita scritture simultanee tramite lock indipendenti in progetti diversi.
  checkAdmin_();
  if (!/^mexp-[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(String(id||'')))
    throw new Error('Identificativo della spesa non valido: aggiorna il pannello amministratore.');
  validaGiornoEconomico_(date);
  const desc = testoEconomico_(description, 180, true);
  const note = testoEconomico_(notes, 400, false);
  const cents = parseImportoEconomico_(amount, false);
  const sourceValue = String(source||'').trim();
  if (!desc) throw new Error('Indica la descrizione della spesa.');
  if (['Poste','Contanti'].indexOf(sourceValue) === -1)
    throw new Error('Seleziona Poste oppure Contanti.');
  if (!String(categoryId||'').trim() || String(categoryId).length>100)
    throw new Error('Seleziona una categoria valida.');
  const result = chiamaPonteAdminTest_('adminRegistraSpesaTest',{
    requestId:String(id),
    date:String(date),
    categoryId:String(categoryId),
    description:desc,
    amountCents:cents,
    notes:note,
    source:sourceValue
  });
  return {id:result.id,duplicate:result.duplicate===true};
}

function registraEntrataTest(id, date, kind, amount, period, arrears, notes) {
  const who=checkAdmin_();
  validaIdEconomico_(id);validaGiornoEconomico_(date);
  const k=testoEconomico_(kind,100,true),p=testoEconomico_(period,80,false);
  const n=testoEconomico_(notes,400,false);
  if(!k) throw new Error('Indica la tipologia dell’entrata.');
  const cents=parseImportoEconomico_(amount,false);
  const arrearsCents=parseImportoEconomico_(arrears,true);
  if(arrearsCents>cents) throw new Error('Gli arretrati sono compresi nel totale ricevuto e non possono superarlo.');
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000)) throw new Error('Archivio occupato: riprova.');
  try{
    const book=getPrestazioniSheet_().getParent();
    const sheet=book.getSheetByName(ECON_TEST.income);
    const prev=cercaIdEconomico_(sheet,id);
    if(prev){
      const same=giornoEconomico_(prev[1])===date&&String(prev[2])===k&&
        centesimiLettura_(prev[3])===cents&&String(prev[4]||'')===p&&
        centesimiLettura_(prev[5])===arrearsCents&&String(prev[6]||'')===n;
      if(!same)throw new Error('Identificativo già usato per dati differenti.');
      return {id:id,duplicate:true};
    }
    const now=new Date();
    sheet.appendRow([id,date,k,cents/100,p,arrearsCents/100,n]);
    book.getSheetByName(ECON_TEST.audit).appendRow([
      now,'REGISTRA_ENTRATA_TEST',who,'amministratore',id,k+' · '+(cents/100).toFixed(2)+' euro'
    ]);
    return {id:id,duplicate:false};
  }finally{lock.releaseLock();}
}

function registraSaldoPosteTest(id, date, amount, notes) {
  const who=checkAdmin_();
  validaIdEconomico_(id);validaGiornoEconomico_(date);
  const cents=parseImportoEconomico_(amount,true,true);
  const note=testoEconomico_(notes,400,false);
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('Archivio occupato: riprova.');
  try{
    const book=getPrestazioniSheet_().getParent(),sheet=book.getSheetByName(ECON_TEST.balances);
    const prev=cercaIdEconomico_(sheet,id);
    if(prev){
      if(giornoEconomico_(prev[1])!==date||centesimiLettura_(prev[2])!==cents||
         String(prev[4]||'')!==note)throw new Error('Identificativo già usato per dati differenti.');
      return {id:id,duplicate:true};
    }
    const now=new Date();
    sheet.appendRow([id,date,cents/100,who,note]);
    book.getSheetByName(ECON_TEST.audit).appendRow([
      now,'RILEVA_SALDO_POSTE_TEST',who,'amministratore',id,date+' · '+(cents/100).toFixed(2)+' euro'
    ]);
    return {id:id,duplicate:false};
  }finally{lock.releaseLock();}
}

function leggiTabEconomica_(book,name,cols) {
  const sheet=book.getSheetByName(name);
  if(!sheet)throw new Error('Manca la scheda '+name+'.');
  const last=sheet.getLastRow();
  if(last<2)return [];
  return sheet.getRange(2,1,last-1,cols).getValues()
    .filter(function(r){return String(r[0]||'').trim()!=='';});
}
function cercaIdEconomico_(sheet,id) {
  const last=sheet.getLastRow();if(last<2)return null;
  const ids=sheet.getRange(2,1,last-1,1).getValues();const found=[];
  ids.forEach(function(r,i){if(String(r[0])===id)found.push(i+2);});
  if(found.length>1)throw new Error('ID duplicato nel foglio: intervento necessario.');
  return found.length?sheet.getRange(found[0],1,1,sheet.getLastColumn()).getValues()[0]:null;
}
function validaIdEconomico_(id){
  if(!/^eco-[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(String(id||'')))
    throw new Error('Identificativo della registrazione non valido.');
}
function validaGiornoEconomico_(s){
  if(!validDateSaldoTest_(s))throw new Error('Data non valida.');
}
function verificaPeriodoEconomico_(from,to){
  validaGiornoEconomico_(from);validaGiornoEconomico_(to);
  if(from>to)throw new Error('Periodo non valido.');
}
function giornoEconomico_(v){return isoDate_(v);}
function testoEconomico_(v,max,required){
  const s=String(v||'').trim();
  if(s.length>max||/^[=+@]/.test(s))throw new Error('Testo non valido o troppo lungo.');
  return s;
}
function parseImportoEconomico_(v,allowZero,allowNegative) {
  const s=String(v===undefined||v===null?'':v).trim();
  if(s===''&&allowZero)return 0;
  if(!/^-?\d{1,8}(?:[.,]\d{1,2})?$/.test(s))throw new Error('Importo non valido (massimo 2 decimali).');
  const cents=Math.round(Number(s.replace(',','.'))*100);
  if(!Number.isSafeInteger(cents)||Math.abs(cents)>ECON_TEST.maxCents||
    (!allowNegative&&cents<0)||(!allowZero&&cents===0))
    throw new Error('Importo fuori limite.');
  return cents;
}
function centesimiLettura_(value){
  if(value===''||value===null||value===undefined)return 0;
  const n=Number(String(value).replace(',','.'));
  if(!Number.isFinite(n))throw new Error('Importo non leggibile nel foglio.');
  return Math.round(n*100);
}
