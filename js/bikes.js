// Le moto per tipo: una sagoma sola di profilo, da cui nascono l'icona del garage (qui) e il modello 3D del replay (js/bike3d.js).
// Forme generiche, nessuna marca. Misure in metri: [avanti, alto], ruota dietro a sinistra.
// front, rear: ruote [avanti, raggio, mezza larghezza]; fork, bar, pivot: piastra di sterzo, manubrio, perno del forcellone; end: dove finisce la coda;
// exhaust: silenziatore [da, a, raggio]; block: basamento; tank, seat, tail: [larghezza, sagoma]; panels: fianchi [sagoma, spessore, distanza dal centro];
// nose: cupolino o mascherina [sagoma, larghezza, pianta, sezione]; belly, skid, beak, rack, rail: puntale, paramotore, becco, portapacchi, tubo sotto la sella;
// cases: borse [sagoma, distanza]; screen: parabrezza [sotto, sopra, larghezza]; lamp: faro tondo [avanti, alto, raggio]; rider: posizione in sella
import { $t } from './i18n.js';
export const KINDS = [['naked', $t('Naked')], ['sport', $t('Sportiva')], ['touring', $t('Turistica')], ['adventure', $t('Enduro')], ['motard', $t('Motard')], ['classic', $t('Classica')], ['cruiser', $t('Custom')], ['scooter', $t('Scooter')]];
export const COLORS = [['#1b1d21', $t('Nero')], ['#eceef1', $t('Bianco')], ['#d7dade', $t('Argento')], ['#767c86', $t('Grigio')], ['#c4202c', $t('Rosso')], ['#f0690a', $t('Arancio')], ['#f0c000', $t('Giallo')], ['#5cb01c', $t('Verde')], ['#1f6b45', $t('Verde scuro')], ['#2f9bd6', $t('Azzurro')], ['#1c4fb0', $t('Blu')], ['#7a3fc0', $t('Viola')]];
export const DEFAULT_LOOK = { kind: 'naked', color: '#d7dade' };
export const kindName = k => (KINDS.find(x => x[0] === k) || KINDS[0])[1];

export const BIKES = {
  naked: {
    front: [0.74, 0.305, 0.062], rear: [-0.71, 0.315, 0.092], fork: [0.47, 0.98], bar: [0.38, 1.09, 0.38], pivot: [-0.12, 0.45], exhaust: [[0, 0.33, 0.15], [-0.5, 0.52, 0.2], 0.052], end: -0.9,
    block: [[-0.24, 0.3], [0.28, 0.26], [0.42, 0.46], [0.36, 0.72], [-0.2, 0.72]],
    tank: [0.31, [[-0.16, 0.82], [0.2, 0.83], [0.44, 0.92], [0.4, 1.05], [0.22, 1.11], [0, 1.05], [-0.14, 0.93]]],
    seat: [0.24, [[-0.1, 0.79], [-0.12, 0.9], [-0.42, 0.89], [-0.52, 0.96], [-0.74, 1], [-0.72, 0.92], [-0.46, 0.81]]],
    tail: [0.19, [[-0.34, 0.76], [-0.4, 0.86], [-0.76, 0.97], [-0.9, 1.02], [-0.88, 0.95], [-0.6, 0.82]]],
    panels: [[[0.17, 0.85], [0.29, 0.67], [0.41, 0.61], [0.55, 0.87], [0.49, 0.965], [0.36, 0.94]], 0.045, 0.168],
    nose: [[[0.55, 0.85], [0.66, 0.84], [0.72, 0.92], [0.67, 1.03], [0.57, 1.04]], 0.17, [[0, 0.9], [0.6, 1], [1, 0.86]], [0.86, 0.8, 3.2, 3.2]],
    rider: { hip: [-0.24, 1], chest: [0.02, 1.4], head: [0.18, 1.62], elbow: [0.14, 1.2, 0.4], hand: [0.37, 1.1, 0.34], knee: [0.17, 0.86, 0.25], foot: [-0.16, 0.42, 0.2] },
  },
  sport: {
    front: [0.72, 0.3, 0.062], rear: [-0.69, 0.315, 0.096], fork: [0.47, 0.94], bar: [0.36, 0.98, 0.31], pivot: [-0.1, 0.45], exhaust: [[-0.05, 0.36, 0.16], [-0.6, 0.56, 0.2], 0.052], end: -0.92,
    block: [[-0.3, 0.27], [0.34, 0.24], [0.46, 0.45], [0.35, 0.72], [-0.2, 0.72]],
    tank: [0.3, [[-0.14, 0.82], [0.22, 0.83], [0.42, 0.92], [0.34, 1.03], [0.16, 1.07], [-0.04, 0.99]]],
    seat: [0.21, [[-0.08, 0.78], [-0.12, 0.88], [-0.38, 0.9], [-0.44, 0.84]]],
    tail: [0.2, [[-0.3, 0.77], [-0.4, 0.89], [-0.62, 1], [-0.92, 1.1], [-0.9, 1.03], [-0.52, 0.79]]],
    panels: [[[0, 0.36], [0.34, 0.25], [0.47, 0.4], [0.585, 0.7], [0.66, 0.8], [0.44, 0.97], [0.3, 0.8], [0.16, 0.56]], 0.05, 0.165],
    belly: [[0, 0.275], [0.35, 0.235], [0.41, 0.3], [0.3, 0.35], [0, 0.37]],
    nose: [[[0.46, 0.85], [0.6, 0.775], [0.78, 0.805], [0.875, 0.85], [0.8, 0.915], [0.64, 1.045], [0.48, 1.03]], 0.4, [[0, 0.96], [0.4, 1], [0.72, 0.74], [1, 0.2]], [0.72, 0.4, 3, 2.2]],
    screen: [[0.71, 1], [0.46, 1.17], 0.26],
    rider: { hip: [-0.26, 1.02], chest: [0.12, 1.33], head: [0.31, 1.5], elbow: [0.18, 1.08, 0.33], hand: [0.36, 0.98, 0.27], knee: [0.13, 0.84, 0.24], foot: [-0.22, 0.5, 0.2] },
  },
  touring: {
    front: [0.79, 0.305, 0.064], rear: [-0.76, 0.315, 0.096], fork: [0.5, 1], bar: [0.32, 1.13, 0.37], pivot: [-0.14, 0.44], exhaust: [[0, 0.32, 0.18], [-0.72, 0.4, 0.23], 0.055], end: -1,
    block: [[-0.3, 0.28], [0.34, 0.25], [0.5, 0.46], [0.4, 0.76], [-0.24, 0.76]],
    tank: [0.36, [[-0.16, 0.82], [0.24, 0.84], [0.46, 0.96], [0.36, 1.09], [0.12, 1.11], [-0.12, 0.98]]],
    seat: [0.33, [[-0.06, 0.8], [-0.1, 0.9], [-0.4, 0.88], [-0.5, 0.97], [-0.9, 1], [-0.94, 0.88], [-0.5, 0.78]]],
    tail: [0.26, [[-0.4, 0.62], [-0.4, 0.8], [-0.94, 0.9], [-1, 0.84], [-0.7, 0.66]]],
    panels: [[[0.08, 0.42], [0.4, 0.3], [0.56, 0.5], [0.68, 0.76], [0.72, 0.86], [0.46, 1.04], [0.3, 0.82], [0.16, 0.64]], 0.07, 0.205],
    nose: [[[0.42, 0.92], [0.62, 0.78], [0.84, 0.815], [0.95, 0.88], [0.86, 0.99], [0.66, 1.14], [0.44, 1.12]], 0.54, [[0, 0.96], [0.4, 1], [0.75, 0.74], [1, 0.24]], [0.72, 0.5, 3, 2.3]],
    cases: [[[-0.44, 0.46], [-0.5, 0.82], [-0.98, 0.88], [-1.06, 0.7], [-1, 0.48]], 0.33],
    screen: [[0.7, 1.1], [0.42, 1.52], 0.42],
    rider: { hip: [-0.28, 1], chest: [-0.12, 1.47], head: [0.02, 1.71], elbow: [0.06, 1.22, 0.4], hand: [0.3, 1.14, 0.35], knee: [0.18, 0.86, 0.27], foot: [-0.02, 0.4, 0.23] },
  },
  adventure: {
    front: [0.82, 0.34, 0.055], rear: [-0.74, 0.33, 0.08], wire: true, fork: [0.5, 1.12], bar: [0.38, 1.24, 0.43], pivot: [-0.14, 0.52], exhaust: [[0, 0.42, 0.15], [-0.62, 0.72, 0.21], 0.056], end: -0.96,
    block: [[-0.24, 0.4], [0.28, 0.36], [0.42, 0.56], [0.36, 0.86], [-0.2, 0.86]],
    tank: [0.34, [[-0.12, 0.93], [0.2, 0.92], [0.5, 1.02], [0.44, 1.19], [0.16, 1.22], [-0.1, 1.08]]],
    seat: [0.27, [[-0.06, 0.92], [-0.1, 1.03], [-0.42, 1], [-0.52, 1.08], [-0.88, 1.1], [-0.88, 1.02], [-0.46, 0.91]]],
    tail: [0.2, [[-0.3, 0.82], [-0.36, 0.95], [-0.84, 1.04], [-0.96, 1.05], [-0.92, 0.98], [-0.6, 0.88]]],
    panels: [[[0.12, 0.93], [0.34, 0.66], [0.52, 0.7], [0.66, 0.98], [0.58, 1.12], [0.38, 1.08]], 0.045, 0.168],
    nose: [[[0.52, 0.99], [0.69, 1], [0.75, 1.08], [0.68, 1.17], [0.55, 1.18]], 0.23, [[0, 0.9], [0.6, 1], [1, 0.86]], [0.86, 0.8, 3.2, 3.2]],
    beak: [[0.56, 0.96], [0.86, 0.95], [1.14, 0.88], [1, 0.99], [0.72, 1.09], [0.56, 1.1]],
    skid: [[-0.12, 0.372], [0.28, 0.35], [0.43, 0.5], [0.405, 0.525], [0.27, 0.388], [-0.12, 0.41]],
    rack: [[-0.7, 1.1], [-1.02, 1.13], [-1.02, 1.1], [-0.7, 1.07]],
    screen: [[0.7, 1.16], [0.5, 1.52], 0.32], guards: true,
    rider: { hip: [-0.24, 1.12], chest: [-0.08, 1.58], head: [0.06, 1.82], elbow: [0.1, 1.34, 0.45], hand: [0.36, 1.25, 0.39], knee: [0.2, 0.96, 0.26], foot: [-0.04, 0.5, 0.21] },
  },
  motard: {
    front: [0.74, 0.3, 0.06], rear: [-0.72, 0.31, 0.084], fork: [0.47, 1.08], bar: [0.36, 1.2, 0.42], pivot: [-0.12, 0.5], exhaust: [[-0.1, 0.72, 0.11], [-0.76, 0.93, 0.14], 0.05], end: -1.02,
    block: [[-0.18, 0.38], [0.22, 0.34], [0.32, 0.56], [0.24, 0.84], [-0.14, 0.84]],
    tank: [0.31, [[0, 0.88], [0.2, 0.66], [0.42, 0.62], [0.52, 0.84], [0.48, 1.04], [0.3, 1.1], [0.04, 1.02]]],
    seat: [0.2, [[0.16, 0.98], [0.14, 1.07], [-0.4, 1.02], [-0.86, 1.08], [-0.86, 1.02], [-0.4, 0.93]]],
    tail: [0.17, [[-0.3, 0.84], [-0.36, 0.95], [-0.88, 1.03], [-1.02, 1.05], [-0.98, 0.99], [-0.6, 0.88]]],
    nose: [[[0.53, 0.92], [0.66, 0.93], [0.63, 1.16], [0.53, 1.17]], 0.19, [[0, 0.9], [0.6, 1], [1, 0.86]], [0.86, 0.8, 3.2, 3.2]],
    beak: [[0.5, 0.86], [0.76, 0.86], [1.1, 0.74], [0.96, 0.86], [0.74, 0.94], [0.5, 0.94]],
    guards: true,
    rider: { hip: [-0.1, 1.12], chest: [0.02, 1.56], head: [0.18, 1.79], elbow: [0.1, 1.34, 0.47], hand: [0.35, 1.21, 0.38], knee: [0.26, 0.92, 0.25], foot: [-0.02, 0.44, 0.2] },
  },
  classic: {
    front: [0.75, 0.325, 0.052], rear: [-0.72, 0.32, 0.066], wire: true, fork: [0.5, 0.98], bar: [0.36, 1.12, 0.37], pivot: [-0.16, 0.42], exhaust: [[0.1, 0.3, 0.15], [-0.82, 0.36, 0.17], 0.042], shocks: [[-0.7, 0.36], [-0.5, 0.8]], end: -0.86,
    block: [[-0.2, 0.28], [0.18, 0.27], [0.26, 0.4], [0.18, 0.5], [-0.18, 0.5]],
    tank: [0.28, [[-0.16, 0.85], [0.2, 0.83], [0.46, 0.89], [0.42, 1.02], [0.2, 1.06], [-0.08, 1]]],
    seat: [0.26, [[-0.1, 0.82], [-0.12, 0.93], [-0.5, 0.92], [-0.8, 0.95], [-0.86, 0.88], [-0.6, 0.82]]],
    tail: [0.2, [[-0.42, 0.54], [-0.2, 0.54], [-0.16, 0.74], [-0.42, 0.76]]],
    lamp: [0.66, 0.96, 0.095],
    rider: { hip: [-0.28, 1.02], chest: [-0.1, 1.48], head: [0.05, 1.71], elbow: [0.06, 1.24, 0.41], hand: [0.34, 1.13, 0.34], knee: [0.16, 0.88, 0.25], foot: [-0.08, 0.38, 0.21] },
  },
  cruiser: {
    front: [0.95, 0.335, 0.058], rear: [-0.74, 0.32, 0.105], wire: true, fork: [0.54, 0.98], bar: [0.24, 1.17, 0.4], pivot: [-0.2, 0.38], exhaust: [[0.16, 0.27, 0.17], [-0.95, 0.31, 0.21], 0.048], shocks: [[-0.68, 0.37], [-0.44, 0.66]], end: -1.02,
    block: [[-0.32, 0.22], [0.26, 0.21], [0.32, 0.4], [-0.28, 0.46]],
    tank: [0.32, [[-0.14, 0.76], [0.14, 0.78], [0.46, 0.88], [0.4, 0.98], [0.2, 1], [0, 0.92]]],
    seat: [0.32, [[-0.08, 0.66], [-0.1, 0.8], [-0.3, 0.72], [-0.4, 0.79], [-0.7, 0.83], [-0.76, 0.74], [-0.4, 0.62]]],
    rail: [[0.3, 0.845], [0, 0.75], [-0.24, 0.63], [-0.5, 0.62]],
    lamp: [0.68, 0.95, 0.1],
    rider: { hip: [-0.3, 0.88], chest: [-0.32, 1.38], head: [-0.22, 1.62], elbow: [-0.04, 1.2, 0.42], hand: [0.22, 1.18, 0.37], knee: [0.18, 0.88, 0.28], foot: [0.44, 0.4, 0.26] },
  },
  scooter: {
    front: [0.79, 0.28, 0.062], rear: [-0.74, 0.285, 0.078], fork: [0.6, 0.82], bar: [0.42, 1.06, 0.34], pivot: [-0.3, 0.36], exhaust: [[-0.3, 0.3, 0.2], [-0.92, 0.42, 0.23], 0.055], end: -1.06,
    block: [[-0.52, 0.26], [0.42, 0.22], [0.52, 0.32], [0.24, 0.38], [-0.3, 0.5], [-0.56, 0.48]], floor: [0.2, [[-0.2, 0.36], [0.34, 0.32], [0.42, 0.62], [0.1, 0.64], [-0.14, 0.68]]],
    seat: [0.36, [[-0.02, 0.68], [-0.08, 0.81], [-0.4, 0.8], [-0.5, 0.9], [-0.92, 0.93], [-0.98, 0.84], [-0.5, 0.7]]],
    tail: [0.4, [[-0.02, 0.42], [-0.06, 0.68], [-0.5, 0.72], [-1.04, 0.88], [-1.06, 0.78], [-0.76, 0.62], [-0.5, 0.42]]],
    nose: [[[0.3, 0.36], [0.47, 0.27], [0.64, 0.5], [0.9, 0.735], [0.86, 0.86], [0.66, 1.06], [0.5, 1.05], [0.43, 0.7]], 0.5, [[0, 0.8], [0.4, 1], [0.72, 0.8], [1, 0.2]], [0.7, 0.42, 3, 2.2]],
    screen: [[0.72, 1.02], [0.5, 1.36], 0.36],
    rider: { hip: [-0.28, 0.94], chest: [-0.2, 1.42], head: [-0.06, 1.66], elbow: [0.06, 1.16, 0.38], hand: [0.4, 1.07, 0.31], knee: [0.18, 0.8, 0.23], foot: [0.3, 0.34, 0.19] },
  },
};
// Contorno morbido per i punti dati (Catmull-Rom): [[x, y] iniziale, [c1x, c1y, c2x, c2y, x, y]…]
export function soft(pts) {
  const n = pts.length, at = i => pts[(i + n) % n], out = [pts[0]];
  for (let i = 0; i < n; i++) { const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]; out.push([b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]]); }
  return out;
}
export const lookOf = b => ({ kind: BIKES[b?.kind] ? b.kind : DEFAULT_LOOK.kind, color: /^#[0-9a-f]{6}$/i.test(b?.color || '') ? b.color : DEFAULT_LOOK.color });

// Profilo della moto in SVG, verso destra, in scala fra un tipo e l'altro: lo stesso disegno del replay 3D, a inchiostro su superfici chiare, col colore
// sul serbatoio. I tratti restano larghi uguali a ogni misura (.bikeic in css/app.css).
export function bikeIcon(look, { w = 96, title = '' } = {}) {
  const { kind, color } = lookOf(look), B = BIKES[kind], S = [], fine = [], n1 = v => +v.toFixed(1), X = f => n1((f + 1.18) * 100), Y = u => n1((1.54 - u) * 100), at = p => `${X(p[0])} ${Y(p[1])}`;
  const LIGHT = '#f3f3ef', METAL = '#dededa', DARK = '#85878a', TYRE = '#3b3d41', SEAT = '#55575b', old = kind === 'classic', low = kind === 'cruiser', scoot = kind === 'scooter';
  const put = (d, fill) => S.push([d, fill]), mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  // sagoma con gli angoli raccordati; cerchio; barra fra due punti (mezza larghezza ai due capi); spicchio di parafango (gradi dalla verticale)
  const shape = (p, R = 0.04) => 'M' + p.map((b, i) => { const k = q => mix(b, q, Math.min(R / Math.hypot(q[0] - b[0], q[1] - b[1]), 0.45)); return `${at(k(p[(i + p.length - 1) % p.length]))}Q${at(b)} ${at(k(p[(i + 1) % p.length]))}`; }).join('L') + 'Z';
  const disc = (f, u, r) => { const R = n1(r * 100); return `M${n1(X(f) - R)} ${Y(u)}a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0Z`; };
  const rod = (a, b, k, q = k) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), x = (a[1] - b[1]) / l, y = (b[0] - a[0]) / l; return 'M' + [[a[0] + x * k, a[1] + y * k], [b[0] + x * q, b[1] + y * q], [b[0] - x * q, b[1] - y * q], [a[0] - x * k, a[1] - y * k]].map(at).join('L') + 'Z'; };
  const arc = ([f, r], a, b, dr) => { const pt = (g, R) => at([f + Math.sin(g * Math.PI / 180) * R, r + Math.cos(g * Math.PI / 180) * R]), o = r + 0.024, i = o - dr; return `M${pt(a, o)}A${n1(o * 100)} ${n1(o * 100)} 0 0 1 ${pt(b, o)}L${pt(b, i)}A${n1(i * 100)} ${n1(i * 100)} 0 0 0 ${pt(a, i)}Z`; };
  for (const [f, r, t] of [B.rear, B.front]) {
    const o = r - t * 1.25, i = o - 0.034, n = B.wire ? 16 : 5; put(disc(f, r, r), TYRE); put(disc(f, r, o), METAL); put(disc(f, r, i), LIGHT);
    for (let k = 0; k < n; k++) for (const e of B.wire ? [0] : [-0.09, 0.09]) { const g = k * 2 * Math.PI / n; fine.push(`M${at([f + Math.sin(g + e * 2) * 0.05, r + Math.cos(g + e * 2) * 0.05])}L${at([f + Math.sin(g + e) * i, r + Math.cos(g + e) * i])}`); }
  }
  S.push([fine.join(''), 'none']);      // i raggi, sotto a forcellone e forcella
  put(arc(B.rear, low ? -96 : old ? -88 : 8, low ? 38 : old ? 42 : 58, low || old ? 0.045 : 0.03), low ? color : old ? METAL : DARK);
  if (kind !== 'motard') put(arc(B.front, old ? -62 : low ? -58 : -66, old || low ? 56 : 40, 0.04), low ? color : old ? METAL : LIGHT);
  const [pf, pu] = B.pivot, [wf, wr] = B.rear, [a, b, xr] = B.exhaust, tail = B.tail || B.seat, back = mix(tail[1][tail[1].length - 1], tail[1][2], 0.4);
  if (scoot) put(shape([[-0.9, 0.24], [-0.36, 0.2], [-0.26, 0.29], [-0.4, 0.4], [-0.8, 0.375]]), METAL); else put(rod([wf, wr], [pf, pu], 0.03, 0.045), METAL);
  if (!scoot) { const [hf, hu] = B.fork, seat = mix(B.tank[1][0], B.tank[1][1], 0.3); put(rod([pf - 0.02, pu], [hf - 0.05, hu - 0.13], 0.024, 0.02), METAL); put(rod(seat, back, 0.011), METAL); put(rod([pf, pu + 0.06], back, 0.011), METAL); put(rod([pf, pu], seat, 0.018), METAL); }
  if (B.shocks) put(rod(...B.shocks, 0.026), LIGHT);
  if (old || low) put(rod([B.fork[0] - 0.05, B.fork[1] - 0.12], [low ? 0.3 : 0.28, 0.3], 0.013), DARK);
  const up = B.block[0][1] - 0.28, [b0, b1, b2] = B.block; put(shape(old || low || scoot ? B.block : [b0, b1, b2, [0.27, 0.58 + up], [-0.19, 0.55 + up]]), METAL); if (B.floor) put(shape(B.floor[1]), DARK);
  for (const [p, q, k] of old ? [[[0.05, 0.47], [0.095, 0.76], 0.1]] : low ? [[[-0.02, 0.4], [-0.12, 0.73], 0.075], [[0.12, 0.4], [0.27, 0.72], 0.075]] : scoot ? [] : [[[0.09, 0.53 + up], [0.19, 0.79 + up], 0.1]]) { put(rod(p, q, k), LIGHT); for (let j = 1; j < 6; j++) { const c = mix(p, q, 0.2 + j * 0.13), l = Math.hypot(q[0] - p[0], q[1] - p[1]), x = (p[1] - q[1]) / l * k, y = (q[0] - p[0]) / l * k; put(`M${at([c[0] + x, c[1] + y])}L${at([c[0] - x, c[1] - y])}`, 'none'); } }
  if (!scoot) put(disc(low ? 0.05 : -0.03, low ? 0.33 : B.block[0][1] + 0.11, 0.075), LIGHT);
  put(rod(B.front, B.fork, 0.022, 0.028), METAL); put(rod(B.fork, B.bar, 0.016), DARK);
  put(rod(mix(a, b, 0.4), b, xr * 0.8, xr), METAL);
  if (B.tail) put(shape(B.tail[1]), old || scoot ? color : LIGHT);
  put(shape(B.seat[1]), SEAT); if (B.tank) put(shape(B.tank[1], 0.1), color);
  for (const p of [B.panels?.[0], B.belly, B.nose?.[0], B.beak, B.skid, B.rack, B.cases?.[0]]) if (p) put(shape(p), LIGHT);
  if (B.lamp) put(disc(...B.lamp), old || low ? color : LIGHT);
  put(rod([B.bar[0] - 0.06, B.bar[1]], [B.bar[0] + 0.03, B.bar[1]], 0.018), TYRE);
  if (B.screen) { const [p, q] = B.screen; put(`M${at(p)}Q${at([q[0] + 0.12, q[1] - 0.06])} ${at(q)}l-3 .6Q${at([q[0] + 0.09, q[1] - 0.07])} ${at([p[0] - 0.03, p[1]])}Z`, LIGHT); }
  return `<svg class="bikeic" width="${w}" viewBox="-2 0 252 158" ${title ? `role="img" aria-label="${title}"` : 'aria-hidden="true"'}><path class="o" d="${S.filter(s => s[1] !== 'none').map(s => s[0]).join('')}"/>${S.map(([d, fill]) => `<path d="${d}" fill="${fill}"/>`).join('')}</svg>`;
}
