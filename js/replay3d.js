// Replay 3D del giro: la moto corre sulla strada vera della mappa, con la forma, la larghezza e il rilievo veri
// (js/roadfit.js, js/world3d.js), piega dei gradi misurati e il pilota si sposta dei centimetri stimati dai dati
// (js/body.js, js/rider3d.js). Stesso foglio di misura delle altre pagine: carta, righe, un numero grande.
// Con altri giri sulla stessa strada (fino a due) le moto stanno affiancate: si riparte alla pari prima di
// ogni curva. Si apre sopra la pagina del giro; Three.js (vendor/) si scarica solo qui.
import * as T from '../vendor/three.module.min.js';
import { esc, fmt1, fmt2, fmtInt, fmtDur, toast, sheet, shareFile, I, reducedMotion, leanStrip, fmtUp } from './ui.js';
import { METRICS, GRADIENT, colorAt } from './map.js';
import { curves, matchTracks } from './track.js';
import { rideBody, bodyTrack, bodyHelp } from './body.js';
import { buildPath, locate, poseAt, pairer } from './path3d.js';
import { World, CREDIT } from './world3d.js';
import { INK, sheet3d } from './theme.js';
import { makeBike, makeScale, makeAxis, uEdge, uPx } from './bike3d.js';
import { $t } from './i18n.js';

const RAD = Math.PI / 180;
const VIEWS = [['chase', $t('Dietro')], ['front', $t('Davanti')], ['side', $t('Fianco')], ['helmet', $t('Casco')], ['drone', $t('Drone')]];
const RATES = [1, 2, 4, 0.5, 0.25];

// at: campione da cui partire; compare: [{ samples, title, look }] i giri da affiancare (al massimo due);
// pick: chiede un altro giro (restituisce { samples, title, look } o null); film: true registra subito il video
// della curva in at; look: tipo e colore della moto (js/bikes.js)
export function openReplay({ samples, title, at = 0, compare = [], pick = null, film: autoFilm = false, look = null }) {
  let gl; sheet3d();
  const canvas = document.createElement('canvas'), OTHER = INK.cmp;      // gli stessi colori del confronto nella pagina del giro
  try { gl = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); }
  catch { toast($t('Questo telefono non riesce a disegnare in 3D.')); return null; }

  // ---------------------------------------------------------------- pagina
  const box = document.createElement('div');
  box.className = 'r3d'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', $t('Replay 3D'));
  box.innerHTML = `
    <header class="r3-top"><button class="btn icon ghost back" id="r3x" aria-label="${$t('Chiudi')}">${I.back}</button><div class="r3-t"><b>${esc(title)}</b><span id="r3sub"></span></div><button class="btn sm" id="r3film" hidden>${$t('Video')}</button></header>
    <div class="seg r3-views" id="r3view" role="group" aria-label="${$t('Inquadratura')}">${VIEWS.map(([, n], k) => `<button data-v="${k}">${n}</button>`).join('')}</div>
    <div class="r3-fig" id="r3fig"><canvas class="r3-map" id="r3map" width="10" height="10" role="img" aria-label="${$t('Mappa in scala, nord in alto')}"></canvas><div class="r3-gap" id="r3gap" hidden><small>${$t('Dalla partenza della curva')}</small><div id="r3gaps"></div></div>
      <p class="wait r3-load" id="r3load">${$t('Carico la strada')}</p><div class="r3-foot"><div class="scale"><i class="grad" style="background:${GRADIENT}"></i><span class="ends"><span id="r3lo"></span><span id="r3hi"></span></span></div><small class="r3-cr">${esc(CREDIT)}</small></div></div>
    <div class="r3-bot">
      <div class="r3-num"><div class="r3-lean"><b id="r3lean">0°</b><small id="r3side">${$t('dritto')}</small></div><div><b id="r3spd">0</b><small>km/h</small></div><div><b id="r3g">0,00</b><small>G</small></div><div id="r3bodyb"><b><span id="r3body">–</span><i id="r3cm">cm</i></b><small><button class="lnk" id="r3bodyl">${$t('corpo')}</button></small></div></div>
      <div class="r3-strip" aria-hidden="true">${leanStrip(0, 0)}<i id="r3bar"></i><i id="r3gh" hidden></i><i id="r3max" hidden></i></div>
      <div class="r3-line"><canvas id="r3tl"></canvas><i id="r3cur"></i><input type="range" id="r3rng" min="0" max="1000" step="1" value="0" aria-label="${$t('Punto del giro')}"></div>
      <div class="r3-ctl"><button class="btn icon" id="r3prev" aria-label="${$t('Curva precedente')}">${I.back}</button><button class="btn icon primary" id="r3play" aria-label="${$t('Avvia o ferma')}">${I.pause}</button><button class="btn icon" id="r3next" aria-label="${$t('Curva successiva')}">${I.fwd}</button><button class="btn" id="r3rate" aria-label="${$t('Velocità del replay')}">1×</button>${pick ? `<button class="btn grow" id="r3cmp" aria-label="${$t('Affianca un altro giro')}">${$t('Affianca')}</button>` : ''}</div>
      <p class="r3-how">${$t`Misurati: piega, velocità e G. Stimato dall'accelerometro: il corpo. Dalla mappa: forma e rilievo della strada; la larghezza è quella tipica di quel tipo di strada. Su moto e pilota c'è una linea ogni 10 cm.<br>Spazio ferma e riparte, le frecce cambiano curva.`}</p>
    </div>
    <div class="r3-rec" id="r3rec" hidden><b>${$t('Registro il video')}</b><div class="progress"><i></i></div><button class="btn sm" id="r3stop">${$t('Annulla')}</button></div>`;
  document.body.appendChild(box);
  const q = s => box.querySelector(s), fig = q('#r3fig'); fig.prepend(canvas);
  const txt = (s, v) => { const e = q(s); if (e._v !== v) { e._v = v; e.textContent = v; } };

  // ---------------------------------------------------------------- dati
  const A = buildPath(samples), cv = curves(samples), N = A.n, body = rideBody(samples, cv, look);
  A.body = bodyTrack(samples, cv, body); q('#r3bodyb').hidden = !body.list.some(Boolean);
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
  // Carta fino all'orizzonte. La luce è tarata perché un piano orizzontale sia del colore esatto della pagina, e viene sempre
  // dall'alto a sinistra di chi guarda, come nelle carte in rilievo.
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, 1, 9000), SUN = 1.25, EL = 52 * RAD;
  scene.background = new T.Color(INK.paper); scene.fog = new T.Fog(INK.paper, 160, 5200); gl.toneMapping = T.NoToneMapping;
  scene.add(new T.AmbientLight('#fff', Math.PI - SUN * Math.sin(EL)));
  const sun = new T.DirectionalLight('#fff', SUN); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -3.6, right: 3.6, top: 3.6, bottom: -3.6, near: 1, far: 40 }); scene.add(sun, sun.target);
  gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap;

  // alla corda di ogni curva il valore di piega tenuto, con la tacca rossa del massimo: un cartello alto quanto quelli veri
  const sign = (c, x, y, z) => {
    const cn = document.createElement('canvas'); cn.width = 232; cn.height = 160;
    const g = cn.getContext('2d');
    g.fillStyle = INK.paper; g.fillRect(0, 0, 232, 160); g.strokeStyle = INK.text; g.lineWidth = 6; g.strokeRect(3, 3, 226, 154); g.fillStyle = INK.max; g.fillRect(108, 0, 16, 34);
    g.fillStyle = c.dir < 0 ? INK.left : INK.right; font(g, 118); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(fmtInt(c.lean) + '°', 124, 140, 200);
    const tx = new T.CanvasTexture(cn); tx.colorSpace = T.SRGBColorSpace; tx.anisotropy = 4;
    const sp = new T.Sprite(new T.SpriteMaterial({ map: tx, fog: false })), pole = new T.Mesh(new T.BoxGeometry(0.05, 1.5, 0.05), poleMat), gr = new T.Group();
    sp.scale.set(1.16, 0.8, 1); sp.position.set(x, y + 1.9, z); pole.position.set(x, y + 0.75, z); gr.add(sp, pole); return gr;
  };
  const poleMat = new T.MeshBasicMaterial({ color: INK.text });
  const vs = samples.map(METRICS.speed.get).sort((a, b) => a - b), lo = vs[Math.floor(vs.length * 0.02)], hi = vs[Math.floor(vs.length * 0.98)] || 1;
  const speedColor = v => new T.Color(colorAt((v - lo) / ((hi - lo) || 1))); txt('#r3lo', fmtInt(lo)); txt('#r3hi', fmtInt(hi) + ' km/h');
  let told = false;
  const world = new World({ scene, A, cv, speedColor, sign, onReady: p => { dirty = true; if (p.err && !told && alive) { told = true; toast($t('Mappa non raggiungibile: la strada è quella del GPS.')); } } });
  // da dove viene la strada che si sta vedendo: la mappa, o la traccia quando la mappa non è arrivata
  const source = () => (world.parts[world.now]?.err ? $t('Strada dalla traccia GPS, senza mappa') : CREDIT);

  const me = makeBike(look), scale = makeScale({ left: INK.left, right: INK.right, max: INK.max, ink: INK.text, tick: INK.tick2 }), axis = makeAxis(INK.text, INK.paper); scene.add(me.root); me.root.add(scale.root); me.tilt.add(axis.root);
  // nomi dei paesi, dei valichi e delle cime vicine, sospesi sopra il posto
  let tags = [], tagAt = -1e9;
  function names(p) {
    if (T0 - tagAt < 4000 && T0 > tagAt && tags.length) return; tagAt = T0;
    const want = world.names(p.x, p.z, 2600).filter(n => n.d > 60).slice(0, 5), keep = new Set(want.map(n => n.name));
    tags = tags.filter(t => keep.has(t.name) || (scene.remove(t.o), t.o.material.map.dispose(), t.o.material.dispose(), false));
    for (const n of want) {
      if (tags.some(t => t.name === n.name)) continue;
      const cn = document.createElement('canvas'), g = cn.getContext('2d'), top = n.ele ? `${n.name}  ${fmtInt(n.ele)} m` : n.name, f = '600 34px Archivo, "Arial Narrow", sans-serif'; g.font = f; cn.width = Math.ceil(g.measureText(top).width) + 20; cn.height = 74;
      g.font = f; g.fillStyle = INK.veil; g.fillRect(0, 0, cn.width, 48); g.fillStyle = INK.text; g.fillRect(0, 46, cn.width, 2); g.fillRect(cn.width / 2 - 1, 46, 2, 28); g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText(top, cn.width / 2, 24);
      const tx = new T.CanvasTexture(cn); tx.colorSpace = T.SRGBColorSpace; const o = new T.Sprite(new T.SpriteMaterial({ map: tx, fog: false, sizeAttenuation: false, depthTest: false, transparent: true })); o.center.set(0.5, 0); o.renderOrder = -1; o.userData.w = cn.width / 74;
      o.position.set(n.x, world.ground(n.x, n.z, true) + (n.ele ? 12 : 26), n.z); scene.add(o); tags.push({ name: n.name, o });
    }
  }

  // ---------------------------------------------------------------- affiancare altri giri
  function setCompare(c) {
    if (!c) return;
    const B = buildPath(c.samples), pair = pairer(A, matchTracks(samples, c.samples), cv, B);
    if (!pair.anchors.length) { toast($t('Nessun tratto in comune con quel giro.')); return; }
    { const v = curves(c.samples); B.body = bodyTrack(c.samples, v, rideBody(c.samples, v, c.look)); }
    // al terzo giro si sostituisce l'ultimo
    if (others.length === 2) { const o = others.pop(); scene.remove(o.bike.root); o.bike.dispose(); }
    const k = others.length, bike = makeBike(c.look, { ghost: OTHER[k] }); scene.add(bike.root); others.push({ B, pair, bike, title: c.title });
    q('#r3gaps').innerHTML = others.map((o, i) => `<p><b data-g="${i}">0,0 s</b><span style="color:${OTHER[i]}">${esc(o.title)}</span></p>`).join('');
    const b = q('#r3cmp'); if (b) { b.textContent = others.length === 1 ? $t('Aggiungi') : $t('Cambia'); b.setAttribute('aria-label', others.length === 1 ? $t('Aggiungi un terzo giro') : $t('Cambia il terzo giro')); }
    timeline(); dirty = true;
  }

  // ---------------------------------------------------------------- comandi
  let T0 = 0, playing = true, rate = 0, view = 0, dirty = true, alive = true, hint = 0, hold = true;
  let orb = { yaw: 0, pitch: 0, zoom: 1 }, cy = null, snap = true, lastDrag = 0;
  let goal = -1;      // la curva scelta: si parte prima della sua frenata, che può stare ancora dentro la curva di prima
  const seek = (t, k = -1) => { T0 = Math.max(0, Math.min(END, t)); goal = k; snap = true; dirty = true; }, toCurve = k => seek(curveStart(cv[k]), k);
  const setPlay = v => { playing = v; q('#r3play').innerHTML = v ? I.pause : I.play; if (v && T0 >= END - 50) seek(0); };
  const curveStart = c => pt[c.brake ? Math.min(c.brake.b0, c.i0) : c.i0] - 2500;
  const jump = dir => {
    if (!cv.length) return;
    const list = cv.map(curveStart);
    const k = dir > 0 ? list.findIndex(t => t > T0 + 200) : list.findLastIndex(t => t < T0 - 1500);
    toCurve(k < 0 ? (dir > 0 ? 0 : list.length - 1) : k);
  };
  const setView = k => { view = k; orb = { yaw: 0, pitch: 0, zoom: 1 }; snap = true; dirty = true; fig.dataset.v = VIEWS[k][0]; for (const b of q('#r3view').children) { const on = +b.dataset.v === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); } };
  setView(0); q('#r3view').onclick = e => { const b = e.target.closest('[data-v]'); if (b) setView(+b.dataset.v); };
  q('#r3play').onclick = () => setPlay(!playing);
  q('#r3bodyl').onclick = () => { setPlay(false); sheet(bodyHelp(body.rough)); };
  q('#r3prev').onclick = () => jump(-1); q('#r3next').onclick = () => jump(1);
  q('#r3rate').onclick = () => { rate = (rate + 1) % RATES.length; q('#r3rate').textContent = fmtUp(RATES[rate], 2) + '×'; };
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
    others.forEach((o, j) => { g.fillStyle = OTHER[j] + '24'; for (const st of new Set(o.pair.anchors.map(a => a.st))) g.fillRect(X(pt[st.iA0]), others.length > 1 ? j * h / 2 : 0, X(pt[st.iA1]) - X(pt[st.iA0]), h / others.length); });
    // ogni campione arriva fino al prossimo: nei giri corti ci sono più punti sullo schermo che campioni
    for (let i = 0; i < N; i++) { const a = Math.floor(X(pt[i])), b = Math.max(a + 1, Math.floor(X(pt[Math.min(N - 1, i + 1)]))), l = A.lean[i]; for (let k = a; k < Math.min(b, Math.ceil(w)); k++) { if (l < 0) col[2 * k] = Math.max(col[2 * k], -l); else col[2 * k + 1] = Math.max(col[2 * k + 1], l); } }
    const S = (mid - 4) / Math.max(30, ...cv.map(c => c.lean));
    for (let k = 0; k < w; k++) { g.fillStyle = INK.left; g.fillRect(k, mid - col[2 * k] * S, 1, col[2 * k] * S); g.fillStyle = INK.right; g.fillRect(k, mid, 1, col[2 * k + 1] * S); }
    g.fillStyle = INK.tick2; g.fillRect(0, mid - 0.5, w, 1);
    g.fillStyle = INK.max;
    for (const d of [-1, 1]) { const b = cv.filter(x => x.dir === d).sort((a, b) => b.lean - a.lean)[0]; if (b) g.fillRect(X(pt[b.apex]) - 3, mid - (d < 0 ? 1 : -1) * b.lean * S - 1.5, 7, 3); }
  }

  // ---------------------------------------------------------------- disegno
  function resize() {
    const w = fig.clientWidth, h = fig.clientHeight;
    if (film) { gl.setPixelRatio(1); gl.setSize(FW, FG, false); cam.aspect = FW / FG; cam.updateProjectionMatrix(); dirty = true; return; }      // il video ha la sua misura, qualunque sia lo schermo
    if (!w || !h) return;
    gl.setPixelRatio(Math.min(low ? 1 : 2, devicePixelRatio || 1)); gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
    const m = q('#r3map'), d = Math.min(2, devicePixelRatio || 1); m.width = m.height = Math.round(m.clientWidth * d) || 10;
    timeline(); dirty = true;
  }
  const ro = new ResizeObserver(resize);
  const right = h => [Math.cos(h), Math.sin(h)], fwd = h => [Math.sin(h), -Math.cos(h)];
  const v3 = new T.Vector3(), aim = new T.Vector3(), target = new T.Vector3(), eye = new T.Vector3();
  // pendenza della strada lì (rad), su ±3 m
  function slope(i) { let a = i, b = i; while (a > 0 && A.cum[i] - A.cum[a] < 3 && A.seg[a - 1] === A.seg[i]) a--; while (b < N - 1 && A.cum[b] - A.cum[i] < 3 && A.seg[b + 1] === A.seg[i]) b++; const d = A.cum[b] - A.cum[a]; return d > 1 ? Math.atan((A.y[b] - A.y[a]) / d) : 0; }
  // dove guarda chi guida: la strada fra poco più di un secondo
  const gaze = (B, i, f, hd) => { const at = k => B.hd[Math.min(B.n - 1, k)], j = i + 13; return B.seg[Math.min(B.n - 1, j + 1)] === B.seg[i] ? Math.max(-0.75, Math.min(0.75, (at(j) + (at(j + 1) - at(j)) * f - hd) * 0.85)) : 0; };
  function place(bk, p, side, up, dt, lookAt) {
    const [rx, rz] = right(p.hd), o = (p.lane || 0) + side;
    bk.root.position.set(p.x + rx * o, p.y + 0.02, p.z + rz * o); bk.root.rotation.set(up, -p.hd, 0, 'YXZ');
    bk.tilt.rotation.z = -p.lean * RAD;
    bk.sprung.rotation.x = Math.max(-0.05, Math.min(0.06, p.gy * 0.09));    // in frenata si siede davanti, col gas dietro
    bk.rider.pose(p.body, p.lean, lookAt);
    bk.wheels.forEach((w, k) => { w.rotation.x -= p.s / 3.6 / bk.radius[k] * dt; });
    bk.brake(p.gy < -0.14);
  }
  // curva in cui si è, e il suo massimo da quando è stato raggiunto (resta un paio di secondi dopo l'uscita)
  const curveAt = i => cv.findIndex(c => i >= c.i0 && i <= c.i1);
  const topAt = i => { if (film) return T0 >= film.apex ? film.c.dir * film.c.lean : 0; const c = cv.findLast(c => c.apex <= i); return c && pt[i] - pt[c.i1] < 1800 ? c.dir * c.lean : 0; };
  let mySide = 0, grade = 0;
  function draw(dt) {
    const loc = locate(pt, T0, hint); hint = loc.i;
    const wait = !world.want(loc.i); if (wait !== hold || q('#r3load').hidden === wait) { hold = wait; q('#r3load').hidden = !wait; canvas.style.visibility = wait ? 'hidden' : ''; }
    if (wait) { numbers(poseAt(A, loc), loc, null); return; }
    const p = poseAt(A, loc), tA = A.t[loc.i] + (A.t[Math.min(N - 1, loc.i + 1)] - A.t[loc.i]) * loc.f, move = playing ? dt * speed() : 0;
    world.update(p.x, p.z, p.y, snap || !!film || !playing, playing ? p.s / 3.6 * Math.min(1, speed()) : 0);
    const near = others.map(o => o.pair.at(tA, loc.i)), n = near.filter(Boolean).length, W = Math.min(0.95, p.w / 6.4) * (n > 1 ? 1.2 : 1), k = snap ? 1 : 1 - Math.exp(-dt * 3);
    mySide += ((n ? -W : 0) - mySide) * k; grade += (slope(loc.i) - grade) * (snap ? 1 : 1 - Math.exp(-dt * 6));
    place(me, p, mySide, grade, move, gaze(A, loc.i, loc.f, p.hd)); scale.set(p.lean, topAt(loc.i));
    let slot = 0, first = null;
    others.forEach((o, j) => {
      const r = near[j]; o.bike.root.visible = !!r; const v = q(`[data-g="${j}"]`); if (v) v.parentNode.hidden = !r; if (!r) return;
      const g = poseAt(o.B, r.q), l = locate(A.cum, r.d, loc.i), s = poseAt(A, l);
      slot++; place(o.bike, { ...g, x: s.x, y: s.y, z: s.z, hd: s.hd, lane: s.lane, w: s.w }, n > 1 ? (slot - 1) * W : W, slope(l.i), move, gaze(o.B, r.q.i, r.q.f, g.hd));
      if (first == null) first = g.lean;
      const t = `${r.gap < -0.05 ? '−' : r.gap > 0.05 ? '+' : ''}${fmt1(Math.abs(r.gap))} s`; if (v && v._v !== t) { v._v = v.textContent = t; v.className = r.gap > 0.15 ? 'ok' : r.gap < -0.15 ? 'ko' : ''; }
      // appena ripartiti alla pari l'altro compare dal nulla: si sfuma
      o.bike.fade(Math.min(1, r.since / 500));
    });
    q('#r3gap').hidden = !n;
    names(p); camera(p, dt, n);
    // luce e ombra seguono chi guarda; i tratti a inchiostro restano larghi uguali sullo schermo, e la moto più lontana si disegna prima
    { const m = me.root.position, a = Math.atan2(cam.position.x - m.x, cam.position.z - m.z) - 0.75; sun.target.position.copy(m); sun.position.set(m.x + Math.sin(a) * Math.cos(EL) * 20, m.y + Math.sin(EL) * 20, m.z + Math.cos(a) * Math.cos(EL) * 20); uPx.value = film ? 1.6 : gl.getPixelRatio(); uEdge.value = Math.min(0.02, (VIEWS[view][0] === 'helmet' && !film ? 0.7 : cam.position.distanceTo(m)) * Math.tan(cam.fov * RAD / 2) * 2 / (film ? FG / 1.6 : Math.max(200, fig.clientHeight))); axis.set(me.rider.cg, uEdge.value);
      if (n) [me, ...others.map(o => o.bike)].map(b => [b, cam.position.distanceToSquared(b.root.position)]).sort((a, b) => b[1] - a[1]).forEach(([b], k) => b.order(k)); }
    gl.render(scene, cam);
    if (film) filmFrame(p); else { const m = q('#r3map'); world.plan(m.getContext('2d'), p, m.width, 0, 0, m.width / Math.max(1, m.clientWidth)); }
    numbers(p, loc, first);
  }
  // corpo rispetto alla moto, + dentro la curva; sotto il centimetro non si distingue
  const inside = p => { const v = Math.round(p.body * Math.sign(p.lean)); return Math.abs(p.lean) < 6 ? null : v; };
  const X60 = l => (Math.max(-60, Math.min(60, l)) + 60) / 120 * 100;
  function numbers(p, loc, ghost) {
    const l = Math.round(Math.abs(p.lean)), b = inside(p), c = p.lean < 0 ? 'l' : 'r', mx = topAt(loc.i), e = q('.r3-lean'), k = l < 2 ? '' : c;
    txt('#r3lean', l + '°'); txt('#r3side', l < 2 ? $t('dritto') : p.lean < 0 ? $t('a sinistra') : $t('a destra')); if (e.dataset.d !== k) e.dataset.d = k;
    txt('#r3spd', fmtInt(p.s)); txt('#r3g', fmt2(Math.hypot(p.gx, p.gy)));
    txt('#r3body', b == null ? '–' : String(Math.abs(b))); q('#r3cm').hidden = b == null; txt('#r3bodyl', !b ? $t('corpo') : b < 0 ? $t('corpo fuori') : $t('corpo dentro'));
    const bar = q('#r3bar'), x = X60(p.lean); bar.style.left = Math.min(50, x) + '%'; bar.style.width = Math.abs(x - 50) + '%'; if (bar.className !== c) bar.className = c;
    const m = q('#r3max'); m.hidden = !mx; if (mx) m.style.left = X60(mx) + '%'; const gh = q('#r3gh'); gh.hidden = ghost == null; if (ghost != null) gh.style.left = X60(ghost) + '%';
    const nc = curveAt(loc.i);
    txt('.r3-cr', source());
    txt('#r3sub', `${fmtDur(A.t[loc.i] / 1000)} · ${fmt1(A.cum[loc.i] / 1000)} km${nc >= 0 ? ` ${$t`· curva ${nc + 1}`}` : ''}`);
    q('#r3cur').style.left = T0 / END * 100 + '%';
    if (document.activeElement !== rng || playing) rng.value = T0 / END * 1000;
  }
  // Inquadrature: [giro attorno alla moto, altezza (rad), metri che si vedono in alto e in largo alla distanza della moto, focale (gradi), quanto
  // si guarda avanti]. Focali lunghe, da teleobiettivo: col grandangolo la strada sotto la telecamera sembrava una piazza e la moto un giocattolo.
  const SHOT = { chase: [0, 0.25, 4.7, 3.9, 30, 5], front: [Math.PI - 0.42, 0.13, 3.6, 3.7, 20, 0], side: [Math.PI / 2, 0.1, 3, 3.1, 18, 0], drone: [0.35, 0.82, 23, 23, 30, 8] };
  const wide = (f, near) => { if (cam.fov !== f || cam.near !== near) { cam.fov = f; cam.near = near; cam.updateProjectionMatrix(); } };
  function camera(p, dt, duo) {
    const k = VIEWS[view][0], at = target.copy(me.root.position), film_ = !!film;
    if (duo) { const [rx, rz] = right(p.hd); at.x -= rx * mySide; at.z -= rz * mySide; }           // più moto: si inquadra il mezzo
    const ahead_ = k === 'chase' || k === 'drone' || k === 'helmet'; world.show(ahead_ && !low, ahead_ || film_);     // di fianco e davanti il ventaglio e i cartelli starebbero addosso alla moto
    for (const t of tags) { const s = cam.fov / 30 * 0.034 * Math.min(1.5, 560 / Math.max(260, fig.clientHeight)); t.o.visible = k === 'chase' || k === 'drone' ? !film_ : false; t.o.scale.set(t.o.userData.w * s, s, 1); }
    if (cy == null || snap) cy = p.hd;
    // la vista segue la direzione con un po' di ritardo: si vede la moto girare
    const lag = snap || reducedMotion() ? 1 : 1 - Math.exp(-dt * speed() * 3.2); cy += (p.hd - cy) * lag;
    cam.up.set(0, 1, 0); me.rider.head.visible = k !== 'helmet' || film_; if (me.screen) me.screen.visible = me.rider.head.visible;
    if (k === 'helmet' && !film_) {
      scale.fade(0); axis.fade(0); me.root.updateMatrixWorld(true); v3.set(0, 0.06, 0.03); me.rider.head.localToWorld(v3);
      const g = gaze(A, p.i, 0, p.hd) * 0.5, h = p.hd + orb.yaw + g, [fx, fz] = fwd(h), [rx, rz] = right(h), r = p.lean * RAD * 0.5;
      aim.set(v3.x + fx * 10, v3.y - 5.6 + Math.tan(grade) * 10 - orb.pitch * 8, v3.z + fz * 10); wide(cam.aspect < 1.15 ? 88 : 78, 0.1);      // in basso si vedono strumento, manubrio e braccia
      cam.up.set(rx * Math.sin(r), Math.cos(r), rz * Math.sin(r)); cam.position.copy(v3); cam.lookAt(aim); snap = false; return;
    }
    // finito di girare attorno col dito, mentre va si torna piano al posto di prima
    if (playing && !ptr.size && performance.now() - lastDrag > 4000) { const b = Math.exp(-dt * 1.2); orb.yaw *= b; orb.pitch *= b; }
    const [yaw, el, high, across, fov, lk] = film_ ? filmShot() : SHOT[k], frame = Math.max(high, across / cam.aspect) * (duo && k !== 'drone' ? 1.1 + duo * 0.12 : 1), dist = frame / 2 / Math.tan(fov * RAD / 2); wide(fov, Math.min(3, dist * 0.2));
    const h = cy + yaw + orb.yaw, off = Math.abs(yaw + orb.yaw), flat = Math.max(0, 1 - off / 0.9), e = Math.max(-0.05, Math.min(1.5, el + orb.pitch - (dist < 20 ? grade * 0.7 * flat : 0))), d = dist * orb.zoom, [fx, fz] = fwd(h), [ax, az] = fwd(cy);
    const ahead = lk * flat;      // girando attorno si guarda la moto, non la strada davanti
    const front = Math.cos(yaw + orb.yaw), seen = dist * orb.zoom < 40 ? Math.max(0, Math.min(1, (Math.abs(front) - 0.4) / 0.25)) : 0; scale.fade(seen); axis.fade(seen); scale.root.children[0].scale.x = front < 0 ? -1 : 1;      // di fronte i numeri si leggerebbero allo specchio
    const [sx, sz] = right(p.hd), lean = Math.sin(p.lean * RAD) * (k === 'drone' && !film_ ? 0 : 0.4), cx = at.x + sx * lean, cz = at.z + sz * lean;      // in piega il pilota sta tutto da una parte: al centro c'è lui, non le gomme
    aim.set(cx + ax * ahead, at.y + 0.86 + Math.tan(grade) * ahead, cz + az * ahead);
    eye.set(cx - fx * Math.cos(e) * d, at.y + 0.6 + Math.sin(e) * d, cz - fz * Math.cos(e) * d);
    eye.y = Math.max(eye.y, world.surface(eye.x, eye.z) + 0.6);       // mai sotto il terreno
    cam.position.copy(eye); cam.lookAt(aim); snap = false;
  }

  // ---------------------------------------------------------------- video di una curva
  // Verticale, 720×1280, sulla stessa carta: la scena 3D con la mappa in scala, sotto i numeri misurati. Si parte dall'alto, si scende dietro
  // la moto e alla corda, al rallentatore, si passa davanti dall'interno della curva: è lì che si vede quanto il pilota si sporge.
  // Si registra in tempo reale dal disegno (captureStream + MediaRecorder): niente server, niente librerie.
  const FW = 720, FH = 1280, FY = 176, FG = 660, SLOW = 0.35, IN = 2400;
  const mime = typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream ? null
    : ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)) || null;
  let film = null, soon = false;
  const speed = () => film ? film.rate : RATES[rate], S3 = u => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  function filmShot() {
    const f = film, u = S3((T0 - f.t0) / IN), turn = S3((T0 - f.apex + 1000) / 1900), out = S3((T0 - f.t1 + 1300) / 1300), low = mix([0, 0.25, 4.6, 4.2, 30, 4], [-f.c.dir * 2.65, 0.14, 3.7, 3.7, 22, 0], turn);
    // dall'alto la distanza cala come un tuffo (in scala logaritmica), non a velocità costante
    const s = mix([0.5 * f.c.dir, 1.05, 0, 0, 30, 0], low, u); s[2] = s[3] = Math.exp(Math.log(120) + (Math.log(Math.max(low[2], low[3])) - Math.log(120)) * u);
    return out ? [s[0], s[1] + 0.35 * out, s[2] * (1 + 3 * out), s[3] * (1 + 3 * out), s[4], s[5]] : s;
  }
  q('#r3film').hidden = !mime || !cv.length;
  async function startFilm() {
    if (film || soon || !mime || !cv.length) return;
    // la curva scelta, se no quella in cui si è o la prossima
    const i = locate(pt, T0, hint).i, k = goal >= 0 && i <= cv[goal].i1 ? goal : Math.max(0, cv.findIndex(c => c.i1 >= i)), c = cv[k];
    const t0 = Math.max(curveStart(c) - 600, pt[c.apex] - 7500, 0), t1 = Math.min(END, pt[c.i1] + 2600, pt[c.apex] + 8000), was = { T0, view, rate, playing };
    // prima si carica tutta la strada del video, così non si ferma a metà
    soon = true; q('#r3film').disabled = true; seek(t0);
    const from = performance.now(), i0 = locate(pt, t0).i, i1 = locate(pt, t1).i;
    while (alive && !(world.want(i1) && world.want(i0)) && performance.now() - from < 20000) await new Promise(r => setTimeout(r, 120));
    await document.fonts?.load?.('800 60px Archivo').catch(() => {}); soon = false; q('#r3film').disabled = false; if (!alive) return;
    const cn = document.createElement('canvas'); cn.width = FW; cn.height = FH;
    let rec;
    try { rec = new MediaRecorder(cn.captureStream(30), { mimeType: mime, videoBitsPerSecond: 9e6 }); }
    catch { toast($t('Questo browser non riesce a registrare il video.')); return; }
    const parts = [];
    rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    rec.onstop = () => { const ok = film?.ok; endFilm(); if (ok && alive) videoSheet(new Blob(parts, { type: mime.split(';')[0] }), k, c); };
    film = { c, k, cn, g: cn.getContext('2d'), rec, t0, t1, apex: pt[c.apex], rate: 1, ok: false, was };
    box.classList.add('filming'); q('#r3rec').hidden = false; cn.className = 'r3-cn'; cn.setAttribute('role', 'img'); cn.setAttribute('aria-label', $t('Il video che si sta registrando')); fig.after(cn);
    setView(0); seek(t0); playing = true;
    resize();
    rec.start(500);
  }
  function endFilm() {
    if (!film) return;
    const w = film.was; film.cn.remove(); film = null;
    box.classList.remove('filming'); q('#r3rec').hidden = true;
    if (!alive) return;
    setView(w.view); seek(w.T0); setPlay(false); resize();
  }
  const stopFilm = ok => { if (!film || film.rec.state === 'inactive') return; film.ok = ok; film.rec.stop(); };
  function filmFrame(p) {
    const { g, c } = film, side = p.lean < 0 ? INK.left : INK.right, a = Math.abs(p.lean), b = inside(p), M = 44, word = (s, x, y, px, col = INK.muted, al = 'left', w = 500, max) => { font(g, px, w); g.fillStyle = col; g.textAlign = al; g.fillText(s, x, y, max); };
    g.fillStyle = INK.paper; g.fillRect(0, 0, FW, FH); g.textBaseline = 'alphabetic';
    word(c.dir < 0 ? $t('Curva a sinistra') : $t('Curva a destra'), M, 104, 68, INK.text, 'left', 800); word(title, M, 144, 26, INK.muted, 'left', 500, FW - 2 * M); if (film.rate < 0.9) word($t('rallentatore'), FW - M, 104, 26, INK.text, 'right');
    g.fillStyle = INK.text; g.fillRect(M, FY - 14, FW - 2 * M, 3); g.drawImage(canvas, 0, FY, FW, FG); g.fillRect(M, FY + FG, FW - 2 * M, 3);
    // la mappa in scala: la forma della curva è quella vera
    world.plan(g, p, 176, M, FY + 14, 1.6);
    // piega grande, le altre misure in colonna accanto
    const y = FY + FG + 214; word(Math.round(a) + '°', M - 8, y, 272, a < 2 ? INK.text : side, 'left', 800); word(a < 2 ? $t('dritto') : p.lean < 0 ? $t('a sinistra') : $t('a destra'), M, y + 40, 28);
    [[fmtInt(p.s), 'km/h'], [fmt2(Math.hypot(p.gx, p.gy)), 'G'], ...(body.list[film.k] ? [[b == null ? '–' : String(Math.abs(b)), !b ? $t('cm, corpo') : b < 0 ? $t('cm, corpo fuori') : $t('cm, corpo dentro')]] : [])].forEach(([v, u], k) => { const Y = y - 124 + k * 76; word(v, 470, Y, 74, INK.text, 'right', 800); word(u, 486, Y, 25, INK.muted, 'left', 500, FW - M - 486); });
    // riga della piega da -60 a 60 gradi; in rosso il massimo tenuto della curva, da quando lo si è raggiunto
    const X = l => M + X60(l) / 100 * (FW - 2 * M), z = y + 72;
    for (let d = -60; d <= 60; d += 10) { g.fillStyle = d ? (d % 30 ? INK.tick : INK.tick2) : INK.text; const h = d ? (d % 30 ? 16 : 24) : 34; g.fillRect(X(d) - 1, z + 36 - h, d ? 2 : 3, h); }
    g.fillStyle = side; g.fillRect(Math.min(X(0), X(p.lean)), z + 14, Math.abs(X(p.lean) - X(0)), 10);
    if (T0 >= film.apex) { g.fillStyle = INK.max; g.fillRect(X(c.dir * c.lean) - 3, z - 2, 6, 42); }
    word(body.list[film.k] ? $t('Piega misurata dal giroscopio, corpo stimato') : $t('Piega misurata dal giroscopio'), M, FH - 58, 23, INK.muted, 'left', 500, 500); word(source() === CREDIT ? $t`Mappa ${CREDIT}` : source(), M, FH - 30, 18, INK.muted, 'left', 500, 500); word('PIEGA', FW - M, FH - 34, 46, INK.text, 'right', 800);
    q('#r3rec i').style.width = Math.min(100, (T0 - film.t0) / (film.t1 - film.t0) * 100) + '%';
  }
  function videoSheet(blob, k, c) {
    const url = URL.createObjectURL(blob), ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
    sheet(`<h2>${$t('Il tuo video')}</h2><video id="vv" src="${url}" controls playsinline muted loop autoplay></video>
      <p class="small muted">${c.dir < 0 ? $t`Curva ${k + 1}, ${fmtInt(c.lean)}° a sinistra.` : $t`Curva ${k + 1}, ${fmtInt(c.lean)}° a destra.`} ${$t('Resta sul telefono finché non lo condividi tu.')}</p>
      <button class="btn primary block" id="vs">${I.share} ${$t('Condividi o salva')}</button>`, el => {
      el.querySelector('#vs').onclick = () => shareFile(blob, `piega-curva-${k + 1}.${ext}`);
    }, { onClose: () => URL.revokeObjectURL(url) });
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
    // telefono in affanno (sotto i 28 fotogrammi al secondo per un po'): meno punti, niente ventaglio, niente ombre
    if (!low && playing && !film && !hold) { slow = dt > 0.036 ? slow + 1 : Math.max(0, slow - 2); if (slow > 45) { low = true; gl.shadowMap.enabled = false; sun.castShadow = false; scene.traverse(o => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; }); resize(); } }
  }

  // ---------------------------------------------------------------- chiusura
  // il tasto Indietro del telefono chiude il replay, non la pagina del giro
  history.pushState({ ...history.state, r3d: 1 }, '', location.href);        // (la voce resta quella del giro: app.js, enter)
  const onPop = () => destroy();
  addEventListener('popstate', onPop);
  function close() { if (alive) history.back(); }
  function destroy() {
    if (!alive) return;
    stopFilm(false); alive = false; cancelAnimationFrame(raf); ro.disconnect();
    removeEventListener('popstate', onPop); removeEventListener('keydown', key);
    world.dispose(); me.dispose(); scale.dispose(); axis.dispose(); for (const o of others) o.bike.dispose(); scene.traverse(o => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) { m.map?.dispose(); m.dispose(); } });
    sun.shadow.map?.dispose(); gl.dispose(); gl.forceContextLoss(); box.remove();
  }
  q('#r3x').onclick = close;

  // si parte poco prima del punto scelto, dentro la frenata della sua curva
  const c0 = cv.find(c => at >= c.i0 - 1 && at <= c.i1 + 1);
  if (c0) toCurve(cv.indexOf(c0)); else seek(pt[Math.min(N - 1, Math.max(0, at))]);
  ro.observe(fig);
  for (const c of [].concat(compare || []).slice(0, 2)) setCompare(c);
  if (autoFilm) startFilm();
  raf = requestAnimationFrame(frame);
  return { close, destroy, setCompare, get time() { return T0; }, seek, film: startFilm, at: k => pt[k], info: () => ({ film: !!film, mime, ...gl.info.render, curves: cv.length, paired: others.length, hold, low, part: world.parts[world.now] && { state: world.parts[world.now].state, fit: world.parts[world.now].fit, dem: world.parts[world.now].dem, err: world.parts[world.now].err?.message } }), world, A, body };
}
// Archivo stretto e pesante per i numeri, normale per le parole
function font(g, px, w = 800) { g.font = `${w} ${px}px Archivo, "Arial Narrow", sans-serif`; try { g.fontStretch = w === 800 ? 'extra-condensed' : 'normal'; } catch {} }
