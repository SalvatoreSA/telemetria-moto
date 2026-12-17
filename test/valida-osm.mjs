// Verifica della piega con dati esterni: il raggio delle curve dalla geometria delle strade di
// OpenStreetMap, la velocità dal giro, la piega che la fisica richiede.
//   NODE_USE_ENV_PROXY=1 node test/valida-osm.mjs diag1.json.gz [diag2…] [--cache cartella]
// Per ogni curva stretta (oltre 50° d'imbardata, sopra 15 km/h, GPS non stimato) cerca la strada
// percorsa in OSM (api.openstreetmap.org, riquadri di 0,005° tenuti in cache), stima il raggio
// dai nodi della strada vicini al percorso (cerchio ai minimi quadrati, scarto < 1,5 m) e confronta,
// nella metà centrale della curva, la piega rifinita con:
//   fis0 = atan(v² / (g·R))                       piega dell'insieme moto + pilota, gomme sottili
//   fis  = fis0 + asin(t·sin fis0 / (h − t))       con la sezione della gomma (Cossalter, Motorcycle
//                                                  Dynamics): t = 0,08 m raggio della sezione, h = 0,55 m baricentro
// La piega della moto sta di solito tra le due (la formula di base sottostima la piega vera: SAE
// 2015-01-1422). Il raggio è quello della mezzeria: la corsia vera può cambiarlo di qualche metro,
// quindi conta la media su molte curve, non la singola curva.
// Variante "senza": la stessa fine giro senza togliere la quota d'imbardata (vedi refineLean).
// NOYAW=1: senza la piega dalla rotazione in curva (YAWLEAN in recorder.js), per confrontare.
// NOMOTION=1: senza la rifinitura di velocità e posizione a fine giro (MOTION in recorder.js).
// NO3D=1: col rollio di prima, senza la verticale vera (LEAN3D in recorder.js).
import fs from 'node:fs';
import os from 'node:os';
import { readDiag, replay } from './replay.mjs';
import { finishSamples, YAWLEAN, MOTION } from '../js/recorder.js';
if (process.env.NOYAW) YAWLEAN.minRate = 1e9;
if (process.env.NOMOTION) MOTION.on = false;

const G = 9.81, RAD = Math.PI / 180, TS = 0.005;
const args = process.argv.slice(2), ci = args.indexOf('--cache');
const CACHE = ci >= 0 ? args[ci + 1] : `${os.tmpdir()}/piega-osm`;
const files = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--cache');
if (!files.length) { console.log('uso: NODE_USE_ENV_PROXY=1 node test/valida-osm.mjs registrazione.json.gz [altre…] [--cache cartella]'); process.exit(1); }
fs.mkdirSync(CACHE, { recursive: true });
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const rms = a => Math.sqrt(mean(a.map(x => x * x)));

function fitCircle(P) {   // cerchio ai minimi quadrati (Kåsa)
  const n = P.length, mx = mean(P.map(p => p[0])), my = mean(P.map(p => p[1]));
  let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (const [x, y] of P) { const u = x - mx, v = y - my; suu += u * u; svv += v * v; suv += u * v; suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u; }
  const a = (suuu + suvv) / 2, b = (svvv + svuu) / 2, det = suu * svv - suv * suv;
  const uc = (a * svv - b * suv) / det, vc = (b * suu - a * suv) / det;
  const c = { cx: uc + mx, cy: vc + my, r: Math.sqrt(uc * uc + vc * vc + (suu + svv) / n) };
  c.rms = rms(P.map(([x, y]) => Math.hypot(x - c.cx, y - c.cy) - c.r));
  return c;
}
const tiles = new Map();
async function tile(ix, iy) {
  const k = `${ix}_${iy}`; if (tiles.has(k)) return tiles.get(k);
  const cf = `${CACHE}/${k}.json`;
  let j = fs.existsSync(cf) ? JSON.parse(fs.readFileSync(cf)) : null;
  const url = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${ix * TS},${iy * TS},${(ix + 1) * TS},${(iy + 1) * TS}`;
  // l'API limita le richieste ravvicinate (429): pause crescenti
  for (let t = 0; !j && t < 6; t++) {
    await new Promise(r => setTimeout(r, 3000 * (t + 1)));
    const r = await fetch(url, { headers: { 'User-Agent': 'piega-validazione/1.0' } });
    if (r.ok) { j = await r.json(); fs.writeFileSync(cf, JSON.stringify(j)); }
  }
  const N = new Map(), W = [];
  if (j) {
    for (const e of j.elements) if (e.type === 'node') N.set(e.id, e);
    for (const e of j.elements) if (e.type === 'way' && /motorway|trunk|primary|secondary|tertiary|unclassified|residential|_link/.test(e.tags?.highway || '')) W.push(e);
  }
  const o = { N, W }; tiles.set(k, o); return o;
}
async function roads(pts, xy) {
  const need = new Set(pts.map(p => `${Math.floor(p.lo / TS)}_${Math.floor(p.la / TS)}`)), ways = new Map();
  for (const k of need) {
    const T = await tile(...k.split('_').map(Number));
    for (const w of T.W) {
      const L = ways.get(w.id)?.L || [];
      for (const id of w.nodes) { const n = T.N.get(id); if (n) L.push(xy(n.lat, n.lon)); }
      ways.set(w.id, { L, name: w.tags.name || w.tags.highway });
    }
  }
  return ways;
}

const rows = [];
for (const f of files) {
  const res = replay(readDiag(f), { keepRaw: true });
  const leak = res.quality.leak?.used ?? 0, { samples: RAW, state } = res.raw;
  const fin = res.samples, senza = finishSamples(structuredClone(RAW), { ...state, leak: 0, solve: false });
  let i = 0;
  while (i < fin.length) {
    if (!(fin[i].s > 15 && Math.abs(fin[i].w ?? 0) > 6)) { i++; continue; }
    const sg = Math.sign(fin[i].w); let j = i, ang = 0;
    while (j + 1 < fin.length && fin[j + 1].s > 12 && Math.sign(fin[j + 1].w ?? 0) === sg && Math.abs(fin[j + 1].w) > 3 && fin[j + 1].t - fin[i].t < 30000) { ang += fin[j + 1].w * (fin[j + 1].t - fin[j].t) / 1000; j++; }
    const seg = fin.slice(i, j + 1);
    const t0 = fin[i].t, t1 = fin[j].t;
    i = j + 1;
    if (!(Math.abs(ang) > 50) || seg.some(p => p.ng) || !seg.every(p => (p.q ?? 5) < 12)) continue;
    const a = t0 + (t1 - t0) * 0.25, b = t0 + (t1 - t0) * 0.75, sel = S => S.filter(p => p.t >= a && p.t <= b);
    const st = sel(fin), la0 = mean(st.map(p => p.la)), lo0 = mean(st.map(p => p.lo)), kx = 111320 * Math.cos(la0 * RAD);
    const xy = (la, lo) => [(lo - lo0) * kx, (la - la0) * 111320], P = st.map(p => xy(p.la, p.lo));
    // la strada percorsa: quella con più nodi entro 12 m dal percorso, e a non più di 15 m (mediana)
    let best = null;
    for (const w of (await roads(st, xy)).values()) {
      const near = w.L.filter(([x, y]) => Math.min(...P.map(([u, v]) => Math.hypot(x - u, y - v))) < 12);
      if (near.length < 5) continue;
      const dd = P.map(([u, v]) => Math.min(...w.L.map(([x, y]) => Math.hypot(x - u, y - v)))).sort((x, y) => x - y);
      const md = dd[dd.length >> 1];
      if (!best || near.length > best.near.length || md < best.md) best = { w, near, md };
    }
    if (!best || best.md > 15) continue;
    const c = fitCircle(best.near);
    // sotto 12 m: rotatorie piccole, dove il nodo della strada non è il percorso fatto
    if (!(c.r >= 12 && c.r < 250 && c.rms < 1.5)) continue;
    const phys = t => mean(st.map(p => { const f0 = Math.atan((p.s / 3.6) ** 2 / (G * c.r)); return (f0 + (t ? Math.asin(t * Math.sin(f0) / (0.55 - t)) : 0)) / RAD; }));
    const lm = S => mean(sel(S).map(p => Math.abs(p.l)));
    rows.push({ giro: res.meta.id.slice(0, 8), t: Math.round(t0 / 1000), strada: best.w.name.slice(0, 24), imbardata: Math.round(ang), R: Math.round(c.r),
      kmh: Math.round(mean(st.map(p => p.s))), fis0: +phys(0).toFixed(1), fis: +phys(0.08).toFixed(1),
      piega: +lm(fin).toFixed(1), senza: +lm(senza).toFixed(1), quota: leak });
  }
}
console.table(rows);
if (rows.length) {
  console.log(`\n${rows.length} curve. Piega misurata meno fisica (media ± rms):`);
  for (const [k, l] of [['piega', 'con la quota del giro'], ['senza', 'senza quota']])
    for (const ref of ['fis0', 'fis']) { const d = rows.map(r => r[k] - r[ref]); console.log(`  ${l.padEnd(22)} vs ${ref.padEnd(4)} ${mean(d).toFixed(2)}° ± ${rms(d).toFixed(2)}°`); }
  const big = rows.filter(r => Math.abs(r.imbardata) > 150);
  if (big.length) console.log(`  curve oltre 150° (${big.length}): con la quota ${mean(big.map(r => r.piega - r.fis)).toFixed(2)}°, senza ${mean(big.map(r => r.senza - r.fis)).toFixed(2)}° (vs fis)`);
}
