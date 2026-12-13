# Preparazione prima promozione PROD

Stato: preflight in sola lettura, rilascio non autorizzato. Baseline DEV b81f751c06ddec8c08b7f1763f9bd2dd08dd240b e ramo prod b20f5ee447fc21236138cba4ac36cb1fd31f874b. Non eseguire merge indiscriminato DEV/PROD, né copiare dati o configurazione TEST.

## Evidenze verificate il 13 dicembre 2026

| Componente | TEST pubblicato | PROD pubblicato |
|---|---:|---:|
| Amministratori | 81 | 3 |
| Titolare | 74 | 1 |
| Collaboratrici (progetto archivio bound) | 35 | 3 |
| Ponte archivio | 55 | 5 |

TEST: smoke precedente e collaudi reali staff riusciti (49107737445, 49108221395). PROD: rieseguito workflow preesistente in sola lettura 48967644678, job 151079867125: quattro identità e baseline verificate, sorgenti HEAD uguali alle versioni attive, versioni precedenti disponibili, ripristino simulato in memoria superato, nessuna mutazione Google. Non è un ripristino realmente eseguito né verifica di un candidato specifico.

Archivio operativo e TEST distinti, entrambi privati. Metadata: 24 schede PROD, 25 TEST; solo Registro correzioni prestazioni assente in PROD. Intestazioni uguali per Prestazioni (22), Pagamenti (11), Dettaglio saldi (4), Storico correzioni (10), Audit (6). Registro nuovo: ID richiesta, ID prestazione, ID persona, Data e ora ISO, Azione, Impronta richiesta, Evento JSON. Non importare righe TEST. Backup PROD del 9 dicembre presente ma non sostitutivo di una copia aggiornata verificata immediatamente prima del rilascio. Nessuna lettura delle righe personali PROD in questo confronto.

Confronto dei file backend nei due rami: 20 file comuni differenti e 9 aggiunti nel ramo DEV (7 moduli sorgente e 2 documenti). È un confronto Git, non un inventario certificato dei file effettivamente pubblicati. La produzione ha protezioni specifiche per archivio, identità, ponte e nonce; DEV ha guardie TEST, ID/URL dedicati e attivazione delle scritture centrali staff specifica. Non sostituire o indebolire le guardie PROD. Conservare anche le restrizioni di manutenzione e diagnostica esclusive PROD e le sessioni/link esistenti. Non pubblicare identificativi privati.

## Piano e condizioni di arresto

1. Ricostruire mappa nome file Apps Script / sorgente effettivamente pubblicato per tutti e quattro i progetti. Confrontare versione e impronta delle fonti, non assumere che HEAD Git sia identico al deployment. Escludere helper editor non pubblicati e prototipi non attivi.
2. Preparare candidato PROD in DEV partendo dalle fonti operative e trapiantando incrementi collaudati; adattare in modo esplicito solo le guardie e configurazioni d'ambiente necessarie. Conservare isolamento archivio, account, endpoint, HMAC, nonce, ruoli e manifest. Verificare compatibilità del ponte con client vecchi e nuovi, attivazione separata delle scritture staff e assenza di riferimenti TEST operativi. Nessuna copia di proprietà/segreti TEST. Non modificare la configurazione reale senza consenso specifico.
3. Preparare migrazione additiva/idempotente dello schema per nuovo registro vuoto, con intestazioni verificate e controllo delle righe esistenti. Verificare anche gli schemi usati dai moduli nuovi; non presumere che il confronto di cinque intestazioni sia sufficiente per la migrazione completa.
4. Collaudare candidato con dati sintetici e regressioni pertinenti, inclusi saldo, rettifica, storico, notifiche, segregazione, compatibilità fra versioni e ripristino. Riconciliare i dati TEST e verificare viste admin/titolare pertinenti; limite del login Google remoto permane, usare evidenze live già raccolte e raggruppare eventuali controlli manuali indispensabili. Non ripetere benchmark staff di 51 minuti senza modifica pertinente.
5. Presentare candidato esatto, differenze, evidenze, eventuali limiti e ordine di attivazione sicuro. Il template PROD esistente è disabilitato e limitato a patch singola di file esistenti: non abilitarlo alla cieca per un rilascio coordinato con nuovi moduli. Preparare procedura esplicita, fail-closed e testata. Nessun aggiornamento del ramo prod o dell'ambiente operativo durante questa fase.
6. Solo con autorizzazione esplicita separata: backup privato aggiornato dell'archivio, verifica della copia e snapshot nativi dei sorgenti, controllo concorrenza/versioni/configurazione, migrazione additiva e rilascio coordinato in ordine compatibile. Preservare URL, segreti, autorizzazioni e dati operativi; nessuna prova con scritture fittizie in PROD. Verificare readback, funzioni e integrità senza esporre dati.
7. In caso di errore fermare la promozione, identificare stato effettivo e ripristinare versioni/configurazioni verificate secondo piano. Non sovrascrivere l'archivio operativo con backup obsoleto o perdere scritture reali intervenute dopo il backup. Ripristino dati solo dopo riconciliazione e decisione specifica.

Priorità: completare il candidato e i controlli mancanti, poi richiesta di autorizzazione. Modulo calendario differito a dopo il primo rilascio PROD; futuro trasferimento in Effinge resta obiettivo di portabilità, non attività corrente.

### Avanzamento mappa sorgenti
Aggiunto inventario automatico su DEV, con due job separati TEST e PROD, esclusivamente lettura di versioni fissate e confronto dei singoli file con i due commit Git già verificati. Output ammesso: impronte, nomi tecnici noti, corrispondenze, conteggi, modalità manifest. Nessun sorgente privato esportato; nessun cambio delle regole di accesso all'ambiente PROD. In caso di blocco del job PROD, non modificare protezioni per farlo partire. Prima del candidato interpretare gli esiti e identificare eventuali file senza corrispondenza. Non trattare i sorgenti editor TEST non pubblicati come baseline.

## Esito inventario sorgenti e separazione workflow — 13 dicembre 2026
Run 49114498356: job TEST 151081577725 successo, tutti i 33 sorgenti non-manifest delle 37 unità pubblicate corrispondono ai file Git DEV (admin 12/13, titolare 2/3, ponte 16/17, staff 3/4; quattro manifest da preservare separatamente). Versioni 81/74/55/35 confermate; editor delta 0/0/3/1. Job PROD 151081578026 bloccato prima dell'esecuzione dalle regole dell'ambiente marianna-prod che non ammettono dev-ottimizzazione. Errore di collocazione workflow, non errore applicativo. Non modificare protezioni o segreti. Separato workflow TEST dal workflow PROD, quest'ultimo predisposto su DEV ma attivabile solo con push sul ramo prod del singolo file workflow, usando script di inventario fissato al commit 99236917c492874615ea9c0ae9f68bf6515a4e6d e sole letture. Nessuna ripetizione del job TEST riuscito, nessuna modifica ramo prod, app o archivio; serve consenso esplicito per aggiungere il solo workflow diagnostico sul ramo prod, senza autorizzazione alla pubblicazione. Esito inventario PROD dettagliato ancora mancante; la simulazione precedente resta valida per le versioni e il ripristino, non per la mappa dei singoli file.
