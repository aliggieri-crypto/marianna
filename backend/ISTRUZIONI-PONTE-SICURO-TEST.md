# Ponte autenticato per Marianna — prima fase in sola lettura

## Stato
Codice **predisposto su GitHub, non installato né ancora collaudato sul servizio Google**.
L'identificazione dei due account tramite diagnostica ha funzionato, ma NON equivale ancora a permessi sul database.

## Architettura

1. **Portale identità** — un progetto Apps Script autonomo eseguito come **Utente che accede all'app web**. Usa `Session.getActiveUser().getEmail()` su ogni richiesta e ammette soltanto la mail personale di Marianna configurata nella proprietà privata `PORTAL_USER_EMAIL`. Non apre Google Sheets. Invia richieste HTTPS firmate dal server. File: [PonteIdentitaMariannaTest.gs](PonteIdentitaMariannaTest.gs) e [PonteMarianna.html](PonteMarianna.html).
2. **Servizio archivio privato** — un progetto Apps Script autonomo, eseguito come **Me**, con una web app HTTPS. File: [PonteArchivioPrivatoTest.gs](PonteArchivioPrivatoTest.gs). Legge esclusivamente il foglio nominato «archivio test prestazioni», e solo dopo la verifica della firma HMAC, della data, dell'identità prevista e del nonce. Non ha alcuna operazione di scrittura.
3. **Progetto amministratore** — invariato, resta «Solo io». **Non** incorporare la logica del ponte nel servizio pubblico delle assistenti, né modificare la condivisione del foglio Google.
4. **Progetto Marianna – area personale TEST** con `MariannaPortalTest.gs` e `MariannaTurniTest.gs`: prototipo precedente **non distribuito**, con scritture dirette da non usare per l'account reale di Marianna. Va sostituito dal portale identità o tenuto archiviato, non installato insieme al nuovo codice.

## Installazione (solo test, senza dati reali)

### A. Nuovo progetto proprietario: «Marianna – ponte archivio TEST»
1. Crea un Apps Script standalone sotto il tuo account.
2. Sostituisci tutto `Codice.gs` con [PonteArchivioPrivatoTest.gs](PonteArchivioPrivatoTest.gs).
3. Aggiungi le proprietà private:
   - `SPREADSHEET_ID` = ID del foglio di prova.
   - `PORTAL_USER_EMAIL` = indirizzo Google di Marianna (non scriverlo nel repository pubblico).
4. Nell'editor esegui `inizializzaSegretoPonteTest`. Genera una chiave casuale e la salva come `BRIDGE_SECRET`. **Non trascrivere la chiave nella chat o su GitHub**. La chiave viene mostrata una sola volta nel log privato del progetto.
5. Quando avremo verificato l'identità nel portale, distribuisci questo progetto come app web: **Esegui come: Me**, accesso **Chiunque** (HTTP chiamato dal portale), senza mettere l'URL o il segreto in file pubblici. La validazione HMAC è obbligatoria.
6. Registra l'URL `/exec` in luogo privato.

### B. Portale identità
1. Preferire un **nuovo** progetto standalone privato «Marianna – portale autenticato TEST». In alternativa si può aggiornare il progetto della sola diagnostica rimpiazzando il suo `doGet` senza copiarvi codice con accesso ai fogli.
2. Inserisci il codice [PonteIdentitaMariannaTest.gs](PonteIdentitaMariannaTest.gs) in `Codice.gs`.
3. Crea un file HTML **PonteMarianna**, copia [PonteMarianna.html](PonteMarianna.html).
4. In proprietà script configura:
   - `PORTAL_USER_EMAIL` = indirizzo Google di Marianna.
   - `BRIDGE_SECRET` = **stessa chiave privata** del progetto proprietario.
   - `BRIDGE_URL` = URL `/exec` del servizio archivio.
5. Distribuisci: **Esegui come: Utente che accede all'app web**, accesso **Chiunque abbia un account Google**.
6. Apri in incognito come Marianna. La pagina deve mostrare soltanto spese e turni dell'archivio TEST. Aprendo come amministratore deve mostrare «Accesso non autorizzato»; non deve leggere righe.
7. Verificare che l'account Marianna **non abbia accesso diretto al foglio**.

## Limitazioni dichiarate

- Il ponte implementato oggi **legge soltanto** spese e turni; nessun consenso per approvazioni, pagamenti, gestione personale. È una prima prova del meccanismo: la successiva fase di scrittura deve usare un **solo servizio proprietario autorevole**, con autorizzazione, lock, storico, controllo di idempotenza e saldi. Non aggiungere scritture ai progetti utente separati.
- Gli endpoint esposti pubblicamente sono protetti dalla firma HMAC del progetto, non dalla sola segretezza dell'URL. Aggiungere rotazione segreti e monitoraggio abuso prima della produzione.
- Questa soluzione non è una dimostrazione di sicurezza per dati reali senza test su due account e verifica indipendente della configurazione e delle autorizzazioni.
- Non inviare mai segreti, autorizzazioni, PIN, token Google in chat.
