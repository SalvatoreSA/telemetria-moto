// Test delle analisi del giro su percorsi sintetici (node test/track-tests.mjs):
// curve una per una, interruzioni, GPX, stesso tratto in due giri.
import fs from 'fs';
import { curves, gaps, toGPX, toCSV, encode, decode, matchTracks, cumulative, ggProfile, GG_SECTORS, reopenAfter, curveBrakes, trimStill, bestStretch, leanTime, stats } from '../js/track.js';
import { curveScore, rideScore, leanTrust } from '../js/score.js';
import { Narrator } from '../js/voice.js';
import { serviceState } from '../js/garage.js';
import { RouteFollower, routeGPX } from '../js/route.js';
import { VoiceGate, Down, pack, unpack, PCM } from '../js/voice-gate.js';

import { Ghost, ghostRef } from '../js/ghost.js';
import { buildPath, centreline, pairer, locate, poseAt, between } from '../js/path3d.js';
import { bikeSpec, bodyCm, rideBody, bodyTrack, bodyWord } from '../js/body.js';
import { posture, centre } from '../js/rider3d.js';
import { BIKES } from '../js/bikes.js';
import { fitPath, netFor, prepare, spline } from '../js/roadfit.js';
import { sums, columns, keyOf, uniqueKm } from '../js/recap.js';
import { edgeLeft } from '../js/tyre.js';
import { shotInfo, placeShot } from '../js/photos.js';
import { skyText } from '../js/weather.js';

const G = 9.81, RAD = Math.PI / 180;
const results = [];
const check = (name, ok, detail) => { results.push({ ok }); console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? '  ·  ' + detail : ''}`); };

// Percorso: tratti dritti e archi (raggio con segno: + destra). Punti ogni metro.
function route(parts, la0 = 45.5, lo0 = 9.2, h0 = 0) {
  const pts = [{ x: 0, y: 0, h: h0, k: 0 }];
  let { x, y } = pts[0], h = h0;
  for (const [len, R] of parts) {
    for (let s = 0; s < len; s++) {
      const k = R ? 1 / R : 0;
      h += k; x += Math.sin(h); y += Math.cos(h);
      pts.push({ x, y, h, k });
    }
  }
  const kx = 111320 * Math.cos(la0 * RAD);
  return { pts, at: d => { const i = Math.max(0, Math.min(pts.length - 1, Math.round(d))); const p = pts[i]; return { ...p, la: la0 + p.y / 111320, lo: lo0 + p.x / kx }; }, len: pts.length - 1 };
}
// Un pilota percorre il percorso con una velocità che dipende dalla distanza (m/s); campioni a 10 Hz.
// stopAt: [distanza, secondi] fermate (semaforo).
function ride(rt, vOf, { from = 0, to = rt.len, t0 = 0, stops = [] } = {}) {
  const S = [];
  let d = from, t = t0, v = vOf(from), stopsLeft = [...stops];
  while (d < to) {
    const vt = vOf(d), dv = Math.max(-6 * 0.1, Math.min(4 * 0.1, vt - v));
    v = Math.max(0.5, v + dv);
    const p = rt.at(d), gLat = v * v * p.k / G;
    S.push({ t: Math.round(t), la: p.la, lo: p.lo, s: v * 3.6, l: Math.atan(gLat) / RAD, gx: gLat, gy: dv / 0.1 / G, al: 100 });
    if (stopsLeft.length && d >= stopsLeft[0][0]) { const [, sec] = stopsLeft.shift(); for (let k = 0; k < sec * 10; k++) { t += 100; S.push({ t: Math.round(t), la: p.la, lo: p.lo, s: 0, l: 0, gx: 0, gy: 0, al: 100 }); } }
    d += v * 0.1; t += 100;
  }
  return S;
}

// ---------------------------------------------------------------- curve
{
  // 300 m dritto, curva a destra R 80 (90°), 400 m dritto, staccata e curva a sinistra R 50 (90°), 300 m
  const rt = route([[300, 0], [126, 80], [400, 0], [79, -50], [300, 0]]);
  const vOf = d => (d > 200 && d < 426) ? 60 / 3.6 : (d > 760 && d < 905) ? 45 / 3.6 : 90 / 3.6;
  const S = ride(rt, vOf);
  const cv = curves(S);
  const exp1 = Math.atan((60 / 3.6) ** 2 / (80 * G)) / RAD, exp2 = Math.atan((45 / 3.6) ** 2 / (50 * G)) / RAD;
  check('curve: trovate due curve', cv.length === 2, `${cv.length} (${cv.map(c => (c.dir > 0 ? 'dx ' : 'sx ') + c.lean.toFixed(1) + '°').join(', ')})`);
  if (cv.length === 2) {
    check('curve: prima a destra con la piega giusta', cv[0].dir === 1 && Math.abs(cv[0].lean - exp1) < 1.5, `${cv[0].lean.toFixed(1)}° (attesa ${exp1.toFixed(1)}°)`);
    check('curve: seconda a sinistra con la piega giusta', cv[1].dir === -1 && Math.abs(cv[1].lean - exp2) < 1.5, `${cv[1].lean.toFixed(1)}° (attesa ${exp2.toFixed(1)}°)`);
    check('curve: velocità d\'ingresso e minima', Math.abs(cv[1].vMin - 45) < 3 && cv[1].vIn < 60, `${Math.round(cv[1].vIn)}→${Math.round(cv[1].vMin)}→${Math.round(cv[1].vOut)} km/h`);
    check('curve: frenata prima della seconda curva', cv[1].brake && cv[1].brakeG > 0.5 && cv[1].brake.v > 80, cv[1].brake ? `${cv[1].brakeG.toFixed(2)} G da ${Math.round(cv[1].brake.v)} km/h, iniziata ${Math.round(cv[1].brake.from)} m prima` : 'nessuna');
  }
  // senza sensori: piega zero, si usa il G laterale
  const S2 = S.map(p => ({ ...p, l: 0 }));
  const cv2 = curves(S2);
  check('curve: anche col solo GPS (dal G laterale)', cv2.length === 2 && Math.abs(cv2[0].lean - exp1) < 1.5, `${cv2.length} curve, prima ${cv2[0]?.lean.toFixed(1)}°`);
  // rettilineo con rumore: nessuna curva
  const S3 = ride(route([[1500, 0]]), () => 25).map((p, i) => ({ ...p, l: Math.sin(i / 3) * 4 }));
  check('curve: rettilineo con piccole oscillazioni, nessuna curva', curves(S3).length === 0, `${curves(S3).length}`);
}

// ---------------------------------------------------------------- interruzioni e GPX
{
  const rt = route([[2000, 0]]);
  const S = ride(rt, () => 20);
  const cut = S.slice(0, 300).concat(S.slice(600).map(p => ({ ...p, t: p.t + 60000 })));
  const gp = gaps(cut);
  check('interruzioni: trovato il buco di registrazione', gp.length === 1 && Math.abs(gp[0].ms - 90100) < 200, gp.map(g => `${Math.round(g.ms / 1000)} s`).join(', '));
  const gpx = toGPX({ title: 'Prova <&>', started_at: '2026-12-15T09:00:00Z' }, cut);
  const nPt = (gpx.match(/<trkpt /g) || []).length, nSeg = (gpx.match(/<trkseg>/g) || []).length;
  check('GPX: un punto ogni mezzo secondo, due segmenti, titolo protetto', Math.abs(nPt - cut.length / 5) <= 3 && nSeg === 2 && gpx.includes('Prova &lt;&amp;&gt;') && gpx.trim().endsWith('</gpx>'), `${nPt} punti, ${nSeg} segmenti`);
  check('GPX: tempo, velocità e piega', /<time>2026-12-15T09:00:00.000Z<\/time>/.test(gpx) && /<gpxtpx:speed>20\.00<\/gpxtpx:speed>/.test(gpx) && /<piega:lean>/.test(gpx));
}

// ---------------------------------------------------------------- stesso tratto
{
  // strada comune: 1,5 km con due curve, poi A prosegue dritto e B svolta su un'altra strada
  const common1 = [[500, 0], [100, 60], [400, 0], [100, -60], [400, 0]];
  const rtA = route([...common1, [800, 0], [1000, 0]]);
  const rtB = route([...common1, [39, 25], [600, 0]]);
  const vA = d => (d > 500 && d < 600) || (d > 1000 && d < 1100) ? 50 / 3.6 : 80 / 3.6;
  const vB = d => (d > 500 && d < 600) || (d > 1000 && d < 1100) ? 40 / 3.6 : 80 / 3.6;  // B più lento nelle curve
  const A = ride(rtA, vA, { stops: [[2000, 20]] }), B = ride(rtB, vB, { t0: 5000 });
  const m = matchTracks(A, B);
  const s1 = m.stretches[0];
  check('stesso tratto: trovato il tratto comune iniziale', m.stretches.length >= 1 && s1 && s1.len > 1400 && s1.len < 1600, m.stretches.map(s => `${Math.round(s.len)} m`).join(', '));
  if (s1) {
    // tempo perso da B nelle due curve: 100 m a 40 invece che 50 km/h, due volte (più le frenate)
    const expGain = 2 * (100 / (40 / 3.6) - 100 / (50 / 3.6));
    check('stesso tratto: distacco a fine tratto', Math.abs(s1.gain - expGain) < 1.5, `${s1.gain.toFixed(1)} s (atteso circa ${expGain.toFixed(1)} s, A più veloce)`);
    const mid = A.findIndex(p => cumulative(A.slice(0, A.indexOf(p) + 1)).pop() > 1450);
    check('stesso tratto: distacco punto per punto sui campioni di A', isFinite(m.gainA[mid]) && m.gainA[mid] > expGain * 0.6, `${m.gainA[mid]?.toFixed(1)} s a 1,45 km`);
    const nb = Array.from(m.bOnA).filter(isFinite).length;
    check('stesso tratto: i campioni di B sono messi sulle distanze di A', nb > 100 && Array.from(m.bOnA).every(v => !isFinite(v) || v >= 0), `${nb} campioni`);
    check('stesso tratto: colori sulla mappa per pezzi di 100 m', s1.pieces.length >= 13 && s1.pieces.some(p => p.gain > 0.5), `${s1.pieces.length} pezzi`);
  }
  // giri su strade diverse: nessun tratto
  const C = ride(route([[2000, 0]], 45.6, 9.3), () => 20);
  check('stesso tratto: giri lontani, nessun tratto', matchTracks(A, C).stretches.length === 0);
  // stessa strada in verso opposto: nessun tratto
  const rev = A.slice().reverse().map((p, i) => ({ ...p, t: i * 100 }));
  check('stesso tratto: stessa strada in verso opposto, nessun tratto', matchTracks(A, rev).stretches.length === 0, `${matchTracks(A, rev).stretches.length}`);
}

// ---------------------------------------------------------------- cerchio G
{
  // curva a destra a G laterale costante 0,4, con frenata 0,3 in piega e gas 0,2 in piega; vibrazioni ±0,05
  const S = [];
  for (let i = 0; i < 3000; i++) {
    const ph = Math.floor(i / 1000), vib = (i % 2 ? 0.05 : -0.05);
    S.push({ t: i * 100, la: 45, lo: 9, s: 60, l: 22, gx: 0.4 + vib, gy: [0, -0.3, 0.2][ph] + vib, al: 0 });
  }
  const P = ggProfile(S);
  const sec = a => Math.floor((a / 180 * Math.PI + Math.PI) / (2 * Math.PI) * GG_SECTORS);
  const eR = P.env[sec(0)], eB = P.env[sec(Math.atan2(-0.3, 0.4) * 180 / Math.PI)];
  check('cerchio G: bordo a destra ≈ 0,4 G (vibrazioni smussate)', Math.abs(eR - 0.4) < 0.03, eR.toFixed(3));
  check('cerchio G: bordo nel quadrante freno in piega ≈ 0,5 G', Math.abs(eB - 0.5) < 0.03, eB.toFixed(3));
  check('cerchio G: nessun bordo a sinistra', P.env[sec(179)] === 0);
  check('cerchio G: in piega un terzo frenata e un terzo gas', Math.abs(P.inLean.brake - 1 / 3) < 0.02 && Math.abs(P.inLean.accel - 1 / 3) < 0.02, JSON.stringify(P.inLean));
  check('cerchio G: sotto 10 km/h non conta', ggProfile(S.map(p => ({ ...p, s: 5 }))).inLean === null);
}

{
  // corda al campione 50, gas da 1,5 s dopo
  const S = Array.from({ length: 120 }, (_, i) => ({ t: i * 100, s: 50, l: 20, gx: 0.3, gy: i >= 65 ? 0.2 : 0 }));
  const r = reopenAfter(S, { apex: 50, i1: 80 });
  check('curva: riapertura del gas 1,5 s dopo la corda', r != null && Math.abs(r - 1.5) < 0.35, String(r));
  check('curva: senza gas in uscita, nessuna riapertura', reopenAfter(S.map(p => ({ ...p, gy: 0 })), { apex: 50, i1: 80 }) === null);
}

{
  // frenata 0,35 G da 3 s a 1 s prima dell'ingresso (campione 60), poi 0,3 G dopo la corda
  const S = Array.from({ length: 140 }, (_, i) => ({ t: i * 100, s: 70 - (i >= 30 && i < 50 ? (i - 30) : i >= 50 ? 20 : 0), l: 0, gx: 0, gy: i >= 30 && i < 50 ? -0.35 : i >= 90 && i < 100 ? -0.3 : 0 }));
  const b = curveBrakes(S, { i0: 60, apex: 75, i1: 110 });
  check('curva: frenata prima della curva trovata', b.entry && Math.abs(b.entry.g - 0.35) < 0.01 && !b.entry.inside && b.entry.v === 70, JSON.stringify(b.entry));
  check('curva: frenata a metà curva trovata', b.mid && Math.abs(b.mid.g - 0.3) < 0.01, JSON.stringify(b.mid));
  check('curva: niente frenate, niente letture', (r => !r.entry && !r.mid)(curveBrakes(S.map(p => ({ ...p, gy: 0 })), { i0: 60, apex: 75, i1: 110 })));
}

{
  // canali facoltativi (imbardata, precisione GPS, senza GPS) e qualità: codifica e CSV
  const S = Array.from({ length: 30 }, (_, i) => ({ t: i * 100, la: 45.5 + i * 1e-5, lo: 9.2, s: 40, l: i < 10 ? 0 : -25.3, gx: i < 10 ? 0 : -0.47, gy: 0.05, al: 12,
    k: -30.1, w: i < 10 ? 0 : -25.6, q: i % 10 === 0 ? 4.5 : undefined, ng: i >= 25 ? 1 : undefined }));
  const qual = { v: 1, imu: { hz: 60 }, gps: { hz: 1, lag: { lag: 1.1 } } };
  const o = encode(S, Date.UTC(2026, 11, 17, 8), qual), D = decode(o);
  check('traccia: canali facoltativi e qualità conservati', D[15].w === -25.6 && D[10].q === 4.5 && D[11].q === undefined && D[26].ng === 1 && !D[5].ng && o.quality.gps.lag.lag === 1.1);
  const csv = toCSV({ started_at: new Date(Date.UTC(2026, 11, 17, 8)).toISOString() }, D).replace(/^\ufeff/, '').trim().split('\r\n');
  const row = csv[16].split(';'), head = csv[0].split(';');
  const r = Math.round(40 / 3.6 / (25.6 * RAD));
  check('CSV: un campione per riga, G laterale detta calcolata, raggio da v/ω', csv.length === 31 && head.includes('g_lat_calcolata') && row[head.indexOf('raggio_m')] === String(r) && row[head.indexOf('piega_deg')] === '-25,3',
    `${csv.length - 1} righe, raggio ${row[head.indexOf('raggio_m')]} m`);
  check('traccia: i giri vecchi (senza canali nuovi) si leggono come prima', (d => d.length === 30 && d[0].w === undefined && d[0].q === undefined)(decode(encode(S.map(({ w, q, ng, ...p }) => p), 0))));
}

// ---------------------------------------------------------------- fantasma (js/ghost.js)
{
  const rt = route([[600, 0], [126, 80], [700, 0], [157, -100], [900, 0]]);
  const slow = ride(rt, () => 16), fast = ride(rt, () => 20);
  const head = (S, i) => { const a = S[Math.max(0, i - 5)], b = S[i]; return (Math.atan2((b.lo - a.lo) * Math.cos(a.la * RAD), b.la - a.la) / RAD + 360) % 360; };
  const run = (S, refs) => {
    const g = new Ghost(); refs.forEach(r => g.add(r));
    const out = [];
    let h = null;
    S.forEach((s, i) => { if (s.s > 5 && i > 5) { const a = S[i - 5]; if (Math.hypot(a.la - s.la, a.lo - s.lo) > 2e-5) h = head(S, i); } out.push({ ...g.update(s, h), t: s.t }); });
    return { g, out, sum: g.summary(), on: out.filter(o => o.on) };
  };
  const R = (id, samples, started_at = '2026-01-01') => ghostRef({ id, samples, started_at });
  const len = rt.len, a = run(fast, [R('slow', slow)]);
  const exp = a.sum.meters / 16 - a.sum.meters / 20;
  check('fantasma: distacco uguale alla differenza dei tempi', Math.abs(a.sum.gap - exp) < 0.5 && a.sum.meters > len - 150, `${a.sum.gap.toFixed(1)} s (attesi ${exp.toFixed(1)}) in ${a.sum.meters.toFixed(0)} m`);
  check('fantasma: curve confrontate, più piega andando più forte', a.sum.curves === 2 && a.g.done.every(r => r.lean > r.leanRef + 3 && r.gain > 0.5), a.g.done.map(r => `${r.lean.toFixed(0)}° contro ${r.leanRef.toFixed(0)}°, ${r.gain.toFixed(1)} s`).join(' | '));
  const c0 = a.g.done[0];
  const mid = a.on.filter(o => o.next?.now);
  check('fantasma: in curva la piega dell\'altro giro', mid.some(o => Math.abs(Math.abs(o.lean) - c0.leanRef) < 1), `${Math.max(...mid.map(o => Math.abs(o.lean))).toFixed(1)}°`);
  check('fantasma: la prossima curva si annuncia prima', a.on.some(o => o.next && !o.next.now && o.next.dir === 1 && o.next.in > 100));
  const same = run(slow, [R('x', slow)]);
  check('fantasma: contro sé stessi distacco zero', Math.abs(same.sum.gap) < 0.1, same.sum.gap.toFixed(3));
  const stop = run(ride(rt, () => 16, { stops: [[1000, 40]] }), [R('x', slow)]);
  check('fantasma: un semaforo di 40 s non conta', Math.abs(stop.sum.gap) < 1.5, `${stop.sum.gap.toFixed(1)} s`);
  // strada percorsa al contrario, e strada che attraversa quella del riferimento: nessun aggancio
  const back = slow.map((p, i) => ({ ...slow[slow.length - 1 - i], t: p.t }));
  check('fantasma: verso opposto, nessun aggancio', run(back, [R('x', slow)]).on.length === 0);
  const p0 = rt.at(300), cross = ride(route([[600, 0]], p0.la, p0.lo - 0.0038, Math.PI / 2), () => 16);
  check('fantasma: strada che incrocia, nessun aggancio', run(cross, [R('x', slow)]).on.length === 0);
  const two = run(ride(rt, () => 14), [R('lento', slow, '2026-02-01'), R('svelto', fast)]);
  check('fantasma: tra due giri si va contro il più veloce', two.on.length > 0 && two.on.every(o => o.ref.id === 'svelto'));
  // coda: oltre 30 s si riparte alla pari, il totale resta
  const jam = run(ride(rt, d => d > 200 && d < 700 ? 3 : 16), [R('x', slow)]);
  check('fantasma: oltre 30 s si riparte alla pari, il totale resta', jam.on.every(o => Math.abs(o.gap) <= 30.5) && jam.on.some(o => o.reset) && jam.sum.gap < -100, `totale ${jam.sum.gap.toFixed(0)} s`);
  // pagina ferma 15 s: tratto chiuso e ripreso, niente distacco inventato
  const hole = slow.filter(p => p.t < 60000 || p.t > 75000), hr = run(hole, [R('x', slow)]);
  check('fantasma: dopo un\'interruzione riaggancia alla pari', Math.abs(hr.sum.gap) < 0.5 && hr.out[hr.out.length - 30].on, `${hr.sum.gap.toFixed(2)} s`);
}

// ---------------------------------------------------------------- strada in 3D (js/path3d.js)
{
  const rt = route([[400, 0], [126, 80], [500, 0], [157, -100], [400, 0]]);
  const A = ride(rt, () => 16).map((p, i) => ({ ...p, al: 100 + (i % 7 ? 0 : 3) })), P = buildPath(A), cl = centreline(P);
  let err = 0;
  A.forEach((p, i) => { const x = (p.lo - A[0].lo) * 111320 * Math.cos(A[0].la * RAD), z = -(p.la - A[0].la) * 111320; err = Math.max(err, Math.hypot(P.x[i] - x, P.z[i] - z)); });
  check('strada 3D: resta sulla traccia', err < 1.5, `scarto massimo ${err.toFixed(2)} m`);
  check('strada 3D: la quota che balla non fa gradini', Math.max(...P.y) - Math.min(...P.y) < 1.5, `${(Math.max(...P.y) - Math.min(...P.y)).toFixed(2)} m`);
  const i = Math.floor(A.length * 0.9);
  check('strada 3D: direzione dal percorso', Math.abs(P.hd[i] - (126 / 80 - 157 / 100)) < 0.05, `${(P.hd[i] / RAD).toFixed(1)}°`);
  // posizione che salta di 4 m a ogni fix (giri di prima della rifinitura): la strada resta liscia
  const J = A.map((p, k) => ({ ...p, la: p.la + (Math.floor(k / 10) % 2 ? 4 : 0) / 111320 })), cj = centreline(buildPath(J));
  let turn = 0; for (let k = 1; k < cj.length; k++) turn = Math.max(turn, Math.abs(cj[k].hd - cj[k - 1].hd));
  check('strada 3D: fix che saltano, niente spigoli', turn < 0.2, `svolta massima ${(turn / RAD).toFixed(1)}° in ${(P.cum[P.n - 1] / cl.length).toFixed(1)} m`);
  // due moto: si riparte alla pari prima di ogni curva, chi va più forte guadagna fino all'uscita
  const B = ride(rt, () => 14), pr = pairer(P, matchTracks(A, B), curves(A), buildPath(B));
  const cv = curves(A), g = cv.map(c => pr.at(P.t[c.apex], c.apex));
  check('due moto: vicine alla corda, distacco dal via della curva', g.length === 2 && g.every((o, k) => o && o.gap > 0 && o.gap < 1.5 && P.cum[cv[k].apex] - o.d < 25), g.map(o => o && `${o.gap.toFixed(2)} s`).join(', '));
  const t0 = pr.anchors[1], s0 = pr.at(P.t[t0.iA], t0.iA);
  check('due moto: al via affiancate', Math.abs(s0.gap) < 0.02 && Math.abs(P.cum[t0.iA] - s0.d) < 0.5, `${(P.cum[t0.iA] - s0.d).toFixed(2)} m`);
  // fra due campioni si sta sulla curva, non sulla corda: due punti a 16 m su un arco di raggio 80, la corda sbaglia di 40 cm
  { const a = [0, 0.2], Q = { x: a.map(h => 80 - 80 * Math.cos(h)), z: a.map(h => -80 * Math.sin(h)), hd: a }, off = Math.max(...[0.25, 0.5, 0.75].map(f => { const [x, z] = between(Q, 0, 1, f); return Math.abs(Math.hypot(x - 80, z) - 80); })), j = between({ ...Q, hd: [0, 3] }, 0, 1, 0.5);
    check('strada 3D: fra due campioni segue la curva', off < 0.01, `${(100 * off).toFixed(1)} cm`); check('strada 3D: direzioni che non tornano, resta la corda', Math.abs(j[0] - Q.x[1] / 2) < 1e-9 && Math.abs(j[1] - Q.z[1] / 2) < 1e-9); }
  const { i: li, f } = locate(P.t, 5050); check('replay: istante tra due campioni', li === 50 && Math.abs(f - 0.5) < 1e-9 && Math.abs(poseAt(P, { i: li, f }).s - 57.6) < 1);
}

// ---------------------------------------------------------------- quanto ci si sporge (js/body.js) e il pilota che lo mostra (js/rider3d.js)
{
  const look = { kind: 'naked' }, sp = bikeSpec(look), rt = route([[300, 0], ...Array.from({ length: 8 }, (_, i) => [[90, i % 2 ? -70 : 70], [120, 0]]).flat()]), base = ride(rt, () => 15);
  // al contrario: che angolo fra forza e moto dà chi si sporge di cm centimetri
  const offOf = (cm, lean) => { let a = -20, b = 20; for (let k = 0; k < 40; k++) { const m = (a + b) / 2; if (bodyCm(m, lean, sp) < cm) a = m; else b = m; } return (a + b) / 2; };
  const S = base.map(p => { const k = p.l, d = Math.sign(k); if (Math.abs(k) < 8) return { ...p, k }; let l = Math.abs(k); for (let i = 0; i < 20; i++) l = Math.abs(k) - offOf(d > 0 ? 12 : 4, l); return { ...p, k, l: d * l, b: Math.round(10 * d * (Math.abs(k) - l)) / 10 }; });
  const T = decode(encode(S, 0)), cv = curves(T), r = rideBody(T, cv, look);
  check('corpo: la misura si salva e si rilegge', T.filter(p => p.b != null).length > 100 && T.every((p, i) => (p.b ?? null) === (S[i].b ?? null) || Math.abs(p.b - S[i].b) < 0.051));
  check('corpo: 12 cm dentro a destra, 4 a sinistra', cv.length === 8 && !r.rough && Math.abs(r.right.cm - 12) < 0.8 && Math.abs(r.left.cm - 4) < 0.8, `dx ${r.right.cm.toFixed(1)}, sx ${r.left.cm.toFixed(1)}`);
  check('corpo: in linea con la moto la forza passa di lato (gomma tonda)', Math.abs(offOf(0, 30)) > 1.5 && Math.abs(offOf(0, 30)) < 4, `${offOf(0, 30).toFixed(1)}° a 30° di piega`);
  const tr = bodyTrack(T, cv, r), a0 = cv.find(c => c.dir > 0), a1 = cv.find(c => c.dir < 0);
  let jump = 0; for (let i = 1; i < tr.length; i++) jump = Math.max(jump, Math.abs(tr[i] - tr[i - 1]));
  check('corpo: il pilota del replay va dentro e torna, senza scatti', tr[a0.apex] > 10 && tr[a1.apex] < -2.5 && Math.abs(tr[0]) < 0.01 && jump < 2.5, `${tr[a0.apex].toFixed(1)} e ${tr[a1.apex].toFixed(1)} cm, al massimo ${(10 * jump).toFixed(0)} cm/s`);
  // giri di prima (senza b): stima larga dalla differenza fra piega richiesta e misurata, dichiarata
  const old = rideBody(T.map(({ b, ...p }) => p), cv, look);
  check('corpo: un giro senza la misura nuova dà una stima dichiarata larga', old.rough && old.right.err > r.right.err && Math.abs(old.right.cm - old.left.cm - 8) < 2, `dx ${old.right.cm.toFixed(1)} ±${old.right.err}, sx ${old.left.cm.toFixed(1)}`);
  check('corpo: senza curve non si inventa niente', rideBody(ride(route([[800, 0]]), () => 20), [], look).all === null);
  check('corpo: le parole', bodyWord(6.4) === '6 cm dentro' && bodyWord(-3) === '3 cm fuori' && bodyWord(0.3) === 'in linea con la moto');
  // il pilota disegnato: il baricentro del corpo va dove dicono i dati, su ogni tipo di moto, e le mani restano sulle manopole
  let worst = 0, hands = 0; for (const { rider } of Object.values(BIKES)) for (let s = -12; s <= 30; s += 3) { const o = posture(rider, s / 100, 30), z = posture(rider, 0, 0); worst = Math.max(worst, Math.abs(100 * centre(o) - s)); hands = Math.max(hands, o.gl.distanceTo(z.gl), o.gr.distanceTo(z.gr)); }
  check('corpo: il pilota disegnato è spostato dei centimetri stimati', worst < 0.3 && hands < 1e-6, `scarto massimo ${worst.toFixed(2)} cm su ${Object.keys(BIKES).length} tipi di moto`);
}

// ---------------------------------------------------------------- minuti fermi, voto, voce, garage
{
  const still = (n, t0, p) => Array.from({ length: n }, (_, i) => ({ ...p, t: t0 + i * 100, s: 0, l: 0, gx: 0, gy: 0 }));
  const rt = route([[300, 0], [80, 60], [200, 0], [80, -60], [300, 0]]);
  const mv = ride(rt, () => 14), last = mv[mv.length - 1];
  const S = [...still(1800, 0, mv[0]), ...mv.map(p => ({ ...p, t: p.t + 180000 })), ...still(1200, last.t + 180100, last)];
  const r = trimStill(S);
  check('minuti fermi: tagliati in testa e in coda, con qualche secondo di margine', Math.abs(r.cut - 175000) < 1500 && Math.abs(r.tail - 115000) < 1500 && r.samples[0].t === 0, `${r.cut / 1000} s e ${r.tail / 1000} s`);
  check('minuti fermi: le curve restano', curves(r.samples).length === 2);
  const mid = [...mv.slice(0, 300), ...still(3000, mv[299].t + 100, mv[299]), ...mv.slice(300).map(p => ({ ...p, t: p.t + 300000 }))];
  check('minuti fermi: la sosta a metà giro resta', trimStill(mid).cut === 0 && trimStill(mid).samples.length === mid.length);
  check('minuti fermi: tutto fermo non si tocca', trimStill(still(600, 0, mv[0])).samples.length === 600);
}
{
  // curva di 8 s a 30°, ingresso e uscita di 2 s; f(x) cambia piega e G lungo la curva (x 0..1)
  const curve = (lean, gy, dir = 1) => {
    const S = []; let v = 60;
    for (let i = 0; i < 160; i++) {
      const x = (i - 40) / 80, on = x >= 0 && x <= 1, sh = on ? Math.min(1, x * 4, (1 - x) * 4) : 0, g = gy(x);
      v += g * 9.81 * 0.1 * 3.6; const l = dir * (on ? lean(x) * sh : 0);
      S.push({ t: i * 100, la: 45 + i * 1.5e-5, lo: 9, s: v, l, k: l, w: l, gx: Math.tan(l * RAD), gy: g, al: 0 });
    }
    return S;
  };
  const sc = S => { const c = curves(S)[0]; return c && curveScore(S, c); };
  const clean = sc(curve(() => 30, x => x < 0 ? -0.12 : x < 0.45 ? -0.02 : 0.1));
  const wob = sc(curve(x => 30 - 11 * Math.max(0, 1 - Math.abs(x - 0.5) * 7), x => x < 0 ? -0.12 : x < 0.45 ? -0.02 : 0.1));
  const late = sc(curve(() => 30, x => x < 0 ? -0.12 : x < 0.95 ? -0.03 : 0.1));
  const deep = sc(curve(() => 45, x => x < 0 ? -0.12 : x < 0.45 ? -0.02 : 0.1));
  const f = r => r ? `${r.score}${r.tip ? ' ' + r.tip.key : ''}` : 'niente';
  check('voto: la curva pulita sta in alto', clean?.score >= 8.5, f(clean));
  check('voto: piega corretta a metà curva, lo dice', wob && wob.score <= clean.score - 1.5 && wob.loss.some(l => l.key === 'linea'), f(wob));
  check('voto: gas riaperto tardi, lo dice', late && late.score < clean.score && late.loss.some(l => l.key === 'gas'), f(late));
  check('voto: piegare di più non alza il voto', deep && deep.score <= clean.score + 0.5, f(deep));
  const blind = curve(() => 30, () => 0).map(p => ({ ...p, ng: 1 }));
  check('voto: senza GPS niente voto', sc(blind) == null);
  const S = curve(() => 30, () => 0), sum = rideScore(S, curves(S)), tr = leanTrust(S, curves(S), { imu: { hz: 60, lost_s: 0 }, gps: { acc50: 5 } });
  check('voto: riepilogo del giro', sum.n === 1 && sum.right != null && sum.left == null && sum.best === 0);
  check('affidabilità: giro normale buono, solo GPS non misurato, sensori lenti segnalati', tr.level === 'good' && leanTrust(S.map(p => ({ ...p, l: 0, k: undefined })), []).level === 'none'
    && leanTrust(S, curves(S), { imu: { hz: 12 } }).level === 'low', tr.why.join('; '));
  // piega tolta a mano: sparisce dai massimi e dalle curve, i dati restano
  const tk = encode(S, 0), cut = decode({ ...tk, skip: [[3000, 13000]] });
  check('piega sbagliata: tolta dal conto e recuperabile', stats(cut).max_lean_right === 0 && curves(cut).length === 0 && stats(decode(tk)).max_lean_right > 25, `${stats(cut).max_lean_right}° e ${curves(cut).length} curve, prima ${stats(decode(tk)).max_lean_right}°`);
  const lt = leanTime(S);
  check('tempo in piega: lato giusto', lt.right[2] + lt.right[1] > 3 && lt.left.every(v => v === 0), lt.right.map(v => v.toFixed(1)).join(' '));

  const say = (o, S, ok = true, gs = null) => { const N = new Narrator(o), out = []; for (const p of S) { const r = N.update(p, ok, gs && gs(p)); if (r) out.push({ t: p.t, l: p.l, ...r }); } return out; };
  const v1 = say({ limit: 25 }, S);
  check('voce: una frase a curva finita e moto quasi dritta', v1.filter(x => x.say).length === 1 && /^Destra (29|30), a \d+ all'ora$/.test(v1.find(x => x.say).say) && Math.abs(v1.find(x => x.say).l) < 12, JSON.stringify(v1));
  check('voce: un solo fischio per curva oltre la soglia', v1.filter(x => x.beep).length === 1 && say({ limit: 40 }, S).every(x => !x.beep));
  check('voce: finché non sa destra e sinistra non le dice', /^Curva /.test(say({}, S, false)[0].say));
  const res = { gain: 0.31 }, gs = p => ({ on: true, result: p.t >= 12300 ? res : null });
  check('voce: distacco dal fantasma', /Guadagni 3 decimi$/.test(say({ curves: 'off', ghost: true }, S, true, gs)[0]?.say || ''), JSON.stringify(say({ curves: 'off', ghost: true }, S, true, gs)));
  { const un = { gain: -1.02 }, dice = say({ curves: 'off', ghost: true }, S, true, p => ({ on: true, result: p.t >= 12300 ? un : null }))[0]?.say; check('voce: un secondo al singolare', dice === 'Perdi un secondo', dice); }
  check('voce: spenta non dice niente', say({ curves: 'off', ghost: false }, S, true, gs).length === 0);
}
{
  const rt = route([[6000, 0], ...Array.from({ length: 30 }, (_, k) => [[60, k % 2 ? 50 : -50], [150, 0]]).flat(), [8000, 0]]);
  const S = ride(rt, () => 14).map((p, i, a) => ({ ...p, w: i ? p.gx * 9.81 / 14 / RAD : 0 })), b = bestStretch(S, curves(S));
  check('10 km più guidati: trova il pezzo di curve', b && b.curves >= 28 && b.from > 2000 && b.from < 6500, b && `dal metro ${Math.round(b.from)}, ${b.curves} curve`);
}
{
  const now = new Date(2026, 11, 22), km = { every_km: 6000, last_km: 10000 };
  check('garage: scadenza a chilometri', serviceState(km, 12000, now).level === 'ok' && serviceState(km, 15600, now).level === 'soon' && serviceState(km, 16100, now).level === 'late');
  const m = { every_months: 12, last_on: '2025-12-20' };
  check('garage: scadenza a mesi, scaduta', serviceState(m, 0, now).level === 'late' && serviceState({ ...m, last_on: '2026-06-01' }, 0, now).level === 'ok');
  check('garage: 31 agosto + 6 mesi = 28 febbraio', /28\/0?2\/2026/.test(serviceState({ every_months: 6, last_on: '2025-08-31' }, 0, now).txt[0]), serviceState({ every_months: 6, last_on: '2025-08-31' }, 0, now).txt[0]);
}

// ------------------------------------------------------------ percorso da seguire
{
  // anello quadrato di 4 km con angoli tondi: si parte e si arriva nello stesso posto
  const side = [[900, 0], [100, 64]], rt = route([...side, ...side, ...side, ...side]), line = Array.from({ length: Math.floor(rt.len / 25) + 1 }, (_, i) => { const p = rt.at(i * 25); return [p.la, p.lo]; });
  const deg = h => ((h / RAD) % 360 + 360) % 360, go = (F, a, b, { step = 14, off = 0, back = false } = {}) => { let r = null; for (let d = a; back ? d > b : d < b; d += back ? -step : step) { const p = rt.at(d); r = F.update(p.la, p.lo + off / 78000, deg(p.h) + (back ? 180 : 0)); } return r; };
  const F = new RouteFollower(line); let r = go(F, 5, 40);
  check('percorso: un anello comincia dall\'inizio, non dalla fine', r.on && !r.end && r.left > rt.len - 80, `${Math.round(r.left)} m alla fine`);
  r = go(F, 40, 1500); check('percorso: metri alla fine giusti a metà strada', Math.abs(r.left - (rt.len - 1490)) < 30, `${Math.round(r.left)} contro ${rt.len - 1490}`);
  const p0 = rt.at(300), away = F.update(p0.la, p0.lo + 300 / 78000, 90);
  check('percorso: fuori strada lo dice e indica da che parte sta', !away.on && away.begun && away.off > 250 && Math.abs(((away.to - 270 + 540) % 360) - 180) < 25, `${Math.round(away.off)} m, verso ${Math.round(away.to)}°`);
  r = go(F, 1500, rt.len); check('percorso: rientrato va avanti e finisce', r.on && r.end, `${Math.round(r.left)} m alla fine`);
  const R = new RouteFollower(line, { kind: 'road' }); r = go(R, 2500, 2380, { back: true }); const tot = R.total;
  check('percorso: una strada si può fare al contrario', R.done < tot / 2 && Math.abs(r.left - 2390) < 40, `${Math.round(r.left)} m alla fine`);
  // una strada aperta di 2 km: chi parte dall'altro capo, ancora fermo, non l'ha «finita»; appena si muove si gira
  const Z = new RouteFollower(line.slice(0, 81), { kind: 'road' }), z0 = rt.at(1996); let zEnd = false; for (let k = 0; k < 8; k++) zEnd ||= Z.update(z0.la, z0.lo, null).end;
  r = go(Z, 1996, 1600, { back: true }); check('percorso: partendo dall\'altro capo non risulta già finito', !zEnd && !r.end && r.on && Math.abs(r.left - 1600) < 40, `${Math.round(r.left)} m alla fine`);
  r = go(Z, 1600, 0, { back: true }); check('percorso: e in fondo, al contrario, finisce', r.end, `${Math.round(r.left)} m alla fine`);
  const U = new RouteFollower(line); go(U, 5, 1000); r = go(U, 1000, 850, { back: true }); const mid = r; r = go(U, 850, 1200);
  check('percorso: una breve inversione non gira l\'anello', mid.on && Math.abs(r.left - (rt.len - 1190)) < 40, `${Math.round(r.left)} m`);
  const N = new RouteFollower(line, { kind: 'road' }), far = rt.at(0), n0 = N.update(far.la - 0.02, far.lo, null);
  check('percorso: prima di cominciare indica l\'inizio', !n0.on && !n0.begun && Math.abs(n0.off - 2220) < 60 && (n0.to < 5 || n0.to > 355), `${Math.round(n0.off)} m, verso ${Math.round(n0.to)}°`);
  check('percorso: GPX valido', /<trkpt lat="45\.5/.test(routeGPX('A & B', line, [{ at: line[0], name: '<x>' }])) && routeGPX('A & B', line).includes('A &amp; B'));
}

// ------------------------------------------------------------ voce fra piloti: filtro del microfono e pacchetti
{
  // voce finta: impulsi delle corde vocali in tre risonanze, quattro sillabe al secondo; vento: rumore basso a folate
  const R = 48000, SEC = 12, N = SEC * R; let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const res = (f, bw) => { const r = Math.exp(-Math.PI * bw / R), a = 2 * r * Math.cos(2 * Math.PI * f / R); let y1 = 0, y2 = 0; return x => { const y = (1 - r) * x + a * y1 - r * r * y2; y2 = y1; y1 = y; return y; }; };
  const talks = t => (t % 6) > 3 && (t % 6) < 5.2, F = [res(600, 90), res(1200, 110), res(2500, 160)], voice = new Float32Array(N), wind = new Float32Array(N);
  let ph = 0, a = 0, b = 0;
  for (let i = 0; i < N; i++) {
    const t = i / R; if (talks(t)) { ph += 125 * (1 + 0.12 * Math.sin(4.4 * t)) / R; const e = ph >= 1 ? 40 : 0; if (e) ph -= 1; voice[i] = F.reduce((s, r, k) => s + r(e) * [1, 0.7, 0.35][k], 0) * Math.max(0, Math.sin(8 * Math.PI * t)) ** 0.6; }
    const w = rnd(); a += (w - a) * 0.01; b += (w - b) * 0.06; wind[i] = (a * 5 + b * 1.2) * (1 + 1.6 * Math.max(0, Math.sin(1.4 * t)));
  }
  const rms = x => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length), k = rms(wind) / rms(voice) * 1.2;
  const run = withVoice => { const g = new VoiceGate(R), y = new Float32Array(128); let ok = 0, tot = 0, bad = 0, quiet = 0, from = null, late = 0; for (let i = 0; i + 128 <= N; i += 128) { const x = new Float32Array(128); for (let j = 0; j < 128; j++) x[j] = (wind[i + j] + (withVoice ? voice[i + j] * k : 0)) * 0.1; const t = i / R, open = g.process(x, y); if (withVoice && talks(t)) { tot++; if (from == null) from = t; if (open) { ok++; if (from > 0) { late = Math.max(late, t - from); from = -1; } } } else { from = null; if (t > 1 && !talks(t - 0.7)) { quiet++; if (open) bad++; } } } return { ok: ok / tot, bad: bad / quiet, late }; };
  const v = run(true), w = run(false);
  check('voce: il microfono si apre quando si parla nel vento', v.ok > 0.9 && v.late < 0.12, `aperto il ${Math.round(v.ok * 100)}% del parlato, ritardo massimo ${Math.round(v.late * 1000)} ms (l'uscita è in ritardo di 120)`);
  check('voce: col solo vento resta chiuso', w.bad < 0.02, `${(w.bad * 100).toFixed(1)}% del tempo`);
  const d = new Down(R), out = []; d.push(voice.subarray(3 * R, 5 * R), out); const x = Float32Array.from(out), m = x.reduce((q, z) => Math.max(q, Math.abs(z)), 0), s = x.map(z => z / m * 0.5), z = unpack(pack(s)); let e = 0, p = 0; z.forEach((q, i) => { e += (q - s[i]) ** 2; p += s[i] ** 2; });
  check('voce: pacchetto compresso e riaperto', Math.abs(x.length - 2 * PCM) < 3 && pack(s).length < PCM + 10 && p / e > 12, `${(10 * Math.log10(p / e)).toFixed(0)} dB, ${Math.round(pack(s).length / 2 / 1024)} kB al secondo`);
}

// ------------------------------------------------------------ replay 3D: la traccia sulla strada vera della mappa
{
  // i tornanti dello Stelvio (test/dati/stelvio.json, dati © OpenStreetMap) percorsi con un GPS che sbaglia di
  // 3,5 m e, per 400 m, va alla deriva fino a 90 m come in una galleria
  const D = JSON.parse(fs.readFileSync(new URL('./dati/stelvio.json', import.meta.url))), [la0, lo0] = D.route[0], ky = 111320, kx = ky * Math.cos(la0 * RAD), P = D.route.map(([a, o]) => [(o - lo0) * kx, -(a - la0) * ky]), c = spline(P), N = c.x.length;
  let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const head = i => { const a = Math.max(0, i - 3), b = Math.min(N - 1, i + 3); return Math.atan2(c.x[b] - c.x[a], -(c.y[b] - c.y[a])); }, turn = i => { let u = head(Math.min(N - 1, i + 5)) - head(Math.max(0, i - 5)); if (u > Math.PI) u -= 2 * Math.PI; if (u < -Math.PI) u += 2 * Math.PI; return u / 10; };
  const S = [], T = [], k = Math.exp(-0.1 / 12), q = Math.sqrt(1 - k * k); let ex = 0, ey = 0;
  for (let t = 0, d = 0; d < N - 3; t += 0.1) { const i = Math.floor(d), h = head(i), off = d > 5200 && d < 5600 ? 90 * Math.sin((d - 5200) / 400 * Math.PI) : 0, s = 36 + 6 * Math.sin(t / 9); ex = ex * k + gauss() * 3.5 * q; ey = ey * k + gauss() * 3.5 * q; S.push({ t: Math.round(t * 1000), la: la0 - (c.y[i] + ey + Math.sin(h) * 1.7 + off) / ky, lo: lo0 + (c.x[i] + ex + Math.cos(h) * 1.7) / kx, s, l: Math.max(-42, Math.min(42, Math.atan((s / 3.6) ** 2 * turn(i) / 9.81) / RAD)) * 0.92 + gauss() * 0.4, gx: 0, gy: 0, al: 2000 }); T.push([c.x[i], c.y[i], h, d]); d += s / 36; }
  const A = prepare(buildPath(S)), dx = (S[0].lo - lo0) * kx, dz = -(S[0].la - la0) * ky, quota = fitPath(A, netFor(A, D.tiles, 0, A.n - 1), 0, A.n - 1), pc = (a, p) => [...a].sort((x, y) => x - y)[Math.floor(a.length * p)];
  const near = (x, z) => { let b = 1e9; for (let i = 0; i < N; i++) b = Math.min(b, Math.hypot(c.x[i] - x, c.y[i] - z)); return b; }, gps = [], road = [], along = []; let jump = 0;
  for (let i = 10; i < A.n - 10; i++) { jump = Math.max(jump, Math.hypot(A.x[i] - A.x[i - 1], A.z[i] - A.z[i - 1]) - A.s[i] / 36); if (i % 9) continue; gps.push(near(A.raw.x[i] + dx, A.raw.z[i] + dz)); road.push(near(A.x[i] + dx, A.z[i] + dz)); const [x, z, h, d] = T[i]; if (d < 5100 || d > 5700) along.push(Math.abs((A.x[i] + dx - x) * Math.sin(h) - (A.z[i] + dz - z) * Math.cos(h))); }
  check('strada: la moto del replay corre sulla strada della mappa', quota > 0.99 && pc(road, 0.5) < 0.6 && pc(road, 0.95) < 1, `agganciato ${(quota * 100).toFixed(0)}%, dalla strada al massimo ${pc(road, 0.95).toFixed(1)} m nel 95% dei punti (il GPS ${pc(gps, 0.95).toFixed(1)} m)`);
  check('strada: il punto lungo la strada lo mette a posto la piega', pc(along, 0.5) < 2.5 && pc(along, 0.95) < 8, `mediana ${pc(along, 0.5).toFixed(1)} m, 95% ${pc(along, 0.95).toFixed(1)} m`);
  check('strada: con il GPS perso 400 m si resta sulla strada e senza salti', Math.max(...road) < 3 && jump < 1.5, `al massimo ${Math.max(...road).toFixed(1)} m dalla strada, gradino ${jump.toFixed(1)} m`);
  check('strada: corsia di destra e larghezza', A.w[500] > 4 && A.lane[500] > 0.9 && A.lane[500] < A.w[500] / 2, `${A.w[500].toFixed(1)} m, ${A.lane[500].toFixed(1)} m a destra dell'asse`);
}

// ------------------------------------------------------------ riepilogo, strade diverse, strade belle fatte
{
  const ride = (at, km, curves, typ, score, l, r) => ({ started_at: at, distance_m: km * 1000, moving_s: km * 60, curves, lean_typ: typ, score, max_lean_left: l, max_lean_right: r });
  const R = [ride('2026-06-14T10:00:00', 100, 200, 30, 8, 40, 38), ride('2026-06-20T10:00:00', 10, 5, 12, 4, 15, 20), ride('2026-06-20T18:00:00', 50, 0, null, null, 0, 0), ride('2025-06-20T18:00:00', 7, 3, 10, null, 9, 9)], y = R.filter(r => keyOf(r.started_at) === '2026'), t = sums(y);
  check('riepilogo: somme, e medie pesate per numero di curve', t.n === 3 && t.m === 160000 && t.days === 2 && t.curves === 205 && Math.abs(t.typ - 29.56) < 0.01 && Math.abs(t.score - 7.9) < 0.01 && t.left === 40 && t.longest === R[0] && t.best === R[0], `piega tipica ${t.typ.toFixed(2)}, voto ${t.score.toFixed(2)}`);
  const c = columns(y, '2026'), g = columns(y, '2026-06'); check('riepilogo: dodici mesi e i giorni del mese', c.length === 12 && c[5].n === 3 && c[4].n === 0 && g.length === 30 && g[19].n === 2 && c[5].key === '2026-06');
  check('riepilogo: vuoto senza errori', sums([]).n === 0 && sums([]).typ === null && sums([]).longest === null);
  // una strada con dei tornanti, rifatta con il GPS spostato di qualche metro e poi al contrario
  const rt = route([[800, 0], [60, 20], [500, 0], [60, -20], [500, 0], [900, 300], [700, 0]]), line = off => Array.from({ length: Math.floor(rt.len / 15) }, (_, i) => { const p = rt.at(i * 15); return [p.la + off / 111320 * Math.sin(i / 7), p.lo + off / 78000]; });
  const one = uniqueKm([line(0)]), twice = uniqueKm([line(0), line(9), line(-7).reverse()]), other = uniqueKm([line(0), line(0).map(([a, b]) => [a + 0.05, b])]);
  check('strade diverse: rifare una strada non aggiunge chilometri', Math.abs(one - rt.len / 1000) < 0.15 && twice - one < 0.12 && Math.abs(other - 2 * one) < 0.05, `${one.toFixed(2)} km, tre passaggi ${twice.toFixed(2)}, due strade ${other.toFixed(2)}`);
}
{
  // il catalogo si legge dal disco: una strada vera fatta all'andata, al ritorno, e a metà
  const was = globalThis.fetch; globalThis.fetch = async u => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(new URL('../' + u, import.meta.url))) });
  const { loadRoads, roadLine, roadsOf } = await import('../js/roads.js'), { list } = await loadRoads(), r = list.find(x => x.pass === 'Passo del Muraglione') || list[0], L = await roadLine(r);
  const go = pts => { const S = []; let t = 0; for (let i = 1; i < pts.length; i++) { const [a, b] = pts[i - 1], [c, d] = pts[i], m = Math.hypot((c - a) * 111320, (d - b) * 111320 * Math.cos(a * RAD)), n = Math.max(1, Math.round(m / 8)); for (let k = 0; k < n; k++) { S.push({ t, la: a + (c - a) * k / n + 4e-5 * Math.sin(t / 9e3), lo: b + (d - b) * k / n, s: 50, l: 25 * Math.sin(t / 2500), k: 0, gx: 0, gy: 0, al: 300 }); t += 580; } } return S; };
  const up = (await roadsOf(go(L), list)).find(f => f.r.id === r.id), down = (await roadsOf(go([...L].reverse()), list)).find(f => f.r.id === r.id), both = (await roadsOf(go([...L, ...[...L].reverse()]), list)).find(f => f.r.id === r.id), half = (await roadsOf(go(L.slice(0, L.length >> 1)), list)).find(f => f.r.id === r.id);
  check('strade belle fatte: andata, ritorno, andata e ritorno; metà non conta', up?.dir === 1 && down?.dir === -1 && !!both && both.curves > up.curves * 1.7 && !half && up.cover > 0.95, `${r.pass || r.id}: ${up?.curves} curve a salire, ${both?.curves} avanti e indietro`);
  globalThis.fetch = was;
}

// ------------------------------------------------------------ gomma, foto, meteo
{
  check('gomma: il bordo si stringe con la piega e finisce a 50°', edgeLeft(180, 20) > edgeLeft(180, 40) && edgeLeft(180, 52) === 0 && Math.abs(edgeLeft(180, 40) - 18.2) < 0.5, `180 a 40°: ${edgeLeft(180, 40).toFixed(0)} mm`);
  // JPEG minimo con ora dello scatto (fuso scritto) e posizione, nei due ordini di byte
  const make = le => { const b = new Uint8Array(400), v = new DataView(b.buffer); v.setUint16(0, 0xffd8); v.setUint16(2, 0xffe1); v.setUint16(4, 380); v.setUint32(6, 0x45786966); const T = 12, u16 = (o, x) => v.setUint16(T + o, x, le), u32 = (o, x) => v.setUint32(T + o, x, le), str = (o, x) => { for (let i = 0; i < x.length; i++) b[T + o + i] = x.charCodeAt(i); };
    u16(0, le ? 0x4949 : 0x4d4d); u16(2, 42); u32(4, 8); u16(8, 2); const dir = (o, tag, type, n, val) => { u16(o, tag); u16(o + 2, type); u32(o + 4, n); u32(o + 8, val); }; dir(10, 0x8769, 4, 1, 40); dir(22, 0x8825, 4, 1, 120);
    u16(40, 2); dir(42, 0x9003, 2, 20, 80); dir(54, 0x9011, 2, 7, 100); str(80, '2026:06:14 11:30:00'); str(100, '+02:00');
    u16(120, 4); dir(122, 1, 2, 2, 0); str(130, 'N'); dir(134, 2, 5, 3, 180); dir(146, 3, 2, 2, 0); str(154, 'E'); dir(158, 4, 5, 3, 210); [[180, 43, 1], [188, 30, 1], [196, 3600, 100], [210, 11, 1], [218, 15, 1], [226, 0, 1]].forEach(([o, n, d]) => { u32(o, n); u32(o + 4, d); }); return new Blob([b]); };
  const a = await shotInfo(make(true)), b = await shotInfo(make(false)), none = await shotInfo(new Blob([new Uint8Array(50)])), S = Array.from({ length: 600 }, (_, i) => ({ t: i * 1000, la: 43.5 + i * 1e-4, lo: 11.25 }));
  check('foto: ora e posizione dello scatto', [a, b].every(x => x.at === Date.parse('2026-06-14T09:30:00Z') && Math.abs(x.la - 43.51) < 1e-6 && Math.abs(x.lo - 11.25) < 1e-6) && none.at === null, `${new Date(a.at || 0).toISOString()}, ${a.la?.toFixed(3)} ${a.lo?.toFixed(3)}`);
  check('foto: messa nel punto giusto del giro', placeShot(a, S, a.at - 300500) === 301 && placeShot({ at: null, la: 43.52, lo: 11.2501 }, S, 0) === 200 && placeShot({ at: 1, la: null, lo: null }, S, 1e12) === null);
  check('meteo: le parole del cielo', skyText(0) === 'sereno' && skyText(3) === 'coperto' && skyText(61) === 'pioggia' && skyText(95) === 'temporale');
}

// scala della mappa del cruscotto: nel traffico, a cavallo di una soglia, non deve saltare avanti e indietro
{
  const { mapScale } = await import('../js/cockpit.js'), f = mapScale(), Z = []; let t = 0;
  const go = (v, s) => { for (let k = 0; k < s; k++) Z.push(f(typeof v === 'function' ? v(k) : v, t += 1000)); return Z.at(-1); }, start = go(0, 3), slow = go(k => (k % 20 < 10 ? 12 : 38), 300), jumps = Z.filter((z, i) => i && z !== Z[i - 1]).length;
  check('mappa del cruscotto: a singhiozzo intorno ai 25 km/h la scala resta quella', start === 16.5 && jumps === 0, `${jumps} salti in 5 minuti`);
  check('mappa del cruscotto: più si va forte più strada davanti', go(50, 40) === 16 && go(85, 40) === 15.5 && go(130, 40) === 15 && go(0, 60) === 16.5 && slow === 16.5);
}

// chi esce dalla voce mentre il telefono sta ancora chiedendo il permesso: il microfono, arrivato dopo, si restituisce
{
  const { Radio } = await import('../js/radio.js'); let give, freed = 0;
  globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {};                // Node non le ha
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: () => new Promise(r => { give = r; }) } });
  const r = new Radio({ channel: { join() {}, send() {}, leave() {} } }), started = r.start(); r.stop(); give({ getTracks: () => [{ stop: () => { freed++; } }] }); await started;
  check('voce: uscire durante la richiesta del permesso non lascia il microfono acceso', r.state === 'off' && freed === 1, `${r.state}, ${freed}`);
}

// schermo acceso (js/awake.js) con un telefono finto: il blocco si chiede nel tocco; dove dice di sì ma lo schermo si spegne lo stesso si
// impara a usare il video; una telefonata non inganna chi l'ha già visto funzionare
{
  let T = 1000, lock = null; const on = {}, store = new Map(), real = { now: performance.now, fetch: globalThis.fetch };
  const video = { paused: true, setAttribute() {}, addEventListener() {}, remove() {}, pause() { this.paused = true; }, play() { this.paused = false; return Promise.resolve(); } };
  performance.now = () => T; globalThis.fetch = async () => ({ blob: async () => new Blob([]) });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) } });
  globalThis.document = { visibilityState: 'visible', addEventListener: (e, f) => (on[e] ||= []).push(f), createElement: () => video, body: { appendChild() {} } };
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => (lock = Object.assign(new EventTarget(), { released: false, release: async () => { lock.released = true; lock.dispatchEvent(new Event('release')); } })) } });
  const A = await import('../js/awake.js'), pause = () => new Promise(r => setTimeout(r, 0)), says = () => store.get('piega_schermo') || '';
  const view = async v => { document.visibilityState = v; if (v === 'hidden') { lock.released = true; lock.dispatchEvent(new Event('release')); } on.visibilitychange.forEach(f => f()); await pause(); };
  const start = async (moving = true) => { store.clear(); A.keepAwake({ moving: () => moving }); await pause(); };
  const off = async s => { T += s * 1000; await view('hidden'); T += 5000; await view('visible'); };      // tot secondi dopo lo schermo si spegne, e poi torna
  await start(); const first = A.awake(); A.releaseAwake(); const free = lock.released;
  check('schermo acceso: chiesto alla partenza, lasciato alla fine', first && free);
  Object.defineProperty(navigator, 'audioSession', { configurable: true, value: { type: 'auto' } });
  await start(); await off(10); const soon = says(); await off(60); const learnt = says(); A.keepAwake(); await pause();
  check('schermo acceso: spento da solo in marcia, si passa al video', !soon && learnt === '1' && !video.paused && navigator.audioSession.type === 'ambient' && A.awake(), `dopo 10 s «${soon}», dopo 60 s «${learnt}»`); A.releaseAwake();
  await start(); T += 331e3; await view('visible'); const proof = says(); await off(60); const once = says(); await off(60); const twice = says(); A.releaseAwake();
  check('schermo acceso: dove si è visto che il blocco funziona ci vogliono due episodi', proof === '0' && !once && twice === '1', `«${proof}», «${once}», «${twice}»`);
  await start(false); await off(60); const still = says(); A.releaseAwake(); delete navigator.audioSession; await start(); await off(60); const other = says(); A.releaseAwake();
  check('schermo acceso: da fermi, o dove il video fermerebbe la musica, non si impara niente', !still && !other);
  // dove serve il video: ogni volta che ricomincia, l'iPhone ferma i sensori. In un'ora di giro deve succedere al massimo tre volte
  {
    const mp4 = fs.readFileSync(new URL('../vendor/keepawake.mp4', import.meta.url)), i = mp4.indexOf('mvhd') + 4, sec = mp4.readUInt32BE(i + 16) / mp4.readUInt32BE(i + 12), tracks = ['vide', 'soun'].every(k => mp4.includes(k));
    const L = {}; let at = 0, back = 0; Object.assign(video, { duration: sec, addEventListener: (e, f) => (L[e] ||= []).push(f) }); Object.defineProperty(video, 'currentTime', { configurable: true, get: () => at, set: v => { back++; at = v; } });
    delete navigator.wakeLock; A.keepAwake(); await pause();
    for (let t = 0; t < 3600; t += 0.25) { at += 0.25; if (at >= sec) { back++; at = 0; L.ended?.forEach(f => f()); } L.timeupdate?.forEach(f => f()); }
    check('schermo acceso col video: ricomincia al massimo tre volte l\'ora, senza «loop» e con l\'audio', back <= 3 && !video.loop && !video.muted && tracks, `dura ${Math.round(sec)} s, ${back} volte in un'ora`); A.releaseAwake();
  }
  performance.now = real.now; globalThis.fetch = real.fetch; delete globalThis.document; delete globalThis.localStorage; delete navigator.wakeLock;
}

{ const { curvesText } = await import('../js/ui.js'); check('«1 curva», non «1 curve»', curvesText(1) === '1 curva' && curvesText(0) === '0 curve' && curvesText(78) === '78 curve'); }

const fails = results.filter(r => !r.ok).length;
console.log(`\n${results.length - fails}/${results.length} controlli superati`);
process.exit(fails ? 1 : 0);
