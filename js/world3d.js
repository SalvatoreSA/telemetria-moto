// Il foglio di misura del replay 3D: la strada vera (js/roadfit.js) con la sua larghezza, le altre strade appena
// accennate e il rilievo a curve di livello, tutto in metri veri e nella posizione della mappa. Sulla carta ci sono i
// quadretti da 1 e 10 metri, sul bordo della strada le tacche ogni 10 m e i chilometri: la scala si legge, non si
// indovina. Case, alberi e cielo non ci sono: erano disegni nostri, e facevano sembrare finto anche quello che è misurato.
// Si carica a tratti di 2,5 km attorno alla moto; senza rete resta la traccia del GPS su un foglio liscio.
// Strade: © OpenStreetMap (OpenFreeMap). Rilievo: Mapterhorn. Disegno nostro: la larghezza tipica per tipo di strada.
import * as T from '../vendor/three.module.min.js';
import { between } from './path3d.js';
import { loadTile, lonToX, latToY } from './mvt.js';
import { terrainTile } from './terrain.js';
import { Z, prepare, frame, tilesOf, netFor, fitPath, roadWidth, spline } from './roadfit.js';

const E = 4096, LEN = 2500, MARGIN = 500, SIDE = 320, RAD = Math.PI / 180;
const LAYERS = ['transportation', 'water', 'place', 'mountain_peak'];
export const CREDIT = '© OpenStreetMap, OpenFreeMap, Mapterhorn';
// i colori della carta (css/app.css, :root): il 3D non legge le variabili
export const INK = { paper: '#f7f7f4', text: '#111214', muted: '#66686d', grid: '#e0e0da', tick: '#c4c4be', tick2: '#8f9196', left: '#1c66d0', right: '#a85200', max: '#ff2a3d', road: '#b9bbb9', other: '#e3e3de', side: '#ecece7', line: '#ffffff', water: '#dfe5ea' };
const ROADS = /^(motorway|trunk|primary|secondary|tertiary|minor|service|track|raceway|busway)$/;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = u => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };

export class World {
  // A: percorso (js/path3d.js), cv: curve, speedColor: colore della velocità, sign(c): cartello della corda di una curva
  constructor({ scene, A, cv, speedColor, sign, onReady = () => {}, offline = false }) {
    Object.assign(this, { scene, A: prepare(A), cv, speedColor, sign, onReady, offline }); this.F = frame(A); this.group = new T.Group(); scene.add(this.group);
    this.low = false; this.dead = false; this.ver = 0; this.parts = []; this.hash = new Map(); this.tiles = new Map(); this.dems = new Map(); this.base = null; this.now = -1; this.fans = []; this.marks = []; this.drawn = new Set(); this.tid = new Map();
    const end = A.cum[A.n - 1]; let i0 = 0;
    for (let k = 0; i0 < A.n - 1; k++) { let i1 = i0; while (i1 < A.n - 1 && A.cum[i1] < (k + 1) * LEN) i1++; if (end - A.cum[i1] < 400) i1 = A.n - 1; this.parts.push({ k, i0, i1, state: 0 }); i0 = i1; }
    // la traccia intera, a grana grossa: una strada della mappa che le corre sopra è quella del giro, anche se quel tratto non è ancora caricato
    this.trace = new Map(); { let d = -1e9; for (const q of this.parts) for (let i = q.i0; i <= q.i1; i++) { if (A.cum[i] - d < 9) continue; d = A.cum[i]; const k = Math.floor(A.raw.x[i] / 32) * 1e6 + Math.floor(A.raw.z[i] / 32); if (!this.trace.has(k)) this.trace.set(k, []); this.trace.get(k).push([A.raw.x[i], A.raw.z[i], A.raw.hd[i], q]); } }
    this.sectionOf = i => { let a = 0, b = this.parts.length - 1; while (a < b) { const m = (a + b) >> 1; if (this.parts[m].i1 <= i) a = m + 1; else b = m; } return a; };
    this.mats(); this.land();
  }
  mats() {
    const lam = (color, o = {}) => new T.MeshLambertMaterial({ color, side: T.DoubleSide, ...o }), flat = (color, o = {}) => new T.MeshBasicMaterial({ color, side: T.DoubleSide, ...o }), over = k => ({ polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -2 * k });
    this.M = {
      road: lam(INK.road), other: lam(INK.other, over(1)), side: lam(INK.side), line: flat(INK.line, over(2)), edge: flat(INK.tick2, over(1)), tick: flat(INK.text, over(1)),
      vc: flat('#fff', { vertexColors: true, ...over(3) }), fan: flat('#fff', { vertexColors: true, transparent: true, opacity: 0.95 }), veil: flat('#fff', { vertexColors: true, transparent: true, opacity: 0.13, depthWrite: false }),
      text: flat(INK.muted, { map: digits(), transparent: true, depthWrite: false, ...over(2) }),
    };
    // vicino alla telecamera ventaglio e velo si sciolgono: se no coprono la moto
    for (const [m, a, b] of [[this.M.fan, 10, 20], [this.M.veil, 10, 20]]) { m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>\ngl_FragColor.a *= smoothstep(${a}.0, ${b}.0, vFogDepth);`); }; m.customProgramCacheKey = () => 'vicino' + a; }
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
    if (!r) return h;
    h = Math.min(r.top, Math.max(r.bed, h)); return r.lv > 0 && r.d < 9 ? Math.min(h, r.y - 1.2) : h;
  }
  // Scavo e riporto: ogni strada tiene il terreno a filo per qualche metro, poi lo lascia tornare al suo posto lungo una scarpata sempre
  // più ripida. Fra due bracci di tornante vince quello sotto, e quello sopra sta sul suo muro. Prima lì il terreno saltava da un braccio
  // all'altro, e lungo i muri restavano dei denti.
  nearRoad(x, z) {
    const C = 24, cx = Math.floor(x / C), cz = Math.floor(z / C); let b = null, bd = 48 * 48, top = Infinity, bed = -Infinity;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const l = this.hash.get((cx + i) * 1e6 + cz + j); if (l) for (const p of l) {
      const dx = x - p[0], dz = z - p[1], d = dx * dx + dz * dz; if (d < bd) { bd = d; b = p; } if (p[4] || d > 48 * 48) continue;
      // i punti stanno ogni 3 m: la distanza si misura dalla strada, non dal punto
      const s = Math.sin(p[5]), c = Math.cos(p[5]), a = Math.max(0, Math.abs(dx * s - dz * c) - 1.6), e = Math.max(0, Math.sqrt((dx * c + dz * s) ** 2 + a * a) - p[3] - 5), q = 0.25 * e + 0.06 * e * e;
      if (p[2] + q < top) top = p[2] + q; if (p[2] - q > bed) bed = p[2] - q;
    } }
    return b && { y: b[2], hw: b[3], lv: b[4], d: Math.sqrt(bd), top: top - 0.3, bed: bed - 0.3 };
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
      const slow = new Promise((_, no) => setTimeout(() => no(new Error('mappa lenta')), 12000));
      await Promise.race([slow, Promise.all([Promise.all(list.map(([x, y]) => this.tile(x, y))), this.demLoad(x0 - 1350, z0 - 1350, x1 + 1350, z1 + 1350, 12), this.demLoad(A.raw.x[p.i0], A.raw.z[p.i0], A.raw.x[p.i0], A.raw.z[p.i0], 9)])]);
      if (this.dead) return;
      const tiles = list.map(([x, y]) => ({ x, y, feats: this.tiles.get(x + '/' + y)?.transportation?.feats }));
      const net = netFor(A, tiles, m0, m1); await breathe(); p.fit = fitPath(A, net, p.i0, p.i1, m0, m1); p.list = list;
    } catch (e) { ok = false; p.err = e; }
    if (this.dead) return;
    // a pezzi, lasciando respirare il disegno: mentre si carica il tratto dopo la moto sta già correndo
    await breathe(); this.heights(p, m0, m1); this.index(); this.gmemo.clear();
    p.group = new T.Group(); this.road(p); await breathe(); if (ok && !this.dead) { try { await this.others(p); } catch (e) { console.warn('replay 3D', e); } } if (this.dead) return; this.group.add(p.group);
    p.state = 2; this.ver++; this.near0 = this.mid0 = null; this.onReady(p);
  }
  back(i, m) { const { A } = this, d = A.cum[i] + m, s = Math.sign(m); while (i + s >= 0 && i + s < A.n && (A.cum[i + s] - d) * s < 0 && A.seg[i + s] === A.seg[i]) i += s; return i; }
  // Ogni cosa si disegna una volta: i tratti si toccano, e all'andata e ritorno coincidono
  claim(p, tile, code) { if (!this.tid.has(tile)) this.tid.set(tile, this.tid.size); const k = this.tid.get(tile) * 2 ** 36 + code; if (this.drawn.has(k)) return false; this.drawn.add(k); p.keys.push(k); return true; }
  drop(p) { for (const k of p.keys) this.drawn.delete(k); this.group.remove(p.group); p.group.traverse(o => { o.geometry?.dispose(); if (o.isSprite) { o.material.map?.dispose(); o.material.dispose(); } }); p.group = null; p.state = 0; this.fans = this.fans.filter(f => f.k !== p.k); this.marks = this.marks.filter(m => m.k !== p.k); this.index(); this.gmemo.clear(); }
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
  // punti della strada per posizione: servono a spianare il terreno e a riconoscere i doppioni
  index() {
    const { A } = this, C = 24; this.hash.clear();
    for (const p of this.parts) { if (p.state !== 2 && p.state !== 1 || !p.dem && p.state === 1 && !p.fit && !p.err) continue; let last = -1e9; for (let i = p.i0; i <= p.i1; i++) { if (A.cum[i] - last < 3) continue; last = A.cum[i]; const k = Math.floor(A.x[i] / C) * 1e6 + Math.floor(A.z[i] / C); let l = this.hash.get(k); if (!l) this.hash.set(k, l = []); l.push([A.x[i], A.z[i], A.y[i], A.w[i] / 2, A.lv[i], A.hd[i]]); } }
  }

  // ---------------------------------------------------------------- la strada percorsa
  road(p) {
    const { A, M } = this, cl = []; let d = -1e9, sg = -1, h0 = 0, a = null;
    const put = (i, x, z, h, q, br) => cl.push({ i, x, z, h, rx: Math.cos(h), rz: Math.sin(h), y: q.y, d: q.d, w: q.w, o: q.o, l: q.l, s: q.s, br, lim: [99, 99] });
    for (let i = p.i0; i <= p.i1; i++) {
      const br = A.seg[i] !== sg; if (!br && (A.cum[i] - d < 0.05 || A.cum[i] - d < 1.2 && Math.abs(A.hd[i] - h0) < 0.06 && i !== p.i1)) continue;
      const q = { i, y: A.y[i], h: A.hd[i], d: A.cum[i], w: A.w[i] / 2, o: A.lane[i], l: A.lean[i], s: A.s[i] };
      // dove la strada gira i campioni sono troppo radi per una linea pulita: un punto ogni 3 gradi, sulla curva che li unisce
      if (!br) { const n = Math.min(10, Math.ceil(Math.max(Math.abs(q.h - a.h) / 0.05, (q.d - a.d) / 8))); for (let k = 1; k < n; k++) { const f = k / n, m = {}; for (const key of ['y', 'h', 'd', 'w', 'o', 'l', 's']) m[key] = a[key] + (q[key] - a[key]) * f; put(a.i, ...between(A, a.i, i, f), m.h, m, false); } }
      put(i, A.x[i], A.z[i], q.h, q, br); a = q; d = q.d; sg = A.seg[i]; h0 = q.h;
    }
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
    // punto esatto a d metri dall'inizio del giro: strisce e tacche sono lunghe quanto devono, non quanto i campioni
    let hint = 0; const at = d => { while (hint < cl.length - 2 && cl[hint + 1].d <= d) hint++; while (hint > 0 && cl[hint].d > d) hint--; const a = cl[hint], b = cl[hint + 1]; if (!b || b.br || d < a.d || d > b.d) return null; const f = (d - a.d) / ((b.d - a.d) || 1), m = k => a[k] + (b[k] - a[k]) * f; return { x: m('x'), y: m('y'), z: m('z'), rx: m('rx'), rz: m('rz'), w: m('w'), o: m('o'), l: m('l'), lv: A.lv[a.i], lim: a.lim }; };
    const from = cl[0].d, to = cl[cl.length - 1].d, every = (s, f) => { for (let k = Math.ceil(from / s); k * s < to; k++) f(k * s, k); };
    const quads = () => { const pos = [], ix = [], col = [], uv = []; return { pos, col, uv, put(a, b, c, d, k) { const n = pos.length / 3; pos.push(...a, ...b, ...c, ...d); if (k) for (const q of k.length === 4 ? k : [k, k, k, k]) col.push(q.r, q.g, q.b); ix.push(n, n + 1, n + 2, n, n + 2, n + 3); }, mesh(mat, to = p.group) { if (!ix.length) return; const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); if (col.length) g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); if (uv.length) g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(ix); const m = new T.Mesh(g, mat); to.add(m); return m; } }; };
    // sulla strada: q punto, r metri a destra dell'asse, h metri sopra
    const on = (q, r, h) => [q.x + q.rx * r, q.y + h, q.z + q.rz * r];

    ribbon(q => [-q.w, 0], q => [q.w, 0], M.road).receiveShadow = true;
    for (const s of [-1, 1]) {
      const a = q => [s * q.w, 0], b = q => [s * (q.w + 0.9), -0.22]; (s < 0 ? ribbon(b, a, M.side) : ribbon(a, b, M.side)).receiveShadow = true;
      ribbon(b, q => [s * (q.w + 1.4), -12], M.wall, null, q => !A.lv[q.i]);                 // muro: si vede solo dove il terreno scende
      ribbon(q => [s * (q.w - 0.2) - 0.06, 0.012], q => [s * (q.w - 0.2) + 0.06, 0.012], M.line);
      ribbon(q => [s * q.w - 0.025, 0.012], q => [s * q.w + 0.025, 0.012], M.edge);
    }
    // mezzeria: strisce di 3 m ogni 7,5, larghe 12 cm, dove c'è posto per due corsie
    { const Q = quads(); every(7.5, d => { let a = at(d); if (!a || a.w < 2.6 || a.o < 0.9 || a.o > a.w * 0.6) return; for (let k = 1; k <= 3; k++) { const b = at(d + k); if (!b) return; Q.put(on(a, -0.06, 0.012), on(a, 0.06, 0.012), on(b, 0.06, 0.012), on(b, -0.06, 0.012)); a = b; } }); Q.mesh(M.line); }
    // la traccia della moto, nella sua corsia, coi colori della velocità
    ribbon(q => [q.o - 0.06, 0.02], q => [q.o + 0.06, 0.02], M.vc, q => this.speedColor(q.s));
    // ponti: spalle e piloni fino al terreno vero
    if (cl.some(q => A.lv[q.i] > 0)) {
      const br = q => A.lv[q.i] > 0; for (const s of [-1, 1]) { ribbon(q => [s * (q.w + 0.4), 0.75], q => [s * (q.w + 0.4), -1.1], M.wall, null, br); ribbon(q => [s * q.w, 0], q => [s * (q.w + 0.4), 0], M.side, null, br); } ribbon(q => [-q.w - 0.4, -1.1], q => [q.w + 0.4, -1.1], M.wall, null, br);
      let last = -1e9; for (const q of cl) if (br(q) && q.d - last > 32) { const h = this.dem(q.x, q.z) - this.base; if (q.y - h > 5) { last = q.d; const H = q.y - 1.1 - h + 1, m = new T.Mesh(new T.BoxGeometry(q.w * 1.1, H, 1.2), M.wall); m.position.set(q.x, q.y - 1.1 - H / 2, q.z); m.rotation.y = -A.hd[q.i]; p.group.add(m); } }
    }
    // il bordo è un righello: una tacca ogni 10 m, lunga ogni 100 coi chilometri del giro
    { const Q = quads(), N = quads(); every(10, (d, k) => {
      const a = at(d - 0.04) || at(d), b = at(d + 0.04) || a; if (!a || a.lv > 0) return; const L = k % 10 ? 0.55 : 1.7; for (const s of [-1, 1]) Q.put(on(a, s * (a.w + 0.04), 0.012), on(a, s * (a.w + L), 0.012), on(b, s * (b.w + L), 0.012), on(b, s * (b.w + 0.04), 0.012));
      if (k % 10) return; const t = (d / 1000).toFixed(1).replace('.', ','), W = 0.52, H = 1.5; let x = 0.55; const e = at(d + 0.35), f = at(d + 0.35 + H); if (!e || !f) return;
      for (const c of t) { const u = GLYPH.indexOf(c), w = c === ',' ? W * 0.55 : W; N.put(on(e, a.w + x, 0.015), on(e, a.w + x + w, 0.015), on(f, a.w + x + w, 0.015), on(f, a.w + x, 0.015)); const pad = c === ',' ? 0.225 : 0; N.uv.push((u + pad) / 11, 0, (u + 1 - pad) / 11, 0, (u + 1 - pad) / 11, 1, (u + pad) / 11, 1); x += w; }
    }); Q.mesh(M.tick); N.mesh(M.text); }
    // ventaglio: ogni 4 m un'asta inclinata dei gradi misurati lì; fra un'asta e l'altra un velo
    const f = new T.Group(), Q = quads(), V = quads(), H = 1.35, cL = new T.Color(INK.left), cR = new T.Color(INK.right), tip = (q, r, h) => { const s = Math.sin(q.l * RAD), c = Math.cos(q.l * RAD); return [q.x + q.rx * (q.o + s * h + c * r), q.y + 0.03 + c * h - s * r, q.z + q.rz * (q.o + s * h + c * r)]; }; f.k = p.k;
    every(4, d => { const q = at(d); if (!q || Math.abs(q.l) <= 6) return; Q.put(tip(q, -0.014, 0), tip(q, 0.014, 0), tip(q, 0.014, H), tip(q, -0.014, H), q.l < 0 ? cL : cR); });
    { let a = null; every(1, d => { const q = at(d), ok = q && Math.abs(q.l) > 6; if (ok && a) { const c = q.l < 0 ? cL : cR; V.put(tip(a, 0, 0), tip(q, 0, 0), tip(q, 0, H), tip(a, 0, H), c); } a = ok ? q : null; }); }
    Q.mesh(M.fan, f); V.mesh(M.veil, f); p.group.add(f); this.fans.push(f);
    for (const c of this.cv) if (c.apex >= p.i0 && c.apex < p.i1) { const i = c.apex, o = -c.dir * (A.w[i] / 2 + 1.6); const m = this.sign(c, A.x[i] + Math.cos(A.hd[i]) * o, A.y[i] - 0.3, A.z[i] + Math.sin(A.hd[i]) * o); m.k = p.k; this.marks.push(m); p.group.add(m); }
    p.cl = cl;
  }

  // ---------------------------------------------------------------- le altre strade: chiare, larghe quanto le loro
  async others(p) {
    const { A, F } = this, cells = new Map(), K = 60, inside = (x, z, R) => { const a = Math.floor(x / K), b = Math.floor(z / K), n = Math.ceil(R / K); let best = Infinity; for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) { const l = cells.get((a + i) * 1e6 + b + j); if (l) for (const q of l) best = Math.min(best, (q[0] - x) ** 2 + (q[1] - z) ** 2); } return best < R * R; }, rest = slices();
    let last = -1e9; for (let i = p.i0; i <= p.i1; i++) { if (A.cum[i] - last < 18) continue; last = A.cum[i]; const k = Math.floor(A.x[i] / K) * 1e6 + Math.floor(A.z[i] / K); if (!cells.has(k)) cells.set(k, []); cells.get(k).push([A.x[i], A.z[i]]); }
    const pos = [], ix = [];
    for (const [tx, ty] of p.list) {
      const t = this.tiles.get(tx + '/' + ty); if (!t) continue; const own = (x, z) => { const [X, Y] = F.toNet(x, z); return Math.floor(X / E) === tx && Math.floor(Y / E) === ty; }, key = tx + '/' + ty; let nl = 0;
      for (const f of t.transportation?.feats || []) {
        if (f.type !== 2 || !ROADS.test(f.p.class) || f.p.brunnel === 'tunnel') continue; const w = roadWidth(f.p.class, f.p.oneway || 0, f.p.ramp) / 2, up = f.p.brunnel === 'bridge';
        for (const g of f.g) {
          const line = nl++, pts = []; for (let i = 0; i < g.length; i += 2) pts.push(F.toXZ(tx * E + g[i], ty * E + g[i + 1])); const uniq = pts.filter((q, i) => !i || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 0.3); if (uniq.length < 2) continue;
          const s = spline(uniq, 4, 50), n = s.x.length; let prev = -1;
          for (let i = 0; i < n; i++) {
            const x = s.x[i], z = s.y[i]; if (!own(x, z) && !own(s.x[Math.max(0, i - 1)], s.y[Math.max(0, i - 1)]) || !inside(x, z, SIDE)) { prev = -1; continue; }
            const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), h = Math.atan2(s.x[b] - s.x[a], -(s.y[b] - s.y[a])), r = this.nearRoad(x, z);
            if (r && r.d < 2.8 && this.same(x, z, h) || this.mine(x, z, h) || !this.claim(p, key, line * 16384 + i)) { prev = -1; continue; }
            const rx = Math.cos(h) * w, rz = Math.sin(h) * w, k = pos.length / 3, y = up ? this.surface(x, z) + 0.12 : null;
            pos.push(x - rx, (y ?? this.surface(x - rx, z - rz) + 0.07), z - rz, x + rx, (y ?? this.surface(x + rx, z + rz) + 0.07), z + rz); if (prev >= 0) ix.push(prev, k, prev + 1, prev + 1, k, k + 1); prev = k;
          }
          await rest(); if (this.dead) return;
        }
      }
    }
    if (!ix.length) return; const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); const m = new T.Mesh(g, this.M.other); m.receiveShadow = true; p.group.add(m);
  }
  mine(x, z, h) { const a = Math.floor(x / 32), b = Math.floor(z / 32); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of this.trace.get((a + i) * 1e6 + b + j) || []) if (q[3].state !== 2 && (q[0] - x) ** 2 + (q[1] - z) ** 2 < 230 && Math.abs(Math.sin(q[2] - h)) < 0.4) return true; return false; }
  same(x, z, h) { const C = 24, l = [], a = Math.floor(x / C), b = Math.floor(z / C); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) l.push(...(this.hash.get((a + i) * 1e6 + b + j) || [])); return l.some(q => (q[0] - x) ** 2 + (q[1] - z) ** 2 < 9 && Math.abs(Math.sin(q[5] - h)) < 0.4); }

  // ---------------------------------------------------------------- terreno: carta, quadretti e curve di livello
  // Una riga si scioglie quando diventa più fitta di un punto dello schermo, così in lontananza non sfarfalla. I quadretti da un metro
  // si vedono attorno alla moto e solo ad andatura lenta (uFine): a 100 all'ora ne passano 28 al secondo e sembrerebbero tornare indietro.
  // Le curve di livello si fermano al mare: una superficie tutta a quota 0 sarebbe tutta «linea».
  land() {
    this.gmemo = new Map(); const c = k => { const q = new T.Color(INK[k]); return new T.Vector3(q.r, q.g, q.b); };
    this.uni = { uAlt: { value: 0 }, uAt: { value: new T.Vector2() }, uFine: { value: 1 }, uGrid: { value: c('grid') }, uTick: { value: c('tick') }, uTick2: { value: c('tick2') } };
    // i muri sono della stessa carta, con una riga a ogni metro di altezza
    const sheet = wall => { const mat = new T.MeshLambertMaterial({ color: INK.paper, side: wall ? T.DoubleSide : T.FrontSide }); mat.customProgramCacheKey = () => wall ? 'muro' : 'foglio'; mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.uni);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
          varying vec3 vW; uniform float uAlt, uFine; uniform vec2 uAt; uniform vec3 uGrid, uTick, uTick2;
          float riga(float v, float s) { float w = fwidth(v); return (1.0 - smoothstep(s, s + 1.0, abs(fract(v - 0.5) - 0.5) / max(w, 1e-5))) * (1.0 - smoothstep(0.12, 0.45, w)); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float r = length(vW.xz - uAt), uno = max(riga(vW.x, 0.1), riga(vW.z, 0.1)) * (1.0 - smoothstep(12.0, 34.0, r)) * uFine, dieci = max(riga(vW.x / 10.0, 0.25), riga(vW.z / 10.0, 0.25)) * (1.0 - smoothstep(120.0, 420.0, r));
          diffuseColor.rgb = mix(diffuseColor.rgb, uGrid, uno); diffuseColor.rgb = mix(diffuseColor.rgb, uTick, dieci * 0.8);
          float a = vW.y + uAlt, m = smoothstep(0.4, 1.6, a) * step(1e-7, fwidth(a)) * smoothstep(14.0, 40.0, r); diffuseColor.rgb = mix(diffuseColor.rgb, uTick2, max(riga(a / 10.0, 0.2) * 0.4, riga(a / 50.0, 0.7) * 0.8) * m);${wall ? '\n          diffuseColor.rgb = mix(diffuseColor.rgb, uTick2, riga(a, 0.1) * 0.55);' : ''}`);
    }; return mat; }, mat = sheet(false); this.M.wall = sheet(true);
    const grid = n => { const g = new T.BufferGeometry(), ix = []; g.setAttribute('position', new T.BufferAttribute(new Float32Array((n + 1) ** 2 * 3), 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array((n + 1) ** 2 * 3), 3)); for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { const a = r * (n + 1) + c, b = a + n + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); } g.setIndex(ix); const m = new T.Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true; this.group.add(m); return m; };
    this.lnear = grid(80); this.lmid = grid(64); this.lfar = grid(64); this.landMat = mat;
  }
  // Maglie attorno al punto: fitta vicino, larga a media distanza, larghissima per i monti in fondo.
  // Un lavoro pesante per fotogramma, così la moto non scatta quando si va avanti; tutti insieme (all) al primo
  // disegno e nel video, dove conta il fotogramma e non il ritmo. v: velocità in m/s, per i quadretti da un metro.
  update(x, z, y, all, v = 0) {
    this.lastY = y; this.busy = false; this.uni.uAt.value.set(x, z); this.uni.uFine.value = 1 - ease((v - 9) / 12); if (this.base == null) return;
    this.uni.uAlt.value = this.base; const sx = Math.round(x / 20) * 20, sz = Math.round(z / 20) * 20, once = f => { f(); this.busy = true; return !all; };
    const fill = (m, n, s, cx, cz, h) => { const p = m.geometry.attributes.position, a = p.array; let k = 0; for (let r = 0; r <= n; r++) for (let c = 0; c <= n; c++, k += 3) { const X = cx + (c - n / 2) * s, Z1 = cz + (r - n / 2) * s; a[k] = X; a[k + 1] = h(X, Z1, r === 0 || c === 0 || r === n || c === n); a[k + 2] = Z1; } p.needsUpdate = true; m.geometry.computeVertexNormals(); };
    if (!this.near0 || Math.abs(sx - this.near0[0]) > 20 || Math.abs(sz - this.near0[1]) > 20) { if (once(() => { this.near0 = [sx, sz]; fill(this.lnear, 80, NEAR, sx, sz, (a, b, rim) => this.groundAt(Math.round(a / NEAR), Math.round(b / NEAR)) - (rim ? 7 : 0)); this.midOf = null; })) return; }
    // la maglia media sta sotto quella vicina: si rifà ogni volta che quella si sposta
    const [nx, nz] = this.near0, mx = Math.round(x / 160) * 160, mz = Math.round(z / 160) * 160;
    if (!this.mid0 || this.midOf !== this.near0 || this.mid0[0] !== mx || this.mid0[1] !== mz) { if (once(() => { if (!this.mid0 || this.mid0[0] !== mx || this.mid0[1] !== mz) this.far0 = null; this.mid0 = [mx, mz]; this.midOf = this.near0; const R = 80 * NEAR / 2; fill(this.lmid, 64, 40, mx, mz, (a, b, rim) => { const h = this.ground(a, b, Math.abs(a - nx) > R + 60 || Math.abs(b - nz) > R + 60), d = Math.min(R - Math.abs(a - nx), R - Math.abs(b - nz)); return h - (d > 0 ? Math.min(14, 3 + d * 0.25) : 0) - (rim ? 25 : 0); }); })) return; }
    const fx = Math.round(x / 1280) * 1280, fz = Math.round(z / 1280) * 1280;
    if (!this.far0) once(() => { this.far0 = [fx, fz]; const [qx, qz] = this.mid0; fill(this.lfar, 64, 320, fx, fz, (a, b) => { const v = this.dem(a, b, 9), h = isNaN(v) ? this.lastY - 6 : v - this.base, d = Math.min(1280 - Math.abs(a - qx), 1280 - Math.abs(b - qz)); return h - (d > -1 ? Math.min(90, 12 + Math.max(0, d) * 0.12) : 0); }); });
  }
  // nomi dei luoghi vicini (paesi, valichi, cime): [{ name, x, z, pass }]
  names(x, z, R = 1500) {
    const out = [], seen = new Set();
    for (const [key, t] of this.tiles) { const [tx, ty] = key.split('/').map(Number); for (const [L, kinds] of [['place', /^(city|town|village|hamlet)$/], ['mountain_peak', /./]]) for (const f of t[L]?.feats || []) { const name = f.p['name:it'] || f.p.name; if (!name || seen.has(name) || !kinds.test(f.p.class || '')) continue; const [px, pz] = this.F.toXZ(tx * E + f.g[0][0], ty * E + f.g[0][1]), d = Math.hypot(px - x, pz - z); if (d < R) { seen.add(name); out.push({ name, x: px, z: pz, d, cls: f.p.class, ele: f.p.ele }); } } }
    return out.sort((a, b) => a.d - b.d);
  }
  // Mappina in scala, nord in alto, come la mappa del giro: size punti di lato in (X, Y) del disegno c, u punti per ogni punto dello schermo
  plan(c, p, size, X = 0, Y = 0, u = 1) {
    const W = 900, R = 165; if (!this.base && this.base !== 0) return;
    if (!this.mini || Math.abs(p.x - this.mini.x) > W / 2 - R - 20 || Math.abs(p.z - this.mini.z) > W / 2 - R - 20 || this.mini.v !== this.ver && !this.busy) {
      const m = this.mini ||= { cv: Object.assign(document.createElement('canvas'), { width: W, height: W }) }, g = m.cv.getContext('2d'), { A } = this; m.x = p.x; m.z = p.z; m.v = this.ver; const x0 = p.x - W / 2, z0 = p.z - W / 2;
      g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = INK.paper; g.fillRect(0, 0, W, W); g.lineCap = g.lineJoin = 'round';
      for (const [key, t] of this.tiles) {
        const [tx, ty] = key.split('/').map(Number), [a, b] = this.F.toXZ(tx * E, ty * E), [c1, d1] = this.F.toXZ((tx + 1) * E, (ty + 1) * E), k = (c1 - a) / E; if (c1 < x0 || a > x0 + W || d1 < z0 || b > z0 + W) continue;
        g.save(); g.setTransform(k, 0, 0, (d1 - b) / E, a - x0, b - z0); g.beginPath(); g.rect(0, 0, E, E); g.clip();
        g.fillStyle = INK.water; for (const f of t.water?.feats || []) if (f.type === 3) g.fill(rings(f.g), 'evenodd');
        for (const f of t.transportation?.feats || []) { if (f.type !== 2 || !ROADS.test(f.p.class)) continue; g.strokeStyle = f.p.class === 'track' || f.p.class === 'service' ? '#e0e0da' : INK.tick; g.lineWidth = Math.max(2.4, roadWidth(f.p.class, f.p.oneway || 0, f.p.ramp) * 0.8) / k; g.stroke(rings(f.g, false)); }
        g.restore();
      }
      const line = (a, b, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); let d = -1e9, sg = -1; for (let i = a; i <= b; i++) { if (A.cum[i] - d < 2.5 && i !== b && A.seg[i] === sg) continue; d = A.cum[i]; if (A.seg[i] !== sg) g.moveTo(A.x[i] - x0, A.z[i] - z0); else g.lineTo(A.x[i] - x0, A.z[i] - z0); sg = A.seg[i]; } g.stroke(); };
      for (const q of this.parts) if (Math.abs(q.k - this.now) < 3) line(q.i0, q.i1, INK.text, 6);
      for (const v of this.cv) if (Math.abs(A.x[v.apex] - p.x) < W && Math.abs(A.z[v.apex] - p.z) < W && this.parts[this.sectionOf(v.apex)].state === 2) line(v.i0, v.i1, v.dir < 0 ? INK.left : INK.right, 6);
    }
    const k = size / (2 * R), m = this.mini, h = size / 2;
    c.save(); c.beginPath(); c.rect(X, Y, size, size); c.clip(); c.fillStyle = INK.paper; c.fillRect(X, Y, size, size); c.drawImage(m.cv, X + h - (p.x - m.x + W / 2) * k, Y + h - (p.z - m.z + W / 2) * k, W * k, W * k);
    c.translate(X + h, Y + h); c.rotate(p.hd); c.beginPath(); c.moveTo(0, -7.5 * u); c.lineTo(5 * u, 5.6 * u); c.lineTo(0, 2.8 * u); c.lineTo(-5 * u, 5.6 * u); c.closePath(); c.fillStyle = INK.text; c.strokeStyle = INK.paper; c.lineWidth = 2.6 * u; c.stroke(); c.fill(); c.restore();
    c.save(); c.strokeStyle = INK.tick; c.lineWidth = u; c.strokeRect(X + u / 2, Y + u / 2, size - u, size - u);
    const px = X + 8 * u, py = Y + size - 8 * u, b = 100 * k; c.fillStyle = 'rgba(247,247,244,.86)'; c.fillRect(px - 4 * u, py - 17 * u, b + 8 * u, 21 * u); c.fillStyle = c.strokeStyle = INK.text; c.lineWidth = 1.4 * u; c.beginPath(); c.moveTo(px, py - 4 * u); c.lineTo(px, py); c.lineTo(px + b, py); c.lineTo(px + b, py - 4 * u); c.stroke();
    c.font = `600 ${11 * u}px Archivo, "Arial Narrow", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText('100 m', px + b / 2, py - 5 * u); c.textAlign = 'right'; c.fillText('N', X + size - 7 * u, Y + 14 * u); c.restore();
  }
  // cosa si vede oltre alla strada: il ventaglio della piega e i cartelli alla corda
  show(fan, marks) { for (const f of this.fans) f.visible = fan; for (const m of this.marks) m.visible = marks; }
  dispose() { this.dead = true; this.M.text.map.dispose(); this.tiles.clear(); this.dems.clear(); this.gmemo.clear(); }
}
const NEAR = 5, GLYPH = '0123456789,';
// le cifre dei chilometri sul bordo della strada: una striscia sola per tutte
function digits() {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 11 * 64; c.height = 128; g.fillStyle = '#fff'; g.font = '700 128px Archivo, "Arial Narrow", sans-serif'; try { g.fontStretch = 'extra-condensed'; } catch {} g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  [...GLYPH].forEach((d, k) => g.fillText(d, k * 64 + 32, 112, 60)); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t;
}
const breathe = () => new Promise(r => setTimeout(r, 0));
// Lavoro a fette: si ferma a respirare solo quando la fetta è durata più di 7 ms, così il replay non scatta
const slices = () => { let t = performance.now(); return async () => { if (performance.now() - t > 7) { await breathe(); t = performance.now(); } }; };
// niente closePath: a ogni anello il browser ricalcola l'ingombro di tutto il tracciato
function rings(g, close = true) { const p = new Path2D(); for (const r of g) { p.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) p.lineTo(r[i], r[i + 1]); if (close) p.lineTo(r[0], r[1]); } return p; }
