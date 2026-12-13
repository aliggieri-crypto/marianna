# Procedura coordinata di rilascio — bozza bloccata

La mappa promotion-release-plan.json è un inventario verificabile e non un comando di deployment. I blob Git identificano 34 sorgenti candidati; i quattro manifest originali e il modulo amministrativo non identificato restano da conservare. I digest delle versioni operative derivano dal run 49114940430. Il collaudo 49119288725 copre il candidato, non una pubblicazione reale.

## Condizioni prima di qualsiasi modifica PROD

- Identificare il modulo amministrativo aggiuntivo: conservare contenuto esatto, verificare funzioni globali, in particolare validaGiornoEconomico_, testoEconomico_, parseImportoEconomico_ richiamate dal wrapper EconomiaTest.gs. Non aggiungere duplicati o supporre che siano presenti. Non rimuovere il modulo.
- Verificare che i manifest mantenuti consentano le nuove chiamate e l'eventuale autorizzazione Google necessaria. Non copiare manifest TEST alla cieca; il ponte deve conservare il servizio avanzato Sheets. Verificare l'accesso e l'identità di esecuzione per ciascun portale.
- Controllare le proprietà per nome e coerenza, senza stampare valori: ENVIRONMENT, PROD_ARCHIVE_ID, SPREADSHEET_ID dove previsto, identità, URL, chiavi del ponte e link esistenti. Conservare segreti e link già attivi.
- Predisporre chiave dedicata staff distinta da BRIDGE_SECRET, stessa sui due progetti interessati; configurare URL del ponte operativo; flag STAFF_CENTRAL_WRITES_PROD inizialmente disattivato. Non riusare chiavi TEST. Non creare o attivare proprietà finché non autorizzato.
- Verificare schemi completi tramite schemaFlussoPrestazioniTest_: Prestazioni, Persone, Pagamenti, Dettaglio saldi, Audit e nuovo registro; non leggere o esportare righe reali per questo controllo. Il nuovo registro deve essere creato solo se manca, vuoto, con intestazioni esatte. Se già esiste, controllare conformità e non azzerarlo. Nessun dato TEST importato.
- Completare le prove di compatibilità tra client attuali e nuovo ponte, calcoli economici e revisione grafica. I 131 test sintetici non sostituiscono il collaudo dei portali pubblicati.
- Approvazione specifica del proprietario, backup privato aggiornato verificato, versioni e configurazioni di ripristino registrate, finestra coordinata senza scritture concorrenti da concordare. Se lo stato cambia interrompere la procedura.

## Sequenza proposta (non eseguita)

1. Verificare baseline/versioni/digest, backup e compatibilità di manifest/configurazione. Applicare solo modifiche addittive allo schema. Nessuna cancellazione.
2. Installare il ponte compatibile con i client esistenti, con le nuove scritture centrali staff e correzioni disabilitate; verificare letture e compatibilità. Conservare URL e deployment.
3. Aggiornare portali admin, titolare e staff mantenendo i link. Prima di attivare la nuova modalità, verificare che tutti i percorsi staff usino il servizio centrale e non possano ricadere su scritture locali in presenza di correzioni attive. Il passaggio dei flag tra progetti richiede una finestra senza scritture, non è un'operazione atomica.
4. Abilitare scritture centrali staff solo dopo configurazione e verifica coordinata. Attivare correzioni prestazioni separatamente dopo conferma di coerenza, con SHIFT_CORRECTIONS_ENABLED_PROD e SHIFT_CORRECTIONS_CENTRAL_VERIFIED_PROD; nessun azzeramento automatico della recinzione SHIFT_CORRECTIONS_UNCERTAIN_PROD. Conservare la configurazione delle correzioni economiche esistenti.
5. Readback esatto delle versioni e dei contenuti, test pertinenti in consultazione su PROD, controllo dell'integrità e registrazione del manifest definitivo. Non inserire prestazioni o movimenti fittizi in PROD.

In caso di errore: fermare nuove attivazioni, accertare lo stato reale, mantenere il blocco se c'è un esito incerto; ripristinare versioni e proprietà coerenti con le scritture già avvenute. Non cancellare il nuovo registro né ripristinare l'intero foglio sopra eventuali registrazioni reali successive. L'effettiva procedura automatica di pubblicazione e rollback rimane da implementare e approvare.

## Rilasci successivi

Usare come baseline il manifest verificato dopo il rilascio: versione, digest e mappa file per progetto, commit Git esatto. Confrontare solo modifiche approvate, conservare file non toccati e manifest; arresto se cambia la baseline. Collaudi secondo AGENTS sezione 11, backup e autorizzazione, pubblicazione coordinata e readback. Non ripetere l'archeologia dei rami storici quando i digest coincidono.

## Identificazione ultimo modulo amministrativo — 13 dicembre 2026
Il proprietario ha mostrato l'elenco completo dei dieci file sorgente nell'editor Marianna – approvazioni PROD: il decimo file, non mappato nell'inventario precedente, è ValidazioneEconomica.gs. Identificazione per esclusione e corrispondenza degli altri nove nomi, non nuova verifica del digest. Aggiornata mappa promotion-release-plan.json: preservare integralmente il modulo; non sostituirlo né aggiungere helper omonimi. Da verificare soltanto il contenuto/firme delle funzioni di validazione, in particolare validaGiornoEconomico_, testoEconomico_ e parseImportoEconomico_, richiamate da EconomiaTest.gs. Screenshot non archiviato in Git e nessun identificativo privato riportato. Nessuna modifica PROD; rilascio ancora bloccato in attesa delle verifiche e dell'autorizzazione separata.

## Ultimo sorgente recuperato e verificato
Il proprietario ha fornito il testo integrale di ValidazioneEconomica.gs (tre funzioni, nessun dato riservato). SHA256 normalizzato calcolato in ambiente locale: a67233e02a884b95a2cdf42764247adff7fe6ae4c7cd7b742f9353dfe7b383b5, coincidente esattamente con l'inventario PROD 49114940430. Risolti tutti e cinque i sorgenti precedentemente non mappati. Aggiunta copia invariata al candidato per collaudo, non per sostituzione del file live; mappa preserve_exact mantenuta. Test aggiuntivo verifica digest, collegamento reale del wrapper spese con validDateSaldoTest_ e i tre helper, importi in centesimi, rifiuto data/importi/testo/identità non validi senza inoltro. Nessuna chiamata Google. Nessuna modifica PROD. Rimangono manifest/configurazione, verifica grafica e funzionale, migrazione additiva, backup e autorizzazione al rilascio; non ripetere ricerca storica.

## Esito definitivo recupero sorgenti
Run 49120005571, job 151098912251, commit 70b842a05400962f5ce768530ae154514a628000: successo, 31/31 mirati e 132/132 complessivi, zero fallimenti. Tutti i cinque sorgenti precedentemente non mappati verificati per SHA256 normalizzato; ValidazioneEconomica.gs conserva codice e funzioni originali e risolve le dipendenze del wrapper spese admin, testato con dati sintetici. Nessuna ulteriore ricerca o richiesta all'utente su questi sorgenti. Mantenere il file live invariato. Restano controllo manifest e configurazione, collaudo grafico/funzionale pertinente, migrazione additiva, backup e autorizzazione esplicita separata. Nessuna modifica PROD.
