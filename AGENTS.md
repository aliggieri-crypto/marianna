# Regole vincolanti del progetto Marianna

Approvate il 12 dicembre 2026. Si applicano a ogni intervento umano o assistito, a tutti i portali, all'archivio e alle automazioni. Una modifica richiesta non autorizza la rimozione o l'alterazione di funzionalità già approvate.

## 1. Baseline consolidata
- Prima di modificare, identificare commit, progetto Apps Script, versione attiva, configurazione, ambiente e comportamento già collaudato. Registrare le evidenze e distinguere ciò che è verificato da ciò che è solo atteso.
- Conservare backup verificati e un inventario delle funzionalità approvate, per ruolo. Non usare una versione storica come baseline solo perché il suo deployment è riuscito.
- Se emerge una regressione, confrontare con l'ultima baseline funzionale e recuperare i miglioramenti compatibili, senza cancellare interventi successivi.

## 2. Modifiche incrementali
- Limitare ogni diff alla richiesta approvata e alle dipendenze indispensabili; motivare queste ultime. Non sostituire interi file o progetti con sorgenti obsoleti.
- Preservare autenticazione, autorizzazioni, collegamenti personali, dati, manifest, configurazioni, calcoli, controlli delle scritture, interfacce e ottimizzazioni esistenti.
- Separare le modifiche estetiche da quelle funzionali; un errore estetico non deve impedire l'accesso. Non cambiare comportamenti non richiesti.

## 3. Test e criteri di accettazione
- Prima di ogni deployment eseguire controlli di sintassi su tutti gli script modificati, compreso Python/YAML delle automazioni, test unitari e test di regressione pertinenti.
- Verificare i percorsi reali dei ruoli amministratore, titolare e collaboratori: apertura, autorizzazione, navigazione, aggiornamento manuale, letture, scritture, invalidazione dei dati e gestione degli errori. Usare esclusivamente dati di prova per le scritture di collaudo.
- Preferire test funzionali e di integrazione a semplici verifiche testuali. Una spunta verde di GitHub non dimostra da sola il funzionamento del portale.
- Verificare che ogni funzionalità approvata rimanga disponibile; se manca un test indispensabile, dichiararlo e non qualificare il rilascio come collaudato.

## 4. Prestazioni e coerenza dei dati
- Misurare separatamente primo caricamento, ritorno a una sezione già visitata e aggiornamento esplicito, con condizioni comparabili prima/dopo.
- Conservare i dati durante la navigazione ove approvato; evitare richieste ridondanti. Verificare i ritorni immediati nelle regressioni pertinenti; la copertura degli intervalli di 1, 5, 15 e 30 minuti è richiesta per la baseline e per le modifiche pertinenti, distinguendo verifiche reali da verifiche a tempo virtuale secondo la sezione 11.
- Non introdurre dati obsoleti senza controlli: invalidare dopo scritture, cambi di identità/periodo, revoca o altre condizioni pertinenti; garantire aggiornamento manuale e verifiche server aggiornate prima delle operazioni sensibili.
- Una regressione significativa rispetto alla baseline approvata blocca la promozione. Non dichiarare miglioramenti di velocità non misurati.

## 5. Rilascio e ripristino
- Sviluppo e prove in DEV/TEST soltanto. Nessuna scrittura o pubblicazione in PROD senza esplicita autorizzazione del proprietario per quel rilascio.
- Verificare identità del progetto, versione attiva, sorgenti e backup prima di scrivere; pubblicare esclusivamente il commit verificato e ricontrollare versione e comportamento effettivi.
- Ripristinare selettivamente la modifica difettosa, conservando tutti gli altri miglioramenti approvati. In emergenza è ammesso tornare alla versione funzionante per ripristinare il servizio, documentando cosa manca e recuperandolo prima della promozione.
- Gestire limiti API con richieste cadenzate, backoff limitato, verifica dello stato prima di ritentare scritture; non ripetere alla cieca operazioni non idempotenti. In caso di stato ambiguo, interrompere le scritture e ispezionare.
- Dopo ogni procedura, verificare i log effettivi e fornire il collegamento diretto alla relativa esecuzione GitHub. Se in corso, chiedere «Verifica» solo a conclusione, sia verde sia rossa.

## 6. Metodo di lavoro e responsabilità
- Raggruppare gli interventi compatibili e automatizzare il collaudo; non richiedere ripetute autorizzazioni per passaggi DEV/TEST già approvati.
- Richiedere interventi manuali solo se inevitabili (credenziali, autorizzazioni o collaudo reale non automatizzabile); limitare il collaudo finale alle verifiche necessarie.
- Non promettere attività in background non avviate. Dichiarare chiaramente cosa è stato fatto, cosa è stato verificato, cosa resta aperto e quali regressioni sono emerse.
- Non caricare credenziali, token, dati personali, sanitari, finanziari o archivi reali nel repository pubblico; non interferire con altri progetti o account.
- Nessuna nuova funzionalità deve compromettere stabilità, sicurezza o prestazioni precedentemente approvate.

## Checklist obbligatoria di rilascio
- [ ] Baseline e ambito verificati.
- [ ] Diff incrementale e controlli di sicurezza preservati.
- [ ] Sintassi, test di regressione e integrazione pertinenti superati.
- [ ] Prestazioni confrontate e nessuna regressione significativa.
- [ ] Backup e piano di ripristino verificati.
- [ ] Deployment TEST e verifica effettiva del portale.
- [ ] Eventuali limiti e collaudi mancanti dichiarati.
- [ ] Autorizzazione esplicita separata prima di qualsiasi rilascio PROD.

Queste regole sono obbligatorie come procedura di lavoro; la loro applicazione tecnica automatica richiede controlli CI e test adeguati. Non sono una dichiarazione che tali controlli siano già tutti implementati.


## 7. Continuità tra conversazioni
- All'avvio di ogni nuova chat del progetto leggere AGENTS.md, STATO-PROGETTO.md, ARCHITETTURA.md e CHANGELOG.md nel ramo dev-ottimizzazione; confrontare lo stato con il branch head e le ultime esecuzioni GitHub Actions. Non chiedere all'utente di ricostruire informazioni reperibili dalle fonti autorizzate.
- Operare in modalità chat come preferito dal proprietario. Usare il connettore GitHub, Google Drive/Sheets in sola lettura salvo richiesta esplicita, e Playwright/Chromium in GitHub Actions per il collaudo grafico. Non proporre Work come prerequisito. Dichiarare i limiti reali degli strumenti disponibili; distinguere test con backend simulato da test autenticati sul servizio pubblicato.
- Prima del deployment esaminare le schermate prodotte dai test grafici quando cambia l'interfaccia. Non dichiarare di averle esaminate se non sono accessibili.
- Aggiornare STATO-PROGETTO.md dopo ogni intervento significativo o verifica conclusa (incluse evidenze, commit, versioni, limiti, prossima azione); aggiornare CHANGELOG.md dopo ciascun rilascio verificato e ARCHITETTURA.md quando varia l'architettura. Mantenere queste note prive di identificativi privati, credenziali e dati personali, sanitari o finanziari.
- Quando un nuovo turno inizia con 'Riprendiamo il lavoro', seguire questa procedura prima di proporre il prossimo passo. Non ripetere test già conclusi salvo regressione o cambi di baseline.

## 8. Collaudo con minimo intervento umano
- Preferire verifiche autonome tramite GitHub Actions e Playwright con dati sintetici, controlli delle versioni e riconciliazione Sheets; non chiedere screenshot ripetitivi per test automatizzabili.
- Per prove autenticate TEST usare soltanto identità legittime autorizzate. Non esportare cookie, storage state o screenshot live su GitHub. I collegamenti del solo TEST possono essere conservati nei segreti protetti dell'ambiente GitHub, con consenso specifico del proprietario, senza inserirli in chat, codice, log o artifact. Il runner locale è una riserva facoltativa, non il percorso ordinario. Seguire COLLAUDO-AUTENTICATO.md. Dichiarare eventuali login/MFA o controlli mancanti; non aggirare autenticazione. Nessun runner self-hosted con sessioni personali sul repository pubblico.

## 9. Indipendenza dal dispositivo del proprietario
- Vincolo approvato: sviluppo, rilasci e collaudi ordinari devono poter essere gestiti in chat da qualunque computer, con esecuzione remota. Non richiedere installazioni sul Mac, computer acceso, profili locali o runner self-hosted come prerequisito. Il runner locale esistente è sospeso, utilizzabile solo come riserva su richiesta esplicita.
- Per collaudo remoto autenticato non allargare accessi dei portali, non introdurre bypass o impersonazione e non usare sessioni personali esportate. Valutare ambiente di prova isolato con dati sintetici e identità dedicate; nessuna creazione di account, nuova autorizzazione, segreto o modifica di configurazione senza il relativo consenso. Separare verifica API, browser sintetico e autenticazione web effettiva. Se l'ultima non è disponibile, dichiarare il limite e raggruppare le verifiche indispensabili.

## 10. Sicurezza proporzionata e collaudo remoto delle collaboratrici
- Decisione del proprietario: evitare infrastrutture aggiuntive non necessarie; riusare i collegamenti esistenti del solo ambiente TEST (non PROD) per il collaudo remoto in sola lettura. Non rigenerare, revocare o cambiare i collegamenti attivi; non accedere a dati reali. Il proprietario inserisce direttamente i link nei segreti dell'ambiente marianna-dev, mai in chat. I link sono credenziali con i normali permessi del ruolo, non token tecnicamente read-only: limitare le operazioni del runner a consultazione e non pubblicare contenuti autenticati. Rimuovere i segreti quando non più necessari.
- Dopo configurazione confermata, avviare il workflow marianna-staff-live-read.yml con un aggiornamento non sensibile del file tools/staff-live-request.txt sul ramo dev-ottimizzazione. Non eseguire il job con link assenti o non conformi, non ripetere i test pubblici già superati in assenza di cambiamenti. Nessun indebolimento di autenticazione, separazione TEST/PROD o protezione delle credenziali.

## 11. Collaudi proporzionati alla modifica
- Direttiva approvata il 13 dicembre 2026: prima di ogni intervento classificare il rischio e scegliere il livello di collaudo adeguato; non imporre per ogni rilascio l'intero benchmark temporale della baseline. Motivare il livello scelto, elevandolo in caso di dubbio, dipendenze condivise o regressioni.
- Livello rapido (indicativamente 2–5 minuti): modifiche esclusivamente grafiche, testi e disposizione dei pulsanti; sintassi, regressioni pertinenti, verifica visiva e comportamento dei controlli interessati.
- Livello funzionale (indicativamente 5–15 minuti): nuove funzionalità, calcoli e gestione dei dati; test unitari, integrazione, regressioni dei flussi interessati, autorizzazioni e coerenza dei dati secondo il rischio. Se cambia la grafica, includere revisione visiva.
- Livello approfondito: modifiche a caricamento, cache, autenticazione, sessioni o prestazioni; aggiungere benchmark e controlli mirati di sicurezza, invalidazione e coerenza. Mantenere la copertura dei ritorni dopo 1, 5, 15 e 30 minuti, distinguendo tempo simulato da tempo reale. Per le sole regole temporali deterministiche lato client, usare preferibilmente un orologio virtuale controllato nei test unitari e Playwright, esercitando gli intervalli, i timer, le invalidazioni e le condizioni limite senza attendere il tempo di parete. Verificare che la simulazione sia rappresentativa e confrontare prima/dopo nelle stesse condizioni. Affiancare un breve smoke test con tempo reale; mantenere i benchmark reali completi per baseline, modifiche a sessioni/autenticazione, scadenze server, rete, sospensione browser, quote o altri comportamenti non riproducibili fedelmente, e in caso di regressioni non spiegate. Per le attese reali usare sessioni indipendenti in parallelo quando possibile; motivare e documentare le eccezioni. Non presentare una misura simulata come misura di latenza reale.
- Direttiva del proprietario del 13 dicembre 2026: minimizzare la durata complessiva dei collaudi senza ridurre copertura o sicurezza. Riutilizzare risultati per commit e dipendenze invariati, selezionare regressioni pertinenti, raggruppare test compatibili, eseguire controlli indipendenti in parallelo e validare prima le fixture con uno smoke test rapido per evitare lunghe esecuzioni inutili. Misurare i tempi effettivi e introdurre progressivamente la simulazione temporale; puntare a pochi minuti per i casi deterministici, senza promettere durate non misurate. Le durate sono obiettivi indicativi di pianificazione, non scadenze né criteri di superamento. Riutilizzare le evidenze della baseline invariata, ma ripetere i controlli quando cambiano le dipendenze o emergono regressioni. Nessun risparmio di tempo giustifica saltare un controllo indispensabile o ignorare un errore.
- Per qualsiasi promozione in PROD restano obbligatori backup verificato, piano di ripristino, test pertinenti superati, verifica effettiva del deployment e autorizzazione esplicita separata del proprietario. Il collaudo approfondito già in corso prosegue con la configurazione originaria; applicare il nuovo metodo ai prossimi interventi.

## 12. Portabilità e futura integrazione in Effinge
- Direttiva approvata il 13 dicembre 2026: sviluppare Marianna come modulo funzionale destinato a poter migrare in Effinge, mantenendo nel frattempo pienamente operativa l'architettura Google Apps Script/Sheets. La destinazione prevista è il backend PHP e database relazionale MySQL di Effinge, da verificare rispetto alla sua architettura effettiva al momento della migrazione. Non anticipare una riscrittura o introdurre complessità senza beneficio per il lavoro corrente.
- Per nuovi interventi separare, ove proporzionato, interfaccia, regole applicative, accesso ai dati e adattatori specifici Google (Sheets, Apps Script, Calendar, notifiche e autenticazione). Documentare contratti delle funzioni, struttura e significato dei dati, identificativi stabili, relazioni, stati, vincoli e regole economiche. Preferire formati interoperabili e rappresentazioni esplicite di date, fusi orari, importi e arrotondamenti. Non legare la logica di dominio a numeri di riga o identificativi tecnici del fornitore quando evitabile. Conservare test riproducibili con fixture sintetiche indipendenti dall'infrastruttura.
- Progettare anche il futuro calendario e la gestione turni secondo questi criteri, senza anticiparne lo sviluppo rispetto al primo rilascio PROD autorizzato. Mantenere separati turni programmati, prestazioni effettive e contabilità.
- Prima di una migrazione effettiva: verificare maturità, schema, capacità e autorizzazioni di Effinge; definire mappatura dei dati e dei ruoli, export/import ripetibile, integrità referenziale, riconciliazione di storico, prestazioni, pagamenti, saldi e registri, collaudo funzionale e di sicurezza in ambiente separato. Preservare identificativi e tracciabilità delle modifiche. Usare dati sintetici per prove iniziali, limitare accessi ai dati personali e sanitari, mantenere separazione dei moduli e ambienti; nessun dato riservato in repository, log o artifact.
- Pianificare prova di migrazione con Google ancora operativo, backup verificati, gestione del delta finale e passaggio controllato con possibilità di ripristino; evitare doppie scritture non riconciliate. Non dismettere l'ambiente Google prima della verifica della parità funzionale, dei dati e delle autorizzazioni. Qualsiasi trasferimento di dati reali, modifica a Effinge o passaggio in PROD richiede autorizzazione esplicita separata del proprietario. Questa direttiva non costituisce autorizzazione a migrare o modificare infrastrutture ora.

## 13. Parità funzionale DEV/TEST → PROD
- Prima di ogni promozione costruire e mantenere una matrice sintetica delle funzionalità e dei comportamenti approvati, per ruolo e sezione, collegati al commit, ai test e alle versioni effettivamente collaudate. Non considerare una suite verde o il semplice readback dei sorgenti prova di parità completa.
- Confrontare il candidato con la baseline DEV/TEST approvata, verificando ogni differenza introdotta dalla preparazione del rilascio; mantenere una lista esplicita e motivata delle sole differenze di ambiente ammesse (inclusi favicon, endpoint, identità, configurazione, protezioni e flag). Qualsiasi altra differenza funzionale richiede riconciliazione e test pertinenti prima della pubblicazione.
- Eseguire i medesimi test comportamentali applicabili sui sorgenti DEV/TEST e sul candidato esatto PROD; coprire tutte le sezioni interessate, non solo un campione, in particolare riuso dei dati, ritorni, aggiornamenti manuali e invalidazione. Conservare le evidenze già valide per dipendenze invariate, applicando la sezione 11 per non allungare inutilmente i test. Verificare anche la resa delle differenze ambientali previste. Dichiarare limiti del collaudo autenticato e funzionalità disabilitate; non presentarle come operative.
- Al termine confrontare versioni e comportamenti effettivamente pubblicati con la matrice di accettazione. Bloccare la chiusura del collaudo in presenza di discrepanze. Una funzionalità approvata ma non implementata o non verificata in DEV resta aperta, non va data per acquisita. Mantenere aggiornato l'inventario funzionale dopo ogni intervento approvato. Automatizzare progressivamente questi controlli come parte della semplificazione del rilascio, senza ripetere indiscriminatamente interi collaudi.

## Collegamenti diretti obbligatori per gli interventi del proprietario
- Ogni volta che si chiede al proprietario di aprire una pagina, un progetto Apps Script, un pannello, un documento, un foglio, una configurazione o un'esecuzione GitHub, fornire contestualmente il link diretto alla destinazione specifica, se noto e verificato; non limitarsi al nome o alla home page. Recuperare i collegamenti dalle fonti autorizzate già disponibili, anche nelle nuove chat. Se il link specifico non è disponibile, dichiararlo e fornire il collegamento più preciso verificabile. Non inventare URL né pubblicare identificativi privati o segreti nel repository. Distinguere chiaramente TEST e PROD.

## 14. Continuità operativa senza approvazioni intermedie
- Direttiva del proprietario, 15 dicembre 2026: raggruppare nello stesso intervento tutte le attività DEV compatibili e già autorizzate, includendo sviluppo, test, correzioni, verifiche e aggiornamenti documentali. Le fasi tecniche restano tracciate, ma non costituiscono richieste di conferma all'utente. Proseguire fino a un vero gate, a un blocco tecnico non risolvibile nel turno o al limite effettivo della sessione.
- Fermarsi solo per decisioni funzionali non ancora approvate, scritture/configurazioni TEST che richiedono consenso specifico, accessi o interventi manuali indispensabili, autorizzazione esplicita a PROD, o limiti effettivi degli strumenti. Non estendere un consenso precedente ad altre operazioni. Non ridurre verifiche e sicurezza per raggruppare attività. In caso di limite del turno salvare punto di ripresa e risultati accertati; non promettere lavoro autonomo dopo la risposta.


## 15. Sviluppo pragmatico per blocchi (16 dicembre 2026)
- Direttiva esplicitamente approvata dal proprietario: priorità a funzionalità utilizzabili e tempi complessivi, non alla perfezione delle infrastrutture. Accorpare sviluppo, controlli pertinenti e documentazione; evitare microcommit, nuove infrastrutture, prove ripetute e nuovi livelli di astrazione senza un rischio concreto non già coperto. Una suite per blocco, salvo correzioni o fallimenti che richiedono rivalidazione. Consultare solo le parti aggiornate dei documenti quando il contesto è già acquisito; salvare un punto di ripresa sintetico.
- Preferire le procedure native e di ripristino controllato già verificate a nuove automazioni di recovery generaliste. Un ripristino con intervento owner, se inevitabile e disponibile per la finestra, è accettabile quando il piano identifica esattamente baseline, backup, stati incerti, operazioni autorizzate, verifiche e condizioni di arresto. Non presentare il ripristino manuale come automatizzato o collaudato per scenari non provati. Non aggirare blocchi di strumenti, guardie esistenti, autorizzazioni, protezioni, o ripetere scritture ambigue.
- Per i turni, conservare le evidenze concluse e raggruppare il lavoro fino al prossimo gate reale; nessun ulteriore sviluppo di registri/anchor o diagnostica a baseline invariata senza difetto concreto. Inventario e candidato esatti, backup, ripristino praticabile e verificato, collaudo di sicurezza e dati, consenso specifico TEST e separato PROD restano obbligatori. La presente approvazione riguarda il metodo, non nuove mutazioni di ambiente, schema, permessi, credenziali o pubblicazioni.
