# Piega

Telemetria per moto dal telefono: velocità, piega, forze G, giri da soli e in gruppo.
App web installabile (PWA), pubblicata su GitHub Pages: https://salvatoresa.github.io/telemetria-moto/
Video di presentazione (poco più di un minuto): [`media/piega.mp4`](media/piega.mp4)

## Cosa fa

- **Registrazione**: GPS, accelerometro e giroscopio fusi a 10 campioni al secondo.
  La piega è **misurata**, non calcolata: il giroscopio dà il rollio istante per istante e
  l'accelerometro lo riaggancia alla verticale vera (la direzione della forza che sente il telefono
  confrontata con quella che la curva richiede, `atan(v·ω/g)`). Così due moto sulla stessa curva
  danno angoli diversi se il pilota sposta il corpo o le gomme sono diverse. Si salva anche la piega
  «richiesta dalla curva» (moto + pilota).
  Il supporto storto si corregge da solo sui rettilinei; la deriva del giroscopio si stima da fermi.
  Giroscopio e misura assoluta sono uniti da un **filtro di Kalman** (`LeanKF`) i cui pesi non sono
  fissati a mano: vengono dal rumore misurato in quel momento (quello del giroscopio dalle letture
  vicine, quello della misura assoluta dalla sua incoerenza col giroscopio su 0,1 e 0,3 s, che con
  le vibrazioni vere cresce col quadrato della velocità). Se i due restano in disaccordo più di
  quanto il rumore spieghi, il filtro si fida meno del giroscopio. Lo stesso filtro gira dal vivo e a
  fine giro; a fine giro uno smoother (Rauch-Tung-Striebel) usa anche il «futuro» di ogni punto.
  Con le vibrazioni misurate su un giro vero (giroscopio 7-18 °/s, accelerometro 1-3 m/s²) l'errore
  medio è di 1,5-3° nel simulatore; il **massimo** di piega di una curva tende a uscire circa 2° più
  alto (il massimo di una stima con rumore pesca i picchi del rumore), la media in curva no.
  Il GPS non si usa per la piega: a un punto al secondo «spalma» le curve e la sottostima (in media
  di 4-5° sul giro vero, confrontato col rollio del giroscopio).
  Se il supporto è di lato e il telefono è girato verso il pilota, l'«avanti» della moto si ricava
  dal passo «inclina a destra» (la moto ruota attorno al proprio asse avanti) o, senza, confrontando
  accelerazioni e frenate in rettilineo con il GPS (e resta salvato).
  Destra/sinistra e accelera/frena vengono imparati da soli confrontando i sensori con il GPS
  (Android e iPhone usano convenzioni opposte), con un test statistico: con le vibrazioni vere molti
  confronti sono rumore, e un verso già noto si cambia solo con prove molto forti (z ≥ 3,5).
  L'imbardata si confronta con la rotta GPS su 2-3 s (da un secondo all'altro la rotta GPS è troppo
  rumorosa), il rollio con i cambi di piega netti, con soglia che sale col rumore misurato. Anche l'**ordine degli assi del giroscopio** si
  verifica sui dati, perché non tutti i browser lo danno come dice la specifica (Safari dà alpha,
  beta, gamma attorno a x, y, z): da fermi la gravità vista dal telefono deve ruotare come dice il
  giroscopio, in marcia l'imbardata deve seguire la rotta del GPS. Trovato una volta, resta salvato.
  Da fermi e a passo d'uomo (sotto i 6-12 km/h) la piega non si salva e non entra nei massimi: con il
  telefono sul manubrio, girando lo sterzo il telefono si inclina e sembrerebbe piega. Sul cruscotto
  invece si vede sempre, anche da fermi, così si può controllare la calibrazione. Se il telefono è sullo
  sterzo (lo si capisce da fermi: ruota attorno a un asse inclinato come quello di sterzo), nei
  tornanti lenti si toglie l'inclinazione dovuta allo sterzo girato (passo e inclinazione dell'asse
  tipici). I massimi del cruscotto seguono le stesse regole del riepilogo di fine giro.
  La calibrazione è in tre passi, elencati con l'esito di ognuno (✓ rilevato, ✗ non rilevato, – saltato,
  con cosa ha visto): **moto dritta e ferma** (vibrazioni del supporto), **"inclina la moto verso
  destra"** col manubrio dritto (la gravità vista dal telefono si sposta di lato, il giroscopio vede il
  rollio: verso del rollio e ordine degli assi) e **"gira il manubrio a destra e a sinistra"** (telefono
  sullo sterzo o no, verso dell'imbardata). Dopo ogni passo si legge l'esito e si va avanti, si rifà o si
  salta; alla fine una riga dice cosa l'app sa già e cosa imparerà in marcia. L'esito resta visibile
  alla volta dopo. Con lo schermo rivolto al pilota si sa anche se l'accelerometro dà la
  gravità verso l'alto o verso il basso; se gli indizi concordano, imbardata e accelera/frena sono
  fissati subito. Così la piega è giusta dalla prima curva; in marcia i versi restano verificabili
  e le curve vere possono sempre correggerli.
- **Cruscotto** (uno solo, uguale da soli, in gruppo e per chi ti segue; grafica da strumento da pista):
  piega come arco di segmenti con i massimi destro/sinistro, velocità, cerchio G, G max, velocità max,
  distanza e la **mappa con la strada davanti in alto** (tu in basso, così si vede la forma della curva
  che arriva; un tocco passa alla vista d'insieme col nord in alto e dopo 20 s torna a seguirti). Schermo sempre acceso:
  il blocco si chiede col tocco su «Via» e, dove il browser non ce l'ha, ci pensa un video senza suono; se non si riesce, il cruscotto lo dice.
  Il tasto Indietro non chiude il giro: si ferma solo tenendo premuto. Funziona in verticale
  e in orizzontale, anche a tutto schermo da Home su iPhone (tacca e barretta Home rispettate; aperta
  dalla Home la barra in basso arriva al bordo con le icone appena sopra la barretta, solo CSS; il documento non scorre mai, scorre solo il contenuto dell'app, così la barra resta giù in tutte le schede; nell'app installata la radice è alta quanto lo schermo intero, per aggirare il difetto di iOS che la avvia più corta della barra di stato).
  Durante il giro l'orientamento resta quello della partenza: in piega forte il sistema crede che il
  telefono sia stato girato; dove si può (Android) l'orientamento si blocca, altrimenti (iPhone) il
  cruscotto viene ruotato al contrario dello schermo.
  Nelle uscite di gruppo la stessa mappa mostra anche i compagni, e sopra la mappa i tre più vicini con
  distanza e direzione rispetto alla tua; un allarme caduta compare in alto con
  «Vedi sulla mappa» e «Portami lì». Chi non manda la posizione da più di 45 s viene segnato
  («non invia la posizione da 3 min») e il suo segnaposto si sbiadisce; se un compagno che stava
  andando tace da più di un minuto compare un avviso.
- **Fantasma in sella**: se hai già fatto quella strada, corri contro il tuo giro migliore. Sul cruscotto il
  distacco in secondi (+ = sei in vantaggio), una punta viola sull'arco coi gradi che avevi in quel punto e la prossima
  curva con piega e velocità di allora; sulla mappa la sua posizione. Si sceglie nella pagina di partenza
  (automatico, un giro preciso o spento). A fine giro il riepilogo, e la pagina si apre già in confronto.
  Conta solo il tempo in marcia: i semafori non fanno perdere.
- **Si parte senza calibrare**: Piega si calibra da sola nei primi rettilinei (il cruscotto dice «Mi calibro 3/8»), e si
  ricalibra se il supporto si sposta. La calibrazione da fermi resta, e dà tutto dal primo metro. Si può
  premere «Via» prima di casco e guanti: i minuti fermi all'inizio e alla fine si tagliano da soli.
- **Voce nel casco** (a scelta): a curva finita «Destra 32, a 68 all'ora», oppure solo i nuovi massimi; il distacco
  dal fantasma («Guadagni 3 decimi»); un fischio se si supera la piega scelta. Usa la voce del telefono, senza rete.
- **Registrazione interrotta**: se lo schermo si spegne o Piega va in secondo piano, il telefono
  smette di registrare. Al ritorno compare «Registrazione ferma per X s» (con vibrazione), e durante
  il giro c'è l'avviso «GPS perso da N s». Nel giro salvato le interruzioni sono segnalate e sulla
  mappa il tratto mancante è tratteggiato in grigio (in galleria, dove la posizione è stimata, il tratto
  resta colorato ma tratteggiato); dopo un'interruzione la velocità non viene
  ricavata dal punto vecchio.
- **Pagina del giro**: mappa sempre in vista e quattro schede: **Curve** (una alla volta, col voto), **Guida** (cerchio G, tempo a ogni
  piega, bordo gomma, consigli), **Strada** (strade belle percorse, foto, meteo, replay 3D) e **Confronto**.
- **Analisi**: mappa colorata per velocità, piega o G con legenda (sfondo OpenStreetMap scurito, senza
  chiavi; con una chiave CARTO in `js/config.js` si usa la mappa scura di CARTO); dettaglio di una curva alla volta (velocità, piega e frenata/gas ingranditi
  sulla curva, con una frase che la racconta: frenata prima o dentro la curva (sotto 0,35 G «rallenti»,
  perché può essere solo gas chiuso: il telefono misura quanto rallenti, non se usi il freno), piega e velocità alla corda,
  frenate a metà curva, quando si riapre il gas; frecce per passare alla successiva); cerchio G a scala fissa (1,5 G, uguale per tutti i giri) con densità, bordo della G
  usata in ogni direzione, bordo del giro di confronto e quota di tempo in frenata/gas mentre si è in piega.
  GPX, rinomina, pubblico ed eliminazione stanno nel menu ⋯ in alto.
- **Curve una per una**: ogni curva del giro con verso, piega massima, velocità di entrata, minima e
  di uscita, e la frenata prima (G, da che velocità, quanti metri prima o se continua dentro la curva).
  Si ordinano per sequenza, piega o frenata; toccandone una la mappa ci va sopra.
- **Voto e consiglio per ogni curva**: da 0 a 10 quanto la curva è pulita (linea, freno a moto piegata, gas), con la
  cosa da correggere. Andare più forte o piegare di più non alza il voto. Nel giro: voto medio, a destra e a
  sinistra, il difetto che torna più spesso, tempo passato a ogni piega e i 10 km più guidati.
- **Quanto ti sporgi**: di quanti centimetri il corpo sta all'interno della curva rispetto alla moto, curva per curva, a sinistra e a
  destra. È una stima dall'accelerometro e dalla fisica della curva (±4 cm sul giro, ±5 in una curva), con pesi tipici per tipo di moto.
- **Quanto fidarsi dei gradi**: sotto i massimi di ogni giro il margine tipico e cosa lo allarga. Una piega
  sbagliata (colpo al telefono) si toglie dal conto, e si può rimettere.
- **Video della curva**: dal giro o dal replay 3D, verticale, coi gradi misurati e il rallentatore alla corda. Si
  crea sul telefono e si condivide o si salva.
- **Garage**: le proprie moto, col tipo (naked, sportiva, turistica, enduro, motard, classica, custom, scooter) e il colore: è quella che si
  vede nel replay e nel video. Il contachilometri cresce coi giri registrati, le scadenze sono a chilometri o a mesi (tagliando, gomme,
  catena, revisione) e la home avvisa quando una è vicina. Nome e chilometri li vede solo il proprietario.
- **Bordo gomma**: dalla larghezza della gomma dietro e dalla piega, quanto bordo resta mai toccato (stima, a destra e a sinistra).
- **Foto lungo il giro**: al massimo 12, al loro posto sulla mappa (dall'ora dello scatto, o trascinate a mano). Prima di
  caricarle Piega le rifà: posizione, data e modello del telefono nascosti nel file spariscono.
- **Meteo** alla partenza (Open-Meteo): temperatura, cielo, vento e se la strada poteva essere bagnata.
- **Il coach**: legge ogni giro curva per curva e dice che cosa fai bene, che cosa ti limita e che cosa allenare. Sono calcoli
  fatti sul telefono, senza AI e anche senza rete: gli stessi dati danno sempre la stessa risposta. Divide ogni curva in
  discesa, percorrenza e uscita e guarda sette cose: velocità d'ingresso, linea, freno a moto piegata, gas in percorrenza, gas
  in uscita, frenata, rilascio. Dà un giudizio solo quando i numeri lo rendono probabile almeno all'80%. Un esercizio alla
  volta, con un obiettivo vicino, e al giro dopo ti dice se ha funzionato; le curve da rivedere si aprono con un tocco. In
  «Il tuo coach» l'andamento di ogni cosa giro dopo giro, le differenze fra destra e sinistra, che cosa è cambiato. Lo vedi
  solo tu, anche se il giro è pubblico.
- **Confronto sullo stesso tratto**: si scelgono uno o due altri giri (prima quelli passati dalla stessa zona,
  anche di altri); Piega trova i tratti percorsi da entrambi nello stesso verso (anche se i giri
  partono in punti diversi o fanno strade in parte diverse), li colora sulla mappa dove si guadagna o
  si perde, e mostra tempi e grafico del distacco metro per metro.
- **Replay 3D** («Rivedi in 3D» nella pagina del giro): il giro su un **foglio di misura in scala**. La strada ha la forma, le curve e il
  rilievo della mappa e la larghezza tipica del suo tipo; quadretti da 1 e 10 metri, tacche ogni 10 metri e chilometri sul bordo. La tua moto
  piega dei gradi misurati e il pilota si sporge dei centimetri stimati, con l'asse della moto e il baricentro del corpo segnati; alla corda di ogni curva un cartello coi gradi. Viste da dietro, da
  davanti, di fianco, dal casco e dal drone; si gira attorno col dito, si avvicina con due. Rallentatore fino a 0,25×, salto da una curva
  all'altra, piega di tutto il giro sulla linea del tempo. Con «Affianca» e «Aggiungi» si corre contro uno o due altri giri, tuoi o dei tuoi amici:
  partono alla pari prima di ogni curva e si legge chi guadagna. La larghezza della strada, la posizione nella corsia e il gesto del pilota
  sono disegno; forma, posizione, quote e piega no. Strade © OpenStreetMap (OpenFreeMap), rilievo Mapterhorn.
- **Esportazione GPX** (con velocità, piega e G per punto), per Strava, Komoot, Google Earth e simili.
- **Esportazione CSV**: tutti i canali, un campione per riga (velocità, piega, piega richiesta, G laterale
  calcolata, G longitudinale, imbardata, raggio di curva, quota, precisione GPS), per Excel o altri software.
- **Qualità dei dati** (menu ⋯ del giro): letture dei sensori al secondo, buchi, fix GPS al secondo, precisione,
  fix estrapolati in galleria, velocità scartate, ritardo del GPS. La G laterale è calcolata (velocità ×
  imbardata), non misurata, e l'app lo dice.
- **GPS in ritardo e gallerie**: il ritardo della velocità GPS (circa 1 s sui telefoni provati) si impara dai
  dati e si compensa; in galleria i punti estrapolati dal telefono non danno velocità, e all'uscita i primi fix
  poco precisi pesano poco: la piega segue il giroscopio finché il GPS torna affidabile.
- **Registrazione diagnostica** (attiva di serie, si spegne nella pagina di partenza): copia dei dati grezzi di
  sensori e GPS, salvata sul telefono (circa 6 MB l'ora; si tengono le ultime 6). Da Impostazioni →
  Registrazioni diagnostiche si scarica il file o lo si invia per l'analisi (tabelle `diag_uploads` e
  `diag_parts`, ultime 5 per persona). Il file si ripassa nel registratore con
  `node test/replay.mjs file.json.gz [--csv out.csv] [--da-zero]`, che rifà la fusione dei sensori e
  stampa cosa ha imparato, piega, urti e curve; `scripts/diag.sh` elenca e scarica quelli inviati.
- **Strade belle**: 2.936 tratti pieni di curve in Italia, Corsica e subito oltre il confine, scelti dalla forma della strada: curve,
  tornanti, quota, lunghezza, quanto distano da te. Ogni strada dice quante volte l'hai fatta e con che piega, e i piloti ci segnano asfalto
  e traffico. Il punteggio non sa niente dell'asfalto: quello lo dicono loro.
- **Giro ad anello**: «da dove» e quanti chilometri, e Piega mette in fila le strade belle riportandoti a casa evitando le autostrade.
  Si apre nel navigatore (Google Maps, Mappe di Apple, Waze), si scarica in GPX o si segue sul cruscotto.
- **Percorso sul cruscotto**: una strada bella, un anello o un giro già fatto (tuo o di un altro) diventa la linea davanti a te, con quanto
  manca e, se esci, da che parte sta. Niente indicazioni di svolta: per quelle c'è il navigatore.
- **Mappa delle tue strade e riepilogo**: tutte le strade fatte colorate per piega, e per ogni mese o anno chilometri, strade nuove, curve,
  piega tipica e voto, con un'immagine da condividere. La velocità non c'è, apposta.
- **Gruppi**: si creano liberamente, si invita con codice, link o nome utente (notifica). Togliendo qualcuno il codice cambia, così non rientra da solo.
- **Uscite di gruppo**: posizione live dei compagni, giri condivisi col gruppo, replay di tutti insieme.
- **Voce fra piloti** (a scelta): nell'uscita di gruppo ci si parla nel casco, e chi ti segue da casa può parlare con te. Il microfono si
  apre quando parli e si chiude su vento e motore. L'audio va da telefono a telefono; se la rete non lo permette passa dal server.
  Niente si registra.
- **Condivisione**: giri privati, condivisi con persone o con un link, oppure pubblici e cercabili in Esplora. Tolto il link, quelli già mandati
  non valgono più, nemmeno se poi lo rimetti.
- **Posizione live in solitaria**: link «seguimi» a scelta. Chi apre il link vede **il tuo cruscotto dal
  vivo** (piega, velocità, G, massimi, mappa), come se fosse in moto con te, con circa un secondo e mezzo
  di ritardo; se la diretta non arriva resta la posizione aggiornata ogni 10-15 s.
- **Allarme caduta** (serve la calibrazione, anche quella fatta da soli in marcia): urto mentre si va, poi moto a terra e ferma → 30 s per
  annullare → notifica push al gruppo o alle persone scelte, con la posizione. Buche, semafori e
  telefono staccato dal supporto da fermi non fanno scattare l'allarme.
- **Password dimenticata** (non c'è email): codice di recupero personale, mostrato alla registrazione e
  rigenerabile nelle impostazioni; 5 codici sbagliati bloccano il recupero dell'account per un'ora.
  In più, chi lo permette dalla pagina di un gruppo può farsi reimpostare la password da chi l'ha creato
  (e riceve una notifica quando succede).
- **I tuoi dati** (Impostazioni): che cosa si salva e chi lo vede, in parole semplici (si legge anche prima di iscriversi); tutti i tuoi giri e
  le moto in un file; l'account si elimina da soli, con tutto quello che c'è dentro, e i gruppi creati passano ai compagni.
- **Cinque lingue**: italiano, inglese, tedesco, francese e spagnolo, con la voce nel casco e gli avvisi. Quella del telefono, o un'altra in
  Impostazioni; si cambia anche prima di entrare.
- **Tema chiaro o scuro**, o come il telefono (Impostazioni, Aspetto), replay 3D compreso. Il cruscotto è nero sempre.
- **Senza rete**: i giri restano sul telefono e si caricano appena c'è connessione; gli ultimi 12 giri aperti e le strade già
  viste si riguardano lo stesso.
- **Reattività**: l'app si apre dalla copia salvata sul telefono, senza aspettare la rete (una
  versione nuova si scarica in sottofondo e la pagina si ricarica da sola, mai durante un giro: per
  questo a ogni pubblicazione va cambiato `CACHE` in `sw.js`). Le schede si disegnano subito con gli
  ultimi dati noti, salvati anche sul telefono, e si aggiornano quando arrivano quelli nuovi; ogni
  modifica fatta dall'app svuota questa cache. La barra in basso è una sola e la scheda toccata si
  accende subito. I grafici si disegnano una volta: il cursore che segue il dito è un elemento
  sopra la tela. Mappa, grafici e curve del giro arrivano subito dopo la pagina, un pezzo alla volta.

- **Da computer**: stesso sito, con barra laterale, pagine larghe e la pagina del giro con mappa e
  grafici affiancati. Si guardano e confrontano i giri e si gestiscono gruppi e condivisioni; si
  registra solo dal telefono (il computer si riconosce dalle capacità dello schermo: nessun tocco,
  puntatore preciso).
- **Backoffice** (`#/admin`, solo per gli amministratori, link in Impostazioni): utenti, giri,
  uscite, allarmi, spazio occupato, andamento degli ultimi 30 giorni e registrazioni diagnostiche
  da scaricare. Le funzioni del database rifiutano chi non è in `public.admins`.

## Documentazione per chi ci lavora

`CLAUDE.md` (punto di partenza, regole fisse) e `docs/`: `ARCHITETTURA.md`, `DATI.md`, `SENSORI.md`, `STRADE.md`,
`DECISIONI.md`, `OPERAZIONI.md`, `STATO.md`. In `.claude/skills/` le guide passo per passo (pubblicare, provare l'app, database,
diagnosi di un giro, interfaccia, tecniche web, Postgres): Claude Code le carica da solo.

## Struttura

- `index.html`, `css/`, `js/`: l'app (JavaScript senza build). `js/recorder.js` contiene la fusione dei sensori.
- `vendor/`: Leaflet, supabase-js, Three.js e il carattere Archivo.
- `data/strade/`: catalogo delle strade belle e dei luoghi (`scripts/strade.mjs`), da OpenStreetMap (licenza ODbL).
- `media/`: video di presentazione e sottotitoli.
- `sw.js`, `manifest.webmanifest`, `icons/`: installazione e notifiche push.
- `supabase/migrations/`: schema del database e regole di sicurezza (RLS).
- `supabase/functions/`: `notify` (notifiche push), `account-recovery` (codice di recupero; pubblicata con
  `--no-verify-jwt` perché la usa anche chi non ha fatto l'accesso) e `reset-password` (il creatore di un
  gruppo reimposta la password di un membro che glielo ha permesso).
- `scripts/sql.sh`: esegue SQL sul progetto tramite l'API di gestione di Supabase.
- `scripts/diag.sh`: elenca le registrazioni diagnostiche inviate e ne scarica una (`./scripts/diag.sh <id>`); `scripts/diagnosi.sh` la analizza anche.
- `scripts/lingue.mjs`: controlla che ogni frase dell'app abbia la sua traduzione (`js/lang/`).
- `scripts/controlla.mjs` (dimenticanze prima di pubblicare), `scripts/online.sh` (aspetta la versione nuova sul sito),
  `scripts/consigli-db.mjs` (consigli di Supabase), `scripts/pulizia.mjs` (via gli utenti di prova).
- `test/`: `sim-recorder.mjs` simula la fisica di una moto (curve, frenate, cadute, buche) con le
  convenzioni di Android e iPhone e controlla la fusione dei sensori, anche ripassata da un file
  diagnostico; `track-tests.mjs` controlla curve, interruzioni, GPX e confronto dei tratti; `coach-tests.mjs`
  prova il coach con piloti finti, ognuno col suo difetto (`npm test` li esegue tutti); `replay.mjs` ripassa un file diagnostico; `perf.cjs` misura la reattività su un
  telefono simulato lento (avvio, schede, giro lungo, grafici, mappa, cruscotto);
  `backend.mjs` controlla regole di accesso e funzioni sul backend vero; `e2e.cjs` prova l'app nel browser, a parti (`test/e2e/`).
  Gli ultimi due creano utenti `zz_…` da cancellare dopo.

## Backend

Supabase (progetto `cipomofjapihjneruiqg`). URL e chiave publishable sono in `js/config.js` (pubbliche per natura).
Le chiavi VAPID private e la service role restano nei segreti di Supabase, mai nel repository.
Il login è con nome utente e password: dietro le quinte l'email è `nome@users.piega.app`, senza conferma.
