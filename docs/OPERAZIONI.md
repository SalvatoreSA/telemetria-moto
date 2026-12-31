# Operazioni: ambiente, test, pubblicazione, database

## Ambiente di lavoro (conversazione nuova)

Serve una sessione di Claude Code (meglio nel cloud) con:
- il repository `SalvatoreSA/telemetria-moto` (permesso di push su `main`);
- rete verso: `salvatoresa.github.io`, `cipomofjapihjneruiqg.supabase.co`, `api.supabase.com`,
  `tile.openstreetmap.org` e `*.basemaps.cartocdn.com` (mappe nelle prove), `tiles.openfreemap.org`,
  `tiles.mapterhorn.com` e `elevation-tiles-prod.s3.amazonaws.com` (strade, forma vera e rilievo), `api.open-meteo.com` (meteo),
  `api.openstreetmap.org` (verifica della piega con le strade vere, `test/valida-osm.mjs`), più npm;
- un **segreto di rete per `api.supabase.com`** (token personale di Supabase) salvato nell'ambiente:
  il proxy lo aggiunge da solo. Per questo gli script usano `Authorization: Bearer proxy-injected`
  e la CLI un token finto in `SUPABASE_ACCESS_TOKEN` (`sbp_` seguito da 40 zeri: il proxy lo sostituisce).
  Se manca, va chiesto con lo strumento delle credenziali (mai in chat).
- Chromium e Playwright (già presenti nelle sessioni cloud; non reinstallare Playwright).

Prima cosa da fare: leggere `CLAUDE.md`, poi `docs/STATO.md`, poi il documento della parte da toccare.

## Test

| Comando | Cosa prova | Quando |
|---|---|---|
| `npm test` | simulatore sensori (229) + tracce, fantasma, strade, voce, forma della strada (116) + coach con piloti finti (33) | sempre |
| `node scripts/lingue.mjs` | ogni frase dell'app ha la sua traduzione, coi valori e gli elementi giusti (lo chiama anche `controlla.mjs`); `--mancanti en` stampa quelle da aggiungere | se aggiungi o cambi un testo |
| `NODE_USE_ENV_PROXY=1 node test/backend.mjs` | regole di accesso e funzioni sul backend vero, 152 controlli (crea utenti `zz_…`) | se cambi database o `api.js` |
| `node scripts/controlla.mjs` | le dimenticanze: moduli, funzioni usate senza importarle, `SHELL`, `CACHE`, protezione della pagina, variabili del css, segreti, regole del proprietario, migrazioni, documenti (`--rete`: anche database e sito) | sempre, prima di pubblicare |
| `node test/guarda.cjs home giro …` | apre le pagine con un utente di prova, le fotografa e misura scritte piccole, tocchi piccoli, contrasti, cose che escono di lato (`--tel --piccolo --land --pc`; `pagina@[selettore]` tocca prima un comando; `--scuro`; `--lingua de`; `--finta`: dice quali parole non passano dalle traduzioni) | mentre lavori all'interfaccia |
| `node test/cruscotto.cjs [cartella]` | lo strumento su 13 schermi (piccoli, dentro il browser, girati) e in 5 modi (solo, fantasma, link, gruppo, diretta): velocità, piega, massimi e pulsante per fermare interi e mai coperti. Dieci secondi, senza database | se tocchi il cruscotto o il suo css |
| `node scripts/consigli-db.mjs` | i consigli di Supabase su sicurezza e velocità, senza quelli già guardati | se cambi il database |
| `SAFE=1 node test/e2e.cjs` | l'app intera nel browser, a parti (sotto), con le tacche di iPhone simulate | se cambi l'interfaccia |
| `node test/perf.cjs` | reattività su telefono lento simulato | se cambi caricamenti, grafici, mappa |
| `node test/replay.mjs file.json.gz` | ripassa un giro vero nel registratore | se cambi i sensori |
| `NODE_USE_ENV_PROXY=1 node test/valida-osm.mjs file.json.gz …` | piega nelle curve contro la fisica, col raggio delle strade di OpenStreetMap | se cambi la piega rifinita |

E2E locale: prima `python3 -m http.server 8080 --bind 127.0.0.1` (in sottofondo), poi
`SAFE=1 SHOTS=/percorso/cartella node test/e2e.cjs` e guarda le schermate (circa 7 minuti, due browser alla volta).
Sul sito vero: `SAFE=1 BASE=https://salvatoresa.github.io/telemetria-moto/ node test/e2e.cjs`.

Le parti stanno in `test/e2e/` e non dipendono l'una dall'altra: `account`, `giro`, `replay`, `gruppo`, `strade`, `coach`, `aspetto`, `pc`, `senzarete`, `tocca`, `flusso`.
`tocca` prova ogni comando che si vede in ogni pagina, telefono e computer (circa 500): non guarda se fa la cosa giusta, solo che non dia
un errore del codice né una pagina vuota. Le altre parti toccano solo ciò che serve loro, e certi errori non li vedono.
`LINGUA=de-DE` (o en-GB, fr-FR, es-ES) la fa in un'altra lingua. `FINTA=1 node test/e2e.cjs tocca` la fa in una lingua che non esiste, col dizionario
inglese a lettere cambiate: chi si legge ancora normale non passa da `$t`. Da fare quando si aggiungono testi.
`coach` segue un pilota finto che si corregge giro dopo giro; `aspetto` prova lingue (telefono, scelta, senza rete) e tema.
`flusso` prova come ci si muove: Indietro e posizione negli elenchi, Indietro durante il giro, schermo tenuto acceso (il blocco finto in `lib.cjs` ha la regola di Safari: solo dentro un tocco).
Per una parte sola: `node test/e2e.cjs giro`. `PAR=1` ne lancia una alla volta (con poca memoria). `ADMIN_SQL=1` prova anche il
backoffice: per qualche secondo dà il ruolo di amministratore a un utente di prova nel database vero, quindi si usa **solo con il
permesso del proprietario** (dalle sessioni automatiche viene bloccata).

**Pulizia dopo backend/e2e** (sempre): `node scripts/pulizia.mjs --prova` dice che cosa toglierebbe, senza `--prova` lo toglie (prima le foto,
con l'API dell'archivio, poi gli utenti `zz_…`) e scrive chi resta: solo le persone vere.

## Pubblicazione

1. Cambia `CACHE` in `sw.js` (`piega-vN` → `piega-vN+1`); se hai aggiunto un file js, mettilo in `SHELL`; se serve già all'avvio,
   `node scripts/controlla.mjs --moduli` rifà l'elenco in `index.html`. Poi `node scripts/controlla.mjs --rete`.
   Se hai rifatto il catalogo delle strade (`scripts/strade.mjs`) cambia anche `ROADS`: è una copia a parte, che altrimenti resta quella vecchia.
2. Commit in italiano (autore `Claude <noreply@anthropic.com>` se lo fa l'assistente), push su `main`:
   `git -c push.negotiate=true push -u origin main` (riprova se la rete cade).
3. `./scripts/online.sh` aspetta che GitHub Pages serva il `CACHE` di questa cartella (di solito meno di un minuto).
4. E2E sul sito vero, poi `node scripts/pulizia.mjs`. Nei primi minuti GitHub Pages può rifiutare qualche file (503): se poi arriva, la
   prova lo scrive come `NOTA` e non è un errore; se resta `FAIL`, si rifà quella parte dopo qualche minuto.
5. I telefoni prendono la versione nuova da soli alla prossima apertura (mai durante un giro).

## Database

- SQL veloce: `./scripts/sql.sh -c "select …"` oppure `./scripts/sql.sh file.sql`.
- SQL molto lungo (errore "Argument list too long"):
  `jq -n --rawfile q file.sql '{query:$q}' | curl -s -X POST -H "Authorization: Bearer proxy-injected" -H "Content-Type: application/json" --data-binary @- https://api.supabase.com/v1/projects/cipomofjapihjneruiqg/database/query`
- Migrazione: crea il file, applicalo con `sql.sh`, poi registralo:
  `insert into supabase_migrations.schema_migrations(version, name) values ('AAAAMMGGhhmmss','nome');`
  Poi `node test/backend.mjs` e **riassunto al proprietario**.
- Funzioni edge (con il token finto descritto sopra in `SUPABASE_ACCESS_TOKEN`): `NODE_USE_ENV_PROXY=1 npx supabase functions deploy <nome> --project-ref cipomofjapihjneruiqg --use-api --yes`
  (`account-recovery` anche con `--no-verify-jwt`).
- Segreti delle funzioni (service role, VAPID privata): solo nel pannello di Supabase, mai nel repository.

## Errori capitati davvero

I registri del server delle ultime 24 ore: `GET https://api.supabase.com/v1/projects/<ref>/analytics/endpoints/logs` con `sql`, `iso_timestamp_start` e
`iso_timestamp_end` (il vecchio `logs.all` non c'è più). Una sola tabella, `logs`: `source` (`postgres_logs`, `edge_logs`, `function_logs`…), `severity_text`,
`event_message`, `log_attributes['response.status_code']`. Niente `select *`. Quasi tutti gli errori sono i divieti cercati da `test/backend.mjs`: contano quelli
che non tornano a ogni prova.

## Diagnostica dei giri veri

1. La registrazione diagnostica è attiva di serie; dopo il giro il pilota la invia
   (Impostazioni → Registrazioni diagnostiche).
2. `./scripts/diagnosi.sh` mostra le ultime inviate; `./scripts/diagnosi.sh <id>` la scarica, la ripassa nel registratore e la confronta col giro
   salvato. A mano: backoffice (`#/admin` → Diagnostica) o `./scripts/diag.sh <id> cartella`. Come leggere i numeri: skill `diagnosi-giro`.
3. `node test/replay.mjs file.json.gz` (opzioni `--csv`, `--da-zero` per imparare tutto da capo). Dalla v44 dice anche se lo schermo è stato tenuto acceso, come
   (blocco del browser o video) e, se no, il motivo dato dal browser.
4. Ricalcolo di un giro salvato quando migliora la fusione: `node scripts/ricalcola.mjs file.json.gz --sql giro.sql`
   (stampa cosa cambia; l'SQL copia prima traccia e riga in `ride_tracks_backup`), poi si applica con il comando
   "SQL molto lungo" qui sopra. Per rifare un ricalcolo già fatto: `--senza-copia` (la copia buona resta quella di prima).
   La registrazione deve essere collegata al giro (`meta.rideId`) e mandata dal suo proprietario: lo script lo controlla dal nome del file
   (`diag-<id>.json.gz`, come lo scarica `scripts/diag.sh`); per un file avuto a mano dal proprietario, `--di-fiducia`.

## Il video di presentazione (`scripts/video/`)

Un minuto e mezzo, orizzontale e verticale, con le riprese vere del proprietario e l'app di adesso: la scena 3D, il cruscotto e le schermate sono quelli dell'app, comandati un fotogramma
alla volta (niente registrazione dello schermo, niente scatti). Tutto ciò che produce sta nella cartella di lavoro, fuori dal progetto (`LAVORO=…`, o `piega-video` fra i file temporanei):
**riprese e modelli non vanno nel repository**, che è pubblico.
1. `node scripts/video/pagine.cjs`: un pilota di prova `zz_…` coi suoi giri, e le schermate vere (poi `scripts/pulizia.mjs`).
2. `node scripts/video/foto.mjs h coach:0.4 voto:0.9 3.4`: fotogrammi di prova di una scena (nome e punto da 0 a 1, o secondi); `v` per il verticale.
3. `node scripts/video/gira.mjs h` e `… v`: gira le scene, tre browser insieme (circa cinque minuti per formato); coi nomi delle scene gira solo quelle.
4. `scripts/video/monta.sh h nome`: musica, volume da social (−14 LUFS), video finale. `copertina.mjs` fa l'immagine di copertina (anche quella di quando si manda il link),
   `sottotitoli.mjs` traduce le scritte per la pagina di accesso nelle altre lingue.
- **Il copione** (`copione.js`) dice che cosa c'è scritto, quando e per quanto. I testi seguono la decisione del 25/12/2026 (`docs/DECISIONI.md`): spiegano, non vendono. Ogni frase si controlla sul
  codice dell'app prima di scriverla.
- **La voce** l'ha scelta il proprietario ascoltando i provini (`docs/DECISIONI.md`): «giovanni» di Pocket TTS (Kyutai, CC BY 4.0: va citata, ed è nei crediti in fondo al video). `voce.py prese`
  registra un paragrafo alla volta, più volte; `voce.py scegli` le trascrive e segna quelle che sbagliano una parola; `voce.py taglia` fa un file per battuta in `voce/` e le durate in `durate.json`:
  scene, riprese (`pezzi.py`), scritte e musica si adattano. Le frasi difficili da dire si riscrivono («tuoi o di un amico» diventava «tuoio»). Si controlla anche come finisce ogni frase: se sale
  sembra una domanda. Niente equalizzazione né eco: deve restare la voce del provino. Quello che si legge nel video dice la stessa cosa che si sente.
- **La musica** è scritta nel codice (`musica.py`), tutta sulla stessa griglia: nessun diritto di altri. L'audio delle riprese non si usa, c'è musica di altri: per sentire la moto vera servono i
  filmati originali della camera.
- **Le riprese vere** (`riprese/`): pezzi del 4K in `vero/pezzi/`, che `pezzi.py` ritaglia nei due formati e, dove serve, rallenta (`rallenta.py`: RIFE 4.25 lite, MIT, dice dove va ogni punto).
  Entrano dal palco come fotogrammi numerati (`scene/<nome>/<h|v>/`, `indice.json`; `aperture.json` per quelle che aprono una scena). Restano fuori velocità alte, targhe e volti di altri.
- **Il cruscotto sul telefono ripreso davvero** (`riprese/telefono.py`): la posa del telefono, fotogramma per fotogramma, viene dai suoi bordi (rettangolo rigido, una lente sola, sei gradi di libertà);
  `schermo.mjs` fotografa il cruscotto girato e la sua luce si somma ai riflessi del vetro. Nel video c'è scritto che lo schermo è aggiunto e i numeri sono di prova. La posa è un lavoro
  fatto una volta per quella ripresa (`vero/pose.npy`, `vero/mondo.npy` nella cartella di lavoro): con una ripresa diversa va rifatta. `copri.py` sfuma targhe e cartelli.
- **I gradi dell'apertura (14°) sono quelli della curva ripresa**: velocità del tachimetro per quanto gira la direzione di marcia, letta dalla strada che scorre (matrice essenziale fra fotogrammi).
- I giri sono simulati su strade vere (`giro.js`: linea del catalogo, velocità e piega dalla fisica), e nel video c'è scritto. Se si cambia curva si cambia la scritta.

### Il reel (`scripts/video/reel/`)

Settantanove secondi (32 battute, `SCENE` in `copione.js`) nello stile dei reel di storie in 3D: sera, pioggia, un solo colore acceso, titoli stretti bianchi e gialli che entrano sul colpo della cassa, niente voce. Verticale e orizzontale.
Usa la stessa scena dell'app (strada, posizione, piega e quanto ci si sporge sono quelli del giro simulato): `film.js` cambia luci e superfici, `attori.js` mette moto e pilota dettagliati.
0. Prima di girare: `scripts/video/reel/riprese.sh` (riprese vere: senza gli originali in 4K le ritaglia dai video già pubblicati, nei tratti senza scritte) e `SCURO=1 node scripts/video/pagine.cjs` (le pagine
   dell'app in tema scuro, con due utenti di prova da togliere poi con `scripts/pulizia.mjs`). Il cruscotto accanto alle riprese è quello vero dell'app, con numeri di prova: nel video c'è scritto.
1. `node scripts/video/reel/gira.mjs prova v replay:0.5 fine:0.8`: fotogrammi di prova in `<lavoro>/reel/prove/`.
2. `node scripts/video/reel/gira.mjs v` (o `h`, o coi nomi delle scene): quattro processori ci mettono 25-30 minuti per formato (`N=4` gira quattro scene insieme). Una scena non riuscita si riprova da sola una volta. Un giro solo alla volta, scrivono sugli stessi file.
3. La musica: il brano va in `<lavoro>/reel/brano.wav` (**mai nel repository**: ha i suoi diritti) e `brano.py --bpm 98.25 brano.wav:<secondo>:<colpi> …` lo mette a tempo coi tagli (128 colpi in tutto, anche da più pezzi; i silenzi del brano devono cadere sui colpi `vuoto` delle scene).
   Poi `scripts/video/reel/monta.sh v`: volume, `fuori/piega-reel-v.mp4` e la copia **senza musica**, per chi vuole mettere un brano da Instagram (che ha le licenze; noi no).
4. Il ritmo sta in `batti` (`copione.js`): a ogni colpo il tempo della scena scatta e poi rallenta, e con lui luce, fari, camera, acqua, casco e scritte. Dove il brano tace (`vuoto`, scritto accanto alla scena)
   la scena si fa buia. Le scene si possono spostare senza rigirarle: `monta.sh` pareggia da sé il fotogramma in più o in meno. Controllo sul video finito: la luce media deve salire di circa un terzo nei primi fotogrammi di ogni colpo.
- Le scene stanno sulle battute di `copione.js` (97,5 al minuto): se cambia il tempo della musica cambiano anche i tagli. Quella scritta apposta al proprietario non è piaciuta per niente: è stata tolta.
- **I modelli non sono nel repository**: vanno in `<lavoro>/scene/modelli/`. La moto principale è una CBR600RR 2021 (`cbr.glb`) data dal proprietario: su Sketchfab l'ha
  caricata dragos12_ con licenza CC BY e la scritta «Made by Milestone for "Ride 5"». `moto: 'sport'` in `film.js` rimette la sportiva di prima. Sportiva «SZH2I2 Demo» (ChamberSu1996), naked «Three Cylinder Naked Street Bike» (Jamie Hamel-Smith), pilota
  «Racer Girl» (Peter_D), tutti CC BY 4.0: gli autori sono citati nell'ultima scena e vanno citati anche nel testo del post. Cielo e superfici di Poly Haven (CC0). I due modelli di moto sono
  alleggeriti con gltf-transform (`sport.glb`, `naked.glb`).
- La pilota guida: tuta chiusa, casco, guanti, posizione da sportiva; mani e piedi arrivano a manopole e pedane con la cinematica inversa. Le inquadrature sono a figura intera o sul casco.
