// Una curva, fase per fase: come si arriva, come si scende in piega, la percorrenza, l'uscita. Puro: niente pagina, niente rete, niente
// parole (quelle stanno in js/coach-say.js). Lo usa il coach (js/coach.js).
//
// Su strada una curva vera non ha una «corda»: la moto scende in un secondo o due, resta piegata per 3-10 s con la piega che ondeggia di
// qualche grado, e risale (113 curve degli otto giri veri, dic. 2026). Il punto di massima piega cade a caso lungo quel tratto: misurare
// da lì quando si riapre il gas dà zero oppure sette secondi, a caso anche quello. Perciò si ragiona a fasi:
//   discesa     fino a quando la moto arriva all'80% della piega che poi tiene
//   percorrenza da lì all'ultima volta che ci sta
//   uscita      da quando si rialza
// Con «piega tenuta» (top) si intende il 70° percentile della piega nella curva: non un picco, che pesca l'errore di misura.
const G = 9.81;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// media mobile centrata su una finestra di tempo (ms), con le somme progressive: costa uguale per ogni finestra
export function smooth(S, get, ms) {
  const n = S.length, P = new Float64Array(n + 1), out = new Float64Array(n);
  for (let i = 0; i < n; i++) P[i + 1] = P[i] + (get(S[i], i) || 0);
  for (let i = 0, a = 0, b = 0; i < n; i++) {
    while (S[a].t < S[i].t - ms / 2) a++;
    while (b < n - 1 && S[b + 1].t <= S[i].t + ms / 2) b++;
    out[i] = (P[b + 1] - P[a]) / (b - a + 1);
  }
  return out;
}

// Quanto si accelera o si rallenta, in G. L'accelerometro è pronto ma sbaglia in salita, in discesa e quando la moto beccheggia (sui giri
// veri −0,015 G di media, ±0,05); la velocità rifinita è lenta ma giusta. Si prende l'uno per i cambi rapidi e l'altra per il resto.
export function drive(S) {
  const n = S.length, fast = smooth(S, p => p.gy, 500), slow = smooth(S, p => p.gy, 4000), out = new Float64Array(n);
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    while (S[a].t < S[i].t - 2000) a++;
    while (b < n - 1 && S[b + 1].t <= S[i].t + 2000) b++;
    const dt = (S[b].t - S[a].t) / 1000;
    // senza GPS, o a cavallo di un'interruzione, la velocità non dice niente: resta l'errore medio visto sui giri
    const off = dt > 2 && dt < 5 && !S[i].ng ? clamp(slow[i] - (S[b].s - S[a].s) / 3.6 / dt / G, -0.15, 0.15) : -0.015;
    out[i] = fast[i] - off;
  }
  return out;
}

// Le letture lisciate che servono a tutte le curve di un giro: si fanno una volta
export const prep = S => ({ S, l: smooth(S, p => p.l, 500), slowL: smooth(S, p => p.l, 800), g: drive(S) });

const SHUT = -0.05, OPEN = 0.05;                 // sotto si rallenta, sopra si accelera: in mezzo il gas è costante (l'errore a 0,5 s è 0,03)
const near = (S, i, ms) => { const t = S[i].t + ms; if (ms < 0) while (i > 0 && S[i - 1].t >= t) i--; else while (i < S.length - 1 && S[i + 1].t <= t) i++; return i; };

// Saliscendi della piega durante la percorrenza: la moto si rialza e poi torna giù. Il più ampio, in gradi
function dip(x, a, b) {
  let peak = x(a), low = null, best = 0;
  for (let i = a; i <= b; i++) {
    const v = x(i);
    if (low == null) { if (v > peak) peak = v; else low = v; } else {
      low = Math.min(low, v); best = Math.max(best, Math.min(peak - low, v - low));
      if (v >= peak) { peak = v; low = null; }
    }
  }
  return best;
}

// c: una curva di curves() (js/track.js); prev: quella prima (o null). Restituisce null se i dati non bastano.
//   top piega tenuta (°) · sec durata della percorrenza · v0 vMin v1 velocità all'inizio della discesa, minima, un secondo dopo l'uscita
//   roll rapidità con cui scende (°/s) · flip rapidità del cambio di piega, se arriva da una curva opposta (°/s)
//   slow { g, sec, drop, mean, lean, hot, rel, trail } come rallenta prima: picco e media in G, secondi, km/h persi, piega quando smette di
//        rallentare sul serio (0,15 G), piega con ancora 0,3 G, secondi per rilasciare, sta ancora rallentando mentre scende
//   again G di un secondo rallentamento a moto già piegata · dip di quanti gradi la rialza e la ributta giù
//   shut, open quota della percorrenza a gas chiuso e in accelerazione · lead secondi fra gas aperto e moto che si rialza (+ prima) ·
//   push G media nei due secondi d'uscita
export function phases(P, c, prev = null) {
  const { S, l, slowL, g } = P, dir = c.dir, L = i => dir * l[i], n = S.length;
  let blind = 0, seen = 0;
  for (let i = c.i0; i <= c.i1; i++) { if (i > c.i0 && S[i].t - S[i - 1].t > 1500) return null; if (S[i].ng) blind++; if (S[i].k != null) seen++; }
  const len = c.i1 - c.i0 + 1; if (len < 12 || blind > len * 0.2 || !seen) return null;
  const all = []; for (let i = c.i0; i <= c.i1; i++) all.push(L(i)); all.sort((x, y) => x - y);
  const top = all[Math.floor(all.length * 0.7)]; if (top < 8) return null;
  let a = c.i0; while (a < c.i1 && L(a) < 0.8 * top) a++;
  let b = c.i1; while (b > a && L(b) < 0.8 * top) b--;
  const sec = (S[b].t - S[a].t) / 1000;

  // discesa: dal 20 all'80% della piega tenuta
  let j = a; const first = near(S, a, -4000); while (j > first && L(j) > 0.2 * top) j--;
  const down = (S[a].t - S[j].t) / 1000, roll = L(j) <= 0.2 * top && down > 0.15 && S[a].t - S[j].t < 4000 ? 0.6 * top / down : null;
  // cambio di piega: dall'ultimo 60% di una curva dall'altra parte al 60% di questa
  let flip = null;
  if (prev && prev.dir !== dir && S[c.i0].t - S[prev.i1].t < 1500) {
    let q = a; while (q > c.i0 && L(q - 1) >= 0.6 * top) q--;
    let p = c.i0; const was = near(S, c.i0, -4000), peak = -Math.min(...Array.from({ length: c.i0 - was + 1 }, (_, i) => L(was + i)));
    while (p > was && -L(p) < 0.6 * peak) p--;
    const dt = (S[q].t - S[p].t) / 1000; if (peak > 10 && dt > 0.2 && dt < 4) flip = 0.6 * (peak + top) / dt;
  }

  // come arriva: il rallentamento più forte fra 6 s prima e la fine della discesa, seguito finché dura
  const from = near(S, c.i0, -6000), till = near(S, a, 400); let k = from; for (let i = from; i <= till; i++) if (g[i] < g[k]) k = i;
  let slow = null;
  if (g[k] < -0.1) {
    let x = k, y = k; while (x > 0 && g[x - 1] < SHUT && S[k].t - S[x].t < 12000 && S[x].t - S[x - 1].t < 1500) x--; while (y < b && g[y + 1] < SHUT) y++;
    const drop = S[x].s - S[y].s, time = (S[y].t - S[x].t) / 1000, peak = -g[k];
    let h = k; while (h < y && g[h + 1] <= -0.3) h++; let e = k; while (e < y && g[e + 1] <= -0.15) e++; let r = k; while (r < y && g[r + 1] <= 0.8 * g[k]) r++;
    if (drop >= 4 && time > 0.4) slow = { g: peak, sec: time, drop, mean: drop / 3.6 / time / G, lean: Math.max(0, L(e)), hot: peak >= 0.3 ? Math.max(0, L(h)) : 0, rel: (S[y].t - S[r].t) / 1000, trail: S[y].t > S[j].t + 300, y };
  }
  // un altro rallentamento quando la moto è già giù: solo se fra i due il gas si era fermato
  let again = 0, run = 0; { let i = near(S, a, 500); if (slow) i = Math.max(i, slow.y + 2); for (; i <= b; i++) { if (g[i] < -0.15) { run += S[i].t - S[i - 1].t; if (run >= 250) again = Math.max(again, -g[i]); } else run = 0; } }

  // percorrenza: gas, e quanto sta ferma la moto
  let T = 0, shut = 0, open = 0, vMin = Infinity, vi = a;
  for (let i = c.i0; i <= c.i1; i++) if (S[i].s < vMin) { vMin = S[i].s; vi = i; }
  for (let i = a + 1; i <= b; i++) { const dt = S[i].t - S[i - 1].t; T += dt; if (g[i] < SHUT) shut += dt; else if (g[i] > OPEN) open += dt; }
  const fix = sec >= 1.5 ? dip(i => dir * slowL[i], a, b) : 0;

  // uscita: da quando il gas resta aperto fino a dopo che la moto si è rialzata
  const e1 = near(S, b, 2000); let o = null, s = near(S, b, 600);
  if (g[s] > 0.03) { while (s > a && (g[s - 1] > 0.02 || g[Math.max(a, s - 3)] > 0.05)) s--; let mx = 0; for (let i = s; i <= e1; i++) mx = Math.max(mx, g[i]); if (mx > 0.07) o = s; }
  if (o == null) { let r0 = -1; for (let i = b; i <= e1; i++) { if (g[i] > OPEN) { if (r0 < 0) r0 = i; if (S[i].t - S[r0].t >= 300) { o = r0; break; } } else r0 = -1; } }
  let push = 0, m = 0; for (let i = b; i <= e1; i++) { push += g[i]; m++; }
  return {
    dir, top, sec, a, b, v0: S[j].s, vMin, v1: S[near(S, c.i1, 1000)].s, late: (S[vi].t - S[a].t) / 1000, roll, flip, slow: slow && (({ y, ...q }) => q)(slow), again, dip: fix,
    shut: T ? shut / T : 0, open: T ? open / T : 0, lead: o == null ? null : (S[b].t - S[o].t) / 1000, push: m ? push / m : 0, n,
  };
}
