# Cronologia rilasci

## 2026-12-13 — TEST
- Portale amministratori: 79 → 81; backup 80.
- Portale titolare: 70 → 72; backup 71.
- Ricerca, ordinamento, paginazione, rettifiche, storico, registro e notifiche: aggiornamento delle due interfacce HTML.
- 97 test automatici superati; readback stabile delle versioni pubblicate.
- Archivio, ponte, collaboratrici, proprietà e PROD invariati secondo i log.
- [Esecuzione di rilascio](https://github.com/aliggieri-crypto/marianna/actions/runs/49098406433). Commit di rilascio: 521efe41841f5b02c04c0014e337c974104e84d8.
- Collaudo economico e autorizzazioni live e misure prestazionali ancora da completare.

La cronologia parte da questo rilascio verificato; non costituisce una ricostruzione esaustiva delle pubblicazioni precedenti.

## 2026-12-13 — TEST, semplificazione portale titolare
- Titolare 72 → 74, backup 73 verificato.
- Vista Cosa è cambiato con ultime dieci novità sintetiche e storico completo espandibile; linguaggio delle notifiche di correzione e dei pagamenti semplificato.
- Solo HTML del titolare; nessuna modifica a calcoli, autorizzazioni, altri portali o PROD.
- 97/97 test; Chromium desktop, tablet e smartphone riuscito; esaminate schermate finali prima del rilascio.
- [Rilascio verificato](https://github.com/aliggieri-crypto/marianna/actions/runs/49102977216); collaudo autenticato della nuova interfaccia ancora necessario.

## 2026-12-13 — PROD, pubblicazioni tecnicamente verificate
- Prima pubblicazione coordinata: ponte 5 → 7, amministrazione 3 → 5, titolare 1 → 3, staff 3 → 5. Candidato 34fbb99c2ac6844ba1bbf257ec9eb835938e417c. [Run conclusivo](https://github.com/aliggieri-crypto/marianna/actions/runs/49141739413). Nuove scritture centralizzate e correzioni prestazioni non attivate; accettazione funzionale non conclusa.
- Hotfix incrementale: amministrazione 5 → 6, titolare 3 → 4, staff 5 → 6, ponte 7 invariato. Candidato 9589f37b6990cd649cdd20a173b5f44bf6875485, favicon rosso e riuso storico, aggiornamento manuale conservato. [Run verificato](https://github.com/aliggieri-crypto/marianna/actions/runs/49149127839). 139 test applicativi, 7 test rilascio e quattro benchmark sintetici superati. Readback e registro di 15 checkpoint verificati il 14 dicembre; verifica visiva e funzionale autenticata ancora aperta, trigger notifiche da ripristinare. Backup strutturale verificato; timestamp archivio variato durante il rilascio, causa non accertata e nessun confronto integrale delle celle.

## 2026-12-14 — TEST, bootstrap manutenzione notifiche
- Ponte centrale 55 → 59, backup nativi 55 e 58 verificati. Editor con guardia e tre delta preesistenti preservati separatamente; non pubblicati i delta.
- Candidato f1da2a0db1e3fbb886fab6edbbc8e1fafb60de11. Corretto conflitto checkpoint dell'installatore; continuazione dopo riconciliazione read-only, senza replay della prima scrittura.
- [Rilascio verificato](https://github.com/aliggieri-crypto/marianna/actions/runs/49287003365), readback completo. 8/8 test installatore e 156/156 regressioni generali prima della continuazione.
- Chiave, ripristino attivatore e collaudo effettivo pausa/ripresa ancora aperti. Nessuna modifica PROD.
