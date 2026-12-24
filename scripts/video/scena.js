// La scena 3D dell'app (strada, rilievo, moto e pilota veri di js/) ripresa con telecamere da film. Niente orologio: si disegna l'istante chiesto.
import * as T from '../vendor/three.module.min.js';
import { colorAt } from '../js/map.js';
import { curves, matchTracks } from '../js/track.js';
import { rideBody, bodyTrack } from '../js/body.js';
import { buildPath, locate, poseAt, pairer } from '../js/path3d.js';
import { World } from '../js/world3d.js';
import { INK } from '../js/theme.js';
import { fmtInt } from '../js/ui.js';
import { makeBike, makeScale, makeAxis, uEdge, uPx } from '../js/bike3d.js';

const RAD = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const ease = u => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); }, mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
// inquadrature: [giro attorno (rad), altezza (rad), metri in alto, metri in largo, focale (gradi), quanto si guarda avanti (m)]
export const SHOT = { dietro: [0, 0.25, 4.7, 3.9, 30, 5], davanti: [Math.PI - 0.42, 0.13, 3.6, 3.7, 20, 0], fianco: [Math.PI / 2, 0.1, 3, 3.1, 18, 0], alto: [0.35, 0.82, 23, 23, 30, 8] };
function font(g, px, w = 800) { g.font = `${w} ${px}px Archivo, "Arial Narrow", sans-serif`; try { g.fontStretch = w === 800 ? 'extra-condensed' : 'normal'; } catch {} }

export class Scena {
  // W×H punti; samples: il giro; look: la moto; altri: [{ samples, look }] fino a due
  constructor({ W, H, samples, look, altri = [], ss = 1 }) {
    const canvas = this.canvas = document.createElement('canvas'); this.W = W; this.H = H; this.ss = ss;
    const gl = this.gl = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); gl.setPixelRatio(ss); gl.setSize(W, H, false); gl.toneMapping = T.NoToneMapping;
    this.samples = samples; const A = this.A = buildPath(samples), cv = this.cv = curves(samples); this.body = rideBody(samples, cv, look); A.body = bodyTrack(samples, cv, this.body);
    const scene = this.scene = new T.Scene(), SUN = 1.25; this.EL = 52 * RAD; this.cam = new T.PerspectiveCamera(30, W / H, 1, 9000);
    scene.background = new T.Color(INK.paper); scene.fog = new T.Fog(INK.paper, 160, 5200); scene.add(new T.AmbientLight('#fff', Math.PI - SUN * Math.sin(this.EL)));
    const sun = this.sun = new T.DirectionalLight('#fff', SUN); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; Object.assign(sun.shadow.camera, { left: -3.6, right: 3.6, top: 3.6, bottom: -3.6, near: 1, far: 40 }); scene.add(sun, sun.target); gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap;
    const poleMat = new T.MeshBasicMaterial({ color: INK.text });
    const sign = (c, x, y, z) => { const cn = document.createElement('canvas'); cn.width = 232; cn.height = 160; const g = cn.getContext('2d'); g.fillStyle = INK.paper; g.fillRect(0, 0, 232, 160); g.strokeStyle = INK.text; g.lineWidth = 6; g.strokeRect(3, 3, 226, 154); g.fillStyle = INK.max; g.fillRect(108, 0, 16, 34); g.fillStyle = c.dir < 0 ? INK.left : INK.right; font(g, 118); g.textAlign = 'center'; g.fillText(fmtInt(c.lean) + '°', 124, 140, 200);
      const tx = new T.CanvasTexture(cn); tx.colorSpace = T.SRGBColorSpace; tx.anisotropy = 4; const sp = new T.Sprite(new T.SpriteMaterial({ map: tx, fog: false })), pole = new T.Mesh(new T.BoxGeometry(0.05, 1.5, 0.05), poleMat), gr = new T.Group(); sp.scale.set(1.16, 0.8, 1); sp.position.set(x, y + 1.9, z); pole.position.set(x, y + 0.75, z); gr.add(sp, pole); return gr; };
    const vs = samples.map(p => p.s).sort((a, b) => a - b), lo = vs[Math.floor(vs.length * 0.02)], hi = vs[Math.floor(vs.length * 0.98)] || 1;
    this.world = new World({ scene, A, cv, speedColor: v => new T.Color(colorAt((v - lo) / ((hi - lo) || 1))), sign });
    this.me = makeBike(look); this.scale = makeScale({ left: INK.left, right: INK.right, max: INK.max, ink: INK.text, tick: INK.tick2 }); this.axis = makeAxis(INK.text, INK.paper); scene.add(this.me.root); this.me.root.add(this.scale.root); this.me.tilt.add(this.axis.root);
    this.altri = altri.map((o, k) => { const B = buildPath(o.samples), v = curves(o.samples); B.body = bodyTrack(o.samples, v, rideBody(o.samples, v, o.look)); const bike = makeBike(o.look, { ghost: INK.cmp[k] }); scene.add(bike.root); return { B, bike, pair: pairer(A, matchTracks(samples, o.samples), cv, B) }; });
    this.v3 = new T.Vector3(); this.aim = new T.Vector3(); this.eye = new T.Vector3();
  }
  // strada e rilievo attorno agli istanti chiesti (ms)
  async carica(...ts) { for (const t of ts) { const i = locate(this.A.t, t).i, t0 = performance.now(); while (!this.world.want(i)) { if (performance.now() - t0 > 90000) throw new Error('la strada non arriva'); await new Promise(r => setTimeout(r, 60)); } } const k = this.world.parts.filter(p => p.err).map(p => p.err.message); if (k.length) throw new Error('mappa: ' + k[0]); }
  slope(i) { const { A } = this; let a = i, b = i; while (a > 0 && A.cum[i] - A.cum[a] < 6) a--; while (b < A.n - 1 && A.cum[b] - A.cum[i] < 6) b++; const d = A.cum[b] - A.cum[a]; return d > 1 ? Math.atan((A.y[b] - A.y[a]) / d) : 0; }
  gaze(B, i, f, hd) { const at = k => B.hd[Math.min(B.n - 1, k)], j = i + 13; return clamp((at(j) + (at(j + 1) - at(j)) * f - hd) * 0.85, -0.75, 0.75); }
  posa(bk, p, side, up, lookAt, giri) {
    const o = (p.lane || 0) + side; bk.root.position.set(p.x + Math.cos(p.hd) * o, p.y + 0.02, p.z + Math.sin(p.hd) * o); bk.root.rotation.set(up, -p.hd, 0, 'YXZ'); bk.tilt.rotation.z = -p.lean * RAD; bk.sprung.rotation.x = clamp(p.gy * 0.09, -0.05, 0.06); bk.rider.pose(p.body, p.lean, lookAt); bk.wheels.forEach((w, k) => { w.rotation.x = -giri / bk.radius[k]; }); bk.brake(p.gy < -0.14);
  }
  // direzione della telecamera: segue la moto con un po' di ritardo (calcolata, non ricordata: ogni fotogramma si può disegnare da solo)
  coda(t, tau = 310) { const { A } = this; let s = 0, w = 0; for (let k = 0; k < 24; k++) { const u = k * tau / 6, l = locate(A.t, Math.max(0, t - u)), e = Math.exp(-u / tau), h = A.hd[l.i] + (A.hd[Math.min(A.n - 1, l.i + 1)] - A.hd[l.i]) * l.f; s += h * e; w += e; } return s / w; }
  // t: istante del giro (ms); shot: inquadratura; o: { casco, ventaglio, cartelli, scala (0-1), max, dx (sposta la moto nel quadro, -1..1), dy }
  disegna(t, shot, o = {}) {
    const { A, me, scale, axis, cam, world, v3, aim, eye } = this, loc = locate(A.t, t), p = poseAt(A, loc); if (!world.want(loc.i)) throw new Error('strada non pronta a ' + t);
    world.update(p.x, p.z, p.y, true, o.quadretti != null ? o.quadretti : p.s / 3.6);
    const near = this.altri.map(q => (o.soli ? null : q.pair.at(t, loc.i))), n = near.filter(Boolean).length, W = Math.min(0.95, p.w / 6.4) * (n > 1 ? 1.2 : 1), side = n ? -W : 0, up = this.slope(loc.i), dist0 = A.cum[loc.i] + (A.cum[Math.min(A.n - 1, loc.i + 1)] - A.cum[loc.i]) * loc.f;
    this.posa(me, p, side, up, this.gaze(A, loc.i, loc.f, p.hd), dist0); const c = this.cv.findLast(c => c.apex <= loc.i), top = c && t - A.t[c.i1] < 1800 ? c.dir * c.lean : 0; scale.set(p.lean, o.max === false ? 0 : top);
    let slot = 0; const gaps = this.altri.map((q, j) => { const r = near[j]; q.bike.root.visible = !!r; if (!r) return null; const g = poseAt(q.B, r.q), l = locate(A.cum, r.d, loc.i), s = poseAt(A, l); slot++; this.posa(q.bike, { ...g, x: s.x, y: s.y, z: s.z, hd: s.hd, lane: s.lane, w: s.w }, n > 1 ? (slot - 1) * W : W, this.slope(l.i), this.gaze(q.B, r.q.i, r.q.f, g.hd), r.d); q.bike.fade(Math.min(1, r.since / 500)); return r.gap; });
    const at = v3.copy(me.root.position); if (n) { at.x -= Math.cos(p.hd) * side; at.z -= Math.sin(p.hd) * side; }
    world.show(o.ventaglio !== false, o.cartelli !== false); cam.up.set(0, 1, 0); me.rider.head.visible = !o.casco; if (me.screen) me.screen.visible = !o.casco; let edge;
    const wide = (f, near) => { cam.fov = f; cam.near = near; cam.aspect = this.W / this.H; if (o.dx || o.dy) cam.setViewOffset(this.W, this.H, -(o.dx || 0) * this.W / 2, (o.dy || 0) * this.H / 2, this.W, this.H); else cam.clearViewOffset(); cam.updateProjectionMatrix(); };
    if (o.casco) {
      scale.fade(0); axis.fade(0); me.root.updateMatrixWorld(true); const q = new T.Vector3(0, 0.06, 0.03); me.rider.head.localToWorld(q); const h = p.hd + this.gaze(A, loc.i, loc.f, p.hd) * (o.sguardo ?? 0.5), r = p.lean * RAD * 0.5;
      aim.set(q.x + Math.sin(h) * 10, q.y - 5.6 + Math.tan(up) * 10, q.z - Math.cos(h) * 10); wide(cam.aspect < 1.15 ? 88 : 78, 0.1); cam.up.set(Math.cos(h) * Math.sin(r), Math.cos(r), Math.sin(h) * Math.sin(r)); cam.position.copy(q); cam.lookAt(aim); edge = 0.7;
    } else {
      const [yaw, el, high, across, fov, lk] = shot, asp = this.W / this.H, fr = Math.max(high, across / asp) * (n ? 1.1 + n * 0.12 : 1), dist = fr / 2 / Math.tan(fov * RAD / 2); wide(fov, Math.min(3, dist * 0.2));
      const cy = this.coda(t), h = cy + yaw, flat = Math.max(0, 1 - Math.abs(yaw) / 0.9), e = clamp(el - (dist < 20 ? up * 0.7 * flat : 0), -0.05, 1.5), ahead = lk * flat, front = Math.cos(yaw), seen = (o.scala ?? 1) * (dist < 40 ? clamp((Math.abs(front) - 0.4) / 0.25, 0, 1) : 0); scale.fade(seen); axis.fade(o.asse === false ? 0 : seen); scale.root.children[0].scale.x = front < 0 ? -1 : 1;
      const lean = Math.sin(p.lean * RAD) * (dist > 40 ? 0 : 0.4), cx = at.x + Math.cos(p.hd) * lean, cz = at.z + Math.sin(p.hd) * lean; aim.set(cx + Math.sin(cy) * ahead, at.y + 0.86 + Math.tan(up) * ahead, cz - Math.cos(cy) * ahead);
      eye.set(cx - Math.sin(h) * Math.cos(e) * dist, at.y + 0.6 + Math.sin(e) * dist, cz + Math.cos(h) * Math.cos(e) * dist); eye.y = Math.max(eye.y, world.surface(eye.x, eye.z) + 0.6); cam.position.copy(eye); cam.lookAt(aim); edge = cam.position.distanceTo(me.root.position);
    }
    const m = me.root.position, a = Math.atan2(cam.position.x - m.x, cam.position.z - m.z) - 0.75, { sun, EL } = this; sun.target.position.copy(m); sun.position.set(m.x + Math.sin(a) * Math.cos(EL) * 20, m.y + Math.sin(EL) * 20, m.z + Math.cos(a) * Math.cos(EL) * 20);
    const big = Math.min(this.W, this.H) / 560; uPx.value = big * this.ss; uEdge.value = Math.min(0.02, edge * Math.tan(cam.fov * RAD / 2) * 2 / (this.H / big)); axis.set(me.rider.cg, uEdge.value);
    if (n) [me, ...this.altri.map(q => q.bike)].map(b => [b, cam.position.distanceToSquared(b.root.position)]).sort((x, y) => y[1] - x[1]).forEach(([b], k) => b.order(k));
    this.gl.render(this.scene, cam); return { p, loc, top, gaps, curva: this.cv.findIndex(c => loc.i >= c.i0 && loc.i <= c.i1) };
  }
}
