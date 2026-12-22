// Linee compatte (formato "polyline": differenze a base 64, 5 decimali = circa 1 m). Modulo puro.
export function encodeLine(pts) {
  let out = '', pa = 0, po = 0;
  const put = v => { let n = v < 0 ? ~(v << 1) : v << 1; while (n >= 32) { out += String.fromCharCode((32 | (n & 31)) + 63); n >>= 5; } out += String.fromCharCode(n + 63); };
  for (const [la, lo] of pts) { const a = Math.round(la * 1e5), o = Math.round(lo * 1e5); put(a - pa); put(o - po); pa = a; po = o; }
  return out;
}
export function decodeLine(s) {
  const out = []; let i = 0, a = 0, o = 0;
  const get = () => { let r = 0, k = 0, c; do { c = s.charCodeAt(i++) - 63; r |= (c & 31) << k; k += 5; } while (c >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < s.length) { a += get(); o += get(); out.push([a / 1e5, o / 1e5]); }
  return out;
}
// Toglie i punti che spostano la linea meno di tol metri (Douglas-Peucker, senza ricorsione).
export function simplify(pts, tol) {
  const n = pts.length; if (n < 3) return pts.slice();
  const kx = 111320 * Math.cos(pts[0][0] * Math.PI / 180), ky = 111320, keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const st = [[0, n - 1]];
  while (st.length) {
    const [a, b] = st.pop(); if (b - a < 2) continue;
    const ax = pts[a][1] * kx, ay = pts[a][0] * ky, dx = pts[b][1] * kx - ax, dy = pts[b][0] * ky - ay, L2 = dx * dx + dy * dy;
    let m = -1, md = tol * tol;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][1] * kx - ax, py = pts[i][0] * ky - ay, t = L2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / L2)) : 0;
      const d = (px - t * dx) ** 2 + (py - t * dy) ** 2; if (d > md) { md = d; m = i; }
    }
    if (m > 0) { keep[m] = 1; st.push([a, m], [m, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
