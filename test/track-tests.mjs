// Test delle analisi del giro su percorsi sintetici (node test/track-tests.mjs):
// curve una per una, interruzioni, GPX, stesso tratto in due giri.
import { curves, gaps, toGPX, toCSV, encode, decode, matchTracks, cumulative, ggProfile, GG_SECTORS, reopenAfter, curveBrakes } from '../js/track.js';

import { Ghost, ghostRef } from '../js/ghost.js';
import { buildPath, centreline, pairer, locate, poseAt } from '../js/path3d.js';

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
  const { i: li, f } = locate(P.t, 5050); check('replay: istante tra due campioni', li === 50 && Math.abs(f - 0.5) < 1e-9 && Math.abs(poseAt(P, { i: li, f }).s - 57.6) < 1);
}

const fails = results.filter(r => !r.ok).length;
console.log(`\n${results.length - fails}/${results.length} controlli superati`);
process.exit(fails ? 1 : 0);
