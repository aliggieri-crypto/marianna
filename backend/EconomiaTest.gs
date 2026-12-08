/** Portale amministrativo TEST: operazioni dell'archivio eseguite dal ponte privato. */
function datiEconomiciTest(from,to){return chiamaArchivioAdminMultiTest_('datiEconomiciTest',[from,to]);}
function registraEntrataTest(id,date,kind,amount,period,arrears,notes,destination){return chiamaArchivioAdminMultiTest_('registraEntrataTest',[id,date,kind,amount,period,arrears,notes,destination]);}
function registraSaldoPosteTest(id,date,amount,notes){return chiamaArchivioAdminMultiTest_('registraSaldoPosteTest',[id,date,amount,notes]);}

function registraSpesaTest(id, date, categoryId, description, amount, notes, source) {
  // Unico punto di scrittura: ponte centrale, condiviso con il portale Marianna.
  // Evita scritture simultanee tramite lock indipendenti in progetti diversi.
  checkAdmin_();
  if (!/^mexp-[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(String(id||'')))
    throw new Error('Identificativo della spesa non valido: aggiorna il pannello amministratore.');
  validaGiornoEconomico_(date);
  const desc = testoEconomico_(description, 180, true);
  const note = testoEconomico_(notes, 400, false);
  const cents = parseImportoEconomico_(amount, false);
  const sourceValue = String(source||'').trim();
  if (!desc) throw new Error('Indica la descrizione della spesa.');
  if (['Postepay','Contanti'].indexOf(sourceValue) === -1)
    throw new Error('Seleziona Postepay oppure contanti.');
  if (!String(categoryId||'').trim() || String(categoryId).length>100)
    throw new Error('Seleziona una categoria valida.');
  const result = chiamaPonteAdminTest_('adminRegistraSpesaTest',{
    requestId:String(id),
    date:String(date),
    categoryId:String(categoryId),
    description:desc,
    amountCents:cents,
    notes:note,
    source:sourceValue
  });
  return {id:result.id,duplicate:result.duplicate===true};
}

function registraMovimentoEsternoTest(id,date,direction,account,person,channel,reason,amount,notes){return chiamaArchivioAdminMultiTest_('registraMovimentoEsternoTest',[id,date,direction,account,person,channel,reason,amount,notes]);}
