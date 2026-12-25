# Execution plan — ramo `hardened`

Bozza del 20/12/2026, aggiornata il 25/12/2026. Riferimenti ai problemi (P1–P19): [analisi-tecnica.md](analisi-tecnica.md).

Obiettivo: un fork che resti allineato all'upstream sui domini, ma più sicuro, più leggero e pubblicato come immagine propria. Il lavoro è diviso in fasi; ogni attività è un ramo e una pull request verso `hardened`.

> **Dal 25/12/2026 il fork riceve solo correzioni di sicurezza**, finché un addon più leggero non lo sostituisce. Profilo minimo, immagine più leggera, resto della fase 4 e fase 5 sono sospesi: restano descritti qui come riferimento. Vedi [Decisioni](#decisioni).

## Regole di lavoro

- **Un ramo per lavoro aperto**: il ramo aggiorna anche i documenti che lo riguardano e si cancella dopo il merge. Su GitHub restano stabilmente solo `main` e `hardened`.
- **Un problema per ramo**, con nomi `fix/pN-breve-descrizione`, `feat/…`, `chore/…`, `ci/…`.
- **Commit convenzionali** (`fix:`, `feat:`, `chore:`, `ci:`, `docs:`), così il changelog si genera dai commit.
- **Nessun cambio di comportamento non richiesto**: ogni patch è attivabile o disattivabile da variabile d'ambiente, se tocca funzioni usate dall'upstream.
- **File dell'upstream toccati il meno possibile**: provider ed estrattori si modificano solo per i problemi elencati, per non complicare i cherry-pick.
- **Versioni** `vX.Y.Z-hN` (es. `v12.4.23-h1`), changelog in `Docs/CHANGELOG.md`.
- **Misurare prima e dopo**: dimensione immagine, RSS a riposo e picco durante l'aggiornamento EPG.

## Stato al 25/12/2026

| Fase | Stato |
| --- | --- |
| 0 — Impostazioni | Completata (passi 1–8) |
| 1 — Automazione | Completata: sync giornaliero (#1), pubblicazione GHCR (#2, #3), CI con controlli obbligatori (#4) |
| 2 — Sicurezza | S1 (#5), S5 (#6), S2, S3 e S6 (#8) integrati; le stesse correzioni sono integrate nell'upstream (PR #779, #780, #781); S7 (Node 22, #9) integrato; S4 (Node 26) rimandato: da fare prima del 30/04/2027, fine del supporto a Node 22 |
| 2b — Profilo minimo | F1 completato ([feature-inventory.md](feature-inventory.md)); F2–F7 sospesi |
| 4 — RAM e stabilità | R6 e R7 integrati (#10) e proposti all'upstream (PR #782); su CasaOS, in quasi 42 ore, +17 MiB invece di +198. Il resto è sospeso |
| 3 e 5 | Sospese |

### Ordine di esecuzione (rivisto il 25/12/2026)

1. **Sicurezza**: S2, S3 e S6. ✅ Integrate con la PR #8.
2. **Segnalazione upstream**: ✅ PR #779, #780 e #781 integrate nell'upstream il 23/12/2026.
3. **Node 22**: S7. ✅ Integrato con la PR #9: chiude CVE-2026-111497 ed è supportato fino al 30/04/2027.
4. **Memoria**: R6 e R7, anticipati dalla fase 4. ✅ Integrati con la PR #10; [misura su CasaOS](#misura-su-casaos-memoria) completata; PR upstream #782 aperta il 25/12/2026.
5. **Node 26**: S4, prima del 30/04/2027, se il fork è ancora in uso.
6. **Nuove falle** nel codice o nelle dipendenze: corrette quando emergono.

Sospesi: profilo minimo (F2–F7), immagine (fase 3), resto della fase 4, fase 5.

## Decisioni

| Tema | Decisione |
| --- | --- |
| Ambito del fork (25/12/2026) | Solo correzioni di sicurezza, finché un addon più leggero non lo sostituisce. Restano attivi la sincronizzazione dei domini e la pubblicazione dell'immagine |
| Funzioni attive di default (sospesa con la fase 2b) | Solo film e serie. Tutto il resto (anime, TV live, eventi, EPG, DVR, trailer…) spento davvero e attivabile da variabile nel compose |
| Piattaforma immagine | Solo `linux/amd64` |
| Registro immagine | GHCR, pacchetto **pubblico** (CasaOS non gestisce bene le immagini private; l'immagine non contiene segreti) |
| Identità dei commit | `lightwalker01 <7263833+lightwalker01@users.noreply.github.com>`, per commit e tag |
| Pull request verso `hardened` | Aperte solo quando il lavoro del ramo è completo |

## Fase 0 — Impostazioni del repository (manuali)

Da fare a mano su GitHub, dal browser, prima di attivare l'automazione. Tutti i percorsi partono dalla pagina del fork, `github.com/lightwalker01/streamvix`.

1. **Attivare le Actions.** *Actions* (barra in alto). Se compare il messaggio sui workflow dei fork, premere *I understand my workflows, go ahead and enable them*.
2. **Disattivare i workflow dell'upstream.** Sempre in *Actions*, per ciascuno di `dkhub`, `Build and Publish Docker image` (dockerhub), `release-please`, `issue-release-bump`, `Update Domains` e i tre `auto-normalization`: selezionarlo nella colonna di sinistra, menu `···` in alto a destra, *Disable workflow*. Restano nel codice ma non partono più.
3. **Ramo predefinito.** *Settings* → *General* → sezione *Default branch* → icona con le due frecce → scegliere `hardened` → *Update* e confermare.
4. **Token per il sync.** Dall'avatar in alto a destra: *Settings* → *Developer settings* → *Personal access tokens* → *Fine-grained tokens* → *Generate new token*.
   - *Token name*: `streamvix-upstream-sync`; *Expiration*: 1 anno (annotare la scadenza).
   - *Repository access*: *Only select repositories* → `lightwalker01/streamvix`.
   - *Permissions* → *Repository permissions*: *Contents* = *Read and write*, *Workflows* = *Read and write* (*Metadata* = *Read-only* si imposta da solo).
   - *Generate token* e copiare il valore: GitHub lo mostra una volta sola.
5. **Salvare il token come secret.** Nel fork: *Settings* → *Secrets and variables* → *Actions* → *New repository secret*. *Name*: `UPSTREAM_SYNC_TOKEN`; *Secret*: il valore copiato → *Add secret*.
6. **Permessi delle Actions.** *Settings* → *Actions* → *General* → *Workflow permissions*: *Read and write permissions* (serve per pubblicare su GHCR e committare i domini) → *Save*.
7. **Proteggere `hardened`.** *Settings* → *Rules* → *Rulesets* → *New ruleset* → *New branch ruleset*. *Name*: `hardened`; *Enforcement*: *Active*; *Target branches*: *Add target* → *Include by pattern* → `hardened`. Attivare *Restrict deletions*, *Block force pushes* e *Require a pull request before merging* (0 approvazioni, sei da solo). In *Bypass list* aggiungere *Repository admin*: passano i tuoi interventi d'emergenza e il workflow dei domini, che scrive con il tuo token. *Create*. I controlli CI obbligatori si aggiungono dopo A4, quando il workflow esiste.
8. **Visibilità dell'immagine.** Dopo la prima pubblicazione (A5): dall'avatar → *Your profile* → *Packages* → `streamvix` → *Package settings* → *Change visibility* → *Public*.

Checklist:

- [x] 1 Actions attive
- [x] 2 Workflow upstream disattivati (`Update Domains` era rimasto attivo: spento a mano il 25/12/2026. Non aveva mai modificato `hardened`)
- [x] 3 `hardened` predefinito
- [x] 4–5 Token e secret `UPSTREAM_SYNC_TOKEN` (da verificare alla prima esecuzione di A1)
- [x] 6 Permessi Actions in scrittura
- [x] 7 Ruleset su `hardened`
- [x] 8 Pacchetto GHCR pubblico

## Fase 1 — Automazione

| ID | Attività | Ramo | Criterio di accettazione |
| --- | --- | --- | --- |
| A1 | Workflow `sync-upstream.yml`: ogni giorno alle 23:17 UTC e a richiesta, allinea `main` all'upstream con l'API `merge-upstream`, solo in avanti | `ci/sync-upstream` | `main` coincide con l'upstream dopo ogni esecuzione; nessun altro workflow parte |
| A2 | Nello stesso workflow, porta su `hardened` solo `config/domains.json` se diverso da `main`; commit firmato `lightwalker01` e spinto con `UPSTREAM_SYNC_TOKEN` (amministratore, quindi esente dalla regola sulle PR; il commit fa partire A5) | `ci/sync-upstream` | Un commit `chore(domains): sync da upstream` per ogni cambio; nessun altro file toccato |
| A3 | Riepilogo nel *job summary* dei commit upstream non ancora valutati (esclusi gli aggiornamenti dei domini e quelli elencati in `.github/upstream-ignore.txt`) | `ci/sync-upstream` | Elenco con hash, autore e titolo |
| A4 | Workflow `ci.yml` sulle PR verso `hardened`: build TypeScript, build Docker, avvio del container e controllo di `/manifest.json` | `ci/pr-checks` | La PR non si integra se un passo fallisce |
| A5 | Workflow `docker-publish.yml`: build `linux/amd64` e push su `ghcr.io/lightwalker01/streamvix` (pubblico) a ogni tag `v*-h*` e a ogni aggiornamento dei domini | `ci/docker-publish` | Tag immagine `vX.Y.Z-hN`, `hardened`, `sha-…`; metadati OCI con l'origine |

## Fase 2 — Sicurezza

Priorità massima: da completare prima del primo rilascio `-h1`. Ordine: prima A4 (controlli automatici sulle PR, così ogni correzione viene verificata), poi S1 e S5, quindi S2, S3 e S6 insieme dopo la segnalazione privata all'autore originale. S4 va fatto prima del 30/04/2027.

| ID | Problema | Ramo | Intervento | Criterio di accettazione |
| --- | --- | --- | --- | --- |
| S1 | P1 | `fix/p1-tls` | Togliere la disattivazione globale di TLS; eccezione solo sulle chiamate che ne hanno bisogno | Nessuna assegnazione a `NODE_TLS_REJECT_UNAUTHORIZED` nel codice; i canali interessati funzionano |
| S2 | P2 | `fix/sicurezza` | Rimuovere l'esecuzione di codice remoto. Applicato: `dropload.ts` usa solo la decodifica statica | Nessun `new Function`/`eval` su contenuto scaricato (✅); estrazione su 3 titoli non verificata dal vivo: nessun link Dropload trovato durante le prove |
| S3 | P3, P4 | `fix/sicurezza` | Middleware unico con `ADMIN_TOKEN` sugli endpoint di servizio. Variazione: niente whitelist, il codice DLHD è rimosso perché il servizio non esiste più | Senza token: 401, o 403 se `ADMIN_TOKEN` non è impostato; con token: comportamento invariato (✅ anche su CasaOS) |
| S4 | P5 | `chore/p5-node26` | Passare a Node 26 LTS (alternativa: 24) | Build e avvio corretti; `engines` aggiornato |
| S5 | P17 | `fix/p17-redact-logs` | Mascherare credenziali nei log, riprendendo le PR upstream #763 e #765 | Nessuna password MFP nei log in modalità debug |
| S6 | P19 | `fix/sicurezza` | Aggiunta il 22/12/2026. `/vixsynthetic` accetta solo URL firmati dall'addon e restituisce solo playlist HLS | Senza firma: 403 (✅); riproduzione VixSrc FHD via MFP (✅ su CasaOS); la variante diretta usa la stessa firma |
| S7 | P5 | `fix/node22` | Aggiunta il 23/12/2026. Node 22 come tappa intermedia, dalla PR upstream #773 di Luca Zanon: Node 20 non riceverà la correzione di CVE-2026-111497 (esecuzione di codice da remoto nel decoder Brotli) e l'addon decomprime risposte di siti esterni | Build e avvio corretti; confronto dei link con l'istanza precedente |

### Prova su CasaOS (23/12/2026)

Container costruito dal ramo `fix/sicurezza` e confrontato con l'istanza in uso, a parità di configurazione: 3 film, 4 serie e 12 canali TV.

| Esito | Link |
| --- | --- |
| Funzionanti in entrambe | 22 |
| Rotti in entrambe | 17 |
| Assenti nella nuova, già rotti nella vecchia | 4 (uno è il link DLHD rimosso di proposito) |
| Peggiorati | 1, non confermato: ripetendo la prova il link funziona in entrambe |

VixSrc FHD funziona su 7 titoli su 7. Gli endpoint protetti rispondono come previsto.

## Fase 2b — Profilo minimo: solo film e serie (sospesa)

Le funzioni non usate oggi restano attive di default e consumano RAM anche se nessuno le chiama. In questo fork tutto ciò che non è film e serie va spento davvero: niente timer, niente download, niente processi Python, niente moduli caricati e niente cataloghi nel manifest. Ogni funzione si riaccende con una variabile nel compose.

| ID | Intervento | Ramo | Criterio di accettazione |
| --- | --- | --- | --- |
| F1 | Censimento: per ogni funzione, quali timer, endpoint, processi e cataloghi avvia | `chore/feature-inventory` | ✅ [feature-inventory.md](feature-inventory.md) |
| F2 | Risolve anche P18. Modulo unico di configurazione delle funzioni (`FEATURE_ANIME`, `FEATURE_LIVETV`, `FEATURE_EVENTS`, `FEATURE_EPG`, `FEATURE_DVR`…), tutte `false` di default | `feat/feature-flags` | Valori letti in un solo punto e stampati all'avvio |
| F3 | Avvio condizionato: timer, updater, script Python e caricamento dei moduli (con `import()` dinamico) solo per le funzioni attive | `feat/feature-flags` | Con i default: zero processi Python a riposo, nessun download TV/EPG nei log, nessun timer delle funzioni spente |
| F4 | Manifest e cataloghi coerenti: con i default solo film e serie, senza canali TV né anime | `feat/feature-flags` | `/manifest.json` contiene solo i tipi attivi |
| F5 | Provider film/serie che dipendono da Python (es. Eurostreaming, shortener con OCR) attivabili singolarmente | `feat/feature-flags` | Con Python spento i provider restanti funzionano |
| F6 | `docker-compose.yml` d'esempio con tutte le variabili commentate e i default | `feat/feature-flags` | Riaccendendo una funzione dal compose, questa torna a funzionare |
| F7 | Timeout configurabili: un valore generale e uno per provider, con i default attuali e sotto il limite di 30 s per provider. Oggi sono quasi tutti fissi (Guardoserie 1 s, CB01 5 s) | `feat/timeout-config` | Senza variabili il comportamento non cambia |

Questa fase riduce la RAM più di tutte le altre. Va misurata contro la base C0.

## Fase 3 — Immagine e container (sospesa)

| ID | Problema | Ramo | Intervento | Criterio di accettazione |
| --- | --- | --- | --- | --- |
| C0 | — | — | Misura di base dell'immagine attuale: dimensione, RSS dopo 10 minuti, picco EPG | ✅ Valori registrati sotto; manca la misura dopo 24 ore |
| C1 | P13 | `chore/p13-dockerfile` | Build multi-stage, `.dockerignore`, solo dipendenze di produzione, `pnpm-lock.yaml`, niente strumenti di compilazione nel runtime, utente non root | Immagine più piccola di C0; avvio corretto |
| C2 | — | `chore/alpine-eval` | Confronto tra base Debian slim e Alpine: dimensione, RAM, compatibilità di `curl_cffi`, `lxml` e tesseract con musl. Dopo F5, valutare anche una variante senza Python, per un profilo solo film e serie | Tabella comparativa; scelta motivata |
| C3 | P14, P6 | `chore/p14-compose` | Compose con `init: true`, `restart`, `env_file`, `mem_limit`, volume per le cache, `healthcheck` | Nessun processo zombie dopo un timeout Python; cache conservate al riavvio |

### Misure di base (C0)

Immagine `ghcr.io/lightwalker01/streamvix:sha-69aef88` (codice upstream v12.4.23 senza modifiche), host CasaOS, configurazione attuale, limite 512 MiB.

| Data | Uptime | Immagine | RAM (docker stats) | RAM picco (cgroup) | RSS processo node | Processi Python |
| --- | --- | --- | --- | --- | --- | --- |
| 20/12/2026 | 9 min | 1,48 GB | 64,5 MiB | 148 MiB | 105 MiB | nessuno |
| 20/12/2026 | 2 h (container ricreato con l'immagine `fcc0a0a`) | 1,48 GB | 190 MiB (anon 89, file 125) | 314 MiB | 136 MiB | nessuno al momento; `Live.py` e warmup OCR eseguiti nel periodo |
| da misurare | 24 h | | | | | |

In 2 ore il processo node cresce poco (+31 MiB); la parte `file` è cache del kernel, recuperabile. Il picco viene dai processi Python a breve vita (`Live.py`, warmup OCR), che partono anche con `Enable_Live_TV=false` perché quella variabile non ha effetto (P18). La misura a 24 ore dirà quanto cresce `anon` nel tempo (P7).

## Fase 4 — RAM e stabilità (sospesa, salvo R6 e R7)

| ID | Problema | Ramo | Intervento | Criterio di accettazione |
| --- | --- | --- | --- | --- |
| R1 | P8 | `fix/p8-epg` | Nessun download EPG all'avvio con cache valida; parsing in streaming | Picco EPG ridotto rispetto a C0 |
| R2 | P6 | `feat/python-queue` | Coda unica per i processi Python con concorrenza massima e timeout sull'intero gruppo di processi | Mai più di N processi Python contemporanei |
| R3 | P7 | `fix/p7-cache-limits` | Cache LRU con dimensione e scadenza al posto delle `Map` senza limite | RSS stabile dopo 24 ore di uso |
| R4 | P10 | `fix/p10-async` | `execSync`/`spawnSync` sostituiti da versioni asincrone | Il server risponde durante gli aggiornamenti |
| R5 | P16 | `fix/p16-port` | Errore esplicito se la porta è occupata | Il container termina invece di cambiare porta |
| R6 | I1 | `fix/memoria-eventi` | Riutilizzare un solo formattatore di date per eventi ed EPG (`dynamicChannels.ts`, `epg.ts`) | Con 300 eventi e 36 ricaricamenti la memoria nativa resta stabile (✅: Node 20 da 15 a 28 MiB invece di 198, Node 22 da 7 a 14 invece di 226, Node 26 da 19 a 27 invece di 284; dati prodotti identici) |
| R7 | I1 | `fix/memoria-eventi` | Programmare la volta successiva quando l'orario è già scattato (ricaricamento 02:30, pulizia 02:05, `Live.py`) | Un solo ricaricamento per scatto nei log (✅ simulando l'orario: Node 20: 02:30 da 103 a 1, 02:05 da 57 a 1; Node 22: da 168 a 1 e da 17 a 1) |

### Misura su CasaOS (memoria)

Due container avviati insieme, senza porte esposte e quindi senza traffico, entrambi con Node 20: uno senza e uno con R6 e R7. Un campione ogni 10 minuti, dalle 16:31 del 23/12/2026 alle 10:12 del 25/12/2026 (41 ore e 41 minuti). Valori in MiB.

| | Senza correzioni | Con correzioni |
| --- | --- | --- |
| Inizio | 57 | 58 |
| Massimo | 257 | 78 |
| Fine | 255 | 75 |
| Tra le 02:01 e le 02:11 del 24/12 (pulizia delle 02:05 e `Live.py` delle 02:10) | +130 | 0 |
| Tra le 02:21 e le 02:31 del 24/12 (ricaricamento delle 02:30) | +10 | 0 |
| `Live.py` delle 20:10, 22:10 e 00:10 | +12, +15, +14 | 0, 0, +1 |
| Tra le 16:21 e le 16:31 del 24/12 | 0 | +6 |

Lo scalino delle 16:31 non è spiegato. L'orario coincide con i lavori che si ripetono ogni 12 ore dall'avvio (sospetti: guida TV e cache Vavoo), ma alle 04:31 non c'era stato e non si è ripetuto nemmeno verso le 04:30 del 25/12. La misura è chiusa.

Il ciclo è visibile anche nei log dell'istanza in uso, con l'immagine precedente alla correzione: alle 10:10 del 25/12/2026 `Live.py` è partito 6 volte di fila, con attesa zero dopo ognuna delle prime cinque.

La misura copre i lavori interni, non la memoria usata durante le richieste.

## Fase 5 — Manutenibilità (sospesa)

| ID | Problema | Ramo | Intervento |
| --- | --- | --- | --- |
| M1 | P9 | `fix/p9-tmdb-key` | `TMDB_API_KEY` obbligatoria, chiave rimossa dal codice |
| M2 | P15 | `chore/p15-cleanup` | Rimozione di backup, codice morto, `jsdom`; un solo client HTTP |
| M3 | P12 | `feat/remote-validation` | Validazione di schema e host per playlist e JSON remoti |
| M4 | P11 | `refactor/split-addon` | `addon.ts` diviso in moduli senza cambiare logica; logging con livelli |
| M5 | P11 | `test/extractors` | Primi test automatici sugli estrattori più usati |
| M6 | — | `fix/etichetta-proxy` | I link VixSrc FHD che passano da MFP mostrano "Proxy (OFF)": riconoscere il proxy anche quando è codificato dentro `src` |
| M7 | — | `test/confronto-istanze` | Portare nel repository lo script che confronta due istanze sugli stessi titoli |

## Da indagare

| ID | Tema | Stato |
| --- | --- | --- |
| I1 | **Perdita di memoria nativa.** L'heap JavaScript resta a ~40 MB, cresce la memoria nativa, a scatti. Due cause trovate: (1) `loadDynamicChannels` e `purgeOldDynamicEvents` creano un `Intl.DateTimeFormat` per ogni evento, circa 27 KB nativi l'uno: con 300 eventi e 36 ricaricamenti si passa da 6 a 215 MiB su Node 20 e da 10 a 300 su Node 26, contro 19 con un formattatore riutilizzato; (2) i calcoli dell'orario successivo ignorano i millisecondi e per tutto il secondo dello scatto danno attesa zero: alle 02:30 il ricaricamento si ripete ogni 6 ms fino al secondo dopo (stimati 141 MiB, misurati 138). In 22 ore: Node 20 da 264 a 337 MiB, Node 26 da 81 a 446, Node 26 con jemalloc da 70 a 61 con massimo 183. Node 26 non è la causa; jemalloc non la elimina, ma restituisce memoria. Da spiegare: scatto delle 08:24 (sospetta EPG) ed entità di quelli ogni 2 ore. | Diagnosticata il 23/12/2026; corretta con R6 e R7; confermato dalla misura di quasi 42 ore su CasaOS, chiusa il 25/12/2026. Resta senza spiegazione uno scalino di 6 MiB |
| I2 | **Captcha uprot cambiato.** `scripts/uprot_resolver.py` e la pagina manuale `/chapta` gestiscono un captcha numerico a 3 cifre (OCR Tesseract, campo `uprot_code`); uprot.net propone ora una griglia di immagini da selezionare per categoria. Il warmup fallisce sempre (10 tentativi su 10) e uprot non viene messo in whitelist; clicka.cc funziona ancora. Il fork non implementerà il riconoscimento automatico delle immagini. Opzioni: pagina `/chapta` adattata alla griglia per la risoluzione manuale, oppure warmup uprot e provider dipendenti (MaxStream) spenti di default (fase 2b). | Sospesa con la fase 2b |

## Rilasci previsti

| Versione | Contenuto |
| --- | --- |
| `v12.4.23-h1` | Fasi 0–2 con Node 22, più le correzioni alla memoria (R6 e R7) |
| successive | Solo correzioni di sicurezza |

La parte `X.Y.Z` segue la versione upstream di partenza al momento del rilascio.

## Domande aperte

- Nessuna per ora. Le decisioni prese sono nella sezione *Decisioni*.
