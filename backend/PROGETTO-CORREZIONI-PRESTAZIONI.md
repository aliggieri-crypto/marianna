# Correzioni delle prestazioni — specifica funzionale approvata

Approvazione del 12 dicembre 2026, inclusa la rettifica delle prestazioni saldate. Sviluppo esclusivamente DEV/TEST. Applicare AGENTS.md.

## Baseline funzionale da preservare
- Amministratori TEST 75; Marianna TEST 66; collaboratrici TEST 30.
- Navigazione già collaudata, favicon PNG arancione, titoli personalizzati, collegamenti e autenticazione invariati.
- Nessuna modifica PROD senza autorizzazione esplicita separata.

## Ruoli
- Alessandro e Valentina: soli autorizzati a correggere, annullare logicamente, gestire segnalazioni e rettifiche, approvare e contabilizzare secondo le autorizzazioni esistenti.
- Marianna: per il nuovo processo esclusivamente notifica della correzione/annullamento e consultazione dello storico. Nessuna modifica, annullamento, approvazione della correzione o nuova verifica obbligatoria. In caso di dubbi contatta Alessandro. Le altre funzionalità preesistenti non vengono rimosse.
- Sara e Sonia: solo proprie prestazioni, storico, notifiche e segnalazioni. Nessuna modifica o annullamento autonomo, né accesso ai dati dell'altra collaboratrice.

## Prestazioni non saldate
- Pulsanti Modifica e Annulla nelle schede amministrative. Conservare originale, revisione, autore, data/ora, motivazione obbligatoria, prima/dopo, compensi e stati.
- Campi modificabili: data, inizio/fine, attività, mezzo, rimborsi, note. Applicare le regole di validazione, tariffe, forfait, sovrapposizioni e arrotondamenti esistenti. Anteprima server del ricalcolo e conferma esplicita.
- In attesa rimane in attesa; da verificare rimane da verificare; rifiutata torna in attesa; per una prestazione già verificata/approvata revocare la validità della precedente approvazione sul contenuto cambiato e richiedere nuova decisione degli amministratori, senza imporre azioni a Marianna.
- Annullamento logico, esclusione dai conteggi e dai pagamenti; originale e revisioni leggibili. Nessuna eliminazione fisica.

## Segnalazioni
- Pulsante Segnala errore sulle proprie prestazioni, categoria e descrizione obbligatoria. La segnalazione non modifica la prestazione.
- Stati in attesa, in esame, accolta, respinta. Decisione motivata e tracciata; accoglimento collegato alla correzione o rettifica effettivamente riuscita. Non dichiarare accolta una richiesta se la scrittura è fallita.
- Sezione amministrativa Segnalazioni con contatore, gestione concorrente con revisione/lock e prevenzione duplicati. Correzione possibile anche senza segnalazione.
- Notificare gli amministratori della nuova richiesta e la collaboratrice interessata dell'esito. Notificare Marianna delle modifiche effettive, senza richieste di conferma.

## Prestazioni saldate
- Nessuna modifica diretta a prestazione e pagamento storico già contabilizzati.
- Rettifica separata collegata al servizio, al pagamento e alle rettifiche precedenti, con motivazione, dati originali, valori corretti e differenza economica.
- Distinguere differenza positiva da corrispondere, negativa da recuperare e nulla. Non alterare retroattivamente i saldi o simulare movimenti di denaro mai avvenuti.
- Proposta tecnica prudenziale: contabilizzare solo quando l'amministratore registra l'effettivo regolamento, con data, fonte/destinazione e identificativo univoco. Nessuna detrazione automatica dalla paga. Impedire doppia contabilizzazione. Conservare separatamente rettifiche pendenti e regolate.
- Verificare che report, monte ore, budget, storico pagamenti, movimenti, audit e riconciliazione distinguano correttamente dati originari, corretti e differenze regolate, senza doppio conteggio. Le modalità contabili di recupero devono essere validate prima dell'uso reale.

## Requisiti tecnici e collaudo
- Controlli server-side di identità, proprietà, autorizzazioni, revisione attesa, stato saldato e validità dell'operazione; lock e idempotenza delle scritture; nessuna fiducia nei dati client.
- Conservare originali e storico; gestire gli esiti ambigui e il recupero da scrittura parziale senza ripetere alla cieca.
- Aggiornare le schermate dipendenti dopo modifica o notifica rilevante, preservare il riuso della sessione quando i dati non sono cambiati.
- Test con dati fittizi: ruoli, accesso incrociato negato, doppia richiesta, correzioni concorrenti, sovrapposizioni, compensi, stati, annullamenti, rettifiche positive/negative/nulle, doppio regolamento, coerenza contabile e regressioni dei cinque profili.
- Verificare lo schema realmente presente e il piano di migrazione/backup prima delle scritture su Apps Script o fogli.
- Un collaudo pratico coordinato dopo i test tecnici. PROD invariato.

Stato: specifica approvata, implementazione da realizzare. Le scelte tecniche prudenziali sulla contabilizzazione non costituiscono un rilascio né una modifica ai dati.
