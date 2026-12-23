// Il pilota del replay 3D: un corpo solo, snodato, alto circa 1,78 m. Le mani restano sulle manopole e i piedi sulle pedane; bacino, spalle e
// testa si spostano di quanto basta perché il baricentro del corpo finisca dove dicono i dati (js/body.js), gomiti e ginocchia seguono.
// Misurato: di quanto si sposta il corpo, e di quanto è piegata la moto. Disegno: come ci arriva (prima le spalle, poi il bacino che scivola dalla
// sella), il ginocchio che si apre e lo sguardo dentro la curva.
import * as T from '../vendor/three.module.min.js';

const V = (x, y, z) => new T.Vector3(x, y, z), P = ([f, u, r = 0]) => V(r, u, -f), S3 = u => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
const ARM = [0.3, 0.33], LEG = [0.44, 0.45], X = V(1, 0, 0), Y = V(0, 1, 0), RAD = Math.PI / 180;
const flatten = (v, n) => v.addScaledVector(n, -v.dot(n)).normalize();

// Due ossa fra a e b, col gomito (o il ginocchio) dalla parte di pole. Se b è troppo lontano le ossa si allungano quel che serve.
function joint(a, b, [la, lb], pole) {
  const d = b.clone().sub(a), L = d.length(), k = Math.max(1, L / (la + lb - 0.004)); d.divideScalar(L); la *= k; lb *= k;
  const m = (la * la - lb * lb + L * L) / (2 * L); return a.clone().addScaledVector(d, m).addScaledVector(flatten(pole.clone(), d), Math.sqrt(Math.max(1e-4, la * la - m * m)));
}
// Baricentro del corpo, di lato (m, + a destra), con le quote di massa dei dati antropometrici di Winter
export function centre(o) {
  const x = (a, b, f) => o[a].x + (o[b].x - o[a].x) * f; let c = 0.497 * x('hip', 'chest', 0.5) + 0.081 * o.head.x;
  for (const k of ['l', 'r']) c += 0.028 * x('s' + k, 'e' + k, 0.44) + 0.022 * x('e' + k, 'g' + k, 0.6) + 0.1 * x('h' + k, 'k' + k, 0.43) + 0.0465 * x('k' + k, 'a' + k, 0.43) + 0.0145 * o['a' + k].x; return c;
}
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
  constructor(n = 16) { this.n = n; this.pos = []; this.col = []; this.si = []; this.sw = []; this.ix = []; }
  // rings: [centro, asse, larghezza (verso), mezza larghezza, mezza profondità, { osso: peso }, colore, quadratura]
  tube(rings) {
    const { n } = this, first = this.pos.length / 3; let q0 = -1;
    for (const [c, ax, wd, rx, ry, w, col, sq = 2] of rings) {
      const v = ax.clone().normalize(), a = flatten(wd.clone(), v), b = v.clone().cross(a), q = this.pos.length / 3, W = Object.entries(w).map(([k, x]) => [I[k], x]); while (W.length < 2) W.push([0, 0]);
      for (let i = 0; i < n; i++) { const t = i / n * 2 * Math.PI, ct = Math.cos(t), st = Math.sin(t), g = x => Math.sign(x) * Math.abs(x) ** (2 / sq), r = c.clone().addScaledVector(a, rx * g(ct)).addScaledVector(b, ry * g(st)); this.pos.push(r.x, r.y, r.z); this.col.push(col.r, col.g, col.b); this.si.push(W[0][0], W[1][0], 0, 0); this.sw.push(W[0][1], W[1][1], 0, 0); }
      if (q0 >= 0) for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.ix.push(q0 + i, q0 + j, q + i, q0 + j, q + j, q + i); } q0 = q;
    }
    for (const [q, r, f] of [[first, rings[0], 0], [q0, rings[rings.length - 1], 1]]) { const k = this.pos.length / 3; this.pos.push(r[0].x, r[0].y, r[0].z); this.col.push(r[6].r, r[6].g, r[6].b); const W = Object.entries(r[5]).map(([b, x]) => [I[b], x]); while (W.length < 2) W.push([0, 0]); this.si.push(W[0][0], W[1][0], 0, 0); this.sw.push(W[0][1], W[1][1], 0, 0); for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.ix.push(...(f ? [k, q + i, q + j] : [k, q + j, q + i])); } }
  }
  geometry() {
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(this.col, 3)); g.setAttribute('skinIndex', new T.Uint16BufferAttribute(this.si, 4)); g.setAttribute('skinWeight', new T.Float32BufferAttribute(this.sw, 4)); g.setIndex(this.ix); g.computeVertexNormals(); return g;
  }
}
function bodyGeometry(R, C, hump) {
  const o = posture(R), B = new Body(18), at = (a, b, k) => a.clone().lerp(b, k), up = o.up, bk = X.clone().cross(up), L = o.chest.distanceTo(o.hip), sp = (h, b) => o.hip.clone().addScaledVector(up, h * L).addScaledVector(bk, b);
  const { suit, dark, paint, glove } = C, neck = o.head.clone().sub(o.chest), pc = k => ({ pelvis: 1 - k, chest: k });
  // busto: bacino, vita, torace, spalle, collo; la schiena fa l'arco di chi guida
  B.tube([[sp(-0.2, 0.0), up, X, 0.09, 0.06, pc(0), suit, 2.4], [sp(-0.14, 0.002), up, X, 0.155, 0.108, pc(0), suit, 2.4], [sp(0.02, 0.004), up, X, 0.172, 0.122, pc(0), suit, 2.4], [sp(0.17, 0.014), up, X, 0.158, 0.114, pc(0.1), suit, 2.4],
    [sp(0.2, 0.016), up, X, 0.156, 0.112, pc(0.15), dark, 2.4], [sp(0.25, 0.02), up, X, 0.152, 0.11, pc(0.25), dark, 2.4], [sp(0.28, 0.022), up, X, 0.151, 0.11, pc(0.3), suit, 2.4], [sp(0.42, 0.03), up, X, 0.156, 0.114, pc(0.55), suit, 2.4], [sp(0.6, 0.033), up, X, 0.17, 0.122, pc(0.85), suit, 2.4],
    [sp(0.74, 0.026), up, X, 0.18, 0.126, pc(1), suit, 2.5], [sp(0.78, 0.024), up, X, 0.181, 0.125, pc(1), paint, 2.5], [sp(0.92, 0.012), up, X, 0.174, 0.112, pc(1), paint, 2.4], [sp(1.0, 0.004), up, X, 0.142, 0.094, pc(1), paint, 2.3], [sp(1.06, 0), up, X, 0.1, 0.078, pc(1), paint, 2], [sp(1.1, -0.004), up, X, 0.074, 0.066, pc(1), dark, 2], [at(o.chest, o.head, 0.5), neck, X, 0.06, 0.06, pc(1), dark, 2], [at(o.chest, o.head, 0.78), neck, X, 0.058, 0.06, pc(1), dark, 2]]);
  if (hump) B.tube([[sp(0.52, 0.12), up, X, 0.02, 0.012, pc(1), dark], [sp(0.66, 0.135), up, X, 0.06, 0.03, pc(1), dark], [sp(0.84, 0.128), up, X, 0.072, 0.045, pc(1), dark], [sp(1.0, 0.1), up, X, 0.066, 0.05, pc(1), dark], [sp(1.1, 0.075), up, X, 0.03, 0.03, pc(1), dark]]);
  for (const s of ['l', 'r']) {
    const sd = s === 'l' ? -1 : 1, S = o['s' + s], E = o['e' + s], G = o['g' + s], a = E.clone().sub(S), f = G.clone().sub(E), n = a.clone().cross(f), u = 'u' + s, w = 'f' + s, A = k => at(S, E, k), F = k => at(E, G, k), bis = a.clone().normalize().add(f.clone().normalize());
    B.tube([[A(-0.13), a, n, 0.04, 0.04, { chest: 0.6, [u]: 0.4 }, paint], [A(-0.02), a, n, 0.07, 0.068, { chest: 0.45, [u]: 0.55 }, paint], [A(0.18), a, n, 0.07, 0.066, { [u]: 1 }, paint], [A(0.3), a, n, 0.064, 0.061, { [u]: 1 }, paint], [A(0.32), a, n, 0.063, 0.06, { [u]: 1 }, suit], [A(0.6), a, n, 0.055, 0.053, { [u]: 1 }, suit], [A(0.86), a, n, 0.051, 0.05, { [u]: 0.85, [w]: 0.15 }, suit],
      [E, bis, n, 0.05, 0.052, { [u]: 0.5, [w]: 0.5 }, suit], [F(0.14), f, n, 0.05, 0.05, { [u]: 0.12, [w]: 0.88 }, suit], [F(0.36), f, n, 0.047, 0.046, { [w]: 1 }, suit], [F(0.56), f, n, 0.04, 0.039, { [w]: 1 }, suit], [F(0.57), f, n, 0.048, 0.045, { [w]: 1 }, glove], [F(0.74), f, n, 0.038, 0.034, { [w]: 1 }, glove], [F(0.86), f, n, 0.044, 0.034, { [w]: 1 }, glove], [F(1.04), f, n, 0.046, 0.036, { [w]: 1 }, glove], [F(1.12), f, n, 0.03, 0.022, { [w]: 1 }, glove]]);
    // le dita attorno alla manopola
    B.tube([[G.clone().add(V(sd * 0.046, 0, 0.004)), X, Y, 0.03, 0.03, { fix: 1 }, glove], [G.clone().add(V(sd * 0.036, 0, 0.004)), X, Y, 0.036, 0.038, { fix: 1 }, glove], [G.clone().add(V(-sd * 0.036, 0, 0.004)), X, Y, 0.036, 0.038, { fix: 1 }, glove], [G.clone().add(V(-sd * 0.046, 0, 0.004)), X, Y, 0.03, 0.03, { fix: 1 }, glove]].sort((p, q) => p[0].x - q[0].x));
    const H = o['h' + s], K = o['k' + s], N = o['a' + s], t = K.clone().sub(H), c = N.clone().sub(K), m = t.clone().cross(c), th = 't' + s, ca = 'c' + s, TT = k => at(H, K, k), CC = k => at(K, N, k), b2 = t.clone().normalize().add(c.clone().normalize());
    B.tube([[TT(-0.16), t, m, 0.05, 0.05, { pelvis: 0.8, [th]: 0.2 }, suit], [TT(-0.04), t, m, 0.09, 0.088, { pelvis: 0.6, [th]: 0.4 }, suit], [TT(0.16), t, m, 0.092, 0.092, { pelvis: 0.15, [th]: 0.85 }, suit], [TT(0.45), t, m, 0.081, 0.082, { [th]: 1 }, suit], [TT(0.72), t, m, 0.068, 0.07, { [th]: 1 }, suit], [TT(0.9), t, m, 0.063, 0.066, { [th]: 0.85, [ca]: 0.15 }, suit], [TT(0.91), t, m, 0.064, 0.067, { [th]: 0.83, [ca]: 0.17 }, dark],
      [K, b2, m, 0.063, 0.066, { [th]: 0.5, [ca]: 0.5 }, dark], [CC(0.12), c, m, 0.062, 0.062, { [th]: 0.12, [ca]: 0.88 }, dark], [CC(0.13), c, m, 0.061, 0.061, { [ca]: 1 }, suit], [CC(0.3), c, m, 0.059, 0.062, { [ca]: 1 }, suit], [CC(0.48), c, m, 0.053, 0.056, { [ca]: 1 }, suit], [CC(0.49), c, m, 0.058, 0.061, { [ca]: 1 }, glove], [CC(0.8), c, m, 0.046, 0.05, { [ca]: 0.8, fix: 0.2 }, glove], [CC(1), c, m, 0.043, 0.05, { [ca]: 0.4, fix: 0.6 }, glove], [CC(1.1), c, m, 0.03, 0.035, { [ca]: 0.3, fix: 0.7 }, glove]]);
    // stivale sulla pedana: dal tallone alla punta
    const fz = V(0, -0.1, -1), ft = (d, h) => V(N.x, N.y - 0.055 + h, N.z - d); B.tube([[ft(-0.075, 0.0), fz, X, 0.022, 0.024, { fix: 1 }, glove, 2.6], [ft(-0.055, 0.0), fz, X, 0.037, 0.044, { fix: 1 }, glove, 2.6], [ft(0.03, 0.004), fz, X, 0.041, 0.052, { fix: 1 }, glove, 2.6], [ft(0.1, -0.012), fz, X, 0.046, 0.037, { fix: 1 }, glove, 2.6], [ft(0.16, -0.02), fz, X, 0.045, 0.029, { fix: 1 }, glove, 2.6], [ft(0.205, -0.024), fz, X, 0.03, 0.02, { fix: 1 }, glove, 2.6]]);
  }
  return B.geometry();
}
// Casco integrale a fette, centro nella testa: [alto, mezza larghezza, davanti, dietro]
const SHELL = [[-0.128, 0.08, 0.098, 0.07], [-0.118, 0.1, 0.143, 0.094], [-0.09, 0.114, 0.166, 0.116], [-0.05, 0.123, 0.168, 0.134], [0, 0.128, 0.155, 0.147], [0.045, 0.125, 0.143, 0.149], [0.085, 0.11, 0.119, 0.134], [0.114, 0.081, 0.084, 0.1], [0.131, 0.043, 0.044, 0.055], [0.137, 0.004, 0.004, 0.005]];
function helmet(C) {
  const pos = [], col = [], ix = [], size = y => { let k = 0; while (k < SHELL.length - 2 && SHELL[k + 1][0] < y) k++; const a = SHELL[k], b = SHELL[k + 1], f = (y - a[0]) / (b[0] - a[0]); return [1, 2, 3].map(i => a[i] + (b[i] - a[i]) * f); };
  const pt = (y, t, e = 0) => { const [w, f, b] = size(y), c = Math.cos(t); return [Math.sin(t) * (w + e), y, -c * ((c > 0 ? f : b) + e)]; };
  const patch = (ys, ts, e, c, close) => { const q = pos.length / 3; for (const y of ys) for (const t of ts) { pos.push(...pt(y, t, e)); col.push(c.r, c.g, c.b); } for (let i = 0; i < ys.length - 1; i++) for (let j = 0; j < ts.length - (close ? 0 : 1); j++) { const a = q + i * ts.length + j, b = q + i * ts.length + (j + 1) % ts.length; ix.push(a, a + ts.length, b, b, a + ts.length, b + ts.length); } };
  const list = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
  const ys = []; SHELL.forEach((s, i) => { ys.push(s[0]); if (i && i < SHELL.length - 1) ys.push((s[0] + SHELL[i + 1][0]) / 2); }); patch(ys, list(0, 2 * Math.PI, 30).slice(0, 30), 0, C.shell, true);
  patch(list(-0.046, 0.058, 6), list(-1.28, 1.28, 18), 0.003, C.visor, false);                         // visiera
  for (const s of [0, Math.PI]) patch(s ? list(-0.09, 0.133, 14) : list(0.066, 0.133, 6), [s - 0.17, s, s + 0.17], 0.003, C.paint, false);     // riga del colore della moto, da davanti a dietro
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}

// C: colori { suit, dark, paint, glove, shell, visor }; mat, edge: materiali del corpo e del contorno (js/bike3d.js); hump: gobba della tuta
export function makeRider(R, C, mat, edge, { hump = false, shadow = true } = {}) {
  const root = new T.Group(), bones = BONES.map(() => new T.Bone()), M = bones.map(b => b.matrixWorld), rest = frames(posture(R), BONES.map(() => new T.Matrix4())), skel = new T.Skeleton(bones, rest.map(m => m.clone().invert())), geo = bodyGeometry(R, C, hump), head = new T.Group(), hg = helmet(C);
  for (const m of [mat, edge]) { const o = new T.SkinnedMesh(geo, m); o.bindMode = 'detached'; o.bind(skel, new T.Matrix4()); o.frustumCulled = false; o.castShadow = shadow && m === mat; o.receiveShadow = o.castShadow; root.add(o); const h = new T.Mesh(hg, m); h.castShadow = shadow && m === mat; head.add(h); }
  root.add(head);
  const pose = (cm, lean, look = 0) => {
    const o = posture(R, cm / 100, lean); frames(o, M); head.position.copy(o.head); head.rotation.set(-0.04, -look, lean * RAD * 0.5 - (o.head.x - o.hip.x) * 0.3, 'ZYX');
  };
  pose(0, 0); return { root, head, pose };
}
