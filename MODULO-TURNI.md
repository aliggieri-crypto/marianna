# Modulo calendario e turni — proposta funzionale v0.2

Stato: BOZZA DA APPROVARE (v0.2, requisiti integrativi richiesti il 14 dicembre 2026).
Riferimenti: AGENTS.md §§ 2–5, 11–13; STATO-PROGETTO.md, decisione del 13 dicembre sul calendario. Il primo rilascio PROD è avvenuto; parità funzionale integrale e attivazione live del nuovo percorso incrementale rimangono aperte. Questa bozza non li considera conclusi e non autorizza modifiche ai portali, agli archivi o ai calendari reali.

## 1. Obiettivi e confini
- Modulo autonomo di pianificazione, con calendario settimanale e mensile e vista per collaboratrice.
- Raccolta disponibilità per intervalli di giorni o giornata singola, con una o più fasce orarie.
- Proposta, risposta, conferma, modifica, sostituzione e annullamento dei turni; storico e notifiche.
- Distinzione inderogabile fra disponibilità, turno programmato, prestazione effettiva e contabilità. Nessun importo dovuto o prestazione creata automaticamente per un turno previsto.
- L'omonimo prototipo backend/MariannaTurniTest.gs tratta prestazioni e liquidazioni, non pianificazione: non riusarlo come implementazione del calendario e non installarlo nei portali attuali.
- Architettura corrente Apps Script/Sheets; logica di dominio indipendente dai servizi Google per futura migrazione verso Effinge. Nessun intervento su Effinge.

## 2. Flusso proposto
1. Amministratore o titolare apre una richiesta per periodo e destinatari, con scadenza facoltativa.
2. Ogni collaboratrice risponde con fasce disponibili, non disponibilità esplicita, oppure lascia la richiesta in attesa. Una mancata risposta non equivale a indisponibilità.
3. Amministratore o titolare visualizza le risposte e prepara una proposta. La verifica di sovrapposizione è applicata sul server, non soltanto nell'interfaccia.
4. La destinataria accetta, rifiuta o chiede una variazione. Solo conferma esplicita del gestore rende il turno definitivo. Questi passaggi sono una proposta da approvare; nessun consenso implicito.
5. Le modifiche a un turno confermato mantengono lo storico; un cambio sostanziale di assegnazione/data/orari richiede nuova accettazione. La sostituzione non trasferisce il consenso precedente. Annullamenti e variazioni producono notifiche tracciabili.
6. Dopo l'attività la collaboratrice conferma la conclusione e gli orari effettivi: su richiesta del proprietario, questa azione deve generare la prestazione attraverso il flusso esistente, una sola volta e senza approvazione o liquidazione automatica. Vedere § 8.

## 3. Visibilità e autorizzazioni proposte
| Operazione | Amministratore | Titolare | Collaboratrice |
|---|---|---|---|
| Calendario complessivo | Sì | Sì | No |
| Richieste disponibilità e proposte | Gestisce | Gestisce | Riceve le proprie |
| Risposte | Consulta | Consulta | Modifica solo le proprie secondo lo stato |
| Conferma/variazione/annullamento | Sì | Sì | Risponde o richiede variazioni sui propri turni |
| Dati altrui, storico gestionale | Secondo permessi attuali | Secondo permessi attuali | No |
I ruoli effettivi saranno derivati dalle identità già autenticate lato server, mai da ruolo o ID forniti dal browser. I permessi esistenti di prestazioni e contabilità restano invariati. Eventuali ulteriori limiti di visibilità vanno approvati.

## 4. Modello logico preliminare
Tre archivi logici proposti (implementazione fisica da definire, nessuna scheda creata):
- Disponibilità: richieste, destinatari, periodo, scadenza, stato della risposta, fasce, revisioni. Relazione uno-a-molti richiesta/destinatari/fasce; valutare schede normalizzate distinte per non concentrare record eterogenei.
- Turni programmati: ID stabile, ID persona, data e orario di inizio/fine, stato, revisione, riferimento richiesta facoltativo, riferimento sostituzione facoltativo, metadati creazione/aggiornamento. Collegamento univoco a prestazione effettiva alla timbratura conclusiva confermata, tramite il flusso esistente (§ 8).
- Registro variazioni: ID evento, entità/ID, revisione, operazione, attore autenticato, timestamp UTC, stato precedente/successivo, esito notifica o riferimento ad evento notificabile, senza duplicare dati riservati inutilmente.
Intervalli locali in Europe/Rome con date ISO, gestione esplicita cambio giorno e ora legale; durata in minuti interi. Nessun indice di riga come identificativo. Stime economiche eventuali in centesimi e separate dalla contabilità.

## 5. Stati e vincoli da approvare
Richiesta: aperta, chiusa, annullata. Risposta: in attesa, disponibile, non disponibile; fasce distinte, niente intervalli vuoti o invertiti. Turno: bozza, proposto, accettato, rifiutato, modifica richiesta, confermato, annullato. Proposta e conferma distinte; accettazione associata alla revisione esatta. Turni attivi della stessa persona non sovrapposti; fasce adiacenti ammesse. Copertura mancante e assegnazioni fuori disponibilità da evidenziare; regole di blocco/deroga e necessità di più persone contemporaneamente da definire prima di implementarle. Per la prima fase non assumere ricorrenze, turni notturni o sincronizzazione bidirezionale.
Controlli lato server, revisione attesa per evitare modifiche concorrenti, ID richiesta idempotente, lock sulle scritture, audit durevole e riconciliazione se una scrittura o notifica ha esito incerto. Non introdurre nuovi bypass, scope o credenziali.

## 6. Interfacce e integrazione
Admin/titolare: nuova sezione Calendario e turni con settimana/mese, filtri per collaboratrice e stato, richieste e risposte, proposte e conferme, storico. Collaboratrice: le mie disponibilità, i miei turni, risposte e variazioni. Caricamento per periodo su richiesta, aggiornamento manuale e invalidazione a seguito di cambiamenti; non appesantire avvio o sezioni esistenti.
Google Calendar: integrazione richiesta con il calendario condiviso esistente del proprietario e della titolare, portale come fonte principale (direzione proposta), sincronizzazione dei soli turni confermati; ID evento stabile, aggiornamento/annullamento senza duplicati, gestione errori e retry idempotente. Calendario, permessi, privacy, direzione e modalità di sincronizzazione da approvare separatamente; nessun accesso o modifica ora.
Notifiche: usare il meccanismo esistente ove compatibile, con destinatari autorizzati, revisione evento e deduplicazione. Nessuna modifica al trigger/manutenzione in questa fase.

## 7. Sequenza di lavoro e gate
T01 — specifica e inventario delle funzioni esistenti (questa bozza). Approvare flusso, visibilità, regole di sovrapposizione, gestione notte e copertura.
T02 — dominio isolato e fixture sintetiche: stati, intervalli, regole, ruoli, revisioni, conflitti, idempotenza; nessuna connessione Google.
T03 — adattatore TEST e schema, letture e scritture controllate; nessuna creazione/modifica di schede senza il relativo consenso.
T04 — UI dei tre ruoli e collaudo Chromium con fixture sintetiche, desktop/tablet/smartphone; verifica visuale e regressioni pertinenti.
T05 — timbratura e collegamento alle prestazioni, avviso mancata conclusione, Google Calendar condiviso; integrazioni distinte, testate e subordinate alle approvazioni e ai permessi necessari.
T06 — collaudo TEST reale autorizzato, backup e ripristino, matrice parità aggiornata, misure pertinenti, verifica autorizzazioni; pubblicazione PROD solo dopo consenso specifico.
Classificazione: funzionale per il dominio; approfondito per eventuali cambiamenti condivisi a sicurezza, sessioni o caricamento. Prima di integrazione o rilascio verificare le priorità tecniche ancora aperte secondo AGENTS.md. Nessun test eseguibile o deployment creato da questa bozza.

## 8. Requisiti integrativi del proprietario — 14 dicembre 2026
Richiesti nella conversazione: sincronizzare i turni con il calendario Google già condiviso con la titolare; mostrare chi è di turno prossimamente; inviare mail e notifica agli amministratori se il turno non viene timbrato a conclusione; quando viene timbrato, aggiungerlo alle prestazioni. Le modalità seguenti sono proposte tecniche da validare, non funzionalità già operative.

### 8.1 Calendario condiviso
Portale fonte autorevole proposta: crea l'evento alla conferma, aggiorna su variazione confermata, rimuove/annulla su annullamento, mantiene correlazione ID turno/evento e riconcilia esiti incerti. Non tocca eventi estranei. Accesso e calendario di destinazione da verificare privatamente, con minimo privilegio; collaudo con calendario TEST dedicato e dati sintetici prima di toccare quello condiviso. Nessun identificativo del calendario o credenziale nel repository. Modifiche manuali dirette sul calendario: politica da approvare; prima fase senza import automatico di modifiche o eventi preesistenti. Separare sincronizzazione da scrittura del turno e rendere eventuale errore visibile, ritentabile senza duplicazioni. Non inserire dati sanitari, economici o note private negli eventi.

### 8.2 Box prossimo turno
Dashboard amministratori/titolare: turno in corso, prossimo turno confermato e successivo, collaboratrice, data, fascia, stato; indicare assenza di turni e copertura mancante senza attribuzioni fittizie. Collaboratrice: solo propri turni, con stato e azioni consentite. Calcolo lato server con data/ora Europe/Rome, lettura per periodo e aggiornamento dopo modifica, senza impattare caricamento delle altre sezioni. Interfaccia da approvare e collaudare.

### 8.3 Timbratura e prestazione effettiva
Proposta: pulsante Inizia turno e pulsante Termina turno / conferma prestazione. Conservare orari reali e orari programmati separati; rilevare orario server, confermare i dati richiesti dal flusso prestazioni (attività, eventuali note/rimborsi secondo regole vigenti), consentire correzione motivata dell'orario effettivo o ingresso omesso secondo i permessi esistenti. Non imporre geolocalizzazione. Nessun accredito automatico. Solo conclusione esplicita e validata per turno confermato della persona autenticata crea una prestazione con stato iniziale previsto dal flusso esistente, soggetta alla normale verifica, rettifica e liquidazione. Non aggirare controlli, flag o autorizzazioni centrali già vigenti; usare un adattatore alla procedura effettivamente approvata. ID turno correlato univocamente a ID prestazione; nuova richiesta dopo timeout o doppio clic non deve duplicare la prestazione. Gestire concorrenza, revisione, cancellazione e sostituzione, eventuale prestazione già registrata manualmente, e riconciliazione se una scrittura ha esito incerto. Modificare prestazioni già esistenti solo attraverso i percorsi approvati. Nessuna prestazione generata da timer, calendario o semplice scadenza del turno.

### 8.4 Mancata timbratura
Proposta di tolleranza configurabile: 30 minuti dopo la fine prevista. Per turno confermato non concluso e non collegato a una prestazione verificata come già registrata, emettere un solo evento di avviso per revisione pertinente, recapitato agli amministratori autorizzati tramite email e notifica nel portale, con link al dettaglio da verificare. Registro persistente di stato e consegna per canale, distinzione fra invio confermato e stato incerto, nessun reinvio cieco. Escludere turni cancellati/sostituiti e revisioni superate; ricalcolare scadenza se cambia il turno. Risoluzione dopo registrazione tardiva o chiusura amministrativa motivata e tracciata; conservare storico, non creare prestazioni d'ufficio. Riutilizzare scheduler e guardia manutenzione esistenti solo dopo verifica compatibilità; evitare nuovo trigger se non necessario. L'invio avviene alla prima esecuzione utile, non è garantito al secondo esatto. Decisione da approvare: tolleranza, eventuali promemoria alla collaboratrice, gestione degli avvisi già inviati, regole di correzione e collegamento alle prestazioni manuali.

### 8.5 Test di accettazione aggiuntivi
Fixture sintetiche: calendario crea/aggiorna/annulla e non duplica su timeout; nessun evento estraneo modificato; box corretto a cambio turno e cambio giorno; isolamento per ruolo; timbratura idempotente e autorizzata, prestazione unica e in verifica, rilevamento ingresso omesso, rifiuto turni annullati e revisioni obsolete, concorrenza con registrazione manuale; nessuna notifica prima della scadenza, una per canale dopo tolleranza, risoluzione e deduplica dopo timbratura tardiva, cambio orario, annullamento, manutenzione, errore di consegna e ripartenza. Test temporali deterministici con orologio virtuale e smoke reale; integrazione autorizzata in TEST prima di ogni eventuale PROD. Nessun accesso al calendario condiviso, scheda, trigger o deployment effettuato in questa fase.

## 9. Precisazioni del proprietario — progettazione progressiva
Requisiti espressi: disponibilità con orari liberamente inseriti (non fasce fisse mattina/pomeriggio), possibilità di sopravvenuta indisponibilità; mantenere integralmente l'inserimento manuale delle prestazioni da parte della titolare e degli amministratori anche se non si usa l'app; gestire orari effettivi non arrotondati a fasce fisse; al termine della timbratura utilizzare lo stesso processo di inserimento prestazioni, incluse modifica, annullamento, rettifica e riconciliazione secondo regole e permessi vigenti. Nessuna seconda categoria di prestazioni o modifica alle regole economiche approvate. Distinguere il timestamp di timbratura, gli orari effettivi dichiarati/confermati e quelli programmati. Conservare precisione al minuto (esempio sintetico 09:30–10:42 = 72 minuti); eventuali regole economiche di arrotondamento da verificare rispetto al sistema vigente e non alterare senza approvazione.
Proposte da discutere: più fasce per giorno; modifica della disponibilità senza cancellare automaticamente un turno assegnato/confermato; comunicazione immediata di impedimento e sostituzione; associare manualmente prestazione a turno, consentire prestazioni fuori pianificazione e rilevare possibili duplicati senza bloccare prestazioni legittime; fine timbratura apre il normale modulo precompilato, distinguendo uscita timbrata da prestazione non ancora salvata; verificare assenza di entrata, assenza di uscita, prolungamento/anticipo, interruzione, perdita connessione, eventuale annullamento successivo della prestazione collegata, sovrapposizioni e copertura. Nessuna automazione di pagamento o prova di presenza basata esclusivamente su una timbratura. Definire cosa vede chi e quali avvisi scattano prima di implementare. Il proprietario ha chiesto di procedere con calma: discutere e approvare i singoli passaggi funzionali; nessun codice prima dell'accordo sul funzionamento.

## 10. Assegnazione dei turni: decisione condivisa
Il proprietario approva il sistema misto: turno già concordato a voce, confermato direttamente da titolare/admin con notifica alla collaboratrice; turno proposto da titolare/admin, in attesa di accettazione della collaboratrice; turno proposto dalla collaboratrice, in attesa di conferma della titolare/admin. Solo turni confermati sincronizzati sul calendario condiviso secondo la direzione proposta. Conservare traccia di attore e modalità di conferma, senza attribuire una conferma digitale alla collaboratrice se l'accordo è stato registrato dal gestore. Dopo conferma, richiesta modifica, indisponibilità e proposta alternativa con avviso ai gestori; promemoria un'ora prima proposto, tempistica da concordare. Questa decisione aggiorna il flusso di § 2 e § 5: non imporre doppia conferma per turni già concordati, né ulteriore conferma del gestore dopo accettazione di una proposta da lui formulata, salvo variazione della revisione. Restano da definire gli altri aspetti funzionali prima del codice.
Chiarimento progettuale (da validare): annullare una prestazione collegata non annulla automaticamente il turno; distinguere correzione, duplicato, prestazione non svolta e caso da verificare. Mantenere traccia e applicare i percorsi vigenti di rettifica/riconciliazione, senza riaprire o duplicare compensi e senza cancellare lo storico del calendario. La decisione sull'esito effettivo richiede evidenza o riscontro autorizzato; non dedurre automaticamente che la prestazione sia stata svolta dal solo turno programmato.
