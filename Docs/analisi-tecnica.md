# StreamViX — Analisi tecnica del fork

20/12/2026, aggiornata il 23/12/2026

> **Versione pubblica.** L’analisi descrive il codice di partenza (upstream v12.4.23); ✅ indica i problemi corretti nel fork. Per P2, P3, P4 e P19 le modalità di sfruttamento sono omesse finché le correzioni non arrivano al progetto originale.

## Sintesi

StreamViX funziona, ma il codice è un monolite cresciuto per accumulo: due problemi critici di sicurezza, diversi endpoint pubblici senza autenticazione e un consumo di RAM in buona parte strutturale.

- **Perimetro**: fork `lightwalker01/streamvix`, identico all’upstream `qwertyuiop8899/StreamViX` v12.4.23 (ultimo commit 17/12/2026). Circa 39.000 righe TypeScript in `src/` più circa 5.400 righe Python.
- **Rischi principali**: verifica TLS disattivata per l’intero processo, esecuzione di codice remoto non fidato, endpoint che fanno da proxy HTTP aperto, endpoint di manutenzione pubblici, runtime Node 20 fuori supporto. Sono corretti nel fork.
- **RAM (\~350 MB)**: dovuta soprattutto all’EPG caricato tutto in memoria, ai processi Python affiancati a Node e a un unico processo che carica tutti i provider insieme.
- **Raccomandazione**: correggere subito con patch puntuali, poi una riscrittura parziale mirata (configurazione del container, scheduler, EPG, cache). Una riscrittura completa non conviene finché ci si appoggia all’upstream per domini ed estrattori. Il lavoro si svolge sul ramo `hardened` del fork (vedi l’ultima sezione).

Le fonti dei contenuti sono siti di streaming non licenziati: il rischio legale ricade su chi gestisce l’istanza, ed è fuori dal perimetro tecnico di questa analisi.

## Architettura e funzionamento

StreamViX è un addon Stremio: un unico processo Node/Express che, per ogni titolo o canale richiesto, interroga decine di siti, estrae i link video e li restituisce a Stremio, eventualmente passandoli per un proxy MediaFlow (MFP).

```mermaid
flowchart LR
  S[Stremio] --> E
  subgraph C[Container Docker]
    E[Server Express<br/>addon.ts] --> H[Handler stream] --> P[22 provider<br/>+ 21 estrattori]
    E --> L[Live TV<br/>canali ed EPG] --> K[Cache<br/>Map e /tmp]
    E --> T[Scheduler<br/>~20 timer] --> Y[Processi Python<br/>OCR captcha]
  end
  S -- riproduce via --> M[MediaFlow Proxy]
  P --> X[(Oltre 80 host esterni)]
  Y --> X
  M --> X
```

Tutta la logica vive in un processo Node; scraping pesante, decifrature e OCR sono delegati a script Python lanciati come processi figli, che contano nella RAM del container.

### Cosa fa

- **Film e serie**: dato un ID IMDb o TMDB, cerca il titolo su StreamingCommunity/VixSrc, Guardaserie, GuardaHD, Guardaflix, Guardoserie, CB01, Eurostreaming, CinemaCity, ToonItalia e altri, poi estrae l’URL del flusso dai player ospitati (MixDrop, SuperVideo, Dropload, Streamtape, DoodStream, MaxStream…).
- **Anime**: AnimeUnity, AnimeWorld e AnimeSaturn, con traduzione degli ID tramite Kitsu, Jikan/MAL e il servizio di mappatura `anime.stremio-italia.eu`.
- **TV live ed eventi sportivi**: un catalogo statico (`tv_channels.json`) più canali “dinamici” ricostruiti di continuo da playlist M3U e pagine esterne (Vavoo, TVTap, DLHD/DaddyLive, Sportsonline, Sports99, ThisNot, PPV, Z/AK/X-Eventi…), con guida TV (EPG).
- **Configurazione**: l’utente compila una pagina web; le scelte (URL e password MFP, chiave TMDB, provider attivi) finiscono codificate in base64 nell’URL del manifest.

### Componenti

| Componente | Dove | Ruolo |
| --- | --- | --- |
| Server HTTP | `src/addon.ts` (10.628 righe) | Express, router Stremio, landing page, \~40 endpoint di servizio |
| Handler Stremio | `createBuilder()` in `addon.ts` | Catalogo, meta e stream; il solo handler stream occupa \~4.300 righe (3055–7368) |
| Provider | `src/providers/` (22 file) | Ricerca del titolo sui singoli siti |
| Estrattori | `src/extractors/` (21 file) + `src/extractor.ts` | Dalla pagina del player all’URL `.m3u8`/`.mpd` |
| Updater TV | `src/utils/*Updater.ts` (14 file) | Ognuno con un proprio `setInterval` che riscarica liste canali |
| EPG | `src/utils/epg.ts` | Scarica e analizza l’XML della guida TV ogni 12 ore |
| Script Python | `Live.py`, `vavoo_resolver.py`, `tvtap_resolver.py`, `ppv_streams.py`, `x_eventi.py`, `eurostreaming.py`, `uprot_resolver.py` | Lanciati come processi figli per scraping, decifratura e OCR dei captcha |
| Stato su disco | `/tmp`, `cache/`, `config/*.json` | Cache di Vavoo, TVTap, EPG e canali dinamici; si perde a ogni ricreazione del container |

### Flusso di una richiesta stream

1. Stremio chiama `/{config}/stream/{type}/{id}.json`.
2. Un middleware decodifica la configurazione e passa la richiesta al router globale, creato una sola volta all’avvio.
3. L’handler stream converte l’ID (IMDb → TMDB, Kitsu → MAL…) e lancia in parallelo i provider attivi.
4. Ogni provider cerca il titolo sul proprio sito, poi l’estrattore apre la pagina del player e ricava l’URL finale. Alcuni casi passano da Python (Eurostreaming, shortener uprot/clicka con OCR).
5. Se l’MFP è configurato, gli URL vengono riscritti per passare dal proxy; il risultato finisce in una cache in memoria.
6. Per i canali TV il percorso è diverso: l’ID viene cercato tra i canali statici e dinamici già in memoria, e il link viene risolto al volo (Vavoo, TVTap…).

### Attività in background

All’avvio partono una ventina di timer: aggiornamento cache Vavoo e TVTap (12 h), EPG (12 h), controllo dei file canali (5 min), PPV (5 min), X-Eventi (20 min), Z/AK-Eventi (30 min), gli updater sportivi e il warmup dei captcha uprot/clicka (ogni 60 s). Molti di questi avviano un processo Python a ogni giro.

## Chiamate esterne e servizi usati

L’addon dipende da oltre 80 host esterni, quasi tutti siti di terzi senza garanzia di stabilità. I domini dei siti principali cambiano spesso e sono tenuti aggiornati da un workflow dell’upstream.

| Categoria | Host / servizio | Uso | Configurabile |
| --- | --- | --- | --- |
| Metadati | `api.themoviedb.org` (TMDB) | Titoli, anni, conversione degli ID | Chiave da `TMDB_API_KEY`; altrimenti usa una chiave scritta nel codice |
| Metadati | `v3-cinemeta.strem.io`, `kitsu.io`, `api.jikan.moe`, `arm.haglund.dev` | ID e titoli di film e anime | No |
| Metadati | `anime.stremio-italia.eu` | Mappatura anime → provider | `provider_urls.json` |
| Film e serie | `vixsrc.to` / `vixcloud.co`, `guarda-serie.ovh`, `mostraguarda.stream`, `guardaplay.autos`, `guardoseries.autos`, `evrostreamings.lol`, `cb01net.lol`, `cinemacity.cc`, `toonitalia.xyz` | Ricerca titoli | `config/domains.json` |
| Anime | `animeunity.so`, `animeworld.ac`, `animesaturn.net` | Ricerca titoli ed episodi | `config/domains.json` |
| Player video | MixDrop, SuperVideo, Dropload, Streamtape, DoodStream, MaxStream, StreamHG | Estrazione URL `.m3u8` | No |
| Shortener | `uprot.net`, `clicka.cc`, `stayonline.pro`, `safego.cc` | Sblocco link con OCR del captcha | URL di warmup via env |
| TV live | `vavoo.to`, TVTap, `dlstreams.pk` / DaddyLive, `newkso.ru`, Sportsonline, Sports99, ThisNot, `cdn-live.tv`, Pluto TV, RAI, Mediaset, Sky | Liste canali e risoluzione dei link | Parzialmente via env (`*_ENV_URL`, `MPDX_URL`, `RM_SOURCE_URL`…) |
| Guida TV | `github.com/qwertyuiop8899/TV` (`epg.xml`) | EPG | `config/epg_config.json` |
| Asset upstream | `raw.githubusercontent.com/qwertyuiop8899/*`, `realbestia1/easystreams`, `jsdelivr`, `imgur` | Loghi e `provider_urls.json` remoto | Parzialmente |
| Proxy | MediaFlow Proxy (tuo), FlareSolverr (opzionale), proxy SOCKS/HTTP | Inoltro e aggiramento di Cloudflare | `MFP_URL`, `MFP_PSW` |
| Ecosistema stremio-italia | `streamvix.stremio-italia.eu`, `tvvoo`, `toastflix`, `dmv`, `streamlists` | Link e banner verso altri servizi | No |

Tre conseguenze pratiche:

- **Dipendenza dall’upstream a runtime**: EPG, `provider_urls.json` e loghi arrivano dai repository dell’autore. Se l’upstream sparisce o cambia, il fork smette di funzionare in parte anche senza aggiornarlo.
- **Domini letti dal file locale**: `domains.json` viene letto dal disco del container (cache di 12 h). Per avere un dominio aggiornato serve ricostruire l’immagine dopo il sync.
- **Superficie di fiducia ampia**: playlist e JSON remoti vengono usati così come arrivano, senza validazione, e in un caso il JavaScript scaricato veniva eseguito (P2, corretto).

## Problemi trovati

Su tutta la codebase emergono 19 problemi: 2 critici, 4 alti, 8 medi e 5 bassi. I due critici permettono, nelle condizioni sbagliate, di intercettare il traffico o di eseguire codice sul server.

| ID | Gravità | Problema e impatto | Dove |
| --- | --- | --- | --- |
| P1 | Critica | **TLS disattivato per tutto il processo.** ✅ Corretto. Alla prima chiamata DLHD viene impostato `NODE_TLS_REJECT_UNAUTHORIZED=0`: da quel momento nessuna connessione HTTPS verifica i certificati, comprese quelle verso TMDB, GitHub e il tuo MFP (con password). Altri 6 punti disattivano la verifica localmente. | `src/extractors/dlhd.ts:47` |
| P2 | Critica | **Esecuzione di codice remoto non fidato.** ✅ Corretto. Se la decodifica statica falliva, l’estrattore di Dropload eseguiva il JavaScript scaricato con i pieni privilegi di Node: un host compromesso o malevolo poteva eseguire comandi nel container. | `src/extractors/dropload.ts` |
| P3 | Alta | **Proxy HTTP aperto (DLHD).** ✅ Corretto. Gli endpoint di DLHD scaricavano indirizzi scelti dal chiamante, senza autenticazione: l’istanza poteva essere usata come proxy o per sondare la rete interna. | `src/addon.ts`, `src/extractors/dlhd.ts` |
| P4 | Alta | **Endpoint di manutenzione pubblici.** ✅ Corretto. Aggiornamenti, ricaricamenti, pulizie e parte dell’area `/admin/` non chiedevano token e avviavano download o processi Python: poche richieste bastavano a saturare CPU e RAM. | `src/addon.ts` |
| P5 | Alta | **Runtime fuori supporto.** ✅ Corretto con Node 22, in attesa di Node 26. L’immagine base è `node:20-slim`; Node 20 ha concluso il supporto ad aprile 2026 e non riceve più patch di sicurezza, compresa quella per CVE-2026-111497 nel decoder Brotli. | `Dockerfile` |
| P6 | Media | **Processi Python senza controllo.** Nessun limite di concorrenza (Eurostreaming ne avvia uno per richiesta, più un secondo solo per stampare la versione). Al timeout il processo riceve SIGKILL e i suoi figli (es. tesseract) restano orfani; Node come PID 1 non li raccoglie e diventano zombie. | `eurostreaming-provider.ts`, `shortenerResolver.ts`, `addon.ts` |
| P7 | Media | **Cache senza limite.** `dynamicStreamCache`, `vavooCleanCache`, `lastIpByStreamId`, `tvtapStreamCache`, `pageCache` di Toon (HTML interi), cache di CB01, Freeshot e anime-core non vengono mai svuotate: la memoria cresce con il traffico. | vari file |
| P8 | Media | **EPG in blocco.** L’XML della guida (circa 40 MB secondo i commenti del codice) viene tenuto in memoria due volte e analizzato in un colpo solo. Il controllo usa `initialized`, che parte a `false`: l’EPG viene riscaricato a ogni avvio anche con la cache valida. | `src/utils/epg.ts:206–240` |
| P9 | Media | **Chiave TMDB nel codice.** La stessa chiave è scritta in 8 punti e condivisa da tutte le istanze pubbliche: se viene limitata o revocata, smettono di funzionare tutte. | `addon.ts`, `guardaserie-provider.ts`, `cinemacity-provider.ts`, `trailerProvider.ts` |
| P10 | Media | **Chiamate che bloccano il server.** `execSync` (fino a 60 s) e `spawnSync` fermano l’event loop: durante l’esecuzione l’addon non risponde a nessuno. | `src/addon.ts:1239`, `9190`, avvio di `Live.py` |
| P11 | Media | **Codice difficile da mantenere.** `addon.ts` ha 10.628 righe e il solo handler stream circa 4.300. Nel codice ci sono 995 `any`, 148 `catch` vuoti, 1.434 `console.log` senza livelli e nessun test. Ogni modifica è rischiosa e i guasti passano in silenzio. | `src/addon.ts` |
| P12 | Media | **Contenuti remoti non validati.** Playlist M3U, JSON e pagine esterne vengono salvati e serviti così come arrivano, comprese le chiavi DRM aggiunte agli URL. Una sorgente compromessa può iniettare canali o link arbitrari. | updater in `addon.ts` e `src/utils/` |
| P13 | Bassa | **Dockerfile.** Manca `.dockerignore` (`.git` e i backup finiscono nell’immagine). Restano installati `build-essential`, `python3-dev` e `libtesseract-dev`, oltre alle dipendenze di sviluppo. Installa con pnpm ma nel repository c’è solo `package-lock.json` di npm. `pnpm add undici@6.19.8` è superfluo e `PYTHONPATH` è fisso su Python 3.11. | `Dockerfile` |
| P14 | Bassa | **docker-compose minimale.** Niente `restart`, `init`, `env_file`, limite di memoria o volume: le cache si perdono a ogni ricreazione del container e vengono riscaricate. | `docker-compose.yml` |
| P15 | Bassa | **Codice morto e duplicato.** 11 file di backup versionati, blocchi marcati “(RIMOSSO)”, lo script `start` non più usato, `jsdom` tra le dipendenze ma mai importato, quattro client HTTP diversi (axios, node-fetch, undici, got-scraping). Il parser M3U di Z-Eventi e AK-Eventi è copiato pari pari. | tutto il repository |
| P16 | Bassa | **Porta che cambia da sola.** Se la 7860 è occupata, il server prova fino alla 7870 senza fermarsi: nel container resta in ascolto su una porta non pubblicata e sembra spento. | `src/addon.ts:9686` |
| P17 | Bassa | **Password MFP nell’URL.** ✅ Mascherata nei log; resta nell’URL. La configurazione, password MFP compresa, viaggia in base64 nell’URL del manifest e finisce nei log quando il debug è attivo. È un limite di Stremio, ma va tenuto presente prima di condividere il link o i log. | middleware in `src/addon.ts` |
| P18 | Media | **Variabili documentate senza effetto.** `Enable_Live_TV`, `ANIMEUNITY_ENABLED`, `ANIMESATURN_ENABLED` e `BOTHLINK` sono nel README ma il codice non le legge (le ultime tre solo da `src/utils/config.ts`, che nessuno importa). `DISABLE_LIVE_EVENTS` è fissata a `false` nel codice. Le funzioni si scelgono per utente dalla pagina di configurazione, ma aggiornamenti e processi in background partono sempre: oggi non c’è modo di spegnerli. | `src/addon.ts:61`, `src/utils/config.ts`, `README.md` |
| P19 | Alta | **Proxy HTTP aperto (VixSrc).** ✅ Corretto. Trovato il 22/12/2026: `/vixsynthetic` aveva lo stesso difetto di P3, su una funzione usata per film e serie. | `src/addon.ts`, `src/extractor.ts` |

### Correzioni di sicurezza e verifiche

Stato al 23/12/2026. Ogni difetto è stato riprodotto in locale sul codice di partenza e riprovato dopo la correzione.

| ID | Correzione nel fork | Prima | Dopo |
| --- | --- | --- | --- |
| P1 | Verifica TLS non più disattivata per tutto il processo; con la rimozione di DLHD sparisce anche l’eccezione locale | — | Nessuna occorrenza di `NODE_TLS_REJECT_UNAUTHORIZED` nel codice |
| P2 | Solo decodifica statica in `dropload.ts` | Codice della pagina eseguito | Non eseguito; una pagina regolare di prova dà lo stesso URL |
| P3 | Rimossi endpoint, estrattore e link di DLHD: il servizio non esiste più | Contenuto interno restituito | 404 |
| P4 | `src/utils/adminGuard.ts`: serve `ADMIN_TOKEN`; se manca, gli endpoint sono disattivati | 200 senza token | 403 senza `ADMIN_TOKEN` configurato, 401 con token errato, 200 con token corretto |
| P19 | `src/utils/urlSigning.ts`: `/vixsynthetic` accetta solo URL firmati dall’addon (HMAC) e restituisce solo playlist HLS | Contenuto interno restituito | 403 senza firma; una playlist firmata funziona |

#### Dropload: perché il codice è stato tolto e non isolato

Il blocco rimosso era l'ultimo tentativo dell'estrattore, usato solo quando la pagina contiene uno script compresso `eval(function(p,a,c,k,e,d)…` e la decodifica statica non trova l'indirizzo. Era chiamato "sandbox", ma `new Function` nascondeva solo `window` ed `eval`: il codice scaricato vedeva comunque `process`.

I casi reali che copriva non sono documentati: il blocco è già nel primo caricamento del file (settembre 2025). In teoria serviva per varianti anomale di quel formato. Quello standard è coperto dalla libreria `unpacker`, che sostituisce solo testo e non esegue nulla.

| Alternativa | Isolamento | Costo |
| --- | --- | --- |
| Modulo `vm` di Node | Insufficiente: non è una barriera di sicurezza | Nessuno |
| QuickJS in WebAssembly | Buono: motore separato, senza accesso a file, rete o processo | Una dipendenza e memoria a ogni uso |
| `isolated-vm` | Buono | Modulo nativo, da ricompilare a ogni cambio di Node |
| Processo separato con permessi ridotti | Dipende dalla configurazione | Più lento, più RAM |

Senza un caso reale noto, una sandbox aggiungerebbe codice non verificabile: per questo il blocco è stato rimosso. Se un link valido non funzionasse, il primo passo è estendere la decodifica statica; QuickJS, con limiti di tempo e memoria, è l'alternativa se non bastasse.

#### Effetti e limiti

- I link VixSrc FHD generati dall’addon scadono al riavvio. Per mantenerli validi, o con più repliche dietro un bilanciatore, impostare `STREAMVIX_URL_SIGNING_KEY`.
- Gli URL verso il proxy MFP configurato dall’utente vengono firmati: chi indica un proprio host come MFP può farlo contattare dall’addon, ma riceve solo playlist HLS.
- `/live/reload` e `/static/reload` restano senza token: li usano gli updater interni e rileggono solo file già sul disco.
- `/chapta` ha un token separato, `CHAPTA_TOKEN`: va impostato se l’istanza è raggiungibile da Internet.
- `LIVE_UPDATE_TOKEN`, `PPV_RELOAD_TOKEN` e `STATIC_RELOAD_TOKEN`, se impostati, restano validi per i rispettivi endpoint.
- `/debug/fetch` (documentato in `DEBUG_FETCH.md`) è per scelta un proxy con autenticazione: è spento finché `DEBUG_PROXY_TOKEN` non è impostato. In produzione va lasciato spento, perché chi ha il token può raggiungere anche la rete interna.
- Tre canali statici puntano ancora a DLHD attraverso il proxy MFP dell’utente.

## Consumo di RAM

> Aggiornamento del 23/12/2026: alle cause strutturali si aggiungono due difetti che fanno crescere la memoria nativa nel tempo. Entrambi sono corretti; diagnosi e misure sono in [execution-plan.md](execution-plan.md), voce I1.

I circa 350 MB osservati sono coerenti con la struttura del progetto: tre fattori si sommano. Le cifre che seguono vengono dalla lettura del codice, non da misure; per i numeri reali c’è `/admin/heap-snapshot`, attivabile impostando `ADMIN_TOKEN`.

- **EPG (P8)**: durante l’aggiornamento convivono il buffer scaricato, la stringa decodificata e gli oggetti analizzati. Per un file da 40 MB il picco può superare i 100 MB. Dopo il picco V8 raramente restituisce la memoria al sistema, quindi l’RSS del container resta alto.
- **Processi Python (P6)**: ogni interprete con `curl_cffi`, `lxml` e `requests` occupa indicativamente 30–60 MB. All’avvio ne girano diversi insieme (Vavoo, TVTap, `Live.py`, PPV, warmup OCR), più uno per ogni richiesta Eurostreaming. Rientrano nel conteggio del container.
- **Base di Node**: un solo processo carica tutti i provider, gli estrattori e circa 20 timer, con dipendenze pesanti (cheerio, got-scraping, winston, axios…). A questo si aggiungono le cache senza limite (P7), che crescono lentamente con l’uso.

Interventi rapidi, senza toccare il codice (verificati nel codice; altre variabili citate nel README non hanno effetto, vedi P18):

| Variabile o impostazione | Effetto |
| --- | --- |
| `NODE_OPTIONS=--max-old-space-size=192` | Obbliga V8 a fare garbage collection prima e a tenere l’heap più compatto |
| `STREAMVIX_DISABLE_UPROT_WARMUP=1` | Toglie il processo OCR periodico del warmup uprot/clicka |
| `"enabled": false` in `config/epg_config.json` | Elimina il picco dell’EPG, se non ti serve la guida TV; il file però è dentro l’immagine, quindi va montato come volume |
| `PPV_ENABLE` e `TVTAP_ENABLE` lasciati a `0` | Evita i relativi processi Python (sono già spenti di default) |
| `mem_limit` nel compose | Rende il limite esplicito invece di scoprirlo quando il sistema va sotto pressione |

## Possibili soluzioni

La strada consigliata è in due tempi: patch puntuali subito sui problemi critici e alti, poi una riscrittura parziale limitata all’infrastruttura (container, scheduler, EPG, cache), lasciando intatti provider ed estrattori per restare allineati all’upstream.

### Confronto delle opzioni

| Opzione | Copre | Impegno indicativo | Conflitti con l’upstream | Quando ha senso |
| --- | --- | --- | --- | --- |
| Patch puntuali | P1–P5, P8–P10, P13, P14, P16 | 1–2 giorni | Bassi: poche righe in punti stabili | Sempre, come primo passo |
| Riscrittura parziale | Anche P6, P7, P12 e metà di P11 | 2–4 settimane | Medi: `addon.ts` va spezzato in moduli | Se intendi gestire il fork per anni |
| Riscrittura completa | Tutto | 2–3 mesi | Totali: il sync diventa un port manuale | Solo se abbandoni l’upstream |

### Patch puntuali

1. **P1** — togliere `process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'` e, se serve, passare un `https.Agent({ rejectUnauthorized: false })` solo alle chiamate DLHD. ✅
2. **P2** — rimuovere l’esecuzione di codice remoto, mantenendo i metodi di estrazione statici già presenti. ✅
3. **P3, P4, P19** — un unico middleware che richiede `ADMIN_TOKEN` sugli endpoint di servizio; DLHD rimosso; URL firmati per `/vixsynthetic` (una whitelist di host non è possibile, perché l’URL può passare dal proxy MFP dell’utente). ✅
4. **P5, P13** — passare a `node:26-slim` (LTS attiva fino a ottobre 2027, supporto fino ad aprile 2029; Node 22 termina ad aprile 2027) con build multi-stage: compilazione in uno stadio, runtime con solo `dist/`, dipendenze di produzione e pacchetti Python. Aggiungere `.dockerignore`, togliere `pnpm add undici` e generare un `pnpm-lock.yaml`.
5. **P6, P14** — nel compose: `init: true`, `restart: unless-stopped`, `env_file: .env`, `mem_limit`, un volume per `cache/` e un `healthcheck` su `/manifest.json`.
6. **P8** — nel controllo iniziale di `updateEPG` usare `lastUpdate` invece di `initialized`, così la cache valida evita il download all’avvio.
7. **P9** — rendere obbligatoria `TMDB_API_KEY` (gratuita) e togliere la chiave dal codice.
8. **P10** — sostituire `execSync` con le versioni asincrone già presenti nel file (`execFilePromise`).
9. **P16** — eliminare il tentativo automatico sulle porte successive e terminare con errore.

### Riscrittura parziale

- **Struttura**: spezzare `addon.ts` in moduli (server ed endpoint, handler catalogo/meta/stream, live TV, scheduler) senza cambiare logica. Provider ed estrattori restano dove sono: è lì che arrivano le correzioni dell’upstream.
- **Scheduler unico**: una coda con concorrenza massima per i processi Python (per esempio 2), timeout che chiude l’intero gruppo di processi, nessun job all’avvio prima che il server sia pronto.
- **EPG in streaming**: passare la risposta HTTP direttamente al parser SAX (già usato), senza tenere il file intero in memoria.
- **Cache uniformi**: una sola implementazione LRU con dimensione massima e scadenza (`cacheable` è già tra le dipendenze), al posto delle 41 `Map` sparse.
- **Validazione degli input remoti**: controllo di schema e host ammessi prima di salvare canali dinamici.
- **Pulizia**: un solo client HTTP, logging con livelli tramite `winston` (già presente), rimozione di backup e codice morto, primi test sugli estrattori più usati.

### Riscrittura completa

Conviene solo se decidi di staccarti dall’upstream. Il valore del progetto sta nella conoscenza dei siti (domini, offuscamenti, header, chiavi), che cambia ogni settimana e che oggi qualcun altro mantiene al posto tuo. Riscrivendo da zero ti prendi tutto quel lavoro in carico per sempre.

## Strategia di fork e sincronizzazione

Il fork si divide in due rami (decisione del 20/12/2026). `main` resta una copia esatta dell’upstream. `hardened` raccoglie correzioni e ottimizzazioni e riceve in automatico solo gli aggiornamenti dei domini. Tutto il resto dell’upstream si valuta a mano.

### Stato dell’upstream

Il maintainer accetta contributi, ma da metà ottobre ne integra pochissimi. Le PR di sicurezza e manutenzione restano ferme: per questo il fork non può contare sull’accoglimento delle patch.

- Su 549 PR, 82 vengono da persone esterne e 46 sono state integrate. Le altre sono quasi tutte generate da bot.
- Le PR tecniche piccole passano in fretta: per esempio, 9 PR di ottimizzazione (EPG, cache, diagnostica) sono state integrate il giorno dopo, a maggio 2026.
- L’ultima PR esterna integrata risale al 17/10/2026. Da allora l’autore ha fatto un solo commit, il banner donazioni del 13/12/2026.
- Restano aperte da mesi #763 e #765 (credenziali nei log), #771 (timeout HTTP) e #773 (Node 22).
- Negli ultimi 50 commit, 47 sono aggiornamenti automatici di `domains.json` e solo 3 sono modifiche dell’autore.

### Organizzazione dei rami

```mermaid
flowchart LR
  U[Upstream<br/>qwertyuiop8899] -- sync automatico --> M[main del fork<br/>copia esatta]
  M -- domains.json, automatico --> H[hardened<br/>ramo predefinito]
  M -. cherry-pick, a mano .-> H
  W[Ramo di lavoro] -- pull request --> H
  H -- build automatica --> I[Immagine GHCR<br/>tag vX.Y.Z-hN]
```

Le frecce continue sono automatiche, quella tratteggiata è una scelta manuale; ogni modifica nasce su un ramo di lavoro e arriva su `hardened` con una pull request.

1. **`hardened` come ramo predefinito del fork.** Mostra il README con il disclaimer e fa partire le pianificazioni dai workflow del fork, non da quelli dell’upstream.
2. **Sync automatico di `main`.** Un workflow pianificato su `hardened` allinea `main` all’upstream con l’API `merge-upstream`. Serve un token personale con permessi *Contents* e *Workflows*, perché il token standard delle Actions non può aggiornare file in `.github/workflows`. I workflow dell’upstream (`dkhub`, `dockerhub`, `release-please`, `issue-release-bump`, `update-domains`, `auto-normalization*`) vanno disattivati nel fork, altrimenti partirebbero a ogni sync.
3. **Domini in automatico su `hardened`.** Dopo il sync, se `config/domains.json` di `main` è diverso da quello di `hardened`, il workflow copia solo quel file, crea un commit e avvia la ricostruzione dell’immagine. Nessun merge, quindi nessun conflitto possibile.
4. **Altri aggiornamenti a mano.** Il workflow produce un riepilogo dei commit dell’upstream non ancora valutati. Quelli utili si portano con `cherry-pick` e si registrano nel changelog.
5. **Versioni proprie.** Tag `vX.Y.Z-hN`: `X.Y.Z` è la versione upstream di partenza, `N` il numero di rilascio del fork (es. `v12.4.23-h1`). Il changelog vive in `Docs/`.
6. **Immagine Docker propria.** La pubblicazione su GitHub Container Registry (`ghcr.io/lightwalker01/streamvix`) parte dai tag e dagli aggiornamenti dei domini; non servono account Docker Hub.
7. **Immagine ridotta.** Build multi-stage su Node 26 (LTS attiva), poi confronto misurato tra base Debian slim e Alpine. Una base distroless non è praticabile finché servono Python e tesseract.

### Segnalazioni all’upstream

P1–P4 e P19 sono stati segnalati in privato all’autore, che non segue più attivamente il progetto. Le correzioni verranno proposte come PR dopo la prova su un’installazione reale e l’integrazione in `hardened`. Per P5 e P17 basta sostenere le PR già aperte (#773, #763, #765). Le altre patch si possono proporre come PR piccole e disattivate di default, sul modello di quelle già integrate.

### Quando rivedere la strategia

Il sync perde valore se l’upstream si ferma per più di qualche settimana, se ristruttura il codice al punto da rendere inutilizzabili i cherry-pick, o se introduce comportamenti non disattivabili da configurazione.
