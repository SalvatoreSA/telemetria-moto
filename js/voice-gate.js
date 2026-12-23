// Microfono da casco: lascia passare la voce e chiude su vento e motore. Gira in un AudioWorklet (thread
// dell'audio) ma la logica è pura e si prova in Node (test/track-tests.mjs). In più prepara i pacchetti
// compressi per quando due telefoni non riescono a parlarsi direttamente (js/radio.js).
//
// Come decide: la voce è più forte del rumore di fondo degli ultimi due secondi nella banda del parlato, e
// ha un'altezza (le corde vocali vibrano fra 75 e 350 Hz): il vento no. Il motore l'altezza ce l'ha, ma è
// costante e finisce nel fondo. L'uscita è in ritardo di 120 ms, così la prima sillaba non si perde.

class Biquad {
  constructor(type, f, rate, q = Math.SQRT1_2) {
    const w = 2 * Math.PI * Math.min(f, rate * 0.45) / rate, c = Math.cos(w), a = Math.sin(w) / (2 * q), k = type === 'high' ? 1 + c : 1 - c, a0 = 1 + a;
    this.b0 = k / 2 / a0; this.b1 = (type === 'high' ? -k : k) / a0; this.b2 = this.b0; this.a1 = -2 * c / a0; this.a2 = (1 - a) / a0; this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }
  run(x) { const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2; this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y; }
}

const FRAME = 0.01, LOOK = 0.12, HOLD = 0.5, OPEN = 8, STAY = 5, QUIET = -56, VOICED = 0.45;
export class VoiceGate {
  constructor(rate) {
    this.rate = rate; this.n = Math.round(rate * FRAME);
    this.hp = [new Biquad('high', 170, rate), new Biquad('high', 170, rate)];                 // via il rombo dall'uscita
    this.det = [new Biquad('high', 350, rate), new Biquad('high', 350, rate), new Biquad('low', 3000, rate)];
    this.lp = [new Biquad('high', 90, rate), new Biquad('low', 1000, rate), new Biquad('low', 1000, rate)];
    this.dec = Math.max(1, Math.round(rate / 8000)); this.fs = rate / this.dec;
    this.pit = new Float32Array(Math.round(this.fs * 0.045)); this.pi = 0;                     // ultimi 45 ms, per l'altezza
    this.line = new Float32Array(Math.round(rate * LOOK)); this.li = 0;
    this.sum = 0; this.k = 0; this.dk = 0; this.lev = -90; this.mins = [90, 90, 90, 90, 90, 90, 90, 90]; this.mk = 0; this.frames = 0;
    this.hot = 0; this.voice = 0; this.hold = 0; this.open = false; this.gain = 0; this.muted = false; this.step = 1 / (rate * 0.012);
  }
  get floor() { return Math.min(...this.mins); }
  // ingresso → uscita (stessa lunghezza)
  process(inp, out) {
    for (let i = 0; i < inp.length; i++) {
      const x = inp[i]; let d = x, p = x, y = x;
      for (const f of this.det) d = f.run(d);
      for (const f of this.lp) p = f.run(p);
      for (const f of this.hp) y = f.run(y);
      this.sum += d * d;
      if (++this.dk >= this.dec) { this.dk = 0; this.pit[this.pi] = p; this.pi = (this.pi + 1) % this.pit.length; }
      if (++this.k >= this.n) this.frame();
      const late = this.line[this.li]; this.line[this.li] = y; this.li = (this.li + 1) % this.line.length;
      const want = this.open && !this.muted ? 1 : 0;
      this.gain = want > this.gain ? Math.min(1, this.gain + this.step) : Math.max(0, this.gain - this.step);
      out[i] = late * this.gain;
    }
    return this.open && !this.muted;
  }
  frame() {
    const e = 10 * Math.log10(this.sum / this.k + 1e-9); this.sum = 0; this.k = 0;
    const floor = this.frames < 20 ? Math.min(e, this.floor) : this.floor;
    // fondo: il minimo del livello smussato negli ultimi due secondi
    this.lev += (e - this.lev) * 0.25;
    if (this.frames % 25 === 0) { this.mk = (this.mk + 1) % 8; this.mins[this.mk] = 90; }
    this.mins[this.mk] = Math.min(this.mins[this.mk], this.lev); this.frames++;
    const over = e - floor;
    this.hot = over > OPEN && e > QUIET ? Math.min(6, this.hot + 1) : Math.max(0, this.hot - 1);
    if (this.hot >= 2 && this.frames % 2 === 0 && !this.open) this.voice = this.pitch() > VOICED ? Math.min(6, this.voice + 2) : Math.max(0, this.voice - 1);
    else if (this.hot < 2) this.voice = 0;
    if (!this.open) { if (this.hot >= 3 && this.voice >= 4) { this.open = true; this.hold = 0; this.check = 0; } return; }
    // aperto: resta finché c'è voce; se per 0,8 s il suono è forte ma senza altezza era una folata
    if (this.frames % 4 === 0) this.check = this.pitch() > VOICED ? 0 : this.check + 4;
    if (over > STAY && e > QUIET && this.check < 80) this.hold = 0; else if (++this.hold * FRAME > HOLD) { this.open = false; this.voice = 0; }
  }
  // quanto il suono si ripete uguale (0 rumore, 1 nota pura), fra 75 e 350 Hz
  pitch() {
    const N = this.pit.length, b = this.buf ||= new Float32Array(N); for (let i = 0; i < N; i++) b[i] = this.pit[(this.pi + i) % N];
    const a = Math.floor(this.fs / 350), z = Math.min(N - 60, Math.ceil(this.fs / 75)), W = N - z; let best = 0;
    for (let l = a; l <= z; l++) { let s = 0, e0 = 1e-9, e1 = 1e-9; for (let i = 0; i < W; i++) { s += b[i] * b[i + l]; e0 += b[i] * b[i]; e1 += b[i + l] * b[i + l]; } const r = s / Math.sqrt(e0 * e1); if (r > best) best = r; }
    return best;
  }
}

// ------------------------------------------------------------------ pacchetti compressi (IMA ADPCM, 4 bit a campione)
const IDX = [-1, -1, -1, -1, 2, 4, 6, 8], STEPS = Array.from({ length: 89 }, (_, i) => Math.min(32767, Math.floor(7 * 1.1 ** i)));
export const PCM = 16000;
export function pack(f32) {
  const n = f32.length & ~1, out = new Uint8Array(3 + n / 2), S = i => Math.max(-32768, Math.min(32767, Math.round(f32[i] * 32767)));
  let v = S(0), ix = 20; new DataView(out.buffer).setInt16(0, v); out[2] = ix;
  for (let i = 0; i < n; i++) {
    let d = S(i) - v, c = 0, st = STEPS[ix], q = st >> 3; if (d < 0) { c = 8; d = -d; }
    if (d >= st) { c |= 4; d -= st; q += st; } st >>= 1; if (d >= st) { c |= 2; d -= st; q += st; } st >>= 1; if (d >= st) { c |= 1; q += st; }
    v = Math.max(-32768, Math.min(32767, v + (c & 8 ? -q : q))); ix = Math.max(0, Math.min(88, ix + IDX[c & 7]));
    out[3 + (i >> 1)] |= i & 1 ? c << 4 : c;
  }
  return out;
}
export function unpack(u8) {
  let v = new DataView(u8.buffer, u8.byteOffset).getInt16(0), ix = Math.min(88, u8[2]); const out = new Float32Array((u8.length - 3) * 2);
  for (let i = 0; i < out.length; i++) {
    const c = (u8[3 + (i >> 1)] >> (i & 1 ? 4 : 0)) & 15, st = STEPS[ix]; let q = st >> 3; if (c & 4) q += st; if (c & 2) q += st >> 1; if (c & 1) q += st >> 2;
    v = Math.max(-32768, Math.min(32767, v + (c & 8 ? -q : q))); ix = Math.max(0, Math.min(88, ix + IDX[c & 7])); out[i] = v / 32768;
  }
  return out;
}
// da qualunque frequenza a 16 kHz (filtro, poi interpolazione)
export class Down {
  constructor(rate) { this.r = rate / PCM; this.f = [new Biquad('low', 7000, rate, 0.54), new Biquad('low', 7000, rate, 1.31)]; this.t = 0; this.p = 0; }
  push(block, out) { for (let i = 0; i < block.length; i++) { let y = block[i]; for (const f of this.f) y = f.run(y); while (this.t < 1) { out.push(this.p + (y - this.p) * this.t); this.t += this.r; } this.t -= 1; this.p = y; } }
}

// ------------------------------------------------------------------ nel thread dell'audio
if (typeof registerProcessor === 'function') registerProcessor('voce', class extends AudioWorkletProcessor {
  constructor() {
    super(); this.g = new VoiceGate(sampleRate); this.d = new Down(sampleRate); this.pcm = []; this.relay = 0; this.was = false; this.peak = 0; this.n = 0;
    this.port.onmessage = ({ data }) => { if ('muted' in data) this.g.muted = data.muted; if ('relay' in data) this.relay = data.relay; if (data.stop) this.dead = true; };
  }
  process([inp], [out]) {
    if (this.dead) return false;
    const x = inp[0], y = out[0]; if (!x) return true;
    const open = this.g.process(x, y); for (let c = 1; c < out.length; c++) out[c].set(y);
    if (open !== this.was) { this.was = open; this.port.postMessage({ open }); }
    for (let i = 0; i < x.length; i += 8) this.peak = Math.max(this.peak, Math.abs(x[i]));
    if ((this.n += x.length) > sampleRate / 8) { this.port.postMessage({ level: this.peak }); this.n = 0; this.peak = 0; }
    // per chi non è collegato direttamente: pacchetti da relay ms, solo mentre si parla
    if (this.relay && (open || this.g.gain > 0)) this.d.push(y, this.pcm);
    const size = PCM * this.relay / 1000;
    if (this.pcm.length && (this.pcm.length >= size || (!open && this.g.gain === 0))) { const p = pack(Float32Array.from(this.pcm.splice(0, size || this.pcm.length))); this.port.postMessage({ pcm: p }, [p.buffer]); }
    return true;
  }
});
