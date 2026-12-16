// Simulatore fisico per la fusione dei sensori (node test/sim-recorder.mjs).
// Una moto virtuale percorre rettilinei, curve, esse, frenate e cadute; il telefono è montato
// sul manubrio a 1 m da terra con lo schermo verso il pilota, inclinato all'indietro. Si
// generano le letture di GPS (1 Hz, con rumore) e sensori di movimento (60 Hz, con rumore,
// deriva e vibrazioni), con la convenzione di Android o quella di iPhone, e si controlla che
// cosa stima Recorder. Il giroscopio dà alpha, beta, gamma attorno a x, y, z come i telefoni
// veri (o nell'ordine della specifica, per provare che l'ordine si riconosce dai dati). Con
// steer il telefono è sullo sterzo e gira con il manubrio attorno all'asse di sterzo, inclinato
// all'indietro di 24° (in curva l'angolo di sterzo della geometria, da fermi quello voluto). L'accelerazione del telefono è quella vera del punto in cui sta (anche
// l'oscillazione quando la moto cambia piega). La piega della moto può differire da quella
// "teorica" atan(v·ω/g): pilota che si sporge dentro (moto meno piegata) o fuori, gomme larghe.
import { Recorder, calibrationFrom, CRASH, MountProbe, probeRecord } from '../js/recorder.js';
import { stats } from '../js/track.js';
import { DiagLog } from '../js/diag.js';
import { replay, report } from './replay.mjs';

let T = 0;                       // tempo simulato in ms
// nelle prove della diagnostica l'orologio ha la risoluzione di uno vero (0,01 ms o più grossa)
let QUANT = false;
const T0 = Date.UTC(2026, 11, 15, 9, 0, 0);
Object.defineProperty(performance, 'now', { value: () => (QUANT ? Math.round(T * 100) / 100 : T), configurable: true });
Date.now = () => T0 + T;

const G = 9.81, RAD = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (...v) => v.reduce((s, x) => [s[0] + x[0], s[1] + x[1], s[2] + x[2]]);
const sc = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
for (let i = 0; i < 20; i++) rnd();  // i primi valori di questo generatore sono piccoli: si scartano
const gauss = s => s * Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

// Assi del telefono nel mondo (x est, y nord, z su) per rotta psi, piega phi, montaggio e
// angolo di sterzo delta (+ = ruota anteriore verso destra, solo col telefono sullo sterzo).
const RAKE = 24 * RAD, WHEELBASE = 1.4;
function deviceAxes(psi, phi, mount, delta = 0) {
  const f = [Math.sin(psi), Math.cos(psi), 0];          // avanti
  const rh = [Math.cos(psi), -Math.sin(psi), 0];        // destra orizzontale
  const z = [0, 0, 1];
  const u = add(sc(z, Math.cos(phi)), sc(rh, Math.sin(phi)));   // "su" della moto
  const r = add(sc(rh, Math.cos(phi)), sc(z, -Math.sin(phi)));  // destra della moto
  const th = mount.tilt;   // schermo inclinato verso l'alto
  let x = r, y = add(sc(u, Math.cos(th)), sc(f, Math.sin(th))), zd = add(sc(u, Math.sin(th)), sc(f, -Math.cos(th)));
  if (mount.yaw) {         // supporto di lato, telefono girato verso il pilota (attorno al "su" della moto)
    const c = Math.cos(mount.yaw), s = Math.sin(mount.yaw);
    const rot = v => add(sc(v, c), sc(cross(u, v), s), sc(u, dot(u, v) * (1 - c)));
    [x, y, zd] = [rot(x), rot(y), rot(zd)];
  }
  if (mount.roll) {        // telefono storto sul supporto (ruotato attorno al proprio asse z)
    const c = Math.cos(mount.roll), s = Math.sin(mount.roll);
    [x, y] = [add(sc(x, c), sc(y, s)), add(sc(x, -s), sc(y, c))];
  }
  // sterzo: tutto il gruppo manubrio gira attorno all'asse di sterzo (verso destra = orario visto dall'alto)
  const sAx = add(sc(u, Math.cos(RAKE)), sc(f, -Math.sin(RAKE)));
  if (delta) {
    const c = Math.cos(-delta), s = Math.sin(-delta);
    const rot = v => add(sc(v, c), sc(cross(sAx, v), s), sc(sAx, dot(sAx, v) * (1 - c)));
    [x, y, zd] = [rot(x), rot(y), rot(zd)];
  }
  return { x, y, z: zd, f, rh, sAx };
}

const H = 1.0;   // altezza del telefono da terra (m)
// side: telefono spostato di lato rispetto al centro della moto (m, + a destra)
function makeRun({ ios = false, mount = { tilt: 20 * RAD, roll: 0 }, gyroBias = 0.6, noise = 1, cal = true, sensors = true, calLean = 0, side = 0, diag = false, noSpeed = false,
  order = 'xyz', gyroOrder = null, steer = false, probe = null } = {}) {
  const st = { x: 0, y: 0, psi: 0, phi: 0, v: 0, lat0: 45.5, lon0: 9.2, lastPhi: 0, lyingSide: 0, phoneOff: false, dist: 0, impactT: 0, P: [] };
  const crashes = [];
  const sgn = ios ? -1 : 1;
  const bias = [gauss(gyroBias), gauss(gyroBias), gauss(gyroBias)];
  let rec;
  // vib: tremolio dell'accelerometro (m/s²): in marcia 0,5; motore al minimo 0,3; in mano 0,2; a terra spento 0,03
  const reading = (aKin, omega, axes, extraG = 0, vib = 0.5) => {
    const A = add(aKin, [0, 0, G]);
    const acc = [dot(A, axes.x), dot(A, axes.y), dot(A, axes.z)].map(v => sgn * (v + gauss(vib * noise) + (extraG ? extraG * (rnd() - 0.5) * 2 : 0)));
    const lin = [dot(aKin, axes.x), dot(aKin, axes.y), dot(aKin, axes.z)].map(v => sgn * (v + gauss(0.8 * vib * noise)));
    const w = [dot(omega, axes.x), dot(omega, axes.y), dot(omega, axes.z)].map((v, i) => v / RAD + gauss((vib > 0.1 ? 0.8 : 0.1) * noise) + bias[i]);
    return { accelerationIncludingGravity: { x: acc[0], y: acc[1], z: acc[2] }, acceleration: { x: lin[0], y: lin[1], z: lin[2] },
      rotationRate: order === 'xyz' ? { alpha: w[0], beta: w[1], gamma: w[2] } : { beta: w[0], gamma: w[1], alpha: w[2] } };
  };
  // calibrazione: moto ferma (dritta, o inclinata di calLean se fatta male), motore acceso
  {
    const axes = deviceAxes(0, calLean * RAD, mount);
    let m = [0, 0, 0], g = [0, 0, 0];
    for (let i = 0; i < 180; i++) {
      const rr = reading([0, 0, 0], [0, 0, 0], axes, 1.5, 0.3), r = rr.accelerationIncludingGravity, w = rr.rotationRate;
      m = add(m, [r.x, r.y, r.z]); g = add(g, [w.alpha, w.beta, w.gamma]);
    }
    const c = cal ? calibrationFrom(sc(m, 1 / 180), null) : null;
    if (c) c.gyro0 = sc(g, 1 / 180);
    rec = new Recorder({ cal: c, onCrash: e => crashes.push(T), gyroOrder });
  }
  rec.running = true; rec.t0 = Date.now();
  const log = [];
  // segue un profilo: ogni passo dà velocità desiderata e raggio di curva (+ destra, - sinistra, 0 dritto)
  // hang: piega della moto = piega teorica × (1 + hang) (−0,2 pilota dentro, +0,12 gomme larghe)
  // tilt: moto ferma inclinata (gradi, + destra), per esempio un piede a terra
  // pause: app in secondo piano (la moto va avanti, il telefono non registra nulla)
  // bars: manubrio girato (gradi, + a destra), in aggiunta allo sterzo della curva (con steer)
  function drive(seconds, { v: vTarget, R = 0, accel = 2.5, bump = 0, impact = 0, lie = 0, phoneOff = false, hang = 0, tilt = 0, pause = false, bars = 0 }) {
    const dt = 1 / 60;
    const steps = Math.round(seconds * 60);
    for (let k = 0; k < steps; k++) {
      T += 1000 / 60;
      const dv = Math.max(-accel * dt, Math.min(accel * dt, vTarget - st.v));
      const aLong = dv / dt;
      st.v = Math.max(0, st.v + dv);
      // curva con ingresso graduale: la velocità di imbardata cresce in circa 1 s. Due filtri in
      // fila: così anche il rollio parte e finisce dolcemente (con uno solo la piega partirebbe di
      // colpo a 60°/s e il telefono, che sta in alto, sentirebbe un finto urto a ogni curva)
      const psiDotTarget = R ? st.v / R : 0;
      st.psiDot1 = (st.psiDot1 || 0) + (psiDotTarget - (st.psiDot1 || 0)) * (1 - Math.exp(-dt / 0.2));
      st.psiDot = (st.psiDot || 0) + (st.psiDot1 - (st.psiDot || 0)) * (1 - Math.exp(-dt / 0.2));
      st.psi += st.psiDot * dt;
      const phiK = st.v > 0.5 ? Math.atan(st.v * st.psiDot / G) : 0;
      // la piega della moto segue quella voluta con un minimo di inerzia
      st.hang = (st.hang || 0) + (hang - (st.hang || 0)) * (1 - Math.exp(-dt / 0.5));
      st.tilt = (st.tilt || 0) + (tilt * RAD - (st.tilt || 0)) * (1 - Math.exp(-dt / 0.4));
      let phi = phiK * (1 + st.hang) + st.tilt;
      if (lie) { st.lyingSide += (lie * 85 * RAD - st.lyingSide) * (1 - Math.exp(-dt / 0.3)); phi = st.lyingSide; }
      const phiDot = (phi - st.lastPhi) / dt; st.lastPhi = phi;
      st.phi = phi;
      st.x += st.v * Math.sin(st.psi) * dt; st.y += st.v * Math.cos(st.psi) * dt; st.dist += st.v * dt;
      // sterzo: in curva quello della geometria (passo / raggio), da fermi quello voluto
      const dTarget = steer ? (st.v > 0.5 ? Math.atan(WHEELBASE * st.psiDot / st.v) : 0) + bars * RAD : 0;
      const dPrev = st.delta || 0;
      st.delta = dPrev + (dTarget - dPrev) * (1 - Math.exp(-dt / 0.25));
      const deltaDot = (st.delta - dPrev) / dt;
      let axes = deviceAxes(st.psi, phi, mount, st.delta);
      if (phoneOff || st.phoneOff) { st.phoneOff = true; axes = { ...deviceAxes(st.psi, 0, { tilt: 80 * RAD }), f: axes.f, rh: axes.rh }; }
      // accelerazione vera del telefono: derivata seconda della sua posizione (contatto + H·su)
      const up = add(sc([0, 0, 1], Math.cos(phi)), sc(axes.rh, Math.sin(phi)));
      const right = add(sc(axes.rh, Math.cos(phi)), sc([0, 0, 1], -Math.sin(phi)));
      const P = add([st.x, st.y, 0], sc(up, H), sc(right, side));
      st.P.push(P); if (st.P.length > 3) st.P.shift();
      const aKin = st.P.length === 3 ? st.P[2].map((x, i) => (x - 2 * st.P[1][i] + st.P[0][i]) / (dt * dt))
        : add(sc(axes.f, aLong), sc(axes.rh, st.v * st.psiDot));
      const omega = add([0, 0, -st.psiDot], sc(axes.f, phiDot), sc(axes.sAx, -deltaDot));
      const vib = lie ? 0.03 : st.phoneOff ? 0.2 : st.v > 0.5 ? 0.5 : 0.3;
      let r = reading(lie || st.phoneOff ? [0, 0, 0] : aKin, lie || st.phoneOff ? [0, 0, 0] : omega, axes, bump, vib);
      if (impact && k === 2) { const g = impact * G * sgn; r.accelerationIncludingGravity.x += g; st.impactT = T; }
      if (pause) continue;
      if (st.tap) { st.tap(r, dt); continue; }
      if (sensors) rec.motion(r);
      // GPS a 1 Hz con rumore
      if (k % 60 === 0) {
        const n = st.y + gauss(1.5 * noise), e = st.x + gauss(1.5 * noise);
        rec.fix({ coords: { latitude: st.lat0 + n / 111320, longitude: st.lon0 + e / (111320 * Math.cos(st.lat0 * RAD)),
          accuracy: 5, speed: noSpeed ? null : ios && st.v < 0.5 ? -1 : Math.max(0, st.v + gauss(0.15 * noise)), heading: ios ? -1 : null, altitude: 120 } });
      }
      // live: la piega mostrata sul cruscotto (quella del campione appena emesso)
      if (k % 6 === 0) { rec.emit(); const s = rec.samples[rec.samples.length - 1]; if (s) log.push({ ...s, live: s.l, trueLean: phi / RAD * (lie ? 0 : 1), trueK: phiK / RAD, trueV: st.v, trueGx: st.v * st.psiDot / G, trueGy: aLong / G }); }
    }
  }
  // passi facoltativi dopo la calibrazione: "inclina a destra" e "gira il manubrio" (vedi MountProbe)
  // probe = { tilt: gradi (+ destra), bars: gradi o 0 }; poi si riparte con quel che hanno trovato
  let found = null;
  if (probe) {
    const P = new MountProbe(rec.cal, gyroOrder?.order);
    const step = (kind, seq) => {
      P.reset();
      st.tap = (r, dt) => { const a = r.accelerationIncludingGravity; if (!P.fin) P.feed(kind, [a.x, a.y, a.z], r.rotationRate, dt); };
      for (const [sec, o] of seq) drive(sec, { v: 0, ...o });
      st.tap = null;
      return kind === 'tilt' ? P.tiltResult() : P.barsResult();
    };
    const t = step('tilt', [[0.5, {}], [1.5, { tilt: probe.tilt }], [2, {}]]);
    if (t.ok) step('bars', probe.bars ? [[0.5, {}], [2, { bars: probe.bars }], [2.5, { bars: -probe.bars }], [2, {}]] : [[0.5, {}], [3, {}]]);
    found = { tilt: t, bars: P.bars, signs: P.signs() };
    if (found.signs) {
      const c = structuredClone(rec.cal);
      probeRecord(c, P);
      rec = new Recorder({ cal: c, onCrash: e => crashes.push(T), gyroOrder: t.sure ? { order: t.order } : gyroOrder });
      rec.running = true; rec.t0 = Date.now();
    }
  }
  // registrazione diagnostica come nell'app: copia di sensori, GPS e campioni del cruscotto
  if (diag) {
    rec.diag = new DiagLog({ cal: rec.cal, crash: true });
    const m = rec.motion.bind(rec), f = rec.fix.bind(rec);
    rec.motion = e => { rec.diag.motion(e); m(e); };
    rec.fix = p => { rec.diag.fix(p); f(p); };
  }
  return { rec, drive, log, crashes, st, found };
}

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? '  ·  ' + detail : ''}`); };
const mean = a => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const window_ = (log, from, to) => log.filter(p => p.t >= from * 1000 && p.t < to * 1000);

for (const ios of [false, true]) {
  const tag = ios ? 'iPhone' : 'Android';
  T = 0;
  // Android con l'ordine degli assi della specifica, già trovato in un giro precedente
  const { rec, drive, log, crashes, st } = makeRun({ ios, mount: { tilt: 25 * RAD, roll: 4 * RAD }, ...(ios ? {} : { order: 'zxy', gyroOrder: { order: 'zxy' } }) });
  // giro: si parte da fermi, curve a destra e sinistra (raggio 80 m a 60 km/h ≈ 19,5°), frenata
  drive(4, { v: 0 });                         // in sella, registrazione avviata (i tempi sotto contano da dopo)
  drive(10, { v: 60 / 3.6 });                 // 0-10 s
  drive(12, { v: 60 / 3.6, R: 80 });          // 10-22 destra
  drive(4, { v: 60 / 3.6 });                  // 22-26
  drive(12, { v: 60 / 3.6, R: -80 });         // 26-38 sinistra
  drive(4, { v: 60 / 3.6 });                  // 38-42
  drive(10, { v: 90 / 3.6, R: 150 });         // 42-52 destra veloce (≈ 23°)
  drive(8, { v: 90 / 3.6, R: -150 });         // 52-60 sinistra veloce
  drive(6, { v: 0, accel: 6 });               // 60-66 frenata forte (0,6 G)
  drive(6, { v: 0 });                         // fermo
  drive(12, { v: 60 / 3.6, R: 80, bump: 6 }); // strada sconnessa in curva a destra
  const samples = rec.finalize();
  const exp1 = Math.atan((60 / 3.6) ** 2 / (80 * G)) / RAD, exp2 = Math.atan((90 / 3.6) ** 2 / (150 * G)) / RAD;
  // nei log i segni sono quelli "in corso"; i campioni finali sono raddrizzati: si usano quelli
  const fin = w => samples.filter(p => p.t >= (w[0] + 4) * 1000 && p.t < (w[1] + 4) * 1000);
  const lean = w => mean(fin(w).map(p => p.l));
  check(`${tag}: verso imbardata appreso`, rec.sYaw.known, `segno ${rec.sYaw.value}`);
  check(`${tag}: verso accelerazione appreso`, rec.sLong.known, `segno ${rec.sLong.value}`);
  check(`${tag}: verso rollio appreso`, rec.sRoll.known, `segno ${rec.sRoll.value}`);
  check(`${tag}: ordine degli assi del giroscopio confermato`, rec.gyro.order === (ios ? 'xyz' : 'zxy') && !rec.gyroGen, `${rec.gyro.order}${rec.gyro.decided ? ', verificato in curva' : ''}`);
  // telefono fissato alla moto (non sullo sterzo): niente correzione dello sterzo
  check(`${tag}: telefono non sullo sterzo`, !rec.steerOn);
  check(`${tag}: piega curva destra 60 km/h`, Math.abs(lean([14, 21]) - exp1) < 2, `${lean([14, 21]).toFixed(1)}° (attesa ${exp1.toFixed(1)}°)`);
  check(`${tag}: piega curva sinistra 60 km/h`, Math.abs(lean([30, 37]) + exp1) < 2, `${lean([30, 37]).toFixed(1)}° (attesa ${(-exp1).toFixed(1)}°)`);
  check(`${tag}: piega curva destra 90 km/h`, Math.abs(lean([46, 51]) - exp2) < 2, `${lean([46, 51]).toFixed(1)}° (attesa ${exp2.toFixed(1)}°)`);
  check(`${tag}: piega curva sinistra 90 km/h`, Math.abs(lean([56, 59]) + exp2) < 2, `${lean([56, 59]).toFixed(1)}° (attesa ${(-exp2).toFixed(1)}°)`);
  check(`${tag}: piega in curva su strada sconnessa`, Math.abs(lean([83, 90]) - exp1) < 4, `${lean([83, 90]).toFixed(1)}° (attesa ${exp1.toFixed(1)}°)`);
  const straight = fin([4, 9]).concat(fin([23, 25]));
  check(`${tag}: piega in rettilineo ≈ 0`, Math.abs(mean(straight.map(p => p.l))) < 2, `${mean(straight.map(p => p.l)).toFixed(1)}°`);
  const gx = mean(fin([14, 21]).map(p => p.gx)), gxExp = (60 / 3.6) ** 2 / 80 / G;
  check(`${tag}: G laterale in curva`, Math.abs(gx - gxExp) < 0.06, `${gx.toFixed(2)} (attesa ${gxExp.toFixed(2)})`);
  const gyB = mean(fin([61, 63]).map(p => p.gy));
  check(`${tag}: G in frenata negativa`, gyB < -0.4, `${gyB.toFixed(2)} (attesa -0,61)`);
  const gyA = mean(fin([1, 5]).map(p => p.gy));
  check(`${tag}: G in accelerazione positiva`, gyA > 0.1, `${gyA.toFixed(2)} (attesa 0,25)`);
  const vErr = mean(log.filter(p => p.trueV > 3).map(p => Math.abs(p.s / 3.6 - p.trueV))) * 3.6;
  const firstFlip = samples.findIndex(p => p.t > 4000 && Math.abs(p.l) > 10);
  check(`${tag}: errore medio velocità`, vErr < 2, `${vErr.toFixed(2)} km/h`);
  const sm = stats(samples);
  check(`${tag}: statistiche piega max dx/sx`, Math.abs(sm.max_lean_right - exp2) < 5 && Math.abs(sm.max_lean_left - exp2) < 5, `dx ${sm.max_lean_right}°, sx ${sm.max_lean_left}°`);
  check(`${tag}: distanza`, Math.abs(sm.distance_m / st.dist - 1) < 0.03, `${(sm.distance_m / 1000).toFixed(3)} km (vera ${(st.dist / 1000).toFixed(3)})`);
  check(`${tag}: nessun falso allarme durante il giro`, crashes.length === 0, `${crashes.length} allarmi`);
}

// ---------------------------------------------------------------- piega vera della moto
// Si confronta la piega stimata (a fine giro e dal vivo) con quella vera della moto, che con il
// pilota che si sporge o con gomme larghe è diversa da quella "teorica" atan(v·ω/g).
const rms = a => Math.sqrt(mean(a.map(x => x * x)));
function leanRun(name, opts, steps, windows, tol = 2, hidden = false) {
  for (const ios of [false, true]) {
    T = 0;
    const run = makeRun({ ios, mount: { tilt: 25 * RAD, roll: 4 * RAD }, ...opts });
    run.drive(4, { v: 0 });
    for (const [sec, o] of steps) run.drive(sec, o);
    const fin = run.rec.finalize();
    for (const [label, from, to, useLive] of windows) {
      const lg = run.log.filter(p => p.t >= (from + 4) * 1000 && p.t < (to + 4) * 1000);
      const idx = new Map(fin.map(p => [p.t, p]));
      const est = lg.map(p => useLive ? p.live : idx.get(p.t)?.l ?? NaN);
      // hidden: la piega attesa è zero (moto ferma)
      const err = lg.map((p, i) => est[i] - (hidden ? 0 : p.trueLean)), m = mean(est), tr = hidden ? 0 : mean(lg.map(p => p.trueLean)), th = mean(lg.map(p => p.trueK));
      check(`${ios ? 'iPhone' : 'Android'}: ${name}: ${label}`, Math.abs(m - tr) < tol && rms(err) < tol * 1.5,
        `${m.toFixed(1)}° (vera ${tr.toFixed(1)}°, teorica ${th.toFixed(1)}°, scarto medio ${rms(err).toFixed(1)}°)`);
    }
  }
}
const warm = [[10, { v: 60 / 3.6 }], [8, { v: 60 / 3.6, R: 80 }], [3, { v: 60 / 3.6 }], [8, { v: 60 / 3.6, R: -80 }], [4, { v: 60 / 3.6 }]];  // 0-33 s: versi appresi
leanRun('pilota dentro la curva', {}, [...warm, [12, { v: 70 / 3.6, R: 90, hang: -0.25 }], [3, { v: 70 / 3.6 }], [12, { v: 70 / 3.6, R: -90, hang: -0.25 }]],
  [['destra, fine giro', 37, 44], ['sinistra, fine giro', 52, 59], ['destra, dal vivo', 37, 44, true]]);
leanRun('gomme larghe / pilota fuori', {}, [...warm, [12, { v: 70 / 3.6, R: 90, hang: 0.15 }], [3, { v: 70 / 3.6 }], [12, { v: 70 / 3.6, R: -90, hang: 0.15 }]],
  [['destra, fine giro', 37, 44], ['sinistra, fine giro', 52, 59], ['sinistra, dal vivo', 52, 59, true]]);
leanRun('curva lunghissima (90 s, rotonda continua)', { gyroBias: 1 }, [...warm, [90, { v: 50 / 3.6, R: 45 }]],
  [['ultimi 20 s, fine giro', 103, 123], ['ultimi 20 s, dal vivo', 103, 123, true]]);
leanRun('esse veloci', {}, [...warm, ...Array.from({ length: 8 }, (_, i) => [2.5, { v: 55 / 3.6, R: i % 2 ? -45 : 45 }])],
  [['tutto il tratto, fine giro', 34, 53], ['tutto il tratto, dal vivo', 34, 53, true]], 3);
leanRun('calibrazione fatta sul cavalletto (10° storta)', { calLean: -10 }, [...warm, [40, { v: 80 / 3.6 }], [12, { v: 60 / 3.6, R: 80 }], [3, { v: 60 / 3.6 }], [12, { v: 60 / 3.6, R: -80 }]],
  [['rettilineo, fine giro', 3, 9], ['curva destra, fine giro', 78, 84], ['curva sinistra, fine giro', 93, 99], ['curva sinistra, dal vivo', 93, 99, true]]);
// da fermi la piega non si mostra (col telefono sul manubrio sarebbe lo sterzo girato)
leanRun('moto ferma inclinata (piede a terra): piega non mostrata', {}, [...warm, [6, { v: 0, accel: 4 }], [8, { v: 0, tilt: -15 }]],
  [['dal vivo', 40, 45, true], ['fine giro', 40, 45]], 0.5, true);
leanRun('strada sconnessa in curva', {}, [...warm, [14, { v: 60 / 3.6, R: 80, bump: 6, hang: -0.15 }]],
  [['fine giro', 37, 46]], 3);
// supporto di lato (30 cm a destra) con il telefono girato di 20° verso il pilota: l'avanti del
// telefono non è quello della moto. Qualche accelerazione e frenata in rettilineo, poi staccate in curva.
const brakes = [...warm, ...Array.from({ length: 4 }, () => [[6, { v: 90 / 3.6, accel: 4 }], [4, { v: 45 / 3.6, accel: 6 }]]).flat(),
  [3, { v: 60 / 3.6, R: 70 }], [3, { v: 60 / 3.6 }], [3, { v: 60 / 3.6, R: -70 }],
  [6, { v: 90 / 3.6, accel: 4 }], [6, { v: 50 / 3.6, R: 60, accel: 6 }], [4, { v: 60 / 3.6 }], [5, { v: 90 / 3.6, accel: 4 }], [6, { v: 50 / 3.6, R: -60, accel: 6 }]];
const brakeWin = [['staccata in curva a destra, fine giro', 88, 94], ['staccata in curva a sinistra, fine giro', 103, 109],
  ['staccata in curva a destra, dal vivo', 88, 94, true], ['staccata in curva a sinistra, dal vivo', 103, 109, true]];
leanRun('telefono al centro, staccate in curva', {}, brakes, brakeWin, 2.5);
leanRun('telefono di lato e girato di 20°, staccate in curva', { side: 0.3, mount: { tilt: 25 * RAD, roll: 4 * RAD, yaw: 20 * RAD } }, brakes, brakeWin, 2.5);

// ---------------------------------------------------------------- telefono sullo sterzo, quasi piano
// Come un supporto centrale sul manubrio (Quad Lock): il telefono gira con lo sterzo attorno
// all'asse di sterzo inclinato all'indietro, ed è quasi sdraiato (29° dal piano). Da fermi si
// gira il manubrio a destra e a sinistra: non deve sembrare piega. L'ordine degli assi del
// giroscopio non è noto all'inizio: va riconosciuto dai dati (qui proprio girando il manubrio).
for (const [label, order, prior] of [['ordine x, y, z', 'xyz', null], ['ordine della specifica', 'zxy', null], ['ordine salvato sbagliato', 'zxy', { order: 'xyz' }]]) {
  T = 0;
  const run = makeRun({ ios: true, mount: { tilt: 61 * RAD, roll: 0 }, steer: true, order, gyroOrder: prior });
  const { rec, drive, log } = run;
  drive(4, { v: 0 });
  drive(3, { v: 0, bars: 30 }); drive(3, { v: 0, bars: -30 }); drive(3, { v: 0, bars: 25 }); drive(3, { v: 0 });      // 4-16 s
  const standstill = log.filter(p => p.t >= 4000 && p.t < 16000);
  const decidedAt = rec.gyro.decided ? 'da fermi' : 'non ancora';
  for (const [sec, o] of warm) drive(sec, o);                                                                     // 16-49
  drive(10, { v: 70 / 3.6, R: 90 }); drive(3, { v: 70 / 3.6 }); drive(10, { v: 70 / 3.6, R: -90 });              // 49-72
  drive(4, { v: 20 / 3.6 }); drive(8, { v: 20 / 3.6, R: 12 }); drive(3, { v: 20 / 3.6 });                         // 72-87 tornante lento
  drive(5, { v: 0, accel: 4 }); drive(3, { v: 0, bars: -30 }); drive(3, { v: 0, bars: 30 });                       // 87-98 fermi, manubrio
  const stopAgain = log.filter(p => p.t >= 92000 && p.t < 98000);
  const fin = rec.finalize();
  const idx = new Map(fin.map(p => [p.t, p]));
  const win = (a, b) => log.filter(p => p.t >= a * 1000 && p.t < b * 1000);
  const tag = `sterzo, telefono quasi piano, ${label}`;
  const maxAbs = a => Math.max(...a.map(p => Math.abs(p.live)));
  check(`${tag}: manubrio girato da fermi, niente piega`, maxAbs(standstill) < 0.5 && maxAbs(stopAgain) < 0.5 && Math.max(...stopAgain.map(p => Math.abs(idx.get(p.t)?.l ?? 0))) < 0.5,
    `massimo ${maxAbs(standstill).toFixed(1)}° alla partenza, ${maxAbs(stopAgain).toFixed(1)}° alla fine`);
  check(`${tag}: ordine degli assi riconosciuto`, rec.gyro.decided && rec.gyro.order === order, `${rec.gyro.order}, ${decidedAt}${rec.gyroGen ? ', corretto durante il giro' : ''}`);
  check(`${tag}: versi appresi`, rec.sYaw.known && rec.sRoll.known && rec.sLong.known);
  for (const [l, a, b, tol] of [['curva destra 70 km/h', 53, 59, 2], ['curva sinistra 70 km/h', 66, 72, 2], ['tornante a 20 km/h', 78, 84, 3.5]]) {
    const w = win(a, b), tr = mean(w.map(p => p.trueLean));
    const f = mean(w.map(p => idx.get(p.t)?.l ?? NaN)), lv = mean(w.map(p => p.live));
    check(`${tag}: ${l}`, Math.abs(f - tr) < tol && Math.abs(lv - tr) < tol, `fine giro ${f.toFixed(1)}°, dal vivo ${lv.toFixed(1)}° (vera ${tr.toFixed(1)}°)`);
  }
}

// ---------------------------------------------------------------- passi dopo la calibrazione
// "Inclina la moto a destra" e "gira il manubrio": i versi e l'ordine degli assi devono essere
// quelli che il giro impara da solo, così la piega è giusta già dalla prima curva.
{
  const FRAME = { tilt: 25 * RAD, roll: 4 * RAD }, FLAT = { tilt: 61 * RAD, roll: 0 };
  const cases = [
    ['Android, telaio', { ios: false, order: 'zxy', mount: FRAME }],
    ['iPhone, telaio', { ios: true, mount: FRAME }],
    ['iPhone, sterzo quasi piano', { ios: true, mount: FLAT, steer: true }],
    ['Android, sterzo quasi piano, ordine x y z', { ios: false, mount: FLAT, steer: true }],
    ['iPhone, sterzo, ordine salvato sbagliato', { ios: true, order: 'zxy', gyroOrder: { order: 'xyz' }, mount: FLAT, steer: true }],
    ['iPhone, telefono girato di 20°', { ios: true, mount: { ...FRAME, yaw: 20 * RAD } }],
  ];
  const first = [[6, { v: 60 / 3.6 }], [8, { v: 60 / 3.6, R: 80 }], [3, { v: 60 / 3.6 }], [8, { v: 60 / 3.6, R: -80 }], [3, { v: 60 / 3.6 }]];  // 0-28 s
  for (const [label, opts] of cases) {
    // riferimento: lo stesso telefono senza i passi, dopo un giro intero (versi imparati in marcia)
    T = 0;
    const ref = makeRun({ ...opts, gyroOrder: { order: opts.order || 'xyz' } });
    ref.drive(2, { v: 0 }); for (const [sec, o] of [...warm, ...warm]) ref.drive(sec, o);
    const want = { yaw: ref.rec.sYaw.sign, roll: ref.rec.sRoll.sign, long: ref.rec.sLong.sign, order: ref.rec.gyro.order };
    T = 0;
    const run = makeRun({ ...opts, probe: { tilt: 6, bars: 30 } });
    const f = run.found, g = f.signs || {};
    const tag = `passi di calibrazione, ${label}`;
    check(`${tag}: inclinazione riconosciuta`, f.tilt.ok && f.tilt.order === (opts.order || 'xyz') && f.tilt.sure, `${f.tilt.ok ? `${f.tilt.deg}°, ordine ${f.tilt.order}${f.tilt.sure ? '' : ' (incerto)'}` : f.tilt.why}`);
    check(`${tag}: versi come quelli appresi in marcia`, g.roll === want.roll && g.yaw === want.yaw && (g.long === want.long || !want.long) && g.long === (opts.ios ? -1 : 1) && g.order === want.order,
      `passi ${g.yaw}/${g.roll}/${g.long} ${g.order}, in marcia ${want.yaw}/${want.roll}/${want.long} ${want.order}`);
    check(`${tag}: sterzo ${opts.steer ? 'riconosciuto' : 'escluso'}`, f.bars.steer === !!opts.steer, `asse ${f.bars.axis}°`);
    run.drive(2, { v: 0 });
    for (const [sec, o] of first) run.drive(sec, o);
    const fin = run.rec.finalize(), idx = new Map(fin.map(p => [p.t, p]));
    for (const [l, a, b] of [['prima curva a destra', 10, 15], ['prima curva a sinistra', 21, 26]]) {
      const w = run.log.filter(p => p.t >= a * 1000 && p.t < b * 1000), tr = mean(w.map(p => p.trueLean));
      const lv = mean(w.map(p => p.live)), fl = mean(w.map(p => idx.get(p.t)?.l ?? NaN));
      check(`${tag}: ${l} giusta subito`, Math.abs(lv - tr) < 2.5 && Math.abs(fl - tr) < 2.5, `dal vivo ${lv.toFixed(1)}°, fine giro ${fl.toFixed(1)}° (vera ${tr.toFixed(1)}°)`);
    }
    check(`${tag}: nessun verso cambiato in marcia`, run.rec.sRoll.sign === g.roll && (g.yaw === 0 || run.rec.sYaw.sign === g.yaw) && run.rec.gyro.order === g.order && !run.rec.gyroGen);
  }
  // gesti sbagliati: a sinistra, troppo poco, manubrio fermo su un supporto al telaio
  T = 0;
  let r = makeRun({ ios: true, mount: FRAME, probe: { tilt: -6, bars: 0 } });
  check('passi di calibrazione: inclinata a sinistra, si chiede di rifare', !r.found.tilt.ok && r.found.tilt.why === 'left' && !r.found.signs);
  T = 0;
  r = makeRun({ ios: true, mount: FRAME, probe: { tilt: 1.5, bars: 0 } });
  check('passi di calibrazione: inclinazione troppo piccola, si chiede di rifare', !r.found.tilt.ok && r.found.tilt.why === 'none');
  T = 0;
  r = makeRun({ ios: true, mount: FRAME, probe: { tilt: 6, bars: 0 } });
  check('passi di calibrazione: manubrio fermo, rollio comunque appreso', r.found.signs && r.found.signs.roll === 1 && !r.found.bars.moved && !r.found.bars.steer,
    JSON.stringify(r.found.signs));
}

// ---------------------------------------------------------------- registrazione diagnostica
// Il giro registrato con i dati grezzi, salvato come file e ripassato nel registratore, deve dare
// la stessa piega: è quello che servirà per analizzare i giri veri.
for (const ios of [false, true]) {
  T = 0; QUANT = true;
  // su iPhone anche i passi dopo la calibrazione, e i consumi una volta ogni 10 s
  const run = makeRun({ ios, mount: { tilt: 25 * RAD, roll: 4 * RAD }, diag: true, ...(ios ? { probe: { tilt: 6, bars: 0 } } : {}) });
  run.drive(4, { v: 0 });
  for (const [sec, o] of [...warm, [12, { v: 70 / 3.6, R: 90, hang: -0.25 }], [3, { v: 70 / 3.6 }], [8, { v: 60 / 3.6, R: -60 }], [6, { v: 0, accel: 5 }]]) {
    run.drive(sec, o);
    if (ios) { run.rec.diag.cost('motion', 0.05 * sec * 60); run.rec.diag.perfTick(); }
  }
  const fin = run.rec.finalize().map(p => ({ ...p }));
  const file = JSON.parse(JSON.stringify({ format: 'piega-diag', meta: run.rec.diag.meta, chunks: [run.rec.diag.take()] }));
  const kb = JSON.stringify(file).length / 1024;
  // DIAGOUT=cartella: salva il file, per provare test/replay.mjs a mano
  if (process.env.DIAGOUT) (await import('node:fs')).writeFileSync(`${process.env.DIAGOUT}/sim-${ios ? 'iphone' : 'android'}.json.gz`, (await import('node:zlib')).gzipSync(JSON.stringify(file)));
  const res = replay(file);
  const liveDiff = res.trace.map((p, i) => Math.abs(p.l - (run.log[i]?.live ?? NaN)));
  const n = Math.min(fin.length, res.samples.length);
  const finDiff = Array.from({ length: n }, (_, i) => Math.abs(fin[i].l - res.samples[i].l));
  const tag = ios ? 'iPhone' : 'Android';
  check(`${tag}: diagnostica, ripasso della piega dal vivo`, res.trace.length === run.log.length && Math.max(...liveDiff) < 0.5, `${res.trace.length} campioni, scarto massimo ${Math.max(...liveDiff).toFixed(2)}°`);
  check(`${tag}: diagnostica, ripasso della piega a fine giro`, n === fin.length && Math.max(...finDiff) < 0.5, `scarto massimo ${Math.max(...finDiff).toFixed(2)}°`);
  check(`${tag}: diagnostica, versi appresi uguali`, res.rec.sYaw.value === run.rec.sYaw.value && res.rec.sRoll.value === run.rec.sRoll.value && res.rec.sLong.value === run.rec.sLong.value);
  if (ios) {
    res.fresh = replay(file, { fresh: true }).rec;
    const rep = report(res);
    check(`${tag}: diagnostica, passi di calibrazione nel resoconto`, /PASSI DI CALIBRAZIONE[\s\S]*inclina: ok[\s\S]*giro ripassato da zero: imbardata uguale, rollio uguale/.test(rep),
      (rep.match(/giro ripassato da zero.*/) || ['manca'])[0]);
    check(`${tag}: diagnostica, consumi nel resoconto`, /CONSUMI\n  tempo di calcolo dell'app: .*motion/.test(rep), (rep.match(/tempo di calcolo.*/) || ['manca'])[0]);
  }
  QUANT = false;
  check(`${tag}: diagnostica, dimensione`, kb / (T / 3600000) < 25000, `${Math.round(kb)} kB per ${Math.round(T / 1000)} s (${(kb / (T / 3600000) / 1024).toFixed(1)} MB/ora prima della compressione)`);
}

// ---------------------------------------------------------------- interruzione (app in secondo piano)
// la moto fa una curva mentre il telefono è fermo: tra l'ultimo punto e il primo dopo la ripresa
// la corda è molto più corta della strada fatta, e non va usata per la velocità
for (const noSpeed of [false, true]) {
  T = 0;
  const run = makeRun({ mount: { tilt: 25 * RAD, roll: 4 * RAD }, noSpeed });
  run.drive(4, { v: 0 });
  for (const [sec, o] of warm) run.drive(sec, o);
  run.drive(12, { v: 60 / 3.6, R: 80, pause: true });
  run.drive(8, { v: 60 / 3.6, pause: true });
  run.drive(6, { v: 60 / 3.6 });
  const err = (a, b) => Math.max(...run.log.filter(p => p.t > a * 1000 && p.t < b * 1000).map(p => Math.abs(p.s - p.trueV * 3.6)));
  // il confronto è con il rumore normale della stessa velocità, prima dell'interruzione
  const before = err(20, 37), after = err(57, 63);
  const fin = run.rec.finalize();
  const hole = Math.max(...fin.slice(1).map((p, i) => p.t - fin[i].t));
  check(`interruzione di 20 s in curva${noSpeed ? ', GPS senza velocità' : ''}: velocità giusta alla ripresa, buco nel giro, nessun allarme`,
    after < Math.max(3, before * 1.5) && hole > 19000 && run.crashes.length === 0,
    `errore alla ripresa ${after.toFixed(1)} km/h (prima ${before.toFixed(1)}), buco ${(hole / 1000).toFixed(1)} s`);
}

// ---------------------------------------------------------------- cadute e falsi allarmi
function scenario(name, steps, expectCrash, opts = {}) {
  for (const ios of [false, true]) {
    T = 0;
    const run = makeRun({ ios, ...opts });
    for (const [sec, o] of steps) run.drive(sec, o);
    check(`${ios ? 'iPhone' : 'Android'}: ${name}`, (run.crashes.length > 0) === expectCrash,
      run.crashes.length ? `allarme ${((run.crashes[0] - run.st.impactT) / 1000).toFixed(1)} s dopo l'urto` : 'nessun allarme');
  }
}
scenario('caduta: urto a 60 km/h, scivolata, moto a terra', [
  [8, { v: 60 / 3.6 }], [0.1, { v: 60 / 3.6, impact: 6 }], [3, { v: 0, accel: 7, lie: 1 }], [15, { v: 0, lie: 1 }],
], true);
scenario('buca forte e poi semaforo (moto in piedi)', [
  [8, { v: 60 / 3.6 }], [0.1, { v: 60 / 3.6, impact: 5 }], [4, { v: 60 / 3.6 }], [5, { v: 0, accel: 4 }], [40, { v: 0 }],
], false);
scenario('buca, si continua, poi si stacca il telefono a moto ferma', [
  [8, { v: 60 / 3.6 }], [0.1, { v: 60 / 3.6, impact: 5 }], [10, { v: 60 / 3.6 }], [5, { v: 0, accel: 4 }], [3, { v: 0 }], [20, { v: 0, phoneOff: true }],
], false);
scenario('si parcheggia e si stacca il telefono (nessun urto)', [
  [8, { v: 50 / 3.6 }], [6, { v: 0, accel: 3 }], [5, { v: 0 }], [30, { v: 0, phoneOff: true }],
], false);
scenario('strada molto sconnessa e poi stop', [
  [20, { v: 50 / 3.6, bump: 8 }], [5, { v: 0, accel: 4 }], [30, { v: 0 }],
], false);
scenario('caduta senza calibrazione: rilevamento spento', [
  [8, { v: 60 / 3.6 }], [0.1, { v: 60 / 3.6, impact: 6 }], [3, { v: 0, accel: 7, lie: 1 }], [15, { v: 0, lie: 1 }],
], false, { cal: false });

// ---------------------------------------------------------------- senza sensori di movimento (solo GPS)
for (const ios of [false, true]) {
  T = 0;
  const { rec, drive } = makeRun({ ios, sensors: false });
  drive(6, { v: 50 / 3.6, accel: 3 }); drive(10, { v: 50 / 3.6, R: 60 }); drive(6, { v: 0, accel: 4 });
  const smp = rec.finalize();
  const gyBrake = mean(smp.filter(p => p.t >= 18000 && p.t < 21000).map(p => p.gy));
  check(`${ios ? 'iPhone' : 'Android'}: solo GPS: campioni, piega zero, frenata dal GPS`,
    smp.length > 150 && smp.every(p => p.l === 0 && p.gx === 0) && gyBrake < -0.25, `${smp.length} campioni, frenata ${gyBrake.toFixed(2)} G`);
}

const fails = results.filter(r => !r.ok);
console.log(`\n${results.length - fails.length}/${results.length} controlli superati`);
process.exit(fails.length ? 1 : 0);
