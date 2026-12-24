// I giri del video, tutti su strade vere e tutti simulati. Muraglione: il giro di oggi e il suo fantasma. Stelvio: tre giri affiancati.
import { loadRoads, roadLine } from '../js/roads.js'; import { giro, doppio } from './giro.js'; import { curves, cumulative } from '../js/track.js'; import { Ghost, ghostRef } from '../js/ghost.js';
const linea = async id => { const { byId } = await loadRoads(); return roadLine(byId.get(id)); };
export async function muraglione() { const L = await linea('2yd0mm'), oggi = giro(L, { lat: 0.86, top: 86, gas: 0.36, brake: 0.47 }), ieri = giro(L, { lat: 0.775, top: 80, gas: 0.31, brake: 0.42 }); return { L, oggi, ieri, cv: curves(oggi) }; }
export async function stelvio() { const L = await linea('3tbj6e'); return { L, a: giro(L, { lat: 0.8, top: 70 }), b: giro(L, { lat: 0.74, top: 66, gas: 0.3 }), c: giro(L, { lat: 0.7, top: 64, gas: 0.28 }) }; }
// lo stato del fantasma a ogni campione del giro, come lo calcola l'app dal vivo
export function fantasma(oggi, ieri, da = 0) {
  const g = new Ghost(); g.add(ghostRef({ id: 'x', title: 'Il tuo migliore', samples: ieri })); const out = []; let h = 0;
  for (let i = 0; i < oggi.length; i++) { if (i < da) { out.push({ on: false, gap: 0, searching: true, h: 0 }); continue; } const p = oggi[i], q = oggi[Math.max(0, i - 5)]; if (i > 4) h = Math.atan2((p.lo - q.lo) * Math.cos(p.la * Math.PI / 180), p.la - q.la) * 180 / Math.PI; const s = g.update(p, i > 4 ? (h + 360) % 360 : null); out.push({ ...s, next: s.next && { ...s.next }, result: s.result && { ...s.result }, h: (h + 360) % 360 }); }
  return out;
}
