# Marianna

Gestionale per le prestazioni lavorative e il bilancio personale.

## Stato attuale (versione di sviluppo)

- `index.html`: **pagina pubblica** destinata alla registrazione delle prestazioni. Il modulo non invia ancora dati; il pulsante rimane disattivato finché non sarà configurato il backend.
- `anteprima-amministratore.html`: dashboard **dimostrativa**, priva di dati reali. È pubblicamente visitabile: NON è un'area autenticata e non deve contenere alcuna informazione riservata.
- `backend/Prestazioni.gs`: codice **non distribuito** per ricevere le prestazioni su Google Apps Script, con codice personale verificato lato server e blocco dei turni sovrapposti. La configurazione e i test sono ancora da effettuare.

## Sicurezza

Nessuna credenziale, codice personale, identificativo del foglio privato o dato finanziario reale va inserito nel repository GitHub pubblico.

Il backend pubblico consente soltanto l'inserimento delle prestazioni. Approvazioni, cancellazioni, spese, bilanci, categorie e saldi **richiederanno un servizio separato autenticato con autorizzazioni verificate lato server**. Non basta nascondere le schermate nel browser.

### Configurazione futura del backend pubblico

Le seguenti proprietà andranno impostate nelle impostazioni riservate del progetto Apps Script (mai nel codice pubblico):

- `SPREADSHEET_ID` — identificativo privato del nuovo archivio
- `CODE_SALT` — segreto casuale lungo almeno 32 caratteri
- `SARA_CODE_HASH` e `SONIA_CODE_HASH` — hash SHA-256 dei codici personali con il salt

I codici devono essere generati in maniera casuale e comunicati privatamente. Non vanno inviati in chat né inseriti nei sorgenti. Gli invii non saranno attivati prima dei test su un archivio di prova.

Il modulo pubblico sarà un tradizionale invio HTML a un URL di web app Apps Script verificato. Questo evita di aggirare le restrizioni CORS con tecniche insicure. I pulsanti riservati resteranno inattivi finché non sarà disponibile un'autenticazione verificabile.

## Prossime attività

1. Creare e configurare il progetto Apps Script associato al foglio nuovo, verificando la pubblicazione.
2. Testare la ricezione di turni e il controllo anti-duplicato utilizzando dati fittizi.
3. Definire e implementare l'autenticazione riservata, con permessi diversi fra amministratore e Marianna.
4. Implementare le operazioni riservate, la liquidazione senza doppi conteggi e le dashboard.
5. Importare lo storico del precedente foglio, previa verifica dei dati.
6. Rifinire l'aspetto grafico in stile applicazione.

**Non utilizzare il prototipo per registrazioni reali o per assumere decisioni sui saldi del conto.**
