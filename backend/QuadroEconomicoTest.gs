/**
 * Quadro economico unico - SOLA LETTURA nell'archivio di TEST.
 * Progetto Apps Script amministrativo riservato. Non esporre al servizio pubblico.
 * Distinzione fondamentale: previsioni, flussi registrati e saldo effettivo Poste.
 */
function quadroEconomicoTest(from,to){
  checkAdmin_();
  verificaPeriodoEconomico_(from,to);
  const book=getPrestazioniSheet_().getParent();
  const pensioni=elencoPensioniTest(from,to);
  // Riusiamo le stesse regole del riepilogo pagamenti: solo prestazioni
  // approvate, non saldate e con importi calcolabili. Le voci bloccate
  // restano separate: non vanno conteggiate come zero da pagare.
  const persons=elencoPersoneSaldoTest();
  const outstanding={totalCents:0,itemCount:0,blockedCount:0,people:[]};
  persons.forEach(function(person){
    const summary=calcolaSaldoTest_(person.id,from,to,null);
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
  const entrate=leggiTabEconomica_(book,'Entrate ricevute',7);
  const spese=leggiTabEconomica_(book,'Spese',9);
  const pagamenti=leggiTabEconomica_(book,'Pagamenti',11);
  const saldi=leggiTabEconomica_(book,'Saldi Poste',5);
  const saldiContanti=leggiTabEconomica_(book,'Saldi contanti',5);
  const movimenti=[];
  const warnings=[];
  let incomeCents=0,expenseCents=0,paidCents=0;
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
    if(!['Poste','Contanti'].includes(String(r[8]||''))){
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
    if(!['Poste','Contanti'].includes(String(r[10]||''))){
      sourceUnknownPaymentCents+=cents;sourceUnknownPaymentCount++;
    }
    movimenti.push({date:d,kind:'personale',title:'Compenso personale · '+String(r[2]||''),cents:-cents});
  });
  const eligible=saldi.map(function(r){
    return {date:isoDate_(r[1]),cents:centesimiLettura_(r[2])};
  }).filter(function(r){return r.date<=to;}).sort(function(a,b){return a.date.localeCompare(b.date);});
  const poste=eligible.length?eligible[eligible.length-1]:null;
  const isBeforePeriod=poste&&poste.date<from;
  const cashEligible=saldiContanti.map(function(r){
    return {date:isoDate_(r[1]),cents:centesimiLettura_(r[2])};
  }).filter(function(r){return r.date<=to;})
    .sort(function(a,b){return a.date.localeCompare(b.date);});
  const contanti=cashEligible.length?cashEligible[cashEligible.length-1]:null;
  const cashBeforePeriod=contanti&&contanti.date<from;
  movimenti.sort(function(a,b){return b.date.localeCompare(a.date);});
  return {
    test:true,from:from,to:to,
    pensioniPrevisteCents:pensioni.totalCents,
    pensioniPerMese:pensioni.months,
    incomeCents:incomeCents,expenseCents:expenseCents,
    paidCents:paidCents,outgoingCents:expenseCents+paidCents,
    outstanding:outstanding,
    netRecordedCents:incomeCents-expenseCents-paidCents,
    poste:poste,
    posteBeforePeriod:!!isBeforePeriod,
    contanti:contanti,
    contantiBeforePeriod:!!cashBeforePeriod,
    sourcesUnspecified:{
      expenseCents:sourceUnknownExpenseCents,
      personnelCents:sourceUnknownPaymentCents,
      expenseCount:sourceUnknownExpenseCount,
      personnelCount:sourceUnknownPaymentCount,
      totalCents:sourceUnknownExpenseCents+sourceUnknownPaymentCents
    },
    bothObservedSameDate:!!(poste&&contanti&&poste.date===contanti.date),
    movimenti:movimenti.slice(0,100),
    otherMovements:Math.max(0,movimenti.length-100),
    warnings:warnings,
    note:'Il risultato netto riguarda soltanto i movimenti registrati nel periodo, '+
      'non il saldo Poste o i contanti. I saldi sono rilevazioni manuali, '+
      'che non vengono aggiornate automaticamente. Le pensioni previste non sono incassi; '+
      'per il confronto tra rilevazioni e movimenti usa Poste e contanti → Verifica dei saldi.'
  };
}
