// Il palco del reel: window.disegna(T) compone il fotogramma a T secondi, come nel video di presentazione. Le scene stanno in fila sulle battute di copione.js.
import { Film } from './film.js'; import { Cruscotto } from '../cruscotto.js'; import { muraglione, stelvio, fantasma } from '../dati.js'; import { tempi, SCENE, B } from './copione.js'; import { clamp, ease, out3, lerp, el } from '../attrezzi.js';
const Q = new URLSearchParams(location.search), V = Q.get('f') !== 'h', W = V ? 1080 : 1920, H = V ? 1920 : 1080, P = (h, v) => (V ? v : h), NES = +(Q.get('n') || 6), TT = tempi(); window.TT = TT;
const ui = document.getElementById('ui'), tre = document.getElementById('tre'); document.body.classList.toggle('v', V);
const mescola = (a, b, k) => a.map((v, i) => lerp(v, b[i], k)), RED = '#b50d18';
let _s, _m; const ST = () => (_s ||= stelvio()), M = () => (_m ||= muraglione());
// scritte che entrano a scatto sul colpo: [classe, testo, istante]
function titolo(root, y, c, righe, bordo = true) {
  const t = el('tit' + (bordo ? ' bordo' : ''), '', root, `top:${y}px;--c:${c}px`), L = righe.map(([cls, tx, at]) => ({ e: el(cls, tx, t), at })), max = W * P(0.92, 0.93);
  for (const l of L) { const s = document.createElement('span'); s.textContent = l.e.textContent; l.e.textContent = ''; l.e.append(s); s.style.display = 'inline-block'; const k = Math.min(1, max / s.offsetWidth); if (k < 1) l.e.style.fontSize = (parseFloat(getComputedStyle(l.e).fontSize) * k).toFixed(1) + 'px'; }
  return s => { for (const { e, at } of L) { const u = (s - at) / 0.13; e.style.visibility = u < 0 ? 'hidden' : ''; e.style.transform = `scale(${(1 + 0.22 * (1 - out3(u))).toFixed(4)})`; e.style.opacity = clamp(u * 3 + 0.4).toFixed(3); } };
}
const nota = (r, tx, y) => el('nota', tx, r, `top:${y}px`);
const riq = (r, x, y, w, h) => { const e = el('riq', '', r, `left:${x}px;top:${y}px;width:${w}px;height:${h}px`); e.w = w; e.h = h; return e; };
const pieno = r => riq(r, 0, 0, W, H);
async function film(box, o) { const f = await new Film({ W: box.w, H: box.h, ...o }).prepara(); box.append(f.canvas); return f; }
// tremolio della macchina a mano, più forte sui colpi della cassa
const mano = (T, k = 1) => { const u = T % B, c = Math.exp(-u / 0.09); return [Math.sin(T * 7.3) * 0.004 * k + Math.sin(T * 41) * 0.006 * c * k, Math.cos(T * 5.9) * 0.004 * k + Math.cos(T * 47) * 0.006 * c * k]; };
const colpo = (T, id, k = 0.55, d = 0.11) => { const t = T - TT.scene[id][0]; return t < 0 ? 0 : k * Math.exp(-t / d); };
// a filo d'asfalto: angolo attorno alla moto (come le altre inquadrature), distanza, altezza da terra, altezza a cui guarda, spostamento di lato
const terra = (a, d, h, su, fov, m, lato = 0, rollio = 0) => (c, f) => { const o = f.me.root.position, q = a - f.me.root.rotation.y * -1, X = Math.cos(q), Z = -Math.sin(q); c.position.set(o.x + Math.sin(q) * d, o.y + h, o.z + Math.cos(q) * d); c.up.set(0, 1, 0); c.lookAt(o.x + X * (lato + m[0]), o.y + su + m[1], o.z + Z * (lato + m[0])); c.rotateZ(rollio); c.fov = fov; c.near = 0.1; };
const curva = (cv, S, f) => cv.find(c => f(c, S[c.apex].t)), LUCE = { giro: null };
// schermo diviso: sopra, fascia nera col titolo, sotto (in orizzontale: due riquadri affiancati e la fascia in basso)
const DIV = V ? { a: [0, 0, 1080, 800], t: 822, c: 132, b: [0, 1100, 1080, 820] } : { a: [0, 0, 1080, 800], t: 822, c: 124, b: [1090, 0, 830, 800] };
// il telefono vero, inquadrato da vicino nel riquadro b: y = quale parte del cruscotto si vede
const teleB = (e, k, y) => { e.style.transform = `translate(${(DIV.b[2] - 390 * k) / 2}px,${y}px) scale(${k})`; };

const SC = {
  // addosso: la moto arriva piegata verso la macchina bassa sull'asfalto
  gancio: {
    async init(r) { const s = await ST(); this.k = await film(pieno(r), { samples: s.a, look: { kind: 'naked', color: RED } }); const { cv } = this.k; this.c = cv.find(c => c.lean > 36 && s.a[c.apex].t > 1240000); this.ap = s.a[this.c.apex].t; this.g = Math.round(this.c.lean); await this.k.carica(this.ap - 3000, this.ap + 3000);
      this.t = titolo(r, P(725, 1130), P(122, 168), [['su', 'Giro simulato, Passo dello Stelvio', -1], ['', 'Questa moto è piegata', -1], ['oro', `di ${this.g} gradi.`, B]]); },
    draw(t, d, T) { const u = t / d, dir = this.c.dir; this.k.gira(this.ap - 560 + t * 420, q => [mescola([Math.PI + dir * 0.50, 0.04, P(2.2, 3.5), 1.8, 40, 0], [Math.PI + dir * 0.92, 0.07, P(2.0, 3.1), 1.65, 40, 0], ease(u + q * 0.02)), { dx: dir * P(0.12, 0.20) + mano(T)[0], dy: P(0.10, 0.24) + mano(T)[1] }], { n: NES, clock: T, lampo: colpo(T, 'gancio', 0.7, 0.14), luna: 0.5, viso: [dir * -1.5, 1.3, -2.4, 9], lento: 0.5, ms: 14, alone: 0.75, macchina: terra(Math.PI - dir * lerp(0.22, 0.50, ease(u)), P(lerp(4.6, 3.75, ease(u)), lerp(4.6, 3.7, ease(u))), 0.17, P(0.38, 0.49), P(31, 34), mano(T), -dir * 0.42, dir * 0.07) }); this.t(t); },
  },
  misura: {
    async init(r) { const s = await ST(); this.k = await film(riq(r, ...DIV.a), { samples: s.a, look: { kind: 'naked', color: RED } }); this.t0 = SC_ap(s.a, this.k.cv, c => c.lean > 34, 300000) - 2300; this.dm = this.k.cv.find(c => s.a[c.apex].t === this.t0 + 2300).dir; await this.k.carica(this.t0, this.t0 + 6000);
      const b = riq(r, ...DIV.b), e = el('tel', '', b); this.c = new Cruscotto(e, s.a, { centro: [this.t0, this.t0 + 5000], zoom: 16 }); await this.c.mappa(); teleB(e, V ? 2.45 : 1.95, V ? -10 : 10); this.t = titolo(r, DIV.t, DIV.c, [['', 'La piega la misura', 0.02], ['oro', 'il telefono sul manubrio.', 2 * B]], false); },
    draw(t, d, T) { const g = this.t0 + t * 1000; this.k.gira(g, q => { const k = ease((t + q * 0.03) / d); return [mescola([Math.PI - 0.34, 0.10, 2.0, 1.9, 26, 0], [Math.PI + 0.30, 0.06, 1.75, 1.7, 26, 0], k), { dx: mano(T)[0], dy: 0.04 + mano(T)[1] }]; }, { n: NES, clock: T, lampo: colpo(T, 'misura'), luna: 2.6, viso: [0.9, 1.6, -2.0, 7], alone: 0.35, macchina: terra(Math.PI + lerp(-0.45, 0.42, ease(t / d)), lerp(3.6, 2.7, ease(t / d)), lerp(0.55, 0.85, t / d), lerp(0.76, 0.86, t / d), 31, mano(T), -this.dm * 0.38 * Math.sin(Math.PI * clamp(t / d))) }); this.c.disegna(g, { clock: g }); this.t(t); },
  },
  errore: {
    async init(r) { const s = await ST(); this.k = await film(pieno(r), { samples: s.a, look: { kind: 'naked', color: RED } }); this.ap = SC_ap(s.a, this.k.cv, c => c.lean > 34, 380000); this.d = this.k.cv.find(c => s.a[c.apex].t === this.ap).dir; await this.k.carica(this.ap - 3000, this.ap + 3000); this.t = titolo(r, P(780, 1130), P(126, 176), [['', 'Può sbagliare', 0.02], ['oro', 'di circa tre gradi.', B]]); },
    draw(t, d, T) { this.k.gira(this.ap - 1300 + t * 1000, q => [[0.72 * this.d, 0.10, P(2.5, 3.2), 2.2, 38, 0.8], { dx: -0.42 * this.d + mano(T, 2)[0], dy: P(0.12, 0.26) + mano(T, 2)[1] }], { n: NES, clock: T, lampo: colpo(T, 'errore'), luna: 3.0, viso: [1.2, 1.5, 2.4, 5], acqua: 1.3, macchina: (c, f) => { const k = t / d, m = mano(T, 2); f.mira(c, V ? [this.d * lerp(-1.45, -1.0, k), lerp(0.30, 0.42, k), lerp(3.5, 3.15, k)] : [this.d * lerp(-0.62, -0.46, k), lerp(0.26, 0.34, k), lerp(0.42, 0.62, k)], [this.d * P(-0.10, -0.36) + m[0], P(-0.30, -0.70) + m[1], P(-0.95, -0.2)], P(46, 44)); c.rotateZ(-this.d * 0.07); } }); this.t(t); },
  },
  // dentro il casco, poi di fianco
  auricolari: {
    async init(r) { const s = await ST(); this.k = await film(pieno(r), { samples: s.a, look: { kind: 'naked', color: RED } }); this.ap = SC_ap(s.a, this.k.cv, c => c.lean > 34, 290000); await this.k.carica(this.ap - 3000, this.ap + 6000); this.t = titolo(r, P(690, 1110), P(116, 160), [['', 'Dopo ogni curva', 0.02], ['', 'negli auricolari', B], ['oro', 'ti dice com\'è andata.', 4 * B]]); },
    draw(t, d, T) { const due = t >= 4 * B - 1e-3; if (!due) this.k.gira(this.ap - 1500 + t * 1000, q => [[Math.PI - 0.7, 0.05, 1.5, 1.2, 28, 0], { dy: P(0.1, 0.30) }], { n: NES, clock: T, lampo: colpo(T, 'auricolari'), luna: 0.6, viso: [-1.1, 1.7, -1.9, 5], alone: 0.2, macchina: (c, f) => { const k = t / (4 * B); f.mira(c, [lerp(-1.15, -0.75, k), lerp(0.02, 0.10, k), lerp(-1.75, -1.95, k)], [mano(T)[0] * 0.5, -0.12 + mano(T)[1] * 0.5, 0], P(30, 34)); } }); else { const v = t - 4 * B; this.k.gira(this.ap - 1500 + t * 1000, q => [[Math.PI / 2 + 0.55 - (v + q * 0.03) * 0.12, 0.05, P(2.35, 2.75), 1.5, 24, 0], { dx: mano(T)[0], dy: P(0.10, 0.26) + mano(T)[1] }], { n: NES, clock: T, luna: 2.2, viso: [1.7, 1.7, -1.6, 6], lampo: 0.4 * Math.exp(-v / 0.1), alone: 0.3, sguardo: 0.95 * ease(clamp((v - 0.5) / 0.55)) }); } this.t(t); },
  },
  // il tuo giro migliore, viola e trasparente, un soffio più indietro
  fantasma: {
    async init(r) { const s = await ST(); this.k = await film(pieno(r), { samples: s.a, look: { kind: 'naked', color: RED }, altri: [{ samples: s.b, moto: 'cbr', look: { kind: 'naked', color: '#8a5cff' } }], fantasmi: ['#8a5cff'] }); this.t0 = 213200; await this.k.carica(this.t0, this.t0 + 7000); this.t = titolo(r, P(690, 1090), P(116, 156), [['', 'Se la strada l\'hai già fatta,', 0.02], ['oro', 'corri contro', 3 * B], ['oro', 'il tuo giro migliore.', 4 * B]]); },
    draw(t, d, T) { const due = t >= 4 * B - 1e-3, v = t - 4 * B; this.k.gira(this.t0 + t * 1000, q => [due ? mescola([Math.PI + 0.55, 0.06, P(2.3, 3.2), 3.0, 32, 0], [Math.PI + 0.12, 0.09, P(1.9, 2.6), 2.6, 32, 0], v / (d / 2)) : mescola([0.62, 0.05, P(2.6, 3.7), 3.4, 36, 0.5], [0.12, 0.07, P(2.2, 3.2), 3.0, 36, 0.5], (t + q * 0.03) / (d / 2)), { dx: mano(T)[0] + (due ? P(0, 0.06) : P(0, -0.16)), dy: P(0.12, 0.24) + mano(T)[1] }], { n: NES, clock: T, lampo: due ? 0.4 * Math.exp(-v / 0.1) : colpo(T, 'fantasma'), luna: due ? 0.6 : 2.0, viso: [-1.4, 1.5, due ? -2.4 : 2.2, 6], alone: 0.6 }); this.t(t); },
  },
  // la musica si svuota: il giro si ferma, l'acqua resta in aria e la macchina gli gira intorno
  replay: {
    async init(r) { const s = await ST(); this.k = await film(pieno(r), { samples: s.a, look: { kind: 'naked', color: RED } }); this.ap = SC_ap(s.a, this.k.cv, c => c.lean > 34, 330000); this.d = this.k.cv.find(c => s.a[c.apex].t === this.ap).dir; await this.k.carica(this.ap - 3000, this.ap + 3000); this.k.senzaPaletti(); this.t = titolo(r, P(780, 1130), P(126, 160), [['', 'A casa ti fermi in una curva', 0.02], ['oro', 'e ci giri intorno.', 3 * B]]); },
    draw(t, d, T) { const f = 0.55 * (1 - Math.exp(-t / 0.22)) * 0.4, u = ease(t / d); this.k.gira(this.ap - 180 + f * 1000 + t * 6, q => { const k = lerp(0.8, 5.0, clamp(u + q * 0.0012)); return [[k * -this.d, 0.05 + 0.13 * Math.sin(u * Math.PI), P(2.15, 2.6) - 0.40 * Math.sin(u * Math.PI), 2.2, 32, 0], { dx: 0, dy: P(0.12, 0.26) }]; }, { n: NES, clock: TT.scene.replay[0] + f * 0.5, lampo: colpo(T, 'replay', 0.9, 0.2), luna: 2.3 + u, viso: [this.d * 1.5, 1.5, 1.6, 6], ms: 1.5, acqua: 1.5, alone: 0.6 }); this.t(t); },
  },
  sporgi: {
    async init(r) { const s = await ST(); this.k = await film(pieno(r), { samples: s.a, look: { kind: 'naked', color: RED } }); const c = this.k.cv.find(c => c.lean > 35 && s.a[c.apex].t > 530000); this.d = c.dir; this.ap = s.a[c.apex].t; await this.k.carica(this.ap - 2000, this.ap + 2000); this.t = titolo(r, P(780, 1130), P(126, 172), [['', 'E stima di quanto', 0.02], ['oro', 'ti sporgi.', B]]); },
    draw(t, d, T) { this.k.gira(this.ap - 500 + t * 420, q => [mescola([Math.PI + 0.34 * this.d, 0.10, P(2.3, 3.0), 1.9, 28, 0], [Math.PI - 0.06 * this.d, 0.14, P(2.1, 2.75), 1.8, 28, 0], (t + q * 0.03) / d), { dx: this.d * 0.12 + mano(T)[0], dy: P(0.14, 0.22) + mano(T)[1] }], { n: NES, clock: T, lampo: colpo(T, 'sporgi'), luna: 0.5, viso: [this.d * -1.4, 1.7, -2.2, 7], alone: 0.4, ms: 14, taglio: 1.3, macchina: terra(Math.PI - this.d * lerp(0.10, 0.34, t / d), P(lerp(4.0, 3.5, t / d), lerp(3.9, 3.55, t / d)), 0.62, P(0.52, 0.45), P(30, 32), mano(T), -this.d * 0.42, this.d * 0.06) }); this.t(t); },
  },
  gruppo: {
    async init(r) { const s = await ST(), m = await M(); this.k = await film(riq(r, ...DIV.a), { samples: s.a, look: { kind: 'naked', color: RED }, altri: [{ samples: s.b, look: { kind: 'naked', color: '#2f7fe0' } }, { samples: s.c, look: { kind: 'sport', color: '#f0690a' } }] }); this.t0 = 215500; await this.k.carica(this.t0, this.t0 + 7000);
      this.cru = await cruGruppo(riq(r, ...DIV.b), m, false); this.t = titolo(r, DIV.t, DIV.c, [['', 'In gruppo vi vedete sulla mappa', 0.02], ['oro', 'e vi parlate.', 3 * B]], false); },
    draw(t, d, T) { this.k.gira(this.t0 + t * 1000, q => [mescola([Math.PI + 0.62, 0.02, 2.5, 3.2, 34, 0], [Math.PI + 0.14, 0.04, 2.0, 2.8, 34, 0], ease((t + q * 0.03) / d)), { dx: mano(T)[0], dy: 0.05 + mano(T)[1] }], { n: NES, clock: T, lampo: colpo(T, 'gruppo'), luna: 0.7, viso: [1.2, 1.8, -3, 9], alone: 0.45 }); this.cru(t); this.t(t); },
  },
  // un faro solo, lontano, e l'avviso che arriva agli altri. La caduta non si fa vedere
  caduta: {
    async init(r) { const s = await ST(), m = await M(); this.k = await film(riq(r, ...DIV.a), { samples: s.a, look: { kind: 'naked', color: RED } }); this.t0 = SC_ap(s.a, this.k.cv, c => c.lean > 34, 460000) - 1500; await this.k.carica(this.t0, this.t0 + 7000); this.cru = await cruGruppo(riq(r, ...DIV.b), m, true); this.t = titolo(r, P(806, DIV.t), P(108, 128), [['', 'Se riconosce una caduta', 0.02], ['oro', 'avvisa il gruppo.', 3 * B]], false); this.n = nota(r, 'Non chiama i soccorsi.', P(1036, 1056)); this.n.style.fontSize = P('26px', '32px'); },
    draw(t, d, T) { this.k.gira(this.t0 + t * 1000, q => [mescola([0.75, 0.42, 22, 22, 32, 5], [0.15, 0.16, 10, 10, 32, 5], (t + q * 0.03) / d), { dy: 0 }], { n: NES, clock: T, lampo: colpo(T, 'caduta', 0.9, 0.25), luna: 1.8, nebbia: 0.008, taglio: 1.2 }); this.cru(t); this.t(t); this.n.style.opacity = clamp((t - 4 * B) / 0.15); },
  },
  fine: {
    async init(r) { const s = await ST(); this.k = await film(pieno(r), { samples: s.a, look: { kind: 'naked', color: RED } }); this.t0 = 414500; await this.k.carica(this.t0, this.t0 + 8000);
      this.t = titolo(r, P(150, 330), P(330, 420), [['', 'Piega', 0.02]]); this.t2 = titolo(r, P(520, 850), P(120, 128), [['', 'È gratis', 2 * B], ['oro', 'e si apre dal browser.', 3 * B]]); this.u = nota(r, 'salvatoresa.github.io/telemetria-moto', P(790, 1160)); Object.assign(this.u.style, { font: `600 ${P(44, 46)}px/1.2 Archivo,sans-serif`, color: '#fff' }); nota(r, 'Giro e numeri simulati su strade vere. Strade © OpenStreetMap, OpenFreeMap © OpenMapTiles, rilievo Mapterhorn. Modelli: Honda CBR600RR 2021 di Milestone per Ride 5, caricata da dragos12_ (CC BY 4.0), Three Cylinder Naked di Jamie Hamel-Smith, Racer Girl di Peter_D (CC BY 4.0, modificati). Cielo e superfici: Poly Haven', P(1000, 1490)).style.cssText += V ? ';padding:0 150px;font-size:22px' : ';font-size:20px'; },
    draw(t, d, T) { const u = ease(t / d); this.k.gira(this.t0 + t * 1000, q => [mescola([3.45, 0.34, 60, 60, 34, 0], [2.95, 0.24, 34, 34, 34, 0], clamp(u + q * 0.01)), { dx: 0, dy: P(0.1, 0.12) }], { n: NES, clock: T, lampo: colpo(T, 'fine', 0.9, 0.25), nebbia: 0.0016, luna: 0.9, taglio: 1.3, esp: 1.7 }); this.t(t); this.t2(t); this.u.style.opacity = clamp((t - 4 * B) / 0.12); },
  },
};
function SC_ap(S, cv, f, da) { const c = cv.find(c => f(c) && S[c.apex].t > da); return S[c.apex].t; }
// il cruscotto di gruppo dell'app, coi due compagni sulla mappa; al: arriva l'avviso di caduta
async function cruGruppo(box, m, al) {
  const t0 = 232000, e = el('tel', '', box), gente = [{ nome: 'Marta', colore: '#4da3ff', giro: m.oggi, dt: 6500 }, { nome: 'Luca', colore: '#f0690a', giro: m.oggi, dt: -9000, ...(al ? { ferma: t0 + 1500 } : {}) }], mic = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  const c = new Cruscotto(e, m.oggi, { modo: 'Gruppo', bar: '<span><i class="dot ok"></i><span id="gpsTxt">GPS ±4 m</span></span><span class="num" id="clock">0:00</span><span><span class="pill live">Live</span></span>', acts: `<button class="btn sm" id="talk" data-radio="live">${mic}<span>In linea</span></button><button class="hold" id="stop"><i></i><span>Tieni per fermare</span></button>`, gente, centro: [t0 - 6000, t0 + 16000], zoom: 16 }); await c.mappa();
  const k = V ? 2.45 : 1.95; teleB(e, k, al ? P(10, 0) : P(-810, -1100)); const a = e.querySelector('#dalert'); a.innerHTML = '<b>Luca potrebbe essere caduto</b><span>240 m da te · 10:27</span><span class="row"><button class="btn sm">Vedi sulla mappa</button><a class="btn sm primary">Portami lì</a></span>';
  const dd = (a, b) => Math.round(Math.hypot((a.la - b.la) * 111320, (a.lo - b.lo) * 80200) / 10) * 10;
  return t => { c.disegna(t0 + t * 1000 + (al ? 6000 : 0), { scia: 20, clock: t0 + t * 1000 }); const me = c.at(c.S, c.T, t0 + t * 1000 + (al ? 6000 : 0)), h = c.gente.map((g, i) => `<div class="gitem${!al && i === 0 && t > 3 * B && Math.sin(t * 5) > -0.5 ? ' talk' : ''}" style="--c:${g.colore}"><span class="marker-dot" style="background:${g.colore}"></span><b>${g.nome}</b>${mic}<span class="gd"><svg class="arrow" viewBox="0 0 24 24" width="12" height="12" style="transform:rotate(${i ? 180 : 0}deg)"><path d="M12 2l7 18-7-4-7 4z" fill="currentColor"/></svg> ${dd(g.pos, me)} m</span></div>`).join(''), q = c.d.querySelector('#glist'); if (q._h !== h) { q._h = h; q.innerHTML = h; } a.hidden = !al || t < 3 * B; };
}
async function prepara(id) { const s = SC[id]; if (s.r) return s; s.r = el('scn', '', ui); await document.fonts.load('extra-condensed 800 60px Archivo', 'AÈ'); await s.init(s.r); return s; }
let ora = null; window.disegna = async T => { const id = (SCENE.find(s => T < TT.scene[s.id][1] - 1e-6) || SCENE.at(-1)).id, s = await prepara(id); if (ora !== id) { for (const k in SC) if (SC[k].r) SC[k].r.style.display = k === id ? '' : 'none'; ora = id; } const [a, b] = TT.scene[id]; await s.draw(T - a, b - a, T); return id; };
window.NES = NES; window.pronto = true;
