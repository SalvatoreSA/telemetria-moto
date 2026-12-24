// Voto di ogni curva e un consiglio solo. Tutto calcolato sul telefono, niente AI e niente rete.
//
// Il voto (0-10) dice quanto la curva è PULITA, non quanto è veloce o piegata: andare più forte non
// lo alza. Si parte da 10 e si tolgono punti per quattro cose che si vedono bene nei dati:
// - piega corretta: moto rialzata e ributtata giù in mezzo alla curva (linea spezzata);
// - freno a moto piegata: rallentamento deciso (da 0,3 G) mentre si è già oltre 20° di piega, e
//   rallentamenti dopo la corda;
// - gas: riaperto tardi dopo la corda, o mai prima dell'uscita;
// - gas a strappi: accelera/rallenta più volte dentro la curva.
// La piega misurata ha un errore di 2-3° che cambia lentamente e la G longitudinale vibra: le soglie
// stanno sopra quel rumore (tarate sui 5 giri veri con diagnostica, dic. 2026). Dove la misura non basta
// (senza GPS, senza giroscopio, curva troppo corta) il voto non c'è: null.
import { reopenAfter, curveBrakes } from './track.js';
import { $t, LOCALE } from './i18n.js';

// media mobile su una finestra di tempo (ms), centrata, sui campioni i0..i1
function smooth(S, get, i0, i1, ms) {
  const out = [];
  let a = i0, b = i0 - 1, sum = 0;
  for (let i = i0; i <= i1; i++) {
    while (b < i1 && S[b + 1].t <= S[i].t + ms / 2) sum += get(S[++b]);
    while (S[a].t < S[i].t - ms / 2) sum -= get(S[a++]);
    out.push(sum / (b - a + 1));
  }
  return out;
}

// Saliscendi di una serie oltre una soglia: ampiezze delle inversioni complete (zig-zag)
function swings(x, th) {
  const out = [];
  let ext = x[0], dir = 0, base = x[0];
  for (const v of x) {
    if (dir >= 0 && v > ext) ext = v; else if (dir <= 0 && v < ext) ext = v;
    if (dir >= 0 && ext - v > th) { out.push(ext - base); base = ext; ext = v; dir = -1; }
    else if (dir <= 0 && v - ext > th) { out.push(base - ext); base = ext; ext = v; dir = 1; }
  }
  out.push(Math.abs(ext - base));
  return out;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const it = (v, d = 1) => v.toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d });

export function curveScore(samples, c) {
  const n = c.i1 - c.i0 + 1;
  if (n < 15 || c.sec < 1.5) return null;
  let blind = 0;
  for (let i = c.i0; i <= c.i1; i++) {
    if (i > c.i0 && samples[i].t - samples[i - 1].t > 1500) return null;     // registrazione interrotta in curva
    if (samples[i].ng) blind++;
  }
  if (blind > n * 0.2 || !samples.slice(c.i0, c.i1 + 1).some(p => p.k != null)) return null;

  const loss = [];
  const add = (key, pts, text) => { if (pts > 0.25) loss.push({ key, pts, text }); };

  // piega corretta: di quanto la moto si rialza e poi torna giù dentro la curva
  const lean = smooth(samples, p => c.dir * p.l, c.i0, c.i1, 800);
  let up = 0, peak = lean[0], low = null;
  for (const v of lean) {
    if (low == null) { if (v > peak) peak = v; else if (peak - v > 3) low = v; }
    else { low = Math.min(low, v); const back = v - low; if (back > 3) { up = Math.max(up, Math.min(peak - low, back)); } if (v >= peak) { peak = v; low = null; } }
  }
  add('linea', clamp((up - 3) * 0.5, 0, 4), $t`rialzi la moto di ${Math.round(up)}° e poi la rimetti giù: scegli prima la linea e tieni la piega ferma`);

  // freno a moto piegata
  const br = curveBrakes(samples, c);
  if (br.entry && br.entry.g >= 0.3 && br.entry.lean > 20) add('freno', clamp((br.entry.lean - 20) * 0.12 + (br.entry.g - 0.3) * 5, 0, 3.5),
    $t`stai ancora rallentando a ${it(br.entry.g, 2)} G con ${Math.round(br.entry.lean)}° di piega: finisci di frenare prima, o rilascia piano mentre pieghi`);
  if (br.mid && br.mid.g > 0.18) add('correzione', clamp((br.mid.g - 0.18) * 14, 0, 3.5),
    $t`rallenti di nuovo dopo la corda (${it(br.mid.g, 2)} G): entra con qualche km/h in meno e non dovrai correggere`);

  // riapertura del gas, in rapporto a quanto manca all'uscita
  const re = reopenAfter(samples, c), tail = (samples[c.i1].t - samples[c.apex].t) / 1000;
  if (re == null) add('gas', c.vOut < c.vIn - 5 || c.vOut < c.vMin + 3 ? 1.6 : 0.8, $t('esci senza riaprire il gas: aprilo appena vedi l\'uscita, anche poco'));
  else if (tail > 0.4) add('gas', clamp((re - 0.3) * 1.2, 0, 3), $t`riapri il gas ${it(re)} s dopo la corda: prova ad aprire un filo appena la moto smette di scendere`);

  // gas a strappi: inversioni di accelerazione dentro la curva (una discesa e una salita sono normali)
  const gy = smooth(samples, p => p.gy, c.i0, c.i1, 500), sw = swings(gy, 0.06);
  const extra = sw.slice().sort((a, b) => b - a).slice(2).reduce((s, v) => s + v, 0);
  add('strappi', clamp((extra - 0.04) * 8 / Math.max(1, c.sec / 5), 0, 3), $t('apri e chiudi il gas più volte in curva: un movimento solo, dolce, tiene ferma la moto'));

  loss.sort((a, b) => b.pts - a.pts);
  const score = clamp(10 - loss.reduce((s, l, k) => s + l.pts * (k ? 0.7 : 1), 0), 1, 10);
  return { score: Math.round(score * 2) / 2, tip: loss[0] && loss[0].pts >= 0.6 ? loss[0] : null, loss };
}

const WHAT = {
  linea: [$t('correggi la piega a metà curva'), $t('Scegli la linea prima di piegare e lascia la moto ferma fino all\'uscita.')],
  freno: [$t('freni ancora forte a moto piegata'), $t('Anticipa la frenata di qualche metro e rilascia piano mentre pieghi.')],
  correzione: [$t('rallenti dopo la corda'), $t('Entra un filo più piano: la velocità che togli prima la ritrovi in uscita.')],
  gas: [$t('riapri il gas tardi o non lo riapri'), $t('Un filo di gas appena la moto smette di scendere la stabilizza.')],
  strappi: [$t('apri e chiudi il gas più volte'), $t('Un movimento solo e dolce della mano destra.')],
};

// Tutto il giro: voto medio, medie per lato, la cosa da migliorare che torna più spesso, la curva migliore.
export function rideScore(samples, cv) {
  const list = cv.map((c, k) => ({ c, k, r: curveScore(samples, c) }));
  const ok = list.filter(x => x.r);
  const avg = a => a.length ? a.reduce((s, x) => s + x.r.score, 0) / a.length : null;
  const res = { list: list.map(x => x.r), n: ok.length, avg: avg(ok), left: avg(ok.filter(x => x.c.dir < 0)), right: avg(ok.filter(x => x.c.dir > 0)), best: -1, focus: null };
  if (!ok.length) return res;
  res.best = ok.slice().sort((a, b) => b.r.score - a.r.score || b.c.lean - a.c.lean)[0].k;
  const cost = {};
  for (const x of ok) for (const l of x.r.loss) if (l.pts >= 0.6) { const e = cost[l.key] || (cost[l.key] = { key: l.key, n: 0, pts: 0 }); e.n++; e.pts += l.pts; }
  const top = Object.values(cost).sort((a, b) => b.pts - a.pts)[0];
  if (top && top.n >= Math.max(2, ok.length * 0.12)) res.focus = { ...top, what: WHAT[top.key][0], how: WHAT[top.key][1] };
  return res;
}

// Quanto fidarsi della piega di questo giro. Il margine di base (±3°) viene dal confronto con la fisica
// sulle strade vere (29 curve contro il raggio di OpenStreetMap: −0,8 ± 2,6°, docs/SENSORI.md); qui si
// guarda se in questo giro è successo qualcosa che lo allarga. level: 'good' | 'mid' | 'low' | 'none'.
const median = a => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : null; };
export function leanTrust(samples, cv, q = null) {
  let mov = 0, meas = 0, blind = 0;
  for (const p of samples) if (p.s > 15) { mov++; if (p.k != null || Math.abs(p.l) > 0.5) meas++; if (p.ng) blind++; }
  if (!mov || meas < mov * 0.05) return { level: 'none', err: null, why: [$t('registrato solo col GPS: la piega non è stata misurata')], agree: null };
  // due misure diverse della stessa curva: la piega della moto (accelerometro e giroscopio) e quella che
  // la curva richiede (velocità e rotazione). Lo scarto cambia col corpo del pilota, ma da una curva
  // all'altra deve restare simile: se balla, una delle due sbaglia
  const d = cv.map(c => median(samples.slice(c.i0, c.i1 + 1).filter(p => p.k != null && !p.ng).map(p => c.dir * (p.l - p.k)))).filter(x => x != null);
  const m = median(d), agree = d.length >= 5 ? median(d.map(x => Math.abs(x - m))) * 1.48 : null;
  const why = []; let pts = 0;
  const bad = (n, t) => { pts += n; why.push(t); };
  if (agree != null && agree > 4) bad(agree > 7 ? 2 : 1, $t`in curva le due misure non vanno sempre d'accordo (±${Math.round(agree)}°)`);
  if (q?.imu?.hz && q.imu.hz < 30) bad(q.imu.hz < 15 ? 2 : 1, $t`sensori lenti (${Math.round(q.imu.hz)} letture al secondo)`);
  if (q?.imu?.lost_s > 5 && q.imu.lost_s > mov / 10 * 0.02) bad(1, $t`sensori fermi per ${Math.round(q.imu.lost_s)} s`);
  if (q?.gps?.acc50 > 15) bad(1, $t`GPS poco preciso (±${Math.round(q.gps.acc50)} m)`);
  if (blind > mov * 0.15) bad(1, $t`senza GPS per ${Math.round(blind / mov * 100)}% del giro`);
  const yl = q?.yaw_lean; if (yl?.votes >= 10 && yl.agree < yl.votes * 0.7) bad(1, $t('il giroscopio non conferma sempre la piega'));
  if (meas < mov * 0.8) why.push($t`misurata nel ${Math.round(meas / mov * 100)}% del giro`);
  const level = pts >= 2 ? 'low' : pts ? 'mid' : 'good';
  return { level, err: level === 'good' ? 3 : level === 'mid' ? 5 : 8, why, agree };
}
