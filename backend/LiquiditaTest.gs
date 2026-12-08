/** Portale amministrativo TEST: operazioni dell'archivio eseguite dal ponte privato. */
function datiLiquiditaTest(from,to){return chiamaArchivioAdminMultiTest_('datiLiquiditaTest',[from,to]);}
function registraTrasferimentoTest(id,date,from,to,amount,note){return chiamaArchivioAdminMultiTest_('registraTrasferimentoTest',[id,date,from,to,amount,note]);}
function registraSaldoContantiTest(id,date,amount,note){return chiamaArchivioAdminMultiTest_('registraSaldoContantiTest',[id,date,amount,note]);}
function registraSaldoPostepayTest(id,date,amount,note){return chiamaArchivioAdminMultiTest_('registraSaldoPostepayTest',[id,date,amount,note]);}
function configuraLiquiditaTest(){checkAdminOwner_();return chiamaArchivioAdminMultiTest_('configuraLiquiditaTest',[]);}

function movimentiContoTest(conto,from,to){return chiamaArchivioAdminMultiTest_('movimentiContoTest',[conto,from,to]);}
function verificaMovimentoContoTest(conto,day,key,fingerprint,checked){return chiamaArchivioAdminMultiTest_('verificaMovimentoContoTest',[conto,day,key,fingerprint,checked]);}
