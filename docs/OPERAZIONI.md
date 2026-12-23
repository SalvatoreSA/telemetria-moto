# Operazioni: ambiente, test, pubblicazione, database

## Ambiente di lavoro (conversazione nuova)

Serve una sessione di Claude Code (meglio nel cloud) con:
- il repository `SalvatoreSA/telemetria-moto` (permesso di push su `main`);
- rete verso: `salvatoresa.github.io`, `cipomofjapihjneruiqg.supabase.co`, `api.supabase.com`,
  `tile.openstreetmap.org` e `*.basemaps.cartocdn.com` (mappe nelle prove), `tiles.openfreemap.org`,
  `tiles.mapterhorn.com` e `elevation-tiles-prod.s3.amazonaws.com` (strade, forma vera e rilievo), `api.open-meteo.com` (meteo),
  `fonts.googleapis.com` e `fonts.gstatic.com` (carattere), `api.openstreetmap.org` (verifica della piega con le strade vere,
  `test/valida-osm.mjs`), più npm;
- un **segreto di rete per `api.supabase.com`** (token personale di Supabase) salvato nell'ambiente:
  il proxy lo aggiunge da solo. Per questo gli script usano `Authorization: Bearer proxy-injected`
  e la CLI un token finto in `SUPABASE_ACCESS_TOKEN` (`sbp_` seguito da 40 zeri: il proxy lo sostituisce).
  Se manca, va chiesto con lo strumento delle credenziali (mai in chat).
- Chromium e Playwright (già presenti nelle sessioni cloud; non reinstallare Playwright).

Prima cosa da fare: leggere `CLAUDE.md`, poi `docs/STATO.md`, poi il documento della parte da toccare.

## Test

| Comando | Cosa prova | Quando |
|---|---|---|
| `npm test` | simulatore sensori (216) + tracce, fantasma, strade, voce, forma della strada (97) | sempre |
| `NODE_USE_ENV_PROXY=1 node test/backend.mjs` | regole di accesso e funzioni sul backend vero, 112 controlli (crea utenti `zz_…`) | se cambi database o `api.js` |
| `SAFE=1 node test/e2e.cjs` | l'app intera nel browser, a parti (sotto), con le tacche di iPhone simulate | se cambi l'interfaccia |
| `node test/perf.cjs` | reattività su telefono lento simulato | se cambi caricamenti, grafici, mappa |
| `node test/replay.mjs file.json.gz` | ripassa un giro vero nel registratore | se cambi i sensori |
| `NODE_USE_ENV_PROXY=1 node test/valida-osm.mjs file.json.gz …` | piega nelle curve contro la fisica, col raggio delle strade di OpenStreetMap | se cambi la piega rifinita |

E2E locale: prima `python3 -m http.server 8080 --bind 127.0.0.1` (in sottofondo), poi
`SAFE=1 SHOTS=/percorso/cartella node test/e2e.cjs` e guarda le schermate (circa 6 minuti, due browser alla volta).
Sul sito vero: `SAFE=1 BASE=https://salvatoresa.github.io/telemetria-moto/ node test/e2e.cjs`.

Le parti stanno in `test/e2e/` e non dipendono l'una dall'altra: `account`, `giro`, `replay`, `gruppo`, `strade`, `pc`, `senzarete`.
Per una parte sola: `node test/e2e.cjs giro`. `PAR=1` ne lancia una alla volta (con poca memoria). `ADMIN_SQL=1` prova anche il
backoffice: per qualche secondo dà il ruolo di amministratore a un utente di prova nel database vero, quindi si usa **solo con il
permesso del proprietario** (dalle sessioni automatiche viene bloccata).

**Pulizia dopo backend/e2e** (sempre):
```
./scripts/sql.sh -c "delete from auth.users where email like 'zz\_%@users.piega.app'"
./scripts/sql.sh -c "select username, created_at from public.profiles order by 2"   # restano solo le persone vere, nessun zz_
```

## Pubblicazione

1. Cambia `CACHE` in `sw.js` (`piega-vN` → `piega-vN+1`); se hai aggiunto un file js, mettilo in `SHELL`.
   Se hai rifatto il catalogo delle strade (`scripts/strade.mjs`) cambia anche `ROADS`: è una copia a parte, che altrimenti resta quella vecchia.
2. Commit in italiano (autore `Claude <noreply@anthropic.com>` se lo fa l'assistente), push su `main`:
   `git -c push.negotiate=true push -u origin main` (riprova se la rete cade).
3. Attendi GitHub Pages: `curl -s "https://salvatoresa.github.io/telemetria-moto/sw.js?x=$RANDOM" | head -3`
   finché compare il nuovo `CACHE`.
4. E2E sul sito vero, poi pulizia utenti `zz_…`.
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
- Prova di OpenRouter dal computer: `NODE_USE_ENV_PROXY=1 OPENROUTER_API_KEY=… node scripts/prova-coach.mjs`
  (`NODE_USE_ENV_PROXY` serve solo nel contenitore cloud; la chiave si crea su https://openrouter.ai/keys).

## Diagnostica dei giri veri

1. La registrazione diagnostica è attiva di serie; dopo il giro il pilota la invia
   (Impostazioni → Registrazioni diagnostiche).
2. Scaricala dal backoffice (`#/admin` → Diagnostica) o con `./scripts/diag.sh` (elenco) e
   `./scripts/diag.sh <id> cartella`.
3. `node test/replay.mjs file.json.gz` (opzioni `--csv`, `--da-zero` per imparare tutto da capo).
4. Ricalcolo di un giro salvato quando migliora la fusione: `node scripts/ricalcola.mjs file.json.gz --sql giro.sql`
   (stampa cosa cambia; l'SQL copia prima traccia e riga in `ride_tracks_backup`), poi si applica con il comando
   "SQL molto lungo" qui sopra. Per rifare un ricalcolo già fatto: `--senza-copia` (la copia buona resta quella di prima).
   La registrazione deve essere collegata al giro (`meta.rideId`).
