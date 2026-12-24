---
name: diagnosi-giro
description: Analizza un giro vero di Piega dalla registrazione diagnostica e dice se le misure tornano, cosa non va e perché. Usala quando il proprietario dice «ho fatto un giro», «ti ho mandato la registrazione», «guarda i dati», «la piega è sbagliata», «segna troppo», «il cruscotto diceva 47°», «la velocità è sballata», «manca un pezzo di strada», «è partito l'allarme», quando chiede quanto è precisa la misura, prima e dopo ogni modifica a sensori, curve, voto o caduta, e per ricalcolare giri già salvati.
---

# Diagnosi di un giro vero

Piega promette di **misurare** la piega. Ogni volta che il proprietario torna da un giro la domanda è la stessa: ci si può fidare di quel numero? Si risponde coi dati, non a memoria.

## 1. Tutto in un comando

```
./scripts/diag.sh                 # elenco delle registrazioni
./scripts/diagnosi.sh [id]        # senza id: l'ultima di una persona vera
```

Fa tre cose: ripassa la registrazione nel registratore di oggi, la confronta col giro salvato, la confronta con la fisica (raggio delle curve da OpenStreetMap). I file finiscono in una
cartella temporanea. **Mai nel repository, che è pubblico**: dentro ci sono posizioni e orari di persone vere. Nemmeno in un artifact o in un esempio.

Se la registrazione non c'è: dal telefono, Impostazioni → Registrazioni diagnostiche → Invia. Senza registrazione si vede solo il giro salvato (`ride_tracks`): niente ripasso, e va detto.

## 2. Leggere il resoconto

Confronta con [valori-normali.md](valori-normali.md) (cinque giri veri). Nell'ordine, perché ogni passo spiega quelli dopo:

1. **Ripasso**: scarto piccolo = il codice di oggi rifà quello che si vedeva in sella. Se è grande, il codice è cambiato da allora: il cruscotto di quel giorno era un altro.
2. **Dati**: letture al secondo, buchi, precisione GPS, interruzioni. Un'interruzione è quasi sempre lo schermo spento o l'app in secondo piano (limite di iPhone).
3. **Appreso**: versi «DIVERSO», ordine degli assi non verificato, errore di montaggio grande.
4. **Guida**: massimo dal vivo contro fine giro. La differenza è rumore tolto dopo, non un errore della fine giro.
5. **Contro la fisica**: conta la **media** su tante curve, non la singola (la corsia sposta il raggio di metri).

| Sintomo | Guarda prima | Dove |
|---|---|---|
| Piega assurda in un punto solo | velocità GPS lì (galleria, primo fix dopo un buco) | `refineMotion`, `vSig` |
| Piega sempre più da un lato | errore di montaggio, calibrazione fatta con la moto non dritta | `mountOff`, `calibrate` |
| Troppa piega nelle rotonde | quota d'imbardata, rollio 3D | `solveLeak`, `LEAN3D` |
| Troppa nelle esse | altezza del telefono, finestre che mischiano destra e sinistra | `fitHeight`, `yawMeasure` |
| Troppa in piano ad alta velocità | vibrazioni: è un limite noto | `docs/STATO.md` |
| Zero o al contrario | versi non imparati, giro troppo corto | `SignLearner`, passi di calibrazione |
| Decine di blocchi nei sensori | la riga «passo dei blocchi» del ripasso: se cadono sempre alla stessa distanza è un lavoro fisso dell'app, non il telefono né la strada; si cerca chi gira a quel passo (`docs/SENSORI.md`, «La pagina che si blocca»). `late` = arrivate tardi ma buone, `lost_s` = perse davvero | `record.js`, `cockpit.js`, `awake.js` |
| Allarme partito per una buca | «Urti e cadute» | `CRASH` |
| Lo schermo si è spento, o il cruscotto diceva «può spegnersi» | riga «schermo» del ripasso (dalla v44): chi lo teneva acceso, blocco o video, quando ha smesso e perché; le interruzioni subito dopo | `js/awake.js` |
| «Quanto ti sporgi» non torna | tipo di moto nel garage (peso e gomme vengono da lì), errore di montaggio, curve sotto gli 8° escluse; conta la mediana, non una curva | `js/body.js`, `bodyAngle` |

`campioni.csv` ha un valore ogni decimo: per capire **quando** nasce l'errore si guarda il minuto prima, non solo il picco.

## 3. Se cambi il codice

- `docs/SENSORI.md` prima: molte idee ovvie sono già state provate e scartate, col motivo.
- **Mai tarare su un giro solo.** Tabella prima/dopo su **tutte** le registrazioni vere (`./scripts/diag.sh`) e sul simulatore con `vibe: 'real'`. Se migliora un giro e peggiora la media, non è un miglioramento.
- Niente soglie legate al telefono o alla moto: si imparano dai dati (regola del progetto).
- Una prova nuova in `test/sim-recorder.mjs` che fallisce col codice di prima, con `setSeed`.

## 4. Ricalcolare i giri salvati

`node scripts/ricalcola.mjs <file> --sql giro.sql` mostra cosa cambia (scrive l'SQL solo se il file l'ha mandato il proprietario del giro: il contenuto lo decide chi lo carica, quindi non va mai messo in un comando o in una query a mano); l'SQL fa prima la copia in `ride_tracks_backup` e si applica col comando «SQL molto lungo» di `docs/OPERAZIONI.md`. Poi si apre il giro nell'app
e si riassume al proprietario **quali numeri sono cambiati e di quanto**: un suo massimo può scendere, e deve sapere perché.

## 5. Come dirlo

Prima il numero, poi il margine, poi la causa. Distingui sempre misurato, calcolato e supposto. Esempio:

> Il 47° era sbagliato: in quella rotonda eri fra 29 e 33°. All'uscita della galleria il GPS ha dato 97 km/h, tu andavi a circa 40, e il cruscotto ci è cascato. Nel giro salvato adesso leggi 29,4°.

Se i dati non bastano per decidere, si dice, e si dice quale registrazione servirebbe. Niente complimenti e niente prediche sulla velocità.
