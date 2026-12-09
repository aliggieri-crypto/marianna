# Correzione e annullamento dei movimenti economici

Stato: primo modulo di validazione realizzato; non collegato al portale, non installare.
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
