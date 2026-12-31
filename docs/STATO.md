# Stato del progetto

Aggiornare a ogni lavoro concluso (cosa è cambiato, cosa resta). Ultimo aggiornamento: 25/12/2026
(v50 pubblicata il 25/12/2026: il video di presentazione con la voce scelta dal proprietario).

## Fatto e pubblicato

- Registrazione con fusione sensori (Kalman con pesi dal rumore misurato), cruscotto verticale e
  orizzontale, orientamento fermo, schermo sempre acceso, giri offline caricati dopo.
- Calibrazione + passi facoltativi "inclina a destra" / "gira il manubrio"; esito salvato anche nella diagnostica.
- Analisi del giro: mappa colorata, dettaglio curva per curva (`curveBrakes` e `reopenAfter` in `js/track.js`; i grafici
  sull'intero giro sono stati tolti: illeggibili sul telefono, la mappa colorata fa lo stesso lavoro), cerchio G
  con densità e bordo della G usata (`ggProfile` in `js/track.js`), azioni secondarie nel menu ⋯, curve una per una, confronto
  sullo stesso tratto, GPX, interruzioni segnalate.
- Gruppi, inviti, uscite live con vista gruppo durante il giro, replay, allarme caduta con notifiche push.
- Condivisione (persone, link, pubblico) ed Esplora.
- Recupero password con codice personale; reset dal creatore del gruppo se permesso.
- Diagnostica facoltativa (dati grezzi + consumi: CPU, batteria, rete, memoria ogni minuto) con ripasso nel simulatore.
- **Backoffice admin** `#/admin` (panoramica, utenti, giri, diagnostica scaricabile, allarmi, spazio).
- **Uso da PC**: barra laterale, pagine larghe, mappa e grafici affiancati; registrazione solo da telefono.
- Base di conoscenza: `CLAUDE.md` + `docs/`.

- **Fase 1 dell'audit (17/12/2026)**: qualità dei dati salvata nel giro e mostrata (menu ⋯ → Qualità dei dati);
  istante del fix e ritardo della velocità GPS stimato dai dati (~1,1 s sui giri veri) e compensato; fix
  estrapolati in galleria riconosciuti, velocità tenuta e pesata dalla sua incertezza, ripresa dal primo fix
  preciso; campioni senza GPS registrati per 2 minuti; quota d'imbardata nel rollio stimata a fine giro;
  esportazione CSV di tutti i canali; G laterale indicata come calcolata; diagnostica attiva di serie (v2, con
  istante del fix e intervallo dei sensori); resoconto di `replay.mjs` con qualità e prove da fermi.
  Poi: tratti senza GPS (galleria, posizione stimata) tratteggiati sulla mappa; quota d'imbardata solo per il
  giro, fino al punto fisso; `scripts/ricalcola.mjs` (ricalcolo dei giri salvati dalla diagnostica) e
  `test/valida-osm.mjs` (piega contro la fisica col raggio delle strade di OpenStreetMap). Documento dell'audit
  (privato del proprietario, punteggio, piano, protocollo di validazione): https://claude.ai/artifact/L1EFcWvNLKdjq68ZMJaDzE

- **Piega massima tenuta 0,5 s (17/12/2026)**: massimo del giro, picco di ogni curva e confronto fra giri
  con la stessa regola (`heldMax` in `js/track.js`); eccesso medio sul vero da +1,5° a +0,8° nel simulatore.
  Primo passo del piano: poi piega dall'imbardata scomposta, telefono in alto nelle esse, rifinitura di
  velocità e posizione a fine giro, filtro unico.
- **Piega dalla rotazione in curva (17/12/2026)**: seconda misura assoluta della piega, senza velocità GPS
  (`yawMeasure` in `js/recorder.js`, `docs/SENSORI.md`). Errore nel simulatore −40% nelle esse, −25% in rotonde
  e tornanti, dal vivo e a fine giro; curve veloci invariate. Sui giri veri nessuna differenza misurabile contro
  OpenStreetMap. Non sistema ancora il cruscotto nella rotonda dopo la galleria (rollio sporcato dall'imbardata).
- **Telefono in alto (17/12/2026)**: la spinta laterale del rollio sul telefono (altezza × accelerazione del
  rollio) si toglie dalla misura dell'accelerometro, con l'altezza stimata sul giro (0,31-0,33 m sui giri di
  Salvatore, 0,71 m su quello di Peppe) e tenuta nella calibrazione per il giro dopo. Nelle esse del simulatore
  −25% di errore a fine giro; sui giri veri, dove il rollio è lento, il cruscotto si avvicina del 3-7% alla
  piega rifinita.
- **Velocità e posizione a fine giro (17/12/2026)**: smoother avanti-indietro con accelerometro, giroscopio e
  fix spostati all'istante di misura (`refineMotion` in `js/recorder.js`, `docs/SENSORI.md`). Simulatore: in
  galleria velocità rms 28,8 → 1,6 km/h e posizione 69 → 3 m; col GPS in ritardo posizione 18 → 1,5 m. Giri
  veri: niente più salti di posizione (lunghezza del percorso uguale a quella dalla velocità, prima fino a +50%),
  rotonda di piazza Sannazaro 64 → 41 km/h di media; piega quasi invariata. Solo per i giri registrati da qui
  in poi (servono i fix grezzi nei campioni). Manca: aggancio alle strade (map matching).
- **Rollio 3D e strada nei buchi GPS (17/12/2026)**: il rollio dal vivo è la derivata della piega calcolata con
  la verticale vera (gravità del telefono), non più il giroscopio sull'asse "avanti": in salita e discesa
  l'imbardata non entra più nella piega. Piazza Sannazaro: cruscotto 42,5° → 30,8° (rifinita 29°); quota
  d'imbardata dei giri da 6-17% a 2-3% (quasi sempre non usata). A fine giro nei buchi lunghi del GPS la
  velocità tiene conto della distanza tra i fix prima e dopo. È la parte del "filtro unico" che i dati hanno
  mostrato utile: un filtro unico completo (assetto 3D, velocità e posizione insieme) non è stato fatto.

- **Identità (17/12/2026)**: strumento di misura per chi vuole migliorare (`docs/DECISIONI.md`). Grafite, bianco
  scala, rosso solo per il massimo; carattere Archivo; icona e logo nuovi (`scripts/icone.mjs`); cruscotto con
  scala graduata, tacche rosse del massimo e ago su molla smorzata; striscia della piega con i due massimi
  nella home e in ogni giro; pulsante "tieni premuto", caricamenti e avanzamenti a tacche; via le animazioni
  che rimbalzano. Manca: "di quanto sei migliorato" sulle singole curve (serve il confronto tra giri sulla
  stessa curva), riga descrittiva in altre lingue.
  Poi (18/12) **direzione A**: pagine come foglio di misura chiaro (niente riquadri, righe e righelli, numeri
  enormi, carta millimetrata, mappa in bianco e nero), cruscotto e allarme neri. Home col massimo a sinistra e
  a destra e l'andamento degli ultimi 10 giri; intestazione del giro coi due massimi; giri in righe da tabella;
  cruscotto verticale con la scala in alto a tutta larghezza.
  Poi (18/12) **cruscotto unico**: uguale da soli e in gruppo (niente più schede Strumenti/Gruppo), con la
  mappa sempre presente e la strada davanti in alto; in gruppo i compagni sulla stessa mappa e i tre più
  vicini sopra. Chi segue il link vede il cruscotto del pilota dal vivo (Realtime broadcast, solo se
  qualcuno guarda). Grafica da strumento da pista: arco di segmenti per la piega, pannelli con gli angoli
  tagliati, numeri inclinati, modo SOLO / GRUPPO / DIRETTA. Da provare in moto: leggibilità al sole,
  consumo con la mappa sempre accesa, rotazione della mappa in curva.
- **Giri del 18/12/2026 (mattina 38 min, sera 32 min, codice del 17/12)**: cruscotto contro piega rifinita
  0,96° e 0,99° rms (i giri del 16-17/12 ripassati col codice attuale: 1,4-2,2°); curve contro la fisica con
  le strade di OpenStreetMap, 29 curve: −0,8 ± 2,6° (giri del 16-17/12: −1,0 ± 3,0°); quota d'imbardata 3,2% e
  0 (non netta); piega dalla rotazione in curva d'accordo in 99/99 e 132/133 finestre; ritardo GPS 0,75 e 0,86 s;
  passi di calibrazione riusciti al primo colpo. Il «filtro unico» completo non è stato fatto (sono stati fatti
  i pezzi che i dati mostravano utili, vedi sotto).
- **Calibrazione a passi separati (18/12/2026)**: tre passi con l'esito di ognuno, «Avanti / Rifai / Salta»;
  il passo del manubrio vale anche senza l'inclinazione e conta più delle rotazioni viste da fermi; il
  telefono sullo sterzo si decide sulla mediana (il 18/12 mattina era stato deciso «no» per sbaglio).
- **Analisi AI da istruttore di guida sportiva (18/12/2026)**: istruzioni riscritte senza riferimenti alla
  sicurezza (trail braking come tecnica, frenata forte e breve, gas presto, transizioni nel cerchio G,
  simmetria); su strada si giudicano le curve più impegnate (nuova lista delle 5 più piegate) e una curva
  fatta piano non è un errore. Sezioni nuove; le analisi di prima si possono rifare.

- **Fantasma in sella (22/12/2026)**: sul cruscotto distacco dal proprio giro migliore sulla stessa strada, sua piega
  sull'arco (punta viola), sua prossima curva (verso, piega, velocità) e sua posizione sulla mappa. Provato
  ripassando i giri veri del 16 e 18/12: 21-22 km agganciati, distacco finale come quello del confronto (−67 s
  contro −60, −353 contro −358), mai agganciato nel verso opposto. **Da provare in moto**: leggibilità della riga
  viola e utilità dei gradi annunciati prima della curva.
- **Replay 3D (22/12/2026)**: «Rivedi in 3D» nella pagina del giro; strada con quote dalla traccia, moto che piega dei gradi
  misurati, quattro viste, un secondo giro affiancato. **Da provare su un telefono vero**: fluidità (nelle
  prove solo grafica simulata dal computer; sotto 28 fotogrammi al secondo toglie da solo ombre e risoluzione).

- **Oltre i concorrenti (22/12/2026, v38)**: calibrazione automatica in marcia e taglio dei minuti fermi, voce nel casco,
  voto e consiglio per curva, tempo in piega e 10 km più guidati, affidabilità della misura, piega sbagliata da
  togliere, video verticale della curva, garage con scadenze. **Da provare su telefono vero**: voce su iPhone con
  musica e interfono, video su iPhone (formato e fluidità), calibrazione automatica dal vivo e su Android.
  Le soglie del voto sono tarate su 5 giri veri: da rivedere coi prossimi.

- **Tutto ciò che mancava rispetto agli altri (23/12/2026, v39)**, chiesto dal proprietario:
  - **Strade belle**: catalogo di 2.936 tratti (Italia, Corsica, passi di confine) da OpenStreetMap, sulla mappa di Esplora con
    curve, tornanti, quota e distanza; pagina di ogni strada coi propri passaggi, le medie dei giri pubblici e i giudizi su
    asfalto e traffico; **giro ad anello** da un punto e per i chilometri chiesti; percorso sul cruscotto (`docs/STRADE.md`).
  - **Diario**: mappa di tutte le strade fatte colorate per piega, riepilogo di mese e anno con immagine da condividere.
  - **Pagina del giro**: quattro schede, confronto fra tre giri, bordo gomma usato, foto lungo il percorso, meteo.
  - **Voce fra piloti** nell'uscita di gruppo e con chi segue il link, da telefono a telefono.
  - **Moto del garage** (8 tipi, colore) nel replay, nel video e sul fantasma.
  - **Replay e video con la forma vera della strada**: la traccia si aggancia alla mappa, coi tornanti, il rilievo, le case e la
    luce dell'ora del giro.
  - **Revisione dell'interfaccia**: navigazione, preparazione del giro, pagina del giro e impostazioni rifatte per un'app più grande.
  - **Senza rete**: gli ultimi 12 giri aperti si rivedono; l'app non resta in attesa più di 5 secondi.
  - **Video di presentazione** (`media/piega.mp4`), anche nella pagina di accesso; rifatto da capo con la v44.
  **Mai provati su un telefono vero o in moto**: fantasma, replay 3D (fluidità), voce fra piloti (consumo, interfono, rete mobile), video della curva su
  iPhone, calibrazione automatica, foto dalla galleria. La prova del backoffice nel browser non è stata rifatta (vedi `docs/OPERAZIONI.md`).

- **Passata di controllo con le skill (23/12/2026, v40)**, chiesta dal proprietario:
  - **I tuoi dati** (Impostazioni): chi vede che cosa, tutti i giri e le moto in un file, cancellazione dell'account (i gruppi passano ai compagni).
    La stessa spiegazione si legge prima di iscriversi.
  - **Si legge e si tocca meglio**: colori di sinistra, destra e verde più scuri sul foglio chiaro, etichette del cruscotto più grandi, comandi
    piccoli con un'area di tocco più larga, password con «Mostra», pannelli usabili da tastiera (Esc, Tab), titolo di ogni pagina.
  - **Cruscotto intero su ogni schermo**: su un telefono basso dentro il browser il pulsante per fermare usciva sotto e, girato col fantasma,
    la velocità veniva tagliata. Ora si stringono mappa, arco e numeri secondari, mai velocità e pulsante (`test/cruscotto.cjs`, 65 casi).
  - **Meno dipendenze**: il carattere sta nel sito invece che da Google; la pagina carica codice solo da sé stessa (Content-Security-Policy);
    i moduli dell'avvio si chiedono tutti insieme.
  - **Difetti trovati rileggendo il codice** (tredici, tutti corretti). I più seri: chi ereditava un gruppo da un account cancellato avrebbe ereditato
    anche il permesso di reimpostare le password; il microfono restava acceso uscendo dalla voce mentre il telefono chiedeva il permesso; cancellando
    l'account le foto sparivano anche se poi il server rifiutava; con rete lenta una correzione della piega poteva riscrivere una traccia vecchia.
  - **Revisione di sicurezza** (cinque correzioni, migrazione `20261223200000`): gli script di diagnosi mettevano nell'SQL un codice preso dal file
    caricato da chiunque (nessuno l'aveva sfruttato); chi viene tolto da un gruppo non rientra col codice vecchio; un link tolto e rimesso è nuovo; la
    posizione dal vivo finisce con l'uscita e comunque dopo 12 ore; «Esci» vale anche senza rete, e le registrazioni dei sensori restano di chi le ha fatte.
  - **Attrezzi**: sette skill in `.claude/skills/`, `scripts/controlla.mjs`, `consigli-db.mjs`, `pulizia.mjs`, `online.sh`, `diagnosi.sh`, `test/guarda.cjs`,
    `test/cruscotto.cjs`.

- **Mappa del cruscotto più leggera (23/12/2026, v41)**: il primo giro vero con la mappa sempre presente (23/12, 21,7 km, iPhone) aveva 183 vuoti
  nei sensori da 50-190 ms, uno ogni 4 secondi o multipli, anche da fermi; nei cinque giri di prima erano 0-3. Si era data la
  colpa alla tela della mappa ricreata ogni secondo, e la si è tolta (linee in SVG: da 7,3 MB al secondo a zero, misurato): era un'aggravante, la causa
  vera l'ha trovata la v46. La scala della mappa cambiava 111 volte in mezz'ora, ora 19. La piega di quel giro non ne ha risentito in modo visibile
  (−1,3° ± 3,2° contro la fisica).

- **Pagina bianca alla prima visita (v42)**: nei minuti dopo la pubblicazione della v41 GitHub Pages ha rifiutato (503) due file su
  centinaia. Se capitava ad `app.js`, a Leaflet o allo stile, chi non aveva ancora l'app vedeva una pagina bianca, senza mappe o senza
  stile. Ora si ricarica da sola una volta e, se non basta, lo dice (`js/avvio.js`).
- **Barra che dava un errore, uscita che restava ferma, cerchio G in vista (23/12/2026, v43)**: dopo Impostazioni o la pagina di un gruppo ogni
  tocco sulla barra mostrava «PANEL[…] is not a function» (dalla v39: i clic andavano su ogni `[data-k]` del documento, barra compresa). L'ha
  visto il proprietario: nessuna prova toccava la barra da lì. Ora `tocca` prova tutti i comandi di tutte le pagine; ha trovato anche la
  pagina dell'uscita, che riaperta di corsa restava ferma alle prime posizioni e lasciava aperto il canale di prima (`api.channel`), lo stesso
  giro letto da due apparecchi insieme (409 su `road_rides`) e un ridisegno di Leaflet su una mappa già chiusa. Un errore del codice ora si
  presenta come tale («Errore dell'app, non tuo»). Il cerchio G, finito in fondo alla scheda «Guida» con la v39, è la prima cosa che si vede.

- **Schermo acceso, replay in scala, quanto ti sporgi e tutta l'app riordinata (23/12/2026, v44)**, chiesto dal proprietario:
  - **Lo schermo si spegneva durante il giro.** Causa più probabile: Safari concede il blocco schermo solo dentro un tocco, e lo si chiedeva dopo la domanda
    sui sensori; il video di riserva era muto e in «loop», che su iPhone non tiene acceso niente. Ora si chiede al tocco su «Via», si richiede a ogni tocco se manca,
    e se non si riesce il cruscotto lo dice (`js/awake.js`). **Da confermare su un iPhone vero**: lo dice la riga «schermo» di `test/replay.mjs` sulla prossima registrazione.
  - **Replay 3D come foglio di misura**: via case, alberi, cielo e sole; carta, strada larga il giusto, quadretti, tacche e curve di livello, obiettivo lungo, colori e
    caratteri dell'app (`js/world3d.js`). **Moto e pilota rifatti come una tavola d'officina** (`js/ink3d.js`, `js/bike3d.js`, `js/rider3d.js`): telaio, motore, sospensioni e ruote
    veri, contorno a inchiostro, una linea ogni 10 cm, asse della moto e baricentro del pilota segnati. Le icone del garage sono lo stesso disegno. Fra un braccio di
    tornante e l'altro il terreno scende lungo una scarpata: prima saltava, e lungo i muri restavano dei denti. I muri sono di carta, con una riga a ogni metro.
  - **Quanto ti sporgi**: centimetri del corpo all'interno della curva, dall'accelerometro (`js/body.js`, `docs/SENSORI.md`): nella scheda «Guida», nella frase di ogni
    curva, nel replay (il pilota si sposta di quei centimetri), nell'analisi AI. Sui tre giri veri con diagnostica: +1,5, +1,2 e +5,5 cm, ±4. **Mai confrontato con un video.**
  - **Come ci si muove**: Indietro riporta alla pagina di prima, nello stesso punto, con la stessa scheda e gli stessi filtri; durante il giro non lo chiude più; la scheda
    accesa toccata di nuovo riporta in cima; col telefono girato la barra passa di lato. Un giro salvato dove non prende sta subito in cima all'elenco e si
    riapre (prima c'era solo la scritta «è sul telefono»), gli elenchi restano anche se la rete sparisce subito dopo un salvataggio, e il riepilogo del mese si apre anche senza rete.
    Un giro salvato mentre un altro si sta caricando parte subito dopo: prima restava sul telefono fino alla riapertura dell'app. Appena caricato resta comunque in elenco e si
    riapre anche se la rete sparisce. E mentre la pagina del giro si ridisegna perché il caricamento è finito, i suoi pulsanti funzionano: prima un tocco in quel momento andava perso.
  - **Aspetto**: una testata sola per tutte le pagine, vuoti e attese uguali dappertutto, pannelli coi campi affiancati quando lo schermo è basso, comandi e scritte più grandi
    dove si toccava male, nomi dei compagni che non si coprono sulla mappa. In sella avvisi e messaggi stanno sulla mappa: col telefono girato coprivano piega e velocità. Provato a 320, 360, 390 e 430 px, girato, tablet e computer.
  - **Rete che c'è ma non risponde** (in montagna è più comune di quella che manca): le pagine restavano ferme sul marchio finché il browser non si stancava. Ora si aprono entro 5 secondi
    con quello che c'è, e si aggiornano quando la risposta arriva. Un giro di gruppo interrotto e ripreso dove non prende resta nel gruppo.
  - **Uscita chiusa da un altro**: chi è ancora in giro lo legge sul cruscotto entro mezzo minuto, anche se chi l'ha chiusa aveva già finito il suo giro da un pezzo.
  - **Prove nuove**: parte `flusso` dell'e2e, 8 controlli nel simulatore, 10 nelle tracce sul corpo del pilota e 4 sullo schermo acceso con un telefono finto.
    `test/perf.cjs` si fermava a metà da alcune versioni (cercava comandi spostati): rifatto sulle pagine di adesso. `scripts/controlla.mjs` trova anche una funzione usata senza
    importarla: il file si carica lo stesso, e si rompe solo quando qualcuno ci passa.
  - **Video di presentazione rifatto da capo** (39 s invece di 76): una frase semplice per scena, il 3D di adesso, cruscotto e pagine veri, musica nuova scritta apposta
    (nessun diritto di altri). Orizzontale 1920×1080 e verticale 1080×1920 per la pubblicità; nel repository c'è solo l'orizzontale leggero. I giri che si vedono sono
    simulati su strade vere (Muraglione e Stelvio), ed è scritto nel video.

- **Passata delle otto skill scaricate (24/12/2026, v45)**, chiesta dal proprietario:
  - Database (`20261224020000_permessi_stretti.sql`, già applicata; va bene anche con le versioni online): vedi «Permessi stretti» in `docs/DATI.md`.
  - Contrasto forzato di Windows: interruttori, scelte e linguette mostrano di nuovo che cosa è acceso (il sistema toglie gli sfondi).
  - Testi: «1 curva», «Avvisata una persona», «Partono da… e ci tornano»; «avvisi» al posto di «notifiche»; un errore del server sconosciuto dice che cosa fare.
  - Guardato e lasciato com'è: axe su pagine, pannelli, cruscotto e replay 3D senza errori WCAG (solo titoli che passano da h1 a h3: non è un requisito);
    tastiera senza trappole; nessuno spostamento della pagina mentre si carica; la parte lenta all'apertura sono le tessere della mappa, che vengono da fuori.
  - Resta: `notify` non ha un limite di frequenza (chi condivide o invita può mandare molti avvisi alla stessa persona).

- **Coach di calcoli, sensori senza vuoti, tema scuro, cinque lingue (24/12/2026, v46)**, chiesto dal proprietario:
  - **Il coach non è più un'AI**: legge ogni curva in tre fasi, conta sette abilità e dice «ti limita» solo quando è sicuro all'80% (`js/phases.js`, `js/coach.js`,
    `docs/ARCHITETTURA.md`). Un esercizio alla volta, con un numero da raggiungere, seguito giro dopo giro: raggiunto con due giri buoni, dopo quattro senza
    cambiamenti cambia il modo di allenarlo. Nella scheda «Guida» di ogni giro, in Home e nella pagina nuova `#/coach`. Funziona senza rete. Provato con piloti
    finti che hanno un difetto noto (33 controlli) e letto sugli otto giri veri. **Da confermare con chi guida**: le soglie vengono da due piloti soli.
  - **I vuoti nei sensori** venivano dal video muto di 4 secondi che teneva acceso lo schermo: ogni volta che ricominciava l'iPhone fermava la pagina. Ora dura
    venti minuti, e le letture arrivate in ritardo tornano al loro istante (`docs/SENSORI.md`, «La pagina che si blocca»). **Da confermare col prossimo giro vero**:
    i blocchi devono tornare a 0-3 (lo dice `test/replay.mjs`).
  - **Aspetto** chiaro, scuro o come il telefono (Impostazioni). Cruscotto e allarme restano neri, l'immagine da condividere chiara.
  - **Cinque lingue**: italiano, inglese, tedesco, francese, spagnolo, scelte dal telefono o a mano, anche prima di entrare. Tradotti l'app (1.432 frasi), la voce nel
    casco e gli avvisi, che arrivano nella lingua di chi li riceve. Restano in italiano il backoffice e i nomi delle strade. **Le traduzioni non le ha rilette
    nessuno di madrelingua**, e la voce nelle altre lingue dipende da quelle installate sul telefono.
  - Database (`20261224100000_coach_e_lingua.sql`): tabella privata `ride_coach`, colonna `profiles.lang`, avvisi di `delete_my_account` nella lingua di chi li riceve.
  - Difetto trovato dalle prove: «Rivedi in 3D» toccato mentre il confronto si stava caricando partiva senza il giro a confronto. Ora lo aspetta, al massimo sei
    secondi. Aspettando, però, dati nuovi potevano ridisegnare la pagina e il tocco andava perso: visto provando il sito vero, corretto con la v47 (`data-busy`).
  - Prove nuove: `coach` e `aspetto` nell'e2e, `FINTA=1` (una lingua che non esiste: trova le parole che non passano dalle traduzioni).
  - Resta: la tabella `ai_analyses` (5 righe, le analisi vecchie) è ferma: si toglie quando lo dice il proprietario.

- **Reel in 3D (30/12/2026)**, chiesto dal proprietario sullo stile di un reel di storie: verticale e orizzontale, moto sportiva e pilota dettagliate, col brano scelto dal proprietario (fuori dal repository), più la copia
  senza musica. Dal 31/12 movimento, luce, camera e scritte seguono i colpi del brano, e il reel dura 79 secondi: sono tornate le riprese vere col cruscotto accanto e ci sono anche calibrazione,
  distacco dal fantasma, confronto fra tre giri, voto, coach, strade, giro ad anello, diretta da un link, garage, tempo a ogni piega, diario ed esportazione. Codice in `scripts/video/reel/`, istruzioni in `docs/OPERAZIONI.md`. **Non pubblicato**: `media/piega.mp4` è ancora quello con le riprese vere.
- **Video di presentazione con le riprese vere (25/12/2026, v48, v49 e v50)**, chiesto dal proprietario: un minuto e mezzo, orizzontale e verticale.
  - Le scene del suo giro si alternano a quelle dell'app; in apertura il cruscotto gira sullo schermo del telefono ripreso sul manubrio (aggiunto al montaggio, e c'è scritto).
    I 14° dell'apertura sono la piega di quella curva, misurata dalla strada che scorre. Restano fuori velocità alte, targhe e cartelli che dicono dove.
  - La v48 aveva una voce artificiosa e testi da spot: **bocciati dal proprietario**. La v49 ha una frase semplice per scena e non ha più la tabella delle altre app
    (`docs/DECISIONI.md`). Era anche senza voce, ma per un malinteso: il proprietario la voleva, più naturale.
  - La v50 ha la voce che ha scelto lui fra cinque provini, un testo più parlato e le scritte che dicono quello che si sente.
  - Nella pagina di accesso c'è l'orizzontale, coi sottotitoli per chi usa l'app in un'altra lingua (`media/piega.<lingua>.vtt`); il verticale non sta nel repository.
    Come si rifà: `docs/OPERAZIONI.md`. Gli originali stanno solo sul computer del proprietario.
  - **Aperto**: il suono vero della moto (servono i filmati originali della camera).

## Rimandato (deciso dal proprietario)

- Verificare il rilevamento caduta su dati veri (serve una registrazione diagnostica con una caduta o una prova controllata).
- Prova di un'uscita di gruppo vera con due persone.

## Limiti noti

- Massimo di piega (tenuta 0,5 s, dic. 2026) ancora ~+0,8° sul vero col rumore vero, +2,5° nelle curve veloci e
  dolci: è l'errore della piega stessa. I giri salvati prima conservano il massimo vecchio nella lista
  (colonne `max_lean_*`) finché non si ricalcolano; curve e confronti usano già il nuovo.
- A velocità alte (> 90 km/h) con molte vibrazioni una curva dolce può leggere troppo (caso 7:41 del 16/12: 14° contro ~5°).
- Quanto ti sporgi è una stima (±4 cm sul giro, ±5 in una curva): peso del pilota e misure della moto sono tipici, non i suoi. I giri salvati prima della v44 non hanno la
  misura dell'accelerometro: per loro la stima è più larga (±6, ±7), finché non si ricalcolano dalla registrazione diagnostica (`scripts/ricalcola.mjs`).
- Su iPhone la registrazione si ferma a schermo spento o app in secondo piano (limite del browser): l'app lo segnala.
- Consumo misurato: ~8% di batteria in 36 minuti con diagnostica attiva (non urgente).
- Giri ricalcolati con la fase 1 dalla diagnostica il 17/12 (`scripts/ricalcola.mjs`, copie in `ride_tracks_backup`):
  `0c710696-…` (16/12 mattina), `d492bacf-…` (16/12 sera), `c8902c42-…` (17/12, piazza Sannazaro: massimo sx
  35,3° → 29,4°). **Manca `e8ca3420-…`** (16/12, Peppe): la sua diagnostica non è sul server (era solo un file
  allegato); per ricalcolarlo va reinviata dal telefono o riallegata.
- I due giri di Peppe (account di prova) sono pubblici, visibili da Esplora.

- Diagnostica del 16/12 sera (19:52): «inclina a destra» falliva per le vibrazioni del motore (corretto);
  i G del cruscotto ora hanno due decimali e il cerchio arriva a 1 G. Velocità max 188 km/h vera (non un
  errore del GPS); buco GPS di 27 s in galleria, gestito.
- Il giro del 16/12 sera (`e8ca3420-…`, telefono spento per strada) è stato ricalcolato dalla
  diagnostica con la fine giro mancante (copia in `ride_tracks_backup`).
- Coach: un rallentamento dopo la corda può essere anche la frenata per la curva dopo o la strada che si chiude, e il traffico non si vede. Per questo un
  difetto diventa un esercizio solo quando si ripete, e la pagina dice che cosa il coach non sa.

- Rotonda di piazza Sannazaro (17/12, `c8902c42-…`): letta 47° dal vivo e 35,2° nel giro salvato, ma era
  probabilmente tra 20 e 31° (velocità GPS sbagliata all'uscita della galleria). Ricalcolato: 29,4°.
- Quota d'imbardata nel rollio: cambia da giro a giro anche sullo stesso telefono (−6% e −17% il 16/12, +8% Peppe
  il 17/12), quindi ora vale solo per il giro (punto fisso a fine giro, niente riporto né correzione dal vivo).
  Verificata con le strade di OpenStreetMap su 27 curve: non peggiora nulla, ma i dati esterni non distinguono
  il valore esatto (sposta la media in curva di 0,2-0,3°). Pesa sui picchi: piazza Sannazaro 31,1° → 29,4°.

- Replay 3D: larghezza dell'asfalto e posizione nella corsia sono disegno (la mappa non le dice), come il gesto del pilota. Senza rete, o dove nessuna
  strada della mappa torna con la traccia, resta la linea del GPS su un terreno liscio.
- Voce fra piloti: senza un server di appoggio, quando due reti mobili non si lasciano collegare la voce passa a pacchetti dal canale
  Realtime: circa mezzo secondo di ritardo e un tetto di traffico al mese (piano gratuito di Supabase: 2 milioni di messaggi).
- Strade belle: il punteggio viene dalla forma, non sa niente di asfalto e traffico (li dicono i giudizi). Le strade nuove o chiuse
  arrivano solo rifacendo il catalogo.
- L'elenco dei giri mostra gli ultimi 200, mappa e riepilogo gli ultimi 1.000 (oltre servirà un «mostra altri»); il file di «I tuoi dati» li ha tutti.
- Giri salvati prima del 23/12: il numero di curve nell'elenco può essere diverso di una da quello della pagina del giro.
- Fantasma: serve un giro già salvato sulla stessa strada e nello stesso verso; il distacco ha l'errore del GPS (qualche decimo).

## Idee non ancora decise

- Ricalcolo automatico dei giri salvati quando migliora la fusione (oggi è manuale).
- Azioni nel backoffice (oggi sola lettura): togliere un giro pubblico, sbloccare il recupero di un account.
- Circuiti e tempi sul giro (escluso per ora).
