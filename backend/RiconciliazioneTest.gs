/**
 * Riconciliazione prudenziale di Poste e contanti, archivio TEST.
 * Esegue solo letture: non corregge saldi, non crea movimenti.
 * Le rilevazioni sono punti fermi; movimenti incompleti non generano "quadrature" fittizie.
 */
function riconciliaLiquiditaTest(from,to) {
  checkAdmin_();
  verificaPeriodoEconomico_(from,to);
  const book=ensureLiquiditaTest_();
  const posteRaw=leggiTabEconomica_(book,'Saldi Poste',5);
  const cashRaw=leggiTabEconomica_(book,'Saldi contanti',5);
  const transferRaw=leggiTabEconomica_(book,'Trasferimenti liquidità',7);
  const expenseRaw=leggiTabEconomica_(book,'Spese',9);
  const incomeRaw=leggiTabEconomica_(book,'Entrate ricevute',7);
  const paidRaw=leggiTabEconomica_(book,'Pagamenti',10);
  const warnings=[];
  const snapshots=function(rows,kind){
    return rows.map(function(r){
      return {id:String(r[0]),date:isoDate_(r[1]),cents:centesimiLettura_(r[2]),kind:kind};
    }).filter(function(r){return r.date<=to;})
    .sort(function(a,b){return a.date.localeCompare(b.date)||a.id.localeCompare(b.id);});
  };
  const ps=snapshots(posteRaw,'Poste'),cs=snapshots(cashRaw,'Contanti');
  const latest=function(a){return a.length?a[a.length-1]:null;};
  const baselineP=ps.filter(function(r){return r.date<from;});
  const baselineC=cs.filter(function(r){return r.date<from;});
  const entries=[];
  const peoplePayments=paidRaw.map(function(r){
    return {date:isoDate_(r[1]),cents:centesimiLettura_(r[6]),status:String(r[9]||'')};
  });
  const expenses=expenseRaw.map(function(r){
    return {date:isoDate_(r[2]),cents:centesimiLettura_(r[5]),source:String(r[8]||'Non specificato')};
  });
  const transfers=transferRaw.map(function(r){
    return {date:isoDate_(r[1]),cents:centesimiLettura_(r[4]),src:String(r[2]),dst:String(r[3])};
  });
  const income=incomeRaw.map(function(r){
    return {date:isoDate_(r[1]),cents:centesimiLettura_(r[3])};
  });
  // Si può riconciliare in maniera attendibile solo in assenza di movimenti
  // non attribuiti e con due rilevazioni distinte per ciascuna fonte.
  [['Poste',ps],['Contanti',cs]].forEach(function(pair){
    const type=pair[0],arr=pair[1];
    if(arr.length<2) {
      entries.push({source:type,status:'insufficient',reason:'Servono almeno due rilevazioni del saldo.',start:null,end:latest(arr)});
      return;
    }
    const a=arr[arr.length-2],b=arr[arr.length-1];
    if(a.date===b.date){
      entries.push({source:type,status:'insufficient',reason:'Le due ultime rilevazioni sono dello stesso giorno: ordine dei movimenti non noto.',start:a,end:b});
      return;
    }
    // Consideriamo i movimenti con data strettamente successiva al primo saldo
    // e fino al secondo. Un saldo è un'osservazione a fine giornata.
    const within=function(x){return x.date>a.date&&x.date<=b.date;};
    const unknownExpenses=expenses.filter(function(x){
      return within(x)&&x.source==='Non specificato';
    });
    const unknownPayments=peoplePayments.filter(within);
    const unknownIncome=income.filter(within);
    const other=expenses.filter(function(x){return within(x)&&x.source!==type&&x.source!=='Poste'&&x.source!=='Contanti';});
    const incompletePays=unknownPayments.filter(function(x){return x.status!=='CONFERMATO_TEST';});
    const blockers=[];
    if(unknownExpenses.length||other.length)blockers.push('Spese senza fonte di pagamento: '+(unknownExpenses.length+other.length));
    if(unknownPayments.length)blockers.push('Compensi senza fonte del pagamento: '+unknownPayments.length);
    if(unknownIncome.length)blockers.push('Entrate senza conto destinatario: '+unknownIncome.length);
    if(incompletePays.length)blockers.push('Pagamenti non confermati: '+incompletePays.length);
    // Solo i movimenti con fonte esplicita sono attribuiti.
    const out=expenses.filter(function(x){return within(x)&&x.source===type;})
      .reduce(function(sum,x){return sum+x.cents;},0);
    const inTransfer=transfers.filter(function(x){return within(x)&&x.dst===type;})
      .reduce(function(sum,x){return sum+x.cents;},0);
    const outTransfer=transfers.filter(function(x){return within(x)&&x.src===type;})
      .reduce(function(sum,x){return sum+x.cents;},0);
    const expected=a.cents+inTransfer-outTransfer-out;
    const diff=b.cents-expected;
    entries.push({source:type,status:blockers.length?'partial':diff===0?'matched':'difference',
      start:a,end:b,expectedCents:expected,differenceCents:diff,
      knownExpenseCents:out,transferInCents:inTransfer,transferOutCents:outTransfer,
      blockers:blockers,reason:blockers.length?'Confronto parziale: mancano attribuzioni.':(diff===0?'Rilevazioni coerenti con i movimenti registrati.':'Differenza da verificare.')});
  });
  // Non sommare snapshots presi in giorni diversi. Non retrodatare il saldo.
  const latestPoste=latest(ps),latestCash=latest(cs);
  return {test:true,from:from,to:to,entries:entries,
    latestPoste:latestPoste,latestCash:latestCash,
    totalObservedCents:latestPoste&&latestCash&&latestPoste.date===latestCash.date
      ?latestPoste.cents+latestCash.cents:null,
    note:'La riconciliazione usa rilevazioni di fine giornata. Il valore atteso è solo parziale se mancano le fonti di pagamento degli accrediti o dei compensi. Le differenze non modificano mai i saldi.'
  };
}
