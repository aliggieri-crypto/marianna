/** Portale amministrativo TEST: operazioni dell'archivio eseguite dal ponte privato. */
function elencoPersoneSaldoTest(){return chiamaArchivioAdminMultiTest_('elencoPersoneSaldoTest',[]);}
function riepilogoSaldoTest(personId,from,to){return chiamaArchivioAdminMultiTest_('riepilogoSaldoTest',[personId,from,to]);}

function confermaPagamentoTest(personId,from,to,ids,expectedCents,source,paymentDate){
  checkAdmin_();
  if(!['Postepay','Contanti'].includes(source))
    throw new Error('Indica la fonte del pagamento.');
  const requestId='mpay-'+Utilities.getUuid();
  const data={requestId:requestId,person:String(personId||''),
    from:String(from||''),to:String(to||''),ids:ids,
    expectedCents:Number(expectedCents),source:String(source),paymentDate:String(paymentDate||'')};
  return chiamaPonteAdminTest_('adminConfermaPagamentoTest',data);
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
function calcolaSaldoTest_(personId,from,to,expectedIds){if(expectedIds!==null)throw Error('Parametri non validi.');return riepilogoSaldoTest(personId,from,to);}
