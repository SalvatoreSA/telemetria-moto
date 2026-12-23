// Strada in tre dimensioni ricostruita dalla traccia, per il replay 3D (js/replay3d.js).
// Modulo puro: assi in metri dal primo campione, x = est, y = quota, z = sud (come Three.js).
// La strada è quella percorsa: posizione e quota del GPS, smussate. Larghezza e bordi sono disegno.
import { cumulative } from './track.js';

const RAD = Math.PI / 180;

// media pesata (triangolo) su ±h campioni, senza attraversare i buchi di registrazione; ai capi la
// finestra si stringe uguale dai due lati, se no la strada si accorcerebbe
function smooth(a, h, seg) {
  const n = a.length, out = new Float64Array(n);
  for (let i0 = 0; i0 < n;) {
    let i1 = i0; while (i1 < n - 1 && seg[i1 + 1] === seg[i0]) i1++;
    for (let i = i0; i <= i1; i++) {
      const q = Math.min(h, i - i0, i1 - i);
      let s = 0, w = 0;
      for (let j = i - q; j <= i + q; j++) { const k = q + 1 - Math.abs(i - j); s += a[j] * k; w += k; }
      out[i] = s / w;
    }
    i0 = i1 + 1;
  }
  return out;
}

// media per distanza: griglia di un metro, due medie mobili di ±w metri (ai capi la finestra si stringe
// uguale dai due lati, così la strada non si accorcia), poi di nuovo sui campioni
function byDistance(a, cum, seg, w) {
  const n = a.length, out = Float64Array.from(a);
  for (let i0 = 0; i0 < n;) {
    let i1 = i0; while (i1 < n - 1 && seg[i1 + 1] === seg[i0]) i1++;
    const m = Math.floor(cum[i1] - cum[i0]) + 1;
    if (m > 4) {
      let g = new Float64Array(m);
      for (let k = 0, q = i0; k < m; k++) {
        while (q < i1 - 1 && cum[q + 1] - cum[i0] < k) q++;
        const u = cum[q + 1] - cum[q]; g[k] = a[q] + (a[q + 1] - a[q]) * (u > 0 ? Math.max(0, Math.min(1, (k - cum[q] + cum[i0]) / u)) : 1);
      }
      for (let pass = 0; pass < 2; pass++) {
        const S = new Float64Array(m + 1), o = new Float64Array(m);
        for (let k = 0; k < m; k++) S[k + 1] = S[k] + g[k];
        for (let k = 0; k < m; k++) { const h = Math.min(w, k, m - 1 - k); o[k] = (S[k + h + 1] - S[k - h]) / (2 * h + 1); }
        g = o;
      }
      for (let i = i0; i <= i1; i++) { const q = cum[i] - cum[i0], k = Math.min(m - 2, Math.floor(q)); out[i] = g[k] + (g[k + 1] - g[k]) * Math.min(1, q - k); }
    }
    i0 = i1 + 1;
  }
  return out;
}
function kinks(x, z, cum, seg) {
  let k = 0, p = null, i0 = 0;
  for (let i = 1; i < x.length; i++) {
    if (seg[i] !== seg[i0]) { i0 = i; p = null; continue; }
    if (cum[i] - cum[i0] < 3) continue;
    const h = Math.atan2(x[i] - x[i0], z[i] - z[i0]);
    if (p != null) { let d = Math.abs(h - p); if (d > Math.PI) d = 2 * Math.PI - d; if (d > 0.35) k++; }
    p = h; i0 = i;
  }
  return k;
}

export function buildPath(samples) {
  const n = samples.length, la0 = samples[0].la, lo0 = samples[0].lo;
  const kx = 111320 * Math.cos(la0 * RAD), ky = 111320, cum = cumulative(samples);
  const seg = new Int32Array(n);
  for (let i = 1; i < n; i++) seg[i] = seg[i - 1] + (samples[i].t - samples[i - 1].t >= 5000 ? 1 : 0);
  // ±1,4 s: nei giri di prima della rifinitura (refineMotion) la posizione fa saltini di qualche metro a
  // ogni fix; in una curva da 35 m di raggio a 45 km/h sposta la linea di meno di un metro
  let x = smooth(samples.map(p => (p.lo - lo0) * kx), 14, seg), z = smooth(samples.map(p => -(p.la - la0) * ky), 14, seg);
  // traccia ancora ruvida (più di 2 punti al km dove la strada torna indietro o svolta di colpo):
  // seconda media, per distanza, sempre più larga
  for (const w of [8, 12, 18]) {
    if (kinks(x, z, cum, seg) <= 2 * cum[n - 1] / 1000) break;
    x = byDistance(x, cum, seg, w); z = byDistance(z, cum, seg, w);
  }
  const y = altitude(samples, cum);
  // direzione dal percorso (non dai singoli punti: da fermi ballano), per distanza ±6 m
  const hd = new Float64Array(n);
  let last = 0, a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    while (a < i && (cum[i] - cum[a] > 6 || seg[a] !== seg[i])) a++;
    b = Math.max(b, i);
    while (b < n - 1 && cum[b] - cum[i] < 6 && seg[b + 1] === seg[i]) b++;
    const dx = x[b] - x[a], dz = z[b] - z[a];
    if (Math.hypot(dx, dz) > 1.5) last = Math.atan2(dx, -dz);       // dal nord, + verso est
    hd[i] = last;
  }
  // angolo continuo (niente salto da 359° a 0°), poi una smussata leggera
  for (let i = 1; i < n; i++) { let d = (hd[i] - hd[i - 1]) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; hd[i] = hd[i - 1] + d; }
  const lean = smooth(samples.map(p => (p.s > 5 ? p.l : 0)), 1, seg);
  // corpo rispetto alla moto (gradi, + dentro la curva): piega richiesta meno piega della moto
  const body = smooth(samples.map((p, i) => (p.k != null && p.s > 25 ? Math.max(-12, Math.min(12, p.k - lean[i])) : 0)), 8, seg);
  return { n, la0, lo0, cum, seg, t: samples.map(p => p.t), x, y, z, hd: smooth(hd, 3, seg), lean, body,
    s: samples.map(p => p.s), gx: smooth(samples.map(p => p.gx), 2, seg), gy: smooth(samples.map(p => p.gy), 2, seg) };
}

// Quota per distanza: quella del GPS è a metri interi e balla di qualche metro. Media su ±60 m di
// strada (non di tempo: da ferma non deve salire e scendere) e pendenza al massimo del 15%.
function altitude(samples, cum) {
  const n = samples.length, STEP = 10, m = Math.floor(cum[n - 1] / STEP) + 2;
  const sum = new Float64Array(m), cnt = new Float64Array(m);
  for (let i = 0; i < n; i++) if (samples[i].al != null) { const k = Math.floor(cum[i] / STEP); sum[k] += samples[i].al; cnt[k]++; }
  const known = []; for (let k = 0; k < m; k++) if (cnt[k]) known.push(k);
  const out = new Float64Array(n);
  if (!known.length) return out;
  const v = new Float64Array(m);
  for (let k = 0, q = 0; k < m; k++) {
    while (q < known.length - 1 && known[q + 1] <= k) q++;
    const a = known[q], b = known[Math.min(q + 1, known.length - 1)], va = sum[a] / cnt[a], vb = sum[b] / cnt[b];
    v[k] = k <= a || a === b ? va : va + (vb - va) * (k - a) / (b - a);
  }
  let s = v;
  for (let pass = 0; pass < 2; pass++) {
    const o = new Float64Array(m);
    for (let k = 0; k < m; k++) { let t = 0, c = 0; for (let j = Math.max(0, k - 6); j <= Math.min(m - 1, k + 6); j++) { t += s[j]; c++; } o[k] = t / c; }
    s = o;
  }
  const lim = STEP * 0.15;
  for (let k = 1; k < m; k++) s[k] = Math.max(s[k - 1] - lim, Math.min(s[k - 1] + lim, s[k]));
  const y0 = s[0];
  for (let i = 0; i < n; i++) { const q = cum[i] / STEP, k = Math.min(m - 2, Math.floor(q)); out[i] = s[k] + (s[k + 1] - s[k]) * (q - k) - y0; }
  return out;
}

// indice del campione all'istante t (ms) e frazione verso il prossimo
export function locate(arr, t, hint = 0) {
  let i = hint;
  if (arr[i] > t || arr[Math.min(arr.length - 1, i + 50)] < t) {
    let lo = 0, hi = arr.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (arr[m] <= t) lo = m; else hi = m - 1; }
    i = lo;
  }
  while (i < arr.length - 2 && arr[i + 1] <= t) i++;
  const w = arr[i + 1] - arr[i];
  return { i, f: w > 0 ? Math.max(0, Math.min(1, (t - arr[i]) / w)) : 0 };
}
// Fra due campioni la strada non è una corda dritta: si passa sulla curva che nei due capi ha le loro direzioni (Hermite), così a pochi
// metri di distanza non si vedono spigoli. Dove le direzioni non tornano col tratto (salti, campioni quasi uguali) resta la corda.
export function between(p, i, j, f) {
  const dx = p.x[j] - p.x[i], dz = p.z[j] - p.z[i], L = Math.hypot(dx, dz), a = p.hd[i], b = p.hd[j], along = h => (Math.sin(h) * dx - Math.cos(h) * dz) / (L || 1);
  if (L < 0.3 || along(a) < 0.8 || along(b) < 0.8) return [p.x[i] + dx * f, p.z[i] + dz * f];
  const f2 = f * f, f3 = f2 * f, s = 3 * f2 - 2 * f3, u = f3 - 2 * f2 + f, v = f3 - f2;
  return [p.x[i] + dx * s + L * (Math.sin(a) * u + Math.sin(b) * v), p.z[i] + dz * s - L * (Math.cos(a) * u + Math.cos(b) * v)];
}
const KEYS = ['x', 'y', 'z', 'hd', 'lean', 'body', 's', 'gx', 'gy'], ROAD = [...KEYS, 'w', 'lane'];
export function poseAt(p, { i, f }) {
  const j = Math.min(p.n - 1, i + 1), o = { i }, same = p.seg[i] === p.seg[j];
  for (const k of p.lane ? ROAD : KEYS) o[k] = p[k][i] + (p[k][j] - p[k][i]) * (same ? f : 0);
  if (same && j > i) [o.x, o.z] = between(p, i, j, f);
  return o;
}

// Asse della strada: un punto ogni ~step metri, spezzato nei buchi (br = qui comincia un pezzo nuovo).
export function centreline(p, step = 1) {
  const out = [];
  let d = -1e9, sg = -1;
  for (let i = 0; i < p.n; i++) {
    const br = p.seg[i] !== sg;
    if (!br && p.cum[i] - d < step) continue;
    out.push({ i, x: p.x[i], y: p.y[i], z: p.z[i], hd: p.hd[i], d: p.cum[i], br });
    d = p.cum[i]; sg = p.seg[i];
  }
  return out;
}

// L'altro giro sulla strada di questo: matchTracks dà, per i campioni di B, la distanza lungo A.
// Si riparte alla pari a ogni «ancora» (poco prima di ogni curva), così in curva le due moto sono
// vicine e si vede chi piega di più e chi esce prima; il distacco è quello da quell'ancora.
export function pairer(A, m, curvesA, B) {
  const anchors = [];
  for (const st of m.stretches) {
    // campioni di B nel tratto, con la distanza su A che non torna indietro
    const idx = [], dist = [];
    let max = -Infinity;
    for (let j = st.iB0; j <= st.iB1; j++) { const d = m.bOnA[j]; if (isFinite(d) && d > max) { max = d; idx.push(j); dist.push(d); } }
    if (idx.length < 10) continue;
    const add = iA => { if (iA >= st.iA0 && iA < st.iA1 && (!anchors.length || anchors[anchors.length - 1].iA < iA)) anchors.push({ iA, st, idx, dist }); };
    add(st.iA0);
    for (const c of curvesA) {
      if (c.i0 <= st.iA0 || c.i0 >= st.iA1) continue;
      const from = c.brake ? Math.min(c.brake.b0, c.i0) : c.i0;
      let i = from; while (i > st.iA0 && A.cum[from] - A.cum[i] < 30) i--;
      // curve attaccate (esse): un duello solo, se dal via sono passati meno di 6 s
      if (A.t[i] - A.t[anchors[anchors.length - 1].iA] < 6000) continue;
      add(i);
    }
  }
  for (const a of anchors) {
    const { i, f } = locate(a.dist, A.cum[a.iA]);
    const t = k => B.t[a.idx[Math.min(a.idx.length - 1, k)]];
    a.tB = t(i) + (t(i + 1) - t(i)) * f; a.tA = A.t[a.iA];
  }
  return {
    anchors,
    // dov'è B all'istante t di A: distanza su A, campione di B e distacco (s, + = A davanti)
    at(tA, iA) {
      let k = -1;
      { let lo = 0, hi = anchors.length - 1; while (lo <= hi) { const q = (lo + hi) >> 1; if (anchors[q].iA <= iA) { k = q; lo = q + 1; } else hi = q - 1; } }
      const a = anchors[k];
      if (!a || iA > a.st.iA1) return null;
      const q = locate(B.t, a.tB + (tA - a.tA)), d = interp(a, q);
      if (d == null) return null;
      // distacco: quando B passa (o passerà) da dove è A adesso
      const { i, f } = locate(a.dist, A.cum[iA]);
      const j0 = a.idx[i], j1 = a.idx[Math.min(a.idx.length - 1, i + 1)];
      return { d, q, gap: ((B.t[j0] + (B.t[j1] - B.t[j0]) * f - a.tB) - (A.t[iA] - a.tA)) / 1000, k, since: tA - a.tA };
    },
  };
  function interp(a, { i, f }) {
    const L = locate(a.idx, i + f);
    if (i < a.idx[0] || i > a.idx[a.idx.length - 1]) return null;
    return a.dist[L.i] + (a.dist[Math.min(a.dist.length - 1, L.i + 1)] - a.dist[L.i]) * L.f;
  }
}
