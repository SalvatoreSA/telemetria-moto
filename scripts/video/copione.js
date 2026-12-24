// Il copione: le battute, le scene, e i tempi che ne vengono. Le durate vere arrivano dalla voce (durate.json); senza, quelle stimate.
export const VOCI = {
  v0a: ['Quanto hai piegato, in questa curva?', 2.1], v0b: ['Sembravano trenta gradi.', 1.6], v0c: ['Erano quattordici.', 1.2], v0d: ['La piega non si indovina: si misura.', 2.6],
  v1: ['Piega usa il telefono sul manubrio, e il suo giroscopio.', 3.4],
  v2a: ['Sessanta letture al secondo.', 1.8], v2b: ['Si calibra da sola, mentre guidi.', 2.0], v2c: ['E ti dice anche di quanto può sbagliare.', 2.3],
  v3a: ['Sulla strada di sempre, il tuo giro migliore corre con te.', 3.3], v3b: ['E dopo ogni curva, nel casco, senti com\'è andata.', 2.8], v3c: ['Destra ventuno, a settanta all\'ora. Guadagni tre decimi.', 4.0],
  v4a: ['Quando ti fermi, lo rivedi in tre dimensioni.', 2.6], v4b: ['La strada è quella vera, con le sue pendenze.', 2.5], v4c: ['Fino a tre giri insieme.', 1.5], v4d: ['E con la tua moto.', 1.2],
  v5: ['Vedi perfino quanto ti sporgi.', 1.9],
  v6a: ['Ogni curva ha un voto, e c\'è scritto perché.', 2.6], v6b: ['Poi il coach sceglie una cosa sola da allenare,', 2.5], v6c: ['e giro dopo giro controlla se ci sei arrivato.', 2.6],
  v7a: ['Cerchi una strada? Ce ne sono quasi tremila, già scelte.', 3.4], v7b: ['O un anello, che parte da casa tua.', 2.1],
  v8a: ['In gruppo vi vedete sulla mappa, e vi parlate nel casco.', 3.1], v8b: ['Se uno cade, gli altri lo sanno.', 1.9], v8c: ['E da casa ti seguono con un link.', 1.9],
  v9: ['Di sette app che abbiamo confrontato, nessuna fa tutto questo. E Piega è gratis.', 4.8],
  v10a: ['Si apre nel browser, su iPhone e Android.', 2.7], v10b: ['La prossima curva, misurala.', 1.8],
};
// prima, fra, dopo: silenzi (s); min: durata minima della scena
export const SCENE = [
  { id: 'gancio', voci: ['v0a', 'v0b', 'v0c'], prima: 0.5, fra: 0.4, dopo: 0.7, min: 6.6 },
  { id: 'misura', voci: ['v0d'], prima: 0.5, dopo: 0.75, min: 4.2 },
  { id: 'casco', voci: ['v1'], prima: 0.35, dopo: 0.35, min: 4.2 },
  { id: 'cruscotto', voci: ['v2a', 'v2b', 'v2c'], prima: 0.35, fra: 0.4, dopo: 0.6 },
  { id: 'fantasma', voci: ['v3a', 'v3b', 'v3c'], prima: 0.35, fra: 0.35, dopo: 0.8 },
  { id: 'alto', voci: ['v4a', 'v4b'], prima: 0.4, fra: 0.35, dopo: 0.4 },
  { id: 'tre', voci: ['v4c'], prima: 0.3, dopo: 0.7, min: 3 },
  { id: 'moto', voci: ['v4d'], prima: 0.1, dopo: 1.1, min: 2.4 },
  { id: 'corpo', voci: ['v5'], prima: 0.3, dopo: 0.9, min: 3.3 },
  { id: 'voto', voci: ['v6a'], prima: 0.3, dopo: 0.7, min: 4.2 },
  { id: 'coach', voci: ['v6b', 'v6c'], prima: 0.3, fra: 0.3, dopo: 0.8 },
  { id: 'strade', voci: ['v7a'], prima: 0.3, dopo: 0.4 },
  { id: 'anello', voci: ['v7b'], prima: 0.25, dopo: 0.7, min: 3 },
  { id: 'gruppo', voci: ['v8a', 'v8b', 'v8c'], prima: 0.3, fra: 0.5, dopo: 0.7 },
  { id: 'altre', voci: ['v9'], prima: 0.3, dopo: 0.6, min: 5.6 },
  { id: 'fine', voci: ['v10a', 'v10b'], prima: 1.3, fra: 0.7, dopo: 2.4 },
];
export const BATTUTA = 0.6;       // 100 al minuto: le scene cominciano sul mezzo tempo
export function tempi(durate = {}) {
  const out = { scene: {}, voci: {} }; let T = 0;
  for (const s of SCENE) { const t0 = T; let t = T + (s.prima ?? 0.3); s.voci.forEach((v, k) => { const d = durate[v] || VOCI[v][1]; out.voci[v] = [t, t + d]; t += d + (k < s.voci.length - 1 ? s.fra ?? 0.3 : 0); }); t = Math.max(t + (s.dopo ?? 0.4), t0 + (s.min || 0)); T = Math.ceil(t / (BATTUTA / 2) - 1e-6) * BATTUTA / 2; out.scene[s.id] = [t0, T]; }
  out.fine = T; return out;
}
