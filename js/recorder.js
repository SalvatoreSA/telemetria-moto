// Registrazione: GPS + accelerometro + giroscopio, fusi in campioni a 10 Hz.
//
// Come si misura la piega (quella vera della moto, non una formula)
// - L'accelerometro, fissato alla moto, sente la gravità più l'accelerazione centripeta della
//   curva. Questa "forza" è inclinata rispetto alla verticale di φk = atan(v·ω/g), con v dal GPS
//   e ω (rotazione attorno alla verticale) dal giroscopio. Rispetto all'asse "su" della moto la
//   stessa forza è inclinata di φk − φ, dove φ è la piega vera della moto.
//   Quindi φ = φk − (angolo della forza rispetto alla moto): se il pilota si sporge dentro la
//   curva la moto piega meno di φk e l'accelerometro lo vede; con gomme larghe piega di più.
//   Da fermi φk = 0 e si legge direttamente l'inclinazione della moto.
// - Il giroscopio misura la velocità di rollio: integrandola si seguono i cambi di piega
//   istantanei (nelle esse l'accelerometro sente anche l'oscillazione del telefono, che sta in
//   alto). Un filtro di Kalman (LeanKF) unisce le due misure con pesi presi dal rumore misurato
//   in quel momento, e stima anche la deriva del giroscopio.
// - Se il telefono è stato calibrato un po' storto, sui rettilinei (dove la moto è dritta) si
//   misura l'errore e lo si toglie. A fine giro la piega viene ricalcolata in avanti e
//   all'indietro sull'intera registrazione: niente ritardo e deriva tolta su tutto il giro.
// I segni (destra/sinistra, accelera/frena) vengono imparati da soli confrontando i sensori
// con il GPS, così funziona con qualsiasi telefono (Android e iPhone usano convenzioni
// opposte) e con qualsiasi supporto. Anche l'ordine degli assi del giroscopio si verifica sui
// dati (vedi GyroOrder): i browser non lo danno tutti allo stesso modo.
// - Da fermi e a passo d'uomo la piega non si mostra: col telefono sul manubrio, girando lo
//   sterzo il telefono si inclina (l'asse di sterzo è inclinato all'indietro) e sembrerebbe piega.

import { dist, bearing, move } from './track.js';
import { idb } from './idb.js';
import { $t } from './i18n.js';

const G = 9.81, RAD = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const norm = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const n = norm(a) || 1; return scale(a, 1 / n); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
// coefficiente di un filtro passa-basso con costante di tempo tau (s), indipendente dalla frequenza dei sensori
const lp = (dt, tau) => 1 - Math.exp(-dt / tau);
// iPhone segnala velocità e rotta non valide con -1
const valid = x => x != null && isFinite(x) && x >= 0;

export const CRASH = {
  impactG: 3.5,         // urto: accelerazione totale oltre questa soglia…
  impactMinKmh: 10,     // …mentre si andava almeno a questa velocità
  tipDeg: 60,           // moto (o telefono) a terra: inclinazione rispetto alla calibrazione
  tipMs: 3000,          // per almeno tanto
  stillKmh: 5,          // fermi: sotto questa velocità…
  stillMs: 5000,        // …per almeno tanto
  windowMs: 60000,      // l'urto deve essere avvenuto da meno di così
  keepRidingMs: 8000,   // se dopo l'urto si continua ad andare oltre 15 km/h, era una buca
  quiet: 0.2,           // m/s²: sotto questo tremolio il telefono è immobile (a terra, motore spento)
};

const CAL_KEY = 'piega_cal';
export function loadCalibration() {
  try { return JSON.parse(localStorage.getItem(CAL_KEY)); } catch { return null; }
}
export function saveCalibration(c) { localStorage.setItem(CAL_KEY, JSON.stringify(c)); }

export function motionNeedsPermission() {
  return typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function';
}
export async function requestMotion() {
  if (typeof DeviceMotionEvent === 'undefined') return 'unsupported';
  if (motionNeedsPermission()) {
    try { return (await DeviceMotionEvent.requestPermission()) === 'granted' ? 'granted' : 'denied'; }
    catch { return 'denied'; }
  }
  return 'granted';
}

// Assi della moto nel sistema del telefono, a partire dalla gravità misurata a moto dritta.
export function calibrationFrom(mean, previous) {
  const g0 = norm(mean), up = unit(mean);
  // In avanti: l'asse uscente dal retro del telefono (schermo verso il pilota),
  // proiettato sul piano orizzontale. Se il telefono è sdraiato si usa il lato alto.
  let f = [0, 0, -1];
  f = sub(f, scale(up, dot(f, up)));
  if (norm(f) < 0.35) { f = [0, 1, 0]; f = sub(f, scale(up, dot(f, up))); }
  const fwd = unit(f), lat = unit(cross(up, fwd));
  // i versi imparati valgono finché il telefono è montato allo stesso modo
  const same = previous && previous.up && previous.fwd && dot(previous.up, up) > 0.8 && dot(previous.fwd, fwd) > 0.8;
  let fwdAdj = null;
  if (same && previous.fwdAdj) { const fa = sub(previous.fwdAdj, scale(up, dot(previous.fwdAdj, up))); if (norm(fa) > 0.5) fwdAdj = unit(fa); }
  return { up, fwd, lat, g0, at: Date.now(), signs: same ? previous.signs || null : null, fwdAdj, steer: same ? previous.steer ?? null : null, steerFrom: same ? previous.steerFrom ?? null : null };
}

// Calibrazione: moto dritta e ferma per qualche secondo. Le vibrazioni del motore acceso
// si annullano nella media; conta solo che la direzione della gravità non cambi.
export function calibrate(ms = 3000, onProgress) {
  return new Promise((resolve, reject) => {
    const sums = [[0, 0, 0], [0, 0, 0]], cnt = [0, 0];
    let sq = 0, n = 0, prev = null, gs = [0, 0, 0], gn = 0;
    const start = performance.now();
    let done = false;
    const finish = (err, cal) => {
      if (done) return; done = true;
      window.removeEventListener('devicemotion', h); clearTimeout(to);
      err ? reject(err) : resolve(cal);
    };
    const h = e => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null) return;
      const p = (performance.now() - start) / ms, k = p < 0.5 ? 0 : 1;
      sums[k] = add(sums[k], [a.x, a.y, a.z]); cnt[k]++;
      // deriva del giroscopio a moto ferma (serve ai passi "inclina" e "gira il manubrio")
      const r = e.rotationRate;
      if (r && r.alpha != null) { gs = add(gs, [r.alpha, r.beta, r.gamma]); gn++; }
      // vibrazioni del supporto: differenza tra letture successive (la gravità si annulla)
      if (prev) { sq += norm(sub([a.x, a.y, a.z], prev)) ** 2 / 2; n++; }
      prev = [a.x, a.y, a.z];
      onProgress && onProgress(Math.min(1, p));
      if (p < 1) return;
      if (cnt[0] < 5 || cnt[1] < 5) return finish(new Error($t('Sensori di movimento troppo lenti: riprova.')));
      const m0 = scale(sums[0], 1 / cnt[0]), m1 = scale(sums[1], 1 / cnt[1]);
      const mean = scale(add(sums[0], sums[1]), 1 / (cnt[0] + cnt[1]));
      const g0 = norm(mean);
      if (g0 < 7 || g0 > 12.5) return finish(new Error($t('Lettura dei sensori anomala: riprova.')));
      const drift = Math.acos(clamp(dot(unit(m0), unit(m1)), -1, 1)) / RAD;
      if (drift > 3) return finish(new Error($t('La moto si è mossa durante la calibrazione: tienila ferma e riprova.')));
      const cal = calibrationFrom(mean, loadCalibration());
      cal.vib = n ? Math.round(Math.sqrt(sq / n) * 100) / 100 : null;
      cal.gyro0 = gn ? scale(gs, 1 / gn) : null;
      saveCalibration(cal);
      finish(null, cal);
    };
    window.addEventListener('devicemotion', h);
    const to = setTimeout(() => finish(new Error(cnt[0] + cnt[1] ? $t('Sensori di movimento troppo lenti: riprova.') : $t('Nessun dato dai sensori di movimento.'))), ms + 2500);
  });
}

// Calibrazione da soli, in marcia. Chi parte senza calibrare non perde la piega: in moto la forza che il
// telefono sente (gravità più centripeta) resta allineata alla moto anche in curva, quindi la media
// dell'accelerometro a velocità quasi costante dà l'asse "su", come la calibrazione da fermi. Si guarda un
// secondo alla volta (tra due fix) e bastano NEED secondi buoni. Sui 5 giri veri con diagnostica: di lato
// entro 0,3° (metà dei casi), 2,2° (95%) e 2,9° (massimo) dal valore di tutto il giro, pronta dopo 6-50 s
// di marcia; quel che resta lo toglie l'errore di montaggio (mountOff). Assi e versi si imparano come sempre.
// Lo stesso controllo, con criteri più stretti, si accorge che il supporto è stato spostato rispetto alla
// calibrazione che c'è già: oltre MOVED gradi di lato o TILTED avanti-indietro ci si ricalibra. In avanti
// la soglia è larga: i supporti scivolano di 10-15° durante il giro (18/12 mattina) e a quello pensa già il
// rollio 3D. Prova: test/autocal.mjs.
export const AUTOCAL = {
  need: 8, first: { kmh: 12, course: 15, acc: 1.5, gyro: 15 },
  needMoved: 15, check: { kmh: 25, course: 2.5, acc: 0.7, gyro: 3 }, moved: 10, tilted: 25, spread: 6,
};
export class AutoCal {
  constructor() { this.win = null; this.clear(); }
  clear() { this.good = []; }
  // a ogni lettura (a = accelerometro con la gravità, rr = rotationRate)
  motion(a, rr) {
    const w = this.win || (this.win = { n: 0, a: [0, 0, 0], g: [0, 0, 0], gn: 0 });
    w.n++; w.a = add(w.a, a);
    if (rr && rr.alpha != null) { w.g = add(w.g, [rr.alpha, rr.beta, rr.gamma]); w.gn++; }
  }
  // a ogni fix: velocità (m/s), variazione di rotta (°/s) e di velocità (m/s²) dal fix prima
  // (null = non note); check: controllo del supporto invece della prima calibrazione.
  // Restituisce la media dell'accelerometro quando i secondi buoni bastano.
  fix(v, rate, dv, check) {
    const w = this.win, C = check ? AUTOCAL.check : AUTOCAL.first, need = check ? AUTOCAL.needMoved : AUTOCAL.need;
    this.win = null;
    if (!w || w.n < 15 || rate == null || dv == null) return null;
    const m = scale(w.a, 1 / w.n), g = w.gn ? norm(scale(w.g, 1 / w.gn)) : 99;
    if (v * 3.6 < C.kmh || Math.abs(rate) > C.course || Math.abs(dv) > C.acc || g > C.gyro || norm(m) < 8.5 || norm(m) > 12.5) return null;
    this.good.push(m); if (this.good.length > need) this.good.shift();
    if (this.good.length < need) return null;
    const mean = scale(this.good.reduce(add), 1 / need), u = unit(mean);
    // dispersione delle medie di un secondo: grande = telefono che balla o tenuto in mano
    const sp = Math.sqrt(this.good.reduce((q, x) => q + Math.acos(clamp(dot(unit(x), u), -1, 1)) ** 2, 0) / need) / RAD;
    return sp <= AUTOCAL.spread ? mean : null;
  }
}

// Vibrazioni misurate in calibrazione (m/s², motore acceso): giudizio indicativo sul supporto.
export function vibLevel(v) {
  if (v == null) return null;
  return v < 1.5 ? 'low' : v < 3 ? 'mid' : 'high';
}

const median = a => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };

// Piega mostrata e salvata: piena da 12 km/h, nulla sotto i 6 (da fermi la "piega" è lo sterzo
// girato o un piede a terra, non guida). Vale dal vivo e a fine giro allo stesso modo.
export const leanGate = kmh => clamp((kmh - 6) / 6, 0, 1);

// Telefono sullo sterzo (supporto sul manubrio o sul cannotto): in curva lo sterzo è girato verso
// l'interno e, siccome l'asse di sterzo è inclinato all'indietro, il telefono si inclina con lui
// verso l'interno della curva. Conta solo nei tornanti lenti (a 20 km/h su 12 m di raggio ≈ 3°).
// Angolo di sterzo dalla geometria: δ ≈ passo · ω · cos φ / (v · cos ε); inclinazione del telefono
// asin(sin ε · sin δ). Passo e inclinazione dell'asse tipici di una moto stradale.
const STEER = { rake: 24 * RAD, base: 1.4 };
// asse tipico delle rotazioni del manubrio viste da fermi (°, mediana: vedi Recorder.steerDecide)
export const steerMedian = S => { const a = [...(S.a || [])].sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; };
const steerTilt = (v, omega, phi) => v > 1.5
  ? Math.asin(Math.sin(STEER.rake) * Math.sin(Math.atan(STEER.base * omega * Math.cos(phi) / (v * Math.cos(STEER.rake))))) / RAD : 0;

// Ordine degli assi del giroscopio. rotationRate dà alpha, beta, gamma: per la specifica sono le
// rotazioni attorno agli assi z, x, y del telefono, ma Safari (e non solo) li dà attorno a x, y, z.
// Con l'ordine sbagliato imbardata, rollio e beccheggio si mescolano: la piega dal giroscopio
// non torna e il verso del rollio non si impara. Non ci si fida del browser, si guarda i dati:
// - da fermi (si sale in sella, si gira il manubrio, un piede a terra) la gravità vista dal
//   telefono ruota esattamente come dice il giroscopio: Δĝ = −θ × ĝ. Solo l'ordine giusto torna;
// - in marcia la rotazione attorno all'asse "su" della moto segue la rotta del GPS: con l'ordine
//   giusto passo per passo, con quello sbagliato ne resta solo una parte.
// L'ordine dipende dal browser, non dal supporto: si salva a parte e vale per i giri successivi.
const ORDERS = {
  xyz: r => [r.alpha, r.beta, r.gamma],
  zxy: r => [r.beta, r.gamma, r.alpha],
};
const ORDER_KEY = 'piega_gyro';
export function loadGyroOrder() {
  try { const o = JSON.parse(localStorage.getItem(ORDER_KEY)); return o && ORDERS[o.order] ? o : null; } catch { return null; }
}
function saveGyroOrder(o) { try { localStorage.setItem(ORDER_KEY, JSON.stringify(o)); } catch {} }
export function resetGyroOrder() { try { localStorage.removeItem(ORDER_KEY); } catch {} }
// versi di imbardata e rollio salvati e validi con l'ordine degli assi attuale (vedi Recorder)
export function signsUsable(cal) {
  const s = cal?.signs;
  return !!s && (s.order || 'zxy') === (loadGyroOrder()?.order || 'xyz') && !!(s.yaw || s.roll);
}

// ---------------------------------------------------------------- dopo la calibrazione
// Due passi facoltativi a moto ferma, per avere destra/sinistra giuste dal primo metro invece di
// impararle in marcia (servono curve vere, qualche minuto):
// 1. "inclina la moto verso destra e torna dritto": la gravità vista dal telefono si sposta verso
//    l'asse laterale (verso destra comunque l'accelerometro sia orientato), il giroscopio vede il
//    rollio. Si sa così il verso del rollio e l'ordine degli assi del giroscopio (la gravità deve
//    ruotare come dice il giroscopio).
// 2. "gira il manubrio a destra, poi a sinistra": col telefono sullo sterzo si vede una rotazione
//    attorno all'asse di sterzo, quasi verticale e inclinato all'indietro. Da lì il verso
//    dell'imbardata (girare a destra) e il fatto che il telefono è sullo sterzo.
// Manca ancora un'informazione: se l'accelerometro dà la gravità verso l'alto o verso il basso
// (Android e iPhone sono opposti). La danno, ciascuno da solo: lo schermo rivolto al pilota (il suo
// asse ha una parte verso l'alto), il verso in cui l'asse di sterzo è inclinato, il primo giro del
// manubrio (a destra). Se concordano si fissano imbardata e accelera/frena; se no restano da
// imparare in marcia. In ogni caso i versi sono solo il punto di partenza: le curve vere possono
// sempre smentirli (vedi SignLearner).
export class MountProbe {
  constructor(cal, order) {
    this.cal = cal; this.order = order || loadGyroOrder()?.order || 'xyz';
    this.fwd = cal.fwdAdj || cal.fwd; this.lat = unit(cross(cal.up, this.fwd));
    this.bias = cal.gyro0 || [0, 0, 0];
    this.tilt = null; this.bars = null; this.tries = []; this.cand = null;
    this.reset();
  }
  reset() {
    this.aF = null; this.g0 = null; this.t = 0; this.fin = false;
    this.th = { xyz: [0, 0, 0], zxy: [0, 0, 0] }; this.peak = 0; this.pk = null; this.hist = null; this.wF = null; this.wait = null; this.seg = null;
    this.Y = 0; this.yMax = 0; this.yMin = 0; this.first = 0; this.win = null; this.ax = { u: 0, f: 0, n: 0, deg: 0 };
  }
  // una lettura dei sensori (a, rr come in devicemotion; dt in s)
  feed(kind, a, rr, dt) {
    this.t += dt;
    // filtro lento: il motore vibra, e il telefono (in alto) sente uno strattone quando la moto
    // comincia a inclinarsi; il gesto dura comunque più di un secondo
    this.aF = this.aF ? add(this.aF, scale(sub(a, this.aF), lp(dt, 0.25))) : a;
    if (!this.g0) { if (this.t >= 0.4) this.g0 = unit(this.aF); return; }
    if (!rr || rr.alpha == null) return;
    const raw = { alpha: rr.alpha - this.bias[0], beta: rr.beta - this.bias[1], gamma: rr.gamma - this.bias[2] };
    for (const k of ['xyz', 'zxy']) this.th[k] = add(this.th[k], scale(ORDERS[k](raw), RAD * dt));
    // si guarda la gravità solo a moto quasi immobile: mentre si inclina, il telefono (in alto)
    // accelera di lato e sembrerebbe inclinato dall'altra parte
    // (ferma da mezzo secondo, così anche il filtro della gravità si è assestato)
    // moto ferma = il telefono ha ruotato meno di 1° nell'ultimo mezzo secondo (angolo integrato dal
    // giroscopio). Prima si guardava la singola lettura sotto 5 °/s, ma col motore acceso il giroscopio
    // da fermi vibra (16/12 sera: 3,6 °/s di mediana, 14 al 90%) e non restava mai sotto per mezzo
    // secondo: «inclina a destra» non trovava mai la moto ferma (picco 0°). Integrando, la vibrazione
    // si annulla, mentre un'inclinazione anche lenta (2° in mezzo secondo) conta come movimento.
    const hs = this.hist || (this.hist = []);
    hs.push([this.t, this.th.xyz]);
    while (hs.length > 2 && this.t - hs[1][0] >= 0.5) hs.shift();
    // (lo scostamento più grande nella finestra, non solo da inizio a fine: tornando indietro dopo
    // aver inclinato la rotazione netta si annulla)
    let dev = 0;
    for (const [, o] of hs) dev = Math.max(dev, Math.hypot(...sub(this.th.xyz, o)));
    // e la rotazione di adesso (media su qualche lettura, contro la vibrazione) sotto 5 °/s: un
    // movimento appena iniziato non ha ancora spostato l'angolo, ma la gravità è già falsata
    const w0 = [raw.alpha, raw.beta, raw.gamma];
    this.wF = this.wF ? add(this.wF, scale(sub(w0, this.wF), lp(dt, 0.1))) : w0;
    const still = this.t - hs[0][0] >= 0.5 && dev / RAD < 2 && Math.hypot(...this.wF) < 6;
    if (kind === 'tilt') {
      const n = unit(this.aF);
      const side = (Math.asin(clamp(dot(n, this.lat), -1, 1)) - Math.asin(clamp(dot(this.g0, this.lat), -1, 1))) / RAD;  // + = destra
      // un campione vale solo se la moto resta ferma anche nei 0,15 s dopo: all'inizio di un
      // movimento la gravità è già falsata prima che il giroscopio filtrato se ne accorga
      // Nei tratti fermi si fa la media (le vibrazioni del motore fanno tremare la gravità di
      // qualche decimo di grado a lettura): il picco è il tratto fermo più inclinato.
      const q = this.wait || (this.wait = []);
      if (!still) { q.length = 0; this.seg = null; return; }
      q.push({ t: this.t, side, g: n, th: { xyz: [...this.th.xyz], zxy: [...this.th.zxy] } });
      while (q.length && this.t - q[0].t >= 0.15) {
        const c = q.shift(), S = this.seg || (this.seg = { n: 0, side: 0, g: [0, 0, 0] });
        S.n++; S.side += c.side; S.g = add(S.g, c.g);
        if (S.n < 15) continue; // almeno ~1/4 di secondo fermo
        const m = S.side / S.n;
        if (Math.abs(m) > Math.abs(this.peak)) { this.peak = m; this.pk = { g: unit(S.g), th: c.th }; }
        if (Math.abs(this.peak) >= 3 && Math.abs(m) < 0.4 * Math.abs(this.peak)) this.fin = true;
      }
    } else {
      const w = scale(ORDERS[this.order](raw), RAD), up = this.cal.up;
      this.Y += dot(w, up) * dt / RAD;
      if (!this.first && Math.abs(this.Y) > 8) this.first = Math.sign(this.Y);
      this.yMax = Math.max(this.yMax, this.Y); this.yMin = Math.min(this.yMin, this.Y);
      // asse delle rotazioni, a finestre di 0,25 s (come in Recorder.steerCheck)
      const W = this.win || (this.win = { t: 0, u: 0, f: 0, l: 0 });
      W.t += dt; W.u += dot(w, up) * dt; W.f += dot(w, this.fwd) * dt; W.l += dot(w, this.lat) * dt;
      if (W.t >= 0.25) {
        this.win = null;
        const m = Math.hypot(W.u, W.f, W.l), sg = Math.sign(W.u) || 1;
        if (m > 2 * RAD && sg * W.u / m > 0.7 && Math.abs(W.l / m) < 0.4) { this.ax.u += sg * W.u; this.ax.f += sg * W.f; this.ax.n++; this.ax.deg += m / RAD; }
      }
      if (this.yMax > 8 && this.yMin < -8 && Math.abs(this.Y) < 5) this.fin = true;
    }
  }
  // esito di "inclina a destra"
  tiltResult() {
    const res = this._tilt();
    // ogni tentativo resta nel file diagnostico (cal.probe), anche quelli da rifare
    this.tries.push({ k: 'tilt', s: Math.round(this.t * 10) / 10, peak: Math.round(this.peak * 10) / 10, ...res });
    return res;
  }
  _tilt() {
    if (!this.pk || Math.abs(this.peak) < 3) return { ok: false, why: 'none' };
    if (this.peak < 0) return { ok: false, why: 'left' };
    const { g, th } = this.pk, d = sub(g, this.g0), gm = unit(add(g, this.g0));
    const res = k => norm(add(d, cross(th[k], gm))) ** 2;
    const rx = res('xyz'), rz = res('zxy');
    let order = this.order, sure = false;
    if (Math.min(rx, rz) < 0.5 * Math.max(rx, rz) && Math.min(rx, rz) < 0.5 * norm(d) ** 2) { order = rx < rz ? 'xyz' : 'zxy'; sure = true; }
    const roll = dot(th[order], this.fwd) / RAD, fit = { xyz: Math.round(rx * 1e4) / 1e4, zxy: Math.round(rz * 1e4) / 1e4, d: Math.round(norm(d) ** 2 * 1e4) / 1e4 };
    if (Math.abs(roll) < 0.5 * this.peak || Math.abs(roll) > 2 * this.peak) return { ok: false, why: 'unclear', rollDeg: Math.round(roll * 10) / 10, fit };
    this.order = order;
    // L'asse attorno a cui la moto si è inclinata è il suo "avanti": se il telefono è girato sul
    // supporto (schermo non dritto verso il pilota) lo si sa subito, senza aspettare il GPS
    const ax = sub(th[order], scale(this.cal.up, dot(th[order], this.cal.up)));
    let fwd = null, fwdDeg = null;
    if (norm(ax) > 0.8 * norm(th[order])) {
      let f = unit(ax); if (dot(f, this.cal.fwd) < 0) f = scale(f, -1);
      fwdDeg = Math.round(Math.acos(clamp(dot(f, this.cal.fwd), -1, 1)) / RAD * 10) / 10;
      if (fwdDeg < 45) fwd = f.map(x => Math.round(x * 1e4) / 1e4);
    }
    return (this.tilt = { ok: true, order, sure, roll: Math.sign(roll), deg: Math.round(this.peak * 10) / 10, rollDeg: Math.round(roll * 10) / 10, fit, fwd, fwdDeg });
  }
  // esito di "gira il manubrio"
  barsResult() {
    const A = this.ax, tilt = A.n >= 2 ? Math.atan2(A.f, A.u) / RAD : 0;
    const moved = !!this.first && A.deg > 10;
    this.bars = { moved, first: this.first, steer: moved && Math.abs(tilt) > 8, axis: Math.round(tilt * 10) / 10,
      yaw: [Math.round(this.yMin), Math.round(this.yMax)], win: A.n, deg: Math.round(A.deg) };
    this.tries.push({ k: 'bars', s: Math.round(this.t * 10) / 10, ...this.bars });
    return this.bars;
  }
  // versi per la calibrazione (0 = da imparare in marcia)
  signs() {
    const t = this.tilt, b = this.bars, up = this.cal.up;
    if (!t || !t.ok) return null;
    const rs = t.roll;
    // s: +1 se l'accelerometro dà la gravità verso l'alto. Candidati indipendenti:
    const cand = [];
    if (Math.abs(up[2]) >= 0.3) cand.push(Math.sign(up[2]));            // schermo verso il pilota
    else if (Math.abs(up[1]) >= 0.8) cand.push(Math.sign(up[1]));       // telefono dritto, lato alto in su
    if (b && b.steer) cand.push(-Math.sign(b.axis));                    // asse di sterzo inclinato all'indietro
    if (b && b.moved) cand.push(-b.first * rs);                         // primo giro di manubrio: a destra
    const s = cand.length && cand.every(x => x === cand[0]) ? cand[0] : 0;
    this.cand = cand;
    return { yaw: s ? -rs * s : 0, roll: rs, long: s, order: t.order, from: 'cal' };
  }
}

// Ascolta i sensori per un passo ('tilt' o 'bars') finché il gesto è finito o scade il tempo.
// probe.skip() lo interrompe (risultato null).
export function probeStep(probe, kind, ms = 10000, onProgress) {
  probe.reset();
  return new Promise(resolve => {
    const start = performance.now();
    let last = start, done = false, skipped = false;
    const end = () => {
      if (done) return; done = true; probe.skip = null;
      window.removeEventListener('devicemotion', h); clearTimeout(to);
      resolve(skipped ? null : kind === 'tilt' ? probe.tiltResult() : probe.barsResult());
    };
    probe.skip = () => { skipped = true; end(); };
    const h = e => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null) return;
      const now = performance.now(), dt = Math.min(0.1, Math.max(0.001, (now - last) / 1000)); last = now;
      probe.feed(kind, [a.x, a.y, a.z], e.rotationRate, dt);
      onProgress && onProgress(Math.min(1, (now - start) / ms));
      if (probe.fin) setTimeout(end, 300);
    };
    window.addEventListener('devicemotion', h);
    const to = setTimeout(end, ms);
  });
}

// Salva quel che i passi hanno trovato: versi, ordine degli assi, telefono sullo sterzo.
// Anche se i passi sono saltati o falliti, l'esito resta nella calibrazione (cal.probe) e quindi
// nel file diagnostico: serve a verificare sui giri veri che i passi diano i versi giusti.
export function probeRecord(cal, probe, skipped = false) {
  const sg = probe.signs();
  cal.probe = { at: Date.now(), skipped, tries: probe.tries, signs: sg, cand: probe.cand, up: cal.up.map(x => Math.round(x * 1000) / 1000) };
  // il passo del manubrio vale anche senza l'inclinazione; se il manubrio si è mosso davvero conta più
  // di quel che si vede da fermi in marcia (vedi Recorder.steerDecide)
  if (probe.bars?.moved) { cal.steer = probe.bars.steer; cal.steerFrom = 'cal'; }
  if (!sg) return null;
  cal.signs = sg;
  // avanti della moto dall'asse dell'inclinazione (solo se diverso di qualche grado dal retro del
  // telefono: sotto, il rumore conta più della correzione)
  if (probe.tilt.fwd && probe.tilt.fwdDeg > 3) cal.fwdAdj = probe.tilt.fwd;
  return sg;
}
export function applyProbe(cal, probe, skipped = false) {
  const sg = probeRecord(cal, probe, skipped);
  if (sg && probe.tilt.sure) saveGyroOrder({ order: probe.tilt.order, at: Date.now(), from: 'cal' });
  saveCalibration(cal);
  return sg;
}

class GyroOrder {
  constructor(saved) {
    // senza informazioni si parte da x, y, z (quello trovato sui telefoni veri)
    this.order = saved && ORDERS[saved.order] ? saved.order : 'xyz';
    this.decided = false;
    this.votes = { xyz: 0, zxy: 0 };
    this.win = null; this.aF = null;
    this.yaw = { n: 0, xx: 0, xyz: [0, 0], zxy: [0, 0] };   // per ordine: [Σ x·y, Σ y²]
    this.acc = { xyz: 0, zxy: 0, n: 0 };
  }
  get map() { return ORDERS[this.order]; }
  // a ogni lettura: up = asse "su" della calibrazione; halted = moto ferma (GPS)
  motion(rr, a, up, dt, now, halted) {
    if (this.decided) return;
    const w = { xyz: ORDERS.xyz(rr), zxy: ORDERS.zxy(rr) };
    this.acc.xyz += dot(w.xyz, up); this.acc.zxy += dot(w.zxy, up); this.acc.n++;
    // gravità poco filtrata (le vibrazioni del motore restano, ma si mediano nella finestra)
    this.aF = this.aF ? add(this.aF, scale(sub(a, this.aF), lp(dt, 0.08))) : a;
    if (!halted) { this.win = null; return; }
    if (!this.win) { this.win = { t0: now, g0: unit(this.aF), th: { xyz: [0, 0, 0], zxy: [0, 0, 0] } }; return; }
    for (const k of ['xyz', 'zxy']) this.win.th[k] = add(this.win.th[k], scale(w[k], RAD * dt));
    if (now - this.win.t0 < 400) return;
    const { g0, th } = this.win; this.win = null;
    const g1 = unit(this.aF), d = sub(g1, g0), gm = unit(add(g0, g1));
    // serve una rotazione vera (qualche grado), e che uno dei due ordini la spieghi bene
    if (Math.max(norm(th.xyz), norm(th.zxy)) < 4 * RAD || norm(d) < 2 * RAD) return;
    const res = k => norm(add(d, cross(th[k], gm))) ** 2;
    const rx = res('xyz'), rz = res('zxy'), best = rx < rz ? 'xyz' : 'zxy', rb = Math.min(rx, rz);
    if (rb < 0.5 * Math.max(rx, rz) && rb < 0.5 * norm(d) ** 2) this.votes[best]++;
  }
  // a ogni fix: rate = variazione della rotta GPS (°/s), solo in curva vera
  fix(rate) {
    if (this.decided) return;
    const n = this.acc.n; const y = { xyz: this.acc.xyz / n, zxy: this.acc.zxy / n };
    this.acc = { xyz: 0, zxy: 0, n: 0 };
    if (!(n > 10) || rate == null) return;
    const Y = this.yaw; Y.n++; Y.xx += rate * rate;
    for (const k of ['xyz', 'zxy']) { Y[k][0] += rate * y[k]; Y[k][1] += y[k] * y[k]; }
  }
  // errore del confronto con la rotta, a passo ±1 (con l'ordine giusto il giroscopio segue il GPS)
  err(k) { const Y = this.yaw; return Y[k][1] - 2 * Math.abs(Y[k][0]) + Y.xx; }
  // l'ordine giusto, quando i dati bastano (null se non si sa ancora)
  decide() {
    if (this.decided) return null;
    const V = this.votes, Y = this.yaw;
    let pick = null;
    if (V.xyz >= 8 && V.xyz >= 4 * V.zxy) pick = 'xyz';
    else if (V.zxy >= 8 && V.zxy >= 4 * V.xyz) pick = 'zxy';
    else if (V.xyz + V.zxy < 8 && Y.n >= 25) {
      const ex = this.err('xyz'), ez = this.err('zxy');
      const r = Y.n >= 60 ? 1.25 : 1.4;
      if (ez > r * ex) pick = 'xyz'; else if (ex > r * ez) pick = 'zxy';
    }
    if (!pick) return null;
    this.decided = true;
    return pick;
  }
  summary() {
    const Y = this.yaw;
    return { order: this.order, decided: this.decided, votes: { ...this.votes }, fixes: Y.n,
      err: Y.n ? { xyz: Math.round(this.err('xyz') / Y.n * 10) / 10, zxy: Math.round(this.err('zxy') / Y.n * 10) / 10 } : null };
  }
}

// Ritardo della velocità GPS rispetto ai sensori di movimento. Sui giri veri del 16 e 17/12 la
// variazione di velocità del GPS segue quella dell'accelerometro di circa 1,1 s (correlazione 0,88
// contro 0,53 senza ritardo): il browser consegna la velocità già filtrata e in ritardo. Confrontare
// il GPS con la velocità di adesso spingerebbe la stima verso quella di un secondo prima (in frenata
// troppo alta: piega φk = atan(v·ω/g) gonfiata). Il ritardo non si fissa a mano: per ogni ritardo
// candidato (0-2 s) si misura la correlazione tra Δv del GPS e Δv integrato dall'accelerometro negli
// stessi intervalli spostati, e si tiene il migliore quando i dati bastano. Si salva per i giri dopo.
const LAG_KEY = 'piega_gps_lag';
export function loadGpsLag() {
  try { const o = JSON.parse(localStorage.getItem(LAG_KEY)); return o && isFinite(o.lag) ? o : null; } catch { return null; }
}
function saveGpsLag(o) { try { localStorage.setItem(LAG_KEY, JSON.stringify(o)); } catch {} }
export class GpsLag {
  constructor(saved) {
    this.lag = saved ? clamp(saved.lag, 0, 2) : 0; this.r = saved?.r ?? null; this.from = saved ? 'saved' : null;
    this.L = Array.from({ length: 21 }, (_, i) => i * 0.1);
    this.S = this.L.map(() => ({ n: 0, x: 0, y: 0, xx: 0, yy: 0, xy: 0 }));
    this.n = 0; this.decided = false;
  }
  // dvg: variazione di velocità del GPS tra due fix (m/s); dvi(L): la stessa dall'accelerometro
  // nell'intervallo spostato indietro di L secondi (null se non disponibile)
  add(dvg, dvi) {
    this.L.forEach((L, i) => {
      const x = dvi(L); if (x == null || !isFinite(x)) return;
      const s = this.S[i]; s.n++; s.x += x; s.y += dvg; s.xx += x * x; s.yy += dvg * dvg; s.xy += x * dvg;
    });
    this.n++;
    if (this.n >= 120 && this.n % 30 === 0) this.decide();
  }
  corr(s) {
    const vx = s.xx - s.x * s.x / s.n, vy = s.yy - s.y * s.y / s.n;
    return s.n > 20 && vx > 0 && vy > 0 ? (s.xy - s.x * s.y / s.n) / Math.sqrt(vx * vy) : null;
  }
  decide() {
    const r = this.S.map(s => this.corr(s));
    let b = -1; r.forEach((x, i) => { if (x != null && (b < 0 || x > r[b])) b = i; });
    if (b < 0 || r[b] < 0.6) return;
    // vertice della parabola tra i tre vicini: il ritardo a meno di 0,1 s
    let lag = this.L[b];
    if (b > 0 && b < r.length - 1 && r[b - 1] != null && r[b + 1] != null) {
      const den = r[b - 1] - 2 * r[b] + r[b + 1];
      if (den < 0) lag += clamp(0.05 * (r[b - 1] - r[b + 1]) / den, -0.05, 0.05);
    }
    this.lag = Math.round(lag * 100) / 100; this.r = Math.round(r[b] * 1000) / 1000; this.r0 = r[0] != null ? Math.round(r[0] * 1000) / 1000 : null;
    this.decided = true; this.from = 'giro';
    saveGpsLag({ lag: this.lag, r: this.r, n: this.n, at: Date.now() });
  }
  summary() { return { lag: this.lag, r: this.r, r0: this.r0 ?? null, n: this.n, from: this.from }; }
}

// Stimatore del segno: conta quante volte due grandezze hanno lo stesso verso, come un test
// statistico. Con le vibrazioni vere molti confronti sono rumore (verso a caso): si decide solo
// quando lo sbilanciamento è troppo grande per essere caso (z = somma / √n, come lanci di
// moneta). Per imparare basta z ≥ 2,4; per cambiare un verso già noto (dalla calibrazione o
// appreso) serve z ≥ 3,5 nel verso opposto: un errore lì capovolgerebbe la piega.
class SignLearner {
  constructor(prior) { this.sum = 0; this.n = 0; this.sign = prior || 0; }
  add(a, b) {
    if (!isFinite(a) || !isFinite(b) || a === 0 || b === 0) return;
    this.sum += Math.sign(a * b); this.n++;
    const z = this.sum / Math.sqrt(this.n), sg = Math.sign(this.sum);
    if (this.n >= 6 && sg !== this.sign && Math.abs(z) >= (this.sign ? 3.5 : 2.4)) this.sign = sg;
  }
  get value() { return this.sign || 1; }
  get known() { return this.sign !== 0; }
}

// Filtro di Kalman della piega (dal vivo e a fine giro). Due fonti:
// - il rollio del giroscopio: preciso da un istante all'altro, ma integrandolo l'errore cresce;
// - la misura assoluta A = φk − (angolo della forza − errore di montaggio): non deriva, ma è
//   rumorosa (imbardata × velocità: con le vibrazioni vere a 100 km/h decine di gradi a lettura).
// Quanto fidarsi di ciascuna non è fissato a mano: viene dal rumore misurato in quel momento.
// - gq: rumore del giroscopio (differenza tra letture vicine, vedi motion), più un 3% della
//   rotazione per errori di scala e di assi;
// - R: incoerenza tra A e giroscopio su 0,1 e 0,3 s (il rumore di A è correlato nel tempo:
//   dal rapporto tra le due si ricava quanto, e una misura correlata vale meno), mediata su 5 s.
// A arriva con circa 0,12 s di ritardo (filtri): si confronta con la piega di allora.
// Senza il verso del rollio il giroscopio non si usa: la piega segue A.
// A fine giro lo smoother di Rauch-Tung-Striebel combina il passato e il futuro di ogni punto.
const KF = { lag: 0.12, tauR: 5, scale: 0.03, qb: 1e-4, rMin: 0.5, R0: 9, tauN: 2, tauF: 1.2 };

// Piega dalla rotazione in curva (seconda misura assoluta, dic. 2026). In curva la moto gira
// attorno alla verticale; negli assi della moto (piegata di φ) quella rotazione si divide tra
// l'asse "su" (Ω·cos φ) e quello laterale (Ω·sin φ): tan φ = ω_lat / ω_su. Non usa la velocità
// né l'accelerometro, quindi non sbaglia quando la velocità GPS è sbagliata (uscita da una
// galleria) e non sente lo spostamento del pilota. È rumorosa quanto il giroscopio diviso per
// l'imbardata: buona nelle curve lente e strette (giri del 16 e 17/12, su un secondo, contro la
// piega rifinita: ±5-6° sopra 20 °/s d'imbardata, ±4-9° tra 12 e 20), inutile in quelle veloci e
// dolci, dove il filtro le dà un peso quasi nullo. Nel simulatore con le vibrazioni vere: errore
// a fine giro −40% nelle esse, −25% in rotonde e tornanti, invariato nelle curve veloci.
// Il beccheggio (sospensioni, staccate) finisce sull'asse laterale: kr allarga un po' la varianza
// prevista dal rumore misurato tra letture vicine (sui giri veri la dispersione osservata è quella
// prevista con kr ≈ 1). Misure oltre 3 deviazioni standard si saltano.
// Tre cose la rovinerebbero, e si evitano: una finestra che mescola destra e sinistra (esse), un
// errore fisso del giroscopio sull'asse laterale (si stima sui tratti dritti, vedi shrink) e un
// telefono con un'altra convenzione degli assi (verso verificato sui dati, vedi yawSet e yawLive).
// La misura si linearizza attorno alla piega stimata (x): niente rapporto tra due numeri rumorosi.
// ym: { dl, dy: rotazione laterale e "su" nell'intervallo (°), D: rotazione attorno alla verticale
// nell'intervallo mediata su un secondo (°, col suo verso), mo: errore di montaggio, r: varianza
// del rumore di dl nell'intervallo (°²) }
export const YAWLEAN = { kr: 1.5, minRate: 6, minKmh: 15, win: 5 };
// deriva stimata come media di n letture rumorose: la si toglie in proporzione a quanto è netta
// (b² contro la sua varianza var/n). Se è dentro il rumore toglierla aggiungerebbe solo errore.
function shrink(b, v, n) { if (!(n > 0) || !b) return 0; const se2 = Math.max(0, v) / n; return b * Math.max(0, 1 - se2 / (b * b)); }
function yawMeasure(ym, x) {
  const ph = (x - ym.mo) * RAD, g = ym.dl * Math.cos(ph) - ym.dy * Math.sin(ph);
  return { y: x + g / ym.D / RAD, R: YAWLEAN.kr * ym.r / (ym.D * ym.D) / (RAD * RAD) };
}
export class LeanKF {
  constructor(roll = 0, x = 0, store = false) { this.store = store; this.reset(roll, x); }
  reset(roll, x) {
    this.roll = roll; this.x = x; this.b = 0; this.P = [25, 0, roll ? 0.04 : 0]; this.nis = 1;
    this.c1 = KF.R0; this.c3 = KF.R0; this.R = KF.R0; this.h = [];
    if (this.store) this.S = [];
  }
  // dt in s; u = rollio integrato nell'intervallo (°, già col suo verso); gq °²/s; A °
  // rx: varianza in più della misura assoluta (°²), per esempio quando la velocità è incerta
  // ym: piega dalla rotazione in curva (vedi yawMeasure), se c'è
  step(dt, u, gq, A, rx = 0, ym = null) {
    const roll = this.roll;
    let [P00, P01, P11] = this.P, rate = 0;
    if (dt > 0) {
      rate = u / dt;
      this.x += u - this.b * dt;
      const q = roll ? (gq ?? 1) * dt + (KF.scale * u) ** 2 : 400 * dt;
      [P00, P01, P11] = [P00 - 2 * dt * P01 + dt * dt * P11 + q, P01 - dt * P11, P11 + (roll ? KF.qb * dt : 0)];
      // Se A e giroscopio restano in disaccordo più di quanto il rumore spieghi (per qualche
      // secondo), c'è un errore che il modello non conosce (telefono storto, assi): il rumore di A
      // è a media nulla, quindi a sbagliare è l'integrazione del giroscopio. Se ne riduce la
      // fiducia ("memoria che svanisce"): l'incertezza cresce finché la misura non torna a pesare.
      if (roll && this.nis > 1) P00 *= Math.pow(Math.min(this.nis, 20), dt / KF.tauF);
      const h = this.h, kw = 1 - Math.exp(-dt / KF.tauR);
      // (A è in ritardo di circa un campione: si confronta col rollio dell'intervallo prima)
      if (h.length >= 2) {
        const a1 = (A - h[h.length - 1].A) - h[h.length - 1].u;
        this.c1 += (a1 * a1 / 2 - this.c1) * kw;
        if (h.length >= 3) { const a3 = (A - h[0].A) - (h[0].u + h[1].u + h[2].u); this.c3 += (a3 * a3 / 2 - this.c3) * kw; }
        const rho = clamp(1 - this.c1 / Math.max(this.c3, 1e-6), 0, 0.85);
        this.R = Math.max(KF.rMin, this.c3) * (1 + rho) / (1 - rho);
      }
    }
    this.h.push({ A, u }); if (this.h.length > 3) this.h.shift();
    const xp = this.x, bp = this.b, Pp = [P00, P01, P11];
    const nu = A - (this.x - (roll ? KF.lag * rate : 0)), Sv = P00 + this.R + (rx > 0 ? rx : 0), K0 = P00 / Sv, K1 = P01 / Sv;
    if (dt > 0) this.nis += (nu * nu / Sv - this.nis) * (1 - Math.exp(-dt / KF.tauN));
    this.x += K0 * nu; this.b += K1 * nu;
    this.P = [P00 - K0 * P00, P01 - K0 * P01, P11 - K1 * P01];
    if (ym) {
      const m = yawMeasure(ym, this.x), [q00, q01, q11] = this.P, S2 = q00 + m.R, k0 = q00 / S2, k1 = q01 / S2, n2 = m.y - this.x;
      // misura fuori scala (oltre 3 deviazioni standard: beccheggio forte, buca): si salta
      if (n2 * n2 < 9 * S2) {
        this.x += k0 * n2; this.b += k1 * n2;
        this.P = [q00 - k0 * q00, q01 - k0 * q01, q11 - k1 * q01];
      }
    }
    if (this.store) this.S.push({ dt, xp, bp, Pp, x: this.x, b: this.b, P: this.P });
    return this.x;
  }
  // smoother all'indietro (solo con store): la piega stimata con tutto il giro
  smooth() {
    const S = this.S, n = S.length, out = new Array(n);
    if (!n) return out;
    let xs = S[n - 1].x, bs = S[n - 1].b; out[n - 1] = xs;
    for (let k = n - 2; k >= 0; k--) {
      const dt = S[k + 1].dt, [f00, f01, f11] = S[k].P, [p00, p01, p11] = S[k + 1].Pp;
      const PF00 = f00 - dt * f01, PF01 = f01, PF10 = f01 - dt * f11, PF11 = f11;
      const det = p00 * p11 - p01 * p01 || 1e-12, i00 = p11 / det, i01 = -p01 / det, i11 = p00 / det;
      const C00 = PF00 * i00 + PF01 * i01, C01 = PF00 * i01 + PF01 * i11, C10 = PF10 * i00 + PF11 * i01, C11 = PF10 * i01 + PF11 * i11;
      const d0 = xs - S[k + 1].xp, d1 = bs - S[k + 1].bp;
      xs = S[k].x + C00 * d0 + C01 * d1; bs = S[k].b + C10 * d0 + C11 * d1;
      out[k] = xs;
    }
    return out;
  }
}

// Fine giro sui campioni: raddrizza quelli presi con un verso poi rivelatosi sbagliato e ricalcola
// la piega su tutto il giro (refineLean) con i versi definitivi.
export function finishSamples(samples, { yaw = 1, long = 1, roll = 0, mountOff = 0, steer = false, leak = 0, solve = true, lag = clamp(loadGpsLag()?.lag ?? 0, 0, 2) } = {}) {
  for (const p of samples) {
    if (p.ys !== undefined) { if (p.ys && p.ys !== yaw) { p.l = -p.l; p.gx = -p.gx; if (p.w != null) p.w = -p.w; } delete p.ys; }
    if (p.ls !== undefined) { if (p.ls && p.ls !== long) p.gy = -p.gy; delete p.ls; }
    delete p.u;
  }
  // prima velocità e posizione (la piega "richiesta" φk dipende dalla velocità), poi la piega
  if (MOTION.on) refineMotion(samples, { yaw, long, lag });
  for (const p of samples) { delete p.dv; delete p.om; delete p.hd; delete p.fx; }
  return refineLean(samples, { yaw, roll, mountOff, steer, leak, solve });
}

// ------------------------------------------------------------------ velocità e posizione a fine giro
// Dal vivo la velocità è quella dell'accelerometro corretta dal GPS a ogni fix, e la posizione
// avanza con velocità e rotta e si riallinea al fix: ogni stima usa solo il passato. A fine giro si
// conosce anche il futuro: uno smoother avanti-indietro (Kalman + Rauch-Tung-Striebel) combina tutti i
// fix con l'accelerazione misurata in mezzo. Il ritardo del GPS (GpsLag) si toglie spostando ogni fix
// all'istante in cui è stato misurato. Così:
// - all'uscita di una galleria la velocità tiene conto dei fix buoni che vengono dopo, e i fix
//   sbagliati (fuori di oltre 4σ dalla stima con passato e futuro) si scartano;
// - la deriva dell'accelerometro (pendenze, beccheggio) si stima e si toglie;
// - il percorso in galleria si raccorda tra l'ultimo fix prima e il primo dopo, senza salti.
// Con la velocità nuova si ricalcolano φk (kr, e la sua incertezza kv) e la G laterale.
// rollio 3D (vedi motion e docs/SENSORI.md); NO3D=1 nei test e negli script lo spegne per i confronti
export const LEAN3D = { on: !globalThis.process?.env?.NO3D };   // per i confronti nei test
export const MOTION = { on: true };   // per i confronti nei test
const MV = { qa: 0.3, qb: 0.002, qFree: 2, gap: 3000, qo: 0.3, qov: 0.03, qh: 0.5, gapS: 6 };
function segmentsBy(S, gap) {
  const out = []; let a = 0;
  for (let k = 1; k <= S.length; k++) if (k === S.length || S[k].t - S[k - 1].t >= gap) { out.push([a, k - 1]); a = k; }
  return out;
}
// fix del tratto spostati all'istante di misura (t − ritardo), ciascuno sul campione più vicino
function fixesOf(S, a, b, lag) {
  const out = [];
  for (let k = a; k <= b; k++) for (const f of S[k].fx || []) {
    const tm = S[k].t + f[0] - lag * 1000;
    if (tm < S[a].t - 300 || tm > S[b].t + 300) continue;
    let j = k; while (j > a && S[j].t > tm && S[j - 1].t >= tm - (S[j].t - S[j - 1].t) / 2) j--;
    out.push({ j, v: f[1], la: f[2], lo: f[3], acc: f[4], coast: f[5], h: f[6] ?? null });
  }
  return out;
}
// Kalman + RTS generico a n stati: step(k) dà F, Q, u; meas(k) dà le misure
function smoothRun(n, x0, P0, len, step, meas) {
  const X = [], PP = [], Xp = [], Pp = [], Fs = [];
  let x = x0.slice(), P = P0.map(r => r.slice());
  const mm = (A, B) => A.map(r => B[0].map((_, j) => r.reduce((s, v, i) => s + v * B[i][j], 0)));
  const tr = A => A[0].map((_, j) => A.map(r => r[j]));
  for (let k = 0; k < len; k++) {
    if (k) {
      const { F, Q, u } = step(k);
      x = F.map(r => r.reduce((s, v, i) => s + v * x[i], 0)).map((v, i) => v + (u ? u[i] : 0));
      P = mm(mm(F, P), tr(F)).map((r, i) => r.map((v, j) => v + Q[i][j]));
      Fs[k] = F;
    }
    Xp[k] = x.slice(); Pp[k] = P.map(r => r.slice());
    for (const { z, R, h = 0 } of meas(k)) {     // misura dello stato h
      const S2 = P[h][h] + R, K = P.map(r => r[h] / S2), nu = z - x[h];
      x = x.map((v, i) => v + K[i] * nu);
      P = P.map((r, i) => r.map((v, j) => v - K[i] * P[h][j]));
    }
    X[k] = x.slice(); PP[k] = P.map(r => r.slice());
  }
  // inversa (Gauss-Jordan; matrici piccole e simmetriche definite positive)
  const inv = A => {
    const m = A.map((r, i) => [...r, ...r.map((_, j) => +(i === j))]);
    for (let c = 0; c < n; c++) {
      let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[piv][c])) piv = r;
      [m[c], m[piv]] = [m[piv], m[c]];
      const d = m[c][c] || 1e-12; for (let j = 0; j < 2 * n; j++) m[c][j] /= d;
      for (let r = 0; r < n; r++) if (r !== c) { const f = m[r][c]; if (f) for (let j = 0; j < 2 * n; j++) m[r][j] -= f * m[c][j]; }
    }
    return m.map(r => r.slice(n));
  };
  const xs = X.map(r => r.slice()), Ps = PP.map(r => r.map(q => q.slice()));
  for (let k = len - 2; k >= 0; k--) {
    const C = mm(mm(PP[k], tr(Fs[k + 1])), inv(Pp[k + 1]));
    const dx = xs[k + 1].map((v, i) => v - Xp[k + 1][i]);
    xs[k] = X[k].map((v, i) => v + C[i].reduce((s, c, j) => s + c * dx[j], 0));
    const dP = Ps[k + 1].map((r, i) => r.map((v, j) => v - Pp[k + 1][i][j]));
    const CdP = mm(mm(C, dP), tr(C));
    Ps[k] = PP[k].map((r, i) => r.map((v, j) => v + CdP[i][j]));
  }
  return { xs, Ps };
}
let LAST_MOTION = null;
export const lastMotion = () => LAST_MOTION;
export function refineMotion(S, { yaw = 1, long = 1, lag = 1 } = {}) {
  const info = { fixes: 0, dropped: 0, segs: 0, pos: 0, head: 0, gaps: 0 };
  LAST_MOTION = info;
  if (!S.some(p => p.fx)) return S;
  for (const [a, b] of segmentsBy(S, MV.gap)) {
    const len = b - a + 1, F = fixesOf(S, a, b, lag);
    if (len < 5 || !F.length) continue;
    info.segs++;
    const T = k => (S[a + k].t - S[a + k - 1].t) / 1000;
    // ---- rotta: imbardata integrata dal giroscopio più uno scarto che cambia piano (deriva), allineato
    // alle rotte del GPS spostate all'istante di misura. Quella dal vivo si riallinea alla rotta GPS
    // a ogni fix, cioè a quella di un secondo prima: in curva il percorso stimato andava largo.
    const hs = F.filter(f => f.h != null && f.v != null && f.v > 4);
    let HD = null;
    if (hs.length >= 3) {   // senza imbardata misurata (sensori non ancora attivi) si conta 0
      const I = [0]; for (let k = 1; k < len; k++) I.push(I[k - 1] + yaw * (S[a + k].om ?? 0) * T(k));
      let prev = null;
      for (const f of hs) { let z = f.h - I[f.j - a]; if (prev != null) z = prev + ((((z - prev) % 360) + 540) % 360 - 180); f.z = prev = z; }
      const at = new Map(); for (const f of hs) (at.get(f.j - a) || at.set(f.j - a, []).get(f.j - a)).push(f);
      const r = smoothRun(1, [hs[0].z], [[1e4]], len, k => ({ F: [[1]], Q: [[MV.qh * T(k)]], u: null }),
        k => (at.get(k) || []).map(f => ({ z: f.z, R: (2 + 40 / f.v) ** 2 })));
      HD = I.map((v, k) => v + r.xs[k][0]); info.head++;
    }
    const hdAt = k => HD ? HD[k] : S[a + k].hd;
    // ---- velocità: stato [v, deriva dell'accelerazione, strada percorsa]
    const sp = F.filter(f => f.v != null && f.v >= 0 && !f.coast).map(f => ({ ...f, R: (0.25 + 0.03 * f.acc) ** 2 * (f.acc > 15 ? 4 : 1), ok: true }));
    if (sp.length >= 2) {
      const at = new Map(); for (const f of sp) { const k = f.j - a; (at.get(k) || at.set(k, []).get(k)).push(f); }
      const step = k => {
        const p = S[a + k], t = T(k), dv = p.dv;
        return dv !== undefined
          ? { F: [[1, -t, 0], [0, 1, 0], [t, 0, 1]], Q: [[MV.qa * t, 0, 0], [0, MV.qb * t, 0], [0, 0, 0.01 * t]], u: [long * dv, 0, 0] }
          : { F: [[1, 0, 0], [0, 1, 0], [t, 0, 1]], Q: [[MV.qFree * t, 0, 0], [0, MV.qb * t, 0], [0, 0, 0.01 * t]], u: null };
      };
      let gapM = new Map();
      const meas = k => [...(at.get(k) || []).filter(f => f.ok).map(f => ({ z: f.v, R: f.R })), ...(gapM.get(k) || [])];
      const v0 = sp[0].v, x0 = [v0, 0, 0], P0 = [[25, 0, 0], [0, 0.25, 0], [0, 0, 1]];
      let r = smoothRun(3, x0, P0, len, step, meas);
      // fix sbagliati: oltre 4σ (e 1,5 m/s) dalla stima che usa tutto il resto
      let bad = 0;
      for (const f of sp) { const k = f.j - a, d = f.v - r.xs[k][0]; if (Math.abs(d) > 1.5 && d * d > 16 * (f.R + r.Ps[k][0][0])) { f.ok = false; bad++; } }
      if (bad) r = smoothRun(3, x0, P0, len, step, meas);
      // buchi lunghi tra due velocità buone: la strada fatta nel buco la dicono le due posizioni (la
      // corda divisa per quanto è dritto il percorso, dalla rotta), e corregge la velocità integrata
      // dall'accelerometro (16/12: 31 s senza fix, 93 km/h di media stimati, almeno 104 dalla distanza)
      const okF = sp.filter(f => f.ok && f.acc <= 15 && isFinite(f.la));
      for (let i = 1; i < okF.length; i++) {
        const A = okF[i - 1], B = okF[i], kA = A.j - a, kB = B.j - a;
        if ((S[B.j].t - S[A.j].t) < MV.gapS * 1000 || kB <= kA) continue;
        let arc = 0, cx = 0, cy = 0, ok = true;
        for (let k = kA + 1; k <= kB; k++) {
          const h0 = hdAt(k - 1), h1 = hdAt(k); if (h0 == null || h1 == null) { ok = false; break; }
          const st = Math.max(0, r.xs[k][0]) * T(k), h = (h0 + (((h1 - h0 + 540) % 360) - 180) / 2) * RAD;
          arc += st; cx += st * Math.sin(h); cy += st * Math.cos(h);
        }
        const chord = Math.hypot((B.lo - A.lo) * 111320 * Math.cos(A.la * RAD), (B.la - A.la) * 111320);
        if (!ok || arc < 50 || chord < 50) continue;
        const L = chord * arc / Math.max(Math.hypot(cx, cy), 1);
        (gapM.get(kB) || gapM.set(kB, []).get(kB)).push({ z: r.xs[kA][2] + L, R: A.acc ** 2 + B.acc ** 2 + (0.03 * L) ** 2, h: 2 });
        info.gaps = (info.gaps || 0) + 1;
      }
      if (gapM.size) r = smoothRun(3, x0, P0, len, step, meas);
      info.fixes += sp.length; info.dropped += bad;
      // prima del primo fix e dopo l'ultimo l'accelerazione integrata da sola non vale (telefono in
      // mano alla partenza, moto ferma): lì resta la velocità dal vivo
      const k0 = Math.min(...sp.filter(f => f.ok).map(f => f.j - a)), k1 = Math.max(...sp.filter(f => f.ok).map(f => f.j - a));
      for (let k = k0; k <= k1; k++) {
        const p = S[a + k], v = Math.max(0, r.xs[k][0]), sig = Math.sqrt(Math.max(0, r.Ps[k][0][0])), v0 = p.s / 3.6;
        p.s = v < 0.3 ? 0 : Math.round(v * 36) / 10; p.vs = sig;
        // φk e la sua incertezza con la velocità nuova (kr = atan(v·ω/g), dispari: il verso non conta):
        // quello dal vivo è la media lettura per lettura, che con l'imbardata media del campione non si
        // rifà: se ne tiene lo scarto, ma al massimo di 3° (se la velocità dal vivo è saltata a metà
        // campione, per un fix sbagliato, lo scarto viene da lì e non vale)
        if (p.om !== undefined && p.kr !== undefined) {
          const w = p.om * RAD, x = v * w / G;
          p.kr = Math.atan(x) / RAD + clamp(p.kr - Math.atan(v0 * w / G) / RAD, -3, 3);
          const kv = (Math.abs(w) / G / (1 + x * x) * sig / RAD) ** 2;
          if (kv > 0.5) p.kv = Math.round(kv * 10) / 10; else delete p.kv;
        }
      }
      // G laterale v·ω/g col verso definitivo, filtrata come dal vivo (0,3 s); con la velocità incerta resta quella di prima
      let g = null;
      for (let k = k0; k <= k1; k++) {
        const p = S[a + k]; if (p.om === undefined || p.vs > 3) { g = null; continue; }
        const gt = yaw * (p.s / 3.6) * p.om * RAD / G;
        g = g == null ? gt : g + (gt - g) * lp(k ? T(k) : 0.1, 0.3);
        p.gx = Math.round(g * 100) / 100;
      }
    }
    // ---- posizione: percorso stimato (velocità e rotta) più uno scarto che si muove piano, corretto dai fix
    if (!S.slice(a, b + 1).some(p => p.hd != null)) continue;
    const la0 = S[a].la, lo0 = S[a].lo, ky = 111320, kx = 111320 * Math.cos(la0 * RAD);
    const D = [[0, 0]];
    for (let k = 1; k < len; k++) {
      const p = S[a + k], q = S[a + k - 1], st = (p.s + q.s) / 2 / 3.6 * T(k);
      if (HD) { const h = (HD[k] + HD[k - 1]) / 2 * RAD; D.push([D[k - 1][0] + st * Math.sin(h), D[k - 1][1] + st * Math.cos(h)]); continue; }
      // senza rotta (prima del primo fix con la rotta): lo spostamento dal vivo
      if (p.hd == null || q.hd == null) { D.push([D[k - 1][0] + (p.lo - q.lo) * kx, D[k - 1][1] + (p.la - q.la) * ky]); continue; }
      let dh = p.hd - q.hd; dh = ((dh + 540) % 360) - 180;
      const h = (q.hd + dh / 2) * RAD;
      D.push([D[k - 1][0] + st * Math.sin(h), D[k - 1][1] + st * Math.cos(h)]);
    }
    const ps = F.filter(f => isFinite(f.la) && isFinite(f.acc)).map(f => ({ k: f.j - a, x: (f.lo - lo0) * kx, y: (f.la - la0) * ky, R: f.acc ** 2 * (f.coast ? 4 : 1), ok: true }));
    if (ps.length < 2) continue;
    const at = new Map(); for (const f of ps) (at.get(f.k) || at.set(f.k, []).get(f.k)).push(f);
    const stepO = k => { const v = S[a + k].s / 3.6, t = T(k); return { F: [[1]], Q: [[(MV.qo + (MV.qov * v) ** 2) * t]], u: null }; };
    const run = ax => smoothRun(1, [ps[0][ax] - D[ps[0].k][ax === 'x' ? 0 : 1]], [[1e4]], len, stepO,
      k => (at.get(k) || []).filter(f => f.ok).map(f => ({ z: f[ax] - D[k][ax === 'x' ? 0 : 1], R: f.R })));
    let ox = run('x'), oy = run('y'), bad = 0;
    for (const f of ps) {
      const dx = f.x - D[f.k][0] - ox.xs[f.k][0], dy = f.y - D[f.k][1] - oy.xs[f.k][0];
      if (Math.hypot(dx, dy) > 20 && dx * dx + dy * dy > 16 * (2 * f.R + ox.Ps[f.k][0][0] + oy.Ps[f.k][0][0])) { f.ok = false; bad++; }
    }
    if (bad) { ox = run('x'); oy = run('y'); }
    for (let k = 0; k < len; k++) { const p = S[a + k]; p.la = la0 + (D[k][1] + oy.xs[k][0]) / ky; p.lo = lo0 + (D[k][0] + ox.xs[k][0]) / kx; }
    info.pos++;
  }
  for (const p of S) delete p.vs;
  return S;
}

// Giro interrotto (telefono spento, pagina chiusa) salvato senza riprenderlo: i campioni salvati sul
// telefono hanno ancora i dati grezzi, quindi si fa la stessa fine giro con lo stato che il registratore
// salva ogni 5 s (FIN_KEY; se manca, i versi della calibrazione). Senza questo il giro restava con la
// piega dal vivo, più rumorosa (16/12: piega max 33,8° salvata contro 29,3° rifinita).
const FIN_KEY = 'piega_fine_giro';
export function finishStored(samples, cal = loadCalibration()) {
  let f = null;
  try { f = JSON.parse(localStorage.getItem(FIN_KEY)); localStorage.removeItem(FIN_KEY); } catch {}
  const s = cal?.signs || {};
  return finishSamples(samples, f || { yaw: s.yaw || 1, long: s.long || 1, roll: s.roll || 0, mountOff: cal?.mountOff || 0, steer: !!cal?.steer });
}

// Ricalcolo della piega su tutto il giro (campioni con i dati grezzi kr, or, dr, sw, st).
// - errore di montaggio: mediana dell'angolo della forza sui rettilinei di tutto il giro;
// - misura assoluta A = φk − (angolo della forza − errore di montaggio);
// - in ogni tratto continuo, il filtro di Kalman della piega con lo smoother (vedi LeanKF).
// Aggiunge k (φk, piega "teorica" dell'insieme moto + pilota) e toglie i dati grezzi.
// Rollio "sporcato" dall'imbardata. Sui giri veri del 16 e 17/12 il rollio integrato dal
// giroscopio, confrontato con la piega rifinita su finestre di 3 s, ha un errore proporzionale
// all'imbardata: circa il 5% (asse "avanti" del telefono inclinato di ~3° rispetto all'asse di
// rollio vero: supporto, forcella, telefono sullo sterzo). In una rotonda (120° di imbardata) sono 6°
// di piega in più che il filtro dal vivo corregge solo dopo l'uscita. A fine giro la quota si stima
// dai dati (dr − leak·dy contro la piega rifinita) e si toglie solo se è netta (oltre 3 errori
// standard). La piega rifinita assorbe parte della correzione (il residuo scende di 0,5-0,9 per ogni
// unità di quota, non di 1), quindi la quota si cerca fino al punto in cui il residuo si annulla
// (metodo delle secanti, il residuo è lineare nella quota). Vale solo per il giro: sullo stesso
// telefono è venuta −6% e −17% in due giri dello stesso giorno, quindi non si riporta al giro dopo
// né si usa dal vivo.
let LAST_REFINE = null;
export const lastRefine = () => LAST_REFINE;
// solve: false tiene la quota data (per le verifiche: test/valida-osm.mjs)
export function refineLean(samples, { yaw = 1, roll = 0, mountOff = 0, steer = false, leak = 0, solve = true } = {}) {
  const raw = p => p.kr !== undefined;
  const st = samples.filter(p => raw(p) && p.st).map(p => p.or);
  const mo = st.length >= 50 ? median(st) : mountOff;
  for (const p of samples) if (raw(p)) { p.k = yaw * p.kr; p.A = p.k - (p.or - mo); }
  // tratti continui (sensori attivi, nessun buco di registrazione)
  const segs = [];
  let i = 0;
  while (i < samples.length) {
    if (!raw(samples[i])) { i++; continue; }
    let j = i;
    while (j + 1 < samples.length && raw(samples[j + 1]) && samples[j + 1].t - samples[j].t < 1500) j++;
    segs.push([i, j]);
    i = j + 1;
  }
  const ym = yawSet(samples, segs, mo);
  const run = lk => { for (const [a, b] of segs) smoothSegment(samples, a, b, roll, lk, ym); };
  run(leak);
  // telefono in alto: si toglie da A la spinta dell'accelerazione del rollio, con l'altezza stimata
  // sul giro (vedi fitHeight), poi si rifà la piega
  const hf = roll && HEIGHT.on ? fitHeight(samples, roll) : null;
  if (hf?.ok) { for (const p of samples) if (raw(p) && p.ra !== undefined) p.A -= hf.c * roll * p.ra; run(leak); }
  LAST_REFINE = { leak, fit: null };
  if (solve && roll && samples.some(p => p.dy !== undefined)) LAST_REFINE = solveLeak(samples, segs, roll, leak, run);
  LAST_REFINE.yaw = ym.info; LAST_REFINE.height = hf;
  // per il corpo il resto dell'altezza (vedi heightRest): lì conta la media sulla curva, non il rumore del singolo campione
  const more = hf?.ok ? hf.c * roll * (heightRest(samples) - 1) : 0;
  for (const [a, b] of segs) bodyAngle(samples, a, b, p => (steer && p.tr ? yaw * p.tr : 0) + more * (p.ra || 0));
  for (const p of samples) {
    // piega "richiesta" con la velocità troppo incerta (σ oltre 5°): non si salva
    if (p.k !== undefined) p.k = p.kv > 25 ? undefined : Math.round(p.k * 10) / 10;
    if (p.k === undefined) delete p.k;
    // telefono sullo sterzo: si toglie l'inclinazione dovuta allo sterzo girato; e, come sul
    // cruscotto, niente piega da fermi e a passo d'uomo
    if (p.A !== undefined) p.l = clamp(p.l - (steer && p.tr ? yaw * p.tr : 0), -75, 75) * leanGate(p.s);
    delete p.kr; delete p.tr; delete p.gq; delete p.or; delete p.vb; delete p.dr; delete p.dy; delete p.dl; delete p.gl; delete p.ra; delete p.kv; delete p.sw; delete p.st; delete p.A;
  }
  return samples;
}
// Quanto la forza cade fuori dal piano della moto (b, °, + a destra): lo dice l'accelerometro da solo, perché in A c'è φk e qui si
// ritoglie. Non dipende quindi dalla velocità né dall'imbardata, che sopra i 90 km/h sbagliano φk di qualche grado. Da qui i
// centimetri di cui il pilota si sporge (js/body.js). Media di un secondo, e solo in curva: altrove non vuol dire niente.
function bodyAngle(S, a, b, tilt) {
  const v = []; for (let i = a; i <= b; i++) v.push(S[i].k - S[i].A + tilt(S[i]));
  for (let i = a; i <= b; i++) {
    const p = S[i], h = Math.min(5, i - a, b - i); if (p.s < 20 || Math.abs(p.k) < 8 || Math.sign(p.k) !== Math.sign(p.l)) continue;
    let s = 0; for (let j = i - a - h; j <= i - a + h; j++) s += v[j]; p.b = Math.round(clamp(s / (2 * h + 1), -25, 25) * 10) / 10;
  }
}
// Telefono in alto. La moto rolla attorno a un asse basso: il telefono, sul manubrio, sta sopra e
// in un cambio di piega veloce (esse, cambi di corsia) sente una spinta laterale pari all'altezza per
// l'accelerazione del rollio. L'accelerometro la scambia per piega: A sbaglia di h·φ̈/g. L'altezza
// efficace si stima sul giro: errore di A rispetto alla piega rifinita contro l'accelerazione del
// rollio dal giroscopio (filtrata come la forza laterale, 0,15 s). Sui giri veri del 16 e 17/12: 0,4 m
// (due giri, stesso supporto) e 0,9 m (un altro); nel simulatore (1 m) 1,0 senza vibrazioni, 0,75 con
// quelle vere (il rumore del giroscopio abbassa la stima: la correzione resta per difetto). Si applica
// solo se netta (oltre 4 errori standard), col verso fisico e tra 0,1 e 2 m.
export const HEIGHT = { on: true };   // per i confronti nei test
// Di quanto la stima è bassa per colpa del rumore: nei rettilinei l'accelerazione del rollio misurata è quasi tutta rumore (la sua mediana, che
// non sente i momenti in cui la moto si muove davvero), e quella parte non spiega niente. Rapporto fra l'altezza senza quel rumore e quella stimata.
function heightRest(S) {
  let xx = 0, n = 0; const still = [];
  for (const p of S) { if (p.ra === undefined || p.A === undefined || p.s < 15) continue; xx += p.ra ** 2; n++; if (Math.abs(p.k) < 3 && Math.abs(p.l) < 3) still.push(Math.abs(p.ra)); }
  return still.length > 100 ? clamp(xx / Math.max(xx / 2, xx - n * (1.4826 * median(still)) ** 2), 1, 2) : 1;
}
function fitHeight(S, roll) {
  let xx = 0, xy = 0, yy = 0, n = 0;
  for (const p of S) {
    if (p.ra === undefined || p.A === undefined || p.s < 15) continue;
    const e = p.A - p.l, x = roll * p.ra;
    if (!(Math.abs(e) < 40) || !isFinite(x)) continue;
    xx += x * x; xy += x * e; yy += e * e; n++;
  }
  if (n < 300 || !xx) return { n, ok: false };
  const c = xy / xx, se = Math.sqrt(Math.max(0, yy - c * xy) / (n - 1) / xx), h = -c * RAD * G;
  const r = v => Math.round(v * 100) / 100;
  return { c, h: r(h), se: r(se * RAD * G), n, ok: c < 0 && Math.abs(c) > 4 * se && h > 0.1 && h < 2 };
}

// Punto fisso della quota: parte dal residuo misurato con la quota data; se è netto, secanti fino a
// residuo trascurabile (meno di mezzo errore standard). Se il residuo non scende al crescere della
// quota, o il punto fisso esce da ±0,2 (asse inclinato più di ~11°: non è un supporto), si torna alla
// quota di partenza.
function solveLeak(S, segs, roll, L0, run) {
  const f0 = fitLeak(S, segs, roll, L0);
  if (!f0 || !f0.ok) return { leak: L0, fit: f0, first: f0 };
  let La = L0, ra = f0.s, Lb = clamp(L0 + f0.s, -0.2, 0.2), f = null, steps = 0;
  for (; steps < 6; steps++) {
    run(Lb);
    f = fitLeak(S, segs, roll, Lb);
    if (!f) break;
    if (Math.abs(f.s) < f.se / 2) break;
    const slope = (f.s - ra) / (Lb - La);
    if (!(slope < -0.2)) { f = null; break; }
    const Lc = Lb - f.s / slope;
    if (Math.abs(Lc) > 0.2) { f = null; break; }
    La = Lb; ra = f.s; Lb = Lc;
  }
  if (!f || Math.abs(f.s) > 2 * f.se) { run(L0); return { leak: L0, fit: f0, first: f0, failed: true }; }
  const r = v => Math.round(v * 1e4) / 1e4;
  return { leak: r(Lb), fit: f, first: f0, steps: steps + 1 };
}
// quota di imbardata finita nel rollio, su finestre di 3 s (30 campioni) che non si sovrappongono,
// in marcia (sopra 15 km/h): y = Σ(dr − leak·dy) − roll·Δl, x = Σdy, y ≈ s·x
function fitLeak(S, segs, roll, leak) {
  let sxx = 0, sxy = 0, n = 0, ax = 0;
  const W = [];
  for (const [a, b] of segs) for (let k = a + 1; k + 30 <= b; k += 30) {
    let x = 0, y = 0, slow = false;
    for (let q = k; q < k + 30; q++) { if (S[q].s < 15) slow = true; x += S[q].dy || 0; y += (S[q].dr || 0) - leak * (S[q].dy || 0); }
    if (slow) continue;
    y -= roll * (S[k + 29].l - S[k - 1].l);
    W.push([x, y]); sxx += x * x; sxy += x * y; n++; ax += Math.abs(x);
  }
  if (n < 30 || !sxx) return n ? { n, ok: false } : null;
  const s = sxy / sxx;
  let rss = 0; for (const [x, y] of W) rss += (y - s * x) ** 2;
  const se = Math.sqrt(rss / (n - 1) / sxx);
  const r = v => Math.round(v * 1e4) / 1e4;
  return { s: r(s), se: r(se), n, yaw: Math.round(ax), ok: Math.abs(s) > 3 * se && Math.abs(s) < 0.2 && ax > 600 };
}
// Piega dalla rotazione in curva sui campioni del giro (vedi yawMeasure). Prima si verifica il
// verso sull'intero giro: nelle curve nette la misura deve dare lo stesso lato di A in almeno 3
// finestre su 4 (un telefono con un'altra convenzione degli assi non la userebbe al contrario).
// Rotazione attorno alla verticale mediata su ±YAWLEAN.win campioni (circa un secondo).
function yawSet(S, segs, mo) {
  const out = new Map();
  if (!S.some(p => p.dl !== undefined)) return { get: () => null, info: null };
  // deriva laterale: media della rotazione laterale sui tratti dritti entro ±60 s (somme cumulate),
  // tolta in proporzione a quanto è netta (vedi shrink)
  // (dritti: imbardata media su ±5 campioni sotto 2 °/s e piega dal vivo sotto 5°)
  const cs = [0], cn = [0], c2 = [0];
  for (let k = 0; k < S.length; k++) {
    const p = S[k], T = k ? (p.t - S[k - 1].t) / 1000 : 0;
    let ok = p.dl !== undefined && T > 0 && T < 0.5 && p.s > 20 && Math.abs(p.l) < 5;
    if (ok) {
      let y = 0, tt = 0;
      for (let q = Math.max(1, k - 5); q <= Math.min(S.length - 1, k + 5); q++) { if (S[q].dy === undefined) { ok = false; break; } y += S[q].dy; tt += (S[q].t - S[q - 1].t) / 1000; }
      ok = ok && tt > 0 && Math.abs(y / tt) < 2;
    }
    cs.push(cs[k] + (ok ? p.dl / T : 0)); cn.push(cn[k] + (ok ? 1 : 0)); c2.push(c2[k] + (ok ? (p.dl / T) ** 2 : 0));
  }
  const bias = new Array(S.length);
  for (let k = 0, lo = 0, hi = 0; k < S.length; k++) {
    while (S[lo].t < S[k].t - 60000) lo++;
    while (hi < S.length && S[hi].t <= S[k].t + 60000) hi++;
    const n = cn[hi] - cn[lo];
    const m = (cs[hi] - cs[lo]) / n;
    bias[k] = n >= 10 ? shrink(m, (c2[hi] - c2[lo]) / n - m * m, n) : 0;
  }
  const dlc = k => S[k].dl - bias[k] * (S[k].t - S[k - 1].t) / 1000;
  let agree = 0, votes = 0;
  for (const [a, b] of segs) for (let k = a + 1; k + 10 <= b; k += 10) {
    let sl = 0, sy = 0, sA = 0, ok = true;
    for (let q = k; q < k + 10; q++) { if (S[q].dl === undefined || bias[q] == null || S[q].s < YAWLEAN.minKmh) ok = false; else sl += dlc(q); sy += S[q].dy || 0; sA += S[q].A; }
    const T = (S[k + 9].t - S[k - 1].t) / 1000;
    if (!ok || Math.abs(sA / 10) < 12 || Math.abs(sy) / T < 8) continue;
    votes++; if (Math.sign(Math.atan(sl / sy) / RAD + mo) === Math.sign(sA)) agree++;
  }
  const info = { votes, agree, used: votes >= 10 && agree >= 0.75 * votes };
  if (!info.used) return { get: () => null, info };
  for (const [a, b] of segs) for (let k = a + 1; k <= b; k++) {
    const p = S[k], T = (p.t - S[k - 1].t) / 1000;
    if (p.dl === undefined || bias[k] == null || p.s < YAWLEAN.minKmh || !(T > 0) || !(p.gl > 0)) continue;
    const ph = (p.A - mo) * RAD;
    // rotazione attorno alla verticale su ±win campioni; rumore laterale mediato su ±20 (vedi yawLive)
    let D = 0, n = 0, gl = 0, m = 0;
    const vr = q => S[q].dy * Math.cos(ph) + (bias[q] == null ? S[q].dl : dlc(q)) * Math.sin(ph);
    let mixed = false;
    for (let q = Math.max(a + 1, k - YAWLEAN.win); q <= Math.min(b, k + YAWLEAN.win); q++) if (S[q].dl !== undefined && bias[q] != null) { const r = vr(q); D += r; n++; if (Math.sign(r) !== Math.sign(vr(k))) mixed = true; }
    for (let q = Math.max(a + 1, k - 20); q <= Math.min(b, k + 20); q++) if (S[q].gl > 0) { gl += S[q].gl; m++; }
    D /= n; gl /= m;
    // finestra che gira tutta dallo stesso verso (nelle esse mescolerebbe destra e sinistra)
    if (mixed || Math.abs(D) / T < YAWLEAN.minRate || Math.abs(vr(k)) < 0.5 * Math.abs(D)) continue;
    out.set(k, { dl: dlc(k), dy: p.dy, D, mo, r: Math.max(gl, p.gl / 4) * T });
  }
  info.n = out.size;
  return { get: k => out.get(k) || null, info };
}
function smoothSegment(S, i0, i1, roll, leak = 0, ym = { get: () => null }) {
  const kf = new LeanKF(roll, S[i0].A, true);
  for (let k = i0; k <= i1; k++) kf.step(k > i0 ? (S[k].t - S[k - 1].t) / 1000 : 0, k > i0 && roll ? roll * ((S[k].dr || 0) - leak * (S[k].dy || 0)) : 0, S[k].gq, S[k].A, S[k].kv || 0, k > i0 ? ym.get(k) : null);
  kf.smooth().forEach((x, k) => { S[i0 + k].l = clamp(x, -75, 75); });
}

export class Recorder {
  constructor({ onSample, onState, onCrash, crashDetection = true, cal, diag = null, gyroOrder } = {}) {
    this.onSample = onSample; this.onState = onState; this.onCrash = onCrash;
    // registrazione diagnostica (facoltativa): copia dei dati grezzi, vedi diag.js
    this.diag = diag;
    this.cal = cal !== undefined ? cal : loadCalibration();
    // senza calibrazione mancano gli assi della moto: niente piega, G né rilevamento caduta
    // (finché non si calibra da solo sul primo rettilineo, vedi AutoCal)
    this.wantCrash = crashDetection; this.crashDetection = crashDetection && !!this.cal;
    this.auto = new AutoCal(); this.autoCals = 0;
    // ordine degli assi del giroscopio: quello già trovato su questo telefono, se c'è
    this.gyro = new GyroOrder(gyroOrder !== undefined ? gyroOrder : loadGyroOrder());
    this.gyroGen = 0;   // cresce se l'ordine cambia durante il giro
    const s = this.cal?.signs || {};
    // i versi di imbardata e rollio valgono solo con l'ordine degli assi con cui sono stati imparati
    // (quelli salvati prima che l'ordine si verificasse erano con l'ordine della specifica)
    const sameOrder = (s.order || 'zxy') === this.gyro.order;
    this.sYaw = new SignLearner(sameOrder ? s.yaw : 0); this.sRoll = new SignLearner(sameOrder ? s.roll : 0); this.sLong = new SignLearner(s.long);
    this.samples = []; this.buffer = [];
    this.running = false;
    this.gps = null; this.lastFix = null; this.lastGpsSpeed = 0;
    this.v = 0; this.heading = null; this.pos = null; this.alt = null; this.corr = null;
    this.lean = 0; this.leanK = 0; this.gLat = 0; this.gLong = 0; this.along = 0;
    this.omega = 0; this.roll = 0; this.lastMotion = 0;
    this.prevLeanKt = 0; this._yawSign = undefined; this._rollInt = 0; this._rollHist = []; this._kA = 0; this._kVar = 0; this._kRaw = null; this._rollVoteT = -1e9;
    this._yawInt = 0; this._yawHist = []; this._cPrev = null; this._cu = 0; this._yawVoteT = -1e9;
    this.lastCourse = null;
    this._omegaAvg = 0; this._omegaN = 0; this._alongAvg = 0; this._alongN = 0;
    this.accMag = 1; this.tiltDeg = 0; this.sideTilt = 0;
    this.impactAt = 0; this.lastFastAt = 0; this.tippedSince = 0; this.stillSince = 0; this.crashArmed = true;
    this.accuracy = null; this.gpsCount = 0;
    this.fixHist = []; this.gpsAcc = 0;
    this.gyroBias = [0, 0, 0]; this.aSmooth = null; this.jitter = 1;
    // piega misurata: forza specifica negli assi della moto (filtrata), errore di montaggio
    // laterale imparato sui rettilinei, deriva residua del rollio
    this.fU = this.cal ? this.cal.g0 : G; this.fR = 0; this.offRaw = 0; this.leanAbs = 0;
    this.mountOff = this.cal?.mountOff || 0; this.straightS = 0;
    // "avanti" della moto negli assi del telefono. In calibrazione si prende il retro del telefono;
    // se il supporto è di lato e il telefono è girato verso il pilota, l'avanti vero è un altro e
    // frenate e accelerazioni finirebbero in parte nel laterale (piega sbagliata in staccata).
    // Si corregge confrontando in rettilineo l'accelerazione sentita con quella del GPS.
    this.fwd = this.cal ? this.cal.fwdAdj || this.cal.fwd : null;
    this.lat = this.cal ? unit(cross(this.cal.up, this.fwd)) : null;
    this.alS = [0, 0, 0]; this.alW = 0; this.alN = this.cal?.fwdAdj ? 8 : 0; this._linSum = [0, 0, 0]; this._linN = 0;
    this.acc = { kr: 0, or: 0, vb: 0, n: 0, dr: 0, dy: 0, dl: 0, kv: 0, kvn: 0, sw: 0, st: 0, tr: 0, rn: 0, rc: 0, md: 0, ln: 0, lc: 0, ra: 0, ran: 0, dv: 0, om: 0, kA: 0, kn: 0, ku: 0, ky: 0, kl: 0 };
    // piega dalla rotazione in curva dal vivo: verso verificato (vedi yawSet), ultimi intervalli
    this.sYawLean = new SignLearner(0); this._yWin = []; this.yawUsed = 0; this._yVote = 0; this._blat = 0; this._blat2 = 0; this._blatN = 0; this._blatS = 0; this._omS = 0;
    // telefono in alto, dal vivo (vedi fitHeight): altezza del giro prima col supporto, poi quella del giro
    this.hgt = { h0: this.cal?.height || 0, xx: 0, xy: 0, yy: 0, n: 0, h: 0, used: 0 };
    this.kf = new LeanKF(0, 0); this._kfT = null;
    // telefono sullo sterzo: già noto per questo supporto, o da scoprire da fermi (vedi steerCheck)
    // (finché l'ordine degli assi non è deciso si tiene il conto per entrambi)
    this.steerOn = !!this.cal?.steer; this.steerAcc = { xyz: { n: 0, u: 0, f: 0, a: [] }, zxy: { n: 0, u: 0, f: 0, a: [] } }; this._sw = {}; this.steerTilt = 0;
    // ritardo del GPS (vedi GpsLag) e storia recente di velocità, posizione e accelerazione
    // integrata, per confrontare ogni fix con lo stato di quando è stato misurato
    this.gpsLag = new GpsLag(loadGpsLag());
    this.hist = []; this._histT = -1e9; this._vi = 0;
    this.lastGoodSpdAt = null; this.prevSpd = null; this.goodSpd = null; this.vSig = 1;
    // qualità dei dati (frequenze reali, buchi, GPS): finisce nel giro salvato e nella diagnostica
    this.q = { imu: 0, imuGap: 0, imuLate: 0, imuLostMs: 0, imuMaxMs: 0, interval: null, fix: 0, dup: 0, acc: [], noSpeed: 0, coast: 0, rejected: 0, tsAge: [], ng: 0 };
    // orologio delle letture (vedi pace): arrivo e istante dell'ultima, passo medio, da quante si è in ritardo
    this.clk = { at: null, t: 0, T: 0, n: 0, odd: 0, late: 0, gap: 0, lost: 0 };
    this._lastRawFix = null;
    // fix GPS grezzi arrivati dall'ultimo campione salvato (per la rifinitura a fine giro, vedi refineMotion)
    this._fx = [];
  }

  // Calibrazione trovata in marcia (vedi AutoCal): da qui in poi piega, G e rilevamento caduta.
  // replaced: ce n'era già una, ma il supporto è stato spostato.
  adoptCal(mean, now) {
    const old = this.cal, cal = calibrationFrom(mean, old);
    cal.auto = true;
    if (old) {
      // i campioni già presi hanno gli angoli del supporto di prima: tengono la piega vista dal vivo
      for (const p of this.samples) for (const k of ['kr', 'or', 'vb', 'dr', 'dy', 'dl', 'sw', 'st', 'tr', 'gq', 'gl', 'ra', 'dv']) delete p[k];
      // i versi dipendono dal telefono, non da come è girato: valgono ancora, salvo smentita delle curve
      if (!cal.signs) cal.signs = { yaw: this.sYaw.known ? this.sYaw.value : 0, roll: this.sRoll.known ? this.sRoll.value : 0, long: this.sLong.known ? this.sLong.value : 0, order: this.gyro.order };
    }
    this.cal = cal; this.autoCals++; this.crashDetection = this.wantCrash;
    this.fwd = cal.fwdAdj || cal.fwd; this.lat = unit(cross(cal.up, this.fwd));
    this.alS = [0, 0, 0]; this.alW = 0; this.alN = cal.fwdAdj ? 8 : 0;
    this.fU = cal.g0; this.fR = 0; this.offRaw = 0; this.mountOff = 0; this.straightS = 0; this.tiltDeg = 0; this.sideTilt = 0;
    this.lean = 0; this.leanK = 0; this.kf.reset(this.sRoll.known ? this.sRoll.value : 0, 0); this._kfT = null;
    this._yWin = []; this._blat = 0; this._blat2 = 0; this._blatN = 0; this.hgt = { h0: 0, xx: 0, xy: 0, yy: 0, n: 0, h: 0, used: 0 };
    this._rollHist = []; this._kA = 0; this._kRaw = null; this._yawHist = []; this._gz = null; this._rLP = null; this._wfPrev = null; this._wlPrev = null;
    for (const k in this.acc) this.acc[k] = 0;
    try { saveCalibration(cal); } catch {}
    if (this.diag) this.diag.event('autocal', { up: cal.up, moved: !!old });
    this.onState && this.onState({ autocal: old ? 'moved' : 'new' });
  }
  // secondi buoni raccolti e necessari, per il cruscotto (null se la calibrazione c'è)
  get autoProgress() { return this.cal || !this.motionSeen ? null : [this.auto.good.length, AUTOCAL.need]; }
  get motionSeen() { return !!this._firstMotion; }

  async start(resume) {
    this.running = true;
    if (resume) {
      const meta = await idb.getMeta('rec');
      const chunks = await idb.allChunks();
      this.t0 = meta.t0; this.samples = chunks.flat();
      const last = this.samples[this.samples.length - 1];
      if (last) { this.pos = [last.la, last.lo]; this.v = last.s / 3.6; }
    } else {
      await idb.clearChunks();
      this.t0 = Date.now();
      this.samples = [];
    }
    // un solo istante per evento: registratore e copia diagnostica vedono lo stesso tempo
    // con la registrazione diagnostica si misura anche quanto costa ogni parte (consumi)
    this._onMotion = e => { const now = performance.now(); if (this.diag) this.diag.motion(e, now); this.motion(e, now); if (this.diag) this.diag.cost('motion', performance.now() - now); };
    window.addEventListener('devicemotion', this._onMotion);
    // orologio dei campioni: quello dei sensori (performance.now), non quello di sistema, che può saltare
    this.p0 = performance.now() - (Date.now() - this.t0);
    this.gps = navigator.geolocation.watchPosition(p => { const now = performance.now(); if (this.diag) this.diag.fix(p, now); this.fix(p, now); if (this.diag) this.diag.cost('gps', performance.now() - now); }, e => this.gpsError(e),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    this.tick = setInterval(() => { const t = performance.now(); this.emit(); if (this.diag) this.diag.cost('tick', performance.now() - t); }, 100);
    if (this.diag) this.diag.startPerf();
    this.flush = setInterval(() => this.persist(), 5000);
  }

  async stop() {
    this.running = false;
    clearInterval(this.tick); clearInterval(this.flush);
    window.removeEventListener('devicemotion', this._onMotion);
    if (this.gps != null) navigator.geolocation.clearWatch(this.gps);
    await this.persist();
    this.saveSigns();
    if (this.diag) { this.diag.stopPerf(); this.diag.event('stop'); await this.diag.flush({ ended: true, ...this.diagSummary() }); }
    const samples = this.finalize();
    return { t0: this.t0, samples, quality: this.quality() };
  }

  // Qualità dei dati del giro: frequenze reali, buchi, GPS (vedi docs/SENSORI.md)
  quality() {
    const Q = this.q, pct = (a, p) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(p * b.length))]; };
    // tempo con i sensori attivi (le pause oltre 5 s, app in secondo piano, non contano)
    const dur = Q.activeMs ? Q.activeMs / 1000 : null;
    const r1 = x => x == null ? null : Math.round(x * 10) / 10;
    const rf = lastRefine();
    return {
      v: 1,
      imu: { n: Q.imu, hz: dur ? r1(Q.imu / dur) : null, interval: Q.interval, gaps: Q.imuGap, late: Q.imuLate, lost_s: r1(Q.imuLostMs / 1000), max_ms: Math.round(Q.imuMaxMs) },
      gps: { n: Q.fix, hz: dur ? Math.round(Q.fix / dur * 100) / 100 : null, dup: Q.dup, acc50: r1(pct(Q.acc, 0.5)), acc95: r1(pct(Q.acc, 0.95)), no_speed: Q.noSpeed, coast: Q.coast,
        rejected: Q.rejected, ts_age_ms: Q.tsAge.length ? Math.round(pct(Q.tsAge, 0.5)) : null, lag: this.gpsLag.summary() },
      blind: Q.ng, leak: rf ? { used: rf.leak, fit: rf.fit, first: rf.first ?? null, steps: rf.steps ?? 0, failed: !!rf.failed } : null,
      // piega dalla rotazione in curva: verso verificato sul giro (finestre d'accordo / totali), campioni usati
      yaw_lean: rf?.yaw ? { ...rf.yaw, live: this.yawUsed } : null,
      // telefono in alto: altezza efficace stimata (m) e se è stata tolta
      height: rf?.height ? { h: rf.height.h ?? null, se: rf.height.se ?? null, n: rf.height.n, used: !!rf.height.ok } : null,
      // velocità e posizione a fine giro: fix con velocità usati e scartati, tratti con la rotta rifinita
      motion: rf && LAST_MOTION?.segs ? { fixes: LAST_MOTION.fixes, dropped: LAST_MOTION.dropped, pos: LAST_MOTION.pos, head: LAST_MOTION.head } : null,
    };
  }

  // A fine giro: i campioni presi con un verso poi rivelatosi sbagliato vengono raddrizzati e la
  // piega viene ricalcolata su tutta la registrazione con i versi definitivi.
  // stato che serve alla fine giro (versi, errore di montaggio, sterzo)
  finishState() {
    return { yaw: this.sYaw.value, long: this.sLong.value, roll: this.sRoll.known ? this.sRoll.value : 0, mountOff: this.mountOff, steer: this.steerOn, lag: this.gpsLag.lag };
  }
  finalize() {
    try { localStorage.removeItem(FIN_KEY); } catch {}
    const out = finishSamples(this.samples, this.finishState());
    // altezza del telefono stimata sul giro: col supporto vale anche al giro dopo (la si tiene nella
    // calibrazione, una nuova calibrazione la azzera). Sui giri del 16/12, stesso supporto: 0,31 e 0,33 m
    const h = LAST_REFINE?.height;
    if (this.cal && h?.ok) { this.cal.height = h.h; try { saveCalibration(this.cal); } catch {} }
    return out;
  }

  saveSigns() {
    if (!this.cal) return;
    this.cal.signs = {
      yaw: this.sYaw.known ? this.sYaw.value : 0,
      roll: this.sRoll.known ? this.sRoll.value : 0,
      long: this.sLong.known ? this.sLong.value : 0,
      order: this.gyro.order,
    };
    // errore di montaggio: si tiene quando è stato misurato su abbastanza rettilineo
    if (this.straightS > 20) this.cal.mountOff = Math.round(this.mountOff * 10) / 10;
    if (this.steerAcc[this.gyro.order].n >= 4) this.cal.steer = this.steerOn;
    if (this.alN >= 8 && this.fwd) this.cal.fwdAdj = this.fwd.map(x => Math.round(x * 1e4) / 1e4);
    try { saveCalibration(this.cal); } catch {}
  }

  // stato appreso, per la registrazione diagnostica
  diagSummary() {
    return { learned: { yaw: this.sYaw.known ? this.sYaw.value : 0, roll: this.sRoll.known ? this.sRoll.value : 0, long: this.sLong.known ? this.sLong.value : 0,
      mountOff: Math.round(this.mountOff * 10) / 10, straightS: Math.round(this.straightS), fwd: this.fwd, alN: this.alN,
      gyroBias: this.gyroBias.map(b => Math.round(b / RAD * 100) / 100), gyro: this.gyro.summary(),
      steer: (S => ({ on: this.steerOn, n: S.n, tilt: S.n ? Math.round(steerMedian(S) * 10) / 10 : null }))(this.steerAcc[this.gyro.order]) } };
  }

  async persist() {
    // i versi imparati si salvano subito: se la pagina viene chiusa non vanno persi
    if (this.running && (this.sYaw.known || this.sLong.known)) this.saveSigns();
    if (this.diag && this.running) this.diag.flush(this.diagSummary());
    // per rifinire il giro anche se si interrompe (telefono spento): vedi finishStored
    if (this.running) try { localStorage.setItem(FIN_KEY, JSON.stringify(this.finishState())); } catch {}
    if (!this.buffer.length) return;
    const rows = this.buffer; this.buffer = [];
    try { await idb.addChunk(rows); } catch { this.buffer = rows.concat(this.buffer); }
  }

  gpsError(e) {
    if (this.diag) this.diag.event('gpsErr', e.code);
    this.onState && this.onState({ gpsError: e.code === 1 ? $t('Permesso GPS negato.') : $t('Segnale GPS assente.') });
  }

  // Storia recente (ogni 50 ms, 4 s): velocità, posizione e velocità integrata dall'accelerometro.
  // Serve a confrontare un fix con lo stato di quando è stato misurato (vedi GpsLag).
  histAt(t) {
    const H = this.hist;
    if (!H.length) return null;
    // dopo l'ultima voce: lo stato di adesso
    if (t >= H[H.length - 1].t) return this.pos ? { t, v: this.v, vi: this._vi, la: this.pos[0], lo: this.pos[1] } : null;
    let i = H.length - 1; while (i > 0 && H[i - 1].t > t) i--;
    if (i === 0) return H[0].t <= t ? H[0] : null;
    const a = H[i - 1], b = H[i], f = (t - a.t) / (b.t - a.t || 1);
    return { t, v: a.v + (b.v - a.v) * f, vi: a.vi + (b.vi - a.vi) * f, la: a.la + (b.la - a.la) * f, lo: a.lo + (b.lo - a.lo) * f };
  }

  fix(p, now = performance.now()) {
    const c = p.coords;
    this.accuracy = c.accuracy; this.gpsCount++;
    // qualità: fix ripetuti (stessa posizione e precisione), precisione, velocità mancante
    const Q = this.q, raw = this._lastRawFix;
    Q.fix++;
    if (raw && raw.la === c.latitude && raw.lo === c.longitude && raw.acc === c.accuracy) Q.dup++;
    this._lastRawFix = { la: c.latitude, lo: c.longitude, acc: c.accuracy };
    if (isFinite(c.accuracy) && Q.acc.length < 20000) Q.acc.push(c.accuracy);
    if (!(c.accuracy <= 50)) { this.onState && this.onState({ accuracy: c.accuracy }); return; }
    // istante della misura: quello del fix, se il browser lo dà ed è plausibile, altrimenti l'arrivo
    let tm = now;
    if (isFinite(p.timestamp) && typeof performance.timeOrigin === 'number') {
      const ft = p.timestamp - performance.timeOrigin;
      if (ft <= now + 50 && now - ft < 5000) { tm = Math.min(ft, now); if (Q.tsAge.length < 5000) Q.tsAge.push(now - tm); }
    }
    const f = { la: c.latitude, lo: c.longitude, t: now, al: c.altitude != null && isFinite(c.altitude) ? c.altitude : null };
    const sensors = this.lastMotion && now - this.lastMotion < 1000;
    const imu = sensors && this.sLong.known && this.sideTilt <= 50;
    let gpsSpeed = valid(c.speed) ? c.speed : null;
    const hadSpeed = gpsSpeed != null;
    if (!hadSpeed) Q.noSpeed++;
    // Fix senza velocità e poco precisi: in galleria il telefono continua a dare posizioni
    // estrapolate (rotta fissa, precisione che peggiora di mezzo metro al secondo, nessuna
    // velocità). La velocità ricavata dagli spostamenti di quei punti è inventata (17/12, galleria
    // prima di piazza Sannazaro: 75-90 km/h mentre si rallentava): con l'accelerometro si va avanti
    // da soli.
    const coast = !hadSpeed && c.accuracy > 10;
    if (coast) { Q.coast++; f.coast = 1; }
    if (gpsSpeed == null && !(coast && imu)) {
      // velocità dagli spostamenti. Da fermi il punto GPS "balla" di qualche metro: uno spostamento
      // dentro l'incertezza vale zero, e tra l'ultimo secondo e gli ultimi 4 si prende il minore
      // (dopo un'interruzione il punto precedente è vecchio: dividere per tutto quel tempo darebbe
      // una velocità bassissima, e si tiene l'ultima nota finché arriva il fix successivo)
      const est = h => {
        const dt = h ? (now - h.t) / 1000 : 0;
        if (!(dt > 0.2) || dt > 5) return null;
        const d = dist(h.la, h.lo, f.la, f.lo);
        return d < clamp(c.accuracy || 0, 3, 10) ? 0 : d / dt;
      };
      const near = est(this.lastFix), far = est(this.fixHist.find(h => now - h.t < 4500));
      gpsSpeed = near == null ? (far ?? this.lastGpsSpeed ?? 0) : far == null ? near : Math.min(near, far);
    }
    this.fixHist.push(f); if (this.fixHist.length > 6) this.fixHist.shift();
    // Velocità del GPS da usare? Con l'accelerometro attivo si confronta con la stima di quando il
    // fix è stato misurato (ritardo compreso, vedi GpsLag), e si scarta solo ciò che è fisicamente
    // impossibile: un salto rispetto all'ultima velocità buona oltre 1 G più 2 m/s. Dopo un buco
    // (galleria, oltre 5 s senza velocità buona) i primi fix sono poco precisi e la loro velocità
    // può essere sbagliata di molto (17/12, uscita della galleria prima di piazza Sannazaro: 117 e
    // 97 km/h a una rotonda fatta a circa 40): si usano con un'incertezza larga (vSig), così la
    // piega si affida al giroscopio finché arriva un fix preciso.
    const lagMs = this.gpsLag.lag * 1000;
    const then = this.histAt(tm - lagMs);
    let spdOk = gpsSpeed != null, rough = false;
    if (gpsSpeed != null && imu) {
      const G0 = this.goodSpd, since = this.lastGoodSpdAt == null ? 0 : (now - this.lastGoodSpdAt) / 1000;
      if (since > 5) rough = c.accuracy > 15;     // dopo un buco: il primo fix preciso vale comunque
      else if (G0 && hadSpeed && Math.abs(gpsSpeed - G0.v) > G * (tm - G0.t) / 1000 + 2) spdOk = false;
      if (!spdOk) Q.rejected++;
    }
    if (hadSpeed) {
      const cur = this.histAt(tm - lagMs);
      // ritardo del GPS: Δv del GPS contro Δv dell'accelerometro negli intervalli spostati
      const P = this.prevSpd;
      if (P && this.sLong.known && sensors && c.accuracy <= 15 && P.acc <= 15 && tm - P.t > 500 && tm - P.t < 1500) {
        const dvg = gpsSpeed - P.v;
        this.gpsLag.add(dvg, L => { const a = this.histAt(tm - L * 1000), b = this.histAt(P.t - L * 1000); return a && b ? a.vi - b.vi : null; });
      }
      this.prevSpd = { t: tm, v: gpsSpeed, vi: cur ? cur.vi : this._vi, acc: c.accuracy };
    }
    // rotta: dal GPS se affidabile, altrimenti tra due fix
    let course = (valid(c.heading) && gpsSpeed > 2 && !coast) ? c.heading : null, rawCourse = course;
    if (course == null && !coast && this.lastFix && now - this.lastFix.t < 5000 && dist(this.lastFix.la, this.lastFix.lo, f.la, f.lo) > 3) {
      // la direzione tra due fix vale a metà strada: si recupera mezzo intervallo di rotazione
      const half = (now - this.lastFix.t) / 2000;
      rawCourse = bearing(this.lastFix.la, this.lastFix.lo, f.la, f.lo);
      course = (rawCourse + (this.sYaw.known ? this.sYaw.value * this.omega / RAD * half : 0) + 360) % 360;
    }
    this.yawVote(now, rawCourse, gpsSpeed);
    this.autoCalFix(now, rawCourse, coast ? null : gpsSpeed, hadSpeed);
    // apprendimento segni: imbardata misurata vs variazione di rotta GPS; accelerazione vs dv/dt GPS
    if (this.lastFix) {
      const dt = (now - this.lastFix.t) / 1000;
      if (dt > 0.3 && dt < 3) {
        let gyroRate = null;
        if (course != null && this.lastCourse != null && gpsSpeed > 5 && this._omegaN) {
          let dc = course - this.lastCourse; dc = ((dc + 540) % 360) - 180;
          const rate = dc / dt;
          if (Math.abs(rate) > 6 && Math.abs(rate) < 90) gyroRate = rate;
        }
        this.gyro.fix(gyroRate);
        const dv = (gpsSpeed - this.lastGpsSpeed) / dt;
        if (spdOk && hadSpeed && Math.abs(dv) > 0.8 && gpsSpeed > 3 && this._alongN) this.sLong.add(dv, this._alongAvg / this._alongN);
        // allineamento dell'avanti: solo in rettilineo (moto dritta) e con un'accelerazione vera
        if (spdOk && hadSpeed && this.cal && Math.abs(dv) > 0.8 && gpsSpeed > 5 && this._linN > 5 && this._omegaN && Math.abs(this._omegaAvg / this._omegaN) < 3 * RAD && this.sideTilt < 30) {
          const up = this.cal.up, la = scale(this._linSum, 1 / this._linN);
          this.alS = add(this.alS, scale(sub(la, scale(up, dot(la, up))), dv));
          this.alW += dv * dv; this.alN++;
          if (this.alN >= 8 && this.alW > 30 && norm(this.alS) > 0) {
            // il verso dell'accelerometro cambia tra telefoni: si sceglie quello vicino al retro del telefono
            let c = unit(this.alS); if (dot(c, this.cal.fwd) < 0) c = scale(c, -1);
            if (dot(c, this.cal.fwd) > Math.cos(50 * RAD)) {
              const f = add(this.fwd, scale(sub(c, this.fwd), 0.3));
              this.fwd = unit(sub(f, scale(up, dot(f, up))));
              this.lat = unit(cross(up, this.fwd));
            }
          }
        }
        this.gpsAcc = spdOk ? clamp(dv, -15, 15) : 0;
      } else this.gpsAcc = 0;
    }
    this._omegaAvg = 0; this._omegaN = 0; this._alongAvg = 0; this._alongN = 0; this._linSum = [0, 0, 0]; this._linN = 0;
    this.checkGyroOrder();
    // fusione velocità: il GPS corregge l'integrazione dell'accelerometro (che parte solo
    // quando se ne conosce il verso: prima conta il GPS e basta). Il confronto è con la velocità
    // stimata all'istante della misura: la correzione si somma a quella di adesso.
    if (!imu) { if (gpsSpeed != null && !(coast && sensors && this.sLong.known)) this.v = gpsSpeed; }
    else if (gpsSpeed != null && spdOk) {
      const since = this.lastGoodSpdAt == null ? 0 : (now - this.lastGoodSpdAt) / 1000;
      if (rough) {
        // fix poco preciso dopo un buco: si prende, ma resta "da confermare"
        this.v = Math.max(0, gpsSpeed); this.vSig = Math.max(this.vSig, 3 + c.accuracy / 4);
      } else {
        const ref = then ? then.v : this.v;
        // dopo un buco si riparte dalla velocità del GPS (più quel che l'accelerometro ha visto da
        // quando il fix è stato misurato); altrimenti la si avvicina
        if (since > 5) this.v = Math.max(0, gpsSpeed + (then ? this._vi - then.vi : 0));
        else this.v = Math.max(0, this.v + (c.accuracy < 10 ? 0.6 : 0.4) * (gpsSpeed - ref));
        this.lastGoodSpdAt = now; this.vSig = c.accuracy < 10 ? 0.5 : 1;
        if (hadSpeed) this.goodSpd = { t: tm, v: gpsSpeed };
      }
    }
    if (!imu) { this.vSig = 1; if (gpsSpeed != null) { this.lastGoodSpdAt = now; if (hadSpeed) this.goodSpd = { t: tm, v: gpsSpeed }; } }
    if (course != null) this.heading = course;
    // posizione: il GPS riallinea la stima; l'errore (rispetto a dove si era quando il fix è stato
    // misurato) viene assorbito in mezzo secondo (niente zigzag)
    if (!this.pos) this.pos = [f.la, f.lo];
    else {
      const ref = this.histAt(tm - lagMs);
      const err = dist(this.pos[0], this.pos[1], f.la, f.lo);
      if (err > 30 + (ref ? this.v * this.gpsLag.lag : 0) || !sensors) { this.pos = [f.la, f.lo]; this.corr = null; }
      else this.corr = { la: (f.la - (ref ? ref.la : this.pos[0])) * 0.8, lo: (f.lo - (ref ? ref.lo : this.pos[1])) * 0.8, left: 0.5 };
    }
    if (f.al != null) this.alt = f.al;
    if (course != null) this.lastCourse = course;
    this.lastGpsSpeed = imu && !spdOk ? this.v : gpsSpeed ?? this.v;
    this.lastFix = f; this.lastFixAcc = c.accuracy;
    // rotta del GPS solo se data dal telefono (non quella tra due fix, che vale a metà intervallo)
    this._fx.push({ tm, v: hadSpeed ? c.speed : null, la: f.la, lo: f.lo, a: c.accuracy, c: coast ? 1 : 0, h: (valid(c.heading) && gpsSpeed > 2 && !coast) ? Math.round(c.heading * 10) / 10 : null });
    if (this.lastGpsSpeed > 15 / 3.6) this.lastFastAt = now;
    this.onState && this.onState({ accuracy: c.accuracy, gpsOk: true });
  }

  // calibrazione da soli e controllo del supporto, una volta al secondo (vedi AutoCal)
  autoCalFix(now, course, speed, had) {
    const P = this._acP, dt = P ? (now - P.t) / 1000 : 0;
    this._acP = { t: now, course, speed };
    let rate = null, dv = null;
    if (P && dt > 0.3 && dt < 2.5 && had && speed != null && P.speed != null) {
      dv = (speed - P.speed) / dt;
      if (course != null && P.course != null) rate = (((course - P.course + 540) % 360) - 180) / dt;
    }
    const mean = this.auto.fix(speed ?? 0, rate, dv, !!this.cal);
    if (!mean) return;
    if (this.cal) {
      const u = dot(mean, this.cal.up), side = Math.atan2(dot(mean, this.cal.lat), u) / RAD, fore = Math.atan2(dot(mean, this.cal.fwd), u) / RAD;
      if (Math.abs(side) < AUTOCAL.moved && Math.abs(fore) < AUTOCAL.tilted) return;
    }
    this.auto.clear();
    this.adoptCal(mean, now);
  }

  // Orologio delle letture. Quando la pagina si blocca un attimo (il telefono è occupato a disegnare, un video ricomincia) le letture
  // non si perdono: arrivano in ritardo, tutte insieme. Giri veri del 23/12: 266 blocchi da 50-190 ms, 265 senza una lettura in meno.
  // Con l'ora d'arrivo la prima varrebbe tutto il blocco e le altre niente, e in un cambio di piega veloce sono gradi: qui ognuna torna
  // al suo passo. Se dopo il blocco la raffica non c'è (un browser che le letture in ritardo le butta), alla lettura dopo si recupera il
  // tempo mancante, com'era prima. Il passo si misura, non si legge dal telefono: c'è chi lo dichiara in secondi e chi in millisecondi.
  pace(now) {
    const c = this.clk, gap = c.at == null ? 0 : now - c.at, first = c.at == null;
    c.at = now; c.gap = gap; c.lost = 0;
    if (first || gap > 2000 || gap < 0) { c.late = 0; return (c.t = now); }            // si riparte (app in secondo piano): niente da recuperare
    if (c.n < 60) { c.T += (gap - c.T) / ++c.n; return (c.t = now); }
    if (gap > c.T / 2 && gap < c.T * 1.5) { c.T += (gap - c.T) / 300; c.odd = 0; } else if (++c.odd > 60) { c.n = 0; c.odd = 0; }      // passo cambiato davvero: si rimisura
    const want = c.t + c.T;
    if (now - want <= c.T * 0.75) { c.late = 0; return (c.t = now); }
    if (!c.late++ || gap < c.T / 2) return (c.t = want);                                // in ritardo, o dentro la raffica
    c.lost = now - c.t; c.late = 0; return (c.t = now);                                 // niente raffica: quel tempo non l'ha visto nessuno
  }

  motion(e, now = performance.now()) {
    const ag = e.accelerationIncludingGravity, rr = e.rotationRate;
    if (!ag || ag.x == null) return;
    now = this.pace(now);
    if (!this._firstMotion) this._firstMotion = now;
    const a = [ag.x, ag.y, ag.z];
    this.accMag = norm(a) / G;
    const cal = this.cal;
    this.auto.motion(a, rr);
    // Senza calibrazione i sensori non entrano nella fusione: lastMotion resta fermo così
    // fix() ed emit() usano il solo GPS (altrimenti la posizione non avanzerebbe).
    if (!cal) return;
    // qualità: letture, blocchi oltre 50 ms (a 60 Hz ne arriva una ogni 16-17 ms) e quanti solo in ritardo, intervallo dichiarato
    const Q = this.q;
    Q.imu++;
    if (Q.interval == null && isFinite(e.interval)) Q.interval = Math.round(e.interval * 100) / 100;
    if (this.lastMotion) {
      const { gap, lost } = this.clk;
      if (gap > 50 && gap < 5000) { Q.imuGap++; Q.imuLate++; if (gap > 2000) { Q.imuLate--; Q.imuLostMs += gap; } }
      if (lost > 50) { Q.imuLate--; Q.imuLostMs += lost; }        // il blocco contato alla lettura prima non era un ritardo: le letture mancano
      if (gap < 5000) { Q.imuMaxMs = Math.max(Q.imuMaxMs, gap); Q.activeMs = (Q.activeMs || 0) + gap; }
    }
    const dt = this.lastMotion ? Math.min(0.1, Math.max(0.001, (now - this.lastMotion) / 1000)) : 0.016;
    this.lastMotion = now;
    // tremolio: scarto dalla media lenta (quasi zero solo con il telefono immobile e il motore spento)
    if (!this.aSmooth) this.aSmooth = a;
    this.aSmooth = add(this.aSmooth, scale(sub(a, this.aSmooth), lp(dt, 0.5)));
    this.jitter += (norm(sub(a, this.aSmooth)) - this.jitter) * lp(dt, 1);
    // urto: conta solo mentre si va (staccare il telefono dal supporto da fermi non è una caduta)
    if (this.accMag > CRASH.impactG && (this.lastGpsSpeed > CRASH.impactMinKmh / 3.6 || now - this.lastFastAt < 5000)) this.impactAt = now;
    // inclinazione rispetto alla moto dritta: totale (caduta) e laterale (moto sdraiata)
    const tilt = Math.acos(clamp(dot(unit(a), cal.up), -1, 1)) / RAD;
    this.tiltDeg += (tilt - this.tiltDeg) * lp(dt, 0.2);
    const side = Math.abs(Math.atan2(dot(a, this.lat), dot(a, cal.up))) / RAD;
    this.sideTilt += (side - this.sideTilt) * lp(dt, 0.2);
    // accelerazione lineare lungo l'asse di marcia
    const lin = (e.acceleration && e.acceleration.x != null) ? [e.acceleration.x, e.acceleration.y, e.acceleration.z]
      : sub(a, scale(cal.up, cal.g0));
    // verticale vera negli assi del telefono: la gravità stimata dal telefono (a − accelerazione senza gravità)
    if (e.acceleration && e.acceleration.x != null) {
      const gz = sub(a, lin), n = norm(gz);
      if (n > 5) { const u = scale(gz, 1 / n); this._gz = this._gz ? unit(add(this._gz, scale(sub(u, this._gz), lp(dt, 0.15)))) : u; }
    }
    let wfU;
    const along = clamp(dot(lin, this.fwd), -15, 15);
    this._linSum = add(this._linSum, lin); this._linN++;
    this.along += (along - this.along) * lp(dt, 0.1);
    this._alongAvg += this.along; this._alongN++;
    // velocità angolari (gradi/s → rad/s) negli assi della moto
    if (rr && rr.alpha != null) {
      const halted = this.lastFix && now - this.lastFix.t < 3000 && this.lastGpsSpeed < 0.7 && this.v < 0.7;
      // ordine degli assi: da fermi confronta gravità e giroscopio (vedi GyroOrder)
      if (!this.gyro.decided) { this.gyro.motion(rr, a, cal.up, dt, now, halted); if (halted) this.checkGyroOrder(); }
      const w0 = scale(this.gyro.map(rr), RAD);
      // deriva del giroscopio: a moto ferma e dritta, col telefono nel supporto, la rotazione vera
      // è zero e quel che si legge è errore. Basta qualche secondo a un semaforo.
      // (fino a 20° dalla calibrazione: anche se è stata fatta con la moto un po' storta)
      if (halted && this.tiltDeg < 20 && Math.max(Math.abs(w0[0]), Math.abs(w0[1]), Math.abs(w0[2])) < 5 * RAD) {
        const k = lp(dt, 2);
        this.gyroBias = this.gyroBias.map((b, i) => clamp(b + (w0[i] - b) * k, -2 * RAD, 2 * RAD));
      }
      const w = sub(w0, this.gyroBias);
      const wu = dot(w, cal.up), wl = dot(w, this.lat), wf = dot(w, this.fwd);
      let om;
      if (this.sYaw.known) {
        // rotazione attorno alla verticale vera: con la moto piegata di φ la verticale sta tra
        // l'asse "su" e quello laterale della moto. Così il beccheggio sulle buche pesa poco.
        const phi = (this.lean - this.mountOff) * RAD;  // piega rispetto agli assi della calibrazione
        om = Math.cos(phi) * wu + Math.sin(phi) * wl;
      } else {
        om = Math.sign(wu || 1) * Math.hypot(wu, wl);
      }
      this.omega += (om - this.omega) * lp(dt, 0.05);
      // rumore del giroscopio sul rollio: la differenza tra due letture vicine è quasi tutta
      // rumore (la piega vera cambia poco in 1/60 s); serve a pesare il giroscopio (vedi gq)
      if (this._wfPrev != null && dt < 0.05) { const d = (wf - this._wfPrev) / RAD; this.acc.rn += d * d; this.acc.rc++; this.acc.md += dt; }
      this._wfPrev = wf;
      // stesso rumore sull'asse laterale (per la piega dalla rotazione in curva, vedi yawMeasure)
      if (this._wlPrev != null && dt < 0.05) { const d = (wl - this._wlPrev) / RAD; this.acc.ln += d * d; this.acc.lc++; }
      this._wlPrev = wl;
      this.acc.ky += wu / RAD * dt; this.acc.kl += wl / RAD * dt;
      // (la quota d'imbardata finita nel rollio si toglie solo a fine giro, vedi refineLean)
      // Rollio 3D: derivata della piega atan2(z·lat, z·su) con z la verticale vera negli assi del
      // telefono (ż = z × ω): ω_avanti − z1·(ω_su·z3 + ω_lat·z2)/(z2² + z3²). Il secondo termine è
      // l'imbardata che entra nel giroscopio "avanti" quando quell'asse non è orizzontale (salita,
      // discesa, assetto): era la quota d'imbardata dei giri veri (6-17%). z1 dalla gravità del
      // telefono; la piega nel termine d'imbardata è quella del filtro, come per omega.
      let u = wf;
      if (LEAN3D.on && this._gz) {
        const z1 = clamp(dot(this._gz, this.fwd), -0.5, 0.5), c = Math.sqrt(1 - z1 * z1);
        if (this.sYaw.known) {
          const phi = (this.lean - this.mountOff) * RAD;
          u = wf - z1 * (Math.cos(phi) * wu + Math.sin(phi) * wl) / c;
        } else {
          const z2 = dot(this._gz, this.lat), z3 = dot(this._gz, cal.up), d = z2 * z2 + z3 * z3;
          if (d > 0.25) u = wf - z1 * (wu * z3 + wl * z2) / d;
        }
      }
      this.roll = u; wfU = u;
      // accelerazione del rollio filtrata come la forza laterale (vedi fitHeight): derivata del
      // rollio passato nello stesso filtro (per un filtro del primo ordine y' = (x − y) / τ)
      if (this._rLP == null) this._rLP = wf;
      this.acc.ra += (wf - this._rLP) / 0.15; this.acc.ran++;
      this._rLP += (wf - this._rLP) * lp(dt, 0.15);
      this._wfRaw = wfU; this._wuRaw = wu; this._wlRaw = wl;
      this._omegaAvg += this.omega; this._omegaN++;
      this._yawInt += this.omega * dt;
      this.steerCheck(this.gyro.order, wu, wf, wl, dt, now, halted);
      if (!this.gyro.decided) {
        const k = this.gyro.order === 'xyz' ? 'zxy' : 'xyz', wo = sub(scale(ORDERS[k](rr), RAD), this.gyroBias);
        this.steerCheck(k, dot(wo, cal.up), dot(wo, this.fwd), dot(wo, this.lat), dt, now, halted);
      }
    }
    // velocità tra un fix e l'altro: integra l'accelerazione longitudinale (non con la moto a terra)
    // Velocità tra un fix e l'altro: integra l'accelerazione longitudinale (non con la moto a terra).
    // Senza una velocità GPS buona da oltre 3 s (galleria, fix scartati) l'integrazione si ferma:
    // l'errore dell'accelerometro (pendenza, beccheggio) in 20 s porterebbe la velocità a zero o al
    // doppio (17/12: 3,6 km/h in galleria). La velocità resta quella e se ne tiene l'incertezza.
    const blindS = this.lastGoodSpdAt == null ? 0 : (now - this.lastGoodSpdAt) / 1000;
    if (this.sLong.known && this.v > 1 && this.sideTilt < 50 && blindS < 3) this.v = Math.max(0, this.v + this.sLong.value * this.along * dt);
    // incertezza della velocità (m/s): cresce senza GPS, 0,5-1 dopo un fix buono
    if (this.sLong.known) this.vSig = Math.min(30, this.vSig + (blindS < 3 ? 0.3 : 1.5) * dt);
    // velocità integrata dall'accelerometro (senza vincoli, serve solo per differenze) e storia recente
    if (this.sLong.known) this._vi += this.sLong.value * this.along * dt;
    if (now - this._histT >= 50 && this.pos) {
      this._histT = now;
      this.hist.push({ t: now, v: this.v, vi: this._vi, la: this.pos[0], lo: this.pos[1] });
      while (this.hist.length > 2 && now - this.hist[0].t > 4500) this.hist.shift();
    }
    const v = this.v;
    const ys = this.sYaw.value;
    if (this._yawSign !== undefined && this._yawSign !== ys) {
      // verso appena appreso: la stima in corso si ricalcola subito, e il rollio va reimparato
      // perché era stato confrontato con una piega di segno sbagliato
      this.leanK = -this.leanK; this.gLat = -this.gLat; this.steerTilt = -this.steerTilt; this._rollHist = []; this._kA = -this._kA; this._kRaw = null;
      this.lean = this.leanK - (this.offRaw - this.mountOff);
      this.sRoll = new SignLearner(0); this.kf.reset(0, this.lean); this.sYawLean = new SignLearner(0); this._yWin = []; this._glS = null;
    }
    this._yawSign = ys;
    const omega = ys * this.omega;  // + = curva a destra
    // piega "cinematica" φk: inclinazione della forza che si sente in curva (gravità + centripeta)
    const leanK = v > 1.5 ? Math.atan(v * omega / G) / RAD : 0;
    // quanto è incerta φk per l'incertezza della velocità: dφk/dv · σv (°), poi al quadrato
    { const x = v * omega / G, sk = Math.abs(omega) / G / (1 + x * x) * this.vSig / RAD; this.acc.kv += sk * sk; this.acc.kvn++; }
    this.leanK += (leanK - this.leanK) * lp(dt, 0.05);
    // verso del rollio: in un secondo la variazione di φk confrontata col rollio integrato.
    // φk porta il rumore delle vibrazioni (imbardata × velocità): su intervalli brevi il rumore
    // vince, in un secondo un ingresso o un'uscita di curva (decine di gradi) si vede bene.
    // Finestre di 1 s che scorrono di 0,1 s; votano solo i cambi di piega netti, a velocità vera
    // per tutto l'intervallo.
    // Con le vibrazioni vere φk è molto rumoroso (a 100 km/h decine di gradi a ogni lettura): si
    // confrontano medie brevi, la soglia sale col rumore misurato, e dopo un voto si aspetta che la
    // finestra sia per metà nuova (se no un solo sobbalzo varrebbe dieci voti).
    this._rollInt += this.roll * dt;
    this._kA += (this.leanK - this._kA) * lp(dt, 0.15);
    // rumore di φk: la differenza tra due letture vicine (1/60 s) è quasi tutta rumore; la media
    // _kA (0,15 s) ne tiene circa dt / 0,3
    if (this._kRaw != null && dt < 0.05) this._kVar += (((leanK - this._kRaw) ** 2 / 2) * dt / 0.3 - this._kVar) * lp(dt, 3);
    this._kRaw = leanK;
    if (now - this.prevLeanKt >= 100) {
      const h = this._rollHist, cur = { t: now, k: this._kA, r: this._rollInt, ok: v >= 8 };
      h.push(cur);
      while (h.length > 2 && now - h[1].t >= 1000) h.shift();
      const old = h[0];
      if (this.sYaw.known && now - old.t >= 1000 && now - old.t < 1500 && h.every(x => x.ok) && now - this._rollVoteT >= 500) {
        const dk = cur.k - old.k, ir = (cur.r - old.r) / RAD;
        if (Math.abs(dk) > Math.max(6, 3 * Math.sqrt(2 * this._kVar)) && Math.abs(ir) > 3) { this.sRoll.add(dk, ir); this._rollVoteT = now; }
      }
      this.prevLeanKt = now;
    }
    // forza specifica negli assi della moto (+ verso destra), filtrata dalle vibrazioni.
    // Il verso di lat non dipende dalla convenzione del telefono: se l'accelerometro ha il segno
    // opposto, anche "su" (misurato in calibrazione) è opposto e il prodotto non cambia.
    const kf = lp(dt, 0.15);
    this.fU += (dot(a, cal.up) - this.fU) * kf;
    this.fR += (-dot(a, this.lat) - this.fR) * kf;
    this.offRaw = Math.atan2(this.fR, Math.max(1, this.fU)) / RAD;
    // rettilineo: la moto è dritta, quel che resta è l'errore di montaggio (calibrazione storta)
    // (a velocità costante: se la calibrazione è storta, accelerazioni e frenate "sporcano" il laterale)
    const straight = v > 6 && Math.abs(this.omega) < 2 * RAD && Math.abs(this.roll) < 4 * RAD && Math.abs(this.along) < 0.6 && this.sideTilt < 40;
    // deriva del giroscopio sull'asse laterale, dai rettilinei: lì la rotazione laterale vera
    // (beccheggio) è in media zero. Serve alla piega dalla rotazione in curva, che ne è molto
    // sensibile (1 °/s di errore a 12 °/s d'imbardata sono quasi 5° di piega)
    // (dritti: imbardata media su un secondo sotto 2 °/s e piega sotto 5°; il criterio "rettilineo"
    // qui sotto, che guarda il rollio istantaneo, con le vibrazioni vere scatta di rado)
    this._omS += (this.omega - this._omS) * lp(dt, 1);
    if (v > 6 && Math.abs(this._omS) < 2 * RAD && Math.abs(this.lean) < 5 && this._wlRaw != null) {
      const k = lp(dt, 20); this._blat += (this._wlRaw - this._blat) * k; this._blat2 += (this._wlRaw ** 2 - this._blat2) * k; this._blatS += dt; this._blatN = Math.min(this._blatN + 1, 2 * 20 / dt);
    }
    if (straight) {
      // all'inizio impara in fretta, poi si stabilizza
      this.mountOff = clamp(this.mountOff + (this.offRaw - this.mountOff) * lp(dt, this.straightS < 20 && !this.cal.mountOff ? 4 : 15), -25, 25);
      this.straightS += dt;
    }
    // piega vera della moto: φk meno lo scarto tra la forza e l'asse della moto
    // inclinazione dovuta allo sterzo (se il telefono è sullo sterzo, vedi STEER): il telefono la
    // sente tutta, quindi la stima segue il telefono e la si toglie solo da quel che si mostra
    this.steerTilt += (steerTilt(v, omega, (this.lean - this.mountOff) * RAD) - this.steerTilt) * lp(dt, 0.3);
    const A = this.leanK - (this.offRaw - this.mountOff);
    this.leanAbs = A;
    // piega dal vivo: tra un campione e l'altro la segue il giroscopio; ogni 0,1 s il filtro di
    // Kalman la corregge con la media di A (vedi LeanKF, in emit)
    this.acc.kA += A; this.acc.kn++; this.acc.ku += this.roll / RAD * dt;
    if (this.sRoll.known) {
      const rr = this.sRoll.value * this.roll / RAD;
      this.lean += (rr - this.kf.b) * dt;
      if (Math.abs(rr) > 15) this.acc.sw = 1;
    } else {
      this.lean += (A - this.lean) * lp(dt, 0.25);
    }
    this.lean = clamp(this.lean, -75, 75);
    // per il ricalcolo a fine giro: medie nell'intervallo tra due campioni (segni "grezzi")
    this.acc.kr += ys * this.leanK; this.acc.or += this.offRaw; this.acc.vb += this.jitter; this.acc.tr += ys * this.steerTilt; this.acc.n++;
    // per la rifinitura di velocità e posizione: accelerazione longitudinale integrata (verso grezzo) e imbardata
    if (this.sideTilt < 50) this.acc.dv += along * dt;
    this.acc.om += this.omega;
    // grezzi: rollio e imbardata attorno agli assi del telefono (la quota d'imbardata si toglie a fine giro)
    this.acc.dr += (this._wfRaw ?? this.roll) / RAD * dt; this.acc.dy += (this._wuRaw ?? 0) / RAD * dt; this.acc.dl += (this._wlRaw ?? 0) / RAD * dt;
    if (straight) this.acc.st++;
    // G laterale: quella dell'insieme moto + pilota (v·ω/g), un po' filtrata come la si sente:
    // le vibrazioni dello sterzo a velocità alta darebbero picchi finti
    // con la velocità incerta (dopo una galleria) v·ω/g non vale: si usa la tangente della piega
    const gT = this.vSig > 3 ? Math.tan(clamp(this.lean, -60, 60) * RAD) : (v * omega) / G;
    this.gLat += (gT - this.gLat) * lp(dt, 0.3);
    // finché il verso dell'accelerometro non è noto, l'accelerazione viene dal GPS (giusta di segno, più lenta)
    this.gLong = this.sLong.known ? (this.sLong.value * this.along) / G : this.gLong + (this.gpsAcc / G - this.gLong) * lp(dt, 0.5);
    // posizione tra un fix e l'altro: avanza lungo la rotta, che ruota con l'imbardata
    // (solo quando il verso è noto: prima andrebbe dalla parte sbagliata)
    if (this.pos && this.heading != null && v > 1) {
      if (this.sYaw.known) this.heading = (this.heading + omega / RAD * dt + 360) % 360;
      this.pos = move(this.pos[0], this.pos[1], this.heading, v * dt);
    }
    if (this.pos && this.corr && this.corr.left > 0) {
      const k = Math.min(dt, this.corr.left) / 0.5;
      this.pos = [this.pos[0] + this.corr.la * k, this.pos[1] + this.corr.lo * k];
      this.corr.left -= dt;
    }
  }

  // Verso dell'imbardata: la rotta GPS cambiata in 2-3 s confrontata con l'imbardata del
  // giroscopio negli stessi istanti. Da un secondo all'altro la rotta GPS è troppo rumorosa (qualche
  // metro di errore su 15-30 m di strada); in 2-3 s una curva vera la fa girare di decine di gradi.
  // Un voto ogni 2 s circa (indipendenti), solo se entrambe le rotazioni superano 15°.
  yawVote(now, rawCourse, gpsSpeed) {
    const H = this._yawHist;
    if (rawCourse == null || gpsSpeed < 5 || (H.length && now - H[H.length - 1].t > 3000)) { H.length = 0; this._cPrev = null; if (rawCourse == null || gpsSpeed < 5) return; }
    if (this._cPrev != null) { let d = rawCourse - this._cPrev; d = ((d + 540) % 360) - 180; this._cu += d; } else this._cu = 0;
    this._cPrev = rawCourse;
    H.push({ t: now, c: this._cu, y: this._yawInt });
    while (H.length && now - H[0].t > 4000) H.shift();
    const old = H.find(e => now - e.t >= 1800);
    if (!old || now - this._yawVoteT < 1800) return;
    const dc = this._cu - old.c, dy = (this._yawInt - old.y) / RAD;
    if (Math.abs(dc) > 15 && Math.abs(dy) > 15 && Math.abs(dc) < 270) { this.sYaw.add(dc, dy); this._yawVoteT = now; }
  }

  // ordine degli assi del giroscopio deciso dai dati: si salva per i giri successivi; se era
  // sbagliato, quel che dipende dal giroscopio si reimpara da capo
  checkGyroOrder() {
    const pick = this.gyro.decide();
    if (!pick) return;
    saveGyroOrder({ order: pick, at: Date.now() });
    if (this.diag) this.diag.event('gyro', pick);
    if (pick === this.gyro.order) return;
    this.gyro.order = pick; this.gyroGen++;
    this.sYaw = new SignLearner(0); this.sRoll = new SignLearner(0); this._yawSign = undefined;
    this.gyroBias = [0, 0, 0]; this.omega = 0; this.roll = 0; this.kf.reset(0, 0);
    this.sYawLean = new SignLearner(0); this._yWin = []; this._glS = null; this._wlPrev = null; this._blat = 0; this._blat2 = 0; this._blatN = 0; this._blatS = 0;
    this.leanK = 0; this._rollHist = []; this._kA = 0; this._kVar = 0; this._kRaw = null; this._yawHist = [];
    // i campioni già presi hanno imbardata e rollio dell'ordine sbagliato: a fine giro restano
    // quelli dal vivo, senza raddrizzare il verso (era di un altro ordine)
    this.steerDecide();
    for (const p of this.samples) { p.ys = 0; delete p.kr; delete p.or; delete p.vb; delete p.dr; delete p.dl; delete p.sw; delete p.st; delete p.tr; delete p.gq; }
  }

  // piega della moto (senza l'inclinazione dovuta allo sterzo). Sul cruscotto si vede sempre,
  // anche da fermi (serve a controllare la calibrazione); nei campioni salvati, e quindi nei massimi
  // e nelle curve, è nulla da fermi e a passo d'uomo: girando il manubrio il telefono si inclina
  liveLean() { return clamp(this.lean - (this.steerOn ? this.steerTilt : 0), -75, 75); }
  shownLean() { return this.liveLean() * leanGate(this.v * 3.6); }

  // Telefono sullo sterzo? Da fermi la moto non imbarda: una rotazione di qualche grado attorno a
  // un asse quasi verticale è il manubrio che gira. L'asse di sterzo è inclinato (all'indietro)
  // nel piano su-avanti: se in media l'asse delle rotazioni lo è di oltre 8°, il telefono è sullo
  // sterzo. Una moto girata a mano ruota invece attorno alla verticale; un piede a terra, attorno
  // all'asse avanti (e non conta).
  steerCheck(order, wu, wf, wl, dt, now, halted) {
    if (!halted) { this._sw[order] = null; return; }
    const w = this._sw[order] || (this._sw[order] = { t: now, u: 0, f: 0, l: 0 });
    w.u += wu * dt; w.f += wf * dt; w.l += wl * dt;
    if (now - w.t < 500) return;
    this._sw[order] = null;
    const n = Math.hypot(w.u, w.f, w.l);
    if (n < 5 * RAD) return;
    const sg = Math.sign(w.u) || 1, u = sg * w.u / n, f = sg * w.f / n, l = sg * w.l / n;
    if (u < 0.7 || Math.abs(l) > 0.4) return;
    const S = this.steerAcc[order]; S.n++; S.u += u * n; S.f += f * n;
    S.a.push(Math.atan2(f, u) / RAD); if (S.a.length > 200) S.a.shift();
    if (order === this.gyro.order) this.steerDecide();
  }
  // Decisione sulla mediana degli assi, non sulla media: da fermi si muove anche la moto (spinta a
  // mano, un piede a terra, girata in parcheggio) e quelle rotazioni stanno attorno alla verticale.
  // 18/12 mattina: 79 rotazioni, media pesata 6,8° (→ «no», sbagliato), mediana 9,1°; il passo
  // «gira il manubrio» della calibrazione aveva visto 20,3°. Se quel passo ha visto lo sterzo, conta
  // più del giro: lo smentiscono solo molte rotazioni quasi verticali.
  steerDecide() {
    const S = this.steerAcc[this.gyro.order];
    if (S.n < 4) return;
    const m = Math.abs(steerMedian(S));
    this.steerOn = this.cal?.steerFrom === 'cal' && this.cal.steer ? !(S.n >= 12 && m < 4) : m > 8;
  }

  // Piega dalla rotazione in curva, dal vivo (vedi yawMeasure): intervalli dell'ultimo secondo per
  // la rotazione attorno alla verticale. Si usa solo col verso dell'imbardata noto e dopo aver
  // verificato nelle curve nette che dà lo stesso lato della misura dall'accelerometro.
  yawLive(dt, a, gq) {
    const W = this._yWin;
    const kl = a.kl - shrink(this._blat, this._blat2 - this._blat ** 2, this._blatN) / RAD * dt;   // senza la deriva laterale stimata sui tratti dritti
    W.push({ dl: kl, dy: a.ky, A: a.kn ? a.kA / a.kn : 0, dt }); if (W.length > 10) W.shift();
    if (!(dt > 0) || !this.sYaw.known || this.v * 3.6 < YAWLEAN.minKmh || W.length < 10) return null;
    let sl = 0, sy = 0, sA = 0, T = 0;
    for (const w of W) { sl += w.dl; sy += w.dy; sA += w.A; T += w.dt; }
    // verifica del verso: finestre di un secondo distanziate (una ogni 10 intervalli)
    if (!this.sYawLean.known && ++this._yVote % 10 === 0 && Math.abs(sA / 10) > 12 && Math.abs(sy) / T > 8) this.sYawLean.add(Math.atan(sl / sy) / RAD + this.mountOff, sA);
    if (this.sYawLean.value !== 1 || !this.sYawLean.known) return null;
    // rotazione attorno alla verticale: media degli ultimi intervalli, solo se girano tutti dallo
    // stesso verso e quello di adesso non è molto più lento (nelle esse la finestra mescolerebbe
    // destra e sinistra: rotazione media piccola o di verso sbagliato, misura del tutto sbagliata)
    const ph = (this.lean - this.mountOff) * RAD, vr = w => w.dy * Math.cos(ph) + w.dl * Math.sin(ph);
    const D = (sy * Math.cos(ph) + sl * Math.sin(ph)) / W.length, cur = vr(W[W.length - 1]);
    if (W.some(w => Math.sign(vr(w)) !== Math.sign(D)) || Math.abs(cur) < 0.5 * Math.abs(D)) return null;
    if (!(a.lc >= 3) || !(a.rc >= 3)) return null;
    if (Math.abs(D) / dt < YAWLEAN.minRate) { this._glS = null; return null; }
    this.yawUsed++;
    // rumore dell'asse laterale: poche letture per intervallo danno una stima molto variabile (a
    // volte quasi zero: la misura peserebbe troppo); si media su un paio di secondi
    const gl = a.ln / a.lc / 2 * (a.md / a.rc);
    this._glS = this._glS == null ? gl : this._glS + (gl - this._glS) * lp(dt, 2);
    return { dl: kl, dy: a.ky, D, mo: this.mountOff, r: Math.max(this._glS, gl / 4) * dt };
  }

  // altezza efficace del telefono dal vivo (m): stima sugli ultimi minuti (regressione con memoria
  // di 2 minuti, come fitHeight) quando è netta e plausibile, altrimenti quella del giro prima
  heightLive() {
    const H = this.hgt;
    if (!HEIGHT.on) return 0;
    if (H.n >= 300 && H.xx > 0) {
      const c = H.xy / H.xx, se = Math.sqrt(Math.max(0, H.yy - c * H.xy) / H.n / H.xx), h = -c * RAD * G;
      if (c < 0 && Math.abs(c) > 4 * se && h > 0.1 && h < 2) { H.h = h; H.used = 1; return h; }
    }
    return H.h0;
  }

  get sensorsActive() { return !!this.lastMotion && performance.now() - this.lastMotion < 1000; }

  emit(now = performance.now()) {
    if (!this.running || !this.pos) return;
    // senza sensori di movimento: solo GPS
    if (!this.sensorsActive) {
      this.lean = 0; this.gLat = 0; this.gLong = this.gpsAcc / G;
    }
    const fresh = this.lastFix && now - this.lastFix.t < 4000;
    const a = this.acc;
    // filtro di Kalman della piega, ogni 0,1 s
    if (this.sensorsActive && a.kn) {
      const roll = this.sRoll.known ? this.sRoll.value : 0;
      if (this.kf.roll !== roll) this.kf.reset(roll, this.lean);
      const gq = a.rc >= 3 ? a.rn / a.rc / 2 * (a.md / a.rc) : undefined;
      const dt = this._kfT != null ? Math.min(1, (now - this._kfT) / 1000) : 0;
      const ym = this.yawLive(dt, a, gq);
      const Aavg = a.kA / a.kn, x = roll && a.ran ? roll * a.ra / a.ran : 0, h = this.heightLive();
      this.lean = clamp(this.kf.step(dt, roll * a.ku, gq, Aavg + (h / (RAD * G)) * x, a.kvn ? a.kv / a.kvn : 0, ym), -75, 75);
      if (x && dt > 0 && this.v * 3.6 >= 15) {
        const H = this.hgt, e = Aavg - this.lean, k = lp(dt, 120);
        if (Math.abs(e) < 40) { H.xx += (x * x - H.xx) * k; H.xy += (x * e - H.xy) * k; H.yy += (e * e - H.yy) * k; H.n = Math.min(H.n + 1, 2 * 120 / dt); }
      }
      this._kfT = now;
    } else if (!this.sensorsActive) this._kfT = null;
    a.kA = 0; a.kn = 0; a.ku = 0; a.ky = 0; a.kl = 0;
    const s = {
      t: this.p0 != null ? Math.round(now - this.p0) : Date.now() - this.t0, la: this.pos[0], lo: this.pos[1],
      s: this.v * 3.6, l: this.shownLean(), gx: this.gLat, gy: this.gLong, al: this.alt,
      // versi usati (0 = nessuno): a fine giro si raddrizza ciò che serve
      ys: this.sensorsActive ? this.sYaw.value : 0, ls: this.sensorsActive && this.sLong.known ? this.sLong.value : 0,
    };
    if (this.sensorsActive && a.n) {
      // dati grezzi per il ricalcolo a fine giro: φk col verso del giroscopio, angolo della
      // forza, rollio integrato dall'ultimo campione salvato, esse, rettilineo
      Object.assign(s, { kr: a.kr / a.n, or: a.or / a.n, vb: a.vb / a.n, dr: a.dr, dy: a.dy, dl: a.dl, sw: a.sw, st: a.st > a.n / 2 ? 1 : 0, tr: Math.round(a.tr / a.n * 100) / 100 });
      // velocità d'imbardata (°/s, + = a destra): con la velocità dà il raggio di curva (v/ω)
      s.w = Math.round(this.sYaw.value * this.omega / RAD * 10) / 10;
      if (a.kvn && a.kv / a.kvn > 0.5) s.kv = Math.round(a.kv / a.kvn * 10) / 10;
      // gq: quanto cresce al secondo l'incertezza del rollio integrato (°²/s) = varianza del
      // rumore del giroscopio × intervallo tra le letture
      if (a.rc >= 3) s.gq = a.rn / a.rc / 2 * (a.md / a.rc);
      if (a.lc >= 3 && a.rc >= 3) s.gl = a.ln / a.lc / 2 * (a.md / a.rc);
      // accelerazione del rollio (rad/s², verso grezzo del giroscopio): per il telefono in alto
      if (a.ran) s.ra = a.ra / a.ran;
      // rifinitura di velocità e posizione (vedi refineMotion): accelerazione integrata dall'ultimo
      // campione salvato (m/s), imbardata media (°/s, verso grezzo), rotta usata dal vivo
      s.dv = a.dv; s.om = a.om / a.n / RAD; if (this.heading != null) s.hd = this.heading;
    }
    a.kr = 0; a.or = 0; a.vb = 0; a.n = 0; a.kv = 0; a.kvn = 0; a.sw = 0; a.st = 0; a.tr = 0; a.rn = 0; a.rc = 0; a.md = 0; a.ln = 0; a.lc = 0; a.ra = 0; a.ran = 0; a.om = 0;
    // precisione del GPS (m) nel campione che segue un fix nuovo
    if (fresh && this.lastFix !== this._qFix) { this._qFix = this.lastFix; if (isFinite(this.lastFixAcc)) s.q = Math.round(this.lastFixAcc * 10) / 10; }
    // senza GPS (galleria) ma coi sensori attivi si continua a registrare per 2 minuti, segnato:
    // piega e G restano misurate, la posizione è stimata da velocità e rotta
    const blind = !fresh && this.sensorsActive && this.lastFix && now - this.lastFix.t < 120000;
    if (blind) { s.ng = 1; this.q.ng++; }
    // posizione estrapolata dal telefono (fix "coast", vedi fix()): anche questa è stimata, sulla
    // mappa va tratteggiata come i tratti senza GPS (non conta tra i campioni senza GPS della qualità)
    else if (fresh && this.lastFix.coast) s.ng = 1;
    if (fresh || blind) {
      // fix arrivati nel frattempo: istante rispetto al campione (ms), velocità, posizione, precisione, estrapolato, rotta
      if (this._fx.length) { s.fx = this._fx.map(f => [Math.round(f.tm - now), f.v, f.la, f.lo, f.a, f.c, f.h]); this._fx = []; }
      this.samples.push(s); this.buffer.push(s); a.dr = 0; a.dy = 0; a.dl = 0; a.dv = 0;
    }
    if (this.diag) this.diag.sample(s, now);
    const t1 = performance.now();
    this.onSample && this.onSample(s, this);
    if (this.diag) this.diag.cost('dash', performance.now() - t1);
    if (this.crashDetection) this.checkCrash(now);
  }

  // Caduta: urto mentre si andava, poi moto (o telefono) a terra e tutto fermo.
  // Buca e poi semaforo: niente (non è a terra). Telefono staccato dal supporto da fermi:
  // niente (nessun urto in movimento). Urto e poi si continua ad andare: era una buca.
  checkCrash(now) {
    const fresh = this.lastFix && now - this.lastFix.t < 5000;
    // fermi: lo dice il GPS, oppure il telefono è immobile (da fermi il GPS può "ballare")
    const stopped = !fresh || this.lastGpsSpeed < CRASH.stillKmh / 3.6 || this.jitter < CRASH.quiet;
    if (stopped) { if (!this.stillSince) this.stillSince = now; } else this.stillSince = 0;
    if (this.tiltDeg > CRASH.tipDeg) { if (!this.tippedSince) this.tippedSince = now; } else this.tippedSince = 0;
    if (this.impactAt && fresh && this.lastGpsSpeed > 15 / 3.6 && now - this.impactAt > CRASH.keepRidingMs) this.impactAt = 0;
    const impact = this.impactAt && now - this.impactAt < CRASH.windowMs;
    if (this.crashArmed && impact && this.tippedSince && now - this.tippedSince > CRASH.tipMs
        && this.stillSince && now - this.stillSince > CRASH.stillMs) {
      this.crashArmed = false;
      if (this.diag) this.diag.event('crash');
      this.onCrash && this.onCrash({ at: now });
    }
    // si riarma quando si riparte con la moto in piedi
    if (!this.crashArmed && fresh && this.lastGpsSpeed > 15 / 3.6 && !this.tippedSince) { this.crashArmed = true; this.impactAt = 0; }
  }
}
