// Confronto della piega con un riferimento esterno (dataset pubblici, GoPro, secondo telefono, IMU
// di precisione). Prende un CSV con sensori di movimento, GPS e piega di riferimento, ne fa una
// registrazione diagnostica come quelle del telefono, la ripassa nel registratore vero
// (test/replay.mjs) e confronta la piega dal vivo e quella di fine giro col riferimento.
//
//   node test/riferimento.mjs dati.csv [opzioni]
//   node test/riferimento.mjs --prova         giro sintetico con piega nota: verifica il convertitore
//
// CSV (prima riga con i nomi delle colonne, separatore virgola o punto e virgola, ordine libero):
//   t           tempo in secondi
//   ax ay az    accelerazione CON gravità in m/s² (forza specifica: da fermi +9,81 sull'asse "su")
//   gx gy gz    velocità di rotazione in °/s (rad/s con --rad) attorno agli stessi assi
//   lat lon     posizione GPS in gradi (vuote nelle righe senza GPS)
//   vel         velocità GPS in m/s (facoltativa: se manca si ricava dalle posizioni)
//   rotta       rotta GPS in gradi da nord, verso orario (facoltativa)
//   prec        precisione GPS in m (facoltativa, altrimenti 3)
//   piega_rif   piega di riferimento in gradi (il verso si allinea da solo)
// Una riga può avere solo i sensori, solo il GPS o tutti e due.
//
// Opzioni:
//   --assi -y,x,z   come diventano gli assi del sensore quelli del telefono (x destra, y lato alto
//                   dello schermo, z uscente dallo schermo). Il valore predefinito vale per un sensore
//                   con x avanti, y a sinistra, z su (ISO 8855): telefono sdraiato, lato alto in avanti.
//                   Per x avanti, y a destra, z giù: --assi y,x,-z
//   --hz 60         frequenza dei sensori data al registratore (media sui campioni, come un telefono)
//   --gps-hz 1      frequenza del GPS (i telefoni danno 1 posizione al secondo)
//   --rumore        aggiunge le vibrazioni misurate sul telefono vero (giroscopio 7 + 0,1·km/h °/s,
//                   accelerometro 1,2 + 0,015·km/h m/s²): prova la fusione con dati da telefono
//   --seme 7        seme del rumore
//   --cal-da 12.5   inizio (s) dei 3 secondi di calibrazione; altrimenti il primo tratto fermo
//   --da 0 --a 600  usa solo questo tratto (s)
//   --salva f.json.gz   salva la registrazione convertita (si ripassa con node test/replay.mjs)
//   --csv f.csv     tempo, velocità, piega dal vivo, a fine giro e di riferimento
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { replay, report } from './replay.mjs';

const RAD = Math.PI / 180, G = 9.81;
const norm = a => Math.hypot(a[0], a[1], a[2]);
const f1 = x => (x == null || !isFinite(x) ? '–' : x.toFixed(1));
const f2 = x => (x == null || !isFinite(x) ? '–' : x.toFixed(2));
const pct = (a, q) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(q * b.length))] : NaN; };
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;

// ---------------------------------------------------------------- lettura del CSV
export function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#'));
  const sep = lines[0].includes(';') ? ';' : ',';
  const head = lines[0].split(sep).map(s => s.trim().toLowerCase());
  const col = Object.fromEntries(head.map((h, i) => [h, i]));
  for (const k of ['t', 'ax', 'ay', 'az', 'gx', 'gy', 'gz', 'lat', 'lon', 'piega_rif'])
    if (col[k] == null) throw new Error(`Manca la colonna «${k}» (colonne trovate: ${head.join(', ')})`);
  const num = (c, k) => { const i = col[k]; if (i == null) return null; const s = (c[i] ?? '').trim(); if (!s) return null; const x = Number(s); return isFinite(x) ? x : null; };
  return lines.slice(1).map(l => {
    const c = l.split(sep);
    return { t: num(c, 't'), a: [num(c, 'ax'), num(c, 'ay'), num(c, 'az')], g: [num(c, 'gx'), num(c, 'gy'), num(c, 'gz')],
      lat: num(c, 'lat'), lon: num(c, 'lon'), vel: num(c, 'vel'), rotta: num(c, 'rotta'), prec: num(c, 'prec'), ref: num(c, 'piega_rif') };
  }).filter(r => r.t != null).sort((a, b) => a.t - b.t);
}

// "-y,x,z" → funzione che porta un vettore del sensore negli assi del telefono
export function axisMap(spec) {
  const parts = spec.split(',').map(s => s.trim());
  if (parts.length !== 3) throw new Error('--assi vuole tre assi, per esempio -y,x,z');
  const m = parts.map(p => { const mt = /^([+-]?)([xyz])$/.exec(p); if (!mt) throw new Error(`asse non valido: ${p}`); return [mt[1] === '-' ? -1 : 1, 'xyz'.indexOf(mt[2])]; });
  if (new Set(m.map(x => x[1])).size !== 3) throw new Error('--assi deve usare x, y e z una volta ciascuno');
  // una terna speculare scambierebbe destra e sinistra solo per l'accelerometro, non per il giroscopio
  const M = m.map(([s, i]) => [0, 1, 2].map(j => (j === i ? s : 0)));
  const det = M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  if (det < 0) throw new Error(`--assi ${spec} è una terna speculare: cambia il segno di un asse`);
  return v => m.map(([s, i]) => s * v[i]);
}

// distanza (m) e rotta (gradi da nord) fra due posizioni
function legOf(a, b) {
  const R = 6371000, la = a.lat * RAD, lb = b.lat * RAD, dl = (b.lon - a.lon) * RAD;
  const x = dl * Math.cos((la + lb) / 2), y = lb - la;
  return { d: Math.hypot(x, y) * R, h: ((Math.atan2(x, y) / RAD) + 360) % 360 };
}

// ---------------------------------------------------------------- conversione
export function convert(rows, o = {}) {
  const map = axisMap(o.assi || '-y,x,z');
  const hz = o.hz ?? 60, gpsHz = o.gpsHz ?? 1, k = o.rad ? 1 / RAD : 1;
  if (o.da != null || o.a != null) rows = rows.filter(r => (o.da == null || r.t >= o.da) && (o.a == null || r.t <= o.a));
  if (!rows.length) throw new Error('Nessuna riga nel tratto scelto');
  const t0 = rows[0].t;
  let seed = o.seme ?? 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 20; i++) rnd();
  const gauss = s => s * Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

  // GPS: righe con posizione, diradate a gpsHz; velocità e rotta dalle posizioni se mancano
  const gpsAll = rows.filter(r => r.lat != null && r.lon != null);
  if (gpsAll.length < 2) throw new Error('Servono almeno due posizioni GPS');
  const gps = [];
  for (const r of gpsAll) if (!gps.length || r.t - gps[gps.length - 1].t >= 1 / gpsHz - 1e-6) gps.push({ ...r });
  for (let i = 0; i < gps.length; i++) {
    const a = gps[Math.max(0, i - 1)], b = gps[Math.min(gps.length - 1, i + 1)], l = legOf(a, b), dt = b.t - a.t;
    if (gps[i].vel == null) gps[i].vel = dt > 0 ? l.d / dt : 0;
    if (gps[i].rotta == null) gps[i].rotta = l.d > 0.5 ? l.h : null;
  }
  // velocità a un istante qualunque (per il rumore e per trovare il tratto fermo)
  let gi = 0;
  const speedAt = t => { while (gi + 1 < gps.length && gps[gi + 1].t <= t) gi++; while (gi > 0 && gps[gi].t > t) gi--; return gps[gi].vel ?? 0; };

  // sensori: media su finestre di 1/hz (come un telefono che campiona più piano), assi del telefono
  const sens = rows.filter(r => r.a.every(x => x != null) && r.g.every(x => x != null));
  if (sens.length < 10) throw new Error('Troppo poche letture dei sensori');
  const motion = [];
  let bin = null;
  const close = () => {
    if (!bin) return;
    const n = bin.n, a = map(bin.a.map(x => x / n)), w = map(bin.g.map(x => x * k / n)), t = bin.t / n;
    if (o.rumore) {
      const kmh = speedAt(t) * 3.6, sg = 7 + 0.1 * kmh, sa = 1.2 + 0.015 * kmh;
      for (let i = 0; i < 3; i++) { a[i] += gauss(sa); w[i] += gauss(sg); }
    }
    motion.push({ t, a, w });
  };
  for (const r of sens) {
    const b = Math.floor((r.t - t0) * hz);
    if (!bin || bin.b !== b) { close(); bin = { b, n: 0, t: 0, a: [0, 0, 0], g: [0, 0, 0] }; }
    bin.n++; bin.t += r.t;
    for (let i = 0; i < 3; i++) { bin.a[i] += r.a[i]; bin.g[i] += r.g[i]; }
  }
  close();

  // calibrazione: 3 s fermi con la moto dritta, come fa l'app prima di partire
  const calAt = o.calDa != null ? o.calDa : findStill(motion, speedAt);
  if (calAt == null) throw new Error('Nessun tratto fermo di 3 s per la calibrazione: indica l\'inizio con --cal-da');
  const win = motion.filter(m => m.t >= calAt && m.t < calAt + 3);
  if (win.length < 10) throw new Error('Troppo poche letture nel tratto di calibrazione');
  const cal = calibrationOf(win);
  const refCal = rows.filter(r => r.ref != null && r.t >= calAt && r.t < calAt + 3).map(r => r.ref);

  // righe della registrazione diagnostica (vedi js/diag.js); rotationRate come i telefoni veri:
  // alpha, beta, gamma attorno a x, y, z (il registratore controlla comunque l'ordine sui dati)
  const ms = t => Math.round((t - t0) * 1e5) / 100;
  const out = [];
  for (const m of motion) out.push([0, ms(m.t), m.a[0], m.a[1], m.a[2], null, null, null, m.w[1], m.w[2], m.w[0]]);
  for (const g of gps) out.push([1, ms(g.t), g.lat, g.lon, g.prec ?? 3, g.vel, g.rotta, null]);
  out.sort((a, b) => a[1] - b[1] || b[0] - a[0]);
  const ref = rows.filter(r => r.ref != null).map(r => [ms(r.t), r.ref]);
  const startedAt = Date.UTC(2026, 0, 1, 9, 0, 0);
  const data = {
    format: 'piega-diag', v: 1,
    meta: { v: 1, id: o.id || 'riferimento', title: o.title || 'Confronto con riferimento esterno', startedAt, p0: 0, cal, crash: true, gyro: null,
      source: { assi: o.assi || '-y,x,z', hz, gpsHz, rumore: !!o.rumore, calDa: calAt - t0 } },
    chunks: [out], ref,
  };
  return { data, calAt: calAt - t0, refCal, nMotion: motion.length, nGps: gps.length };
}

// primo tratto di 3 s fermo: velocità GPS sotto 0,5 m/s (o assente), rotazione media sotto 3 °/s
// (sotto 12 con il rumore del telefono), direzione della gravità che non si sposta più di 3°
function findStill(motion, speedAt) {
  for (let i = 0; i < motion.length; i++) {
    const t = motion[i].t;
    if (speedAt(t) > 0.5) continue;
    let j = i, s0 = [0, 0, 0], s1 = [0, 0, 0], n0 = 0, n1 = 0, wsum = 0, ok = true;
    while (j < motion.length && motion[j].t < t + 3) {
      const m = motion[j];
      if (speedAt(m.t) > 0.5) { ok = false; break; }
      const h = m.t < t + 1.5;
      for (let q = 0; q < 3; q++) (h ? s0 : s1)[q] += m.a[q];
      h ? n0++ : n1++;
      wsum += norm(m.w); j++;
    }
    if (!ok || j >= motion.length || n0 < 5 || n1 < 5) continue;
    const u0 = s0.map(x => x / n0), u1 = s1.map(x => x / n1);
    const c = (u0[0] * u1[0] + u0[1] * u1[1] + u0[2] * u1[2]) / (norm(u0) * norm(u1));
    if (Math.acos(Math.min(1, c)) / RAD < 3 && wsum / (n0 + n1) < 12) return t;
  }
  return null;
}

// stessa calibrazione di js/recorder.js (calibrate → calibrationFrom), sui campioni dati
function calibrationOf(win) {
  const n = win.length, m = [0, 1, 2].map(i => win.reduce((s, x) => s + x.a[i], 0) / n);
  const g0 = norm(m), up = m.map(x => x / g0);
  let f = [0, 0, -1];
  const proj = (v, u) => { const d = v[0] * u[0] + v[1] * u[1] + v[2] * u[2]; return v.map((x, i) => x - u[i] * d); };
  f = proj(f, up);
  if (norm(f) < 0.35) f = proj([0, 1, 0], up);
  const fwd = f.map(x => x / norm(f));
  const lat = [up[1] * fwd[2] - up[2] * fwd[1], up[2] * fwd[0] - up[0] * fwd[2], up[0] * fwd[1] - up[1] * fwd[0]];
  let sq = 0; for (let i = 1; i < n; i++) sq += norm(win[i].a.map((x, q) => x - win[i - 1].a[q])) ** 2 / 2;
  // gyro0 nell'ordine di rotationRate: alpha, beta, gamma
  const gyro0 = [0, 1, 2].map(i => win.reduce((s, x) => s + x.w[i], 0) / n);
  return { up, fwd, lat: lat.map(x => x / norm(lat)), g0, at: Date.UTC(2026, 0, 1, 9, 0, 0), signs: null, fwdAdj: null, steer: null,
    vib: Math.round(Math.sqrt(sq / Math.max(1, n - 1)) * 100) / 100, gyro0 };
}

// ---------------------------------------------------------------- confronto
// riferimento interpolato all'istante t (ms)
function refAt(ref) {
  let i = 0;
  return t => {
    while (i + 1 < ref.length && ref[i + 1][0] <= t) i++;
    while (i > 0 && ref[i][0] > t) i--;
    const a = ref[i], b = ref[i + 1];
    if (!b || t < a[0]) return Math.abs(t - a[0]) < 200 ? a[1] : null;
    if (b[0] - a[0] > 500) return null;
    return a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]);
  };
}

function errStats(pairs) {
  const e = pairs.map(p => p.est - p.ref), ae = e.map(Math.abs);
  return { n: e.length, bias: mean(e), rms: Math.sqrt(mean(e.map(x => x * x))), mae: mean(ae), p95: pct(ae, 0.95), max: Math.max(...ae) };
}

export function compare(res, ref, { minKmh = 20 } = {}) {
  const at = refAt(ref);
  const fin = new Map(res.samples.map(p => [Math.round(p.t), p]));
  const rows = [];
  for (const p of res.trace) {
    const r = at(p.t);
    if (r == null) continue;
    const f = fin.get(Math.round(p.t));
    rows.push({ t: p.t, s: p.s, live: p.l, fin: f ? f.l : null, ref: r });
  }
  const mov = rows.filter(r => r.s > minKmh);
  if (mov.length < 20) return { rows, mov, empty: true };
  // il verso della piega del registratore dipende da quello imparato: si allinea al riferimento
  const sign = mov.reduce((s, r) => s + r.live * r.ref, 0) >= 0 ? 1 : -1;
  const est = k => mov.filter(r => r[k] != null).map(r => ({ est: sign * r[k], ref: r.ref, s: r.s, t: r.t }));
  const live = est('live'), final = est('fin');
  // ritardo: lo spostamento (±1,5 s) che rende minimo lo scarto della piega dal vivo
  let lag = 0, best = Infinity;
  for (let d = -1500; d <= 1500; d += 100) {
    let sq = 0, n = 0;
    for (const r of mov) { const q = at(r.t + d); if (q != null) { sq += (sign * r.live - q) ** 2; n++; } }
    if (n > mov.length / 2 && sq / n < best) { best = sq / n; lag = d; }
  }
  const bands = [[minKmh, 50], [50, 90], [90, 400]].map(([a, b]) => ({ a, b, live: live.filter(p => p.s > a && p.s <= b), final: final.filter(p => p.s > a && p.s <= b) }));
  // curve: tratti con |riferimento| oltre 10° per almeno 1 s; massimo del riferimento e della stima
  const curves = [];
  let cur = null;
  for (const r of mov) {
    if (Math.abs(r.ref) > 10 && (!cur || (r.t - cur.end < 300 && Math.sign(r.ref) === cur.dir))) {
      if (!cur) cur = { start: r.t, end: r.t, dir: Math.sign(r.ref), pts: [] };
      cur.end = r.t; cur.pts.push(r);
    } else if (cur) { if (cur.end - cur.start >= 1000) curves.push(cur); cur = Math.abs(r.ref) > 10 ? { start: r.t, end: r.t, dir: Math.sign(r.ref), pts: [r] } : null; }
  }
  if (cur && cur.end - cur.start >= 1000) curves.push(cur);
  // massimo robusto come il cruscotto: il minimo su 3 campioni di fila (0,3 s), poi il più alto
  const peak = (pts, f) => { let b = -Infinity; for (let i = 0; i + 3 <= pts.length; i++) b = Math.max(b, Math.min(f(pts[i]), f(pts[i + 1]), f(pts[i + 2]))); return b; };
  const cv = curves.map(c => ({ t: c.start, dir: c.dir, ref: Math.max(...c.pts.map(p => Math.abs(p.ref))),
    live: peak(c.pts, p => sign * p.live * c.dir), fin: c.pts.every(p => p.fin != null) ? peak(c.pts, p => sign * p.fin * c.dir) : null,
    meanRef: mean(c.pts.map(p => Math.abs(p.ref))), meanLive: mean(c.pts.map(p => sign * p.live * c.dir)) }));
  // dal vivo, prima di conoscere il verso del rollio la piega segue solo l'accelerometro: a parte
  const learned = res.learnedAt?.sRoll ?? (res.rec.sRoll.known ? 0 : null);
  const after = learned == null ? [] : live.filter(p => p.t >= learned);
  return { rows, mov, sign, live: errStats(live), liveAfter: after.length > 20 ? errStats(after) : null, learned,
    final: final.length ? errStats(final) : null, lag, bands, curves: cv };
}

const fmtT = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export function compareReport(c, conv) {
  const out = [], say = s => out.push(s);
  say('\nCONFRONTO CON IL RIFERIMENTO');
  say(`  calibrazione al secondo ${f1(conv.calAt)}${conv.refCal.length ? `, piega di riferimento in quel tratto ${f1(mean(conv.refCal))}° (deve essere vicina a 0)` : ''}`);
  if (c.empty) { say('  troppo pochi campioni in marcia sopra i 20 km/h col riferimento'); return out.join('\n'); }
  say(`  campioni in marcia (> 20 km/h): ${c.mov.length} · verso della piega ${c.sign > 0 ? 'uguale' : 'opposto'} al riferimento (allineato)`);
  const line = (l, s) => s ? `  ${l}: scarto medio ${f2(s.bias)}°, RMS ${f2(s.rms)}°, medio assoluto ${f2(s.mae)}°, 95% ${f1(s.p95)}°, massimo ${f1(s.max)}°` : `  ${l}: –`;
  say(line('dal vivo   ', c.live));
  say(c.learned == null ? '  verso del rollio mai imparato: la piega dal vivo segue solo l\'accelerometro'
    : line(`dal vivo dal ${fmtT(c.learned)} (verso del rollio noto)`, c.liveAfter));
  say(line('fine giro  ', c.final));
  say(`  ritardo della piega dal vivo sul riferimento: ${c.lag} ms (+ = in ritardo)`);
  say('  per velocità (RMS dal vivo / fine giro):');
  for (const b of c.bands) if (b.live.length > 10)
    say(`    ${b.a}-${b.b === 400 ? '…' : b.b} km/h: ${f2(errStats(b.live).rms)}° / ${b.final.length > 10 ? f2(errStats(b.final).rms) : '–'}° (${b.live.length} campioni)`);
  if (c.curves.length) {
    const dl = c.curves.map(x => x.live - x.ref), df = c.curves.filter(x => x.fin != null).map(x => x.fin - x.ref), dm = c.curves.map(x => x.meanLive - x.meanRef);
    say(`\n  CURVE oltre 10° (${c.curves.length}): massimo stimato − massimo vero, dal vivo ${f2(mean(dl))}° (RMS ${f2(Math.sqrt(mean(dl.map(x => x * x))))}°)${df.length ? `, fine giro ${f2(mean(df))}° (RMS ${f2(Math.sqrt(mean(df.map(x => x * x))))}°)` : ''}; piega media in curva ${f2(mean(dm))}°`);
    for (const x of [...c.curves].sort((a, b) => b.ref - a.ref).slice(0, 10))
      say(`    ${fmtT(x.t)} ${x.dir > 0 ? '+' : '−'} vero ${f1(x.ref)}° · dal vivo ${f1(x.live)}° · fine giro ${f1(x.fin)}°`);
  }
  return out.join('\n');
}

export function compareCsv(c) {
  return ['t_s,km_h,piega_live,piega_fine,piega_rif', ...c.rows.map(r =>
    [(r.t / 1000).toFixed(2), f1(r.s), f1(c.sign * r.live), r.fin == null ? '' : f1(c.sign * r.fin), f1(r.ref)].join(','))].join('\n');
}

// ---------------------------------------------------------------- giro sintetico (--prova)
// Moto con piega nota percorre rettilinei e curve; sensore con x avanti, y a sinistra, z su.
// Piega di equilibrio tan φ = v·ω/g (φ > 0 a sinistra, come ω > 0 = gira a sinistra).
// Forza specifica nel sensore: (dv/dt, v·ω·cos φ − g·sin φ, v·ω·sin φ + g·cos φ);
// rotazione: (−dφ/dt, −ω·sin φ, ω·cos φ). Serve a verificare assi, unità e versi del convertitore.
export function syntheticCsv({ dur = 240, imuHz = 100, gpsHz = 10, noise = 0.02, seed = 3 } = {}) {
  let sd = seed; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  for (let i = 0; i < 20; i++) rnd();
  const gauss = s => s * Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  // velocità: ferma 6 s, poi sale a 22 m/s, con rallentamenti periodici
  const vOf = t => t < 6 ? 0 : Math.min(22, (t - 6) * 2.5) * (1 - 0.3 * Math.max(0, Math.sin((t - 20) / 9)) ** 2);
  // imbardata: curve a sinistra e a destra di forza diversa, separate da rettilinei
  const wOf = t => t < 20 ? 0 : 0.42 * Math.sin((t - 20) / 6.5) ** 3 * (1 + 0.4 * Math.sin((t - 20) / 23));
  const dt = 1 / imuHz, lines = ['t,ax,ay,az,gx,gy,gz,lat,lon,vel,rotta,prec,piega_rif'];
  let psi = 30 * RAD, x = 0, y = 0, phiPrev = 0, vPrev = 0;
  const lat0 = 48.8, lon0 = 3.1, mLat = 111320, mLon = 111320 * Math.cos(lat0 * RAD);
  for (let i = 0; i * dt <= dur; i++) {
    const t = i * dt, v = vOf(t), w = v > 1 ? wOf(t) : 0, phi = Math.atan(v * w / G);
    const dv = (v - vPrev) / dt, dphi = i ? (phi - phiPrev) / dt : 0;
    const a = [dv, v * w * Math.cos(phi) - G * Math.sin(phi), v * w * Math.sin(phi) + G * Math.cos(phi)].map(q => q + gauss(noise * 5));
    const g = [-dphi, -w * Math.sin(phi), w * Math.cos(phi)].map(q => q / RAD + gauss(noise * 10));
    psi -= w * dt; x += v * Math.sin(psi) * dt; y += v * Math.cos(psi) * dt;
    const gpsRow = i % Math.round(imuHz / gpsHz) === 0;
    const hd = ((psi / RAD) % 360 + 360) % 360;
    lines.push([t.toFixed(3), ...a.map(q => q.toFixed(4)), ...g.map(q => q.toFixed(4)),
      gpsRow ? (lat0 + y / mLat).toFixed(8) : '', gpsRow ? (lon0 + x / mLon).toFixed(8) : '', gpsRow ? v.toFixed(3) : '', gpsRow && v > 1 ? hd.toFixed(2) : '', gpsRow ? '0.02' : '',
      (phi / RAD).toFixed(3)].join(','));
    phiPrev = phi; vPrev = v;
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- riga di comando
export function run(text, o) {
  const conv = convert(parseCsv(text), o);
  const res = replay(conv.data, { fresh: true });
  const cmp = compare(res, conv.data.ref);
  return { conv, res, cmp };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const numOpt = n => (opt(n) != null ? Number(opt(n)) : undefined);
  const withVal = ['--assi', '--hz', '--gps-hz', '--seme', '--cal-da', '--da', '--a', '--salva', '--csv'];
  const file = args.find((a, i) => !a.startsWith('--') && !withVal.includes(args[i - 1]));
  const prova = args.includes('--prova');
  if (!file && !prova) { console.log('uso: node test/riferimento.mjs dati.csv [--assi -y,x,z] [--hz 60] [--gps-hz 1] [--rumore] [--cal-da s] [--da s --a s] [--salva f.json.gz] [--csv f.csv]\n     node test/riferimento.mjs --prova [--rumore]'); process.exit(1); }
  const o = { assi: opt('--assi'), hz: numOpt('--hz'), gpsHz: numOpt('--gps-hz'), rumore: args.includes('--rumore'), seme: numOpt('--seme'),
    calDa: numOpt('--cal-da'), da: numOpt('--da'), a: numOpt('--a'), rad: args.includes('--rad'), title: prova ? 'Giro sintetico' : file };
  const text = prova ? syntheticCsv() : readFileSync(file, 'utf8');
  const { conv, res, cmp } = run(text, o);
  console.log(report(res));
  console.log(compareReport(cmp, conv));
  if (opt('--salva')) { writeFileSync(opt('--salva'), gzipSync(JSON.stringify(conv.data))); console.log(`\nregistrazione: ${opt('--salva')}`); }
  if (opt('--csv')) { writeFileSync(opt('--csv'), compareCsv(cmp)); console.log(`CSV: ${opt('--csv')}`); }
  if (prova) {
    // il convertitore è giusto se la piega di fine giro segue quella nota (dati quasi senza rumore)
    const lim = o.rumore ? 4 : 2.5, ok = cmp.final && cmp.final.rms < lim && cmp.sign && cmp.curves.length >= 4;
    console.log(`\nPROVA ${ok ? 'superata' : 'NON superata'}: RMS fine giro ${f2(cmp.final?.rms)}° (limite ${lim}°), ${cmp.curves.length} curve`);
    process.exit(ok ? 0 : 1);
  }
}
