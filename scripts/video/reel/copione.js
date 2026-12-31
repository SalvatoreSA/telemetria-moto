// Il copione del reel: che cosa c'è scritto e per quante battute. La musica comanda: ogni scena dura battute intere e ogni taglio cade su un colpo.
// Bianco = prima riga, giallo = seconda. Insieme fanno una frase intera, la stessa che direbbe chi va in moto (docs/DECISIONI.md): il genere è quello dei reel, le promesse no.
export const BPM = 97.5, B = 60 / BPM, BAR = 4 * B;
export const SCENE = [
  { id: 'gancio', bar: 1 },        // la moto addosso
  { id: 'vero', bar: 2 },          // riprese vere: la strada, poi il telefono sul manubrio con l'app accesa
  { id: 'calibra', bar: 1 },       // ripresa vera e cruscotto
  { id: 'misura', bar: 2 },        // schermo diviso: pilota e telefono
  { id: 'errore', bar: 1 },
  { id: 'auricolari', bar: 2, vuoto: 3 },
  { id: 'fantasma', bar: 2 },
  { id: 'distacco', bar: 2 },      // ripresa vera e cruscotto col fantasma
  { id: 'replay', bar: 2 },
  { id: 'tre', bar: 1 },
  { id: 'sporgi', bar: 1 },
  { id: 'voto', bar: 2, vuoto: 3 },     // si arriva al distributore, poi la pagina del giro
  { id: 'coach', bar: 1 },
  { id: 'strade', bar: 2 },        // quattro riprese vere e la mappa che si riempie
  { id: 'anello', bar: 1 },
  { id: 'gruppo', bar: 2 },        // schermo diviso: il compagno davvero, poi in 3D
  { id: 'link', bar: 1 },          // ripresa vera, di notte
  { id: 'altro', bar: 2 },         // una funzione ogni due colpi
  { id: 'caduta', bar: 2, vuoto: 7 },
  { id: 'fine', bar: 2 },
];
export function tempi() { const scene = {}; let T = 0; for (const s of SCENE) { scene[s.id] = [T, T + s.bar * BAR]; T += s.bar * BAR; } return { scene, fine: T, B, BAR }; }

// Il ritmo: a ogni colpo della cassa la scena scatta e poi quasi si ferma, come nei reel del genere. T vero → { T: tempo della scena, v: quanto corre, e: colpo (1 → 0), buio, da: secondi dal colpo, k: quale colpo }
// Sui battiti interi il tempo della scena e quello vero coincidono: tagli e scritte restano dove sono. VUOTI: i colpi in cui il brano tace prima di ripartire (vuoto, nelle scene: quale colpo della scena); la musica si monta di conseguenza (brano.py).
const VUOTI = [], SCATTO = 0.78; { let k = 0; for (const s of SCENE) { if (s.vuoto != null) VUOTI.push(k + s.vuoto); k += s.bar * 4; } } const FORTI = VUOTI.map(k => k + 1);
export const ritmo = { T: 0, vero: 0, v: 1, e: 0, buio: 0, da: 9, k: 0, f: 1 };
export function batti(T) {
  const k = Math.floor(T / B + 1e-4), p = Math.max(0, T / B - k), da = p * B, vuoto = VUOTI.includes(k), s = vuoto ? 0.96 : SCATTO, f = vuoto ? 0.25 : FORTI.includes(k) ? 1.5 : k % 4 ? 0.8 : 1;
  return Object.assign(ritmo, { vero: T, T: (k + p * (1 - s) + (1 - (1 - p) ** 3) * s) * B, v: 1 - s + 3 * (1 - p) ** 2 * s, e: f * Math.exp(-da / 0.13), buio: vuoto ? Math.min(1, da / 0.12) : 0, da, k, f });
}
