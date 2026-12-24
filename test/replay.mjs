// Ripasso di una registrazione diagnostica (vedi js/diag.js) nel registratore vero.
//   node test/replay.mjs piega-diag-….json.gz [--csv uscita.csv] [--da-zero]
// Rigioca sensori e GPS con i tempi originali e stampa: qualità dei dati, cosa ha imparato il
// registratore, piega dal vivo e a fine giro, urti, interruzioni, curve. --da-zero toglie quello
// che il telefono aveva già imparato nei giri precedenti (versi, errore di montaggio, avanti).
// Il ripasso è fedele: la piega dal vivo ricalcolata deve coincidere con quella registrata.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Recorder, CRASH, steerMedian } from '../js/recorder.js';
import { stats, curves } from '../js/track.js';
import { rideBody } from '../js/body.js';

const RAD = Math.PI / 180;
const median = a => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : NaN; };
const pct = (a, q) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(q * b.length))] : NaN; };

export function readDiag(file) {
  let buf = readFileSync(file);
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);
  const d = JSON.parse(buf.toString('utf8'));
  if (d.format !== 'piega-diag') throw new Error('Non è una registrazione diagnostica di Piega');
  return d;
}

// Rigioca le righe nel registratore. Restituisce lo stato a ogni campione e il giro finale.
// keepRaw: restituisce anche i campioni grezzi e lo stato di fine giro (per rifare la fine giro con altre scelte)
export function replay(data, { fresh = false, keepRaw = false } = {}) {
  const meta = data.meta;
  const rows = data.chunks.flat();
  const prevNow = Object.getOwnPropertyDescriptor(performance, 'now'), prevDate = Date.now;
  // stesso orologio dell'originale: i tempi delle righe partono da p0
  const p0 = meta.p0 || 0;
  let T = p0;
  Object.defineProperty(performance, 'now', { value: () => T, configurable: true });
  Date.now = () => meta.startedAt + (T - p0);
  try {
    let cal = meta.cal ? structuredClone(meta.cal) : null;
    if (cal && fresh) { cal.signs = null; cal.steer = null; delete cal.mountOff; delete cal.fwdAdj; }
    // registrazioni fatte prima di cal.steerFrom: l'ultimo passo «gira il manubrio» riuscito
    const bars = cal?.probe?.tries?.filter(t => t.k === 'bars' && t.moved).pop();
    if (cal && !fresh && cal.steerFrom === undefined && bars && cal.steer === bars.steer) cal.steerFrom = 'cal';
    const crashes = [], trace = [], events = [];
    // ordine degli assi del giroscopio noto all'avvio (le registrazioni più vecchie non lo hanno)
    const rec = new Recorder({ cal, crashDetection: meta.crash !== false, onCrash: () => crashes.push(T - p0), gyroOrder: fresh ? null : meta.gyro ?? null });
    rec.running = true; rec.t0 = Date.now();
    let emitted = null;
    rec.onSample = s => { emitted = s; };
    const learnedAt = {};
    const hasTicks = rows.some(r => r[0] === 2);
    let nextTick = p0 + 100;
    const tick = live => {
      emitted = null;
      rec.emit();
      if (!emitted) return;
      for (const k of ['sYaw', 'sRoll', 'sLong']) if (learnedAt[k] == null && rec[k].known) learnedAt[k] = T - p0;
      if (learnedAt.gyro == null && rec.gyro.decided) learnedAt.gyro = T - p0;
      trace.push({ t: T - p0, s: emitted.s, l: emitted.l, gx: emitted.gx, gy: emitted.gy, la: emitted.la, lo: emitted.lo,
        k: rec.leanK, A: rec.leanAbs, off: rec.offRaw, mo: rec.mountOff, jit: rec.jitter, tilt: rec.tiltDeg, acc: rec.accMag,
        liveRec: live ? live.l : null, ys: rec.sYaw.value, lv: rec.liveLean() });
    };
    for (const r of rows) {
      if (!hasTicks) while (nextTick <= p0 + r[1]) { T = nextTick; tick(); nextTick += 100; }
      T = p0 + r[1];
      if (r[0] === 0) {
        rec.motion({ interval: r[11] ?? undefined, accelerationIncludingGravity: { x: r[2], y: r[3], z: r[4] },
          acceleration: r[5] == null ? null : { x: r[5], y: r[6], z: r[7] },
          rotationRate: r[8] == null ? null : { beta: r[8], gamma: r[9], alpha: r[10] } });
      } else if (r[0] === 1) {
        // istante della misura (diagnostica v2): sullo stesso orologio dei sensori
        rec.fix({ timestamp: r[8] != null ? r[8] + p0 + performance.timeOrigin : undefined,
          coords: { latitude: r[2], longitude: r[3], accuracy: r[4], speed: r[5], heading: r[6], altitude: r[7] } });
      } else if (r[0] === 2) {
        tick({ l: r[2], s: r[3] });
      } else if (r[0] === 3) events.push({ t: r[1], kind: r[2], data: r[3] });
    }
    const quality = rec.quality();
    const raw = keepRaw ? { samples: structuredClone(rec.samples), state: rec.finishState() } : null;
    const samples = rec.finalize();
    quality.leak = rec.quality().leak; quality.yaw_lean = rec.quality().yaw_lean; quality.motion = rec.quality().motion;
    return { meta, rows, rec, trace, samples, crashes, events, learnedAt, quality, raw };
  } finally {
    if (prevNow) Object.defineProperty(performance, 'now', prevNow); else delete performance.now;
    Date.now = prevDate;
  }
}

// I blocchi della pagina hanno un passo? Se le distanze fra l'uno e l'altro sono tutte multiple dello stesso tempo è un lavoro fisso
// dell'app, non il telefono né la strada (23/12/2026: 4,06 s, il video che teneva acceso lo schermo). m: istanti delle letture (ms).
// Restituisce { n, P (ms), on } con P null se non c'è un passo.
export function beat(m) {
  const seg = [[]]; for (let i = 1; i < m.length; i++) { const g = m[i] - m[i - 1]; if (g > 2000) seg.push([]); else if (g > 50) seg[seg.length - 1].push(m[i]); }
  const S = seg.filter(x => x.length > 3), n = seg.reduce((a, x) => a + x.length, 0), k = S.reduce((a, x) => a + x.length, 0); if (k < 12) return { n, P: null, on: 0 };
  // quanto le ore dei blocchi, riportate su un giro di P, cadono tutte nello stesso punto (0-1); un'interruzione fa ripartire il giro
  const R = P => S.reduce((a, x) => { let c = 0, d = 0; for (const t of x) { c += Math.cos(2 * Math.PI * t / P); d += Math.sin(2 * Math.PI * t / P); } return a + Math.hypot(c, d); }, 0) / k;
  let P = 0, best = 0; for (let p = 1000; p < 15000; p *= 1.0005) { const r = R(p); if (r > best) { best = r; P = p; } }
  if (best < Math.sqrt(12 / k)) return { n, P: null, on: 0 };
  for (const q of [2, 3, 4]) { let r = 0, at = 0; for (let p = P * q * 0.99; p < P * q * 1.01; p *= 1.0005) { const v = R(p); if (v > r) { r = v; at = p; } } if (r > best * 0.9) { P = at; best = Math.max(best, r); break; } }
  // passo esatto dalle distanze brevi, poi quanti blocchi ci stanno
  const D = S.flatMap(x => x.slice(1).map((t, i) => t - x[i])).map(d => [d, Math.round(d / P)]).filter(([d, q]) => q > 0 && q <= 3 && Math.abs(d - q * P) < P * 0.15).map(([d, q]) => d / q); if (D.length > 5) P = median(D);
  const on = seg.reduce((a, x) => a + x.filter(t => x.some(u => { const d = Math.abs(u - t), q = Math.round(d / P); return q > 0 && d < 60000 && Math.abs(d - q * P) < 60 + 12 * q; })).length, 0);
  return { n, P, on };
}

const fmtT = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const f1 = x => (x == null || !isFinite(x) ? '–' : x.toFixed(1));

export function report(res) {
  const { meta, rows, rec, trace, samples, crashes, events, learnedAt } = res;
  const out = [];
  const say = s => out.push(s);
  const m = rows.filter(r => r[0] === 0), g = rows.filter(r => r[0] === 1);
  const dur = rows.length ? rows[rows.length - 1][1] : 0;
  say(`Registrazione ${meta.id} del ${new Date(meta.startedAt).toLocaleString('it-IT')}${meta.title ? ` · «${meta.title}»` : ''}${meta.resumed ? ' · ripresa dopo un\'interruzione' : ''}`);
  say(`Durata ${fmtT(dur)} · ${rows.length} righe · calibrazione ${meta.cal ? new Date(meta.cal.at).toLocaleString('it-IT') : 'assente'} · rilevamento caduta ${meta.crash === false ? 'spento' : 'acceso'}`);
  // qualità dei dati
  const dtm = []; for (let i = 1; i < m.length; i++) { const d = m[i][1] - m[i - 1][1]; if (d < 1000) dtm.push(d); }
  const dtg = []; for (let i = 1; i < g.length; i++) dtg.push(g[i][1] - g[i - 1][1]);
  say('\nDATI');
  say(`  sensori di movimento: ${m.length} letture, ${f1(1000 / median(dtm))} Hz (mediana), senza gravità ${m.filter(r => r[5] == null).length ? 'non sempre presente' : 'presente'}, giroscopio ${m.filter(r => r[8] == null).length ? `assente in ${m.filter(r => r[8] == null).length} letture` : 'presente'}`);
  say(`  GPS: ${g.length} posizioni, ogni ${f1(median(dtg) / 1000)} s (mediana), precisione ${f1(median(g.map(r => r[4])))} m (mediana) / ${f1(pct(g.map(r => r[4]), 0.9))} m (90%), velocità dal GPS ${g.filter(r => r[5] == null || r[5] < 0).length ? `mancante in ${g.filter(r => r[5] == null || r[5] < 0).length}` : 'sempre presente'}`);
  const holes = []; for (let i = 1; i < g.length; i++) if (g[i][1] - g[i - 1][1] > 10000) holes.push([g[i - 1][1], g[i][1]]);
  if (holes.length) say(`  buchi nel GPS oltre 10 s: ${holes.map(([a, b]) => `${fmtT(a)} (${Math.round((b - a) / 1000)} s)`).join(', ')}`);
  const vis = events.filter(e => e.kind === 'vis');
  if (vis.length) say(`  app in secondo piano / schermo spento: ${vis.filter(e => e.data === 'hidden').length} volte`);
  // schermo tenuto acceso (js/awake.js): blocco del browser o video; se manca, il motivo che ha dato il browser
  const scr = events.filter(e => e.kind === 'schermo' && Array.isArray(e.data));
  if (scr.length) say(`  schermo: ${scr.map(({ t, data: [on, how] }) => `${on ? 'tenuto acceso' : 'libero di spegnersi'}${how ? ` (${how})` : ''} da ${fmtT(t)}`).join(', ')}`);
  const gaps = events.filter(e => e.kind === 'gap');
  if (gaps.length) say(`  interruzioni segnalate al pilota: ${gaps.map(e => `${fmtT(e.t)} (${Math.round(e.data / 1000)} s)`).join(', ')}`);
  // fedeltà del ripasso
  const pairs = trace.filter(p => p.liveRec != null);
  if (pairs.length) {
    const d = pairs.map(p => Math.abs(p.l - p.liveRec));
    say(`  ripasso: piega dal vivo ricalcolata vs registrata, scarto medio ${f1(d.reduce((a, b) => a + b, 0) / d.length)}°, massimo ${f1(Math.max(...d))}°`);
  }
  // cosa ha imparato
  const cal = meta.cal;
  say('\nAPPRESO');
  const sg = (k, l) => `${l} ${rec[k].known ? (rec[k].value > 0 ? '+' : '−') : '?'}${learnedAt[k] != null ? ` (dal ${fmtT(learnedAt[k])})` : rec[k].known ? ' (già noto)' : ''}`;
  say(`  versi: ${sg('sYaw', 'imbardata')}, ${sg('sRoll', 'rollio')}, ${sg('sLong', 'accelerazione')}`);
  const go = rec.gyro.summary();
  say(`  ordine degli assi del giroscopio: ${go.order === 'xyz' ? 'alpha, beta, gamma attorno a x, y, z' : 'come la specifica (alpha attorno a z)'}${go.decided ? ` · verificato${learnedAt.gyro != null ? ` al ${fmtT(learnedAt.gyro)}` : ''}` : ' · non verificato'} (da fermi ${go.votes.xyz} a ${go.votes.zxy}; in curva ${go.fixes} confronti col GPS${go.err ? `, scarto ${go.err.xyz} contro ${go.err.zxy}` : ''})${rec.gyroGen ? ' · cambiato durante il giro' : ''}`);
  const sa = rec.steerAcc[rec.gyro.order];
  say(`  telefono sullo sterzo: ${rec.steerOn ? 'sì' : 'no'} (${sa.n} rotazioni del manubrio da fermi${sa.n ? `, asse inclinato di ${f1(Math.abs(steerMedian(sa)))}° (mediana)${cal?.steerFrom === 'cal' ? ', il passo «gira il manubrio» conta di più' : ''}` : ''})`);
  say(`  errore di montaggio: ${f1(rec.mountOff)}° (rettilineo usato ${Math.round(rec.straightS)} s)`);
  if (cal) {
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const ang = Math.acos(Math.max(-1, Math.min(1, dot(rec.fwd, cal.fwd)))) / RAD;
    say(`  avanti della moto rispetto al retro del telefono: ${f1(ang)}° (${rec.alN} confronti col GPS)`);
  }
  say(`  deriva del giroscopio: ${rec.gyroBias.map(b => f1(b / RAD)).join(' / ')} °/s`);
  // passi dopo la calibrazione ("inclina a destra", "gira il manubrio"): confronto con quel che
  // il giro impara da solo (ripasso da zero, senza i versi dei passi)
  const pr = cal?.probe;
  if (pr) {
    say('\nPASSI DI CALIBRAZIONE');
    say(`  ${new Date(pr.at).toLocaleString('it-IT')}${pr.skipped ? ' · in parte saltati' : ''} · su della moto nel telefono [${pr.up.join(', ')}]`);
    for (const t of pr.tries) say(t.k === 'tilt'
      ? `  inclina: ${t.ok ? `ok, ${t.deg}°, rollio dal giroscopio ${t.rollDeg}° (${t.roll > 0 ? '+' : '−'}), ordine ${t.order}${t.sure ? '' : ' incerto'}` : `da rifare (${t.why}, picco ${t.peak}°${t.rollDeg != null ? `, rollio ${t.rollDeg}°` : ''})`}${t.fit ? ` · scarti xyz ${t.fit.xyz} / zxy ${t.fit.zxy} / gravità ${t.fit.d}` : ''}`
      : `  manubrio: ${t.moved ? `girato, prima a ${t.first > 0 ? 'imbardata +' : 'imbardata −'}, da ${t.yaw[0]}° a ${t.yaw[1]}°, ${t.win} finestre, asse ${t.axis}°${t.steer ? ' → sullo sterzo' : ' → non sullo sterzo'}` : 'nessuna rotazione'}`);
    const sg2 = v => v > 0 ? '+' : v < 0 ? '−' : '?';
    if (pr.signs) say(`  versi dai passi: imbardata ${sg2(pr.signs.yaw)}, rollio ${sg2(pr.signs.roll)}, accelerazione ${sg2(pr.signs.long)}, ordine ${pr.signs.order} (indizi per il verso dell'accelerometro: ${(pr.cand || []).map(sg2).join(' ') || 'nessuno'})`);
    const fr = res.fresh;
    if (fr && pr.signs) {
      const cmp = (k, v) => !fr[k].known ? 'non imparato' : fr[k].value === v ? 'uguale' : 'DIVERSO';
      say(`  giro ripassato da zero: imbardata ${cmp('sYaw', pr.signs.yaw)}, rollio ${cmp('sRoll', pr.signs.roll)}, accelerazione ${cmp('sLong', pr.signs.long)}, ordine ${fr.gyro.order === pr.signs.order ? 'uguale' : 'DIVERSO'}, sterzo ${fr.steerOn === cal.steer ? 'uguale' : 'DIVERSO'}`);
    }
  }
  // piega e forze
  const mov = trace.filter(p => p.s > 20);
  const st = stats(samples);
  say('\nGUIDA');
  say(`  ${f1(st.distance_m / 1000)} km, max ${Math.round(st.max_speed)} km/h, media ${Math.round(st.avg_speed)} km/h`);
  say(`  piega max a fine giro: sx ${f1(st.max_lean_left)}°, dx ${f1(st.max_lean_right)}° · dal vivo: sx ${f1(Math.max(0, ...mov.map(p => -p.l * p.ys * rec.sYaw.value)))}°, dx ${f1(Math.max(0, ...mov.map(p => p.l * p.ys * rec.sYaw.value)))}°`);
  const bd = rideBody(samples, curves(samples)), cm = q => (q ? `${q.cm > 0 ? '+' : ''}${f1(q.cm)} cm` : '–');
  if (bd.all) say(`  quanto si sporge (+ = dentro la curva): sx ${cm(bd.left)}, dx ${cm(bd.right)}, giro ${cm(bd.all)} ±${bd.all.err}`);
  // come il cruscotto: massimi su 3 campioni di fila (0,3 s), piega sopra i 10 km/h
  const rob = f => { let b = 0; for (let i = 0; i + 3 <= trace.length; i++) b = Math.max(b, Math.min(f(trace[i]), f(trace[i + 1]), f(trace[i + 2]))); return b; };
  say(`  G laterale max ${st.max_g_lat} (dal vivo ${rob(p => Math.abs(p.gx)).toFixed(2)}), frenata ${st.max_g_brake}, accelerazione ${st.max_g_accel}`);
  if (mov.length) say(`  vibrazioni in marcia: ${f1(median(mov.map(p => p.jit)))} m/s² (mediana), ${f1(pct(mov.map(p => p.jit), 0.95))} (95%)`);
  // urti
  const hits = [];
  for (const p of trace) if (p.acc > 2.5 && (!hits.length || p.t - hits[hits.length - 1].t > 2000)) hits.push(p);
  say('\nURTI E CADUTE');
  say(`  picchi oltre 2,5 G: ${hits.length}${hits.length ? ' → ' + hits.slice(0, 12).map(p => `${fmtT(p.t)} ${f1(p.acc)} G a ${Math.round(p.s)} km/h`).join(', ') : ''}`);
  say(`  oltre la soglia d'urto (${CRASH.impactG} G): ${hits.filter(p => p.acc > CRASH.impactG).length}`);
  say(`  allarmi caduta nel ripasso: ${crashes.length ? crashes.map(fmtT).join(', ') : 'nessuno'}${events.some(e => e.kind === 'crash') ? ' · durante il giro: ' + events.filter(e => e.kind === 'crash').map(e => fmtT(e.t)).join(', ') : ''}`);
  // consumi (una riga 'perf' al minuto, solo con le registrazioni più recenti)
  const perf = events.filter(e => e.kind === 'perf' && e.data);
  if (perf.length) {
    const secs = perf.reduce((s, e) => s + (e.data.s || 0), 0), cpu = {};
    for (const e of perf) for (const [k, [n, ms]] of Object.entries(e.data.cpu || {})) { const c = cpu[k] || (cpu[k] = [0, 0]); c[0] += n; c[1] += ms; }
    say('\nCONSUMI');
    say(`  tempo di calcolo dell'app: ${Object.entries(cpu).map(([k, [n, ms]]) => `${k} ${f1(ms / secs / 10)}% (${Math.round(n / secs)}/s, ${(ms / Math.max(1, n)).toFixed(2)} ms l'uno)`).join(' · ')}`);
    const lt = perf.reduce((s, e) => [s[0] + (e.data.long?.[0] || 0), s[1] + (e.data.long?.[1] || 0)], [0, 0]);
    if (lt[0]) say(`  compiti lunghi del browser: ${lt[0]}, ${Math.round(lt[1])} ms in tutto`);
    const net = perf.reduce((s, e) => [s[0] + (e.data.net?.[0] || 0), s[1] + (e.data.net?.[1] || 0)], [0, 0]);
    say(`  rete: ${net[0]} richieste, ${f1(net[1] / 1024)} MB (${f1(net[1] / (secs / 60))} KB/min, tiles della mappa comprese)`);
    const bat = perf.filter(e => e.data.bat);
    if (bat.length >= 2) {
      const a = bat[0], b = bat[bat.length - 1], h = (b.t - a.t) / 3600000;
      say(`  batteria: ${Math.round(a.data.bat[0] * 100)}% → ${Math.round(b.data.bat[0] * 100)}%${b.data.bat[1] ? ' (in carica)' : ''}, ${f1((a.data.bat[0] - b.data.bat[0]) * 100 / h)}%/ora`);
    } else say('  batteria: non disponibile in questo browser');
    const mem = perf.map(e => e.data.mem).filter(x => x != null);
    if (mem.length) say(`  memoria: ${f1(mem[0])} → ${f1(mem[mem.length - 1])} MB`);
  }
  // qualità dei dati, come la registra l'app nel giro (vedi Recorder.quality)
  const q = res.quality;
  if (q) {
    say('\nQUALITÀ (come nel giro salvato)');
    say(`  sensori: ${q.imu.hz} letture/s${q.imu.interval != null ? ` (dichiarato ${q.imu.interval} ms)` : ''}, ${q.imu.gaps} blocchi oltre 50 ms, ${q.imu.late} solo in ritardo (letture recuperate), ${q.imu.lost_s} s persi, il più lungo ${q.imu.max_ms} ms`);
    const bt = beat(m.map(r => r[1]));
    say(`  passo dei blocchi: ${bt.P ? `${bt.on} su ${bt.n} a multipli di ${(bt.P / 1000).toFixed(2).replace('.', ',')} s → un lavoro fisso dell'app, da cercare (docs/SENSORI.md, «La pagina che si blocca»)` : `nessuno${bt.n ? ', sono sparsi' : ''}`}`);
    say(`  GPS: ${q.gps.hz} fix/s, ${q.gps.dup} ripetuti, precisione ${q.gps.acc50} m / ${q.gps.acc95} m (95%), ${q.gps.no_speed} senza velocità, ${q.gps.coast} estrapolati (galleria), ${q.gps.rejected} velocità scartate${q.gps.ts_age_ms != null ? `, età del fix all'arrivo ${q.gps.ts_age_ms} ms` : ''}`);
    const lg = q.gps.lag;
    say(`  ritardo della velocità GPS: ${lg.lag} s (${lg.from || 'non stimato'}${lg.r != null ? `, correlazione ${lg.r} contro ${lg.r0} senza ritardo, ${lg.n} coppie` : ''})`);
    if (q.leak) { const L = q.leak, f0 = L.first;
      say(`  quota d'imbardata nel rollio usata a fine giro: ${L.used}${f0 ? ` · residuo senza correzione ${f0.s} ± ${f0.se} su ${f0.n} finestre di 3 s${!f0.ok ? ' (non netto)' : L.failed ? ' (punto fisso non trovato, non applicata)' : ` → ${L.fit.s} ± ${L.fit.se} dopo ${L.steps} passi`}` : ''}`); }
    if (q.yaw_lean) { const Y = q.yaw_lean;
      say(`  piega dalla rotazione in curva: ${Y.used ? 'usata' : 'non usata'} (verso d'accordo con l'accelerometro in ${Y.agree} finestre su ${Y.votes}), ${Y.n ?? 0} campioni a fine giro, ${Y.live} dal vivo`); }
    if (q.blind) say(`  campioni senza GPS (posizione stimata): ${q.blind}`);
  }
  // prove da fermi (protocollo di validazione): tratti di almeno 20 s sotto 1 km/h
  const still = []; let s0 = null;
  for (let i = 0; i < trace.length; i++) {
    const st = trace[i].s < 1;
    if (st && s0 == null) s0 = i;
    if ((!st || i === trace.length - 1) && s0 != null) { if (trace[i].t - trace[s0].t >= 20000) still.push([s0, i]); s0 = null; }
  }
  if (still.length) {
    say('\nDA FERMI (prove statiche: GPS fermo, inclinazione sul cavalletto)');
    for (const [a, b] of still.slice(0, 8)) {
      const t0 = trace[a].t, t1 = trace[b].t, fx = g.filter(r => r[1] >= t0 && r[1] <= t1);
      const lav = fx.reduce((x, r) => x + r[2], 0) / (fx.length || 1), lov = fx.reduce((x, r) => x + r[3], 0) / (fx.length || 1);
      const dd = fx.map(r => Math.hypot((r[2] - lav) * 111320, (r[3] - lov) * 111320 * Math.cos(lav * RAD)));
      const sp = fx.map(r => (r[5] ?? 0) * 3.6), lv = trace.slice(a, b + 1).map(p => p.lv), m = lv.reduce((x, y) => x + y, 0) / lv.length;
      const sd = Math.sqrt(lv.reduce((x, y) => x + (y - m) ** 2, 0) / lv.length);
      say(`  ${fmtT(t0)}–${fmtT(t1)}: ${fx.length} fix, dispersione ${f1(pct(dd, 0.5))} m (50%) / ${f1(pct(dd, 0.95))} m (95%), velocità GPS falsa media ${f1(sp.reduce((x, y) => x + y, 0) / (sp.length || 1))} km/h (max ${f1(Math.max(0, ...sp))}), piega sul cruscotto ${f1(m)}° ± ${f1(sd)}°`);
    }
  }
  // curve
  const cv = curves(samples);
  if (cv.length) {
    say(`\nCURVE (${cv.length}: ${cv.filter(c => c.dir > 0).length} a destra, ${cv.filter(c => c.dir < 0).length} a sinistra) · le 10 più piegate`);
    for (const c of [...cv].sort((a, b) => b.lean - a.lean).slice(0, 10))
      say(`  ${fmtT(c.t)} ${c.dir > 0 ? 'dx' : 'sx'} ${f1(c.lean)}° · ${Math.round(c.vIn)}→${Math.round(c.vMin)}→${Math.round(c.vOut)} km/h${c.brakeG ? ` · frenata ${c.brakeG.toFixed(2)} G` : ''}`);
  }
  return out.join('\n');
}

export function csv(res) {
  const head = 't_s,km_h,piega_live,piega_fine,piega_curva_k,misura_assoluta,angolo_forza,err_montaggio,g_lat,g_long,vibrazioni,inclinazione,acc_tot_g';
  const fin = new Map(res.samples.map(p => [Math.round(p.t), p]));
  const lines = res.trace.map(p => {
    const f = fin.get(Math.round(p.t)) || null;
    return [(p.t / 1000).toFixed(2), f1(p.s), f1(p.l), f ? f1(f.l) : '', f1(p.k), f1(p.A), f1(p.off), f1(p.mo), p.gx.toFixed(3), p.gy.toFixed(3), p.jit.toFixed(2), f1(p.tilt), p.acc.toFixed(2)].join(',');
  });
  return [head, ...lines].join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const file = args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--csv');
  if (!file) { console.log('uso: node test/replay.mjs registrazione.json.gz [--csv uscita.csv] [--da-zero]'); process.exit(1); }
  const data = readDiag(file), fresh = args.includes('--da-zero');
  const res = replay(data, { fresh });
  // con i passi di calibrazione: si ripassa anche da zero, per vedere se il giro conferma i versi
  if (!fresh && data.meta.cal?.probe?.signs) res.fresh = replay(data, { fresh: true }).rec;
  console.log(report(res));
  const ci = args.indexOf('--csv');
  if (ci >= 0) { writeFileSync(args[ci + 1], csv(res)); console.log(`\nCSV: ${args[ci + 1]}`); }
}
