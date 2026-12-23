// Aggancio della traccia alle strade della mappa: il GPS sbaglia di qualche metro, OpenStreetMap ha la forma
// vera. Per ogni punto si cercano le strade vicine e si sceglie la catena più credibile (Viterbi: distanza,
// direzione, metri percorsi contro metri di strada); poi la moto corre sulla strada disegnata, alla velocità
// misurata. Dove nessuna strada torna (piazzali, sterrati non mappati) resta la traccia del GPS.
// Modulo puro: assi del replay (js/path3d.js), x = est, z = sud, in metri. Prove in test/track-tests.mjs.
import { RoadNet } from './roadnet.js';
import { lonToX, latToY, xToLon, yToLat } from './mvt.js';

export const Z = 14;
const E = 4096, RAD = Math.PI / 180;
// larghezza tipica dell'asfalto per tipo di strada (m): OpenStreetMap quasi mai la dice. È un disegno.
const WIDTH = { motorway: 11, trunk: 9, primary: 7.5, secondary: 7, tertiary: 6.2, minor: 5.4, service: 4.2, track: 3, raceway: 11, busway: 7 };
export function roadWidth(cls, one = 0, ramp = false) { const w = WIDTH[cls] || 5; return ramp ? 5.5 : one && cls !== 'motorway' && cls !== 'raceway' ? Math.max(4.2, w * 0.82) : w; }
// dove sta la moto rispetto all'asse (m, + a destra): al centro della sua corsia
export const laneOf = (w, one) => (one ? (w >= 9 ? 1.9 : 0) : w >= 4.6 ? w / 4 : 0);

// ------------------------------------------------------------------ dal percorso alla rete e ritorno
export function frame(A) {
  const kx = 111320 * Math.cos(A.la0 * RAD), ky = 111320;
  return {
    toNet: (x, z) => [lonToX(A.lo0 + x / kx, Z) * E, latToY(A.la0 - z / ky, Z) * E],
    toXZ: (X, Y) => [(xToLon(X / E, Z) - A.lo0) * kx, -(yToLat(Y / E, Z) - A.la0) * ky],
    ll: (x, z) => [A.la0 - z / ky, A.lo0 + x / kx],
  };
}
// Riquadri z14 toccati dai campioni i0…i1, con un margine in metri attorno
export function tilesOf(A, i0, i1, pad = 60) {
  const F = frame(A), out = new Map(); let last = -1e9;
  for (let i = i0; i <= i1; i++) {
    if (A.cum[i] - last < 40 && i !== i1) continue; last = A.cum[i];
    for (const [dx, dz] of [[-pad, -pad], [pad, -pad], [-pad, pad], [pad, pad]]) { const [X, Y] = F.toNet(A.raw.x[i] + dx, A.raw.z[i] + dz), x = Math.floor(X / E), y = Math.floor(Y / E); out.set(x + '/' + y, [x, y]); }
  }
  return [...out.values()];
}

// ------------------------------------------------------------------ catena più credibile
const SIG = 7, REACH = 34, OFF = 5, SWITCH = 16, BETA = 3;
const LEVEL = { service: 0.5, track: 0.8, minor: 0.15 };
// pts: [{ x, y (unità della rete), d (metri percorsi), h (direzione dal nord, rad) }] → per ognuno { li, k, e } o null
export function matchTrace(net, pts) {
  const { lines, edges, mu, nx } = net; if (!nx?.length) return { at: pts.map(() => null), path: [] };
  const C = 64, W = 2 ** 26, R = REACH / mu, cells = Math.ceil(R / C);
  for (const l of lines) if (!l.S) { const n = l.p.length / 2, S = l.S = new Float64Array(n); for (let i = 1; i < n; i++) S[i] = S[i - 1] + Math.hypot(l.p[i * 2] - l.p[i * 2 - 2], l.p[i * 2 + 1] - l.p[i * 2 - 1]) * mu; }
  if (!net.both) { net.both = Array.from({ length: nx.length }, () => []); edges.forEach((e, i) => { net.both[e.a].push(i * 2); net.both[e.b].push(i * 2 + 1); }); }
  const along = (l, k) => { const i = Math.min(Math.floor(k), l.S.length - 2); return l.S[i] + (l.S[i + 1] - l.S[i]) * (k - i); };
  const find = p => {
    const cx = Math.floor(p.x / C), cy = Math.floor(p.y / C), hit = new Map();
    for (let i = -cells; i <= cells; i++) for (let j = -cells; j <= cells; j++) {
      const a = net.seg.get((cx + i) * W + cy + j); if (!a) continue;
      for (let q = 0; q < a.length; q += 2) {
        const li = a[q], s = a[q + 1], id = li * 65536 + s; if (hit.has(id)) continue;
        const l = lines[li], g = l.p, ax = g[s], ay = g[s + 1], dx = g[s + 2] - ax, dy = g[s + 3] - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / l2)) : 0;
        const d = Math.hypot(ax + dx * t - p.x, ay + dy * t - p.y) * mu; if (d > REACH) { hit.set(id, null); continue; }
        let c = d * d / (2 * SIG * SIG) + (LEVEL[l.cls] || 0);
        if (p.h != null && l2) {
          let u = Math.abs(Math.atan2(dx, -dy) - p.h) % (2 * Math.PI); if (u > Math.PI) u = 2 * Math.PI - u;       // 0 = stesso verso
          const v = Math.min(u, Math.PI - u) / RAD; c += Math.min(4.5, v * v / 1250);
          if (l.one && (l.one > 0 ? u : Math.PI - u) > 2) c += 2.5;                                                  // contromano
        }
        hit.set(id, { li, k: s / 2 + t, c });
      }
    }
    // della stessa linea si tiene un candidato per ogni punto di avvicinamento (nei tornanti sono due)
    const list = [...hit.values()].filter(Boolean).sort((a, b) => a.c - b.c), out = [];
    for (const c of list) { if (out.some(o => o.li === c.li && Math.abs(along(lines[c.li], o.k) - along(lines[c.li], c.k)) < 25)) continue; out.push(c); if (out.length === 7) break; }
    for (const c of out) { const l = lines[c.li]; c.s = along(l, c.k); c.e = l.edges.find(q => edges[q].k0 <= c.k + 1e-9 && edges[q].k1 >= c.k - 1e-9); c.sa = c.e == null ? 0 : along(l, edges[c.e].k0); }
    return out.filter(c => c.e != null);
  };
  // nodi raggiungibili entro lim metri dal punto p: nodo → [metri, pezzo percorso (e × 2 + verso), nodo prima]
  const spread = (p, lim) => {
    const E1 = edges[p.e], D = new Map(), Q = [], put = (n, d, q, f) => { const o = D.get(n); if (d <= lim && (!o || d < o[0])) { D.set(n, [d, q, f]); Q.push([d, n]); } };
    put(E1.a, p.s - p.sa, -1, -1); put(E1.b, E1.len - (p.s - p.sa), -1, -1);
    while (Q.length) { let m = 0; for (let i = 1; i < Q.length; i++) if (Q[i][0] < Q[m][0]) m = i; const [d, n] = Q[m]; Q[m] = Q[Q.length - 1]; Q.pop(); if (D.get(n)[0] < d) continue; for (const q of net.both[n]) { const e = edges[q >> 1]; put(q & 1 ? e.a : e.b, d + e.len, q, n); } }
    return D;
  };
  const reach = (D, q) => { const e = edges[q.e], a = D.get(e.a), b = D.get(e.b), da = a ? a[0] + q.s - q.sa : Infinity, db = b ? b[0] + e.len - (q.s - q.sa) : Infinity; return da <= db ? [da, e.a] : [db, e.b]; };

  const T = []; let prev = null;
  for (let j = 0; j < pts.length; j++) {
    const cand = find(pts[j]), cur = { cand, cost: [], from: [], off: 0, offFrom: -1 }, gap = j && pts[j].brk;
    if (!prev || gap) { const base = prev ? Math.min(prev.off, ...prev.cost) : 0; cur.off = base + OFF; cand.forEach((c, i) => { cur.cost[i] = base + c.c; cur.from[i] = -2; }); cur.offFrom = -2; }
    else {
      const moved = pts[j].d - pts[j - 1].d, lim = moved * 1.6 + 30; let bi = -1, bc = Infinity; prev.cost.forEach((c, i) => { if (c < bc) { bc = c; bi = i; } });
      cur.off = Math.min(prev.off, bc + SWITCH) + OFF; cur.offFrom = prev.off <= bc + SWITCH ? -1 : bi;
      cand.forEach((c, i) => { cur.cost[i] = prev.off + SWITCH + c.c; cur.from[i] = -1; });
      if (cand.length) prev.cand.forEach((p, i) => {
        if (prev.cost[i] > bc + 40) return; let D = null;
        cand.forEach((c, q) => {
          let r = p.e === c.e ? Math.abs(c.s - p.s) : Infinity;
          if (r > moved + 4 && p.e !== c.e) { D ||= spread(p, lim); r = Math.min(r, reach(D, c)[0]); }
          if (r > lim) return; const v = prev.cost[i] + Math.min(12, Math.abs(r - moved) / BETA) + c.c; if (v < cur.cost[q]) { cur.cost[q] = v; cur.from[q] = i; }
        });
      });
    }
    T.push(prev = cur);
  }
  // all'indietro
  const at = new Array(pts.length).fill(null); let k = -1;
  { const l = T[T.length - 1]; let b = l.off; l.cost.forEach((c, i) => { if (c < b) { b = c; k = i; } }); }
  const starts = new Uint8Array(pts.length);
  for (let j = pts.length - 1; j >= 0; j--) {
    const c = T[j]; if (k >= 0) at[j] = c.cand[k]; const f = k >= 0 ? c.from[k] : c.offFrom;
    if (f === -2) { starts[j] = 1; if (j) { const l = T[j - 1]; let b = l.off; k = -1; l.cost.forEach((v, i) => { if (v < b) { b = v; k = i; } }); } } else k = f;
  }
  // Un punto dell'altro: pezzi [linea, da, a] da p a q lungo la rete, e metri
  const route = (D, p, q) => {
    if (p.li === q.li && p.e === q.e) return { step: [[q.li, p.k, q.k]], m: Math.abs(q.s - p.s) };
    const [m, end] = reach(D, q); if (!D.has(end)) return null; const chain = [], step = []; let n = end;
    while (D.get(n)[1] >= 0) { chain.push(D.get(n)[1]); n = D.get(n)[2]; }
    const e0 = edges[p.e], eq = edges[q.e]; step.push([p.li, p.k, n === e0.a ? e0.k0 : e0.k1]);
    for (const c of chain.reverse()) { const e = edges[c >> 1]; step.push(c & 1 ? [e.li, e.k1, e.k0] : [e.li, e.k0, e.k1]); }
    step.push([q.li, end === eq.a ? eq.k0 : eq.k1, q.k]); return { step, m };
  };
  // Buchi: in gallerie e gole il GPS va alla deriva, e magari si attacca all'altro braccio del tornante. Se fra
  // due pezzi sicuri c'è una strada lunga quanto i metri fatti si passa di lì, scartando ciò che sta in mezzo e
  // i capi sporchi (fino a 14 punti). Se contachilometri e GPS non tornano fra loro basta una lunghezza credibile.
  const seg = [], link = new Map(); at.forEach((q, j) => { if (!q) return; if (!j || !at[j - 1] || starts[j]) seg.push([j, j]); else seg[seg.length - 1][1] = j; });
  const cutAt = new Set(pts.map((p, j) => (p.brk ? j : -1))), broken = (a, b) => { for (let j = a + 1; j <= b; j++) if (cutAt.has(j)) return true; return false; };
  for (let a = 0; a < seg.length - 1; a++) for (let b = a + 1; b <= Math.min(seg.length - 1, a + 3); b++) {
    const A1 = seg[a][1], B0 = seg[b][0], gap = pts[B0].d - pts[A1].d; if (gap > 4000 || broken(A1, B0)) break;
    let mid = 0; for (let k = a + 1; k < b; k++) mid += pts[seg[k][1]].d - pts[seg[k][0]].d; if (mid > gap * 0.85) continue;
    let best = null, gps = 0; for (let i = A1 + 1; i <= B0; i++) gps += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) * mu;
    for (let u = 0; u <= 14 && A1 - u > seg[a][0]; u++) {
      const p = at[A1 - u], D = spread(p, (gap + 260) * 1.4 + 30);
      for (let v = 0; v <= 14 && B0 + v < seg[b][1]; v++) { const q = at[B0 + v], r = p.e === q.e ? Math.abs(q.s - p.s) : reach(D, q)[0], m = pts[B0 + v].d - pts[A1 - u].d, e = Math.abs(r - m) + (u + v) * 1.5; if (Math.abs(r - m) < Math.max(18, m * 0.08) && (!best || e < best.e)) best = { e, i: A1 - u, j: B0 + v, D }; if (!u && !v && b === a + 1 && Math.abs(gps - m) > Math.max(30, m * 0.15) && r > Math.min(gps, m) * 0.7 && r < Math.max(gps, m) * 1.25 + 30) best = { e: 400, i: A1, j: B0, D }; }
    }
    if (!best) continue;
    const r = route(best.D, at[best.i], at[best.j]); if (!r) continue;
    for (let j = best.i + 1; j < best.j; j++) at[j] = null; link.set(best.j, { from: best.i, step: r.step }); a = b - 1; break;
  }
  // pezzi di linea percorsi, a catene: { j0: indice del primo punto, steps: per ogni punto i pezzi [linea, da, a],
  // null dove la posizione va interpolata }
  const path = []; let run = null, cur = null, dir = 0;
  for (let j = 0; j < pts.length; j++) {
    const q = at[j], l = link.get(j); if (l && run) { for (let i = l.from + 1; i < j; i++) run.steps.push(null); run.steps.push(l.step); const z = l.step[l.step.length - 1]; dir = Math.sign(z[2] - z[1]) || dir; cur = q; continue; }
    if (!q) { let k = j; while (k < pts.length && !at[k]) k++; if (!link.has(k)) run = null; continue; }
    if (!run || starts[j] || pts[j].brk) { run = { j0: j, steps: [[[q.li, q.k, q.k]]] }; path.push(run); cur = q; dir = 0; continue; }
    const step = [];
    if (cur.e === q.e || cur.li === q.li && Math.abs(q.s - cur.s) < (pts[j].d - pts[j - 1].d) * 1.6 + 30) {
      const v = q.s - cur.s;
      // il GPS può far tornare indietro di qualche metro: non si inverte la marcia per così poco
      if (dir && v * dir < 0 && Math.abs(v) < 12) { run.steps.push(step); continue; }
      step.push([q.li, cur.k, q.k]); if (v) dir = Math.sign(v);
    } else {
      const r = route(spread(cur, (pts[j].d - pts[j - 1].d) * 1.6 + 60), cur, q);
      if (!r) { run = { j0: j, steps: [[[q.li, q.k, q.k]]] }; path.push(run); cur = q; dir = 0; continue; }
      step.push(...r.step); dir = Math.sign(q.k - step[step.length - 1][1]);
    }
    run.steps.push(step); cur = q;
  }
  return { at, path };
}

// ------------------------------------------------------------------ dalla spezzata alla curva
// Fra un vertice e l'altro la strada è tonda: curva di Catmull-Rom centripeta (passa dai vertici, niente
// cappi). Gli angoli netti degli incroci restano angoli: li arrotonda chi li percorre.
// P: [[x, y]…] → { x, y, s (metri lungo la spezzata), v (indice del vertice prima) }, un punto ogni step metri
export function spline(P, step = 1, corner = 55) {
  const n = P.length, S = new Float64Array(n), hard = new Uint8Array(n); hard[0] = hard[n - 1] = 1;
  for (let i = 1; i < n; i++) S[i] = S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
  for (let i = 1; i < n - 1; i++) { let a = Math.abs(Math.atan2(P[i + 1][1] - P[i][1], P[i + 1][0] - P[i][0]) - Math.atan2(P[i][1] - P[i - 1][1], P[i][0] - P[i - 1][0])); if (a > Math.PI) a = 2 * Math.PI - a; if (a > corner * RAD) hard[i] = 1; }
  const X = [], Y = [], s = [], v = [];
  for (let i = 0; i < n - 1; i++) {
    const p1 = P[i], p2 = P[i + 1], L = S[i + 1] - S[i]; if (L < 1e-6) continue;
    const p0 = hard[i] ? [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]] : P[i - 1], p3 = hard[i + 1] ? [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]] : P[i + 2];
    const kn = (a, b) => Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])) || 1e-3, t0 = 0, t1 = kn(p0, p1), t2 = t1 + kn(p1, p2), t3 = t2 + kn(p2, p3), m = Math.max(1, Math.round(L / step));
    const mix = (a, b, ta, tb, t) => [(a[0] * (tb - t) + b[0] * (t - ta)) / (tb - ta), (a[1] * (tb - t) + b[1] * (t - ta)) / (tb - ta)];
    for (let k = 0; k < m; k++) {
      const t = t1 + (t2 - t1) * k / m, a1 = mix(p0, p1, t0, t1, t), a2 = mix(p1, p2, t1, t2, t), a3 = mix(p2, p3, t2, t3, t), c = mix(mix(a1, a2, t0, t2, t), mix(a2, a3, t1, t3, t), t1, t2, t);
      X.push(c[0]); Y.push(c[1]); s.push(S[i] + L * k / m); v.push(i);
    }
  }
  X.push(P[n - 1][0]); Y.push(P[n - 1][1]); s.push(S[n - 1]); v.push(Math.max(0, n - 2));
  return { x: X, y: Y, s, v, hard: [...hard.keys()].filter(i => hard[i] && i && i < n - 1).map(i => S[i]) };
}
// Media pesata lungo la linea (passo 1 m): larga quanto dice sig(k); ai capi la finestra si stringe uguale
function blur(a, sig) {
  const n = a.length, out = new Float64Array(n);
  for (let i = 0; i < n; i++) { const g = sig(i), h = Math.min(Math.ceil(g * 2.6), i, n - 1 - i); let s = 0, w = 0; for (let j = -h; j <= h; j++) { const q = Math.exp(-j * j / (2 * g * g)); s += a[i + j] * q; w += q; } out[i] = s / w; }
  return out;
}
const lerpAt = (arr, f) => { const i = Math.max(0, Math.min(arr.length - 2, Math.floor(f))), t = Math.max(0, Math.min(1, f - i)); return arr[i] + (arr[i + 1] - arr[i]) * t; };

// Il GPS lungo la strada può essere avanti o indietro di qualche metro. La piega no: è del giroscopio. Si cerca
// lo spostamento (fino a ±16 m, che cambia piano) con cui la piega misurata coincide con quella che la forma
// della strada chiede a quella velocità. s metri lungo la strada, l gradi, v km/h → correzione in metri.
const SH = 16, STEP = 0.05;
function align(s, l, v, c, X, Y) {
  const n = s.length, m = X.length; if (n < 12 || !l.some(q => Math.abs(q) > 8)) return null;
  // raggio della strada (curvatura, + a destra) su ±6 m
  const K = new Float64Array(m); for (let k = 0; k < m; k++) { const h = Math.min(6, k, m - 1 - k); if (h < 2) continue; const ax = X[k] - X[k - h], ay = Y[k] - Y[k - h], bx = X[k + h] - X[k], by = Y[k + h] - Y[k]; K[k] = Math.atan2(ax * by - ay * bx, ax * bx + ay * by) / ((Math.hypot(ax, ay) + Math.hypot(bx, by)) / 2 || 1); }
  const W = 2 * SH + 1, f = a => Math.atan(a / 9), end = c.s[m - 1], at = new Int32Array(Math.ceil(end) + 2); for (let q = 0, k = 0; q < at.length; q++) { while (k < m - 1 && c.s[k + 1] <= q) k++; at[q] = k; }
  const cost = (j, q) => { const u = at[Math.max(0, Math.min(at.length - 1, Math.round(s[j] + q)))], vv = (v[j] / 3.6) ** 2; return (f(l[j]) - f(Math.atan(vv * K[u] / 9.81) / RAD)) ** 2; };
  let prev = new Float64Array(W), back = []; for (let q = 0; q < W; q++) prev[q] = cost(0, q - SH) + ((q - SH) / 9) ** 2 * 0.02;
  for (let j = 1; j < n; j++) {
    const cur = new Float64Array(W), b = new Int8Array(W);
    for (let q = 0; q < W; q++) { let best = prev[q], w = 0; for (const d of [-1, 1]) if (prev[q + d] != null && prev[q + d] + STEP < best) { best = prev[q + d] + STEP; w = d; } b[q] = w; cur[q] = best + (v[j] > 8 ? cost(j, q - SH) : 0) + ((q - SH) / 9) ** 2 * 0.007; }
    back.push(b); prev = cur;
  }
  const out = new Float64Array(n); let q = 0; for (let i = 1; i < W; i++) if (prev[i] < prev[q]) q = i;
  for (let j = n - 1; j >= 0; j--) { out[j] = q - SH; if (j) q += back[j - 1][q]; }
  return blur(out, () => 5);
}

// ------------------------------------------------------------------ percorso agganciato
// Campi in più nel percorso: w larghezza (m), lane scostamento della moto dall'asse, lv ponte (1) o
// galleria (−1), fit agganciato (1). raw conserva la traccia del GPS.
export function prepare(A) {
  if (A.raw) return A;
  A.raw = { x: Float64Array.from(A.x), y: Float64Array.from(A.y), z: Float64Array.from(A.z), hd: Float64Array.from(A.hd) };
  A.w = new Float64Array(A.n).fill(6.4); A.lane = new Float64Array(A.n); A.lv = new Int8Array(A.n); A.fit = new Uint8Array(A.n);
  return A;
}
// Una rete coi riquadri dati ({ x, y, feats }), solo con le strade che passano vicino ai campioni i0…i1
export function netFor(A, tiles, i0, i1) {
  const F = frame(A), G = 128, near = new Set(), W = 2 ** 26; let last = -1e9;
  for (let i = i0; i <= i1; i++) { if (A.cum[i] - last < 8 && i !== i1) continue; last = A.cum[i]; const [X, Y] = F.toNet(A.raw.x[i], A.raw.z[i]), a = Math.floor(X / G), b = Math.floor(Y / G); for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) near.add((a + u) * W + b + v); }
  const net = new RoadNet(Z, { all: true });
  for (const t of tiles) net.add(t.x, t.y, t.feats, (x, y) => near.has(Math.floor(x / G) * W + Math.floor(y / G)));
  return net.build();
}
// Riscrive x, z, hd, w, lane, lv, fit dei campioni i0…i1; m0 e m1: fin dove guardare per decidere (margini).
// Restituisce la quota di metri agganciati (0…1).
export function fitPath(A, net, i0, i1, m0 = i0, m1 = i1) {
  prepare(A); const F = frame(A), pts = [], idx = []; let last = -1e9;
  for (let i = m0; i <= m1; i++) {
    const brk = i > m0 && A.seg[i] !== A.seg[i - 1]; if (!brk && A.cum[i] - last < 9 && i !== m1) continue;
    if (!brk && i === m1 && A.cum[i] - last < 1) continue;
    last = A.cum[i]; const [x, y] = F.toNet(A.raw.x[i], A.raw.z[i]); pts.push({ x, y, d: A.cum[i], h: A.s[i] > 6 ? A.raw.hd[i] : null, brk }); idx.push(i);
  }
  if (pts.length < 3) return 0;
  const { path } = matchTrace(net, pts), ox = new Float64Array(m1 - m0 + 1), oz = new Float64Array(m1 - m0 + 1), on = new Uint8Array(m1 - m0 + 1);
  for (const r of path) {
    // spezzata della catena, con la distanza a cui sta ogni punto osservato
    const P = [], att = [], sObs = []; let len = 0;
    const put = (X, Y, l) => { const [x, z] = F.toXZ(X, Y), q = P[P.length - 1]; if (q) { const d = Math.hypot(x - q[0], z - q[1]); if (d < 0.3) return; len += d; } P.push([x, z]); att.push(l); };
    for (const st of r.steps) {
      if (!st) { sObs.push(NaN); continue; }
      for (const [li, a, b] of st) { const l = net.lines[li], g = l.p, pt = k => { const [x, y] = net.pt(g, k); put(x, y, l); }; pt(a); if (b > a) for (let i = Math.floor(a) + 1; i < b; i++) put(g[i * 2], g[i * 2 + 1], l); else for (let i = Math.ceil(a) - 1; i > b; i--) put(g[i * 2], g[i * 2 + 1], l); pt(b); }
      sObs.push(len);
    }
    for (let a = 0; a < sObs.length; a++) if (isNaN(sObs[a])) { let b = a; while (isNaN(sObs[b])) b++; const d0 = pts[r.j0 + a - 1].d, d1 = pts[r.j0 + b].d, s0 = sObs[a - 1]; for (let q = a; q < b; q++) sObs[q] = s0 + (sObs[b] - s0) * (pts[r.j0 + q].d - d0) / (d1 - d0 || 1); a = b; }
    const D0 = pts[r.j0].d, D1 = pts[r.j0 + sObs.length - 1].d; if (P.length < 2 || len < 25 || D1 - D0 < 25) continue;
    // dove la mappa ha pochi punti la curva si concentra sui vertici: si arrotonda in proporzione al passo fra loro
    const c = spline(P), m = c.x.length, soft = new Float64Array(m), gapv = P.map((p, i) => Math.max(1.4, Math.min(6, 0.24 * Math.min(i ? Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 1e9, i < P.length - 1 ? Math.hypot(P[i + 1][0] - p[0], P[i + 1][1] - p[1]) : 1e9))));
    for (let a = 0; a < m;) { let b = a; while (b < m - 1 && c.v[b + 1] === c.v[a]) b++; const u = gapv[c.v[a]], w = gapv[Math.min(P.length - 1, c.v[a] + 1)]; for (let k = a; k <= b; k++) soft[k] = u + (w - u) * (k - a) / (b - a + 1); a = b + 1; }
    for (const h of c.hard) for (let k = 0; k < m; k++) { const u = Math.abs(c.s[k] - h); if (u < 22) soft[k] = Math.max(soft[k], 1.4 + 2.8 * Math.exp(-((u / 9) ** 2))); }
    const X = blur(c.x, i => soft[i]), Y = blur(c.y, i => soft[i]);
    const wd = blur(c.v.map(i => { const l = att[i + 1] || att[i]; return roadWidth(l.cls, l.one, l.ramp); }), () => 5), ln = blur(c.v.map(i => { const l = att[i + 1] || att[i]; return laneOf(roadWidth(l.cls, l.one, l.ramp), l.one); }), () => 7);
    // in un tornante a destra molto stretto non si sta al centro della corsia: si allarga verso la mezzeria
    const lk = Float64Array.from(ln, (v, k) => { const h = Math.min(5, k, m - 1 - k); if (h < 2 || v <= 0) return v; const u = Math.atan2(X[k] - X[k - h], Y[k] - Y[k - h]) - Math.atan2(X[k + h] - X[k], Y[k + h] - Y[k]), t = ((u + 3 * Math.PI) % (2 * Math.PI)) - Math.PI, c = t / h; return c > 0.03 ? Math.min(v, Math.max(0.1, 1 / c - 5)) : v; }), lane = blur(lk, () => 6);
    // metri lungo la strada a ogni punto osservato: l'errore del GPS si media, la velocità resta quella misurata,
    // e il punto esatto lo dice la piega (la strada gira dove la moto era piegata)
    const e = blur(sObs.map((s, j) => s - (pts[r.j0 + j].d - D0)), () => 4), ia = idx[r.j0], ib = idx[r.j0 + sObs.length - 1];
    const base = d => { let a = 0, b = e.length - 1; while (b - a > 1) { const h = (a + b) >> 1; if (pts[r.j0 + h].d <= d) a = h; else b = h; } const d0 = pts[r.j0 + a].d, d1 = pts[r.j0 + b].d; return d - D0 + e[a] + (e[b] - e[a]) * (d1 > d0 ? Math.max(0, Math.min(1, (d - d0) / (d1 - d0))) : 0); };
    const J = []; for (let i = ia, d = -1e9; i <= ib; i++) if (A.cum[i] - d >= 3) { J.push(i); d = A.cum[i]; }
    const tune = align(J.map(i => base(A.cum[i])), J.map(i => A.lean[i]), J.map(i => A.s[i]), c, X, Y); let tk = 0;
    let kk = 0, sPrev = -1;
    for (let i = ia; i <= ib; i++) {
      const d = A.cum[i]; let u = 0;
      if (tune) { while (tk < J.length - 2 && A.cum[J[tk + 1]] <= d) tk++; const d0 = A.cum[J[tk]], d1 = A.cum[J[tk + 1]]; u = tune[tk] + (tune[tk + 1] - tune[tk]) * Math.max(0, Math.min(1, (d - d0) / (d1 - d0 || 1))); }
      const s = Math.max(sPrev, Math.min(len, base(d) + u)); sPrev = s;
      while (kk < m - 2 && c.s[kk + 1] <= s) kk++; const w = c.s[kk + 1] - c.s[kk], f = kk + (w > 0 ? Math.max(0, Math.min(1, (s - c.s[kk]) / w)) : 0);
      const o = i - m0; ox[o] = lerpAt(X, f); oz[o] = lerpAt(Y, f); on[o] = 1;
      if (i >= i0 && i <= i1) {
        A.w[i] = lerpAt(wd, f); A.lane[i] = lerpAt(lane, f); A.lv[i] = (att[c.v[Math.round(f)] + 1] || att[c.v[Math.round(f)]]).lv; A.fit[i] = 1;
        const a = Math.max(0, f - 2), b = Math.min(m - 1, f + 2), h = Math.atan2(lerpAt(X, b) - lerpAt(X, a), -(lerpAt(Y, b) - lerpAt(Y, a)));
        let u = (h - A.raw.hd[i]) % (2 * Math.PI); if (u > Math.PI) u -= 2 * Math.PI; if (u < -Math.PI) u += 2 * Math.PI; A.hd[i] = A.raw.hd[i] + u;
      }
    }
  }
  // posizione; dove non c'è strada lo scarto dal GPS si spegne in 40 m, o passa piano da un lato all'altro
  // quando il buco è corto
  const n = m1 - m0 + 1, L = 40, S3 = u => u * u * (3 - 2 * u), D = o => A.cum[m0 + o], off = (o, a) => (a === 'x' ? ox[o] - A.raw.x[m0 + o] : oz[o] - A.raw.z[m0 + o]);
  let good = 0, tot = 0;
  for (let o = 0; o < n;) {
    if (on[o]) { o++; continue; }
    let e = o; while (e < n && !on[e]) e++;
    const cut = o > 0 && A.seg[m0 + o] !== A.seg[m0 + o - 1], cute = e < n && A.seg[m0 + e] !== A.seg[m0 + e - 1], l = o > 0 && !cut ? o - 1 : -1, r = e < n && !cute ? e : -1, G = l >= 0 && r >= 0 ? D(r) - D(l) : Infinity;
    for (let q = o; q < e; q++) for (const a of ['x', 'z']) {
      const dl = l >= 0 ? off(l, a) : 0, dr = r >= 0 ? off(r, a) : 0;
      let v; if (G < 2 * L) { const k = S3(G > 0 ? (D(q) - D(l)) / G : 0); v = dl * (1 - k) + dr * k; } else v = (l >= 0 ? dl * S3(Math.max(0, 1 - (D(q) - D(l)) / L)) : 0) + (r >= 0 ? dr * S3(Math.max(0, 1 - (D(r) - D(q)) / L)) : 0);
      if (a === 'x') ox[q] = A.raw.x[m0 + q] + v; else oz[q] = A.raw.z[m0 + q] + v;
    }
    o = e;
  }
  // due catene attaccate possono non toccarsi: il gradino si spalma su 15 m per parte
  for (let o = 1; o < n; o++) {
    if (A.seg[m0 + o] !== A.seg[m0 + o - 1]) continue;
    const st = D(o) - D(o - 1), jx = ox[o] - ox[o - 1], jz = oz[o] - oz[o - 1], j = Math.hypot(jx, jz); if (j < st + 0.8) continue;
    const k = (j - st) / j / 2; for (let q = o - 1; q >= 0 && D(o) - D(q) < 15; q--) { const u = S3(1 - (D(o) - D(q)) / 15); ox[q] += jx * k * u; oz[q] += jz * k * u; } for (let q = o; q < n && D(q) - D(o) < 15; q++) { const u = S3(1 - (D(q) - D(o)) / 15); ox[q] -= jx * k * u; oz[q] -= jz * k * u; }
  }
  for (let i = i0; i <= i1; i++) {
    const o = i - m0, step = i ? A.cum[i] - A.cum[i - 1] : 0; tot += step; A.x[i] = ox[o]; A.z[i] = oz[o];
    if (on[o]) good += step; else { A.hd[i] = A.raw.hd[i]; A.w[i] = 6.4; A.lane[i] = 0; A.lv[i] = 0; A.fit[i] = 0; }
  }
  return tot ? good / tot : 0;
}
