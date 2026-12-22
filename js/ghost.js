// Fantasma: il confronto dal vivo con i propri giri già fatti sulla stessa strada.
// Modulo puro (niente DOM né rete): riceve i campioni del registratore e dice, istante per istante,
// il distacco dal giro di riferimento, che piega aveva lì, la prossima curva e com'è andata l'ultima.
//
// - Il tempo è quello IN MARCIA (sopra 5 km/h) per tutti e due: un semaforo rosso non è un ritardo.
// - Il distacco parte da zero dove la strada diventa la stessa. Oltre 30 s (coda, traffico) non dice più
//   niente di come si guida: si riparte alla pari. Il totale resta per il riepilogo di fine giro.
//   Un ritardo fisso del GPS dal vivo quindi non conta: c'è anche nel punto di partenza.
// - Tra più giri che passano da lì si corre contro il più veloce nei chilometri che vengono.
import { cumulative, curves, HOLD_MS } from './track.js';

const RAD = Math.PI / 180, STEP = 10;
const MOVING = 5;            // km/h: sotto, il cronometro è fermo
const NEAR_IN = 20;          // m: distanza dalla strada del riferimento per agganciarsi…
const NEAR_OUT = 35;         // …e per restare agganciati (GPS peggiore, altra corsia, galleria)
const LOST_MS = 5000;        // fuori strada da così tanto: tratto finito
const AHEAD_M = 3000;        // chilometri davanti su cui si sceglie il giro più veloce
const NEXT_S = 9;            // la prossima curva si annuncia da questi secondi prima
const RESET_S = 30;          // oltre questo distacco (traffico) si riparte alla pari
const RESULT_MS = 5000;      // per quanto resta l'esito dell'ultima curva

const angDiff = (a, b) => { let d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

// Giro di riferimento pronto per la ricerca: punti ogni 10 m con direzione e tempo in marcia, curve.
export function ghostRef({ id, title = '', started_at = null, samples }) {
  const n = samples.length, cum = cumulative(samples), la0 = samples[0].la, lo0 = samples[0].lo;
  const kx = 111320 * Math.cos(la0 * RAD), ky = 111320;
  const tm = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const a = samples[i - 1], b = samples[i], dt = b.t - a.t;
    tm[i] = tm[i - 1] + ((a.s + b.s) / 2 >= MOVING || dt >= 5000 ? dt : 0);
  }
  const P = [];
  for (let d = 0, k = 0; d <= cum[n - 1]; d += STEP) {
    while (k < n - 2 && cum[k + 1] < d) k++;
    const a = samples[k], b = samples[k + 1], seg = cum[k + 1] - cum[k], f = seg > 0 ? Math.max(0, Math.min(1, (d - cum[k]) / seg)) : 0;
    P.push({
      x: (a.lo + (b.lo - a.lo) * f - lo0) * kx, y: (a.la + (b.la - a.la) * f - la0) * ky, d,
      t: tm[k] + (tm[k + 1] - tm[k]) * f, l: a.l + (b.l - a.l) * f, s: a.s + (b.s - a.s) * f,
      gap: b.t - a.t >= 5000, h: 0,
    });
  }
  P.forEach((p, q) => {
    const a = P[Math.max(0, q - 2)], b = P[Math.min(P.length - 1, q + 2)];
    p.h = (Math.atan2(b.x - a.x, b.y - a.y) / RAD + 360) % 360;
  });
  const grid = new Map(), C = 25;
  P.forEach((p, j) => {
    if (p.gap) return;
    const k = Math.floor(p.x / C) + ',' + Math.floor(p.y / C);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(j);
  });
  const cv = curves(samples).map((c, k) => ({ k, dir: c.dir, lean: c.lean, vMin: c.vMin, d0: cum[c.i0], d1: cum[c.i1], da: cum[c.apex] }));
  return {
    id, title, started_at, P, cv,
    xy: (la, lo) => [(lo - lo0) * kx, (la - la0) * ky],
    ll: (x, y) => [la0 + y / ky, lo0 + x / kx],
    // punto più vicino con direzione simile, dovunque lungo il giro (−1: nessuno)
    find(x, y, h, near = NEAR_IN, from = 0) {
      let best = -1, bd = near;
      const cx = Math.floor(x / C), cy = Math.floor(y / C);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const j of grid.get((cx + dx) + ',' + (cy + dy)) || []) {
        if (j < from) continue;
        const d = Math.hypot(P[j].x - x, P[j].y - y);
        if (d < bd && angDiff(P[j].h, h) < 45) { bd = d; best = j; }
      }
      return best;
    },
  };
}

// valore di un punto del riferimento alla distanza d (m)
function at(ref, d, key) {
  const q = Math.max(0, Math.min(ref.P.length - 1.001, d / STEP)), j = Math.floor(q), f = q - j;
  const a = ref.P[j], b = ref.P[Math.min(ref.P.length - 1, j + 1)];
  return a[key] + (b[key] - a[key]) * f;
}
// distanza a cui il riferimento era al tempo in marcia t
function whereAt(ref, t, j) {
  const P = ref.P;
  while (j > 0 && P[j].t > t) j--;
  while (j < P.length - 2 && P[j + 1].t <= t) j++;
  const a = P[j], b = P[j + 1] || a, w = b.t - a.t;
  return a.d + (w > 0 ? Math.max(0, Math.min(1, (t - a.t) / w)) : 0) * STEP;
}

export class Ghost {
  constructor() {
    this.refs = []; this.cur = null; this.tm = 0; this.last = null; this.base = 0;
    this.trial = new Map();      // agganci in prova: rif → { j, n }
    this.done = [];              // esito di ogni curva confrontata
    this.meters = 0; this.used = new Set(); this.result = null; this.checkT = -1e9;
  }
  // aggiunge riferimenti (già preparati con ghostRef); quelli presenti restano
  add(ref) { if (!this.refs.some(r => r.id === ref.id)) this.refs.push(ref); }

  // Campione dal vivo ({ t, la, lo, s, l }) e direzione (gradi dal nord, null se non nota).
  update(s, heading) {
    const p = this.last;
    this.last = s;
    if (p) {
      const dt = s.t - p.t;
      if (dt <= 0) return this.state(s);
      if (dt >= 5000) this.release();       // pagina ferma: il cronometro non sa più niente
      else if ((p.s + s.s) / 2 >= MOVING) this.tm += dt;
    }
    if (this.cur) this.follow(s, heading);
    if (!this.cur && s.t - this.checkT >= 500) { this.checkT = s.t; this.search(s, heading); }
    return this.state(s);
  }

  // Aggancio: per almeno tre controlli di fila (1,5 s) vicino alla stessa strada, nello stesso verso
  // e andando avanti. Un incrocio o una strada parallela presa di striscio non bastano.
  search(s, heading) {
    if (heading == null || s.s < 10) return;
    const ready = [];
    for (const ref of this.refs) {
      const [x, y] = ref.xy(s.la, s.lo), j = ref.find(x, y, heading), tr = this.trial.get(ref);
      if (j < 0) { this.trial.delete(ref); continue; }
      if (tr && j > tr.j && j - tr.j <= 8) { tr.j = j; tr.n++; if (tr.n >= 3) ready.push({ ref, j }); }
      else if (!tr || j !== tr.j) this.trial.set(ref, { j, n: 1 });
    }
    if (!ready.length) return;
    const { ref, j } = fastest(ready);
    this.trial.clear();
    const [x, y] = ref.xy(s.la, s.lo), d = project(ref, x, y, j)?.d ?? ref.P[j].d;
    this.used.add(ref.id);
    this.cur = { ref, d, dMax: d, j, gj: j, t0: this.tm - at(ref, d, 't'), gap: 0, off: 0, wrong: 0, d0: d, cv: null, nextK: ref.cv.findIndex(c => c.d0 > d + 5) };
    if (this.cur.nextK < 0) this.cur.nextK = ref.cv.length;
  }

  follow(s, heading) {
    const c = this.cur, { ref } = c, [x, y] = ref.xy(s.la, s.lo);
    const hit = project(ref, x, y, c.j);
    const wrong = s.s > 15 && heading != null && hit && angDiff(heading, ref.P[hit.j].h) > 80;
    if (!hit || hit.off > NEAR_OUT || wrong) {
      if (!c.off) c.off = s.t;
      if (s.t - c.off > LOST_MS) this.release();
      return;
    }
    if (ref.P[hit.j].gap || hit.j >= ref.P.length - 2) return this.release();
    c.off = 0; c.j = hit.j;
    // si va solo avanti: il GPS che balla di qualche metro non fa tornare indietro
    if (hit.d > c.dMax) { this.meters += hit.d - c.dMax; c.dMax = hit.d; }
    c.d = c.dMax;
    const raw = (at(ref, c.d, 't') - (this.tm - c.t0)) / 1000;
    c.gap += (raw - c.gap) * 0.12;          // ~0,8 s a 10 campioni al secondo: numero leggibile
    if (Math.abs(c.gap) > RESET_S) {
      // quel che il numero smussato non mostrava ancora resta nel tratto nuovo: il totale torna
      this.base += c.gap; c.t0 -= c.gap * 1000; c.gap = 0;
      c.gj = c.j; this.resetT = s.t;
    }
    this.curve(s, c);
  }

  // Curva del riferimento in corso: si raccolgono piega e velocità di adesso, all'uscita l'esito.
  curve(s, c) {
    const { ref } = c;
    if (!c.cv && c.nextK < ref.cv.length && c.d >= ref.cv[c.nextK].d0 - 5) c.cv = { r: ref.cv[c.nextK], S: [], tot0: this.base + c.gap };
    if (!c.cv) return;
    c.cv.S.push({ t: s.t, l: Math.abs(s.l), s: s.s });
    if (c.d < c.cv.r.d1 + 5) return;
    const { r, S, tot0 } = c.cv;
    c.cv = null; c.nextK++;
    if (S[S.length - 1].t - S[0].t < HOLD_MS) return;
    this.result = { t: s.t, k: r.k, dir: r.dir, lean: held(S), leanRef: r.lean, vMin: Math.min(...S.map(p => p.s)), vMinRef: r.vMin, gain: this.base + c.gap - tot0 };
    this.done.push(this.result);
  }

  // Tratto finito (strada diversa, buco, fine del riferimento): il distacco va nel totale, il
  // prossimo tratto in comune riparte alla pari.
  release() {
    if (this.cur) this.base += this.cur.gap;
    this.cur = null; this.trial.clear();
  }

  state(s) {
    const c = this.cur, res = this.result && s.t - this.result.t < RESULT_MS ? this.result : null;
    if (!c) return { on: false, gap: 0, result: res, meters: this.meters, searching: this.refs.length > 0 };
    const { ref } = c, nx = c.cv ? c.cv.r : ref.cv[c.nextK];
    const inM = nx ? nx.d0 - c.d : Infinity;
    // dove sarebbe adesso l'altro: al suo stesso tempo in marcia
    const gd = whereAt(ref, this.tm - c.t0, c.gj);
    c.gj = Math.min(ref.P.length - 2, Math.floor(gd / STEP));
    return {
      on: true, ref, gap: c.gap, meters: this.meters, result: res, reset: this.resetT != null && s.t - this.resetT < 4000,
      lean: at(ref, c.d, 'l'), speed: at(ref, c.d, 's'),
      next: nx && (c.cv || inM < Math.max(60, s.s / 3.6 * NEXT_S)) ? { dir: nx.dir, lean: nx.lean, vMin: nx.vMin, in: Math.max(0, inM), now: !!c.cv } : null,
      pos: ref.ll(at(ref, gd, 'x'), at(ref, gd, 'y')), heading: ref.P[c.gj].h,
    };
  }

  // Riepilogo a fine giro (null se non si è mai passati da una strada già fatta)
  summary() {
    if (this.meters < 300) return null;
    return { gap: this.base + (this.cur ? this.cur.gap : 0), meters: this.meters, curves: this.done.length,
      faster: this.done.filter(r => r.gain > 0.1).length, refs: [...this.used] };
  }
}

// piega tenuta almeno mezzo secondo, come in tutto il resto dell'app (heldMax in track.js)
function held(S) {
  let best = 0;
  for (let i = 0; i < S.length; i++) {
    let m = S[i].l, k = i;
    while (k < S.length - 1 && S[k].t - S[i].t < HOLD_MS) m = Math.min(m, S[++k].l);
    if (S[k].t - S[i].t >= HOLD_MS && m > best) best = m;
  }
  return best;
}

// Proiezione sulla strada del riferimento attorno al punto j: { d, off, j }. La finestra è corta
// (30 m indietro, 90 avanti): dove la strada passa due volte non si salta al passaggio sbagliato.
function project(ref, x, y, j) {
  const P = ref.P;
  let best = null;
  for (let k = Math.max(0, j - 3); k < Math.min(P.length - 1, j + 9); k++) {
    const a = P[k], b = P[k + 1], ux = b.x - a.x, uy = b.y - a.y, w = ux * ux + uy * uy;
    const f = w > 0 ? Math.max(0, Math.min(1, ((x - a.x) * ux + (y - a.y) * uy) / w)) : 0;
    const off = Math.hypot(a.x + ux * f - x, a.y + uy * f - y);
    if (!best || off < best.off) best = { d: a.d + f * STEP, off, j: k };
  }
  return best;
}

// Tra i giri che passano da qui, il più veloce (tempo in marcia) fino allo stesso punto più avanti:
// il più lontano, entro 3 km, da cui passano tutti gli altri. Chi se ne va prima per la sua strada
// si confronta sul pezzo che resta in comune; a meno di 300 m in comune vince il più recente.
function fastest(list) {
  let best = list[0];
  for (const c of list.slice(1)) {
    const A = best.ref, B = c.ref;
    let v = null;
    for (let m = AHEAD_M; m >= 300 && v == null; m -= 300) {
      const q = A.P[best.j + Math.round(m / STEP)];
      if (!q) continue;
      const [la, lo] = A.ll(q.x, q.y), [x, y] = B.xy(la, lo), jb = B.find(x, y, q.h, NEAR_IN, c.j);
      if (jb < 0 || Math.abs((jb - c.j) * STEP - m) > m * 0.2) continue;
      v = (q.t - A.P[best.j].t) - (B.P[jb].t - B.P[c.j].t);
    }
    if (v != null ? v > 0 : new Date(B.started_at) > new Date(A.started_at)) best = c;
  }
  return best;
}
