# Piega

Telemetria per moto dal telefono: velocità, piega, forze G, giri da soli e in gruppo.
App web installabile (PWA), pubblicata su GitHub Pages: https://salvatoresa.github.io/telemetria-moto/

## Cosa fa

- **Registrazione**: GPS, accelerometro e giroscopio fusi a 10 campioni al secondo.
  La piega è **misurata**, non calcolata: il giroscopio dà il rollio istante per istante e
  l'accelerometro lo riaggancia alla verticale vera (la direzione della forza che sente il telefono
  confrontata con quella che la curva richiede, `atan(v·ω/g)`). Così due moto sulla stessa curva
  danno angoli diversi se il pilota sposta il corpo o le gomme sono diverse. Si salva anche la piega
  «richiesta dalla curva» (moto + pilota): la differenza dice se il corpo stava dentro o fuori.
  Il supporto storto si corregge da solo sui rettilinei; la deriva del giroscopio si stima da fermi e
  si corregge anche in curva; su strade sconnesse il filtro si fida meno dell'accelerometro; a fine
  giro la piega viene ricalcolata avanti e indietro nel tempo per togliere ritardi e deriva residua.
  Se il supporto è di lato e il telefono è girato verso il pilota, l'«avanti» della moto si ricava
  da solo confrontando accelerazioni e frenate in rettilineo con il GPS (e resta salvato).
  Destra/sinistra e accelera/frena vengono imparati da soli confrontando i sensori con il GPS
  (Android e iPhone usano convenzioni opposte).
- **Cruscotto**: velocità, piega con massimi destro/sinistro, cerchio G, distanza. Schermo sempre acceso
  (su iPhone, se manca il blocco schermo del browser, con un video muto in loop). Funziona in verticale
  e in orizzontale, anche a tutto schermo da Home su iPhone (tacca e barretta Home rispettate; aperta
  dalla Home la barra in basso arriva al bordo con le icone appena sopra la barretta, solo CSS; il documento non scorre mai, scorre solo il contenuto dell'app, così la barra resta giù in tutte le schede; nell'app installata la radice è alta quanto lo schermo intero, per aggirare il difetto di iOS che la avvia più corta della barra di stato).
  Durante il giro l'orientamento resta quello della partenza: in piega forte il sistema crede che il
  telefono sia stato girato; dove si può (Android) l'orientamento si blocca, altrimenti (iPhone) il
  cruscotto viene ruotato al contrario dello schermo.
  Nelle uscite di gruppo c'è la scheda **Gruppo**: mappa e lista dei compagni con distanza, direzione
  rispetto alla tua, velocità e da quanto non si aggiornano; un allarme caduta compare in alto con
  «Vedi sulla mappa» e «Portami lì».
- **Analisi**: mappa colorata per velocità, piega o G con legenda (sfondo OpenStreetMap scurito, senza
  chiavi; con una chiave CARTO in `js/config.js` si usa la mappa scura di CARTO); grafici sincronizzati; cerchio G; confronto tra giri.
- **Gruppi**: si creano liberamente, si invita con codice, link o nome utente (notifica).
- **Uscite di gruppo**: posizione live dei compagni, giri condivisi col gruppo, replay di tutti insieme.
- **Condivisione**: giri privati, condivisi con persone o con un link, oppure pubblici e cercabili in Esplora.
- **Posizione live in solitaria**: link «seguimi» a scelta.
- **Allarme caduta** (serve la calibrazione): urto mentre si va, poi moto a terra e ferma → 30 s per
  annullare → notifica push al gruppo o alle persone scelte, con la posizione. Buche, semafori e
  telefono staccato dal supporto da fermi non fanno scattare l'allarme.
- **Password dimenticata** (non c'è email): codice di recupero personale, mostrato alla registrazione e
  rigenerabile nelle impostazioni; 5 codici sbagliati bloccano il recupero dell'account per un'ora.
  In più, chi lo permette dalla pagina di un gruppo può farsi reimpostare la password da chi l'ha creato
  (e riceve una notifica quando succede).
- **Senza rete**: i giri restano sul telefono e si caricano appena c'è connessione.

## Struttura

- `index.html`, `css/`, `js/`: l'app (JavaScript senza build). `js/recorder.js` contiene la fusione dei sensori.
- `vendor/`: Leaflet e supabase-js.
- `sw.js`, `manifest.webmanifest`, `icons/`: installazione e notifiche push.
- `supabase/migrations/`: schema del database e regole di sicurezza (RLS).
- `supabase/functions/`: `notify` (notifiche push), `account-recovery` (codice di recupero; pubblicata con
  `--no-verify-jwt` perché la usa anche chi non ha fatto l'accesso) e `reset-password` (il creatore di un
  gruppo reimposta la password di un membro che glielo ha permesso).
- `scripts/sql.sh`: esegue SQL sul progetto tramite l'API di gestione di Supabase.
- `test/`: `sim-recorder.mjs` simula la fisica di una moto (curve, frenate, cadute, buche) con le
  convenzioni di Android e iPhone e controlla la fusione dei sensori (`npm test`);
  `backend.mjs` controlla regole di accesso e funzioni sul backend vero; `e2e.cjs` prova l'app nel browser.
  Gli ultimi due creano utenti `zz_…` da cancellare dopo.

## Backend

Supabase (progetto `cipomofjapihjneruiqg`). URL e chiave publishable sono in `js/config.js` (pubbliche per natura).
Le chiavi VAPID private e la service role restano nei segreti di Supabase, mai nel repository.
Il login è con nome utente e password: dietro le quinte l'email è `nome@users.piega.app`, senza conferma.
