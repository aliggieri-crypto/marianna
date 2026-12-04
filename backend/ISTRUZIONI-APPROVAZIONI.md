# Attivare il pannello approvazioni di test

Questo pannello è **separato** dal progetto già pubblicato per Sara e Sonia. Non incollare `AdminTest.gs` nel progetto pubblico delle prestazioni: aggiungerebbe funzioni amministrative a un servizio raggiungibile da chiunque.

## Prima di iniziare

Il progetto del modulo pubblico continua a funzionare e il foglio definitivo non viene modificato.

## Installazione del nuovo progetto amministrativo

1. Aprire https://script.google.com/home/projects/create con l'account Google proprietario del foglio di prova.
2. Rinominare il progetto **Marianna – approvazioni TEST**.
3. Sostituire integralmente `Codice.gs` con il file **AdminTest.gs** di questa cartella e salvare.
4. Premere **+** accanto a File, scegliere **HTML**, chiamare il nuovo file **Admin** (senza aggiungere .html due volte). Incollare l'intero contenuto di **Admin.html** e salvare.
5. Aggiungere anche un nuovo file **Script** chiamato **PagamentiTest** e incollare integralmente **PagamentiTest.gs**. Serve per calcolare e registrare i saldi di prova.
6. In **Impostazioni progetto → Proprietà script**, aggiungere:
   - `SPREADSHEET_ID` = identificativo della **copia del foglio di prova**, non di quello definitivo;
   - `ADMIN_EMAIL` = l'email dell'account Google amministratore.
   Queste proprietà sono private e non vanno inserite su GitHub.
7. Dall'editor eseguire `verificaAdminTest`. Deve terminare mostrando "Configurazione amministratore di TEST verificata".
8. **Esegui il deployment → Nuovo deployment → App web**:
   - esegui come **Me**;
   - chi può accedere: **Solo io** (non "Chiunque", non "Chiunque abbia un account Google").
9. Aprire l'URL `/exec` con l'account amministratore. Il pannello mostra la prestazione fittizia di Sara e i tre pulsanti per cambiare lo stato.
10. Provare prima "Da verificare", poi "Approvato", poi "Rifiutato" su una registrazione di test. Verificare che ogni clic aggiorni la colonna **O** di Prestazioni e aggiunga una riga in **Audit**. Non fare clic su dati reali.
11. Confermare che dall'account di un'altra persona non sia possibile entrare nell'app.

## Sicurezza e limiti

- Questo è un pannello amministrativo temporaneo su **Google Apps Script**, non ancora l'area riservata di GitHub Pages: senza un backend autenticato il solo sito pubblico GitHub non può proteggere le operazioni di approvazione.
- L'autorizzazione è verificata dal server e dalla configurazione del deployment. **Non modificare "Solo io".**
- Ogni cambiamento di stato viene registrato nel foglio Audit.
- È impedita la modifica di una prestazione già collegata a un saldo.
- Nessun compenso viene calcolato o pagato da questo pannello.
- In seguito si realizzerà il login di Marianna e la dashboard privata nel sito definitivo.

## Aggiungere i pagamenti a un pannello di test già distribuito

Se il pannello delle approvazioni è già funzionante:

1. Aprire il progetto Apps Script **Marianna – approvazioni TEST** (non quello del personale).
2. Sostituire **l'intero contenuto** di `Codice.gs` con l'ultima versione di **AdminTest.gs** disponibile su GitHub e salvare.
3. Sostituire **l'intero contenuto** di `Admin.html` con l'ultima versione di **Admin.html** su GitHub e salvare.
4. Aggiungere con **+ → Script** il file **PagamentiTest.gs**, copiandone l'intero contenuto, e salvare.
5. Scegliere **Esegui il deployment → Gestisci deployment**, aprire il deployment esistente e selezionare **Modifica** (icona matita). Scegliere **Nuova versione**, lasciando **Esegui come: Me** e **Chi può accedere: Solo io**, poi distribuire. Se il pannello usa un URL `/exec`, non basta salvare il codice: occorre pubblicare la nuova versione.
6. Riaprire l'URL del pannello riservato. In fondo comparirà **Calcolo compensi e pagamenti**. Selezionare Sara e le date `2026-12-01` / `2026-12-31`, poi premere **Calcola importo**. Per la prestazione fittizia del 5 dicembre dovrà indicare **10 €**.
7. Solo in seguito, confermare un **pagamento di prova**. Verificare che **Prestazioni**, **Pagamenti**, **Dettaglio saldi** e **Audit** risultino coerenti, e che il ricalcolo dello stesso periodo non includa più quella prestazione.

La tariffa di Sonia è stata confermata dall'amministratore a **10 €/ora** nel foglio Persone; eventuali rimborsi saranno conteggiati soltanto quando presenti nelle colonne del foglio. I test usano esclusivamente dati fittizi.

**Non modificare la visibilità del pannello in «Chiunque» e non inserire queste funzioni nel progetto pubblico del personale.**
