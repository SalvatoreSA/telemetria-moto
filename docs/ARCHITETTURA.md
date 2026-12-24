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
| `js/app.js` | Avvio, tabella `ROUTES` (hash `#/...`), barra di navigazione unica (`nav(tab)`; resta la stessa per tutta la visita, etichette `data-bar`, solo sue), testata `topbar(titolo, indietro, { acts, tabs, detail })`, cronologia con il punto in cui si era (`goBack`, `remember`, `recall`: sotto, «Avanti e indietro»), ridisegno "soft" quando arrivano dati nuovi, ascolto realtime delle notifiche, ricarica quando il service worker ha una versione nuova (mai durante un giro). |
| `js/api.js` | Tutto l'accesso a Supabase. `cached(name, fn)` = letture con cache in memoria + `localStorage` (`piega_cache`), la pagina si disegna subito coi dati vecchi e si ridisegna se cambiano (`onFresh`). **Ogni scrittura chiama `changed()`**: gli elenchi si richiedono da capo, e le copie di prima restano da parte (`aside`, anche dopo aver riaperto l'app) solo per quando la rete non risponde: subito se manca, dopo 5 secondi se c'è ma tarda (`SLOW_MS`), e la pagina si ridisegna quando la risposta arriva. `api.soon(lettura, alt)` è per i dati di contorno (giudizi, amici, inviti): la pagina non li aspetta oltre i 5 secondi. `withPending` mette negli elenchi i giri ancora sul telefono. Anche upload dei giri in sospeso, diagnostica, funzioni admin. |
| `js/ui.js` | `$`, `esc` (sempre per l'HTML!), il messaggio breve (`toast`: non copre «Via» né gli avvisi del cruscotto, `toastFit`; in sella sta dentro `.dash`, sulla mappa), pannelli (`sheet`/`confirmBox`/`promptBox`: nome, fuoco, Tab ed Esc sono già a posto), campo password con «Mostra» (`pwField`), vuoto e attesa (`emptyBox`, `waitBox`), linguette fra pagine sorelle (`segNav`), righe delle impostazioni (`setRow`, `linkRow`), formati numerici italiani, icone `I`, `isComputer()`, il segno `LOGO`, la striscia della piega `leanStrip` (firma dell'identità) e il righello del corpo `bodyStrip`. |
| `js/views/home.js` | Home: cosa fare adesso, massimi e andamento degli ultimi 10 giri, inviti, scadenze della moto. |
| `js/views/misc.js` | Accesso/registrazione/recupero (con il video di presentazione e i sottotitoli nella lingua scelta, `media/`), notifiche, allarme, «segui» (`viewFollow`). |
| `js/views/settings.js` | Impostazioni, una riga per argomento con il suo pannello; in «I tuoi dati» (`dataSheet`) chi vede che cosa, i giri in un file, la cancellazione dell'account. |
| `js/cockpit.js` | Il cruscotto, uno solo: markup (`cockpitHTML`), scrittura dei valori (`cockpitUI`) e mappa con la strada davanti in alto (`roadMap`). Lo usano il pilota (`record.js`) e chi segue il link (`viewFollow` in `misc.js`). |
| `js/views/start.js` | Preparazione del giro: calibrazione e passi facoltativi, moto, fantasma, percorso, voce, chi ti segue. Su computer mostra solo la spiegazione. |
| `js/views/record.js` | Il giro: sensori → cruscotto, posizione live, diretta per chi segue, compagni dell'uscita sulla mappa, voce fra piloti, allarme caduta, salvataggio. Il tasto Indietro non chiude il giro: lo si riporta avanti e si dice come si ferma. |
| `js/awake.js` | **Schermo acceso** mentre si registra (`keepAwake`, `awake`, `releaseAwake`): blocco schermo del browser chiesto dentro il tocco su «Via», ripreso a ogni tocco se manca, video con l'audio attivo dove il blocco non c'è o non ha effetto. Quest'ultimo caso lo si impara (`piega_schermo`): schermo che si spegne da solo in marcia; dove si è già visto funzionare per più di cinque minuti servono due episodi di fila, perché può essere stata una telefonata. Il cruscotto dice quando lo schermo può spegnersi. |
| `js/views/rides.js` | Elenco dei giri. |
| `js/views/ride.js` | Pagina del giro, a schede: Curve, Guida, Strada, Confronto; mappa sempre in vista. Vale anche per il giro condiviso via link. |
| `js/views/ride-sheets.js` | Pannelli della pagina del giro: scelta del giro da confrontare, menu ⋯ (qualità dei dati, esportazioni, moto, elimina), condivisione. |
| `js/views/diary.js`, `js/recap.js` | Diario: mappa di tutte le proprie strade colorate per piega, riepilogo di mese e anno, immagine da condividere. `recap.js` è puro. |
| `js/views/explore.js`, `js/views/road.js` | Esplora (strade belle, giro ad anello, giri dei piloti) e pagina di una strada bella → `docs/STRADE.md`. |
| `js/views/groups.js` | Gruppi, inviti, membri, uscite di gruppo (live + replay). |
| `js/views/admin.js` | Backoffice (`#/admin`): panoramica, utenti, giri, diagnostica (scaricabile), allarmi. |
| `js/recorder.js` | Fusione sensori, calibrazione, rilevamento caduta → `docs/SENSORI.md`. |
| `js/body.js` | **Quanto si sporge il pilota**, in centimetri (puro): dall'angolo `b` dei campioni, pesi e misure tipici per tipo di moto; curva per curva, a sinistra, a destra, sul giro, col margine → `docs/SENSORI.md`. |
| `js/track.js` | Formato traccia (codifica a differenze), statistiche, curve, interruzioni, GPX, confronto tratti. |
| `js/ghost.js` | **Fantasma in sella** (puro, senza DOM): `ghostRef` prepara un giro salvato (punti ogni 10 m, curve), `Ghost` riceve i campioni dal vivo e dà distacco, sua piega e prossima curva. |
| `js/score.js` | **Voto delle curve** (`curveScore`, `rideScore`) e affidabilità della piega (`leanTrust`). Puro. |
| `js/phases.js`, `js/coach.js` | **Il coach** (puri): le fasi di una curva (`phases`), i giudizi su sette abilità con quanto sono sicuri (`judge`), gli appunti di un giro (`coachNotes`), l'esercizio che va avanti di giro in giro (`program`), destra e sinistra (`sides`), che cosa è cambiato (`changes`). Sotto, «Il coach». |
| `js/coach-say.js`, `js/views/coach.js` | Le parole del coach (nomi, frasi, tre modi di allenare ogni cosa) e dove si vedono: scheda Guida del giro (`rideCoachBox`), riga in Home (`homeCoach`), pagina `#/coach`. |
| `js/i18n.js`, `js/main.js`, `js/lang/*.js` | **Lingue**: `$t`, la scelta (`piega_lingua`), i dizionari. `main.js` è il modulo d'ingresso: carica la lingua e solo dopo apre `app.js`. Sotto, «Lingue». |
| `js/theme.js` | **Tema** chiaro o scuro (`piega_tema`), i colori per ciò che si disegna dal codice (`ink('text')`, `mapInk()`) e quelli della scena 3D (`INK`, `sheet3d`). Lo accende `js/avvio.js` prima che la pagina si disegni; i colori stanno in `css/app.css`, `:root[data-theme=dark]`. |
| `js/voice.js` | **Voce nel casco**: `Narrator` (puro: campioni → frasi e fischi) e uscita audio (`speechSynthesis`, `prime()` va chiamata dentro un tocco). |
| `js/garage.js`, `js/views/garage.js` | Scadenze (conti puri) e pagina `#/garage`. |
| `js/bikes.js`, `js/bike3d.js` | Gli otto tipi di moto (sagome di profilo in metri, colori): dalle **stesse sagome** nascono l'icona del garage (`bikeIcon`) e il modello 3D, che sotto ha telaio, motore, sospensioni e ruote veri. Nessun file 3D da scaricare. Serve al garage, al replay e al video. |
| `js/ink3d.js` | **La mano del disegno 3D**: solidi in metri (`Sheet`: tubi, torniti, solidi da una sagoma), superfici chiare, contorni e spigoli a inchiostro larghi uguali a ogni distanza (`uEdge`, `uPx`), una linea ogni 10 cm. Un pezzo nuovo si fa con questi mattoni, non con le forme di three.js: sono quelle che danno l'aria da videogioco. |
| `js/rider3d.js` | Il **pilota del replay**: un corpo solo, snodato, alto 1,78 m, mani sulle manopole e piedi sulle pedane. `posture` sposta bacino, spalle e testa finché il baricentro disegnato sta dove dicono i dati (prova in `test/track-tests.mjs`). È un manichino da misura: grigio, giunti segnati, una curva di livello ogni 10 cm. |
| `js/radio.js`, `js/voice-gate.js` | **Voce fra piloti**: collegamento diretto da telefono a telefono (WebRTC) con ripiego a pacchetti dal canale Realtime; microfono che si apre sulla voce e chiude su vento e motore (puro, provato in Node). |
| `js/roads.js`, `js/roadnet.js`, `js/places.js`, `js/route.js`, `js/mvt.js`, `js/polyline.js`, `js/sketch.js` | Catalogo delle strade belle, percorsi, luoghi, percorso da seguire, lettore dei riquadri vettoriali, linee compatte → `docs/STRADE.md`. |
| `js/roadfit.js`, `js/world3d.js`, `js/terrain.js` | Forma vera della strada, foglio di misura (strada, quadretti, tacche, curve di livello) e rilievo del replay 3D → `docs/STRADE.md`. |
| `js/photos.js`, `js/weather.js`, `js/tyre.js` | Foto lungo il giro (rimpicciolite e senza dati nascosti), meteo alla partenza (Open-Meteo), bordo gomma usato stimato dalla piega. |
| `js/path3d.js` | Strada in 3D dalla traccia (puro): posizione, quota e direzione lisciate (`buildPath`), punto fra due campioni lungo l'arco (`between`), linea ogni metro (`centreline`), giri affiancati (`pairer`). |
| `js/replay3d.js` | **Replay 3D** a tutto schermo (`openReplay`, blocco `.r3d`): scena, moto, cinque inquadrature (Dietro, Davanti, Fianco, Casco, Drone), mappa in scala, comandi. Importa `vendor/three.module.min.js` (Three.js 0.170, MIT); si carica con `import()` solo quando si preme «Rivedi in 3D». |
| `js/diag.js` | Registrazione diagnostica (dati grezzi su IndexedDB, compressi, invio a pezzi) e misure di consumo. |
| `js/charts.js`, `js/map.js` | Grafici su canvas con cursore sovrapposto; piega del cruscotto ad arco di segmenti (`leanGaugeSVG`, `setLeanGauge`, `setLeanMax`) e molla smorzata `follower` per i segmenti e il pallino G; mappa Leaflet (OSM scurita, o CARTO con chiave), nomi dei compagni che non si coprono (`spreadLabels`). |
| `js/idb.js` | IndexedDB `chunks`/`meta` (giro in corso, sopravvive a chiusure), `pending` (giri da caricare: `api.uploadPending` li manda uno per volta e rilegge l'elenco a ogni passo, così parte anche quello salvato nel frattempo), `diag`/`diagmeta`. |
| `sw.js` | Cache dell'app (`CACHE`, **da cambiare a ogni pubblicazione**, e `SHELL` deve elencare ogni file js), riquadri di mappa, notifiche push. |
| `js/avvio.js` | Il primo script della pagina, semplice e senza import: se il sito rifiuta un file (capita nei minuti dopo una pubblicazione) ricarica una volta, poi lo dice con «Riprova». Senza, alla prima visita la pagina restava bianca. |
| `index.html` | La pagina, una sola: protezione (Content-Security-Policy), carattere e moduli dell'avvio chiesti subito (`modulepreload`, elenco rifatto da `scripts/controlla.mjs --moduli`). |

## Il coach (`js/phases.js`, `js/coach.js`)

Legge i giri curva per curva, sul telefono, anche senza rete. Come ragiona è scritto in testa a `js/coach.js`, e per chi guida in «Come ragiona».
1. **Fasi**: ogni curva si divide in discesa in piega, percorrenza e uscita, coi campioni lisciati quanto basta al rumore vero. La spinta lungo la
   marcia è quella dell'accelerometro corretta con la velocità GPS: una salita non diventa gas chiuso.
2. **Curve impegnate** (`hard`): piega oltre il 55% di quella che si usa quando si spinge (almeno 13°), sopra i 25 km/h. Le altre non si giudicano.
3. **Sette abilità** (`SKILLS`), un indicatore ciascuna, sempre lo stesso: velocità d'ingresso, linea, freno a moto piegata, gas in percorrenza, gas in
   uscita, frenata, rilascio. Le ultime due sono strada da guadagnare, non difetti. Per ognuna le soglie da cui è un punto forte o un limite.
4. **Quanto è sicuro**: per le quote la probabilità a posteriori (Jeffreys), per i valori la media col suo errore; sotto l'80% non si dice niente.
   Si giudica su questo giro e sugli ultimi cinque insieme, ognuno pesa tre quarti di quello dopo.
5. **L'esercizio** (`program`) si ricalcola da capo sugli appunti di tutti i giri: niente stato da salvare, e aggiungere o togliere un giro lo aggiorna.
Gli appunti (`ride_coach`, meno di 1 kB) si fanno salvando il giro; quelli dei giri di prima si rifanno aprendo la Home o la pagina del coach, dodici
alla volta (`coachList`). Se cambiano i conti cambia `COACH_V`, e si rifanno tutti. Prova: `test/coach-tests.mjs`, con piloti finti (`test/riders.mjs`)
che hanno ognuno un difetto noto e il rumore dei telefoni veri: il coach lo deve trovare, e non deve inventarne a chi guida pulito.
Le soglie vengono da otto giri veri di due piloti: vanno riviste quando ce ne saranno di più.

## Lingue (`js/i18n.js`)

- Un testo si scrive in italiano dentro `$t`: `$t('Giro salvato')`, `` $t`Curva ${n} di ${tot}` ``. La frase intera, col suo `<b>`; singolare e plurale
  sono due frasi; una parola con due sensi si distingue con una nota dopo `|`, che non si vede: `` $t`da ${nome}|distacco` ``.
- Poi si aggiunge ai quattro dizionari (`node scripts/lingue.mjs --mancanti en` stampa che cosa manca). Finché manca, in quella lingua resta l'italiano.
- Numeri e date coi formattatori di `js/ui.js` (`fmt1`, `fmtUp`, `fmtDate`, `fmtDay` in mezzo a una frase) o con `LOCALE`: mai `'it-IT'`.
- Chi legge un testo dallo schermo per decidere (`b.textContent === 'Mostra'`) si rompe nelle altre lingue: si guarda uno stato, non una parola.
- Gli avvisi li scrive il server: `supabase/functions/_shared/testi.ts` (`docs/DATI.md`). Il backoffice è solo in italiano.
- Per guardarla: `node test/guarda.cjs --lingua de home giro`. Il service worker tiene il dizionario in uso anche dopo un aggiornamento.

## Tema scuro (`js/theme.js`, `css/app.css`)

Ogni colore è una variabile, coi due valori in cima a `css/app.css`: un colore scritto a mano (`#111214`, `rgba(…)`) in una pagina è un difetto. Nel codice
`ink('nome')` per tele e grafici, `mapInk()` per le linee sulla mappa, `INK` per il 3D. Cruscotto e allarme sono neri sempre; l'immagine da condividere
chiara sempre. Per guardarlo: `node test/guarda.cjs --scuro home giro`.

## Flussi principali

- **Registrazione**: tocco su «Via» → `keepAwake()` prima di ogni attesa (Safari dà il blocco schermo solo dentro un tocco) → `viewRecord` → `calibrate()` (+ `MountProbe` passi facoltativi) → `Recorder.start()`
  (GPS + `devicemotion`) → campioni a 10 Hz salvati a blocchi in IndexedDB → stop → `refineLean`
  (smoother) → `api.saveRide` (riga `rides` + `ride_tracks`) o `pending` se senza rete.
- **Fantasma**: nella preparazione si sceglie `ghost` (`auto`, un giro, `off`); alla partenza `ghostRider` (in
  `record.js`) cerca i propri giri della zona e ne scarica le tracce (`api.ghostTracks`, tenute in IndexedDB,
  `meta/ghosts`, le ultime 8: servono anche senza rete) senza far aspettare il cruscotto. Aggancio dopo tre controlli da 0,5 s
  sulla stessa strada e nello stesso verso, sgancio dopo 5 s fuori strada. Il distacco conta solo il tempo in
  marcia, **+ = vantaggio** (come nel confronto); oltre 30 s si riparte alla pari ma il totale resta. Fra più
  giri vince il più veloce sui prossimi 3 km. A giro salvato `sessionStorage.piega_cmp` apre la pagina già in confronto.
- **Replay 3D**: usa i campioni già caricati dalla pagina del giro (quindi anche dei giri condivisi). È un foglio di misura, non un
  videogioco: carta, strada in grigio larga quanto quelle del suo tipo, quadretti da 1 e 10 m, tacche ogni 10 m e chilometri sul bordo, un ventaglio
  sotto ogni curva col colore della velocità e un cartello alla corda coi gradi. Colori e caratteri sono quelli dell'app (`INK` in `js/world3d.js`: il 3D non legge le variabili
  del css); obiettivo lungo (30° da dietro e dall'alto, 18-20° di fianco e di fronte), così moto e strada hanno le proporzioni che hanno dal vero. La moto corre sulla strada
  della mappa (`docs/STRADE.md`), col tipo e il colore del garage (`bike_look`), e il pilota si sporge dei centimetri stimati (`js/body.js`): asse della moto a tratto e punto e baricentro del corpo (`makeAxis`) si vedono da dietro e da davanti, e la distanza fra i due è il numero scritto sotto. Il tempo salta soste e buchi; con due o tre giri si
  riparte alla pari prima di ogni curva (`pairer`). Le altre moto corrono sulla linea della prima, spostate di lato: il GPS non
  distingue la traiettoria nella corsia. Tasto Indietro = chiude il replay (`history.pushState`); `.r3d` blocca ridisegni e ricariche come `.dash`.
  Il mondo si costruisce a pezzi, **un lavoro per fotogramma** (`js/world3d.js`): mai fare tutto un tratto in una volta, scatta. A ogni fotogramma `order(k)` dice in che ordine si disegnano le moto, dalla più lontana: il
  contorno di una non deve finire sopra l'altra. Sotto le
  gomme c'è un'ombra di contatto disegnata (`touch` in `bike3d.js`): resta anche quando il telefono spegne le ombre vere. Più in piccolo si
  impagina con le misure del riquadro (`.r3-fig` è un `container`), non della finestra.
- **Avanti e indietro** (`js/app.js`): ogni voce della cronologia ha un numero e sa quante pagine dell'app ha dietro (`history.state` `{k, d}`). «Indietro» torna alla
  pagina di prima se è dell'app, altrimenti a quella che le sta sopra (`goBack(ripiego)`; nei link `data-back`). Una pagina già vista si ritrova dov'era, anche
  dopo una ricarica: punto di lettura e ciò che la vista ha segnato con `remember('chiave', valore)` e rilegge con `recall('chiave', altrimenti)` (scheda aperta, filtri, curva scelta).
  I ricordi stanno in `sessionStorage` `piega_posti` e spariscono uscendo dall'account. Chi cambia indirizzo senza creare una pagina nuova usa `go(h, { replace: true })`.
  `refresh()` ridisegna la pagina lasciandola dov'è.
- **Letture**: `api.cached` unisce le richieste uguali in corso (`flying`) e, durante il disegno di una pagina, `app.js` segna ciò che ha letto
  (`loadingReads`): se intanto arriva un dato più fresco la pagina si ridisegna una volta sola, alla fine. Nel ridisegno la pagina che si vede resta viva finché la nuova non scrive
  `app.innerHTML` (`takeover`): è lì che la vecchia si chiude, quindi una vista apre timer, canali e mappe **dopo** quella riga. Se in quel momento c'è un pannello aperto, il ridisegno rinuncia.
- **Senza rete**: `api.getRide` tiene in IndexedDB gli ultimi 12 giri aperti (`KEPT`) e li usa se la rete manca o non risponde entro 5 s (se poi
  la risposta arriva ed è diversa, la pagina si ridisegna). Chi legge tanti giri in fila (mappa dei giri, replay di un'uscita) usa `api.readRide`,
  che non li mette in quell'archivio: scaccerebbero quelli aperti davvero. Un giro salvato dove non prende sta subito in cima a Home e Giri («Sul telefono») e si riapre; finito il caricamento la pagina si ridisegna da sé (chiave `pending`). `api.noNet(e)` riconosce l'errore di rete dagli altri. Strade belle e riquadri di mappa già visti restano nelle cache del service worker.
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
- **Piega sbagliata**: `api.skipLean` scrive `skip` (intervalli in ms) nella traccia; `decode` azzera la piega lì, i dati restano. Prima rilegge la
  traccia dal server: quella a schermo può essere la copia vecchia tenuta sul telefono.

## Prima apertura e protezione della pagina

- **Niente servizi di altri per disegnare la pagina**: il carattere (`vendor/fonts/`, Archivo, licenza OFL) sta in casa. La parte `archivo-ext` (lettere
  rare) si scarica solo se serve.
- I 45 moduli dell'avvio si chiedono tutti insieme (`modulepreload`): senza, il browser li scopre uno dentro l'altro, a scala.
- **Content-Security-Policy** (in un `<meta>`: GitHub Pages non fa mettere intestazioni): codice solo dai file del sito, collegamenti solo ai servizi
  elencati. Anche se un testo scritto da qualcuno sfuggisse a `esc()`, non diventerebbe codice. Un servizio nuovo va aggiunto lì.
- **Tastiera e lettori di schermo**: a ogni pagina il titolo della scheda e il fuoco vanno sull'`h1` (`entitle` in `js/app.js`); nei pannelli
  il fuoco entra, Tab resta dentro, Esc chiude e si torna sul comando toccato. I pannelli che non si possono saltare passano `modal`.

## Layout

- Telefono: barra in basso (`.nav`), `#app` è l'unico elemento che scorre (necessario su iOS a tutto
  schermo), margini sicuri con `env(safe-area-inset-*)` e solo CSS (nessuna misura del dispositivo).
- Telefono girato (meno di 500 px d'altezza): la stessa barra va a sinistra, in verticale, così l'altezza resta al contenuto; pagine su due colonne dove c'è
  una mappa o un numero grande, pannelli bassi coi campi affiancati. Telefono stretto (320 px): stesse pagine, numeri e pulsanti più piccoli, mai tagliati.
- Pagina del giro: `#met` sceglie il colore della mappa, `.stick` tiene in vista mappa, valori del punto toccato e nastro della piega; le schede (`#tabs`) restano sotto la testata
  quando si scorre.
- Cruscotto: `.dash` a tutto schermo (`.dash.follow` per chi segue il link: le funzioni che cercano il
  cruscotto del pilota usano `.dash:not(.follow)`); `.land` quando è più largo che alto; `.rot90/180/270`
  quando il sistema gira lo schermo durante il giro (l'orientamento resta quello della partenza).
  Stesso schema da soli e in gruppo: barra col modo (SOLO / GRUPPO / DIRETTA), piega, velocità + G,
  mappa, comandi; gli avvisi stanno sopra (`position: absolute`) e non spostano nulla.
  Mappa (`roadMap`): il contenitore Leaflet è un quadrato più grande del riquadro, centrato sul pilota (a
  due terzi dell'altezza) e ruotato al contrario della direzione; le etichette girano di nuovo
  (`--unrot`) per restare dritte. Niente trascinamento (girata, i gesti andrebbero al contrario): un tocco
  passa alla vista d'insieme col nord in alto. Si aggiorna una volta al secondo, quindi **niente che ricrei memoria a ogni
  passo**: le linee sono in SVG (`preferCanvas: false`), perché la tela di Leaflet si rifà a ogni spostamento (7 MB al secondo) e
  ogni blocco della pagina diventa più lungo (`docs/SENSORI.md`, «La pagina che si blocca»). La scala segue la velocità smorzata con un margine (`mapScale`), se no nel traffico salta di continuo.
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
  pagine fino a 1120 px, elenchi su due colonne, pagina del giro con mappa (fissa) e schede
  affiancate (`.rgrid`), pannelli come finestre centrate, hover col mouse. Si registra solo dal
  telefono: `isComputer()` (nessun puntatore "a dito" e nessun punto di tocco) mostra la spiegazione.

## Convenzioni di codice

- Niente framework né build: template string + `esc()` per ogni valore inserito nell'HTML.
- Ogni vista è `async function viewX(app, { params })` e può restituire una funzione di pulizia
  (timer, mappe, canali realtime). Il router la chiama quando si cambia pagina. Una funzione della pagina che aspetta la rete deve
  controllare, dopo, di essere ancora la vista di adesso (`dead`, o un contatore come `turn` in `js/views/groups.js`): se no apre
  canali e timer di una pagina già chiusa.
- **Canali in tempo reale solo con `api.channel(nome, config, setup)`**, mai `sb.channel`: la libreria restituisce il canale vecchio se non è ancora
  chiuso, e la pagina riaperta resta muta. `api.channel` aspetta che sia chiuso davvero.
- I clic si mettono dentro il proprio riquadro (`$('#x').querySelectorAll(…)`) o con una classe (`.setr[data-k]`), mai su tutti i
  `[data-k]` del documento: `$$` prende anche ciò che sta fuori dalla pagina.
- Testi utente e commenti in italiano, frasi semplici. Numeri con i formattatori di `ui.js`.
- Identità (`docs/DECISIONI.md`): colori e raggi solo dalle variabili in cima a `css/app.css`; `--max` (rosso)
  solo per il massimo raggiunto. Le pagine sono un foglio chiaro; `.dash` e `.alarm` ridefiniscono le stesse
  variabili in scuro (blocco "strumento"), quindi un componente usato in tutti e due prende i colori giusti
  se usa solo le variabili. Niente riquadri: sezioni con `h3` (riga sopra), elenchi `.list`/`.item` a righe,
  `.paper` per la carta millimetrata. Mappa: classe `tiles` (bianco e nero, invertita nel cruscotto). Numeri col carattere `--display`: nelle scorciatoie `font:` serve la parola
  `extra-condensed` (la scorciatoia azzera la larghezza). Le icone si rifanno con `node scripts/icone.mjs`
  (poi incolla il segno stampato in `LOGO`).
- Animazioni solo in `@media (prefers-reduced-motion: no-preference)`.
