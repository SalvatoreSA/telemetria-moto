// Piloti finti con un'abitudine nota, per provare il coach: li usano test/coach-tests.mjs e le prove nel browser (test/e2e/).
// Il rumore è quello dei telefoni veri (docs/SENSORI.md): piega ±2° che cambia piano, accelerometro ±0,03 G con una deriva.
import { encode, decode } from '../js/track.js';

const G = 9.81, RAD = Math.PI / 180;
let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd()), chance = p => rnd() < p;

// Un giro di n curve alternate. Ogni pilota è una serie di abitudini, a sinistra e a destra (h(dir) restituisce ciò che cambia):
//   brake [G, km/h persi] · trail quanto dentro la discesa rilascia (0-1) · again quota di curve con un secondo rallentamento · dip quota di
//   curve in cui rialza e ributta giù · shut quota della percorrenza a gas chiuso · lead secondi fra gas e rialzo · lean piega
export function ridden(sd, h = () => ({}), { n = 26, noise = 1, still = 3 } = {}) {
  seed = sd * 7919 + 13; for (let i = 0; i < 20; i++) rnd();
  const S = []; let t = 0, v = 60, x = 0, hd = 0, la = 45, lo = 9, el = 0, eg = 0, es = 0;
  const put = (l, g) => {
    v = Math.max(18, v + g * G * 0.1 * 3.6); const w = v > 5 ? Math.tan(l * RAD) * G / (v / 3.6) : 0; hd += w * 0.1; la += v / 36 * Math.cos(hd) / 111320; lo += v / 36 * Math.sin(hd) / 78700; x += v / 36;
    el += -el * 0.07 + gauss() * 2 * Math.sqrt(1 - 0.93 ** 2); eg += -eg * 0.01 + gauss() * 0.03 * Math.sqrt(1 - 0.99 ** 2); es += -es * 0.05 + gauss() * 0.3 * Math.sqrt(1 - 0.95 ** 2);
    S.push({ t, la, lo, s: v + noise * es, l: l + noise * el, k: l + noise * (el * 0.3 + gauss()), w: w / RAD, gx: Math.tan(l * RAD), gy: g + noise * (eg - 0.015 + gauss() * 0.03), al: 100 }); t += 100;
  };
  const ease = u => (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, u)))) / 2;
  for (let i = 0; i < 40; i++) put(0, 0);
  for (let i = 0; i < n; i++) {
    const dir = i % 2 ? 1 : -1, o = { brake: [0.4, 22], trail: 0.6, again: 0, dip: 0, shut: 0, lead: 0.8, lean: 21, ...h(dir, i) }, top = o.lean + gauss() * 2, mid = 3.5 + 2.5 * rnd(), fast = 52 + 14 * rnd();
    for (let k = 0; k < still * 10 || v < fast - 2; k++) put(0, v < fast ? 0.13 : 0);
    const [bg, drop] = o.brake, T = drop / 3.6 / (bg * 0.8 * G), IN = 1.1, over = o.trail * IN, dipAt = chance(o.dip) ? 0.45 : null, again = chance(o.again), N = Math.round((T + IN - over + mid + 1.1) * 10);
    for (let k = 0; k < N; k++) {
      const s = k / 10, a = s - (T - over), m = a - IN, u = m / mid; let l = top * (m < 0 ? ease(a / IN) : m > mid ? 1 - ease((m - mid) / 1.1) : 1), g = 0;
      if (s < T) g = -bg * Math.min(1, s / 0.3, (T - s) / Math.max(0.2, over || 0.2)); else if (m > 0 && u < o.shut) g = -0.11; else if (m > mid - o.lead) g = 0.14 * Math.min(1, (m - mid + o.lead) / 0.4);
      if (dipAt && m > 0 && m < mid) l -= 9 * Math.exp(-(((m - dipAt * mid) / 0.55) ** 2)); if (again && m > 0.35 * mid && m < 0.35 * mid + 0.8) g = -0.26;
      put(dir * l, g);
    }
    for (let k = 0; k < Math.max(0, -o.lead) * 10; k++) put(0, 0); for (let k = 0; k < 8; k++) put(0, 0.13);
  }
  for (let i = 0; i < 40; i++) put(0, 0);
  return decode(encode(S, 0));
}
