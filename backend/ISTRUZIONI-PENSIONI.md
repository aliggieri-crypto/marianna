# Pensioni mensili ricorrenti — ambiente TEST

Il modulo pensioni conserva **una riga per ciascun periodo con importo costante**, non una riga di entrata per mese.
Un aumento chiude il periodo precedente e ne apre un altro dal primo giorno del mese indicato. Lo storico non viene sovrascritto.

## Importo comunicato

L'importo mensile **attuale** della pensione di Marianna è **768,29 €**. La decorrenza comunicata è **1° ottobre 2026**. Non attribuire automaticamente 768,29 € ai mesi precedenti. L'interfaccia precompila importo e data, senza registrare accrediti reali o pensioni in automatico. Per ottobre–dicembre 2026 il totale previsto è **2.304,87 €**.

## Installazione

1. Aprire il progetto Apps Script privato **Marianna – approvazioni TEST** (non quello pubblico del personale).
2. In **File → + → Script**, creare **PensioniTest**, sostituire `myFunction` con l'intero contenuto di [PensioniTest.gs](PensioniTest.gs), salvare.
3. Sostituire tutto il contenuto del file esistente **Admin.html** con la versione aggiornata di [Admin.html](Admin.html) e salvare.
4. **Esegui il deployment → Gestisci deployment → Modifica → Nuova versione**. Mantenere **Esegui come: Me**, **Accesso: Solo io**.
5. Aprire l'URL `/exec` esistente e aggiornare la pagina. Comparirà la sezione **Pensioni mensili ricorrenti**.

## Prove con dati esclusivamente inventati

- Creare una pensione di prova chiamata **TEST – pensione** da **01/01/2026** a **100,00 €/mese**.
- Ricalcolare gennaio–dicembre 2026: il sistema calcola i mesi dalla decorrenza fino al mese corrente, non crea entrate ricevute.
- Registrare una **variazione** a **120,00 €/mese** dal **01/07/2026**.
- Verificare che gennaio–giugno restino a **100,00 €**, mentre luglio–dicembre siano **120,00 €**.
- Controllare le schede **Pensioni** e **Audit** del foglio di prova.

## Regole

- La decorrenza si imposta al **primo giorno del mese** per il calcolo mensile.
- Se il sistema dispone solo dell'importo **attuale**, non ricostruire lo storico senza informazioni ulteriori.
- Non si registrano automaticamente soldi sul conto: gli accrediti reali si inseriscono in **Entrate ricevute**.
- Gli arretrati sono compresi nell'importo effettivamente ricevuto, ma non nella pensione mensile ordinaria.
- Questo modulo non modifica l'archivio definitivo e non deve mai essere aggiunto al backend pubblico.
