// Moto del replay 3D, disegnata dal codice come una tavola d'officina (js/ink3d.js): telaio, motore, sospensioni e ruote sono pezzi veri, in
// metri veri; la carrozzeria nasce dalle stesse sagome dell'icona del garage (js/bikes.js). Forme generiche, nessuna marca. Davanti = −z, terra = 0.
// root: posizione e direzione; tilt: piega attorno al punto d'appoggio; sprung: beccheggio sulle sospensioni;
// rider: il corpo snodato (js/rider3d.js). ghost: inchiostro di un altro colore, per la moto affiancata.
import * as T from '../vendor/three.module.min.js';
import { BIKES, lookOf, soft } from './bikes.js';
import { V, P, Sheet, inks, uEdge, uPx, lay } from './ink3d.js';
import { makeRider } from './rider3d.js';
import { INK } from './theme.js';

const RAD = Math.PI / 180, lerp = (a, b, k) => a + (b - a) * k;
export { uEdge, uPx };

// Che cosa c'è sotto la carrozzeria, per tipo, e i fari e la presa d'aria appoggiati sul muso [di lato, alto]
const KIT = {
  naked: { frame: 'trellis', engine: 'twin', eyes: [[-0.06, 0.9], [0.06, 0.9], [0.055, 0.97], [-0.055, 0.97]] },
  sport: { frame: 'beam', engine: 'four', eyes: [[0.036, 0.853], [0.128, 0.878], [0.136, 0.908], [0.046, 0.884]], duct: [[-0.04, 0.814], [0.04, 0.814], [0.026, 0.84], [-0.026, 0.84]] },
  touring: { frame: 'beam', engine: 'four', eyes: [[0.045, 0.866], [0.17, 0.9], [0.178, 0.95], [0.06, 0.918]], duct: [[-0.055, 0.822], [0.055, 0.822], [0.038, 0.856], [-0.038, 0.856]] },
  adventure: { frame: 'trellis', engine: 'twin', eyes: [[-0.085, 1.05], [0.085, 1.05], [0.07, 1.11], [-0.07, 1.11]] },
  motard: { frame: 'trellis', engine: 'single', eyes: [[-0.05, 0.965], [0.05, 0.965], [0.055, 1.03], [-0.055, 1.03]] },
  classic: { frame: 'cradle', engine: 'vertical' },
  cruiser: { frame: 'cradle', engine: 'vee' },
  scooter: { eyes: [[0.04, 0.735], [0.165, 0.785], [0.172, 0.83], [0.055, 0.79]], duct: [[-0.045, 0.685], [0.045, 0.685], [0.03, 0.712], [-0.03, 0.712]] },
};

// linea chiusa morbida per i punti di una sagoma, a passi fitti
function outline(pts) {
  const [a, ...r] = soft(pts), out = [a]; let p = a;
  for (const [ax, ay, bx, by, x, y] of r) { for (let k = 1; k <= 6; k++) { const t = k / 6, s = 1 - t; out.push([s * s * s * p[0] + 3 * s * s * t * ax + 3 * s * t * t * bx + t * t * t * x, s * s * s * p[1] + 3 * s * s * t * ay + 3 * s * t * t * by + t * t * t * y]); } p = [x, y]; }
  return out;
}
// la stessa sagoma coi lati dritti e gli angoli raccordati (R: raggio in metri)
function fillet(pts, R = 0.03) {
  const n = pts.length, out = []; pts.forEach((b, i) => {
    const a = pts[(i + n - 1) % n], c = pts[(i + 1) % n], u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(...u), lv = Math.hypot(...v), d = Math.min(R, lu * 0.45, lv * 0.45), p = [b[0] + u[0] / lu * d, b[1] + u[1] / lu * d], q = [b[0] + v[0] / lv * d, b[1] + v[1] / lv * d];
    for (let k = 0; k <= 5; k++) { const t = k / 5, s = 1 - t; out.push([s * s * p[0] + 2 * s * t * b[0] + t * t * q[0], s * s * p[1] + 2 * s * t * b[1] + t * t * q[1]]); }
  }); return out;
}
// funzione a tratti morbida per la pianta di un solido: [[u, larghezza]…], u da 0 dietro a 1 davanti
const plan = (...pts) => u => { let k = 0; while (k < pts.length - 2 && pts[k + 1][0] < u) k++; const [a, x] = pts[k], [b, y] = pts[k + 1], t = Math.max(0, Math.min(1, (u - a) / (b - a))); return x + (y - x) * t * t * (3 - 2 * t); };
// a tratti dritti: le superfici piane di un muso a cuneo
const wedge = pts => u => { let k = 0; while (k < pts.length - 2 && pts[k + 1][0] < u) k++; const [a, x] = pts[k], [b, y] = pts[k + 1]; return lerp(x, y, Math.max(0, Math.min(1, (u - a) / (b - a)))); };
const TANK = plan([0, 0.5], [0.22, 0.6], [0.62, 1], [0.86, 0.94], [1, 0.5]), SEAT = plan([0, 0.5], [0.3, 0.86], [0.68, 1], [1, 0.52]), TAIL = plan([0, 0.34], [0.35, 0.62], [1, 1]);

export function makeBike(look, { ghost = null } = {}) {
  const { kind, color } = lookOf(look), B = BIKES[kind], K = KIT[kind], root = new T.Group(), tilt = new T.Group(), sprung = new T.Group();
  root.add(tilt); tilt.add(sprung);
  const M = inks(ghost || '#111214', { outer: ghost || INK.text }), C = {}, tone = { paint: color, paper: '#f3f3ef', metal: '#dededa', steel: '#c9cac6', dark: '#85878a', tyre: '#3b3d41', seat: '#55575b', glass: '#2a2c30', plate: '#ffffff', body: '#d3d4d0', joint: '#b3b5b4', shell: '#f3f3ef', visor: '#3b3d41', boot: '#9a9c9d' };
  for (const k in tone) { C[k] = new T.Color(tone[k]); if (ghost) C[k].lerp(new T.Color('#fff'), 0.7).lerp(new T.Color(ghost), 0.1); }
  const S = new Sheet(), U = new Sheet(), shadow = !ghost;       // S: sta sulle sospensioni; U: ciclistica
  const [ff, fr, ft] = B.front, [rf, rr, rt] = B.rear, [pf, pu] = B.pivot, both = f => { f(-1); f(1); };
  const small = /classic|motard|scooter/.test(kind);

  // ---------------------------------------------------------------- ruote
  const wheels = [B.front, B.rear].map(([f, r, w], back) => {
    const g = new T.Group(), W = new Sheet(); g.position.copy(P([f, r])); tilt.add(g);
    const rim = r - w * (back ? 1.12 : 1.4), drop = w * (back ? 0.5 : 0.72), prof = [], N = 7;
    for (let k = -N; k <= N; k++) { const a = k / N * Math.PI / 2; prof.push([w * Math.sin(a), r - drop * (1 - Math.cos(a))]); }
    const sh = r - drop, side = [[w * 0.98, lerp(sh, rim, 0.45)], [w * 0.78, rim + 0.006], [w * 0.74, rim - 0.006]];
    W.lathe([...prof, ...side, ...side.map(([x, y]) => [-x, y]).reverse()], C.tyre, { n: 56, loop: true });
    // battistrada: gli intagli dicono quanto gira la ruota
    const cut = Math.round(r * 80); for (let k = 0; k < cut; k++) both(s => { const pt = (x, da) => { const R = r - drop * (1 - Math.sqrt(1 - x * x)) + 0.0012, a = (k + (s > 0 ? 0.5 : 0)) / cut * 2 * Math.PI + da; return V(s * w * x, Math.cos(a) * R, Math.sin(a) * R); }; W.pale(pt(0.1, 0), pt(0.42, 0.05), pt(0.86, 0.07)); });
    // cerchio, razze, mozzo
    const b = w * 0.7; W.lathe([[-b, rim + 0.004], [-b, rim - 0.018], [-b, rim - 0.018], [-b * 0.8, rim - 0.026], [b * 0.8, rim - 0.026], [b, rim - 0.018], [b, rim - 0.018], [b, rim + 0.004]], C.metal, { n: 56, loop: true, edges: [0, 1, 6, 7] });
    if (B.wire) for (let k = 0; k < 32; k++) { const a = k * Math.PI / 16, s = k % 2 ? 1 : -1, t = a + 0.42 * (k % 4 < 2 ? 1 : -1); W.line(V(s * b * 0.3, Math.cos(a) * (rim - 0.024), Math.sin(a) * (rim - 0.024)), V(s * 0.032, Math.cos(t) * 0.034, Math.sin(t) * 0.034)); }
    else for (let k = 0; k < 5; k++) both(s => { const a = k * Math.PI * 0.4, c = a + s * 0.17, h = a + s * 0.5; W.beam(V(s * 0.012, Math.cos(h) * 0.03, Math.sin(h) * 0.03), V(s * b * 0.35, Math.cos(c) * (rim - 0.022), Math.sin(c) * (rim - 0.022)), [0.03, 0.026], [0.02, 0.017], C.metal); });
    W.lathe([[-w * 0.95, 0.014], [-w * 0.95, 0.03], [-w * 0.95, 0.03], [-0.03, 0.036], [0.03, 0.036], [w * 0.95, 0.03], [w * 0.95, 0.03], [w * 0.95, 0.014]], C.steel, { n: 20, edges: [1, 6] });
    // dischi coi fori, un filo più fuori della gomma
    const ro = back ? 0.11 : kind === 'scooter' ? 0.12 : 0.155, ri = ro - (back ? 0.034 : 0.036), at = back ? [w + 0.004] : small ? [-w - 0.004] : [-w - 0.004, w + 0.004];
    for (const x of at) {
      W.lathe([[x - 0.0025, ro], [x + 0.0025, ro], [x + 0.0025, ro], [x + 0.0025, ri], [x + 0.0025, ri], [x - 0.0025, ri], [x - 0.0025, ri], [x - 0.0025, ro]], C.steel, { n: 40, loop: true, edges: [0, 3] });
      const e = x + Math.sign(x) * 0.004; for (let k = 0; k < 24; k++) { const a = k * Math.PI / 12, R = (ro + ri) / 2 + (k % 3 - 1) * 0.009, y = Math.cos(a) * R, z = Math.sin(a) * R, q = 0.0042; W.line(...Array.from({ length: 7 }, (_, i) => V(e, y + Math.cos(i * Math.PI / 3) * q, z + Math.sin(i * Math.PI / 3) * q))); }
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + 0.3; W.beam(V(x * 0.96, Math.cos(a) * 0.028, Math.sin(a) * 0.028), V(x, Math.cos(a + 0.35) * ri, Math.sin(a + 0.35) * ri), [0.005, 0.016], [0.004, 0.012], C.metal); }
    }
    if (back && kind !== 'scooter' && kind !== 'cruiser') { const x = -w - 0.012; W.lathe([[x - 0.003, 0.104], [x + 0.003, 0.104], [x + 0.003, 0.104], [x + 0.003, 0.075], [x + 0.003, 0.075], [x - 0.003, 0.075], [x - 0.003, 0.075], [x - 0.003, 0.104]], C.dark, { n: 42, loop: true, edges: [0, 3] }); }
    for (const o of W.meshes(M, { shadow })) g.add(o); return g;
  });
  // parafango: una fascia attorno alla ruota, da a0 a a1 gradi (0 = in cima, + = avanti)
  const guard = (Q, [f, r, w], a0, a1, c, gap = 0.022, extra = 0.012) => {
    const h = w + extra, sec = []; for (let j = 0; j <= 8; j++) { const x = j / 8 * 2 - 1; sec.push([x * h, r + gap - 0.034 * Math.abs(x) ** 3]); } for (let j = 8; j >= 0; j--) { const x = j / 8 * 2 - 1; sec.push([x * h * 0.97, r + gap - 0.004 - 0.034 * Math.abs(x) ** 3]); }
    const n = Math.max(6, Math.round((a1 - a0) / 6)), z = P([f, r]); Q.grid(Array.from({ length: n + 1 }, (_, i) => { const a = lerp(a0, a1, i / n) * RAD, k = i === 0 || i === n ? 0.7 : 1; return sec.map(([x, R]) => V(x * k, z.y + Math.cos(a) * R, z.z - Math.sin(a) * R)); }), c, { rule: i => [lerp(a0, a1, i / n) * RAD * (r + gap) * 10 + 0.5, 0.5] });
  };

  // ---------------------------------------------------------------- avantreno
  const leg = k => [lerp(ff, B.fork[0], k), lerp(fr, B.fork[1], k)], fx = ft + 0.047;
  both(s => {
    U.tube([P([...leg(0), s * fx]), P([...leg(0.52), s * fx])], 0.0205, C.steel, { n: 12, rule: false });
    U.tube([P([...leg(0.44), s * fx]), P([...leg(kind === 'scooter' ? 0.9 : 1.02), s * fx])], 0.0275, C.dark, { n: 14, edges: true });
    U.beam(P([ff - 0.028, fr - 0.012, s * fx]), P([...leg(0.13), s * fx]), [0.04, 0.05], [0.046, 0.05], C.metal);
    if (s < 0 || !small) { const a = 2.45, R = kind === 'scooter' ? 0.1 : 0.132, q = [ff + Math.cos(a) * R, fr + Math.sin(a) * R]; U.beam(P([q[0] - 0.035, q[1] - 0.05, s * (ft + 0.008)]), P([q[0] + 0.02, q[1] + 0.055, s * (ft + 0.008)]), [0.042, 0.05], [0.042, 0.05], C.dark); }
  });
  if (kind !== 'scooter') for (const [k, h] of [[0.74, 0.032], [0.97, 0.024]]) { const [f, u] = leg(k); S.beam(P([f, u, -fx - 0.036]), P([f, u, fx + 0.036]), [0.062, h], [0.062, h], C.metal, V(0, 0, 1)); }

  // ---------------------------------------------------------------- retrotreno: forcellone, catena, ammortizzatori
  const ax = rt + 0.036, unit = kind === 'scooter';
  if (!unit) {
    both(s => { U.beam(P([pf, pu, s * (ax - 0.012)]), P([rf - 0.03, rr, s * ax]), [0.032, kind === 'classic' ? 0.036 : 0.078], [0.026, kind === 'classic' ? 0.034 : 0.046], C.metal); U.lathe([[s * (ax + 0.012), 0.004], [s * (ax + 0.012), 0.02], [s * (ax + 0.012), 0.02], [s * (ax + 0.026), 0.02], [s * (ax + 0.026), 0.02], [s * (ax + 0.026), 0.004]], C.dark, { c: P([rf, rr]), n: 6, edges: [1, 4] }); });
    U.beam(P([pf - 0.1, pu + 0.004, -ax + 0.02]), P([pf - 0.1, pu + 0.004, ax - 0.02]), [0.06, 0.05], [0.06, 0.05], C.metal, V(0, 0, 1));
    if (kind !== 'cruiser') for (const [u1, u0] of [[rr + 0.102, pu + 0.034], [rr - 0.102, pu - 0.034]]) U.beam(P([rf, u1, -rt - 0.012]), P([pf + 0.06, u0, -rt - 0.012]), [0.012, 0.013], [0.012, 0.013], C.dark);
    guard(U, B.rear, kind === 'cruiser' ? -96 : kind === 'classic' ? -88 : 8, kind === 'cruiser' ? 38 : kind === 'classic' ? 42 : 58, kind === 'cruiser' ? C.paint : kind === 'classic' ? C.metal : C.dark, kind === 'cruiser' ? 0.045 : kind === 'classic' ? 0.05 : 0.018, kind === 'cruiser' ? 0.016 : 0.004);
  }
  // molla: un filo avvolto attorno allo stelo
  const spring = (Q, a, b, R, turns) => { const t = b.clone().sub(a), L = t.length(); t.normalize(); const x = V(1, 0, 0).addScaledVector(t, -t.x).normalize(), y = t.clone().cross(x), n = turns * 12; Q.tube(Array.from({ length: n + 1 }, (_, i) => { const w = i / 12 * 2 * Math.PI, k = 0.12 + 0.66 * i / n; return a.clone().addScaledVector(t, L * k).addScaledVector(x, Math.cos(w) * R).addScaledVector(y, Math.sin(w) * R); }), R * 0.2, C.paper, { n: 5, soft: false, rule: false }); Q.tube([a, b], R * 0.42, C.dark, { n: 8, rule: false }); };
  if (B.shocks) both(s => { const [a, b] = B.shocks; spring(S, P([...a, s * (rt + 0.062)]), P([...b, s * (rt + 0.062)]), 0.03, 9); }); else if (!unit) spring(S, P([pf - 0.02, pu + 0.02, 0]), P([pf + 0.07, pu + 0.31, 0]), 0.038, 7);

  // ---------------------------------------------------------------- telaio
  const hi = leg(0.94), lo = leg(0.74), r = 0.0125, tube = (Q, pts, R = r, o = {}) => Q.tube(pts.map(P), R, C[o.c || 'paint'], { n: 8, rule: false, ...o });
  const tailPts = B.tail?.[1], end = B.end;
  const railU = Math.min(...B.seat[1].map(p => p[1])) - 0.02, frameTone = 'metal';
  if (K.frame === 'trellis') both(s => {
    const a = [hi[0] - 0.05, hi[1] - 0.05, s * 0.03], b = [lo[0] - 0.05, lo[1], s * 0.035], c = [pf + 0.05, pu + 0.3, s * 0.115], d = [pf + 0.02, pu + 0.06, s * 0.125], m = k => a.map((v, i) => lerp(v, c[i], k)), n = k => b.map((v, i) => lerp(v, d[i], k)), w = p => [p[0], p[1], p[2] + s * 0.02 * Math.sin(Math.PI * Math.min(1, Math.max(0, (hi[0] - p[0]) / 0.5)))];
    tube(S, [a, w(m(0.5)), c], r * 1.15, { c: frameTone }); tube(S, [b, w(n(0.5)), d], r * 1.15, { c: frameTone }); for (const [p, q] of [[m(0.08), n(0.3)], [n(0.3), m(0.4)], [m(0.4), n(0.62)], [n(0.62), m(0.78)], [c, d]]) tube(S, [w(p), w(q)], r * 0.85, { c: frameTone, soft: false });
  });
  if (K.frame === 'beam') both(s => { const a = [hi[0] - 0.06, (hi[1] + lo[1]) / 2 - 0.02, s * 0.05], m = [0.12, 0.74, s * 0.148], d = [pf + 0.02, pu + 0.12, s * 0.128]; S.beam(P(a), P(m), [0.034, 0.13], [0.034, 0.11], C.metal); S.beam(P(m), P(d), [0.034, 0.11], [0.034, 0.1], C.metal); S.beam(P(d), P([pf - 0.01, pu - 0.09, s * 0.12]), [0.034, 0.12], [0.034, 0.07], C.metal); });
  if (K.frame === 'cradle') both(s => { const e = kind === 'cruiser' ? 0.2 : 0.25; tube(S, [[lo[0] - 0.04, lo[1] + 0.02, s * 0.02], [lo[0] - 0.14, 0.55, s * 0.07], [0.3, e + 0.05, s * 0.11], [0.16, e, s * 0.12], [pf - 0.02, e, s * 0.12], [pf - 0.06, pu, s * 0.11], [pf - 0.06, railU - 0.08, s * 0.1]], r * 1.2, { c: 'dark' }); tube(S, [[hi[0] - 0.05, hi[1] - 0.06, s * 0.02], ...(B.rail || [[0.2, railU + 0.03], [-0.3, railU], [end + 0.2, railU + 0.03]]).map(([f, u], i) => [f, u, s * [0.06, 0.09, 0.085, 0.085][i]])], r * 1.2, { c: 'dark' });
    if (kind === 'cruiser') { S.beam(P([-0.36, 0.635, s * (rt + 0.035)]), P([rf - 0.1, 0.685, s * (rt + 0.03)]), [0.012, 0.05], [0.012, 0.035], C.steel); tube(S, [[0.3, 0.4, s * 0.1], [0.4, 0.37, s * 0.11], [0.44, 0.365, s * 0.16]], r, { c: 'dark' }); } });
  // telaietto sotto la sella
  if (K.frame && K.frame !== 'cradle') both(s => { tube(S, [[pf + 0.05, pu + 0.3, s * 0.1], [-0.36, railU, s * 0.09], [end + 0.16, railU + 0.1, s * 0.05]], r * 0.9, { c: frameTone }); tube(S, [[pf + 0.0, pu + 0.12, s * 0.12], [-0.46, railU + 0.02, s * 0.085]], r * 0.9, { c: frameTone, soft: false }); });

  // ---------------------------------------------------------------- motore
  const disc = (c, R, x0, x1, tone = C.metal, n = 28) => { const a = Math.sign(x1) || 1; S.lathe([[x0, R], [x1 - a * 0.008, R], [x1, R - 0.01], [x1, R - 0.01], [x1, R * 0.45], [x1, R * 0.45], [x1 + a * 0.004, R * 0.4], [x1 + a * 0.004, 0.003]], tone, { c: P(c), n, edges: [1, 3, 5] }); const o = P(c); for (let k = 0; k < 8; k++) { const t = k * Math.PI / 4 + 0.2; S.line(...Array.from({ length: 7 }, (_, i) => V(x1 + a * 0.0015, o.y + Math.cos(t) * R * 0.76 + Math.cos(i * Math.PI / 3) * 0.0052, o.z + Math.sin(t) * R * 0.76 + Math.sin(i * Math.PI / 3) * 0.0052))); } };
  // cilindro alettato fra a e b [avanti, alto, di lato]: largo w, lungo l
  const barrel = (a, b, w, l, fins, tone = C.metal) => { const A = P(a), D = P(b), t = D.clone().sub(A).normalize(), x = V(1, 0, 0), y = t.clone().cross(x); S.beam(A, D, [w, l], [w, l], tone); for (let k = 1; k < fins; k++) { const c = A.clone().lerp(D, k / fins), q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => c.clone().addScaledVector(x, i * (w / 2 + 0.004)).addScaledVector(y, j * (l / 2 + 0.004))); S.line(...q, q[0]); } };
  const pipe = (pts, R, o = {}) => S.tube(pts.map(P), R, C.steel, { rule: false, ...o });
  const [xa, xb, xr] = B.exhaust;
  if (K.engine === 'twin' || K.engine === 'four' || K.engine === 'single') {
    const u0 = B.block[0][1], k = kind === 'adventure' ? 0.1 : kind === 'motard' ? 0.08 : 0, w = K.engine === 'single' ? 0.13 : 0.165, W = B.belly ? 0.13 : w * 0.88, tiltF = K.engine === 'single' ? 0.02 : 0.09;
    S.plate([[pf - 0.05, u0 + 0.05], [pf + 0.02, u0], [0.2, u0 - 0.01], [0.3, u0 + 0.07], [0.29, u0 + 0.2], [0.2, u0 + 0.24], [pf + 0.02, u0 + 0.27], [pf - 0.06, u0 + 0.2]], -W, W, C.metal);
    barrel([0.12, 0.5 + k, 0], [0.12 + tiltF, 0.62 + k, 0], w * 1.9, 0.17, 5); barrel([0.12 + tiltF, 0.62 + k, 0], [0.12 + tiltF * 1.75, 0.71 + k, 0], w * 2.05, 0.19, 1); 
    disc([pf + 0.09, u0 + 0.14], 0.088, W, W + 0.045); disc([pf + 0.27, u0 + 0.13], 0.07, -W, -W - 0.04); disc([pf + 0.06, u0 + 0.13], 0.05, -W, -W - 0.03);
    // radiatore
    if (K.engine !== 'single') { const a = P([0.37, 0.52 + k * 0.7]), b = P([0.41, 0.74 + k * 0.8]), h = 0.15; S.beam(a, b, [0.3, 0.03], [0.3, 0.03], C.dark); for (let i = 1; i < 12; i++) { const q = a.clone().lerp(b, i / 12); for (const z of [-0.0165, 0.0165]) S.pale(V(-h, q.y, q.z + z), V(h, q.y, q.z + z)); } }
    // collettori, giù davanti al motore e poi al silenziatore
    const n = K.engine === 'four' ? 4 : K.engine === 'twin' ? 2 : 1; for (let i = 0; i < n; i++) { const x = n === 1 ? 0.02 : lerp(-0.12, 0.12, i / (n - 1)); pipe([[0.24, 0.66 + k, x], [0.325, 0.6 + k, x], [0.33, 0.42 + k, x * 0.8], [0.26, u0 - 0.02, x * 0.5 + 0.02], [0.1, u0 - 0.045, 0.05 + x * 0.25]], n === 4 ? 0.017 : 0.021, { step: 0.035 }); }
    pipe([[0.12, u0 - 0.045, 0.05], [-0.04, u0 - 0.04, 0.09], [lerp(xa[0], xb[0], 0.12), lerp(xa[1], xb[1], 0.12), lerp(xa[2], xb[2], 0.12)], [lerp(xa[0], xb[0], 0.4), lerp(xa[1], xb[1], 0.4), lerp(xa[2], xb[2], 0.4)]], 0.026);
  }
  if (K.engine === 'vertical') { S.loft(outline(B.block), 0.27, C.metal, { sec: [0.8, 0.9, 4, 4] }); barrel([0.05, 0.48, 0], [0.08, 0.66, 0], 0.27, 0.17, 9); barrel([0.08, 0.66, 0], [0.095, 0.75, 0], 0.25, 0.15, 1); disc([-0.02, 0.385], 0.092, 0.13, 0.165); disc([0.09, 0.375], 0.068, -0.13, -0.16); both(s => { const [a, b] = [xa, xb]; pipe([[0.15, 0.68, s * 0.07], [0.25, 0.62, s * 0.1], [0.3, 0.42, s * 0.13], [0.2, 0.31, s * 0.145], [a[0], a[1], s * a[2]], [lerp(a[0], b[0], 0.45), lerp(a[1], b[1], 0.45), s * a[2]]], 0.019); }); }
  if (K.engine === 'vee') { S.loft(outline(B.block), 0.27, C.metal, { sec: [0.8, 0.9, 4, 4] }); barrel([-0.02, 0.4, 0], [-0.11, 0.7, 0], 0.17, 0.15, 12); barrel([0.12, 0.4, 0], [0.26, 0.69, 0], 0.17, 0.15, 12); disc([0.05, 0.34], 0.085, 0.13, 0.17); disc([-0.2, 0.33], 0.075, 0.13, 0.165); disc([0.05, 0.34], 0.1, -0.13, -0.17); S.lathe([[0.1, 0.07], [0.17, 0.07], [0.17, 0.07], [0.18, 0.05], [0.18, 0.004]], C.steel, { c: P([0.05, 0.6]), n: 30, edges: [0, 1, 3] }); pipe([[0.26, 0.64, 0.08], [0.34, 0.56, 0.13], [0.33, 0.36, 0.16], [0.2, xa[1], xa[2]], [-0.3, lerp(xa[1], xb[1], 0.4), lerp(xa[2], xb[2], 0.4)]], 0.024); pipe([[-0.02, 0.6, 0.08], [0.0, 0.5, 0.17], [-0.1, 0.42, 0.19], [-0.4, 0.4, 0.2]], 0.024); }
  // silenziatori, con le fascette e il fondello
  { const both_ = kind === 'classic' ? [-1, 1] : [1], up = kind === 'cruiser' ? [0, 0.1] : [0]; for (const s of both_) for (const d of up) { const a = P([lerp(xa[0], xb[0], 0.4), lerp(xa[1], xb[1], 0.4) + d, lerp(xa[2], xb[2], 0.4) * s]), b = P([xb[0], xb[1] + d, xb[2] * s]), at = k => a.clone().lerp(b, k); if (!unit || s > 0) S.tube([at(0), at(0.06), at(0.14), at(0.9), at(0.9), at(1), at(1)], [xr * 0.55, xr * 0.8, xr, xr, xr, xr * 0.78, xr * 0.45], C.metal, { n: 16, soft: false, edges: true }); } }

  // ---------------------------------------------------------------- carrozzeria: solidi dalle sagome del garage
  const solid = (pts, w, c, o = {}) => S.loft(fillet(pts, 0.04), w, c, o);
  if (B.tank) solid(B.tank[1], B.tank[0] * (kind === 'classic' || kind === 'cruiser' ? 1 : 1.12), C.paint, { plan: TANK, sec: [0.74, 0.5, 2.3, 2.4] });
  solid(B.seat[1], Math.max(0.24, B.seat[0]), C.seat, { plan: SEAT, sec: [0.66, 0.9, 2.4, 3.4] });
  if (B.tail) solid(tailPts, B.tail[0], kind === 'classic' || unit ? C.paint : C.paper, unit ? { plan: plan([0, 0.4], [0.35, 0.8], [0.8, 1], [1, 0.8]), sec: [0.8, 0.8, 2.6, 2.6] } : { plan: TAIL, sec: [0.6, 0.8, 2.4, 3] });
  if (B.panels) both(s => S.loft(fillet(B.panels[0], 0.035), B.panels[1], C.paper, { x: s * B.panels[2], sec: [0.8, 0.8, 3, 3], n: 16, plan: plan([0, 0.6], [0.4, 1], [1, 0.7]) }));
  if (B.belly) S.loft(fillet(B.belly, 0.03), 0.3, C.paper, { sec: [0.6, 1, 3, 5] });
  // muso, coi fari e la presa d'aria appoggiati sopra
  if (B.nose) {
    const [pts, w, pl, sec] = B.nose, front = S.loft(fillet(pts, kind === 'scooter' ? 0.05 : 0.025), w, C.paper, { sec, plan: wedge(pl), step: 0.018, n: 24 });
    { const l = [], [a, b] = [Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[1]))]; for (let u = b - 0.02; u > a + 0.05; u -= 0.008) { const f = front(0, u); if (f > pts[0][0] + 0.05) l.push(P([f + 0.0015, u])); } S.line(...l); }      // la mezzeria
    const glass = (poly, dark) => { const o = fillet(poly, 0.018), c = [0, 1].map(i => o.reduce((a, p) => a + p[i], 0) / o.length), ring = (k, d) => o.map(([x, u]) => { const X = c[0] + (x - c[0]) * k, Y = c[1] + (u - c[1]) * k; return P([front(X, Y) + d, Y, X]); }); S.grid([ring(1, -0.012), ring(1, 0.005), ring(1, 0.005), ring(0.86, 0.005), ring(0.86, 0.005), ring(0.5, 0.004), ring(0.02, 0.004)], i => (i < 4 ? C.dark : dark ? C.glass : C.plate), { edges: [1, 3] }); if (!dark) S.line(...ring(0.55, 0.0055), ring(0.55, 0.0055)[0]); };
    if (K.eyes[0][0] < 0) glass(K.eyes); else both(s => glass(K.eyes.map(([x, u]) => [s * x, u]))); if (K.duct) glass(K.duct, true);
  }
  if (unit) { solid(B.block, 0.4, C.metal, { sec: [0.8, 1, 3, 5] }); solid(B.floor[1], B.floor[0], C.dark, { sec: [0.9, 0.9, 3, 3] }); }
  if (unit) { S.loft(fillet([[-0.9, 0.24], [-0.36, 0.2], [-0.26, 0.29], [-0.4, 0.4], [-0.8, 0.375]], 0.05), 0.085, C.metal, { x: -rt - 0.062, sec: [0.9, 0.9, 5, 5] }); S.lathe([[-rt - 0.1, 0.07], [-rt - 0.112, 0.066], [-rt - 0.112, 0.066], [-rt - 0.112, 0.03], [-rt - 0.112, 0.03], [-rt - 0.116, 0.004]], C.steel, { c: P([rf, rr]), n: 26, edges: [1, 3] }); }
  if (B.beak) solid(B.beak, 0.17, C.paper, { plan: plan([0, 0.9], [0.5, 1], [1, 0.3]), sec: [0.8, 0.9, 3, 3] });
  if (B.skid) S.plate(B.skid, -0.13, 0.13, C.steel);
  if (B.cases) both(s => solid(B.cases[0], 0.2, C.paper, { x: s * B.cases[1], plan: plan([0, 0.75], [0.5, 1], [1, 0.8]), sec: [0.86, 0.9, 5, 5] }));
  if (kind === 'adventure') { S.plate(B.rack, -0.13, 0.13, C.metal); both(s => tube(S, [[0.3, 0.42, s * 0.12], [0.36, 0.5, s * 0.24], [0.34, 0.76, s * 0.27], [0.26, 0.86, s * 0.2]], 0.0125, { c: 'dark' })); }
  if (kind !== 'motard') guard(U, B.front, kind === 'classic' ? -62 : kind === 'cruiser' ? -58 : -66, kind === 'classic' || kind === 'cruiser' ? 56 : 40, kind === 'cruiser' ? C.paint : kind === 'classic' ? C.metal : C.paper);
  // faro tondo
  if (B.lamp) { const [f, u, R] = B.lamp, c = P([f, u]), ring = (z, k) => Array.from({ length: 28 }, (_, j) => { const a = j / 28 * 2 * Math.PI; return V(c.x + Math.cos(a) * R * k, c.y + Math.sin(a) * R * k, c.z - z); }); S.grid([ring(-0.11, 0.05), ring(-0.105, 0.4), ring(-0.07, 0.8), ring(-0.02, 1), ring(0.02, 1.03), ring(0.02, 1.03), ring(0.034, 1.03), ring(0.034, 1.03), ring(0.036, 0.92), ring(0.036, 0.92), ring(0.052, 0.5), ring(0.056, 0.02)], i => (i < 5 ? C.paint : i < 9 ? C.metal : C.plate), { edges: [4, 6, 8] }); }

  // ---------------------------------------------------------------- comandi
  const [bf, bh, bw] = B.bar, clamp = [B.fork[0] - 0.03, B.fork[1] + 0.035];
  if (kind === 'sport') both(s => tube(S, [[clamp[0] + 0.01, bh, s * fx], [bf - 0.02, bh - 0.005, s * bw]], 0.0125, { c: 'dark', soft: false })); else tube(S, [[bf - 0.03, bh, -bw], [bf + 0.02, bh, -bw * 0.62], [clamp[0], clamp[1], -bw * 0.2], [clamp[0], clamp[1], bw * 0.2], [bf + 0.02, bh, bw * 0.62], [bf - 0.03, bh, bw]], 0.012, { c: 'dark', step: 0.025 });
  both(s => {
    const g = k => [lerp(bf + 0.012, bf - 0.03, k), bh, s * lerp(bw * 0.66, bw, k)]; tube(S, [g(0), g(1)], 0.0175, { c: 'seat', soft: false, n: 12 }); tube(S, [g(1), g(1.09)], 0.0125, { c: 'steel', soft: false, edges: true });
    tube(S, [[bf + 0.055, bh + 0.004, s * bw * 0.6], [bf + 0.062, bh, s * bw * 0.78], [bf + 0.035, bh - 0.006, s * bw * 0.99]], 0.0055, { c: 'steel', n: 6 }); S.beam(P([bf + 0.045, bh + 0.02, s * bw * 0.52]), P([bf + 0.045, bh + 0.02, s * bw * 0.64]), [0.03, 0.04], [0.03, 0.04], C.dark, V(0, 0, 1));
    if (kind !== 'motard') { const [m0, m1, m] = kind === 'sport' ? [[0.6, 1.02, s * 0.13], [0.63, 1.09, s * 0.19], [0.62, 1.11, s * 0.28]] : kind === 'touring' ? [[0.66, 1.06, s * 0.2], [0.66, 1.12, s * 0.29], [0.63, 1.14, s * 0.38]] : [[bf + 0.045, bh + 0.02, s * bw * 0.6], [bf + 0.05, bh + 0.12, s * bw * 0.72], [bf + 0.03, bh + 0.17, s * bw * 0.9]]; tube(S, [m0, m1, m], 0.006, { c: 'dark', n: 6 }); const n = 20, o = P(m), ring = (z, k) => Array.from({ length: n }, (_, j) => { const a = j / n * 2 * Math.PI, e = 0.75; return V(o.x + Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** e * 0.062 * k, o.y + Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** e * 0.036 * k, o.z + z); }); S.grid([ring(-0.022, 0.02), ring(-0.016, 0.7), ring(0, 1), ring(0, 1), ring(0.004, 0.94), ring(0.004, 0.94), ring(0.004, 0.02)], i => (i < 5 ? C.dark : C.plate), { edges: [2] }); }
    if (B.guards) S.loft(outline([[bf + 0.0, bh - 0.055], [bf + 0.09, bh - 0.06], [bf + 0.13, bh + 0.02], [bf + 0.05, bh + 0.05]]), 0.17, C.paper, { x: s * (bw - 0.05), sec: [0.8, 0.8, 3, 3], n: 16 });
    // pedane, col loro supporto
    const [kf, ku, kr] = B.rider.foot; if (!unit) { tube(S, [[kf, ku - 0.035, s * 0.1], [kf, ku - 0.035, s * (kr + 0.07)]], 0.011, { c: 'steel', soft: false }); if (kind !== 'cruiser') S.plate([[kf - 0.03, ku - 0.06], [kf + 0.03, ku - 0.05], [pf + 0.03, pu + 0.13], [pf - 0.05, pu + 0.12]], s * 0.128, s * 0.14, C.dark); }
  });
  // strumento: quello che si vede dal casco
  { const c = [B.fork[0] + (kind === 'sport' ? 0.1 : 0.05), B.fork[1] + (kind === 'sport' ? 0.07 : 0.085)], a = P([c[0] - 0.032, c[1] - 0.032]), b = P([c[0] + 0.03, c[1] + 0.03]); S.beam(a, b, [0.15, 0.014], [0.15, 0.014], C.glass); S.beam(P([B.fork[0], B.fork[1] + 0.01]), P([c[0] + 0.004, c[1] - 0.008]), [0.05, 0.02], [0.05, 0.012], C.dark);
    const q = (x, k) => { const p = a.clone().lerp(b, k); p.x = x; p.y += 0.0056; p.z += 0.0056; return p; }; S.pale(q(-0.066, 0.12), q(0.066, 0.12), q(0.066, 0.88), q(-0.066, 0.88), q(-0.066, 0.12)); for (let i = 0; i <= 12; i++) S.pale(q(-0.056 + i * 0.112 / 12, 0.62), q(-0.056 + i * 0.112 / 12, i % 3 ? 0.7 : 0.78)); }
  // fanalino in fondo alla coda, che si accende quando i dati dicono che si frena; portatarga e targa
  const stop = ghost ? null : new T.MeshBasicMaterial({ color: '#8a2a30' }), round = kind === 'cruiser' || kind === 'classic', arc = (a, d) => [rf - Math.sin(a * RAD) * (rr + d), rr + Math.cos(a * RAD) * (rr + d)];
  const [lf, lu] = round ? arc(56, 0.075) : [end - 0.004, Math.max(...tailPts.filter(p => p[0] < end + 0.08).map(p => p[1])) - 0.03];
  { const g = new T.BoxGeometry(round ? 0.07 : 0.11, round ? 0.045 : 0.026, 0.025); g.translate(...P([lf, lu]).toArray()); if (stop) sprung.add(new T.Mesh(g, stop)); if (round) S.beam(P([lf + 0.012, lu - 0.012]), P(arc(58, 0.04)), [0.06, 0.05], [0.05, 0.05], C.dark); }
  { const [f, u] = round ? arc(76, 0.085) : [rf - rr - 0.03, 0.6]; if (!round) both(s => tube(S, [[end + 0.17, lu - 0.05, s * 0.03], [f + 0.03, u + 0.09, s * 0.03]], 0.008, { c: 'dark', soft: false, n: 6 })); else S.beam(P([f + 0.01, u]), P(arc(76, 0.045)), [0.05, 0.03], [0.05, 0.03], C.dark); S.beam(P([f, u - 0.065]), P([f + 0.045, u + 0.065]), [0.18, 0.004], [0.18, 0.004], C.plate); }
  // plexi: trasparente, coi bordi a inchiostro
  let screen = null;
  if (B.screen) {
    const [a, b, w] = B.screen, n = 10, v = [], ix = [], at = (i, j) => { const u = i / 6, s = j / n * 2 - 1, k = 1 - 0.3 * u * u; return V(s * w / 2 * k * 1.1, a[1] + (b[1] - a[1]) * u - 0.03 * s * s * u, -(a[0] + (b[0] - a[0]) * u) + 0.13 * s * s + 0.03 * Math.sin(u * 3)); }; for (let i = 0; i <= 6; i++) for (let j = 0; j <= n; j++) { v.push(...at(i, j).toArray()); if (i < 6 && j < n) { const q = i * (n + 1) + j; ix.push(q, q + 1, q + n + 1, q + 1, q + n + 2, q + n + 1); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.setIndex(ix); g.computeVertexNormals(); screen = new T.Group(); screen.add(new T.Mesh(g, new T.MeshBasicMaterial({ color: ghost || '#9aa3ab', transparent: true, opacity: 0.22, side: T.DoubleSide, depthWrite: false }))); const E = new Sheet(); E.line(...Array.from({ length: 7 }, (_, i) => at(i, 0)), ...Array.from({ length: n + 1 }, (_, j) => at(6, j)), ...Array.from({ length: 7 }, (_, i) => at(6 - i, n)), ...Array.from({ length: n + 1 }, (_, j) => at(0, n - j))); for (const o of E.lines(M)) screen.add(o); sprung.add(screen);
  }

  for (const o of S.meshes(M, { shadow })) sprung.add(o); for (const o of U.meshes(M, { shadow })) tilt.add(o);
  const rider = makeRider(B.rider, C, M, { shadow }); sprung.add(rider.root);
  // ombra di contatto: una macchia morbida dove le gomme toccano, che c'è anche quando il telefono spegne le ombre vere
  let touch = null;
  if (!ghost) {
    const N = 32, px = new Uint8Array(N * N * 4); for (let i = 0; i < N * N; i++) { const x = (i % N + 0.5) / N * 2 - 1, y = (Math.floor(i / N) + 0.5) / N * 2 - 1, d = Math.max(0, 1 - Math.hypot(x, y)); px[i * 4 + 3] = 255 * Math.min(1, d * d * 1.7); }
    const map = new T.DataTexture(px, N, N); map.minFilter = map.magFilter = T.LinearFilter; map.needsUpdate = true; touch = new T.MeshBasicMaterial({ map, color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false });
    for (const [f, , t] of [B.front, B.rear]) { const g = new T.PlaneGeometry(t * 4.4, 0.62); g.rotateX(-Math.PI / 2); const o = new T.Mesh(g, touch); o.position.set(0, 0.004, -f); o.renderOrder = 1; root.add(o); }
  }
  lay(root, 1);
  return {
    root, tilt, sprung, rider, wheels, screen, radius: [fr, rr], kind, color, order: k => lay(root, k),
    fade(k) { if (ghost) M.fade(k); },
    brake(on) { stop?.color.set(on ? '#ff2a2a' : '#8a2a30'); },
    dispose() { root.traverse(o => { o.geometry?.dispose(); o.skeleton?.dispose(); }); M.dispose(); stop?.dispose(); screen?.children[0].material.dispose(); touch?.map.dispose(); touch?.dispose(); },
  };
}
// Asse della moto (tratto e punto) e baricentro del pilota: la distanza fra i due è lo spostamento del corpo che si legge sotto. Sta nel piano che
// si piega con la moto; si disegna sopra a tutto, come le linee d'asse di una tavola.
export function makeAxis(ink = '#111214', paper = '#fff') {
  const root = new T.Group(), mat = new T.MeshBasicMaterial({ color: ink, side: T.DoubleSide, transparent: true, opacity: 0.75, depthTest: false, depthWrite: false }), pos = [], ix = [];
  const quad = (y0, y1) => { const k = pos.length / 3; pos.push(-0.5, y0, 0, 0.5, y0, 0, 0.5, y1, 0, -0.5, y1, 0); ix.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  for (let y = 0.02; y < 1.86; y += 0.2) { quad(y, Math.min(1.88, y + 0.13)); quad(y + 0.158, y + 0.172); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(ix); const axis = new T.Mesh(g, mat), arm = new T.Mesh(new T.PlaneGeometry(1, 1), mat);
  // baricentro: il cerchio a quattro spicchi dei disegni tecnici, sempre girato verso chi guarda
  const cn = document.createElement('canvas'), q = cn.getContext('2d'); cn.width = cn.height = 96; q.fillStyle = paper; q.beginPath(); q.arc(48, 48, 42, 0, 7); q.fill(); q.fillStyle = ink; for (const a of [0, Math.PI]) { q.beginPath(); q.moveTo(48, 48); q.arc(48, 48, 42, a, a + Math.PI / 2); q.fill(); } q.strokeStyle = ink; q.lineWidth = 8; q.beginPath(); q.arc(48, 48, 42, 0, 7); q.stroke();
  const map = new T.CanvasTexture(cn); map.colorSpace = T.SRGBColorSpace; const dot = new T.Sprite(new T.SpriteMaterial({ map, depthTest: false, depthWrite: false, fog: false })); dot.scale.setScalar(0.1); root.add(axis, arm, dot); axis.renderOrder = arm.renderOrder = 40; dot.renderOrder = 41;
  return {
    root,
    // cg: baricentro del corpo (js/rider3d.js); px: metri per punto dello schermo, così i tratti restano sottili a ogni distanza
    set(cg, px) { axis.scale.x = px * 1.1; axis.position.z = arm.position.z = dot.position.z = cg.z; arm.position.set(cg.x / 2, cg.y, cg.z); arm.scale.set(Math.abs(cg.x), px * 1.6, 1); dot.position.set(cg.x, cg.y, cg.z); },
    fade(v) { root.visible = v > 0.01; mat.opacity = 0.75 * v; dot.material.opacity = v; },
    dispose() { g.dispose(); arm.geometry.dispose(); mat.dispose(); map.dispose(); dot.material.dispose(); },
  };
}

// Goniometro dietro alla moto, in piedi sulla strada e perpendicolare alla corsa, col centro dove le gomme toccano: una tacca ogni 5°, l'arco
// colorato arriva alla piega misurata in quel punto, la tacca rossa è il massimo tenuto della curva.
export function makeScale({ left, right, max, ink, tick }) {
  const W = 4.4, H = 2.3, k = 232, cn = document.createElement('canvas'), g = cn.getContext('2d'), R = 1.92, at = (a, r) => [W / 2 * k + Math.sin(a * RAD) * r * k, (H - Math.cos(a * RAD) * r) * k]; cn.width = W * k; cn.height = H * k;
  g.strokeStyle = tick; g.lineWidth = 2; g.beginPath(); g.arc(W / 2 * k, H * k, R * k, (-90 - 60) * RAD, (-90 + 60) * RAD); g.stroke();
  g.font = '600 26px Archivo, "Arial Narrow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let a = -60; a <= 60; a += 5) { const big = a % 10 === 0, L = a === 0 ? 0.16 : big ? 0.1 : 0.055, [x0, y0] = at(a, R), [x1, y1] = at(a, R - L); g.strokeStyle = a === 0 || a % 30 === 0 ? ink : tick; g.lineWidth = a === 0 ? 4 : big ? 3 : 2; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); if (a && a % 20 === 0) { const [x, y] = at(a, R + 0.12); g.fillStyle = ink; g.fillText(Math.abs(a), x, y); } }
  const map = new T.CanvasTexture(cn); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8;
  const flat = (color, o = {}) => new T.MeshBasicMaterial({ color, side: T.DoubleSide, transparent: true, depthWrite: false, ...o }), root = new T.Group(), disc = new T.Mesh(new T.PlaneGeometry(W, H), flat('#fff', { map })); disc.position.y = H / 2;
  // l'arco: 120 passi da mezzo grado, se ne mostrano quanti ne dice la piega; a sinistra è lo stesso, specchiato
  const pos = [], ix = []; for (let i = 0; i <= 120; i++) { const a = i / 2 * RAD; pos.push(Math.sin(a) * (R - 0.03), Math.cos(a) * (R - 0.03), 0, Math.sin(a) * (R + 0.03), Math.cos(a) * (R + 0.03), 0); if (i) ix.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i); }
  const ag = new T.BufferGeometry(); ag.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); ag.setIndex(ix); const arc = new T.Mesh(ag, flat(left)), bar = (r0, r1, w, c) => { const q = new T.PlaneGeometry(w, r1 - r0); q.translate(0, (r0 + r1) / 2, 0); const m = new T.Mesh(q, flat(c)); root.add(m); return m; };
  arc.position.z = 0.002; root.add(disc, arc); const needle = bar(1.74, R + 0.03, 0.02, ink), top = bar(R - 0.06, R + 0.2, 0.034, max); needle.position.z = top.position.z = 0.004; root.traverse(o => { if (o.isMesh) o.renderOrder = 2; });
  const cL = new T.Color(left), cR = new T.Color(right);
  return {
    root,
    // piega adesso e massimo tenuto della curva (0 = fuori dalle curve: niente tacca)
    set(l, m) { const a = Math.min(60, Math.abs(l)); ag.setDrawRange(0, Math.round(a * 2) * 6); arc.scale.x = l < 0 ? -1 : 1; arc.material.color.copy(l < 0 ? cL : cR); needle.rotation.z = -Math.max(-60, Math.min(60, l)) * RAD; top.visible = !!m; top.rotation.z = -m * RAD; },
    // girando di fianco si vedrebbe di taglio: sfuma prima
    fade(v) { root.visible = v > 0.01; for (const o of [disc, arc, needle, top]) o.material.opacity = v; },
    dispose() { map.dispose(); root.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); },
  };
}
