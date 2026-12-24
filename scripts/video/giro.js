// Un giro finto su una strada vera: la linea viene dal catalogo dell'app, velocità e piega dalla fisica. Restituisce i campioni come li salva l'app.
const RAD = Math.PI / 180, G = 9.81;
const gauss = (a, s) => { const n = a.length, h = Math.ceil(s * 3), w = Array.from({ length: h + 1 }, (_, k) => Math.exp(-k * k / 2 / s / s)), o = new Float64Array(n); for (let i = 0; i < n; i++) { const q = Math.min(h, i, n - 1 - i); let t = a[i] * w[0], c = w[0]; for (let k = 1; k <= q; k++) { t += (a[i - k] + a[i + k]) * w[k]; c += 2 * w[k]; } o[i] = t / c; } return o; };
// line: [[lat, lon]…]; lat: G laterali che usa chi guida; top: km/h massimi; hang: quanto si sporge (gradi fra moto e insieme, a 40° di piega)
export function giro(line, { lat = 0.8, top = 84, brake = 0.45, gas = 0.34, hang = -1.5, v0 = 50, soft = 5, rev = false } = {}) {
  const P = rev ? line.slice().reverse() : line, la0 = P[0][0], lo0 = P[0][1], kx = 111320 * Math.cos(la0 * RAD), ky = 111320, X = [], Y = [];
  for (let i = 1; i < P.length; i++) { const x0 = (P[i - 1][1] - lo0) * kx, y0 = (P[i - 1][0] - la0) * ky, x1 = (P[i][1] - lo0) * kx, y1 = (P[i][0] - la0) * ky, L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(L)); for (let k = 0; k < n; k++) { X.push(x0 + (x1 - x0) * k / n); Y.push(y0 + (y1 - y0) * k / n); } }
  const x = gauss(X, soft), y = gauss(Y, soft), n = x.length, d = new Float64Array(n), h = new Float64Array(n);
  for (let i = 1; i < n; i++) d[i] = d[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2); h[i] = Math.atan2(x[b] - x[a], y[b] - y[a]); if (i) { let q = h[i] - h[i - 1]; q -= 2 * Math.PI * Math.round(q / 2 / Math.PI); h[i] = h[i - 1] + q; } }
  const K = new Float64Array(n); for (let i = 0; i < n; i++) { const a = Math.max(0, i - 5), b = Math.min(n - 1, i + 5); K[i] = (h[b] - h[a]) / Math.max(1, d[b] - d[a]); }
  const k = gauss(K, 4), v = new Float64Array(n); for (let i = 0; i < n; i++) v[i] = Math.min(top / 3.6, Math.sqrt(lat * G / Math.max(1e-5, Math.abs(k[i]))));
  // in curva si va a velocità costante: la minima si tiene per tutta la curva, e si frena prima di piegare
  { const w = 13, m = new Float64Array(n); for (let i = 0; i < n; i++) { let q = 1e9; for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) q = Math.min(q, v[j]); m[i] = q; } const g = gauss(m, 4); for (let i = 0; i < n; i++) v[i] = Math.min(v[i], g[i]); }
  const left = (i, e = 0.5) => Math.max(0.06, 1 - (v[i] * v[i] * Math.abs(k[i]) / lat / G) ** 2) ** e;                          // quello che resta per frenare o accelerare, piegati
  v[0] = Math.min(v[0], v0 / 3.6); for (let i = 1; i < n; i++) { const a = gas * G * left(i - 1) * (1 - 0.45 * v[i - 1] / 30); v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * a * (d[i] - d[i - 1]))); }
  for (let i = n - 2; i >= 0; i--) { const a = brake * G * left(i + 1, 1.8); v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * a * (d[i + 1] - d[i]))); }
  const t = new Float64Array(n); for (let i = 1; i < n; i++) t[i] = t[i - 1] + (d[i] - d[i - 1]) / Math.max(1, (v[i] + v[i - 1]) / 2) * 1000;
  const m = Math.floor(t[n - 1] / 100), S = [], raw = { v: [], l: [], la: [], lo: [] }; for (let q = 0, i = 0; q < m; q++) { while (t[i + 1] < q * 100) i++; const f = (q * 100 - t[i]) / (t[i + 1] - t[i]), at = a => a[i] + (a[i + 1] - a[i]) * f, V = at(v); raw.v.push(V); raw.l.push(Math.atan(V * V * at(k) / G) / RAD); raw.la.push(la0 + at(y) / ky); raw.lo.push(lo0 + at(x) / kx); }
  const l = gauss(raw.l, 2.2), s = gauss(raw.v, 1.5);
  for (let q = 0; q < m; q++) { const gy = (s[Math.min(m - 1, q + 2)] - s[Math.max(0, q - 2)]) / (0.1 * (Math.min(m - 1, q + 2) - Math.max(0, q - 2))) / G; S.push({ t: q * 100, la: raw.la[q], lo: raw.lo[q], s: s[q] * 3.6, l: l[q], k: l[q] + hang * l[q] / 40, b: hang * l[q] / 40, w: 0, gx: Math.tan(l[q] * RAD), gy, al: 200 }); }
  return S;
}

// un difetto in una curva sola: dopo la corda rallenta di nuovo (doppio) di g per sec secondi
export function doppio(S, i, { g = 0.3, sec = 1 } = {}) { const n = Math.round(sec * 10); let dv = 0; for (let k = 0; k < S.length - i; k++) { const p = S[i + k]; if (k < n) { const b = Math.sin(Math.PI * (k + 0.5) / n); p.gy = -g * b; dv += g * b * G * 0.1 * 3.6; } else dv *= 0.93; p.s = Math.max(20, p.s - dv); if (dv < 0.05) break; } return S; }
