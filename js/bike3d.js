// Moto e pilota del replay 3D, costruiti dalle stesse sagome dell'icona del garage (js/bikes.js): un modello
// per tipo, col colore scelto. Forme generiche, nessuna marca. Davanti = −z, terra = 0, metri veri.
// Disegnati come una tavola tecnica: tre toni piatti e il contorno a inchiostro, sulla stessa carta delle pagine.
// root: posizione e direzione; tilt: piega attorno al punto d'appoggio; sprung: beccheggio sulle sospensioni;
// rider: il corpo snodato (js/rider3d.js). ghost: colore unico e trasparente, per la moto affiancata.
import * as T from '../vendor/three.module.min.js';
import { BIKES, lookOf, soft } from './bikes.js';
import { makeRider } from './rider3d.js';

const P = ([f, u, r = 0]) => new T.Vector3(r, u, -f), RAD = Math.PI / 180;
const pale = c => { const k = new T.Color(c); return k.r + k.g + k.b > 1.35; };

// Unisce più geometrie in una (posizioni, normali e un colore per ognuna)
function mergeGeo(list) {
  let n = 0; for (const [g] of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
  for (const [g, c] of list) { const L = g.attributes.position.array.length; pos.set(g.attributes.position.array, o); nor.set(g.attributes.normal.array, o); for (let i = 0; i < L; i += 3) col.set([c.r, c.g, c.b], o + i); o += L; g.dispose(); }
  const out = new T.BufferGeometry(); out.setAttribute('position', new T.BufferAttribute(pos, 3)); out.setAttribute('normal', new T.BufferAttribute(nor, 3)); out.setAttribute('color', new T.BufferAttribute(col, 3));
  return out;
}
// Normali morbide dove le facce fanno un angolo piccolo, spigolo vivo dove è grande
function crease(g, deg = 38) {
  const p = g.attributes.position.array, n = p.length / 9, F = [], at = new Map(), lim = Math.cos(deg * Math.PI / 180), a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), nor = new Float32Array(p.length);
  const key = i => `${Math.round(p[i] * 2e4)},${Math.round(p[i + 1] * 2e4)},${Math.round(p[i + 2] * 2e4)}`;
  for (let t = 0; t < n; t++) { a.fromArray(p, t * 9); b.fromArray(p, t * 9 + 3).sub(a); c.fromArray(p, t * 9 + 6).sub(a); const m = b.cross(c).clone(), l = m.length(); F.push([m, l ? m.clone().divideScalar(l) : m]); for (let v = 0; v < 3; v++) { const k = key(t * 9 + v * 3); if (!at.has(k)) at.set(k, []); at.get(k).push(t); } }
  for (let t = 0; t < n; t++) for (let v = 0; v < 3; v++) { a.set(0, 0, 0); for (const q of at.get(key(t * 9 + v * 3))) if (F[q][1].dot(F[t][1]) > lim) a.add(F[q][0]); a.normalize(); nor.set([a.x, a.y, a.z], t * 9 + v * 3); }
  g.setAttribute('normal', new T.BufferAttribute(nor, 3)); return g;
}

// Toni della tavola: luce, mezza luce e ombra, senza sfumature
let steps = null;
const tones = () => steps ||= Object.assign(new T.DataTexture(new Uint8Array([150, 205, 255]), 3, 1, T.RedFormat), { minFilter: T.NearestFilter, magFilter: T.NearestFilter, needsUpdate: true });
// Contorno a inchiostro: la stessa forma un filo più grande, vista da dietro. uEdge (metri) segue la distanza, così sullo schermo il filo è sempre lo stesso
export const uEdge = { value: 0.008 };
const inked = (color, o = {}) => { const m = new T.MeshBasicMaterial({ color, side: T.BackSide, ...o }); m.onBeforeCompile = s => { s.uniforms.uEdge = uEdge; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uEdge;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(normal) * uEdge;'); }; m.customProgramCacheKey = () => 'inchiostro'; return m; };

export function makeBike(look, { ghost = null } = {}) {
  const { kind, color } = lookOf(look), B = BIKES[kind], root = new T.Group(), tilt = new T.Group(), sprung = new T.Group();
  root.add(tilt); tilt.add(sprung);
  const light = pale(color), G = ghost && new T.Color(ghost), C = {}, tone = { paint: color, trim: light ? '#3a3e45' : '#f4f4f1', dark: '#3b3f46', seat: '#2a2d32', metal: '#a9aeb6', tyre: '#2b2d31', rim: B.wire ? '#b4b9c1' : '#5b6069', lamp: '#fff6d8', suit: '#4a4f58', glove: '#26292e', shell: light ? color : '#f7f7f4', visor: '#23262b' };
  for (const k in tone) { C[k] = new T.Color(tone[k]); if (G) C[k].lerp(new T.Color('#ffffff'), 0.35).lerp(G, 0.6); }
  // tinta e contorno: due materiali per tutta la moto. La moto affiancata è trasparente: prima si scrive la profondità, se no si vedrebbe attraverso i suoi pezzi
  const mat = new T.MeshToonMaterial({ vertexColors: true, gradientMap: tones(), ...(G ? { transparent: true, opacity: 0.6 } : {}) }), edge = inked(G || '#111214', G ? { transparent: true, opacity: 0.9 } : {}), stop = ghost ? null : new T.MeshBasicMaterial({ color: '#7a1d24' });
  // i pezzi dello stesso gruppo diventano un oggetto solo: poche chiamate di disegno
  const bags = new Map(), put = (g, m, to = sprung) => { if (g.index) { const q = g.toNonIndexed(); g.dispose(); g = q; } if (!bags.has(to)) bags.set(to, []); bags.get(to).push([g, C[m]]); return g; };
  const flush = () => { for (const [to, list] of bags) { const g = mergeGeo(list); for (const m of [mat, edge]) { const o = new T.Mesh(g, m); o.castShadow = o.receiveShadow = !ghost && m === mat; to.add(o); } } bags.clear(); };
  // sagoma di profilo larga w, coi bordi arrotondati quanto lo spessore permette; x: spostata di lato (borse)
  const plate = (pts, w, m, { round = false, x = 0, to = sprung } = {}) => {
    const s = new T.Shape(); if (round) { const [a, ...r] = soft(pts); s.moveTo(...a); for (const q of r) s.bezierCurveTo(...q); } else { s.moveTo(...pts[0]); for (const q of pts.slice(1)) s.lineTo(...q); } s.closePath();
    let A = 0, L = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; A += p[0] * q[1] - q[0] * p[1]; L += Math.hypot(q[0] - p[0], q[1] - p[1]); });
    const fat = Math.abs(A) / L, b = Math.min(round ? 0.06 : 0.04, fat * 0.62), d = Math.min(w * 0.42, b * (round ? 1.8 : 1.3));
    const g = new T.ExtrudeGeometry(s, { depth: w - 2 * d, bevelEnabled: true, bevelSize: b, bevelOffset: -b, bevelThickness: d, bevelSegments: 4, curveSegments: 5 });
    g.translate(0, 0, -(w - 2 * d) / 2 + x); g.rotateY(Math.PI / 2); g.deleteAttribute('uv');
    return put(crease(g.index ? g.toNonIndexed() : g), m, to);
  };
  // tubo fra due punti [avanti, alto, destra]; k schiaccia la sezione
  const rod = (a, b, r, m, to = sprung, k = null) => {
    const A = P(a), C = P(b), d = C.clone().sub(A), g = new T.CapsuleGeometry(r, d.length(), 5, 12); g.deleteAttribute('uv'); if (k) g.scale(...k);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.clone().normalize())); g.translate(...A.addScaledVector(d, 0.5).toArray());
    return put(g, m, to);
  };
  const ball = (c, r, m, to = sprung, k = [1, 1, 1], cut = null) => { const g = cut ? new T.SphereGeometry(r, 22, 12, ...cut) : new T.SphereGeometry(r, 22, 16); g.deleteAttribute('uv'); g.scale(...k); g.translate(...P(c).toArray()); return put(g, m, to); };

  // ---------------------------------------------------------------- ruote e ciclistica
  const wheels = [B.front, B.rear].map(([f, r, t], back) => {
    const g = new T.Group(); g.position.copy(P([f, r])); tilt.add(g); const w = back ? 1.18 : 1, R = r - t;
    const tyre = new T.TorusGeometry(R, t, 14, 44); tyre.scale(1, 1, w); tyre.rotateY(Math.PI / 2); tyre.deleteAttribute('uv'); put(tyre, 'tyre', g);
    const q = R - t * 0.62; for (const x of [-0.55, 0.55]) { const o = new T.TorusGeometry(q, 0.011, 6, 40); o.rotateY(Math.PI / 2); o.translate(x * t * w, 0, 0); o.deleteAttribute('uv'); put(o, 'rim', g); }
    { const o = new T.CylinderGeometry(q, q, t * 1.1 * w, 36, 1, true); o.rotateZ(Math.PI / 2); o.deleteAttribute('uv'); put(o, 'rim', g); }
    if (B.wire) for (let k = 0; k < 28; k++) { const a = k * Math.PI / 14, s = k % 2 ? 1 : -1, d = new T.Vector3(-s * t * 0.7, Math.cos(a) * q, Math.sin(a) * q).sub(new T.Vector3(s * 0.035, Math.cos(a + 0.5 * s) * 0.03, Math.sin(a + 0.5 * s) * 0.03)), o = new T.CylinderGeometry(0.003, 0.003, d.length(), 4); o.deleteAttribute('uv'); o.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.clone().normalize())); o.translate(s * 0.035 + d.x / 2, Math.cos(a + 0.5 * s) * 0.03 + d.y / 2, Math.sin(a + 0.5 * s) * 0.03 + d.z / 2); put(o, 'metal', g); }
    else for (let k = 0; k < 5; k++) for (const s of [-1, 1]) { const o = new T.BoxGeometry(0.022, q - 0.02, 0.026); o.deleteAttribute('uv'); o.translate(s * 0.018, (q + 0.02) / 2, 0); o.rotateX(k * Math.PI * 0.4 + s * 0.13); put(o, 'rim', g); }
    { const o = new T.CylinderGeometry(0.036, 0.036, t * 1.9, 14); o.rotateZ(Math.PI / 2); o.deleteAttribute('uv'); put(o, 'metal', g); }
    const discs = back || /classic|motard|scooter/.test(kind) ? [t + 0.012] : [-t - 0.012, t + 0.012]; for (const x of discs) { const o = new T.TorusGeometry(back ? 0.08 : 0.115, back ? 0.02 : 0.026, 5, 34); o.scale(1, 1, 0.14); o.rotateY(Math.PI / 2); o.translate(x, 0, 0); o.deleteAttribute('uv'); put(o, 'metal', g); }
    return g;
  });
  const [ff, fr, ft] = B.front, [rf, rr, rt] = B.rear;
  for (const s of [-1, 1]) {
    const x = s * (ft + 0.045); rod([ff, fr, x], [ff + (B.fork[0] - ff) * 0.45, fr + (B.fork[1] - fr) * 0.45, x], 0.028, 'dark', tilt); rod([ff, fr, x], [B.fork[0], B.fork[1], x], 0.02, 'metal', tilt);
    rod([rf, rr, s * (rt + 0.035)], [B.pivot[0], B.pivot[1], s * (rt + 0.03)], 0.027, 'dark', tilt);
    if (B.shocks) rod([...B.shocks[0], s * (rt + 0.05)], [...B.shocks[1], s * (rt + 0.05)], 0.024, 'metal', tilt);
    // manubrio, manopole, specchi, paramani
    const [bf, bh, bw] = B.bar; rod([B.fork[0] - 0.02, B.fork[1] + 0.02, s * 0.05], [bf + 0.03, bh, s * bw * 0.6], 0.013, 'dark'); rod([bf + 0.03, bh, s * bw * 0.6], [bf - 0.02, bh, s * bw], 0.014, 'dark'); rod([bf, bh, s * bw * 0.72], [bf - 0.03, bh, s * (bw + 0.02)], 0.019, 'seat');
    if (kind !== 'motard') { const sp = kind === 'sport', m = sp ? [bf + 0.3, bh + 0.14, s * 0.27] : [bf + 0.04, bh + 0.17, s * (bw * 0.86)]; rod(sp ? [bf + 0.24, bh + 0.04, s * 0.14] : [bf + 0.04, bh, s * bw * 0.62], m, 0.007, 'dark'); ball(m, 0.05, 'dark', sprung, [1.25, 0.72, 0.34]); }
    if (B.guards) plate([[bf + 0.02, bh - 0.05], [bf + 0.09, bh - 0.06], [bf + 0.12, bh + 0.03], [bf + 0.06, bh + 0.05]], 0.16, 'paint', { x: s * (bw - 0.06) });
  }
  // ---------------------------------------------------------------- carrozzeria
  for (const [m, w, pts, round, dist] of B.parts) for (const x of dist ? [-dist, dist] : [0]) plate(pts, w, m, { round: !!round, x });
  { const [a, b, r] = B.exhaust, S = kind === 'sport' || kind === 'cruiser' || kind === 'classic' ? [1, kind === 'cruiser' ? 1 : -1] : [1]; for (const s of new Set(S)) { rod([a[0], a[1], a[2] * s], [a[0] + (b[0] - a[0]) * 0.35, a[1] + (b[1] - a[1]) * 0.35, (a[2] + (b[2] - a[2]) * 0.35) * s], r * 0.62, 'metal'); rod([a[0] + (b[0] - a[0]) * 0.4, a[1] + (b[1] - a[1]) * 0.4, (a[2] + (b[2] - a[2]) * 0.4) * s], [b[0], b[1], b[2] * s], r, 'metal'); } rod([0.3, 0.42, 0.06], [a[0], a[1], a[2] * 0.9], r * 0.55, 'metal'); }
  if (B.lamp) { const [f, h, r] = B.lamp; ball([f - 0.03, h], r, 'dark', sprung, [1, 1, 0.8]); const g = new T.SphereGeometry(r * 0.93, 22, 8, 0, Math.PI * 2, 0, 1.1); g.deleteAttribute('uv'); g.scale(1, 0.5, 1); g.rotateX(-Math.PI / 2); g.translate(...P([f + r * 0.16, h]).toArray()); put(g, 'lamp'); }
  // fanalino in fondo alla coda: si accende quando i dati dicono che si frena
  let end = [9, 0], tail = null; for (const [m, , pts, , pair] of B.parts) if (!pair && (m === 'paint' || m === 'seat')) for (const p of pts) if (p[1] > 0.66 && p[0] < end[0]) { end = p; tail = pts; }
  { const g = new T.BoxGeometry(0.13, 0.035, 0.03); g.deleteAttribute('uv'); g.translate(...P([end[0] - 0.005, end[1] - 0.025]).toArray()); if (stop) sprung.add(new T.Mesh(g, stop)); else put(g, 'dark'); }
  // targa e portatarga
  if (kind !== 'cruiser' && kind !== 'classic') { const x = end[0] + 0.2, y = Math.min(...tail.map((a, i) => { const b = tail[(i + 1) % tail.length]; return (a[0] - x) * (b[0] - x) < 0 ? a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]) : 9; })); rod([x, y + 0.03], [rf - 0.33, 0.67], 0.016, 'dark'); } { const g = new T.BoxGeometry(0.17, 0.12, 0.006); g.deleteAttribute('uv'); g.rotateX(-0.35); g.translate(...P([rf - 0.34, 0.63]).toArray()); put(g, 'trim'); }
  // plexi curvo: più arretrato ai lati
  let screen = null;
  if (B.screen && !ghost) {
    const [a, b, w] = B.screen, n = 8, v = [], ix = []; for (let i = 0; i <= 5; i++) for (let j = 0; j <= n; j++) { const u = i / 5, s = j / n * 2 - 1, k = 1 - 0.25 * u * u; v.push(s * w / 2 * k * 1.1, a[1] + (b[1] - a[1]) * u, -(a[0] + (b[0] - a[0]) * u) + 0.13 * s * s + 0.03 * Math.sin(u * 3)); if (i < 5 && j < n) { const q = i * (n + 1) + j; ix.push(q, q + 1, q + n + 1, q + 1, q + n + 2, q + n + 1); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.setIndex(ix); g.computeVertexNormals(); screen = new T.Mesh(g, new T.MeshBasicMaterial({ color: '#7f95a8', transparent: true, opacity: 0.34, side: T.DoubleSide, depthWrite: false })); sprung.add(screen);
  }
  // strumento sul manubrio: quello che si vede dal casco
  const [bf, bh] = B.bar, dash = new T.Vector3(0, bh + 0.07, -(bf + 0.13)); { const g = new T.BoxGeometry(0.19, 0.11, 0.02); g.deleteAttribute('uv'); g.rotateX(-0.65); g.translate(...dash.toArray()); put(g, 'dark'); }

  flush();
  const rider = makeRider(B.rider, C, mat, edge, { hump: kind === 'sport', shadow: !ghost }); sprung.add(rider.root);
  // ombra di contatto: una macchia morbida dove le gomme toccano, che c'è anche quando il telefono spegne le ombre vere
  let touch = null;
  if (!ghost) {
    const N = 32, px = new Uint8Array(N * N * 4); for (let i = 0; i < N * N; i++) { const x = (i % N + 0.5) / N * 2 - 1, y = (Math.floor(i / N) + 0.5) / N * 2 - 1, d = Math.max(0, 1 - Math.hypot(x, y)); px[i * 4 + 3] = 255 * Math.min(1, d * d * 1.7); }
    const map = new T.DataTexture(px, N, N); map.minFilter = map.magFilter = T.LinearFilter; map.needsUpdate = true; touch = new T.MeshBasicMaterial({ map, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false });
    for (const [f, , t] of [B.front, B.rear]) { const g = new T.PlaneGeometry(t * 4.4, 0.62); g.rotateX(-Math.PI / 2); const o = new T.Mesh(g, touch); o.position.set(0, 0.004, -f); o.renderOrder = 1; root.add(o); }
  }
  return {
    root, tilt, sprung, rider, wheels, screen, radius: [fr, rr], kind, color,
    fade(k) { if (ghost) { mat.opacity = 0.6 * k; edge.opacity = 0.9 * k; } },
    brake(on) { stop?.color.set(on ? '#ff2a2a' : '#7a1d24'); },
    dispose() { root.traverse(o => { o.geometry?.dispose(); o.skeleton?.dispose(); }); mat.gradientMap.dispose(); mat.dispose(); edge.dispose(); stop?.dispose(); screen?.material.dispose(); touch?.map.dispose(); touch?.dispose(); },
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
    dispose() { map.dispose(); root.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); },
  };
}
