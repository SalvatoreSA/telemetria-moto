// Voce nel casco: a fine curva dice com'è andata, col fantasma dice quanto si è guadagnato, e fa un
// fischio breve se si passa la piega scelta. La logica (Narrator) è pura: riceve i campioni del
// registratore e restituisce frasi; la voce è quella del telefono (speechSynthesis), senza rete, ed
// esce dall'interfono come qualsiasi audio.
//
// Regole di sicurezza: si parla solo a curva finita e moto quasi dritta, una frase corta alla volta; se
// arriva un'altra curva prima di parlare la frase si butta. Il fischio è un avviso di limite, non un premio.
const HOLD = 500, MIN_LEAN = 15, MIN_MS = 1500, LATE = 3500;

export class Narrator {
  // curves: 'all' ogni curva, 'best' solo i nuovi massimi, 'off'; limit: gradi del fischio (0 = mai); ghost: distacco
  constructor({ curves = 'all', limit = 0, ghost = true } = {}) {
    Object.assign(this, { curves, limit, ghost });
    this.c = null; this.max = { l: 0, r: 0 }; this.over = false; this.wait = null; this.lastRes = null; this.lastSay = -1e9; this.n = 0;
  }
  // s: campione ({ t, s, l }); signOk: destra e sinistra già note; gs: stato del fantasma (o null).
  // Restituisce { beep: true } e/o { say: 'frase' }, oppure null.
  update(s, signOk = true, gs = null) {
    const a = Math.abs(s.l), out = {};
    if (this.limit && s.s > 20) {
      if (!this.over && a >= this.limit) { this.over = true; out.beep = true; }
      else if (this.over && a < this.limit - 5) this.over = false;
    }
    // curva in corso: stesso lato, oltre 8°; finisce quando si torna sotto 8° o si cambia lato
    const dir = Math.sign(s.l);
    if (this.c && (a < 8 || dir !== this.c.dir || s.s < 12)) { this.end(s); this.c = null; }
    if (!this.c && a >= 8 && s.s > 20) this.c = { dir, t0: s.t, v: 999, q: [], held: 0 };
    if (this.c) {
      const c = this.c;
      c.v = Math.min(c.v, s.s); c.q.push([s.t, a]);
      // piega tenuta mezzo secondo, come nel resto dell'app
      while (c.q.length > 1 && s.t - c.q[1][0] >= HOLD) c.q.shift();
      if (s.t - c.q[0][0] >= HOLD) c.held = Math.max(c.held, Math.min(...c.q.map(x => x[1])));
      if (a > 20) this.wait = null;      // si è già in un'altra curva: la frase di prima non serve più
    }
    if (gs?.result && gs.result !== this.lastRes) { this.lastRes = gs.result; if (this.ghost) this.gain = { t: s.t, v: gs.result.gain }; }
    // si parla a moto quasi dritta, lasciando mezzo secondo all'esito del fantasma
    if (this.wait) {
      const w = this.wait;
      if (s.t - w.t > LATE) this.wait = null;
      else if (a < 12 && s.t - w.t > (gs?.on && this.ghost ? 700 : 150) && s.t - this.lastSay > 2500) {
        this.wait = null;
        const g = this.gain && s.t - this.gain.t < LATE ? this.gain.v : null; this.gain = null;
        const say = [w.say(signOk), g == null ? '' : gainText(g)].filter(Boolean).join('. ');
        if (say) { out.say = say; this.lastSay = s.t; }
      }
    }
    return out.beep || out.say ? out : null;
  }
  end(s) {
    const c = this.c;
    if (s.t - c.t0 < MIN_MS || c.held < MIN_LEAN) return;
    this.n++;
    const k = c.dir < 0 ? 'l' : 'r', best = c.held > this.max[k] + 0.5 && this.max[k] > 0;
    this.max[k] = Math.max(this.max[k], c.held);
    const deg = Math.round(c.held), v = Math.round(c.v);
    this.wait = { t: s.t, say: ok => {
      const side = ok ? (c.dir < 0 ? 'Sinistra' : 'Destra') : 'Curva';
      if (this.curves === 'off' || (this.curves === 'best' && !best)) return '';
      return best && this.curves === 'best' ? `Nuovo massimo${ok ? (c.dir < 0 ? ' a sinistra' : ' a destra') : ''}, ${deg} gradi` : `${side} ${deg}, a ${v} all'ora`;
    } };
  }
}
function gainText(g) {
  const d = Math.round(Math.abs(g) * 10);
  if (d < 1) return 'Pari col fantasma';
  return `${g > 0 ? 'Guadagni' : 'Perdi'} ${d < 10 ? (d === 1 ? 'un decimo' : d + ' decimi') : d === 10 ? 'un secondo' : (d / 10).toFixed(1).replace('.', ',').replace(',0', '') + ' secondi'}`;
}

// Le pagine web possono parlare solo dopo un tocco: prime() va chiamata dentro il tocco su «Via».
export const voiceSupported = () => 'speechSynthesis' in window && typeof SpeechSynthesisUtterance === 'function';
let ctx = null;
export function prime(text = '') {
  try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); ctx.resume?.(); } catch {}
  if (voiceSupported()) speak(text || ' ', !text);
}
export function speak(text, silent = false) {
  if (!voiceSupported()) return;
  try {
    const u = new SpeechSynthesisUtterance(text), it = speechSynthesis.getVoices().find(v => /^it/i.test(v.lang));
    u.lang = 'it-IT'; if (it) u.voice = it;
    u.rate = 1.08; u.volume = silent ? 0 : 1;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch {}
}
export function beep() {
  if (!ctx) return;
  try {
    ctx.resume?.();
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = 'square'; o.frequency.value = 1250; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.01); g.gain.setValueAtTime(0.35, t + 0.14); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.2);
  } catch {}
}
export function hush() { try { speechSynthesis.cancel(); } catch {} }
