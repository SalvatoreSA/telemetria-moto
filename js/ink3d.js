// La mano che disegna il replay 3D: solidi a sezioni su carta, come una tavola d'officina. Superfici chiare, contorno esterno più grosso, spigoli
// sottili e una linea di sezione ogni 10 centimetri: sono le curve di livello della moto e del pilota, e danno la misura come quelle del
// terreno. Lo spessore dei tratti è in punti dello schermo, uguale a ogni distanza.
import * as T from '../vendor/three.module.min.js';

// uEdge: quanti metri è largo un punto dello schermo alla distanza della moto; uPx: quanti punti veri fa un punto dello schermo
export const uEdge = { value: 0.004 }, uPx = { value: 1 };
export const V = (x, y, z) => new T.Vector3(x, y, z), P = ([f, u, r = 0]) => V(r, u, -f);
const near = (a, b) => a.distanceToSquared(b) < 1e-12;

// Superficie, contorno sottile, contorno esterno e spigoli: quattro materiali per tutta una moto. Il contorno esterno si disegna prima delle
// superfici e senza profondità: resta solo dove dietro non c'è altro della stessa moto (ordine in `lay`). outer: il suo colore, che sulla carta nera
// è chiaro mentre i tratti sulle superfici restano neri.
export function inks(ink = '#111214', { section = 0.42, edge = 0.62, outer = ink } = {}) {
  const c = new T.Color(ink), all = [];
  const face = new T.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  face.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uPx, uInk: { value: c } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aRule; varying vec2 vRule;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRule = aRule;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vRule; uniform float uPx; uniform vec3 uInk;
float ruled(float x, float w) { float f = fwidth(x); return (1.0 - smoothstep(w - 0.5, w + 0.5, abs(fract(x - 0.5) - 0.5) / max(f, 1e-5))) * smoothstep(2e-4, 1e-3, f) * (1.0 - smoothstep(0.16, 0.36, f)); }`)
      .replace('#include <opaque_fragment>', `outgoingLight = mix(outgoingLight, uInk, max(ruled(vRule.x, 0.5 * uPx) * ${section.toFixed(2)}, ruled(vRule.y, 0.62 * uPx) * 0.8));\n#include <opaque_fragment>`);
  };
  face.customProgramCacheKey = () => 'tavola' + section;
  const hull = (px, o) => {
    const m = new T.MeshBasicMaterial({ color: ink, side: T.BackSide, ...o });
    m.onBeforeCompile = s => { s.uniforms.uEdge = uEdge; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aHull; uniform float uEdge;').replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed += aHull * uEdge * ${px.toFixed(2)};`); };
    m.customProgramCacheKey = () => 'contorno' + px; return m;
  };
  const thin = hull(0.55), out = hull(1.35, { depthWrite: false, color: outer }), line = new T.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: edge });
  all.push(face, thin, out, line);
  return { face, thin, out, line, ink: c, dispose() { for (const m of all) m.dispose(); }, fade(k) { for (const m of all) { m.transparent = m === line || k < 1; m.opacity = (m === line ? edge : 1) * k; } } };
}

// I pezzi di un gruppo che si muove insieme: diventano un oggetto solo, con le sue linee
export class Sheet {
  constructor() { Object.assign(this, { p: [], n: [], c: [], r: [], ix: [], sp: [], sc: [] }); }
  put(p, n, c, a = 0.5, b = 0.5) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.c.push(c.r, c.g, c.b); this.r.push(a, b); return this.p.length / 3 - 1; }
  // spigolo a inchiostro, e segno chiaro sulle parti scure
  line(...pts) { return this.mark(pts, 0); }
  pale(...pts) { return this.mark(pts, 1); }
  mark(pts, light) { for (let i = 1; i < pts.length; i++) { this.sp.push(pts[i - 1].x, pts[i - 1].y, pts[i - 1].z, pts[i].x, pts[i].y, pts[i].z); this.sc.push(light, light); } return this; }
  // Maglia di anelli rows[i][j] (due righe uguali di fila = spigolo vivo). rule(i, j): [misura lungo il pezzo in decimetri, linea marcata];
  // edges: righe da ripassare; loop: anche l'ultima riga si chiude sulla prima (gomme, dischi)
  grid(rows, color, { caps = true, loop = false, rule = null, edges = [] } = {}) {
    if (loop) rows = [...rows, rows[0]];
    const ni = rows.length, nj = rows[0].length, nor = [], a = V(), b = V(), d = V(), tri = [], q = this.p.length / 3; let vol = 0;
    const o = V(); for (const r of rows) for (const v of r) o.addScaledVector(v, 1 / (ni * nj));
    for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) {
      let u = rows[i - 1]?.[j] ?? (loop ? rows[ni - 2][j] : null), w = rows[i + 1]?.[j] ?? (loop ? rows[1][j] : null); const v = rows[i][j];
      if (!u || near(u, v)) u = v; if (!w || near(w, v)) w = v; a.copy(w).sub(u);
      b.copy(rows[i][(j + 1) % nj]).sub(rows[i][(j + nj - 1) % nj]); if (b.lengthSq() < 1e-10) { const k = i ? i - 1 : 1; b.copy(rows[k][(j + 1) % nj]).sub(rows[k][(j + nj - 1) % nj]); }
      nor.push(d.crossVectors(a, b).normalize().clone());
    }
    for (let i = 1; i < ni; i++) { if (near(rows[i][0], rows[i - 1][0]) && near(rows[i][1], rows[i - 1][1])) continue; for (let j = 0; j < nj; j++) { const k = (j + 1) % nj, A = (i - 1) * nj + j, B = (i - 1) * nj + k, C = i * nj + j, D = i * nj + k; tri.push(A, C, B, B, C, D); } }
    const at = k => rows[Math.floor(k / nj)][k % nj]; for (let t = 0; t < tri.length; t += 3) { a.copy(at(tri[t])).sub(o); b.copy(at(tri[t + 1])).sub(o); d.copy(at(tri[t + 2])).sub(o); vol += a.cross(b).dot(d); }
    const s = vol < 0 ? -1 : 1; for (let t = 0; t < tri.length; t += 3) this.ix.push(q + tri[t], q + tri[t + (s < 0 ? 2 : 1)], q + tri[t + (s < 0 ? 1 : 2)]);
    for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) { const [x, y] = rule ? rule(i, j) : [0.5, 0.5]; const n = nor[i * nj + j]; this.put(rows[i][j], n.multiplyScalar(s), color.isColor ? color : color(i, j), x, y); }
    if (caps && !loop) for (const i of [0, ni - 1]) {
      const m = V(); for (const v of rows[i]) m.addScaledVector(v, 1 / nj); if (rows[i].every(v => v.distanceTo(m) < 1e-4)) continue;
      const n = V(); for (let j = 0; j < nj; j++) n.add(a.copy(rows[i][j]).sub(m).cross(b.copy(rows[i][(j + 1) % nj]).sub(m))); n.normalize(); const out = d.copy(m).sub(o).dot(n) < 0 ? -1 : 1; n.multiplyScalar(out);
      const c = color.isColor ? color : color(i, 0), k0 = this.put(m, n, c), k = rows[i].map(v => this.put(v, n, c)); for (let j = 0; j < nj; j++) this.ix.push(k0, k[out > 0 ? j : (j + 1) % nj], k[out > 0 ? (j + 1) % nj : j]);
    }
    for (const i of edges) this.line(...rows[i], rows[i][0]);
    return this;
  }
  // Tubo lungo una linea morbida per i punti dati; r: raggio, o uno per punto; flat: [mezza larghezza, mezza altezza] rispetto al raggio
  tube(pts, r, color, { n = 8, step = 0.04, soft = true, caps = true, rule = true, edges = false, k = [1, 1] } = {}) {
    const R = Array.isArray(r) ? r : pts.map(() => r), curve = soft && pts.length > 2 ? new T.CatmullRomCurve3(pts, false, 'centripetal') : null, rows = [], len = []; let L = 0;
    const C = []; if (curve) { const m = Math.max(pts.length * 2, Math.ceil(curve.getLength() / step)); for (let i = 0; i <= m; i++) { const u = i / m * (pts.length - 1), a = Math.min(pts.length - 2, Math.floor(u)); C.push([curve.getPoint(i / m), R[a] + (R[a + 1] - R[a]) * (u - a)]); } } else pts.forEach((p, i) => C.push([p, R[i]]));
    let x = null; for (let i = 0; i < C.length; i++) {
      const t = C[Math.min(C.length - 1, i + 1)][0].clone().sub(C[Math.max(0, i - 1)][0]).normalize(); if (!x) x = Math.abs(t.x) > 0.9 ? V(0, 1, 0) : V(1, 0, 0); x = x.clone().addScaledVector(t, -x.dot(t)).normalize(); const y = t.clone().cross(x);
      if (i) L += C[i][0].distanceTo(C[i - 1][0]); len.push(L); rows.push(Array.from({ length: n }, (_, j) => { const a = j / n * 2 * Math.PI; return C[i][0].clone().addScaledVector(x, Math.cos(a) * C[i][1] * k[0]).addScaledVector(y, Math.sin(a) * C[i][1] * k[1]); }));
    }
    return this.grid(rows, color, { caps, rule: rule ? i => [len[i] * 10 + 0.5, 0.5] : null, edges: edges ? [0, rows.length - 1] : [] });
  }
  // Solido di rotazione attorno all'asse di traverso (ruote, dischi, coperchi): prof = [[di lato, raggio]…], c = centro
  lathe(prof, color, { c = V(), n = 48, loop = false, edges = [], rule = null, caps = true } = {}) {
    return this.grid(prof.map(([x, r]) => Array.from({ length: n }, (_, j) => { const a = j / n * 2 * Math.PI; return V(c.x + x, c.y + Math.cos(a) * r, c.z + Math.sin(a) * r); })), color, { loop, edges, rule, caps });
  }
  // Trave a sezione rettangolare fra a e b: s0 e s1 = [larghezza lungo side, altezza] ai due capi
  beam(a, b, s0, s1, color, side = V(1, 0, 0), { lines = true } = {}) {
    const t = b.clone().sub(a).normalize(), x = side.clone().addScaledVector(t, -side.dot(t)).normalize(), y = t.clone().cross(x), at = (p, [w, h]) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => p.clone().addScaledVector(x, i * w / 2).addScaledVector(y, j * h / 2)), A = at(a, s0), B = at(b, s1), m = a.clone().add(b).multiplyScalar(0.5);
    const quad = (p, q, r, s) => this.poly([p, q, r, s], color, m); quad(...A); quad(...B); for (let i = 0; i < 4; i++) quad(A[i], A[(i + 1) % 4], B[(i + 1) % 4], B[i]);
    if (lines) { this.line(...A, A[0]); this.line(...B, B[0]); for (let i = 0; i < 4; i++) this.line(A[i], B[i]); } return this;
  }
  // faccia piana convessa, girata verso fuori rispetto al punto m
  poly(v, color, m) { const n = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize(), s = n.dot(v[0].clone().sub(m)) < 0; if (s) n.negate(); const k = v.map(p => this.put(p, n, color)); for (let i = 2; i < v.length; i++) this.ix.push(k[0], k[s ? i : i - 1], k[s ? i - 1 : i]); }
  // Piastra: profilo [avanti, alto] con spessore da r0 a r1 di lato
  plate(pts, r0, r1, color, { lines = true } = {}) {
    let A = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; A += p[0] * q[1] - q[0] * p[1]; }); if (A < 0) pts = [...pts].reverse();
    const n = pts.length, at = r => pts.map(([f, u]) => P([f, u, r])), L = at(r0), R = at(r1), tri = T.ShapeUtils.triangulateShape(pts.map(p => new T.Vector2(...p)), []);
    for (const [W, s] of [[L, r0 < r1 ? -1 : 1], [R, r0 < r1 ? 1 : -1]]) { const nn = V(s, 0, 0), k = W.map(p => this.put(p, nn, color)); for (const t of tri) { const [a, b, c] = t.map(i => W[i]), f = b.clone().sub(a).cross(c.clone().sub(a)).x * s > 0; this.ix.push(k[t[0]], k[t[f ? 1 : 2]], k[t[f ? 2 : 1]]); } }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, d = [pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]], nn = V(0, -d[0], -d[1]).normalize(), k = [L[i], L[j], R[j], R[i]].map(p => this.put(p, nn, color)), f = L[j].clone().sub(L[i]).cross(R[j].clone().sub(L[i])).dot(nn) > 0; this.ix.push(k[0], k[f ? 1 : 2], k[f ? 2 : 1], k[0], k[f ? 2 : 3], k[f ? 3 : 2]); }
    if (lines) { this.line(...L, L[0]); this.line(...R, R[0]); for (let i = 0; i < n; i++) { const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n], x = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]), l = Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1]); if (x < l * 0.92) this.line(L[i], R[i]); } }
    return this;
  }
  // Solido a sezioni da una sagoma di profilo (linea chiusa [avanti, alto]): a ogni passo l'altezza la dà la sagoma, la larghezza la pianta
  // plan(u) (u da 0 dietro a 1 davanti, per w); sec: [larghezza in basso, larghezza in alto, esponente sotto, esponente sopra]; x: spostato di lato
  loft(outline, w, color, { plan = () => 1, sec = [0.8, 0.7, 2.4, 2.4], x = 0, n = 20, step = 0.03, edges = [] } = {}) {
    const f0 = Math.min(...outline.map(p => p[0])), f1 = Math.max(...outline.map(p => p[0])), m = Math.max(6, Math.round((f1 - f0) / step)), rows = [], at = [];
    const cut = f => { let a = Infinity, b = -Infinity; outline.forEach((p, i) => { const q = outline[(i + 1) % outline.length]; if ((p[0] - f) * (q[0] - f) <= 0 && p[0] !== q[0]) { const u = p[1] + (q[1] - p[1]) * (f - p[0]) / (q[0] - p[0]); a = Math.min(a, u); b = Math.max(b, u); } }); return [a, b]; };
    for (let i = 0; i <= m; i++) {
      const u = i / m, f = f0 + (f1 - f0) * Math.min(1 - 2e-3, Math.max(2e-3, u)), [a, b] = cut(f), h = (b - a) / 2, y = (a + b) / 2, W = w / 2 * plan(u); at.push(f);
      rows.push(Array.from({ length: n }, (_, j) => { const t = j / n * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t), e = 2 / (s > 0 ? sec[3] : sec[2]), k = s > 0 ? 1 + (sec[1] - 1) * s * s : 1 + (sec[0] - 1) * s * s; return P([f, y + h * Math.sign(s) * Math.abs(s) ** e, x + W * k * Math.sign(c) * Math.abs(c) ** e]); }));
    }
    this.grid(rows, color, { rule: i => [at[i] * 10 + 0.5, 0.5], edges });
    // di quanto sporge in avanti la superficie nel punto [di lato, alto]: ci si appoggiano fari e prese d'aria
    return (rx, u) => {
      const wide = f => { const [a, b] = cut(f), h = (b - a) / 2, v = (u - (a + b) / 2) / h; if (!(h > 0) || Math.abs(v) >= 1) return -1; const e = v > 0 ? sec[3] : sec[2], q = Math.abs(v) ** e; return w / 2 * plan((f - f0) / (f1 - f0)) * (1 + ((v > 0 ? sec[1] : sec[0]) - 1) * q) * (1 - q) ** (1 / e); };
      const d = Math.abs(rx - x); let f = f1 - 1e-3; while (f > f0 && wide(f) < d) f -= 0.004; return f;
    };
  }
  // gli oggetti da mettere nella scena; order: chi sta più lontano si disegna prima
  meshes(M, { shadow = true } = {}) {
    const g = new T.BufferGeometry(), F = (a, k) => new T.Float32BufferAttribute(a, k); g.setAttribute('position', F(this.p, 3)); g.setAttribute('normal', F(this.n, 3)); g.setAttribute('color', F(this.c, 3)); g.setAttribute('aRule', F(this.r, 2)); g.setIndex(this.ix); hullNormals(g);
    return [...(this.ix.length ? draw(g, M, shadow) : []), ...this.lines(M)];
  }
  lines(M) {
    const F = (a, k) => new T.Float32BufferAttribute(a, k), out = []; if (this.sp.length) { const l = new T.BufferGeometry(), light = new T.Color('#c9cac6'); l.setAttribute('position', F(this.sp, 3)); l.setAttribute('color', F(this.sc.flatMap(k => { const c = k ? light : M.ink; return [c.r, c.g, c.b]; }), 3)); const o = new T.LineSegments(l, M.line); o.userData.lay = 1; out.push(o); } return out;
  }
}
// Per il contorno: una normale sola per ogni punto, anche sugli spigoli vivi, se no agli angoli il filo si interrompe
export function hullNormals(g) {
  const p = g.attributes.position.array, n = g.attributes.normal.array, at = new Map(), out = new Float32Array(p.length), key = i => `${Math.round(p[i] * 5e3)},${Math.round(p[i + 1] * 5e3)},${Math.round(p[i + 2] * 5e3)}`;
  for (let i = 0; i < p.length; i += 3) { const k = key(i), s = at.get(k); if (s) { if (s.d.every(q => q[0] * n[i] + q[1] * n[i + 1] + q[2] * n[i + 2] < 0.98)) { s.d.push([n[i], n[i + 1], n[i + 2]]); s.v[0] += n[i]; s.v[1] += n[i + 1]; s.v[2] += n[i + 2]; } } else at.set(k, { v: [n[i], n[i + 1], n[i + 2]], d: [[n[i], n[i + 1], n[i + 2]]] }); }
  for (let i = 0; i < p.length; i += 3) { const { v } = at.get(key(i)), l = Math.hypot(...v) || 1; out.set([v[0] / l, v[1] / l, v[2] / l], i); }
  g.setAttribute('aHull', new T.BufferAttribute(out, 3));
}
// superficie, contorno sottile e contorno esterno dello stesso pezzo; Mesh: anche SkinnedMesh
export function draw(g, M, shadow, Mesh = T.Mesh) {
  return [[M.out, 0], [M.face, 1], [M.thin, 1]].map(([m, lay]) => { const o = new Mesh(g, m); o.userData.lay = lay; o.castShadow = shadow && m === M.face; o.receiveShadow = o.castShadow; return o; });
}
// ordine di disegno di una moto intera: prima il suo contorno esterno, poi le superfici; k cresce avvicinandosi a chi guarda
export const lay = (root, k) => root.traverse(o => { if (o.userData.lay != null) o.renderOrder = 1 + k * 2 + o.userData.lay; });
