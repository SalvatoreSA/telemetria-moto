# Decisioni (e perché)

Registro delle scelte già prese. Prima di rimetterne in discussione una, chiedi al proprietario.
Le più recenti in fondo.

## Prodotto (decise dal proprietario)

| Decisione | Perché / dettagli |
|---|---|
| App web (PWA), niente store, niente build native | iPhone senza App Store; si installa da Safari "Aggiungi alla Home". |
| Accesso con **nome utente + password**, nome visibile libero | Niente email per l'utente. Email tecnica `nome@users.piega.app` senza conferma. |
| Password dimenticata: codice di recupero personale + reset dal creatore del gruppo (se permesso) | Non c'è email per recuperare. |
| Gruppi creati da chiunque; inviti con codice, link o notifica | — |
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
| Ogni pubblicazione cambia `CACHE` in `sw.js` | Altrimenti i telefoni restano sulla versione vecchia. |
| Prima di ricalcolare un giro salvato, copia in `ride_tracks_backup` | Si può tornare indietro. |
| Analisi AI da istruttore di guida sportiva, senza riferimenti alla sicurezza (18/12/2026) | Il proprietario vuole migliorare la guida sportiva; su strada si tiene conto solo che non tutte le curve si possono fare forte (si giudicano le più impegnate, una curva lenta non è un errore). |
| Calibrazione in passi separati, con l'esito di ognuno (18/12/2026) | Prima i passi partivano di seguito e non si capiva cosa era stato rilevato. |
| Telefono sullo sterzo: mediana delle rotazioni da fermi; il passo «gira il manubrio» conta di più (18/12/2026) | Da fermi si muove anche la moto (asse verticale): la media sbagliava (18/12 mattina 6,8° contro 20,3° del passo). |
| Quota d'imbardata nel rollio solo per il giro, mai riportata né usata dal vivo | 17/12/2026: cambia da giro a giro sullo stesso telefono; verificata con le strade di OpenStreetMap invece che con una prova in moto. |
