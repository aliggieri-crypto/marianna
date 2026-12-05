/**
 * Budget mensile di Marianna – SOLO archivio TEST.
 * Modulo di sola lettura da installare nel ponte archivio proprietario.
 *
 * Non legge né restituisce saldi Poste, contanti, trasferimenti o patrimonio.
 * Il risultato può essere usato dal portale personale SENZA rivelare risparmi.
 * Le uscite sono spese registrate + compensi effettivamente pagati.
 * Le pensioni previste non sono considerate ricevute.
 */
function budgetMensilePonteTest_(input) {
  const d=controlloDatePonte_(input);
  const fromMonth=d.from.slice(0,7),toMonth=d.to.slice(0,7);
  const count=(Number(toMonth.slice(0,4))-Number(fromMonth.slice(0,4)))*12+
    Number(toMonth.slice(5,7))-Number(fromMonth.slice(5,7))+1;
  if(count<1||count>36)throw new Error('Seleziona al massimo 36 mesi.');
  const book=archivioPonte_();
  function read(name,headers){
    const sh=book.getSheetByName(name);
    if(!sh)throw new Error('Scheda non disponibile: '+name);
    const head=sh.getRange(1,1,1,headers.length).getDisplayValues()[0];
    headers.forEach(function(expected,i){
      if(expected!==null&&head[i]!==expected)
        throw new Error('Struttura non conforme: '+name);
    });
    const last=sh.getLastRow();
    return last>1?sh.getRange(2,1,last-1,headers.length).getValues()
      .filter(function(r){return String(r[0]||'').trim()!=='';}):[];
  }
  // Usa lo stesso archivio Pensioni della pagina amministratore:
  // importi e variazioni rimangono previsioni, mai accrediti impliciti.
  const pensions=read('Pensioni',
    ['ID pensione','Tipologia','Importo mensile previsto (€)',
     'Decorrenza dal','Decorrenza al','Stato','Note']);
  const segments=pensions.map(function(r){
    const from=dataPonte_(r[3]),to=r[4]?dataPonte_(r[4]):'';
    const name=String(r[1]||'').trim();
    if(!/^\d{4}-\d{2}-01$/.test(from)||!name||to&&to<from)
      throw new Error('Dati pensione configurata non validi.');
    return {name:name,key:name.toLocaleLowerCase('it-IT'),
      from:from.slice(0,7),to:to?to.slice(0,7):'',
      cents:denaroPonte_(r[2])};
  });
  const income=read('Entrate ricevute',
    ['ID entrata','Data accredito','Tipologia','Importo ricevuto (€)',
     'Periodo di riferimento','Arretrati (€)','Note']);
  const expenses=read('Spese',
    ['ID spesa','Data registrazione','Data spesa','Categoria','Descrizione',
     'Importo (€)','Registrato da','Note','Fonte pagamento']);
  const payments=read('Pagamenti',
    ['ID pagamento','Data pagamento','Persona','Periodo dal','Periodo al',
     'Ore saldate','Totale liquidato (€)','Confermato da','Data conferma','Note','Fonte pagamento']);
  const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
  const months=[];
  let cursor=fromMonth;
  for(let i=0;i<count;i++){
    const start=cursor+'-01';
    const y=Number(cursor.slice(0,4)),m=Number(cursor.slice(5,7));
    const next=m===12?(y+1)+'-01':y+'-'+String(m+1).padStart(2,'0');
    const nextDate=next+'-01';
    const end=new Date(Date.UTC(Number(next.slice(0,4)),Number(next.slice(5,7))-1,0))
      .toISOString().slice(0,10);
    // Mese corrente: non includere spese future. Mese futuro: nessun budget.
    const cutoff=end<today?end:today;
    let pensionCents=0,expenseCents=0,paidCents=0;
    let pensionEntries=0;
    const plannedByName={};
    segments.forEach(function(s){
      if(s.from>cursor||s.to&&s.to<cursor)return;
      if(plannedByName[s.key]!==undefined)
        throw new Error('Periodi pensione sovrapposti: '+s.name);
      plannedByName[s.key]=s.cents;
    });
    const plannedCents=Object.keys(plannedByName).reduce(function(sum,key){
      return sum+plannedByName[key];
    },0);
    const incomeMismatch=[];
    if(start<=today){
      income.forEach(function(r){
        const date=dataPonte_(r[1]);
        if(date<start||date>cutoff)return;
        // Confronta gli accrediti alla tipologia di pensione già impostata.
        // Se la causale è diversa, richiede una verifica nell'admin.
        const type=String(r[2]||'').toLocaleLowerCase('it-IT').trim();
        const matches=Object.prototype.hasOwnProperty.call(plannedByName,type);
        if(!matches){
          if(/pension|assegno di invalidit/.test(type))
            incomeMismatch.push(String(r[2]||'Pensione non riconosciuta'));
          return;
        }
        const total=denaroPonte_(r[3]),arrears=denaroPonte_(r[5]);
        if(arrears>total)throw new Error('Arretrati superiori alla pensione ricevuta.');
        pensionCents+=total-arrears;
        pensionEntries++;
      });
      expenses.forEach(function(r){
        const date=dataPonte_(r[2]);
        if(date>=start&&date<=cutoff)expenseCents+=denaroPonte_(r[5]);
      });
      payments.forEach(function(r){
        const date=dataPonte_(r[1]);
        if(date>=start&&date<=cutoff&&String(r[9]||'').trim()==='CONFERMATO_TEST')
          paidCents+=denaroPonte_(r[6]);
      });
    }
    const outCents=expenseCents+paidCents;
    const verified=pensionEntries>0&&pensionCents>0;
    months.push({
      month:cursor,from:start,to:end,asOf:cutoff>=start?cutoff:null,
      nextPensionDate:nextDate,
      pensionPlannedCents:plannedCents,
      pensionReceivedCents:pensionCents,pensionRegistered:verified,
      pensionEntries:pensionEntries,pensionIncomeToReview:incomeMismatch,
      pensionNeedsConfirmation:plannedCents>0&&!verified,
      expenseCents:expenseCents,paidCents:paidCents,
      outgoingCents:outCents,
      // Il disavanzo rispetto alla pensione NON dimostra un prelievo da Poste.
      deficitCents:verified?Math.max(0,outCents-pensionCents):null,
      remainingCents:verified?Math.max(0,pensionCents-outCents):null,
      overBudgetCents:verified?Math.max(0,outCents-pensionCents):null,
      status:start>today?'future':verified?(outCents>pensionCents?'over':'within'):
        'pension_not_recorded'
    });
    cursor=next;
  }
  return {
    test:true,from:d.from,to:d.to,asOf:today,months:months,
    // Nessun dato sul conto o sulla liquidità è presente nella risposta.
    note:'Le pensioni previste e i loro aumenti sono letti dalla configurazione '+
      'già esistente nell’admin, ma non equivalgono a incassi. Il budget usa '+
      'solo gli accrediti effettivi riconducibili a una pensione configurata '+
      '(senza arretrati), le spese e i compensi pagati. '+
      'Non include compensi ancora da saldare o spese non registrate. '+
      'Un disavanzo non equivale a un prelievo effettivo dal conto.'
  };
}

/** Diagnostica temporanea: sola lettura, nessun importo o segreto nel log. */
function diagnosticaBudgetTest() {
  try {
    const result = budgetMensilePonteTest_({from:'2026-12-01',to:'2026-12-31'});
    if (!result || result.test !== true || !Array.isArray(result.months) || result.months.length !== 1) {
      throw new Error('Risposta del motore budget non conforme.');
    }
    console.log('TEST OK: motore budget funzionante. Nessun dato modificato.');
  } catch (e) {
    console.error('ERRORE BUDGET: ' + String(e.message || e));
  }
}
