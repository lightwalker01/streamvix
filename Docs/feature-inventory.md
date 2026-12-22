# Censimento delle funzioni (F1)

Base: `hardened` al commit `3fa85af` (codice upstream v12.4.23). Data: 22/12/2026. Riferimenti: [execution-plan.md](execution-plan.md), fase 2b.

Quasi tutto il lavoro in background riguarda TV live ed eventi, e parte comunque, qualunque cosa l'utente scelga nella pagina di configurazione. La maggior parte degli updater è legata a un solo interruttore, `DISABLE_LIVE_EVENTS`, che però è fissato a `false` nel codice (`src/addon.ts:62`, problema P18). Renderlo configurabile, con default "spento" nel fork, elimina da solo la maggior parte di timer, download e processi Python.

## Cosa parte senza che l'utente lo chieda

Le scelte nella pagina di configurazione (Live TV, anime, provider) filtrano solo le risposte: non fermano nessuna di queste attività.

| Funzione | Attività in background | Processi Python | Interruttore oggi | Default |
| --- | --- | --- | --- | --- |
| TV live, canali statici | Controllo del file canali ogni 5 min (`[WATCH]`) | — | nessuno | acceso |
| TV live, cache Vavoo | All'avvio (bloccante, `execSync`) e ogni 12 h | `vavoo_resolver.py --build-cache` | nessuno | acceso |
| TV live, cache TVTap | All'avvio e ogni 12 h | `tvtap_resolver.py --build-cache` | `TVTAP_ENABLE` | spento |
| Guida TV (EPG) | All'avvio (sempre, anche con cache valida) e ogni 12 h; XML di ~40 MB | — | `enabled` in `config/epg_config.json` (dentro l'immagine) | acceso |
| Eventi live (`Live.py`) | All'avvio dopo la cache Vavoo, poi ogni 2 h dalle 08:10; pulizia eventi vecchi | `Live.py` | `DISABLE_LIVE_EVENTS` (fisso a `false`) | acceso |
| Eventi, updater SportzX | Ogni 15 min | — | `DISABLE_LIVE_EVENTS` | acceso |
| Eventi, updater Freeshot | Ogni 30 min | — | `DISABLE_LIVE_EVENTS` | acceso |
| Eventi, updater MediaHosting | Ogni 30 min | — | `DISABLE_LIVE_EVENTS`, `DISABLE_MH` | acceso |
| Eventi, updater SportStream | Ogni 30 min (salta il lavoro senza `SPS_ENV`) | — | `DISABLE_LIVE_EVENTS`, `DISABLE_SPS` | acceso |
| Eventi, updater RM / RMh | Programmato (salta senza `RM_SOURCE_URL*`) | — | `DISABLE_LIVE_EVENTS` | acceso |
| Eventi, updater MPDz / MPDp | Ogni 23 min (saltano senza `ZSKY_ENV_URL` / `PSKY_ENV_URL`) | — | `DISABLE_LIVE_EVENTS` | acceso |
| Eventi, updater Pacc | Programmato (salta senza `PARTITE_ENV`) | — | `DISABLE_LIVE_EVENTS` | acceso |
| Eventi, ThisNot | Ogni 2 h | — | `THISNOT_ENABLE` | spento |
| Eventi, Sports99 | Ogni 15 min | — | `SP99_ENABLE` | spento |
| Eventi, PPV | Ciclo periodico | `ppv_streams.py` | `PPV_ENABLE` | spento |
| Eventi, Z / AK / X-Eventi | Periodico se è impostato l'URL | `x_eventi.py` (X-Eventi) | presenza di `ZEVENTI_ENV_URL`, `AK_ENV_URL`, `X_EVENTI_URL` | spento |
| Shortener uprot / clicka | Controllo ogni 60 s; warmup ogni 7 h 30 min se riesce, ogni 30 min se fallisce | `scripts/uprot_resolver.py` con OCR Tesseract | `STREAMVIX_DISABLE_UPROT_WARMUP=1` | acceso |

Gli updater che "saltano" senza URL partono comunque: il timer gira e scrive nei log, ma non scarica nulla.

## Cosa lavora solo quando arriva una richiesta

| Funzione | Lavoro per richiesta | Processi Python | Scelta per utente (pagina di configurazione) |
| --- | --- | --- | --- |
| Film e serie | Ricerca su StreamingCommunity/VixSrc, Guardaserie, GuardaHD, Guardaflix, Guardoserie, CB01, CinemaCity, ADN, VidXgo, ToonItalia, TOON; estrazione dai player | Eurostreaming: `eurostreaming.py` a ogni richiesta | `disableVixsrc`, `*Enabled` per provider |
| Link MaxStream via uprot | Risoluzione dello shortener (veloce solo se l'IP è in whitelist) | `scripts/uprot_resolver.py` | — |
| Trailer | Ricerca su TMDB | — | `trailerEnabled` (attivo di default) |
| Anime | AnimeUnity, AnimeSaturn, AnimeWorld; mappatura Kitsu/MAL | — | `animeunityEnabled`, `animesaturnEnabled`, `animeworldEnabled` |
| TV live | Risoluzione del canale (Vavoo, DLHD, TVTap…) | `tvtap_resolver.py` per TVTap | `disableLiveTv` |
| DVR | Registrazione tramite EasyProxy | — | `dvrEnabled` |
| Donazioni | Stream con link di donazione aggiunto alle risposte | — | nessuna |

## Manifest

Il manifest dichiara sempre i tipi `movie`, `series`, `tv`, `anime`, i prefissi `tt`, `kitsu`, `tv`, `mal`, `tmdb`, `dvr` e sei cataloghi `tv` (canali, live, eventi e le rispettive ricerche), anche quando TV ed eventi non servono.

## Proposta per F2–F6

In ordine di rapporto tra beneficio e modifiche, così da toccare il meno possibile i file dell'upstream:

1. **`DISABLE_LIVE_EVENTS` dalla variabile d'ambiente**, con default "spento" nel fork: una riga in `src/addon.ts`. Ferma `Live.py`, il suo scheduler e tutti gli updater degli eventi.
2. **`FEATURE_LIVETV`** (default spento): avvio condizionato di cache Vavoo, controllo del file canali ed EPG; cataloghi e tipo `tv` tolti dal manifest.
3. **`FEATURE_UPROT`** (default spento): niente warmup né OCR; provider che dipendono da uprot (MaxStream) esclusi. Collegato a I2.
4. **`FEATURE_ANIME`** (default spento): tipo `anime` e prefissi `kitsu`/`mal` tolti dal manifest, provider anime esclusi.
5. **`FEATURE_TRAILER`, `FEATURE_DONATION`**: valutare il default spento.
6. **Compose d'esempio** con tutte le variabili commentate (F6).

Criterio di riuscita, con i default: nessun processo Python a riposo, nessun download di TV, eventi o EPG nei log, nessun timer delle funzioni spente; misura della RAM confrontata con C0.
