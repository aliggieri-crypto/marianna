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
  const entrate=leggiTabEconomica_(book,'Entrate ricevute',7);
  const spese=leggiTabEconomica_(book,'Spese',8);
  const pagamenti=leggiTabEconomica_(book,'Pagamenti',10);
  const saldi=leggiTabEconomica_(book,'Saldi Poste',5);
  const movimenti=[];
  const warnings=[];
  let incomeCents=0,expenseCents=0,paidCents=0;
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
    movimenti.push({date:d,kind:'personale',title:'Compenso personale · '+String(r[2]||''),cents:-cents});
  });
  const eligible=saldi.map(function(r){
    return {date:isoDate_(r[1]),cents:centesimiLettura_(r[2])};
  }).filter(function(r){return r.date<=to;}).sort(function(a,b){return a.date.localeCompare(b.date);});
  const poste=eligible.length?eligible[eligible.length-1]:null;
  const isBeforePeriod=poste&&poste.date<from;
  movimenti.sort(function(a,b){return b.date.localeCompare(a.date);});
  return {
    test:true,from:from,to:to,
    pensioniPrevisteCents:pensioni.totalCents,
    pensioniPerMese:pensioni.months,
    incomeCents:incomeCents,expenseCents:expenseCents,
    paidCents:paidCents,outgoingCents:expenseCents+paidCents,
    netRecordedCents:incomeCents-expenseCents-paidCents,
    poste:poste,
    posteBeforePeriod:!!isBeforePeriod,
    movimenti:movimenti.slice(0,100),
    otherMovements:Math.max(0,movimenti.length-100),
    warnings:warnings,
    note:'Il risultato netto è riferito ai movimenti REGISTRATI, non al conto Poste. '+
      'Le pensioni previste non sono considerate entrate incassate. '+
      'Non esiste ancora la riconciliazione per contanti, conto, prelievi e altri movimenti.'
  };
}
