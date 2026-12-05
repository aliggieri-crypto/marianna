/**
 * Movimenti tra Poste e contanti, solo nell'archivio di TEST.
 * Progetto Apps Script amministrativo (accesso Solo io).
 *
 * Il prelievo NON è una spesa. I saldi effettivi restano rilevazioni manuali.
 * Le uscite sono conteggiate una volta in Spese/Pagamenti.
 */
const LIQ_TEST = Object.freeze({
  transfer:'Trasferimenti liquidità', cash:'Saldi contanti', expense:'Spese',
  audit:'Audit', methods:['Poste','Contanti','Non specificato']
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
    const sh=book.getSheetByName(LIQ_TEST.expense);
    if(!sh)throw new Error('Scheda Spese mancante.');
    const header=String(sh.getRange(1,9).getDisplayValue()||'').trim();
    if(header&&header!=='Fonte pagamento')throw new Error('Colonna I già utilizzata: modifica bloccata.');
    if(!header)sh.getRange(1,9).setValue('Fonte pagamento');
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
  [LIQ_TEST.transfer,LIQ_TEST.cash].forEach(function(n){if(!book.getSheetByName(n))throw new Error('Esegui prima configuraLiquiditaTest.');});
  if(book.getSheetByName('Spese').getRange(1,9).getDisplayValue()!=='Fonte pagamento')
    throw new Error('Esegui prima configuraLiquiditaTest.');
  return book;
}

function datiLiquiditaTest(from,to){
  checkAdmin_();verificaPeriodoEconomico_(from,to);
  const book=ensureLiquiditaTest_();
  const transfers=leggiTabEconomica_(book,LIQ_TEST.transfer,7).map(function(r){
    return {id:String(r[0]),date:isoDate_(r[1]),from:String(r[2]),to:String(r[3]),
      cents:centesimiLettura_(r[4]),note:String(r[6]||'')};
  }).filter(function(r){return r.date>=from&&r.date<=to;});
  const expenses=leggiTabEconomica_(book,LIQ_TEST.expense,9).map(function(r){
    return {date:isoDate_(r[2]),cents:centesimiLettura_(r[5]),
      paymentSource:String(r[8]||'Non specificato')};
  }).filter(function(r){return r.date>=from&&r.date<=to;});
  const cash=leggiTabEconomica_(book,LIQ_TEST.cash,5).map(function(r){
    return {date:isoDate_(r[1]),cents:centesimiLettura_(r[2])};
  }).filter(function(r){return r.date<=to;}).sort(function(a,b){return a.date.localeCompare(b.date);});
  const poste=leggiTabEconomica_(book,'Saldi Poste',5).map(function(r){
    return {date:isoDate_(r[1]),cents:centesimiLettura_(r[2])};
  }).filter(function(r){return r.date<=to;}).sort(function(a,b){return a.date.localeCompare(b.date);});
  const paid={Poste:0,Contanti:0,'Non specificato':0};
  expenses.forEach(function(r){
    const src=LIQ_TEST.methods.indexOf(r.paymentSource)>=0?r.paymentSource:'Non specificato';
    paid[src]+=r.cents;
  });
  const personnel={Poste:0,Contanti:0,'Non specificato':0};
  const payments=leggiTabEconomica_(book,'Pagamenti',11);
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
  const allOut={Poste:paid.Poste+personnel.Poste,
    Contanti:paid.Contanti+personnel.Contanti,
    'Non specificato':paid['Non specificato']+personnel['Non specificato']};
  // I trasferimenti sono movimenti interni: non rappresentano uscite
  // complessive e non modificano le rilevazioni dei saldi.
  const transferSummary={
    posteToCashCents:0,cashToPosteCents:0,
    posteToCashCount:0,cashToPosteCount:0
  };
  transfers.forEach(function(r){
    if(r.from==='Poste'&&r.to==='Contanti'){
      transferSummary.posteToCashCents+=r.cents;
      transferSummary.posteToCashCount++;
    }else if(r.from==='Contanti'&&r.to==='Poste'){
      transferSummary.cashToPosteCents+=r.cents;
      transferSummary.cashToPosteCount++;
    }else warnings.push('Trasferimento con direzione non riconosciuta.');
  });
  const shifted=transfers.reduce(function(s,r){return s+r.cents;},0);
  const unidentified={
    expenseCents:paid['Non specificato'],
    personnelCents:personnel['Non specificato'],
    totalCents:allOut['Non specificato'],
    expenseCount:expenses.filter(function(r){
      return !['Poste','Contanti'].includes(r.paymentSource);
    }).length,
    personnelCount:payments.filter(function(r){
      const day=isoDate_(r[1]);
      return day>=from&&day<=to&&String(r[9]||'')==='CONFERMATO_TEST'&&
        !['Poste','Contanti'].includes(String(r[10]));
    }).length
  };
  // Questi importi sono movimenti del periodo, NON disponibilità
  // effettive e NON devono essere sommati ai saldi rilevati.
  const recordedMovement={
    Poste:{expenseCents:paid.Poste,personnelCents:personnel.Poste,
      transferInCents:transferSummary.cashToPosteCents,
      transferOutCents:transferSummary.posteToCashCents,
      netCents:transferSummary.cashToPosteCents-
        transferSummary.posteToCashCents-allOut.Poste},
    Contanti:{expenseCents:paid.Contanti,personnelCents:personnel.Contanti,
      transferInCents:transferSummary.posteToCashCents,
      transferOutCents:transferSummary.cashToPosteCents,
      netCents:transferSummary.posteToCashCents-
        transferSummary.cashToPosteCents-allOut.Contanti}
  };
  return {test:true,from:from,to:to,transfers:transfers.sort(function(a,b){return b.date.localeCompare(a.date);}),
    transferredCents:shifted,transferSummary:transferSummary,
    unidentified:unidentified,recordedMovement:recordedMovement,
    expensesBySource:paid,compensiBySource:personnel,usciteBySource:allOut,warnings:warnings,
    cash:cash.length?cash[cash.length-1]:null,
    poste:poste.length?poste[poste.length-1]:null,
    // Questi sono saldi osservati a date potenzialmente diverse, non saldi stimati.
    combinedObservedCents:cash.length&&poste.length&&cash[cash.length-1].date===poste[poste.length-1].date
      ?cash[cash.length-1].cents+poste[poste.length-1].cents:null
  };
}

function registraTrasferimentoTest(id,date,from,to,amount,note){
  const who=checkAdmin_();
  validaIdEconomico_(id);validaGiornoEconomico_(date);
  const src=String(from||''),dst=String(to||'');
  if(!((src==='Poste'&&dst==='Contanti')||(src==='Contanti'&&dst==='Poste')))
    throw new Error('Trasferimento consentito solo tra Poste e contanti.');
  const cents=parseImportoEconomico_(amount,false);
  const text=testoEconomico_(note,400,false);
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('Archivio occupato.');
  try{
    const book=ensureLiquiditaTest_(),sh=book.getSheetByName(LIQ_TEST.transfer);
    const old=cercaIdEconomico_(sh,id);
    if(old){
      if(isoDate_(old[1])!==date||String(old[2])!==src||String(old[3])!==dst||
        centesimiLettura_(old[4])!==cents||String(old[6]||'')!==text)
        throw new Error('ID già utilizzato per dati differenti.');
      return {id:id,duplicate:true};
    }
    const now=new Date();
    sh.appendRow([id,date,src,dst,cents/100,who,text]);
    book.getSheetByName(LIQ_TEST.audit).appendRow([
      now,'TRASFERIMENTO_LIQUIDITA_TEST',who,'amministratore',id,
      src+' → '+dst+' · '+(cents/100).toFixed(2)+' euro'
    ]);
    return {id:id,duplicate:false};
  }finally{lock.releaseLock();}
}

function registraSaldoContantiTest(id,date,amount,note){
  const who=checkAdmin_();
  validaIdEconomico_(id);validaGiornoEconomico_(date);
  const cents=parseImportoEconomico_(amount,true);
  const text=testoEconomico_(note,400,false);
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('Archivio occupato.');
  try{
    const book=ensureLiquiditaTest_(),sh=book.getSheetByName(LIQ_TEST.cash);
    const old=cercaIdEconomico_(sh,id);
    if(old){
      if(isoDate_(old[1])!==date||centesimiLettura_(old[2])!==cents||
        String(old[4]||'')!==text)throw new Error('ID già utilizzato per dati differenti.');
      return {id:id,duplicate:true};
    }
    const now=new Date();
    sh.appendRow([id,date,cents/100,who,text]);
    book.getSheetByName(LIQ_TEST.audit).appendRow([
      now,'RILEVA_CONTANTI_TEST',who,'amministratore',id,
      date+' · '+(cents/100).toFixed(2)+' euro'
    ]);
    return {id:id,duplicate:false};
  }finally{lock.releaseLock();}
}
