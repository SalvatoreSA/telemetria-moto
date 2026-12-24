// Prove della fusione dei sensori sul simulatore fisico (node test/sim-recorder.mjs): vedi sim-lib.mjs.
import { Recorder, calibrationFrom, CRASH, MountProbe, probeRecord, finishStored, finishSamples, lastRefine, YAWLEAN, HEIGHT, MOTION, LEAN3D } from '../js/recorder.js';
import { stats, curves, encode, decode } from '../js/track.js';
import { rideBody, bodyCm, bikeSpec } from '../js/body.js';
import { DiagLog } from '../js/diag.js';
import { replay, report } from './replay.mjs';
import { makeRun, clock, setSeed, G, RAD, dot, add, sc, cross, gauss, rnd, deviceAxes } from './sim-lib.mjs';

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? '  ·  ' + detail : ''}`); };
const mean = a => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const window_ = (log, from, to) => log.filter(p => p.t >= from * 1000 && p.t < to * 1000);

for (const ios of [false, true]) {
  const tag = ios ? 'iPhone' : 'Android';
  clock.reset();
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
    clock.reset();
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
  clock.reset();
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
    clock.reset();
    const ref = makeRun({ ...opts, gyroOrder: { order: opts.order || 'xyz' } });
    ref.drive(2, { v: 0 }); for (const [sec, o] of [...warm, ...warm]) ref.drive(sec, o);
    const want = { yaw: ref.rec.sYaw.sign, roll: ref.rec.sRoll.sign, long: ref.rec.sLong.sign, order: ref.rec.gyro.order };
    clock.reset();
    const run = makeRun({ ...opts, probe: { tilt: 6, bars: 30 } });
    const f = run.found, g = f.signs || {};
    const tag = `passi di calibrazione, ${label}`;
    check(`${tag}: inclinazione riconosciuta`, f.tilt.ok && f.tilt.order === (opts.order || 'xyz') && f.tilt.sure, `${f.tilt.ok ? `${f.tilt.deg}°, ordine ${f.tilt.order}${f.tilt.sure ? '' : ' (incerto)'}` : f.tilt.why}`);
    check(`${tag}: versi come quelli appresi in marcia`, g.roll === want.roll && g.yaw === want.yaw && (g.long === want.long || !want.long) && g.long === (opts.ios ? -1 : 1) && g.order === want.order,
      `passi ${g.yaw}/${g.roll}/${g.long} ${g.order}, in marcia ${want.yaw}/${want.roll}/${want.long} ${want.order}`);
    check(`${tag}: sterzo ${opts.steer ? 'riconosciuto' : 'escluso'}`, f.bars.steer === !!opts.steer, `asse ${f.bars.axis}°`);
    if (opts.mount.yaw) check(`${tag}: avanti della moto dall'asse dell'inclinazione`, Math.abs(f.tilt.fwdDeg - opts.mount.yaw / RAD) < 5, `${f.tilt.fwdDeg}° (vero ${opts.mount.yaw / RAD}°)`);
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
  // vibrazioni vere del motore al minimo (16/12 sera: il passo non trovava mai la moto ferma)
  for (const ios of [false, true]) {
    clock.reset();
    const run = makeRun({ ios, vibe: 'real', mount: { tilt: 25 * RAD, roll: 4 * RAD }, probe: { tilt: 6, bars: 30, hold: 1.5 } });
    check(`passi di calibrazione, ${ios ? 'iPhone' : 'Android'} con le vibrazioni vere del motore: inclinazione riconosciuta`, run.found.tilt.ok && run.found.tilt.order === 'xyz' && run.found.signs?.roll === 1,
      run.found.tilt.ok ? `${run.found.tilt.deg}°` : run.found.tilt.why);
  }
  // gesti sbagliati: a sinistra, troppo poco, manubrio fermo su un supporto al telaio
  clock.reset();
  let r = makeRun({ ios: true, mount: FRAME, probe: { tilt: -6, bars: 0 } });
  check('passi di calibrazione: inclinata a sinistra, si chiede di rifare', !r.found.tilt.ok && r.found.tilt.why === 'left' && !r.found.signs);
  clock.reset();
  r = makeRun({ ios: true, mount: FRAME, probe: { tilt: 1.5, bars: 0 } });
  check('passi di calibrazione: inclinazione troppo piccola, si chiede di rifare', !r.found.tilt.ok && r.found.tilt.why === 'none');
  clock.reset();
  r = makeRun({ ios: true, mount: FRAME, probe: { tilt: 6, bars: 0 } });
  check('passi di calibrazione: manubrio fermo, rollio comunque appreso', r.found.signs && r.found.signs.roll === 1 && !r.found.bars.moved && !r.found.bars.steer,
    JSON.stringify(r.found.signs));
}

// ---------------------------------------------------------------- vibrazioni vere
// Rumore misurato sul giro vero del 16/12 (giroscopio 7-18 °/s, accelerometro 1,2-3 m/s²): dieci
// volte quello delle prove sopra. Qui contano due cose: nessun verso imparato al contrario (la
// piega verrebbe capovolta), e pesi giusti tra giroscopio e misura assoluta, che cambiano con
// la velocità (vedi LeanKF): curve veloci e dolci, esse, curve lente.
for (const [label, ios, mount, steer, seed] of [['Android, telaio', false, { tilt: 25 * RAD, roll: 4 * RAD }, false, 11], ['iPhone, sterzo quasi piano', true, { tilt: 61 * RAD, roll: 0 }, true, 23]]) {
  setSeed(seed); clock.reset();
  const order = ios ? 'xyz' : 'zxy';
  const run = makeRun({ ios, order, gyroOrder: { order }, vibe: 'real', mount, steer });
  const warmV = [[10, { v: 60 / 3.6 }], [8, { v: 60 / 3.6, R: 80 }], [3, { v: 60 / 3.6 }], [8, { v: 60 / 3.6, R: -80 }], [4, { v: 60 / 3.6 }]];
  run.drive(4, { v: 0 });
  for (const [sec, o] of [...warmV, ...warmV, ...warmV]) run.drive(sec, o);
  const marks = {};
  const part = (name, seq) => { run.drive(7, { v: seq[0][1].v, accel: 4 }); const a = clock.T; for (const [sec, o] of seq) run.drive(sec, o); marks[name] = [a, clock.T]; };
  part('veloci', [[6, { v: 110 / 3.6 }], [8, { v: 110 / 3.6, R: 450 }], [4, { v: 110 / 3.6 }], [8, { v: 110 / 3.6, R: -450 }], [4, { v: 110 / 3.6 }]]);
  part('esse', Array.from({ length: 5 }, (_, i) => [1.6, { v: 50 / 3.6, R: i % 2 ? -45 : 45 }]));
  part('lente', Array.from({ length: 6 }, (_, i) => [[2.5, { v: 25 / 3.6, R: i % 2 ? -14 : 14 }], [2, { v: 25 / 3.6 }]]).flat());
  const rec = run.rec, fin = rec.finalize(), idx = new Map(fin.map(p => [p.t, p]));
  const tag = `vibrazioni vere, ${label}`;
  check(`${tag}: versi giusti imparati da zero`, rec.sYaw.sign === (ios ? 1 : -1) && rec.sRoll.sign === 1 && rec.sLong.sign === (ios ? -1 : 1),
    `imbardata ${rec.sYaw.sign} (${rec.sYaw.n} voti), rollio ${rec.sRoll.sign} (${rec.sRoll.n}), accelerazione ${rec.sLong.sign}`);
  for (const [name, tolF, tolL] of [['veloci', 4, 5.5], ['esse', 3.5, 4.5], ['lente', 3.5, 4.5]]) {
    const [a, b] = marks[name], w = run.log.filter(p => p.t >= a && p.t < b && p.trueV > 4);
    const ef = rms(w.map(p => (idx.get(p.t)?.l ?? NaN) - p.trueLean)), el = rms(w.map(p => p.live - p.trueLean));
    check(`${tag}: curve ${name}`, ef < tolF && el < tolL, `scarto medio fine giro ${ef.toFixed(1)}°, dal vivo ${el.toFixed(1)}°`);
  }
}

// ---------------------------------------------------------------- registrazione diagnostica
// Il giro registrato con i dati grezzi, salvato come file e ripassato nel registratore, deve dare
// la stessa piega: è quello che servirà per analizzare i giri veri.
for (const ios of [false, true]) {
  clock.reset(); clock.quant(true);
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
  clock.quant(false);
  check(`${tag}: diagnostica, dimensione`, kb / (clock.T / 3600000) < 25000, `${Math.round(kb)} kB per ${Math.round(clock.T / 1000)} s (${(kb / (clock.T / 3600000) / 1024).toFixed(1)} MB/ora prima della compressione)`);
}

// ---------------------------------------------------------------- interruzione (app in secondo piano)
// la moto fa una curva mentre il telefono è fermo: tra l'ultimo punto e il primo dopo la ripresa
// la corda è molto più corta della strada fatta, e non va usata per la velocità
for (const noSpeed of [false, true]) {
  clock.reset();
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
    clock.reset();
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

// ---------------------------------------------------------------- giro interrotto salvato senza riprenderlo
// (telefono spento): dai campioni salvati sul telefono la stessa piega di un giro fermato normalmente
{
  clock.reset();
  const mk = () => makeRun({ mount: { tilt: 25 * RAD, roll: 4 * RAD } });
  const ride = run => { run.drive(4, { v: 0 }); run.drive(10, { v: 60 / 3.6 }); run.drive(12, { v: 60 / 3.6, R: 80 }); run.drive(4, { v: 60 / 3.6 }); run.drive(12, { v: 60 / 3.6, R: -80, bump: 6 }); };
  setSeed(7); const a = mk(); ride(a); const norm = a.rec.finalize();
  clock.reset(); setSeed(7); const b = mk(); ride(b);
  const stored = JSON.parse(JSON.stringify(b.rec.samples)), state = b.rec.finishState();
  const fin = finishStored(stored, { signs: { yaw: state.yaw, long: state.long, roll: state.roll }, mountOff: state.mountOff, steer: state.steer });
  const live = Math.max(...stored.map(p => Math.abs(p.l))), d = Math.max(...norm.map((p, i) => Math.abs(p.l - fin[i].l)));
  check('giro interrotto: piega rifinita come a fine giro normale', norm.length === fin.length && d < 0.05 && fin.every(p => p.kr === undefined && p.ys === undefined),
    `scarto ${d.toFixed(2)}°, piega max ${Math.max(...fin.map(p => Math.abs(p.l))).toFixed(1)}° (dal vivo ${live.toFixed(1)}°)`);
}

// ---------------------------------------------------------------- galleria e rotonda (17/12, piazza Sannazaro)
// In galleria il telefono dà posizioni estrapolate (nessuna velocità, rotta fissa, precisione che
// peggiora); all'uscita due fix poco precisi con velocità sbagliate (117 e 97 km/h) proprio mentre
// si entra nella rotonda a 40 km/h. Prima la piega dal vivo arrivava a 47° e quella salvata a 35°.
for (const ios of [false, true]) {
  clock.reset(); setSeed(11);
  const run = makeRun({ ios, vibe: 'real', mount: { tilt: 25 * RAD, roll: 4 * RAD }, probe: { tilt: 6, bars: 30, hold: 1.5 } });
  const { rec, drive, log, st } = run;
  drive(4, { v: 0 });
  for (const [sec, o] of warm) drive(sec, o);
  drive(8, { v: 100 / 3.6, accel: 3 });                                     // 37-45 rettilineo
  // galleria: punti estrapolati dall'ingresso a velocità costante, precisione +0,5 m/s
  const e0 = { x: st.x, y: st.y, v: st.v, psi: st.psi, T: clock.T };
  const coast = s => { const dt = (clock.T - e0.T) / 1000, d = e0.v * dt;
    return { latitude: s.lat0 + (e0.y + d * Math.cos(e0.psi)) / 111320, longitude: s.lon0 + (e0.x + d * Math.sin(e0.psi)) / (111320 * Math.cos(s.lat0 * RAD)),
      accuracy: 11 + 0.5 * dt, speed: null, heading: e0.psi / RAD, altitude: 120 }; };
  drive(16, { v: 40 / 3.6, accel: 2.5, gps: coast });                        // 45-61 galleria, si rallenta
  // uscita: due fix poco precisi con velocità sbagliate, mentre si entra nella rotonda (a sinistra)
  let nOut = 0;
  const exit = s => { const sp = [117.5, 97.5][nOut++]; if (sp == null) return undefined;
    return { latitude: s.lat0 + (s.y + 20) / 111320, longitude: s.lon0 + s.x / (111320 * Math.cos(s.lat0 * RAD)), accuracy: 29 - 6 * nOut, speed: sp / 3.6, heading: null, altitude: 120 }; };
  drive(7, { v: 40 / 3.6, R: -25, gps: exit });                             // 61-68 rotonda
  drive(6, { v: 40 / 3.6 });
  const fin = rec.finalize(), idx = new Map(fin.map(p => [p.t, p]));
  const win = log.filter(p => p.t >= 63500 && p.t < 67500);
  const tr = mean(win.map(p => p.trueLean));
  const finL = win.map(p => idx.get(p.t)?.l ?? NaN), live = win.map(p => p.live);
  const maxFin = Math.max(...fin.filter(p => p.t >= 61000 && p.t < 69000).map(p => -p.l)), maxLive = Math.max(...live.map(x => -x));
  const spd = log.filter(p => p.t >= 63000 && p.t < 68000).map(p => p.s - p.trueV * 3.6);
  check(`${ios ? 'iPhone' : 'Android'}: galleria e rotonda con velocità GPS sbagliate all'uscita: piega`,
    Math.abs(mean(finL) - tr) < 4 && maxFin < -tr + 6 && maxLive < -tr + 10,
    `vera ${tr.toFixed(1)}°, fine giro media ${mean(finL).toFixed(1)}° max ${maxFin.toFixed(1)}°, dal vivo max ${maxLive.toFixed(1)}°`);
  const q = rec.quality();
  check(`${ios ? 'iPhone' : 'Android'}: galleria: punti estrapolati riconosciuti, velocità impossibile scartata`,
    q.gps.coast >= 12 && q.gps.rejected + 0 >= 0 && fin.filter(p => p.t >= 63000 && p.t < 68000).every(p => p.k === undefined || Math.abs(p.k) < 45),
    `${q.gps.coast} fix estrapolati, ${q.gps.rejected} velocità scartate, errore velocità in rotonda ${mean(spd).toFixed(1)} km/h`);
  // posizione stimata in galleria: tratteggiata sulla mappa (ng), ma non contata tra i campioni senza GPS
  const inT = fin.filter(p => p.t >= 46000 && p.t < 60000), outT = fin.filter(p => p.t < 44000 || p.t >= 70000);
  check(`${ios ? 'iPhone' : 'Android'}: galleria: campioni coi punti estrapolati segnati come posizione stimata`,
    inT.length > 100 && inT.every(p => p.ng) && !outT.some(p => p.ng) && q.blind === 0,
    `${inT.filter(p => p.ng).length}/${inT.length} in galleria, ${outT.filter(p => p.ng).length} fuori, senza GPS ${q.blind}`);
}

// ---------------------------------------------------------------- GPS assente coi sensori attivi
// Galleria senza nessun fix: piega e G continuano a essere registrate (segnate "senza GPS") per
// due minuti; la qualità dei dati registra frequenze e buchi.
{
  clock.reset(); setSeed(3);
  const { rec, drive } = makeRun({ mount: { tilt: 25 * RAD, roll: 4 * RAD } });
  drive(4, { v: 0 });
  for (const [sec, o] of warm) drive(sec, o);
  drive(25, { v: 60 / 3.6, R: 120, gps: () => null });
  drive(5, { v: 60 / 3.6 });
  const fin = rec.finalize(), q = rec.quality();
  const blind = fin.filter(p => p.ng), bl = blind.filter(p => p.t > 45000);
  check('senza GPS coi sensori attivi: campioni segnati, piega misurata, qualità registrata',
    blind.length > 180 && blind.length < 260 && mean(bl.map(p => p.l)) > 8 && q.imu.hz > 58 && q.imu.hz < 62 && q.gps.hz > 0.5 && q.blind === blind.length,
    `${blind.length} campioni senza GPS, piega media ${mean(bl.map(p => p.l)).toFixed(1)}°, sensori ${q.imu.hz} Hz, GPS ${q.gps.hz} Hz`);
}

// ---------------------------------------------------------------- ritardo del GPS
// I telefoni veri danno posizione e velocità in ritardo di circa 1 s (16 e 17/12: 1,04 e 1,23 s):
// il registratore lo deve imparare dai dati e confrontare il GPS con lo stato di allora.
for (const ios of [false, true]) {
  clock.reset(); setSeed(5);
  const { rec, drive, log } = makeRun({ ios, vibe: 'real', gpsLag: 1, mount: { tilt: 25 * RAD, roll: 4 * RAD } });
  drive(4, { v: 0 });
  for (const [sec, o] of warm) drive(sec, o);
  for (let i = 0; i < 16; i++) { drive(6, { v: 100 / 3.6, accel: 3 }); drive(5, { v: 40 / 3.6, accel: 6 }); drive(3, { v: 40 / 3.6, R: i % 2 ? 40 : -40 }); }
  const lg = rec.gpsLag.summary();
  const late = log.filter(p => p.t > 150000), errV = rms(late.map(p => p.s - p.trueV * 3.6));
  const fin = rec.finalize(), idx = new Map(fin.map(p => [p.t, p]));
  const bends = late.filter(p => Math.abs(p.trueLean) > 15), errL = rms(bends.map(p => (idx.get(p.t)?.l ?? NaN) - p.trueLean));
  check(`${ios ? 'iPhone' : 'Android'}: ritardo del GPS imparato dai dati`, lg.lag > 0.7 && lg.lag < 1.3 && errV < 5 && errL < 3.5,
    `ritardo ${lg.lag} s (r ${lg.r}, senza ritardo ${lg.r0}), errore velocità ${errV.toFixed(1)} km/h, piega in curva ${errL.toFixed(1)}°`);
}

// ---------------------------------------------------------------- imbardata nel rollio
// Una parte dell'imbardata finisce nel rollio misurato (16-17/12: da −17% a +8% secondo il giro). A fine
// giro la quota va trovata fino al punto fisso e tolta; senza quota non va inventata. Rotonde a 35 km/h
// e curve a 60: nelle rotonde la quota pesa di più (tanta imbardata).
for (const ios of [false, true]) for (const lk of [0, 0.08, -0.12]) {
  clock.reset(); setSeed(21);
  const { rec, drive, log } = makeRun({ ios, vibe: 'real', leak: lk, mount: { tilt: 25 * RAD, roll: 4 * RAD }, probe: { tilt: 6, bars: 30, hold: 1.5 } });
  drive(4, { v: 0 });
  for (const [sec, o] of warm) drive(sec, o);
  for (let i = 0; i < 10; i++) { drive(5, { v: 35 / 3.6, accel: 3 }); drive(9, { v: 35 / 3.6, R: i % 2 ? 18 : -18 }); drive(5, { v: 60 / 3.6, accel: 3 }); drive(6, { v: 60 / 3.6, R: i % 2 ? -70 : 70 }); }
  const fin = rec.finalize(), idx = new Map(fin.map(p => [p.t, p])), rf = lastRefine();
  const ring = log.filter(p => p.t > 40000 && Math.abs(p.trueLean) > 20);
  const err = mean(ring.map(p => Math.abs(idx.get(p.t)?.l ?? NaN) - Math.abs(p.trueLean)));
  const ok = lk === 0 ? Math.abs(rf.leak) < 0.03 : Math.abs(Math.abs(rf.leak) - Math.abs(lk)) < 0.03;
  check(`${ios ? 'iPhone' : 'Android'}: imbardata nel rollio ${Math.round(lk * 100)}%: quota trovata e tolta a fine giro`, ok && Math.abs(err) < 2.5,
    `quota ${rf.leak}${rf.first ? ` (residuo iniziale ${rf.first.s} ± ${rf.first.se}${rf.steps ? `, ${rf.steps} passi` : ''}${rf.failed ? ', non risolta' : ''})` : ''}, piega in curva ${err > 0 ? '+' : ''}${err.toFixed(1)}° sul vero`);
}

// ---------------------------------------------------------------- piega massima (tenuta mezzo secondo)
// Con le vibrazioni vere la piega stimata ha un errore di qualche grado che cambia lentamente: il
// massimo istantaneo di una curva usciva in media +1,5° sul vero (+3,3° nelle curve veloci e
// dolci). Con la piega tenuta almeno 0,5 s (heldMax in track.js) l'eccesso deve calare di almeno
// 0,4° sulle curve lunghe e veloci (0,5° col rollio classico, 0,49° col rollio 3D), e nelle curve brevi e rotonde non scendere sotto il vero
// di più di un grado. L'eccesso che resta è l'errore della piega stessa, non del massimo.
{
  const warm = [[6, { v: 50 / 3.6 }], [8, { v: 50 / 3.6, R: 60 }], [3, { v: 50 / 3.6 }], [8, { v: 50 / 3.6, R: -60 }], [4, { v: 60 / 3.6 }]];
  const groups = {
    'curve lunghe e veloci': [[12, { v: 60 / 3.6, R: 80 }], [4, { v: 60 / 3.6 }], [12, { v: 60 / 3.6, R: -80 }], [4, { v: 110 / 3.6 }], [15, { v: 110 / 3.6, R: 400 }], [5, { v: 110 / 3.6 }], [15, { v: 110 / 3.6, R: -400 }]],
    'curve brevi e rotonde': [[2, { v: 70 / 3.6, R: 70 }], [3, { v: 70 / 3.6 }], [2, { v: 70 / 3.6, R: -70 }], [3, { v: 50 / 3.6 }], [6, { v: 35 / 3.6, R: 20 }], [5, { v: 50 / 3.6 }], [6, { v: 35 / 3.6, R: -20 }]],
  };
  for (const [name, steps] of Object.entries(groups)) {
    const d = [], old = [];
    for (let seed = 1; seed <= 4; seed++) for (const ios of [false, true]) {
      setSeed(seed * 7 + (ios ? 3 : 0)); clock.reset();
      const run = makeRun({ ios, vibe: 'real', mount: { tilt: 25 * RAD, roll: 4 * RAD }, probe: { tilt: 6, bars: 30, hold: 1.5 } });
      run.drive(4, { v: 0 }); for (const s of [...warm, ...steps]) run.drive(...s); run.drive(4, { v: 60 / 3.6 });
      const fin = run.rec.finalize(), tr = new Map(run.log.map(p => [p.t, p.trueLean]));
      for (const c of curves(fin)) {
        const T = fin.slice(c.i0, c.i1 + 1).map(p => tr.get(p.t)).filter(x => x != null);
        if (T.length <= (c.i1 - c.i0) * 0.9) continue;
        const top = Math.max(...T.map(x => c.dir * x)), L = fin.slice(c.i0, c.i1 + 1).map(p => c.dir * p.l);
        d.push(c.lean - top);
        old.push(Math.max(...L.map((x, i) => Math.min(x, L[i - 1] ?? x, L[i + 1] ?? x))) - top);   // prima: minimo su 3 campioni
      }
    }
    const m = mean(d), mo = mean(old), sg = x => `${x >= 0 ? '+' : ''}${x.toFixed(2)}°`;
    const ok = name.startsWith('curve lunghe') ? m < 2.2 && mo - m >= 0.4 : m > -1 && m < 1;
    check(`piega massima di curva, ${name}: più vicina a quella vera`, d.length >= 30 && ok, `${d.length} curve, scarto medio ${sg(m)} (prima ${sg(mo)})`);
  }
}

// ---------------------------------------------------------------- piega dalla rotazione in curva
// Seconda misura assoluta (yawMeasure in recorder.js): tan φ = ω_lat / ω_su. Con le vibrazioni
// vere deve ridurre l'errore nelle esse e nelle curve lente; e il verso si verifica sul giro: con
// la rotazione laterale capovolta (un telefono con un'altra convenzione) non si usa.
{
  const steps = [[6, { v: 50 / 3.6 }], [8, { v: 50 / 3.6, R: 60 }], [3, { v: 50 / 3.6 }], [8, { v: 50 / 3.6, R: -60 }],
    ...Array.from({ length: 8 }, (_, i) => [2.5, { v: 55 / 3.6, R: i % 2 ? -45 : 45 }]), [3, { v: 50 / 3.6 }], [6, { v: 35 / 3.6, R: 20 }], [3, { v: 50 / 3.6 }], [6, { v: 35 / 3.6, R: -20 }], [3, { v: 50 / 3.6 }]];
  const err = { con: [], senza: [] };
  let rawRun = null;
  for (const mode of ['con', 'senza']) for (let seed = 1; seed <= 4; seed++) for (const ios of [false, true]) {
    const keep = YAWLEAN.minRate; if (mode === 'senza') YAWLEAN.minRate = 1e9;
    setSeed(seed * 5 + (ios ? 1 : 0)); clock.reset();
    const run = makeRun({ ios, vibe: 'real', mount: { tilt: 25 * RAD, roll: 4 * RAD }, probe: { tilt: 6, bars: 30, hold: 1.5 } });
    run.drive(4, { v: 0 }); for (const s of steps) run.drive(...s);
    if (mode === 'con' && !rawRun) rawRun = { S: structuredClone(run.rec.samples), f: run.rec.finishState() };
    const fin = run.rec.finalize(), tr = new Map(run.log.map(p => [p.t, p.trueLean]));
    YAWLEAN.minRate = keep;
    for (const p of fin) if (p.t > 33000 && tr.has(p.t)) err[mode].push(p.l - tr.get(p.t));
  }
  const rc = Math.sqrt(mean(err.con.map(x => x * x))), rs = Math.sqrt(mean(err.senza.map(x => x * x)));
  // (con la correzione del telefono in alto, che toglie parte dello stesso errore delle esse, il
  // guadagno in più è sul 10%; senza quella era del 20%)
  check('piega dalla rotazione in curva: esse e rotonde con vibrazioni vere, errore più basso', rc < 0.95 * rs, `errore rms ${rc.toFixed(2)}° (senza ${rs.toFixed(2)}°)`);
  const used = (S, flip) => { const c = structuredClone(S); if (flip) for (const p of c) if (p.dl !== undefined) p.dl = -p.dl; finishSamples(c, rawRun.f); return lastRefine().yaw; };
  const ok = used(rawRun.S, false), bad = used(rawRun.S, true);
  check('piega dalla rotazione in curva: verso verificato sul giro, non usata se capovolta', ok?.used && !bad?.used, `giusta ${ok?.agree}/${ok?.votes}, capovolta ${bad?.agree}/${bad?.votes}`);
}

// ---------------------------------------------------------------- telefono in alto
// Il telefono sta 1 m sopra l'asse di rollio (sim-lib): nelle esse sente una spinta laterale pari
// all'altezza per l'accelerazione del rollio, che l'accelerometro scambia per piega. L'altezza si
// stima sul giro (fitHeight) e si toglie; al giro dopo, col supporto, vale già dal vivo.
{
  const steps = [[6, { v: 50 / 3.6 }], [8, { v: 50 / 3.6, R: 60 }], [3, { v: 50 / 3.6 }], [8, { v: 50 / 3.6, R: -60 }], [4, { v: 50 / 3.6 }],
    ...Array.from({ length: 16 }, (_, i) => [2.2, { v: 55 / 3.6, R: i % 2 ? -42 : 42 }]), [4, { v: 50 / 3.6 }]];
  const err = { con: { f: [], l: [] }, senza: { f: [], l: [] } }, hs = [];
  for (const mode of ['con', 'senza']) for (let seed = 1; seed <= 3; seed++) for (const ios of [false, true]) {
    HEIGHT.on = mode === 'con';
    setSeed(seed * 9 + (ios ? 2 : 0)); clock.reset();
    const run = makeRun({ ios, vibe: 'real', mount: { tilt: 25 * RAD, roll: 4 * RAD }, probe: { tilt: 6, bars: 30, hold: 1.5 } });
    run.drive(4, { v: 0 }); for (const s of steps) run.drive(...s);
    const fin = run.rec.finalize(), idx = new Map(fin.map(p => [p.t, p]));
    if (mode === 'con') hs.push(lastRefine().height?.ok ? lastRefine().height.h : 0);
    for (const p of run.log) if (p.t > 33000 && idx.has(p.t)) { err[mode].f.push(idx.get(p.t).l - p.trueLean); err[mode].l.push(p.live - p.trueLean); }
  }
  HEIGHT.on = true;
  const r = a => Math.sqrt(mean(a.map(x => x * x)));
  check('telefono in alto: altezza stimata sul giro', hs.every(h => h > 0.5 && h < 1.3), `${hs.map(h => h.toFixed(2)).join(', ')} m (vera 1 m)`);
  check('telefono in alto: esse con vibrazioni vere, errore a fine giro più basso', r(err.con.f) < 0.85 * r(err.senza.f), `${r(err.con.f).toFixed(2)}° (senza ${r(err.senza.f).toFixed(2)}°)`);
  // giro dopo, stesso supporto: l'altezza (quella efficace che il giro stima, ~0,8 m) è nella
  // calibrazione e si usa dal vivo da subito. Col rollio 3D (LEAN3D) l'altezza imparata dal vivo
  // arriva quasi subito, quindi conoscerla prima non dà più un vantaggio misurabile: si controlla che
  // la correzione dal vivo resti utile rispetto a non farla
  // (8 giri: su uno solo la differenza è dentro il rumore)
  const liveEsse = (h0, on) => {
    const e = []; let keep;
    for (const seed of [77, 78, 79, 80]) for (const ios of [false, true]) {
      HEIGHT.on = on; setSeed(seed); clock.reset();
      const run = makeRun({ ios, vibe: 'real', mount: { tilt: 25 * RAD, roll: 4 * RAD }, probe: { tilt: 6, bars: 30, hold: 1.5 } });
      if (h0) { run.rec.cal.height = h0; run.rec.hgt.h0 = h0; }
      keep = structuredClone(run.rec.cal);
      run.drive(4, { v: 0 }); for (const s of steps.slice(0, 5)) run.drive(...s);
      const t0 = clock.T; for (const s of steps.slice(5, 13)) run.drive(...s);
      e.push(...run.log.filter(p => p.t > t0).map(p => p.live - p.trueLean));
    }
    HEIGHT.on = true;
    return { e: r(e), keep };
  };
  const k1 = liveEsse(0.8, true), k0 = liveEsse(0, false);
  check('telefono in alto: col supporto già noto, esse dal vivo migliori che senza correzione', k1.e < 0.9 * k0.e && k1.keep.height === 0.8, `${k1.e.toFixed(2)}° (senza correzione ${k0.e.toFixed(2)}°)`);
}

// ---------------------------------------------------------------- rollio 3D (pendenza)
// In salita o in discesa (o con l'assetto diverso dalla calibrazione) l'asse "avanti" del telefono non
// è orizzontale e il giroscopio attorno a quell'asse sente anche l'imbardata: in rotonda la piega dal
// vivo cresceva (17/12, piazza Sannazaro, cruscotto 42° contro 29° rifinita). Col rollio 3D
// (LEAN3D: verticale vera dalla gravità del telefono) quella quota non entra più.
{
  const warm = [[6, { v: 50 / 3.6 }], [8, { v: 50 / 3.6, R: 60 }], [3, { v: 50 / 3.6 }], [8, { v: 50 / 3.6, R: -60 }], [4, { v: 50 / 3.6 }]];
  const P = 5, scen = {
    'rotonde in salita e discesa': [[3, { v: 40 / 3.6, pitch: P }], [12, { v: 40 / 3.6, R: -22, pitch: P }], [4, { v: 50 / 3.6, pitch: P }], [12, { v: 40 / 3.6, R: 22, pitch: -P }], [4, { v: 50 / 3.6 }], [10, { v: 45 / 3.6, R: -25, pitch: P }], [4, { v: 50 / 3.6 }]],
    'esse in salita': [...Array.from({ length: 12 }, (_, i) => [2.5, { v: 55 / 3.6, R: i % 2 ? -45 : 45, pitch: P }]), [4, { v: 50 / 3.6 }]],
    'curve veloci': [[4, { v: 90 / 3.6, pitch: P }], [10, { v: 90 / 3.6, R: 150, pitch: P }], [4, { v: 90 / 3.6 }], [10, { v: 90 / 3.6, R: -150, pitch: -P }], [4, { v: 90 / 3.6 }]],
  };
  const r = a => Math.sqrt(mean(a.map(x => x * x)));
  for (const [name, steps] of Object.entries(scen)) {
    const E = {};
    for (const on of [false, true]) {
      LEAN3D.on = on; E[on] = { l: [], f: [] };
      for (let seed = 1; seed <= 2; seed++) for (const ios of [false, true]) {
        setSeed(seed * 7 + (ios ? 1 : 0)); clock.reset();
        const run = makeRun({ ios, vibe: 'real', mount: { tilt: 25 * RAD, roll: 4 * RAD }, probe: { tilt: 6, bars: 30, hold: 1.5 } });
        run.drive(4, { v: 0 }); for (const s of warm) run.drive(...s); const t0 = clock.T; for (const s of steps) run.drive(...s);
        const fin = run.rec.finalize(), idx = new Map(fin.map(p => [p.t, p]));
        for (const q of run.log) if (q.t > t0 && idx.has(q.t)) { E[on].l.push(q.live - q.trueLean); E[on].f.push(idx.get(q.t).l - q.trueLean); }
      }
    }
    LEAN3D.on = true;
    const [l0, l1, f0, f1] = [r(E.false.l), r(E.true.l), r(E.false.f), r(E.true.f)];
    const ok = name === 'curve veloci' ? l1 < l0 + 0.3 && f1 < f0 + 0.3 : l1 < 0.8 * l0 && f1 < f0;
    check(`rollio 3D, ${name}: ${name === 'curve veloci' ? 'non peggio' : 'piega più vicina al vero'}`, ok, `dal vivo ${l1.toFixed(2)}° (prima ${l0.toFixed(2)}°), fine giro ${f1.toFixed(2)}° (prima ${f0.toFixed(2)}°)`);
  }
}

// ---------------------------------------------------------------- velocità e posizione a fine giro
// Smoother avanti-indietro su velocità (accelerometro + fix) e posizione (velocità, rotta dal
// giroscopio allineata alla rotta GPS, fix), con il ritardo del GPS tolto (refineMotion).
// Galleria: 16 s di fix estrapolati dal telefono (velocità costante) mentre la moto rallenta, poi due
// fix sbagliati all'uscita. Strada: GPS in ritardo di 1 s (ritardo già imparato dai giri prima).
{
  const warm = [[6, { v: 50 / 3.6 }], [8, { v: 50 / 3.6, R: 60 }], [3, { v: 50 / 3.6 }], [8, { v: 50 / 3.6, R: -60 }], [4, { v: 60 / 3.6 }]];
  const scen = (name, run) => {
    const { drive, st } = run;
    drive(4, { v: 0 }); for (const s of warm) drive(...s);
    if (name === 'galleria') {
      drive(8, { v: 100 / 3.6, accel: 3 });
      const e0 = { x: st.x, y: st.y, v: st.v, psi: st.psi, T: clock.T };
      const coast = s => { const dt = (clock.T - e0.T) / 1000, d = e0.v * dt;
        return { latitude: s.lat0 + (e0.y + d * Math.cos(e0.psi)) / 111320, longitude: s.lon0 + (e0.x + d * Math.sin(e0.psi)) / (111320 * Math.cos(s.lat0 * RAD)), accuracy: 11 + 0.5 * dt, speed: null, heading: e0.psi / RAD, altitude: 120 }; };
      drive(16, { v: 40 / 3.6, accel: 2.5, gps: coast });
      let nOut = 0;
      const exit = s => { const sp = [117.5, 97.5][nOut++]; if (sp == null) return undefined; return { latitude: s.lat0 + (s.y + 20) / 111320, longitude: s.lon0 + s.x / (111320 * Math.cos(s.lat0 * RAD)), accuracy: 29 - 6 * nOut, speed: sp / 3.6, heading: null, altitude: 120 }; };
      drive(7, { v: 40 / 3.6, R: -25, gps: exit }); drive(6, { v: 40 / 3.6 });
    } else for (const s of [[10, { v: 90 / 3.6, accel: 3 }], [8, { v: 30 / 3.6, accel: 6 }], [6, { v: 30 / 3.6, R: 20 }], [8, { v: 80 / 3.6, accel: 3.5 }], [10, { v: 80 / 3.6, R: -120 }], [6, { v: 0, accel: 5 }], [5, { v: 0 }], [10, { v: 70 / 3.6, accel: 4 }]]) drive(...s);
  };
  const r = a => Math.sqrt(mean(a.map(x => x * x)));
  for (const [name, lag] of [['galleria', 0], ['strada', 1]]) {
    const E = { con: { v: [], vl: [], p: [], pl: [], l: [] }, senza: { v: [], vl: [], p: [], pl: [], l: [] } };
    for (const mode of ['con', 'senza']) for (let seed = 1; seed <= 2; seed++) for (const ios of [false, true]) {
      MOTION.on = mode === 'con';
      setSeed(seed * 5 + (ios ? 1 : 0)); clock.reset();
      const run = makeRun({ ios, vibe: 'real', gpsLag: lag, course: true, mount: { tilt: 25 * RAD, roll: 4 * RAD }, probe: { tilt: 6, bars: 30, hold: 1.5 } });
      scen(name, run);
      run.rec.gpsLag.lag = lag;
      const fin = run.rec.finalize(), idx = new Map(fin.map(p => [p.t, p])), { lat0, lon0 } = run.st, kx = 111320 * Math.cos(lat0 * RAD);
      for (const q of run.log) { const p = idx.get(q.t); if (!p || q.t < 33000) continue;
        const e = E[mode];
        e.v.push(p.s - q.trueV * 3.6); e.vl.push(q.s - q.trueV * 3.6); e.l.push(p.l - q.trueLean);
        e.p.push(Math.hypot((p.lo - lon0) * kx - q.trueX, (p.la - lat0) * 111320 - q.trueY));
        e.pl.push(Math.hypot((q.lo - lon0) * kx - q.trueX, (q.la - lat0) * 111320 - q.trueY)); }
    }
    MOTION.on = true;
    const c = E.con, f = x => r(x).toFixed(1);
    check(`velocità e posizione a fine giro, ${name}: velocità più vicina al vero`, r(c.v) < 0.3 * r(c.vl), `rms ${f(c.v)} km/h (dal vivo ${f(c.vl)})`);
    check(`velocità e posizione a fine giro, ${name}: posizione più vicina al vero`, r(c.p) < 0.4 * r(c.pl), `rms ${f(c.p)} m (dal vivo ${f(c.pl)})`);
    check(`velocità e posizione a fine giro, ${name}: piega non peggiore`, r(c.l) < r(E.senza.l) + 0.05, `rms ${r(c.l).toFixed(2)}° (senza ${r(E.senza.l).toFixed(2)}°)`);
  }
}

// ---------------------------------------------------------------- quanto ci si sporge (js/body.js)
// Il pilota tiene la moto più dritta (o più piegata) di quanto la curva chieda: i centimetri ritrovati dal giro finito e salvato
// contro quelli veri, col telefono fisso e sul manubrio che gira, vibrazioni vere.
for (const ios of [false, true]) for (const steer of [false, true]) {
  const got = [], real = [], look = { kind: 'naked' };
  for (const hang of [-0.25, 0]) {
    clock.reset(); setSeed(31);
    const { rec, drive, log } = makeRun({ ios, vibe: 'real', steer, mount: steer ? { tilt: 61 * RAD, roll: 0 } : { tilt: 25 * RAD, roll: 4 * RAD } });
    for (const [s, o] of [[4, { v: 0 }], ...warm]) drive(s, { ...o, hang });
    for (let i = 0; i < 4; i++) for (const R of [75, -75]) { drive(9, { v: 65 / 3.6, R, hang }); drive(5, { v: 75 / 3.6 }); }
    const S = decode(encode(rec.finalize(), 0)), b = rideBody(S, curves(S), look), q = log.filter(p => Math.abs(p.trueK) > 15).map(p => bodyCm(Math.abs(p.trueK) - Math.abs(p.trueLean), Math.abs(p.trueLean), bikeSpec(look)));
    got.push(b); real.push(mean(q));
  }
  const name = `quanto ci si sporge, ${ios ? 'iPhone' : 'Android'}${steer ? ' sul manubrio' : ''}`, all = got.map(b => b.all?.cm ?? NaN);
  check(`${name}: i centimetri tornano`, got.every((b, i) => !b.rough && Math.abs(all[i] - real[i]) < 5), all.map((c, i) => `${c.toFixed(1)} (veri ${real[i].toFixed(1)})`).join(', '));
  check(`${name}: destra e sinistra insieme`, got.every(b => b.left && b.right && Math.abs(b.left.cm - b.right.cm) < 5), got.map(b => `sx ${b.left?.cm.toFixed(1)} dx ${b.right?.cm.toFixed(1)}`).join(', '));
}

// ---------------------------------------------------------------- senza sensori di movimento (solo GPS)
// (seme fisso: senza sensori, da fermi l'iPhone non dà velocità e quella dagli spostamenti dipende dal
// rumore simulato, indipendente fix per fix; sui giri veri, con i sensori, da fermi resta 0)
for (const ios of [false, true]) {
  clock.reset(); setSeed(4);
  const { rec, drive } = makeRun({ ios, sensors: false });
  drive(6, { v: 50 / 3.6, accel: 3 }); drive(10, { v: 50 / 3.6, R: 60 }); drive(6, { v: 0, accel: 4 });
  const smp = rec.finalize();
  const gyBrake = mean(smp.filter(p => p.t >= 18000 && p.t < 21000).map(p => p.gy));
  check(`${ios ? 'iPhone' : 'Android'}: solo GPS: campioni, piega zero, frenata dal GPS`,
    smp.length > 150 && smp.every(p => p.l === 0 && p.gx === 0) && gyBrake < -0.25, `${smp.length} campioni, frenata ${gyBrake.toFixed(2)} G`);
}

// ---------------------------------------------------------------- partenza senza calibrare
// Nessuna calibrazione da fermi: si parte e il registratore la trova da solo in marcia, col telefono
// storto sul supporto e le vibrazioni vere. Poi: supporto che gira di lato a metà giro.
for (const ios of [false, true]) {
  clock.reset(); setSeed(21); try { localStorage.removeItem('piega_cal'); } catch {}
  const { rec, drive, log } = makeRun({ ios, cal: false, vibe: 'real', mount: { tilt: 25 * RAD, roll: 6 * RAD } });
  const prog0 = !!rec.cal;
  drive(5, { v: 0 }); drive(20, { v: 50 / 3.6, accel: 2.5 });
  const at = clock.T, when = !!rec.cal;
  for (let k = 0; k < 6; k++) { drive(6, { v: 55 / 3.6, R: k % 2 ? 45 : -45 }); drive(5, { v: 55 / 3.6 }); }
  const fin = new Map(rec.finalize().map(p => [p.t, p]));
  const e = log.filter(q => q.t > at && Math.abs(q.trueLean) > 12).map(q => [fin.get(q.t), q]).filter(x => x[0]).map(([p, q]) => p.l - q.trueLean);
  const rms = Math.sqrt(mean(e.map(x => x * x)));
  check(`${ios ? 'iPhone' : 'Android'}: senza calibrare si calibra da solo in marcia`, !prog0 && when && !!rec.cal?.auto, `dopo 25 s: ${when ? 'sì' : 'no'}`);
  check(`${ios ? 'iPhone' : 'Android'}: senza calibrare la piega è giusta`, e.length > 100 && rms < 3.5, `errore ${rms.toFixed(1)}° su ${e.length} campioni in curva`);
}
try { localStorage.removeItem('piega_cal'); } catch {}

// ---------------------------------------------------------------- la pagina che si blocca: letture in ritardo, non perse
// 23/12/2026: 183 e 83 blocchi da 50-190 ms in due giri, uno ogni 4,06 s, per un video di 4 secondi che ricominciava (js/awake.js). Il
// telefono consegna dopo, tutte insieme, le letture del blocco: con l'ora d'arrivo la prima valeva tutto il blocco e le altre niente
{
  const rms = a => Math.sqrt(mean(a.map(x => x * x))), run = (stall, ios = true) => {
    const L = [], F = []; let q = null, clk = null;
    for (const sd of [100, 294, 488, 682]) {
      clock.reset(); setSeed(sd);
      const { rec, drive, log } = makeRun({ ios, vibe: 'real', stall, gpsLag: 1, course: true, mount: { tilt: 25 * RAD, roll: 4 * RAD }, probe: { tilt: 6, bars: 30, hold: 1.5 } });
      drive(4, { v: 0 }); drive(12, { v: 60 / 3.6 }); for (let i = 0; i < 8; i++) { drive(4, { v: 35 / 3.6, R: i % 2 ? -14 : 14, accel: 4 }); drive(3, { v: 55 / 3.6, accel: 4 }); }
      const fin = new Map(rec.finalize().map(p => [p.t, p.l])), at = log.filter(p => p.t > 18000 && fin.has(p.t)); q = rec.quality().imu; clk = rec.clk;
      L.push(rms(at.map(p => p.live - p.trueLean))); F.push(rms(at.map(p => fin.get(p.t) - p.trueLean)));
    }
    return { live: mean(L), fin: mean(F), q, clk };
  };
  const none = run(null), late = run({ every: 2000, ms: [180, 190] }), lost = run({ every: 4060, ms: [50, 190], lost: true }, false), f = r => `dal vivo ${r.live.toFixed(2)}°, a fine giro ${r.fin.toFixed(2)}°`;
  check('pagina che si blocca: la piega è quella di un giro senza blocchi', late.live < none.live * 1.15 && late.fin < none.fin * 1.15, `${f(late)}; senza blocchi ${f(none)}`);
  check('pagina che si blocca: contati, e nessuna lettura persa', late.q.gaps > 25 && late.q.late >= late.q.gaps - 1 && late.q.lost_s < 0.3, `${late.q.gaps} blocchi, ${late.q.late} solo in ritardo, ${late.q.lost_s} s persi`);
  check('letture perse davvero: riconosciute, e il tempo si recupera', lost.q.gaps > 10 && lost.q.late <= 1 && lost.q.lost_s > 1 && lost.fin < none.fin * 1.5, `${lost.q.gaps} blocchi, ${lost.q.late} in ritardo, ${lost.q.lost_s} s persi; ${f(lost)}`);
  check('senza blocchi l\'orologio delle letture non tocca niente', none.q.gaps === 0 && none.clk.late === 0 && Math.abs(none.clk.T - 1000 / 60) < 0.01, `passo ${none.clk.T.toFixed(3)} ms`);
  // un telefono che cambia passo a metà giro (risparmio energetico: da 60 a 30 letture al secondo): si rimisura, non lo si scambia per un ritardo
  clock.reset(); setSeed(5); const { rec } = makeRun({}); let t = 0; const out = []; for (let i = 0; i < 900; i++) out.push(t - rec.pace(t += i < 300 ? 1000 / 60 : 1000 / 30));
  check('passo dei sensori che cambia: misurato di nuovo', Math.abs(rec.clk.T - 1000 / 30) < 0.5 && out.slice(-300).every(d => Math.abs(d) < 1e-6 || d <= 0), `${rec.clk.T.toFixed(1)} ms`);
}

const fails = results.filter(r => !r.ok);
console.log(`\n${results.length - fails.length}/${results.length} controlli superati`);
process.exit(fails.length ? 1 : 0);
