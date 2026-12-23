// Catalogo delle strade belle: cerca i tratti pieni di curve di tutta Italia (più Corsica e i passi subito
// oltre il confine) nei dati di OpenStreetMap e scrive i file statici in data/strade/.
// Uso: NODE_USE_ENV_PROXY=1 node --max-old-space-size=12000 scripts/strade.mjs cartella-di-lavoro
// I riquadri (circa 300 MB) restano nella cartella di lavoro: rifarlo costa solo quelli mancanti (~1 minuto).
// Metodo, in breve (dettagli in docs/STRADE.md): pezzi di strada → catene continue → un campione ogni 10 m
// con raggio di curva, abitato e gallerie → tratti con tante curve buone → nome, estremi, quota.
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { decodeTile, lonToX, latToY, xToLon, yToLat, TILES } from '../js/mvt.js';
import { encodeLine, simplify } from '../js/polyline.js';
import { pngTerrain } from './terreno.mjs';

const DIR = process.argv[2];
if (!DIR) { console.error('Uso: node scripts/strade.mjs cartella-di-lavoro'); process.exit(1); }
const OUT = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'data', 'strade');
const Z = 12, E = 4096, RAD = Math.PI / 180, WORLD = 40075016.7;

// zona coperta (lon, lat): Italia con i passi di confine, Sicilia, Sardegna, Corsica
const AREA = [
  [[7.0, 43.5], [6.5, 43.7], [6.3, 44.2], [6.3, 45.3], [6.6, 45.9], [6.9, 46.15], [7.6, 46.3], [8.0, 46.75], [8.9, 46.95], [9.6, 46.9], [10.0, 47.15], [10.8, 47.3], [12.0, 47.25], [13.0, 47.2], [13.9, 46.8], [14.0, 46.2], [13.9, 45.75], [14.0, 45.4], [13.55, 45.4], [13.1, 45.55], [12.7, 45.3], [12.7, 44.9], [12.6, 44.1], [13.7, 43.7], [14.2, 42.65], [15.0, 42.2], [16.3, 42.0], [16.35, 41.6], [17.2, 41.2], [18.2, 40.7], [18.7, 40.1], [18.3, 39.7], [17.8, 39.9], [17.1, 40.2], [17.1, 39.6], [17.4, 39.0], [16.8, 38.3], [16.2, 37.8], [15.5, 37.8], [15.5, 38.2], [15.7, 38.6], [15.9, 39.2], [15.5, 39.85], [14.8, 40.1], [14.1, 40.45], [13.7, 40.8], [12.9, 41.15], [12.1, 41.6], [11.0, 42.3], [10.3, 42.6], [10.0, 42.7], [10.0, 43.9], [9.0, 44.2], [8.3, 43.8], [7.5, 43.6]],
  [[12.3, 37.4], [12.3, 38.3], [13.5, 38.35], [15.75, 38.35], [15.4, 36.55], [14.3, 36.6]],
  [[8.05, 38.75], [8.05, 41.4], [9.9, 41.4], [9.9, 38.75]],
  [[8.45, 41.3], [8.45, 43.1], [9.65, 43.1], [9.65, 41.3]]];
const inPoly = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
const inArea = (lon, lat) => AREA.some(P => inPoly(P, lon, lat));

// ------------------------------------------------------------ riquadri
let URLT = null;
async function get(z, x, y) {
  const d = path.join(DIR, 't' + z), f = path.join(d, `${x}_${y}.pbf`);
  if (!fs.existsSync(f)) {
    fs.mkdirSync(d, { recursive: true });
    URLT ||= (await (await fetch(TILES)).json()).tiles[0];
    for (let k = 0; ; k++) {
      try {
        const r = await fetch(URLT.replace('{z}', z).replace('{x}', x).replace('{y}', y));
        if (!r.ok && r.status !== 404 && r.status !== 204) throw new Error('riquadro ' + r.status);
        fs.writeFileSync(f, r.ok ? Buffer.from(await r.arrayBuffer()) : Buffer.alloc(0)); break;
      } catch (e) { if (k >= 4) throw e; await new Promise(s => setTimeout(s, 1000 * 2 ** k)); }
    }
  }
  let b = fs.readFileSync(f);
  if (b[0] === 0x1f && b[1] === 0x8b) b = gunzipSync(b);
  return new Uint8Array(b);
}
async function pool(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; await fn(list[k], k); } })); }
const log = (...a) => console.log(`[${(performance.now() / 1000).toFixed(0)}s]`, ...a);

// ------------------------------------------------------------ 1. pezzi di strada (coordinate: 1/4096 di riquadro)
const CLS = { trunk: 0, primary: 1, secondary: 2, tertiary: 3 };
const pieces = [];            // { c, tun, one, p: [x, y, …] }
const ORX = Math.floor(lonToX(6, Z)) * E, ORY = Math.floor(latToY(47.6, Z)) * E;   // angolo da cui si contano le celle
const urban = [];             // contorni delle aree abitate: { id dell'area, riquadro, p: x, y, x, y… }
const urbanGrid = new Map(); let nUrban = 0;
const mPerU = Y => WORLD * Math.cos(yToLat(Y / E, Z) * RAD) / (2 ** Z * E);
// metri di strade minori per cella di circa 200 m: dove sono fitte è abitato
const CELL = 112, CW = 5400, CH = 6600, minorLen = new Float32Array(CW * CH);
const ck = (x, y) => Math.floor((x - ORX) / CELL) * CH + Math.floor((y - ORY) / CELL);

// ritaglio al bordo del riquadro: le linee escono di poco, il pezzo oltre è già nel riquadro accanto
function clip(g, put) {
  let cur = [];
  const cut = (x0, y0, x1, y1) => { // intervallo di t dentro [0, E]²
    let a = 0, b = 1; const dx = x1 - x0, dy = y1 - y0;
    for (const [p, q] of [[-dx, x0], [dx, E - x0], [-dy, y0], [dy, E - y0]]) { if (!p) { if (q < 0) return null; continue; } const r = q / p; if (p < 0) { if (r > b) return null; if (r > a) a = r; } else { if (r < a) return null; if (r < b) b = r; } }
    return [a, b];
  };
  const end = () => { if (cur.length >= 4) put(cur); cur = []; };
  for (let i = 0; i + 3 < g.length; i += 2) {
    const x0 = g[i], y0 = g[i + 1], x1 = g[i + 2], y1 = g[i + 3], t = cut(x0, y0, x1, y1);
    if (!t || t[1] <= t[0]) { end(); continue; }
    if (t[0] > 0 || !cur.length) { end(); cur.push(x0 + (x1 - x0) * t[0], y0 + (y1 - y0) * t[0]); }
    cur.push(x0 + (x1 - x0) * t[1], y0 + (y1 - y0) * t[1]);
    if (t[1] < 1) end();
  }
  end();
}
// sigle delle strade (SS 65, SP 116…) per cella di circa 45 m: un numero solo (cella e sigla), poi in ordine
const NC = 24, REFS = 131072, refId = new Map(), refs = [];
let names = new Float64Array(1 << 22), nNames = 0;
const nk = (x, y) => Math.floor((x - ORX) / NC) * 40000 + Math.floor((y - ORY) / NC);
function addName(k, id) { const v = k * REFS + id; if (nNames && names[nNames - 1] === v) return; if (nNames === names.length) { const b = new Float64Array(names.length * 2); b.set(names); names = b; } names[nNames++] = v; }
function namesAt(k, seen) { let a = 0, b = nNames; const v = k * REFS; while (a < b) { const m = (a + b) >> 1; if (names[m] < v) a = m + 1; else b = m; } while (a < nNames && names[a] < v + REFS) seen.add(refs[names[a++] - v]); }
const places = [];            // paesi, per dire da dove a dove va un tratto
const peaks = [];             // passi e selle
const PLACE = { city: 0, town: 1, village: 2, hamlet: 3 };
const PASS = /^(passo|colle|colla|valico|forcella|sella|bocca|bocchetta|foce|forca|croce|giogo|varco|culmine|portella|genna|arcu|col|pass|joch|piano|foppa)\b/i;
// nome in italiano se c'è; dei nomi doppi («Jouf de Pordoi - Passo Pordoi») resta la parte italiana
function clean(p) {
  let n = p['name:it'] || p.name; const a = n.split(/\s+[-–/]\s+|\s*\/\s*/);
  if (a.length > 1) n = a.find(q => PASS.test(q)) || a[0];
  n = n.replace(/\s*\(.*?\)\s*/g, ' ').replace(/,?\s*\d[\d.]*\s*m\.?$/i, '').trim();
  return n && n[0].toUpperCase() + n.slice(1);
}

async function read(tx, ty) {
  const L = decodeTile(await get(Z, tx, ty), ['transportation', 'transportation_name', 'landuse', 'place', 'mountain_peak']);
  const X0 = tx * E, Y0 = ty * E, first = pieces.length;
  // il passo si raggiunge in moto? (una strada asfaltata del riquadro a meno di circa 150 m)
  const reached = (x, y) => { for (let k = first; k < pieces.length; k++) { const p = pieces[k].p; for (let i = 0; i + 3 < p.length; i += 2) { const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - p[i]) * dx + (y - p[i + 1]) * dy) / l)) : 0; if (Math.hypot(p[i] + dx * t - x, p[i + 1] + dy * t - y) < 90) return true; } } return false; };
  for (const f of L.transportation?.feats || []) {
    if (f.type !== 2 || f.p.access === 'no' || f.p.access === 'private' || f.p.ramp) continue;
    // comunali asfaltate: diversi passi alpini lo sono (Sampeyre, Vivione); valgono meno, vedi CLASSF
    const c = f.p.class === 'minor' && f.p.surface === 'paved' ? 4 : CLS[f.p.class];
    if (c == null || c === 4) {
      if (f.p.class === 'minor') for (const g of f.g) clip(g, q => { const k = mPerU(Y0 + q[1]); for (let i = 2; i < q.length; i += 2) { const d = Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]) * k, m = Math.max(1, Math.round(d / 100)); for (let j = 0; j < m; j++) { const t = (j + 0.5) / m, kk = ck(X0 + q[i - 2] + (q[i] - q[i - 2]) * t, Y0 + q[i - 1] + (q[i + 1] - q[i - 1]) * t); minorLen[kk] += d / m; } } });
      if (c == null) continue;
    }
    if (f.p.surface === 'unpaved') continue;
    for (const g of f.g) clip(g, q => { for (let i = 0; i < q.length; i += 2) { q[i] += X0; q[i + 1] += Y0; } pieces.push({ c, tun: f.p.brunnel === 'tunnel', one: !!f.p.oneway, p: q }); });
  }
  for (const f of L.landuse?.feats || []) {
    if (f.type !== 3 || !['residential', 'suburb', 'quarter', 'neighbourhood', 'commercial', 'industrial', 'retail'].includes(f.p.class)) continue;
    nUrban++;
    for (const g of f.g) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const p = new Float64Array(g.length);
      for (let i = 0; i < g.length; i += 2) { const x = p[i] = g[i] + X0, y = p[i + 1] = g[i + 1] + Y0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const r = { id: nUrban, x0, y0, x1, y1, p };
      for (let x = Math.floor(x0 / 256); x <= x1 / 256; x++) for (let y = Math.floor(y0 / 256); y <= y1 / 256; y++) { const k = x * 4e6 + y; if (!urbanGrid.has(k)) urbanGrid.set(k, []); urbanGrid.get(k).push(r); }
    }
  }
  for (const f of L.transportation_name?.feats || []) {
    const ref = (f.p.ref || '').split(';')[0].trim();
    if (f.type !== 2 || CLS[f.p.class] == null || !ref) continue;
    let id = refId.get(ref); if (id == null) { refId.set(ref, id = refs.length); refs.push(ref); }
    for (const g of f.g) for (let i = 2; i < g.length; i += 2) {
      const d = Math.hypot(g[i] - g[i - 2], g[i + 1] - g[i - 1]), m = Math.max(1, Math.ceil(d / 16));
      for (let j = 0; j <= m; j++) addName(nk(X0 + g[i - 2] + (g[i] - g[i - 2]) * j / m, Y0 + g[i - 1] + (g[i + 1] - g[i - 1]) * j / m), id);
    }
  }
  for (const f of L.place?.feats || []) if (PLACE[f.p.class] != null && f.p.name) for (const g of f.g) if (g[0] >= 0 && g[0] <= E && g[1] >= 0 && g[1] <= E) places.push({ x: g[0] + X0, y: g[1] + Y0, n: clean(f.p), k: PLACE[f.p.class] });
  for (const f of L.mountain_peak?.feats || []) { const n = f.p.name && clean(f.p); if (n && (f.p.class === 'saddle' || PASS.test(n))) for (const g of f.g) if (g[0] >= 0 && g[0] <= E && g[1] >= 0 && g[1] <= E) peaks.push({ x: g[0] + X0, y: g[1] + Y0, n, e: +f.p.ele || 0, s: f.p.class === 'saddle', road: reached(g[0] + X0, g[1] + Y0) }); }
}
const isUrban = (x, y) => {
  let m = 0; const k = ck(x, y);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) m += minorLen[k + i * CH + j] || 0;
  if (m > 4200) return true;    // oltre 11 km di stradine per km²
  let id = -1, inside = false;
  for (const r of urbanGrid.get(Math.floor(x / 256) * 4e6 + Math.floor(y / 256)) || []) {
    if (r.id !== id) { if (inside) return true; id = r.id; inside = false; }
    if (x < r.x0 || x > r.x1 || y < r.y0 || y > r.y1) continue;
    const p = r.p; let c = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
    if (c) inside = !inside;          // un buco dentro l'area la toglie
  }
  return inside;
};

// ------------------------------------------------------------ 2. catene: strade continue
// A ogni nodo si accoppiano i pezzi che proseguono più dritti (stessa classe preferita).
function chains() {
  const n = pieces.length, link = new Int32Array(n * 2).fill(-1);     // capo 2i (inizio) o 2i+1 (fine) → capo del pezzo dopo
  const ends = new Float64Array(n * 4);
  for (let i = 0; i < n; i++) { const p = pieces[i].p; ends.set([p[0], p[1], p[p.length - 2], p[p.length - 1]], i * 4); }
  // direzione d'uscita dal capo (guardando fuori dal pezzo), su circa 25 m
  const dir = h => {
    const p = pieces[h >> 1].p, fin = h & 1, m = p.length / 2;
    const at = k => (fin ? [p[2 * (m - 1 - k)], p[2 * (m - 1 - k) + 1]] : [p[2 * k], p[2 * k + 1]]);
    const [x0, y0] = at(0); let q = at(1);
    for (let k = 1; k < m; k++) { q = at(k); if (Math.hypot(q[0] - x0, q[1] - y0) > 14) break; }
    return Math.atan2(y0 - q[1], x0 - q[0]);
  };
  const grid = new Map(), G = 8, gk = (x, y) => Math.floor(x / G) * 4e7 + Math.floor(y / G);
  for (let h = 0; h < 2 * n; h++) { const k = gk(ends[h * 2], ends[h * 2 + 1]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(h); }
  const border = v => { const r = v - Math.round(v / E) * E; return Math.abs(r) < 0.01; };
  const near = (h, R) => {
    const x = ends[h * 2], y = ends[h * 2 + 1], out = [], w = Math.ceil(R / G), cx = Math.floor(x / G), cy = Math.floor(y / G);
    for (let i = -w; i <= w; i++) for (let j = -w; j <= w; j++) for (const o of grid.get((cx + i) * 4e7 + cy + j) || []) if (o >> 1 !== h >> 1) { const d = Math.hypot(ends[o * 2] - x, ends[o * 2 + 1] - y); if (d <= R) out.push([o, d]); }
    return out;
  };
  const turn = (a, b) => { let d = Math.abs(dir(a) - dir(b) - Math.PI) % (2 * Math.PI); if (d > Math.PI) d = 2 * Math.PI - d; return d / RAD; };
  // prima i nodi veri e i tagli sul bordo dei riquadri, poi le rotonde (capi vicini e allineati)
  for (const [free, R] of [[false, 6], [true, 40]]) {
    const cand = [];
    for (let h = 0; h < 2 * n; h++) {
      if (link[h] >= 0) continue;
      const bx = border(ends[h * 2]) || border(ends[h * 2 + 1]);
      for (const [o, d] of near(h, free ? R : bx ? R : 1.5)) {
        if (o < h || link[o] >= 0) continue;
        const t = turn(h, o), dc = Math.abs(pieces[h >> 1].c - pieces[o >> 1].c);
        if (t > (free ? 45 : 75) || (free && dc > 1)) continue;
        // la catena non torna sui suoi passi: il pezzo in mezzo deve essere davanti
        cand.push([t + d * (free ? 1.5 : 3) + dc * 25, h, o]);
      }
    }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, a, b] of cand) if (link[a] < 0 && link[b] < 0) { link[a] = b; link[b] = a; }
  }
  const seen = new Uint8Array(n), out = [];
  for (let i = 0; i < n; i++) {
    if (seen[i]) continue;
    // si risale fino all'inizio, poi si percorre
    let h = 2 * i, k = 0;
    while (link[h] >= 0 && (link[h] >> 1) !== i && k++ < 1e5) h = link[h] ^ 1;
    const list = [];
    for (;;) {
      const p = h >> 1; if (seen[p]) break;
      seen[p] = 1; list.push(h);                 // si entra dal capo h e si esce dall'altro
      const q = link[h ^ 1]; if (q < 0) break;
      h = q;
    }
    out.push(list);
  }
  return out;
}

// ------------------------------------------------------------ 3. un campione ogni 10 m
const STEP = 10;
function sample(chain) {
  const X = [], Y = [], C = [], T = [], O = [];
  let acc = 0, lx = null, ly = null;
  for (const h of chain) {
    const pc = pieces[h >> 1], p = pc.p, m = p.length / 2;
    for (let k = 0; k < m; k++) {
      const q = h & 1 ? m - 1 - k : k, x = p[2 * q], y = p[2 * q + 1];
      if (lx == null) { X.push(x); Y.push(y); C.push(pc.c); T.push(pc.tun); O.push(pc.one); lx = x; ly = y; continue; }
      const s = mPerU(y), L = Math.hypot(x - lx, y - ly) * s;
      if (!L) continue;
      let d = STEP - acc;
      while (d <= L) { X.push(lx + (x - lx) * d / L); Y.push(ly + (y - ly) * d / L); C.push(pc.c); T.push(pc.tun); O.push(pc.one); d += STEP; }
      acc = L - (d - STEP); lx = x; ly = y;
    }
  }
  return { X, Y, C, T, O, n: X.length };
}
// quanto vale un grado di rotazione secondo il raggio: niente per le pieghe larghe, poco per gli angoli
// stretti da incrocio, pieno fra 30 e 150 m
const worth = R => R < 9 ? 0.25 : R < 28 ? 0.25 + (R - 9) / 19 * 0.65 : R < 40 ? 0.9 + (R - 28) / 120 : R < 150 ? 1 : R < 320 ? 1 - (R - 150) / 170 * 0.75 : R < 600 ? 0.25 * (600 - R) / 280 : 0;

function measure(s) {
  const { X, Y, n } = s, kM = mPerU(Y[n >> 1]);
  // direzione su ±20 m, poi rotazione per campione lisciata su 5 (la linea ha vertici ogni 20-50 m)
  const h = new Float64Array(n), k = new Float64Array(n), sm = new Float64Array(n);
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2); h[i] = Math.atan2(X[b] - X[a], Y[a] - Y[b]); }
  for (let i = 1; i < n; i++) { let d = h[i] - h[i - 1]; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; k[i] = d / RAD; }
  for (let i = 0; i < n; i++) { let t = 0, c = 0; for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) { t += k[j]; c++; } sm[i] = t / c; }
  s.k = sm; s.v = new Float64Array(n); s.u = new Uint8Array(n);
  for (let i = 0; i < n; i += 5) { const u = isUrban(X[i], Y[i]); for (let j = i; j < Math.min(n, i + 5); j++) s.u[j] = u ? 1 : 0; }
  for (let i = 0; i < n; i++) { const a = Math.abs(sm[i]); s.v[i] = a < 0.8 ? 0 : a * worth(STEP / (a * RAD)) * (s.u[i] ? 0.15 : 1) * (s.T[i] ? 0.3 : 1); }
  s.kM = kM;
  return s;
}
// curve: rotazioni di almeno 25° nello stesso verso con raggio sotto 250 m
function bends(s, a, b) {
  let n = 0, hair = 0, flow = 0, tot = 0;
  for (let i = a; i <= b;) {
    if (Math.abs(s.k[i]) < 2.3) { i++; continue; }
    const g = Math.sign(s.k[i]); let t = 0, j = i;
    while (j <= b && Math.sign(s.k[j]) === g && Math.abs(s.k[j]) >= 1.6) t += Math.abs(s.k[j++]);
    const len = Math.max(1, j - i) * STEP, R = len / (t * RAD);
    if (t >= 25) { n++; tot += t; if (t >= 130 && R < 45) hair++; if (R >= 28 && R <= 160) flow += t; }
    i = Math.max(j, i + 1);
  }
  return { n, hair, flow: tot ? flow / tot : 0 };
}

// ------------------------------------------------------------ 4. tratti: dove le curve sono fitte
const MIN_KM = 3, MAX_KM = 28;
const CLASSF = [1.0, 1.06, 1.04, 0.86, 0.68];      // le provinciali piccole sono spesso strette e rovinate
const PASS_KM = 9;            // vicino a un passo la soglia è più bassa: conta la salita intera, non solo i tornanti
function stretches(s, near) {
  const { n, v } = s, out = [], pass = new Uint8Array(n);
  if (n < MIN_KM * 100) return out;
  const P = new Float64Array(n + 1), U = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) { P[i + 1] = P[i] + v[i]; U[i + 1] = U[i] + s.u[i]; }
  for (let i = 0; i < n; i += 6) for (const p of near.peaks(s.X[i], s.Y[i])) if (p.e >= 800 && Math.hypot(p.x - s.X[i], p.y - s.Y[i]) * s.kM < 180) pass.fill(1, Math.max(0, i - PASS_KM * 100), Math.min(n, i + PASS_KM * 100));
  const thr = i => (pass[i] ? 115 : 190);
  const dens = (a, b) => (P[b + 1] - P[a]) / ((b - a + 1) / 100);      // gradi "buoni" per km
  const W = 75, on = new Uint8Array(n);
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - W), b = Math.min(n - 1, i + W); on[i] = dens(a, b) >= thr(i) && (U[b + 1] - U[a]) / (b - a + 1) < 0.62 ? 1 : 0; }
  let runs = [];
  for (let i = 0; i < n;) { if (!on[i]) { i++; continue; } let j = i; while (j + 1 < n && on[j + 1]) j++; runs.push([i, j]); i = j + 1; }
  // pause brevi (un paese piccolo, un rettilineo): stessa strada bella, se il totale regge
  const m = [];
  for (const r of runs) { const q = m[m.length - 1]; const gap = q && pass[q[1]] && pass[r[0]] ? 280 : 160; if (q && r[0] - q[1] < gap && dens(q[0], r[1]) >= Math.max(thr(q[1]), thr(r[0]))) q[1] = r[1]; else m.push([...r]); }
  for (let [a, b] of m) {
    // si parte e si arriva in curva, non in fondo a un rettilineo
    while (a < b && v[a] < 0.5) a++; while (b > a && v[b] < 0.5) b--;
    const km = (b - a) / 100;
    if (km < (pass[(a + b) >> 1] ? 2.5 : MIN_KM)) continue;
    // troppo lungo: si divide nei punti meno interessanti
    const parts = Math.ceil(km / MAX_KM); let from = a;
    for (let q = 1; q <= parts; q++) {
      let to = b;
      if (q < parts) { const mid = a + Math.round((b - a) * q / parts); let bd = 1e9; for (let i = mid - 250; i <= mid + 250; i++) { const d = dens(i - 30, i + 30) - (s.u[i] ? 60 : 0); if (d < bd) { bd = d; to = i; } } }
      out.push([from, to]); from = to + 1;
    }
  }
  return out.map(([a, b]) => {
    const km = (b - a) / 100, d = dens(a, b), c = [0, 0, 0, 0, 0]; let tun = 0, one = 0;
    for (let i = a; i <= b; i++) { c[s.C[i]]++; tun += s.T[i] ? 1 : 0; one += s.O[i] ? 1 : 0; }
    const cls = c.indexOf(Math.max(...c)), bn = bends(s, a, b), len = b - a + 1;
    // punteggio: curve buone per km, scorrevolezza, tipo di strada; i tratti corti valgono un po' meno
    const score = d * CLASSF[cls] * (0.82 + 0.36 * bn.flow) * Math.min(1, 0.80 + 0.02 * km);
    return { s, a, b, km, d, cls, score, bends: bn.n, hair: bn.hair, flow: bn.flow, urban: (U[b + 1] - U[a]) / len, tun: tun / len, one: one / len };
  }).filter(t => t.one < 0.5 && t.tun < 0.4 && t.bends >= 6);
}

// ------------------------------------------------------------ 5. nome, estremi, quote
const ll = (s, i) => [yToLat(s.Y[i] / E, Z), xToLon(s.X[i] / E, Z)];
const grid = (list, c) => { const m = new Map(); for (const o of list) { const k = Math.floor(o.x / c) * 4e6 + Math.floor(o.y / c); if (!m.has(k)) m.set(k, []); m.get(k).push(o); } return (x, y, r = 1) => { const out = [], cx = Math.floor(x / c), cy = Math.floor(y / c); for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) out.push(...(m.get((cx + i) * 4e6 + cy + j) || [])); return out; }; };
const cleanRef = r => r.replace(/^([A-Za-z]+)\s*(\d)/, '$1 $2').replace(/\s+/g, ' ').slice(0, 14);

function describe(t, near) {
  const { s, a, b } = t, votes = new Map(); let nv = 0;
  for (let i = a; i <= b; i += 8) {
    nv++; const seen = new Set();
    for (let u = -1; u <= 1; u++) for (let w = -1; w <= 1; w++) namesAt(nk(s.X[i] + u * NC, s.Y[i] + w * NC), seen);
    for (const r of seen) votes.set(r, (votes.get(r) || 0) + 1);
  }
  const best = [...votes].sort((p, q) => q[1] - p[1])[0];
  t.ref = best && best[1] / nv > 0.35 ? cleanRef(best[0]) : '';
  // passi e selle toccati dalla strada (entro 180 m), il più alto per primo
  const P = new Map();
  for (let i = a; i <= b; i += 4) for (const p of near.peaks(s.X[i], s.Y[i])) {
    const d = Math.hypot(p.x - s.X[i], p.y - s.Y[i]) * s.kM;
    if (d < 180 && (p.s || PASS.test(p.n)) && d < (P.get(p.n)?.d ?? 1e9)) P.set(p.n, { d, i, e: p.e || 0, n: p.n });
  }
  const top = [...P.values()].sort((p, q) => q.e - p.e)[0];
  t.pass = top?.n || ''; t.passE = top?.e || 0;
  // un passo vale la salita anche per il posto, non solo per le curve: più è alto, più conta
  if (top) t.score += 25 + Math.min(75, top.e / 25);
  // paesi agli estremi: il più vicino, dando un po' di precedenza a quelli più grandi
  const town = (i, not) => {
    let bst = null, bc = 7000;
    for (const p of near.places(s.X[i], s.Y[i], 3)) { if (p.n === not) continue; const c = Math.hypot(p.x - s.X[i], p.y - s.Y[i]) * s.kM + [-2500, -1200, 0, 1600][p.k]; if (c < bc) { bc = c; bst = p.n; } }
    return bst || '';
  };
  t.from = town(a); t.to = town(b, t.from);
}
// quota da un riquadro Terrarium, interpolata
const TZ = 11, dem = new Map();
const demKey = (la, lo) => `${Math.floor(lonToX(lo, TZ))}_${Math.floor(latToY(la, TZ))}`;
async function loadDem(k) {
  if (dem.has(k)) return; const d = path.join(DIR, 'dem' + TZ), f = path.join(d, k + '.png');
  if (!fs.existsSync(f)) {
    fs.mkdirSync(d, { recursive: true }); const [x, y] = k.split('_');
    for (let n = 0; ; n++) try { const r = await fetch(`https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${TZ}/${x}/${y}.png`); if (!r.ok) throw new Error('quote ' + r.status); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); break; } catch (e) { if (n >= 4) throw e; await new Promise(q => setTimeout(q, 1000 * 2 ** n)); }
  }
  dem.set(k, pngTerrain(fs.readFileSync(f)));
}
function height(la, lo) {
  const X = lonToX(lo, TZ), Y = latToY(la, TZ), D = dem.get(`${Math.floor(X)}_${Math.floor(Y)}`); if (!D) return null;
  const fx = Math.min(D.w - 1.001, Math.max(0, (X % 1) * D.w - 0.5)), fy = Math.min(D.h - 1.001, Math.max(0, (Y % 1) * D.h - 0.5)), i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, at = (p, q) => D.el[q * D.w + p];
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}
// dislivello in salita con soglia di 15 m (il rilievo è a passo di 50 m: le ondine sono errore)
function profile(t) {
  const h = []; for (let i = t.a; i <= t.b; i += 5) h.push(height(...ll(t.s, i)) ?? 0);
  const f = h.map((_, i) => { let v = 0, c = 0; for (let j = Math.max(0, i - 3); j <= Math.min(h.length - 1, i + 3); j++) { v += h[j]; c++; } return v / c; });
  let up = 0, down = 0, ref = f[0]; for (const v of f) { if (v - ref > 15) { up += v - ref; ref = v; } else if (ref - v > 15) { down += ref - v; ref = v; } }
  // in pianura le "curve" sono rotonde e angoli retti fra i campi; dove si sale il tratto vale di più
  const rise = (Math.max(...f) - Math.min(...f)); if (rise < 45 && (up + down) / t.km < 14) t.score *= 0.72; else t.score += Math.min(45, rise / 18);
  t.lo = Math.max(0, Math.round(Math.min(...f))); t.hi = Math.max(0, Math.round(Math.max(...f))); t.up = Math.round(up); t.down = Math.round(down);
}

// ------------------------------------------------------------ 6. scelta e scrittura
// Entrano i tratti con punteggio alto ovunque e, dove ce ne sono pochi (pianura, isole), i migliori della zona.
const GOOD = 450, LOCAL = 350, PER_AREA = 5, AREA_KM = 25;
function choose(all) {
  all.sort((p, q) => q.score - p.score);
  const out = [], c = AREA_KM * 1000 / 1.78, g = new Map();
  for (const t of all) {
    const m = (t.a + t.b) >> 1, x = t.s.X[m], y = t.s.Y[m]; let n = 0;
    const cx = Math.floor(x / c), cy = Math.floor(y / c);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of g.get((cx + i) * 1e5 + cy + j) || []) if (Math.hypot(o[0] - x, o[1] - y) < c) n++;
    if (t.score < (t.passE >= 1000 ? 340 : GOOD) && (n >= PER_AREA || t.score < LOCAL)) continue;
    const k = cx * 1e5 + cy; if (!g.has(k)) g.set(k, []); g.get(k).push([x, y]); out.push(t);
  }
  return out;
}
const idOf = (la, lo) => (Math.round((la - 35) * 1000) * 20000 + Math.round((lo - 5) * 1000)).toString(36);

async function main() {
  const [X0, X1, Y0, Y1] = [lonToX(6.2, Z), lonToX(18.8, Z), latToY(47.4, Z), latToY(36.4, Z)].map(Math.floor), list = [];
  for (let x = X0; x <= X1; x++) for (let y = Y0; y <= Y1; y++) { let hit = false; for (let i = 0; i < 3 && !hit; i++) for (let j = 0; j < 3 && !hit; j++) hit = inArea(xToLon(x + i / 2, Z), yToLat(y + j / 2, Z)); if (hit) list.push([x, y]); }
  log('riquadri', list.length);
  await pool(list, 6, ([x, y]) => read(x, y));
  names = names.subarray(0, nNames).sort();
  log('letti: pezzi', pieces.length, 'sigle', refs.length, 'passi', peaks.length, 'paesi', places.length);
  const near = { peaks: grid(peaks, 128), places: grid(places, 1200) }, all = [], ch = chains(); log('catene', ch.length);
  for (const c of ch) {
    let L = 0; for (const h of c) { const p = pieces[h >> 1].p; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); }
    if (L * 1.95 > MIN_KM * 1000) all.push(...stretches(measure(sample(c)), near));
  }
  const cand = all.filter(t => t.score > LOCAL - 140);
  for (const t of cand) describe(t, near);
  const need = new Set(); for (const t of cand) for (let i = t.a; i <= t.b; i += 20) need.add(demKey(...ll(t.s, i)));
  log('candidati', cand.length, 'riquadri delle quote', need.size); await pool([...need], 12, loadDem);
  for (const t of cand) profile(t);
  const sel = choose(cand);
  log('tratti', all.length, 'scelti', sel.length, 'km', Math.round(sel.reduce((q, t) => q + t.km, 0)));
  const ids = new Set(); for (const t of sel) { const m = ll(t.s, (t.a + t.b) >> 1); let id = idOf(...m); while (ids.has(id)) id += 'b'; ids.add(id); t.id = id; t.mid = m; }
  return { sel, all };
}
function write(sel, day) {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  const cells = {}, S = [];
  // l'indice resta in ordine di punteggio: chi legge prende i primi che vede
  const cal = sel.map(t => t.score).sort((p, q) => p - q), rank = v => { let a = 0, b = cal.length; while (a < b) { const m = (a + b) >> 1; if (cal[m] < v) a = m + 1; else b = m; } return a / cal.length; };
  for (const t of sel) {
    const pts = []; for (let i = t.a; i <= t.b; i += 1) pts.push(ll(t.s, i));
    const line = simplify(pts, 3), la = line.map(p => p[0]), lo = line.map(p => p[1]);
    const cell = `${Math.floor(t.mid[0] * 2)}_${Math.floor(t.mid[1] * 2)}`; (cells[cell] ||= {})[t.id] = encodeLine(line);
    S.push([t.id, t.ref, t.pass, t.from, t.to, +t.mid[0].toFixed(4), +t.mid[1].toFixed(4), +t.km.toFixed(1), t.bends, t.hair, Math.round(t.d), Math.max(1, Math.min(100, Math.round(20 + 80 * rank(t.score)))), t.lo, t.hi, t.up, t.down, +Math.min(...la).toFixed(3), +Math.min(...lo).toFixed(3), +Math.max(...la).toFixed(3), +Math.max(...lo).toFixed(3)]);
  }
  fs.writeFileSync(path.join(OUT, 'indice.json'), JSON.stringify({ v: 1, data: day, fonte: 'OpenStreetMap (ODbL) tramite OpenFreeMap © OpenMapTiles; quote Terrain Tiles',
    campi: ['id', 'ref', 'passo', 'da', 'a', 'lat', 'lon', 'km', 'curve', 'tornanti', 'gradi_km', 'punti', 'quota_min', 'quota_max', 'salita', 'discesa', 'lat0', 'lon0', 'lat1', 'lon1'], strade: S }));
  let b = 0; for (const [k, v] of Object.entries(cells)) { const j = JSON.stringify(v); b += j.length; fs.writeFileSync(path.join(OUT, k + '.json'), j); }
  log('scritti', S.length, 'tratti in', Object.keys(cells).length, 'celle,', (b / 1e6).toFixed(2), 'MB di linee, indice', (fs.statSync(path.join(OUT, 'indice.json')).size / 1e6).toFixed(2), 'MB');
}
// Città, paesi e passi per il campo «Da dove» di Esplora (js/places.js): nomi e posizioni a circa 100 m,
// prima le città, poi le cittadine, i paesi e i passi con una strada (quelli che non sono già una strada del
// catalogo); dentro ogni gruppo vicini fra loro, così le differenze sono piccole.
function writePlaces(sel) {
  const own = p => sel.some(t => t.pass && t.pass.toLowerCase() === p.n.toLowerCase() && Math.abs(lonToX(t.mid[1], Z) * E - p.x) < 5000 && Math.abs(latToY(t.mid[0], Z) * E - p.y) < 5000);
  const from = [...places.filter(p => p.k < 3), ...peaks.filter(p => p.road && PASS.test(p.n) && !own(p)).map(p => ({ ...p, n: p.n[0].toUpperCase() + p.n.slice(1), k: 3 }))];
  const seen = new Set(), P = from.map(p => ({ n: p.n, k: p.k, a: yToLat(p.y / E, Z), o: xToLon(p.x / E, Z) }))
    .filter(p => { const k = p.n + '|' + p.a.toFixed(2) + '|' + p.o.toFixed(2); return inArea(p.o, p.a) && !seen.has(k) && seen.add(k); })
    .sort((p, q) => p.k - q.k || Math.floor(p.a * 5) - Math.floor(q.a * 5) || p.o - q.o);
  // encodeLine tiene 5 decimali: qui ne bastano 3, quindi si scrive un centesimo del valore
  fs.writeFileSync(path.join(OUT, 'luoghi.json'), JSON.stringify({ v: 1, fonte: 'OpenStreetMap (ODbL) tramite OpenFreeMap © OpenMapTiles', gruppi: [0, 1, 2, 3].map(k => P.filter(p => p.k === k).length), nomi: P.map(p => p.n).join('\n'), punti: encodeLine(P.map(p => [p.a / 100, p.o / 100])) }));
  log('luoghi', P.length, (fs.statSync(path.join(OUT, 'luoghi.json')).size / 1e3).toFixed(0), 'kB');
}
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const { sel } = await main();
  write(sel, JSON.parse(fs.existsSync(path.join(OUT, 'indice.json')) && process.argv[3] === '--stessa-data' ? fs.readFileSync(path.join(OUT, 'indice.json')) : '{}').data || new Date().toISOString().slice(0, 10));
  writePlaces(sel);
}
export { main, write, choose, ll, lonToX, latToY, xToLon, yToLat, peaks, Z, E };
