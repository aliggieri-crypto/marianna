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
  const income=read('Entrate ricevute',
    ['ID entrata','Data entrata',null,null,null,null,null]);
  const expenses=read('Spese',
    ['ID spesa',null,'Data spesa',null,null,'Importo (€)',null,null,null]);
  const payments=read('Pagamenti',
    [null,null,null,null,null,null,null,null,null,null,null]);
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
    if(start<=today){
      income.forEach(function(r){
        const date=dataPonte_(r[1]);
        if(date<start||date>cutoff)return;
        // Tipologie di entrata esplicitamente riconoscibili come pensione.
        // Accrediti di altra natura non aumentano il budget personale.
        const type=String(r[2]||'').toLocaleLowerCase('it-IT').trim();
        if(!/pension|assegno di invalidit/.test(type))return;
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
      pensionReceivedCents:pensionCents,pensionRegistered:verified,
      pensionEntries:pensionEntries,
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
    note:'Budget basato esclusivamente sulle pensioni effettivamente registrate '+
      '(senza arretrati), sulle spese e sui compensi pagati. '+
      'Non include compensi ancora da saldare o spese non registrate. '+
      'Un disavanzo non equivale a un prelievo effettivo dal conto.'
  };
}
