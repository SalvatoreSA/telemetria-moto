// Il copione: che cosa c'è scritto, quando e per quanto. Una frase per scena, detta come la direbbe chi va in moto: niente slogan, niente domande, niente promesse.
// Niente voce: quelle sintetiche il proprietario le ha bocciate. Se un giorno c'è una voce vera, un file per battuta in <lavoro>/voce/ e le durate in durate.json: scene e musica si adattano.
export const VOCI = {
  v0a: ['Piega è un\'app che misura quanto pieghi in curva.', 4.2], v0c: ['14°, la piega massima di questa curva.', 1.6],
  v2a: ['Fissi il telefono al manubrio e parti.', 2.5], v2b: ['Si calibra da sola nei primi rettilinei.', 2.9], v2c: ['Il margine d\'errore sulla piega è di circa 3 gradi.', 2.3],
  v3a: ['Su una strada già fatta corri contro il tuo giro migliore.', 2.6], v3b: ['Il numero verde sono i secondi di vantaggio.', 2.0], v3c: ['Dopo la curva puoi sentire negli auricolari: «Destra 21, a 70 all\'ora. Guadagni 3 decimi.»', 4.6],
  v4a: ['A fine giro lo rivedi in 3D.', 1.9], v4b: ['Curve e salite sono quelle della mappa.', 1.8], v0d: ['Puoi fermarti in una curva e girarci intorno.', 3.4], v4c: ['Puoi confrontarlo con altri due giri, tuoi o di un amico.', 3.3],
  v5: ['Stima anche di quanto ti sporgi.', 3.4],
  v6a: ['Ogni curva prende un voto, con il motivo.', 4.8], v6b: ['Il coach ti dà un esercizio alla volta.', 2.6], v6c: ['Curve in cui correggi la linea: dal 46% all\'11% in cinque giri.', 3.2],
  v7a: ['2.936 strade con tante curve, in Italia e in Corsica. Può anche prepararti un giro ad anello, da 80 a 300 km.', 3.7],
  v8a: ['In gruppo vedi gli altri sulla mappa e puoi parlarci.', 3.6], v8b: ['Se riconosce una caduta avvisa il gruppo, con la posizione. Non chiama i soccorsi.', 3.2], v8c: ['Chi è a casa può seguirti da un link.', 2.7],
  v10a: ['È gratis e si apre dal browser, su iPhone e Android.', 4.6],
};
// quando, nella ripresa dell'apertura, il telefono è in vista e quando la moto si raddrizza (s): le riprese sono già rallentate su questi istanti
export const AGGANCIO = { telefono: 2.58, numero: 4.98 };
// prima, fra, dopo: tempo senza scritte nuove (s); min: durata minima della scena
export const SCENE = [
  { id: 'gancio', voci: ['v0a', 'v0c'], prima: 0.3, fra: 0.48, dopo: 0.3, min: 6.9 },
  { id: 'cruscotto', voci: ['v2a', 'v2b', 'v2c'], prima: 0.3, fra: 0.3, dopo: 0.1, min: 8.7 },
  { id: 'fantasma', voci: ['v3a', 'v3b', 'v3c'], prima: 0.25, fra: 0.3, dopo: 0.2, min: 10.5 },
  { id: 'alto', voci: ['v4a', 'v4b'], prima: 1.5, fra: 0.1, dopo: 0.3, min: 5.4 },
  { id: 'misura', voci: ['v0d'], prima: 0.25, dopo: 0.2, min: 3.9 },
  { id: 'tre', voci: ['v4c'], prima: 0.1, dopo: 0.2, min: 3.6 },
  { id: 'corpo', voci: ['v5'], prima: 0.1, dopo: 0.1, min: 3.6 },
  { id: 'voto', voci: ['v6a'], prima: 0.1, dopo: 0.2, min: 5.1 },
  { id: 'coach', voci: ['v6b', 'v6c'], prima: 0.1, fra: 0.2, dopo: 0.4, min: 6.6 },
  { id: 'strade', voci: ['v7a'], prima: 1.5, dopo: 0.2, min: 5.4 },
  { id: 'gruppo', voci: ['v8a', 'v8b', 'v8c'], prima: 0.25, fra: 0.3, dopo: 0.1, min: 10.2 },
  { id: 'fine', voci: ['v10a'], prima: 1.3, dopo: 0.4, min: 6.3 },
];
export const BATTUTA = 0.6;       // 100 al minuto: le scene cominciano sul mezzo tempo
export function tempi(durate = {}) {
  const out = { scene: {}, voci: {} }; let T = 0;
  for (const s of SCENE) { const t0 = T; let t = T + (s.prima ?? 0.3); s.voci.forEach((v, k) => { const d = durate[v] || VOCI[v][1]; out.voci[v] = [t, t + d]; t += d + (k < s.voci.length - 1 ? s.fra ?? 0.3 : 0); }); t = Math.max(t + (s.dopo ?? 0.4), t0 + (s.min || 0)); T = Math.ceil((t - 1e-6) / (BATTUTA / 2)) * (BATTUTA / 2); out.scene[s.id] = [t0, T]; }
  out.fine = T; out.aggancio = AGGANCIO; return out;
}
