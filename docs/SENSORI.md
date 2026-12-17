# Sensori: piega, forze G, calibrazione, caduta

Tutto in `js/recorder.js`. È la parte più delicata: **ogni modifica va provata** col simulatore
(`npm test`, che include il blocco "vibrazioni vere") e col ripasso del giro vero (`test/replay.mjs`).

## Principio (piega misurata, non calcolata)

- `leanK = atan(v·ω/g)`: piega che la curva richiede a moto + pilota (v dal GPS, ω imbardata dal giroscopio).
- L'accelerometro vede la forza totale; il suo angolo rispetto all'asse "su" della moto è `leanK − φ`.
  Misura assoluta: **`A = leanK − (offRaw − mountOff)`** (offRaw = angolo della forza visto dal
  telefono, mountOff = errore di montaggio stimato sui rettilinei, mediana).
- Il giroscopio dà il rollio istante per istante (`roll·dr`, col verso imparato).
- **`LeanKF`** (Kalman a 2 stati: piega `x` e deriva `b` del giroscopio) unisce i due:
  - rumore di processo `q = gq·dt + (0,03·u)²`, con `gq` misurato dalle differenze fra letture vicine del giroscopio;
  - rumore della misura `R` dall'incoerenza fra A e giroscopio a 1 e 3 campioni (`c1`, `c3`), con
    correzione per la correlazione (`rho = 1 − c1/c3`, `R = c3·(1+rho)/(1−rho)`), media su `tauR = 5 s`;
  - A arriva in ritardo di ~0,12 s (`lag`): l'innovazione lo compensa;
  - "memoria che svanisce": se l'innovazione normalizzata (NIS) resta > 1, `P00` cresce (`tauF`);
  - senza verso del rollio noto, `q = 400·dt` → la piega segue A.
  - Dal vivo gira a 10 Hz in `emit()` con propagazione del giroscopio in `motion()`; a fine giro
    `refineLean` → `smoothSegment` usa lo stesso filtro in avanti + smoother RTS all'indietro.
  - Giro interrotto (telefono spento, pagina chiusa) e poi «Fermalo e salvalo»: `finishStored` fa la
    stessa fine giro sui campioni salvati sul telefono, con lo stato (versi, errore di montaggio, sterzo)
    che il registratore scrive ogni 5 s in `localStorage` `piega_fine_giro`. Prima restava la piega dal
    vivo (16/12 sera: 33,8° salvati contro 29,3° rifiniti).
- Piega `k` (richiesta dalla curva) salvata insieme a `l` (moto): la differenza dice se il corpo era
  dentro o fuori (nota sotto le statistiche del giro). È lo spostamento del peso dell'insieme, non l'angolo
  del busto; le gomme larghe fanno piegare la moto un po' più del teorico (spinge la stima verso «fuori»).
- Freno o gas chiuso non si distinguono: si misura solo il rallentamento. Il freno motore dà già
  0,1-0,25 G, quindi nei testi «freni» vale da 0,35 G (`BRAKE_G` in `js/views/rides.js`, `FRENATA_DECISA`
  in `supabase/functions/_shared/coach-dati.ts`); sotto si dice «rallenti».
- Sotto 6-12 km/h la piega non si salva (`leanGate`): girando lo sterzo il telefono si inclina. Sul
  cruscotto invece si vede sempre (`liveLean`), anche da fermi, per controllare la calibrazione.

## Versi e assi imparati dai dati (mai dal tipo di telefono)

- **Ordine degli assi del giroscopio** (`GyroOrder`, salvato in `localStorage` `piega_gyro`): da fermi
  la gravità deve ruotare come dice il giroscopio; in marcia l'imbardata segue la rotta GPS.
- **Versi** (`SignLearner`, test z: `z = somma/√n`, n ≥ 6; impara a z ≥ 2,4, cambia un verso già
  noto solo a z ≥ 3,5):
  - imbardata: variazione della rotta GPS su ≥ 1,8 s confrontata col giroscopio integrato (entrambi > 15°);
  - rollio: salti netti di `leanK` mediato (soglia `max(6, 3·√(2·kVar))`, voti distanziati ≥ 0,5 s);
  - accelera/frena: accelerometro vs variazione di velocità GPS.
- **Calibrazione** (`calibrate`, 3 s fermi, moto dritta): gravità di riferimento, deriva del giroscopio
  (`cal.gyro0`), livello di vibrazione. Salvata in `localStorage` `piega_cal`.
- **Passi facoltativi** (`MountProbe`, `probeStep`, `applyProbe`): "inclina la moto a destra" (verso
  del rollio, ordine assi, asse "avanti" `fwdAdj` dall'asse di rotazione) e "gira il manubrio"
  (telefono sullo sterzo o no, verso dell'imbardata). L'esito va in `cal.probe` (anche nella diagnostica).
  «Moto ferma» per leggere l'inclinazione dalla gravità: nell'ultimo mezzo secondo il telefono ha ruotato
  meno di 2° (scostamento massimo dell'angolo integrato) e la rotazione filtrata (0,1 s) è sotto 6 °/s;
  un campione conta solo se la quiete dura altri 0,15 s, e il picco è la media del tratto fermo più
  inclinato (almeno 15 letture). Prima si guardava la singola lettura sotto 5 °/s: col motore acceso
  il giroscopio vibra (16/12 sera: 3,6 °/s di mediana, 14 al 90%) e il passo non trovava mai la moto
  ferma (picco 0°, 4 tentativi falliti).
- **Telefono sullo sterzo** (`cal.steer`): nei tornanti lenti si toglie l'inclinazione dovuta allo sterzo girato.

## Caduta

`CRASH` in testa al file: urto > 3,5 g sopra 10 km/h, poi inclinazione > 60° per 3 s e fermi
(< 5 km/h per 5 s) entro 60 s; se si riparte oltre 15 km/h era una buca. Poi schermata con 30 s per
annullare e notifica (`notify`). Non ancora verificato su dati veri di caduta (vedi `docs/STATO.md`).

## Cosa si sa dai dati veri (giro del 16/12/2026, CBR 600RR, Quad Lock centrale, telefono quasi piano)

- Rumore vero ~10 volte quello del primo simulatore: giroscopio 7 °/s da fermi, 10 (15-50 km/h),
  11 (50-90), 18 (> 90); accelerometro 1,2-3 m/s² per asse. Si integra quasi come rumore bianco.
  Nel simulatore: opzione `vibe: 'real'` (giroscopio `7 + 0,1·kmh`, accelerometro `1,2 + 0,015·kmh`).
- Il GPS (1 Hz) sottostima la piega di ~5° in curva: **non si usa per la piega**.
- Il **massimo** di piega di una curva esce ~2° più alto (massimo di una stima rumorosa); la media no.
  Documentato, non corretto.
- Limite noto: curva a 97 km/h (7:41) letta 14° contro ~5° di giroscopio e GPS: alta velocità + vibrazioni.
- Esito del filtro attuale sul giro vero: versi imparati a 2:38 / 2:52; differenza dal vivo-finale
  RMS 1,07°; rumore sui rettilinei ~3,2°; massimi 29,6° sx / 27,6° dx (dal vivo 28,8° / 28,3°;
  il proprietario aveva visto 31° e 28° in tangenziale).

## Come verificare una modifica

1. `npm test` → `test/sim-recorder.mjs` (178 controlli: Android/iPhone, supporti storti, sterzo,
   cadute, buche, diagnostica, vibrazioni vere) + `test/track-tests.mjs`.
2. Ripasso del giro vero: scarica il file (admin → Diagnostica, o `./scripts/diag.sh <id>`), poi
   `node test/replay.mjs file.json.gz [--csv out.csv] [--da-zero]`. Stampa versi imparati, piega,
   urti, curve, passi di calibrazione e consumi.
3. Confronti di precisione su più semi: `test/sim-lib.mjs` (`makeRun({ vibe: 'real', ... })`).
4. Confronto con un riferimento esterno: `node test/riferimento.mjs dati.csv [--rumore]` (formato del
   CSV e opzioni in testa al file). Converte sensori, GPS e piega vera di un altro strumento in una
   registrazione diagnostica, la ripassa nel registratore e dà scarto, RMS, ritardo, errore per
   velocità e massimi per curva, dal vivo e a fine giro. `--rumore` aggiunge le vibrazioni del
   telefono vero ai dati puliti di un'IMU di precisione. `--prova` usa un giro sintetico con piega
   nota (è in `npm test`): senza rumore RMS 0,05°, col rumore del telefono ~2,1° a fine giro, massimi
   delle curve entro ~1°.
   Candidato: dataset VIROLO++ (Honda CBF1000 in pista a La Ferté-Gaucher, GPS RTK, Recherche Data
   Gouv, DOI 10.57745/33XGMP, licenza Etalab 2.0). Il 17/12/2026 il sito era in manutenzione: formato
   dei file e origine del rollio di riferimento ancora da verificare.
5. Ricalcolare un giro già salvato con la fusione nuova: prima copia in `ride_tracks_backup`, poi
   aggiornare `ride_tracks` e i massimi in `rides` (va riassunto al proprietario).
