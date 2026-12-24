export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), ease = u => { u = clamp(u); return u * u * (3 - 2 * u); }, out3 = u => 1 - (1 - clamp(u)) ** 3, lerp = (a, b, k) => a + (b - a) * k;
export const el = (cls, html = '', parent, css = '') => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; if (css) e.style.cssText += css; parent?.append(e); return e; };
// entra da a in d secondi, esce in b: opacità e un filo di salita
export const entra = (e, t, a, b = 1e9, { d = 0.32, y = 22, x = 0 } = {}) => { const i = out3((t - a) / d), o = b < 1e8 ? 1 - ease((t - b + 0.22) / 0.22) : 1; e.style.opacity = (i * o).toFixed(3); e.style.transform = `translate(${(x * (1 - i)).toFixed(2)}px,${(y * (1 - i)).toFixed(2)}px)`; };
export const tira = (e, t, a, d = 0.5) => { e.style.transform = `scaleX(${out3((t - a) / d).toFixed(4)})`; };
export const it = (v, n = 0) => v.toLocaleString('it-IT', { minimumFractionDigits: n, maximumFractionDigits: n, useGrouping: 'always' });
// matrice CSS che porta il rettangolo w×h sui quattro punti [x, y] (alto sx, alto dx, basso dx, basso sx)
export function quad(w, h, P) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = P, dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3, D = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / D, k = (dx1 * sy - sx * dy1) / D;
  const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, c = x0, d = y1 - y0 + g * y1, e = y3 - y0 + k * y3, f = y0;
  return `matrix3d(${[a / w, d / w, 0, g / w, b / h, e / h, 0, k / h, 0, 0, 1, 0, c, f, 0, 1].map(v => +v.toFixed(9)).join(',')})`;
}
