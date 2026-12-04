# Riconciliazione e interfaccia a sezioni — ambiente TEST

Il codice è stato predisposto nel repository `aliggieri-crypto/marianna`. La versione già installata nell'Apps Script non si aggiorna automaticamente: occorre copiarvi i file modificati e pubblicare una nuova versione del **deployment esistente**.

## Installazione

1. Aprire il progetto Apps Script **Marianna – approvazioni TEST** (non quello pubblico usato dalle assistenti).
2. In **File → + → Script**, creare **RiconciliazioneTest**, sostituendo `myFunction` con l'intero contenuto di [RiconciliazioneTest.gs](RiconciliazioneTest.gs), e salvare.
3. Sostituire **tutto** il contenuto del file esistente **Admin.html** con la versione aggiornata di [Admin.html](Admin.html) e salvare.
4. In **Esegui il deployment → Gestisci deployment**, selezionare il deployment attivo esistente, fare clic sulla matita, scegliere **Nuova versione**, lasciando **Esegui come: Me** e **Chi può accedere: Solo io**.
5. Aprire il medesimo URL privato `/exec` e aggiornare la pagina.

## Menu laterale e anteprime

- Il menu è collocato **a sinistra**, con pulsante **☰** per aprirlo/chiuderlo e un pulsante **×** di chiusura.
- Su desktop può restare aperto accanto al contenuto; su smartphone/tablet si apre sopra il contenuto e può essere chiuso cliccando lo sfondo o premendo **Esc**.
- Nel selettore **Visualizzazione** in alto: **Automatica**, **Desktop**, **Tablet**, **Smartphone**. Le anteprime imitano la larghezza dei dispositivi: non modificano mai i dati, né sostituiscono la verifica su dispositivi veri.

## Verifiche

- All'apertura compare il **Riepilogo** e un menu laterale apribile con **Prestazioni**, **Pagamenti**, **Spese ed entrate**, **Poste e contanti**, **Pensioni**.
- Su smartphone e tablet il menu è a comparsa; compare soltanto la sezione selezionata. Provare le tre modalità del selettore di anteprima.
- In **Poste e contanti** compare **Verifica dei saldi**. Con le rilevazioni fittizie attuali del **4 dicembre 2026** ci si aspetta **Dati insufficienti**, perché esiste un solo saldo Poste e un solo saldo contanti.
- Un prelievo da Poste a contanti non diventa una spesa.
- Nessuna verifica corregge o modifica i saldi o i movimenti.

## Criterio di prudenza

Per confrontare un conto nel tempo servono almeno due rilevazioni distinte. Si parte dal primo saldo di fine giornata, si aggiungono e sottraggono soltanto i movimenti attribuiti con certezza a quel conto tra le due date, e si confronta il risultato con il secondo saldo rilevato.

Se ci sono spese senza fonte, compensi al personale senza mezzo di pagamento o entrate senza conto destinatario, la verifica segnala **parziale**: il saldo calcolato con movimenti incompleti non è affidabile, perciò non si presenta la differenza come certa. Il pannello non attribuisce automaticamente i movimenti mancanti e non inventa un saldo.

La riconciliazione in questa prima fase è diagnostica, non una contabilità bancaria definitiva. Per passare alla produzione saranno necessari test con sequenze temporali distinte e la scelta della fonte per i pagamenti al personale e del conto destinatario degli accrediti.
