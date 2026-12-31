// Il copione del reel: che cosa c'è scritto e per quante battute. La musica comanda: ogni scena dura battute intere e ogni taglio cade su un colpo.
// Bianco = prima riga, giallo = seconda. Insieme fanno una frase intera, la stessa che direbbe chi va in moto (docs/DECISIONI.md): il genere è quello dei reel, le promesse no.
export const BPM = 97.5, B = 60 / BPM, BAR = 4 * B;
export const SCENE = [
  { id: 'gancio', bar: 1 },        // la moto addosso
  { id: 'misura', bar: 2 },        // schermo diviso: pilota e telefono
  { id: 'errore', bar: 1 },
  { id: 'auricolari', bar: 2 },
  { id: 'fantasma', bar: 2 },
  { id: 'replay', bar: 2 },        // la musica si svuota, il tempo si ferma
  { id: 'sporgi', bar: 1 },
  { id: 'gruppo', bar: 2 },        // schermo diviso
  { id: 'caduta', bar: 2 },
  { id: 'fine', bar: 2 },
];
export function tempi() { const scene = {}; let T = 0; for (const s of SCENE) { scene[s.id] = [T, T + s.bar * BAR]; T += s.bar * BAR; } return { scene, fine: T, B, BAR }; }

// Il ritmo: a ogni colpo della cassa la scena scatta e poi quasi si ferma, come nei reel del genere. T vero → { T: tempo della scena, v: quanto corre, e: colpo (1 → 0), buio, da: secondi dal colpo, k: quale colpo }
// Sui battiti interi il tempo della scena e quello vero coincidono: tagli e scritte restano dove sono. VUOTI: i due colpi in cui il brano tace prima di ripartire.
const VUOTI = [19, 59], FORTI = [20, 60], SCATTO = 0.78;
export const ritmo = { T: 0, vero: 0, v: 1, e: 0, buio: 0, da: 9, k: 0, f: 1 };
export function batti(T) {
  const k = Math.floor(T / B + 1e-4), p = Math.max(0, T / B - k), da = p * B, vuoto = VUOTI.includes(k), s = vuoto ? 0.96 : SCATTO, f = vuoto ? 0.25 : FORTI.includes(k) ? 1.5 : k % 4 ? 0.8 : 1;
  return Object.assign(ritmo, { vero: T, T: (k + p * (1 - s) + (1 - (1 - p) ** 3) * s) * B, v: 1 - s + 3 * (1 - p) ** 2 * s, e: f * Math.exp(-da / 0.13), buio: vuoto ? Math.min(1, da / 0.12) : 0, da, k, f });
}
