# Marianna

Applicazione per gestione economica e prestazioni lavorative. Repository **pubblico**: contiene soltanto interfacce dimostrative e sorgenti, non informazioni reali.

## Cosa è disponibile

- `index.html` — pagina pubblica per Sara e Sonia, con modulo di registrazione **disattivato** finché il backend non è operativo.
- `anteprima-amministratore.html` — dashboard di esempio **pubblica e con dati fittizi**; non è il login amministrativo.
- `config.js` — contiene esclusivamente l'URL pubblico del backend, per ora vuoto. Mai inserire credenziali.
- `backend/Prestazioni.gs` — codice di un servizio Apps Script **non ancora distribuito**. Accetta solo prestazioni lavorative, le registra «In attesa» e rifiuta orari sovrapposti.

## Attivazione controllata del backend

**Prima eseguire i test in una copia del foglio, non sull'archivio definitivo.**

1. Dalla copia Google Sheets del nuovo archivio scegliere **Estensioni → Apps Script**.
2. Sostituire integralmente il contenuto di `Codice.gs` con il contenuto del file `backend/Prestazioni.gs`. Non mettere il foglio in condivisione pubblica.
3. Dall'editor eseguire `configuraAccessiPersonale`, concedere solo le autorizzazioni richieste e leggere il registro di esecuzione. Il codice genera due codici di accesso, che non devono essere copiati su GitHub o inviati in chat.
4. Conservare i due codici in un luogo privato e comunicare ciascuno soltanto alla persona incaricata. Se vengono persi, serve una procedura deliberata di rigenerazione.
5. Eseguire `verificaConfigurazione`; deve terminare senza errori.
6. Pubblicare come **App web**, eseguita come proprietario, accessibile a **Chiunque**; tale scelta riguarda soltanto l'endpoint per registrare prestazioni. Non aggiungere qui operazioni amministrative.
7. Testare con dati fittizi: codice errato, codice valido, orari coincidenti, sovrapposti e secondo turno separato, e verificare che la registrazione sia in stato «In attesa».
8. Soltanto dopo il collaudo, inserire in `config.js` l'URL HTTPS fornito da Apps Script che termina con `/exec`. Questo URL **non è una credenziale segreta** e può essere pubblico. Il modulo GitHub Pages allora abiliterà l'invio con un normale form POST.
9. Ripetere i controlli in un nuovo progetto Apps Script associato al foglio definitivo, utilizzando codici distinti da quelli di prova.

Il modulo apre una pagina di risposta del servizio Google in una nuova scheda. Non usa richieste AJAX che richiederebbero CORS.

### Limitazioni e protezioni

I codici del personale sono credenziali condivise, **non un login forte**; se diffusi, un altro soggetto potrebbe usarli. Sono necessari anche approvazione umana di ogni prestazione, un monitoraggio degli abusi e una procedura di revoca. Non rendere operativo il modulo senza collaudo.

Le funzionalità riservate **non sono disponibili**: spese, categorie, pensione, saldo Poste, approvazioni e liquidazioni richiederanno autenticazione e controlli server-side separati.

La dashboard dimostrativa non sarà mai usata come area autentificata. Nessun dato personale, sanitario o finanziario deve essere caricato in questo repository pubblico.

## Approvazioni di test

È disponibile un pannello amministrativo separato in `backend/AdminTest.gs` e `backend/Admin.html`, con una [guida di installazione](backend/ISTRUZIONI-APPROVAZIONI.md). Deve essere distribuito **solo per il proprietario** su un progetto Apps Script distinto da quello pubblico del personale. Non è ancora attivo.

## Stato

- [x] Pagina pubblica separata dalla dashboard dimostrativa
- [x] Sorgente del modulo e backend preparati
- [x] Validazioni e controllo orari sovrapposti nel codice
- [x] Procedura di inizializzazione privata dei codici personali
- [ ] Installazione Apps Script collegato a un foglio di test
- [ ] Test end-to-end degli invii
- [ ] Attivazione sul foglio definitivo
- [x] Codice del pannello approvazioni di test, separato dal modulo pubblico
- [ ] Deployment privato del pannello approvazioni di test
- [ ] Login e autorizzazioni per amministratore e Marianna
- [ ] Approvazioni, pagamenti, bilanci e dashboard reali
