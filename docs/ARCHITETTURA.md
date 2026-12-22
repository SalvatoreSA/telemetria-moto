# Architettura

## Pezzi

```
telefono / PC (browser)                         Supabase (cipomofjapihjneruiqg)
┌──────────────────────────────┐   supabase-js   ┌────────────────────────────────────┐
│ index.html + css/app.css     │ ─────────────── │ Auth (nome@users.piega.app)        │
│ js/app.js   router, barra    │   REST + RPC    │ Postgres + RLS (supabase/migrations)│
│ js/api.js   dati + cache     │   Realtime      │ Funzioni edge: notify,             │
│ js/views/*  pagine           │                 │   account-recovery, reset-password │
│ js/recorder.js  sensori      │                 │ Web push (chiavi VAPID nei segreti)│
│ js/idb.js   giri sul tel.    │                 └────────────────────────────────────┘
│ sw.js       offline + push   │
└──────────────────────────────┘
GitHub Pages serve i file così come sono (nessuna build).
```

## Moduli frontend

| File | Ruolo |
|---|---|
| `js/app.js` | Avvio, tabella `ROUTES` (hash `#/...`), barra di navigazione unica (`nav(tab)`), `topbar()`, ridisegno "soft" quando arrivano dati nuovi, ascolto realtime delle notifiche, ricarica quando il service worker ha una versione nuova (mai durante un giro). |
| `js/api.js` | Tutto l'accesso a Supabase. `cached(name, fn)` = letture con cache in memoria + `localStorage` (`piega_cache`), la pagina si disegna subito coi dati vecchi e si ridisegna se cambiano (`onFresh`). **Ogni scrittura chiama `changed()`**. Anche upload dei giri in sospeso, diagnostica, funzioni admin. |
| `js/ui.js` | `$`, `esc` (sempre per l'HTML!), toast, `sheet`/`confirmBox`/`promptBox`, formati numerici italiani, icone `I`, `isComputer()`, il segno `LOGO` e la striscia della piega `leanStrip` (firma dell'identità). |
| `js/views/misc.js` | Home, accesso/registrazione/recupero, notifiche, impostazioni (diagnostica, link admin), allarme, "segui". |
| `js/cockpit.js` | Il cruscotto, uno solo: markup (`cockpitHTML`), scrittura dei valori (`cockpitUI`) e mappa con la strada davanti in alto (`roadMap`). Lo usano il pilota (`record.js`) e chi segue il link (`viewFollow` in `misc.js`). |
| `js/views/record.js` | Preparazione (calibrazione, passi facoltativi, opzioni), giro (sensori → cruscotto, posizione live, diretta per chi segue), compagni dell'uscita sulla mappa, allarme caduta, salvataggio. Su computer mostra solo la spiegazione. |
| `js/views/rides.js` | Elenco giri, pagina del giro (mappa + grafici + curve + confronto + GPX), Esplora, giro condiviso via link. |
| `js/views/groups.js` | Gruppi, inviti, membri, uscite di gruppo (live + replay). |
| `js/views/admin.js` | Backoffice (`#/admin`): panoramica, utenti, giri, diagnostica (scaricabile), allarmi. |
| `js/recorder.js` | Fusione sensori, calibrazione, rilevamento caduta → `docs/SENSORI.md`. |
| `js/track.js` | Formato traccia (codifica a differenze), statistiche, curve, interruzioni, GPX, confronto tratti. |
| `js/ghost.js` | **Fantasma in sella** (puro, senza DOM): `ghostRef` prepara un giro salvato (punti ogni 10 m, curve), `Ghost` riceve i campioni dal vivo e dà distacco, sua piega e prossima curva. |
| `js/score.js` | **Voto delle curve** (`curveScore`, `rideScore`) e affidabilità della piega (`leanTrust`). Puro, locale, niente AI. |
| `js/voice.js` | **Voce nel casco**: `Narrator` (puro: campioni → frasi e fischi) e uscita audio (`speechSynthesis`, `prime()` va chiamata dentro un tocco). |
| `js/garage.js`, `js/views/garage.js` | Scadenze (conti puri) e pagina `#/garage`. |
| `js/path3d.js` | Strada in 3D dalla traccia (puro): posizione, quota e direzione lisciate (`buildPath`), linea ogni metro (`centreline`), due giri affiancati (`pairer`). |
| `js/replay3d.js` | **Replay 3D** a tutto schermo (`openReplay`, blocco `.r3d`): scena, moto, telecamere, comandi. Importa `vendor/three.module.min.js` (Three.js 0.170, MIT); si carica con `import()` solo quando si preme «Rivedi in 3D». |
| `js/diag.js` | Registrazione diagnostica (dati grezzi su IndexedDB, compressi, invio a pezzi) e misure di consumo. |
| `js/charts.js`, `js/map.js` | Grafici su canvas con cursore sovrapposto; piega del cruscotto ad arco di segmenti (`leanGaugeSVG`, `setLeanGauge`, `setLeanMax`) e molla smorzata `follower` per i segmenti e il pallino G; mappa Leaflet (OSM scurita, o CARTO con chiave). |
| `js/idb.js` | IndexedDB `chunks`/`meta` (giro in corso, sopravvive a chiusure), `pending` (giri da caricare), `diag`/`diagmeta`. |
| `sw.js` | Cache dell'app (`CACHE`, **da cambiare a ogni pubblicazione**, e `SHELL` deve elencare ogni file js), tile e font, notifiche push. |

## Flussi principali

- **Registrazione**: `viewRecord` → `calibrate()` (+ `MountProbe` passi facoltativi) → `Recorder.start()`
  (GPS + `devicemotion`) → campioni a 10 Hz salvati a blocchi in IndexedDB → stop → `refineLean`
  (smoother) → `api.saveRide` (riga `rides` + `ride_tracks`) o `pending` se senza rete.
- **Fantasma**: nella preparazione si sceglie `ghost` (`auto`, un giro, `off`); alla partenza `ghostRider` (in
  `record.js`) cerca i propri giri della zona e ne scarica le tracce (`api.ghostTracks`, tenute in IndexedDB,
  `meta/ghosts`, le ultime 8: servono anche senza rete) senza far aspettare il cruscotto. Aggancio dopo tre controlli da 0,5 s
  sulla stessa strada e nello stesso verso, sgancio dopo 5 s fuori strada. Il distacco conta solo il tempo in
  marcia, **+ = vantaggio** (come nel confronto); oltre 30 s si riparte alla pari ma il totale resta. Fra più
  giri vince il più veloce sui prossimi 3 km. A giro salvato `sessionStorage.piega_cmp` apre la pagina già in confronto.
- **Replay 3D**: usa i campioni già caricati dalla pagina del giro (quindi anche dei giri condivisi). Il tempo
  salta soste e buchi; con due giri si riparte alla pari prima di ogni curva (`pairer`). La seconda moto corre
  sulla linea della prima, spostata di lato: il GPS non distingue la traiettoria nella corsia. Tasto Indietro =
  chiude il replay (`history.pushState`); `.r3d` blocca ridisegni e ricariche come `.dash`.
- **Uscita di gruppo**: `group_sessions`; durante il giro `live_positions` ogni pochi secondi; la vista
  gruppo legge le posizioni dei compagni; il giro salvato porta `group_id`/`session_id`.
- **Allarme caduta**: `Recorder` rileva urto + moto a terra + ferma → schermata `.alarm` 30 s → riga
  `alerts` + funzione `notify` (push a gruppo o persone scelte).
- **Notifiche**: tabella `notifications` (realtime → badge e toast) + push dal service worker.

- **Video della curva**: `startFilm` in `js/replay3d.js`: la scena WebGL a 720×1280 si copia a ogni fotogramma su una tela 2D
  coi numeri, `captureStream(30)` + `MediaRecorder` (mp4 dove c'è, altrimenti webm). Tempo reale, rallentatore a 0,35×
  attorno alla corda. Il pulsante c'è solo se il browser sa registrare.
- **Fine giro**: `trimStill` (`js/track.js`) toglie i minuti fermi in testa e in coda e sposta `t0`; la diagnostica resta legata
  all'istante originale (`linkDiag(recT0…)`), e `scripts/ricalcola.mjs` rifà lo stesso taglio.
- **Piega sbagliata**: `api.skipLean` scrive `skip` (intervalli in ms) nella traccia; `decode` azzera la piega lì, i dati restano.

## Layout

- Telefono: barra in basso (`.nav`), `#app` è l'unico elemento che scorre (necessario su iOS a tutto
  schermo), margini sicuri con `env(safe-area-inset-*)` e solo CSS (nessuna misura del dispositivo).
- Cruscotto: `.dash` a tutto schermo (`.dash.follow` per chi segue il link: le funzioni che cercano il
  cruscotto del pilota usano `.dash:not(.follow)`); `.land` quando è più largo che alto; `.rot90/180/270`
  quando il sistema gira lo schermo durante il giro (l'orientamento resta quello della partenza).
  Stesso schema da soli e in gruppo: barra col modo (SOLO / GRUPPO / DIRETTA), piega, velocità + G,
  mappa, comandi; gli avvisi stanno sopra (`position: absolute`) e non spostano nulla.
  Mappa (`roadMap`): il contenitore Leaflet è un quadrato più grande del riquadro, centrato sul pilota (a
  due terzi dell'altezza) e ruotato al contrario della direzione; le etichette girano di nuovo
  (`--unrot`) per restare dritte. Niente trascinamento (girata, i gesti andrebbero al contrario): un tocco
  passa alla vista d'insieme col nord in alto. Si aggiorna una volta al secondo.
  Grafica da strumento da pista: pannelli con gli angoli tagliati (`clip-path`), etichette maiuscole
  piccole, numeri stretti inclinati (`skewX`), piega come arco di 48 segmenti da 2,5° che si accendono
  (classi `on`/`tip`, solo quando cambiano), filo blu-bianco-ambra sotto la barra. Rosso solo per il massimo.
- Diretta per chi segue (`api.cockpitFeed` / `api.cockpitWatch`): canale Supabase Realtime di solo
  passaggio `cockpit:<token>` (broadcast, nessuna tabella). Chi guarda si annuncia con la presenza; il
  pilota manda un pacchetto al secondo con i 10 istanti `[t, piega, km/h, gx, gy]`, massimi, distanza,
  posizione e direzione, solo se c'è almeno uno spettatore. Chi guarda li rivede con 1,5 s di ritardo,
  così scorrono fluidi anche con la rete che va a scatti.
- **Computer / schermi ≥ 960 px**: la stessa `.nav` diventa barra laterale (logo, schede,
  Impostazioni in fondo; gli elementi `.nside` esistono solo lì), `#app` parte dopo la barra,
  pagine fino a 1120 px, elenchi su due colonne, pagina del giro con mappa (fissa) e grafici
  affiancati (`.rgrid`), pannelli come finestre centrate, hover col mouse. Si registra solo dal
  telefono: `isComputer()` (nessun puntatore "a dito" e nessun punto di tocco) mostra la spiegazione.

## Convenzioni di codice

- Niente framework né build: template string + `esc()` per ogni valore inserito nell'HTML.
- Ogni vista è `async function viewX(app, { params })` e può restituire una funzione di pulizia
  (timer, mappe, canali realtime). Il router la chiama quando si cambia pagina.
- Testi utente e commenti in italiano, frasi semplici. Numeri con i formattatori di `ui.js`.
- Identità (`docs/DECISIONI.md`): colori e raggi solo dalle variabili in cima a `css/app.css`; `--max` (rosso)
  solo per il massimo raggiunto. Le pagine sono un foglio chiaro; `.dash` e `.alarm` ridefiniscono le stesse
  variabili in scuro (blocco "strumento"), quindi un componente usato in tutti e due prende i colori giusti
  se usa solo le variabili. Niente riquadri: sezioni con `h3` (riga sopra), elenchi `.list`/`.item` a righe,
  `.paper` per la carta millimetrata. Mappa: classe `tiles` (bianco e nero, invertita nel cruscotto). Numeri col carattere `--display`: nelle scorciatoie `font:` serve la parola
  `extra-condensed` (la scorciatoia azzera la larghezza). Le icone si rifanno con `node scripts/icone.mjs`
  (poi incolla il segno stampato in `LOGO`).
- Animazioni solo in `@media (prefers-reduced-motion: no-preference)`.
