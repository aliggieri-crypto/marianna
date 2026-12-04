# Marianna — modulo economico di test

Questo modulo fa parte del progetto **Marianna – approvazioni TEST** (accesso **Solo io**).
Non deve essere installato nel servizio web pubblico usato da Sara e Sonia.

## Installazione

1. Aprire il progetto Apps Script privato **Marianna – approvazioni TEST**.
2. In **File → + → Script**, creare il file **EconomiaTest**.
3. Copiare **tutto** il codice da [EconomiaTest.gs](EconomiaTest.gs), sostituendo la funzione predefinita `myFunction`, e salvare.
4. Aprire **Admin.html** esistente in Apps Script e sostituirne **tutto** il contenuto con la versione aggiornata da [Admin.html](Admin.html); salvare.
5. In **Esegui il deployment → Gestisci deployment**, aprire il deployment esistente, premere **Modifica** (matita), selezionare **Nuova versione**, e distribuire mantenendo **Esegui come: Me** e **Chi può accedere: Solo io**.
6. Riaprire lo stesso URL `/exec` del pannello amministrativo e aggiornare la pagina.

Il file **PagamentiTest.gs** deve rimanere nel progetto perché EconomiaTest.gs riutilizza la verifica delle date definita in esso.

## Prove consigliate (solo dati fittizi)

- **Spesa**: 5 dicembre 2026, categoria Cibo, descrizione TEST supermercato, 12,50 €.
- **Entrata ricevuta**: 5 dicembre 2026, tipologia TEST pensione, importo 100,00 €, arretrati 0.
- **Saldo Poste rilevato**: 5 dicembre 2026, importo 1.000,00 €.
- Visualizzare il riepilogo di dicembre. Verificare che **Spese**, **Entrate ricevute**, **Saldi Poste** e **Audit** riflettano le operazioni.
- Non registrare pagamenti reali: questa fase deve utilizzare **esclusivamente importi inventati**.

## Regole contabili attuali

- Le **entrate ricevute** rappresentano accrediti realmente ricevuti, non pensioni solo previste.
- La colonna **Arretrati** è una parte dell'importo totale ricevuto e non viene sommata una seconda volta.
- Il **saldo Poste** è una rilevazione del saldo effettivo, non un valore calcolato.
- I **prelievi di contanti** non sono spese in sé. Le spese reali si registrano una sola volta.
- Il riepilogo **non calcola ancora un saldo contabile completo del conto**, perché manca l'attribuzione per conto/contante dei singoli movimenti e il raccordo con i pagamenti al personale.
- Le categorie sono lette dinamicamente dalla scheda **Categorie spese**.
- Il codice è limitato a un foglio il cui titolo contiene **archivio test prestazioni**.

## Sicurezza

Nessuna operazione di questo modulo deve essere esposta nel progetto Apps Script pubblico.
Il progetto amministrativo deve rimanere **Solo io**. La logica lato server verifica l'identità dell'amministratore a ogni operazione e scrive un evento nel foglio Audit.
