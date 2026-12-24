// Il cruscotto vero (js/cockpit.js) dentro un telefono 390×844, comandato a istanti. La mappa è una carta ferma che si sposta sotto la freccia: niente scatti.
import { cockpitHTML, cockpitUI } from '../js/cockpit.js'; import { makeMap } from '../js/map.js'; import { setLeanGhost } from '../js/charts.js'; import { locate } from '../js/path3d.js'; import { cumulative } from '../js/track.js';
const RAD = Math.PI / 180, mixA = (a, b, f) => a + (b - a) * f;
export class Cruscotto {
  // giro: campioni; o: { modo, bar, acts, ghost (stati di fantasma), zoom, centro: [t0, t1] ms, gente: [{ nome, colore, giro, dt }], veste: (t, p) => valori da mostrare al posto di quelli del giro }
  constructor(box, giro, o = {}) {
    this.o = o; this.S = giro; this.T = giro.map(p => p.t); this.cum = cumulative(giro);
    const bar = o.bar || '<span><i class="dot ok"></i><span id="gpsTxt">GPS ±4 m</span></span><span class="num" id="clock">0:00</span><span></span>', acts = o.acts || '<button class="hold" id="stop"><i></i><span>Tieni premuto per fermare</span></button>';
    const d = this.d = document.createElement('div'); d.className = 'dash' + (o.ghost ? ' has-gh' : '') + (o.gente ? ' has-grp' : '') + (o.segui ? ' follow' : ''); d.innerHTML = cockpitHTML({ mode: o.modo || 'Solo', bar, acts, ghost: !!o.ghost }); box.append(d); this.ui = cockpitUI(d);
    // massimi fino a ogni istante
    let L = 0, R = 0, v = 0, g = 0; this.mx = giro.map(p => { L = Math.max(L, -p.l); R = Math.max(R, p.l); v = Math.max(v, p.s); g = Math.max(g, Math.hypot(p.gx, p.gy)); return [L, R, v, g]; });
  }
  async mappa() {
    const { o, d } = this, box = d.querySelector('#road'), inner = d.querySelector('.rmap'); this.box = box; this.inner = inner; const [a, b] = (o.centro || [0, this.T.at(-1)]).map(t => locate(this.T, t).i), S = this.S, c = [(S[a].la + S[b].la) / 2, (S[a].lo + S[b].lo) / 2];
    const N = this.N = 2200; Object.assign(inner.style, { width: N + 'px', height: N + 'px', transformOrigin: '0 0' });
    const m = this.m = makeMap(inner, { preferCanvas: false, dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, zoomSnap: 0, fadeAnimation: false, zoomAnimation: false, markerZoomAnimation: false, inertia: false }); this.z = o.zoom || 16; m.setView(c, this.z, { animate: false }); this.o0 = m.project(L.latLng(c), this.z).subtract([N / 2, N / 2]);
    this.scia = L.polyline([], { color: '#eceef1', weight: 3, opacity: 0.5, interactive: false }).addTo(m); const ic = (cls, html, n) => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; e.style.cssText = `position:absolute;left:0;top:0;width:${n}px;height:${n}px;z-index:450`; inner.append(e); return e; };
    this.me = ic('', '<svg class="rm-me" viewBox="0 0 26 26"><path d="M13 2l9 21-9-5-9 5z"/></svg>', 26); if (o.ghost) this.gh = ic('', '<svg class="rm-me gh" viewBox="0 0 26 26"><path d="M13 2l9 21-9-5-9 5z"/></svg>', 26);
    this.gente = (o.gente || []).map(p => ({ ...p, T: p.giro.map(q => q.t), e: ic('rm-ic', `<div class="marker-dot" style="background:${p.colore}"></div><div class="rider-label">${p.nome}</div>`, 18) }));
    await new Promise(r => { const t = setInterval(() => { const im = [...inner.querySelectorAll('img.leaflet-tile')]; if (im.length && im.every(i => i.complete && i.naturalWidth)) { clearInterval(t); r(); } }, 80); setTimeout(() => { clearInterval(t); r(); }, 25000); }); await Promise.all([...inner.querySelectorAll('img.leaflet-tile')].map(i => i.decode().catch(() => {})));
  }
  at(S, T, t) { const { i, f } = locate(T, t), a = S[i], b = S[Math.min(S.length - 1, i + 1)], o = { i, f }; for (const k of ['la', 'lo', 's', 'l', 'gx', 'gy']) o[k] = mixA(a[k], b[k], f); return o; }
  // direzione liscia (gradi dal nord), per girare la mappa
  dir(S, T, t) { let s = 0, w = 0, h0 = null; for (let k = -8; k <= 8; k++) { const a = this.at(S, T, t + k * 90 - 250), b = this.at(S, T, t + k * 90 + 250), e = Math.exp(-k * k / 24); let h = Math.atan2((b.lo - a.lo) * Math.cos(a.la * RAD), b.la - a.la) / RAD; if (h0 != null) h = h0 + ((h - h0 + 540) % 360) - 180; h0 = h; s += h * e; w += e; } return s / w; }
  px(la, lo) { return this.m.project(L.latLng(la, lo), this.z).subtract(this.o0); }
  disegna(t, { dist = 0, clock = null, scia = 25 } = {}) {
    const p = this.at(this.S, this.T, t), ui = this.ui, m = this.mx[p.i], o = this.o; if (o.veste) Object.assign(p, o.veste(t, p)); ui.frame(p.s, p.l, p.gx, p.gy); ui.stats({ maxL: Math.max(m[0], -p.l), maxR: Math.max(m[1], p.l), vmax: Math.max(m[2], p.s), gmax: Math.max(m[3], Math.hypot(p.gx, p.gy)), dist: this.cum[p.i] + dist }); ui.clock((clock ?? t) / 1000);
    if (o.ghost) { const g = o.ghost[p.i], g1 = o.ghost[Math.min(o.ghost.length - 1, p.i + 1)]; ui.ghost(g, true); setLeanGhost(this.d, g.on ? mixA(g.lean, g1.on ? g1.lean : g.lean, p.f) : null); }
    if (!this.m) return p;
    const W = this.box.clientWidth, H = this.box.clientHeight, X = W / 2, Y = H * 0.68, h = this.dir(this.S, this.T, t), q = this.px(p.la, p.lo), r = -h * RAD, c = Math.cos(r), s = Math.sin(r);
    this.inner.style.transform = `matrix(${c},${s},${-s},${c},${X - (c * q.x - s * q.y)},${Y - (s * q.x + c * q.y)})`; this.inner.style.left = this.inner.style.top = '0'; this.inner.style.setProperty('--unrot', h + 'deg');
    this.me.style.transform = `translate(${q.x - 13}px,${q.y - 13}px) rotate(${h}deg)`; const i0 = locate(this.T, t - scia * 1000).i, pts = []; for (let i = i0; i <= p.i; i += 3) pts.push([this.S[i].la, this.S[i].lo]); pts.push([p.la, p.lo]); this.scia.setLatLngs(pts);
    if (this.gh) { const g = o.ghost[p.i], g1 = o.ghost[Math.min(o.ghost.length - 1, p.i + 1)]; this.gh.style.display = g.on && g.pos ? '' : 'none'; if (g.on && g.pos) { const b = g1.on && g1.pos ? g1.pos : g.pos, k = this.px(mixA(g.pos[0], b[0], p.f), mixA(g.pos[1], b[1], p.f)); this.gh.style.transform = `translate(${k.x - 13}px,${k.y - 13}px) rotate(${g.heading ?? h}deg)`; } }
    for (const g of this.gente) { const a = this.at(g.giro, g.T, g.ferma ? Math.min(t, g.ferma) + g.dt : t + g.dt), k = this.px(a.la, a.lo); g.e.style.transform = `translate(${k.x - 9}px,${k.y - 9}px) rotate(${h}deg)`; g.pos = a; }
    return { ...p, h };
  }
}
