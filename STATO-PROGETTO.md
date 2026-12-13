# Stato operativo — 13 dicembre 2026

## Baseline verificata
Ramo: dev-ottimizzazione. Ultimo commit di rilascio: 521efe41841f5b02c04c0014e337c974104e84d8.
[Rilascio TEST](https://github.com/aliggieri-crypto/marianna/actions/runs/49098406433): completato con successo alle 11:33 CET. Log verificati: 97 test passati, 0 falliti, 0 saltati.

| Componente | Versione TEST | Evidenza |
|---|---|---|
| Amministratori | 81 | Readback stabile del rilascio |
| Portale titolare | 72 | Readback stabile del rilascio |
| Collaboratrici | 35 | Versione precedente riportata; non modificata dal rilascio |
| Ponte archivio | 55 | Versione precedente riportata; non modificata dal rilascio |

Backup nativi dei due portali: 80 e 71. Il workflow conferma che archivio, ponte, portale collaboratrici, proprietà e PROD non sono stati modificati.

## Funzionalità dell'ultimo rilascio
Ricerca per collaboratrice, data, stato e note; ordinamento e paginazione; grafica e terminologia delle rettifiche; errori contestuali; aggiornamento dello storico dopo salvataggio; registro operazioni del titolare e collegamento dalla notifica. Il collaudo grafico precedente è stato riferito come superato con 15 screenshot a tre risoluzioni. Workflow: .github/workflows/marianna-admin-browser-test.yml (Chromium, backend sintetico isolato). Non equivale a prova autenticata live.

## Controlli sui dati
Accesso in sola lettura a Google Sheets TEST tramite il connettore personale verificato. Esaminati i registri effettivi di prestazioni, pagamenti, correzioni e audit: annullamento della prestazione fittizia, conservazione della riga originaria di una prestazione saldata, rettifica positiva e regolamento separato registrati coerentemente. Le operazioni sono antecedenti all'ultimo rilascio; non certificano la nuova interfaccia. Nessun dato modificato durante questa verifica.

## Da completare (in ordine)
1. Verifiche economiche sui portali TEST effettivi: riconciliazione di ore, importi, movimenti, rettifiche e saldi con archivio, senza doppio conteggio.
2. Verifiche live delle autorizzazioni per i tre ruoli e dei percorsi di ricerca, storico e notifiche.
3. Misurazione comparabile dei tempi di primo caricamento, ritorno alle sezioni e aggiornamento manuale, secondo AGENTS.md.
4. Registrare risultati e impedimenti; nessuna promozione PROD senza autorizzazione esplicita.

## Ripresa operativa
Restare in chat. Usare GitHub e Google Sheets; Playwright/Chromium via GitHub Actions per test grafici isolati. La disponibilità di una sessione autenticata live non è stata dimostrata nella nuova chat. Ispezionare workflow e autorizzazioni prima di progettare eventuali controlli aggiuntivi, senza esporre segreti. Non ripetere il rilascio o i test già verificati senza motivo. Leggere AGENTS.md prima di operare.

## Verifica successiva al rilascio
Predisposto workflow post-release TEST in sola lettura (marianna-usability-postrelease-smoke.yml): verifica titolo, identità, versioni e sorgenti dei quattro progetti, confronto delle HTML candidate con il rilascio verificato, raggiungibilità anonima e rifiuto della richiesta non firmata al ponte. Non pubblica e non usa sessioni personali. Tempi HTTP anonimi non equivalgono a prestazioni dei portali autenticati. Esito da leggere nelle Actions del commit; non qualificare il collaudo come completato.

Controllo aggiuntivo in sola lettura dei registri TEST: nessun duplicato degli identificativi nelle righe esaminate; relazione univoca tra prestazione originaria, pagamento, rettifica e regolamento; corrispondenza del pagamento originario e importo della rettifica; audit univoco del regolamento; prestazione annullata senza saldo. Nessuna anomalia osservata nelle verifiche mirate. Non equivale alla riconciliazione completa delle viste economiche pubblicate.

Esecuzione post-release: https://github.com/aliggieri-crypto/marianna/actions/runs/49099920973 — in corso al momento della registrazione; leggere esito e log prima di procedere. Commit del workflow: ffbdc4f681baa3aa9751c0df5eecc04dcdf47c16. Nessun deployment richiesto.

Esito esecuzione 49099920973: fallita sul controllo del sorgente editor del ponte centrale, dopo verifica iniziale della versione 55 e del sorgente pubblicato. Recuperato il log della precedente preparazione del helper di attivazione, riuscita: https://github.com/aliggieri-crypto/marianna/actions/runs/49013914630 (backup nativo 57, editor modificato senza deployment). Aggiornata l'impronta attesa dell'editor sulla base di quel log, preservando tutti i controlli di integrità; aggiunta distinzione diagnostica tra mismatch pubblicato e editor. Nuova esecuzione necessaria per confermare l'ipotesi. Nessun aggiornamento del servizio o dell'archivio.

Esito esecuzione https://github.com/aliggieri-crypto/marianna/actions/runs/49100146645: verificati ponte 55, amministratori 81, titolare 72, sorgenti e protezioni anonime; ponte rifiuta richiesta non firmata. Verificata anche versione pubblicata collaboratrici 35 e impronta iniziale, ma divergenza editor ha fermato il controllo prima della prova HTTP. Recuperato log riuscito del helper runtime del 12 dicembre (https://github.com/aliggieri-crypto/marianna/actions/runs/49013136786), che conferma backup nativo 36 e impronta editor aggiornata del portale collaboratrici, senza pubblicazione. Corretto esclusivamente il riferimento editor nel workflow; impronta pubblicata e vincoli di sicurezza invariati. Nuova esecuzione necessaria per conferma. Nessuna modifica Apps Script o archivio.

## Esito definitivo smoke post-release — 13 dicembre 2026, 11:50 CET
Esecuzione https://github.com/aliggieri-crypto/marianna/actions/runs/49100333861, job 151036751278: successo. Verificate versioni pubblicate e impronte sorgenti/editor di tutti e quattro i progetti TEST: ponte 55, amministratori 81, titolare 72, collaboratrici 35. Rifiuto richiesta non firmata al ponte, protezione anonima dei due portali riservati, raggiungibilità shell pubblica collaboratrici. Tempi HTTP anonimi singoli: amministratori 352 ms, titolare 440 ms, collaboratrici 905 ms, ponte GET 1276 ms e POST non firmato 1255 ms. Non sono misure di navigazione autenticata né confronto prestazionale prima/dopo. Risolti i due mismatch dei riferimenti editor del workflow mediante evidenze dei log dei precedenti helper; nessuna modifica a sorgenti Apps Script, archivio o deployment. Restano aperti collaudo autenticato per ruolo, riconciliazione delle viste economiche e misure dei percorsi interni secondo AGENTS.md. Nessuna promozione PROD.

## Riconciliazione pagamenti e preparazione collaudo autenticato
Riconciliati in sola lettura i registri TEST Prestazioni, Pagamenti, Dettaglio saldi e Registro correzioni prestazioni: tutte le prestazioni saldate esaminate hanno un dettaglio univoco, ogni dettaglio è associato a un pagamento univoco, importi di dettaglio e storico concordano per ogni pagamento e nel totale; nessuna anomalia rilevata. Il regolamento della rettifica resta separato dai saldi storici secondo il codice. Riesaminati i test esistenti: separazione ruoli, isolamento per collaboratrice, revoca token, anteprima senza scritture, storici e rettifiche sono già coperti da test automatici. Non ripeterli senza regressione. Il collaudo live richiede la sessione legittima del ruolo; il connettore Sheets e i token di progetto/deployment non costituiscono sessioni utente. Non ripetere smoke anonimo o staging helper già completati. Prossimo passo: confronto in sola lettura della ricerca, storico e report del caso fittizio di rettifica con le righe TEST, partendo dal portale amministratori, quindi titolare e collaboratrici. Misurare navigazione e refresh in sessione effettiva; nessuna scrittura o modifica a PROD.

## Anomalia segnalata nel collaudo autenticato — ricerca prestazioni
Il proprietario riferisce che «Cerca prestazioni» non compare nell'interfaccia amministratori. La ricerca combinata era un requisito dell'ultimo rilascio, non una nuova funzionalità. Verificato che backend/Admin.html contiene sia il pulsante in testa alla sezione Prestazioni sia il riquadro di ricerca, e che il blob coincide con quello candidato e pubblicato v81 nei log del rilascio 49098406433 e nello smoke riuscito 49100333861. Questo non dimostra che la sessione del proprietario mostri effettivamente quella versione. Anomalia aperta; non dichiarare collaudata la ricerca live. Prima di ulteriori modifiche identificare ambiente/sessione effettivi e verificare la schermata dopo ricarica completa; se persiste, indagare routing e visibilità. Non ripubblicare alla cieca. Nessun dato, codice applicativo o deployment modificato.

Screenshot del collaudo autenticato: la sezione Prestazioni mostra la vecchia struttura (filtro Mostra e Aggiorna elenco prima di Prestazioni registrate), senza ricerca combinata né pulsante di salto. Identificativo del deployment visibile confrontato localmente mediante SHA-256 con il fingerprint TEST amministratori del workflow: coincide. Non archiviare screenshot o URL nel repository. Discrepanza confermata sul deployment corretto; causa non ancora accertata. Verificare nuova scheda/sessione e URL con parametro innocuo per escludere una pagina già caricata o cache prima di indagare ulteriore routing/rendering Apps Script. Bloccata promozione finché non risolta. Nessuna modifica applicativa.

Successivo screenshot autenticato dopo navigazione con parametro innocuo: il riquadro Cerca prestazioni è presente con tutti i sei campi, pulsanti e contatore (risultati iniziali coincidenti con l'archivio). Anomalia di visualizzazione non più riprodotta; probabile pagina precedente mantenuta nella sessione, causa tecnica esatta non dimostrata. Nessun nuovo deployment necessario. Da verificare il comportamento dei filtri combinati, lo storico e i dati risultanti; promozione PROD ancora non autorizzata. Non archiviare screenshot o URL privati.

Collaudo autenticato amministratori: screenshot successivo conferma ricerca combinata per collaboratrice e intervallo di date, due risultati coerenti con le righe TEST attese. Visibili stato annullato ed esclusione dai conteggi, pagamento storico conservato, blocco modifica diretta della prestazione saldata e pulsanti storico. Verifica funzionale dei filtri combinati superata; ricerca nelle note, ordinamento, paginazione e storico aperto non ancora verificati live. Prossimo controllo: aprire storico della prestazione saldata e confrontare rettifica e regolamento con registro. Nessun dato o screenshot privato inserito nel repository, nessun deployment.

Collaudo autenticato amministratori: screenshot della finestra Storico correzioni conferma caricamento riuscito, distinzione tra prestazione attuale rettificata e registrazione storica, autore, data/ora, motivazione e confronto prima/dopo coerenti con il registro TEST. Il regolamento economico non compare nella finestra mostrata; verificare separatamente nella sezione Rettifiche prima di concludere il collaudo economico. Nessuna nuova operazione sui dati, nessun deployment.

Collaudo autenticato amministratori: schermata Rettifiche delle prestazioni saldate coerente con il registro TEST; rettifica conclusa, nessuna pendenza da corrispondere o recuperare, differenza pagata, modalità, data, motivazione e riferimento del regolamento visibili. Superata la verifica della rappresentazione della rettifica e del regolamento nella sezione dedicata. Da verificare l'unicità del movimento nella vista Movimenti e riconciliazione. Nessuna modifica applicativa, nessun dato o screenshot privato pubblicato.

Collaudo autenticato amministratori: schermata Movimenti e riconciliazione mostra l'uscita relativa al regolamento della rettifica, con descrizione, data e importo coerenti con il registro TEST. Nessun duplicato visibile nella porzione mostrata; verificare l'intera giornata con filtro temporale ristretto prima di certificare l'unicità nella vista. Nessuna scrittura o riconciliazione effettuata; nessun deployment.

Il proprietario conferma che, restringendo la vista Movimenti e riconciliazione alla giornata e alla disponibilità del regolamento di prova, appare un solo movimento. Verifica live dell'unicità del movimento della rettifica superata sulla base della conferma del proprietario, coerente con screenshot precedente e riconciliazione Sheets. Completato il percorso di consultazione amministratori per il caso di rettifica già regolata. Restano da verificare le altre viste economiche, i ruoli titolare e collaboratrici e le prestazioni della navigazione autenticata. Nessuna modifica applicativa, nessun deployment.
