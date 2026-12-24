// Simulatore fisico per la fusione dei sensori: la libreria (le prove sono in sim-recorder.mjs).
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
// orologio simulato, per chi usa la libreria: clock.reset() a ogni prova, clock.T il tempo in ms
export const clock = { get T() { return T; }, reset() { T = 0; }, quant(q) { QUANT = q; } };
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
// per ripetere una prova con un altro rumore
export function setSeed(x) { seed = x; for (let i = 0; i < 20; i++) rnd(); }
const gauss = s => s * Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

// Assi del telefono nel mondo (x est, y nord, z su) per rotta psi, piega phi, montaggio e
// angolo di sterzo delta (+ = ruota anteriore verso destra, solo col telefono sullo sterzo).
const RAKE = 24 * RAD, WHEELBASE = 1.4;
function deviceAxes(psi, phi, mount, delta = 0, pitch = 0) {
  // pitch: moto inclinata col muso in su (salita, assetto) rispetto alla calibrazione: la piega
  // si fa attorno all'asse di marcia inclinato, l'imbardata attorno alla verticale
  const f = [Math.sin(psi) * Math.cos(pitch), Math.cos(psi) * Math.cos(pitch), Math.sin(pitch)];   // avanti
  const rh = [Math.cos(psi), -Math.sin(psi), 0];        // destra orizzontale
  const z = cross(rh, f);                               // "su" della moto dritta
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
  return { x, y, z: zd, f, rh, sAx, u0: z };
}

const H = 1.0;   // altezza del telefono da terra (m)
// side: telefono spostato di lato rispetto al centro della moto (m, + a destra)
export function makeRun({ ios = false, mount = { tilt: 20 * RAD, roll: 0 }, gyroBias = 0.6, noise = 1, cal = true, sensors = true, calLean = 0, side = 0, diag = false, noSpeed = false,
  order = 'xyz', gyroOrder = null, steer = false, probe = null, vibe = null, gpsLag = 0, leak = 0, course = false, stall = null } = {}) {
  const st = { x: 0, y: 0, psi: 0, phi: 0, v: 0, lat0: 45.5, lon0: 9.2, lastPhi: 0, lyingSide: 0, phoneOff: false, dist: 0, impactT: 0, P: [] };
  const crashes = [];
  const sgn = ios ? -1 : 1;
  const bias = [gauss(gyroBias), gauss(gyroBias), gauss(gyroBias)];
  let rec;
  // vib: tremolio dell'accelerometro (m/s²): in marcia 0,5; motore al minimo 0,3; in mano 0,2; a terra spento 0,03
  // vibe 'real': vibrazioni misurate sul giro vero del 16/12 (CBR 600RR, Quad Lock sul manubrio):
  // giroscopio 7 °/s da fermi col motore acceso, 10 a 30 km/h, 18 a 100; accelerometro
  // 1,2 m/s² per asse da fermi, 3 a 100 km/h. Senza: vibrazioni molto più leggere (prove di base).
  const reading = (aKin, omega, axes, extraG = 0, vib = 0.5, gN = vib > 0.1 ? 0.8 : 0.1) => {
    const A = add(aKin, [0, 0, G]);
    const acc = [dot(A, axes.x), dot(A, axes.y), dot(A, axes.z)].map(v => sgn * (v + gauss(vib * noise) + (extraG ? extraG * (rnd() - 0.5) * 2 : 0)));
    const lin = [dot(aKin, axes.x), dot(aKin, axes.y), dot(aKin, axes.z)].map(v => sgn * (v + gauss(0.8 * vib * noise)));
    const w = [dot(omega, axes.x), dot(omega, axes.y), dot(omega, axes.z)].map((v, i) => v / RAD + gauss(gN * noise) + bias[i]);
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
  // gps(st): posizione da dare al posto di quella vera (null = nessun fix), per gallerie e fix sbagliati
  // gpsLag (in makeRun): il GPS riporta posizione e velocità di gpsLag secondi prima, come i telefoni veri
  // stall (in makeRun): la pagina si blocca ogni stall.every ms per stall.ms (da, a); le letture arrivano dopo, tutte insieme, o con
  // lost si perdono. Finché è bloccata non si muove niente: né GPS né cruscotto
  // (con numeri casuali suoi: il rumore resta quello dello stesso giro senza blocchi, e i due si possono confrontare)
  const past = [], queue = []; let stallAt = stall ? T + stall.every : Infinity, stallEnd = -1, sr = 11; const srnd = () => (sr = (sr * 16807) % 2147483647) / 2147483647;
  function drive(seconds, { v: vTarget, R = 0, accel = 2.5, bump = 0, impact = 0, lie = 0, phoneOff = false, hang = 0, tilt = 0, pause = false, bars = 0, gps = null, pitch = 0 }) {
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
      st.pitch = (st.pitch || 0) + (pitch * RAD - (st.pitch || 0)) * (1 - Math.exp(-dt / 1));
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
      let axes = deviceAxes(st.psi, phi, mount, st.delta, st.pitch);
      if (phoneOff || st.phoneOff) { st.phoneOff = true; axes = { ...deviceAxes(st.psi, 0, { tilt: 80 * RAD }), f: axes.f, rh: axes.rh }; }
      // accelerazione vera del telefono: derivata seconda della sua posizione (contatto + H·su)
      const up = add(sc(axes.u0, Math.cos(phi)), sc(axes.rh, Math.sin(phi)));
      const right = add(sc(axes.rh, Math.cos(phi)), sc(axes.u0, -Math.sin(phi)));
      const P = add([st.x, st.y, 0], sc(up, H), sc(right, side));
      st.P.push(P); if (st.P.length > 3) st.P.shift();
      const aKin = st.P.length === 3 ? st.P[2].map((x, i) => (x - 2 * st.P[1][i] + st.P[0][i]) / (dt * dt))
        : add(sc(axes.f, aLong), sc(axes.rh, st.v * st.psiDot));
      // leak: quota d'imbardata che finisce nel rollio misurato (vedi refineLean), come sui telefoni veri
      const omega = add([0, 0, -st.psiDot], sc(axes.f, phiDot - leak * st.psiDot), sc(axes.sAx, -deltaDot));
      const kmh = st.v * 3.6, quiet = lie || st.phoneOff;
      const vib = lie ? 0.03 : st.phoneOff ? 0.2 : vibe === 'real' ? 1.2 + 0.015 * kmh : st.v > 0.5 ? 0.5 : 0.3;
      const gN = quiet ? 0.1 : vibe === 'real' ? 7 + 0.1 * kmh : 0.8;
      let r = reading(quiet ? [0, 0, 0] : aKin, quiet ? [0, 0, 0] : omega, axes, bump, vib, gN);
      if (impact && k === 2) { const g = impact * G * sgn; r.accelerationIncludingGravity.x += g; st.impactT = T; }
      if (pause) continue;
      if (st.tap) { st.tap(r, dt); continue; }
      if (T >= stallAt) { stallEnd = T + stall.ms[0] + srnd() * (stall.ms[1] - stall.ms[0]); stallAt = T + stall.every; }
      if (T < stallEnd) { if (sensors && !stall.lost) queue.push(r); continue; }
      if (queue.length) { for (const q of queue) rec.motion(q); queue.length = 0; }
      if (sensors) rec.motion(r);
      // GPS a 1 Hz con rumore
      past.push({ T, x: st.x, y: st.y, v: st.v, psi: st.psi }); while (past.length > 2 && T - past[1].T > gpsLag * 1000 + 50) past.shift();
      if (k % 60 === 0) {
        const o = gps ? gps(st) : undefined;
        if (o) rec.fix({ coords: o });
        else if (o === undefined) {
          const P = gpsLag ? past[0] : st;
          const n = P.y + gauss(1.5 * noise), e = P.x + gauss(1.5 * noise);
          rec.fix({ coords: { latitude: st.lat0 + n / 111320, longitude: st.lon0 + e / (111320 * Math.cos(st.lat0 * RAD)),
            accuracy: 5, speed: noSpeed ? null : ios && P.v < 0.5 ? -1 : Math.max(0, P.v + gauss(0.15 * noise)), heading: course && P.v > 2 ? ((P.psi / RAD + gauss(2 * noise)) % 360 + 360) % 360 : ios ? -1 : null, altitude: 120 } });
        }
      }
      // live: la piega mostrata sul cruscotto (quella del campione appena emesso)
      if (k % 6 === 0) { rec.emit(); const s = rec.samples[rec.samples.length - 1]; if (s) log.push({ ...s, live: s.l, trueLean: phi / RAD * (lie ? 0 : 1), trueK: phiK / RAD, trueV: st.v, trueX: st.x, trueY: st.y, trueGx: st.v * st.psiDot / G, trueGy: aLong / G }); }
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
    // hold: secondi tenuta inclinata (l'app chiede di tenerla un attimo)
    const t = step('tilt', [[0.5, {}], [1.5, { tilt: probe.tilt }], ...(probe.hold ? [[probe.hold, { tilt: probe.tilt }]] : []), [2, {}]]);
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
export { G, RAD, dot, add, sc, cross, gauss, rnd, deviceAxes };
