/** Preserve PROD-only private functions; shared report/monte ore functions in Prestazioni.gs. */
function diagnosticaReportPrestazioniTest_(){
  const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
  const from=today.slice(0,7)+'-01';
  ['sara','sonia'].forEach(function(person){
    const result=generaReportPrestazioniPonteTest_({person:person,from:from,to:today,filter:'all'});
    if(result.person!==person||!result.base64||!result.filename.endsWith('.pdf'))
      throw new Error('Report non valido.');
  });
  console.log('TEST OK: PDF separati di Sara e Sonia generati. Nessun dato modificato o inviato.');
}


/** Monte ore TEST: monitoraggio indipendente da compensi, approvazioni e pagamenti. */
function impostaMonteOrePonteTest_(p,email){
 if(!p||Object.keys(p).sort().join(',')!=='from,minutes,person'||!['sara','sonia'].includes(p.person)||!monteDataValida_(p.from)||!Number.isSafeInteger(p.minutes)||p.minutes<0||p.minutes>10080)throw Error('Configurazione monte ore non valida.');
 const lock=LockService.getScriptLock();lock.waitLock(15000);
 try{
  const book=archivioPonte_(),today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd'),history=monteStoria_(book,p.person);
  const same=history.find(x=>x.from===p.from);
  if(same){if(same.minutes===p.minutes)return {test:true,person:p.person,from:p.from,minutes:p.minutes,already:true};throw Error('Decorrenza già registrata: non sovrascrivere lo storico.');}
  if(history.length&&p.from<today)throw Error('Le nuove variazioni non possono essere retroattive.');
  let sh=book.getSheetByName('Monte ore assistenti');
  if(!sh){sh=book.insertSheet('Monte ore assistenti');sh.getRange(1,1,1,5).setValues([['ID persona','Decorrenza','Minuti settimanali','Data registrazione','Registrato da']]);sh.setFrozenRows(1);sh.getRange('B:B').setNumberFormat('@');}
  sh.appendRow([p.person,p.from,p.minutes,new Date(),email]);SpreadsheetApp.flush();
  return {test:true,person:p.person,from:p.from,minutes:p.minutes};
 }finally{lock.releaseLock();}
}
