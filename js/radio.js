// Voce fra piloti: coi compagni dell'uscita, o con chi segue il link del giro. L'audio va da telefono a
// telefono (WebRTC); quando la rete mobile non lo permette passa a pacchetti compressi dal canale in
// tempo reale di Supabase, da solo. Niente si registra e niente si salva.
//
// Messaggi sul canale (k): hi = ci sono (id, nome, microfono), ciao = esco, o/a = proposta e risposta
// WebRTC, v = pacchetto di voce per chi non è collegato direttamente. Di ogni coppia chiama chi ha l'id minore.
import { unpack, PCM } from './voice-gate.js';
import { esc, toast, I } from './ui.js';
import { $t } from './i18n.js';

const ICE = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
const MAX = 8, HELLO = 12000, GONE = 40000, WAIT = 9000, LAG = 0.28;
const AC = () => window.AudioContext || window.webkitAudioContext;
export const radioSupported = () => typeof RTCPeerConnection === 'function' && !!navigator.mediaDevices?.getUserMedia && !!AC();
const micError = e => new Error(/NotAllowed|Security/.test(e.name) ? $t('Microfono non permesso: dai il permesso a Piega nelle impostazioni del browser e riprova.') : /NotFound|Overconstrained/.test(e.name) ? $t('Non trovo nessun microfono.') : $t('Il microfono è occupato da un\'altra app.'));
const AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
// Permesso chiesto prima di partire, quando si accende la voce nella preparazione del giro
export async function askMic() { try { (await navigator.mediaDevices.getUserMedia({ audio: AUDIO })).getTracks().forEach(t => t.stop()); } catch (e) { throw micError(e); } }
const session = type => { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch {} };
// voce: 28 kbit/s al massimo, quasi niente mentre si tace, e recupero dei pacchetti persi
const tune = sdp => { const m = sdp.match(/a=rtpmap:(\d+) opus\/48000/i); return m ? sdp.replace(new RegExp(`a=fmtp:${m[1]} [^\\r\\n]*`), `a=fmtp:${m[1]} minptime=10;useinbandfec=1;usedtx=1;stereo=0;maxaveragebitrate=28000`) : sdp; };
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 4096) s += String.fromCharCode(...u8.subarray(i, i + 4096)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// channel: { join(onMsg, onReady), send(msg), leave() } (api.voiceChannel); direct: false = solo dal server (prove)
export class Radio {
  constructor({ channel, uid = null, name = '', direct = true, onChange = () => {} }) {
    Object.assign(this, { channel, uid, name, direct, onChange });
    this.id = crypto.randomUUID(); this.peers = new Map(); this.state = 'off'; this.muted = false; this.open = false; this.level = 0; this.seq = 0; this.born = Date.now();
  }
  get people() { return [...this.peers.values()].map(p => ({ id: p.id, uid: p.uid, name: p.name, muted: p.muted, talking: p.talking, direct: p.direct })); }
  get busy() { return [...this.peers.values()].some(p => p.talking); }

  async start() {
    this.state = 'wait'; this.onChange();
    session('play-and-record');
    try { this.mic = await navigator.mediaDevices.getUserMedia({ audio: AUDIO }); } catch (e) { session('auto'); this.state = 'off'; this.onChange(); throw micError(e); }
    if (this.state !== 'wait') return this.release();
    this.ctx = new (AC())({ latencyHint: 'interactive' }); this.ctx.resume?.();
    const src = this.ctx.createMediaStreamSource(this.mic);
    try {
      await this.ctx.audioWorklet.addModule(new URL('./voice-gate.js', import.meta.url));
      const g = this.gate = new AudioWorkletNode(this.ctx, 'voce', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] }), out = this.ctx.createMediaStreamDestination();
      src.connect(g).connect(out); this.out = out.stream;
      g.port.onmessage = ({ data }) => { if ('open' in data) { this.open = data.open; for (const p of this.peers.values()) this.tell(p); this.onChange(); } if ('level' in data) this.level = data.level; if (data.pcm) this.packet(data.pcm); };
    } catch (e) { console.warn('filtro del microfono', e); this.out = this.mic; }      // senza filtro si parla lo stesso, sempre aperti
    // chiamata in arrivo o cuffie staccate: il telefono si riprende il microfono
    this.mic.getAudioTracks()[0].addEventListener('ended', () => { if (this.state === 'on') { this.lost = true; this.stop(); } });
    if (this.state !== 'wait') return this.release();
    this.state = 'on'; this.setMuted(this.muted);
    this.channel.join(m => this.hear(m), () => this.hello());
    this.timer = setInterval(() => this.tick(), 1000); this.bye = () => this.stop(); addEventListener('pagehide', this.bye);
    this.onChange();
  }
  stop() {
    if (this.state === 'off') return;
    this.state = 'off'; clearInterval(this.timer); removeEventListener('pagehide', this.bye);
    try { this.channel.send({ k: 'ciao', f: this.id }); } catch {}
    for (const p of this.peers.values()) this.drop(p); this.peers.clear();
    setTimeout(() => this.channel.leave(), 150);
    this.release(); this.onChange();
  }
  // microfono e audio. Anche per chi esce mentre il telefono sta ancora chiedendo il permesso: arrivato dopo, si restituisce
  release() { this.gate?.port.postMessage({ stop: true }); this.mic?.getTracks().forEach(t => t.stop()); if (this.ctx?.state !== 'closed') this.ctx?.close().catch(() => {}); session('auto'); }
  setMuted(v) {
    this.muted = v; this.mic?.getAudioTracks().forEach(t => { t.enabled = !v; }); this.gate?.port.postMessage({ muted: v }); if (v) this.open = false;
    if (this.state === 'on') this.hello(); this.onChange();
  }

  // ---------------------------------------------------------------- chi c'è
  hello(to) { this.last = Date.now(); this.channel.send({ k: 'hi', f: this.id, u: this.uid, n: this.name, m: this.muted, b: this.born, ...(to && { to }) }); }
  hear(m) {
    if (this.state !== 'on' || !m || m.f === this.id || (m.to && !(Array.isArray(m.to) ? m.to.includes(this.id) : m.to === this.id))) return;
    let p = this.peers.get(m.f);
    if (m.k === 'ciao') { if (p) { this.drop(p); this.peers.delete(m.f); this.relayed(); this.onChange(); } return; }
    if (m.k === 'hi') {
      if (!p) {
        if (this.peers.size >= MAX - 1) {
          // linea piena: resta fuori chi è arrivato dopo
          if ([...this.peers.values()].filter(q => q.born < this.born).length >= MAX - 1) { this.full = true; this.stop(); }
          return;
        }
        p = { id: m.f, born: m.b || 0, direct: false, talking: false, tries: 0, next: 0, at: 0 }; this.peers.set(m.f, p); this.hello(m.f); this.relayed();
      }
      Object.assign(p, { uid: m.u || null, name: String(m.n || $t('Qualcuno')).slice(0, 40), muted: !!m.m, seen: Date.now() }); this.onChange();
      return;
    }
    if (!p) return;                                       // prima ci si presenta
    p.seen = Date.now();
    if (m.k === 'o') this.answer(p, m.s); else if (m.k === 'a') p.pc?.setRemoteDescription({ type: 'answer', sdp: m.s }).catch(() => {});
    else if (m.k === 'v' && !p.direct) this.play(p, m);
  }
  tick() {
    const now = Date.now(); if (now - this.last > HELLO) this.hello();
    if (this.ctx.state !== 'running') this.ctx.resume?.().catch(() => {});          // dopo una chiamata o lo schermo spento
    for (const p of [...this.peers.values()]) {
      if (now - p.seen > GONE) { this.drop(p); this.peers.delete(p.id); this.relayed(); this.onChange(); continue; }
      if (!p.direct && p.talking && now - p.heard > 700) { p.talking = false; this.onChange(); }
      // chiama chi ha l'id minore; se non riesce riprova sempre più di rado (la rete cambia, in moto)
      if (this.direct && !p.direct && this.id < p.id && now >= p.at) { p.at = now + Math.min(90000, WAIT * 2 ** p.tries++); this.call(p); }
    }
  }

  // ---------------------------------------------------------------- da telefono a telefono
  link(p) {
    this.drop(p);
    const pc = p.pc = new RTCPeerConnection({ iceServers: ICE });
    this.out.getAudioTracks().forEach(t => pc.addTrack(t, this.out));
    const dc = p.dc = pc.createDataChannel('voce', { negotiated: true, id: 1 });
    dc.onopen = () => this.tell(p); dc.onmessage = e => { p.talking = e.data === '1'; this.onChange(); };
    pc.ontrack = e => { if (p.pc !== pc) return; const a = p.audio = new Audio(); a.autoplay = true; a.playsInline = true; a.srcObject = e.streams[0] || new MediaStream([e.track]); a.play().catch(() => {}); };
    pc.onconnectionstatechange = () => {
      if (p.pc !== pc) return;
      const on = pc.connectionState === 'connected';
      if (on !== p.direct && (on || ['failed', 'disconnected', 'closed'].includes(pc.connectionState))) { p.direct = on; p.talking = false; if (on) p.tries = 0; else p.at = Date.now() + 1500; this.relayed(); this.onChange(); }
    };
    return pc;
  }
  tell(p) { if (p.dc?.readyState === 'open') try { p.dc.send(this.open && !this.muted ? '1' : '0'); } catch {} }
  // proposte complete di indirizzi (niente scambio a pezzi: meno messaggi); 1,2 s al massimo per raccoglierli
  async gather(pc) { if (pc.iceGatheringState !== 'complete') await new Promise(r => { const t = setTimeout(r, 1200); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); r(); } }); }); return tune(pc.localDescription.sdp); }
  async call(p) { try { const pc = this.link(p); await pc.setLocalDescription(await pc.createOffer()); const s = await this.gather(pc); if (p.pc === pc) this.channel.send({ k: 'o', f: this.id, to: p.id, s }); } catch (e) { console.warn('voce', e); } }
  async answer(p, sdp) { if (!this.direct) return; try { const pc = this.link(p); await pc.setRemoteDescription({ type: 'offer', sdp }); await pc.setLocalDescription(await pc.createAnswer()); const s = await this.gather(pc); if (p.pc === pc) this.channel.send({ k: 'a', f: this.id, to: p.id, s }); } catch (e) { console.warn('voce', e); } }
  drop(p) { const pc = p.pc; p.pc = p.dc = null; p.direct = false; try { pc?.close(); } catch {} if (p.audio) { p.audio.srcObject = null; p.audio = null; } }

  // ---------------------------------------------------------------- dal server, a pacchetti
  relayed() { const n = [...this.peers.values()].filter(p => !p.direct).length; this.gate?.port.postMessage({ relay: !n ? 0 : this.peers.size > 3 ? 320 : 200 }); }
  packet(u8) { const to = [...this.peers.values()].filter(p => !p.direct).map(p => p.id); if (to.length && !this.muted) this.channel.send({ k: 'v', f: this.id, to, q: this.seq++, a: b64(u8) }); }
  play(p, m) {
    let f; try { f = unpack(unb64(m.a)); } catch { return; }
    if (!f.length || f.length > PCM * 2) return;
    p.heard = Date.now(); if (!p.talking) { p.talking = true; this.onChange(); }
    const now = this.ctx.currentTime; if (p.next < now + 0.03) p.next = now + LAG;       // riserva contro i ritardi della rete
    if (p.next > now + 1.4) return;                                                      // troppo indietro: si salta
    const b = this.ctx.createBuffer(1, f.length, PCM), s = this.ctx.createBufferSource(); b.copyToChannel(f, 0); s.buffer = b; s.connect(this.ctx.destination); s.start(p.next); p.next += f.length / PCM;
  }
}

// Pulsante unico della voce (cruscotto, pagina dell'uscita, chi segue il link): il primo tocco mette in
// linea, i successivi aprono e chiudono il microfono. make() crea la Radio; onPeople(elenco) la disegna altrove.
export function radioButton(btn, { make, onPeople = () => {} }) {
  let r = null;
  // da muti il telefono tiene ancora il microfono (e il Bluetooth resta in qualità chiamata): qui si esce
  const bye = document.createElement('button'); bye.className = btn.className; bye.type = 'button'; bye.hidden = true; bye.innerHTML = `${I.close}<span>${$t('Esci')}</span>`; btn.after(bye);
  const draw = () => {
    const s = r?.state || 'off', on = s === 'on', k = !on ? s : r.muted ? 'muted' : r.open ? 'talk' : 'live';
    if (btn._k !== k) { btn._k = k; btn.dataset.radio = k; btn.setAttribute('aria-pressed', String(on && !r.muted)); btn.innerHTML = `${on && !r.muted ? I.mic : I.micoff}<span>${s === 'wait' ? $t('Un attimo') : !on ? $t('Parla') : r.muted ? $t('Muto') : $t('In linea')}</span>`; }
    bye.hidden = k !== 'muted'; onPeople(on ? r.people : [], r);
  };
  const ctl = {
    get busy() { return !!r?.busy; }, get people() { return r?.state === 'on' ? r.people : []; }, get radio() { return r; },
    async on() {
      if (r && r.state !== 'off') return;
      r = make(() => { if (r?.state === 'off' && (r.full || r.lost)) { toast(r.full ? $t`La linea è piena: al massimo in ${MAX}.` : $t('Voce interrotta: tocca «Parla» per rientrare.'), 5000); r.full = r.lost = false; } draw(); });
      try { await r.start(); } catch (e) { toast(e.message, 5000); draw(); }
    },
    stop() { r?.stop(); draw(); },
  };
  btn.onclick = () => (r?.state === 'on' ? r.setMuted(!r.muted) : ctl.on());
  bye.onclick = () => ctl.stop();
  draw();
  return ctl;
}
// Chi è in linea, per gli elenchi sul cruscotto
export const voiceItem = p => `<div class="gitem vo${p.talking ? ' talk' : ''}">${p.muted ? I.micoff : I.mic}<b>${esc(p.name)}</b></div>`;
