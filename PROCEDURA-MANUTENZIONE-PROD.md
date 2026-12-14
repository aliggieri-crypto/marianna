# Procedura operativa di registrazione — manutenzione PROD

Ambito: ponte centrale, candidato già collaudato. Non è un'autorizzazione, non installa né modifica applicazioni, trigger, proprietà o segreti. Nessun identificativo privato del registro, archivio, credenziale o evidenza personale in Git.

## 1. Prima della sospensione

- Verificare che il workflow di installazione sia quello approvato, fissato al commit esecutore, senza file richiesta e senza run di installazione in corso. Controllare i log del preflight di sola lettura (49323360235: 15 checkpoint e baseline verificati).
- Riconfermare via Drive l'ultimo timestamp dell'archivio e del backup; se l'archivio è cambiato, aggiornare la copia privata prima della finestra con il consenso pertinente. Non leggere/esportare celle.
- Verificare la disponibilità del registro con lettura raw del solo documento previsto: titolo, revisione, tab unico, body e ultima catena valida; nessun marker di autorizzazione/lancio attivo. Se è necessario verificare anche la scrittura, usare un marker READINESS esplicitamente non autorizzativo, un solo append CAS e una rilettura. Nessuna clearance futura o quiescenza presunta. La verifica non garantisce quota futura.
- Usare la conferma di configurazione già documentata; se è cambiata, rivalidare le sole differenze. L'operatore deve confermare la nuova finestra; non sospendere in assenza dei prerequisiti.

## 2. Append del proprietario, senza calcolare indici da testo estratto

Usare la struttura raw (get_document, fields con tabs/tabProperties/documentTab/body/content) e identificare il tab unico. Non usare l'endIndex del risultato get_document_text: può non comprendere il newline terminale. È già stato osservato lo spostamento della parentesi finale del checkpoint 15; la correzione è verificata dal run sopra.

Una sola batch_update_document con write_control.requiredRevisionId uguale alla revisione appena letta, e richiesta insertText con endOfSegmentLocation.tabId uguale al tab verificato. Il testo inizia e termina con newline. Non usare location.index derivato da testo normalizzato. Conservare il contenuto raw precedente in memoria per confronto del suffisso; non scriverlo in Git o log. Rileggere una volta, con cadenza prudente (non raffiche di letture); controllare continuità del testo, ultimo checkpoint e assenza di altri marker attivi non previsti. In caso di 429, conflitto o risposta ambigua: stop, non ripetere append o lanciare il workflow. Riconciliare in lettura dopo ripristino quota, archiviare marker inutilizzati prima di nuova finestra. Non lasciare trigger sospeso per attesa indefinita.

## 3. Finestra effettiva

Solo dopo conferma esplicita di nuova finestra, eliminazione temporanea del solo attivatore notifiche, nessuna esecuzione in corso, portali non utilizzati e backup riconfermato: registrare in un unico append CAS le evidenze reali, il nuovo marker CLEARANCE e il nuovo LAUNCH (stessa richiesta monouso, pin e scadenza max 30 min). Nessuna attestazione di quiescenza prima che sia realmente confermata dall'operatore. Le evidenze manuali restano dichiarazioni, non misure API indipendenti. Rileggere una sola volta e verificare integralmente i record e la catena. Solo allora pubblicare il file richiesta non sensibile nel ramo prod, se head atteso e nessun altro run concorrente. Nessun retry cieco, nessuna richiesta parallela.

## 4. Esito

Leggere log effettivi e classificare lo stato prima di qualunque ripristino. Se nessuna mutazione è partita, ripristinare prontamente il trigger mediante la procedura protetta già documentata. Se la risposta di una mutazione è incerta, riconciliare in sola lettura e ottenere consenso separato per recupero. Non attivare chiavi o flag nuovi implicitamente. Nessun monitoraggio autonomo promesso. Tutte le registrazioni private restano nel registro; nel repository solo riferimenti non sensibili ed esiti.
