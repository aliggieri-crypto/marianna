# Marianna

Applicazione web per il bilancio personale e la registrazione delle prestazioni lavorative.

## Stato

**Prototipo dimostrativo non operativo**: l'interfaccia in `index.html` utilizza soltanto dati temporanei nel browser. Nessun dato viene conservato, letto o scritto su Google Sheets. Non inserire dati reali o sensibili.

## Funzioni presenti nell'anteprima

- Dashboard con spese e prestazioni simulate.
- Inserimento di prestazioni di Sara e Sonia con avvisi su turni già inseriti nella stessa data.
- Simulazione delle decisioni «Approvato», «Da verificare», «Rifiutato».
- Inserimento di spese e categorie, comprese «Tasse» e «Consulenze».
- Interfaccia dimostrativa della pensione ricorrente e del saldo Poste.

## Da implementare prima dell'utilizzo reale

- Autenticazione dell'amministratore e di Marianna, con verifica dei ruoli lato server.
- Modulo pubblico del personale separato dalle schermate riservate, protezioni antiabuso e verifica di identità adeguata al caso d'uso.
- Backend privato Google Apps Script, test del collegamento fra GitHub Pages e il backend, gestione sicura degli accessi e dei limiti del servizio.
- Persistenza in Google Sheets, log delle modifiche, validazione dei turni e approvazioni server-side.
- Calcolo affidabile di tariffe, rimborsi, pagamenti, bilanci e saldo stimato, senza duplicare spese, prelievi o accrediti.
- Importazione verificata dei dati del precedente registro, senza alterare l'originale.
- Test con dati fittizi, verifica accessibilità da cellulare e separazione dei permessi.

## Sicurezza

Il repository è pubblico: **non caricare** dati personali, importi reali, identificativi dei fogli privati, credenziali, chiavi o token. GitHub Pages non protegge di per sé le sezioni dell'interfaccia. I dati finanziari resteranno nel Google Sheets privato, e nessuna operazione riservata sarà considerata sicura senza autorizzazione server-side.

Nessun URL GitHub Pages deve essere considerato un servizio pronto all'uso finché non sarà stato configurato, pubblicato e collaudato.
