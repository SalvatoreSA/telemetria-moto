# Sensori: piega, forze G, calibrazione, caduta

Tutto in `js/recorder.js`. È la parte più delicata: **ogni modifica va provata** col simulatore
(`npm test`, che include il blocco "vibrazioni vere") e col ripasso del giro vero (`test/replay.mjs`).

## Principio (piega misurata, non calcolata)

- `leanK = atan(v·ω/g)`: piega che la curva richiede a moto + pilota (v dal GPS, ω imbardata dal giroscopio).
- L'accelerometro vede la forza totale; il suo angolo rispetto all'asse "su" della moto è `leanK − φ`.
  Misura assoluta: **`A = leanK − (offRaw − mountOff)`** (offRaw = angolo della forza visto dal
  telefono, mountOff = errore di montaggio stimato sui rettilinei, mediana).
- Il giroscopio dà il rollio istante per istante (`roll·dr`, col verso imparato).
- **`LeanKF`** (Kalman a 2 stati: piega `x` e deriva `b` del giroscopio) unisce i due, più la piega dalla
  rotazione in curva (`yawMeasure`, sezione sotto) quando c'è:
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
- Piega `k` (richiesta dalla curva) salvata insieme a `l` (moto). Di quanto si sporge il pilota lo dice un terzo campo, `b`,
  misurato dall'accelerometro da solo: sezione «Quanto si sporge il pilota».
- Freno o gas chiuso non si distinguono: si misura solo il rallentamento. Il freno motore dà già
  0,1-0,25 G, quindi nei testi «freni» vale da 0,35 G (`BRAKE_G` in `js/views/rides.js`); sotto si dice «rallenti».
- Sotto 6-12 km/h la piega non si salva (`leanGate`): girando lo sterzo il telefono si inclina. Sul
  cruscotto invece si vede sempre (`liveLean`), anche da fermi, per controllare la calibrazione.

## La pagina che si blocca (24/12/2026, v46)

I due giri del 23/12 avevano 183 e 83 «buchi» oltre 50 ms nelle letture dei sensori. Non mancava niente: 265 volte su 266 le letture c'erano
tutte, arrivate **in ritardo e tutte insieme** (tre-undici in pochi millisecondi) dopo un blocco della pagina di 50-190 ms. Il ritmo ha detto chi
era: 258 su 266 cadono su un passo fisso di **4,06 s**, la durata del video muto da 4 secondi che dalla v18 alla v43 teneva acceso lo schermo.
Su iPhone, ogni volta che ricominciava, il video fermava la pagina. La mappa sempre in vista (dalla v34) allungava ogni blocco, ma non ne era la
causa: la v41, che aveva dato la colpa alla sua tela, aveva tolto l'aggravante e non il motivo.
- **Causa tolta**: il video dura venti minuti e non ricomincia (`js/awake.js`); dalla v44 comunque si usa solo dove il blocco dello schermo non basta.
- **Le letture in ritardo tornano al loro istante** (`pace` in `js/recorder.js`): dopo un blocco la prima porta l'ora sbagliata, e il filtro ci
  integrava la velocità di rollio per troppo tempo. Si rimettono in fila col passo dei sensori, che si impara. Nel simulatore (tornanti, un blocco
  ogni 4 s) l'errore dal vivo passa da 3,95° a 2,62°, contro 2,54° senza blocchi; a fine giro la differenza sui giri veri è 0,06-0,07° di mediana
  e ±0,2° sui massimi, quindi i giri salvati non si ricalcolano. Senza blocchi non cambia niente (0,00°).
- **Si contano per quello che sono**: `imu.late` letture arrivate tardi e rimesse a posto, `imu.gaps` tutti i blocchi, `imu.lost_s` solo il tempo di
  cui mancano davvero i dati. I giri di prima non hanno `late`.
- `test/replay.mjs` dice a che passo cadono i blocchi di una registrazione (`beat`): se ne trova uno, è un lavoro fisso della pagina e si cerca chi
  gira a quel ritmo. Il simulatore li sa fare (`makeRun({ stall })` in `test/sim-lib.mjs`).
- Non ancora visto su un telefono vero: serve un giro con la v46.

## GPS: ritardo, gallerie, fix sbagliati (dic. 2026, dai giri del 16 e 17/12)

- **Frequenze reali misurate** (file diagnostici del 16/12 18:16 e del 17/12 09:08, stesso iPhone):
  sensori di movimento 60 letture/s (intervallo 16-17 ms, 1-2 buchi oltre 50 ms per giro), GPS 1 fix/s
  (2 e 10 fix ripetuti), precisione mediana 6,8 e 8 m (95%: 10,6 e 15,5 m), 61 e 39 fix senza velocità.
  Il cruscotto e i campioni salvati vanno a 9,6 al secondo (il `setInterval` da 100 ms ritarda).
- **Ritardo della velocità GPS** (`GpsLag`): Δv del GPS confrontato con Δv integrato dall'accelerometro
  sugli stessi intervalli spostati di 0-2 s; vince la correlazione più alta (da 120 coppie, r ≥ 0,6).
  Giri veri: 1,04 s (r 0,876 contro 0,526 a ritardo zero) e 1,23 s (0,845 contro 0,493). Salvato in
  `localStorage` `piega_gps_lag`. Ogni fix si confronta con lo stato di allora (`hist`, 4,5 s ogni 50 ms):
  la correzione di velocità e posizione si somma a quella di adesso. Il simulatore ha `gpsLag`.
- **Istante del fix**: si usa `p.timestamp` del browser se plausibile (entro 5 s); la diagnostica v2 lo salva.
- **Fix estrapolati (galleria)**: senza velocità e con precisione oltre 10 m. Non danno velocità (quella dagli
  spostamenti è inventata). Dopo 3 s senza una velocità buona l'integrazione dell'accelerometro si ferma
  (in 20 s porterebbe a zero o al doppio: 17/12, 3,6 km/h in galleria) e cresce `vSig`, l'incertezza della
  velocità. `vSig` entra nel filtro della piega come varianza in più della misura assoluta
  (`dφk/dv · vSig`, `kv` nei campioni): con la velocità incerta la piega la segue il giroscopio. Con
  `vSig > 3 m/s` la G laterale si calcola dalla piega, e `k` sopra σ 5° non si salva.
- **Uscita dal buco**: oltre 5 s senza velocità buona, i fix con precisione oltre 15 m si usano "larghi"
  (`vSig = 3 + precisione/4`); il primo fix preciso riparte la velocità. Fuori dai buchi si scarta solo un
  salto impossibile (oltre 1 G + 2 m/s dall'ultima velocità buona).
- **Senza nessun fix** ma coi sensori attivi si registrano campioni per 2 minuti, segnati `ng: 1` (posizione
  stimata da velocità e rotta). Anche i campioni presi da un fix estrapolato ("coast") hanno `ng: 1`, ma non
  contano tra i campioni senza GPS della qualità (`blind`). Sulla mappa i tratti `ng` sono tratteggiati,
  con lo stesso colore (piega e G restano misurate), e la legenda dice "senza GPS: posizione stimata".
- **Caso 17/12, piazza Sannazaro** (rotonda a 8:48 del file diagnostico): il cruscotto mostrava 47° (massimo
  46,5° su 3 campioni a 44 km/h), il giro salvato 35,2°. All'uscita della galleria il GPS ha dato 117,5 e
  97,5 km/h con precisione 23-30 m (rotonda fatta a circa 40: fix successivi 36-42 km/h con 8-9 m), e la
  stima di velocità è salita a 80-85 km/h: φk = atan(v·ω/g) raddoppiata. Con l'imbardata misurata
  (21-28°/s) e 36-45 km/h la curva richiede 20-31° (moto + pilota). In più il rollio integrato era sporcato
  dall'imbardata (sotto). Col codice nuovo il ripasso dà 31° a fine giro.

## Velocità e posizione a fine giro (`refineMotion`, dic. 2026)

Dal vivo velocità e posizione usano solo il passato: la velocità è l'accelerometro corretto a ogni fix, la
posizione avanza con velocità e rotta e si riallinea al fix (che arriva in ritardo di circa 1 s). A fine giro
si conosce anche il futuro, e `finishSamples` chiama `refineMotion` prima di `refineLean`:
- **dati grezzi nei campioni** (tolti dopo la rifinitura): `dv` accelerazione integrata dall'ultimo campione
  (m/s, verso grezzo), `om` imbardata media (°/s, verso grezzo), `hd` rotta dal vivo, `fx` i fix arrivati
  (istante rispetto al campione, velocità, posizione, precisione, estrapolato, rotta del telefono).
- **velocità**: Kalman + smoother RTS (`smoothRun`) a due stati, velocità e deriva dell'accelerazione
  (pendenze, beccheggio); ogni fix va all'istante in cui è stato misurato (meno il ritardo `GpsLag`, salvato
  nello stato di fine giro). Fix estrapolati senza velocità; precisione nell'incertezza; un giro di scarto dei
  fix oltre 4σ (e 1,5 m/s) dalla stima con tutto il resto. Prima del primo fix con velocità e dopo l'ultimo resta
  quella dal vivo (16/12: telefono in mano alla partenza, l'accelerometro da solo inventava 15 km/h e 35° di piega).
- **φk e G laterale**: φk si ricalcola con la velocità nuova, tenendo lo scarto fra la media lettura per lettura
  e quella del campione (al massimo 3°: se la velocità dal vivo è saltata a metà campione per un fix sbagliato,
  lo scarto viene da lì). `kv` (incertezza) e `gx` si rifanno.
- **rotta**: imbardata integrata dal giroscopio più uno scarto che cambia piano, allineato alle rotte date dal
  telefono (anche loro spostate all'istante di misura). Quella dal vivo si riallinea alla rotta GPS, cioè a
  quella di un secondo prima: in curva il percorso andava largo. Il simulatore dà la rotta con `course: true`
  (i telefoni veri la danno nel 92-99% dei fix).
- **posizione**: percorso stimato (velocità rifinita e rotta) più uno scarto lento per asse, corretto dai fix
  (precisione², ×4 se estrapolati); i fix fuori di 20 m e 4σ si scartano. In galleria il percorso si raccorda
  tra l'ultimo fix prima e il primo dopo.

Risultati. Simulatore (4 giri, vibrazioni vere): galleria velocità rms 28,8 → 1,6 km/h, posizione 69 → 3,3 m,
piega 2,12 → 1,98°; strada con GPS in ritardo di 1 s, velocità 8,6 → 0,6 km/h, posizione 18,5 → 1,5 m, piega
invariata. Giri veri: la lunghezza del percorso dalle posizioni torna con quella dalla velocità (9,9 → 6,5 km
contro 6,4 km di odometro; 29,1 → 23,2 contro 23,0; 23,1 → 22,0 contro 21,9: dal vivo i riallineamenti davano
salti fino a migliaia di km/h); rotonda di piazza Sannazaro velocità media 64 → 41 km/h (vera circa 40), piega
tenuta 29 → 30°; massimi del giro entro 1°. Confronto con OpenStreetMap (`valida-osm.mjs`, `NOMOTION=1` per
confrontare): 36 curve riconosciute invece di 27 (posizioni più vicine alle strade), errore rms 3,4 → 3,1°.
**Buchi lunghi** (6 s o più tra due velocità buone, posizioni entro 15 m): lo smoother ha un terzo stato,
la strada percorsa, e la strada fatta nel buco la dicono le due posizioni (corda × arco/corda dalla rotta),
con errore √(prec.² + prec.² + (3% L)²). 16/12, 31 s senza fix: media 82 km/h dal vivo, 93 con l'accelerometro
solo, 97 col vincolo (la distanza dice 104: resta un compromesso con l'accelerometro, scarto 39 m su 33). Niente aggancio alle strade (map matching):
servirebbe la rete a fine giro e le regole d'uso dei server OSM.

## Piega dalla rotazione in curva (`yawMeasure`, dic. 2026)

Seconda misura assoluta della piega, nel filtro insieme ad A. In curva la moto gira attorno alla verticale;
negli assi della moto quella rotazione si divide tra l'asse "su" (`Ω·cos φ`) e quello laterale (`Ω·sin φ`):
**`φ = atan(ω_lat / ω_su) + mountOff`**. Non usa la velocità GPS né l'accelerometro: non sbaglia quando la
velocità è sbagliata (uscita da una galleria) e non sente lo spostamento del pilota.

- Campioni: `dl` (rotazione laterale nell'intervallo, °, accanto a `dr` e `dy`) e `gl` (rumore dell'asse
  laterale, come `gq`). Si tolgono a fine giro.
- **Rumore**: il giroscopio diviso per l'imbardata. Giri del 16 e 17/12, finestre di 1 s contro la piega
  rifinita: media entro ±2°, dispersione 5-6° sopra 20 °/s d'imbardata, 4-9° tra 12 e 20, 9-18° sotto 8 (verso
  giusto su iPhone senza impararlo: 45/52, 151/154, 120/120 finestre). Simulatore con `vibe: 'real'`, 1 s:
  ±3° in rotonda (35 km/h, R 20 m), ±5° a 50 km/h R 40, ±9° a 60 R 80, ±14° a 90 R 150, inutile a 110 R 400.
- Nel filtro: si linearizza attorno alla piega stimata (innovazione `(dl·cos φ̂ − dy·sin φ̂)/D`, senza il
  rapporto tra due numeri rumorosi, che dava +5° di distorsione), varianza `kr·gl·T/D²` (`YAWLEAN.kr = 1,5`;
  sui giri veri la dispersione osservata è quella prevista con kr ≈ 1), misure oltre 3σ saltate. `D` è la
  rotazione attorno alla verticale mediata su un secondo (dal vivo l'ultimo, a fine giro ±0,5 s), sopra 6 °/s
  e 15 km/h.
- **Tre trappole viste nel simulatore**, tutte evitate:
  1. nelle esse la finestra di `D` mescolava destra e sinistra: dal vivo l'errore era raddoppiato (8 → 16°).
     Si usa solo se tutta la finestra gira dallo stesso verso e l'intervallo attuale non è molto più lento.
  2. un errore fisso del giroscopio sull'asse laterale (1 °/s a 12 °/s d'imbardata ≈ 5° di piega; succedeva
     dopo il cambio dell'ordine degli assi a metà giro). Si stima sui tratti dritti (imbardata media sotto
     2 °/s, piega sotto 5°: lì il beccheggio è in media zero) e si toglie **in proporzione a quanto è netto**
     (`shrink`: `b·(1 − se²/b²)`), altrimenti toglierlo aggiungeva solo rumore.
  3. un telefono con un'altra convenzione degli assi: il verso si verifica sui dati (`yawSet` a fine giro:
     stesso lato di A in almeno 3 finestre nette su 4, almeno 10; `yawLive`: `SignLearner`). Se no, non si usa.
- **Effetto** (simulatore, 16 giri per tipo, errore RMS a fine giro / dal vivo): esse 4,0 → 2,4° / 8,4 → 6,8°;
  rotonde 3,5 → 2,7° / 7,0 → 5,1°; tornanti 4,4 → 3,3° / 10,0 → 6,4°; curve a 60 km/h R 80 invariate (1,9°).
  Picco di curva: RMS 2,57 → 2,36°. Sui giri veri contro OpenStreetMap (27 curve) nessuna differenza misurabile
  (±0,05°: domina l'errore della corsia, ±3°).
- Non risolve la rotonda di piazza Sannazaro **dal vivo** (cruscotto 42° contro ~30°): lì la velocità era già
  tornata giusta e la misura dice 29-33°, ma il rollio integrato è sporcato dall'imbardata (`leak`, sotto), che
  si toglie solo a fine giro. Resta per il filtro unico.
- Qualità del giro: `quality.yaw_lean` (`votes`, `agree`, `used`, `n` campioni a fine giro, `live` dal vivo).
  Confronto senza: `NOYAW=1 node test/valida-osm.mjs …`; prove «piega dalla rotazione in curva» in `test/sim-recorder.mjs`.

## Telefono in alto (`fitHeight`, dic. 2026)

La moto rolla attorno a un asse basso; il telefono sul manubrio sta sopra e, quando la piega cambia in fretta
(esse, cambi di corsia, slalom), sente una spinta laterale pari ad **altezza × accelerazione del rollio**, che
l'accelerometro scambia per piega: A sbaglia di `h·φ̈/g`. (La spinta verso l'esterno dovuta alla velocità di
rollio, `h·φ̇²` sull'asse "su", è di secondo ordine e non si corregge.)

- Campione: `ra`, accelerazione del rollio (rad/s², verso grezzo) filtrata come la forza laterale (0,15 s:
  per un filtro del primo ordine la derivata dell'uscita è `(x − y)/τ`, quindi niente derivata del rumore puro).
- **Altezza efficace stimata sul giro**: errore di A rispetto alla piega rifinita contro `roll·ra`, minimi
  quadrati; si usa se netta (oltre 4 errori standard), col verso fisico e tra 0,1 e 2 m; poi A si corregge e la
  piega si rifà. Va stimata col rollio **dal giroscopio**: con la derivata seconda della piega rifinita (troppo
  liscia) sui giri veri usciva ~0.
- Giri veri: **0,31 e 0,33 m** (16/12 mattina e sera, stesso supporto), **0,71 m** (17/12, Peppe). Simulatore
  (telefono a 1 m): 1,04 senza vibrazioni, 0,75-0,82 con quelle vere (il rumore del giroscopio abbassa la stima:
  la correzione resta per difetto). Sui giri veri il rollio è lento (90% sotto 11-17 °/s, nel simulatore delle
  esse 70), per questo l'effetto è piccolo.
- **Dal vivo**: l'altezza è nella calibrazione (`cal.height`, salvata a fine giro se stimata; una nuova
  calibrazione la azzera) e si usa da subito; durante il giro si ristima con memoria di 2 minuti (`heightLive`)
  e la si usa quando è netta.
- **Effetto** (simulatore, esse con vibrazioni vere): a fine giro 2,45 → 1,85° RMS; dal vivo col supporto già
  noto 11,5 → 10,1°. Insieme alla piega dalla rotazione in curva: esse 4,0 → 2,05° a fine giro e 8,4 → 5,6° dal
  vivo; rotonde 3,5 → 2,6° e 7,0 → 4,9°; tornanti 4,4 → 3,2° e 10,0 → 6,4°. Giri veri: cruscotto contro piega
  rifinita 2,98 → 2,82°, 2,41 → 2,24°, 1,39 → 1,36° (le due correzioni insieme); curve tenute contro
  OpenStreetMap invariate (la spinta c'è solo quando la piega cambia).
- Qualità del giro: `quality.height` (`h`, `se`, `n`, `used`). Prove «telefono in alto» in `test/sim-recorder.mjs`
  (`HEIGHT.on = false` per confrontare).

## Quanto si sporge il pilota (`b`, `js/body.js`, dic. 2026)

In curva la forza che si sente (gravità e centrifuga insieme) passa per il punto d'appoggio e per il baricentro di moto e pilota. Se il pilota è in linea con la
moto, il baricentro sta sul piano della moto; se si sporge, di lato. L'accelerometro misura l'angolo fra la forza e quel piano: è il campo `b` dei campioni
(°, + a destra), scritto a fine giro da `bodyAngle` in `js/recorder.js`, solo in curva (oltre 20 km/h e 8° richiesti), media di un secondo.

- **Perché non `k − l`**: `k` usa velocità GPS e imbardata, che sopra i 75-90 km/h sbagliano di qualche grado. `b` si ricava da `φk − A` dove φk si semplifica: resta il
  solo accelerometro, meno l'errore di montaggio, lo sterzo girato e la spinta del rollio sul telefono in alto.
- **Dalla gomma ai centimetri** (`bodyCm`): una gomma è tonda e in piega appoggia di lato, perciò anche chi sta fermo in sella vede la moto piegata 2-3° più della forza. Con
  `t` raggio del profilo (0,54 × larghezza media), `h` altezza del baricentro, `d` l'angolo misurato e `f` la piega della forza: `y = (h − t)·tan d + t·sin f / cos d`, tutto
  moltiplicato per massa totale / massa del pilota. Pesi, altezze e gomme sono tipici per tipo di moto (`TYPE`), il pilota 80 kg vestito.
- **Curva e giro** (`rideBody`): media nella curva, più peso dove si piega di più; sul giro la mediana, a sinistra e a destra separate.
- **Altezza del telefono** (`heightRest`): `fitHeight` esce bassa per il rumore del giroscopio, e per una media sulla curva quel resto conta (−2,6 cm). Si corregge col rumore
  misurato nei rettilinei; vale solo per `b`, la piega non cambia.
- **Giri senza `b`** (salvati prima della v44): si usa `k − l` meno 1,1°, solo sotto i 75 km/h, e il margine dichiarato è più largo.

**Quanto è precisa.** Simulatore con vibrazioni vere, 64 giri (8 semi, convenzioni Android e iPhone, telefono fisso e sullo sterzo, pilota 11 e 26 cm dentro la curva): errore sul giro
2,4 cm rms (media −2,0), una parte sola 3,1, una curva 3,1; col telefono fermo sul telaio 1,6-1,9 cm. A questo si somma ciò che non si misura (peso del pilota e altezze vere), perciò l'app dichiara
±4 cm sul giro e ±5 in una curva (±6 e ±7 senza `b`). Il confronto fra due giri della stessa persona è più preciso, perché peso e misure sbagliano allo stesso modo.
Sui tre giri veri con diagnostica: +1,5, +1,2 e +5,5 cm, cioè quasi in linea con la moto, con poche curve chiaramente dentro. **Mai confrontata con un video**: è la prova che manca.

## Rollio 3D (`LEAN3D`, dic. 2026)

**Causa della quota d'imbardata** (sotto): il rollio dal vivo era il giroscopio attorno all'asse "avanti"
della calibrazione. Se quell'asse non è orizzontale (salita, discesa, assetto della moto diverso da quello
della calibrazione, asse stimato un po' storto) sente anche l'imbardata: con la verticale vera z negli assi
(avanti, laterale, su) = (z1, z2, z3), la derivata della piega atan2(z2, z3) è
`ω_avanti − z1 · (ω_su·z3 + ω_lat·z2) / (z2² + z3²)`, e il secondo termine è proprio la quota (z1 ≈ seno della
pendenza: 5% di quota con 3° di inclinazione). Ora `motion()` usa questa derivata:
- z1 dalla gravità stimata dal telefono (`accelerationIncludingGravity − acceleration`), filtrata 0,15 s;
- la piega nel termine d'imbardata è quella del filtro (come per `omega`); prima che il verso
  dell'imbardata sia noto si usa la gravità del telefono intera;
- senza `acceleration` (browser che non la dà) il rollio resta quello di prima.
Il resto (filtro della piega, `dr` nei campioni, quota a fine giro) non cambia: la quota del giro diventa
quasi sempre non significativa e non si toglie.

Giri veri (quota stimata a fine giro prima → dopo): Peppe 17/12 +10% → −2% (non usata), Salvatore 16/12
sera −17% → +3%, mattina −6% → +2% (non usata). Piazza Sannazaro: cruscotto 42,5° → 30,8° (rifinita 29°).
Cruscotto contro piega rifinita, rms: 3,07 → 2,02°, 2,34 → 2,18°, 1,44 → 1,37°. OpenStreetMap: senza quota
la piega contro la fisica passa da −1,4 ± 3,2° a −1,0 ± 3,0°, come prima con la quota. Simulatore (opzione
`pitch` di `drive`, moto inclinata rispetto alla calibrazione): con 5° rotonde dal vivo 4,2 → 2,9°, esse
4,8 → 3,3°, a fine giro un po' meglio; curve veloci +0,1° (rumore). Anche senza pendenza le esse dal vivo
migliorano (11,7 → 6,3° nella prova del telefono in alto), perché l'asse "avanti" stimato non è perfetto.
Provato e scartato: la stessa correzione sull'imbardata attorno alla verticale (`omega`): peggio nel
simulatore e massimi dei giri veri spostati di 3°.

## Rollio sporcato dall'imbardata (`leak`, dic. 2026)

Su finestre di 3 s il rollio integrato meno la piega rifinita è proporzionale all'imbardata: 5,9% (IC95
4,8-7,0%) il 16/12 e 4,9% (3,4-6,4%) il 17/12, come un asse "avanti" del telefono inclinato di circa 3° su
quello di rollio vero. In una rotonda (120° di imbardata) fa 6° di piega finta che il filtro dal vivo toglie
solo dopo. `refineLean` stima la quota (`fitLeak`, finestre non sovrapposte sopra 15 km/h); se il residuo senza
correzione è oltre 3 errori standard, `solveLeak` cerca il punto fisso (residuo nullo) con le secanti: la piega
rifinita assorbe parte della correzione (il residuo scende di 0,5-0,9 per unità di quota, non di 1), quindi un
solo passo correggeva a metà. Se il punto fisso non c'è o esce da ±0,2 non si toglie nulla. I campioni salvano
`dy` (imbardata grezza) accanto a `dr`; `quality.leak` salva quota, residuo iniziale e passi.

**Solo per il giro, mai riportata (decisione del 17/12/2026).** Sui giri veri la quota cambia da giro a giro
anche sullo stesso telefono (−6% e −17% il 16/12, Peppe +8% il 17/12): riportarla al giro dopo e toglierla dal
vivo, come faceva la prima versione (`cal.rollLeak`), avrebbe applicato il valore di un altro giro. Le
calibrazioni vecchie con `rollLeak` lo ignorano. Prova nel simulatore: opzione `leak` di `makeRun`.

**Verifica con dati esterni** (`test/valida-osm.mjs`, 17/12): 27 curve strette dei tre giri con diagnostica,
raggio dalla geometria delle strade di OpenStreetMap, piega fisica `atan(v²/gR)` con e senza la sezione della
gomma (Cossalter: `+ asin(t·sin φ/(h − t))`, t = 0,08 m, h = 0,55 m). Piega misurata: +1,6° sulla formula di
base e −1,1° su quella con la gomma (rms ~3°, dovuto soprattutto alla corsia: il raggio di OSM è quello della
mezzeria); senza quota +1,4° e −1,3°. Nelle 7 curve oltre 150° di imbardata: 0,0° con la quota, −0,3° senza.
La quota sposta la piega media in curva di 0,2-0,3°, sotto quello che i dati esterni possono distinguere: la
verifica conferma che toglierla non peggiora nulla, non il valore esatto. Pesa sui picchi delle curve lunghe
(piazza Sannazaro: massimo 31,1° → 29,4°). Unica rotonda segnata in OSM nei tre giri: piazza Sannazaro (R 24 m),
dove però la velocità all'uscita della galleria è incerta.

## Qualità dei dati (`Recorder.quality()`)

Salvata nel giro (`quality` nella traccia, vedi `docs/DATI.md`) e nel resoconto di `test/replay.mjs`:
letture dei sensori al secondo (tempo attivo, pause oltre 5 s escluse), intervallo dichiarato dal browser,
buchi oltre 50 ms, fix al secondo, ripetuti, precisione 50%/95%, fix senza velocità, estrapolati, velocità
scartate, età del fix all'arrivo, ritardo stimato, quota d'imbardata, campioni senza GPS, rifinitura di
velocità e posizione (`motion`: fix usati e scartati, tratti con la rotta rifinita). `replay.mjs`
stampa anche le prove da fermi (tratti di 20 s sotto 1 km/h): dispersione del GPS, velocità falsa, piega
sul cruscotto con deviazione standard.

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
- **Calibrazione da soli in marcia** (`AutoCal`, dic. 2026): senza calibrazione si raccolgono i secondi in cui la moto va
  dritta e costante (soglie in `AUTOCAL`); dopo 8 concordi la gravità media diventa la calibrazione (`cal.auto`).
  Con una calibrazione già presente si ricalibra solo se il supporto si è spostato: oltre 10° di lato o 25°
  avanti-indietro (un giro vero aveva il supporto scivolato di ~14° in avanti: non è un errore di piega).
  `test/autocal.mjs` rigioca i file diagnostici senza calibrazione: sui 5 giri veri nessuna curva persa su 157,
  differenza dalla calibrazione da fermi 0,1-1,8° rms, massimi entro 2,6°. Provata solo con iPhone sul manubrio.
- **Passi facoltativi** (`MountProbe`, `probeStep`, `applyProbe`): "inclina la moto a destra" (verso
  del rollio, ordine assi, asse "avanti" `fwdAdj` dall'asse di rotazione) e "gira il manubrio"
  (telefono sullo sterzo o no, verso dell'imbardata). L'esito va in `cal.probe` (anche nella diagnostica).
  «Moto ferma» per leggere l'inclinazione dalla gravità: nell'ultimo mezzo secondo il telefono ha ruotato
  meno di 2° (scostamento massimo dell'angolo integrato) e la rotazione filtrata (0,1 s) è sotto 6 °/s;
  un campione conta solo se la quiete dura altri 0,15 s, e il picco è la media del tratto fermo più
  inclinato (almeno 15 letture). Prima si guardava la singola lettura sotto 5 °/s: col motore acceso
  il giroscopio vibra (16/12 sera: 3,6 °/s di mediana, 14 al 90%) e il passo non trovava mai la moto
  ferma (picco 0°, 4 tentativi falliti).
- **Telefono sullo sterzo** (`cal.steer`): nei tornanti lenti si toglie l'inclinazione dovuta allo sterzo girato
  (sezione «Sterzo e moto» sotto). Decisione: il passo «gira il manubrio» (`cal.steerFrom = 'cal'` se il
  manubrio si è mosso) conta più delle rotazioni viste da fermi in marcia, che lo smentiscono solo con almeno
  12 rotazioni e mediana sotto 4°; senza il passo vale la **mediana** degli assi (oltre 8° = sterzo). Prima era
  la media pesata: 18/12 mattina 79 rotazioni da fermi, media 6,8° (→ «no»), mediana 9,1°, passo 20,3°.
  Distribuzione degli assi su 5 giri: mediana 29, 9, 10, 20, 16° (le rotazioni della moto spinta o girata a
  mano stanno attorno a 0°). Col verdetto giusto il giro del 18/12 mattina passa da 22,7/26,6° a 21,9/25,9°.
- **Calibrazione a passi separati** (dic. 2026, `js/views/record.js`): 1 moto ferma, 2 inclina a destra (col
  manubrio dritto), 3 gira il manubrio. Ogni passo mostra l'esito (✓/✗/–, con i gradi visti) e aspetta
  «Avanti», «Rifai» o «Salta»; «Via» salta i passi rimasti. L'elenco si ricostruisce dalla calibrazione
  salvata (`cal.probe.tries`), quindi l'esito resta visibile. Il passo del manubrio vale anche se
  l'inclinazione è saltata.
- Esiti dei passi sui giri veri: 16/12 sera inclinazione fallita 4 volte (vibrazioni, corretto); 17/12 (Peppe)
  2 fallite e poi 17,5°; 18/12 mattina 11,8° e sera 5,8° al primo colpo; manubrio sempre visto (asse 20-31°).
  I versi dei passi coincidono sempre con quelli che il giro impara da zero. L'avanti della moto dall'asse
  dell'inclinazione si discosta da quello imparato col GPS di 0,8°, 7,4° (18/12 mattina) e 1,3°: col telefono
  sullo sterzo dipende da quanto è dritto il manubrio, per questo il testo ora lo chiede.

## Sterzo e moto: perché il giroscopio non le separa

Col telefono sullo sterzo il giroscopio misura la rotazione della moto **più** quella del manubrio attorno
all'asse di sterzo. Sono assi diversi, ma l'asse di sterzo sta nel piano di simmetria della moto (su-avanti,
inclinato all'indietro di ~24°): la sua rotazione si vede come `cos 24° ≈ 0,91` d'imbardata più `sin 24° ≈
0,41` di rollio, e niente sull'asse laterale. Un giroscopio a tre assi vede quindi due numeri utili (rollio e
imbardata) per tre incognite (rollio, imbardata e sterzata): un colpo di sterzo è indistinguibile da un po' di
rollio più un po' d'imbardata. Serve un'altra informazione, e quella che si usa è la geometria: in curva
l'angolo di sterzo è δ ≈ passo · ω · cos φ / (v · cos ε) (`steerTilt`), da cui l'inclinazione del telefono
asin(sin ε · sin δ) ≈ 0,41·δ. È lo stesso errore visto dall'accelerometro (il telefono girato col manubrio è
inclinato verso l'interno), quindi una sola correzione copre entrambi. In marcia sopra 30-40 km/h δ è sotto
1-2° (< 1° di piega); conta nei tornanti lenti (20 km/h, R 12 m ≈ 3°), e lì si toglie. Le sterzate rapide
(controsterzo, oscillazioni del manubrio) restano come rumore del giroscopio sul rollio, che il filtro pesa
già con quello misurato. Le alternative (imbardata dalla rotta GPS a 1 Hz con ~1 s di ritardo, o un secondo
sensore sul telaio) non danno di più di quanto già fa la geometria.

## Caduta

`CRASH` in testa al file: urto > 3,5 g sopra 10 km/h, poi inclinazione > 60° per 3 s e fermi
(< 5 km/h per 5 s) entro 60 s; se si riparte oltre 15 km/h era una buca. Poi schermata con 30 s per
annullare e notifica (`notify`). Non ancora verificato su dati veri di caduta (vedi `docs/STATO.md`).

## Cosa si sa dai dati veri (giro del 16/12/2026, CBR 600RR, Quad Lock centrale, telefono quasi piano)

- Rumore vero ~10 volte quello del primo simulatore: giroscopio 7 °/s da fermi, 10 (15-50 km/h),
  11 (50-90), 18 (> 90); accelerometro 1,2-3 m/s² per asse. Si integra quasi come rumore bianco.
  Nel simulatore: opzione `vibe: 'real'` (giroscopio `7 + 0,1·kmh`, accelerometro `1,2 + 0,015·kmh`).
- Il GPS (1 Hz) sottostima la piega di ~5° in curva: **non si usa per la piega**.
- Il **massimo** di piega usciva più alto del vero (massimo di una stima rumorosa); la media no. Da dic. 2026
  il massimo è la **piega tenuta almeno 0,5 s** (`heldMax`, `HOLD_MS` in `js/track.js`): massimo del giro, picco
  di ogni curva, confronto fra giri. Nel simulatore con `vibe: 'real'` (288 curve, 5 tipi): l'errore della piega
  è ±2-4° e cambia lentamente (correlazione 0,6 a 1 s, 0,2-0,4 a 2 s), quindi una finestra corta lo filtra poco.
  Picco su 0,3 s: +1,5° medio (curve veloci e dolci a 110 km/h +3,3°); su 0,5 s: +0,8° (+2,5°), RMS 3,0° → 2,8°;
  su 1 s le rotonde scendono a −1,6°. Sui tre giri con diagnostica il massimo del giro cala di 0-1,5°
  (16/12 mattina 28,4/27,2 → 27,7/27,0; 16/12 sera 26,1/28,6 → 25,1/27,1; 17/12 29,4/27,1 → 28,1/26,5).
  L'eccesso che resta è l'errore della piega: si riduce solo migliorando la stima (prova
  «piega massima di curva» in `test/sim-recorder.mjs`).
- Limite noto: curva a 97 km/h (7:41) letta 14° contro ~5° di giroscopio e GPS: alta velocità + vibrazioni.
- Esito del filtro attuale sul giro vero: versi imparati a 2:38 / 2:52; differenza dal vivo-finale
  RMS 1,07°; rumore sui rettilinei ~3,2°; massimi 29,6° sx / 27,6° dx (dal vivo 28,8° / 28,3°;
  il proprietario aveva visto 31° e 28° in tangenziale).

## Come verificare una modifica

1. `npm test` → `test/sim-recorder.mjs` (229 controlli: Android/iPhone, supporti storti, sterzo,
   cadute, buche, diagnostica, vibrazioni vere, galleria con fix sbagliati, ritardo GPS, GPS assente,
   imbardata nel rollio, rollio 3D in pendenza, velocità e posizione a fine giro, quanto si sporge il pilota, pagina bloccata) + `test/track-tests.mjs` (116).
2. Ripasso del giro vero: scarica il file (admin → Diagnostica, o `./scripts/diag.sh <id>`), poi
   `node test/replay.mjs file.json.gz [--csv out.csv] [--da-zero]`. Stampa versi imparati, piega,
   quanto si sporge il pilota, urti, curve, passi di calibrazione e consumi.
3. Confronti di precisione su più semi: `test/sim-lib.mjs` (`makeRun({ vibe: 'real', ... })`).
4. Piega contro la fisica con le strade vere: `NODE_USE_ENV_PROXY=1 node test/valida-osm.mjs file.json.gz …`
   (raggio delle curve da OpenStreetMap, vedi "Rollio sporcato dall'imbardata").
5. Ricalcolare un giro già salvato con la fusione nuova: `node scripts/ricalcola.mjs file.json.gz --sql giro.sql`
   (copia prima in `ride_tracks_backup`, vedi `docs/OPERAZIONI.md`; va riassunto al proprietario).

## Trappole viste lavorando (fase 1, dic. 2026)

- Integrare l'accelerometro da solo per più di qualche secondo è inutile sul manubrio: in 20 s di galleria la
  velocità andava a 3,6 km/h. Per questo la velocità si tiene e se ne tiene l'incertezza.
- Un controllo stretto sulla velocità GPS (scartare se lontana dalla stima) scarta troppi fix buoni: la stima
  dell'accelerometro deriva. Restano solo regole fisiche (fix estrapolati, salti impossibili, ripresa).
- In node non c'è `localStorage`: calibrazione e ritardo GPS non passano tra un test e l'altro (voluto).
- `test/replay.mjs` non imposta `p0`: i tempi dei campioni seguono `Date.now()` come prima.
- Una prova con `vibe: 'real'` senza `probe` può non imparare il verso del rollio: usare `probe` come nei test esistenti.
- Le prove del simulatore condividono il generatore di numeri casuali: una prova senza `setSeed` cambia esito se
  se ne aggiunge una prima (è successo alla prova "solo GPS"). Ogni prova nuova con `setSeed`.
- Nell'e2e i sensori finti si fermano a pagina nascosta, come nei browser veri: altrimenti il registratore
  continua coi campioni senza GPS e l'interruzione non risulta.
