// Le altre scene: voto, coach, strade, anello, gruppo, confronto, chiusa.
import { Cruscotto } from './cruscotto.js'; import { clamp, ease, out3, lerp, el, entra, tira, it } from './attrezzi.js';
export default ({ vera, velo, W, H, V, P, T, S, TT, voce, cred, telefono, posa, nasc, usa, mur, ste, M, ST, mescola, carica, ripresa, credV, ini, clip, CRED, INK, TELE, loadRoads, makeBike }) => {
  const im = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => i.decode().then(() => ok(i), () => ok(i)); i.onerror = no; i.src = src; }), pag = async (tel, src) => { const i = await im(src); i.className = 'pag'; tel.append(i); return i; };
  const fascia = tel => el('fascia', '<span>10:24</span><span></span>', tel);
  const DOT = (e, k) => { e.style.opacity = k; };
  return {
    voto: {
      async init(r) {
        const d = await fetch('/pagine/giro.json').then(q => q.json()); this.d = d; this.tel = telefono(r, true); posa(this.tel, TELE.luce); this.p = await pag(this.tel, '/pagine/giro-consiglio.png'); fascia(this.tel);
        this.a = T(r, '', 'Ogni curva\nha un voto.', [820, 92, 158], [72, 170, 148]); this.n = el('nn', d.voto, r, P('left:812px;top:470px;font-size:380px', 'left:60px;top:480px;font-size:260px')); this.c = S(r, '', `<b>${d.titolo}</b>`, [824, 836, 36], [440, 486, 36]); this.t = S(r, '', d.testo, [824, 886, 40, 960], [440, 536, 36, 580], 'white-space:normal'); this.l = el('riga', '', r, P('left:824px;top:424px;width:960px', 'left:72px;top:452px;width:936px'));
      },
      draw(t, d) { nasc(); const u = ease((t - 0.35) / 1.5); this.p.style.transform = `translateY(${lerp(0, -this.d.y + 70, u)}px)`; entra(this.a, t, 0.04); tira(this.l, t, 0.5); const b = voce('v6a') - TT.scene.voto[0] + 1.0; entra(this.n, t, 0.75, 1e9, { y: 0 }); entra(this.c, t, b); entra(this.t, t, b + 0.08); },
    },
    coach: {
      async init(r) {
        this.a = T(r, '', 'Il coach sceglie\nuna cosa sola.', [96, 92, 150], [72, 170, 140]); this.b = el('scn', '', r); S(this.b, 'mut', 'Esercizio in corso', [100, 432, 36], [76, 500, 38]); T(this.b, '', 'Linea', [96, 478, 210], [70, 550, 230]); this.t = S(this.b, '', '<b>Una piega sola.</b> Scegli l\'angolo mentre scendi\ne tienilo finché non vedi l\'uscita.', [100, 706, 38], [76, 800, 40]); this.g = el('', '', r, P('position:absolute;left:1010px;top:120px;width:820px;height:840px', 'position:absolute;left:72px;top:960px;width:936px;height:760px')); this.k = S(r, 'cok', '', [100, 850, 46], [76, 1745, 46]);
      },
      // la storia dell'esercizio, disegnata come nella pagina del coach: punti, margine d'errore, obiettivo tratteggiato, zona buona
      draw(t, d) {
        nasc(); entra(this.a, t, 0.04); entra(this.b, t, 0.45); const pt = [[46, 32, 60, '18 nov'], [40, 27, 54, '24 nov'], [35, 22, 48, '30 nov'], [27, 16, 41, '6 dic'], [11, 3, 24, '12 dic']], w = P(820, 936), h = P(840, 760), x0 = 86, x1 = w - 20, y0 = 20, y1 = h - 70, X = i => x0 + 50 + (x1 - x0 - 100) * i / 4, Y = v => y1 - (y1 - y0) * v / 66, q = voce('v6c') - TT.scene.coach[0], at = i => 0.9 + i * ((q + 1.5 - 0.9) / 4);
        let s = `<rect x="${x0}" y="${Y(12)}" width="${x1 - x0}" height="${Y(0) - Y(12)}" fill="#0a7a4d" opacity=".13"/>`; for (const v of [0, 20, 40, 60]) s += `<path d="M${x0} ${Y(v)}H${x1}" stroke="#d6d6d0" stroke-width="2"/><text x="${x0 - 16}" y="${Y(v) + 11}" font-size="30" fill="#66686d" text-anchor="end">${v}%</text>`;
        const go = out3((t - 0.6) / 0.6); s += `<path d="M${x0} ${Y(30)}H${lerp(x0, x1, go)}" stroke="#0a7a4d" stroke-width="5" stroke-dasharray="16 12"/><text x="${x0 + 8}" y="${Y(30) + 36}" font-size="29" font-weight="700" fill="#0a7a4d" opacity="${go}">obiettivo 30%</text>`;
        pt.forEach(([v, a, b, g], i) => { const k = out3((t - at(i)) / 0.35); if (k <= 0) return; if (i) { const [pv] = pt[i - 1]; s += `<path d="M${X(i - 1)} ${Y(pv)}L${lerp(X(i - 1), X(i), k)} ${lerp(Y(pv), Y(v), k)}" stroke="#66686d" stroke-width="5"/>`; } });
        pt.forEach(([v, a, b, g], i) => { const k = out3((t - at(i) - 0.12) / 0.3); if (k <= 0) return; const z = i === 4 ? 17 : 12; s += `<g opacity="${k}"><rect x="${X(i) - 9}" y="${Y(b)}" width="18" height="${Y(a) - Y(b)}" fill="#111214" opacity=".15"/><rect x="${X(i) - z}" y="${Y(v) - z}" width="${z * 2}" height="${z * 2}" fill="${i >= 3 ? '#0a7a4d' : '#111214'}"/><text x="${X(i)}" y="${y1 + 46}" font-size="29" fill="#66686d" text-anchor="middle">${g}</text><text x="${X(i) + (i === 4 ? 34 : i === 3 ? -22 : 24)}" y="${Y(v) + (i === 4 ? -132 : i === 3 ? 58 : -20)}" font-size="${i === 4 ? 52 : 40}" font-weight="800" fill="${i === 4 ? '#0a7a4d' : '#111214'}"${i >= 3 ? ' text-anchor="end"' : ''}>${v}%</text></g>`; });
        this.g.innerHTML = `<svg width="${w}" height="${h}">${s}</svg>`; this.k.innerHTML = '<b>Obiettivo raggiunto, da 46% a 11%.</b>'; entra(this.k, t, at(4) + 0.3);
      },
    },
    strade: {
      async init(r) {
        const { list } = await loadRoads(); this.L = list.slice().sort((a, b) => b.lat - a.lat); this.cv = document.createElement('canvas'); this.cv.width = W; this.cv.height = H; this.cv.style.cssText = 'position:absolute;inset:0'; r.append(this.cv); this.n = el('nn', '', r, P('left:88px;top:250px;font-size:430px', 'left:64px;top:230px;font-size:400px')); this.a = T(r, '', 'strade belle,\ngià scelte.', [96, 640, 150], [72, 590, 140]); this.s = S(r, 'mut', 'Italia, Corsica e passi di confine.', [100, 940, 38], [76, 880, 40]); cred(r, 'Strade © OpenStreetMap, OpenFreeMap © OpenMapTiles');
      },
      draw(t, d) {
        nasc(); const g = this.cv.getContext('2d'), n = this.L.length, k = Math.floor(n * ease((t - 0.1) / 1.9)), la0 = 47.2, la1 = 36.5, kx = Math.cos(42 * Math.PI / 180), h = P(1010, 880), y0 = P(40, 965), s = h / (la0 - la1), x0 = P(1010, 120); g.clearRect(0, 0, W, H); g.fillStyle = '#111214';
        for (let i = 0; i < k; i++) { const r = this.L[i], x = x0 + (r.lon - 6.5) * kx * s, y = y0 + (la0 - r.lat) * s, a = Math.min(1, (k - i) / 60), z = lerp(9, 4.4, a); g.fillStyle = a < 1 ? '#ff2a3d' : '#111214'; g.fillRect(x - z / 2, y - z / 2, z, z); }
        this.n.textContent = it(k); entra(this.n, t, 0, 1e9, { y: 0, d: 0.1 }); entra(this.a, t, 0.25); entra(this.s, t, 1.2);
      },
    },
    anello: {
      async init(r) { const d = await fetch('/pagine/anello.json').then(q => q.json()); this.d = d; this.tel = telefono(r, true); posa(this.tel, P([1346, 44, 1.175], [190, 850, 1.795])); this.p = await pag(this.tel, '/pagine/anello.png'); fascia(this.tel); this.a = T(r, '', 'O un anello,\nda casa tua.', [96, 92, 158], [72, 170, 148]); this.R = [[d.km, 'km, e torni\nda dove sei partito'], [d.curve, 'curve,\nsenza autostrade']].map(([n, s], i) => { const e = el('scn', '', r); el('nn', n, e, P(`left:92px;top:${500 + i * 230}px;font-size:220px`, `left:${66 + i * 480}px;top:500px;font-size:190px`)); el('ft', s, e, P(`left:470px;top:${536 + i * 230}px;--ss:42px`, `left:${72 + i * 480}px;top:668px;--ss:34px`)); return e; }); },
      draw(t) { nasc(); this.p.style.transform = `translateY(${-lerp(0, this.d.y, ease((t - 0.9) / 1.3))}px)`; entra(this.a, t, 0.04); this.R.forEach((e, i) => entra(e, t, 0.55 + i * 0.35)); },
    },
    // tre momenti: il compagno davanti, l'allarme, la diretta per chi è a casa. Uno alla volta, col telefono accanto alla ripresa
    gruppo: {
      async init(r) {
        const m = await M(); r.classList.add('nero'); this.m = m; this.t0 = 232000; const c = [this.t0 - 6000, this.t0 + 16000], mic = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4" fill="none" stroke="currentColor" stroke-width="2"/></svg>', talk = '<button class="btn sm" id="talk" data-radio="live">' + mic + '<span>In linea</span></button>', bar = '<span><i class="dot ok"></i><span id="gpsTxt">GPS ±4 m</span></span><span class="num" id="clock">0:00</span><span><span class="pill live">Live</span></span>', gente = [{ nome: 'Marta', colore: '#4da3ff', giro: m.oggi, dt: 6500 }, { nome: 'Luca', colore: '#f0690a', giro: m.oggi, dt: -9000 }];
        this.vero = [await carica('compagno'), false, await carica('notte')]; this.box = [0, 1, 2].map(() => el('scn sopra', '', r)); this.tel = this.box.map(b => telefono(b)); this.tel.forEach(e => posa(e, TELE.ripresa));
        this.c = [new Cruscotto(this.tel[0], m.oggi, { modo: 'Gruppo', bar, acts: talk + '<button class="hold" id="stop"><i></i><span>Tieni per fermare</span></button>', gente, centro: c, zoom: 16, veste: this.vero[0] ? t => { const u = (t - this.t0) / 1000, l = 2.5 * Math.sin(u * 1.7), s = u < 2.8 ? 11.5 + 14 * u + 0.9 * u * u : 62 + 2 * u; return { s, l, gx: Math.tan(l * Math.PI / 180), gy: u < 2.8 ? 0.38 : 0.06 }; } : null }), new Cruscotto(this.tel[1], m.oggi, { modo: 'Gruppo', bar, acts: talk + '<button class="hold" id="stop"><i></i><span>Tieni per fermare</span></button>', gente: [gente[0], { ...gente[1], ferma: this.t0 + 1500 }], centro: c, zoom: 16 }), new Cruscotto(this.tel[2], m.oggi, { modo: 'Diretta', segui: true, bar: '<span><i class="dot ok"></i><span id="who">Marta</span></span><span class="num" id="clock">0:00</span><span><span class="pill">Piega</span></span>', acts: '<p class="small fstate" id="st">Aggiornato adesso</p><a class="btn" id="nav">Portami lì</a>', centro: c, zoom: 16 })];
        for (const k of this.c) await k.mappa(); this.lista = (d1, d2, parla) => [['Marta', '#4da3ff', d1, 0, parla], ['Luca', '#f0690a', d2, 180, false]].map(([n, k, dd, a, on]) => `<div class="gitem${on ? ' talk' : ''}" style="--c:${k}"><span class="marker-dot" style="background:${k}"></span><b>${n}</b>${mic}<span class="gd"><svg class="arrow" viewBox="0 0 24 24" width="12" height="12" style="transform:rotate(${a}deg)"><path d="M12 2l7 18-7-4-7 4z" fill="currentColor"/></svg> ${dd} m</span></div>`).join('');
        this.a = ['In gruppo vi vedete,\ne vi parlate.', 'Se uno cade,\ngli altri lo sanno.', 'Da casa ti seguono\ncon un link.'].map((x, i) => T(this.box[i], '', x, [96, 92, 150], [72, 210, 140])); S(this.box[1], 'mut', 'L\'allarme arriva col punto sulla mappa.', [100, 400, 42], [76, 500, 44]); [0, 2].forEach(i => this.vero[i] && credV(this.box[i], P('left:98px;right:auto', 'display:none')));
        const al = this.tel[1].querySelector('#dalert'); al.innerHTML = '<b>Luca potrebbe essere caduto</b><span>240 m da te · 10:27</span><span class="row"><button class="btn sm">Vedi sulla mappa</button><a class="btn sm primary">Portami lì</a></span>'; this.al = al;
      },
      draw(t) {
        nasc(); const f = TT.scene.gruppo[0], q = [0, voce('v8b') - f - 0.1, voce('v8c') - f - 0.1], i = q.findLastIndex(x => t >= x - 1e-6), u = t - q[i]; this.box.forEach((b, k) => { b.style.display = k === i ? '' : 'none'; }); this.r.style.background = this.vero[i] ? 'none' : '#000'; vera.style.display = 'none';
        if (this.vero[i]) ripresa(['compagno', '', 'notte'][i], u, P({ sx: 0.42, alto: 0.6 }, { alto: 0.8, basso: 0.3 })); this.c[i].disegna(this.t0 + t * 1000 + [0, 0, -4200][i], { scia: 20 }); const m = this.m.oggi, dd = (a, b) => Math.round(Math.hypot((a.la - b.la) * 111320, (a.lo - b.lo) * 80200) / 10) * 10;
        if (i < 2) { const c = this.c[i], me = c.at(c.S, c.T, this.t0 + t * 1000), h = this.lista(dd(c.gente[0].pos, me), dd(c.gente[1].pos, me), i === 0 && t > 1.6 && Math.sin(t * 3.1) > -0.35), g = c.d.querySelector('#glist'); if (g._h !== h) { g._h = h; g.innerHTML = h; } }
        this.al.hidden = t < q[1] + 0.35; entra(this.a[i], u, 0.04, 1e9, { d: 0.25 });
      },
    },
    altre: {
      async init(r) {
        this.a = T(r, '', 'Piega e le altre.', [96, 92, 150], [72, 190, 140]); const R = [['Fantasma dal vivo, su strada', 0], ['Replay 3D con più moto insieme', 0], ['Voto e consiglio per ogni curva', 1, 'a pagamento'], ['Allarme caduta', 1], ['Tutto gratis', 0]], y0 = P(330, 520), dy = P(118, 218), xa = P(1160, 640), xb = P(1500, 830), f = P(46, 46);
        el('ft', 'Piega', r, `left:${xa}px;top:${y0 - 60}px;width:180px;text-align:center;--ss:32px;font-weight:700`); el('ft mut', 'altre 7 app', r, `left:${xb}px;top:${y0 - 60}px;width:200px;text-align:center;--ss:32px`);
        this.R = R.map(([n, k, x], i) => { const e = el('scn', '', r), y = y0 + i * dy; const l = el('riga', '', e, P(`left:96px;width:1728px;top:${y}px;height:2px`, `left:72px;width:936px;top:${y}px;height:2px`)); el('ft', n, e, P(`left:96px;top:${y + 30}px;--ss:${f}px;font-weight:600`, `left:72px;top:${y + 34}px;--ss:${f}px;font-weight:600;width:540px;white-space:normal;line-height:1.12`)); const c = el('', '<svg width="72" height="60" viewBox="0 0 72 60"><path d="M6 32l20 20L66 8" fill="none" stroke="#111214" stroke-width="13"/></svg>', e, `position:absolute;left:${xa + 54}px;top:${y + P(28, 48)}px`); const m = el('tt', `${k} su 7${x ? `<span style="display:block;font:500 24px/1.1 Archivo;letter-spacing:0">${x}</span>` : ''}`, e, `left:${xb}px;top:${y + P(x ? 18 : 28, x ? 34 : 46)}px;width:200px;text-align:center;--ts:66px;color:#66686d`); return { e, l, c, m }; });
        cred(r, 'Funzioni dichiarate da 7 app di telemetria per moto negli store e sui loro siti, lette il 22 dicembre 2026. Non le abbiamo provate.');
      },
      draw(t, d) { nasc(); entra(this.a, t, 0.04); this.R.forEach(({ e, l, c, m }, i) => { const a = 0.35 + i * 0.42; entra(e, t, a, 1e9, { y: 0 }); tira(l, t, a, 0.5); entra(c, t, a + 0.15, 1e9, { y: 10 }); entra(m, t, a + 0.28, 1e9, { y: 10 }); }); },
    },
    fine: {
      async init(r) {
        this.k = await mur(); const m = await M(), c = m.cv.find(c => c.dir < 0 && m.oggi[c.apex].t > 250000 && c.lean > 38); this.t0 = m.oggi[c.apex].t - 2600; await this.k.carica(this.t0, this.t0 + 10000); velo(r); this.a = T(r, '', 'Piega', [88, 60, 420], [60, 170, 470]); this.s = S(r, '', 'Gratis. Si apre nel browser,\nsu iPhone e Android.', [104, 520, 50], [80, 690, 54]); this.u = el('cartello', 'salvatoresa.github.io/telemetria-moto', r, P('left:104px;top:684px', 'left:80px;top:862px')); this.b = T(r, '', 'La prossima curva, misurala.', [96, 900, 118], [72, 1560, 132, 900]); this.b.style.whiteSpace = P('pre-line', 'normal'); cred(r);
      },
      draw(t, d) { usa(this.k); const u = ease(t / d); this.k.disegna(this.t0 + t * lerp(1000, 700, u), mescola([0.12, 0.22, 5.2, 6.4, 30, 5], [-Math.PI / 2 + 0.35, 0.12, 4.4, 5.6, 24, 0], u), { quadretti: 9, dx: P(0.42, 0), dy: P(0, -0.3), cartelli: false, max: false }); const f = ini('fine'); entra(this.a, t, 0.05); entra(this.s, t, voce('v10a') - f - 0.1); entra(this.u, t, voce('v10a') - f + 1.1); entra(this.b, t, voce('v10b') - f - 0.05); },
    },
  };
};
