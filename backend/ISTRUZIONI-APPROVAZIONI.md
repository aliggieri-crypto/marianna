# Attivare il pannello approvazioni di test

Questo pannello è **separato** dal progetto già pubblicato per Sara e Sonia. Non incollare `AdminTest.gs` nel progetto pubblico delle prestazioni: aggiungerebbe funzioni amministrative a un servizio raggiungibile da chiunque.

## Prima di iniziare

Il progetto del modulo pubblico continua a funzionare e il foglio definitivo non viene modificato.

## Installazione del nuovo progetto amministrativo

1. Aprire https://script.google.com/home/projects/create con l'account Google proprietario del foglio di prova.
2. Rinominare il progetto **Marianna – approvazioni TEST**.
3. Sostituire integralmente `Codice.gs` con il file **AdminTest.gs** di questa cartella e salvare.
4. Premere **+** accanto a File, scegliere **HTML**, chiamare il nuovo file **Admin** (senza aggiungere .html due volte). Incollare l'intero contenuto di **Admin.html** e salvare.
5. In **Impostazioni progetto → Proprietà script**, aggiungere:
   - `SPREADSHEET_ID` = identificativo della **copia del foglio di prova**, non di quello definitivo;
   - `ADMIN_EMAIL` = l'email dell'account Google amministratore.
   Queste proprietà sono private e non vanno inserite su GitHub.
6. Dall'editor eseguire `verificaAdminTest`. Deve terminare mostrando "Configurazione amministratore di TEST verificata".
7. **Esegui il deployment → Nuovo deployment → App web**:
   - esegui come **Me**;
   - chi può accedere: **Solo io** (non "Chiunque", non "Chiunque abbia un account Google").
8. Aprire l'URL `/exec` con l'account amministratore. Il pannello mostra la prestazione fittizia di Sara e i tre pulsanti per cambiare lo stato.
9. Provare prima "Da verificare", poi "Approvato", poi "Rifiutato" su una registrazione di test. Verificare che ogni clic aggiorni la colonna **O** di Prestazioni e aggiunga una riga in **Audit**. Non fare clic su dati reali.
10. Confermare che dall'account di un'altra persona non sia possibile entrare nell'app.

## Sicurezza e limiti

- Questo è un pannello amministrativo temporaneo su **Google Apps Script**, non ancora l'area riservata di GitHub Pages: senza un backend autenticato il solo sito pubblico GitHub non può proteggere le operazioni di approvazione.
- L'autorizzazione è verificata dal server e dalla configurazione del deployment. **Non modificare "Solo io".**
- Ogni cambiamento di stato viene registrato nel foglio Audit.
- È impedita la modifica di una prestazione già collegata a un saldo.
- Nessun compenso viene calcolato o pagato da questo pannello.
- In seguito si realizzerà il login di Marianna e la dashboard privata nel sito definitivo.
