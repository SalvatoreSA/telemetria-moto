// Quote del terreno da riquadri "Terrarium" (rosso, verde e blu = metri): Mapterhorn, altrimenti i riquadri
// pubblici su AWS. Servono al profilo delle strade belle e al rilievo del replay 3D. Senza rete: null.
import { lonToX, latToY } from './mvt.js';

const SOURCES = [
  { url: (z, x, y) => `https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`, max: 12 },
  { url: (z, x, y) => `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${z}/${x}/${y}.png`, max: 14 },
];
export const TERRAIN_CREDIT = 'Mapterhorn';
const memo = new Map();
async function load(z, x, y) {
  for (const s of SOURCES) {
    if (z > s.max) continue;
    try {
      const r = await fetch(s.url(z, x, y), { signal: AbortSignal.timeout(9000) });
      if (!r.ok) continue;
      // colori così come sono: con la gestione del colore o l'alfa premoltiplicato le quote cambierebbero
      const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const n = bmp.width, cv = document.createElement('canvas'); cv.width = cv.height = n;
      const c = cv.getContext('2d', { willReadFrequently: true }); c.drawImage(bmp, 0, 0); bmp.close?.();
      const d = c.getImageData(0, 0, n, n).data, h = new Float32Array(n * n);
      for (let i = 0; i < h.length; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
      return { n, h };
    } catch {}
  }
  return null;
}
// Un riquadro di quote { n: lato in punti, h } oppure null; in memoria gli ultimi 24.
export function terrainTile(z, x, y) {
  const k = `${z}/${x}/${y}`;
  if (!memo.has(k)) { const q = load(z, x, y); memo.set(k, q); q.then(t => { if (!t) memo.delete(k); }); if (memo.size > 24) memo.delete(memo.keys().next().value); }
  return memo.get(k);
}
// Funzione quota(lat, lon) su una zona: scarica i riquadri necessari (al massimo max) e poi risponde subito.
export async function terrainFor(box, { z = 12, max = 12 } = {}) {
  let x0, x1, y0, y1;
  for (;; z--) {
    x0 = Math.floor(lonToX(box[1], z)); x1 = Math.floor(lonToX(box[3], z)); y0 = Math.floor(latToY(box[2], z)); y1 = Math.floor(latToY(box[0], z));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= max || z <= 6) break;
  }
  const T = new Map(), jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push(terrainTile(z, x, y).then(t => { if (t) T.set(x + '/' + y, t); }));
  await Promise.all(jobs);
  if (!T.size) return null;
  // quota nel punto intero (px, py) della griglia mondiale di riquadri, anche a cavallo di due (che possono venire da
  // servizi diversi e avere lati diversi: 512 punti Mapterhorn, 256 AWS)
  const at = (gx, gy, n) => { const tx = Math.floor(gx / n), ty = Math.floor(gy / n), t = T.get(tx + '/' + ty); if (!t) return NaN; const k = t.n / n; return t.h[Math.floor((gy - ty * n + 0.5) * k) * t.n + Math.floor((gx - tx * n + 0.5) * k)]; };
  const n = Math.max(...[...T.values()].map(t => t.n));
  const fn = (lat, lon) => {
    const X = lonToX(lon, z) * n - 0.5, Y = latToY(lat, z) * n - 0.5, i = Math.floor(X), j = Math.floor(Y), fx = X - i, fy = Y - j;
    const a = at(i, j, n), b = at(i + 1, j, n), c = at(i, j + 1, n), d = at(i + 1, j + 1, n), v = [a, b, c, d].filter(isFinite);
    if (!v.length) return null;
    if (v.length < 4) return v.reduce((p, q) => p + q, 0) / v.length;
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  };
  fn.z = z; fn.res = 40075016.7 * Math.cos((box[0] + box[2]) / 2 * Math.PI / 180) / (2 ** z * n);
  return fn;
}
