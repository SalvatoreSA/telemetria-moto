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
