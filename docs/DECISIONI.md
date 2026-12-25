# Decisioni (e perché)

Registro delle scelte già prese. Prima di rimetterne in discussione una, chiedi al proprietario.
Le più recenti in fondo.

## Prodotto (decise dal proprietario)

| Decisione | Perché / dettagli |
|---|---|
| App web (PWA), niente store, niente build native | iPhone senza App Store; si installa da Safari "Aggiungi alla Home". |
| Accesso con **nome utente + password**, nome visibile libero | Niente email per l'utente. Email tecnica `nome@users.piega.app` senza conferma. |
| Password dimenticata: codice di recupero personale + reset dal creatore del gruppo (se permesso) | Non c'è email per recuperare. |
| Chi è già entrato cambia la password e rifà il codice senza la password di prima | Senza email è l'unica strada per chi l'ha dimenticata ma ha ancora l'app aperta. In cambio, chi ha in mano il telefono sbloccato può fare lo stesso. |
| Gruppi creati da chiunque; inviti con codice, link o notifica | Togliere qualcuno cambia il codice: altrimenti rientrerebbe da solo. |
| L'ultima posizione dal vivo resta visibile fino a 12 ore se il telefono tace | Serve a trovare chi non risponde più; oltre, sarebbe solo una posizione dimenticata accesa. |
| Giri: privati, condivisi con persone o link, pubblici e cercabili (filtri e ordinamento) | I giri di un'uscita di gruppo sono già condivisi col gruppo. |
| L'utente decide quando registrare | Nessun avvio automatico. |
| Posizione live: sempre attiva nelle uscite di gruppo, facoltativa (link "seguimi") da soli | Sicurezza del gruppo. |
| Allarme caduta con conto alla rovescia sullo schermo per annullare, poi notifica a gruppo o persone scelte | — |
| Fusione dei sensori sì; piega **misurata**, non calcolata | "Diverse moto sulla stessa curva devono dare gradi diversi." |
| Nessun circuito per ora | — |
| Nome: **Piega** | Scelto dall'assistente su richiesta. |
| Soluzioni indipendenti dal dispositivo | "Non voglio che usi le informazioni del mio telefono": solo CSS e capacità, mai modello/versione. |
| Backoffice per l'admin (il proprietario) | Dicembre 2026. Sola lettura + scarico diagnostica. |
| Sito usabile anche da PC | Dicembre 2026. Su PC si guarda e si gestisce; si registra solo dal telefono. |
| Identità: **strumento di misura per chi vuole migliorare** (dic. 2026) | Chi la usa: motociclista sportivo che vuole migliorarsi. Sensazione: precisione. Riferimenti: HRC, Yamaha (il metodo, non l'aspetto: l'identità nasce da ciò che il prodotto è davvero). Proposta con le schermate: https://claude.ai/artifact/3ZwvGdmQpRFM7WKA4oM8de |
| Segno distintivo: **scala graduata + tacca rossa del massimo** | Come l'angolo continuo per Apple: ripetuto ovunque (icona, cruscotto, card dei giri, home, attese a tacche). Le tacche sono vere (un grado è un grado); bianco = dove sei, rosso = massimo raggiunto. |
| Il rosso `--max` (#ff2a3d) **solo** per il massimo raggiunto | Così quando lo vedi sai che è un record. Errori e allarme hanno il loro rosso (`--bad`, più tenue): la sicurezza viene prima. |
| **Al box un foglio di misura, in sella uno strumento** (direzione A, dic. 2026) | Il primo passo (solo colori e segni) lasciava l'app uguale a prima. Analisi, giri e home sono un foglio chiaro (carta, inchiostro nero, righe e righelli, niente riquadri, un numero enorme per schermata, carta millimetrata solo dove si misura, mappa in bianco e nero); cruscotto e allarme restano neri (di notte non abbagliano). Confronto con l'alternativa "tutto nero": https://claude.ai/artifact/LBfWQiqPZV5ZwJJwwfvLjW |
| Sul foglio chiaro sinistra `#1c66d0`, destra `#a85200`, verde `#107a54`; sullo strumento nero quelli accesi di prima (23/12/2026) | Come testo piccolo i colori di prima si leggevano male (contrasto sotto 4,5 a 1). La tinta è la stessa, solo più scura. |
| Etichette del cruscotto da 11 px in su | Si leggono da mezzo metro, in movimento. Più piccole solo sui telefoni stretti, dove non ci starebbero. |
| Colori: carta `#f7f7f4`, inchiostro `#111214`, sinistra blu / destra ambra solo per i dati | L'arancio di prima era molto vicino a quello di una marca di moto. I pulsanti principali sono neri sul foglio, bianchi sullo strumento. Sotto la barra di stato una fascia nera (iOS scrive l'ora in bianco). |
| Carattere: **Archivo** (larghezza variabile) | Stretto e pesante per i numeri (cifre larghe uguali), normale per le parole. Niente maiuscolo spaziato. |
| Voce: telemetrista | Prima il numero, niente punti esclamativi né complimenti, margine d'errore dichiarato, misurato distinto da calcolato. |
| **Un cruscotto solo**, uguale da soli, in gruppo e per chi segue (dic. 2026) | Coerenza: si impara una volta. La mappa c'è sempre (si vede la forma della strada davanti); in gruppo ha in più i compagni. Chi riceve il link "seguimi" vede proprio il cruscotto del pilota, come se fosse in sella con lui. |
| Grafica del cruscotto ispirata ai TFT da pista delle supersportive (dic. 2026) | Richiesta del proprietario. Ispirazione, non copia: niente loghi, nomi o schermate di altri; segmenti, angoli tagliati, numeri inclinati, modo in alto a sinistra. Il rosso resta solo per il massimo; il "tricolore" è il nostro (sinistra blu, centro bianco, destra ambra). |
| Movimento: ago smorzato, senza rimbalzi | Una molla senza oscillazioni (`follower` in `js/charts.js`) invece di transizioni CSS che ripartono da ferme a ogni campione. Niente animazioni "da cartone". |
| **Fantasma in sella** e **replay 3D** (22/12/2026) | Scelti dal proprietario fra quattro idee; scartate privacy dei giri pubblici, lavoro sull'allarme caduta, storico curva per curva e test automatici in rete: non riproporle. |
| Il fantasma è **viola** (`--ghost`) | È il colore del giro di confronto nell'analisi; il rosso resta solo per il massimo. |
| Oltre 30 s di distacco il fantasma riparte alla pari | Nel traffico il distacco cresce senza dire niente della guida (sui giri veri fino a 6 minuti). Il totale si legge a fine giro. |
| Nel replay due moto alla pari **prima di ogni curva** | Con un distacco solo sull'intero giro le due moto si perdono di vista dopo un chilometro; così si vede chi guadagna in quella curva. |
| Superare i concorrenti dove si può (22/12/2026) | Analisi di mercato chiesta dal proprietario. Fatti: voce nel casco, partenza senza calibrare, voto per curva, affidabilità in vista, video della curva, garage. Lasciati: navigazione (altri la fanno bene) e classifiche di velocità su strada (pericolose). |
| Il voto della curva premia la **pulizia**, non velocità né piega | Un voto che sale andando più forte su strada spinge a rischiare. |
| **Tutto ciò che mancava rispetto ai concorrenti** (23/12/2026, v39) | Richiesta del proprietario («fai tutto ciò che hai elencato»): strade belle e giro ad anello, percorso da seguire, mappa e riepilogo dei propri giri, confronto a tre, foto, meteo, bordo gomma, voce fra piloti, moto del garage nel replay. |
| Lasciati fuori apposta: navigazione svolta per svolta, autovelox, mappe offline, classifiche di velocità, impennate, soccorsi automatici | Altri lo fanno bene (navigazione), oppure spinge a rischiare (classifiche), oppure non si può garantire (soccorsi: Piega avvisa le persone scelte, non le ambulanze). Il navigatore si apre con un tocco. |
| Niente ordine per velocità in Esplora, niente velocità massima nel riepilogo | Una classifica di velocità su strada spinge a correre. Nel riepilogo contano strade nuove, curve e piega. |
| Replay e video con la **forma vera della strada** (mappa) e non con la linea del GPS | Richiesta del proprietario: il GPS taglia i tornanti. Vero: forma, posizione, rilievo. Disegno: larghezza tipica, corsia. Lo dice anche l'app. |
| Il replay 3D è un **foglio di misura**, non un paesaggio (23/12/2026, v44) | Il proprietario: «non sembra per niente in scala strada col guidatore, esce pesantemente dallo stile dell'app». Le misure erano giuste, le falsavano l'obiettivo largo e le ricostruzioni nostre (case tutte alte 5 m, alberi, cielo): tolte, col suo permesso. Carta, strada in scala, quadretti e tacche; si vede solo ciò che è misurato, o detto come disegno. |
| Moto e pilota sono una **tavola d'officina**, nel replay come nel garage (23/12/2026, v44) | Il proprietario: «i modelli sono molto poco tecnici, sembrano modelli da gioco e non rispettano lo stile dell'app». Superfici chiare, contorno a inchiostro, una linea ogni 10 cm, pezzi meccanici veri; il colore scelto sta sul serbatoio. Il pilota è un manichino da misura, con l'asse della moto e il baricentro segnati: è lì che si legge quanto si sporge. |
| **Di quanto si sporge il pilota**: stimato da fisica e dati, in centimetri, col margine (23/12/2026, v44) | Richiesta del proprietario. Centimetri del baricentro e non gradi del busto, perché è quello che i dati possono dire. Nel replay il pilota si muove di quei centimetri. Niente voto: su strada sporgersi di più non è un merito, e sotto i 4 cm fra destra e sinistra non si dice niente. |
| Moto scelta per **tipo e colore** (8 tipi), non per modello | Un modello preciso sarebbe un marchio altrui e un catalogo da mantenere. Chi guarda un giro vede tipo e colore, mai nome e chilometri. |
| Il fanalino del replay è rosso | Eccezione alla regola del rosso: è un oggetto vero, e si accende solo quando i dati dicono che si frena. |
| **Schermo sempre acceso** mentre si registra; se non si può, il cruscotto lo dice (23/12/2026, v44) | A schermo spento il telefono ferma GPS, sensori, posizione dal vivo e allarme caduta. Il blocco si chiede dentro il tocco su «Via», prima di ogni altra domanda. |
| Indietro durante il giro **non lo chiude** | Un gesto dal bordo con i guanti interrompeva la registrazione. Si ferma solo tenendo premuto. |
| Indietro riporta **dov'eri**: stessa scheda, stessi filtri, stesso punto | Guardando i giri uno dopo l'altro si ripartiva ogni volta dalla cima dell'elenco. |
| Telefono girato: la barra passa a sinistra | In orizzontale manca l'altezza, non la larghezza: la barra in basso ne mangiava un quinto. |
| Pagina del giro a **schede** (Curve, Guida, Strada, Confronto) con la mappa sempre in vista | Con le funzioni nuove la pagina era lunga dieci schermate. Una domanda per scheda. |
| Preparazione: **Via** subito, sotto una riga per ogni scelta col suo valore di adesso | Prima di partire si ha il casco in mano: chi non cambia niente fa un tocco solo. |
| Un pulsante nero solo per pagina | È la cosa da fare adesso; il resto è testo o contorno. |
| Voce fra piloti da telefono a telefono, senza registrare niente | Il server vede solo gli accordi per collegarsi; se il collegamento diretto non riesce passano i pacchetti di voce, mai salvati. Nessun server di appoggio a pagamento. |
| Chi si cancella non lascia niente; i suoi gruppi passano a chi c'è da più tempo (23/12/2026) | Un'app che tiene posizioni deve lasciare andare via chi vuole. Gli altri non perdono l'uscita né i loro giri per colpa di chi se ne va. |
| «I tuoi dati» dice in parole semplici chi vede che cosa, anche prima di iscriversi | Non è un'informativa legale: se Piega si apre a molte persone ne servirà una scritta da chi se ne intende. |
| Voce spenta di serie, parla solo a curva finita | Non deve distrarre in piega; il fischio è un limite scelto dal pilota. |
| Senza calibrazione si parte lo stesso; l'avvio resta un tocco | Si calibra da sola. Il permesso dei sensori su iPhone chiede un tocco: niente avvio automatico, ma i minuti fermi si tagliano. |
| Frase guida: "Un grado alla volta" | Criterio per decidere cosa mostrare: ogni schermata dice di quanto sei migliorato, o dove. Non uno slogan da stampare ovunque. |
| **Testi che spiegano invece di vendere** (25/12/2026) | Il proprietario, sul video di presentazione: testi e parole dette a voce «molto ai slop». Vale per tutto quello che scriviamo: una frase intera che dice che cosa fa l'app, come la direbbe chi va in moto. Fuori domande a effetto, frasi spezzate, «non X: Y», numeroni con lo slogan sotto, confronti con le altre app, promesse sulla sicurezza. |
| **Il video ha una voce, e dev'essere naturale: la sceglie il proprietario ascoltandola** (25/12/2026) | Le prime erano «tutte atroci». La v49 l'ha tolta per un malinteso: «non ho mai detto di rimuovere le voci, volevo fossero più naturali». Chi monta il video non può sentirla, quindi prima si mandano i provini, si aspetta la scelta e solo dopo si monta. Fra cinque voci italiane ha scelto la terza: «giovanni» di Pocket TTS. |
| Nome Piega anche all'estero, con riga descrittiva nella lingua di chi legge | L'italiano in moto è un titolo di merito; i concorrenti hanno nomi inglesi con "lean". Da verificare prima di registrare marchio e dominio: esiste un marchio svizzero di diffusori audio "Piega". |
| **Tema scuro a scelta, chiaro di base** (24/12/2026) | Richiesta del proprietario. Il foglio chiaro è l'identità dell'app e non cambia da solo sul telefono di chi la usa già: Impostazioni, Aspetto: Chiaro, Scuro, Come il telefono. Lo scuro è lo stesso foglio su carta nera, 3D compreso; l'immagine del riepilogo resta chiara. |
| **Cinque lingue: italiano, inglese, tedesco, francese, spagnolo** (24/12/2026) | Richiesta del proprietario («tutte le lingue che conviene aggiungere»). Sono quelle dei cinque mercati della moto più grandi d'Europa (immatricolazioni ACEM 2025: Italia 331.634, Spagna 242.580, Francia 179.225, Germania 159.764, Regno Unito circa 89.600). Ogni lingua in più è un dizionario da tenere aggiornato a ogni frase nuova: se ne aggiunge un'altra quando c'è chi la usa. |
| La lingua è quella del telefono, si cambia in Impostazioni e nella pagina di accesso | Chi arriva da un link non deve cercare niente. Se il telefono è in un'altra lingua ancora, inglese. |
| Il backoffice resta in italiano; le unità restano km/h e metri | Il backoffice lo usa solo il proprietario. Le miglia servirebbero solo nel Regno Unito: si vedrà se qualcuno le chiede. |

## Tecniche

| Decisione | Perché |
|---|---|
| JavaScript puro senza build, GitHub Pages | Semplice da pubblicare e modificare ovunque. |
| Supabase con RLS su ogni tabella; funzioni `security definer` con `search_path = ''` | Sicurezza lato database, l'app è pubblica. |
| Mappa OpenStreetMap scurita (CARTO solo con chiave) | Da settembre 2026 CARTO chiede la chiave. |
| `#app` unico elemento che scorre; margini solo con `env()` | Barra in basso giusta su iOS a schermo intero senza misurare il telefono. |
| Orientamento fermo durante il giro (blocco su Android, rotazione contraria del cruscotto su iPhone) | In piega forte il telefono "crede" di essere girato. |
| Versi e assi imparati dai dati con test statistico | Android e iPhone hanno convenzioni opposte; con vibrazioni vere i voti singoli sono rumore. |
| Kalman con pesi dal rumore misurato (dic. 2026) | Soluzione generale per "quanto fidarsi di giroscopio e accelerometro" in ogni situazione (curve lente brevi, curve veloci con vibrazioni), invece di soglie a mano. |
| GPS non usato per la piega | Sottostima di ~5° in curva (1 punto al secondo). |
| Massimo di piega = piega tenuta almeno 0,5 s, senza togliere un rumore stimato (dic. 2026) | Toglie metà dell'eccesso del massimo senza ipotesi sul rumore di ogni giro. Provati anche 1 s (le rotonde scendono sotto il vero) e «massimo − rumore misurato sui rettilinei» (il rumore sui rettilinei è più alto di quello in curva: correggeva troppo, 2-4° sotto il vero). |
| Diagnostica facoltativa con dati grezzi, ultime 5 per persona sul server | Analizzare giri veri senza appesantire il database. |
| Strade, percorsi e forma vera da **OpenStreetMap**, calcolati prima o sul telefono (23/12/2026) | Nessuna chiave, nessun servizio di percorsi, nessun costo, funziona anche senza rete dove si è già passati. Dettagli in `docs/STRADE.md`. |
| Foto rifatte sul telefono prima di caricarle | Tolgono posizione, data e modello del telefono nascosti nel file. |
| Carattere nel sito (`vendor/fonts/`), non da Google (23/12/2026) | Nessuno viene a sapere chi apre Piega, funziona anche alla prima apertura con rete lenta, e la pagina può rifiutare tutto ciò che viene da fuori. |
| Protezione della pagina (Content-Security-Policy) | L'app mostra testi scritti da altri: se uno sfuggisse a `esc()`, non diventerebbe codice. |
| Skill del progetto in `.claude/skills/`, nel repository | Valgono in ogni conversazione nuova, su qualunque computer, senza installare niente. |
| Skill già pronte: guardate prima di copiarle, poche e mirate (23/12/2026) | Sono istruzioni scritte da altri e troppe si confondono. |
| Three.js in `vendor/`, fuori da `SHELL` (22/12/2026) | 173 kB compressi che servono solo a chi apre il replay 3D: si scarica alla prima apertura e poi resta in cache. |
| Ogni pubblicazione cambia `CACHE` in `sw.js` | Altrimenti i telefoni restano sulla versione vecchia. |
| Prima di ricalcolare un giro salvato, copia in `ride_tracks_backup` | Si può tornare indietro. |
| **Il coach è un calcolo, non un'AI** (24/12/2026, v46) | Richiesta del proprietario. Le analisi AI aspettavano minuti, a volte non arrivavano (il server le chiudeva a 150 s) e ogni volta dicevano altro. I conti danno sempre la stessa risposta agli stessi dati, subito e senza rete, e di ogni frase si vede il numero da cui viene. Resta l'impostazione da istruttore di guida sportiva: si giudicano solo le curve impegnate, una curva lenta non è un errore. |
| Il coach dice «ti limita» solo se è probabile almeno all'80% | Tre curve corrette su dieci possono essere un caso. Un consiglio sbagliato toglie fiducia a tutti gli altri: meglio «poche curve» che un'accusa a vuoto (0 falsi limiti su 420 giudizi col pilota pulito simulato). |
| **Un esercizio alla volta**, con un obiettivo vicino, seguito giro dopo giro | È quello che l'AI non faceva: sapere se il consiglio di prima è servito. Raggiunto con due giri buoni di fila; dopo quattro senza cambiamenti si allena in un altro modo, dopo otto si passa ad altro. |
| Gli appunti del coach in una tabella a parte, che legge solo chi ha guidato | Un giro pubblico lo vede chiunque: che cosa ti limita no. |
| Calibrazione in passi separati, con l'esito di ognuno (18/12/2026) | Prima i passi partivano di seguito e non si capiva cosa era stato rilevato. |
| Telefono sullo sterzo: mediana delle rotazioni da fermi; il passo «gira il manubrio» conta di più (18/12/2026) | Da fermi si muove anche la moto (asse verticale): la media sbagliava (18/12 mattina 6,8° contro 20,3° del passo). |
| Quota d'imbardata nel rollio solo per il giro, mai riportata né usata dal vivo | 17/12/2026: cambia da giro a giro sullo stesso telefono; verificata con le strade di OpenStreetMap invece che con una prova in moto. |
| Traduzioni senza libreria: la chiave è la frase italiana intera | `$t` in `js/i18n.js`, 40 righe. Il codice resta leggibile in italiano, chi usa l'italiano non scarica niente, una frase che manca si vede in italiano invece di rompere la pagina. La frase va intera, coi suoi valori: a pezzi, in tedesco le parole non tornano al loro posto. |
