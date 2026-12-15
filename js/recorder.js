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
// con il GPS, così funziona con qualsiasi telefono e con qualsiasi verso di montaggio.

import { dist, bearing, move } from './track.js';
import { idb } from './idb.js';

const G = 9.81, RAD = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const norm = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const n = norm(a) || 1; return scale(a, 1 / n); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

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

// Calibrazione: moto dritta e ferma per qualche secondo.
export function calibrate(ms = 3000, onProgress) {
  return new Promise((resolve, reject) => {
    const acc = [0, 0, 0], sq = [0, 0, 0]; let n = 0;
    const start = performance.now();
    const h = e => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null) return;
      const v = [a.x, a.y, a.z];
      for (let i = 0; i < 3; i++) { acc[i] += v[i]; sq[i] += v[i] * v[i]; }
      n++;
      const p = (performance.now() - start) / ms;
      onProgress && onProgress(Math.min(1, p));
      if (p >= 1) {
        window.removeEventListener('devicemotion', h);
        if (n < 10) return reject(new Error('Sensori di movimento non disponibili.'));
        const mean = scale(acc, 1 / n);
        const varSum = sq.reduce((s, q, i) => s + q / n - mean[i] ** 2, 0);
        if (varSum > 0.6) return reject(new Error('Il telefono si muoveva: tienilo fermo e riprova.'));
        const g0 = norm(mean);
        if (g0 < 7 || g0 > 12.5) return reject(new Error('Lettura dei sensori anomala: riprova.'));
        const up = unit(mean);
        // In avanti: l'asse uscente dal retro del telefono (schermo verso il pilota),
        // proiettato sul piano orizzontale. Se il telefono è sdraiato si usa il lato alto.
        let f = [0, 0, -1];
        f = sub(f, scale(up, dot(f, up)));
        if (norm(f) < 0.35) { f = [0, 1, 0]; f = sub(f, scale(up, dot(f, up))); }
        const fwd = unit(f), lat = unit(cross(up, fwd));
        const cal = { up, fwd, lat, g0, at: Date.now(), signs: loadCalibration()?.signs || null };
        saveCalibration(cal);
        resolve(cal);
      }
    };
    window.addEventListener('devicemotion', h);
    setTimeout(() => {
      if (n === 0) { window.removeEventListener('devicemotion', h); reject(new Error('Nessun dato dai sensori di movimento.')); }
    }, ms + 1500);
  });
}

// Stimatore del segno: accumula il prodotto di due grandezze che dovrebbero avere lo stesso segno.
class SignLearner {
  constructor(prior) { this.sum = 0; this.n = 0; this.sign = prior || 0; }
  add(a, b) {
    if (!isFinite(a) || !isFinite(b) || a === 0 || b === 0) return;
    // conta solo il verso: le unità delle due misure sono diverse
    this.sum += Math.sign(a * b); this.n++;
    if (this.n >= 8 && Math.abs(this.sum) >= 0.6 * this.n) this.sign = Math.sign(this.sum);
  }
  get value() { return this.sign || 1; }
  get known() { return this.sign !== 0; }
}

export class Recorder {
  constructor({ onSample, onState, onCrash, crashDetection = true }) {
    this.onSample = onSample; this.onState = onState; this.onCrash = onCrash;
    this.crashDetection = crashDetection;
    this.cal = loadCalibration();
    const s = this.cal?.signs || {};
    this.sYaw = new SignLearner(s.yaw); this.sRoll = new SignLearner(s.roll); this.sLong = new SignLearner(s.long);
    this.samples = []; this.buffer = [];
    this.running = false; this.paused = false;
    this.gps = null; this.lastFix = null; this.prevFix = null;
    this.v = 0; this.heading = null; this.pos = null; this.alt = null;
    this.lean = 0; this.leanK = 0; this.gLat = 0; this.gLong = 0; this.along = 0;
    this.omega = 0; this.roll = 0; this.lastMotion = 0; this.motionHz = 0; this._mc = 0; this._mt = 0;
    this.prevLeanK = 0; this.prevLeanKt = 0;
    this.lastCourse = null; this.lastCourseT = 0;
    this.accMag = 1; this.tiltDeg = 0; this.spikeAt = 0; this.movingAt = 0; this.stillSince = 0; this.crashArmed = true;
    this.accuracy = null; this.gpsCount = 0;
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
    await idb.setMeta('rec', { t0: this.t0, active: true });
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
    // i campioni registrati prima di conoscere il verso dei sensori vengono raddrizzati
    const flip = this.sYaw.known && this.sYaw.value === -1;
    for (const p of this.samples) { if (p.u) { if (flip) { p.l = -p.l; p.gx = -p.gx; } delete p.u; } }
    return { t0: this.t0, samples: this.samples };
  }

  async discard() {
    await idb.clearChunks(); await idb.delMeta('rec');
  }

  saveSigns() {
    if (!this.cal) return;
    this.cal.signs = {
      yaw: this.sYaw.known ? this.sYaw.value : 0,
      roll: this.sRoll.known ? this.sRoll.value : 0,
      long: this.sLong.known ? this.sLong.value : 0,
    };
    saveCalibration(this.cal);
  }

  async persist() {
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
    if (c.accuracy > 50) { this.onState && this.onState({ accuracy: c.accuracy }); return; }
    const f = { la: c.latitude, lo: c.longitude, t: now, s: c.speed, h: c.heading, al: c.altitude };
    let gpsSpeed = f.s;
    if ((gpsSpeed == null || isNaN(gpsSpeed)) && this.lastFix) {
      const dt = (now - this.lastFix.t) / 1000;
      gpsSpeed = dt > 0.2 ? dist(this.lastFix.la, this.lastFix.lo, f.la, f.lo) / dt : this.v;
    }
    gpsSpeed = Math.max(0, gpsSpeed || 0);
    // rotta: dal GPS se affidabile, altrimenti tra due fix
    let course = (f.h != null && !isNaN(f.h) && gpsSpeed > 2) ? f.h : null;
    if (course == null && this.lastFix && dist(this.lastFix.la, this.lastFix.lo, f.la, f.lo) > 3) {
      // la direzione tra due fix vale a metà strada: si recupera mezzo intervallo di rotazione
      const half = (now - this.lastFix.t) / 2000;
      course = (bearing(this.lastFix.la, this.lastFix.lo, f.la, f.lo) + (this.sYaw.known ? this.sYaw.value * this.omega / RAD * half : 0) + 360) % 360;
    }
    // apprendimento segni: imbardata misurata vs variazione di rotta GPS; accelerazione vs dv/dt GPS
    if (this.lastFix) {
      const dt = (now - this.lastFix.t) / 1000;
      if (dt > 0.3 && dt < 3) {
        if (course != null && this.lastCourse != null && gpsSpeed > 5) {
          let dc = course - this.lastCourse; dc = ((dc + 540) % 360) - 180;
          const rate = dc / dt;
          if (Math.abs(rate) > 4 && Math.abs(rate) < 90) this.sYaw.add(rate * RAD, this._omegaAvg / Math.max(1, this._omegaN));
        }
        const dv = (gpsSpeed - this.lastGpsSpeed) / dt;
        if (Math.abs(dv) > 0.8 && gpsSpeed > 3) this.sLong.add(dv, this._alongAvg / Math.max(1, this._alongN));
      }
    }
    this._omegaAvg = 0; this._omegaN = 0; this._alongAvg = 0; this._alongN = 0;
    // fusione velocità: il GPS corregge l'integrazione dell'accelerometro
    const k = c.accuracy < 10 ? 0.6 : 0.4;
    this.v = this.v + k * (gpsSpeed - this.v);
    if (!this.lastMotion || performance.now() - this.lastMotion > 1000) this.v = gpsSpeed;
    if (course != null) this.heading = course;
    // posizione: il GPS riallinea la stima a dead-reckoning
    if (!this.pos) this.pos = [f.la, f.lo];
    else {
      // l'errore viene assorbito in mezzo secondo invece che con un salto (niente zigzag)
      const err = dist(this.pos[0], this.pos[1], f.la, f.lo);
      if (err > 30 || !this.lastMotion || now - this.lastMotion > 1000) { this.pos = [f.la, f.lo]; this.corr = null; }
      else this.corr = { la: (f.la - this.pos[0]) * 0.8, lo: (f.lo - this.pos[1]) * 0.8, left: 0.5 };
    }
    if (f.al != null) this.alt = f.al;
    if (course != null) { this.lastCourse = course; }
    this.prevGps = this.lastGpsSpeed;
    this.lastGpsSpeed = gpsSpeed;
    this.prevFix = this.lastFix; this.lastFix = f;
    if (gpsSpeed > 25 / 3.6) this.movingAt = now;
    this.onState && this.onState({ accuracy: c.accuracy, gpsOk: true });
  }

  motion(e) {
    const now = performance.now();
    const dt = this.lastMotion ? Math.min(0.1, (now - this.lastMotion) / 1000) : 0.016;
    this.lastMotion = now;
    this._mc++; if (now - this._mt > 1000) { this.motionHz = this._mc; this._mc = 0; this._mt = now; }
    const ag = e.accelerationIncludingGravity, rr = e.rotationRate;
    if (!ag || ag.x == null) return;
    const a = [ag.x, ag.y, ag.z];
    this.accMag = norm(a) / G;
    if (this.accMag > 3.5) this.spikeAt = now;
    const cal = this.cal;
    if (!cal) return;
    const cosT = dot(unit(a), cal.up);
    this.tiltDeg = this.tiltDeg * 0.9 + 0.1 * (Math.acos(Math.max(-1, Math.min(1, cosT))) / RAD);
    // accelerazione lineare lungo l'asse di marcia
    let lin;
    if (e.acceleration && e.acceleration.x != null) lin = [e.acceleration.x, e.acceleration.y, e.acceleration.z];
    else lin = sub(a, scale(cal.up, cal.g0));
    const along = dot(lin, cal.fwd);
    this.along = this.along * 0.85 + along * 0.15;
    this._alongAvg = (this._alongAvg || 0) + this.along; this._alongN = (this._alongN || 0) + 1;
    // velocità angolari (gradi/s → rad/s) negli assi della moto
    if (rr && rr.alpha != null) {
      const w = [rr.beta * RAD, rr.gamma * RAD, rr.alpha * RAD];
      const wu = dot(w, cal.up), wl = dot(w, cal.lat), wf = dot(w, cal.fwd);
      const om = Math.sign(wu || 1) * Math.hypot(wu, wl);
      this.omega = this.omega * 0.8 + om * 0.2;
      this.roll = wf;
      this._omegaAvg = (this._omegaAvg || 0) + this.omega; this._omegaN = (this._omegaN || 0) + 1;
    }
    // velocità tra un fix e l'altro: integra l'accelerazione longitudinale
    if (this.sLong.known && this.v > 1) this.v = Math.max(0, this.v + this.sLong.value * this.along * dt);
    const v = this.v;
    if (this._yawSign !== undefined && this._yawSign !== this.sYaw.value) {
      // verso appena appreso: la stima in corso cambia segno subito, senza transitori
      this.lean = -this.lean; this.leanK = -this.leanK; this.prevLeanK = -this.prevLeanK;
    }
    this._yawSign = this.sYaw.value;
    const omega = this.sYaw.value * this.omega;  // + = curva a destra
    // piega cinematica, poi filtro complementare con il rollio integrato
    const leanK = v > 3 ? Math.atan(v * omega / G) / RAD : 0;
    this.leanK = this.leanK * 0.7 + leanK * 0.3;
    if (now - this.prevLeanKt > 200) {
      const dLk = (this.leanK - this.prevLeanK) / ((now - this.prevLeanKt) / 1000);
      if (Math.abs(dLk) > 8 && v > 8) this.sRoll.add(dLk, this.roll);
      this.prevLeanK = this.leanK; this.prevLeanKt = now;
    }
    if (this.sRoll.known) {
      this.lean = 0.97 * (this.lean + this.sRoll.value * this.roll / RAD * dt) + 0.03 * this.leanK;
    } else {
      this.lean = this.lean * 0.85 + this.leanK * 0.15;
    }
    if (v < 2) this.lean *= 0.9;
    this.lean = Math.max(-70, Math.min(70, this.lean));
    this.gLat = (v * omega) / G;
    this.gLong = this.sLong.known ? (this.sLong.value * this.along) / G : this.gLong * 0.9;
    // posizione tra un fix e l'altro: avanza lungo la rotta che ruota con l'imbardata
    if (this.pos && this.heading != null && v > 1) {
      this.heading = (this.heading + omega / RAD * dt + 360) % 360;
      this.pos = move(this.pos[0], this.pos[1], this.heading, v * dt);
    }
    if (this.pos && this.corr && this.corr.left > 0) {
      const k = Math.min(dt, this.corr.left) / 0.5;
      this.pos = [this.pos[0] + this.corr.la * k, this.pos[1] + this.corr.lo * k];
      this.corr.left -= dt;
    }
  }

  emit() {
    if (!this.running || !this.pos) return;
    const now = performance.now();
    // senza sensori di movimento: solo GPS
    if (!this.lastMotion || now - this.lastMotion > 1000) {
      this.lean = 0; this.gLat = 0;
      if (this.lastFix && this.prevFix) {
        const dt = (this.lastFix.t - this.prevFix.t) / 1000;
        this.gLong = dt > 0 ? ((this.lastGpsSpeed - (this.prevGps || this.lastGpsSpeed)) / dt) / G : 0;
      }
    }
    const fresh = this.lastFix && now - this.lastFix.t < 4000;
    const s = {
      t: Date.now() - this.t0, la: this.pos[0], lo: this.pos[1],
      s: this.v * 3.6, l: this.lean, gx: this.gLat, gy: this.gLong, al: this.alt,
    };
    if (!this.sYaw.known) s.u = 1;  // verso destra/sinistra non ancora appreso
    if (fresh && !this.paused) { this.samples.push(s); this.buffer.push(s); }
    this.onSample && this.onSample(s, this);
    if (this.crashDetection) this.checkCrash(now);
  }

  // Caduta: urto forte o telefono ribaltato, dopo che si andava, e poi fermi.
  checkCrash(now) {
    const recentlyMoving = this.movingAt && now - this.movingAt < 30000;
    const stopped = this.v < 5 / 3.6;
    if (stopped) { if (!this.stillSince) this.stillSince = now; } else this.stillSince = 0;
    const still5 = this.stillSince && now - this.stillSince > 5000;
    const impact = this.spikeAt && now - this.spikeAt < 15000;
    const tipped = this.tiltDeg > 60;
    if (this.crashArmed && recentlyMoving && still5 && (impact || tipped)) {
      this.crashArmed = false;
      this.onCrash && this.onCrash({ impact: !!impact, tipped });
    }
    if (!this.crashArmed && this.v > 15 / 3.6) this.crashArmed = true;
  }
}
