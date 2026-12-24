// Il coach: che cosa fai bene, che cosa ti limita, che cosa allenare. Tutto calcolato dalle curve, sul telefono, anche senza rete. Niente AI:
// gli stessi dati danno sempre lo stesso consiglio, e di ogni consiglio si può vedere da dove viene. Puro: le parole sono in js/coach-say.js.
//
// Come ragiona
// 1. Ogni curva si divide in fasi (js/phases.js) e si giudicano solo le curve impegnate: su strada una curva fatta piano non è un errore.
// 2. Ogni abilità (SKILLS) ha un indicatore solo, sempre quello: si può seguire da un giro all'altro.
// 3. Un fatto non è un'abitudine. Tre curve corrette su dieci possono essere un caso: prima di dire «lo fai spesso» si calcola quanto è
//    probabile che sia vero, contando quante curve ci sono. Sotto l'80% si dice che non si sa.
// 4. Una cosa alla volta: un esercizio con un obiettivo vicino, scelto su questo giro e sugli ultimi insieme, che resta finché non è
//    raggiunto. Prima le basi (arrivare giusti, linea, gas), poi il freno portato in piega.
// Le soglie vengono da due parti: l'errore di misura (docs/SENSORI.md) e otto giri veri di due piloti (dic. 2026). Da rivedere coi prossimi.
import { curves } from './track.js';
import { rideScore } from './score.js';
import { prep, phases } from './phases.js';

export const COACH_V = 1;                 // cambia se cambiano i conti: gli appunti salvati nei giri si rifanno
// Le prove (meno di 1 km o di 2 minuti in movimento) non sono giri: non contano né per il coach né per i massimi
export const realRide = r => r.distance_m >= 1000 && (r.moving_s || 0) >= 120;

// of(p): il fatto visto in una curva (0 o 1 se rate, un numero altrimenti; null = lì non si può dire). up: più è alto meglio è. good e bad:
// da dove è un punto forte e da dove un limite. min: curve sotto cui non si giudica. w: quanto pesa. margin: non è un difetto, è strada da
// guadagnare. after: si allena solo se queste sono a posto.
export const SKILLS = {
  correzione: { of: p => (p.again >= 0.15 ? 1 : 0), rate: true, good: 0.1, bad: 0.2, min: 8, w: 1 },
  linea: { of: p => (p.sec < 1.5 ? null : p.dip > 5 ? 1 : 0), rate: true, good: 0.12, bad: 0.25, min: 8, w: 0.9 },
  freno: { of: p => (p.slow && p.slow.g >= 0.3 ? (p.slow.hot > 18 ? 1 : 0) : null), rate: true, good: 0.1, bad: 0.2, min: 6, w: 0.9 },
  gas: { of: p => (p.sec < 1 ? null : p.shut), up: false, good: 0.15, bad: 0.3, min: 8, w: 0.85, sd: 0.15 },
  uscita: { of: p => (p.lead == null ? null : p.lead > 0 ? 1 : 0), rate: true, up: true, good: 0.65, bad: 0.45, min: 6, w: 0.75 },
  frenata: { of: p => (p.slow && p.slow.drop >= 12 ? p.slow.g : null), up: true, good: 0.33, bad: 0.28, min: 6, w: 0.6, sd: 0.06, margin: true },
  rilascio: { of: p => (p.slow && p.slow.g >= 0.3 && p.slow.drop >= 8 ? (p.slow.lean >= 5 ? 1 : 0) : null), rate: true, up: true, good: 0.5, bad: 0.25, min: 6, w: 0.4, margin: true, after: ['correzione', 'linea', 'freno', 'frenata'] },
};
export const ORDER = Object.keys(SKILLS);
// Altre misure che si seguono nel tempo e si confrontano fra destra e sinistra, senza dire che un valore è giusto o sbagliato
const FACTS = { voto: (p, q) => q ?? null, piega: p => p.top, discesa: p => p.roll, esse: p => p.flip };

// ------------------------------------------------------------------ statistica, quella che serve
const sum = a => a.reduce((x, y) => x + y, 0), r3 = v => Math.round(v * 1000) / 1000;
export const cell = a => { const n = a.length; if (!n) return null; const m = sum(a) / n; return [n, r3(m), r3(Math.sqrt(sum(a.map(x => (x - m) ** 2)) / Math.max(1, n - 1)))]; };
// più gruppi [n, media, deviazione] in uno, col loro peso
export function join(cells, w = []) {
  const C = cells.map((c, i) => c && [c[0] * (w[i] ?? 1), c[1], c[2]]).filter(Boolean), n = sum(C.map(c => c[0])); if (!n) return null;
  const m = sum(C.map(c => c[0] * c[1])) / n; return [n, m, Math.sqrt(sum(C.map(c => c[0] * (c[2] ** 2 + (c[1] - m) ** 2))) / n)];
}
const phi = z => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - d : d; };
// probabilità che la quota vera stia sopra thr, viste k curve su n (a priori di Jeffreys: con poche curve resta larga)
export function rateAbove(k, n, thr) {
  let hi = 0, all = 0; const N = 240;
  for (let i = 0; i < N; i++) { const a = (i + 0.5) / N * Math.PI / 2, s = Math.sin(a), w = Math.exp(2 * k * Math.log(s) + 2 * (n - k) * Math.log(Math.cos(a))); all += w; if (s * s > thr) hi += w; }
  return hi / all;
}
const errOf = (sd, n) => sd / Math.sqrt(n) * Math.sqrt((n + 1) / Math.max(1, n - 1));
const above = (k, [n, m, sd], thr) => (k.rate ? rateAbove(m * n, n, thr) : n < 2 ? 0.5 : phi((m - thr) / Math.max(1e-6, errOf(Math.max(sd, k.sd || 0), n))));
// margine al 90%: per le quote quello di Wilson
function range(k, [n, m, sd]) {
  if (!k.rate) { const e = 1.65 * errOf(Math.max(sd, k.sd || 0), Math.max(2, n)); return [Math.max(0, m - e), m + e]; }
  const z = 1.65, c = (m + z * z / 2 / n) / (1 + z * z / n), h = z / (1 + z * z / n) * Math.sqrt(m * (1 - m) / n + z * z / 4 / n / n); return [Math.max(0, c - h), Math.min(1, c + h)];
}
export const SURE = 0.8;
// Il giudizio su un'abilità. state: 'good' punto forte, 'bad' limite, 'mid' né l'uno né l'altro (o non è chiaro), 'few' poche curve
export function judge(key, c) {
  const k = SKILLS[key]; if (!c || c[0] < k.min) return { key, state: 'few', n: c ? c[0] : 0, v: c ? c[1] : null, pBad: 0, pGood: 0 };
  const pBad = k.up ? 1 - above(k, c, k.bad) : above(k, c, k.bad), pGood = k.up ? above(k, c, k.good) : 1 - above(k, c, k.good), [lo, hi] = range(k, c);
  return { key, state: pBad >= SURE ? 'bad' : pGood >= SURE ? 'good' : 'mid', n: c[0], v: c[1], lo, hi, pBad, pGood };
}

// ------------------------------------------------------------------ gli appunti di un giro
const quant = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : 0; };
// Le curve impegnate: piega almeno poco più di metà di quella che il pilota usa quando spinge, non a passo d'uomo, tenute un attimo
export function hard(list) {
  const top = quant(list.filter(Boolean).map(p => p.top), 0.9);
  return list.map(p => !!p && p.top >= Math.max(13, 0.55 * top) && p.vMin >= 25 && p.sec >= 0.6);
}
// Tutto ciò che il coach guarda in un giro, curva per curva: { list: fasi (o null), use: [bool], n, sc }
export function study(samples, cv = curves(samples), sc = rideScore(samples, cv)) {
  const P = prep(samples), list = cv.map((c, i) => phases(P, c, cv[i - 1])), use = hard(list);
  return { cv, list, use, n: use.filter(Boolean).length, sc, vote: list.map((p, i) => sc.list[i]?.score ?? null) };
}
// Gli appunti da salvare col giro (tabella ride_coach): per ogni misura [curve, media, deviazione] a sinistra e a destra. Bastano a
// confrontare giri e a scegliere l'esercizio senza rileggere le tracce. null se non c'è niente da dire (niente sensori, niente curve)
export function notes(samples, cv, sc) {
  const s = study(samples, cv, sc), m = {}; if (s.n < 3) return null;
  const add = (key, of) => { const v = [-1, 1].map(d => cell(s.list.map((p, i) => (s.use[i] && p.dir === d ? of(p, s.vote[i]) : null)).filter(x => x != null))); if (v[0] || v[1]) m[key] = v; };
  for (const k of ORDER) add(k, SKILLS[k].of); for (const k in FACTS) add(k, FACTS[k]);
  return { v: COACH_V, n: s.n, m };
}
// Quello che si salva: anche «niente da dire» è una risposta, se no il giro si rileggerebbe ogni volta
export const coachNotes = samples => { try { return notes(samples) || { v: COACH_V, n: 0 }; } catch (e) { console.warn('coach', e); return { v: COACH_V, n: 0 }; } };
const both = (x, key) => (x?.m?.[key] ? join(x.m[key]) : null);

// ------------------------------------------------------------------ l'esercizio, un giro dopo l'altro
const OLD = 0.75, MEMORY = 6;             // ogni giro indietro pesa tre quarti di quello dopo; oltre sei non conta più
const pool = (L, key, w = L.map((_, i) => OLD ** (L.length - 1 - i))) => join(L.map(x => both(x, key)), w);
const round5 = v => Math.round(v * 20) / 20;
// Un obiettivo che si raggiunge in qualche giro, non la perfezione: un terzo in meno del difetto, o fino a dove diventa un punto forte
export function goalOf(key, v) {
  const k = SKILLS[key]; if (key === 'frenata') return Math.min(k.good, Math.max(0.3, round5(v + 0.05)));
  return k.up ? Math.min(k.good, round5(v + 0.15)) : Math.max(k.good, round5(v * 0.65));
}
function pick(L, rest, i) {
  const J = Object.fromEntries(ORDER.map(k => [k, judge(k, pool(L, k))])), here = L[L.length - 1], sev = k => { const s = SKILLS[k], j = J[k]; return j.v == null ? 0 : s.w * j.pBad * Math.min(2, Math.max(0, (s.up ? s.good - j.v : j.v - s.good) / Math.abs(s.bad - s.good))); };
  // un'abilità appena messa a posto riposa qualche giro, a meno che oggi non sia tornata un limite, e netto
  const back = k => rest.get(k)?.done && judge(k, both(here, k)).state === 'bad', tired = k => i < (rest.get(k)?.to ?? -1) && !back(k);
  const ready = k => J[k].state !== 'few' && !tired(k) && (SKILLS[k].after || []).every(q => J[q].state !== 'bad');
  const top = (margin, p) => ORDER.filter(k => ready(k) && !!SKILLS[k].margin === margin && J[k].pBad >= p).sort((a, b) => sev(b) - sev(a))[0];
  // prima un difetto tornato, poi uno sicuro, poi la strada da guadagnare, poi ciò che è solo probabile
  const key = ORDER.find(k => ready(k) && back(k)) || top(false, 0.7) || top(true, 0.5) || top(false, 0.4) || top(true, 0.3); if (!key) return null;
  const v = back(key) ? both(here, key)[1] : J[key].v;
  return { key, v, n: J[key].n, goal: goalOf(key, v), sure: J[key].pBad >= 0.7 || !!back(key), back: !!back(key) };
}
// L: gli appunti dei giri veri, dal più vecchio. Restituisce l'esercizio in corso e come sono andati quelli di prima:
//   now   { key, from (indice del giro che l'ha scelto), base, goal, way (quale esercizio dei suoi), track: [{ i, v, n, lo, hi }], sure, back (era a posto ed è tornata) } o null
//   log   [{ …come now, to, how: 'done' riuscito | 'left' messo da parte | 'later' c'era qualcosa di più importante }]
//   last  che cosa ha detto l'ultimo giro dell'esercizio che c'era: how 'done', 'better', 'same', 'worse', 'few' (poche curve)
// Un esercizio finisce quando l'obiettivo è raggiunto con buona probabilità sugli ultimi due giri: uno solo può essere la strada, o il
// traffico. Dopo quattro giri senza miglioramento si cambia il modo di allenarlo; dopo otto si passa ad altro e ci si torna più avanti.
export function program(L) {
  let now = null, last = null; const log = [], rest = new Map();
  const choose = (i, r) => { const f = pick(L.slice(Math.max(0, i - MEMORY + 1), i + 1), r, i); return f && { key: f.key, from: i, base: f.v, goal: f.goal, n: f.n, way: log.filter(q => q.key === f.key).length, track: [], sure: f.sure, back: f.back }; };
  L.forEach((x, i) => {
    last = null;
    if (now) {
      const k = SKILLS[now.key], c = both(x, now.key), P = (cc, thr) => (k.up ? above(k, cc, thr) : 1 - above(k, cc, thr));
      if (c && c[0] >= 4) {
        const [lo, hi] = range(k, c), two = pool([...now.track.map(t => t.i), i].slice(-2).map(j => L[j]), now.key, [1, 1]);
        now.track.push({ i, v: c[1], n: c[0], lo, hi });
        // meglio o peggio: solo se ha fatto almeno un terzo della strada verso l'obiettivo, o altrettanto all'indietro
        const n = now.track.length, step = (now.goal - now.base) / 3, better = P(two, now.base + step), worse = 1 - P(two, now.base - step), was = n > 1 && both(L[now.track[n - 2].i], now.key);
        const done = was && P(two, now.goal) >= SURE && P(c, now.goal) >= 0.5 && P(was, now.goal) >= 0.5;
        last = { key: now.key, base: now.base, goal: now.goal, v: c[1], n: c[0], lo, hi, how: done ? 'done' : better >= SURE ? 'better' : worse >= SURE ? 'worse' : 'same', track: now.track };
        if (done) { log.push({ ...now, to: i, how: 'done' }); rest.set(now.key, { to: i + 3, done: true }); now = null; }
        else if (n % 4 === 0 && better < SURE) {
          // otto giri senza venirne a capo: si passa ad altro, se c'è altro; se no si resta qui, allenandolo in un altro modo
          const try_ = new Map(rest).set(now.key, { to: i + 5 }), f = n >= 8 && choose(i, try_);
          if (f) { log.push({ ...now, to: i, how: 'left' }); rest.set(now.key, { to: i + 5 }); now = f; } else now.way++;
        }
      } else last = { key: now.key, base: now.base, goal: now.goal, v: null, n: c ? c[0] : 0, how: 'few', track: now.track };
    }
    // si sta guadagnando strada su qualcosa in più, e intanto una base è diventata un limite: prima quella
    if (now && x && SKILLS[now.key].margin && ORDER.some(k => !SKILLS[k].margin && judge(k, pool(L.slice(Math.max(0, i - MEMORY + 1), i + 1), k)).state === 'bad')) { log.push({ ...now, to: i, how: 'later' }); now = null; }
    if (!now && x) now = choose(i, rest);
  });
  return { now, log, last };
}

// ------------------------------------------------------------------ destra e sinistra, dentro il giro, tipi di curva
// Differenze che contano: più grandi dell'errore di misura (min) e troppo nette per essere un caso (z). fix: errore che da un lato all'altro
// resta uguale per tutto il giro (la piega sbaglia di mezzo grado se il supporto è storto), quindi non cala con più curve
const SIDES = { voto: { min: 0.8 }, gas: { min: 0.12 }, linea: { min: 0.2 }, uscita: { min: 0.25 }, discesa: { min: 3 }, piega: { min: 2.5, fix: 0.8 } }, Z = 2.4;
export function sides(L) {
  const w = L.map((_, i) => OLD ** (L.length - 1 - i)), out = [];
  for (const [key, { min, fix = 0 }] of Object.entries(SIDES)) {
    const [l, r] = [0, 1].map(s => join(L.map(x => x?.m?.[key]?.[s]), w)); if (!l || !r || l[0] < 6 || r[0] < 6) continue;
    const d = r[1] - l[1], se = Math.hypot(errOf(l[2], l[0]), errOf(r[2], r[0]), fix / Math.sqrt(L.length));
    if (Math.abs(d) >= min && Math.abs(d) >= Z * se) out.push({ key, l: l[1], r: r[1], d, z: Math.abs(d) / se });
  }
  return out.sort((a, b) => b.z - a.z);
}
// Che cosa è cambiato fra i giri di prima e gli ultimi (metà e metà, almeno due per parte)
export function changes(L) {
  const h = L.length >> 1; if (h < 2) return []; const A = L.slice(0, L.length - h), B = L.slice(-h), out = [];
  for (const key of [...ORDER, 'voto', 'discesa', 'esse']) {
    const a = pool(A, key, A.map(() => 1)), b = pool(B, key, B.map(() => 1)); if (!a || !b || a[0] < 10 || b[0] < 10) continue;
    const k = SKILLS[key] || { up: true }; if (k.good != null && [a, b].every(c => (k.up ? c[1] >= k.good : c[1] <= k.good))) continue;   // da punto forte a punto forte: non è una notizia
    const sd = c => Math.max(k.rate ? Math.sqrt(Math.max(0.02, c[1] * (1 - c[1]))) : c[2], k.sd || 0), z = (b[1] - a[1]) / Math.hypot(errOf(sd(a), a[0]), errOf(sd(b), b[0]));
    if (Math.abs(z) >= 2) out.push({ key, from: a[1], to: b[1], z, good: (z > 0) === !!k.up });
  }
  return out.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
}
// Dentro il giro: i primi dieci minuti contro il resto, e l'ultimo quarto contro ciò che sta in mezzo. Solo sul voto, che non dipende da
// quanto la strada fa piegare
export function rhythm(samples, s) {
  const t0 = samples[0].t, end = samples[samples.length - 1].t, at = s.cv.map(c => (samples[c.i0].t - t0) / 60000), min = (end - t0) / 60000; if (min < 25) return null;
  const V = f => cell(s.vote.filter((v, i) => v != null && s.use[i] && f(at[i]))), cmp = (a, b) => { if (!a || !b || a[0] < 6 || b[0] < 6) return null; const d = b[1] - a[1], z = d / Math.hypot(errOf(a[2], a[0]), errOf(b[2], b[0])); return Math.abs(z) >= 2 && Math.abs(d) >= 0.5 ? { a: a[1], b: b[1], d } : null; };
  const cold = cmp(V(t => t < 10), V(t => t >= 10)), tired = cmp(V(t => t >= 10 && t < min * 0.75), V(t => t >= min * 0.75));
  return cold && cold.d > 0 ? { k: 'cold', ...cold } : tired && tired.d < 0 ? { k: 'tired', ...tired } : null;
}
// Curve lente, medie, veloci: quante, che piega, che voto, quanto gas chiuso. Una riga solo se ce ne sono almeno tre
export const KINDS = [['slow', 0, 35], ['mid', 35, 60], ['fast', 60, 999]];
export function kinds(s) {
  return KINDS.map(([k, a, b]) => {
    const I = s.list.map((p, i) => i).filter(i => s.use[i] && s.list[i].vMin >= a && s.list[i].vMin < b), avg = f => { const v = I.map(f).filter(x => x != null); return v.length ? sum(v) / v.length : null; };
    return { k, n: I.length, vote: avg(i => s.vote[i]), top: avg(i => s.list[i].top), roll: avg(i => s.list[i].roll), shut: avg(i => s.list[i].shut) };
  }).filter(q => q.n >= 3);
}

// ------------------------------------------------------------------ un giro, tutto insieme
// past: gli appunti dei giri veri prima di questo, dal più vecchio. Le curve si nominano col loro indice in cv
export function rideCoach(samples, cv, sc, past = []) {
  const s = study(samples, cv, sc), mine = notes(samples, cv, sc); if (!mine) return { n: s.n, all: s.list.filter(Boolean).length, parts: [] };
  const P = program([...past, mine]), before = past.slice(-MEMORY + 1);
  const parts = ORDER.map(key => {
    const k = SKILLS[key], c = both(mine, key), here = judge(key, c), usual = judge(key, pool([...before, mine], key)), was = before.length ? pool(before, key) : null, val = s.list.map((p, i) => (s.use[i] ? k.of(p) : null)), [l, r] = mine.m[key] || [];
    // le curve da andare a vedere: dove è successo di più e dove è venuta meglio
    const how = { correzione: p => p.again, linea: p => p.dip, freno: p => p.slow.hot, gas: p => p.shut * p.sec, uscita: p => -p.lead, frenata: p => -p.slow.mean * Math.sqrt(p.slow.drop), rilascio: p => -p.slow.lean }[key];
    const I = val.map((v, i) => i).filter(i => val[i] != null).sort((x, y) => how(s.list[y]) - how(s.list[x])), fault = i => (k.rate ? val[i] === (k.up ? 0 : 1) : k.up ? val[i] < k.good : val[i] > k.good);
    const good = I.filter(i => !fault(i)).sort((x, y) => (s.vote[y] ?? 0) - (s.vote[x] ?? 0) || s.list[y].top - s.list[x].top);
    // v, n, here: questo giro; state, usual: questo e gli ultimi cinque insieme (la strada di un giro solo inganna)
    return { key, v: c ? c[1] : null, n: c ? c[0] : 0, lo: here.lo, hi: here.hi, here: here.state, state: usual.state, usual: usual.v, l: l && l[0] >= 3 ? l[1] : null, r: r && r[0] >= 3 ? r[1] : null, was: was && was[0] >= k.min ? was[1] : null, bad: I.filter(fault).slice(0, 3), best: good.slice(0, 2), faults: I.filter(fault).length };
  });
  return { n: s.n, all: s.list.filter(Boolean).length, parts, now: P.now, last: P.last, log: P.log, rides: past.length + 1, sides: sides([mine]), usualSides: sides([...before, mine]), rhythm: rhythm(samples, s), kinds: kinds(s), study: s, notes: mine };
}
