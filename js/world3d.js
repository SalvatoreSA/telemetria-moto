// Il mondo del replay 3D: la strada vera (js/roadfit.js) con la sua larghezza, le altre strade, le case con
// la loro altezza, i boschi, l'acqua e il rilievo, tutto in metri veri e nella posizione della mappa. Si carica
// a tratti di 2,5 km attorno alla moto; senza rete resta la traccia del GPS su un terreno liscio.
// Strade, case, boschi e acqua: © OpenStreetMap (OpenFreeMap). Rilievo: Mapterhorn. Disegno nostro: la
// posizione dei singoli alberi, la larghezza tipica per tipo di strada, i colori.
import * as T from '../vendor/three.module.min.js';
import { loadTile, lonToX, latToY, xToLon, yToLat } from './mvt.js';
import { terrainTile } from './terrain.js';
import { mergeGeo } from './bike3d.js';
import { Z, prepare, frame, tilesOf, netFor, fitPath, roadWidth, spline } from './roadfit.js';

const RAD = Math.PI / 180, E = 4096, LEN = 2500, MARGIN = 500, SIDE = 230;
const LAYERS = ['transportation', 'landcover', 'landuse', 'water', 'waterway', 'building', 'place', 'mountain_peak'];
export const CREDIT = '© OpenStreetMap, OpenFreeMap, Mapterhorn';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = u => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };

// ------------------------------------------------------------------ luce dell'ora del giro
// Direzione del sole: az dal nord verso est, el sull'orizzonte (gradi). Errore sotto il mezzo grado.
export function sunAt(ms, lat, lon) {
  const d = ms / 864e5 - 10957.5, g = (357.529 + 0.98560028 * d) * RAD, L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = 23.439 * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L)), H = ((18.697374558 + 24.06570982441908 * d) % 24 * 15 + lon) * RAD - ra, f = lat * RAD;
  return { el: Math.asin(Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(H)) / RAD, az: Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(f) - Math.sin(f) * Math.cos(H)) / RAD };
}
const DAY = { ground: '#d9d8c8', wood: '#b3bd9e', farm: '#dedbc2', grass: '#c8d0ac', rock: '#cbc6ba', ice: '#f3f6f8', sand: '#e6dcbd', wet: '#bccab4', water: '#96b9cf', town: '#d6d3ca', road: '#575a61', other: '#73767c', line: '#f6f6f2', edge: '#b9b5a4', wall: '#efece3', roof: '#c79f85', leaf: '#74885c', pine: '#5b7257', trunk: '#8a7a66', path: '#c4b99d', contour: [0.36, 0.27, 0.16, 0.34] };
const NIGHT = { ground: '#2a3037', wood: '#1f2a26', farm: '#2d322f', grass: '#28332c', rock: '#363b43', ice: '#55647a', sand: '#3a3830', wet: '#243430', water: '#1b3a57', town: '#31373f', road: '#33373f', other: '#3a3f48', line: '#c9cdd6', edge: '#454a52', wall: '#59626f', roof: '#5d4f4b', leaf: '#2f4339', pine: '#263a32', trunk: '#443f38', path: '#434442', contour: [0.55, 0.66, 0.8, 0.2] };
// cielo per altezza del sole: [gradi, zenit, orizzonte, colore del sole, forza del sole, luce diffusa dall'alto, dal basso, forza]
const SKY = [[-9, '#070a12', '#1c2739', '#9db4e8', 1.1, '#7288b4', '#1f242d', 2], [-3, '#1b2740', '#5c5563', '#b9a7c9', 0.9, '#7f90b8', '#33343c', 1.7], [2, '#4a6590', '#e8b184', '#ff9d52', 1.7, '#a9b4cc', '#7d6f60', 1.35], [10, '#6f97c1', '#f1dcc0', '#ffcf94', 2.3, '#cbd8e6', '#a89a84', 1.4], [24, '#7ea9d0', '#dfe8ec', '#fff0d8', 2.5, '#dbe7f2', '#b5ae98', 1.5], [90, '#7ea9d0', '#dfe8ec', '#fff6e8', 2.5, '#dbe7f2', '#b5ae98', 1.5]];
export function lightAt(ms, lat, lon) {
  const s = ms ? sunAt(ms, lat, lon) : { el: 38, az: 140 }; let k = 0; while (k < SKY.length - 2 && SKY[k + 1][0] <= s.el) k++;
  const [a, b] = [SKY[k], SKY[k + 1]], t = clamp((s.el - a[0]) / (b[0] - a[0]), 0, 1), mix = i => (typeof a[i] === 'number' ? a[i] + (b[i] - a[i]) * t : new T.Color(a[i]).lerp(new T.Color(b[i]), t)), n = 1 - ease((s.el + 7) / 9), C = {};
  for (const key in DAY) C[key] = key === 'contour' ? DAY.contour.map((v, i) => v + (NIGHT.contour[i] - v) * n) : new T.Color(DAY[key]).lerp(new T.Color(NIGHT[key]), n);
  // di notte la luce viene dalla luna (posizione finta); col sole basso le ombre non spariscono dietro ai monti
  const el = s.el < -4 ? 48 : Math.max(16, s.el), az = (s.el < -4 ? s.az + 150 : s.az) * RAD;
  return { ...s, night: n, C, zenith: mix(1), horizon: mix(2), sun: mix(3), power: mix(4), up: mix(5), down: mix(6), fill: mix(7), dir: new T.Vector3(Math.sin(az) * Math.cos(el * RAD), Math.sin(el * RAD), -Math.cos(az) * Math.cos(el * RAD)) };
}

export class World {
  // A: percorso (js/path3d.js), cv: curve, light: lightAt(…), colors: { left, right }, lod: 1 pieno, 0 leggero
  constructor({ scene, A, cv, light, speedColor, signs, onReady = () => {}, offline = false }) {
    Object.assign(this, { scene, A: prepare(A), cv, light, speedColor, signs, onReady, offline }); this.F = frame(A); this.group = new T.Group(); scene.add(this.group);
    this.low = false; this.dead = false; this.ver = 0; this.parts = []; this.hash = new Map(); this.tiles = new Map(); this.dems = new Map(); this.base = null; this.now = -1; this.fans = []; this.drawn = new Set(); this.tid = new Map();
    const end = A.cum[A.n - 1]; let i0 = 0;
    for (let k = 0; i0 < A.n - 1; k++) { let i1 = i0; while (i1 < A.n - 1 && A.cum[i1] < (k + 1) * LEN) i1++; if (end - A.cum[i1] < 400) i1 = A.n - 1; this.parts.push({ k, i0, i1, state: 0 }); i0 = i1; }
    // la traccia intera, a grana grossa: una strada della mappa che le corre sopra è quella del giro, anche se quel tratto non è ancora caricato
    this.trace = new Map(); { let d = -1e9; for (const q of this.parts) for (let i = q.i0; i <= q.i1; i++) { if (A.cum[i] - d < 9) continue; d = A.cum[i]; const k = Math.floor(A.raw.x[i] / 32) * 1e6 + Math.floor(A.raw.z[i] / 32); if (!this.trace.has(k)) this.trace.set(k, []); this.trace.get(k).push([A.raw.x[i], A.raw.z[i], A.raw.hd[i], q]); } }
    this.sectionOf = i => { let a = 0, b = this.parts.length - 1; while (a < b) { const m = (a + b) >> 1; if (this.parts[m].i1 <= i) a = m + 1; else b = m; } return a; };
    this.mats(); this.land();
  }
  mats() {
    const { C } = this.light, lam = (color, o = {}) => new T.MeshLambertMaterial({ color, side: T.DoubleSide, ...o });
    this.M = {
      road: lam(C.road), other: lam(C.other, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), dirt: lam(C.path, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), side: lam(C.edge), line: new T.MeshBasicMaterial({ color: C.line.clone().multiplyScalar(this.light.night > 0.5 ? 0.85 : 0.97), side: T.DoubleSide }),
      vc: new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, transparent: true, opacity: 0.92, depthWrite: false }), fan: new T.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 }), veil: new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, transparent: true, opacity: 0.2, depthWrite: false }), tick: new T.LineBasicMaterial({ color: C.line }),
      house: new T.MeshLambertMaterial({ vertexColors: true }), leaf: new T.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), pole: new T.MeshBasicMaterial({ color: C.edge }), concrete: lam(C.edge), wall: new T.MeshBasicMaterial({ color: C.edge.clone().multiplyScalar(0.66), side: T.DoubleSide }),
    };
    // vicino alla telecamera ventaglio e velo si sciolgono: se no coprono la moto
    for (const [m, a, b] of [[this.M.fan, 9, 24], [this.M.veil, 9, 24], [this.M.vc, 3, 11]]) { m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>\ngl_FragColor.a *= smoothstep(${a}.0, ${b}.0, vFogDepth);`); }; m.customProgramCacheKey = () => 'vicino' + a; }
    // chioma tonda e abete: pochi triangoli, se ne disegnano migliaia
    const trunk = h => { const g = new T.CylinderGeometry(0.07, 0.1, h, 4, 1, true); g.translate(0, h / 2, 0); return g; };
    const round = new T.IcosahedronGeometry(0.5, 0); round.scale(1, 0.95, 1); round.translate(0, 0.62, 0); const pine = new T.ConeGeometry(0.3, 0.86, 6, 1, true); pine.translate(0, 0.57, 0);
    const flat = g => (g.index ? g.toNonIndexed() : g);
    this.G = { round: mergeGeo([flat(round), flat(trunk(0.3))]), pine: mergeGeo([flat(pine), flat(trunk(0.2))]) };
  }

  // ---------------------------------------------------------------- quote
  // Riquadri di rilievo z12 (13 m a punto) attorno alla strada, uno z9 per i monti all'orizzonte
  demKey(x, z, zoom) { const [la, lo] = this.F.ll(x, z); return [Math.floor(lonToX(lo, zoom)), Math.floor(latToY(la, zoom))]; }
  async demLoad(x0, z0, x1, z1, zoom) {
    if (this.offline) return; const [a, b] = this.demKey(x0, z0, zoom), [c, d] = this.demKey(x1, z1, zoom), jobs = [];
    for (let x = a; x <= c; x++) for (let y = b; y <= d; y++) { const k = `${zoom}/${x}/${y}`; if (!this.dems.has(k)) jobs.push(terrainTile(zoom, x, y).then(t => { if (t) this.dems.set(k, t); })); }
    await Promise.all(jobs);
  }
  dem(x, z, zoom = 12) {
    const [la, lo] = this.F.ll(x, z), X = lonToX(lo, zoom), Y = latToY(la, zoom), tx = Math.floor(X), ty = Math.floor(Y), t = this.dems.get(`${zoom}/${tx}/${ty}`); if (!t) return NaN;
    const n = t.n, u = clamp((X - tx) * n - 0.5, 0, n - 1.001), v = clamp((Y - ty) * n - 0.5, 0, n - 1.001), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, h = t.h;
    return (h[j * n + i] * (1 - f) + h[j * n + i + 1] * f) * (1 - g) + (h[(j + 1) * n + i] * (1 - f) + h[(j + 1) * n + i + 1] * f) * g;
  }
  // terreno in un punto (quota del mondo): quello vero, spianato dove passa la strada
  ground(x, z, far = false) {
    let h = this.dem(x, z); if (isNaN(h)) h = this.dem(x, z, 9); h = isNaN(h) ? null : h - this.base;
    const r = far ? null : this.nearRoad(x, z);
    if (h == null) return r ? r.y - 0.3 - 0.02 * r.d : this.lastY ?? 0;
    if (!r || r.lv) return r?.lv < 0 ? h : r?.lv > 0 && r.d < 9 ? Math.min(h, r.y - 1.2) : h;
    // fra due bracci di tornante vince il più basso: quello sopra sta sul suo muro
    return Math.min(r.low - 0.3, r.y - 0.3 + (h - r.y + 0.3) * ease((r.d - r.hw - 6) / 24));
  }
  nearRoad(x, z) {
    const C = 24, cx = Math.floor(x / C), cz = Math.floor(z / C); let b = null, bd = 48 * 48, low = Infinity;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const l = this.hash.get((cx + i) * 1e6 + cz + j); if (l) for (const p of l) { const d = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (d < bd) { bd = d; b = p; } if (!p[4] && p[2] < low && d < (p[3] + 7.2) ** 2) low = p[2]; } }
    return b && { y: b[2], hw: b[3], lv: b[4], d: Math.sqrt(bd), low };
  }
  // la stessa superficie del terreno disegnato vicino (maglia di 5 m a triangoli)
  surface(x, z) { const s = NEAR, i = Math.floor(x / s), j = Math.floor(z / s), u = x / s - i, v = z / s - j, h = (a, b) => this.groundAt(i + a, j + b); return u + v < 1 ? h(0, 0) * (1 - u - v) + h(1, 0) * u + h(0, 1) * v : h(1, 1) * (u + v - 1) + h(0, 1) * (1 - u) + h(1, 0) * (1 - v); }
  groundAt(i, j) { const k = i * 1e6 + j; let v = this.gmemo.get(k); if (v === undefined) { v = this.ground(i * NEAR, j * NEAR); this.gmemo.set(k, v); if (this.gmemo.size > 60000) this.gmemo.clear(); } return v; }

  // ---------------------------------------------------------------- tratti
  // Carica il tratto dove sta il campione i e quelli vicini; true se il tratto è pronto
  want(i) {
    const k = this.sectionOf(i); this.now = k;
    for (const d of [0, 1, -1, 2]) { const p = this.parts[k + d]; if (p && !p.state && (d === 0 || this.parts[k].state === 2)) this.build(p); }
    for (const p of this.parts) if (p.state === 2 && Math.abs(p.k - k) > 3) this.drop(p);
    return this.parts[k].state === 2;
  }
  async build(p) {
    p.state = 1; p.keys = []; const { A } = this, m0 = this.back(p.i0, -MARGIN), m1 = this.back(p.i1, MARGIN); let ok = !this.offline;
    if (ok) try {
      const list = tilesOf(A, m0, m1, 90); let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let i = p.i0; i <= p.i1; i += 5) { x0 = Math.min(x0, A.raw.x[i]); x1 = Math.max(x1, A.raw.x[i]); z0 = Math.min(z0, A.raw.z[i]); z1 = Math.max(z1, A.raw.z[i]); }
      // attorno al tratto anche i riquadri entro 700 m: boschi e acqua fino alla media distanza
      const around = new Map(list.map(t => [t.join('/'), t])); { const [X0, Y0] = this.F.toNet(x0 - 700, z0 - 700), [X1, Y1] = this.F.toNet(x1 + 700, z1 + 700); for (let x = Math.floor(X0 / E); x <= X1 / E; x++) for (let y = Math.floor(Y0 / E); y <= Y1 / E; y++) if (around.size < 14) around.set(x + '/' + y, [x, y]); }
      const slow = new Promise((_, no) => setTimeout(() => no(new Error('mappa lenta')), 12000));
      await Promise.race([slow, Promise.all([Promise.all(list.map(([x, y]) => this.tile(x, y))), this.demLoad(x0 - 1350, z0 - 1350, x1 + 1350, z1 + 1350, 12), this.demLoad(A.raw.x[p.i0], A.raw.z[p.i0], A.raw.x[p.i0], A.raw.z[p.i0], 9)])]);
      Promise.all([...around.values()].map(([x, y]) => this.tile(x, y).catch(() => null))).then(() => { this.painted = null; this.ver++; });
      if (this.dead) return;
      const tiles = list.map(([x, y]) => ({ x, y, feats: this.tiles.get(x + '/' + y)?.transportation?.feats }));
      const net = netFor(A, tiles, m0, m1); await breathe(); p.fit = fitPath(A, net, p.i0, p.i1, m0, m1); p.list = list;
    } catch (e) { ok = false; p.err = e; }
    if (this.dead) return;
    // a pezzi, lasciando respirare il disegno: mentre si carica il tratto dopo la moto sta già correndo
    await breathe(); this.heights(p, m0, m1); this.index(); this.gmemo.clear();
    p.group = new T.Group(); this.road(p); await breathe(); if (ok && !this.dead) { try { await this.scenery(p); } catch (e) { console.warn('replay 3D', e); } } if (this.dead) return; this.group.add(p.group);
    p.state = 2; this.ver++; this.near0 = this.mid0 = null; this.onReady(p);
  }
  back(i, m) { const { A } = this, d = A.cum[i] + m, s = Math.sign(m); while (i + s >= 0 && i + s < A.n && (A.cum[i + s] - d) * s < 0 && A.seg[i + s] === A.seg[i]) i += s; return i; }
  // Ogni cosa si disegna una volta: i tratti si toccano, e all'andata e ritorno coincidono
  claim(p, tile, code) { if (!this.tid.has(tile)) this.tid.set(tile, this.tid.size); const k = this.tid.get(tile) * 2 ** 36 + code; if (this.drawn.has(k)) return false; this.drawn.add(k); p.keys.push(k); return true; }
  drop(p) { for (const k of p.keys) this.drawn.delete(k); this.group.remove(p.group); p.group.traverse(o => { if (o.geometry && !Object.values(this.G).includes(o.geometry)) o.geometry.dispose(); o.dispose?.(); }); p.group = null; p.state = 0; this.fans = this.fans.filter(f => f.k !== p.k); this.index(); this.gmemo.clear(); }
  async tile(x, y) { const k = x + '/' + y; if (this.tiles.has(k)) return this.tiles.get(k); const t = await loadTile(Z, x, y, LAYERS); this.tiles.set(k, t || {}); if (this.tiles.size > 40) this.tiles.delete(this.tiles.keys().next().value); return t; }
  // quota della strada: rilievo sotto l'asse, media su ±40 m, ponti e gallerie dritti da un capo all'altro
  heights(p, m0, m1) {
    const { A } = this, S = 10, d0 = A.cum[m0], n = Math.floor((A.cum[m1] - d0) / S) + 2, h = new Float64Array(n), lv = new Int8Array(n); let i = m0, good = 0;
    for (let k = 0; k < n; k++) { while (i < m1 && A.cum[i] < d0 + k * S) i++; h[k] = this.dem(A.x[i], A.z[i]); lv[k] = A.lv[i]; if (!isNaN(h[k])) good++; }
    if (good < n * 0.9) { if (this.base == null) this.base = 0; return; }      // senza rilievo: quota del GPS, com'era
    for (let k = 1; k < n; k++) if (isNaN(h[k])) h[k] = h[k - 1]; for (let k = n - 2; k >= 0; k--) if (isNaN(h[k])) h[k] = h[k + 1];
    for (let a = 0; a < n; a++) { if (!lv[a]) continue; let b = a; while (b < n - 1 && lv[b + 1]) b++; const l = Math.max(0, a - 1), r = Math.min(n - 1, b + 1); for (let k = l + 1; k < r; k++) h[k] = h[l] + (h[r] - h[l]) * (k - l) / (r - l); a = b; }
    let s = h; for (let q = 0; q < 2; q++) { const o = new Float64Array(n); for (let k = 0; k < n; k++) { const w = Math.min(4, k, n - 1 - k); let t = 0; for (let j = k - w; j <= k + w; j++) t += s[j]; o[k] = t / (2 * w + 1); } s = o; }
    for (let k = 1; k < n; k++) s[k] = clamp(s[k], s[k - 1] - S * 0.18, s[k - 1] + S * 0.18);
    if (this.base == null) this.base = s[Math.round((A.cum[p.i0] - d0) / S)];
    for (let j = p.i0; j <= p.i1; j++) { const q = (A.cum[j] - d0) / S, k = clamp(Math.floor(q), 0, n - 2); A.y[j] = s[k] + (s[k + 1] - s[k]) * (q - k) - this.base; }
    p.dem = true;
  }
  // punti della strada per posizione: servono a spianare il terreno e a tenere lontani alberi e doppioni
  index() {
    const { A } = this, C = 24; this.hash.clear();
    for (const p of this.parts) { if (p.state !== 2 && p.state !== 1 || !p.dem && p.state === 1 && !p.fit && !p.err) continue; let last = -1e9; for (let i = p.i0; i <= p.i1; i++) { if (A.cum[i] - last < 3) continue; last = A.cum[i]; const k = Math.floor(A.x[i] / C) * 1e6 + Math.floor(A.z[i] / C); let l = this.hash.get(k); if (!l) this.hash.set(k, l = []); l.push([A.x[i], A.z[i], A.y[i], A.w[i] / 2, A.lv[i], A.hd[i]]); } }
  }

  // ---------------------------------------------------------------- la strada percorsa
  road(p) {
    const { A, M } = this, cl = []; let d = -1e9, sg = -1, h0 = 0;
    for (let i = p.i0; i <= p.i1; i++) { const br = A.seg[i] !== sg; if (!br && (A.cum[i] - d < 0.05 || A.cum[i] - d < 1.2 && Math.abs(A.hd[i] - h0) < 0.06 && i !== p.i1)) continue; cl.push({ i, x: A.x[i], y: A.y[i], z: A.z[i], rx: Math.cos(A.hd[i]), rz: Math.sin(A.hd[i]), h: A.hd[i], d: A.cum[i], w: A.w[i] / 2, o: A.lane[i], br, lim: [99, 99] }); d = A.cum[i]; sg = A.seg[i]; h0 = A.hd[i]; }
    // nei tornanti stretti il bordo interno non può andare oltre il centro della curva (raggio su ±3 m)
    for (let k = 0, a = 0, b = 0; k < cl.length; k++) { const q = cl[k]; while (q.d - cl[a].d > 3) a++; while (b < cl.length - 1 && cl[b].d - q.d < 3) b++; const L = cl[b].d - cl[a].d, c = L > 1 ? (cl[b].h - cl[a].h) / L : 0; if (Math.abs(c) > 0.02) q.lim[c > 0 ? 1 : 0] = Math.max(0.7, 1 / Math.abs(c) - 0.4); }
    if (cl.length < 2) return;
    // nastro fra due distanze dall'asse (funzioni del punto: [metri a destra, metri in alto])
    const ribbon = (L, R, mat, color, keep = () => true) => {
      const pos = new Float32Array(cl.length * 6), nor = new Float32Array(cl.length * 6), col = color && new Float32Array(cl.length * 6), ix = [];
      cl.forEach((q, k) => {
        let [a, ha] = L(q), [b, hb] = R(q); a = Math.max(-q.lim[0], Math.min(q.lim[1], a)); b = Math.max(-q.lim[0], Math.min(q.lim[1], b)); pos.set([q.x + q.rx * a, q.y + ha, q.z + q.rz * a, q.x + q.rx * b, q.y + hb, q.z + q.rz * b], k * 6); nor.set([0, 1, 0, 0, 1, 0], k * 6);
        if (col) { const c = color(q); col.set([c.r, c.g, c.b, c.r, c.g, c.b], k * 6); }
        if (k && !q.br && keep(q)) { const a = k * 2 - 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      });
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); if (col) g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setIndex(ix);
      const m = new T.Mesh(g, mat); p.group.add(m); return m;
    };
    ribbon(q => [-q.w, 0], q => [q.w, 0], M.road).receiveShadow = true;
    for (const s of [-1, 1]) {
      const a = q => [s * q.w, 0], b = q => [s * (q.w + 0.9), -0.22]; (s < 0 ? ribbon(b, a, M.side) : ribbon(a, b, M.side)).receiveShadow = true;
      ribbon(b, q => [s * (q.w + 1.25), -7], M.wall, null, q => !A.lv[q.i]);                 // muro: si vede solo dove il terreno scende
      ribbon(q => [s * (q.w - 0.2) - 0.07, 0.03], q => [s * (q.w - 0.2) + 0.07, 0.03], M.line);
    }
    // mezzeria a tratti, dove c'è posto per due corsie
    ribbon(() => [-0.06, 0.03], () => [0.06, 0.03], M.line, null, q => q.w >= 2.6 && q.o > 0.9 && q.o < q.w * 0.6 && q.d % 7.5 < 3);
    // la traccia della moto, nella sua corsia, coi colori della velocità
    ribbon(q => [q.o - 0.07, 0.035], q => [q.o + 0.07, 0.035], M.vc, q => this.speedColor(A.s[q.i]));
    // ponti: spalle e piloni fino al terreno vero
    if (cl.some(q => A.lv[q.i] > 0)) {
      const br = q => A.lv[q.i] > 0; for (const s of [-1, 1]) { ribbon(q => [s * (q.w + 0.4), 0.75], q => [s * (q.w + 0.4), -1.1], M.concrete, null, br); ribbon(q => [s * q.w, 0], q => [s * (q.w + 0.4), 0], M.concrete, null, br); } ribbon(q => [-q.w - 0.4, -1.1], q => [q.w + 0.4, -1.1], M.concrete, null, br);
      let last = -1e9; for (const q of cl) if (br(q) && q.d - last > 32) { const h = this.dem(q.x, q.z) - this.base; if (q.y - h > 5) { last = q.d; const H = q.y - 1.1 - h + 1, m = new T.Mesh(new T.BoxGeometry(q.w * 1.1, H, 1.2), M.concrete); m.position.set(q.x, q.y - 1.1 - H / 2, q.z); m.rotation.y = -A.hd[q.i]; p.group.add(m); } }
    }
    // bordo come un righello: una tacca ogni 10 m, lunga ogni 100
    const tk = []; let d10 = -1; for (const q of cl) { const k = Math.floor(q.d / 10); if (k === d10) continue; d10 = k; const L = k % 10 ? 0.45 : 1.5; for (const s of [-1, 1]) tk.push(q.x + q.rx * s * (q.w + 0.05), q.y + 0.04, q.z + q.rz * s * (q.w + 0.05), q.x + q.rx * s * (q.w + L), q.y - 0.02 - L * 0.28, q.z + q.rz * s * (q.w + L)); }
    { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(tk, 3)); p.group.add(new T.LineSegments(g, M.tick)); }
    // ventaglio: ogni 4 m un'asta inclinata dei gradi misurati lì; fra un'asta e l'altra un velo
    const fp = [], fc = [], vp = [], vc = [], ix = [], k = new T.Color(), H = 1.35; let d4 = -1, n = 0, prev = false;
    for (const q of cl) {
      const l = A.lean[q.i], on = Math.abs(l) > 6 && !q.br, s = Math.sin(l * RAD) * H, c = Math.cos(l * RAD) * H, x = q.x + q.rx * q.o, z = q.z + q.rz * q.o, k4 = Math.floor(q.d / 4); k.set(l < 0 ? 0x4da3ff : 0xffb340);
      if (on) { vp.push(x, q.y + 0.04, z, x + q.rx * s, q.y + c, z + q.rz * s); vc.push(k.r, k.g, k.b, k.r, k.g, k.b); if (prev) ix.push(n - 2, n - 1, n, n - 1, n + 1, n); n += 2; if (k4 !== d4) { d4 = k4; fp.push(x, q.y + 0.04, z, x + q.rx * s, q.y + c, z + q.rz * s); fc.push(k.r * 0.4, k.g * 0.4, k.b * 0.4, k.r, k.g, k.b); } }
      prev = on;
    }
    const f = new T.Group(); f.k = p.k; { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(fp, 3)); g.setAttribute('color', new T.Float32BufferAttribute(fc, 3)); f.add(new T.LineSegments(g, M.fan)); }
    { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(vp, 3)); g.setAttribute('color', new T.Float32BufferAttribute(vc, 3)); g.setIndex(ix); f.add(new T.Mesh(g, M.veil)); }
    p.group.add(f); this.fans.push(f);
    for (const c of this.cv) if (c.apex >= p.i0 && c.apex < p.i1) { const i = c.apex, o = -c.dir * (A.w[i] / 2 + 1.9); p.group.add(this.signs(c, A.x[i] + Math.cos(A.hd[i]) * o, A.y[i] - 0.4, A.z[i] + Math.sin(A.hd[i]) * o)); }
    p.cl = cl;
  }

  // ---------------------------------------------------------------- quello che c'è attorno
  async scenery(p) {
    const { A, M, F } = this, C = this.light.C, cells = new Map(), K = 60, inside = (x, z, R) => { const a = Math.floor(x / K), b = Math.floor(z / K), n = Math.ceil(R / K); let best = Infinity; for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) { const l = cells.get((a + i) * 1e6 + b + j); if (l) for (const q of l) best = Math.min(best, (q[0] - x) ** 2 + (q[1] - z) ** 2); } return best < R * R; };
    let last = -1e9; for (let i = p.i0; i <= p.i1; i++) { if (A.cum[i] - last < 18) continue; last = A.cum[i]; const k = Math.floor(A.x[i] / K) * 1e6 + Math.floor(A.z[i] / K); if (!cells.has(k)) cells.set(k, []); cells.get(k).push([A.x[i], A.z[i]]); }
    const roads = { other: [[], []], dirt: [[], []], line: [[], []] }, H = [], out = { round: [], pine: [] };
    for (const [tx, ty] of p.list) {
      const t = this.tiles.get(tx + '/' + ty); if (!t) continue; const P = (x, y) => F.toXZ(tx * E + x, ty * E + y), own = (x, z) => { const [X, Y] = F.toNet(x, z); return Math.floor(X / E) === tx && Math.floor(Y / E) === ty; }, key = tx + '/' + ty; let nl = 0, nh = 0;
      for (const f of t.transportation?.feats || []) {
        const cls = f.p.class; if (f.type !== 2 || !/^(motorway|trunk|primary|secondary|tertiary|minor|service|track|raceway|busway)$/.test(cls) || f.p.brunnel === 'tunnel') continue;
        const w = roadWidth(cls, f.p.oneway || 0, f.p.ramp) / 2, soft = cls === 'track' || f.p.surface === 'unpaved', B = roads[soft ? 'dirt' : 'other'], up = f.p.brunnel === 'bridge';
        for (const g of f.g) {
          const line = nl++, pts = []; for (let i = 0; i < g.length; i += 2) pts.push(P(g[i], g[i + 1])); const uniq = pts.filter((q, i) => !i || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 0.3); if (uniq.length < 2) continue;
          const s = spline(uniq, 4, 50), n = s.x.length; let prev = -1;
          for (let i = 0; i < n; i++) {
            const x = s.x[i], z = s.y[i]; if (!own(x, z) && !own(s.x[Math.max(0, i - 1)], s.y[Math.max(0, i - 1)]) || !inside(x, z, SIDE)) { prev = -1; continue; }
            const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), h = Math.atan2(s.x[b] - s.x[a], -(s.y[b] - s.y[a])), r = this.nearRoad(x, z);
            if (r && r.d < 2.8 && this.same(x, z, h) || this.mine(x, z, h) || !this.claim(p, key, line * 16384 + i)) { prev = -1; continue; }
            const rx = Math.cos(h) * w, rz = Math.sin(h) * w, k = B[0].length / 3, y = up ? this.surface(x, z) + 0.12 : null;
            B[0].push(x - rx, (y ?? this.surface(x - rx, z - rz) + 0.07), z - rz, x + rx, (y ?? this.surface(x + rx, z + rz) + 0.07), z + rz); if (prev >= 0) B[1].push(prev, k, prev + 1, prev + 1, k, k + 1); prev = k;
          }
        }
      }
      // case: muri e tetto piatto, alti come dice la mappa
      const blds = t.building?.feats || [], total = blds.reduce((n, f) => n + f.g.length, 0), R = total > 700 ? 120 : 200;
      for (const f of blds) for (const g of f.g) {
        const no = nh++; if (f.type !== 3 || g.length < 8) continue; const [x0, z0] = P(g[0], g[1]); if (!own(x0, z0) || !inside(x0, z0, R)) continue;
        const ring = []; for (let i = 0; i + 1 < g.length; i += 2) ring.push(P(g[i], g[i + 1])); const a = ring[0], b = ring[ring.length - 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.4) ring.pop(); if (ring.length < 3) continue;
        let area = 0; for (let i = 0; i < ring.length; i++) { const [px, pz] = ring[i], [qx, qz] = ring[(i + 1) % ring.length]; area += px * qz - qx * pz; } if (area < 0) ring.reverse(); if (Math.abs(area) < 16) continue;
        // un'area dentro la strada percorsa (portici, errori di pochi metri) coprirebbe la moto
        if (ring.some(([x, z]) => { const r = this.nearRoad(x, z); return r && r.d < r.hw + 0.3; })) continue;
        if (!this.claim(p, key, 2 ** 34 + no)) continue;
        H.push([ring, clamp(f.p.render_height || 5, 2.5, 90), clamp(f.p.render_min_height || 0, 0, 60)]); if (H.length > 1400) break;
      }
      await breathe(); if (this.dead) return; await this.trees(p, t, tx, ty, P, inside, out); await breathe();
    }
    const mesh = ([pos, ix], mat) => { if (!ix.length) return; const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); const m = new T.Mesh(g, mat); m.receiveShadow = true; p.group.add(m); };
    mesh(roads.other, M.other); mesh(roads.dirt, M.dirt);
    // a blocchi di 170 m: quelli fuori dall'inquadratura non costano niente
    const blocks = (list, at) => { const m = new Map(); for (const q of list) { const [x, z] = at(q), k = Math.floor(x / 170) + '/' + Math.floor(z / 170); if (!m.has(k)) m.set(k, []); m.get(k).push(q); } return m.values(); };
    for (const h of blocks(H, q => q[0][0])) { p.group.add(this.houses(h, C)); await breathe(); }
    for (const kind of ['round', 'pine']) for (const L of blocks(out[kind], q => q)) { const m = new T.InstancedMesh(this.G[kind], M.leaf, L.length), o = new T.Object3D(), c = new T.Color(); L.forEach(([x, z, h, v], i) => { o.position.set(x, this.surface(x, z) - 0.25, z); o.scale.set(h * (kind === 'pine' ? 0.72 : 0.78) * (0.85 + v * 0.3), h, h * (kind === 'pine' ? 0.72 : 0.78) * (1.15 - v * 0.3)); o.rotation.y = v * 6.28; o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.copy(kind === 'pine' ? C.pine : C.leaf).multiplyScalar(0.82 + v * 0.36)); }); m.castShadow = true; m.computeBoundingSphere(); p.group.add(m); }
  }
  mine(x, z, h) { const a = Math.floor(x / 32), b = Math.floor(z / 32); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of this.trace.get((a + i) * 1e6 + b + j) || []) if (q[3].state !== 2 && (q[0] - x) ** 2 + (q[1] - z) ** 2 < 230 && Math.abs(Math.sin(q[2] - h)) < 0.4) return true; return false; }
  // troppo vicino a un pezzo di giro non ancora agganciato: un albero lì potrebbe finire sulla strada
  close(x, z) { const a = Math.floor(x / 32), b = Math.floor(z / 32); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of this.trace.get((a + i) * 1e6 + b + j) || []) if (q[3].state !== 2 && (q[0] - x) ** 2 + (q[1] - z) ** 2 < 150) return true; return false; }
  same(x, z, h) { const C = 24, l = [], a = Math.floor(x / C), b = Math.floor(z / C); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) l.push(...(this.hash.get((a + i) * 1e6 + b + j) || [])); return l.some(q => (q[0] - x) ** 2 + (q[1] - z) ** 2 < 9 && Math.abs(Math.sin(q[5] - h)) < 0.4); }
  houses(H, C) {
    const pos = [], nor = [], col = [], put = (a, b, c, n, k) => { pos.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) { nor.push(...n); col.push(k.r, k.g, k.b); } }, w = new T.Color(), r = new T.Color();
    for (const [ring, h, m] of H) {
      let y = Infinity; for (const [x, z] of ring) y = Math.min(y, this.ground(x, z)); const y0 = y + m - (m ? 0 : 1.2), y1 = y + h, s = 0.93 + ((Math.abs(ring[0][0] * 7 + ring[0][1] * 13) % 10) / 10) * 0.12; w.copy(C.wall).multiplyScalar(s); r.copy(C.roof).multiplyScalar(s);
      const n = ring.length; for (let i = 0; i < n; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % n], l = Math.hypot(bx - ax, bz - az); if (l < 0.05) continue; const N = [(bz - az) / l, 0, -(bx - ax) / l]; put([ax, y0, az], [ax, y1, az], [bx, y1, bz], N, w); put([ax, y0, az], [bx, y1, bz], [bx, y0, bz], N, w); }
      for (const [a, b, c] of T.ShapeUtils.triangulateShape(ring.map(([x, z]) => new T.Vector2(x, z)), [])) put([ring[a][0], y1, ring[a][1]], [ring[c][0], y1, ring[c][1]], [ring[b][0], y1, ring[b][1]], [0, 1, 0], r);
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    const m = new T.Mesh(g, this.M.house); m.material.side = T.DoubleSide; m.castShadow = m.receiveShadow = true; return m;
  }
  // Alberi dove la mappa segna bosco, uno ogni 9 m circa, a posti fissi (sempre gli stessi a ogni replay)
  async trees(p, t, tx, ty, P, inside, out) {
    const n = 512, h = n / 2, k = n / E, wood = (t.landcover?.feats || []).filter(f => f.type === 3 && f.p.class === 'wood'); if (!wood.length || out.round.length + out.pine.length > 5200) return;
    const cn = this.pad ||= Object.assign(document.createElement('canvas'), { width: h, height: h }), g = cn.getContext('2d', { willReadFrequently: true }), d = new Uint8Array(n * n), mpu = 40075016.7 * Math.cos(this.A.la0 * RAD) / (2 ** Z * E);
    // il foglio è uno solo per tutti i tratti: ogni quarto si disegna e si legge senza respirare in mezzo
    for (let q = 0; q < 4; q++) {
      const qx = (q & 1) * h, qy = (q >> 1) * h; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, h, h); g.setTransform(k, 0, 0, k, -qx, -qy);
      g.fillStyle = '#fff'; for (const f of wood) g.fill(rings(f.g), 'evenodd'); g.fillStyle = g.strokeStyle = '#000'; g.lineJoin = 'round';
      for (const f of t.transportation?.feats || []) if (f.type === 2) { g.lineWidth = (roadWidth(f.p.class, 0, false) + 5) / mpu * (f.p.class === 'path' ? 0.4 : 1); g.stroke(rings(f.g, false)); } for (const f of t.building?.feats || []) { g.fill(rings(f.g)); g.lineWidth = 6 / mpu; g.stroke(rings(f.g)); } for (const f of t.water?.feats || []) g.fill(rings(f.g), 'evenodd');
      const px = g.getImageData(0, 0, h, h).data; for (let y = 0, i = 0; y < h; y++) for (let x = 0, o = (y + qy) * n + qx; x < h; x++, i += 4) d[o + x] = px[i];
      await breathe(); if (this.dead) return;
    }
    const S = 9 / mpu, X0 = tx * E, Y0 = ty * E, i0 = Math.ceil(X0 / S), j0 = Math.ceil(Y0 / S);
    const rest = slices();
    for (let i = i0; i * S < X0 + E; i++) { await rest(); if (this.dead) return; for (let j = j0; j * S < Y0 + E; j++) {
      const h1 = hash(i, j), h2 = hash(j + 77, i - 31), u = i * S + (h1 - 0.5) * S * 0.9 - X0, v = j * S + (h2 - 0.5) * S * 0.9 - Y0; if (u < 0 || v < 0 || u >= E || v >= E || !d[Math.floor(v * k) * n + Math.floor(u * k)]) continue;
      const [x, z] = P(u, v); if (!inside(x, z, 95)) continue; const r = this.nearRoad(x, z); if (r && r.d < r.hw + 3.4 || this.close(x, z) || !this.claim(p, tx + '/' + ty, 2 ** 35 + (i - i0) * 4096 + j - j0)) continue;
      const alt = (this.lastAlt ??= this.dem(x, z)) || 0, pine = alt > 1350 || (alt > 850 && hash(i + 5, j + 9) < (alt - 850) / 500); out[pine ? 'pine' : 'round'].push([x, z, (pine ? 9 : 6) + h2 * (pine ? 8 : 5), h1]);
    } }
    this.lastAlt = undefined;
  }

  // ---------------------------------------------------------------- terreno
  // Le curve di livello si fermano al mare e sull'acqua ferma: una superficie tutta a quota 0 sarebbe tutta «linea»
  land() {
    const { C, contour = this.light.C.contour } = this.light; this.gmemo = new Map(); this.uni = { uMap: { value: null }, uOrg: { value: new T.Vector2() }, uSize: { value: WIN }, uAlt: { value: 0 }, uLine: { value: new T.Vector4(...contour) }, uHas: { value: 0 }, uFar: { value: null }, uFarOrg: { value: new T.Vector2() }, uFarHas: { value: 0 } };
    const mat = new T.MeshLambertMaterial({ color: C.ground });
    mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.uni);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D uMap, uFar; uniform vec2 uOrg, uFarOrg; uniform float uSize, uAlt, uHas, uFarHas; uniform vec4 uLine;\nfloat curva(float v, float s) { float w = fwidth(v); return (1.0 - smoothstep(s, s + 1.0, abs(fract(v - 0.5) - 0.5) / max(w, 1e-5))) * (1.0 - smoothstep(0.12, 0.45, w)); }')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 f = (vW.xz - uFarOrg) / 24000.0; if (uFarHas > 0.5 && f.x > 0.0 && f.y > 0.0 && f.x < 1.0 && f.y < 1.0) diffuseColor.rgb = texture2D(uFar, vec2(f.x, 1.0 - f.y)).rgb;
          vec2 q = (vW.xz - uOrg) / uSize; if (uHas > 0.5 && q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0) { float e = min(min(q.x, q.y), min(1.0 - q.x, 1.0 - q.y)); diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(uMap, vec2(q.x, 1.0 - q.y)).rgb, smoothstep(0.0, 0.06, e)); }
          float a = vW.y + uAlt, k = max(curva(a / 10.0, 0.25) * 0.62, curva(a / 50.0, 0.7)) * smoothstep(0.4, 1.6, a) * step(1e-7, fwidth(a)); diffuseColor.rgb = mix(diffuseColor.rgb, uLine.rgb, k * uLine.a);`);
    };
    const grid = n => { const g = new T.BufferGeometry(), ix = []; g.setAttribute('position', new T.BufferAttribute(new Float32Array((n + 1) ** 2 * 3), 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array((n + 1) ** 2 * 3), 3)); for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { const a = r * (n + 1) + c, b = a + n + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); } g.setIndex(ix); const m = new T.Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true; this.group.add(m); return m; };
    this.lnear = grid(80); this.lmid = grid(64); this.lfar = grid(64); this.landMat = mat;
    this.paint = Object.assign(document.createElement('canvas'), { width: PX, height: PX }); this.tex = new T.CanvasTexture(this.paint); this.tex.colorSpace = T.SRGBColorSpace; this.tex.anisotropy = 4; this.uni.uMap.value = this.tex;
    this.paintF = Object.assign(document.createElement('canvas'), { width: 768, height: 768 }); this.texF = new T.CanvasTexture(this.paintF); this.texF.colorSpace = T.SRGBColorSpace; this.uni.uFar.value = this.texF;
  }
  // Maglie attorno al punto: fitta vicino, larga a media distanza, larghissima per i monti in fondo.
  // Un lavoro pesante per fotogramma, così la moto non scatta quando si va avanti; tutti insieme (all) al primo
  // disegno e nel video, dove conta il fotogramma e non il ritmo.
  update(x, z, y, all) {
    this.lastY = y; this.busy = false; if (this.base == null) return;
    this.uni.uAlt.value = this.base; const sx = Math.round(x / 20) * 20, sz = Math.round(z / 20) * 20, once = f => { f(); this.busy = true; return !all; };
    const fill = (m, n, s, cx, cz, h) => { const p = m.geometry.attributes.position, a = p.array; let k = 0; for (let r = 0; r <= n; r++) for (let c = 0; c <= n; c++, k += 3) { const X = cx + (c - n / 2) * s, Z1 = cz + (r - n / 2) * s; a[k] = X; a[k + 1] = h(X, Z1, r === 0 || c === 0 || r === n || c === n); a[k + 2] = Z1; } p.needsUpdate = true; m.geometry.computeVertexNormals(); };
    if (!this.near0 || Math.abs(sx - this.near0[0]) > 20 || Math.abs(sz - this.near0[1]) > 20) { if (once(() => { this.near0 = [sx, sz]; fill(this.lnear, 80, NEAR, sx, sz, (a, b, rim) => this.groundAt(Math.round(a / NEAR), Math.round(b / NEAR)) - (rim ? 7 : 0)); this.midOf = null; })) return; }
    // la maglia media sta sotto quella vicina: si rifà ogni volta che quella si sposta
    const [nx, nz] = this.near0, mx = Math.round(x / 160) * 160, mz = Math.round(z / 160) * 160;
    if (!this.mid0 || this.midOf !== this.near0 || this.mid0[0] !== mx || this.mid0[1] !== mz) { if (once(() => { if (!this.mid0 || this.mid0[0] !== mx || this.mid0[1] !== mz) this.far0 = null; this.mid0 = [mx, mz]; this.midOf = this.near0; const R = 80 * NEAR / 2; fill(this.lmid, 64, 40, mx, mz, (a, b, rim) => { const h = this.ground(a, b, Math.abs(a - nx) > R + 60 || Math.abs(b - nz) > R + 60), d = Math.min(R - Math.abs(a - nx), R - Math.abs(b - nz)); return h - (d > 0 ? Math.min(14, 3 + d * 0.25) : 0) - (rim ? 25 : 0); }); })) return; }
    const fx = Math.round(x / 1280) * 1280, fz = Math.round(z / 1280) * 1280;
    if (!this.far0) { if (once(() => { this.far0 = [fx, fz]; const [qx, qz] = this.mid0; fill(this.lfar, 64, 320, fx, fz, (a, b) => { const v = this.dem(a, b, 9), h = isNaN(v) ? this.lastY - 6 : v - this.base, d = Math.min(1280 - Math.abs(a - qx), 1280 - Math.abs(b - qz)); return h - (d > -1 ? Math.min(90, 12 + Math.max(0, d) * 0.12) : 0); }); })) return; }
    if (!this.farAt || Math.hypot(fx - this.farAt[0], fz - this.farAt[1]) > 4000) { this.farAt = [fx, fz]; this.drawFar(fx - 12000, fz - 12000); }
    const wx = Math.round(x / 400) * 400 - WIN / 2, wz = Math.round(z / 400) * 400 - WIN / 2;
    if (!this.painted || this.painted[0] !== wx || this.painted[1] !== wz) once(() => { this.painted = [wx, wz]; this.draw(wx, wz); });
  }
  // I colori fino all'orizzonte (24 km): boschi, campi, laghi e mare dai riquadri z9
  async drawFar(wx, wz) {
    if (this.offline) return; const k = 2 ** (Z - 9) * E, [X0, Y0] = this.F.toNet(wx, wz), [X1, Y1] = this.F.toNet(wx + 24000, wz + 24000), jobs = [];
    for (let x = Math.floor(X0 / k); x <= X1 / k; x++) for (let y = Math.floor(Y0 / k); y <= Y1 / k; y++) jobs.push(loadTile(9, x, y, ['landcover', 'water']).then(t => [x, y, t]).catch(() => null));
    const T9 = (await Promise.all(jobs)).filter(q => q?.[2]); if (this.dead || !T9.length) return;
    const g = this.paintF.getContext('2d'), n = this.paintF.width, s = n / 24000, C = this.light.C, css = c => '#' + c.getHexString(); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = css(C.ground); g.fillRect(0, 0, n, n);
    const COV = [['farmland', C.farm], ['grass', C.grass], ['sand', C.sand], ['rock', C.rock], ['ice', C.ice], ['wood', C.wood]];
    for (const [tx, ty, t] of T9) { const [a, b] = this.F.toXZ(tx * k, ty * k), [c, d] = this.F.toXZ((tx + 1) * k, (ty + 1) * k); g.save(); g.setTransform((c - a) / E * s, 0, 0, (d - b) / E * s, (a - wx) * s, (b - wz) * s); g.beginPath(); g.rect(0, 0, E, E); g.clip(); for (const [cls, col] of COV) { g.fillStyle = css(col); for (const f of t.landcover?.feats || []) if (f.type === 3 && f.p.class === cls) g.fill(rings(f.g), 'evenodd'); } g.fillStyle = css(C.water); for (const f of t.water?.feats || []) if (f.type === 3) g.fill(rings(f.g), 'evenodd'); g.restore(); }
    this.uni.uFarOrg.value.set(wx, wz); this.uni.uFarHas.value = 1; this.texF.needsUpdate = true; this.painted = null; this.onReady({});
  }
  // La mappa stesa sul terreno: boschi, campi, acqua, abitati, sentieri, coi nostri colori
  draw(wx, wz) {
    const g = this.paint.getContext('2d'), C = this.light.C, css = c => '#' + c.getHexString(), s = PX / WIN; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = css(C.ground); g.fillRect(0, 0, PX, PX); let any = 0;
    // dove il dettaglio non è caricato resta la mappa larga: altrimenti il mare e i boschi a media distanza sarebbero terra
    if (this.uni.uFarHas.value) { const o = this.uni.uFarOrg.value, k = this.paintF.width / 24000; g.drawImage(this.paintF, (wx - o.x) * k, (wz - o.y) * k, WIN * k, WIN * k, 0, 0, PX, PX); }
    const COV = { wood: C.wood, farmland: C.farm, grass: C.grass, rock: C.rock, ice: C.ice, sand: C.sand, wetland: C.wet }, order = ['farmland', 'grass', 'wetland', 'sand', 'rock', 'ice', 'wood'], T4 = [];
    for (const [key, t] of this.tiles) { const [tx, ty] = key.split('/').map(Number), [x0, z0] = this.F.toXZ(tx * E, ty * E), [x1, z1] = this.F.toXZ((tx + 1) * E, (ty + 1) * E); if (x1 < wx || x0 > wx + WIN || z1 < wz || z0 > wz + WIN) continue; T4.push([t, [(x1 - x0) / E * s, 0, 0, (z1 - z0) / E * s, (x0 - wx) * s, (z0 - wz) * s], (x1 - x0) / E]); any = 1; }
    const each = fn => { for (const [t, m, u] of T4) { g.save(); g.setTransform(...m); g.beginPath(); g.rect(0, 0, E, E); g.clip(); fn(t, u); g.restore(); } };
    each(t => { g.fillStyle = css(C.ground); g.fillRect(0, 0, E, E); for (const f of t.landuse?.feats || []) if (/residential|suburb|quarter|neighbourhood|industrial|commercial|retail/.test(f.p.class)) { g.fillStyle = css(C.town); g.fill(rings(f.g), 'evenodd'); } });
    for (const c of order) each(t => { g.fillStyle = css(COV[c]); for (const f of t.landcover?.feats || []) if (f.type === 3 && f.p.class === c) g.fill(rings(f.g), 'evenodd'); });
    each((t, u) => {
      g.fillStyle = g.strokeStyle = css(C.water); for (const f of t.water?.feats || []) if (f.type === 3) g.fill(rings(f.g), 'evenodd'); g.lineCap = g.lineJoin = 'round'; for (const f of t.waterway?.feats || []) if (f.type === 2 && f.p.brunnel !== 'tunnel') { g.lineWidth = ({ river: 9, canal: 6 }[f.p.class] || 2.4) / u; g.stroke(rings(f.g, false)); }
      for (const f of t.transportation?.feats || []) { if (f.type !== 2 || f.p.brunnel === 'tunnel') continue; const cls = f.p.class, soft = cls === 'path' || cls === 'track'; if (/ferry|aerialway|construction|rail|transit/.test(cls)) continue; g.strokeStyle = css(soft ? C.path : C.other); g.lineWidth = (soft ? 2.2 : roadWidth(cls, f.p.oneway || 0, f.p.ramp)) / u; g.stroke(rings(f.g, false)); }
      g.fillStyle = css(C.roof); for (const f of t.building?.feats || []) g.fill(rings(f.g));
    });
    this.uni.uOrg.value.set(wx, wz); this.uni.uHas.value = any; this.tex.needsUpdate = true;
  }
  // nomi dei luoghi vicini (paesi, valichi, cime): [{ name, x, z, pass }]
  names(x, z, R = 1500) {
    const out = [], seen = new Set();
    for (const [key, t] of this.tiles) { const [tx, ty] = key.split('/').map(Number); for (const [L, kinds] of [['place', /^(city|town|village|hamlet)$/], ['mountain_peak', /./]]) for (const f of t[L]?.feats || []) { const name = f.p['name:it'] || f.p.name; if (!name || seen.has(name) || !kinds.test(f.p.class || '')) continue; const [px, pz] = this.F.toXZ(tx * E + f.g[0][0], ty * E + f.g[0][1]), d = Math.hypot(px - x, pz - z); if (d < R) { seen.add(name); out.push({ name, x: px, z: pz, d, cls: f.p.class, ele: f.p.ele }); } } }
    return out.sort((a, b) => a.d - b.d);
  }
  // Mappina in scala, nord in alto: size punti di lato in (X, Y) del disegno c, u punti per ogni punto dello schermo
  plan(c, p, size, X = 0, Y = 0, u = 1) {
    const W = 900, R = 165, D = '#101216'; if (!this.base && this.base !== 0) return;
    if (!this.mini || Math.abs(p.x - this.mini.x) > W / 2 - R - 20 || Math.abs(p.z - this.mini.z) > W / 2 - R - 20 || this.mini.v !== this.ver && !this.busy) {
      const m = this.mini ||= { cv: Object.assign(document.createElement('canvas'), { width: W, height: W }) }, g = m.cv.getContext('2d'), { A } = this; m.x = p.x; m.z = p.z; m.v = this.ver; const x0 = p.x - W / 2, z0 = p.z - W / 2;
      g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = D; g.fillRect(0, 0, W, W); g.lineCap = g.lineJoin = 'round';
      for (const [key, t] of this.tiles) {
        const [tx, ty] = key.split('/').map(Number), [a, b] = this.F.toXZ(tx * E, ty * E), [c1, d1] = this.F.toXZ((tx + 1) * E, (ty + 1) * E), k = (c1 - a) / E; if (c1 < x0 || a > x0 + W || d1 < z0 || b > z0 + W) continue;
        g.save(); g.setTransform(k, 0, 0, (d1 - b) / E, a - x0, b - z0); g.beginPath(); g.rect(0, 0, E, E); g.clip();
        g.fillStyle = '#182019'; for (const f of t.landcover?.feats || []) if (f.type === 3 && f.p.class === 'wood') g.fill(rings(f.g), 'evenodd'); g.fillStyle = '#17303f'; for (const f of t.water?.feats || []) if (f.type === 3) g.fill(rings(f.g), 'evenodd');
        g.fillStyle = '#272b32'; for (const f of t.building?.feats || []) g.fill(rings(f.g));
        for (const f of t.transportation?.feats || []) { if (f.type !== 2 || !/^(motorway|trunk|primary|secondary|tertiary|minor|service|track|raceway|busway)$/.test(f.p.class)) continue; g.strokeStyle = f.p.class === 'track' || f.p.class === 'service' ? '#363a42' : '#5b606b'; g.lineWidth = Math.max(2.4, roadWidth(f.p.class, f.p.oneway || 0, f.p.ramp) * 0.8) / k; g.stroke(rings(f.g, false)); }
        g.restore();
      }
      const line = (a, b, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); let d = -1e9, sg = -1; for (let i = a; i <= b; i++) { if (A.cum[i] - d < 2.5 && i !== b && A.seg[i] === sg) continue; d = A.cum[i]; if (A.seg[i] !== sg) g.moveTo(A.x[i] - x0, A.z[i] - z0); else g.lineTo(A.x[i] - x0, A.z[i] - z0); sg = A.seg[i]; } g.stroke(); };
      for (const q of this.parts) if (Math.abs(q.k - this.now) < 3) line(q.i0, q.i1, '#eceef1', 5.5);
      for (const v of this.cv) if (Math.abs(A.x[v.apex] - p.x) < W && Math.abs(A.z[v.apex] - p.z) < W && this.parts[this.sectionOf(v.apex)].state === 2) line(v.i0, v.i1, v.dir < 0 ? '#4da3ff' : '#ffb340', 5.5);
    }
    const k = size / (2 * R), m = this.mini, h = size / 2;
    c.save(); c.beginPath(); c.rect(X, Y, size, size); c.clip(); c.fillStyle = D; c.fillRect(X, Y, size, size); c.drawImage(m.cv, X + h - (p.x - m.x + W / 2) * k, Y + h - (p.z - m.z + W / 2) * k, W * k, W * k);
    c.translate(X + h, Y + h); c.rotate(p.hd); c.beginPath(); c.moveTo(0, -7.5 * u); c.lineTo(5 * u, 5.6 * u); c.lineTo(0, 2.8 * u); c.lineTo(-5 * u, 5.6 * u); c.closePath(); c.fillStyle = '#fff'; c.strokeStyle = '#0c0d10'; c.lineWidth = 2 * u; c.stroke(); c.fill(); c.restore();
    c.save(); c.strokeStyle = 'rgba(236,238,241,.28)'; c.lineWidth = u; c.strokeRect(X + u / 2, Y + u / 2, size - u, size - u);
    const px = X + 8 * u, py = Y + size - 8 * u, b = 100 * k; c.fillStyle = 'rgba(12,13,16,.72)'; c.fillRect(px - 4 * u, py - 17 * u, b + 8 * u, 21 * u); c.fillStyle = c.strokeStyle = '#eceef1'; c.lineWidth = 1.4 * u; c.beginPath(); c.moveTo(px, py - 4 * u); c.lineTo(px, py); c.lineTo(px + b, py); c.lineTo(px + b, py - 4 * u); c.stroke();
    c.font = `600 ${11 * u}px Archivo, "Arial Narrow", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText('100 m', px + b / 2, py - 5 * u); c.textAlign = 'right'; c.fillText('N', X + size - 7 * u, Y + 14 * u); c.restore();
  }
  lite() { this.low = true; for (const p of this.parts) p.group?.traverse(o => { if (o.isInstancedMesh) o.count = Math.ceil(o.count / 2); }); }
  dispose() { this.dead = true; this.tex.dispose(); this.texF.dispose(); for (const g of Object.values(this.G)) g.dispose(); this.tiles.clear(); this.dems.clear(); this.gmemo.clear(); }
}
const NEAR = 5, WIN = 2560, PX = 1024;
const breathe = () => new Promise(r => setTimeout(r, 0));
// Lavoro a fette: si ferma a respirare solo quando la fetta è durata più di 7 ms, così il replay non scatta
const slices = () => { let t = performance.now(); return async () => { if (performance.now() - t > 7) { await breathe(); t = performance.now(); } }; };
const hash = (a, b) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// niente closePath: a ogni anello il browser ricalcola l'ingombro di tutto il tracciato, e un bosco ne ha migliaia
function rings(g, close = true) { const p = new Path2D(); for (const r of g) { p.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) p.lineTo(r[i], r[i + 1]); if (close) p.lineTo(r[0], r[1]); } return p; }
