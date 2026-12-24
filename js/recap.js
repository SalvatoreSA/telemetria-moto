// Riepilogo di un mese o di un anno: i conti (puri, provati in test/track-tests.mjs) e l'immagine da mandare.
// Niente velocità né nei conti in vista né nell'immagine: si confrontano strada, curve, piega e pulizia.
import { readSketch } from './sketch.js';
import { colorAt } from './map.js';
import { fmtInt, fmt1 } from './ui.js';
import { $t, LOCALE } from './i18n.js';

const month = new Intl.DateTimeFormat(LOCALE, { month: 'long' }), monthYear = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' });
export const MONTHS = Array.from({ length: 12 }, (_, m) => month.format(new Date(2026, m, 1)));
const two = n => String(n).padStart(2, '0');
// Periodo di un giro nell'ora del telefono: '2026' oppure '2026-06'
export const keyOf = (iso, month) => { const d = new Date(iso); return d.getFullYear() + (month ? '-' + two(d.getMonth() + 1) : ''); };
export const monthName = k => (+k.slice(0, 4) === new Date().getFullYear() ? MONTHS[+k.slice(5) - 1] : periodName(k));      // un mese di quest'anno: l'anno non serve
export const periodName = k => (k.length > 4 ? monthYear.format(new Date(+k.slice(0, 4), +k.slice(5) - 1, 1)) : k);
const sum = a => a.reduce((x, y) => x + y, 0);
const lean = r => Math.max(r.max_lean_left || 0, r.max_lean_right || 0);

// Numeri di un gruppo di giri. Piega tipica e voto pesano per numero di curve: un giro di 200 curve conta più di uno di 5.
export function sums(rides) {
  const wavg = f => { const l = rides.filter(r => r.curves > 0 && f(r) != null); return l.length ? sum(l.map(r => f(r) * r.curves)) / sum(l.map(r => r.curves)) : null; };
  const top = f => rides.reduce((b, r) => (f(r) > 0 && (!b || f(r) > f(b)) ? r : b), null);
  return {
    n: rides.length, m: sum(rides.map(r => r.distance_m || 0)), sec: sum(rides.map(r => r.moving_s || 0)), curves: sum(rides.map(r => r.curves || 0)),
    left: Math.max(0, ...rides.map(r => r.max_lean_left || 0)), right: Math.max(0, ...rides.map(r => r.max_lean_right || 0)), typ: wavg(r => r.lean_typ), score: wavg(r => r.score),
    days: new Set(rides.map(r => new Date(r.started_at).toDateString())).size, longest: top(r => r.distance_m || 0), leanest: top(lean), best: top(r => (r.curves >= 10 ? r.score || 0 : 0)),
  };
}
// Il periodo diviso in colonne: un anno in dodici mesi, un mese nei suoi giorni
export function columns(rides, key) {
  const y = +key.slice(0, 4), m = key.length > 4 ? +key.slice(5) - 1 : null, n = m == null ? 12 : new Date(y, m + 1, 0).getDate();
  const at = r => { const d = new Date(r.started_at); return m == null ? d.getMonth() : d.getDate() - 1; };
  return Array.from({ length: n }, (_, k) => ({ k, label: m == null ? MONTHS[k] : String(k + 1), key: m == null ? `${key}-${two(k + 1)}` : null, ...sums(rides.filter(r => at(r) === k)) }));
}
// Chilometri di strade diverse: un tratto rifatto conta una volta sola. Le tracce leggere sbagliano fino a 15 m
// e il GPS altri 5-10, quindi due passaggi sulla stessa strada cadono in caselle vicine (28 m).
export function uniqueKm(lines) {
  const first = lines.find(l => l.length); if (!first) return 0;
  const C = 28, seen = new Map(), [la0, lo0] = first[0], ky = 111320, kx = ky * Math.cos(la0 * Math.PI / 180), key = (x, y) => x * 4e6 + y;
  let m = 0;
  lines.forEach((pts, n) => {
    let run = 0;
    for (let i = 1; i < pts.length; i++) {
      const x0 = (pts[i - 1][1] - lo0) * kx, y0 = (pts[i - 1][0] - la0) * ky, dx = (pts[i][1] - lo0) * kx - x0, dy = (pts[i][0] - la0) * ky - y0, L = Math.hypot(dx, dy), k = Math.max(1, Math.round(L / 20));
      for (let j = 0; j < k; j++) {
        run += L / k; const cx = Math.floor((x0 + dx * (j + 0.5) / k) / C), cy = Math.floor((y0 + dy * (j + 0.5) / k) / C); let old = false;
        for (let a = -1; a <= 1 && !old; a++) for (let b = -1; b <= 1; b++) { const s = seen.get(key(cx + a, cy + b)); if (s && (s[0] !== n || run - s[1] > 400)) { old = true; break; } }
        if (!old) m += L / k;
        const q = key(cx, cy); if (!seen.has(q)) seen.set(q, [n, run]);
      }
    }
  });
  return m / 1000;
}

// ------------------------------------------------------------------ immagine (1080 × 1350, foglio di misura)
const INK = '#111214', PAPER = '#f7f7f4', MUTED = '#6b6e76', LEFT = '#1c66d0', RIGHT = '#a85200', MAX = '#ff2a3d';
export async function recapImage({ title, who, rides, s, roads, leanMax = 45 }) {
  const W = 1080, H = 1350, M = 60, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  await Promise.all(['800 100px Archivo', '600 30px Archivo'].map(f => document.fonts.load(f, 'Piega 0123').catch(() => {})));
  // carattere stretto: con la parola chiave nella scorciatoia, o con la proprietà della tela dove serve quella
  const font = (px, tight = true) => { g.font = `${tight ? 'extra-condensed 800' : '600'} ${px}px Archivo, "Arial Narrow", sans-serif`; try { g.fontStretch = tight ? 'extra-condensed' : 'normal'; } catch {} };
  // testo che non esce mai dal suo spazio: se serve si rimpicciolisce. Restituisce la larghezza
  const text = (t, x, y, px, { max = W, tight = true, color = INK, align = 'left' } = {}) => { g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic'; font(px, tight); while (px > 14 && g.measureText(t).width > max) font(--px, tight); g.fillText(t, x, y); return g.measureText(t).width; };
  g.fillStyle = PAPER; g.fillRect(0, 0, W, H); g.fillStyle = 'rgba(17,18,20,.055)'; for (let x = 0; x < W; x += 30) g.fillRect(x, 0, 1.5, H); for (let y = 0; y < H; y += 30) g.fillRect(0, y, W, 1.5);
  text(title, M, 168, 150, { max: W - 2 * M }); g.fillStyle = INK; g.fillRect(M, 204, W - 2 * M, 5);
  // le strade: ogni giro la sua forma, nord in alto, colorata per piega (dal più lungo; al massimo 42)
  const S = rides.map(r => readSketch(r.sketch)).filter(q => q && q.pts.length > 3).map(q => { const k = Math.cos(q.pts[0][0] * Math.PI / 180), P = q.pts.map(p => [p[1] * k, -p[0]]), xs = P.map(p => p[0]), ys = P.map(p => p[1]); return { P, lean: q.lean, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; });
  const show = S.slice(0, 42), X0 = M, Y0 = 236, BW = W - 2 * M, BH = 560;
  if (show.length) {
    let cols = 1, side = 0; for (let c = 1; c <= show.length; c++) { const q = Math.min(BW / c, BH / Math.ceil(show.length / c)); if (q > side) { side = q; cols = c; } }
    const rowsN = Math.ceil(show.length / cols), cw = BW / cols, ch = BH / rowsN, box = Math.min(cw, ch) * 0.8, lw = Math.max(3, Math.min(9, box / 34));
    g.lineCap = g.lineJoin = 'round';
    show.forEach((q, n) => {
      const z = box / Math.max(q.x1 - q.x0, q.y1 - q.y0, 1e-9), r = Math.floor(n / cols), inRow = r === rowsN - 1 ? show.length - r * cols : cols, ox = X0 + (n % cols + 0.5) * cw + (cols - inRow) * cw / 2 - (q.x0 + q.x1) / 2 * z, oy = Y0 + (r + 0.5) * ch - (q.y0 + q.y1) / 2 * z;
      g.lineWidth = lw;
      for (let i = 1; i < q.P.length; i++) { const l = q.lean[i - 1]; if (l == null) continue; g.strokeStyle = colorAt(Math.abs(l) / leanMax); g.beginPath(); g.moveTo(q.P[i - 1][0] * z + ox, q.P[i - 1][1] * z + oy); g.lineTo(q.P[i][0] * z + ox, q.P[i][1] * z + oy); g.stroke(); }
    });
  }
  // numeri
  g.fillStyle = INK; g.fillRect(M, 826, W - 2 * M, 2.5);
  const km = fmtInt(s.m / 1000), w = text(km, M, 1010, 210, { max: 400 }); text('km', M + w + 14, 1010, 70, { color: MUTED });
  [[fmtInt(s.n), s.n === 1 ? $t('giro') : $t('giri')], [fmtInt(s.curves), $t('curve')], s.score != null ? [fmt1(s.score), $t('voto')] : null, roads ? [fmtInt(roads), roads === 1 ? $t('strada bella') : $t('strade belle')] : null].filter(Boolean).forEach(([v, l], k) => { const x = 650 + (k % 2) * 210, y = 916 + (k >> 1) * 102; const q = text(v, x, y, 74, { max: 130 }); text(l, x + q + 10, y, 25, { tight: false, color: MUTED, max: 200 - q }); });
  // la scala della piega coi due massimi
  if (s.left || s.right) {
    const y = 1130, x = a => W / 2 + a / 60 * (W / 2 - M); g.lineWidth = 2;
    for (let a = -60; a <= 60; a += 10) { g.strokeStyle = a ? '#a9aaa8' : INK; g.beginPath(); g.moveTo(x(a), y - (a % 30 ? 9 : 16)); g.lineTo(x(a), y + 16); g.stroke(); }
    g.fillStyle = LEFT; g.fillRect(x(-s.left), y - 5, x(0) - x(-s.left), 10); g.fillStyle = RIGHT; g.fillRect(x(0), y - 5, x(s.right) - x(0), 10); g.fillStyle = MAX; for (const a of [-s.left, s.right]) if (a) g.fillRect(x(a) - 3.5, y - 26, 7, 52);
    text(`${fmtInt(s.left)}°`, M, y + 116, 100, { color: LEFT }); text(`${fmtInt(s.right)}°`, W - M, y + 116, 100, { color: RIGHT, align: 'right' }); text($t`piega massima${s.typ ? $t`, tipica ${fmtInt(s.typ)}°` : ''}`, W / 2, y + 100, 28, { tight: false, color: MUTED, align: 'center' });
  }
  g.fillStyle = INK; g.fillRect(M, 1276, W - 2 * M, 2.5); text('Piega', M, 1326, 46); text([who, $t('telemetria per moto')].filter(Boolean).join(' · '), W - M, 1322, 26, { tight: false, color: MUTED, align: 'right', max: 760 });
  return new Promise(r => cv.toBlob(r, 'image/png'));
}
