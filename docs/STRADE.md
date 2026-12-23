# Strade: catalogo, percorsi e forma vera nel replay

Tutto quello che riguarda le strade usa dati aperti (OpenStreetMap), senza chiavi e senza un servizio di
percorsi esterno: i conti si fanno prima (catalogo) o sul telefono (percorsi, aggancio della traccia).

| Cosa | File | Da dove vengono i dati |
|---|---|---|
| Catalogo delle strade belle | `scripts/strade.mjs` → `data/strade/`, letto da `js/roads.js` | riquadri OpenFreeMap z12, quote Terrain Tiles |
| Luoghi per «Da dove parti» | `data/strade/luoghi.json`, `js/places.js` | gli stessi riquadri |
| Giro ad anello e collegamenti | `js/roads.js` (`loops`, `linkLoop`), `js/roadnet.js` | riquadri OpenFreeMap z12 |
| Percorso da seguire sul cruscotto | `js/route.js`, `js/views/start.js`, `js/views/record.js` | una strada, un anello o un giro |
| Strade percorse da un giro | `roadsOf` in `js/roads.js`, tabella `road_rides` | catalogo + traccia |
| Forma vera nel replay 3D | `js/roadfit.js`, `js/world3d.js`, `js/terrain.js` | riquadri OpenFreeMap z14, rilievo Mapterhorn |

## Il catalogo (`data/strade/`)

2.936 tratti pieni di curve: Italia, Corsica e i passi subito oltre il confine. 204 file, 3 MB in tutto; il
telefono scarica l'indice e solo le celle che guarda (cache `piega-strade-1` del service worker).

- `indice.json`: una riga per strada (`campi` dice l'ordine), **in ordine di bellezza**: id, sigla, passo, da, a,
  posizione, km, curve, tornanti, gradi di curva al km, punti 1-100, quota minima e massima, salita, discesa, riquadro.
- `<lat·2>_<lon·2>.json`: le linee (`js/polyline.js`) delle strade di quella cella da mezzo grado.
- `luoghi.json`: 20.000 città, paesi e passi, cercabili anche senza rete.

Come si fa un tratto (`scripts/strade.mjs`):
1. pezzi di strada asfaltata, da statale a provinciale, dai riquadri vettoriali;
2. catene continue: a ogni incrocio si accoppiano i pezzi che proseguono più dritti;
3. un campione ogni 10 m con il raggio di curva. Un grado di rotazione vale 1 con raggio fra 40 e 150 m, meno se la
   curva è larghissima o è un angolo da incrocio; quasi niente dentro i paesi e poco in galleria;
4. i tratti dove i gradi «buoni» sono almeno 190 al km (115 vicino a un passo sopra gli 800 m), da 3 a 28 km, con
   almeno 6 curve. Una **curva** gira almeno 25° con raggio sotto 250 m; un **tornante** almeno 130° con raggio sotto 45 m;
5. punteggio: curve al km, scorrevolezza, tipo di strada, passo e dislivello (in pianura conta meno: le «curve» sono
   rotonde e angoli fra i campi). Dove ci sono poche strade belle entrano le migliori della zona;
6. nome del passo o dei paesi ai due capi, quote e dislivello con soglia di 15 m.

Il punteggio è calcolato dalla **forma**: non dice niente dell'asfalto e del traffico. Quelli li dicono i piloti
(`road_reviews`) e chi ci è passato (`road_rides`).

**Rifarlo**: `NODE_USE_ENV_PROXY=1 node --max-old-space-size=12000 scripts/strade.mjs cartella-di-lavoro` (la prima
volta scarica circa 300 MB nella cartella). Poi vanno cambiati `CATALOG_V` in `js/roads.js` (i giri si ricontrollano
da soli) e `ROADS` in `sw.js`. L'id di una strada viene dal suo punto di mezzo: se la strada cambia poco resta uguale. Ogni
giudizio salva anche nome e posizione della strada, così si può riattaccare se l'id cambia.

## Giro ad anello e percorsi

- `loops`: ricerca a fascio di una-quattro strade belle che stanno nei km chiesti, coi collegamenti stimati in linea
  d'aria × 1,55. `linkLoop` li sostituisce con le strade vere: scarica i riquadri z12, ne fa un grafo (`RoadNet`) e cerca il
  percorso; le autostrade pesano 2,6 volte e le provinciali 1. Se un collegamento non si trova resta in linea d'aria e la
  distanza è scritta come stima.
- Al navigatore (Google Maps, Mappe di Apple, Waze) vanno ingresso e uscita di ogni strada: in mezzo può scegliere altro.
- `js/route.js` tiene un percorso alla volta sul telefono (scade dopo 7 giorni). Sul cruscotto è una linea con «mancano X km» e, se
  si esce, da che parte sta. **Nessuna indicazione di svolta** (scelta: `docs/DECISIONI.md`).

## Forma vera della strada nel replay 3D

Il GPS sbaglia di qualche metro e taglia i tornanti; la mappa no. `js/roadfit.js` aggancia la traccia alle strade
con un Viterbi (distanza, direzione, metri percorsi contro metri di strada) e la moto corre sulla strada disegnata alla
velocità misurata, al centro della sua corsia. Dove nessuna strada torna (piazzali, sterrati non mappati) resta il GPS.

`js/world3d.js` disegna il **foglio di misura** a tratti di 2,5 km attorno alla moto: la strada percorsa con la sua larghezza, le altre strade appena
accennate, l'acqua, il rilievo a curve di livello. Tutto è in metri (1 unità = 1 metro), moto e pilota compresi. Senza rete: traccia del GPS su un foglio liscio.

- **Vero** (dai dati): forma e posizione della strada, incroci, acqua, quote, nomi di paesi e cime, piega, velocità e G.
- **Stimato**: di quanto si sporge il pilota (`docs/SENSORI.md`).
- **Disegno nostro**: larghezza dell'asfalto (tipica per tipo di strada: la mappa quasi mai la dice), posizione nella corsia, il gesto con cui il pilota
  arriva a sporgersi di quei centimetri. Lo dice anche l'app, sotto i comandi.
- **La scala si legge**: quadretti da 1 e 10 m sulla carta, tacche ogni 10 m sul bordo della strada, chilometri scritti a terra, righello nella mappa piccola. Sui muri una riga a ogni metro.
- **Il terreno accanto alla strada** (`ground` e `nearRoad`): il rilievo ha un punto ogni 13 m e taglia la strada, quindi vicino all'asfalto si corregge come si fa
  in cantiere, scavo e riporto. Ogni strada lo tiene a filo per 5 m e poi lo lascia tornare al suo posto lungo una scarpata sempre più ripida; dove due bracci di
  tornante si contendono lo stesso punto vince quello sotto, e quello sopra sta sul suo muro. La distanza si misura dalla strada, non dal punto più vicino della traccia.

### Perché non ci sono più case, alberi e cielo (dicembre 2026)

Al proprietario strada e pilota non sembravano in scala e l'insieme era fuori dallo stile dell'app. Le misure della moto e della strada erano giuste; tre cose le facevano
sembrare sbagliate, e sono state tolte:
- **l'obiettivo largo** (62°): da due metri gonfia la moto e allarga la strada. Ora è lungo (30° o meno; largo solo dal casco) e la telecamera sta più lontana;
- **le case**: per il 94-99% la mappa non ne dà l'altezza (76% su un passo alpino) e la fonte mette 5 m a tutte, quindi un palazzo di sei piani veniva alto come una villetta;
- **alberi, cielo e sole**: disegni nostri, che facevano sembrare finto anche quello che è misurato.

### Quanto è preciso (misurato il 23/12/2026 su sei giri veri)

- Il 96-100% della strada è agganciato alla mappa; la metà dei punti si sposta di 4-8 m rispetto al GPS, il 95% di meno di 11-18 m.
- Le moto sono in scala: 2,07-2,42 m di lunghezza; il pilota è alto 1,78 m in piedi.
- La larghezza della strada è quella tipica del suo tipo (comunale 5,4 m, provinciale 6,2-7, statale 7,5, autostrada 11 per carreggiata): su una singola strada può essere
  sbagliata di un metro o due.

Il lavoro è diviso in pezzi, al massimo uno per fotogramma: altrimenti il replay scatta quando entra un tratto nuovo.

## Attribuzione (obbligatoria)

«© OpenStreetMap, OpenFreeMap © OpenMapTiles, Mapterhorn»: nel replay, nel video della curva, sulla mappa di Esplora
e sotto i percorsi. OpenStreetMap è in licenza ODbL: il catalogo è un'opera derivata, la fonte è scritta in ogni file.
