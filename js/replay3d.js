// Replay 3D del giro: la moto corre sulla strada vera della mappa, con la forma, la larghezza e il rilievo
// veri (js/roadfit.js, js/world3d.js), e piega dei gradi misurati. La moto è quella del garage (js/bike3d.js).
// Con altri giri sulla stessa strada (fino a due) le moto stanno affiancate: si riparte alla pari prima di
// ogni curva. Si apre sopra la pagina del giro; Three.js (vendor/) si scarica solo qui.
import * as T from '../vendor/three.module.min.js';
import { esc, fmt1, fmt2, fmtInt, fmtDur, toast, sheet, shareFile, I, reducedMotion } from './ui.js';
import { leanGaugeSVG, setLeanGauge, setLeanMax, setLeanGhost } from './charts.js';
import { METRICS, colorAt } from './map.js';
import { curves, matchTracks } from './track.js';
import { buildPath, locate, poseAt, pairer } from './path3d.js';
import { World, lightAt, CREDIT } from './world3d.js';
import { makeBike } from './bike3d.js';

const RAD = Math.PI / 180, OTHERS = [0xb79bff, 0x54d6c6], CSS = ['#b79bff', '#54d6c6'];
const VIEWS = [['chase', 'Inseguimento'], ['helmet', 'Casco'], ['side', 'Fianco'], ['drone', 'Drone'], ['map', 'Dall\'alto']];
const RATES = [1, 2, 4, 0.5, 0.25];

// at: campione da cui partire; compare: [{ samples, title, look }] i giri da affiancare (al massimo due);
// pick: chiede un altro giro (restituisce { samples, title, look } o null); film: true registra subito il video
// della curva in at; look: tipo e colore della moto (js/bikes.js); started: data del giro, per la luce di quell'ora
export function openReplay({ samples, title, at = 0, compare = [], pick = null, film: autoFilm = false, look = null, started = null }) {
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
    <div class="r3-side"><canvas class="r3-map" id="r3map" width="10" height="10" aria-label="Mappa in scala, nord in alto"></canvas><div class="r3-gap" id="r3gap" hidden><small>Dalla partenza della curva</small><div id="r3gaps"></div></div></div>
    <p class="r3-load" id="r3load"><i></i><span>Carico la strada</span></p>
    <div class="r3-bot"><small class="r3-cr">${esc(CREDIT)}</small>
      <div class="r3-num"><div><b id="r3spd">0</b><small>km/h</small></div>${leanGaugeSVG()}<div class="r"><b id="r3g">0,00</b><small>G</small></div></div>
      <div class="r3-line"><canvas id="r3tl"></canvas><i id="r3cur"></i><input type="range" id="r3rng" min="0" max="1000" step="1" value="0" aria-label="Punto del giro"></div>
      <div class="r3-ctl"><button class="btn icon" id="r3prev" aria-label="Curva precedente">‹</button><button class="btn icon primary" id="r3play" aria-label="Avvia o ferma">${I.pause}</button><button class="btn icon" id="r3next" aria-label="Curva successiva">›</button><button class="btn" id="r3rate" aria-label="Velocità del replay">1×</button>${pick ? '<button class="btn grow" id="r3cmp" aria-label="Affianca un altro giro">Affianca</button>' : ''}</div>
    </div>`;
  box.prepend(canvas);
  document.body.appendChild(box);
  const q = s => box.querySelector(s);
  const txt = (s, v) => { const e = q(s); if (e._v !== v) { e._v = v; e.textContent = v; } };

  // ---------------------------------------------------------------- dati
  const A = buildPath(samples), cv = curves(samples), N = A.n;
  // tempo del replay: si saltano i buchi e le soste oltre 3 s
  const pt = new Float64Array(N);
  { let still = 0;
    for (let i = 1; i < N; i++) {
      const dt = A.t[i] - A.t[i - 1];
      still = A.s[i] < 4 ? still + dt : 0;
      pt[i] = pt[i - 1] + (dt >= 5000 || still > 3000 ? 0 : dt);
    } }
  const END = pt[N - 1] || 1, others = [];

  // ---------------------------------------------------------------- scena
  // la luce è quella dell'ora del giro: sole vero di quel giorno, in quel posto
  const L = lightAt(started ? Date.parse(started) + A.t[Math.min(N - 1, at)] : null, A.la0, A.lo0);
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(55, 1, 0.25, 16000);
  scene.fog = new T.Fog(L.horizon, 260, 8500); gl.toneMapping = T.NoToneMapping;
  const sky = new T.Mesh(new T.SphereGeometry(9000, 24, 14), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false, uniforms: { z: { value: L.zenith }, h: { value: L.horizon }, s: { value: L.sun }, d: { value: L.dir.clone().normalize() }, g: { value: L.night > 0.6 ? 0.12 : 0.5 } },
    vertexShader: 'varying vec3 v; void main() { v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 v; uniform vec3 z, h, s, d; uniform float g; void main() { vec3 n = normalize(v); float a = max(dot(n, d), 0.0); gl_FragColor = vec4(mix(h, z, pow(clamp(n.y * 1.35, 0.0, 1.0), 0.62)) + s * (pow(a, 420.0) * 1.2 + pow(a, 9.0) * 0.16) * g, 1.0); #include <colorspace_fragment> }'.replace('#include', '\n#include').replace('ment> }', 'ment>\n}'),
  }));
  sky.frustumCulled = false; scene.add(sky);
  scene.add(new T.HemisphereLight(L.up, L.down, L.fill));
  const sun = new T.DirectionalLight(L.sun, L.power); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.045;
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 190 }); scene.add(sun, sun.target);
  // di notte una luce di taglio stacca la moto dal fondo, e il faro illumina la strada davanti
  const lamp = L.night > 0.4 ? new T.SpotLight(0xfff1d6, 420, 95, 0.5, 0.75, 1.35) : null;
  if (lamp) { const rim = new T.DirectionalLight(0xa9c4ff, 0.7); rim.position.set(6, 4, -8); scene.add(rim, lamp, lamp.target); }
  gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap;
  // il cielo e il terreno riflessi su vernice e metallo
  { const e = new T.Scene(), g = new T.SphereGeometry(10, 24, 12), c = []; for (let i = 0; i < g.attributes.position.count; i++) { const y = g.attributes.position.getY(i) / 10, k = y > 0 ? L.horizon.clone().lerp(L.zenith, Math.sqrt(y)) : L.C.ground.clone().multiplyScalar(0.8); c.push(k.r, k.g, k.b); } g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); const m = new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide }); e.add(new T.Mesh(g, m)); const pm = new T.PMREMGenerator(gl); scene.environment = pm.fromScene(e).texture; pm.dispose(); g.dispose(); m.dispose(); }

  // alla corda di ogni curva il valore di piega tenuto, con la tacca rossa del massimo
  const signs = (c, x, y, z) => {
    const cn = document.createElement('canvas'); cn.width = 192; cn.height = 128;
    const g = cn.getContext('2d');
    g.fillStyle = '#0c0d10'; g.fillRect(0, 0, 192, 128); g.fillStyle = '#ff2a3d'; g.fillRect(0, 0, 192, 9);
    g.fillStyle = c.dir < 0 ? '#4da3ff' : '#ffb340'; g.font = '800 104px Archivo, "Arial Narrow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(fmtInt(c.lean) + '°', 104, 74, 176);
    const tx = new T.CanvasTexture(cn); tx.colorSpace = T.SRGBColorSpace;
    const sp = new T.Sprite(new T.SpriteMaterial({ map: tx, fog: false })), pole = new T.Mesh(new T.BoxGeometry(0.06, 2.5, 0.06), new T.MeshLambertMaterial({ color: 0x6c7079 })), gr = new T.Group();
    sp.scale.set(1.8, 1.2, 1); sp.position.set(x, y + 2.9, z); pole.position.set(x, y + 1.05, z); gr.add(sp, pole); return gr;
  };
  const vs = samples.map(METRICS.speed.get).sort((a, b) => a - b), lo = vs[Math.floor(vs.length * 0.02)], hi = vs[Math.floor(vs.length * 0.98)] || 1;
  const speedColor = v => new T.Color(colorAt((v - lo) / ((hi - lo) || 1)));
  let told = false;
  const world = new World({ scene, A, cv, light: L, speedColor, signs, onReady: p => { dirty = true; if (p.err && !told && alive) { told = true; toast('Mappa non raggiungibile: la strada è quella del GPS.'); } } });
  // da dove viene la strada che si sta vedendo: la mappa, o la traccia quando la mappa non è arrivata
  const source = () => (world.parts[world.now]?.err ? 'Strada dalla traccia GPS, senza mappa' : CREDIT);

  const me = makeBike(look); scene.add(me.root);
  // nomi dei paesi, dei valichi e delle cime vicine, sospesi sopra il posto
  let tags = [], tagAt = -1e9;
  function names(p) {
    if (T0 - tagAt < 4000 && T0 > tagAt && tags.length) return; tagAt = T0;
    const want = world.names(p.x, p.z, 2600).filter(n => n.d > 60).slice(0, 5), keep = new Set(want.map(n => n.name));
    tags = tags.filter(t => keep.has(t.name) || (scene.remove(t.o), t.o.material.map.dispose(), t.o.material.dispose(), false));
    for (const n of want) {
      if (tags.some(t => t.name === n.name)) continue;
      const cn = document.createElement('canvas'), g = cn.getContext('2d'), top = n.cls === 'peak' || n.cls === 'saddle' || n.ele ? `${n.name}${n.ele ? `  ${fmtInt(n.ele)} m` : ''}` : n.name, f = '600 34px Archivo, "Arial Narrow", sans-serif'; g.font = f; cn.width = Math.ceil(g.measureText(top).width) + 28; cn.height = 74;
      g.font = f; g.fillStyle = 'rgba(12,13,16,.78)'; g.fillRect(0, 0, cn.width, 50); g.fillRect(cn.width / 2 - 1.5, 50, 3, 24); g.fillStyle = '#eceef1'; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText(top, cn.width / 2, 26);
      const tx = new T.CanvasTexture(cn); tx.colorSpace = T.SRGBColorSpace; const o = new T.Sprite(new T.SpriteMaterial({ map: tx, fog: false, sizeAttenuation: false, depthTest: false, transparent: true })); o.center.set(0.5, 0); o.scale.set(cn.width / 74 * 0.05, 0.05, 1); o.renderOrder = 5;
      o.position.set(n.x, world.ground(n.x, n.z, true) + (n.ele ? 12 : 26), n.z); scene.add(o); tags.push({ name: n.name, o });
    }
  }

  // ---------------------------------------------------------------- affiancare altri giri
  function setCompare(c) {
    if (!c) return;
    const B = buildPath(c.samples), pair = pairer(A, matchTracks(samples, c.samples), cv, B);
    if (!pair.anchors.length) { toast('Nessun tratto in comune con quel giro.'); return; }
    // al terzo giro si sostituisce l'ultimo
    if (others.length === 2) { const o = others.pop(); scene.remove(o.bike.root); o.bike.dispose(); }
    const k = others.length, bike = makeBike(c.look, { ghost: OTHERS[k] }); scene.add(bike.root); others.push({ B, pair, bike, title: c.title });
    q('#r3gaps').innerHTML = others.map((o, i) => `<p><b data-g="${i}">0,0 s</b><span style="color:${CSS[i]}">${esc(o.title)}</span></p>`).join('');
    const b = q('#r3cmp'); if (b) { b.textContent = others.length === 1 ? 'Aggiungi' : 'Cambia'; b.setAttribute('aria-label', others.length === 1 ? 'Aggiungi un terzo giro' : 'Cambia il terzo giro'); }
    timeline(); dirty = true;
  }

  // ---------------------------------------------------------------- comandi
  let T0 = 0, playing = true, rate = 0, view = 0, dirty = true, alive = true, hint = 0, hold = true;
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
    others.forEach((o, j) => { g.fillStyle = CSS[j] + '2e'; for (const st of new Set(o.pair.anchors.map(a => a.st))) g.fillRect(X(pt[st.iA0]), others.length > 1 ? j * h / 2 : 0, X(pt[st.iA1]) - X(pt[st.iA0]), h / others.length); });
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
      cam.aspect = FW / FH; cam.fov = 58; cam.setViewOffset(FW, FH, 0, FH * 0.1, FW, FH); cam.updateProjectionMatrix(); dirty = true;
      return;
    }
    if (!w || !h) return;
    gl.setPixelRatio(Math.min(low ? 1 : 2, devicePixelRatio || 1)); gl.setSize(w, h, false);
    cam.aspect = w / h; cam.fov = w < h ? 62 : 46;
    // la moto resta sopra i comandi: si sposta il centro dell'inquadratura
    const bot = q('.r3-bot').offsetHeight; cam.setViewOffset(w, h, 0, w < h ? bot * 0.36 : bot * 0.2, w, h);
    const m = q('#r3map'), d = Math.min(2, devicePixelRatio || 1); m.width = m.height = Math.round(m.clientWidth * d) || 10;
    cam.updateProjectionMatrix(); timeline(); dirty = true;
  }
  const ro = new ResizeObserver(resize);
  const right = h => [Math.cos(h), Math.sin(h)], fwd = h => [Math.sin(h), -Math.cos(h)];
  const v3 = new T.Vector3(), aim = new T.Vector3(), target = new T.Vector3(), eye = new T.Vector3();
  // pendenza della strada lì (rad), su ±3 m
  function slope(i) { let a = i, b = i; while (a > 0 && A.cum[i] - A.cum[a] < 3 && A.seg[a - 1] === A.seg[i]) a--; while (b < N - 1 && A.cum[b] - A.cum[i] < 3 && A.seg[b + 1] === A.seg[i]) b++; const d = A.cum[b] - A.cum[a]; return d > 1 ? Math.atan((A.y[b] - A.y[a]) / d) : 0; }
  function place(bk, p, side, up, dt) {
    const [rx, rz] = right(p.hd), o = (p.lane || 0) + side;
    bk.root.position.set(p.x + rx * o, p.y + 0.02, p.z + rz * o); bk.root.rotation.set(up, -p.hd, 0, 'YXZ');
    bk.tilt.rotation.z = -p.lean * RAD;
    bk.sprung.rotation.x = Math.max(-0.05, Math.min(0.06, p.gy * 0.09));    // in frenata si siede davanti, col gas dietro
    bk.rider.rotation.z = -p.body * RAD; bk.rider.position.x = p.body * 0.008;
    bk.wheels.forEach((w, k) => { w.rotation.x -= p.s / 3.6 / bk.radius[k] * dt; });
    bk.brake(p.gy < -0.14);
  }
  let mySide = 0, grade = 0;
  function draw(dt) {
    const loc = locate(pt, T0, hint); hint = loc.i;
    const wait = !world.want(loc.i); if (wait !== hold || q('#r3load').hidden === wait) { hold = wait; q('#r3load').hidden = !wait; }
    if (wait) { numbers(poseAt(A, loc), loc); return; }
    const p = poseAt(A, loc), tA = A.t[loc.i] + (A.t[Math.min(N - 1, loc.i + 1)] - A.t[loc.i]) * loc.f, move = playing ? dt * speed() : 0;
    world.update(p.x, p.z, p.y, snap || !!film || !playing);
    const near = others.map(o => o.pair.at(tA, loc.i)), n = near.filter(Boolean).length, W = Math.min(0.85, p.w / 7) * (n > 1 ? 1.25 : 1), k = snap ? 1 : 1 - Math.exp(-dt * 3);
    mySide += ((n ? -W : 0) - mySide) * k; grade += (slope(loc.i) - grade) * (snap ? 1 : 1 - Math.exp(-dt * 6));
    place(me, p, mySide, grade, move);
    let slot = 0, first = null;
    others.forEach((o, j) => {
      const r = near[j]; o.bike.root.visible = !!r; const v = q(`[data-g="${j}"]`); if (v) v.parentNode.hidden = !r; if (!r) return;
      const g = poseAt(o.B, r.q), l = locate(A.cum, r.d, loc.i), s = poseAt(A, l);
      slot++; place(o.bike, { ...g, x: s.x, y: s.y, z: s.z, hd: s.hd, lane: s.lane, w: s.w }, n > 1 ? (slot - 1) * W : W, slope(l.i), move);
      if (first == null) first = g.lean;
      const t = `${r.gap < -0.05 ? '−' : r.gap > 0.05 ? '+' : ''}${fmt1(Math.abs(r.gap))} s`; if (v && v._v !== t) { v._v = v.textContent = t; v.className = r.gap > 0.15 ? 'ok' : r.gap < -0.15 ? 'ko' : ''; }
      // appena ripartiti alla pari l'altro compare dal nulla: si sfuma
      o.bike.fade(Math.min(1, r.since / 500));
    });
    setLeanGhost(box, first); q('#r3gap').hidden = !n;
    names(p); camera(p, dt, n);
    sun.position.copy(me.root.position).addScaledVector(L.dir, 95); sun.target.position.copy(me.root.position);
    if (lamp) { const [lx, lz] = fwd(p.hd), m = me.root.position; lamp.position.set(m.x + lx * 0.9, m.y + 0.95, m.z + lz * 0.9); lamp.target.position.set(m.x + lx * 24, m.y + 0.2 + Math.tan(grade) * 24, m.z + lz * 24); }
    sky.position.copy(cam.position); gl.render(scene, cam);
    if (film) filmFrame(p); else if (!q('.r3-side').hidden) { const m = q('#r3map'); world.plan(m.getContext('2d'), p, m.width, 0, 0, m.width / Math.max(1, m.clientWidth)); }
    numbers(p, loc);
  }
  function numbers(p, loc) {
    txt('#r3spd', fmtInt(p.s)); txt('#r3g', fmt2(Math.hypot(p.gx, p.gy))); setLeanGauge(box, p.lean);
    const nc = cv.findIndex(c => loc.i >= c.i0 && loc.i <= c.i1);
    txt('.r3-cr', source());
    txt('#r3sub', `${fmtDur(A.t[loc.i] / 1000)} · ${fmt1(A.cum[loc.i] / 1000)} km${nc >= 0 ? ` · curva ${nc + 1} di ${cv.length}` : ''}`);
    q('#r3cur').style.left = T0 / END * 100 + '%';
    if (document.activeElement !== rng || playing) rng.value = T0 / END * 1000;
  }
  // Inquadrature: [giro attorno alla moto, distanza, altezza (rad), quanto si guarda avanti]
  const SHOT = { chase: [0, 6.6, 0.26, 5], side: [Math.PI / 2 - 0.25, 5, 0.14, 0], drone: [0, 52, 0.62, 14] };
  const wide = f => { if (cam.fov !== f) { cam.fov = f; cam.updateProjectionMatrix(); } };
  function camera(p, dt, duo) {
    const k = VIEWS[view][0], at = target.copy(me.root.position);
    if (duo) { const [rx, rz] = right(p.hd); at.x -= rx * mySide; at.z -= rz * mySide; }           // più moto: si inquadra il mezzo
    for (const f of world.fans) f.visible = k !== 'side' && !low;     // di fianco starebbe davanti alla moto
    for (const t of tags) t.o.visible = k !== 'side' && k !== 'helmet' && !film;
    if (cy == null || snap) cy = p.hd;
    // la vista segue la direzione con un po' di ritardo: si vede la moto girare
    const lag = snap || reducedMotion() ? 1 : 1 - Math.exp(-dt * speed() * 3.2); cy += (p.hd - cy) * lag;
    cam.up.set(0, 1, 0); me.rider.visible = true; if (me.screen) me.screen.visible = k !== 'helmet';
    if (k === 'helmet') {
      me.rider.visible = false; me.root.updateMatrixWorld(); v3.copy(me.eye); v3.z += 0.46; v3.y += 0.05; me.tilt.localToWorld(v3);
      const h = p.hd + orb.yaw, [fx, fz] = fwd(h), [rx, rz] = right(h), r = p.lean * RAD * 0.55;
      aim.set(v3.x + fx * 10, v3.y - 3.4 + Math.tan(grade) * 10 - orb.pitch * 8, v3.z + fz * 10); wide(cam.aspect < 1 ? 84 : 64);
      cam.up.set(rx * Math.sin(r), Math.cos(r), rz * Math.sin(r)); cam.position.copy(v3); cam.lookAt(aim); snap = false; return;
    }
    wide(film ? 58 : cam.aspect < 1 ? 62 : 46);
    if (k === 'map') {      // come la mappa: nord in alto, in scala
      const h = 210 * orb.zoom; cam.up.set(0, 0, -1); cam.position.set(at.x, at.y + h, at.z + 0.01); cam.lookAt(at); snap = false; return;
    }
    // finito di girare attorno col dito, mentre va si torna piano dietro la moto
    if (playing && !ptr.size && performance.now() - lastDrag > 4000) { const b = Math.exp(-dt * 1.2); orb.yaw *= b; orb.pitch *= b; }
    let [yaw, dist, el, lk] = SHOT[k];
    if (film) [yaw, dist, el, lk] = filmShot();
    const h = cy + yaw + orb.yaw, flat = Math.max(0, 1 - Math.abs(yaw + orb.yaw) / 0.9), e = Math.max(-0.05, Math.min(1.5, el + orb.pitch - (dist < 12 ? grade * 0.7 * flat : 0))), d = dist * orb.zoom * (duo && cam.aspect < 1 && k === 'chase' ? 1.15 + duo * 0.12 : 1), [fx, fz] = fwd(h), [ax, az] = fwd(cy);
    const ahead = lk * Math.max(0, 1 - Math.abs(orb.yaw) / 0.8);      // girando attorno si guarda la moto, non la strada davanti
    aim.set(at.x + ax * ahead, at.y + 0.85 + Math.tan(grade) * ahead, at.z + az * ahead);
    eye.set(at.x - fx * Math.cos(e) * d, at.y + 0.6 + Math.sin(e) * d, at.z - fz * Math.cos(e) * d);
    eye.y = Math.max(eye.y, world.surface(eye.x, eye.z) + 0.7);       // mai sotto il terreno
    cam.position.copy(eye); cam.lookAt(aim); snap = false;
  }

  // ---------------------------------------------------------------- video di una curva
  // Verticale, 720×1280: la scena 3D più i numeri misurati e la mappa in scala. Si parte dall'alto, si scende
  // dietro la moto, rallentatore alla corda. Si registra in tempo reale dal disegno (captureStream +
  // MediaRecorder): niente server, niente librerie.
  const FW = 720, FH = 1280, SLOW = 0.35, IN = 2400;
  const mime = typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream ? null
    : ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)) || null;
  let film = null, soon = false;
  const speed = () => film ? film.rate : RATES[rate], S3 = u => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  function filmShot() {
    const f = film, u = S3((T0 - f.t0) / IN), out = S3((T0 - f.t1 + 1500) / 1500), side = S3(1 - Math.abs(T0 - f.apex - 150) / 1900), low = [f.c.dir * 0.55 * side, 6.6 - 1.1 * side, 0.26 - 0.05 * side, 5 - 4.7 * side];
    // dall'alto la distanza cala come un tuffo (in scala logaritmica), non a velocità costante
    const s = mix([0.5 * f.c.dir, 0, 1.02, 0], low, u); s[1] = Math.exp(mix([Math.log(170)], [Math.log(low[1])], u)[0]);
    return out ? [s[0], s[1] * (1 + 3.2 * out), s[2] + 0.42 * out, s[3]] : s;
  }
  q('#r3film').hidden = !mime || !cv.length;
  async function startFilm() {
    if (film || soon || !mime || !cv.length) return;
    // la curva in cui si è, o la prossima
    const i = locate(pt, T0, hint).i, k = Math.max(0, cv.findIndex(c => c.i1 >= i)), c = cv[k];
    const t0 = Math.max(curveStart(c) - 600, pt[c.apex] - 7500, 0), t1 = Math.min(END, pt[c.i1] + 2600, pt[c.apex] + 8000), was = { T0, view, rate, playing };
    // prima si carica tutta la strada del video, così non si ferma a metà
    soon = true; q('#r3film').disabled = true; seek(t0);
    const from = performance.now(), i0 = locate(pt, t0).i, i1 = locate(pt, t1).i;
    while (alive && !(world.want(i1) && world.want(i0)) && performance.now() - from < 20000) await new Promise(r => setTimeout(r, 120));
    await document.fonts?.load?.('800 60px Archivo').catch(() => {}); soon = false; q('#r3film').disabled = false; if (!alive) return;
    const cn = document.createElement('canvas'); cn.width = FW; cn.height = FH;
    let rec;
    try { rec = new MediaRecorder(cn.captureStream(30), { mimeType: mime, videoBitsPerSecond: 9e6 }); }
    catch { toast('Questo browser non riesce a registrare il video.'); return; }
    const parts = [];
    rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    rec.onstop = () => { const ok = film?.ok; endFilm(); if (ok && alive) videoSheet(new Blob(parts, { type: mime.split(';')[0] }), k, c); };
    film = { c, k, cn, g: cn.getContext('2d'), rec, t0, t1, apex: pt[c.apex], rate: 1, ok: false, was };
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
    const top = g.createLinearGradient(0, 0, 0, 230), bot = g.createLinearGradient(0, FH - 470, 0, FH);
    top.addColorStop(0, 'rgba(7,8,10,.82)'); top.addColorStop(1, 'rgba(7,8,10,0)'); bot.addColorStop(0, 'rgba(7,8,10,0)'); bot.addColorStop(0.42, 'rgba(7,8,10,.84)'); bot.addColorStop(1, 'rgba(7,8,10,.95)');
    g.fillStyle = top; g.fillRect(0, 0, FW, 230); g.fillStyle = bot; g.fillRect(0, FH - 470, FW, 470);
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left'; g.fillStyle = '#eceef1'; font(60); g.fillText(c.dir < 0 ? 'Curva a sinistra' : 'Curva a destra', 44, 104, FW - 88);
    font(28, 500); g.fillStyle = '#c3c7cf'; g.fillText(title, 44, 146, FW - 88);
    if (film.rate < 1) { g.textAlign = 'right'; g.fillStyle = '#eceef1'; g.fillText('rallentatore', FW - 44, 104); }
    // la mappa in scala: la forma della curva è quella vera
    world.plan(g, p, 196, FW - 240, 176, 1.75);
    // piega grande al centro, velocità e G ai lati
    g.textAlign = 'center'; font(230); g.fillStyle = a < 1 ? '#eceef1' : side; g.fillText(Math.round(a) + '°', FW / 2 + 16, FH - 190);
    font(92); g.fillStyle = '#eceef1'; g.textAlign = 'left'; g.fillText(fmtInt(p.s), 44, FH - 190); g.textAlign = 'right'; g.fillText(fmt2(Math.hypot(p.gx, p.gy)), FW - 44, FH - 190);
    font(26, 500); g.fillStyle = '#a4a8b1'; g.textAlign = 'left'; g.fillText('km/h', 44, FH - 152); g.textAlign = 'right'; g.fillText('G', FW - 44, FH - 152);
    // riga della piega da -50 a 50 gradi; in rosso il massimo tenuto della curva, da quando lo si è raggiunto
    const X = l => FW / 2 + Math.max(-50, Math.min(50, l)) / 50 * (FW / 2 - 44), y = FH - 112;
    g.fillStyle = '#3a3d45'; g.fillRect(44, y, FW - 88, 4);
    for (let d = -50; d <= 50; d += 10) g.fillRect(X(d) - 1, y - 8, 2, 20);
    g.fillStyle = side; g.fillRect(Math.min(X(0), X(p.lean)), y - 5, Math.abs(X(p.lean) - X(0)), 14);
    if (T0 >= film.apex) { g.fillStyle = '#ff2a3d'; g.fillRect(X(c.dir * c.lean) - 3, y - 18, 6, 40); }
    font(24, 500); g.fillStyle = '#a4a8b1'; g.textAlign = 'left'; g.fillText('Piega misurata dal giroscopio', 44, FH - 54); font(19, 500); g.fillText(source() === CREDIT ? 'Mappa ' + CREDIT : source(), 44, FH - 26, FW - 230); font(40); g.fillStyle = '#eceef1'; g.textAlign = 'right'; g.fillText('PIEGA', FW - 44, FH - 42);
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
    if (playing && !hold && !soon) { T0 += dt * 1000 * speed(); if (T0 >= END) { T0 = END; setPlay(false); } dirty = true; }
    if (!dirty && !hold) return;
    dirty = false;
    draw(dt);
    // telefono in affanno (sotto i 28 fotogrammi al secondo per un po'): meno punti, meno alberi, niente ombre
    if (!low && playing && !film && !hold) { slow = dt > 0.036 ? slow + 1 : Math.max(0, slow - 2); if (slow > 45) { low = true; world.lite(); gl.shadowMap.enabled = false; sun.castShadow = false; scene.traverse(o => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; }); resize(); } }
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
    world.dispose(); scene.traverse(o => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) { m.map?.dispose(); m.dispose(); } });
    scene.environment?.dispose(); sun.shadow.map?.dispose(); gl.dispose(); gl.forceContextLoss(); box.remove();
  }
  q('#r3x').onclick = close;

  // si parte poco prima del punto scelto, dentro la frenata della sua curva
  const c0 = cv.find(c => at >= c.i0 - 1 && at <= c.i1 + 1);
  if (c0) seek(curveStart(c0)); else seek(pt[Math.min(N - 1, Math.max(0, at))]);
  ro.observe(box);
  for (const c of [].concat(compare || []).slice(0, 2)) setCompare(c);
  if (autoFilm) startFilm();
  raf = requestAnimationFrame(frame);
  return { close, destroy, setCompare, get time() { return T0; }, seek, film: startFilm, info: () => ({ film: !!film, mime, ...gl.info.render, curves: cv.length, paired: others.length, hold, low, part: world.parts[world.now] && { state: world.parts[world.now].state, fit: world.parts[world.now].fit, dem: world.parts[world.now].dem, err: world.parts[world.now].err?.message }, night: L.night, el: L.el }), world, A };
}
