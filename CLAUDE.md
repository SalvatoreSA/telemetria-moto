# Piega — guida per chi lavora al progetto (persone e assistenti)

Questo file si carica da solo all'inizio di ogni conversazione di Claude Code. È il punto di
partenza: dice cosa è il progetto, le regole che non si discutono e dove trovare il resto.
**Prima di cambiare una parte, leggi il documento di quella parte** (tabella sotto): il progetto ha
molti legami non ovvi fra file, e sono scritti lì.

## In breve

Piega è una PWA di telemetria per moto: dal telefono fissato al manubrio misura velocità,
posizione, **piega** (misurata dal giroscopio, non calcolata) e forze G; giri da soli e in gruppo,
posizione live, allarme caduta, condivisione e ricerca dei giri pubblici, backoffice per l'admin.
- Sito: https://salvatoresa.github.io/telemetria-moto/ (GitHub Pages, ramo `main`, nessuna build)
- Repository: `SalvatoreSA/telemetria-moto`
- Backend: Supabase, progetto `cipomofjapihjneruiqg` (Postgres con RLS, funzioni edge Deno, push)
- Frontend: JavaScript ES module puro, Leaflet, supabase-js (in `vendor/`), IndexedDB

## Regole del proprietario (valgono sempre)

1. **Rispondi in italiano.** Testi dell'app, commenti nel codice e messaggi di commit in italiano.
2. **Mai chiedere di incollare segreti in chat.** Se serve una chiave, manda il link e chiedi di
   aggiungerla da solo (env file o segreti dell'ambiente). Non leggere file `.env`; restano fuori da git.
3. **Mai nel repository o in chat**: chiave service role, chiave VAPID privata, password del database.
4. **Modifiche al database**: autorizzate in anticipo, ma vanno **sempre riassunte** al proprietario
   (cosa è cambiato e perché). Ogni modifica è una migrazione in `supabase/migrations/`.
5. **Niente informazioni del dispositivo**: nessuna soluzione basata su modello/user agent/versione.
   Si usano capacità (media query, `maxTouchPoints`, API presenti) e dati misurati.
6. Login **solo nome utente + password** (nessuna email per l'utente). Il nome visibile è libero.
7. Solo web (nessuna app negli store), nessun circuito per ora.
8. L'email del proprietario è privata: non va mai in richieste esterne, codice o commit.
9. Nessun identificativo di modello nei commit, nel codice o nei documenti.

Decisioni di prodotto e il loro perché: `docs/DECISIONI.md`.

## Dove sta cosa

| Devi toccare… | Leggi prima | File principali |
|---|---|---|
| Struttura, navigazione, cache, layout telefono/PC | `docs/ARCHITETTURA.md` | `js/app.js`, `js/api.js`, `js/ui.js`, `css/app.css`, `sw.js` |
| Piega, G, calibrazione, caduta, sensori | `docs/SENSORI.md` | `js/recorder.js`, `test/sim-lib.mjs`, `test/sim-recorder.mjs`, `test/replay.mjs` |
| Database, regole di accesso, funzioni edge, admin | `docs/DATI.md` | `supabase/migrations/`, `supabase/functions/`, `js/api.js` |
| Test, pubblicazione, SQL, diagnostica, ambiente | `docs/OPERAZIONI.md` | `scripts/`, `test/` |
| Pagine del giro, home, impostazioni, preparazione | `docs/ARCHITETTURA.md` | `js/views/ride.js`, `js/views/ride-sheets.js`, `js/views/home.js`, `js/views/settings.js`, `js/views/start.js`, `js/views/diary.js`, `js/recap.js` |
| Voto delle curve, voce nel casco, garage | `docs/ARCHITETTURA.md`, `docs/DATI.md` | `js/score.js`, `js/voice.js`, `js/garage.js`, `js/bikes.js`, `js/views/garage.js` |
| Voce fra piloti | `docs/ARCHITETTURA.md`, `docs/DATI.md` | `js/radio.js`, `js/voice-gate.js`, `api.voiceChannel` |
| Strade belle, giro ad anello, percorsi, luoghi | `docs/STRADE.md` | `js/roads.js`, `js/roadnet.js`, `js/places.js`, `js/route.js`, `js/views/explore.js`, `js/views/road.js`, `scripts/strade.mjs` |
| Fantasma in sella, replay 3D, video della curva | `docs/ARCHITETTURA.md` (Flussi), `docs/STRADE.md` | `js/ghost.js`, `js/path3d.js`, `js/replay3d.js`, `js/roadfit.js`, `js/world3d.js`, `js/bike3d.js` |
| Cosa è fatto, cosa manca, limiti noti | `docs/STATO.md` | — |
| Funzioni dal punto di vista di chi usa l'app | `README.md` | — |

## Prima di chiudere un lavoro (checklist)

- `npm test` (simulatore sensori + tracce): tutti i controlli devono passare.
- Se tocchi l'interfaccia: e2e locale (`SAFE=1 node test/e2e.cjs`, con server su :8080; o solo le parti toccate, es.
  `node test/e2e.cjs giro pc`) e guarda le schermate (`SHOTS=cartella`), sia telefono sia PC.
- Se tocchi il database: migrazione nuova + registrata + `node test/backend.mjs` + riassunto al proprietario.
- **Cambia `CACHE` in `sw.js`** a ogni pubblicazione (altrimenti i telefoni tengono la versione vecchia); i file js nuovi vanno in `SHELL`.
- Aggiorna i documenti toccati (questo file, `docs/*`, `README.md`) e `docs/STATO.md`.
- Commit in italiano, push su `main`, verifica che Pages serva il nuovo `sw.js`, e2e sul sito vero,
  poi cancella gli utenti di prova `zz_…`. Dettagli in `docs/OPERAZIONI.md`.

## Trappole note (lette tutte almeno una volta)

- Le viste importano `nav`/`topbar` da `js/app.js` (import circolari voluti: funzionano perché usati solo a runtime).
- `api.cached(...)` tiene i dati anche in `localStorage` (`piega_cache`): ogni scrittura deve chiamare `changed()`.
- `#app` è l'unico elemento che scorre (fix per iOS a schermo intero): non far scorrere `body`.
- Il cruscotto (`.dash`) gira al contrario dello schermo per tenere fermo l'orientamento: le misure
  si prendono dal cruscotto, non dalla finestra.
- Nel registratore Android e iPhone hanno convenzioni opposte su assi e segni: si **imparano dai dati**
  (mai dal nome del dispositivo). Ogni modifica alla fusione va provata col simulatore con
  `vibe: 'real'` e col ripasso del giro vero (`docs/SENSORI.md`).
- Il massimo di piega (del giro, di ogni curva, del confronto) è la **piega tenuta almeno 0,5 s** (`heldMax` in
  `js/track.js`): col rumore vero resta in media ~+0,8° sul vero (+2,5° nelle curve veloci e dolci), che è
  l'errore della piega stessa. Non usare il massimo istantaneo di `l`.
- Il rollio dal vivo non è il giroscopio sull'asse "avanti" ma la derivata della piega con la verticale vera
  (`LEAN3D`, gravità del telefono): è quello che toglie l'imbardata dalla piega in salita e discesa.
- La piega ha due misure assolute nel filtro: A (velocità GPS × imbardata, accelerometro) e la rotazione in
  curva (`yawMeasure`, solo giroscopio). La seconda è molto sensibile a un errore fisso del giroscopio
  laterale e a finestre che mescolano destra e sinistra: vedi `docs/SENSORI.md` prima di toccarla.
- A fine giro velocità e posizione si rifanno (`refineMotion`) **prima** della piega: usa i dati grezzi `dv`, `om`,
  `hd`, `fx` dei campioni, che poi si tolgono. Ogni campo nuovo del campione grezzo va tolto in `finishSamples`.
- La misura dell'accelerometro si corregge per il telefono in alto (`fitHeight`, `cal.height`): l'altezza va
  stimata col rollio del giroscopio, non con la derivata seconda della piega rifinita (troppo liscia, dà ~0).
