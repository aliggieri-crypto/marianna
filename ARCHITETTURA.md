# Architettura e strumenti

## Ambienti
DEV: ramo dev-ottimizzazione, sorgenti e test. TEST: progetti Apps Script e archivio Google Sheets separati per collaudo. PROD: ambiente operativo distinto, non modificabile senza autorizzazione esplicita. Verificare sempre identità e versione prima di scrivere.

## Mappa del codice (inventario dei sorgenti)
| Area | Sorgenti principali |
|---|---|
| Amministratori | backend/Admin.html, AdminTest.gs, PonteAdminClientTest.gs |
| Portale titolare | backend/PonteMarianna.html, PonteIdentitaMariannaTest.gs, MariannaPortalTest.gs, MariannaTurniTest.gs |
| Collaboratrici | backend/AreaPersonale.html, Prestazioni.gs, NotificheAssistentiTest.gs |
| Ponte e archivio | backend/PonteArchivioPrivatoTest.gs, ArchivioAdminMultiTest.gs, ArchivioCorrezioniPrestazioniTest.gs |
| Prestazioni e rettifiche | backend/CorrezioniPrestazioniTest.gs, FlussoCorrezioniPrestazioniTest.gs, RettificheSaldateTest.gs, PagamentiCentraliPonteTest.gs, ReportPrestazioniPonteTest.gs |
| Economia | backend/EconomiaTest.gs, BudgetMensilePonteTest.gs, QuadroEconomicoTest.gs, LiquiditaTest.gs, RiconciliazioneTest.gs |
| Notifiche | backend/NotificheComuniTest.gs, NotifichePonteTest.gs |
| Test | tests/*.test.cjs; .github/workflows/ |

La tabella è una mappa dei file presenti, non un inventario certificato dei moduli inclusi in ogni deployment. Consultare i workflow e le guide backend/ISTRUZIONI-*.md e backend/PROGETTO-*.md per i dettagli e verificare la configurazione effettiva.

## Strumenti di lavoro in chat
- GitHub: leggere branch, sorgenti, log, commit, workflow; verificare diff e risultati.
- GitHub Actions: eseguire test automatici Node e workflow Playwright/Chromium, usando soltanto dati sintetici per screenshot e artifact. Il workflow marianna-admin-browser-test.yml isola il backend simulato; non equivale a login reale.
- Google Drive/Sheets: cercare nell'account personale l'archivio TEST e il backup relativo; verificare il titolo, l'ambiente e la struttura prima di leggere. Non inserire URL o ID dei fogli privati nel repository pubblico. L'archivio contiene tra gli altri Prestazioni, Pagamenti, Audit, Registro correzioni prestazioni, Monte ore assistenti e registri economici.
- Apps Script: procedure di rilascio attraverso workflow dedicati e segreti dell'ambiente GitHub, mai estrarre o pubblicare credenziali.
- I test autenticati live richiedono un canale autorizzato effettivamente disponibile; non aggirare l'autenticazione. Dichiarare le verifiche mancanti.

## Documentazione
AGENTS.md è la procedura vincolante; STATO-PROGETTO.md è la baseline corrente; CHANGELOG.md è la cronologia verificata. README.md contiene anche informazioni storiche di avvio e non è una fonte affidabile per le versioni attive.

## Collaudo autenticato locale (predisposto)
Playwright su Chrome con profili dedicati e separati sul dispositivo del proprietario, senza trasferimento delle sessioni a GitHub Actions. tools/live-test.py verifica l'impronta del deployment TEST prima di navigare, usa marcatori del ruolo e genera un report locale sintetico senza dati delle pagine. La CI pubblica verifica soltanto sintassi e guardie URL; setup e collaudo live ancora da eseguire. Vedere COLLAUDO-AUTENTICATO.md. Nessun nuovo endpoint, ruolo o bypass di autenticazione; il runner non è raggiungibile direttamente dalla chat. Nessun cambiamento architetturale dei portali.

## Vincolo di collaudo remoto
Il runner locale descritto sopra è sospeso come percorso ordinario: nessuna configurazione Mac. Priorità a GitHub Actions hosted per test, screenshot sintetici, integrità dei deployment e diagnostica accessi; Google Sheets con connettore in sola lettura. Il workflow smoke aggiornato inventaria modalità web e numero di deployment API executable senza invocare funzioni. L'eventuale accesso remoto autenticato richiede identità dedicate, autorizzazioni minime e ambiente isolato con soli dati sintetici. Nessun nuovo endpoint o meccanismo di autenticazione attivato. Consultare COLLAUDO-AUTENTICATO.md per i limiti e le decisioni.

Il workflow marianna-staff-remote-test.yml separa i gate pubblici del portale collaboratrici dalle prove con token dedicati: queste ultime sono disattivate per default, richiedono consenso e configurazione sicura e non pubblicano screenshot o dati. L'attuale schema dei collegamenti ha un unico digest per identità; non rigenerare quelli esistenti per il collaudo. Nessun cambiamento ai portali.

Integrazione staff isolata: runner hosted effimero, VM Node del sorgente reale Prestazioni.gs con servizi Google sostituiti da fixture in memoria e token casuali temporanei; server locale al runner con RPC read-only e HTML reale verificato in Chromium. Nessun accesso al deployment o al foglio, nessun segreto persistente. Le fixture journal/notifiche non certificano la logica live. Distinguere il test integrato isolato dal gate del servizio reale e dal futuro collaudo autenticato del deployment.

### Decisione vigente per collaudo staff live
Riuso autorizzato dei due collegamenti TEST correnti in segreti dell'ambiente marianna-dev, non in codice o log. Il workflow marianna-staff-live-read.yml si attiva solo con modifica del file di richiesta non sensibile tools/staff-live-request.txt sul ramo dev-ottimizzazione, verifica il deployment fissato e passa i token al runner esistente. Nessun nuovo endpoint, progetto o modifica ai collegamenti; credenziali con normali permessi di ruolo, esecuzione limitata a consultazione, nessun artifact autenticato. Segreti configurati dal proprietario e primo collaudo reale riuscito (49107737445). L'alternativa clone isolato è sospesa. Per amministratori/titolare restano i vincoli del login Google.

Estensione live staff: workflow marianna-staff-live-extended.yml usa due sessioni effimere separate e i segreti TEST già approvati, esclusivamente letture e navigazione, verifica campionaria accesso a prestazioni proprie/altrui e misure dopo inattività; nessun artifact o log di dati privati. Attivazione con file di richiesta distinto. Per i portali Google USER_ACCESSING resta necessario un canale autorizzato di sessione web; nessun nuovo endpoint o bypass introdotto.

## Evoluzione prevista: integrazione in Effinge
L'architettura corrente rimane Google Apps Script/Sheets. Obiettivo futuro approvato: ospitare il modulo Marianna nell'infrastruttura Effinge, con interfacce adattate, backend PHP e database MySQL previsti, compatibilmente con l'architettura Effinge al momento del progetto. Separare progressivamente logica di dominio, servizi di accesso ai dati, autorizzazioni e adattatori specifici del fornitore, nei limiti degli interventi approvati. Conservare modello dati, contratti, test, storico e regole economiche come base portabile; le API Google andranno sostituite o integrate, non semplicemente copiate. Prevedere ambiente di migrazione separato, mapping e riconciliazione integrale, protezione dei dati per modulo e ruolo, backup, delta finale e ripristino. Nessuna modifica tecnica o trasferimento dati autorizzato da questa decisione; applicare AGENTS.md sezione 12. Il calendario è ancora una proposta differita dopo il primo rilascio PROD.

## Manutenzione automatizzata delle notifiche (sviluppo DEV, 14 dicembre 2026)
Il gate in ManutenzioneNotificheTest.gs usa stato persistente unico sotto ScriptLock per pausa e marker esecuzione attiva, che rimane fino al termine dell'intero invio e registrazione. Il trigger conserva il proprio handler per ambiente; nessun invio nuovo durante pausa, attesa esplicita di quiescenza. Scadenza o stato incerto bloccano, non riattivano automaticamente. ControlloManutenzioneTest.gs introduce in DEV un canale dedicato sul dispatcher TEST, limitato a status/pause/resume, con HMAC di servizio distinto, finestra temporale, anti-replay persistente e risposta firmata; non modifica gli accessi ordinari e resta disabilitato senza chiave dedicata. tools/notification-maintenance.py è coordinatore Python con trasporto e gate di verifica iniettati, non ancora collegato a rete/runner live. Il futuro rilascio deve garantire che HEAD precedente e successivo rispettino identico stato/handler e che ogni scrittura sia condizionata alla quiescenza con checkpoint privato; nessun nuovo scope, configurazione o pubblicazione già effettuati. Resta necessario collaudo TEST reale e consenso per configurazione e bootstrap PROD. Le notifiche operative rimangono inalterate.

## Motore incrementale riutilizzabile (DEV, 14 dicembre 2026)
Il nuovo core tools/incremental-release-core.py separa il piano di patch per ruolo/unità dal trasporto, dalla clearance e dal journal. Verifica baseline/ambito/manifests e mantiene controlli freschi prima delle scritture, checkpoint, backup nativi e readback. L'adapter ottimizzato memorizza per istanza/run soltanto sorgenti di versioni native immutabili, mai editor o puntatori; il candidato appena creato è riletto. Confronto sintetico sul precedente hotfix: 265 → 196 GET Apps Script, 9 mutazioni e 15 checkpoint invariati. Nessun entrypoint live ancora collegato; richiede autorizzazione effettiva, piano esatto, gate di manutenzione e registro persistente. Le differenze HEAD non riconciliate richiedono piano specifico. Nessuna modifica alle pubblicazioni operative.

## Collaudi deterministici del tempo (DEV)
Il workflow `.github/workflows/marianna-session-virtual-clock.yml` esegue soltanto su `dev-ottimizzazione` e con runner GitHub hosted i test Node delle sessioni e `tools/session-virtual-clock.py` in Chromium tramite Playwright. Il test estrae direttamente le funzioni di riuso dal codice HTML DEV dei portali amministratore, titolare e collaboratrici e del diario della pressione, isolandole con un contesto sintetico. `page.clock.install` e `fast_forward` controllano le transizioni deterministiche a 1, 5, 15 e 30 minuti, l'invalidazione e le condizioni limite, senza attese reali; uno smoke timer reale resta separato. Non effettua chiamate Google, login, scritture, installazioni o modifiche ai deployment. Copertura virtuale e test Node non sostituiscono le verifiche di scadenza server, autenticazione, sessioni effettive e benchmark live in TEST. Primo run verificato: [49268625341](https://github.com/aliggieri-crypto/marianna/actions/runs/49268625341), 15/15 Node e 5 scenari Chromium superati; durata Chromium 10,993 secondi misurata sul runner, non latenza del portale.

## Registro dedicato dei rilasci TEST (DEV)
Il componente tools/test-release-journal.py implementa un registro documentale separato, destinato a un solo rilascio TEST e collegato all'integrazione del controller e del motore incrementale. Il trasporto è iniettato e non connesso a un servizio reale. Le prove del protocollo documentale e di integrazione sono sintetiche: run 49275732553, 8/8 test; precedente integrazione sintetica 49269590878, 25/25 test. Il collegamento effettivo e il collaudo nel servizio TEST restano da completare con configurazione autorizzata. Nessuna modifica al registro PROD o alle pubblicazioni operative.

## Inventario preliminare di parità (DEV)
Il workflow marianna-parity-source-inventory.yml esegue un confronto in sola lettura dei blob Git DEV e del candidato storico, rilevando unità differenti e non mappate in entrambe le direzioni. Non certifica la parità funzionale o quella delle versioni pubblicate. Run 49276361198: 5/5 test, 14 unità identiche e 29 punti aperti. Il file parity-functional-matrix.json è l'indice iniziale per ruolo e automazioni; tutte le righe sono aperte e i riferimenti alle suite non costituiscono attestazione di copertura. Nessuna promozione o modifica live.

## Revisione delle differenze e suite comune (DEV)
`parity-source-review.json` classifica i 29 punti aperti rispetto ai blob del commit hotfix di riferimento 9589f37b6990cd649cdd20a173b5f44bf6875485. `tools/parity-review-check.py` verifica completezza del registro e deriva dei blob; non consente di attribuire approvazioni non verificate. Esegue la stessa suite di sessione su copie temporanee dei sorgenti Git dei tre portali, senza rete applicativa. Run 49277213357: 4/4 controlli inventario, 15/15 DEV e 15/15 riferimento hotfix. Evidenze collegate alla matrice, stato NOT_CERTIFIED e tutte le differenze ancora OPEN. Nessuna modifica dei portali o deployment; la parità live e la riconciliazione funzionale completa restano da verificare.

## Adattatore vincolato TEST (DEV)
`tools/test-release-bound-transport.py` collega il core incrementale e l'integrazione manutenzione al trasporto Apps Script e al protocollo Docs. Sottoclasse separata dall'adattatore originale, pin deployment TEST, contenuto candidato esatto, scope, gate di checkpoint e autorizzazione, tentativo singolo per mutazione. Trasporto documentale a destinazione dedicata con append vincolato a revisione; recupero non automatizzato. Run 49279644615: 17/17 test su servizi sintetici, inclusi 11 checkpoint e tre mutazioni simulate. Nessun entrypoint live autorizzato, nessuna nuova configurazione, bootstrap e PROD invariati. Occorrono clearance indipendente, candidato e baseline effettivi, guardia installata e verificata, documento privato e credenziali autorizzate, oltre alla riconciliazione HEAD prima del core incrementale.

## Contratto di autorizzazione TEST (DEV)
`tools/test-release-clearance.py` lega la composizione incrementale a una fonte privata indipendente, con candidato esatto, singola esecuzione, impronta registro, baseline, metadati, ambito e riferimenti verificabili. Rifiuta HEAD divergente e variazioni dei moduli di manutenzione durante il rilascio protetto. Run 49280254942: 9/9 su fixture dopo correzione dell'orologio simulato. `RILASCIO-COORDINATO-TEST.md` descrive la sequenza bootstrap, configurazione autorizzata, riconciliazione, rilascio e accettazione. Lettore privato, materializzatore e verificatori reali ancora da predisporre; non è un entrypoint live. Nessuna configurazione o deployment modificati.

## Materializzatore e riconciliazione TEST (DEV)
`tools/test-release-materializer.py` applica esclusivamente patch esplicite da commit e blob Git verificati su snapshot TEST coerenti, conservando manifest e unità native non modificate. Verifica digest baseline e candidato, identità, scope e mappatura dei sorgenti. La riconciliazione del bootstrap controlla i tre delta HEAD e la conservazione dei backup senza pubblicarli né esportare sorgenti. Run 49280872287: 8/8 test con Git reale e snapshot sintetici. HEAD divergente rimane bloccante; nessuna decisione sulle tre differenze non mappate, nessun candidato effettivo o entrypoint live autorizzato.
