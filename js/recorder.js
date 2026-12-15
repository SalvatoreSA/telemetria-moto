// Registrazione: GPS + accelerometro + giroscopio, fusi in campioni a 10 Hz.
//
// Come si stima la piega
// - In curva la moto ruota attorno alla verticale con velocità angolare ω (imbardata).
//   Per una curva "coordinata" la piega vale φ = atan(v·ω / g): è la stima "cinematica",
//   affidabile sul medio periodo ma in ritardo nei cambi di direzione.
// - Il giroscopio misura anche la velocità di rollio (attorno all'asse di marcia):
//   integrandola si seguono i cambi di piega istantanei, ma l'integrale deriva.
// - Un filtro complementare unisce le due: rollio integrato nel breve, cinematica nel lungo.
// I segni (destra/sinistra, accelera/frena) vengono imparati da soli confrontando i sensori
// con il GPS, così funziona con qualsiasi telefono (Android e iPhone usano convenzioni
// opposte) e con qualsiasi supporto. I campioni registrati prima di conoscere il verso
// vengono raddrizzati a fine giro.

import { dist, bearing, move } from './track.js';
import { idb } from './idb.js';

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
  return { up, fwd, lat, g0, at: Date.now(), signs: same ? previous.signs || null : null };
}

// Calibrazione: moto dritta e ferma per qualche secondo. Le vibrazioni del motore acceso
// si annullano nella media; conta solo che la direzione della gravità non cambi.
export function calibrate(ms = 3000, onProgress) {
  return new Promise((resolve, reject) => {
    const sums = [[0, 0, 0], [0, 0, 0]], cnt = [0, 0];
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
      onProgress && onProgress(Math.min(1, p));
      if (p < 1) return;
      if (cnt[0] < 5 || cnt[1] < 5) return finish(new Error('Sensori di movimento troppo lenti: riprova.'));
      const m0 = scale(sums[0], 1 / cnt[0]), m1 = scale(sums[1], 1 / cnt[1]);
      const mean = scale(add(sums[0], sums[1]), 1 / (cnt[0] + cnt[1]));
      const g0 = norm(mean);
      if (g0 < 7 || g0 > 12.5) return finish(new Error('Lettura dei sensori anomala: riprova.'));
      const drift = Math.acos(clamp(dot(unit(m0), unit(m1)), -1, 1)) / RAD;
      if (drift > 3) return finish(new Error('La moto si è mossa durante la calibrazione: tienila ferma e riprova.'));
      const cal = calibrationFrom(mean, loadCalibration());
      saveCalibration(cal);
      finish(null, cal);
    };
    window.addEventListener('devicemotion', h);
    const to = setTimeout(() => finish(new Error(cnt[0] + cnt[1] ? 'Sensori di movimento troppo lenti: riprova.' : 'Nessun dato dai sensori di movimento.')), ms + 2500);
  });
}

// Stimatore del segno: conta quante volte due grandezze hanno lo stesso verso.
class SignLearner {
  constructor(prior) { this.sum = 0; this.n = 0; this.sign = prior || 0; }
  add(a, b) {
    if (!isFinite(a) || !isFinite(b) || a === 0 || b === 0) return;
    this.sum += Math.sign(a * b); this.n++;
    if (this.n >= 8 && Math.abs(this.sum) >= 0.6 * this.n) this.sign = Math.sign(this.sum);
  }
  get value() { return this.sign || 1; }
  get known() { return this.sign !== 0; }
}

export class Recorder {
  constructor({ onSample, onState, onCrash, crashDetection = true, cal } = {}) {
    this.onSample = onSample; this.onState = onState; this.onCrash = onCrash;
    this.cal = cal !== undefined ? cal : loadCalibration();
    // senza calibrazione mancano gli assi della moto: niente piega, G né rilevamento caduta
    this.crashDetection = crashDetection && !!this.cal;
    const s = this.cal?.signs || {};
    this.sYaw = new SignLearner(s.yaw); this.sRoll = new SignLearner(s.roll); this.sLong = new SignLearner(s.long);
    this.samples = []; this.buffer = [];
    this.running = false;
    this.gps = null; this.lastFix = null; this.lastGpsSpeed = 0;
    this.v = 0; this.heading = null; this.pos = null; this.alt = null; this.corr = null;
    this.lean = 0; this.leanK = 0; this.gLat = 0; this.gLong = 0; this.along = 0;
    this.omega = 0; this.roll = 0; this.lastMotion = 0;
    this.prevLeanK = 0; this.prevLeanKt = 0; this._yawSign = undefined;
    this.lastCourse = null;
    this._omegaAvg = 0; this._omegaN = 0; this._alongAvg = 0; this._alongN = 0;
    this.accMag = 1; this.tiltDeg = 0; this.sideTilt = 0;
    this.impactAt = 0; this.lastFastAt = 0; this.tippedSince = 0; this.stillSince = 0; this.crashArmed = true;
    this.accuracy = null; this.gpsCount = 0;
    this.fixHist = []; this.gpsAcc = 0;
    this.gyroBias = [0, 0, 0]; this.aSmooth = null; this.jitter = 1;
  }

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
    this._onMotion = e => this.motion(e);
    window.addEventListener('devicemotion', this._onMotion);
    this.gps = navigator.geolocation.watchPosition(p => this.fix(p), e => this.gpsError(e),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    this.tick = setInterval(() => this.emit(), 100);
    this.flush = setInterval(() => this.persist(), 5000);
  }

  async stop() {
    this.running = false;
    clearInterval(this.tick); clearInterval(this.flush);
    window.removeEventListener('devicemotion', this._onMotion);
    if (this.gps != null) navigator.geolocation.clearWatch(this.gps);
    await this.persist();
    this.saveSigns();
    return { t0: this.t0, samples: this.finalize() };
  }

  // I campioni presi con un verso poi rivelatosi sbagliato vengono raddrizzati.
  finalize() {
    const fy = this.sYaw.value, fl = this.sLong.value;
    for (const p of this.samples) {
      if (p.ys !== undefined) { if (p.ys && p.ys !== fy) { p.l = -p.l; p.gx = -p.gx; } delete p.ys; }
      if (p.ls !== undefined) { if (p.ls && p.ls !== fl) p.gy = -p.gy; delete p.ls; }
      delete p.u;
    }
    return this.samples;
  }

  saveSigns() {
    if (!this.cal) return;
    this.cal.signs = {
      yaw: this.sYaw.known ? this.sYaw.value : 0,
      roll: this.sRoll.known ? this.sRoll.value : 0,
      long: this.sLong.known ? this.sLong.value : 0,
    };
    try { saveCalibration(this.cal); } catch {}
  }

  async persist() {
    // i versi imparati si salvano subito: se la pagina viene chiusa non vanno persi
    if (this.running && (this.sYaw.known || this.sLong.known)) this.saveSigns();
    if (!this.buffer.length) return;
    const rows = this.buffer; this.buffer = [];
    try { await idb.addChunk(rows); } catch { this.buffer = rows.concat(this.buffer); }
  }

  gpsError(e) {
    this.onState && this.onState({ gpsError: e.code === 1 ? 'Permesso GPS negato.' : 'Segnale GPS assente.' });
  }

  fix(p) {
    const c = p.coords, now = performance.now();
    this.accuracy = c.accuracy; this.gpsCount++;
    if (!(c.accuracy <= 50)) { this.onState && this.onState({ accuracy: c.accuracy }); return; }
    const f = { la: c.latitude, lo: c.longitude, t: now, al: c.altitude != null && isFinite(c.altitude) ? c.altitude : null };
    let gpsSpeed = valid(c.speed) ? c.speed : null;
    if (gpsSpeed == null) {
      // velocità dagli spostamenti. Da fermi il punto GPS "balla" di qualche metro: uno spostamento
      // dentro l'incertezza vale zero, e tra l'ultimo secondo e gli ultimi 4 si prende il minore
      const est = h => {
        const dt = h ? (now - h.t) / 1000 : 0;
        if (!(dt > 0.2)) return null;
        const d = dist(h.la, h.lo, f.la, f.lo);
        return d < clamp(c.accuracy || 0, 3, 10) ? 0 : d / dt;
      };
      const near = est(this.lastFix), far = est(this.fixHist.find(h => now - h.t < 4500));
      gpsSpeed = near == null ? (far ?? this.lastGpsSpeed ?? 0) : far == null ? near : Math.min(near, far);
    }
    this.fixHist.push(f); if (this.fixHist.length > 6) this.fixHist.shift();
    // rotta: dal GPS se affidabile, altrimenti tra due fix
    let course = (valid(c.heading) && gpsSpeed > 2) ? c.heading : null;
    if (course == null && this.lastFix && dist(this.lastFix.la, this.lastFix.lo, f.la, f.lo) > 3) {
      // la direzione tra due fix vale a metà strada: si recupera mezzo intervallo di rotazione
      const half = (now - this.lastFix.t) / 2000;
      course = (bearing(this.lastFix.la, this.lastFix.lo, f.la, f.lo) + (this.sYaw.known ? this.sYaw.value * this.omega / RAD * half : 0) + 360) % 360;
    }
    // apprendimento segni: imbardata misurata vs variazione di rotta GPS; accelerazione vs dv/dt GPS
    if (this.lastFix) {
      const dt = (now - this.lastFix.t) / 1000;
      if (dt > 0.3 && dt < 3) {
        if (course != null && this.lastCourse != null && gpsSpeed > 5 && this._omegaN) {
          let dc = course - this.lastCourse; dc = ((dc + 540) % 360) - 180;
          const rate = dc / dt, om = this._omegaAvg / this._omegaN;
          // solo in curva vera: in rettilineo la rotta GPS oscilla e il giroscopio legge solo rumore
          if (Math.abs(rate) > 4 && Math.abs(rate) < 90 && Math.abs(om) > 4 * RAD) this.sYaw.add(rate, om);
        }
        const dv = (gpsSpeed - this.lastGpsSpeed) / dt;
        if (Math.abs(dv) > 0.8 && gpsSpeed > 3 && this._alongN) this.sLong.add(dv, this._alongAvg / this._alongN);
        this.gpsAcc = clamp(dv, -15, 15);
      } else this.gpsAcc = 0;
    }
    this._omegaAvg = 0; this._omegaN = 0; this._alongAvg = 0; this._alongN = 0;
    // fusione velocità: il GPS corregge l'integrazione dell'accelerometro (che parte solo
    // quando se ne conosce il verso: prima conta il GPS e basta)
    const sensors = this.lastMotion && now - this.lastMotion < 1000;
    if (!sensors || this.sideTilt > 50 || !this.sLong.known) this.v = gpsSpeed;
    else this.v += (c.accuracy < 10 ? 0.6 : 0.4) * (gpsSpeed - this.v);
    if (course != null) this.heading = course;
    // posizione: il GPS riallinea la stima; l'errore viene assorbito in mezzo secondo (niente zigzag)
    if (!this.pos) this.pos = [f.la, f.lo];
    else {
      const err = dist(this.pos[0], this.pos[1], f.la, f.lo);
      if (err > 30 || !sensors) { this.pos = [f.la, f.lo]; this.corr = null; }
      else this.corr = { la: (f.la - this.pos[0]) * 0.8, lo: (f.lo - this.pos[1]) * 0.8, left: 0.5 };
    }
    if (f.al != null) this.alt = f.al;
    if (course != null) this.lastCourse = course;
    this.lastGpsSpeed = gpsSpeed;
    this.lastFix = f;
    if (gpsSpeed > 15 / 3.6) this.lastFastAt = now;
    this.onState && this.onState({ accuracy: c.accuracy, gpsOk: true });
  }

  motion(e) {
    const now = performance.now();
    const ag = e.accelerationIncludingGravity, rr = e.rotationRate;
    if (!ag || ag.x == null) return;
    const a = [ag.x, ag.y, ag.z];
    this.accMag = norm(a) / G;
    const cal = this.cal;
    // Senza calibrazione i sensori non entrano nella fusione: lastMotion resta fermo così
    // fix() ed emit() usano il solo GPS (altrimenti la posizione non avanzerebbe).
    if (!cal) return;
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
    const side = Math.abs(Math.atan2(dot(a, cal.lat), dot(a, cal.up))) / RAD;
    this.sideTilt += (side - this.sideTilt) * lp(dt, 0.2);
    // accelerazione lineare lungo l'asse di marcia
    const lin = (e.acceleration && e.acceleration.x != null) ? [e.acceleration.x, e.acceleration.y, e.acceleration.z]
      : sub(a, scale(cal.up, cal.g0));
    const along = clamp(dot(lin, cal.fwd), -15, 15);
    this.along += (along - this.along) * lp(dt, 0.1);
    this._alongAvg += this.along; this._alongN++;
    // velocità angolari (gradi/s → rad/s) negli assi della moto
    if (rr && rr.alpha != null) {
      const w0 = [rr.beta * RAD, rr.gamma * RAD, rr.alpha * RAD];
      // deriva del giroscopio: a moto ferma e dritta, col telefono nel supporto, la rotazione vera
      // è zero e quel che si legge è errore. Basta qualche secondo a un semaforo.
      const halted = this.lastFix && now - this.lastFix.t < 3000 && this.lastGpsSpeed < 0.7 && this.v < 0.7;
      if (halted && this.tiltDeg < 8 && Math.max(Math.abs(w0[0]), Math.abs(w0[1]), Math.abs(w0[2])) < 5 * RAD) {
        const k = lp(dt, 2);
        this.gyroBias = this.gyroBias.map((b, i) => clamp(b + (w0[i] - b) * k, -2 * RAD, 2 * RAD));
      }
      const w = sub(w0, this.gyroBias);
      const wu = dot(w, cal.up), wl = dot(w, cal.lat), wf = dot(w, cal.fwd);
      let om;
      if (this.sYaw.known) {
        // rotazione attorno alla verticale vera: con la moto piegata di φ la verticale sta tra
        // l'asse "su" e quello laterale della moto. Così il beccheggio sulle buche pesa poco.
        const phi = this.lean * RAD;
        om = Math.cos(phi) * wu + Math.sin(phi) * wl;
      } else {
        om = Math.sign(wu || 1) * Math.hypot(wu, wl);
      }
      this.omega += (om - this.omega) * lp(dt, 0.05);
      this.roll = wf;
      this._omegaAvg += this.omega; this._omegaN++;
    }
    // velocità tra un fix e l'altro: integra l'accelerazione longitudinale (non con la moto a terra)
    if (this.sLong.known && this.v > 1 && this.sideTilt < 50) this.v = Math.max(0, this.v + this.sLong.value * this.along * dt);
    const v = this.v;
    const ys = this.sYaw.value;
    if (this._yawSign !== undefined && this._yawSign !== ys) {
      // verso appena appreso: la stima in corso cambia segno subito, e il rollio va reimparato
      // perché era stato confrontato con una piega di segno sbagliato
      this.lean = -this.lean; this.leanK = -this.leanK; this.prevLeanK = -this.prevLeanK;
      this.sRoll = new SignLearner(0);
    }
    this._yawSign = ys;
    const omega = ys * this.omega;  // + = curva a destra
    // piega cinematica, poi filtro complementare con il rollio integrato
    const leanK = v > 3 ? Math.atan(v * omega / G) / RAD : 0;
    this.leanK += (leanK - this.leanK) * lp(dt, 0.05);
    if (now - this.prevLeanKt > 200) {
      const dLk = (this.leanK - this.prevLeanK) / ((now - this.prevLeanKt) / 1000);
      if (this.sYaw.known && Math.abs(dLk) > 8 && v > 8) this.sRoll.add(dLk, this.roll);
      this.prevLeanK = this.leanK; this.prevLeanKt = now;
    }
    if (this.sRoll.known) {
      const k = lp(dt, 0.6);
      this.lean = (1 - k) * (this.lean + this.sRoll.value * this.roll / RAD * dt) + k * this.leanK;
    } else {
      this.lean += (this.leanK - this.lean) * lp(dt, 0.1);
    }
    if (v < 2) this.lean -= this.lean * lp(dt, 0.3);
    this.lean = clamp(this.lean, -70, 70);
    this.gLat = (v * omega) / G;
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

  get sensorsActive() { return !!this.lastMotion && performance.now() - this.lastMotion < 1000; }

  emit() {
    if (!this.running || !this.pos) return;
    const now = performance.now();
    // senza sensori di movimento: solo GPS
    if (!this.sensorsActive) {
      this.lean = 0; this.gLat = 0; this.gLong = this.gpsAcc / G;
    }
    const fresh = this.lastFix && now - this.lastFix.t < 4000;
    const s = {
      t: Date.now() - this.t0, la: this.pos[0], lo: this.pos[1],
      s: this.v * 3.6, l: this.lean, gx: this.gLat, gy: this.gLong, al: this.alt,
      // versi usati (0 = nessuno): a fine giro si raddrizza ciò che serve
      ys: this.sensorsActive ? this.sYaw.value : 0, ls: this.sensorsActive && this.sLong.known ? this.sLong.value : 0,
    };
    if (fresh) { this.samples.push(s); this.buffer.push(s); }
    this.onSample && this.onSample(s, this);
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
      this.onCrash && this.onCrash({ at: now });
    }
    // si riarma quando si riparte con la moto in piedi
    if (!this.crashArmed && fresh && this.lastGpsSpeed > 15 / 3.6 && !this.tippedSince) { this.crashArmed = true; this.impactAt = 0; }
  }
}
