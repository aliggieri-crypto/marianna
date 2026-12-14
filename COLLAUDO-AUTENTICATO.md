# Collaudo autenticato — solo TEST

**Decisione vigente: percorso locale sospeso. Non configurare il Mac.** Le istruzioni locali sottostanti sono conservate esclusivamente come riserva, non come prossimo passo.

## Decisione vigente: configurazione una tantum dei collegamenti TEST
Il proprietario ha autorizzato il riuso dei collegamenti esistenti delle collaboratrici del solo ambiente TEST; la creazione di un clone isolato non è richiesta. Aprire https://github.com/aliggieri-crypto/marianna/settings/environments, selezionare marianna-dev e aggiungere due Environment secrets (non variables): MARIANNA_STAFF_A_TEST_LINK con il link completo TEST di Sara e MARIANNA_STAFF_B_TEST_LINK con il link completo TEST di Sonia. Non incollare i valori in chat, repository, variabili o screenshot. Non rigenerare i link e non usare quelli PROD. I link sono credenziali con i normali permessi del ruolo; il runner si limita a consultazione e non pubblica dati o immagini private. Dopo conferma del proprietario, aggiornare il file non sensibile tools/staff-live-request.txt sul ramo dev-ottimizzazione per attivare marianna-staff-live-read.yml. Il workflow valida i link contro il deployment TEST fissato e si blocca in caso di assenza o errore; non è necessario avviare di nuovo i test pubblici già conclusi. Nessun login Google automatizzato per admin/titolare. Non avviare prima della configurazione confermata. Rimuovere i segreti quando non più necessari.

## Percorso remoto prioritario
- GitHub Actions hosted: collaudo Chromium con fixture sintetiche, screenshot, verifica delle versioni pubblicate e delle modalità di accesso. Google Sheets: riconciliazione diretta in sola lettura. Nessuna dipendenza dal dispositivo.
- L'accesso OAuth ai progetti/deployment non costituisce accesso come utente alla web app. Google richiede un deployment API executable, un progetto Cloud standard condiviso e scope applicativi per scripts.run; i service account non sono supportati da tale API. Una prova RPC non equivale a una sessione browser. Fonti ufficiali: https://developers.google.com/apps-script/api/how-tos/execute e https://developers.google.com/apps-script/guides/web.
- Prima di progettare un login remoto, inventariare gli endpoint già disponibili e i vincoli di accesso senza cambiare configurazioni. Valutare un ambiente isolato con identità dedicate e dati sintetici, runner effimero e soli risultati non sensibili; approvare separatamente eventuali account e autorizzazioni. Non esportare sessioni personali, non indebolire MFA o autenticazione, non usare credenziali in chat o repository pubblico. Il collaudo autenticato remoto non è ancora operativo.

---

## Riserva locale (non attivare)

## Scopo e stato
Esecutore Playwright per Chrome sul Mac autorizzato. Non è un login cloud, non è un runner GitHub self-hosted e non trasferisce sessioni. La CI pubblica verifica sintassi e guardia degli URL con dati sintetici; il collaudo effettivo richiede l'esecuzione locale. Non usare dati o link PROD. Non usare un profilo Chrome personale già aperto: il programma crea profili separati dedicati al TEST. Google può richiedere nuovamente accesso o MFA oppure rifiutare l'accesso tramite browser automatizzato: non aggirare il blocco.

## Installazione una tantum
Da una copia locale aggiornata del ramo dev-ottimizzazione, con Python 3 e Chrome già installati:
```sh
python3 -m venv "$HOME/.marianna-test-venv"
"$HOME/.marianna-test-venv/bin/python" -m pip install playwright==1.51.0
"$HOME/.marianna-test-venv/bin/python" tools/live-test.py setup
```
Incollare esclusivamente gli indirizzi TEST nella richiesta locale non visibile, mai in chat, nel repository o negli argomenti da riga di comando. Accedere nel browser con l'account legittimo quando richiesto. Per le collaboratrici usare solo collegamenti personali TEST già autorizzati. Invio senza indirizzo permette di mantenere/saltare una configurazione. Il programma controlla l'impronta del deployment prima di aprirlo e il marcatore dell'interfaccia, inclusa l'identità delle collaboratrici. I profili sono distinti; non prova automaticamente il rifiuto di identità non autorizzate.

## Esecuzione
```sh
"$HOME/.marianna-test-venv/bin/python" tools/live-test.py run
```
Opzionale: aggiungere --role admin, --role personal, --role staff_a o --role staff_b. Tutte le sessioni devono essere valide; in caso di scadenza rieseguire setup per il ruolo necessario. Non inserire credenziali nel terminale. Nessuna automazione di login o MFA, nessuna condivisione di cookie.

Il risultato è stampato a terminale e salvato in ~/.marianna-test-browser/report.json. Contiene soltanto nomi tecnici dei controlli, esiti e tempi, non valori, URL, screenshot o contenuti delle pagine. È sufficiente condividere questo unico report in chat dopo l'esecuzione; non condividere links.json o profili. La sessione resta sul Mac, pertanto ChatGPT non può avviare direttamente il runner senza un ulteriore canale autorizzato. Non impostare un runner self-hosted sul repository pubblico per accedere a sessioni personali.

## Copertura
Amministratori: ricerca, rettifiche, ritorno e refresh. Titolare: home, novità, storico espandibile se presente, ritorno, refresh e lettura delle notifiche senza marcarle come lette. Collaboratrici: identità visibile, riepilogo, storico, ritorno e refresh. Controlli in sola lettura (a parte normali richieste e sessione browser), nessuna scrittura economica. Una notifica può essere assente: in tal caso la relativa verifica è esplicitamente non esercitata. Non sono incluse prove negative tra ruoli, scritture, verifica API delle versioni attive, riconciliazione economica indipendente o misure a 1/5/15/30 minuti. Tempi singoli iniziali, non un confronto prima/dopo.

Conservare il controllo GitHub delle versioni e il collaudo sintetico Chromium con screenshot, separati dal runner autenticato. Non archiviare screenshot live o dati privati su GitHub. Il report locale non sostituisce le verifiche di sicurezza server.

## Primo percorso remoto: collaboratrici
Il workflow marianna-staff-remote-test.yml verifica con Chromium hosted il gate reale TEST senza token e con token casuale non valido. La fase autenticata è separata, non avviata dai push, richiede autorizzazione esplicita e due segreti TEST dedicati, non ancora configurati. Questa modalità con credenziali dedicate rimane disattivata. Il nuovo percorso autorizzato, descritto all'inizio, riusa i collegamenti TEST esistenti in segreti protetti senza rigenerarli: il sorgente attuale conserva un solo digest per identità e la rigenerazione invalida il precedente. Nessun segreto in chat o repository; nessuno screenshot, trace o artifact autenticato. I risultati contengono solo esiti e tempi. La prova dell'identità UI non certifica l'isolamento dei dati tra ruoli; nessun test di scrittura incluso.

## Integrazione isolata automatica senza credenziali personali
Il workflow marianna-staff-isolated-auth.yml genera due collegamenti temporanei validi esclusivamente nel server effimero del runner. Usa codice effettivo delle verifiche token e delle funzioni di lettura prestazioni con archivio sintetico in memoria; journal/notifiche sostituiti da fixture. Esegue test Node di isolamento, revoca e guardie e Chromium con HTML reale. Screenshot solo sintetici. Nessuna configurazione utente richiesta. Non è login al deployment Apps Script e non risolve l'assenza di link dedicati live. Per quest'ultimo si applica ora il percorso autorizzato in apertura, con riuso dei link TEST in segreti protetti; il clone isolato rimane un'alternativa facoltativa.

## Estensione dopo il primo successo live staff
Il run 49107737445 ha verificato entrambi i ruoli, riepilogo, storico, ritorno, refresh e lista notifiche. Non riconfigurare i segreti. Il workflow marianna-staff-live-extended.yml, attivato con tools/staff-live-extended-request.txt, aggiunge altre viste, verifica campionaria di isolamento delle letture reali e ritorni dopo intervalli indipendenti 1/5/15/30 minuti; nessuna scrittura o screenshot autenticato. Se mancano record per una prova di ruolo, esito non esercitato, non successo. Il timeout di 75 minuti comprende le attese del runner, non una sessione del proprietario. Non attivare rilasci concorrenti. Per admin/titolare i token Google API non sostituiscono il login web: non usare segreti delle collaboratrici per altri ruoli, password o cookie personali; continuare verifiche sintetiche e dati finché manca un canale browser remoto legittimo.

## Consolidamento prove autenticate e unico controllo manuale iniziale — 14 dicembre 2026
Riesaminate evidenze live precedenti in STATO-PROGETTO: admin ricerca combinata e storico rettifiche, regolamento e singolo movimento riconciliato verificati dal proprietario; titolare home, registro operazioni e apertura da notifica verificati. Non ripetere questi percorsi già collaudati per la stessa baseline dei portali 81/74; distinguere ponte aggiornato 59 e configurazione corrente. Staff 35 già collaudato con letture e isolamento campionario. Nessun canale web autenticato Google disponibile da chat per admin/titolare, né URL /exec esatto recuperabile dalle fonti consultate; ricerca Drive dei progetti script senza risultati. Non esportare sessioni, non ampliare permessi, nessuna nuova configurazione. Prima prova manuale residua: portale amministratori TEST, sezione Budget, pulsante esatto «Aggiorna budget», confermare caricamento e assenza di errori, passaggio ad altra sezione e ritorno con dati visibili; non effettuare scritture, non condividere importi o screenshot. Utilizzare link TEST già salvato oppure Apps Script home e gestione deployment del progetto «Marianna – approvazioni TEST»; evitare PROD. Poi collaudo circoscritto titolare e riscontro email, senza richiedere nuove prove delle funzionalità già confermate. Evidenze precedenti non equivalgono a benchmark completo o accettazione globale. Nessun workflow o modifica applicativa, archivio, credenziale o PROD in questo turno.
