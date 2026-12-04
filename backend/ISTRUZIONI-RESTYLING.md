# Restyling giallorosso di Marianna — archivio di prova

## Palette e impostazione

- Rosso Roma `#8e1f2f`, rosso scuro `#54121e`, giallo oro `#f0bc42`.
- Fondi avorio `#fcfaf5`, schede bianche, contorni neutri, ombre leggere, spaziatura morbida.
- Icone, menu laterale apribile, anteprime desktop/tablet/smartphone.
- Le indicazioni **Approvato**, **Da verificare** e **Rifiutato** mantengono tinte semanticamente distinguibili; il colore del tema non deve coprire lo stato.
- Grafici HTML/CSS senza librerie esterne, generati dai dati restituiti dal server e senza importi inventati.

## File aggiornati

1. [backend/Admin.html](Admin.html) — dashboard con tre indicatori economici, grafico a barre per entrate/spese/compensi, composizione spese/compensi, storico e schede operative; mantiene i controlli esistenti.
2. [backend/Marianna.html](Marianna.html) — stessa identità visiva, menu laterale, visualizzazioni responsive e grafici per categoria delle spese in forma di barre e anello; l'area Marianna non è ancora installata.
3. [index.html](../index.html) — modulo pubblico per Sara/Sonia con stesso stile, senza informazioni economiche private.

## Attivazione

- **Admin**: sostituire tutto il contenuto del file `Admin.html` del progetto Apps Script privato «Marianna – approvazioni TEST» con l'ultima versione GitHub, salvare, e aggiornare **una nuova versione** del **deployment attivo esistente**, con accesso **Solo io**.
- **Marianna**: applicare la versione `Marianna.html` durante l'installazione futura del nuovo progetto «Marianna – area personale TEST».
- **Modulo pubblico**: il file `index.html` è già su GitHub e, con GitHub Pages attivo, sarà aggiornato senza operazioni in Apps Script. Il PIN di quattro cifre resta disattivato nel backend finché non viene effettuata la configurazione test deliberata.

## Verifiche visive

- Menu laterale sinistro apribile, colore rosso e oro, pulsanti leggibili.
- Selettore Automatica/Desktop/Tablet/Smartphone, controlli non sovrapposti.
- Nel riepilogo amministrativo, grafici con importi coerenti con il quadro economico; prelievi e pensioni previste non sono spese effettive.
- Nessun cambiamento ai dati nell'archivio definitivo.

I grafici della versione Marianna rappresentano **le ultime 100 spese visualizzate nel periodo**; l'eventuale presenza di altre spese viene segnalata nella lista. Occorrerà aggregare lato server per rappresentare il periodo completo prima dell'uso reale.
