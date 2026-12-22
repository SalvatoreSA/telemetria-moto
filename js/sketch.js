// Traccia leggera di un giro, per disegnarne tanti insieme su una mappa: la linea semplificata (circa
// 15 m di scarto) e, per ogni pezzo, la piega più forte. Sta nella riga del giro (rides.sketch), così
// Esplora e «Le mie strade» non devono scaricare le tracce intere. Modulo puro.
// Formato: "1 <linea compatta> <un carattere per pezzo>"; il carattere vale la piega a passi di 2°
// (negativa a sinistra), "!" = pezzo da non disegnare (registrazione interrotta).
import { curves, dist } from './track.js';
import { rideScore } from './score.js';
import { encodeLine, decodeLine, simplify } from './polyline.js';

const C0 = 72;                                   // carattere della piega zero
const chr = l => String.fromCharCode(C0 + Math.max(-30, Math.min(30, Math.round(l / 2))));

export function makeSketch(samples, tol = 15) {
  if (samples.length < 2) return null;
  // indice del campione di ogni vertice: la semplificazione tiene gli stessi oggetti
  let pts = []; const at = new Map();
  let last = null;
  samples.forEach((p, i) => {
    if (last && dist(last[0], last[1], p.la, p.lo) < 4 && i < samples.length - 1) return;
    const q = [p.la, p.lo]; at.set(q, i); pts.push(q); last = q;
  });
  if (pts.length < 2) return null;
  let line = simplify(pts, tol);
  for (let t = tol * 2; line.length > 9000; t *= 2) line = simplify(pts, t);
  let s = '';
  for (let k = 1; k < line.length; k++) {
    const a = at.get(line[k - 1]), b = at.get(line[k]); let m = 0, gap = false;
    for (let i = a; i <= b; i++) { const p = samples[i]; if (p.s > 10 && Math.abs(p.l) > Math.abs(m)) m = p.l; if (i > a && p.t - samples[i - 1].t > 10000 && dist(samples[i - 1].la, samples[i - 1].lo, p.la, p.lo) > 150) gap = true; }
    s += gap ? '!' : chr(m);
  }
  return `1 ${encodeLine(line)} ${s}`;
}
// → { pts: [[lat, lon]…], lean: [gradi per pezzo, null = interrotto] } oppure null
export function readSketch(str) {
  const p = String(str || '').split(' ');
  if (p[0] !== '1' || p.length < 3) return null;
  const pts = decodeLine(p[1]); if (pts.length < 2) return null;
  return { pts, lean: Array.from(p[2], c => (c === '!' ? null : (c.charCodeAt(0) - C0) * 2)) };
}
const median = a => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : null; };
// Ciò che si salva nella riga del giro oltre ai massimi (stats): curve, voto, piega tipica, traccia leggera.
export function rideSummary(samples) {
  const cv = curves(samples), sc = rideScore(samples, cv), typ = median(cv.map(c => c.lean));
  return { curves: cv.length, score: sc.n >= 3 ? Math.round(sc.avg * 10) / 10 : null, lean_typ: typ == null ? null : Math.round(typ * 10) / 10, sketch: makeSketch(samples) };
}
