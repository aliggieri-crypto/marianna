/** Operazioni amministrative sull'archivio TEST. Solo chiamate HMAC verificate dal ponte.
 * Le funzioni applicative sono racchiuse nella richiesta: nessuna funzione pubblica aggiuntiva.
 * Identità presa dal messaggio firmato, mai da un parametro del browser.
 */
function eseguiArchivioAdminMultiTest_(payload,identity,localDiagnostic){
 if(PropertiesService.getScriptProperties().getProperty('ENVIRONMENT')!=='PROD'||!adminEmailConsentitaMulti_(PropertiesService.getScriptProperties(),identity))throw Error('Accesso non autorizzato.');
 if(!payload||Object.keys(payload).sort().join(',')!=='args,operation'||typeof payload.operation!=='string'||!Array.isArray(payload.args)||payload.args.some(x=>x===null||!['string','number','boolean'].includes(typeof x)||(typeof x==='number'&&!Number.isFinite(x))))throw Error('Parametri non validi.');
 const args=payload.args;
 const ADMIN_TEST = Object.freeze({
  sheet: 'Prestazioni',
  audit: 'Audit',
  statuses: ['Approvato', 'Da verificare', 'Rifiutato'],
  headers: ['ID prestazione', 'Data servizio', 'Persona', 'Ora inizio',
    'Ora fine', 'Stato verifica', 'ID utente approvatore', 'Data approvazione',
    'Stato pagamento'],
  indexes: [0, 2, 4, 5, 6, 14, 17, 18, 21]
});



/**
 * Eseguire prima del deployment. Non modifica alcun dato.
 */
function verificaAdminTest(){const sheet=getPrestazioniSheet_();if(!sheet.getParent().getSheetByName(ADMIN_TEST.audit))throw Error('Manca la scheda Audit.');return {test:true,user:identity,archiveOk:true,rows:Math.max(0,sheet.getLastRow()-1)};}

function getPrestazioniTest() {
  const who = checkAdmin_();
  const sheet = getPrestazioniSheet_();
  const last = sheet.getLastRow();
  if (last < 2) return { user: who, rows: [], test: true };
  const raw = sheet.getRange(2, 1, last - 1, 22).getValues();
  const rates=tariffeSchedePrestazioni_(sheet.getParent()),traceIndex=auditIndiceTest_(sheet.getParent());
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
      approvedAt: isoDateTime_(row[18]),trace:auditPrestazioneTest_(row,traceIndex)
    };
  }).filter(function(p) { return p.id; });
  result.sort(function(a,b){
    const clock=function(v){const m=/^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(v||'').trim());return m?m[1].padStart(2,'0')+':'+m[2]:'';};
    return b.date.localeCompare(a.date)||clock(b.start).localeCompare(clock(a.start))||clock(b.end).localeCompare(clock(a.end))||a.person.localeCompare(b.person,'it')||a.id.localeCompare(b.id);
  });
  return { user: who, rows: result, test: true };
}



function checkAdmin_(){return identity;}

function getPrestazioniSheet_() {
  const book = archivioPonte_();
  if (book.getName()!=='Marianna – archivio operativo') {
    throw new Error('Archivio operativo non autorizzato.');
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

function datiEconomiciTest(from, to,probe) {
  checkAdmin_();
  verificaPeriodoEconomico_(from, to);
  const book = getPrestazioniSheet_().getParent();
  const dati=lettureRiepilogoTest_(book,true,probe,'spese');
  const cats = dati.read(ECON_TEST.categories, 5);
  const categories = cats.filter(function(r) {
    return String(r[2]).trim().toLowerCase() === 'sì';
  }).sort(function(a,b) { return Number(a[3] || 9999) - Number(b[3] || 9999); })
  .map(function(r){ return {id:String(r[0]),name:String(r[1])}; });

  const expenses = dati.read(ECON_TEST.expenses, 9)
    .map(function(r) { return {
      id:String(r[0]),date:giornoEconomico_(r[2]),category:String(r[3]),
      description:String(r[4]),cents:centesimiLettura_(r[5]),note:String(r[7]||''),
      source:String(r[8]||'Non specificato'),actor:auditRecordTest_(r[6],r[1])
    }; }).filter(function(r) {return r.id && r.date >= from && r.date <= to;});

  // Solo lettura: i compensi confermati restano nel foglio Pagamenti.
  const payments=[],seenPayments=new Set(),paidByPerson=new Map();
  let paidCents=0;
  dati.read('Pagamenti',11).forEach(function(r){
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
    payments.push({id:id,date:date,person:person,cents:cents,source:String(r[10]||'Non specificato'),actor:auditRecordTest_(r[7],r[8]||r[1])});
  });
  payments.sort(function(a,b){return b.date.localeCompare(a.date);});
  const allExternal=dati.external().filter(r=>r.date>=from&&r.date<=to);
  const extraPaid=allExternal.filter(r=>r.rettifica&&r.direction==='Uscita');
  for(const r of extraPaid){
    const key=r.person.toLocaleLowerCase('it-IT'),prev=paidByPerson.get(key)||{person:r.person,cents:0};
    prev.cents+=r.cents;paidByPerson.set(key,prev);paidCents+=r.cents;
    payments.push({id:r.id,date:r.date,person:r.person,cents:r.cents,source:r.account,actor:auditRecordTest_(r.who,r.at),rettifica:true});
  }
  payments.sort((a,b)=>b.date.localeCompare(a.date));
  const external=allExternal.filter(r=>!r.rettifica||r.direction==='Entrata');
  external.filter(r=>r.reimbursement).forEach(r=>expenses.push({id:r.id,date:r.date,category:'Rimborso spesa anticipata',description:r.person+' · '+r.note,cents:r.cents,source:r.account,actor:auditRecordTest_(r.who,r.at)}));
  const externalInCents=external.filter(r=>r.direction==='Entrata').reduce((s,r)=>s+r.cents,0);
  const externalOtherOutCents=external.filter(r=>r.direction==='Uscita'&&!r.reimbursement).reduce((s,r)=>s+r.cents,0);
  const expenseCents=expenses.reduce(function(s,r){return s+r.cents;},0);

  const incomeAudit=new Map(auditRigheTest_(book,'Audit',6).filter(r=>r[1]==='REGISTRA_ENTRATA_TEST').map(r=>[String(r[4]),r]));
  const income = dati.read(ECON_TEST.income, 8)
    .map(function(r) {return {
      id:String(r[0]),date:giornoEconomico_(r[1]),kind:String(r[2]),
      cents:centesimiLettura_(r[3]),period:String(r[4]||''),
      arrearsCents:centesimiLettura_(r[5]),note:String(r[6]||''),destination:String(r[7]||'Non specificato'),actor:auditRecordTest_((incomeAudit.get(String(r[0]))||[])[2],(incomeAudit.get(String(r[0]))||[])[0])
    };}).filter(function(r) {return r.id && r.date >= from && r.date <= to;});

  const balances = dati.read(ECON_TEST.balances, 5)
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
    outgoingCents:expenseCents+paidCents+externalOtherOutCents,
    incomeCents:income.reduce(function(s,r){return s+r.cents;},0)+externalInCents,
    externalInCents,externalOtherOutCents,external:external.filter(r=>!r.reimbursement).map(r=>({date:r.date,description:descrizioneMovimentoEsternoTest_(r),account:r.account,cents:r.direction==='Entrata'?r.cents:-r.cents,actor:auditRecordTest_(r.who,r.at)})),
    lastPoste:balances.length?balances[balances.length-1]:null,
    // Il saldo Poste è una RILEVAZIONE manuale: non è derivabile dai movimenti
    // se non sono stati classificati per conto e mezzo di pagamento.
    balanceIsObserved:true
  };
}



function registraEntrataTest(id, date, kind, amount, period, arrears, notes, destination) {
  const who=checkAdmin_();
  validaIdEconomico_(id);validaGiornoEconomico_(date);
  const k=testoEconomico_(kind,100,true),p=testoEconomico_(period,80,false);
  const n=testoEconomico_(notes,400,false);
  const dst=String(destination||'');
  if(!LIQ_TEST.accounts.includes(dst))throw Error('Indica la destinazione dell’entrata.');
  if(!k) throw new Error('Indica la tipologia dell’entrata.');
  const cents=parseImportoEconomico_(amount,false);
  const arrearsCents=parseImportoEconomico_(arrears,true);
  if(arrearsCents>cents) throw new Error('Gli arretrati sono compresi nel totale ricevuto e non possono superarlo.');
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000)) throw new Error('Archivio occupato: riprova.');
  try{
    const book=getPrestazioniSheet_().getParent();
    const sheet=book.getSheetByName(ECON_TEST.income);
    correzioneBloccaIdTest_(book,'entrata',id);
    if(sheet.getRange(1,8).getDisplayValue()!=='Destinazione entrata')throw Error('Esegui prima configuraLiquiditaTest.');
    const prev=cercaIdEconomico_(sheet,id);
    if(prev){
      const same=giornoEconomico_(prev[1])===date&&String(prev[2])===k&&
        centesimiLettura_(prev[3])===cents&&String(prev[4]||'')===p&&
        centesimiLettura_(prev[5])===arrearsCents&&String(prev[6]||'')===n&&String(prev[7]||'')===dst;
      if(!same)throw new Error('Identificativo già usato per dati differenti.');
      return {id:id,duplicate:true};
    }
    const now=new Date();
    // Il periodo è testo libero, non una data da interpretare automaticamente.
    const nextRow=sheet.getLastRow()+1;
    if(nextRow>sheet.getMaxRows())sheet.insertRowsAfter(sheet.getMaxRows(),1);
    sheet.getRange(nextRow,5).setNumberFormat('@');
    sheet.appendRow([id,date,k,cents/100,p,arrearsCents/100,n,dst]);
    book.getSheetByName(ECON_TEST.audit).appendRow([
      now,'REGISTRA_ENTRATA_TEST',who,'amministratore',id,k+' · '+(cents/100).toFixed(2)+' euro · '+dst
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

/** Contesto di sola lettura locale alla richiesta; conserva gli indici fisici. */
function budgetTraceLogTest_(trace,phase,ms,status){
  console.log(JSON.stringify({diagnostica:'budget-dev-e2e',trace:trace,fase:phase,ms:ms,esito:status}));
}
function budgetTraceMeasureTest_(trace,phase,fn){
  const start=Date.now();let status='ok';
  budgetTraceLogTest_(trace,phase,0,'inizio');
  try{return fn();}catch(e){status=/DEADLINE_EXCEEDED/i.test(String(e&&e.message||e))?'deadline':'errore';throw e;}
  finally{budgetTraceLogTest_(trace,phase,Date.now()-start,status);}
}
function budgetAdminCompletoTest_(from,to,trace){
  if(trace===undefined)trace='b-'+Utilities.getUuid().toLowerCase();
  if(typeof trace!=='string'||!/^b-[a-z0-9-]{8,64}$/.test(trace))throw Error('Identificativo diagnostico non valido.');
  return budgetTraceMeasureTest_(trace,'ponte_totale',()=>{
  from=String(from||'');to=String(to||'');
  if(!validDateSaldoTest_(from)||!validDateSaldoTest_(to)||from>to)
    throw new Error('Seleziona un periodo valido.');
  const count=(+to.slice(0,4)- +from.slice(0,4))*12+
    (+to.slice(5,7)- +from.slice(5,7))+1;
  if(count>36)throw new Error('Seleziona al massimo 36 mesi.');

  const budget=budgetTraceMeasureTest_(trace,'ponte_budget',()=>budgetMensilePonteTest_({from:from,to:to}));
  if(!budget||budget.test!==true||budget.from!==from||budget.to!==to||
    !validDateSaldoTest_(budget.asOf)||!Array.isArray(budget.months)||
    budget.months.length!==count||budget.months.some(function(m){return m.budgetBasis!=='planned';}))
    throw new Error('Motore del budget non aggiornato o risposta non valida.');

  return budgetTraceMeasureTest_(trace,'ponte_compensi',()=>{
  const letture=lettureCompensiTest_(getPrestazioniSheet_(),true);
  // Riuso delle regole della sezione Pagamenti: solo approvati, non saldati.
  // Il riepilogo è lo stato attuale del debito, non uno snapshot storico.
  const dueByMonth=Object.create(null);
  const overall={totalCents:0,itemCount:0,blockedCount:0,people:[]};
  const today=budget.asOf;
  function bucket(key){
    if(!dueByMonth[key])dueByMonth[key]={totalCents:0,itemCount:0,blockedCount:0,people:[]};
    return dueByMonth[key];
  }
  elencoPersoneSaldoTest(letture).forEach(function(person){
    const summary=calcolaSaldoTest_(person.id,'2020-01-01',today,null,letture);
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
  });
  });
}

/** Lettura dei compensi per le sole anteprime: conserva gli indici delle righe.
 * Le colonne data/ora sono convertite nel formato consumato da isoDate_/clock_.
 * Nessun uso nelle conferme di pagamento; nessuna cache persistente.
 */
function letturaMultiplaCompensiTest_(book,sharedResult){
  const specs={
    'Persone':{cols:8,used:[0,1,3,4]},
    'Prestazioni':{cols:22,used:[0,2,3,5,6,8,9,10,11,14,20,21]},
    'Dettaglio saldi':{cols:4,used:[1]}
  };
  const names=Object.keys(specs);
  const result=sharedResult||Sheets.Spreadsheets.get(book.getId(),{
    ranges:names.map(n=>"'"+n+"'!A2:"+String.fromCharCode(64+specs[n].cols)),
    fields:'properties(timeZone),sheets(properties(title),data(startRow,startColumn,rowData(values(effectiveValue,effectiveFormat(numberFormat(type))))))'
  });
  if(!result.properties||result.properties.timeZone!=='Europe/Rome')return null;
  const out=new Map();
  for(const sh of result.sheets||[]){
    const name=sh.properties&&sh.properties.title;
    if(!Object.prototype.hasOwnProperty.call(specs,name)||out.has(name))throw Error('Risposta compensi non conforme.');
    const spec=specs[name],grids=sh.data||[];
    if(grids.length!==1||grids[0].startRow!==1||(grids[0].startColumn||0)!==0)throw Error('Intervallo compensi non conforme.');
    const rows=[];
    for(const row of grids[0].rowData||[]){
      const values=[];
      for(let i=0;i<spec.cols;i++){
        const cell=(row.values||[])[i]||{},v=cell.effectiveValue||{};
        let value='';
        if(Object.prototype.hasOwnProperty.call(v,'numberValue')){
          const type=cell.effectiveFormat&&cell.effectiveFormat.numberFormat&&cell.effectiveFormat.numberFormat.type;
          if(['DATE','DATE_TIME','TIME'].includes(type)){
            if(!spec.used.includes(i)){values.push('');continue;}
            if(name!=='Prestazioni'||![2,5,6].includes(i))return null;
            // Orari Sheets puri: non convertire alla cieca le date del 1899.
            // Se il formato è TIME, conserviamo il vecchio percorso.
            if(type==='TIME')return null;
            const dt=new Date(Date.UTC(1899,11,30)+Math.round(v.numberValue*86400000));
            if(!Number.isFinite(dt.getTime()))return null;
            const iso=dt.toISOString();
            if(i===2)value=iso.slice(0,10);
            else{
              // Date-ora moderne solo; evita differenze per epoche storiche.
              if(dt.getUTCFullYear()<2000||dt.getUTCFullYear()>2100)return null;
              value=iso.slice(11,16);
            }
          }else value=v.numberValue;
        }else if(Object.prototype.hasOwnProperty.call(v,'stringValue'))value=v.stringValue;
        else if(Object.prototype.hasOwnProperty.call(v,'boolValue'))value=v.boolValue;
        else if(v.errorValue)return null;
        values.push(value);
      }
      // Non filtrare: idx + 2 è il riferimento alla riga fisica.
      rows.push(values);
    }
    out.set(name+'|'+spec.cols,rows);
  }
  if(out.size!==names.length)throw Error('Schede compensi mancanti.');
  return out;
}

function lettureCompensiTest_(sheet,useBatch,probe,preloaded){
  const book=sheet.getParent(),cache=new Map(preloaded||[]);
  if(probe)probe.used=preloaded?'combined':'legacy';
  if(!preloaded&&(probe?probe.mode==='batch':useBatch&&PropertiesService.getScriptProperties().getProperty('COMPENSI_BATCH_TEST')!=='false')){
    const start=Date.now();let status='ok';
    try{
      const data=letturaMultiplaCompensiTest_(book);
      if(data){data.forEach((v,k)=>cache.set(k,v));if(probe)probe.used='batch';}else status='legacy';
    }catch(e){status=/DEADLINE_EXCEEDED/i.test(String(e&&e.message||e))?'deadline':'errore';throw e;}
    finally{console.log(JSON.stringify({diagnostica:'compensi-dev',fase:'lettura_multischeda',ms:Date.now()-start,esito:status}));}
  }
  function read(sh,cols){
    const key=sh.getName()+'|'+cols;
    if(!cache.has(key)){
      const last=sh.getLastRow();
      cache.set(key,last>1?sh.getRange(2,1,last-1,cols).getValues():[]);
    }
    return cache.get(key);
  }
  return {sheet,book,read};
}
function elencoPersoneSaldoTest(letture) {
  checkAdmin_();
  const dati=letture||lettureCompensiTest_(getPrestazioniSheet_());
  const book=dati.book;
  const sh = book.getSheetByName(SALDI_TEST.persone);
  if (!sh) throw new Error('Scheda Persone mancante.');
  return dati.read(sh,8)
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
  return calcolaSaldoTest_(personId, from, to, null,lettureCompensiTest_(getPrestazioniSheet_(),true));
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


function calcolaSaldoTest_(personId, from, to, expectedIds, letture) {
  checkAdmin_();
  const person = String(personId || '').trim().toLowerCase();
  const periodStart = String(from || '').trim();
  const periodEnd = String(to || '').trim();
  if (!validDateSaldoTest_(periodStart) || !validDateSaldoTest_(periodEnd) ||
      periodStart > periodEnd) throw new Error('Seleziona un periodo valido.');

  const dati=letture||lettureCompensiTest_(getPrestazioniSheet_());
  const sheet=dati.sheet;
  const book=dati.book;
  const people = book.getSheetByName(SALDI_TEST.persone);
  const payment = book.getSheetByName(SALDI_TEST.pagamenti);
  const detail = book.getSheetByName(SALDI_TEST.dettagli);
  if (!people || !payment || !detail) throw new Error('Schede contabili non disponibili.');

  const peopleData=dati.read(people,8);
  const personRows = peopleData.filter(function(r) {
    return String(r[0] || '').trim().toLowerCase() === person;
  });
  if (personRows.length !== 1) throw new Error('Persona non riconosciuta.');
  const name = String(personRows[0][1] || '').trim();
  const rate = centsSaldoTest_(personRows[0][3]);

  // Tariffe di Sara e Sonia confermate nel foglio Persone dall'amministratore.
  const rateConfirmed = rate !== null && rate > 0;
  const raw=dati.read(sheet,22);
  const allPaidDetails=dati.read(detail,4);
  const referenced = dati.referencedForReadOnly ? dati.referencedForReadOnly(allPaidDetails) : new Set(allPaidDetails.map(function(r) { return String(r[1] || '').trim(); }));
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

/**
 * Pensioni ricorrenti — esclusivamente archivio di TEST.
 * Progetto amministrativo privato, mai nel progetto pubblico del personale.
 * Una riga di "Pensioni" rappresenta un intervallo di mesi con importo costante.
 * I mesi sono calcolati a richiesta: NON vengono create entrate fittizie.
 */
const PENSIONI_TEST=Object.freeze({
  name:'Pensioni',audit:'Audit',maxMonths:600,maxCents:100000000
});

function elencoPensioniTest(from,to,validatedBook){
  checkAdmin_();
  verificaPeriodoPensioni_(from,to);
  const book=validatedBook||getPrestazioniSheet_().getParent();
  const segments=segmentiPensioni_(book),groups={};
  segments.forEach(function(s){
    const key=s.type.toLocaleLowerCase('it-IT');
    if(!groups[key])groups[key]={type:s.type,segments:[]};
    groups[key].segments.push(s);
  });
  const first=from.slice(0,7),last=to.slice(0,7);
  const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM');
  const end=last<today?last:today;
  const months=[],totals={},types=Object.keys(groups).sort();
  if(first<=end){
    let current=first,count=0;
    while(current<=end){
      if(++count>PENSIONI_TEST.maxMonths)throw new Error('Periodo troppo lungo.');
      const detail=[],seenTotal=0;
      types.forEach(function(key){
        const matching=groups[key].segments.filter(function(s){
          return s.from.slice(0,7)<=current&&(!s.to||s.to.slice(0,7)>=current);
        });
        if(matching.length>1)throw new Error('Periodi sovrapposti per '+groups[key].type);
        if(matching.length===1){
          detail.push({type:groups[key].type,cents:matching[0].cents});
          totals[key]=(totals[key]||0)+matching[0].cents;
        }
      });
      const sum=detail.reduce(function(a,b){return a+b.cents;},0);
      months.push({month:current,cents:sum,items:detail});
      current=aggiungiMese_(current,1);
    }
  }
  const pensions=types.map(function(key){
    const all=groups[key].segments.slice().sort(function(a,b){return a.from.localeCompare(b.from);});
    return {type:groups[key].type,totalCents:totals[key]||0,
      segments:all.map(function(s){return {from:s.from,to:s.to,cents:s.cents,status:s.status};})};
  });
  return {test:true,from:from,to:to,through:end,
    pensions:pensions,months:months.reverse(),
    totalCents:months.reduce(function(sum,x){return sum+x.cents;},0),
    disclaimer:'Previsioni mensili, non accrediti effettivi sul conto Poste.'};
}

function nuovaPensioneTest(id,type,amount,from,notes){
  const who=checkAdmin_();
  validaIdPensione_(id);const name=nomePensione_(type);
  const cents=importoPensione_(amount);
  const start=inizioMesePensione_(from);
  const note=notePensione_(notes);
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('Archivio occupato.');
  try{
    const book=getPrestazioniSheet_().getParent();
    const sheet=book.getSheetByName(PENSIONI_TEST.name);
    const all=segmentiPensioni_(book);
    const previous=all.filter(function(s){return s.id===id;});
    if(previous.length){
      if(previous.length===1&&previous[0].type===name&&previous[0].from===start&&previous[0].cents===cents)
        return {id:id,duplicate:true};
      throw new Error('Identificativo già utilizzato.');
    }
    if(all.some(function(s){return s.type.toLocaleLowerCase('it-IT')===name.toLocaleLowerCase('it-IT');}))
      throw new Error('Questa pensione esiste già: usa Variazione importo.');
    const now=new Date();
    sheet.appendRow([id,name,cents/100,start,'','Attiva',note]);
    book.getSheetByName(PENSIONI_TEST.audit).appendRow([
      now,'NUOVA_PENSIONE_TEST',who,'amministratore',id,
      name+' · '+start+' · '+(cents/100).toFixed(2)+' euro/mese'
    ]);
    return {id:id,duplicate:false};
  }finally{lock.releaseLock();}
}

function variaPensioneTest(id,type,amount,from,notes){
  const who=checkAdmin_();
  validaIdPensione_(id);
  const name=nomePensione_(type),cents=importoPensione_(amount);
  const start=inizioMesePensione_(from),note=notePensione_(notes);
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('Archivio occupato.');
  try{
    const book=getPrestazioniSheet_().getParent(),sheet=book.getSheetByName(PENSIONI_TEST.name);
    const all=segmentiPensioni_(book),existing=all.filter(function(s){return s.id===id;});
    if(existing.length){
      if(existing.length===1&&existing[0].type===name&&existing[0].from===start&&existing[0].cents===cents)
        return {id:id,duplicate:true};
      throw new Error('Identificativo già utilizzato.');
    }
    const parts=all.filter(function(s){return s.type.toLocaleLowerCase('it-IT')===name.toLocaleLowerCase('it-IT');})
      .sort(function(a,b){return a.from.localeCompare(b.from);});
    if(!parts.length)throw new Error('Pensione non trovata: crea prima la pensione.');
    const open=parts.filter(function(s){return !s.to;});
    if(open.length!==1||parts[parts.length-1].id!==open[0].id)
      throw new Error('Storico non coerente o pensione già conclusa.');
    const old=open[0];
    if(start<=old.from)throw new Error('La nuova decorrenza deve essere successiva all’ultima variazione.');
    if(cents===old.cents)throw new Error('L’importo è invariato.');
    const prevMonth=aggiungiMese_(start.slice(0,7),-1);
    const lastDay=Utilities.formatDate(new Date(Date.UTC(Number(prevMonth.slice(0,4)),
      Number(prevMonth.slice(5,7)),0)), 'UTC','yyyy-MM-dd');
    const now=new Date();
    // L'identificativo nuovo serve anche a riconoscere tentativi ripetuti.
    // In caso di interruzione, lo storico e le righe consentono controllo manuale.
    book.getSheetByName(PENSIONI_TEST.audit).appendRow([
      now,'VARIA_PENSIONE_TEST',who,'amministratore',id,
      name+' · da '+(old.cents/100).toFixed(2)+' a '+(cents/100).toFixed(2)+
      ' euro/mese dal '+start
    ]);
    sheet.getRange(old.row,5,1,2).setValues([[lastDay,'Storica']]);
    sheet.appendRow([id,old.type,cents/100,start,'','Attiva',note]);
    return {id:id,duplicate:false};
  }finally{lock.releaseLock();}
}

function segmentiPensioni_(book){
  const sheet=book.getSheetByName(PENSIONI_TEST.name);
  if(!sheet)throw new Error('Scheda Pensioni mancante.');
  const hdr=sheet.getRange(1,1,1,7).getDisplayValues()[0];
  const expected=['ID pensione','Tipologia','Importo mensile previsto (€)',
    'Decorrenza dal','Decorrenza al','Stato','Note'];
  expected.forEach(function(x,i){if(hdr[i]!==x)throw new Error('Colonna Pensioni non conforme: '+x);});
  const last=sheet.getLastRow(),raw=last>1?sheet.getRange(2,1,last-1,7).getValues():[];
  const items=[];
  raw.forEach(function(r,i){
    if(!String(r[0]||'').trim())return;
    const start=isoDate_(r[3]),end=r[4]?isoDate_(r[4]):'';
    const name=String(r[1]||'').trim();
    const cents=centesimiLettura_(r[2]);
    if(!validDatePensione_(start)||start.slice(8)!=='01'||
      (end&&!validDatePensione_(end))||end&&end<start||
      !name||cents<=0)throw new Error('Riga pensione non valida: '+(i+2));
    items.push({id:String(r[0]),type:name,cents:cents,from:start,to:end,
      status:String(r[5]||''),row:i+2});
  });
  const ids=new Set();
  items.forEach(function(s){if(ids.has(s.id))throw new Error('ID pensione duplicato.');ids.add(s.id);});
  const byType={};
  items.forEach(function(s){const k=s.type.toLocaleLowerCase('it-IT');if(!byType[k])byType[k]=[];byType[k].push(s);});
  Object.keys(byType).forEach(function(k){
    const segments=byType[k].sort(function(a,b){return a.from.localeCompare(b.from);});
    for(let i=1;i<segments.length;i++){
      if(!segments[i-1].to||segments[i-1].to.slice(0,7)>=segments[i].from.slice(0,7))
        throw new Error('Periodi sovrapposti per '+segments[i].type);
    }
  });
  return items;
}

function validDatePensione_(str){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(str||'')))return false;
  const [y,m,d]=str.split('-').map(Number);
  if(y<1900||y>2100)return false;
  const test=new Date(Date.UTC(y,m-1,d));
  return test.getUTCFullYear()===y&&test.getUTCMonth()===m-1&&test.getUTCDate()===d;
}
function aggiungiMese_(ym,delta){
  const y=Number(ym.slice(0,4)),m=Number(ym.slice(5,7));
  const d=new Date(Date.UTC(y,m-1+delta,1));
  return Utilities.formatDate(d,'UTC','yyyy-MM');
}
function verificaPeriodoPensioni_(from,to){
  if(!validDatePensione_(from)||!validDatePensione_(to)||from>to)
    throw new Error('Intervallo date non valido.');
}
function validaIdPensione_(id){
  if(!/^pen-[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(String(id||'')))
    throw new Error('Identificativo pensione non valido.');
}
function inizioMesePensione_(str){
  if(!validDatePensione_(str)||str.slice(8)!=='01')
    throw new Error('La decorrenza deve essere il primo giorno del mese.');
  return str;
}
function nomePensione_(value){
  const s=String(value||'').trim().replace(/\s+/g,' ');
  if(s.length<2||s.length>100||/^[=+@]/.test(s))
    throw new Error('Tipologia pensione non valida.');
  return s;
}
function notePensione_(value){
  const s=String(value||'').trim();
  if(s.length>400||/^[=+@]/.test(s))throw new Error('Note non valide.');
  return s;
}
function importoPensione_(value){
  const s=String(value||'').trim();
  if(!/^\d{1,8}(?:[.,]\d{1,2})?$/.test(s))
    throw new Error('Importo mensile non valido.');
  const cents=Math.round(Number(s.replace(',','.'))*100);
  if(!Number.isSafeInteger(cents)||cents<=0||cents>PENSIONI_TEST.maxCents)
    throw new Error('Importo mensile fuori limite.');
  return cents;
}

/**
 * Movimenti tra libretto postale, Postepay e contanti, solo nell'archivio di TEST.
 * Progetto Apps Script amministrativo (accesso Solo io).
 *
 * Il prelievo NON è una spesa. I saldi effettivi restano rilevazioni manuali.
 * Le uscite sono conteggiate una volta in Spese/Pagamenti.
 */
const LIQ_TEST = Object.freeze({
  transfer:'Trasferimenti liquidità', cash:'Saldi contanti', card:'Saldi Postepay', expense:'Spese',
  audit:'Audit', accounts:['Poste','Postepay','Contanti'], methods:['Poste','Postepay','Contanti','Non specificato']
});

function configuraLiquiditaTest(){
  const who=checkAdmin_();
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('Configurazione occupata: riprova.');
  try{
    const book=getPrestazioniSheet_().getParent();
    creaSchedaLiq_(book,LIQ_TEST.transfer,
      ['ID trasferimento','Data trasferimento','Da','A','Importo (€)','Registrato da','Note']);
    creaSchedaLiq_(book,LIQ_TEST.cash,
      ['ID rilevazione','Data saldo','Contanti rilevati (€)','Inserito da','Note']);
    creaSchedaLiq_(book,LIQ_TEST.card,
      ['ID rilevazione','Data saldo','Saldo Postepay rilevato (€)','Inserito da','Note']);
    const sh=book.getSheetByName(LIQ_TEST.expense);
    if(!sh)throw new Error('Scheda Spese mancante.');
    const header=String(sh.getRange(1,9).getDisplayValue()||'').trim();
    if(header&&header!=='Fonte pagamento')throw new Error('Colonna I già utilizzata: modifica bloccata.');
    const inc=book.getSheetByName(ECON_TEST.income);
    if(!inc)throw Error('Scheda Entrate ricevute mancante.');
    const ih=String(inc.getRange(1,8).getDisplayValue()||'').trim();
    if(ih&&ih!=='Destinazione entrata')throw Error('Colonna H entrate già utilizzata: modifica bloccata.');
    if(!header)sh.getRange(1,9).setValue('Fonte pagamento');
    if(!ih)inc.getRange(1,8).setValue('Destinazione entrata').setFontWeight('bold').setBackground('#e4ede6');
    creaSchedaLiq_(book,'Verifiche movimenti',['Chiave movimento','Impronta movimento','Verificato','Data verifica','Verificato da']);
    creaSchedaLiq_(book,'Movimenti esterni',intestazioniMovimentiEsterniTest_());
    return {ok:true,who:who};
  }finally{lock.releaseLock();}
}

function creaSchedaLiq_(book,name,headers){
  let sh=book.getSheetByName(name);
  if(!sh){
    sh=book.insertSheet(name);
    sh.getRange(1,1,1,headers.length).setValues([headers]);
    sh.setFrozenRows(1);
    sh.getRange(1,1,1,headers.length).setFontWeight('bold').setBackground('#e4ede6');
  }else{
    const row=sh.getRange(1,1,1,headers.length).getDisplayValues()[0];
    headers.forEach(function(h,i){if(row[i]!==h)throw new Error('Struttura non conforme in '+name+', colonna '+(i+1));});
  }
}

function ensureLiquiditaTest_(){
  const book=getPrestazioniSheet_().getParent();
  [LIQ_TEST.transfer,LIQ_TEST.cash,LIQ_TEST.card].forEach(function(n){if(!book.getSheetByName(n))throw new Error('Esegui prima configuraLiquiditaTest.');});
  if(book.getSheetByName('Spese').getRange(1,9).getDisplayValue()!=='Fonte pagamento'||
    !book.getSheetByName(ECON_TEST.income)||book.getSheetByName(ECON_TEST.income).getRange(1,8).getDisplayValue()!=='Destinazione entrata')
    throw new Error('Esegui prima configuraLiquiditaTest.');
  return book;
}

/** Saldi derivati, senza scritture. Le rilevazioni storiche sono a fine giornata;
 * quelle del giorno di registrazione includono i movimenti già registrati.
 * L'ordine di registrazione non prova l'ordine bancario: risultato sempre stimato. */
/** Letture riutilizzate solo all'interno di un singolo riepilogo di sola lettura.
 * Nessuna cache persistente, nessuna condivisione tra richieste o utenti.
 * Le righe originali non vengono mutate dai consumatori. */
/** DEV: lettura multischeda dei soli riepiloghi economici.
 * Non usare per scritture, audit o revisioni. Le verifiche restano su letture tradizionali.
 * Le date sono interpretate solo nelle colonne previste e nel fuso dell'archivio.
 * In caso di formato inatteso si conserva il percorso SpreadsheetApp originale.
 */
function letturaMultiplaEconomiaTest_(book,profile,sharedResult){
  const specs={
    'Spese':{cols:9,day:2,used:[0,2,3,4,5,8]},
    'Pagamenti':{cols:11,day:1,used:[0,1,2,6,9,10]},
    'Entrate ricevute':{cols:8,day:1,used:[0,1,2,3,7]},
    'Trasferimenti liquidità':{cols:7,day:1,used:[0,1,2,3,4,5,6]},
    'Saldi Poste':{cols:5,day:1,used:[0,1,2]},
    'Saldi contanti':{cols:5,day:1,used:[0,1,2]},
    'Saldi Postepay':{cols:5,day:1,used:[0,1,2]}
  };
  if(profile==='movimenti'){
    ['Saldi Poste','Saldi contanti','Saldi Postepay'].forEach(n=>delete specs[n]);
  }else if(profile==='spese'){
    ['Trasferimenti liquidità','Saldi contanti','Saldi Postepay'].forEach(n=>delete specs[n]);
    specs['Spese'].used=[0,1,2,3,4,5,6,7,8];
    specs['Spese'].stamp=[1];
    specs['Pagamenti'].used=[0,1,2,6,7,8,9,10];
    specs['Pagamenti'].stamp=[8];
    specs['Entrate ricevute'].used=[0,1,2,3,4,5,6,7];
    specs['Saldi Poste'].used=[0,1,2,4];
    specs['Categorie spese']={cols:5,day:-1,used:[0,1,2,3]};
  }
  const names=Object.keys(specs);
  const ranges=names.map(n=>"'"+n+"'!A2:"+String.fromCharCode(64+specs[n].cols));
  const result=sharedResult||Sheets.Spreadsheets.get(book.getId(),{
    ranges,
    fields:'properties(timeZone),sheets(properties(title),data(startRow,startColumn,rowData(values(effectiveValue,formattedValue,effectiveFormat(numberFormat(type))))))'
  });
  if(!result.properties||result.properties.timeZone!=='Europe/Rome')return null;
  const out=new Map();
  for(const sh of result.sheets||[]){
    const name=sh.properties&&sh.properties.title;
    if(!Object.prototype.hasOwnProperty.call(specs,name)||out.has(name))throw Error('Risposta riepilogo economico non conforme.');
    const spec=specs[name],grids=sh.data||[];
    if(grids.length!==1||grids[0].startRow!==1||(grids[0].startColumn||0)!==0)throw Error('Intervallo riepilogo non conforme.');
    const rows=[];
    for(const row of grids[0].rowData||[]){
      const values=[];
      for(let i=0;i<spec.cols;i++){
        const cell=(row.values||[])[i]||{},v=cell.effectiveValue||{};
        let value='';
        if(Object.prototype.hasOwnProperty.call(v,'numberValue')){
          const type=cell.effectiveFormat&&cell.effectiveFormat.numberFormat&&cell.effectiveFormat.numberFormat.type;
          if(['DATE','DATE_TIME','TIME'].includes(type)){
            if(spec.stamp&&spec.stamp.includes(i)){
              // Questo valore è consumato esclusivamente da auditOraTest_.
              // Seriali Sheets in ora locale Europe/Rome: arrotonda al ms.
              // Conserva l'esatto formato di visualizzazione dell'audit.
              if(type==='TIME')return null;
              const dt=new Date(Date.UTC(1899,11,30)+Math.round(v.numberValue*86400000));
              if(!Number.isFinite(dt.getTime()))return null;
              const iso=dt.toISOString();
              value=iso.slice(8,10)+'/'+iso.slice(5,7)+'/'+iso.slice(0,4)+' '+iso.slice(11,19);
            }else{
              if(i!==spec.day&&spec.used.includes(i))return null;
              if(i===spec.day&&type==='TIME')return null;
              const date=new Date(Date.UTC(1899,11,30)+Math.floor(v.numberValue)*86400000);
              if(!Number.isFinite(date.getTime()))return null;
              // Pagamenti: la data pagamento può anche essere l'ora di audit
              // di riserva quando la data conferma è vuota.
              if(profile==='spese'&&name==='Pagamenti'&&i===1){
                const confirm=(row.values||[])[8]||{},cv=confirm.effectiveValue||{};
                if(!Object.keys(cv).length||cv.stringValue===''||cv.boolValue===false||cv.numberValue===0)return null;
              }
              value=date.toISOString().slice(0,10);
            }
          }else value=v.numberValue;
        }else if(Object.prototype.hasOwnProperty.call(v,'stringValue'))value=v.stringValue;
        else if(Object.prototype.hasOwnProperty.call(v,'boolValue'))value=v.boolValue;
        else if(v.errorValue)return null;
        values.push(value);
      }
      if(String(values[0]||'').trim()!=='')rows.push(values);
    }
    out.set(name+'|'+spec.cols,rows);
  }
  if(out.size!==names.length)throw Error('Schede riepilogo economico mancanti.');
  return out;
}

function lettureRiepilogoTest_(book,useBatch,probe,profile,preloaded){
  const rows=new Map(preloaded||[]);
  let external;
  if(probe)probe.used=preloaded?'combined':'legacy';
  if(!preloaded&&(probe?probe.mode==='batch':useBatch&&PropertiesService.getScriptProperties().getProperty('ECON_BATCH_TEST')!=='false')){
    const start=Date.now();let status='ok';
    try{
      const data=letturaMultiplaEconomiaTest_(book,profile);
      if(data){data.forEach((v,k)=>rows.set(k,v));if(probe)probe.used='batch';}else status='legacy';
    }catch(e){status=/DEADLINE_EXCEEDED/i.test(String(e&&e.message||e))?'deadline':'errore';throw e;}
    finally{console.log(JSON.stringify({diagnostica:'economia-dev',fase:'lettura_multischeda',ms:Date.now()-start,esito:status}));}
  }
  return {
    read(name,cols){
      const key=name+'|'+cols;
      if(!rows.has(key))rows.set(key,leggiTabEconomica_(book,name,cols));
      return rows.get(key);
    },
    external(){
      if(external===undefined)external=leggiMovimentiEsterniTest_(book,true);
      return external;
    }
  };
}

function saldiCalcolatiTest_(book,to,letture){
  const dati=letture||lettureRiepilogoTest_(book);
  const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
  const until=to<today?to:today;
  const audit=new Map();
  const events=['REGISTRA_SPESA_TEST','CONFERMA_PAGAMENTO_TEST','REGISTRA_ENTRATA_TEST','TRASFERIMENTO_LIQUIDITA_TEST','MOVIMENTO_ESTERNO_TEST','REGOLA_RETTIFICA_PRESTAZIONE_TEST','RILEVA_SALDO_POSTE_TEST','RILEVA_SALDO_POSTEPAY_TEST','RILEVA_CONTANTI_TEST'];
  auditRigheTest_(book,'Audit',6).forEach((r,i)=>{
    const event=String(r[1]),id=String(r[4]);
    if(events.includes(event)&&id){
      const key=event+'|'+id;
      if(audit.has(key))audit.set(key,null);
      else audit.set(key,{index:i,day:isoDate_(r[0])});
    }
  });
  const uncertainCorrections=correzioniStampIncertoTest_(book);
  const stamp=(event,id)=>uncertainCorrections.has(event+'|'+id)?null:audit.get(event+'|'+id)||null;
  const movements=[],seen=new Set();
  function add(event,id,date,amount,source,destination,invalid){
    if(!date||!validDateSaldoTest_(date))throw Error('Data movimento non valida: controlla archivio.');
    if(date>until)return;
    const k=event+'|'+id;
    const duplicate=seen.has(k);seen.add(k);
    movements.push({date,amount,source,destination,stamp:stamp(event,id),invalid:!!invalid||duplicate||!id||!Number.isSafeInteger(amount)||amount<0});
  }
  const norm=k=>LIQ_TEST.accounts.includes(String(k))?String(k):'?';
  dati.read('Spese',9).forEach(r=>add('REGISTRA_SPESA_TEST',String(r[0]),isoDate_(r[2]),centesimiLettura_(r[5]),norm(r[8]),'',false));
  dati.read('Pagamenti',11).forEach(r=>add('CONFERMA_PAGAMENTO_TEST',String(r[0]),isoDate_(r[1]),centesimiLettura_(r[6]),norm(r[10]),'',String(r[9])!=='CONFERMATO_TEST'));
  dati.read('Entrate ricevute',8).forEach(r=>add('REGISTRA_ENTRATA_TEST',String(r[0]),isoDate_(r[1]),centesimiLettura_(r[3]),'',norm(r[7]),false));
  dati.read(LIQ_TEST.transfer,7).forEach(r=>add('TRASFERIMENTO_LIQUIDITA_TEST',String(r[0]),isoDate_(r[1]),centesimiLettura_(r[4]),norm(r[2]),norm(r[3]),!direzioneLiquiditaConsentita_(String(r[2]),String(r[3]))||centesimiLettura_(r[4])<=0));
  dati.external().forEach(r=>add(r.auditEvent||'MOVIMENTO_ESTERNO_TEST',r.id,r.date,r.cents,r.direction==='Uscita'?r.account:'',r.direction==='Entrata'?r.account:'',false));
  const accounts={};
  [['Poste','Saldi Poste','RILEVA_SALDO_POSTE_TEST'],['Postepay',LIQ_TEST.card,'RILEVA_SALDO_POSTEPAY_TEST'],['Contanti',LIQ_TEST.cash,'RILEVA_CONTANTI_TEST']].forEach(([account,sheet,event])=>{
    const candidates=dati.read(sheet,5).map((r,i)=>({id:String(r[0]),date:isoDate_(r[1]),cents:centesimiLettura_(r[2]),stamp:stamp(event,String(r[0])),row:i})).filter(s=>s.id&&validDateSaldoTest_(s.date)&&s.date<=until);
    candidates.sort((a,b)=>a.date.localeCompare(b.date)||a.row-b.row);
    const base=candidates[candidates.length-1];
    if(!base){accounts[account]={cents:null,observed:null,status:'missing',blockers:['Manca il saldo iniziale.'],movementCents:0,count:0};return;}
    let net=0,count=0,ambiguous=0,unknown=0,invalid=0;
    movements.forEach(m=>{
      if(m.source!==account&&m.destination!==account&&m.source!=='?'&&m.destination!=='?')return;
      if(m.date<base.date)return;
      if(m.date===base.date){
        // Una rilevazione retrodatata è trattata come saldo di fine giornata.
        // Per rilevazioni in giornata si usa la sequenza del registro operazioni.
        if(base.stamp&&base.stamp.day!==base.date)return;
        if(!base.stamp||!m.stamp){ambiguous++;return;}
        if(m.stamp.index<=base.stamp.index)return;
        if(m.stamp.day!==base.date){ambiguous++;return;}
      }
      if(m.invalid){invalid++;return;}
      if(m.source==='?'||m.destination==='?'){unknown++;return;}
      net+=(m.destination===account?m.amount:0)-(m.source===account?m.amount:0);count++;
    });
    const blockers=[];
    if(ambiguous)blockers.push('Movimenti nella data della rilevazione con ordine non certo: '+ambiguous);
    if(unknown)blockers.push('Movimenti senza disponibilità identificata: '+unknown);
    if(invalid)blockers.push('Movimenti non definitivi o anomali: '+invalid);
    if(base.cents+net<0)blockers.push('Saldo calcolato negativo: controlla le registrazioni.');
    accounts[account]={cents:base.cents+net,observed:{date:base.date,cents:base.cents},status:blockers.length?'partial':'estimated',blockers,movementCents:net,count};
  });
  const items=LIQ_TEST.accounts.map(k=>accounts[k]);
  return {asOf:until,accounts,totalCents:items.every(x=>x.cents!==null)?items.reduce((s,x)=>s+x.cents,0):null,
    partial:items.some(x=>x.status!=='estimated'),
    note:'Stima dai movimenti registrati, non saldo bancario. Rilevazioni retrodatate a fine giornata; per quelle in giornata, i movimenti successivamente registrati nello stesso giorno sono inclusi. Controlla eventuali operazioni già comprese o non registrate.'};
}

function datiLiquiditaTest(from,to,probe){
  checkAdmin_();verificaPeriodoEconomico_(from,to);
  const book=ensureLiquiditaTest_();
  const dati=lettureRiepilogoTest_(book,true,probe);
  const transfers=dati.read(LIQ_TEST.transfer,7).map(function(r){
    return {id:String(r[0]),date:isoDate_(r[1]),from:String(r[2]),to:String(r[3]),
      cents:centesimiLettura_(r[4]),note:String(r[6]||''),actor:auditRecordTest_(r[5],'')};
  }).filter(function(r){return r.date>=from&&r.date<=to;});
  const expenses=dati.read(LIQ_TEST.expense,9).map(function(r){
    return {date:isoDate_(r[2]),cents:centesimiLettura_(r[5]),
      paymentSource:String(r[8]||'Non specificato')};
  }).filter(function(r){return r.date>=from&&r.date<=to;});
  const cash=dati.read(LIQ_TEST.cash,5).map(function(r){
    return {date:isoDate_(r[1]),cents:centesimiLettura_(r[2])};
  }).filter(function(r){return r.date<=to;}).sort(function(a,b){return a.date.localeCompare(b.date);});
  const poste=dati.read('Saldi Poste',5).map(function(r){
    return {date:isoDate_(r[1]),cents:centesimiLettura_(r[2])};
  }).filter(function(r){return r.date<=to;}).sort(function(a,b){return a.date.localeCompare(b.date);});
  const card=dati.read(LIQ_TEST.card,5).map(function(r){
    return {date:isoDate_(r[1]),cents:centesimiLettura_(r[2])};
  }).filter(function(r){return r.date<=to;}).sort(function(a,b){return a.date.localeCompare(b.date);});
  const paid={Poste:0,Postepay:0,Contanti:0,'Non specificato':0};
  const incomeBySource={Poste:0,Postepay:0,Contanti:0,'Non specificato':0};
  let unknownIncomeCount=0;
  dati.read(ECON_TEST.income,8).forEach(function(r){
    const day=isoDate_(r[1]);if(day<from||day>to)return;
    const dst=LIQ_TEST.accounts.includes(String(r[7]))?String(r[7]):'Non specificato';
    incomeBySource[dst]+=centesimiLettura_(r[3]);
    if(dst==='Non specificato')unknownIncomeCount++;
  });
  expenses.forEach(function(r){
    const src=LIQ_TEST.methods.indexOf(r.paymentSource)>=0?r.paymentSource:'Non specificato';
    paid[src]+=r.cents;
  });
  const personnel={Poste:0,Postepay:0,Contanti:0,'Non specificato':0};
  const payments=dati.read('Pagamenti',11);
  const warnings=[];
  payments.forEach(function(r){
    const date=isoDate_(r[1]);
    if(date<from||date>to)return;
    const state=String(r[9]||'');
    if(state!=='CONFERMATO_TEST'){
      warnings.push('Pagamento non definitivo escluso dal riepilogo.');
      return;
    }
    const source=LIQ_TEST.methods.includes(String(r[10]))?
      String(r[10]):'Non specificato';
    personnel[source]+=centesimiLettura_(r[6]);
  });
  const external=dati.external().filter(r=>r.date>=from&&r.date<=to);
  const externalIn={Poste:0,Postepay:0,Contanti:0},externalOut={Poste:0,Postepay:0,Contanti:0};
  external.forEach(r=>{if(r.direction==='Entrata'){externalIn[r.account]+=r.cents;incomeBySource[r.account]+=r.cents;}else if(r.rettifica)personnel[r.account]+=r.cents;else if(r.reimbursement)paid[r.account]+=r.cents;else externalOut[r.account]+=r.cents;});
  const allOut={Poste:paid.Poste+personnel.Poste+externalOut.Poste,
    Postepay:paid.Postepay+personnel.Postepay+externalOut.Postepay,
    Contanti:paid.Contanti+personnel.Contanti+externalOut.Contanti,
    'Non specificato':paid['Non specificato']+personnel['Non specificato']};
  // I trasferimenti sono movimenti interni: non rappresentano uscite
  // complessive e non modificano le rilevazioni dei saldi.
  // Solo direzioni realmente previste, senza confondere trasferimenti e spese.
  const transferSummary={};
  const flowByAccount={};
  LIQ_TEST.accounts.forEach(src=>{flowByAccount[src]={inCents:0,outCents:0};});
  const seenTransfers=new Set();
  let shifted=0;
  transfers.forEach(function(r){
    if(seenTransfers.has(r.id))throw Error('ID trasferimento duplicato: verificare archivio.');
    seenTransfers.add(r.id);
    if(!direzioneLiquiditaConsentita_(r.from,r.to)||!Number.isSafeInteger(r.cents)||r.cents<=0){
      warnings.push('Trasferimento non valido, escluso dai movimenti attribuiti.');
      return;
    }
    const key=r.from+'>'+r.to;
    const item=transferSummary[key]||{from:r.from,to:r.to,cents:0,count:0};
    item.cents+=r.cents;item.count++;transferSummary[key]=item;
    flowByAccount[r.from].outCents+=r.cents;
    flowByAccount[r.to].inCents+=r.cents;
    shifted+=r.cents;
  });
  const unidentified={
    expenseCents:paid['Non specificato'],
    personnelCents:personnel['Non specificato'],
    totalCents:allOut['Non specificato'],
    incomeCents:incomeBySource['Non specificato'],incomeCount:unknownIncomeCount,
    expenseCount:expenses.filter(function(r){
      return !LIQ_TEST.accounts.includes(r.paymentSource);
    }).length,
    personnelCount:payments.filter(function(r){
      const day=isoDate_(r[1]);
      return day>=from&&day<=to&&String(r[9]||'')==='CONFERMATO_TEST'&&
        !LIQ_TEST.accounts.includes(String(r[10]));
    }).length
  };
  // Questi importi sono movimenti del periodo, NON disponibilità
  // effettive e NON devono essere sommati ai saldi rilevati.
  const recordedMovement={};
  LIQ_TEST.accounts.forEach(function(k){
    const f=flowByAccount[k];
    recordedMovement[k]={expenseCents:paid[k],personnelCents:personnel[k],incomeCents:incomeBySource[k],
      transferInCents:f.inCents,transferOutCents:f.outCents,externalInCents:externalIn[k],externalOutCents:externalOut[k],
      netCents:incomeBySource[k]+f.inCents-f.outCents-allOut[k]};
  });
  const snapshots=[poste[poste.length-1],card[card.length-1],cash[cash.length-1]];
  const sameDate=snapshots.every(Boolean)&&snapshots.every(s=>s.date===snapshots[0].date);

  return {test:true,from:from,to:to,transfers:transfers.sort(function(a,b){return b.date.localeCompare(a.date);}),
    transferredCents:shifted,transferSummary:transferSummary,
    calculated:saldiCalcolatiTest_(book,to,dati),
    unidentified:unidentified,recordedMovement:recordedMovement,externalIn,externalOut,
    expensesBySource:paid,compensiBySource:personnel,usciteBySource:allOut,incomeBySource:incomeBySource,warnings:warnings,
    cash:cash.length?cash[cash.length-1]:null,
    poste:snapshots[0]||null,postepay:snapshots[1]||null,
    // Non sommare tre rilevazioni effettuate in giorni diversi.
    combinedObservedCents:sameDate?snapshots.reduce((sum,s)=>sum+s.cents,0):null
  };
}

function direzioneLiquiditaConsentita_(src,dst){
  return ['Poste>Postepay','Postepay>Contanti','Poste>Contanti',
    'Contanti>Poste','Contanti>Postepay'].includes(src+'>'+dst);
}

function registraTrasferimentoTest(id,date,from,to,amount,note){return scriviTrasferimentoPonteTest_(id,date,from,to,amount,note,checkAdmin_(),'amministratore');}

function registraSaldoContantiTest(id,date,amount,note){
  return registraSaldoLiquidita_(LIQ_TEST.cash,'RILEVA_CONTANTI_TEST',id,date,amount,note);
}

function registraSaldoPostepayTest(id,date,amount,note){
  return registraSaldoLiquidita_(LIQ_TEST.card,'RILEVA_SALDO_POSTEPAY_TEST',id,date,amount,note);
}

function registraSaldoLiquidita_(name,event,id,date,amount,note){
  const who=checkAdmin_();
  validaIdEconomico_(id);validaGiornoEconomico_(date);
  const cents=parseImportoEconomico_(amount,true);
  const text=testoEconomico_(note,400,false);
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('Archivio occupato.');
  try{
    const book=ensureLiquiditaTest_(),sh=book.getSheetByName(name);
    const old=cercaIdEconomico_(sh,id);
    if(old){
      if(isoDate_(old[1])!==date||centesimiLettura_(old[2])!==cents||
        String(old[4]||'')!==text)throw new Error('ID già utilizzato per dati differenti.');
      return {id:id,duplicate:true};
    }
    const now=new Date();
    sh.appendRow([id,date,cents/100,who,text]);
    book.getSheetByName(LIQ_TEST.audit).appendRow([
      now,event,who,'amministratore',id,
      date+' · '+(cents/100).toFixed(2)+' euro'
    ]);
    return {id:id,duplicate:false};
  }finally{lock.releaseLock();}
}

/**
 * Quadro economico unico - SOLA LETTURA nell'archivio di TEST.
 * Progetto Apps Script amministrativo riservato. Non esporre al servizio pubblico.
 * Distinzione fondamentale: previsioni, flussi registrati e saldo effettivo Poste.
 */
/** Riepilogo: una sola lettura multischeda per i due decodificatori esistenti.
 * Solo dati in memoria per la richiesta corrente. Nessun uso nelle scritture.
 * Se il formato non e' supportato da uno dei decodificatori, percorso precedente.
 */
function letturaCondivisaQuadroTest_(book){
 const compensi={'Persone':8,'Prestazioni':22,'Dettaglio saldi':4};
 const economia={'Spese':9,'Pagamenti':11,'Entrate ricevute':8,'Trasferimenti liquidità':7,'Saldi Poste':5,'Saldi contanti':5,'Saldi Postepay':5};
 const all=Object.assign({},compensi,economia),names=Object.keys(all);
 const result=Sheets.Spreadsheets.get(book.getId(),{
  ranges:names.map(n=>"'"+n+"'!A2:"+String.fromCharCode(64+all[n])),
  fields:'properties(timeZone),sheets(properties(title),data(startRow,startColumn,rowData(values(effectiveValue,formattedValue,effectiveFormat(numberFormat(type))))))'
 });
 if(!result.properties||result.properties.timeZone!=='Europe/Rome')return null;
 const sheets=result.sheets||[],seen=new Set();
 for(const sh of sheets){
  const n=sh.properties&&sh.properties.title;
  if(!Object.prototype.hasOwnProperty.call(all,n)||seen.has(n))throw Error('Risposta riepilogo condiviso non conforme.');
  seen.add(n);
 }
 if(seen.size!==names.length)throw Error('Schede riepilogo condiviso mancanti.');
 const subset=spec=>({properties:result.properties,sheets:sheets.filter(sh=>Object.prototype.hasOwnProperty.call(spec,sh.properties.title))});
 const c=letturaMultiplaCompensiTest_(book,subset(compensi));
 const e=letturaMultiplaEconomiaTest_(book,undefined,subset(economia));
 return c&&e?{compensi:c,economia:e}:null;
}
function quadroEconomicoTest(from,to,probe){
  checkAdmin_();
  verificaPeriodoEconomico_(from,to);
  const sheet=getPrestazioniSheet_(),book=sheet.getParent();
  // DEV: lettura condivisa collaudata; i due interruttori batch restano rispettati.
  let shared=null;
  const combined=probe?probe.mode==='combined':true;
  const flags=combined?PropertiesService.getScriptProperties():null;
  if(combined&&flags.getProperty('COMPENSI_BATCH_TEST')!=='false'&&flags.getProperty('ECON_BATCH_TEST')!=='false'){
    const started=Date.now();
    shared=letturaCondivisaQuadroTest_(book);
    console.log(JSON.stringify({diagnostica:'quadro-dev',fase:'lettura_condivisa',ms:Date.now()-started,esito:shared?'combined':'fallback'}));
  }
  const lettureCompensi=lettureCompensiTest_(sheet,true,undefined,shared&&shared.compensi);
  const dati=lettureRiepilogoTest_(book,true,combined&&!shared&&probe?{mode:'batch'}:probe,undefined,shared&&shared.economia);
  if(combined&&probe)probe.used=shared?'combined':'fallback';
  const pensioni=elencoPensioniTest(from,to,combined?book:undefined);
  // Riusiamo le stesse regole del riepilogo pagamenti: solo prestazioni
  // approvate, non saldate e con importi calcolabili. Le voci bloccate
  // restano separate: non vanno conteggiate come zero da pagare.
  const persons=elencoPersoneSaldoTest(lettureCompensi);
  // Shared only by the read-only summaries within this request.
  let referencedRows,referencedIds;
  lettureCompensi.referencedForReadOnly=rows=>{
    if(rows!==referencedRows){referencedIds=new Set(rows.map(r=>String(r[1]||'').trim()));referencedRows=rows;}
    return referencedIds;
  };
  const outstanding={totalCents:0,itemCount:0,blockedCount:0,people:[]};
  persons.forEach(function(person){
    const summary=calcolaSaldoTest_(person.id,from,to,null,lettureCompensi);
    outstanding.totalCents+=summary.totalCents;
    outstanding.itemCount+=summary.items.length;
    outstanding.blockedCount+=summary.blocked.length;
    if(summary.items.length||summary.blocked.length){
      outstanding.people.push({
        name:summary.person,
        cents:summary.totalCents,
        items:summary.items.length,
        blocked:summary.blocked.length
      });
    }
  });
  if(!Number.isSafeInteger(outstanding.totalCents))
    throw new Error('Totale compensi da saldare non valido.');
  const entrate=dati.read('Entrate ricevute',8);
  const spese=dati.read('Spese',9);
  const pagamenti=dati.read('Pagamenti',11);
  const saldi=dati.read('Saldi Poste',5);
  const saldiContanti=dati.read('Saldi contanti',5);
  const saldiPostepay=dati.read(LIQ_TEST.card,5);
  const movimenti=[];
  const warnings=[];
  let incomeCents=0,expenseCents=0,paidCents=0,externalInCents=0,externalOtherOutCents=0;
  dati.external().filter(r=>r.date>=from&&r.date<=to).forEach(r=>{
    const incoming=r.direction==='Entrata';
    if(incoming){incomeCents+=r.cents;externalInCents+=r.cents;}else if(r.rettifica)paidCents+=r.cents;else if(r.reimbursement)expenseCents+=r.cents;else externalOtherOutCents+=r.cents;
    movimenti.push({date:r.date,kind:r.reimbursement?'spesa':r.rettifica&&!incoming?'personale':'esterno',title:descrizioneMovimentoEsternoTest_(r),cents:incoming?r.cents:-r.cents});
  });
  let sourceUnknownExpenseCents=0,sourceUnknownPaymentCents=0;
  let sourceUnknownExpenseCount=0,sourceUnknownPaymentCount=0;
  entrate.forEach(function(r){
    const d=isoDate_(r[1]);if(d<from||d>to)return;
    const cents=centesimiLettura_(r[3]);
    if(cents<0)throw new Error('Entrata negativa nel foglio.');
    incomeCents+=cents;
    movimenti.push({date:d,kind:'entrata',title:String(r[2]||'Entrata'),cents:cents});
  });
  spese.forEach(function(r){
    const d=isoDate_(r[2]);if(d<from||d>to)return;
    const cents=centesimiLettura_(r[5]);
    if(cents<0)throw new Error('Spesa negativa nel foglio.');
    expenseCents+=cents;
    if(!LIQ_TEST.accounts.includes(String(r[8]||''))){
      sourceUnknownExpenseCents+=cents;sourceUnknownExpenseCount++;
    }
    movimenti.push({date:d,kind:'spesa',title:String(r[3]||'')+' · '+String(r[4]||''),cents:-cents});
  });
  pagamenti.forEach(function(r){
    const d=isoDate_(r[1]);if(d<from||d>to)return;
    const status=String(r[9]||'').trim();
    if(status!=='CONFERMATO_TEST'){
      warnings.push('È presente un pagamento non definitivo; non è incluso nel totale delle uscite.');
      return;
    }
    const cents=centesimiLettura_(r[6]);
    if(cents<0)throw new Error('Pagamento negativo nel foglio.');
    paidCents+=cents;
    if(!LIQ_TEST.accounts.includes(String(r[10]||''))){
      sourceUnknownPaymentCents+=cents;sourceUnknownPaymentCount++;
    }
    movimenti.push({date:d,kind:'personale',title:'Compenso personale · '+String(r[2]||''),cents:-cents});
  });
  // Select the latest observation in one pass; equal dates retain the last physical row.
  const latestObservation=rows=>{
    let latest=null;
    rows.forEach(r=>{
      const item={date:isoDate_(r[1]),cents:centesimiLettura_(r[2])};
      if(item.date<=to&&(!latest||item.date.localeCompare(latest.date)>=0))latest=item;
    });
    return latest;
  };
  const poste=latestObservation(saldi);
  const isBeforePeriod=poste&&poste.date<from;
  const contanti=latestObservation(saldiContanti);
  const cashBeforePeriod=contanti&&contanti.date<from;
  const postepay=latestObservation(saldiPostepay);
  movimenti.sort(function(a,b){return b.date.localeCompare(a.date);});
  return {
    test:true,from:from,to:to,
    pensioniPrevisteCents:pensioni.totalCents,
    pensioniPerMese:pensioni.months,
    incomeCents:incomeCents,expenseCents:expenseCents,
    paidCents:paidCents,outgoingCents:expenseCents+paidCents+externalOtherOutCents,externalInCents,externalOtherOutCents,
    outstanding:outstanding,
    netRecordedCents:incomeCents-expenseCents-paidCents-externalOtherOutCents,
    calculated:saldiCalcolatiTest_(book,to,dati),
    poste:poste,
    posteBeforePeriod:!!isBeforePeriod,
    contanti:contanti,
    contantiBeforePeriod:!!cashBeforePeriod,
    postepay:postepay,postepayBeforePeriod:!!(postepay&&postepay.date<from),
    sourcesUnspecified:{
      expenseCents:sourceUnknownExpenseCents,
      personnelCents:sourceUnknownPaymentCents,
      expenseCount:sourceUnknownExpenseCount,
      personnelCount:sourceUnknownPaymentCount,
      totalCents:sourceUnknownExpenseCents+sourceUnknownPaymentCents
    },
    allObservedSameDate:!!(poste&&postepay&&contanti&&poste.date===postepay.date&&poste.date===contanti.date),
    movimenti:movimenti.slice(0,100),
    otherMovements:Math.max(0,movimenti.length-100),
    warnings:warnings,
    note:'Il risultato netto riguarda soltanto i movimenti registrati nel periodo, '+
      'non i saldi di libretto, Postepay e contanti. I saldi calcolati sono stime dai movimenti registrati; '+
      'le rilevazioni manuali restano distinte. Le pensioni previste non sono incassi; '+
      'per il confronto tra rilevazioni e movimenti usa Disponibilità economiche → Verifica dei saldi.'
  };
}

/**
 * Riconciliazione prudenziale di libretto, Postepay e contanti, archivio TEST.
 * Esegue solo letture: non corregge saldi, non crea movimenti.
 * Le rilevazioni sono punti fermi; movimenti incompleti non generano "quadrature" fittizie.
 */
function riconciliaLiquiditaTest(from,to,probe) {
  checkAdmin_();
  verificaPeriodoEconomico_(from,to);
  const book=ensureLiquiditaTest_();
  const dati=lettureRiepilogoTest_(book,true,probe);
  const posteRaw=dati.read('Saldi Poste',5);
  const cashRaw=dati.read('Saldi contanti',5);
  const cardRaw=dati.read(LIQ_TEST.card,5);
  const transferRaw=dati.read('Trasferimenti liquidità',7);
  const expenseRaw=dati.read('Spese',9);
  const incomeRaw=dati.read('Entrate ricevute',8);
  const paidRaw=dati.read('Pagamenti',11);
  // Stesso criterio delle disponibilità calcolate: ordine del registro
  // per osservazioni in giornata, fine giornata per osservazioni retrodatate.
  const audit=new Map();
  auditRigheTest_(book,'Audit',6).forEach((r,i)=>{
    const key=String(r[1])+'|'+String(r[4]);
    const day=isoDate_(r[0]);
    audit.set(key,audit.has(key)||!validDateSaldoTest_(day)?null:{index:i,day});
  });
  const uncertainCorrections=correzioniStampIncertoTest_(book);
  const stamp=(event,id)=>uncertainCorrections.has(event+'|'+id)?null:audit.get(event+'|'+id)||null;
  const snapshotEvents={Poste:'RILEVA_SALDO_POSTE_TEST',Postepay:'RILEVA_SALDO_POSTEPAY_TEST',Contanti:'RILEVA_CONTANTI_TEST'};
  const snapshots=function(rows,kind){
    return rows.map(function(r,i){
      return {id:String(r[0]),date:isoDate_(r[1]),cents:centesimiLettura_(r[2]),kind:kind,row:i,stamp:stamp(snapshotEvents[kind],String(r[0]))};
    }).filter(function(r){return r.date<=to;})
    .sort(function(a,b){return a.date.localeCompare(b.date)||a.row-b.row;});
  };
  const ps=snapshots(posteRaw,'Poste'),cs=snapshots(cashRaw,'Contanti'),ks=snapshots(cardRaw,'Postepay');
  const latest=function(a){return a.length?a[a.length-1]:null;};
  const entries=[];
  const peoplePayments=paidRaw.map(function(r){
    return {stamp:stamp('CONFERMA_PAGAMENTO_TEST',String(r[0])),date:isoDate_(r[1]),cents:centesimiLettura_(r[6]),
      status:String(r[9]||''),source:String(r[10]||'Non specificato')};
  });
  const expenses=expenseRaw.map(function(r){
    return {stamp:stamp('REGISTRA_SPESA_TEST',String(r[0])),date:isoDate_(r[2]),cents:centesimiLettura_(r[5]),source:String(r[8]||'Non specificato')};
  });
  const transfers=transferRaw.map(function(r){
    return {stamp:stamp('TRASFERIMENTO_LIQUIDITA_TEST',String(r[0])),date:isoDate_(r[1]),cents:centesimiLettura_(r[4]),src:String(r[2]),dst:String(r[3])};
  });
  const income=incomeRaw.map(function(r){
    return {stamp:stamp('REGISTRA_ENTRATA_TEST',String(r[0])),date:isoDate_(r[1]),cents:centesimiLettura_(r[3]),destination:String(r[7]||'Non specificato')};
  });
  const external=dati.external().map(x=>({...x,stamp:stamp(x.auditEvent||'MOVIMENTO_ESTERNO_TEST',x.id)}));
  // Si può riconciliare in maniera attendibile solo in assenza di movimenti
  // non attribuiti e con due rilevazioni distinte per ciascuna fonte.
  [['Poste',ps],['Postepay',ks],['Contanti',cs]].forEach(function(pair){
    const type=pair[0],arr=pair[1];
    // L'ultima rilevazione deve appartenere al periodo richiesto.
    // La precedente può essere antecedente: costituisce il saldo iniziale.
    const observed=arr.filter(function(r){return r.date>=from&&r.date<=to;});
    const b=latest(observed);
    const previous=b?arr.filter(function(r){
      return r.date<b.date||(r.date===b.date&&r.row<b.row);
    }):[];
    const a=latest(previous);
    if(!a||!b) {
      entries.push({source:type,status:'insufficient',
        reason:'Servono una rilevazione nel periodo e una rilevazione precedente.',
        start:a||null,end:b||null});
      return;
    }
    if(a.date===b.date){
      entries.push({source:type,status:'insufficient',reason:'Le due ultime rilevazioni sono dello stesso giorno: ordine dei movimenti non noto.',start:a,end:b});
      return;
    }
    // Le osservazioni in giornata includono le operazioni già registrate.
    // L'ordine ignoto ai due estremi rende il confronto parziale, non certo.
    const ambiguous=new Set();
    function relevant(x){
      const sources=[x.source,x.src,x.dst,x.destination,x.account].filter(v=>v!==undefined);
      return sources.includes(type)||sources.some(v=>!LIQ_TEST.accounts.includes(v));
    }
    function afterObservation(x,s){
      if(s.stamp&&s.stamp.day>s.date)return false; // saldo storico di fine giornata
      if(!s.stamp||s.stamp.day!==s.date||!x.stamp||x.stamp.day!==x.date){
        if(relevant(x))ambiguous.add(x);
        return null;
      }
      return x.stamp.index>s.stamp.index;
    }
    const within=function(x){
      if(x.date<a.date||x.date>b.date)return false;
      if(x.date===a.date)return afterObservation(x,a)===true;
      if(x.date===b.date)return afterObservation(x,b)===false;
      return true;
    };
    const unknownExpenses=expenses.filter(function(x){
      return within(x)&&x.source==='Non specificato';
    });
    const paymentsWithin=peoplePayments.filter(within);
    const unknownPayments=paymentsWithin.filter(function(x){
      return x.status==='CONFERMATO_TEST'&&!LIQ_TEST.accounts.includes(x.source);
    });
    const incompletePays=paymentsWithin.filter(function(x){
      return x.status!=='CONFERMATO_TEST';
    });
    const unknownIncome=income.filter(x=>within(x)&&!LIQ_TEST.accounts.includes(x.destination));
    const other=expenses.filter(function(x){
      return within(x)&&!LIQ_TEST.methods.includes(x.source);
    });
    const blockers=[];
    const invalidTransfers=transfers.filter(x=>within(x)&&(!direzioneLiquiditaConsentita_(x.src,x.dst)||!Number.isSafeInteger(x.cents)||x.cents<=0));
    if(invalidTransfers.length)blockers.push('Trasferimenti da verificare: '+invalidTransfers.length);
    if(unknownExpenses.length||other.length)
      blockers.push('Spese senza fonte di pagamento: '+(unknownExpenses.length+other.length));
    if(unknownPayments.length)
      blockers.push('Compensi senza fonte del pagamento: '+unknownPayments.length);
    if(unknownIncome.length)
      blockers.push('Entrate senza conto destinatario: '+unknownIncome.length);
    if(incompletePays.length)
      blockers.push('Pagamenti non confermati: '+incompletePays.length);
    // Solo i movimenti con fonte esplicita sono attribuiti.
    const out=expenses.filter(function(x){return within(x)&&x.source===type;})
      .reduce(function(sum,x){return sum+x.cents;},0);
    const inTransfer=transfers.filter(function(x){return within(x)&&x.dst===type&&direzioneLiquiditaConsentita_(x.src,x.dst)&&x.cents>0;})
      .reduce(function(sum,x){return sum+x.cents;},0);
    const outTransfer=transfers.filter(function(x){return within(x)&&x.src===type&&direzioneLiquiditaConsentita_(x.src,x.dst)&&x.cents>0;})
      .reduce(function(sum,x){return sum+x.cents;},0);
    let paidPersonnel=paymentsWithin.filter(function(x){
      return x.status==='CONFERMATO_TEST'&&x.source===type;
    }).reduce(function(sum,x){return sum+x.cents;},0);
    const incomeAttributed=income.filter(x=>within(x)&&x.destination===type).reduce((sum,x)=>sum+x.cents,0);
    const ext=external.filter(x=>within(x)&&x.account===type);
    const externalInCents=ext.filter(x=>x.direction==='Entrata').reduce((s,x)=>s+x.cents,0);
    paidPersonnel+=ext.filter(x=>x.rettifica&&x.direction==='Uscita').reduce((s,x)=>s+x.cents,0);
    const externalOutCents=ext.filter(x=>x.direction==='Uscita'&&!x.rettifica).reduce((s,x)=>s+x.cents,0);
    if(ambiguous.size)blockers.push('Movimenti nella data di una rilevazione con ordine non certo: '+ambiguous.size);
    const expected=a.cents+incomeAttributed+inTransfer-outTransfer-out-paidPersonnel+externalInCents-externalOutCents;
    const diff=b.cents-expected;
    entries.push({source:type,status:blockers.length?'partial':diff===0?'matched':'difference',
      start:a,end:b,expectedCents:expected,differenceCents:diff,
      knownExpenseCents:out,knownPersonnelCents:paidPersonnel,knownIncomeCents:incomeAttributed,
      transferInCents:inTransfer,transferOutCents:outTransfer,externalInCents,externalOutCents,
      blockers:blockers,reason:blockers.length?'Confronto parziale: controlla attribuzioni, ordine delle registrazioni e movimenti incompleti.':(diff===0?'Rilevazioni coerenti con i movimenti registrati.':'Differenza da verificare.')});
  });
  // Non sommare snapshots presi in giorni diversi. Non retrodatare il saldo.
  const latestPoste=latest(ps),latestCash=latest(cs),latestPostepay=latest(ks);
  return {test:true,from:from,to:to,entries:entries,
    latestPoste:latestPoste,latestPostepay:latestPostepay,latestCash:latestCash,
    totalObservedCents:latestPoste&&latestPostepay&&latestCash&&latestPoste.date===latestPostepay.date&&latestPoste.date===latestCash.date
      ?latestPoste.cents+latestPostepay.cents+latestCash.cents:null,
    note:'La riconciliazione considera spese, compensi confermati e trasferimenti attribuiti a libretto, Postepay o contanti tra due rilevazioni. Per rilevazioni in giornata usa l’ordine delle registrazioni; quelle retrodatate sono a fine giornata. Ordine non certo, entrate senza destinazione, fonti non specificate e pagamenti incompleti rendono il confronto parziale. Le differenze non modificano mai i saldi.'
  };
}

/** Registro amministrativo: ogni trasferimento compare con segno opposto nei due conti.
 * Le spunte sono eventi separati, non cambiano importi, saldi o scritture originarie. */
function movimentiContoTest(conto,from,to,probe,legacyOnly){
  checkAdmin_();verificaPeriodoEconomico_(from,to);
  if(!['Poste','Postepay','Contanti','Non specificato'].includes(conto))throw Error('Disponibilità non valida.');
  if((Date.parse(to)-Date.parse(from))/86400000>366)throw Error('Seleziona al massimo 367 giorni.');
  const book=ensureLiquiditaTest_();
  const sheet=book.getSheetByName('Verifiche movimenti');
  if(!sheet)throw Error('Esegui prima configuraLiquiditaTest.');
  const expected=['Chiave movimento','Impronta movimento','Verificato','Data verifica','Verificato da'];
  if(sheet.getRange(1,1,1,5).getDisplayValues()[0].some((v,i)=>v!==expected[i]))throw Error('Schema verifiche non valido.');
  const dati=lettureRiepilogoTest_(book,!legacyOnly,probe,'movimenti');
  const marks=new Map();
  leggiTabEconomica_(book,'Verifiche movimenti',5).forEach(r=>marks.set(String(r[0]),r));
  const result=[],keys=new Set();
  const norm=s=>LIQ_TEST.accounts.includes(String(s))?String(s):'Non specificato';
  function add(kind,id,date,account,cents,description,other){
    if(account!==conto||date<from||date>to)return;
    if(!validDateSaldoTest_(date)||!Number.isSafeInteger(cents)||cents===0||!id)throw Error('Movimento non valido: controllare archivio.');
    const key=kind+'|'+id+'|'+account;
    if(keys.has(key))throw Error('Movimento duplicato: controllare archivio.');
    keys.add(key);
    const fingerprint='v1:'+JSON.stringify([key,date,cents,description,other||'']);
    const mark=marks.get(key);
    const verified=!!(mark&&String(mark[1])===fingerprint&&String(mark[2])==='SI');
    result.push({key,fingerprint,date,kind,account,cents,description,other:other||'',verified,
      verification:verified?auditRecordTest_(mark[4],mark[3]):null});
  }
  dati.read('Spese',9).forEach(r=>add('spesa',String(r[0]),isoDate_(r[2]),norm(r[8]),-centesimiLettura_(r[5]),String(r[3])+' · '+String(r[4]),''));
  dati.read('Pagamenti',11).forEach(r=>{
    if(String(r[9])==='CONFERMATO_TEST')add('compenso',String(r[0]),isoDate_(r[1]),norm(r[10]),-centesimiLettura_(r[6]),'Compenso · '+String(r[2]),'');
  });
  dati.read('Entrate ricevute',8).forEach(r=>add('entrata',String(r[0]),isoDate_(r[1]),norm(r[7]),centesimiLettura_(r[3]),String(r[2]),''));
  dati.read('Trasferimenti liquidità',7).forEach(r=>{
    const src=String(r[2]),dst=String(r[3]),day=isoDate_(r[1]),cents=centesimiLettura_(r[4]);
    if(day<from||day>to)return;
    if(!direzioneLiquiditaConsentita_(src,dst)||cents<=0)throw Error('Trasferimento non valido: controllare archivio.');
    const name=k=>k==='Poste'?'Libretto postale':k;
    const label=name(src)+' → '+name(dst)+(r[6]?' · '+String(r[6]):'');
    add('trasferimento',String(r[0]),day,src,-cents,label,dst);
    add('trasferimento',String(r[0]),day,dst,cents,label,src);
  });
  dati.external().forEach(r=>add('esterno',r.id,r.date,r.account,r.direction==='Entrata'?r.cents:-r.cents,descrizioneMovimentoEsternoTest_(r),r.person));
  result.sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key));
  if(result.length>3000)throw Error('Troppi movimenti: riduci il periodo.');
  const total=result.reduce((a,r)=>a+r.cents,0);
  return {test:true,account:conto,from,to,entries:result,totalCents:total,
    verifiedCount:result.filter(r=>r.verified).length};
}
function verificaMovimentoContoTest(conto,day,key,fingerprint,checked){
  const who=checkAdmin_();
  if(conto==='Non specificato')throw Error('Attribuire prima il movimento alla disponibilità corretta.');
  if(typeof checked!=='boolean'||typeof key!=='string'||typeof fingerprint!=='string'||key.length>300||fingerprint.length>3000)throw Error('Richiesta non valida.');
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw Error('Archivio occupato.');
  try{
    const entry=movimentiContoTest(conto,day,day,null,true).entries.find(r=>r.key===key);
    if(!entry||entry.fingerprint!==fingerprint)throw Error('Movimento cambiato: aggiorna lo storico.');
    if(entry.verified===checked)return {test:true,key,verified:checked,duplicate:true,verification:entry.verification};
    const book=ensureLiquiditaTest_(),now=new Date();
    book.getSheetByName('Verifiche movimenti').appendRow([key,fingerprint,checked?'SI':'NO',now,who]);
    return {test:true,key,verified:checked,duplicate:false,verification:checked?auditRecordTest_(who,now):null};
  }finally{lock.releaseLock();}
}

function registraMovimentoEsternoTest(id,date,direction,account,person,channel,reason,amount,notes){return scriviMovimentoEsternoPonteTest_(id,date,direction,account,person,channel,reason,amount,notes,checkAdmin_(),'amministratore');}

 /** Manuale DEV: confronta i risultati interi in memoria; nei log solo tempi ed esiti.
 * Nessun cambio di proprietà, nessuna scrittura, nessun invio di notifiche.
 * Non avvia ulteriori prove dopo 90 s; non può annullare una chiamata già partita.
 */
function eseguiCollaudoPrestazioniLocaleTest_(){
  const start=Date.now();
  const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
  const from=today.slice(0,7)+'-01';
  const to=new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7),0)).toISOString().slice(0,10);
  const trace='b-'+Utilities.getUuid().toLowerCase();
  const results=[];
  function log(row){results.push(row);console.log(JSON.stringify(Object.assign({diagnostica:'collaudo-dev'},row)));}
  function measure(module,mode,fn){
    const t=Date.now(),probe={mode:mode,used:null};
    console.log(JSON.stringify({diagnostica:'collaudo-dev',modulo:module,modo:mode,esito:'inizio'}));
    try{
      const data=fn(probe);
      if(!data||data.test!==true)throw Error('Risposta non valida.');
      return {data,ms:Date.now()-t,used:probe.used,ok:true};
    }catch(e){return {ok:false,ms:Date.now()-t,used:probe.used,reason:/DEADLINE_EXCEEDED/i.test(String(e&&e.message||e))?'deadline':'errore'};}
  }
  function pair(module,fn){
    if(Date.now()-start>90000){log({modulo:module,esito:'non_eseguito_limite'});return;}
    const legacy=measure(module,'legacy',fn);
    if(!legacy.ok){log({modulo:module,modo:'legacy',ms:legacy.ms,esito:legacy.reason});return;}
    if(Date.now()-start>90000){log({modulo:module,msLegacy:legacy.ms,esito:'non_eseguito_limite'});return;}
    const batch=measure(module,'batch',fn);
    if(!batch.ok){log({modulo:module,msLegacy:legacy.ms,msBatch:batch.ms,esito:batch.reason});return;}
    const same=JSON.stringify(legacy.data)===JSON.stringify(batch.data);
    log({modulo:module,msLegacy:legacy.ms,msBatch:batch.ms,modoEffettivo:batch.used,risultatiIdentici:same,esito:!same?'differenza':batch.used==='batch'?'ok':'fallback_legacy'});
  }
  function single(module,fn){
    if(Date.now()-start>90000){log({modulo:module,esito:'non_eseguito_limite'});return;}
    const m=measure(module,'attuale',fn);
    log({modulo:module,ms:m.ms,esito:m.ok?'ok':m.reason});
  }
  pair('compensi',probe=>{
    const letture=lettureCompensiTest_(getPrestazioniSheet_(),true,probe);
    const people=elencoPersoneSaldoTest(letture);
    return {test:true,people,summaries:people.map(p=>calcolaSaldoTest_(p.id,from,to,null,letture))};
  });
  pair('disponibilita',probe=>datiLiquiditaTest(from,to,probe));
  pair('quadro',probe=>quadroEconomicoTest(from,to,probe));
  single('budget_completo',()=>budgetAdminCompletoTest_(from,to,trace));
  pair('movimenti_postepay',probe=>movimentiContoTest('Postepay',from,to,probe));
  pair('riconciliazione',probe=>riconciliaLiquiditaTest(from,to,probe));
  pair('spese_entrate',probe=>datiEconomiciTest(from,to,probe));
  const ok=results.every(r=>r.esito==='ok');
  console.log(JSON.stringify({diagnostica:'collaudo-dev',fase:'fine',ms:Date.now()-start,esito:ok?'ok':'verificare',moduli:results.length}));
  return {test:true,ok,results};
}

/** Confronto locale riservato: output integrale confrontato in memoria.
 * Nessun importo, nome o riga nei log. Nessun cambiamento di configurazione.
 */
function confrontoQuadroCondivisoLocaleTest_(){
 const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
 const from=today.slice(0,7)+'-01';
 const to=new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7),0)).toISOString().slice(0,10);
 const results=[];
 for(let i=0;i<3;i++){
  const modes=i%2===0?['batch','combined']:['combined','batch'],r={};
  for(const mode of modes){
   const probe={mode},start=Date.now(),data=quadroEconomicoTest(from,to,probe);
   r[mode]={data,ms:Date.now()-start,used:probe.used};
  }
  const entry={prova:i+1,separatoMs:r.batch.ms,condivisoMs:r.combined.ms,modoBase:r.batch.used,modoNuovo:r.combined.used,identici:JSON.stringify(r.batch.data)===JSON.stringify(r.combined.data)};
  results.push(entry);console.log(JSON.stringify(entry));
  if(!entry.identici||entry.modoBase!=='batch'||entry.modoNuovo!=='combined')break;
 }
 const result={test:true,ok:results.length===3&&results.every(r=>r.identici&&r.modoBase==='batch'&&r.modoNuovo==='combined'),results};
 console.log(JSON.stringify(result));return result;
}

// Ramo locale non raggiungibile da doPost, che passa soltanto payload e identity.
if(localDiagnostic===true){
  const active=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase();
  const owner=String(PropertiesService.getScriptProperties().getProperty('ADMIN_EMAIL')||'').trim().toLowerCase();
  if(!active||active!==owner||active!==identity||!['collaudoLocale','confrontoQuadroLocale'].includes(payload.operation) || args.length!==0)
    throw Error('Diagnostica riservata al proprietario.');
  archivioPonte_(); // Protezione archivio TEST.
  return payload.operation==='confrontoQuadroLocale'?confrontoQuadroCondivisoLocaleTest_():eseguiCollaudoPrestazioniLocaleTest_();
}
switch(payload.operation){
 case 'elencoRettificheTest': if(args.length!==0)throw Error('Parametri non validi.');return elencoRettificheArchivioTest_(identity,...args);
 case 'anteprimaRegolamentoRettificaTest': if(args.length!==1)throw Error('Parametri non validi.');return anteprimaRegolamentoArchivioTest_(identity,...args);
 case 'salvaRegolamentoRettificaTest': if(args.length!==3)throw Error('Parametri non validi.');return salvaRegolamentoArchivioTest_(identity,...args);
 case 'salvaCorrezionePrestazioneTest': if(args.length!==3)throw Error('Parametri non validi.');return salvaArchivioPrestazioniTest_(identity,...args);
 case 'elencoSegnalazioniPrestazioniTest': if(args.length!==0)throw Error('Parametri non validi.');return elencoSegnalazioniPrestazioniTest_(identity);
 case 'anteprimaDecisioneSegnalazioneTest': if(args.length!==1)throw Error('Parametri non validi.');return anteprimaDecisioneSegnalazioneTest_(identity,...args);
 case 'leggiCorrezionePrestazioneTest': if(args.length!==1)throw Error('Parametri non validi.');return leggiArchivioPrestazioniTest_(identity,...args);
 case 'anteprimaCorrezionePrestazioneTest': if(args.length!==1)throw Error('Parametri non validi.');return anteprimaInterfacciaPrestazioniTest_(identity,...args);
 case 'correzioniLeggiTest': if(args.length!==2)throw Error('Parametri non validi.');return correzioniLeggiTest_(identity,...args);
 case 'correzioniSalvaTest': if(args.length!==7)throw Error('Parametri non validi.');return correzioniSalvaTest_(identity,...args);
 case 'correzioniStoricoTest': if(args.length!==2)throw Error('Parametri non validi.');return correzioniStoricoTest_(identity,...args);
 case 'registraMovimentoEsternoTest': if(args.length!==9)throw Error('Parametri non validi.');return registraMovimentoEsternoTest(...args);
 case 'movimentiContoTest': if(args.length!==3)throw Error('Parametri non validi.');return movimentiContoTest(...args);
 case 'verificaMovimentoContoTest': if(args.length!==5)throw Error('Parametri non validi.');return verificaMovimentoContoTest(...args);
 case 'getPrestazioniTest': if(args.length!==0)throw Error('Parametri non validi.');return getPrestazioniTest(...args);
case 'verificaAdminTest': if(args.length!==0)throw Error('Parametri non validi.');return verificaAdminTest(...args);
case 'datiEconomiciTest': if(args.length!==2)throw Error('Parametri non validi.');return datiEconomiciTest(...args);
case 'registraEntrataTest': if(args.length!==8)throw Error('Parametri non validi.');return registraEntrataTest(...args);
case 'registraSaldoPosteTest': if(args.length!==4)throw Error('Parametri non validi.');return registraSaldoPosteTest(...args);
case 'budgetAdminCompletoTest': if(![2,3].includes(args.length))throw Error('Parametri non validi.');return budgetAdminCompletoTest_(...args);
case 'elencoPersoneSaldoTest': if(args.length!==0)throw Error('Parametri non validi.');return elencoPersoneSaldoTest(...args);
case 'riepilogoSaldoTest': if(args.length!==3)throw Error('Parametri non validi.');return riepilogoSaldoTest(...args);
case 'elencoPensioniTest': if(args.length!==2)throw Error('Parametri non validi.');return elencoPensioniTest(...args);
case 'nuovaPensioneTest': if(args.length!==5)throw Error('Parametri non validi.');return nuovaPensioneTest(...args);
case 'variaPensioneTest': if(args.length!==5)throw Error('Parametri non validi.');return variaPensioneTest(...args);
case 'datiLiquiditaTest': if(args.length!==2)throw Error('Parametri non validi.');return datiLiquiditaTest(...args);
case 'registraTrasferimentoTest': if(args.length!==6)throw Error('Parametri non validi.');return registraTrasferimentoTest(...args);
case 'registraSaldoContantiTest': if(args.length!==4)throw Error('Parametri non validi.');return registraSaldoContantiTest(...args);
 case 'registraSaldoPostepayTest': if(args.length!==4)throw Error('Parametri non validi.');return registraSaldoPostepayTest(...args);
case 'configuraLiquiditaTest': if(args.length!==0)throw Error('Parametri non validi.');if(identity!==String(PropertiesService.getScriptProperties().getProperty('ADMIN_EMAIL')||'').trim().toLowerCase())throw Error('Operazione riservata al proprietario.');return configuraLiquiditaTest(...args);
case 'quadroEconomicoTest': if(args.length!==2)throw Error('Parametri non validi.');return quadroEconomicoTest(...args);
case 'riconciliaLiquiditaTest': if(args.length!==2)throw Error('Parametri non validi.');return riconciliaLiquiditaTest(...args);
 default:throw Error('Operazione non consentita.');
 }
}

/** Unica fonte per movimenti di terzi, usata dai riepiloghi e dal budget.
 * Non contiene IBAN né saldi di conti di altre persone. */
function intestazioniMovimentiEsterniTest_(){return ['ID movimento esterno','Data movimento','Direzione','Disponibilità','Persona','Modalità','Causale','Importo (€)','Note','Registrato da','Data registrazione'];}
function validaMovimentoEsternoTest_(direction,account,channel,reason){
  const incoming=['Contributo familiare o regalo','Anticipo ricevuto','Restituzione ricevuta','Rimborso ricevuto','Altro movimento'];
  const outgoing=['Restituzione di un anticipo','Rimborso spesa anticipata','Contributo o regalo','Altro movimento'];
  if(direction!=='Entrata'&&direction!=='Uscita')return false;
  if(!(direction==='Entrata'?incoming:outgoing).includes(reason))return false;
  return (channel==='Contanti'&&account==='Contanti')||
    (channel==='Bonifico'&&account==='Postepay')||
    (direction==='Entrata'&&channel==='Ricarica Postepay'&&account==='Postepay');
}
function leggiMovimentiEsterniTest_(book,includeRettifiche){
  const sh=book.getSheetByName('Movimenti esterni');
  if(!sh)throw Error('Esegui prima configuraLiquiditaTest.');
  const headers=intestazioniMovimentiEsterniTest_();
  if(sh.getRange(1,1,1,headers.length).getDisplayValues()[0].some((v,i)=>v!==headers[i]))throw Error('Struttura movimenti esterni non conforme.');
  const last=sh.getLastRow(),seen=new Set();
  const ordinary=(last>1?sh.getRange(2,1,last-1,headers.length).getValues():[]).filter(r=>String(r[0]||'').trim()).map(r=>{
    const id=String(r[0]),date=dataPonte_(r[1]),direction=String(r[2]),account=String(r[3]),person=String(r[4]),channel=String(r[5]),reason=String(r[6]),cents=denaroPonte_(r[7]),note=String(r[8]||'');
    controlloDatePonte_({from:date,to:date});
    if(seen.has(id)||!person||!cents||!validaMovimentoEsternoTest_(direction,account,channel,reason))throw Error('Movimento esterno non valido o duplicato.');
    seen.add(id);
    return {id,date,direction,account,person,channel,reason,cents,note,who:String(r[9]),at:r[10],reimbursement:direction==='Uscita'&&reason==='Rimborso spesa anticipata'};
  });
  if(!includeRettifiche)return ordinary;
  const adjustments=movimentiRettificheSaldateTest_(notifRegistroPrestazioniTest_(book));
  if(adjustments.some(r=>seen.has(r.id)))throw Error('Regolamento duplicato nei movimenti esterni.');
  return ordinary.concat(adjustments);
}
function descrizioneMovimentoEsternoTest_(r){if(r.rettifica)return 'Rettifica prestazione · '+r.person+' · '+r.reason;return r.channel+' · '+(r.direction==='Entrata'?'Da ':'A ')+r.person+' · '+r.reason+(r.note?' · '+r.note:'');}

function scriviMovimentoEsternoPonteTest_(id,date,direction,account,person,channel,reason,amount,notes,who,role){
  const props=PropertiesService.getScriptProperties();
  if(role==='amministratore'){if(!adminEmailConsentitaMulti_(props,who))throw Error('Accesso non autorizzato.');}
  else if(role==='marianna'){if(!who||who!==String(props.getProperty('PORTAL_USER_EMAIL')||'').trim().toLowerCase()||!['Postepay','Contanti'].includes(account)||(direction==='Uscita'&&(account!=='Postepay'||channel!=='Bonifico')))throw Error('Accesso non autorizzato.');}
  else throw Error('Accesso non autorizzato.');
  if(!/^eco-[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(String(id||'')))throw Error('ID non valido.');
  controlloDatePonte_({from:date,to:date});
  if(date>Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd'))throw Error('La data non può essere futura.');
  const p=String(person||'').trim(),n=String(notes||'').trim();
  if(p.length>120||n.length>400)throw Error('Testo troppo lungo.');
  if(!p||/^[=+@-]|[\u0000-\u001f]/.test(p)||/^[=+@-]|[\u0000-\u001f]/.test(n))throw Error('Indica la persona e usa testo semplice.');
  if(!validaMovimentoEsternoTest_(direction,account,channel,reason))throw Error('Operazione, disponibilità o causale non valida.');
  if(reason==='Rimborso spesa anticipata'&&!n)throw Error('Indica la spesa e il riferimento alla ricevuta nelle note. Non registrare anche una spesa ordinaria.');
  const money=String(amount||'').trim();
  if(!/^\d{1,8}(?:[.,]\d{1,2})?$/.test(money))throw Error('Importo non valido.');
  const cents=denaroPonte_(money);if(cents<=0||cents>100000000)throw Error('Importo fuori limite.');
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw Error('Archivio occupato.');
  try{
    const book=archivioPonte_(),sh=book.getSheetByName('Movimenti esterni');
    correzioneBloccaIdTest_(book,'esterno',id);
    const all=leggiMovimentiEsterniTest_(book);
    const old=all.find(x=>x.id===id);
    if(old){
      if(old.who!==who||JSON.stringify([old.date,old.direction,old.account,old.person,old.channel,old.reason,old.cents,old.note])!==JSON.stringify([date,direction,account,p,channel,reason,cents,n]))throw Error('ID già utilizzato per dati differenti.');
      return {id,duplicate:true,test:true};
    }
    if(all.some(x=>x.date===date&&x.direction===direction&&x.account===account&&x.channel===channel&&x.cents===cents&&x.person.toLocaleLowerCase('it-IT')===p.toLocaleLowerCase('it-IT')&&x.reason===reason&&x.note===n))throw Error('Movimento identico già presente: controlla lo storico con l’amministratore.');
    if(reason==='Rimborso spesa anticipata'&&all.some(x=>x.reason===reason&&x.person.toLowerCase()===p.toLowerCase()&&x.note.toLowerCase()===n.toLowerCase()&&x.cents===cents))throw Error('Rimborso simile già presente: controlla lo storico prima di registrarlo.');
    const now=new Date();
    sh.appendRow([id,date,direction,account,p,channel,reason,cents/100,n,who,now]);
    book.getSheetByName('Audit').appendRow([now,'MOVIMENTO_ESTERNO_TEST',who,role,id,direction+' · '+account+' · '+channel+' · '+reason+' · '+(cents/100).toFixed(2)+' euro']);
    return {id,duplicate:false,test:true};
  }finally{lock.releaseLock();}
}
function registraEntrataEsternaMariannaPonteTest_(p,email){
  if(!p||Object.keys(p).sort().join(',')!=='amount,channel,date,id,notes,person,reason')throw Error('Parametri non validi.');
  const channel=String(p.channel||'');
  const account=channel==='Contanti'?'Contanti':'Postepay';
  return scriviMovimentoEsternoPonteTest_(String(p.id||''),String(p.date||''),'Entrata',account,String(p.person||''),channel,String(p.reason||''),String(p.amount||''),String(p.notes||''),email,'marianna');
}

function scriviTrasferimentoPonteTest_(id,date,src,dst,amount,note,who,role){
 const props=PropertiesService.getScriptProperties(),direction=src+'>'+dst;
 const allowed=['Poste>Postepay','Postepay>Contanti','Poste>Contanti','Contanti>Poste','Contanti>Postepay'];
 if(role==='amministratore'){if(!adminEmailConsentitaMulti_(props,who))throw Error('Accesso non autorizzato.');}
 else if(role==='marianna'){if(!who||who!==String(props.getProperty('PORTAL_USER_EMAIL')||'').trim().toLowerCase()||!allowed.slice(0,3).includes(direction))throw Error('Accesso non autorizzato.');}
 else throw Error('Accesso non autorizzato.');
 if(!allowed.includes(direction)||!/^eco-[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id))throw Error('Trasferimento non valido.');
 controlloDatePonte_({from:date,to:date});
 if(date>Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd'))throw Error('Data futura.');
 const money=String(amount||'').trim(),n=String(note||'').trim();
 if(!/^\d{1,8}(?:[.,]\d{1,2})?$/.test(money)||n.length>400||/^[=+@-]|[\u0000-\u001f]/.test(n))throw Error('Dati non validi.');
 const cents=denaroPonte_(money);if(cents<=0||cents>100000000)throw Error('Importo non valido.');
 const lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw Error('Archivio occupato.');
 try{
  const book=archivioPonte_(),sh=book.getSheetByName('Trasferimenti liquidità');
  correzioneBloccaIdTest_(book,'trasferimento',id);
  if(!sh)throw Error('Configurazione mancante.');
  const headers=['ID trasferimento','Data trasferimento','Da','A','Importo (€)','Registrato da','Note'];
  if(sh.getRange(1,1,1,7).getDisplayValues()[0].some((v,i)=>v!==headers[i]))throw Error('Struttura non conforme.');
  const rows=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,7).getValues():[];
  const previous=rows.filter(r=>String(r[0])===id);
  if(previous.length>1)throw Error('ID duplicato.');
  const same=r=>dataPonte_(r[1])===date&&String(r[2])===src&&String(r[3])===dst&&denaroPonte_(r[4])===cents&&String(r[6]||'')===n;
  if(previous.length){if(!same(previous[0])||String(previous[0][5])!==who)throw Error('ID già utilizzato.');return {id,duplicate:true,test:true};}
  if(rows.some(same))throw Error('Trasferimento identico già registrato: controlla lo storico.');
  sh.appendRow([id,date,src,dst,cents/100,who,n]);
  book.getSheetByName('Audit').appendRow([new Date(),'TRASFERIMENTO_LIQUIDITA_TEST',who,role,id,src+' → '+dst+' · '+(cents/100).toFixed(2)+' euro · '+date]);
  return {id,duplicate:false,test:true};
 }finally{lock.releaseLock();}
}
function registraSpostamentoMariannaPonteTest_(p,email){
 if(!p||Object.keys(p).sort().join(',')!=='amount,date,id,kind,notes,person,reason')throw Error('Parametri non validi.');
 const map={ricarica:['Poste','Postepay'],prelievo:['Postepay','Contanti'],prelievo_libretto:['Poste','Contanti']};
 if(p.kind==='bonifico')return scriviMovimentoEsternoPonteTest_(p.id,p.date,'Uscita','Postepay',p.person,'Bonifico',p.reason,p.amount,p.notes,email,'marianna');
 if(!Object.prototype.hasOwnProperty.call(map,p.kind))throw Error('Operazione non valida.');
 return scriviTrasferimentoPonteTest_(p.id,p.date,...map[p.kind],p.amount,p.notes,email,'marianna');
}

/** Eseguire esclusivamente dall'editor del ponte TEST con l'account proprietario. */
function diagnosticaPrestazioniCompletaTest_(){
  const identity=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase();
  return eseguiArchivioAdminMultiTest_({operation:'collaudoLocale',args:[]},identity,true);
}

/** Solo editor proprietario, nessuna scrittura. */
function diagnosticaQuadroCondivisoTest_(){
 const identity=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase();
 return eseguiArchivioAdminMultiTest_({operation:'confrontoQuadroLocale',args:[]},identity,true);
}
