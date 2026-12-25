// Il copione: che cosa si sente, che cosa c'è scritto, quando e per quanto. Una frase per volta, detta come la direbbe chi va in moto: niente slogan, niente domande, niente promesse.
// La voce l'ha scelta il proprietario sui provini (docs/DECISIONI.md): «giovanni» di Pocket TTS. La registra voce.py, un file per battuta in <lavoro>/voce/ e le durate in durate.json: scene e musica si adattano.
// Qui le parole sono scritte come si dicono (numeri in lettere, «tre dì», «àifon»); quello che si legge nel video sta in palco.js e palco2.js e deve dire la stessa cosa. Il numero è la durata di riserva.
export const VOCI = {
  v0a: ['Piega è un\'app che misura quanto pieghi in curva.', 3.0], v0c: ['Qui sono quattordici gradi.', 1.6],
  v2a: ['Fissi il telefono al manubrio e parti:', 2.1], v2b: ['si calibra da sola, nei primi rettilinei.', 2.4], v2c: ['Sulla piega può sbagliare di circa tre gradi.', 2.5],
  v3a: ['Se una strada l\'hai già fatta, corri contro il tuo giro migliore.', 3.4], v3b: ['In verde vedi di quanto sei avanti.', 2.0], v3d: ['E se hai gli auricolari, dopo la curva ti dice com\'è andata.', 3.2],
  v3c: ['Destra ventuno, a settanta all\'ora. Guadagni tre decimi.', 3.6],
  v4a: ['A casa il giro te lo riguardi in tre dì,', 2.2], v4b: ['con le curve e le salite vere.', 1.7], v0d: ['Ti fermi in una curva e ci giri intorno.', 2.2], v4c: ['Puoi metterlo accanto ad altri due giri, anche di un amico.', 3.2], v5: ['E stima anche di quanto ti sporgi.', 2.0],
  v6a: ['Ogni curva prende un voto, e ti dice perché.', 2.8], v6b: ['Poi il coach ti dà un esercizio alla volta.', 2.4], v6c: ['Per esempio: scegli l\'angolo mentre scendi, e tienilo finché non vedi l\'uscita.', 4.4],
  v7a: ['Se non sai dove andare, ci sono quasi tremila strade piene di curve, in Italia e in Corsica.', 5.0], v7b: ['O ti prepara lei un giro ad anello.', 2.2],
  v8a: ['In gruppo vi vedete sulla mappa, e vi parlate.', 2.6], v8b: ['Se riconosce una caduta, avvisa il gruppo e manda la posizione.', 3.2], v8d: ['I soccorsi però non li chiama.', 1.7], v8c: ['E chi è a casa ti segue da un link.', 2.2],
  v10a: ['È gratis, e si apre dal browser, su àifon e Android.', 3.8],
};
// che cosa si registra in un fiato solo: a paragrafi interi il tono è quello di uno che parla, frase per frase è quello di un annuncio
export const PARAGRAFI = { apre: ['v0a', 'v0c'], parti: ['v2a', 'v2b', 'v2c'], fantasma: ['v3a', 'v3b', 'v3d'], casco: ['v3c'], casa: ['v4a', 'v4b', 'v0d', 'v4c', 'v5'], coach: ['v6a', 'v6b', 'v6c'], strade: ['v7a', 'v7b'], gruppo: ['v8a', 'v8b', 'v8d', 'v8c'], fine: ['v10a'] };
// quando, nella ripresa dell'apertura, il telefono è in vista e quando la moto si raddrizza (s): le riprese sono già rallentate su questi istanti
export const AGGANCIO = { telefono: 2.58, numero: 4.98 };
// prima, dopo: silenzio in testa e in coda alla scena (s); fra due battute la pausa è quella della registrazione, se non è scritta in fra; a: istante fisso nella scena; min: durata minima
export const SCENE = [
  { id: 'gancio', voci: ['v0a', 'v0c'], prima: 0.3, a: { v0c: AGGANCIO.numero }, dopo: 0.2, min: 6.9 },
  { id: 'cruscotto', voci: ['v2a', 'v2b', 'v2c'], prima: 0.25, fra: { v2c: 0.3 }, dopo: 0.25 },
  { id: 'fantasma', voci: ['v3a', 'v3b', 'v3d', 'v3c'], prima: 0.25, dopo: 0.3 },
  { id: 'alto', voci: ['v4a', 'v4b'], prima: 1.0, dopo: 0.15, min: 5.1 },
  { id: 'misura', voci: ['v0d'], prima: 0.15, dopo: 0.2, min: 3.6 },
  { id: 'tre', voci: ['v4c'], prima: 0.1, dopo: 0.15, min: 3.6 },
  { id: 'corpo', voci: ['v5'], prima: 0.1, dopo: 0.3, min: 3.3 },
  { id: 'voto', voci: ['v6a'], prima: 0.15, dopo: 0.3, min: 4.8 },
  { id: 'coach', voci: ['v6b', 'v6c'], prima: 0.1, dopo: 0.4, min: 6.6 },
  { id: 'strade', voci: ['v7a', 'v7b'], prima: 0.45, dopo: 0.3, min: 6.6 },
  { id: 'gruppo', voci: ['v8a', 'v8b', 'v8d', 'v8c'], prima: 0.25, fra: { v8b: 0.3, v8d: 0.25 }, dopo: 0.3 },
  { id: 'fine', voci: ['v10a'], prima: 1.2, dopo: 1.2, min: 6.3 },
];
export const BATTUTA = 0.6;       // 100 al minuto: le scene cominciano sul mezzo tempo
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export function tempi(durate = {}) {
  const out = { scene: {}, voci: {} }; let T = 0;
  for (const s of SCENE) {
    const t0 = T; let t = T + (s.prima ?? 0.3);
    s.voci.forEach((v, k) => { if (k) t += s.fra?.[v] ?? clamp(durate.fra?.[v] ?? 0.3, 0.15, 0.6); if (s.a?.[v] != null) t = Math.max(t, t0 + s.a[v]); const d = durate[v] || VOCI[v][1]; out.voci[v] = [t, t + d]; t += d; });
    t = Math.max(t + (s.dopo ?? 0.4), t0 + (s.min || 0)); T = Math.ceil((t - 1e-6) / (BATTUTA / 2)) * (BATTUTA / 2); out.scene[s.id] = [t0, T];
  }
  out.fine = T; out.aggancio = AGGANCIO; return out;
}
