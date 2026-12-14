# Modulo calendario e turni — proposta funzionale v0.1

Stato: BOZZA DA APPROVARE. 14 dicembre 2026.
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
6. Dopo l'attività la collaboratrice registra la prestazione tramite il flusso esistente. Eventuale precompilazione da turno è una fase successiva e richiede conferma esplicita; non modifica approvazione, tariffe, pagamenti, saldi o procedure già autorizzate.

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
- Turni programmati: ID stabile, ID persona, data e orario di inizio/fine, stato, revisione, riferimento richiesta facoltativo, riferimento sostituzione facoltativo, metadati creazione/aggiornamento. Collegamento a prestazione effettiva solo nella fase successiva.
- Registro variazioni: ID evento, entità/ID, revisione, operazione, attore autenticato, timestamp UTC, stato precedente/successivo, esito notifica o riferimento ad evento notificabile, senza duplicare dati riservati inutilmente.
Intervalli locali in Europe/Rome con date ISO, gestione esplicita cambio giorno e ora legale; durata in minuti interi. Nessun indice di riga come identificativo. Stime economiche eventuali in centesimi e separate dalla contabilità.

## 5. Stati e vincoli da approvare
Richiesta: aperta, chiusa, annullata. Risposta: in attesa, disponibile, non disponibile; fasce distinte, niente intervalli vuoti o invertiti. Turno: bozza, proposto, accettato, rifiutato, modifica richiesta, confermato, annullato. Proposta e conferma distinte; accettazione associata alla revisione esatta. Turni attivi della stessa persona non sovrapposti; fasce adiacenti ammesse. Copertura mancante e assegnazioni fuori disponibilità da evidenziare; regole di blocco/deroga e necessità di più persone contemporaneamente da definire prima di implementarle. Per la prima fase non assumere ricorrenze, turni notturni o sincronizzazione bidirezionale.
Controlli lato server, revisione attesa per evitare modifiche concorrenti, ID richiesta idempotente, lock sulle scritture, audit durevole e riconciliazione se una scrittura o notifica ha esito incerto. Non introdurre nuovi bypass, scope o credenziali.

## 6. Interfacce e integrazione
Admin/titolare: nuova sezione Calendario e turni con settimana/mese, filtri per collaboratrice e stato, richieste e risposte, proposte e conferme, storico. Collaboratrice: le mie disponibilità, i miei turni, risposte e variazioni. Caricamento per periodo su richiesta, aggiornamento manuale e invalidazione a seguito di cambiamenti; non appesantire avvio o sezioni esistenti.
Google Calendar: proposta successiva al nucleo, portale come fonte principale, sincronizzazione dei soli turni confermati; ID evento stabile, aggiornamento/annullamento senza duplicati, gestione errori e retry idempotente. Calendario, permessi, privacy, direzione e modalità di sincronizzazione da approvare separatamente; nessun accesso o modifica ora.
Notifiche: usare il meccanismo esistente ove compatibile, con destinatari autorizzati, revisione evento e deduplicazione. Nessuna modifica al trigger/manutenzione in questa fase.

## 7. Sequenza di lavoro e gate
T01 — specifica e inventario delle funzioni esistenti (questa bozza). Approvare flusso, visibilità, regole di sovrapposizione, gestione notte e copertura.
T02 — dominio isolato e fixture sintetiche: stati, intervalli, regole, ruoli, revisioni, conflitti, idempotenza; nessuna connessione Google.
T03 — adattatore TEST e schema, letture e scritture controllate; nessuna creazione/modifica di schede senza il relativo consenso.
T04 — UI dei tre ruoli e collaudo Chromium con fixture sintetiche, desktop/tablet/smartphone; verifica visuale e regressioni pertinenti.
T05 — notifiche, eventuale Google Calendar e collegamento opzionale alle prestazioni, separati e subordinati alle approvazioni.
T06 — collaudo TEST reale autorizzato, backup e ripristino, matrice parità aggiornata, misure pertinenti, verifica autorizzazioni; pubblicazione PROD solo dopo consenso specifico.
Classificazione: funzionale per il dominio; approfondito per eventuali cambiamenti condivisi a sicurezza, sessioni o caricamento. Prima di integrazione o rilascio verificare le priorità tecniche ancora aperte secondo AGENTS.md. Nessun test eseguibile o deployment creato da questa bozza.
