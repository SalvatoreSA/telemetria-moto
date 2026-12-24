// Il pilota del replay 3D: un corpo solo, snodato, alto circa 1,78 m. Le mani restano sulle manopole e i piedi sulle pedane; bacino, spalle e
// testa si spostano di quanto basta perché il baricentro del corpo finisca dove dicono i dati (js/body.js), gomiti e ginocchia seguono.
// Misurato: di quanto si sposta il corpo, e di quanto è piegata la moto. Disegno: come ci arriva (prima le spalle, poi il bacino che scivola dalla
// sella), il ginocchio che si apre e lo sguardo dentro la curva.
import * as T from '../vendor/three.module.min.js';
import { draw, hullNormals } from './ink3d.js';

const V = (x, y, z) => new T.Vector3(x, y, z), P = ([f, u, r = 0]) => V(r, u, -f), S3 = u => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
const ARM = [0.3, 0.33], LEG = [0.44, 0.45], X = V(1, 0, 0), Y = V(0, 1, 0), RAD = Math.PI / 180;
const flatten = (v, n) => v.addScaledVector(n, -v.dot(n)).normalize();

// Due ossa fra a e b, col gomito (o il ginocchio) dalla parte di pole. Se b è troppo lontano le ossa si allungano quel che serve.
function joint(a, b, [la, lb], pole) {
  const d = b.clone().sub(a), L = d.length(), k = Math.max(1, L / (la + lb - 0.004)); d.divideScalar(L); la *= k; lb *= k;
  const m = (la * la - lb * lb + L * L) / (2 * L); return a.clone().addScaledVector(d, m).addScaledVector(flatten(pole.clone(), d), Math.sqrt(Math.max(1e-4, la * la - m * m)));
}
// Baricentro del corpo, con le quote di massa dei dati antropometrici di Winter; centre: solo di lato (m, + a destra)
export function mass(o, out = V(0, 0, 0)) {
  const add = (a, b, f, k) => out.addScaledVector(o[a], (1 - f) * k).addScaledVector(o[b], f * k); out.set(0, 0, 0); add('hip', 'chest', 0.5, 0.497); out.addScaledVector(o.head, 0.081);
  for (const k of ['l', 'r']) { add('s' + k, 'e' + k, 0.44, 0.028); add('e' + k, 'g' + k, 0.6, 0.022); add('h' + k, 'k' + k, 0.43, 0.1); add('k' + k, 'a' + k, 0.43, 0.0465); out.addScaledVector(o['a' + k], 0.0145); } return out;
}
export const centre = o => mass(o).x;
// Posizione del corpo col baricentro spostato di s metri (+ a destra): pochi centimetri li fanno le spalle, poi scivola anche il bacino.
// Bacino deciso, le spalle vanno dove serve perché il baricentro torni: due passi bastano.
export function posture(R, s = 0, lean = 0) {
  const p = s * (0.35 + 0.6 * S3((Math.abs(s) - 0.03) / 0.13)); let u = (s - 0.4 * p) / 0.46, o;
  for (let k = 0; k < 3; k++) { o = place(R, p, u, s, lean); u += (s - centre(o)) / 0.42; } return o;
}
function place(R, p, u, s, lean) {
  const h = u + 0.6 * (u - p), hip = P(R.hip), ch = P(R.chest), hd = P(R.head);
  const len = ch.distanceTo(hip), up = hd.distanceTo(ch), o = {};
  o.hip = V(p, hip.y - 0.16 * Math.abs(p), hip.z); const dz = ch.z - hip.z, dx = u - p; o.chest = V(u, o.hip.y + Math.sqrt(Math.max(0.02, len * len - dx * dx - dz * dz)), ch.z);
  const hz = hd.z - ch.z, hx = Math.max(-0.17, Math.min(0.17, h - u)); o.head = V(u + hx, o.chest.y + Math.sqrt(Math.max(0.01, up * up - hx * hx - hz * hz)), hd.z);
  // assi del bacino (che si abbassa dalla parte interna) e del torace
  o.up = o.chest.clone().sub(o.hip).normalize(); o.x = flatten(X.clone(), o.up); o.px = V(Math.cos(p * 1.3), -Math.sin(p * 1.3), 0); o.pup = flatten(o.up.clone().add(Y), o.px);
  for (const [k, sd] of [['l', -1], ['r', 1]]) {
    // il ginocchio si apre dalla parte dove piega la moto e di più dove va il corpo: due somme, così passando per lo zero niente salta
    const open = (lean * sd > 0 ? 0.12 * S3(Math.abs(lean) / 32) : 0) + (s * sd > 0 ? 1.1 * Math.abs(p) : 0);
    const sh = o.chest.clone().addScaledVector(o.x, sd * 0.172).addScaledVector(o.up, -0.03), gr = V(sd * R.hand[2], R.hand[1] + 0.02, -R.hand[0]), el = P([R.elbow[0], R.elbow[1], sd * R.elbow[2]]).sub(P([(R.chest[0] + R.hand[0]) / 2, (R.chest[1] + R.hand[1]) / 2, sd * (0.172 + R.hand[2]) / 2]));
    if (s * sd > 0) el.y -= Math.abs(p) * 0.9; const e = joint(sh, gr, ARM, el);
    const hj = o.hip.clone().addScaledVector(o.px, sd * 0.09).addScaledVector(o.pup, -0.02), an = V(sd * (R.foot[2] + 0.005), R.foot[1] + 0.1, -(R.foot[0] - 0.045)), kn = P([R.knee[0], R.knee[1], sd * R.knee[2]]).sub(P([(R.hip[0] + R.foot[0]) / 2, (R.hip[1] + R.foot[1]) / 2, sd * 0.14]));
    kn.x += sd * open * 1.6; Object.assign(o, { ['s' + k]: sh, ['e' + k]: e, ['g' + k]: gr, ['h' + k]: hj, ['k' + k]: joint(hj, an, LEG, kn), ['a' + k]: an });
  }
  return o;
}
// ossa: matrice di ognuna in quella posizione
const BONES = ['fix', 'pelvis', 'chest', 'ul', 'fl', 'ur', 'fr', 'tl', 'cl', 'tr', 'cr'], I = Object.fromEntries(BONES.map((b, i) => [b, i]));
function frames(o, out) {
  const m = (k, at, y, x) => { const v = y.clone().normalize(), w = flatten(x.clone(), v); out[I[k]].makeBasis(w, v, w.clone().cross(v)).setPosition(at); };
  out[0].identity(); m('pelvis', o.hip, o.pup, o.px); m('chest', o.chest, o.up, o.x);
  for (const s of ['l', 'r']) { const a = o['e' + s].clone().sub(o['s' + s]), b = o['g' + s].clone().sub(o['e' + s]), n = a.clone().cross(b); m('u' + s, o['s' + s], a, n); m('f' + s, o['e' + s], b, n); const c = o['k' + s].clone().sub(o['h' + s]), d = o['a' + s].clone().sub(o['k' + s]), q = c.clone().cross(d); m('t' + s, o['h' + s], c, q); m('c' + s, o['k' + s], d, q); }
  return out;
}

// Corpo a sezioni: ogni anello ha centro, due mezze misure, le ossa che lo muovono e il colore
class Body {
  constructor(n = 16) { this.n = n; this.pos = []; this.col = []; this.si = []; this.sw = []; this.ix = []; this.rule = []; }
  // rings: [centro, asse, larghezza (verso), mezza larghezza, mezza profondità, { osso: peso }, colore, quadratura]; seams: gli anelli delle
  // giunture, che si ripassano. Ogni punto sa a quanti decimetri da terra sta: ci passano le curve di livello del corpo
  tube(rings, seams = []) {
    const { n } = this, first = this.pos.length / 3; let q0 = -1;
    const seam = i => { const k = seams.findIndex(x => x >= i); if (!seams.length) return 0.5; if (k < 0) return seams.length + 0.5 * (i - seams[seams.length - 1]) / (rings.length - 1 - seams[seams.length - 1]); const a = k ? seams[k - 1] : -1; return k + (i - a) / (seams[k] - a) * (k ? 1 : 0.5) + (k ? 0 : 0.5); };
    for (const [i, [c, ax, wd, rx, ry, w, col, sq = 2]] of rings.entries()) {
      const sm = seam(i);
      const v = ax.clone().normalize(), a = flatten(wd.clone(), v), b = v.clone().cross(a), q = this.pos.length / 3, W = Object.entries(w).map(([k, x]) => [I[k], x]); while (W.length < 2) W.push([0, 0]);
      for (let i = 0; i < n; i++) { const t = i / n * 2 * Math.PI, ct = Math.cos(t), st = Math.sin(t), g = x => Math.sign(x) * Math.abs(x) ** (2 / sq), r = c.clone().addScaledVector(a, rx * g(ct)).addScaledVector(b, ry * g(st)); this.pos.push(r.x, r.y, r.z); this.col.push(col.r, col.g, col.b); this.rule.push(r.y * 10, sm); this.si.push(W[0][0], W[1][0], 0, 0); this.sw.push(W[0][1], W[1][1], 0, 0); }
      if (q0 >= 0) for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.ix.push(q0 + i, q0 + j, q + i, q0 + j, q + j, q + i); } q0 = q;
    }
    for (const [q, r, f] of [[first, rings[0], 0], [q0, rings[rings.length - 1], 1]]) { const k = this.pos.length / 3; this.pos.push(r[0].x, r[0].y, r[0].z); this.col.push(r[6].r, r[6].g, r[6].b); this.rule.push(0.5, 0.5); const W = Object.entries(r[5]).map(([b, x]) => [I[b], x]); while (W.length < 2) W.push([0, 0]); this.si.push(W[0][0], W[1][0], 0, 0); this.sw.push(W[0][1], W[1][1], 0, 0); for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.ix.push(...(f ? [k, q + i, q + j] : [k, q + j, q + i])); } }
  }
  geometry() {
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(this.col, 3)); g.setAttribute('aRule', new T.Float32BufferAttribute(this.rule, 2)); g.setAttribute('skinIndex', new T.Uint16BufferAttribute(this.si, 4)); g.setAttribute('skinWeight', new T.Float32BufferAttribute(this.sw, 4)); g.setIndex(this.ix); g.computeVertexNormals(); hullNormals(g); return g;
  }
}
function bodyGeometry(R, C) {
  const o = posture(R), B = new Body(20), at = (a, b, k) => a.clone().lerp(b, k), up = o.up, bk = X.clone().cross(up), L = o.chest.distanceTo(o.hip), sp = (h, b) => o.hip.clone().addScaledVector(up, h * L).addScaledVector(bk, b);
  const { body, joint, boot } = C, neck = o.head.clone().sub(o.chest), pc = k => ({ pelvis: 1 - k, chest: k }), T_ = (h, b, w, d, k, q = 2.4) => [sp(h, b), up, X, w, d, pc(k), body, q];
  // busto: bacino, vita, torace, spalle, colletto; la schiena fa l'arco di chi guida
  const nk = (k, r, c) => [at(o.chest, o.head, k).addScaledVector(bk, 0.012 * (1 - k)), neck, X, r, r * 1.04, pc(1), c, 2];
  B.tube([T_(-0.2, 0, 0.09, 0.06, 0), T_(-0.14, 0.004, 0.15, 0.106, 0), T_(-0.02, 0.012, 0.168, 0.122, 0), T_(0.12, 0.024, 0.16, 0.118, 0.1), T_(0.26, 0.036, 0.152, 0.114, 0.28), T_(0.42, 0.045, 0.158, 0.12, 0.55), T_(0.58, 0.046, 0.172, 0.129, 0.82), T_(0.74, 0.037, 0.184, 0.131, 1, 2.5),
    T_(0.89, 0.022, 0.181, 0.118, 1, 2.5), T_(0.98, 0.01, 0.156, 0.102, 1, 2.4), T_(1.05, 0.002, 0.12, 0.088, 1, 2.2), nk(0.26, 0.079, body), nk(0.38, 0.071, body), nk(0.38, 0.056, joint), nk(0.8, 0.054, joint)], [4, 12]);
  for (const s of ['l', 'r']) {
    const S = o['s' + s], E = o['e' + s], G = o['g' + s], a = E.clone().sub(S), f = G.clone().sub(E), n = a.clone().cross(f), u = 'u' + s, w = 'f' + s, bis = a.clone().normalize().add(f.clone().normalize());
    const A = (k, r, q, W) => [at(S, E, k), a, n, r, q, W || { [u]: 1 }, body], F = (k, r, q, c = body, W) => [at(E, G, k), f, n, r, q, W || { [w]: 1 }, c];
    B.tube([A(-0.13, 0.04, 0.04, { chest: 0.6, [u]: 0.4 }), A(-0.02, 0.068, 0.066, { chest: 0.45, [u]: 0.55 }), A(0.16, 0.068, 0.064), A(0.32, 0.061, 0.058), A(0.6, 0.053, 0.051), A(0.86, 0.049, 0.048, { [u]: 0.85, [w]: 0.15 }), [E, bis, n, 0.048, 0.05, { [u]: 0.5, [w]: 0.5 }, body],
      F(0.14, 0.048, 0.048, body, { [u]: 0.12, [w]: 0.88 }), F(0.36, 0.045, 0.044), F(0.58, 0.038, 0.037), F(0.72, 0.034, 0.031), F(0.725, 0.038, 0.034, joint), F(0.86, 0.043, 0.032, joint), F(1.04, 0.045, 0.034, joint), F(1.12, 0.03, 0.022, joint)], [2, 6, 11]);
    // le dita attorno alla manopola
    B.tube([-0.046, -0.036, 0.036, 0.046].map(x => { const k = Math.abs(x) > 0.04 ? 0.8 : 1; return [G.clone().add(V(x, 0, 0.004)), X, Y, 0.036 * k, 0.038 * k, { fix: 1 }, joint]; }));
    const H = o['h' + s], K = o['k' + s], N = o['a' + s], t = K.clone().sub(H), c = N.clone().sub(K), m = t.clone().cross(c), th = 't' + s, ca = 'c' + s, b2 = t.clone().normalize().add(c.clone().normalize());
    const TT = (k, r, q, W) => [at(H, K, k), t, m, r, q, W || { [th]: 1 }, body], CC = (k, r, q, col = body, W) => [at(K, N, k), c, m, r, q, W || { [ca]: 1 }, col];
    B.tube([TT(-0.16, 0.05, 0.05, { pelvis: 0.8, [th]: 0.2 }), TT(-0.04, 0.09, 0.088, { pelvis: 0.6, [th]: 0.4 }), TT(0.16, 0.09, 0.09, { pelvis: 0.15, [th]: 0.85 }), TT(0.45, 0.079, 0.08), TT(0.72, 0.066, 0.068), TT(0.9, 0.061, 0.064, { [th]: 0.85, [ca]: 0.15 }), [K, b2, m, 0.06, 0.063, { [th]: 0.5, [ca]: 0.5 }, body],
      CC(0.12, 0.059, 0.059, body, { [th]: 0.12, [ca]: 0.88 }), CC(0.3, 0.057, 0.06), CC(0.44, 0.053, 0.056), CC(0.445, 0.057, 0.06, boot), CC(0.8, 0.046, 0.05, boot, { [ca]: 0.8, fix: 0.2 }), CC(1, 0.043, 0.05, boot, { [ca]: 0.4, fix: 0.6 }), CC(1.1, 0.03, 0.035, boot, { [ca]: 0.3, fix: 0.7 })], [6, 10]);
    // stivale sulla pedana: dal tallone alla punta, con la suola
    const fz = V(0, -0.1, -1), ft = (d, h, r, q) => [V(N.x, N.y - 0.055 + h, N.z - d), fz, X, r, q, { fix: 1 }, boot, 2.8]; B.tube([ft(-0.075, 0, 0.022, 0.024), ft(-0.055, 0, 0.037, 0.044), ft(0.03, 0.004, 0.041, 0.052), ft(0.1, -0.012, 0.046, 0.037), ft(0.16, -0.02, 0.045, 0.029), ft(0.205, -0.024, 0.03, 0.02)]);
  }
  return B.geometry();
}
// Casco integrale a fette, centro nella testa: [alto, mezza larghezza, davanti, dietro]
const SHELL = [[-0.128, 0.088, 0.118, 0.072], [-0.116, 0.101, 0.15, 0.096], [-0.088, 0.112, 0.168, 0.118], [-0.05, 0.121, 0.168, 0.136], [0, 0.126, 0.157, 0.149], [0.045, 0.123, 0.143, 0.151], [0.085, 0.108, 0.118, 0.136], [0.114, 0.08, 0.084, 0.103], [0.131, 0.043, 0.044, 0.057], [0.137, 0.004, 0.004, 0.005]];
function helmet(C) {
  const pos = [], col = [], rule = [], ix = [], list = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
  // le fette intermedie seguono una curva: niente facce piane sulla calotta
  const size = y => { let k = 0; while (k < SHELL.length - 2 && SHELL[k + 1][0] < y) k++; const q = i => SHELL[Math.max(0, Math.min(SHELL.length - 1, i))], [a, b, c, d] = [q(k - 1), q(k), q(k + 1), q(k + 2)], t = (y - b[0]) / (c[0] - b[0]); return [1, 2, 3].map(i => Math.max(0.003, 0.5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t * t + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t * t * t))); };
  const pt = (y, t, e = 0) => { const [w, f, b] = size(y), c = Math.cos(t); return [Math.sin(t) * (w + e), y, -c * ((c > 0 ? f : b) + e)]; };
  // sulla calotta una sezione ogni 5 cm di altezza; sui pezzi riportati la linea marcata è il bordo
  const patch = (ys, ts, e, c, close) => { const q = pos.length / 3; for (let i = 0; i < ys.length; i++) ts.forEach((t, j) => { const y = typeof ys[i] === 'function' ? ys[i](t) : ys[i]; pos.push(...pt(y, t, e)); col.push(c.r, c.g, c.b); rule.push(close ? y * 10 + 0.5 : 0.5, !close && (!i || !j || i === ys.length - 1 || j === ts.length - 1) ? 1 : 0.5); }); for (let i = 0; i < ys.length - 1; i++) for (let j = 0; j < ts.length - (close ? 0 : 1); j++) { const a = q + i * ts.length + j, b = q + i * ts.length + (j + 1) % ts.length; ix.push(a, a + ts.length, b, b, a + ts.length, b + ts.length); } };
  patch([-0.128, -0.124, ...list(-0.118, 0.124, 18), 0.13, 0.134, 0.137], list(0, 2 * Math.PI, 40).slice(0, 40), 0, C.shell, true);
  const lo = t => -0.05 + 0.034 * Math.abs(t / 1.3) ** 2.4, hi = t => 0.06 - 0.022 * Math.abs(t / 1.3) ** 2.4; patch(list(0, 1, 6).map(k => t => lo(t) + (hi(t) - lo(t)) * k), list(-1.3, 1.3, 22), 0.0025, C.visor, false);
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setAttribute('aRule', new T.Float32BufferAttribute(rule, 2)); g.setIndex(ix); g.computeVertexNormals(); hullNormals(g); return g;
}

// C: colori { body, joint, boot, shell, visor }; M: i materiali della tavola (js/ink3d.js). cg: il baricentro del corpo, dove va la quota
export function makeRider(R, C, M, { shadow = true } = {}) {
  const root = new T.Group(), bones = BONES.map(() => new T.Bone()), W = bones.map(b => b.matrixWorld), rest = frames(posture(R), BONES.map(() => new T.Matrix4())), skel = new T.Skeleton(bones, rest.map(m => m.clone().invert())), head = new T.Group(), cg = V(0, 0, 0);
  for (const o of draw(bodyGeometry(R, C), M, shadow, T.SkinnedMesh)) { o.bindMode = 'detached'; o.bind(skel, new T.Matrix4()); o.frustumCulled = false; root.add(o); }
  for (const o of draw(helmet(C), M, shadow)) head.add(o); root.add(head);
  const pose = (cm, lean, look = 0) => {
    const o = posture(R, cm / 100, lean); frames(o, W); mass(o, cg); head.position.copy(o.head); head.rotation.set(-0.04, -look, lean * RAD * 0.5 - (o.head.x - o.hip.x) * 0.3, 'ZYX');
  };
  pose(0, 0); return { root, head, pose, cg };
}
