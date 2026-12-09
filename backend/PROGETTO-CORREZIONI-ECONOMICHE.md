# Correzione e annullamento dei movimenti economici

Stato: candidato PROD su ramo separato, derivato dal codice operativo e dalle correzioni collaudate in DEV. NON distribuire senza autorizzazione, backup e verifica di compatibilità.
Ramo dedicato basato sul DEV precedente, da riallineare funzionalmente a PROD senza importare configurazioni, URL, firme o identificativi operativi.

## Vincoli
- Solo amministratori autorizzati dal ponte HMAC; nessun RPC di scrittura per il portale personale.
- Spese: data, categoria attiva (ricavata dall'archivio), descrizione, importo in centesimi, note e fonte. Poste ammesso per correzioni amministrative, da verificare nei riepiloghi.
- Entrate: data, tipologia, importo, periodo, arretrati, note, destinazione.
- Trasferimenti: data, origine, destinazione, importo, note.
- Movimenti esterni: data, direzione, disponibilità, persona, modalità, causale, importo, note.
- Non includere in questo intervento pagamenti al personale, pensioni previste o rilevazioni dei saldi: hanno regole proprie.
- Identificativo e metadati originari immutabili; motivo obbligatorio per correzione e annullamento. Conservare prima/dopo, autore verificato, istante e identificativo univoco della richiesta.
- I saldi rilevati restano punti fermi. I saldi stimati e il budget riflettono i movimenti effettivi nei rispettivi periodi.
- Non ripristinare per errore una precedente verifica quando una spesa torna ai dati originari.

## Integrazione da realizzare
1. Riallineare il codice DEV con le funzionalità PROD verificando le differenze di ambiente. Non modificare PROD.
2. Scegliere una persistenza atomica in un unico spreadsheet DEV: valutare Sheets API batchUpdate con servizio avanzato, aggiornamento dati + storico + invalidazione delle verifiche nella stessa transazione. Non attivare scritture finché configurazione, schema e permessi non sono verificati. Conservare gli identificativi annullati in un registro permanente anti-riutilizzo; verificare tutti i percorsi di registrazione e le formule prima di rimuovere o escludere una riga.
3. Controllare identità, schema, revisione dell'originale e idempotenza sotto il lock già usato per le scritture. Bloccare la correzione in caso di modifica concorrente. Controllare duplicati e combinazioni con i rimborsi. Scrivere testi come valori letterali (mai formule).
4. Integrare nel portale amministrativo Modifica, Annulla, Storico; una richiesta annullata deve rimanere visibile nello storico amministrativo ma non nei conteggi attivi.
5. Verificare tutte le letture: riepilogo spese, budget mensile, liquidità, quadro economico, riconciliazione, movimenti, esportazioni, audit. Invalidare le verifiche di tutti i conti coinvolti e di eventuali versioni precedenti.

## Collaudo
Test puri: node --test tests/correzioni-economiche.test.cjs.
In DEV usare solo dati dimostrativi: cambio categoria, fonte, importo e mese; annullamento; storicizzazione; ripetizione richiesta; due amministratori concorrenti; tentativo non autorizzato; fallimento scrittura; doppia attribuzione e rimborsi; verifica dopo correzione; confronto portale amministrativo e personale; regressione delle altre funzioni.
Passaggio in PROD solo dopo collaudo con l'utente, backup e approvazione esplicita.

## Implementazione candidata
- Ponte proprietario: CorrezioniEconomicheTest.gs, ArchivioCorrezioniTest.gs, ArchivioAdminMultiTest.gs, SpesePonteTest.gs.
- Portale amministrativo: PonteAdminClientTest.gs e Admin.html.
- Scrittura singola batchUpdate: celle della riga, storico, invalidazione delle quattro chiavi di verifica, Audit. Annullamento svuota i valori senza spostare righe; il registro conserva i dati originali e impedisce il riutilizzo dell'ID. Nessuna scrittura sui saldi rilevati.
- Le date o fonti/importi modificati rendono incerto l'ordine di registrazione in presenza di una rilevazione in giornata: si mantiene il criterio prudenziale della riconciliazione.
- Interfaccia: tre comandi accanto ai movimenti supportati, storico complessivo nel periodo di correzione (anche dopo annullamento).

## Prerequisiti del collaudo DEV (non ancora eseguiti)
1. Verificare che il deployment e il foglio di prova siano separati dal servizio operativo; fare backup del DEV. Controllare compatibilità del ramo con le differenze PROD. Non importare configurazioni PROD.
2. Verificare schema effettivo delle quattro schede, formule o letture esterne e la scheda Audit; controllare anche quote/permessi del servizio avanzato Sheets. Non attivare se formule/dipendenze non verificate.
3. Nel solo foglio DEV predisporre una scheda vuota chiamata Storico correzioni, con le dieci intestazioni in ordine: ID richiesta | Tipo | ID movimento | Operazione | Data e ora ISO | Amministratore | Motivo | Prima JSON | Dopo JSON | Impronta richiesta. Proteggerla da modifiche manuali. Non condividere il foglio con utenti del portale personale.
4. Nel solo progetto ponte archivio DEV abilitare il servizio avanzato Google Sheets API, mantenere CORRECTIONS_ENABLED_TEST assente o false durante l'installazione. Impostare ENVIRONMENT=DEV e CORRECTIONS_DEV_ARCHIVE_ID all'identificativo effettivo del foglio TEST, verificato senza pubblicarlo. Installare i quattro file backend insieme, quindi i due file del portale amministrativo. Verificare compatibilità del ponte HMAC e delle autorizzazioni.
5. Solo in seguito a tali controlli, impostare CORRECTIONS_ENABLED_TEST=true e collaudare con dati fittizi. In caso di problemi disabilitare la funzione senza rimuovere lo storico. Il blocco anti-riutilizzo rimane attivo.
6. Verificare inoltre importi, date con rilevazioni in giornata, ripetizione della richiesta, correzione simultanea, categorie non attive preesistenti, storico e visibilità dei dati corretti nel portale personale. Il modulo non è pronto per PROD senza il collaudo end-to-end.

## Esiti del collaudo DEV e ritocchi finali
- Verificati modifica spesa, annullamento spesa, modifica entrata, trasferimento e movimento esterno, storico aggiornato dopo il salvataggio, registro operazioni e invalidazione delle verifiche. Riepilogo spese/entrate, budget e disponibilità confrontati con l'archivio di prova.
- Ultimi ritocchi: formato italiano degli istanti nello storico; preservare celle non modificate e mostrare il valore leggibile di eventuali periodi storici convertiti in data; predisporre formato testo per il periodo delle nuove entrate. Da verificare in ambiente reale DEV, senza riscrivere automaticamente dati preesistenti.
- Restano test di autorizzazione, concorrenza, regressione, annullamenti delle altre tipologie e riallineamento alla versione PROD. Nessun deployment PROD autorizzato.

## Candidato operativo
- Mantiene la versione 2 del protocollo firmato, il controllo dell'ambiente PROD, il vincolo al PROD_ARCHIVE_ID esistente e i file operativi non interessati.
- Flag nuovo CORRECTIONS_ENABLED_PROD: assente o false durante l'installazione; true solo a seguito dei controlli e dell'approvazione esplicita. Storico correzioni vuoto (non copiare lo storico fittizio DEV). Abilitare il servizio avanzato Sheets nel solo ponte proprietario.
- Non eseguire scritture di collaudo su dati reali. Piano di rollback: disabilitare il flag; conservare lo storico e i blocchi anti-riutilizzo se sono già avvenute correzioni. Non ripristinare automaticamente il foglio da backup dopo nuove registrazioni.
