# Grafica, date italiane e codici scelti dall'amministratore

## Interfacce

- `backend/Admin.html`: menu sinistro e anteprime desktop/tablet/smartphone già presenti; le date esposte come testo ora sono nel formato `venerdì 04-12-2026`.
- `backend/Marianna.html`: menu sinistro apribile, sezioni «Le spese», «Nuova spesa», «Turni», «Pagamenti», selettore anteprime desktop/tablet/smartphone, date esposte come testo in italiano.
- `index.html`: il modulo per Sara/Sonia conserva un vero campo data HTML, richiesto per correttezza e accessibilità, e ne mostra la **data selezionata** sotto nel formato italiano.
- **Formato archivio/API**: le date continuano ad essere salvate come `YYYY-MM-DD` per confronti e ordinamenti. Non convertire le celle in testo «venerdì ...».

## Codici brevi di prova (non per produzione)

L'amministratore può scegliere due PIN di **quattro cifre** nell'archivio TEST. In questo caso il modulo pubblico è protetto da soli 10.000 tentativi possibili a persona: NON usare PIN brevi con dati reali o in produzione. Per la produzione scegliere codici lunghi e non prevedibili e predisporre autenticazione/rate limiting adeguati.

1. Nel progetto Apps Script **Marianna – gestione prestazioni TEST** (non in quello privato delle approvazioni), sostituire l'intero `Codice.gs` con [Prestazioni.gs](Prestazioni.gs) aggiornato.
2. In **Impostazioni progetto → Proprietà script**, aggiungere le proprietà temporanee `NUOVO_CODICE_SARA` e `NUOVO_CODICE_SONIA`, inserendo come valori i due PIN di prova scelti **nell'editor privato**, non su GitHub.
3. Dall'editor eseguire la funzione `impostaCodiciSceltiTest`. La funzione verifica che il file collegato abbia nel titolo «archivio test prestazioni», memorizza i soli hash, imposta `ALLOW_SHORT_TEST_PINS=true`, quindi elimina i due valori in chiaro.
4. Verificare che entrambe le proprietà temporanee non esistano più.
5. Aggiornare una **nuova versione** nel deployment attivo del backend pubblico di test (non creare un nuovo URL), mantenendo l'esecuzione come proprietario; solo per dati inventati.
6. Il frontend pubblico `index.html` aggiornato su GitHub Pages accetta PIN di quattro caratteri, ma il backend li accetterà soltanto dopo i passaggi 1–5. Prima di procedere, non fare test con codici brevi.

**Avvertenza:** il backend pubblico di test non dispone di rate limiting affidabile per PIN semplici. Testare solo con dati fittizi, usare successivamente un'autenticazione sicura per i dati veri.

## Deployment del pannello amministrativo

Per le date visualizzate dal pannello admin, copiare la versione aggiornata di [Admin.html](Admin.html) nell'Apps Script **Marianna – approvazioni TEST** e aggiornare **una nuova versione** del deployment privato attivo, sempre «Solo io».

Per il portale Marianna non è ancora stato creato un deployment: il file aggiornato [Marianna.html](Marianna.html) va utilizzato quando sarà installato il progetto separato.
