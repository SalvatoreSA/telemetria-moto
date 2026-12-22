// Replay 3D del giro: la strada ricostruita dalla traccia (js/path3d.js) e la moto che piega dei
// gradi misurati. Con un altro giro sulla stessa strada, le due moto affiancate: si riparte alla pari
// prima di ogni curva. Si apre sopra la pagina del giro; Three.js (vendor/) si scarica solo qui.
import * as T from '../vendor/three.module.min.js';
import { esc, fmt1, fmt2, fmtInt, fmtDur, toast, sheet, shareFile, I, reducedMotion } from './ui.js';
import { leanGaugeSVG, setLeanGauge, setLeanMax, setLeanGhost } from './charts.js';
import { METRICS, colorAt } from './map.js';
import { curves, matchTracks } from './track.js';
import { buildPath, centreline, locate, poseAt, pairer } from './path3d.js';

const RAD = Math.PI / 180, BG = 0x07080a, ROAD_W = 6.4;
const C = { left: 0x4da3ff, right: 0xffb340, ghost: 0xb79bff, max: 0xff2a3d, white: 0xeceef1 };
const VIEWS = [['chase', 'Inseguimento'], ['helmet', 'Casco'], ['side', 'Fianco'], ['drone', 'Drone']];
const RATES = [1, 2, 4, 0.5, 0.25];

// at: campione da cui partire; compare: { samples, title } del giro da affiancare;
// pick: chiede un altro giro (restituisce { samples, title } o null)
// film: true registra subito il video della curva in at
export function openReplay({ samples, title, at = 0, compare = null, pick = null, film: autoFilm = false }) {
  let gl;
  const canvas = document.createElement('canvas');
  try { gl = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); }
  catch { toast('Questo telefono non riesce a disegnare in 3D.'); return null; }

  // ---------------------------------------------------------------- pagina
  const box = document.createElement('div');
  box.className = 'r3d'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Replay 3D');
  box.innerHTML = `
    <div class="r3-top"><button class="btn icon" id="r3x" aria-label="Chiudi">${I.back}</button><div class="r3-t"><b>${esc(title)}</b><span id="r3sub"></span></div><button class="btn sm" id="r3film" hidden>Video</button><button class="btn sm" id="r3view"></button></div>
    <div class="r3-rec" id="r3rec" hidden><b>Registro il video</b><div class="progress"><i></i></div><button class="btn sm" id="r3stop">Annulla</button></div>
    <div class="r3-gap" id="r3gap" hidden><small>Dalla partenza della curva</small><b id="r3gapv">0,0 s</b><span id="r3gapl"></span></div>
    <div class="r3-bot">
      <div class="r3-num"><div><b id="r3spd">0</b><small>km/h</small></div>${leanGaugeSVG()}<div class="r"><b id="r3g">0,00</b><small>G</small></div></div>
      <div class="r3-line"><canvas id="r3tl"></canvas><i id="r3cur"></i><input type="range" id="r3rng" min="0" max="1000" step="1" value="0" aria-label="Punto del giro"></div>
      <div class="r3-ctl"><button class="btn icon" id="r3prev" aria-label="Curva precedente">‹</button><button class="btn icon primary" id="r3play" aria-label="Avvia o ferma">${I.pause}</button><button class="btn icon" id="r3next" aria-label="Curva successiva">›</button><button class="btn" id="r3rate" aria-label="Velocità del replay">1×</button>${pick ? '<button class="btn grow" id="r3cmp">Affianca un giro</button>' : ''}</div>
    </div>`;
  box.prepend(canvas);
  document.body.appendChild(box);
  const q = s => box.querySelector(s);
  const txt = (s, v) => { const e = q(s); if (e._v !== v) { e._v = v; e.textContent = v; } };

  // ---------------------------------------------------------------- dati
  const A = buildPath(samples), cv = curves(samples), cl = centreline(A), N = A.n;
  // tempo del replay: si saltano i buchi e le soste oltre 3 s
  const pt = new Float64Array(N);
  { let still = 0;
    for (let i = 1; i < N; i++) {
      const dt = A.t[i] - A.t[i - 1];
      still = A.s[i] < 4 ? still + dt : 0;
      pt[i] = pt[i - 1] + (dt >= 5000 || still > 3000 ? 0 : dt);
    } }
  const END = pt[N - 1] || 1;
  let B = null, pair = null;

  // ---------------------------------------------------------------- scena
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(55, 1, 0.1, 900);
  scene.background = new T.Color(BG); scene.fog = new T.Fog(BG, 60, 330);
  scene.add(new T.HemisphereLight(0xbfd0e6, 0x1a1c20, 1.5));
  const sun = new T.DirectionalLight(0xffffff, 2.6), SUN = new T.Vector3(-5, 11, 6);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 30 });
  // luce di taglio da dietro: stacca moto e pilota dal fondo nero
  const rim = new T.DirectionalLight(0xa9c4ff, 1.4); rim.position.set(6, 4, -8);
  scene.add(sun, sun.target, rim);
  gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap;

  // nastro lungo la strada, tra due distanze dall'asse (metri, + a destra)
  const ribbon = (l, r, h, mat, color) => {
    const pos = new Float32Array(cl.length * 6), nor = new Float32Array(cl.length * 6), col = color ? new Float32Array(cl.length * 6) : null, ix = [];
    const c = new T.Color();
    cl.forEach((p, k) => {
      const rx = Math.cos(p.hd), rz = Math.sin(p.hd);
      pos.set([p.x + rx * l, p.y + h, p.z + rz * l, p.x + rx * r, p.y + h, p.z + rz * r], k * 6);
      nor.set([0, 1, 0, 0, 1, 0], k * 6);
      if (col) { color(p, c); col.set([c.r, c.g, c.b, c.r, c.g, c.b], k * 6); }
      if (k && !p.br) { const a = k * 2 - 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3));
    if (col) g.setAttribute('color', new T.BufferAttribute(col, 3));
    g.setIndex(ix);
    const m = new T.Mesh(g, mat); m.frustumCulled = false; scene.add(m);
    return m;
  };
  const W = ROAD_W / 2, flat = (color, o = {}) => new T.MeshBasicMaterial({ color, side: T.DoubleSide, ...o });
  ribbon(-W, W, 0, new T.MeshStandardMaterial({ color: 0x24272d, roughness: 0.95, side: T.DoubleSide })).receiveShadow = true;
  ribbon(-W + 0.12, -W + 0.26, 0.02, flat(0x9da2ab)); ribbon(W - 0.26, W - 0.12, 0.02, flat(0x9da2ab));
  // al centro la velocità, coi colori della mappa
  { const vs = samples.map(METRICS.speed.get).sort((a, b) => a - b), lo = vs[Math.floor(vs.length * 0.02)], hi = vs[Math.floor(vs.length * 0.98)] || 1;
    ribbon(-0.11, 0.11, 0.025, flat(0xffffff, { vertexColors: true }), (p, c) => c.set(colorAt((A.s[p.i] - lo) / ((hi - lo) || 1)))); }

  const fan = [];
  const lines = (pos, col, opacity = 1) => {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    const m = new T.LineSegments(g, new T.LineBasicMaterial({ vertexColors: true, transparent: opacity < 1, opacity })); m.frustumCulled = false; scene.add(m);
    return m;
  };
  // bordo della strada come un righello (una tacca ogni 10 m, lunga ogni 100) e il ventaglio della
  // piega: ogni 4 m un'asta inclinata dei gradi misurati lì, blu a sinistra e ambra a destra
  { const pos = [], col = [], fp = [], fc = [], put = (a, c, hex) => { const k = new T.Color(hex); a.push(k.r, k.g, k.b, k.r, k.g, k.b); };
    let d10 = -1, d4 = -1;
    for (const p of cl) {
      const rx = Math.cos(p.hd), rz = Math.sin(p.hd), k10 = Math.floor(p.d / 10), k4 = Math.floor(p.d / 4);
      if (k10 !== d10) { d10 = k10; const L = k10 % 10 ? 0.5 : 1.8; for (const s of [-1, 1]) pos.push(p.x + rx * s * W, p.y + 0.02, p.z + rz * s * W, p.x + rx * s * (W + L), p.y + 0.02, p.z + rz * s * (W + L)); for (let q = 0; q < 2; q++) put(col, 0, k10 % 10 ? 0x4a4e57 : C.white); }
      const l = A.lean[p.i];
      if (k4 !== d4 && Math.abs(l) > 6) {
        d4 = k4; const H = 1.35, s = Math.sin(l * RAD) * H, c = Math.cos(l * RAD) * H, k = new T.Color(l < 0 ? C.left : C.right);
        fp.push(p.x, p.y + 0.03, p.z, p.x + rx * s, p.y + c, p.z + rz * s); fc.push(k.r * 0.15, k.g * 0.15, k.b * 0.15, k.r, k.g, k.b);
      }
    }
    lines(pos, col); fan.push(lines(fp, fc, 0.9));
    // tra un'asta e l'altra un velo: la piega nel tempo diventa una superficie
    const vp = [], vc = [], ix = [], k = new T.Color();
    let n = 0, prev = false;
    for (const p of cl) {
      const l = A.lean[p.i], on = Math.abs(l) > 6 && !p.br, H = 1.35;
      if (on) {
        k.set(l < 0 ? C.left : C.right);
        vp.push(p.x, p.y + 0.03, p.z, p.x + Math.cos(p.hd) * Math.sin(l * RAD) * H, p.y + Math.cos(l * RAD) * H, p.z + Math.sin(p.hd) * Math.sin(l * RAD) * H);
        vc.push(k.r, k.g, k.b, k.r, k.g, k.b);
        if (prev) ix.push(n - 2, n - 1, n, n - 1, n + 1, n);
        n += 2;
      }
      prev = on;
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(vp, 3)); g.setAttribute('color', new T.Float32BufferAttribute(vc, 3)); g.setIndex(ix);
    const veil = new T.Mesh(g, flat(0xffffff, { vertexColors: true, transparent: true, opacity: 0.16, depthWrite: false })); veil.frustumCulled = false; scene.add(veil); fan.push(veil); }

  // alla corda di ogni curva il valore di piega tenuto, con la tacca rossa del massimo
  const signs = [];
  for (const c of cv.slice(0, 200)) {
    const i = c.apex, out = -c.dir * (W + 1.6), rx = Math.cos(A.hd[i]), rz = Math.sin(A.hd[i]);
    signs.push({ c, x: A.x[i] + rx * out, y: A.y[i], z: A.z[i] + rz * out, m: null });
  }
  function signMesh(s) {
    const cn = document.createElement('canvas'); cn.width = 192; cn.height = 128;
    const g = cn.getContext('2d');
    g.fillStyle = '#0c0d10'; g.fillRect(0, 0, 192, 128); g.fillStyle = '#ff2a3d'; g.fillRect(0, 0, 192, 9);
    g.fillStyle = s.c.dir < 0 ? '#4da3ff' : '#ffb340'; g.font = '800 104px Archivo, "Arial Narrow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(fmtInt(s.c.lean) + '°', 104, 74, 176);
    const tx = new T.CanvasTexture(cn); tx.colorSpace = T.SRGBColorSpace;
    const sp = new T.Sprite(new T.SpriteMaterial({ map: tx })); sp.scale.set(1.8, 1.2, 1); sp.position.set(s.x, s.y + 2.7, s.z);
    const pole = new T.Mesh(new T.BoxGeometry(0.06, 2.1, 0.06), flat(0x6c7079)); pole.position.set(s.x, s.y + 1.05, s.z);
    const gr = new T.Group(); gr.add(sp, pole); scene.add(gr);
    return gr;
  }

  // terreno: carta millimetrata stesa sulle quote della strada (altrove è un'interpolazione)
  const CELL = 14, HALF = 24, SIDE = HALF * 2 + 1;
  const terr = (() => {
    const g = new T.BufferGeometry(), ix = [];
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(SIDE * SIDE * 3), 3));
    for (let r = 0; r < SIDE; r++) for (let c = 0; c < SIDE; c++) { const k = r * SIDE + c; if (c < SIDE - 1) ix.push(k, k + 1); if (r < SIDE - 1) ix.push(k, k + SIDE); }
    g.setIndex(ix);
    const m = new T.LineSegments(g, new T.LineBasicMaterial({ color: 0x23272f })); m.frustumCulled = false; scene.add(m);
    return m;
  })();
  const knots = cl.filter((p, k) => k % 20 === 0);
  let tx0 = 1e12, tz0 = 1e12;
  function terrain(x, z) {
    if (Math.abs(x - tx0) < CELL * 3 && Math.abs(z - tz0) < CELL * 3) return;
    tx0 = Math.round(x / CELL) * CELL; tz0 = Math.round(z / CELL) * CELL;
    const R = CELL * HALF * 1.5, near = knots.filter(p => Math.abs(p.x - tx0) < R && Math.abs(p.z - tz0) < R);
    const pos = terr.geometry.attributes.position;
    for (let r = 0, k = 0; r < SIDE; r++) for (let c = 0; c < SIDE; c++, k++) {
      const px = tx0 + (c - HALF) * CELL, pz = tz0 + (r - HALF) * CELL;
      let s = 0, w = 0;
      for (const p of near) { const d2 = (p.x - px) ** 2 + (p.z - pz) ** 2 + 20, f = 1 / (d2 * d2); s += p.y * f; w += f; }
      pos.setXYZ(k, px, (w ? s / w : 0) - 0.9, pz);
    }
    pos.needsUpdate = true;
  }

  const me = motorbike(C.white, false); scene.add(me.root);
  let other = null;

  // ---------------------------------------------------------------- affiancare un altro giro
  function setCompare(c) {
    if (!c) return;
    const m = matchTracks(samples, c.samples);
    const pb = buildPath(c.samples), pr = pairer(A, m, cv, pb);
    if (!pr.anchors.length) { toast('Nessun tratto in comune con quel giro.'); return; }
    B = pb; pair = pr;
    if (!other) { other = motorbike(C.ghost, true); scene.add(other.root); }
    txt('#r3gapl', c.title);
    const b = q('#r3cmp'); if (b) b.textContent = 'Cambia giro';
    timeline(); dirty = true;
  }

  // ---------------------------------------------------------------- comandi
  let T0 = 0, playing = true, rate = 0, view = 0, dirty = true, alive = true, hint = 0;
  let orb = { yaw: 0, pitch: 0, zoom: 1 }, cy = null, camP = new T.Vector3(), snap = true, lastDrag = 0;
  const seek = (t, cut = true) => { T0 = Math.max(0, Math.min(END, t)); if (cut) snap = true; dirty = true; };
  const setPlay = v => { playing = v; q('#r3play').innerHTML = v ? I.pause : I.play; if (v && T0 >= END - 50) seek(0); };
  const curveStart = c => pt[c.brake ? Math.min(c.brake.b0, c.i0) : c.i0] - 2500;
  const jump = dir => {
    if (!cv.length) return;
    const list = cv.map(curveStart);
    const k = dir > 0 ? list.findIndex(t => t > T0 + 200) : list.findLastIndex(t => t < T0 - 1500);
    seek(list[k < 0 ? (dir > 0 ? 0 : list.length - 1) : k]);
  };
  const drawView = () => { q('#r3view').textContent = VIEWS[view][1]; };
  drawView();
  q('#r3view').onclick = () => { view = (view + 1) % VIEWS.length; orb = { yaw: 0, pitch: 0, zoom: 1 }; snap = true; dirty = true; drawView(); };
  q('#r3play').onclick = () => setPlay(!playing);
  q('#r3prev').onclick = () => jump(-1); q('#r3next').onclick = () => jump(1);
  q('#r3rate').onclick = () => { rate = (rate + 1) % RATES.length; q('#r3rate').textContent = String(RATES[rate]).replace('.', ',') + '×'; };
  const rng = q('#r3rng');
  rng.oninput = () => seek(rng.value / 1000 * END);
  if (pick) q('#r3cmp').onclick = async () => { const was = playing; setPlay(false); const c = await pick(); if (!alive) return; if (c) setCompare(c); setPlay(was); };
  const key = e => {
    if (document.querySelector('.sheet')) return;
    if (e.key === 'Escape') close();
    else if (e.target !== rng && e.key === ' ') { if (e.target.closest?.('button')) return; e.preventDefault(); setPlay(!playing); }
    else if (e.target !== rng && e.key === 'ArrowRight') jump(1);
    else if (e.target !== rng && e.key === 'ArrowLeft') jump(-1);
  };
  addEventListener('keydown', key);
  // un dito gira attorno alla moto, due dita (o la rotella) avvicinano
  const ptr = new Map(); let pinch = 0;
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; });
  canvas.addEventListener('pointermove', e => {
    const p = ptr.get(e.pointerId); if (!p) return;
    if (ptr.size === 1) { orb.yaw -= (e.clientX - p[0]) * 0.007; orb.pitch = Math.max(-0.35, Math.min(1.2, orb.pitch + (e.clientY - p[1]) * 0.005)); }
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(pinch / d); pinch = d; }
    lastDrag = performance.now(); dirty = true;
  });
  for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, e => { ptr.delete(e.pointerId); pinch = 0; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.001)); }, { passive: false });
  const zoom = k => { orb.zoom = Math.max(0.45, Math.min(4, orb.zoom * k)); dirty = true; };

  // ---------------------------------------------------------------- linea del tempo: la piega di tutto il giro
  function timeline() {
    const c = q('#r3tl'), w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (!w) return;
    c.width = w * dpr; c.height = h * dpr;
    const g = c.getContext('2d'); g.scale(dpr, dpr);
    const mid = h / 2, X = t => t / END * w, col = new Float32Array(Math.ceil(w) * 2);
    if (pair) { g.fillStyle = 'rgba(183,155,255,.16)'; for (const st of new Set(pair.anchors.map(a => a.st))) g.fillRect(X(pt[st.iA0]), 0, X(pt[st.iA1]) - X(pt[st.iA0]), h); }
    for (let i = 0; i < N; i++) { const k = Math.min(Math.ceil(w) - 1, Math.floor(X(pt[i]))) * 2, l = A.lean[i]; if (l < 0) col[k] = Math.max(col[k], -l); else col[k + 1] = Math.max(col[k + 1], l); }
    const S = (mid - 3) / 45;
    for (let k = 0; k < w; k++) { g.fillStyle = '#4da3ff'; g.fillRect(k, mid - col[2 * k] * S, 1, col[2 * k] * S); g.fillStyle = '#ffb340'; g.fillRect(k, mid, 1, col[2 * k + 1] * S); }
    g.fillStyle = '#5a5e67'; g.fillRect(0, mid - 0.5, w, 1);
    g.fillStyle = '#ff2a3d';
    for (const d of [-1, 1]) { const b = cv.filter(x => x.dir === d).sort((a, b) => b.lean - a.lean)[0]; if (b) g.fillRect(X(pt[b.apex]) - 3, mid - (d < 0 ? 1 : -1) * Math.min(45, b.lean) * S - 1.5, 7, 3); }
  }
  setLeanMax(box, Math.max(0, ...cv.filter(c => c.dir < 0).map(c => c.lean)), Math.max(0, ...cv.filter(c => c.dir > 0).map(c => c.lean)));

  // ---------------------------------------------------------------- disegno
  function resize() {
    const w = box.clientWidth, h = box.clientHeight;
    if (film) {   // il video ha la sua misura, qualunque sia lo schermo
      gl.setPixelRatio(1); gl.setSize(FW, FH, false);
      cam.aspect = FW / FH; cam.fov = 58; cam.setViewOffset(FW, FH, 0, FH * 0.11, FW, FH); cam.updateProjectionMatrix(); dirty = true;
      return;
    }
    if (!w || !h) return;
    gl.setPixelRatio(Math.min(low ? 1 : 2, devicePixelRatio || 1)); gl.setSize(w, h, false);
    cam.aspect = w / h; cam.fov = w < h ? 62 : 46;
    // la moto resta sopra i comandi: si sposta il centro dell'inquadratura
    const bot = q('.r3-bot').offsetHeight; cam.setViewOffset(w, h, 0, w < h ? bot * 0.36 : bot * 0.2, w, h);
    cam.updateProjectionMatrix(); timeline(); dirty = true;
  }
  const ro = new ResizeObserver(resize);
  const right = h => [Math.cos(h), Math.sin(h)], fwd = h => [Math.sin(h), -Math.cos(h)];
  const v3 = new T.Vector3(), look = new T.Vector3(), target = new T.Vector3();
  function place(bk, p, side, dt) {
    const [rx, rz] = right(p.hd);
    bk.root.position.set(p.x + rx * side, p.y + 0.02, p.z + rz * side); bk.root.rotation.y = -p.hd;
    bk.tilt.rotation.z = -p.lean * RAD;
    bk.sprung.rotation.x = Math.max(-0.05, Math.min(0.06, p.gy * 0.09));    // in frenata si siede davanti, col gas dietro
    bk.rider.rotation.z = -p.body * RAD; bk.rider.position.x = p.body * 0.008;
    for (const w of bk.wheels) w.rotation.x -= p.s / 3.6 / 0.31 * dt;
  }
  function draw(dt) {
    const loc = locate(pt, T0, hint); hint = loc.i;
    const p = poseAt(A, loc), tA = A.t[loc.i] + (A.t[Math.min(N - 1, loc.i + 1)] - A.t[loc.i]) * loc.f;
    const move = playing ? dt * speed() : 0;
    const o = pair && pair.at(tA, loc.i);
    place(me, p, o ? -0.85 : 0, move);
    if (other) {
      other.root.visible = !!o;
      if (o) {
        const g = poseAt(B, o.q), r = poseAt(A, locate(A.cum, o.d, loc.i));
        place(other, { ...g, x: r.x, y: r.y, z: r.z, hd: r.hd }, 0.85, move);
        setLeanGhost(box, g.lean);
        txt('#r3gapv', `${o.gap < -0.05 ? '−' : o.gap > 0.05 ? '+' : ''}${fmt1(Math.abs(o.gap))} s`);
        q('#r3gapv').className = o.gap > 0.15 ? 'ok' : o.gap < -0.15 ? 'ko' : '';
        // appena ripartiti alla pari l'altro compare dal nulla: si sfuma
        other.fade(Math.min(1, o.since / 500));
      } else setLeanGhost(box, null);
    }
    q('#r3gap').hidden = !o;
    terrain(p.x, p.z);
    for (const s of signs) { const near = Math.abs(s.x - p.x) < 260 && Math.abs(s.z - p.z) < 260; if (near && !s.m) s.m = signMesh(s); if (s.m) s.m.visible = near; }
    camera(p, dt, !!o);
    sun.position.copy(me.root.position).add(SUN); sun.target.position.copy(me.root.position);
    gl.render(scene, cam);
    if (film) filmFrame(p);
    // numeri
    txt('#r3spd', fmtInt(p.s)); txt('#r3g', fmt2(Math.hypot(p.gx, p.gy))); setLeanGauge(box, p.lean);
    const nc = cv.findIndex(c => loc.i >= c.i0 && loc.i <= c.i1);
    txt('#r3sub', `${fmtDur(tA / 1000)} · ${fmt1(A.cum[loc.i] / 1000)} km${nc >= 0 ? ` · curva ${nc + 1} di ${cv.length}` : ''}`);
    q('#r3cur').style.left = T0 / END * 100 + '%';
    if (document.activeElement !== rng || playing) rng.value = T0 / END * 1000;
  }
  function camera(p, dt, duo) {
    const k = VIEWS[view][0], at = target.copy(me.root.position);
    // due moto: si inquadra il mezzo
    if (duo) { const [rx, rz] = right(p.hd); at.x += rx * 0.85; at.z += rz * 0.85; }
    for (const f of fan) f.visible = k !== 'side';     // di fianco starebbe davanti alla moto
    if (cy == null || snap) cy = p.hd;
    // la vista segue la direzione con un po' di ritardo: si vede la moto girare
    const lag = snap || reducedMotion() ? 1 : 1 - Math.exp(-dt * speed() * 3.2); cy += (p.hd - cy) * lag;
    cam.up.set(0, 1, 0); me.rider.visible = true; if (me.screen) me.screen.visible = k !== 'helmet';
    if (k === 'helmet') {
      me.rider.visible = false;
      me.tilt.localToWorld(v3.set(0, 1.56, 0.3)); camP.copy(v3);
      const h = p.hd + orb.yaw, [fx, fz] = fwd(h), [rx, rz] = right(h), r = p.lean * RAD * 0.55;
      look.set(v3.x + fx * 10, v3.y - 2.2 - orb.pitch * 8, v3.z + fz * 10);
      cam.up.set(rx * Math.sin(r), Math.cos(r), rz * Math.sin(r));
      cam.position.copy(camP); cam.lookAt(look); snap = false; return;
    }
    const [yaw, dist, el, lk] = k === 'side' ? [-Math.PI / 2 + 0.25, 5.2, 0.16, 0] : k === 'drone' ? [0, 62, 0.75, 14] : [0, 6.4, 0.27, 4];
    // finito di girare attorno col dito, mentre va si torna piano dietro la moto
    if (playing && !ptr.size && performance.now() - lastDrag > 4000) { const b = Math.exp(-dt * 1.2); orb.yaw *= b; orb.pitch *= b; }
    const h = cy + yaw + orb.yaw, e = Math.max(0.04, Math.min(1.5, el + orb.pitch)), d = dist * orb.zoom * (duo && cam.aspect < 1 && k === 'chase' ? 1.3 : 1), [fx, fz] = fwd(h), [ax, az] = fwd(cy);
    const near = Math.max(0, 1 - Math.abs(orb.yaw) / 0.8);      // girando attorno si guarda la moto, non la strada davanti
    look.set(at.x + ax * lk * near, at.y + 0.85, at.z + az * lk * near);
    cam.position.set(at.x - fx * Math.cos(e) * d, at.y + 0.6 + Math.sin(e) * d, at.z - fz * Math.cos(e) * d);
    cam.lookAt(look); snap = false;
  }

  // ---------------------------------------------------------------- video di una curva
  // Verticale, 720×1280: la scena 3D più i numeri misurati, col rallentatore attorno alla corda. Si
  // registra in tempo reale dal disegno (captureStream + MediaRecorder): niente server, niente librerie.
  const FW = 720, FH = 1280, SLOW = 0.35;
  const mime = typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream ? null
    : ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)) || null;
  let film = null;
  const speed = () => film ? film.rate : RATES[rate];
  q('#r3film').hidden = !mime || !cv.length;
  function startFilm() {
    if (film || !mime || !cv.length) return;
    // la curva in cui si è, o la prossima
    const i = locate(pt, T0, hint).i, k = Math.max(0, cv.findIndex(c => c.i1 >= i)), c = cv[k];
    const cn = document.createElement('canvas'); cn.width = FW; cn.height = FH;
    const t0 = Math.max(curveStart(c) + 500, pt[c.apex] - 6000, 0), t1 = Math.min(END, pt[c.i1] + 1200, pt[c.apex] + 7000);
    let rec;
    try { rec = new MediaRecorder(cn.captureStream(30), { mimeType: mime, videoBitsPerSecond: 8e6 }); }
    catch { toast('Questo browser non riesce a registrare il video.'); return; }
    const parts = [];
    rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    rec.onstop = () => { const ok = film?.ok; endFilm(); if (ok && alive) videoSheet(new Blob(parts, { type: mime.split(';')[0] }), k, c); };
    film = { c, k, cn, g: cn.getContext('2d'), rec, t0, t1, apex: pt[c.apex], rate: 1, max: 0, ok: false, was: { T0, view, rate, playing } };
    box.classList.add('filming'); q('#r3rec').hidden = false;
    orb = { yaw: 0, pitch: 0, zoom: 1 }; view = 0; seek(t0); playing = true;
    resize();
    rec.start(500);
  }
  function endFilm() {
    if (!film) return;
    const w = film.was; film = null;
    box.classList.remove('filming'); q('#r3rec').hidden = true;
    if (!alive) return;
    view = w.view; seek(w.T0); setPlay(false); resize();
  }
  const stopFilm = ok => { if (!film || film.rec.state === 'inactive') return; film.ok = ok; film.rec.stop(); };
  function filmFrame(p) {
    const { g, c } = film, side = p.lean < 0 ? '#4da3ff' : '#ffb340', a = Math.abs(p.lean);
    const font = (px, w = 800) => { g.font = `${w} ${px}px Archivo, "Arial Narrow", sans-serif`; try { g.fontStretch = w === 800 ? 'extra-condensed' : 'normal'; } catch {} };
    g.drawImage(canvas, 0, 0, FW, FH);
    const top = g.createLinearGradient(0, 0, 0, 220), bot = g.createLinearGradient(0, FH - 520, 0, FH);
    top.addColorStop(0, 'rgba(7,8,10,.85)'); top.addColorStop(1, 'rgba(7,8,10,0)'); bot.addColorStop(0, 'rgba(7,8,10,0)'); bot.addColorStop(0.45, 'rgba(7,8,10,.86)'); bot.addColorStop(1, 'rgba(7,8,10,.96)');
    g.fillStyle = top; g.fillRect(0, 0, FW, 220); g.fillStyle = bot; g.fillRect(0, FH - 520, FW, 520);
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left'; g.fillStyle = '#eceef1'; font(60); g.fillText(c.dir < 0 ? 'Curva a sinistra' : 'Curva a destra', 44, 104, FW - 88);
    font(28, 500); g.fillStyle = '#a4a8b1'; g.fillText(title, 44, 146, FW - 88);
    if (film.rate < 1) { g.textAlign = 'right'; g.fillStyle = '#eceef1'; g.fillText('rallentatore', FW - 44, 104); }
    // piega grande al centro, velocità e G ai lati
    g.textAlign = 'center'; font(250); g.fillStyle = a < 1 ? '#eceef1' : side; g.fillText(Math.round(a) + '°', FW / 2 + 16, FH - 190);
    font(92); g.fillStyle = '#eceef1'; g.textAlign = 'left'; g.fillText(fmtInt(p.s), 44, FH - 190); g.textAlign = 'right'; g.fillText(fmt2(Math.hypot(p.gx, p.gy)), FW - 44, FH - 190);
    font(26, 500); g.fillStyle = '#a4a8b1'; g.textAlign = 'left'; g.fillText('km/h', 44, FH - 152); g.textAlign = 'right'; g.fillText('G', FW - 44, FH - 152);
    // riga della piega da -50 a 50 gradi; in rosso il massimo tenuto della curva, da quando lo si è raggiunto
    const X = l => FW / 2 + Math.max(-50, Math.min(50, l)) / 50 * (FW / 2 - 44), y = FH - 112;
    g.fillStyle = '#3a3d45'; g.fillRect(44, y, FW - 88, 4);
    for (let d = -50; d <= 50; d += 10) g.fillRect(X(d) - 1, y - 8, 2, 20);
    g.fillStyle = side; g.fillRect(Math.min(X(0), X(p.lean)), y - 5, Math.abs(X(p.lean) - X(0)), 14);
    if (T0 >= film.apex) { g.fillStyle = '#ff2a3d'; g.fillRect(X(c.dir * c.lean) - 3, y - 18, 6, 40); }
    font(26, 500); g.fillStyle = '#a4a8b1'; g.textAlign = 'left'; g.fillText('Piega misurata dal giroscopio', 44, FH - 44); font(40); g.fillStyle = '#eceef1'; g.textAlign = 'right'; g.fillText('PIEGA', FW - 44, FH - 42);
    q('#r3rec i').style.width = Math.min(100, (T0 - film.t0) / (film.t1 - film.t0) * 100) + '%';
  }
  function videoSheet(blob, k, c) {
    const url = URL.createObjectURL(blob), ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
    sheet(`<h2>Il tuo video</h2><video id="vv" src="${url}" controls playsinline muted loop autoplay style="display:block;width:100%;max-height:52vh;background:#07080a"></video>
      <p class="small muted">Curva ${k + 1}, ${fmtInt(c.lean)}° a ${c.dir < 0 ? 'sinistra' : 'destra'}. Resta sul telefono finché non lo condividi tu.</p>
      <div class="row"><button class="btn grow" data-close>Chiudi</button><button class="btn primary grow" id="vs">${I.share} Condividi o salva</button></div>`, el => {
      el.querySelector('#vs').onclick = () => shareFile(blob, `piega-curva-${k + 1}.${ext}`);
    });
  }
  q('#r3film').onclick = startFilm; q('#r3stop').onclick = () => stopFilm(false);

  let raf = 0, tPrev = performance.now(), slow = 0, low = false;
  function frame(now) {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - tPrev) / 1000); tPrev = now;
    if (document.hidden) return;
    if (film) {
      // rallentatore da 0,9 s prima a 0,9 s dopo la corda, con passaggio morbido
      const near = Math.abs(T0 - film.apex), k = Math.min(1, Math.max(0, (near - 900) / 500));
      film.rate = SLOW + (1 - SLOW) * k; if (T0 >= film.t1) stopFilm(true);
    }
    if (playing) { T0 += dt * 1000 * speed(); if (T0 >= END) { T0 = END; setPlay(false); } dirty = true; }
    if (!dirty) return;
    dirty = false;
    draw(dt);
    // telefono in affanno (sotto i 28 fotogrammi al secondo per un po'): meno punti e niente ombre
    if (!low && playing && !film) { slow = dt > 0.036 ? slow + 1 : Math.max(0, slow - 2); if (slow > 40) { low = true; gl.shadowMap.enabled = false; sun.castShadow = false; scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); resize(); } }
  }

  // ---------------------------------------------------------------- chiusura
  // il tasto Indietro del telefono chiude il replay, non la pagina del giro
  history.pushState({ r3d: 1 }, '', location.href);
  const onPop = () => destroy();
  addEventListener('popstate', onPop);
  function close() { if (alive) history.back(); }
  function destroy() {
    if (!alive) return;
    stopFilm(false); alive = false; cancelAnimationFrame(raf); ro.disconnect();
    removeEventListener('popstate', onPop); removeEventListener('keydown', key);
    scene.traverse(o => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) { m.map?.dispose(); m.dispose(); } });
    sun.shadow.map?.dispose(); gl.dispose(); gl.forceContextLoss(); box.remove();
  }
  q('#r3x').onclick = close;

  // si parte poco prima del punto scelto, dentro la frenata della sua curva
  const c0 = cv.find(c => at >= c.i0 - 1 && at <= c.i1 + 1);
  if (c0) seek(curveStart(c0)); else seek(pt[Math.min(N - 1, Math.max(0, at))]);
  ro.observe(box);
  if (compare) setCompare(compare);
  if (autoFilm) setTimeout(() => alive && startFilm(), 600);
  raf = requestAnimationFrame(frame);
  return { close, destroy, setCompare, get time() { return T0; }, seek, film: startFilm, info: () => ({ film: !!film, mime, ...gl.info.render, curves: cv.length, paired: !!pair }) };
}

// Moto e pilota di forme semplici (nessun modello vero), 2 m di lunghezza, davanti = −z.
// root: posizione e direzione; tilt: piega attorno al punto d'appoggio; sprung: beccheggio;
// rider: il corpo, che si sposta rispetto alla moto. ghost: tutta di un colore, trasparente.
function motorbike(accent, ghost) {
  const mats = [];
  const mat = (color, o = {}) => { const m = ghost ? new T.MeshStandardMaterial({ color: C.ghost, emissive: C.ghost, emissiveIntensity: 0.22, roughness: 0.7, transparent: true, opacity: 0.6 }) : new T.MeshStandardMaterial({ color, roughness: 0.55, ...o }); mats.push(m); return m; };
  const dark = mat(0x1c1f24, { roughness: 0.8 }), body = mat(0x3b4049, { roughness: 0.35, metalness: 0.35 }), light = mat(accent, { roughness: 0.4 }), metal = mat(0x8a909b, { metalness: 0.7, roughness: 0.35 }), suit = mat(0x474d59, { roughness: 0.65 });
  const root = new T.Group(), tilt = new T.Group(), sprung = new T.Group(), rider = new T.Group();
  root.add(tilt); tilt.add(sprung); sprung.add(rider);
  const add = (g, m, to = sprung) => { const o = new T.Mesh(g, m); o.castShadow = !ghost; to.add(o); return o; };
  // sagoma di profilo (avanti, alto) spessa w metri
  const plate = (pts, w, m, to) => {
    const s = new T.Shape(pts.map(p => new T.Vector2(...p))), b = Math.min(0.045, w / 4);
    const g = new T.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: true, bevelSize: b * 0.8, bevelThickness: b, bevelSegments: 3 });
    g.translate(0, 0, -(w - 2 * b) / 2); g.rotateY(Math.PI / 2);
    return add(g, m, to);
  };
  // tubo tra due punti (avanti, alto, destra)
  const P = ([f, u, r = 0]) => new T.Vector3(r, u, -f);
  const rod = (a, b, r, m, to) => {
    const A = P(a), B = P(b), d = B.clone().sub(A), o = add(new T.CapsuleGeometry(r, d.length(), 4, 10), m, to);
    o.position.copy(A).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
    return o;
  };
  // ruote
  const wheels = [[0.72, 0.062], [-0.68, 0.085]].map(([f, w]) => {
    const g = new T.Group(); g.position.copy(P([f, 0.31])); tilt.add(g);
    const tyre = new T.TorusGeometry(0.31 - w, w, 12, 36); tyre.rotateY(Math.PI / 2); add(tyre, dark, g);
    const rim = new T.TorusGeometry(0.31 - w * 1.9, 0.014, 6, 36); rim.rotateY(Math.PI / 2); add(rim, light, g);
    for (let k = 0; k < 5; k++) { const s = new T.BoxGeometry(0.03, 0.2, 0.035); s.translate(0, 0.1, 0); s.rotateX(k * Math.PI * 0.4); add(s, metal, g); }
    for (const x of f > 0 ? [-0.075, 0.075] : [0.085]) { const d = new T.CylinderGeometry(0.13, 0.13, 0.008, 28); d.rotateZ(Math.PI / 2); d.translate(x, 0, 0); add(d, metal, g); }
    return g;
  });
  for (const x of [-0.1, 0.1]) { rod([0.72, 0.31, x], [0.46, 0.96, x], 0.024, metal, tilt); rod([-0.68, 0.31, x * 1.15], [-0.08, 0.44, x * 1.15], 0.03, dark, tilt); }
  plate([[0.5, 0.56], [0.75, 0.655], [0.98, 0.56], [0.9, 0.68], [0.72, 0.72], [0.55, 0.66]], 0.13, body, tilt);  // parafango
  // carena, motore, serbatoio, coda
  plate([[-0.3, 0.27], [0.36, 0.25], [0.47, 0.45], [0.35, 0.68], [-0.22, 0.66]], 0.27, dark);
  plate([[0.06, 0.36], [0.44, 0.3], [0.5, 0.52], [0.62, 0.76], [0.84, 0.9], [0.66, 1.04], [0.42, 1.0], [0.24, 0.82]], 0.36, body);
  plate([[0.1, 0.42], [0.3, 0.42], [0.62, 0.86], [0.52, 0.93]], 0.375, light);                                    // fascia
  plate([[-0.14, 0.8], [0.36, 0.84], [0.4, 0.98], [0.2, 1.06], [-0.06, 0.95]], 0.29, body);
  plate([[-0.08, 0.76], [-0.12, 0.86], [-0.42, 0.88], [-0.86, 1.07], [-0.9, 1.02], [-0.5, 0.78]], 0.2, body);
  plate([[-0.46, 0.89], [-0.84, 1.06], [-0.86, 1.03], [-0.5, 0.85]], 0.215, light);
  rod([-0.05, 0.36, 0.17], [-0.62, 0.52, 0.2], 0.05, metal);
  let screen = null;
  if (!ghost) { const g = new T.PlaneGeometry(0.24, 0.24); g.rotateX(-0.95); const s = add(g, new T.MeshStandardMaterial({ color: 0x9db4cc, transparent: true, opacity: 0.35, side: T.DoubleSide, roughness: 0.1 })); s.position.copy(P([0.62, 1.12])); s.castShadow = false; screen = s; }
  for (const x of [-0.24, 0.24]) rod([0.42, 0.97, x * 0.4], [0.36, 0.95, x * 1.2], 0.017, dark);
  // strumentino: quel che vede il pilota nella vista casco
  if (!ghost) {
    const cn = document.createElement('canvas'); cn.width = 128; cn.height = 64;
    const g = cn.getContext('2d'); g.fillStyle = '#050608'; g.fillRect(0, 0, 128, 64);
    for (let k = 0; k < 13; k++) { g.fillStyle = k < 5 ? '#4da3ff' : k > 7 ? '#ffb340' : '#eceef1'; g.fillRect(8 + k * 8.8, 40 - Math.abs(6 - k) * -2.4 - 24, 6, 16); }
    const tx = new T.CanvasTexture(cn); tx.colorSpace = T.SRGBColorSpace;
    const d = add(new T.PlaneGeometry(0.2, 0.1), new T.MeshBasicMaterial({ map: tx })); d.castShadow = false; d.position.copy(P([0.5, 1.09])); d.rotation.x = -0.75;
  }
  for (const x of [-1, 1]) rod([0.4, 1.0, x * 0.22], [0.33, 0.99, x * 0.37], 0.022, dark);     // manopole
  // pilota, seduto da guida sportiva
  const torso = rod([-0.2, 1.0], [0.1, 1.32], 0.155, suit, rider); torso.scale.x = 1.15;
  rod([-0.24, 1.12], [0.02, 1.4], 0.1, light, rider).scale.set(0.7, 1, 1);
  const hel = add(new T.SphereGeometry(0.145, 24, 18), light, rider); hel.position.copy(P([0.27, 1.52])); hel.scale.set(0.92, 1, 1.12);
  const vis = add(new T.SphereGeometry(0.147, 24, 12, 0, Math.PI * 2, Math.PI * 0.36, Math.PI * 0.26), dark, rider); vis.position.copy(P([0.292, 1.52])); vis.scale.set(0.9, 1, 1.12);
  for (const s of [-1, 1]) {
    rod([0.1, 1.32, s * 0.19], [0.2, 1.08, s * 0.33], 0.058, suit, rider); rod([0.2, 1.08, s * 0.33], [0.38, 0.97, s * 0.27], 0.047, suit, rider);
    rod([-0.22, 0.95, s * 0.1], [0.13, 0.82, s * 0.235], 0.088, suit, rider); rod([0.13, 0.82, s * 0.235], [-0.17, 0.5, s * 0.2], 0.062, suit, rider);
    rod([-0.19, 0.45, s * 0.2], [-0.03, 0.42, s * 0.21], 0.042, dark, rider);
  }
  return { root, tilt, sprung, rider, wheels, screen, fade(k) { for (const m of mats) m.opacity = 0.6 * k; } };
}
