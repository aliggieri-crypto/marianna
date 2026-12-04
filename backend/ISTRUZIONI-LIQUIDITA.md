# Poste e contanti — modulo di test

Il modulo separa **trasferimenti** (prelievi e versamenti) da **spese effettive**.

## Installazione nel progetto Apps Script amministrativo privato

1. Aprire **Marianna – approvazioni TEST** (non il progetto pubblico di Sara e Sonia).
2. In **File → + → Script**, creare **LiquiditaTest**. Incollare l'intero contenuto di [LiquiditaTest.gs](LiquiditaTest.gs) e salvare.
3. **Sostituire tutto** il contenuto del file esistente **EconomiaTest.gs** con l'ultima versione di [EconomiaTest.gs](EconomiaTest.gs) e salvare. Ora `registraSpesaTest` accetta anche il campo "fonte del pagamento".
4. **Sostituire tutto** il contenuto del file esistente **Admin.html** con l'ultima versione di [Admin.html](Admin.html) e salvare.
5. Nell'editor Apps Script selezionare `configuraLiquiditaTest` dall'elenco delle funzioni e premere **Esegui**. Questa funzione prepara **soltanto il foglio di prova**: crea le schede `Trasferimenti liquidità` e `Saldi contanti`, e aggiunge l'intestazione `Fonte pagamento` nella colonna I di `Spese`, **senza modificare le spese esistenti**. È ripetibile e controlla che non vi siano intestazioni in conflitto.
6. Verificare che l'esecuzione sia completata senza errori.
7. In **Esegui il deployment → Gestisci deployment**, aprire il deployment esistente, **Modifica → Nuova versione**, lasciando **Esegui come: Me** e **Chi può accedere: Solo io**.
8. Aprire il pannello `/exec` già usato e aggiornarlo. Comparirà la sezione **Contanti e trasferimenti da Poste**.

## Prove esclusivamente con dati inventati

- Trasferimento fittizio di **200 €** da **Poste a contanti** il **5 dicembre 2026**.
- Rilevazione fittizia dei contanti di **200 €** al **5 dicembre 2026** (non si presuppone che questo sia un saldo reale).
- Nella sezione **Spese**, registrare una nuova spesa fittizia di **30 €** con fonte **Contanti**.
- Verificare che il trasferimento **non compaia** come spesa nel quadro economico; invece la spesa di 30 € deve essere conteggiata **una sola volta**.
- Le spese precedenti sono conservate e restano con fonte **Non specificato**, senza indovinare.
- La rilevazione di saldo Poste fittizio di **5.000 €** del 4 dicembre 2026 resta immutata.

## Limiti intenzionali della versione di prova

- I saldi effettivi **Poste** e **contanti** si registrano come rilevazioni e non sono automaticamente dedotti dai movimenti (potrebbero mancare accrediti, pagamenti, commissioni, prelievi, spese).
- Non sommare **prelievi e spese** come se fossero due uscite patrimoniali.
- Non dedurre il saldo contante da 200 € di prelievo senza conoscere il contante precedente.
- Le registrazioni di pagamento al personale già esistenti non riportano ancora la fonte Poste/contanti: quindi il dettaglio per mezzo di pagamento non è ancora una riconciliazione completa.
- La somma Poste+contanti è indicata soltanto per rilevazioni **dello stesso giorno**, accompagnata da avvertenza.
- Non impostare mai accesso pubblico al progetto amministrativo, e non copiare il codice nell'Apps Script pubblico.
