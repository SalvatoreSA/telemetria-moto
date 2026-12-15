// Traccia: campioni, codifica compatta, statistiche.
// Campione: { t: ms dall'inizio, la, lo, s: km/h, l: piega della moto in gradi (+ destra), gx: G laterale,
//   gy: G longitudinale (+ accelera), al: altitudine m, k: piega "teorica" di moto + pilota (facoltativa) }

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
export function encode(samples, t0) {
  const o = { v: 1, t0, t: [], la: [], lo: [], s: [], l: [], gx: [], gy: [], al: [] };
  const hasK = samples.some(p => p.k != null);
  if (hasK) o.k = [];
  let pt = 0, pla = 0, plo = 0;
  for (const p of samples) {
    const t = Math.round(p.t), la = Math.round(p.la * 1e6), lo = Math.round(p.lo * 1e6);
    o.t.push(t - pt); o.la.push(la - pla); o.lo.push(lo - plo);
    pt = t; pla = la; plo = lo;
    o.s.push(Math.round(p.s * 10)); o.l.push(Math.round(p.l * 10));
    o.gx.push(Math.round(p.gx * 100)); o.gy.push(Math.round(p.gy * 100));
    o.al.push(p.al == null ? null : Math.round(p.al));
    if (hasK) o.k.push(p.k == null ? null : Math.round(p.k * 10));
  }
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
    out.push(p);
  }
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
  // piega solo in marcia: da fermi si vede l'inclinazione della moto (cavalletto, piede a terra)
  st.max_lean_right = robustMax(samples.map(p => p.s > 10 ? Math.max(0, p.l) : 0), W);
  st.max_lean_left = robustMax(samples.map(p => p.s > 10 ? Math.max(0, -p.l) : 0), W);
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

// Corpo rispetto alla moto nelle curve vere: quanto la moto piega meno (+) o più (−) della piega
// "teorica" dell'insieme moto + pilota. Positivo: il pilota si sporge dentro la curva.
export function bodyLean(samples) {
  let s = 0, n = 0;
  for (const p of samples) if (p.k != null && p.s > 30 && Math.abs(p.k) > 15 && Math.sign(p.k) === Math.sign(p.l)) { s += Math.abs(p.k) - Math.abs(p.l); n++; }
  return n >= 30 ? s / n : null;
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
