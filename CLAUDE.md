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
10. **Da dove vengono modelli, musica e immagini lo decide il proprietario**: se dice che un file si può usare, si usa. Un dubbio concreto
    si dice una volta sola, con la fonte, senza fermare il lavoro né ripeterlo.

Decisioni di prodotto e il loro perché: `docs/DECISIONI.md`.

## Dove sta cosa

| Devi toccare… | Leggi prima | File principali |
|---|---|---|
| Struttura, navigazione, cache, layout telefono/PC | `docs/ARCHITETTURA.md` | `js/app.js`, `js/api.js`, `js/ui.js`, `css/app.css`, `sw.js` |
| Piega, G, quanto si sporge il pilota, calibrazione, caduta, sensori | `docs/SENSORI.md` | `js/recorder.js`, `js/body.js`, `test/sim-lib.mjs`, `test/sim-recorder.mjs`, `test/replay.mjs` |
| Database, regole di accesso, funzioni edge, admin | `docs/DATI.md` | `supabase/migrations/`, `supabase/functions/`, `js/api.js` |
| Test, pubblicazione, SQL, diagnostica, ambiente | `docs/OPERAZIONI.md` | `scripts/`, `test/` |
| Pagine del giro, home, impostazioni, preparazione | `docs/ARCHITETTURA.md` | `js/views/ride.js`, `js/views/ride-sheets.js`, `js/views/home.js`, `js/views/settings.js`, `js/views/start.js`, `js/views/diary.js`, `js/recap.js` |
| Coach: che cosa allenare, giro dopo giro | `docs/ARCHITETTURA.md` («Il coach») | `js/phases.js`, `js/coach.js`, `js/coach-say.js`, `js/views/coach.js`, `test/coach-tests.mjs` |
| Un testo dell'app, le lingue | `docs/ARCHITETTURA.md` («Lingue») | `js/i18n.js`, `js/lang/`, `scripts/lingue.mjs`, `supabase/functions/_shared/testi.ts` |
| Colori, tema scuro | `docs/ARCHITETTURA.md` («Tema scuro») | `css/app.css`, `js/theme.js`, `js/avvio.js` |
| Voto delle curve, voce nel casco, garage | `docs/ARCHITETTURA.md`, `docs/DATI.md` | `js/score.js`, `js/voice.js`, `js/garage.js`, `js/bikes.js`, `js/views/garage.js` |
| Voce fra piloti | `docs/ARCHITETTURA.md`, `docs/DATI.md` | `js/radio.js`, `js/voice-gate.js`, `api.voiceChannel` |
| Strade belle, giro ad anello, percorsi, luoghi | `docs/STRADE.md` | `js/roads.js`, `js/roadnet.js`, `js/places.js`, `js/route.js`, `js/views/explore.js`, `js/views/road.js`, `scripts/strade.mjs` |
| Fantasma in sella, replay 3D, video della curva | `docs/ARCHITETTURA.md` (Flussi), `docs/STRADE.md` | `js/ghost.js`, `js/path3d.js`, `js/replay3d.js`, `js/roadfit.js`, `js/world3d.js`, `js/ink3d.js`, `js/bike3d.js`, `js/rider3d.js` |
| Schermo acceso mentre si registra | `docs/ARCHITETTURA.md` | `js/awake.js`, `js/views/start.js`, `js/views/record.js` |
| Accesso, password, «I tuoi dati», cancellazione dell'account | `docs/DATI.md` | `js/views/misc.js`, `js/views/settings.js`, `api.exportMine`, `api.deleteAccount` |
| Cosa è fatto, cosa manca, limiti noti | `docs/STATO.md` | — |
| Il video di presentazione | `docs/OPERAZIONI.md` («Il video») | `scripts/video/`, `scripts/video/reel/`, `media/` |
| Funzioni dal punto di vista di chi usa l'app | `README.md` | — |

## Le skill (si caricano da sole, si usano senza chiedere)

Una skill è una guida che dice **come** si fa una cosa. Quelle del progetto stanno in `.claude/skills/` e valgono in ogni conversazione su
questo repository; le altre arrivano dall'account del proprietario e possono mancare: in quel caso si prosegue coi documenti.

| Quando | Skill |
|---|---|
| «Pubblica», «mettilo online», lavoro finito, «vedo la versione vecchia» | `pubblica` |
| Vedere una modifica nell'app vera, riprodurre un difetto | `prova-app` |
| Database, regole di accesso, funzioni edge | `database`, poi `supabase-postgres-best-practices` per scrivere SQL e `supabase` per accessi, foto, tempo reale |
| «Ho fatto un giro», «la piega è sbagliata», sensori | `diagnosi-giro` |
| Pagine, colori, testi, cruscotto | `interfaccia` |
| Qualcosa che il browser forse sa già fare, lentezza, sicurezza della pagina | `web-moderno` |
| Costruire una pagina nuova (dopo `interfaccia`), controllare l'accessibilità | `frontend-ui-engineering`, `accessibility-engineering` |
| «È lento», «scatta»: misurare prima e dopo | `performance-optimization` |
| Un difetto di cui non si capisce la causa, una prova che fallisce | `debugging-and-error-recovery` |
| Rivedere una schermata con occhi nuovi | `design:design-critique`, `design:accessibility-review`, `design:ux-copy` |
| Rivedere il codice prima di pubblicare | `code-review`, `simplify`, `security-review` (se tocca accessi o dati) |
| Controllo di sicurezza più a fondo; quello completo solo se lo chiede il proprietario (decine di agenti, ore) | `security-audit` |
| Una pagina che sembra fatta in serie; testi da ripulire (dopo `interfaccia`) | `unslop`, `taste-copywriting` |
| Grafici nuovi | `dataviz` |
| «Cosa fanno gli altri?», priorità | `product-management:competitive-brief`, `product-management:product-brainstorming` |
| «Mi stai solo dando ragione?» | `controllo-acquiescenza:controllo-acquiescenza` |

`frontend-ui-engineering`, `accessibility-engineering`, `performance-optimization` e `debugging-and-error-recovery` vengono da `addyosmani/agent-skills` (MIT, commit `702dac3`,
copiate senza modifiche): gli esempi sono in React e Tailwind, in Piega vale il principio, non il codice.
Altre copiate da fuori: `unslop` (`heydamir/unslop`, CC BY 4.0, Damir Sokolovsky, `7b01aa9`), `taste-copywriting` (`Leonxlnx/taste-skill`, MIT, `bada7b7`), `supabase`
(raccolta agent-skills di Supabase, MIT, `c9be0e9`), `security-audit` (`cloudflare/security-audit-skill`, MIT, `ff8913c`, senza i suoi test e gli esempi per GitHub).
Se nelle skill generiche c'è un consiglio che va contro le regole o le decisioni di questo progetto, valgono le nostre.

## Prima di chiudere un lavoro (checklist)

- `npm test` (simulatore sensori, tracce, coach): tutti i controlli devono passare.
- `node scripts/controlla.mjs`: le dimenticanze che romperebbero l'app o le regole del proprietario (moduli, `SHELL`, `CACHE`, protezione
  della pagina, segreti, migrazioni, documenti). Con `--rete` guarda anche database e sito.
- Se aggiungi o cambi un testo: dentro `$t`, e poi nei quattro dizionari (`node scripts/lingue.mjs` dice che cosa manca).
- Se tocchi l'interfaccia: `node test/guarda.cjs <pagine>` (schermate e misure: scritte, tocchi, contrasti; con `--scuro` e `--lingua de`; per il cruscotto anche
  `node test/cruscotto.cjs`, 65 casi in dieci secondi), poi l'e2e locale
  (`SAFE=1 node test/e2e.cjs`, con server su :8080; o solo le parti toccate, es. `node test/e2e.cjs giro pc`) e **guarda** le schermate, telefono e PC.
- Se tocchi il database: migrazione nuova + registrata + `node test/backend.mjs` + `node scripts/consigli-db.mjs` + riassunto al proprietario.
- **Cambia `CACHE` in `sw.js`** a ogni pubblicazione (altrimenti i telefoni tengono la versione vecchia); i file js nuovi vanno in `SHELL`.
- Aggiorna i documenti toccati (questo file, `docs/*`, `README.md`) e `docs/STATO.md`.
- Commit in italiano, push su `main`, `scripts/online.sh` (aspetta che Pages serva la versione nuova), e2e sul sito vero,
  poi `node scripts/pulizia.mjs` toglie gli utenti di prova `zz_…`. Dettagli in `docs/OPERAZIONI.md`.

## Trappole note (lette tutte almeno una volta)

- Le viste importano `nav`/`topbar` da `js/app.js` (import circolari voluti: funzionano perché usati solo a runtime).
- `api.cached(...)` tiene i dati anche in `localStorage` (`piega_cache`): ogni scrittura deve chiamare `changed()`.
  Gli elenchi dei propri giri passano da `api.withPending`: senza, quelli salvati dove non prende non si vedono finché non sono caricati.
- Il modulo d'ingresso è `js/main.js`: carica la lingua, poi `app.js`. Un testo in una costante in cima a un modulo va bene solo per questo; `js/avvio.js` viene prima e ha le sue frasi.
- Un video o un'animazione che ricomincia da capo ferma la pagina su iPhone (50-190 ms), e i sensori arrivano tardi: niente cicli brevi mentre si registra.
- La pagina ha una protezione (Content-Security-Policy in `index.html`): un servizio esterno nuovo, uno script scritto nell'HTML o un
  `onclick="…"` vengono bloccati **in silenzio**. Il servizio nuovo va aggiunto lì; `scripts/controlla.mjs` se ne accorge.
- `js/ui.js` e `js/map.js` li legge anche Node (`npm test`): niente `document` o `L` fuori dalle funzioni.
- Lo schermo acceso si chiede **dentro il tocco** su «Via», prima di qualunque attesa (`keepAwake` in `js/awake.js`): Safari lo rifiuta dopo una domanda o un `await`, e lo schermo
  si spegne per tutto il giro senza un errore. Il video di riserva deve avere l'audio attivo e non essere in `loop`, se no su iPhone non ha effetto.
- Indirizzi: `go(h)` crea una pagina nella cronologia, `go(h, { replace: true })` prende il posto di quella di adesso. Uno spostamento automatico senza `replace` rompe «Indietro».
- La barra (`.nav`) sta fuori dalle pagine e resta la stessa per tutta la visita: un clic messo per sbaglio lì (`$$('[data-k]')`) la rompe ovunque.
- Una pagina si ridisegna anche da sola (dati nuovi, caricamento finito) e intanto quella che si vede resta in uso: si chiude quando la nuova scrive `app.innerHTML`. Una vista scrive lì una volta sola,
  e apre timer, canali e mappe dopo.
- Canali in tempo reale solo con `api.channel`, mai `sb.channel`: riaperto prima che il vecchio sia chiuso resta muto, senza errori.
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
