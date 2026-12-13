/** Portale amministrativo TEST: operazioni dell'archivio eseguite dal ponte privato. */
function elencoPensioniTest(from,to){return chiamaArchivioAdminMultiTest_('elencoPensioniTest',[from,to]);}
function nuovaPensioneTest(id,type,amount,from,notes){return chiamaArchivioAdminMultiTest_('nuovaPensioneTest',[id,type,amount,from,notes]);}
function variaPensioneTest(id,type,amount,from,notes){return chiamaArchivioAdminMultiTest_('variaPensioneTest',[id,type,amount,from,notes]);}
