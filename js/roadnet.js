// Rete stradale sul telefono: le strade dei riquadri vettoriali (js/mvt.js) diventano un grafo, e sul grafo
// si cerca il percorso da un punto a un altro. Serve ai collegamenti del giro ad anello: nessun servizio di
// percorsi esterno, nessuna chiave. Si evitano le autostrade e si preferiscono le provinciali.
// Modulo puro: chi lo usa gli passa la funzione che carica un riquadro (nell'app loadTile di mvt.js).
import { lonToX, latToY, xToLon, yToLat } from './mvt.js';

const E = 4096, RAD = Math.PI / 180;
// classe → [km/h tipici in moto, quanto pesa rispetto a una strada che piace]
const CLS = { motorway: [105, 2.6], trunk: [75, 1.3], primary: [60, 1.08], secondary: [54, 1], tertiary: [47, 1], minor: [30, 1.35] };
// solo per agganciare una traccia (js/roadfit.js): lì contano anche vie di servizio, sterrate e piste
const MORE = { service: [15, 3], track: [15, 4], raceway: [80, 1], busway: [30, 3] };
const VMAX = 105 / 3.6;

// Taglia la linea ai bordi del riquadro (oltre c'è già il riquadro accanto): chiama put con ogni pezzo.
function clip(g, put) {
  let cur = [];
  const cut = (x0, y0, x1, y1) => {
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

// la linea passa in una delle celle che interessano? (un controllo ogni 60 unità circa)
function touches(g, X0, Y0, near) {
  for (let i = 0; i + 3 < g.length; i += 2) { const dx = g[i + 2] - g[i], dy = g[i + 3] - g[i + 1], n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 60) || 1; for (let k = 0; k <= n; k++) if (near(X0 + g[i] + dx * k / n, Y0 + g[i + 1] + dy * k / n)) return true; }
  return false;
}

export class RoadNet {
  constructor(z = 12, { all = false } = {}) { this.z = z; this.all = all; this.lines = []; this.built = false; }
  // feats: elementi del livello "transportation" del riquadro tx, ty; near(x, y): vicino a una partenza o a
  // un arrivo. Nelle città, lontano da lì, le vie minori non servono (e sono quasi tutto il peso)
  add(tx, ty, feats, near = null) {
    const X0 = tx * E, Y0 = ty * E, dense = near && (feats || []).reduce((n, f) => n + (f.p.class === 'minor' ? f.g.length : 0), 0) > 500;
    for (const f of feats || []) {
      const c = CLS[f.p.class] || (this.all && MORE[f.p.class]);
      if (f.type !== 2 || !c || (!this.all && (f.p.access === 'no' || f.p.access === 'private' || f.p.surface === 'unpaved'))) continue;
      const thin = dense && f.p.class === 'minor';
      const lv = f.p.brunnel === 'bridge' ? 1 : f.p.brunnel === 'tunnel' ? -1 : 0;
      for (const g of f.g) if (this.all ? !near || touches(g, X0, Y0, near) : !thin || near(X0 + g[0], Y0 + g[1])) clip(g, q => {
        const p = new Float64Array(q.length); for (let i = 0; i < q.length; i += 2) { p[i] = q[i] + X0; p[i + 1] = q[i + 1] + Y0; }
        this.lines.push({ c, cls: f.p.class, lv, one: f.p.oneway || 0, ramp: !!f.p.ramp, p, cuts: [] });
      });
    }
  }
  // Innesti: capi uguali o a un passo da un'altra linea, e incroci a raso (non fra ponti e strade sotto).
  build() {
    const L = this.lines, C = 64, W = 2 ** 26, seg = new Map(), key = (x, y) => Math.floor(x / C) * W + Math.floor(y / C);
    if (!L.length) { this.nodes = []; this.built = true; return this; }
    const each = (x0, y0, x1, y1, fn) => { const a = Math.floor(Math.min(x0, x1) / C), b = Math.floor(Math.max(x0, x1) / C), c = Math.floor(Math.min(y0, y1) / C), d = Math.floor(Math.max(y0, y1) / C); for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) fn(i * W + j); };
    L.forEach((l, li) => { const p = l.p; for (let i = 0; i + 3 < p.length; i += 2) each(p[i], p[i + 1], p[i + 2], p[i + 3], k => { let a = seg.get(k); if (!a) seg.set(k, a = []); a.push(li, i); }); });
    this.seg = seg; this.key = key;
    const edge = v => Math.abs(v - Math.round(v / E) * E) < 0.01;
    // capo di linea vicino al fianco di un'altra: innesto a T (la semplificazione può aver tolto il vertice)
    L.forEach((l, li) => {
      const p = l.p, n = p.length;
      for (const [x, y] of [[p[0], p[1]], [p[n - 2], p[n - 1]]]) {
        const R = edge(x) || edge(y) ? 6 : 3.2, done = new Set();
        each(x - R, y - R, x + R, y + R, k => { const a = seg.get(k); if (!a) return; for (let q = 0; q < a.length; q += 2) {
          const mi = a[q], i = a[q + 1]; if (mi === li || done.has(mi * 4096 + i)) continue; done.add(mi * 4096 + i);
          const m = L[mi].p, ax = m[i], ay = m[i + 1], dx = m[i + 2] - ax, dy = m[i + 3] - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
          const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
          if (d <= R) L[mi].cuts.push([i / 2 + t, x, y]);
        } });
      }
    });
    // incroci in mezzo a due linee, solo allo stesso livello
    const seen = new Set();
    for (const a of seg.values()) for (let q = 0; q < a.length; q += 2) for (let r = q + 2; r < a.length; r += 2) {
      const la = L[a[q]], lb = L[a[r]]; if (la === lb || la.lv !== lb.lv) continue;
      const i = a[q + 1], j = a[r + 1], A = la.p, B = lb.p;
      const x1 = A[i], y1 = A[i + 1], x2 = A[i + 2], y2 = A[i + 3], x3 = B[j], y3 = B[j + 1], x4 = B[j + 2], y4 = B[j + 3], den = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
      if (Math.abs(den) < 1e-9) continue;
      const t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / den, u = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / den;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const k = a[q] * 1e9 + i * 1e4 + a[r] + j / 1e4; if (seen.has(k)) continue; seen.add(k);
      const x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t; la.cuts.push([i / 2 + t, x, y]); lb.cuts.push([j / 2 + u, x, y]);
    }
    // nodi: punti di taglio e capi, uniti se distano meno di circa 5 m
    const nx = [], ny = [], grid = new Map(), G = 4, gk = (i, j) => i * W * 16 + j;
    const node = (x, y) => {
      const i = Math.floor(x / G), j = Math.floor(y / G); let best = -1, bd = 3.2;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const n of grid.get(gk(i + a, j + b)) || []) { const d = Math.hypot(nx[n] - x, ny[n] - y); if (d < bd) { bd = d; best = n; } }
      if (best >= 0) return best;
      const n = nx.length; nx.push(x); ny.push(y); const k = gk(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(n); return n;
    };
    const adj = [], edges = [];                       // edge: { a, b, len m, sec, cost, line, k0, k1 }
    const link = (n, e) => { (adj[n] ||= []).push(e); };
    const mu = 40075016.7 * Math.cos(yToLat(L[0].p[1] / E, this.z) * RAD) / (2 ** this.z * E);   // metri per unità
    this.mu = mu;
    L.forEach((l, li) => {
      const p = l.p, m = p.length / 2 - 1, cuts = l.cuts.concat([[0, p[0], p[1]], [m, p[m * 2], p[m * 2 + 1]]]).sort((a, b) => a[0] - b[0]);
      let k0 = cuts[0][0], n0 = node(cuts[0][1], cuts[0][2]); l.edges = [];
      for (let q = 1; q < cuts.length; q++) {
        const [k1, x, y] = cuts[q], n1 = node(x, y); if (n1 === n0 && k1 - k0 < 0.5) continue;
        let len = 0, [px, py] = this.pt(p, k0);
        for (let i = Math.floor(k0) + 1; i <= Math.ceil(k1); i++) { const [cx, cy] = i >= k1 ? this.pt(p, k1) : [p[i * 2], p[i * 2 + 1]]; len += Math.hypot(cx - px, cy - py); px = cx; py = cy; }
        len *= mu; const sec = len / (l.c[0] * (l.ramp ? 0.6 : 1) / 3.6), e = edges.length;
        edges.push({ a: n0, b: n1, len, sec, cost: sec * l.c[1] * this.fun(l), li, k0, k1 }); l.edges.push(e);
        if (l.one !== -1) link(n0, e * 2); if (l.one !== 1) link(n1, e * 2 + 1);     // pari: nel verso della linea
        n0 = n1; k0 = k1;
      }
    });
    Object.assign(this, { nx, ny, adj, edges, built: true });
    return this;
  }
  // a parità di tempo si sceglie la strada con più curve: fino al 15% di vantaggio, mai alle vie minori
  fun(l) {
    if (l.f) return l.f; const p = l.p; let g = 0, len = 0;
    if (l.cls !== 'minor' && l.cls !== 'motorway') for (let i = 2; i < p.length; i += 2) {
      const dx = p[i] - p[i - 2], dy = p[i + 1] - p[i - 1]; len += Math.hypot(dx, dy);
      if (i + 2 < p.length) { let a = Math.abs(Math.atan2(p[i + 3] - p[i + 1], p[i + 2] - p[i]) - Math.atan2(dy, dx)); if (a > Math.PI) a = 2 * Math.PI - a; if (a < 1.2) g += a; }
    }
    const k = len ? g / RAD / (len * this.mu / 1000) : 0;               // gradi di curva al km
    return l.f = len * this.mu > 300 ? 1 - 0.15 * Math.min(1, k / 400) : 1;
  }
  pt(p, k) { const i = Math.min(Math.floor(k), p.length / 2 - 2), t = k - i; return [p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * t, p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * t]; }
  xy(lat, lon) { return [lonToX(lon, this.z) * E, latToY(lat, this.z) * E]; }
  ll(x, y) { return [yToLat(y / E, this.z), xToLon(x / E, this.z)]; }
  // Punto della rete più vicino: { e: pezzo, k: posizione lungo la linea, d: metri }
  nearest(lat, lon, max = 1500, big = false) {
    const [x, y] = this.xy(lat, lon), C = 64, W = 2 ** 26, R = Math.ceil(max / this.mu / C), cx = Math.floor(x / C), cy = Math.floor(y / C); let best = null;
    for (let r = 0; r <= R; r++) {
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const a = this.seg.get((cx + i) * W + cy + j); if (!a) continue;
        for (let q = 0; q < a.length; q += 2) {
          const l = this.lines[a[q]], s = a[q + 1], p = l.p; if (l.cls === 'motorway' || (big && l.cls === 'minor')) continue;
          const ax = p[s], ay = p[s + 1], dx = p[s + 2] - ax, dy = p[s + 3] - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0, d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
          if (!best || d < best.d) best = { li: a[q], k: s / 2 + t, d };
        }
      }
      if (best && best.d < r * C) break;
    }
    if (!best) return null;
    const e = this.lines[best.li].edges.find(q => this.edges[q].k0 <= best.k + 1e-9 && this.edges[q].k1 >= best.k - 1e-9);
    return e == null ? null : { e, k: best.k, d: best.d * this.mu };
  }
  // Percorso da A a B (lat, lon): { line: [[lat, lon]…], m, s } oppure null. A*, costo = tempo × gradimento.
  // Se il punto cade in una via chiusa (zona pedonale, senso unico cieco) si riparte dalla prima strada vera
  route(A, B, { max = 1500 } = {}) {
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const s = this.nearest(A[0], A[1], max, !!a), g = this.nearest(B[0], B[1], max, !!b), r = s && g && this.search(s, g, B);
      if (r) return r;
    }
    return null;
  }
  search(s, g, B) {
    const { edges, adj, nx, ny, mu, lines } = this, N = nx.length, cost = new Float64Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), [gx, gy] = this.xy(B[0], B[1]);
    const h = n => Math.hypot(nx[n] - gx, ny[n] - gy) * mu / VMAX, heap = [];
    const push = (n, f) => { let i = heap.length; heap.push([f, n]); while (i) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; } };
    const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } } return t; };
    const E1 = edges[s.e], E2 = edges[g.e], part = (e, k) => (e.k1 > e.k0 ? (k - e.k0) / (e.k1 - e.k0) : 0), o1 = lines[E1.li].one, o2 = lines[E2.li].one;
    const fs = part(E1, s.k), fg = part(E2, g.k);
    // stesso pezzo: si va dritti
    if (s.e === g.e && ((g.k >= s.k && o1 !== -1) || (g.k <= s.k && o1 !== 1))) { const q = this.cut(E1, s.k, g.k); return { line: q, m: E1.len * Math.abs(fg - fs), s: E1.sec * Math.abs(fg - fs) }; }
    if (o1 !== -1) { cost[E1.b] = E1.cost * (1 - fs); from[E1.b] = -2; push(E1.b, cost[E1.b] + h(E1.b)); }
    if (o1 !== 1 && E1.cost * fs < cost[E1.a]) { cost[E1.a] = E1.cost * fs; from[E1.a] = -2; push(E1.a, cost[E1.a] + h(E1.a)); }
    let best = Infinity, last = -1; const done = new Uint8Array(N);
    while (heap.length) {
      const [f, n] = pop(); if (f >= best) break; if (done[n]) continue; done[n] = 1;
      if (n === E2.a && o2 !== -1 && cost[n] + E2.cost * fg < best) { best = cost[n] + E2.cost * fg; last = n; }
      if (n === E2.b && o2 !== 1 && cost[n] + E2.cost * (1 - fg) < best) { best = cost[n] + E2.cost * (1 - fg); last = n; }
      const pe = from[n] >= 0 ? lines[edges[from[n] >> 1].li] : null;
      for (const q of adj[n] || []) {
        const e = edges[q >> 1], to = q & 1 ? e.a : e.b; if (done[to]) continue;
        // cambiare strada costa qualche secondo: il percorso resta sulla strada principale
        const c = cost[n] + e.cost + (pe && pe.c !== lines[e.li].c ? 5 : 0); if (c < cost[to]) { cost[to] = c; from[to] = q; push(to, c + h(to)); }
      }
    }
    if (last < 0) return null;
    const path = []; for (let n = last; from[n] >= 0;) { const q = from[n]; path.push(q); n = q & 1 ? edges[q >> 1].b : edges[q >> 1].a; }
    path.reverse();
    const first = path.length ? (path[0] & 1 ? edges[path[0] >> 1].b : edges[path[0] >> 1].a) : last;
    const out = [], add = l => { for (const p of l) { const z = out[out.length - 1]; if (!z || Math.abs(z[0] - p[0]) > 1e-7 || Math.abs(z[1] - p[1]) > 1e-7) out.push(p); } };
    let m = 0, sec = 0; const go = (e, f) => { m += e.len * f; sec += e.sec * f; };
    // dal punto di partenza al primo nodo: nel verso della linea se il nodo è il suo secondo capo
    const fwd = first === E1.b && !(first === E1.a && E1.cost * fs < E1.cost * (1 - fs));
    add(this.cut(E1, s.k, fwd ? E1.k1 : E1.k0)); go(E1, fwd ? 1 - fs : fs);
    for (const q of path) { const e = edges[q >> 1]; add(q & 1 ? this.cut(e, e.k1, e.k0) : this.cut(e, e.k0, e.k1)); go(e, 1); }
    const inA = last === E2.a && !(last === E2.b && E2.cost * (1 - fg) < E2.cost * fg);
    add(this.cut(E2, inA ? E2.k0 : E2.k1, g.k)); go(E2, inA ? fg : 1 - fg);
    return { line: out, m, s: sec };
  }
  // tratto di linea fra due posizioni, nel verso dato, in lat e lon
  cut(e, a, b) {
    const p = this.lines[e.li].p, out = [], put = k => { const [x, y] = this.pt(p, k); out.push(this.ll(x, y)); };
    put(a); if (b > a) for (let i = Math.floor(a) + 1; i < b; i++) put(i); else for (let i = Math.ceil(a) - 1; i > b; i--) put(i); put(b);
    return out;
  }
}

// Riquadri da caricare per andare da un punto all'altro: quelli attorno alla linea d'aria.
export function corridor(A, B, z = 12) {
  const x0 = lonToX(A[1], z), y0 = latToY(A[0], z), x1 = lonToX(B[1], z), y1 = latToY(B[0], z), dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy);
  const km = 40075 * Math.cos((A[0] + B[0]) / 2 * RAD) / 2 ** z, w = Math.max(5 / km, l * 0.2) + 0.5, out = [];
  for (let x = Math.floor(Math.min(x0, x1) - w); x <= Math.max(x0, x1) + w; x++) for (let y = Math.floor(Math.min(y0, y1) - w); y <= Math.max(y0, y1) + w; y++) {
    const cx = x + 0.5 - x0, cy = y + 0.5 - y0, t = l ? Math.max(0, Math.min(1, (cx * dx + cy * dy) / (l * l))) : 0;
    if (Math.hypot(cx - dx * t, cy - dy * t) <= w) out.push([x, y]);
  }
  return out;
}
// Percorsi fra più coppie di punti con una rete sola. load(z, x, y) → riquadro decodificato o null.
// Restituisce un elenco lungo come pairs, con null dove il percorso non si trova.
export async function connect(pairs, load, { z = 12 } = {}) {
  const need = new Map(); for (const [a, b] of pairs) for (const [x, y] of corridor(a, b, z)) need.set(x + '/' + y, [x, y]);
  const list = [...need.values()], net = new RoadNet(z); let i = 0, miss = 0;
  const ends = pairs.flat().map(p => net.xy(p[0], p[1])), R = 2500 / (40075016.7 * Math.cos(pairs[0][0][0] * RAD) / (2 ** z * E));
  const near = (x, y) => ends.some(e => Math.abs(e[0] - x) < R && Math.abs(e[1] - y) < R);
  await Promise.all(Array.from({ length: 6 }, async () => { while (i < list.length) { const [x, y] = list[i++]; try { const t = await load(z, x, y); if (t) net.add(x, y, t.transportation?.feats, near); } catch { miss++; } } }));
  if (miss > list.length * 0.2) throw new Error('strade non scaricate');
  net.build();
  const out = []; for (const [a, b] of pairs) { out.push(net.route(a, b)); await new Promise(r => setTimeout(r)); }
  return out;
}
