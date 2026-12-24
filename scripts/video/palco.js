// Il palco: un istante del video alla volta. window.disegna(T) compone il fotogramma a T secondi; ogni scena si prepara da sola la prima volta che serve.
import * as T3 from '../vendor/three.module.min.js';
import { Scena, SHOT } from './scena.js'; import { Cruscotto } from './cruscotto.js'; import { muraglione, stelvio, fantasma, riva } from './dati.js'; import { tempi, VOCI, SCENE } from './copione.js';
import { clamp, ease, out3, lerp, el, entra, tira, it, quad } from './attrezzi.js'; import { makeBike } from '../js/bike3d.js'; import { INK } from '../js/theme.js'; import { bikeIcon } from '../js/bikes.js'; import { loadRoads } from '../js/roads.js';

const Q = new URLSearchParams(location.search), V = Q.get('f') === 'v', W = V ? 1080 : 1920, H = V ? 1920 : 1080, P = (h, v) => (V ? v : h), RAD = Math.PI / 180;
const durate = await fetch('/palco/durate.json').then(r => (r.ok ? r.json() : {})).catch(() => ({})), TT = tempi(durate); window.TT = TT;
const clip = await fetch('/scene/indice.json').then(r => (r.ok ? r.json() : {})).catch(() => ({}));       // riprese vere: { nome: { n, fps } }, fotogrammi in /scene/<nome>/<h|v>/0001.jpg
const palco = document.getElementById('palco'), tre = document.getElementById('tre'), ui = document.getElementById('ui'), vera = document.getElementById('vera'); vera.width = W; vera.height = H; const vc = vera.getContext('2d');
const voce = id => TT.voci[id][0];
const CRED = P('Giri di prova, simulati su strade vere. Strade © OpenStreetMap, OpenFreeMap © OpenMapTiles, rilievo Mapterhorn', 'Giri simulati su strade vere. © OpenStreetMap, OpenFreeMap © OpenMapTiles, Mapterhorn'); document.body.classList.toggle('v', V); const velo = root => el('velo', '', root);
// testo: posizione [x, y, corpo, larghezza] per orizzontale e verticale
const T = (root, cls, html, h, v, css = '') => { const [x, y, c, w] = P(h, v); return el('tt ' + cls, html, root, `left:${x}px;top:${y}px;--ts:${c}px;${w ? `width:${w}px;` : ''}${css}`); };
const S = (root, cls, html, h, v, css = '') => { const [x, y, c, w] = P(h, v); return el('ft ' + cls, html, root, `left:${x}px;top:${y}px;--ss:${c}px;${w ? `width:${w}px;` : ''}${css}`); };
const cred = (root, extra = '') => el('crd', extra || CRED, root, P('left:96px;bottom:26px', 'left:72px;bottom:52px;width:936px;font-size:19px'));
const telefono = (root, luce) => el('tel' + (luce ? ' luce' : ''), '', root); const posa = (e, [x, y, k]) => { e.style.transform = `translate(${x}px,${y}px) scale(${k})`; };

const TELE = { cruscotto: P([1346, 44, 1.175], [190, 820, 1.795]), fantasma: P([1346, 44, 1.175], [190, 1130, 1.795]), luce: P([150, 44, 1.175], [190, 800, 1.795]), ripresa: P([1346, 44, 1.175], [216, 1010, 1.66]) };
const onda = await fetch('/palco/onda.json').then(r => (r.ok ? r.json() : [])).catch(() => []);

// ------------------------------------------------------------------ i giri, una volta sola
let _m, _s; const M = () => (_m ||= muraglione()), ST = () => (_s ||= stelvio()); const MOTO = { kind: 'naked', color: '#c4202c' };
const scene3 = {}; const nasc = () => { for (const k in scene3) scene3[k].canvas.style.display = 'none'; };
async function scena(nome, f) { if (!scene3[nome]) { scene3[nome] = await f(); tre.append(scene3[nome].canvas); } return scene3[nome]; }
const mur = () => scena('mur', async () => { const m = await M(); return new Scena({ W, H, samples: m.oggi, look: MOTO }); });
const ste = () => scena('ste', async () => { const s = await ST(); return new Scena({ W, H, samples: s.a, look: MOTO, altri: [{ samples: s.b, look: { kind: 'naked', color: '#767c86' } }, { samples: s.c, look: { kind: 'sport', color: '#1f6fe0' } }] }); });
const usa = s => { s.canvas.style.display = 'block'; tre.style.opacity = 1; };
const r_nero = (e, si) => { e.classList.toggle('nero', si); e.style.background = si ? '#000' : 'none'; };
const mescola = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));

// ------------------------------------------------------------------ riprese vere
const aperture = await fetch('/scene/aperture.json').then(r => (r.ok ? r.json() : {})).catch(() => ({})); const foto = new Map(); async function carica(nome) { const c = clip[nome]; if (!c || foto.has(nome)) return !!c; const L = await Promise.all(Array.from({ length: c.n }, (_, i) => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = `/scene/${nome}/${V ? 'v' : 'h'}/${String(i + 1).padStart(4, '0')}.jpg`; }))); foto.set(nome, L); return true; }
// ombre: 'basso', 'alto', 'sx', 'dx' con la loro forza: servono a leggere i testi, non a scurire la ripresa
function ripresa(nome, t, ombre = { basso: 0.56 }) { const L = foto.get(nome), c = clip[nome], i = clamp(Math.floor(t * (c.fps || 30) + 1e-3), 0, L.length - 1); vera.style.display = 'block'; vc.drawImage(L[i], 0, 0, W, H); for (const [k, v] of Object.entries(ombre)) { if (!(v > 0)) continue; const [x0, y0, x1, y1] = { basso: [0, H * 0.45, 0, H], alto: [0, H * P(0.46, 0.54), 0, 0], sx: [W * 0.62, 0, 0, 0], dx: [W * 0.4, 0, W, 0] }[k], g = vc.createLinearGradient(x0, y0, x1, y1); for (let q = 0; q <= 8; q++) g.addColorStop(q / 8, `rgba(6,7,10,${(v * ease(q / 8)).toFixed(3)})`); vc.fillStyle = g; vc.fillRect(0, 0, W, H); } }
const VERO = 'Riprese vere. Lo schermo dell\'app è aggiunto al montaggio, con numeri di prova.', credV = (root, css = '') => el('crd', VERO, root, P('right:40px;bottom:22px;font-size:17px;color:rgba(255,255,255,.74)', 'left:72px;right:72px;bottom:46px;font-size:20px;text-align:center;color:rgba(255,255,255,.74)') + ';' + css);
const ini = id => TT.scene[id][0] + (aperture[id]?.sec || 0);                                        // dove comincia la scena vera e propria, dopo la ripresa che la apre

// ------------------------------------------------------------------ le scene
const SC = {
  gancio: {
    async init(r) {
      this.vero = await carica('gancio'); if (this.vero) r.classList.add('sopra'); else velo(r);
      this.a = T(r, '', 'Quanto hai piegato,\nin questa curva?', [96, this.vero ? 772 : 84, 140], [72, 250, 138]); this.b = T(r, '', 'Sembravano 30°.', [96, 84, 140], [72, 300, 160]); this.c = T(r, '', 'Erano', [104, 640, 110], [80, 1452, 120]); this.n = el('nn cdx', '14°', r, P('left:92px;top:752px;font-size:350px;color:#ffb340', 'left:388px;top:1450px;font-size:400px;color:#ffb340'));
      if (this.vero) credV(r); else { this.k = await mur(); const m = await M(); this.at = m.cv.find(c => c.dir < 0 && m.oggi[c.apex].t > 128000 && c.lean > 39); this.t0 = m.oggi[this.at.apex].t - 1500 - (TT.scene.gancio[1] * 1000); await this.k.carica(this.t0, this.t0 + 9000); cred(r); }
    },
    draw(t) {
      const b = voce('v0b') - 0.02, c = voce('v0c') + 0.02; if (this.vero) ripresa('gancio', t, { basso: P(0.62, 0.3) * (1 - ease((t - b + 0.5) / 0.4)) + 0.3 * ease((t - c + 0.2) / 0.3), alto: P(0.6 * ease((t - b + 0.2) / 0.35) * (1 - ease((t - c + 0.3) / 0.3)), 0.55 * (1 - ease((t - b + 0.5) / 0.4))) }); else { usa(this.k); this.k.disegna(this.t0 + t * 1000, null, { casco: true }); }
      entra(this.a, t, 0.4, b - 0.42); entra(this.b, t, b, P(c - 0.12, 1e9)); entra(this.c, t, c, 1e9, { d: 0.2 }); entra(this.n, t, c + 0.1, 1e9, { y: 0, d: 0.16 });
    },
  },
  misura: {
    async init(r) {
      this.k = await mur(); const m = await M(), c = m.cv.find(c => c.dir < 0 && m.oggi[c.apex].t > 128000 && c.lean > 39); this.c = c; this.ap = m.oggi[c.apex].t; await this.k.carica(this.ap - 2000, this.ap + 3000);
      velo(r); this.n = el('nn csx', '', r, P('left:84px;bottom:104px;font-size:420px', 'left:56px;bottom:250px;font-size:440px')); this.s = S(r, '', '', [0, 0, 40], [0, 0, 44], P('left:560px;top:auto;bottom:112px', 'left:80px;top:auto;bottom:130px')); this.a = T(r, '', 'Non si indovina.\nSi misura.', [96, 84, 132], [72, 200, 140]); cred(r);
    },
    // si arriva a velocità vera, poi il tempo rallenta alla massima piega e la telecamera passa davanti
    draw(t, d) {
      const v = 1.05, q = t < v ? t - v : (t - v) * 0.16 + 0.12 * (1 - Math.exp(-(t - v) * 3)), at = this.ap - 250 + q * 1000, u = ease((t - 1.6) / 2.4); usa(this.k);
      const R = this.k.disegna(at, mescola([0, 0.2, 4.5, 4.4, 30, 4], [this.c.dir * -2.5, 0.12, 3.7, 4.2, 23, 0], u), { quadretti: 9, dx: P(0.26, 0.05), dy: P(0, 0.06), cartelli: false }); const l = Math.round(Math.abs(R.p.lean));
      this.n.textContent = l + '°'; this.s.innerHTML = `a sinistra\n<b>${Math.round(R.p.s)} km/h</b>`; entra(this.a, t, voce('v0d') - TT.scene.misura[0] - 0.05); entra(this.n, t, 0, 1e9, { y: 0, d: 0.12 }); entra(this.s, t, 0.1, 1e9, { y: 0 });
    },
  },
  casco: {
    async init(r) {
      this.k = await mur(); const m = await M(); this.t0 = 109600; await this.k.carica(this.t0, this.t0 + 6000); velo(r); this.vel = el('scn', '', r, 'background:#000'); this.w = el('scn', '', r); this.a = T(r, '', 'Piega', [96, 70, 300], [72, 170, 330]); this.s = S(r, '', 'Il telefono sul manubrio,\ne il suo giroscopio.', [104, 372, 44], [80, 500, 50]); this.cr = cred(r);
      this.tel = telefono(this.w); this.c = new Cruscotto(this.tel, m.oggi, { centro: [this.t0, this.t0 + 13000], zoom: 16 }); await this.c.mappa(); this.tel.classList.add('quad');
    },
    // i quattro angoli del telefono sul manubrio, dove li vede il pilota
    angoli() { const g = this.k.me.sprung, c = this.k.cam, a = 0.062, h = a * 844 / 390, f = 0.5, u = 1.225, tl = 0.92; g.updateMatrixWorld(true); return [[-a, h], [a, h], [a, -h], [-a, -h]].map(([x, y]) => { const v = new T3.Vector3(x, u + y * Math.sin(tl), -(f + y * Math.cos(tl))).applyMatrix4(g.matrixWorld).project(c); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; }); },
    draw(t, d) {
      const at = this.t0 + t * 1000, u = ease((t - (d - 0.95)) / 0.95); usa(this.k); this.k.disegna(at, null, { casco: true, dy: P(0.1, 0), sguardo: P(0.4, 0) }); this.c.disegna(at, { dist: 0 }); const [x, y, k] = TELE.ripresa, w = 390 * k, h = 844 * k, B = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], A = this.angoli();
      this.tel.style.transform = quad(390, 844, A.map((p, i) => [lerp(p[0], B[i][0], u), lerp(p[1], B[i][1], u)])); this.vel.style.opacity = ease((t - (d - 0.7)) / 0.6); entra(this.a, t, 0.1, d - 0.55); entra(this.s, t, 0.7, d - 0.6); this.cr.style.opacity = 1 - u;
    },
  },
  // tre momenti della stessa strada in riva al lago: la ripresa e, accanto, quello che segna il cruscotto
  cruscotto: {
    async init(r) {
      await carica('strada'); r.classList.add('sopra'); const f = TT.scene.cruscotto[0], fine = TT.scene.cruscotto[1] - f; this.q = [0, voce('v2b') - f - 0.2, Math.max(voce('v2c') - f - 0.1, fine - 2.5)]; const g = await riva([this.q[1], this.q[2] - this.q[1], fine - this.q[2]]); this.in = g.inizi;
      this.tel = [0, 1, 2].map(() => telefono(r)); this.tel.forEach(e => posa(e, TELE.ripresa)); this.c = this.tel.map((e, i) => new Cruscotto(e, g.S, { centro: [g.inizi[i] - 3000, g.inizi[i] + 4000], zoom: 16 })); for (const c of this.c) await c.mappa();
      this.R = [['60', P('letture al secondo, dal giroscopio', 'letture al secondo,\ndal giroscopio')], ['0', P('calibrazioni da fare: si regola mentre guidi', 'calibrazioni da fare:\nsi regola mentre guidi')], ['±3°', P('di margine tipico, e te lo dice', 'di margine tipico,\ne te lo dice')]].map(([n, s]) => { const e = el('scn', '', r); el('nn', n, e, P('left:88px;bottom:176px;font-size:330px', 'left:64px;top:210px;font-size:400px')); el('ft', s, e, P('left:98px;bottom:98px;--ss:46px;font-weight:600', 'left:74px;top:590px;--ss:56px;font-weight:700;white-space:pre-line')); return e; }); credV(r, P('left:98px;right:auto;bottom:30px', 'display:none'));
    },
    draw(t) { nasc(); const i = this.q.findLastIndex(q => t >= q - 1e-6); ripresa('strada', t, P({ sx: 0.5, basso: 0.66 }, { alto: 0.84, basso: 0.35 })); this.tel.forEach((e, k) => { e.style.display = k === i ? '' : 'none'; }); this.c[i].disegna(this.in[i] + (t - this.q[i]) * 1000, { scia: 8, dist: 9300, clock: this.in[i] + (t - this.q[i]) * 1000 + 700000 }); ['v2a', 'v2b', 'v2c'].forEach((v, k) => entra(this.R[k], t, Math.max(voce(v) - TT.scene.cruscotto[0] - 0.05, k ? this.q[k] : 0), k < 2 ? this.q[k + 1] : 1e9, { d: 0.22 })); },
  },
  fantasma: {
    async init(r) {
      const m = await M(); this.m = m; const esito = 370000; this.t0 = esito - (voce('v3c') - TT.scene.fantasma[0] - 0.2) * 1000; const da = Math.floor((this.t0 - 14000) / 100); this.g = fantasma(m.oggi, m.ieri, da); r.classList.add('nero'); r.style.background = '#000';
      this.tel = telefono(r); this.c = new Cruscotto(this.tel, m.oggi, { ghost: this.g, centro: [this.t0, this.t0 + 14000], zoom: 16 }); await this.c.mappa(); posa(this.tel, TELE.fantasma);
      this.a = T(r, '', 'Il fantasma,\ndal vivo.', [96, 92, 150], [72, 170, 140]); this.s = S(r, 'mut', 'Il tuo giro migliore corre con te,\nsulla strada di tutti i giorni.', [100, 392, 40], [76, 452, 42]);
      this.z = el('', '', r, P('position:absolute;left:96px;top:540px;width:366px;transform-origin:0 0;transform:scale(2.35)', 'position:absolute;left:72px;top:590px;width:366px;transform-origin:0 0;transform:scale(2.55)')); this.z.className = 'dash has-gh'; Object.assign(this.z.style, { position: 'absolute', inset: 'auto', left: P('96px', '72px'), top: P('520px', '580px'), width: '366px', height: '58px', padding: 0, display: 'block', background: 'none', containerType: 'normal' });
      this.vero = await carica('specchio'); this.q = el('scn' + (this.vero ? ' sopra' : ''), '', r); const X = P(this.vero ? 1010 : 96, 72), Y = P(this.vero ? 640 : 716, this.vero ? 1440 : 770); this.A = [...r.children].filter(e => e !== this.q); el('ft', 'NEL CASCO, A CURVA FINITA', this.q, `left:${X + 2}px;top:${Y}px;--ss:26px;font-weight:700;letter-spacing:.09em;color:#c9b4ff`); if (this.vero) credV(this.q);
      this.q2 = el('tt', '«Destra 21, a 70 all\'ora.\nGuadagni 3 decimi.»', this.q, `left:${X}px;top:${Y + 48}px;--ts:${P(92, 98)}px;line-height:1`); this.on = el('', '', this.q, `position:absolute;left:${X + 2}px;top:${Y + P(260, 272)}px;width:760px;height:60px`);
    },
    draw(t) {
      nasc(); const vv = this.vero && t >= voce('v3c') - TT.scene.fantasma[0] - 0.15; for (const e of this.A) e.style.display = vv ? 'none' : ''; r_nero(this.r, !vv); if (vv) ripresa('specchio', t - (voce('v3c') - TT.scene.fantasma[0] - 0.15), P({ dx: 0.62, basso: 0.4 }, { basso: 0.86 })); else { vera.style.display = 'none'; this.c.disegna(this.t0 + t * 1000); } const h = this.tel.querySelector('#ghost').outerHTML; if (this._h !== h) { this._h = h; this.z.innerHTML = h.replace(/ id="[^"]*"/g, ''); } const f = TT.scene.fantasma[0], q = voce('v3c') - f, e = TT.voci.v3c[1] - f; entra(this.a, t, 0.05); entra(this.s, t, voce('v3a') - f + 0.5);
      const z = out3((t - 1.2) / 0.4); this.z.style.opacity = z; entra(this.q, t, this.vero ? q - 0.1 : q - 0.35);
      // la voce si vede: barre che seguono il parlato (forma vera della battuta quando c'è: /palco/onda.json)
      let b = ''; for (let i = 0; i < 64; i++) { const u = q + (e - q) * i / 64, a = (onda[Math.floor(i / 64 * onda.length)] ?? (0.35 + 0.5 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)))) * 1, on = t >= u; b += `<rect x="${i * 11.8}" y="${30 - 28 * a}" width="5" height="${Math.max(3, 56 * a)}" fill="${on ? '#c9b4ff' : this.vero ? 'rgba(255,255,255,.34)' : '#3a3d45'}"/>`; } this.on.innerHTML = `<svg width="760" height="60">${b}</svg>`;
    },
  },
  alto: {
    async init(r) { this.k = await ste(); this.t0 = 414500; await this.k.carica(this.t0, this.t0 + 9000); velo(r); this.a = T(r, '', 'Poi lo rivedi in 3D.', [96, 84, 150], [72, 190, 150, 900]); this.a.style.whiteSpace = P('pre-line', 'normal'); this.s = S(r, '', 'Curve e pendenze\nvengono dalla mappa.', [100, 262, 42], [76, 500, 46]); cred(r); },
    draw(t, d) { usa(this.k); const u = ease(t / (d + 0.6)); this.k.disegna(this.t0 + t * 1000, mescola([3.45, 0.42, 250, 250, 30, 0], [2.85, 0.3, 105, 105, 30, 0], u), { scala: 0, quadretti: 21, soli: true, dx: P(0.28, 0.1), dy: P(0.02, -0.3) }); entra(this.a, t, 0.05); entra(this.s, t, voce('v4b') - ini('alto') - 0.05); },
  },
  tre: {
    async init(r) { this.k = await ste(); this.t0 = 213900; await this.k.carica(this.t0, this.t0 + 5000); velo(r); this.a = T(r, '', 'Fino a tre giri insieme.', [96, 84, 150], [72, 190, 150, 900]); this.a.style.whiteSpace = P('pre-line', 'normal'); this.l = S(r, '', `<span style="display:inline-block;width:26px;height:26px;background:#c4202c;margin-right:14px"></span>oggi${P('<br>', '<br>')}<span style="display:inline-block;width:26px;height:26px;background:${INK.cmp[0]};margin-right:14px"></span>settembre<br><span style="display:inline-block;width:26px;height:26px;background:${INK.cmp[1]};margin-right:14px"></span>Marta`, [100, 268, 40], [76, 500, 46], 'line-height:1.55'); cred(r); },
    draw(t, d) { usa(this.k); this.k.disegna(this.t0 + t * 1000, mescola([0.42, 0.2, 4.7, 5.2, 30, 3], [-0.42, 0.2, 4.7, 5.2, 30, 3], ease(t / d)), { quadretti: 9, dx: P(0.22, 0), dy: P(0, -0.08), cartelli: false }); entra(this.a, t, 0.05); entra(this.l, t, 0.5); },
  },
  moto: {
    async init(r) {
      this.k = await mur(); this.t0 = 150500; await this.k.carica(this.t0, this.t0 + 3000); this.L = [['sport', '#c4202c', 'Sportiva'], ['adventure', '#f0690a', 'Enduro'], ['classic', '#1f6b45', 'Classica'], ['cruiser', '#1b1d21', 'Custom'], ['motard', '#f0c000', 'Motard']]; this.B = this.L.map(([kind, color]) => makeBike({ kind, color })); this.me = this.k.me; velo(r);
      this.a = T(r, '', 'E con la tua moto.', [96, 84, 150], [72, 190, 150, 900]); this.a.style.whiteSpace = P('pre-line', 'normal'); this.s = S(r, '', '', [100, 262, 42], [76, 500, 46]); cred(r);
    },
    draw(t, d) { usa(this.k); const i = Math.min(this.L.length - 1, Math.floor(t / 0.6)), b = this.B[i], k = this.k; k.scene.remove(k.me.root); k.me = b; k.scene.add(b.root); b.root.add(k.scale.root); b.tilt.add(k.axis.root); k.disegna(this.t0 + t * 700, [Math.PI / 2 - 0.32 - t * 0.05, 0.1, 3.0, P(3.9, 3.15), 20, 0], { quadretti: 9, scala: 0, dx: P(0.14, 0), dy: P(0.02, -0.14), cartelli: false, ventaglio: false }); this.s.innerHTML = `<b>${this.L[i][2]}</b>`; entra(this.a, t, 0.02, 1e9, { d: 0.2 }); },
    fine() { const k = this.k; k.scene.remove(k.me.root); k.me = this.me; k.scene.add(this.me.root); this.me.root.add(k.scale.root); this.me.tilt.add(k.axis.root); },
  },
  corpo: {
    async init(r) { this.k = await mur(); const m = await M(), c = m.cv.find(c => c.dir > 0 && m.oggi[c.apex].t > 90000 && c.lean > 38); this.c = c; this.ap = m.oggi[c.apex].t; await this.k.carica(this.ap - 1000, this.ap + 2000); velo(r); this.a = T(r, '', 'E quanto ti sporgi.', [96, 84, 150], [72, 190, 150, 900]); this.a.style.whiteSpace = P('pre-line', 'normal'); this.n = el('nn', '', r, P('left:88px;bottom:110px;font-size:330px', 'left:60px;bottom:260px;font-size:400px')); this.s = S(r, '', 'cm dentro la curva', [0, 0, 44], [0, 0, 48], P('left:430px;top:auto;bottom:114px;width:420px', 'left:76px;top:auto;bottom:130px')); this.s2 = S(r, 'mut', 'Stimati dai sensori,\ncon 5 cm di margine.', [100, 262, 40], [76, 500, 44]); cred(r); },
    draw(t, d) { usa(this.k); const R = this.k.disegna(this.ap - 700 + t * 380, [this.c.dir * -(2.62 - 0.12 * t), 0.1, 3.3, 4.0, 21, 0], { quadretti: 9, dx: P(0.4, 0.04), dy: P(0, -0.02), cartelli: false, ventaglio: false }); const v = Math.abs(Math.round(R.p.body)); this.n.textContent = v; if (!V) this.s.style.left = 88 + this.n.offsetWidth + 40 + 'px'; this.s.innerHTML = `cm dentro\nla curva, a ${Math.round(Math.abs(R.p.lean))}°`; entra(this.a, t, 0.02, 1e9, { d: 0.2 }); entra(this.n, t, 0.25, 1e9, { y: 0 }); entra(this.s, t, 0.35, 1e9, { y: 0 }); entra(this.s2, t, 1.1); },
  },
};
Object.assign(SC, (await import('./palco2.js')).default({ vera, velo, W, H, V, P, T, S, TT, voce, cred, telefono, posa, nasc, usa, mur, ste, M, ST, scena, mescola, carica, ripresa, credV, ini, clip, MOTO, CRED, INK, TELE, bikeIcon, loadRoads, makeBike }));

// ------------------------------------------------------------------ regia
async function prepara(id) { const s = SC[id]; if (s.pronta) return s; s.r = el('scn', '', ui, 'visibility:hidden'); s.pronta = true; const ap = aperture[id]; if (ap && await carica(ap.clip)) s.apre = ap; s.sec = s.apre?.sec || 0; await s.init(s.r); s.r.style.visibility = ''; s.r.style.display = 'none'; return s; }
const lampo = el('scn', '', palco, 'background:#f7f7f4;opacity:0;pointer-events:none'); let ora = null; const quale = T => SCENE.find(s => T < TT.scene[s.id][1] - 1e-6)?.id || SCENE.at(-1).id;
window.prepara = async (a, b) => { const ids = SCENE.map(s => s.id).filter(id => TT.scene[id][1] > a && TT.scene[id][0] < b); for (const id of ids) await prepara(id); return ids; };
window.disegna = async T => { const id = quale(T); if (id !== ora) { if (ora) { SC[ora].fine?.(); SC[ora].r.style.display = 'none'; } nasc(); vera.style.display = 'none'; ora = id; await prepara(id); SC[id].r.style.display = ''; } const [a, b] = TT.scene[id], ap = SC[id].apre, t = T - a, on = ap && t < ap.sec - 1e-6; SC[id].r.style.visibility = tre.style.visibility = on ? 'hidden' : ''; if (on) ripresa(ap.clip, t + (ap.da || 0), {}); else { if (ap) vera.style.display = 'none'; await SC[id].draw(t - SC[id].sec, b - a - SC[id].sec, T); } const lu = ap?.lampo ? 1 - Math.min(1, Math.abs(t - ap.sec) / 0.32) : 0; lampo.style.opacity = ease(lu); return id; };
window.pronto = true;
