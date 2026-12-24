// Traccia: campioni, codifica compatta, statistiche.
// Campione: { t: ms dall'inizio, la, lo, s: km/h, l: piega della moto in gradi (+ destra),
//   gx: G laterale CALCOLATA (v·ω/g, non misurata dall'accelerometro), gy: G longitudinale (+ accelera),
//   al: altitudine m; facoltativi: k piega "teorica" di moto + pilota, w velocità d'imbardata °/s
//   (+ destra), q precisione del GPS in m (nel campione dopo un fix nuovo), ng 1 = senza GPS
//   (galleria: posizione stimata), b angolo fra la forza e il piano della moto (°, + a destra, solo in curva:
//   quanto si sporge il pilota, js/body.js) }
// Il giro codificato può portare anche la qualità dei dati (quality, vedi Recorder.quality).

export const R_EARTH = 6371000;
export function dist(la1, lo1, la2, lo2) {
  const r = Math.PI / 180, dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}
export function bearing(la1, lo1, la2, lo2) {
  const r = Math.PI / 180, y = Math.sin((lo2 - lo1) * r) * Math.cos(la2 * r);
  const x = Math.cos(la1 * r) * Math.sin(la2 * r) - Math.sin(la1 * r) * Math.cos(la2 * r) * Math.cos((lo2 - lo1) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
export function move(la, lo, brgDeg, m) {
  const r = Math.PI / 180;
  return [la + (m * Math.cos(brgDeg * r)) / 111320, lo + (m * Math.sin(brgDeg * r)) / (111320 * Math.cos(la * r) || 1)];
}

// Codifica a interi con differenze: circa 15-25 byte a campione in JSON.
export function encode(samples, t0, quality = null) {
  const o = { v: 1, t0, t: [], la: [], lo: [], s: [], l: [], gx: [], gy: [], al: [] };
  const hasK = samples.some(p => p.k != null);
  if (hasK) o.k = [];
  // canali facoltativi: velocità d'imbardata, precisione GPS, campioni senza GPS
  const hasW = samples.some(p => p.w != null), hasQ = samples.some(p => p.q != null), hasNg = samples.some(p => p.ng);
  if (hasW) o.w = []; if (hasQ) o.q = []; if (hasNg) o.ng = [];
  if (quality) o.quality = quality;
  let pt = 0, pla = 0, plo = 0;
  for (const p of samples) {
    const t = Math.round(p.t), la = Math.round(p.la * 1e6), lo = Math.round(p.lo * 1e6);
    o.t.push(t - pt); o.la.push(la - pla); o.lo.push(lo - plo);
    pt = t; pla = la; plo = lo;
    o.s.push(Math.round(p.s * 10)); o.l.push(Math.round(p.l * 10));
    o.gx.push(Math.round(p.gx * 100)); o.gy.push(Math.round(p.gy * 100));
    o.al.push(p.al == null ? null : Math.round(p.al));
    if (hasK) o.k.push(p.k == null ? null : Math.round(p.k * 10));
    if (hasW) o.w.push(p.w == null ? null : Math.round(p.w * 10));
    if (hasQ) o.q.push(p.q == null ? null : Math.round(p.q * 10));
    if (hasNg) o.ng.push(p.ng ? 1 : 0);
  }
  // c'è solo in curva: a blocchi, [primo campione, valori…]
  let run = null; samples.forEach((p, i) => { if (p.b == null) { run = null; return; } if (!run) (o.b ||= []).push(run = [i]); run.push(Math.round(p.b * 10)); });
  return o;
}
export function decode(o) {
  if (!o || !o.t) return [];
  const out = [];
  let t = 0, la = 0, lo = 0;
  for (let i = 0; i < o.t.length; i++) {
    t += o.t[i]; la += o.la[i]; lo += o.lo[i];
    const p = { t, la: la / 1e6, lo: lo / 1e6, s: o.s[i] / 10, l: o.l[i] / 10, gx: o.gx[i] / 100, gy: o.gy[i] / 100, al: o.al[i] };
    if (o.k && o.k[i] != null) p.k = o.k[i] / 10;
    if (o.w && o.w[i] != null) p.w = o.w[i] / 10;
    if (o.q && o.q[i] != null) p.q = o.q[i] / 10;
    if (o.ng && o.ng[i]) p.ng = 1;
    // piega dichiarata sbagliata dal proprietario (telefono urtato, supporto girato): lì non conta
    if (o.skip && o.skip.some(([a, b]) => t >= a && t <= b)) { p.l = 0; delete p.k; p.x = 1; }
    out.push(p);
  }
  for (const [i0, ...v] of o.b || []) v.forEach((b, j) => { const p = out[i0 + j]; if (p && !p.x) p.b = b / 10; });
  return out;
}

// Massimo "robusto": ignora i picchi isolati prendendo il valore minimo in una finestra.
function robustMax(arr, win) {
  let best = 0;
  for (let i = 0; i + win <= arr.length; i++) {
    let m = Infinity;
    for (let j = i; j < i + win; j++) m = Math.min(m, arr[j]);
    if (m > best) best = m;
  }
  return best;
}

// Piega tenuta: il valore più alto mantenuto per almeno HOLD_MS (minimo nella finestra, massimo
// tra le finestre). La piega stimata ha un errore di ±2-4° che cambia lentamente (correlato per
// 1-2 s, più ampio ad alta velocità): il massimo istantaneo pesca proprio il momento in cui
// l'errore è in su. Nel simulatore con le vibrazioni vere (dic. 2026) il picco di curva su 0,3 s
// usciva +1,5° sul vero (+3,3° nelle curve veloci e dolci); su 0,5 s +0,8° (+2,5°), senza
// peggiorare le curve brevi, le esse e le rotonde. Oltre (1 s) le rotonde scendono sotto il vero.
// vals[i] già col segno giusto (verso la curva); i campioni separati da un buco non fanno finestra.
export const HOLD_MS = 500;
export function heldMax(samples, val, i0 = 0, i1 = samples.length - 1) {
  let best = -Infinity, at = -1;
  for (let i = i0; i <= i1; i++) {
    let m = val(samples[i], i), k = i;
    while (k < i1 && samples[k].t - samples[i].t < HOLD_MS) {
      if (samples[k + 1].t - samples[k].t >= 3000) break;
      k++; m = Math.min(m, val(samples[k], k));
    }
    if (samples[k].t - samples[i].t < HOLD_MS) continue;   // finestra incompleta (fine tratto o buco)
    if (m > best) { best = m; at = (i + k) >> 1; }
  }
  // tratto più corto della finestra: il minimo di tutto il tratto
  if (at < 0 && i1 >= i0) { best = Infinity; for (let i = i0; i <= i1; i++) best = Math.min(best, val(samples[i], i)); at = (i0 + i1) >> 1; }
  return { v: at < 0 ? 0 : best, at };
}

export function stats(samples) {
  const n = samples.length;
  const st = {
    points: n, distance_m: 0, duration_s: 0, moving_s: 0, max_speed: 0, avg_speed: 0,
    max_lean_left: 0, max_lean_right: 0, max_g_lat: 0, max_g_brake: 0, max_g_accel: 0,
    start_lat: null, start_lon: null, min_lat: null, max_lat: null, min_lon: null, max_lon: null,
  };
  if (!n) return st;
  st.start_lat = samples[0].la; st.start_lon = samples[0].lo;
  st.min_lat = st.max_lat = samples[0].la; st.min_lon = st.max_lon = samples[0].lo;
  const cum = [0];
  for (let i = 1; i < n; i++) {
    const a = samples[i - 1], b = samples[i];
    // distanza dalla velocità integrata: più fedele della somma tra punti, che zigzaga
    const dt = (b.t - a.t) / 1000, d = dt < 5 ? ((a.s + b.s) / 2 / 3.6) * dt : dist(a.la, a.lo, b.la, b.lo);
    st.distance_m += d; cum.push(st.distance_m);
    if (b.s > 4 && dt < 5) st.moving_s += dt;
    st.min_lat = Math.min(st.min_lat, b.la); st.max_lat = Math.max(st.max_lat, b.la);
    st.min_lon = Math.min(st.min_lon, b.lo); st.max_lon = Math.max(st.max_lon, b.lo);
  }
  st.duration_s = Math.round((samples[n - 1].t - samples[0].t) / 1000);
  // a 10 campioni/s una finestra di 3 = 0,3 s: elimina i salti dovuti al rumore
  const W = 3;
  st.max_speed = robustMax(samples.map(p => p.s), W);
  // piega solo in marcia (da fermi si vede l'inclinazione della moto: cavalletto, piede a terra),
  // tenuta per almeno mezzo secondo (vedi heldMax)
  st.max_lean_right = Math.max(0, heldMax(samples, p => p.s > 10 ? p.l : 0).v);
  st.max_lean_left = Math.max(0, heldMax(samples, p => p.s > 10 ? -p.l : 0).v);
  st.max_g_lat = robustMax(samples.map(p => Math.abs(p.gx)), W);
  st.max_g_brake = robustMax(samples.map(p => Math.max(0, -p.gy)), W);
  st.max_g_accel = robustMax(samples.map(p => Math.max(0, p.gy)), W);
  st.avg_speed = st.moving_s > 0 ? (st.distance_m / 1000) / (st.moving_s / 3600) : 0;
  st.moving_s = Math.round(st.moving_s);
  for (const k of ['max_speed', 'avg_speed', 'max_lean_left', 'max_lean_right']) st[k] = Math.round(st[k] * 10) / 10;
  for (const k of ['max_g_lat', 'max_g_brake', 'max_g_accel']) st[k] = Math.round(st[k] * 100) / 100;
  st.distance_m = Math.round(st.distance_m);
  st.cum = cum;
  return st;
}

// Profilo G per il cerchio G: G smussate su ~0,5 s (via le vibrazioni), solo sopra 10 km/h.
// env: per ogni settore di 10° (da −180°, angolo di atan2(gy, gx)) il 99° percentile di |G|,
// cioè quanta G si usa davvero in quella direzione. inLean: in piega oltre 12°, quota del tempo
// in frenata (< −0,1 G) e in accelerazione (> 0,1 G).
export const GG_SECTORS = 36;
export function ggProfile(samples, W = 4) {
  const pts = [], lean = [];
  let sx = 0, sy = 0, sl = 0;
  for (let i = 0; i < samples.length; i++) {
    const p = samples[i];
    sx += p.gx; sy += p.gy; sl += p.l;
    if (i >= W) { const q = samples[i - W]; sx -= q.gx; sy -= q.gy; sl -= q.l; }
    if (i < W - 1 || p.s <= 10) continue;
    pts.push(sx / W, sy / W); lean.push(sl / W);
  }
  const sec = Array.from({ length: GG_SECTORS }, () => []);
  let nL = 0, nB = 0, nA = 0;
  for (let j = 0; j < lean.length; j++) {
    const x = pts[2 * j], y = pts[2 * j + 1];
    const k = Math.min(GG_SECTORS - 1, Math.floor((Math.atan2(y, x) + Math.PI) / (2 * Math.PI) * GG_SECTORS));
    sec[k].push(Math.hypot(x, y));
    if (Math.abs(lean[j]) > 12) { nL++; if (y < -0.1) nB++; else if (y > 0.1) nA++; }
  }
  const env = sec.map(a => {
    if (a.length < 10) return 0;
    a.sort((u, v) => u - v);
    return a[Math.floor(0.99 * (a.length - 1))];
  });
  return { pts, env, inLean: nL >= 20 ? { brake: nB / nL, accel: nA / nL } : null };
}

export function cumulative(samples) {
  const c = [0];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i], dt = (b.t - a.t) / 1000;
    c.push(c[i - 1] + (dt < 5 ? ((a.s + b.s) / 2 / 3.6) * dt : dist(a.la, a.lo, b.la, b.lo)));
  }
  return c;
}

// Riduce i punti per mappe e grafici mantenendo la forma.
export function thin(samples, max) {
  if (samples.length <= max) return samples.map((p, i) => ({ ...p, i }));
  const step = samples.length / max, out = [];
  for (let k = 0; k < max; k++) { const i = Math.floor(k * step); out.push({ ...samples[i], i }); }
  const last = samples.length - 1; out.push({ ...samples[last], i: last });
  return out;
}

// ------------------------------------------------------------------ interruzioni
// Buchi nella registrazione (app in secondo piano, schermo spento, GPS perso a lungo).
export function gaps(samples, minMs = 10000) {
  const out = [];
  for (let i = 1; i < samples.length; i++) {
    const d = samples[i].t - samples[i - 1].t;
    if (d >= minMs) out.push({ i, from: samples[i - 1].t, to: samples[i].t, ms: d });
  }
  return out;
}

// ------------------------------------------------------------------ curve
// Curve una per una: dove la moto piega (o, senza sensori, dove c'è accelerazione laterale) oltre
// qualche grado, con velocità d'ingresso, minima e d'uscita, e la frenata che la precede.
const RAD = Math.PI / 180;
const movingAvg = (a, h) => {
  const out = new Array(a.length);
  for (let i = 0; i < a.length; i++) {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - h); j <= Math.min(a.length - 1, i + h); j++) { s += a[j]; n++; }
    out[i] = s / n;
  }
  return out;
};
export function curves(samples, { minLean = 12, minSec = 1.5 } = {}) {
  const n = samples.length;
  if (n < 20) return [];
  const hasLean = samples.some(p => Math.abs(p.l) > 0.5 || p.x);
  const raw = samples.map(p => (p.s < 15 ? 0 : hasLean ? p.l : Math.atan(p.gx) / RAD));
  // media su mezzo secondo, ma non sopra i punti lenti né oltre un buco di registrazione
  const x = movingAvg(raw, 2).map((v, i) => (samples[i].s < 15 || (i && samples[i].t - samples[i - 1].t >= 3000) ? 0 : v));
  const gy = movingAvg(samples.map(p => p.gy), 2);
  const cum = cumulative(samples);
  let runs = [];
  for (let i = 0; i < n;) {
    if (Math.abs(x[i]) <= 6) { i++; continue; }
    const sg = Math.sign(x[i]);
    let j = i;
    while (j + 1 < n && Math.sign(x[j + 1]) === sg && Math.abs(x[j + 1]) > 6 && samples[j + 1].t - samples[j].t < 3000) j++;
    runs.push({ i0: i, i1: j, dir: sg });
    i = j + 1;
  }
  // stessa curva con un attimo di raddrizzata in mezzo (curve a doppio raggio)
  const merged = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && last.dir === r.dir && samples[r.i0].t - samples[last.i1].t < 1200) last.i1 = r.i1;
    else merged.push({ ...r });
  }
  const out = [];
  let prevEnd = 0;
  for (const r of merged) {
    const { i0, i1, dir } = r;
    if ((samples[i1].t - samples[i0].t) / 1000 < minSec) continue;
    // piega della curva: quella tenuta per almeno mezzo secondo (vedi heldMax); corda a metà finestra
    const held = heldMax(samples, (p, q) => dir * raw[q], i0, i1);
    const peak = Math.max(0, held.v), apex = held.at;
    let vMin = Infinity, gLat = 0;
    for (let k = i0; k <= i1; k++) {
      vMin = Math.min(vMin, samples[k].s);
      gLat = Math.max(gLat, Math.abs(samples[k].gx));
    }
    if (peak < minLean) continue;
    // frenata: l'ultimo tratto con decelerazione oltre 0,12 G che finisce poco prima dell'ingresso
    // (o continua dentro la curva), cercato negli ultimi 10 s e non oltre la curva precedente
    let b1 = -1;
    for (let k = Math.min(apex, n - 1); k >= Math.max(prevEnd, i0 - 100); k--) {
      if (gy[k] < -0.12) { b1 = k; break; }
      if (k < i0 && samples[i0].t - samples[k].t > 2000) break;
    }
    let brake = null;
    if (b1 >= 0) {
      let b0 = b1;
      while (b0 - 1 >= Math.max(prevEnd, i0 - 100) && gy[b0 - 1] < -0.12) b0--;
      let g = 0; for (let k = b0; k <= b1; k++) g = Math.max(g, -samples[k].gy);
      if (b1 - b0 >= 3 && g > 0.15) brake = { b0, b1, g, from: Math.max(0, cum[i0] - cum[b0]), v: samples[b0].s, trail: b1 > i0 + 4 };
    }
    out.push({
      i0, i1, apex, dir, lean: peak, t: samples[i0].t, sec: (samples[i1].t - samples[i0].t) / 1000,
      vIn: samples[i0].s, vMin, vOut: samples[i1].s, gLat, la: samples[apex].la, lo: samples[apex].lo, d: cum[i0],
      len: cum[i1] - cum[i0], brakeG: brake ? brake.g : 0, brake,
    });
    prevEnd = i1;
  }
  return out;
}

// Minuti fermi prima di partire e dopo l'arrivo (si preme «Via», poi casco e guanti): si tagliano, tenendo
// qualche secondo. Restituisce i campioni con i tempi che ripartono da zero e quanto si è tolto all'inizio.
export function trimStill(samples, { kmh = 8, min = 20000, keep = 5000 } = {}) {
  const n = samples.length, go = i => samples[i].s >= kmh;
  let a = 0, b = n - 1;
  // in marcia davvero: per almeno 2 secondi di fila (il GPS da fermi può "saltare")
  const runs = [];
  for (let i = 0; i < n; i++) if (go(i)) { let j = i; while (j + 1 < n && go(j + 1) && samples[j + 1].t - samples[j].t < 3000) j++; if (samples[j].t - samples[i].t >= 2000) runs.push([i, j]); i = j; }
  if (!runs.length) return { samples, cut: 0, tail: 0 };
  const t0 = samples[runs[0][0]].t, t1 = samples[runs[runs.length - 1][1]].t;
  if (t0 - samples[0].t > min) while (samples[a].t < t0 - keep) a++;
  if (samples[n - 1].t - t1 > min) while (samples[b].t > t1 + keep) b--;
  if (!a && b === n - 1) return { samples, cut: 0, tail: 0 };
  const cut = a ? samples[a].t : 0;
  return { samples: samples.slice(a, b + 1).map(p => (cut ? { ...p, t: p.t - cut } : p)), cut, tail: samples[n - 1].t - samples[b].t };
}

// I 10 km più guidati: la finestra con più gradi di curva (somma delle rotazioni in curva), da un giro
// di almeno 15 km. null se non c'è abbastanza strada o quasi nessuna curva.
export function bestStretch(samples, cv, len = 10000) {
  const cum = cumulative(samples), tot = cum[cum.length - 1];
  if (tot < len * 1.5 || cv.length < 6) return null;
  const turn = c => { let g = 0; for (let i = c.i0; i < c.i1; i++) g += Math.abs(samples[i].w || 0) * (samples[i + 1].t - samples[i].t) / 1000; return g || c.lean; };
  const list = cv.map(c => ({ d0: cum[c.i0], d1: cum[c.i1], g: turn(c) }));
  let best = null;
  for (let a = 0; a < list.length; a++) {
    let g = 0, k = a;
    while (k < list.length && list[k].d1 - list[a].d0 <= len) g += list[k++].g;
    if (!best || g > best.g) best = { a, b: k - 1, g, n: k - a, d0: list[a].d0 };
  }
  const from = Math.max(0, Math.min(tot - len, best.d0));
  const i0 = cum.findIndex(d => d >= from), i1 = cum.findIndex(d => d >= from + len);
  return { i0, i1: i1 < 0 ? samples.length - 1 : i1, from, len, curves: best.n, turn: best.g };
}

// Tempo passato a ogni piega (secondi, a passi di 10° per lato), in marcia sopra 20 km/h
export function leanTime(samples) {
  const L = [0, 0, 0, 0, 0], R = [0, 0, 0, 0, 0];
  for (let i = 1; i < samples.length; i++) {
    const p = samples[i], dt = (p.t - samples[i - 1].t) / 1000, a = Math.abs(p.l);
    if (dt > 1 || p.s < 20 || a < 10) continue;
    (p.l < 0 ? L : R)[Math.min(4, Math.floor(a / 10) - 1)] += dt;
  }
  return { left: L, right: R };
}

// ------------------------------------------------------------------ GPX
const xmlEsc = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
// Traccia GPX 1.1 (un punto ogni mezzo secondo), con velocità e piega come estensioni.
// Un buco nella registrazione apre un nuovo segmento.
// Quando si riapre il gas dopo la corda: secondi dal punto di massima piega al primo tratto di
// almeno 0,3 s sopra 0,08 G di accelerazione (G medie su 4 campioni). null se non succede entro
// la fine della curva + 3 s.
export function reopenAfter(samples, c) {
  const end = Math.min(samples.length - 1, c.i1), tEnd = samples[end].t + 3000;
  let run = 0, t0 = null;
  for (let i = Math.max(c.apex, 3); i < samples.length && samples[i].t <= tEnd; i++) {
    const g = (samples[i].gy + samples[i - 1].gy + samples[i - 2].gy + samples[i - 3].gy) / 4;
    if (g > 0.08) { if (!run) t0 = samples[i].t; run = samples[i].t - t0 + 1; if (run >= 300) return (t0 - samples[c.apex].t) / 1000; }
    else run = 0;
  }
  return null;
}

// Frenate attorno a una curva (G medie su 4 campioni, soglia 0,15 G): la più forte nei 6 s prima
// dell'ingresso fino alla corda (entry: g, v, inside = ancora in frenata dentro la curva, lean = piega quando si rallenta ancora oltre 0,3 G, sec = durata, drop = km/h persi) e
// quella dopo la corda (mid: g), che di solito è una correzione.
export function curveBrakes(samples, c) {
  const sm = i => (samples[i].gy + samples[i - 1].gy + samples[i - 2].gy + samples[i - 3].gy) / 4;
  let a = c.i0;
  while (a > 3 && samples[a].t > samples[c.i0].t - 6000) a--;
  let entry = null, mid = null;
  for (let i = Math.max(a, 3); i <= c.apex; i++) { const g = -sm(i); if (g > 0.15 && (!entry || g > entry.g)) entry = { g, i }; }
  if (entry) {
    let j = entry.i; while (j > 3 && -sm(j - 1) > 0.05) j--;
    let k = entry.i; while (k < c.apex && -sm(k + 1) > 0.05) k++;
    // lean: piega nell'ultimo istante con rallentamento ancora sopra 0,3 G (sotto può essere solo
    // freno motore, cioè gas chiuso)
    let h = entry.i; while (h < k && -sm(h + 1) >= 0.3) h++;
    // sec, drop: quanto dura il rallentamento e quanti km/h si perdono (per lo stile di frenata)
    entry = { g: Math.round(entry.g * 100) / 100, v: samples[j].s, inside: k > c.i0 + 4, lean: Math.abs(samples[h].l),
      sec: (samples[k].t - samples[j].t) / 1000, drop: samples[j].s - samples[k].s };
  }
  for (let i = c.apex + 1; i <= c.i1 && i < samples.length; i++) { const g = -sm(i); if (g > 0.15 && (!mid || g > mid.g)) mid = { g: Math.round(g * 100) / 100 }; }
  return { entry, mid };
}

export function toGPX({ title, started_at }, samples) {
  const t0 = new Date(started_at).getTime();
  const iso = t => new Date(t0 + t).toISOString();
  const head = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Piega" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v2" xmlns:piega="https://salvatoresa.github.io/telemetria-moto/gpx/1">
<metadata><name>${xmlEsc(title || 'Giro')}</name><time>${iso(0)}</time></metadata>
<trk><name>${xmlEsc(title || 'Giro')}</name><type>motorcycling</type>
<trkseg>`;
  const pts = [];
  let last = -Infinity, prevT = null;
  for (const p of samples) {
    if (prevT != null && p.t - prevT >= 10000) pts.push('</trkseg>\n<trkseg>');
    prevT = p.t;
    if (p.t - last < 500) continue;
    last = p.t;
    pts.push(`<trkpt lat="${p.la.toFixed(7)}" lon="${p.lo.toFixed(7)}">${p.al != null ? `<ele>${Math.round(p.al)}</ele>` : ''}<time>${iso(p.t)}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:speed>${(p.s / 3.6).toFixed(2)}</gpxtpx:speed></gpxtpx:TrackPointExtension><piega:lean>${p.l.toFixed(1)}</piega:lean><piega:glat>${p.gx.toFixed(2)}</piega:glat><piega:glong>${p.gy.toFixed(2)}</piega:glong></extensions></trkpt>`);
  }
  return `${head}\n${pts.join('\n')}\n</trkseg>\n</trk>\n</gpx>\n`;
}

// ------------------------------------------------------------------ CSV
// Tutti i canali, un campione per riga (10 al secondo), separatore ";" e virgola decimale come
// li apre Excel in italiano. Grandezze calcolate e misurate sono dette nell'intestazione.
export function toCSV({ started_at }, samples) {
  const t0 = new Date(started_at).getTime();
  const n = (x, d) => x == null || !isFinite(x) ? '' : x.toFixed(d).replace('.', ',');
  const head = ['ora', 't_s', 'lat', 'lon', 'velocita_kmh', 'piega_deg', 'piega_richiesta_deg', 'g_lat_calcolata', 'g_long', 'imbardata_deg_s', 'raggio_m', 'quota_m', 'precisione_gps_m', 'senza_gps'];
  const rows = samples.map(p => {
    const v = p.s / 3.6, w = p.w != null ? p.w * Math.PI / 180 : null;
    const r = w && Math.abs(w) > 0.02 && v > 2 ? v / Math.abs(w) : null;
    return [new Date(t0 + p.t).toISOString(), n(p.t / 1000, 2), p.la.toFixed(7), p.lo.toFixed(7), n(p.s, 1), n(p.l, 1), n(p.k, 1), n(p.gx, 2), n(p.gy, 2),
      n(p.w, 1), r != null && r < 2000 ? n(r, 0) : '', n(p.al, 0), n(p.q, 1), p.ng ? 1 : 0].join(';');
  });
  return '\ufeff' + [head.join(';'), ...rows].join('\r\n') + '\r\n';
}

// ------------------------------------------------------------------ stesso tratto in due giri
// Trova i tratti di strada percorsi da entrambi i giri (stesso verso) e, punto per punto, il
// distacco in secondi. Le tracce vengono ricampionate ogni 10 m; un punto di A è abbinato al punto
// di B più vicino entro 20 m con una direzione simile, proseguendo in avanti lungo B.
export function matchTracks(A, B, { step = 10, near = 20, minLen = 300 } = {}) {
  const res = { stretches: [], gainA: new Float64Array(A.length).fill(NaN), bOnA: new Float64Array(B.length).fill(NaN) };
  if (A.length < 2 || B.length < 2) return res;
  const la0 = A[0].la, lo0 = A[0].lo, kx = 111320 * Math.cos(la0 * RAD), ky = 111320;
  const cumA = cumulative(A), cumB = cumulative(B);
  const rs = (S, cum) => {
    const out = [], total = cum[cum.length - 1];
    let k = 0;
    for (let d = 0; d <= total; d += step) {
      while (k < cum.length - 2 && cum[k + 1] < d) k++;
      const a = S[k], b = S[k + 1], seg = cum[k + 1] - cum[k];
      const f = seg > 0 ? Math.max(0, Math.min(1, (d - cum[k]) / seg)) : 0;
      const la = a.la + (b.la - a.la) * f, lo = a.lo + (b.lo - a.lo) * f;
      out.push({ x: (lo - lo0) * kx, y: (la - la0) * ky, la, lo, t: a.t + (b.t - a.t) * f, d, i: k, f, gap: b.t - a.t > 5000 });
    }
    for (let q = 0; q < out.length; q++) {
      const p1 = out[Math.max(0, q - 2)], p2 = out[Math.min(out.length - 1, q + 2)];
      out[q].h = Math.atan2(p2.x - p1.x, p2.y - p1.y);
    }
    return out;
  };
  const PA = rs(A, cumA), PB = rs(B, cumB);
  const C = 25, key = (x, y) => `${Math.floor(x / C)},${Math.floor(y / C)}`, grid = new Map();
  PB.forEach((p, j) => { if (p.gap) return; const k = key(p.x, p.y); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(j); });
  const cands = p => {
    const cx = Math.floor(p.x / C), cy = Math.floor(p.y / C), out = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const j of grid.get(`${cx + dx},${cy + dy}`) || []) {
        const q = PB[j], d = Math.hypot(q.x - p.x, q.y - p.y);
        let dh = Math.abs(q.h - p.h) % (2 * Math.PI); if (dh > Math.PI) dh = 2 * Math.PI - dh;
        if (d < near && dh < 45 * RAD) out.push({ j, d });
      }
    }
    return out;
  };
  const runs = [];
  let cur = null, miss = 0;
  const close = () => { if (cur && PA[cur[cur.length - 1][0]].d - PA[cur[0][0]].d >= minLen) runs.push(cur); cur = null; miss = 0; };
  for (let k = 0; k < PA.length; k++) {
    if (PA[k].gap) { close(); continue; }
    const cs = cands(PA[k]);
    if (cur) {
      const lastJ = cur[cur.length - 1][1];
      const ok = cs.filter(c => c.j > lastJ && c.j <= lastJ + 6 + miss * 2).sort((a, b) => a.d - b.d)[0];
      if (ok) { cur.push([k, ok.j]); miss = 0; continue; }
      if (cs.some(c => c.j === lastJ)) continue;   // B più lento qui: stesso punto
      if (++miss <= 3) continue;
      close();
    }
    const best = cs.sort((a, b) => a.d - b.d)[0];
    if (best) cur = [[k, best.j]];
  }
  close();
  for (const run of runs) {
    const [a0, b0] = run[0], [a1, b1] = run[run.length - 1];
    const gain = run.map(([k, j]) => ((PB[j].t - PB[b0].t) - (PA[k].t - PA[a0].t)) / 1000);
    // distacco sui campioni di A e posizione dei campioni di B sull'asse delle distanze di A
    for (let q = 0; q + 1 < run.length; q++) {
      const [k1, j1] = run[q], [k2, j2] = run[q + 1];
      for (let i = PA[k1].i; i <= PA[k2].i + 1 && i < A.length; i++) {
        const dd = PA[k2].d - PA[k1].d, f = dd > 0 ? Math.max(0, Math.min(1, (cumA[i] - PA[k1].d) / dd)) : 0;
        if (cumA[i] >= PA[k1].d - 1 && cumA[i] <= PA[k2].d + 1) res.gainA[i] = gain[q] + (gain[q + 1] - gain[q]) * f;
      }
      for (let i = PB[j1].i; i <= PB[j2].i + 1 && i < B.length; i++) {
        const dd = PB[j2].d - PB[j1].d, f = dd > 0 ? (cumB[i] - PB[j1].d) / dd : 0;
        if (f >= -0.01 && f <= 1.01) res.bOnA[i] = PA[k1].d + (PA[k2].d - PA[k1].d) * Math.max(0, Math.min(1, f));
      }
    }
    const iA0 = PA[a0].i, iA1 = Math.min(A.length - 1, PA[a1].i + 1), iB0 = PB[b0].i, iB1 = Math.min(B.length - 1, PB[b1].i + 1);
    const maxLean = (S, i0, i1) => Math.max(0, heldMax(S, p => p.s > 10 ? p.l : 0, i0, i1).v, heldMax(S, p => p.s > 10 ? -p.l : 0, i0, i1).v);
    const tA = (PA[a1].t - PA[a0].t) / 1000, tB = (PB[b1].t - PB[b0].t) / 1000, len = PA[a1].d - PA[a0].d;
    // pezzi di circa 100 m: chi ha guadagnato tempo in ognuno (per colorare la mappa)
    const pieces = [];
    for (let q = 0; q < run.length - 1; q += 10) {
      const e = Math.min(run.length - 1, q + 10);
      pieces.push({ pts: run.slice(q, e + 1).map(([k]) => [PA[k].la, PA[k].lo]), gain: gain[e] - gain[q] });
    }
    res.stretches.push({
      iA0, iA1, iB0, iB1, len, tA, tB, gain: tB - tA, dA0: PA[a0].d, dA1: PA[a1].d,
      vA: len / tA * 3.6, vB: len / tB * 3.6, leanA: maxLean(A, iA0, iA1), leanB: maxLean(B, iB0, iB1), pieces,
    });
  }
  return res;
}
