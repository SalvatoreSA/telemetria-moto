# Passaggio di consegne — audit e fase 1 (17/12/2026)

Leggere dopo `CLAUDE.md`. Riassume la conversazione del 16-17/12 in cui è stato fatto l'audit tecnico
contro i data logger professionali ed è stata implementata la fase 1. Da cancellare (o assorbire in
`docs/STATO.md`) quando il ramo è su `main`.

## Dove siamo

- Ramo **`fase-1-qualita-dati`**, commit `bd30693`, **non ancora su `main`** (che è fermo a `36f62dd`).
- `npm test`: 188/188 simulatore, 30/30 tracce. `CACHE` in `sw.js` già portato a `piega-v27`.
- **Non fatto**: e2e dell'interfaccia (`SAFE=1 node test/e2e.cjs`, schermate telefono e PC). Serve prima del
  merge: le parti nuove di interfaccia sono provate solo come moduli.
- Documento dell'audit (Claude Docs, privato del proprietario):
  https://claude.ai/artifact/L1EFcWvNLKdjq68ZMJaDzE — punteggio 35/100, tabelle, piano a 3 livelli,
  roadmap, protocollo di validazione; sezione 12 con i dati veri e la fase 1.

## Cosa fa la fase 1 (dettagli in `docs/SENSORI.md`, sezioni "GPS: ritardo…", "Rollio sporcato…", "Qualità dei dati")

- `js/recorder.js`: `GpsLag` (ritardo della velocità GPS imparato dai dati, salvato in `piega_gps_lag`),
  storia `hist` per confrontare ogni fix con lo stato di quando è stato misurato; istante del fix da
  `p.timestamp`; fix estrapolati (senza velocità, precisione > 10 m) senza velocità; integrazione
  dell'accelerometro ferma dopo 3 s senza velocità buona, incertezza `vSig` che entra nel filtro della piega
  (`rx` in `LeanKF.step`, `kv` nei campioni); ripresa dal primo fix ≤ 15 m; scarto dei salti oltre 1 G + 2 m/s;
  campioni `ng` senza GPS per 2 minuti; quota d'imbardata nel rollio (`fitLeak` in `refineLean`,
  `cal.rollLeak`, tolta dal vivo nei giri dopo); `quality()`; tempo dei campioni sull'orologio dei sensori
  (`p0`).
- `js/track.js`: canali facoltativi `w` (imbardata), `q` (precisione GPS), `ng`, campo `quality`; `toCSV`.
- `js/views/rides.js`: menu ⋯ con "Esporta CSV" e "Qualità dei dati"; nota "G laterale calcolata".
- `js/views/record.js`: qualità passata al salvataggio; diagnostica attiva di serie; etichetta "G lat. calc.".
- `js/diag.js`: diagnostica v2 (istante del fix nella riga GPS, intervallo dei sensori).
- `test/replay.mjs`: sezioni QUALITÀ e DA FERMI. `test/sim-lib.mjs`: opzioni `gps` (fix su misura) e `gpsLag`.
- Nessuna migrazione: i campi nuovi stanno nel JSON della traccia.

## Numeri dai giri veri (file diagnostici, stesso iPhone)

| | 16/12 18:16 (giro `e8ca3420-…`) | 17/12 09:08 (giro `c8902c42-…`) |
|---|---|---|
| Sensori | 60 letture/s, 1 buco > 50 ms | 60/s nel tempo attivo, 2 buchi, 100 s in secondo piano |
| GPS | 1,0 fix/s, precisione 6,8 / 10,6 m (50/95%) | 0,88 fix/s, 8,0 / 15,5 m |
| Ritardo velocità GPS | 1,05 s (r 0,876 vs 0,532) | 1,15 s (r 0,839 vs 0,495) |
| Imbardata nel rollio | 5,9% (IC95 4,8-7,0) | 4,9% (3,4-6,4) |

**Piazza Sannazaro** (17/12, minuto 8:48 del file): cruscotto 47,1°, giro salvato 35,2°. Causa: all'uscita della
galleria il GPS ha dato 117,5 e 97,5 km/h con precisione 23-30 m (rotonda a ~40 km/h), più l'imbardata nel
rollio. Richiesta fisica con l'imbardata misurata a 36-45 km/h: 20-31°. Ricalcolo con la fase 1: 31,8°.

I due file (`piega-diag-20261216-1816.json.gz`, `piega-diag-20261217-0908.json.gz`) erano allegati alla
conversazione, non sono nel repository: in una conversazione nuova vanno riallegati o scaricati con
`scripts/diag.sh` (serve l'accesso a Supabase, che dal cloud ora funziona).

## Cose aperte, in ordine

1. **Decisione del proprietario**: portare il ramo su `main` (dopo l'e2e) o provarlo prima sul telefono.
2. e2e + schermate; poi i passi di pubblicazione di `docs/OPERAZIONI.md`.
3. ~~Ricalcolo dei giri dalla diagnostica~~: fatto il 17/12 per `0c710696`, `d492bacf`, `c8902c42` con
   `scripts/ricalcola.mjs` (copie in `ride_tracks_backup`). Supabase dal cloud ora risponde. Resta `e8ca3420`
   (16/12, Peppe): la diagnostica non è sul server, va reinviata dal telefono o riallegata.
4. ~~Giri di Peppe pubblici~~: fatto (è un account di prova del proprietario).
5. ~~Tratti `ng` tratteggiati~~: fatto, anche per i fix estrapolati dell'iPhone (in galleria non mancano i fix,
   arrivano inventati), con voce in legenda.
6. **Quota d'imbardata: decisione aperta.** Misurata sui tre giri (residuo in funzione della quota, `ITER=0`):
   la stima non è stabile sullo stesso telefono (−6% e −17%), ha pendenza 0,5-0,9 invece di 1 (la piega
   rifinita assorbe parte della correzione, quindi un passo di Newton corregge a metà) e la soglia dei 3 errori
   standard ferma il secondo passo (Peppe: +4% applicato, punto fisso ~+8%). Con la piega "richiesta" `k` in
   curva stabile l'accordo non cambia (rms 6,5-12,6° per ogni quota): pesa solo sui picchi delle rotonde.
   Proposta: niente riporto della quota da un giro all'altro e dal vivo finché non è confermata da una prova
   controllata (rotonda a velocità costante, raggio noto); a fine giro risolverla fino al punto fisso.
7. Roadmap: fase 2 (cronometraggio, intermedi) richiede di rivedere la decisione "nessun circuito per ora".

## Trappole viste lavorando

- Integrare l'accelerometro da solo per più di qualche secondo è inutile sul manubrio: in 20 s di galleria la
  velocità andava a 3,6 km/h. Per questo la velocità si tiene e se ne tiene l'incertezza.
- Un controllo stretto sulla velocità GPS (scartare se lontana dalla stima) scarta troppi fix buoni: la stima
  dell'accelerometro deriva. Restano solo regole fisiche (fix estrapolati, salti impossibili, ripresa).
- In node non c'è `localStorage`: calibrazione e ritardo GPS non passano tra un test e l'altro (voluto).
- `test/replay.mjs` non imposta `p0`: i tempi dei campioni seguono `Date.now()` come prima.
- Una prova con `vibe: 'real'` senza `probe` può non imparare il verso del rollio: usare `probe` come nei test esistenti.
