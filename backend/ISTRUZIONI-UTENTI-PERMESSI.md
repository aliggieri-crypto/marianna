# Utenti e permessi — prototipo separato di Marianna

## Architettura

Tre ambiti differenti, senza riutilizzare i privilegi degli altri servizi:

1. **Amministratore** — progetto Apps Script esistente `Marianna – approvazioni TEST`, accessibile **Solo io**. Gestisce approvazioni, pagamenti, categorie, pensioni e contabilità.
2. **Marianna** — un **nuovo progetto Apps Script separato**, con i soli file `MariannaPortalTest.gs` (nel progetto rinominato come `Codice.gs`) e `Marianna.html` (file HTML denominato `Marianna`). Può consultare l'elenco delle spese e aggiungere spese con categoria e fonte del pagamento. Non contiene operazioni per approvare turni, pagare, gestire utenti, modificare categorie o pensioni.
3. **Personale Sara/Sonia** — progetto pubblico delle prestazioni, invariato, accesso mediante codice individuale.

**L'interfaccia nascosta non costituisce un controllo di sicurezza.** Ogni metodo del portale di Marianna esegue `checkMarianna_()` sul server e verifica l'identità attiva; i metodi amministrativi non sono nemmeno distribuiti nel progetto del portale.

## Configurazione di prova (senza coinvolgere ancora Marianna)

1. Creare un nuovo progetto standalone Google Apps Script: **Marianna – area personale TEST**.
2. Sostituire `Codice.gs` con [MariannaPortalTest.gs](MariannaPortalTest.gs).
3. Aggiungere un file HTML denominato **Marianna**, copiando [Marianna.html](Marianna.html).
4. In **Impostazioni progetto → Proprietà script**, impostare:
   - `SPREADSHEET_ID` = identificativo della **copia dell'archivio di prova**, mai di produzione.
   - `PORTAL_USER_EMAIL` = email Google di chi esegue il test del ruolo Marianna (temporaneamente il proprio account autorizzato; non usare un indirizzo sconosciuto).
5. Nell'editor eseguire `verificaAccessoMariannaTest` e verificare che la funzione sia completata correttamente.
6. In **Nuovo deployment → App web**, mantenere **Esegui come: Me** e **Chi può accedere: Solo io** per la sola simulazione iniziale. Non modificare permessi del progetto amministrativo e non esporre i metodi del portale al progetto pubblico.
7. Aprire il nuovo URL `/exec` con l'account di prova. Il portale deve mostrare solo **Le spese** e **Nuova spesa**.
8. Provare una spesa rigorosamente fittizia e verificare la riga in **Spese** e **Audit**; verificare che non compaiano comandi per pagamenti, approvazioni, pensioni o utenti.

## Prima di concedere accesso al vero account di Marianna

**Non pubblicare questo servizio per altri utenti sulla base del solo indirizzo email impostato nelle proprietà.** Google Apps Script potrebbe non restituire `Session.getActiveUser().getEmail()` in alcune modalità di deployment e per account personali. Il comportamento va verificato e può richiedere un'autenticazione alternativa robusta. Il codice nega ogni accesso se l'email è vuota o non corrisponde: questa limitazione è deliberata.

Evitare di distribuire **Esegui come: utente che accede** se ciò richiede di condividere l'intero spreadsheet con Marianna: la condivisione del file darebbe accesso diretto a schede che non deve poter modificare.

Non cambiare la visibilità del pannello amministrativo in **Chiunque** e non condividere segreti o codici di accesso nel repository GitHub pubblico.

## Permessi attualmente previsti

| Funzione | Amministratore | Marianna | Sara/Sonia |
| --- | --- | --- | --- |
| Consultare le spese | Sì | Sì | No |
| Registrare una spesa | Sì | Sì | No |
| Modificare categorie | Previsto, da implementare | No | No |
| Approvare turni | Sì | No | No |
| Confermare saldi del personale | Sì | No | No |
| Gestire pensioni | Sì | No | No |
| Gestire utenti | Previsto, da implementare | No | No |
| Inserire proprie prestazioni | Eventualmente | No | Sì |

La gestione più ampia delle informazioni visualizzabili a Marianna può essere ampliata soltanto dopo aver definito una forma di autenticazione verificabile e averla testata con un account distinto.
