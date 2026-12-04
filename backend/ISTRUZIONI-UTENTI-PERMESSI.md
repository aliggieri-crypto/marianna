# Utenti e permessi — test

## Ruoli

- **Amministratore**: progetto privato «Marianna – approvazioni TEST», sola persona amministratrice; tutte le funzioni.
- **Marianna**: progetto Apps Script autonomo «Marianna – area personale TEST»; può vedere e registrare spese, approvare/rifiutare i turni di Sara e Sonia, e confermare i compensi **effettivamente pagati**, indicando Poste o Contanti. Non può cambiare tariffe, categorie, utenti o pensioni.
- **Sara e Sonia**: backend pubblico separato; registrazione delle prestazioni con codice personale. Nessuna funzione amministrativa.

L'autorizzazione del portale è effettuata **sul server in ogni operazione** usando `checkMarianna_()`. Il progetto di Marianna non include i metodi dell'amministratore.

## Installazione SOLO NELL'ARCHIVIO DI PROVA

1. Creare un nuovo progetto standalone Apps Script chiamato «Marianna – area personale TEST».
2. Copiare [MariannaPortalTest.gs](MariannaPortalTest.gs) in `Codice.gs`.
3. Aggiungere file Script `MariannaTurniTest.gs` dal codice [MariannaTurniTest.gs](MariannaTurniTest.gs).
4. Aggiungere file HTML denominato **Marianna** da [Marianna.html](Marianna.html).
5. In **Impostazioni progetto → Proprietà script**, impostare `SPREADSHEET_ID` all'ID del **foglio di prova**; impostare `PORTAL_USER_EMAIL` all'indirizzo Google dell'account di prova, inizialmente quello dell'amministratore.
6. Eseguire `verificaAccessoMariannaTest` nell'editor. Verificare che riesca e che l'archivio sia quello di prova.
7. Eseguire `configuraPagamentiMariannaTest`: aggiunge la colonna K «Fonte pagamento» in Pagamenti senza alterare i pagamenti precedenti.
8. Distribuire come **App web → Esegui come: Me → Chi può accedere: Solo io** per la sola simulazione iniziale. Non usare «Chiunque».
9. Provare le sezioni «Le spese», «Nuova spesa», «Turni» e «Pagamenti» con dati inventati. Controllare le schede Prestazioni, Pagamenti, Dettaglio saldi e Audit.

## Limitazioni importanti: non abilitare ancora Marianna realmente

- Il portale nega accesso quando l'indirizzo di `Session.getActiveUser().getEmail()` è vuoto o non coincide. Nelle app Google Apps Script tale indirizzo può non essere disponibile per account personali o deployment con esecuzione come proprietario; la prova reale con account distinto è indispensabile.
- Non impostare **Esegui come: utente che accede** condividendo l'intero spreadsheet: darebbe accesso diretto a schede che Marianna non deve modificare.
- **I progetti Apps Script dell'amministratore e di Marianna hanno lock separati**, quindi una liquidazione simultanea tra i due progetti non ha ancora coordinamento transazionale garantito. Prima della produzione spostare la scrittura dei pagamenti in un unico servizio autorevole che verifica il ruolo e coordina le scritture, o implementare un coordinamento equivalente.
- In caso di pagamento «IN_CORSO_TEST» bloccare ulteriori conferme fino alla riconciliazione.
- I pagamenti esistenti dell'amministratore potrebbero non avere la fonte in colonna K. Uniformare il flusso di pagamento prima dell'uso reale.
- Non pubblicare mai i privilegi amministrativi nel progetto pubblico del personale.
