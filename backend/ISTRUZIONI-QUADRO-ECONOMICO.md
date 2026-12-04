# Quadro economico unico - test

Questo modulo è **di sola lettura** e utilizza esclusivamente l'archivio **Marianna – archivio test prestazioni**.

## Installazione nel progetto Apps Script amministrativo

1. Aprire **Marianna – approvazioni TEST** (non il progetto Apps Script pubblico del personale).
2. In **File → + → Script**, creare il file **QuadroEconomicoTest**.
3. Incollare l'intero contenuto di [QuadroEconomicoTest.gs](QuadroEconomicoTest.gs), sostituendo la funzione iniziale `myFunction`, e salvare.
4. Sostituire **tutto** il contenuto del file esistente **Admin.html** con il contenuto aggiornato di [Admin.html](Admin.html) e salvare.
5. In **Esegui il deployment → Gestisci deployment**, aprire il deployment esistente, **Modifica → Nuova versione**, lasciando **Esegui come: Me** e **Chi può accedere: Solo io**.
6. Aprire l'URL `/exec` privato già funzionante e aggiornare la pagina. La sezione **Quadro economico di Marianna** compare prima delle pensioni.
7. Selezionare dal **01/10/2026** al **31/12/2026**, poi **Aggiorna quadro economico**.

## Risultato atteso con i dati già presenti nel foglio di prova

- Pensioni previste ottobre–dicembre 2026: **2.304,87 €**.
- Entrate ricevute: **0,00 €** (nessun accredito di test è stato registrato).
- Spese: **25,50 €** (TEST supermercato).
- Compensi al personale già saldati: **10,00 €** (Sara, prestazione fittizia).
- Uscite registrate: **35,50 €**.
- Risultato dei movimenti registrati: **–35,50 €**.
- Ultimo saldo Poste rilevato: **non registrato**.

Il risultato di –35,50 € NON rappresenta il saldo reale del conto Poste, perché il modulo non traccia ancora con certezza conto/contanti, prelievi, pagamenti non registrati e movimenti di altro tipo.

## Regole

- La pensione mensile configurata è un'entrata **prevista**: non viene inclusa nelle entrate **ricevute**.
- Le entrate effettive provengono esclusivamente da **Entrate ricevute**.
- Le spese provengono da **Spese**.
- I compensi provengono da **Pagamenti** con stato `CONFERMATO_TEST`, secondo la **data di pagamento**, non le date delle prestazioni.
- Non si sommano separatamente le prestazioni pagate: il compenso saldato è contato **una sola volta**.
- Il saldo Poste è letto da **Saldi Poste** come rilevazione manuale più recente non successiva alla fine del periodo.
- Il quadro non effettua scritture e non modifica il conto bancario.

**Non installare nel progetto Apps Script pubblico.**
