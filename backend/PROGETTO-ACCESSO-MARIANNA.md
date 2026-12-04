# Accesso a Marianna con il proprio account Google — decisione di sicurezza

Stato: **progettazione; non pubblicare ancora il portale**.

## Requisiti vincolanti
- L'amministratore accede con il proprio account e mantiene tutte le funzioni.
- Marianna accede con **il proprio account Google**, diverso da quello amministrativo, per approvare prestazioni Sara/Sonia, registrare spese e saldi, e confermare pagamenti.
- Mai condividere a Marianna il Google Sheet gestionale integrale.
- Non mettere codici di accesso, credenziali, segreti o dati privati nel repository pubblico.
- Il progetto delle prestazioni del personale resta separato; i PIN a quattro cifre valgono solo per i dati fittizi.

## Limite tecnico verificato
Google documenta che `Session.getActiveUser().getEmail()` può non essere disponibile nelle app web distribuite con **Esegui come me**: in questo modo lo script agisce con i permessi del proprietario, ma l'email dell'utente finale non costituisce un'autenticazione attendibile.

Distribuire **Esegui come l'utente che accede** consente un controllo dell'identità Google, ma il codice non può leggere e aggiornare lo spreadsheet riservato del proprietario se non è condiviso con l'utente. Condividere l'intero file violerebbe i permessi previsti.

Documentazione:
- https://developers.google.com/apps-script/reference/base/session
- https://developers.google.com/apps-script/guides/web

## Architettura da implementare prima dell'accesso reale

**Portale identità** — un progetto Apps Script separato distribuito come `Esegui come utente che accede`, con controllo del suo indirizzo Google sul server per ogni azione. Non deve usare `SpreadsheetApp.openById` per aprire il file riservato. L'account Marianna deve essere selezionato esplicitamente nel browser, non basta averlo configurato nella casella Gmail.

**Servizio dati privilegiato** — un secondo endpoint eseguito come proprietario, **distinto dall'endpoint pubblico delle prestazioni**, che riceve richieste autenticate e ne verifica la provenienza e la firma crittografica mediante segreti mantenuti unicamente nelle proprietà script private. Applica anche autorizzazioni per ruolo, schemi dati, log e controlli anti-duplicato. Il servizio non deve fidarsi di un campo email inviato dal browser. I metodi privilegiano un punto unico per approvazione e pagamento, evitando conflitti fra lock dei progetti separati.

La verifica dell'email nel portale identity deve precedere ogni comunicazione con il servizio dati. Il privilegio di un account NON deriva dal possesso dell'URL, né dal mostrare/nascondere comandi della UI.

### Conseguenze
- Il precedente prototipo `MariannaPortalTest.gs` e `MariannaTurniTest.gs` **non è ancora utilizzabile con l'account di Marianna in produzione**: chiama direttamente lo spreadsheet e usa `Session.getActiveUser()`. Prima del deployment reale occorre sostituire le funzioni d'accesso dati con chiamate sicure al servizio dati privilegiato.
- Si possono già compilare solo le **proprietà di configurazione non segrete** nell'ambiente TEST: `SPREADSHEET_ID` del foglio di prova e `PORTAL_USER_EMAIL` di Marianna. Queste proprietà **da sole non rendono il login operativo**.
- Per testare l'identità di due account reali in modo isolato si userà una schermata diagnostica senza accesso alle informazioni economiche prima di attivare i metodi di scrittura.
- Prima della produzione saranno necessari test con account Marianna separato, test di diniego per altri account, idempotenza delle scritture, sicurezza della comunicazione tra servizi e privacy dei dati.

## Avanzamento
Il portale UI e le funzioni su un archivio fittizio sono predisposti. Autenticazione dell'account distinto e servizio dati privilegiato non sono ancora installati né collaudati.
