// I giri del video, tutti su strade vere e tutti simulati. Muraglione: il giro di oggi e il suo fantasma. Stelvio: tre giri affiancati.
import { loadRoads, roadLine } from '../js/roads.js'; import { giro, doppio } from './giro.js'; import { curves, cumulative } from '../js/track.js'; import { Ghost, ghostRef } from '../js/ghost.js';
const linea = async id => { const { byId } = await loadRoads(); return roadLine(byId.get(id)); };
export async function muraglione() { const L = await linea('2yd0mm'), oggi = giro(L, { lat: 0.86, top: 86, gas: 0.36, brake: 0.47 }), ieri = giro(L, { lat: 0.775, top: 80, gas: 0.31, brake: 0.42 }); return { L, oggi, ieri, cv: curves(oggi) }; }
export async function stelvio() { const L = await linea('3tbj6e'); return { L, a: giro(L, { lat: 0.8, top: 70 }), b: giro(L, { lat: 0.74, top: 66, gas: 0.3 }), c: giro(L, { lat: 0.7, top: 64, gas: 0.28 }) }; }
// Lago di Valvestino, piano: la compagnia delle riprese vere (stesse pieghe, stesse velocità). c è la curva dell'aggancio: 14° a destra, poi si apre il gas.
export async function lago() { const L = await linea('3jp65o'), S = giro(L, { lat: 0.262, top: 80, gas: 0.62, brake: 0.4, rev: true }), cv = curves(S), c = cv.find(c => c.dir > 0 && S[c.apex].t > 556000); return { L, S, cv, c }; }
// Il cruscotto delle riprese vere sulla riva: tre momenti dello stesso giro, uno per inquadratura (durate in s). La strada sulla mappa è quella del lago; velocità e piega sono quelle
// che si vedono nel pezzo (tachimetro della moto; inclinazione misurata dalla strada che scorre). Restituisce anche l'istante in cui comincia ogni inquadratura.
export async function riva(durate) {
  const { S } = await lago(), T = S.map(p => p.t), P = 9, out = [], inizi = []; let t0 = 0;
  const M = [{ da: 128.4, v: u => 64 + 11 * u, l: u => 9.5 + 3 * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.1)) }, { da: 509, v: u => 61 + 7 * u, l: u => 1.6 * Math.sin(u * 5) + 0.6 }, { da: 596.9, v: u => 78 + 5 * u, l: u => 8 + 5 * Math.sin(Math.PI * Math.min(1, u + 0.12)) }];
  M.forEach((m, k) => { const n = Math.round((P + durate[k] + 0.4) * 10); inizi.push((t0 + P * 10) * 100); for (let i = 0; i < n; i++) { const w = i / 10 - P, u = Math.max(0, w) / durate[k], q = (m.da + w * 0.8) * 1000, j = Math.max(0, T.findIndex(x => x > q) - 1), f = (q - T[j]) / 100, mix = c => S[j][c] + (S[j + 1][c] - S[j][c]) * f, at = x => m.v(Math.max(0, x)), pre = w < 0 ? 0.5 + 0.5 * Math.exp(w) : 1, l = (w < -3 && k === 0 ? -11 * Math.sin(Math.PI * Math.min(1, (w + P) / 5.5)) : m.l(u) * pre) + 0.35 * Math.sin(w * 4.1 + k) + 0.2 * Math.sin(w * 7.7), s = at(u) + 0.3 * Math.sin(w * 2.3); out.push({ t: (t0 + i) * 100, la: mix('la'), lo: mix('lo'), s, l, k: l, b: 0, w: 0, gx: Math.tan(l * Math.PI / 180), gy: (at(u + 0.05) - at(u - 0.05)) / (0.1 * durate[k]) / 3.6 / 9.81 + 0.02 * Math.sin(w * 5), al: 450 }); } t0 += n; });
  return { S: out, inizi };
}
// lo stato del fantasma a ogni campione del giro, come lo calcola l'app dal vivo
export function fantasma(oggi, ieri, da = 0) {
  const g = new Ghost(); g.add(ghostRef({ id: 'x', title: 'Il tuo migliore', samples: ieri })); const out = []; let h = 0;
  for (let i = 0; i < oggi.length; i++) { if (i < da) { out.push({ on: false, gap: 0, searching: true, h: 0 }); continue; } const p = oggi[i], q = oggi[Math.max(0, i - 5)]; if (i > 4) h = Math.atan2((p.lo - q.lo) * Math.cos(p.la * Math.PI / 180), p.la - q.la) * 180 / Math.PI; const s = g.update(p, i > 4 ? (h + 360) % 360 : null); out.push({ ...s, next: s.next && { ...s.next }, result: s.result && { ...s.result }, h: (h + 360) % 360 }); }
  return out;
}
