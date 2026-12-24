// Cruscotto di guida: uno solo, uguale da soli, in gruppo e per chi segue il link di un amico.
// In gruppo la mappa mostra anche i compagni; chi segue vede gli stessi numeri del pilota.
import { leanGaugeSVG, setLeanGauge, setLeanMax, setLeanGhost, follower } from './charts.js';
import { makeMap } from './map.js';
import { esc, fmtKm, fmt1, fmt2, fmtInt, fmtDur } from './ui.js';
import { $t } from './i18n.js';

// mode: modo del cruscotto (in alto a sinistra, come il modo di guida); bar: resto della riga in alto;
// acts: pulsanti in fondo; ghost: riga del fantasma (js/ghost.js), solo se è acceso
export function cockpitHTML({ mode, bar, acts, ghost }) {
  return `
    <div class="bar"><span class="mode">${mode}</span>${bar}</div>
    <div class="dalert" id="dalert" hidden></div>
    <div class="dalert" id="dnote" hidden></div>
    <div class="lean"><div class="mx l"><small>${$t('Max sx')}</small><span id="mxL">0°</span></div>${leanGaugeSVG()}<div class="mx r"><small>${$t('Max dx')}</small><span id="mxR">0°</span></div></div>
    <div class="mid">
      <div class="speed"><small>km/h</small><b id="spd">0</b></div>
      <svg class="gcircle" viewBox="0 0 110 110" aria-hidden="true"><circle cx="55" cy="55" r="50" fill="none" stroke="#3a3d45" stroke-width="3" stroke-dasharray="1.6 3.64"/><circle cx="55" cy="55" r="25" fill="none" stroke="#2a2c32" stroke-width="1.5"/><path d="M5 55h100M55 5v100" stroke="#2a2c32" stroke-width="1"/><text x="110" y="108" class="gl">1G</text><circle id="gdot" class="gdot" cx="55" cy="55" r="7" fill="var(--g)"/></svg>
      <div class="info"><div><span>G</span><b id="gnow">0,00</b></div><div><span>${$t('G max')}</span><b id="gmax">0,00</b></div><div><span>${$t('V max')}</span><b id="vmax">0</b></div><div><span>km</span><b id="dst">0,0</b></div></div>
    </div>
    ${ghost ? `<div class="ghrow off" id="ghost"><div class="gh-gap"><small>${$t('Fantasma')}</small><b id="ghGap">–</b></div><div class="gh-cv" id="ghCv"></div></div>` : ''}
    <div class="road" id="road"><div class="rmap"></div><div class="glist" id="glist"></div><div class="rline" id="rline" hidden><svg class="arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l7 18-7-4-7 4z" fill="currentColor"/></svg><b id="rlN"></b><small id="rlT"></small></div><span class="rmode" id="rmode">${$t('▲ Avanti')}</span></div>
    <div class="acts">${acts}</div>`;
}

// Scrittura dei valori: i testi si toccano solo quando cambiano (10-60 volte al secondo,
// riscrivere un testo uguale costa comunque un nuovo calcolo della pagina)
export function cockpitUI(dash) {
  const els = new Map();
  const el = id => { let e = els.get(id); if (!e || !e.isConnected) els.set(id, e = dash.querySelector('#' + id)); return e; };
  const txt = (id, v) => { const e = el(id); if (e && e._v !== v) { e._v = v; e.textContent = v; } };
  let gdot = null; // pallino del cerchio G, mosso dalla stessa molla dell'ago
  return {
    el, txt,
    // istante: velocità (km/h), piega col segno (gradi, + destra), G laterale e longitudinale
    frame(v, l, gx, gy) {
      txt('spd', String(Math.round(v)));
      setLeanGauge(dash, l);
      txt('gnow', fmt2(Math.hypot(gx, gy)));
      // cerchio esterno 1 G, interno 0,5 G
      const x = Math.max(-1, Math.min(1, gx)), y = Math.max(-1, Math.min(1, gy));
      if (!gdot) { const d = el('gdot'); gdot = follower(([a, b]) => { d.style.transform = `translate(${a.toFixed(1)}px, ${b.toFixed(1)}px)`; }); }
      gdot.set([x * 50, -y * 50]);
    },
    // massimi del giro e distanza (metri)
    stats({ maxL, maxR, vmax, gmax, dist }) {
      txt('mxL', Math.round(maxL) + '°'); txt('mxR', Math.round(maxR) + '°');
      setLeanMax(dash, maxL, maxR);
      txt('vmax', String(Math.round(vmax)));
      // due decimali: su strada i G stanno quasi sempre tra 0,1 e 0,6, con un decimale sembravano fermi
      txt('gmax', fmt2(gmax));
      txt('dst', fmtKm(dist));
    },
    clock(sec) { txt('clock', fmtDur(sec)); },
    // percorso scelto (js/route.js): quanto manca o, se si è fuori, da che parte sta. Niente svolte.
    route(r, heading) {
      const box = el('rline'); if (!box) return;
      if (!r) { box.hidden = true; return; }
      box.hidden = false;
      const cls = 'rline' + (r.end ? ' end' : r.on ? '' : r.begun ? ' lost' : ' far');
      if (box._c !== cls) { box._c = cls; box.className = cls; }
      const far = r.off < 1000 ? `${Math.max(10, Math.round(r.off / 10) * 10)} m` : `${fmt1(r.off / 1000)} km`;
      txt('rlN', r.end ? $t('Fatto') : r.on ? `${fmtKm(r.left)} km` : far);
      txt('rlT', r.end ? $t('percorso finito') : r.on ? $t('alla fine') : r.begun ? $t('fuori percorso') : $t('al percorso'));
      box.firstElementChild.style.transform = `rotate(${Math.round(r.to - (heading ?? 0))}deg)`;
    },
    // fantasma: stato di Ghost.update; signOk = il telefono sa già qual è la destra
    ghost(g, signOk) {
      const box = el('ghost');
      if (!box) return;
      const cls = 'ghrow' + (g.on ? Math.abs(g.gap) < 0.25 ? '' : g.gap > 0 ? ' up' : ' down' : ' off');
      if (box._c !== cls) { box._c = cls; box.className = cls; }
      txt('ghGap', g.on ? `${g.gap < -0.05 ? '−' : g.gap > 0.05 ? '+' : ''}${fmt1(Math.abs(g.gap))}` : '–');
      setLeanGhost(dash, g.on && signOk ? g.lean : null);
      const h = ghostText(g), cv = el('ghCv');
      if (cv._h !== h) { cv._h = h; cv.innerHTML = h; }
    },
  };
}

// Riga del fantasma, una cosa alla volta: l'esito della curva appena fatta, poi la prossima curva
// (piega e velocità minima dell'altro giro), altrimenti contro chi si sta andando.
// La piega ha un errore di 2-3°: differenze più piccole si dicono «pari».
const turn = dir => `<svg class="gh-turn ${dir > 0 ? 'r' : 'l'}" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21v-8a5 5 0 0 1 5-5h7M15 3.5L19.5 8 15 12.5" fill="none" stroke="currentColor" stroke-width="3"/></svg>`;
const signed = (v, f, u) => `${v < 0 ? '−' : '+'}${f(Math.abs(v))}${u}`;
function ghostText(g) {
  const cell = (k, v, c = '') => `<span class="${c}"><small>${k}</small><b>${v}</b></span>`;
  if (g.result) {
    const r = g.result, dl = r.lean - r.leanRef, dv = r.vMin - r.vMinRef;
    return turn(r.dir) + cell($t('Curva'), Math.abs(r.gain) < 0.1 ? $t('pari') : signed(r.gain, fmt1, ' s'), r.gain >= 0.1 ? 'ok' : r.gain <= -0.1 ? 'ko' : '')
      + cell($t('Piega'), Math.abs(dl) < 2.5 ? $t('pari') : signed(dl, fmtInt, '°')) + cell('V min', Math.abs(dv) < 1 ? $t('pari') : signed(dv, fmtInt, ''));
  }
  if (!g.on) return `<span class="gh-say">${g.searching ? $t('Cerco una strada già fatta') : $t('Nessun giro qui vicino')}</span>`;
  if (g.reset) return `<span class="gh-say">${$t('Oltre 30 s: si riparte alla pari')}</span>`;
  if (g.next) {
    const n = g.next;
    return turn(n.dir) + cell(n.now ? $t('In curva') : $t('Tra'), n.now ? $t('ora') : Math.max(10, Math.round(n.in / 10) * 10) + ' m') + cell($t('Aveva'), fmtInt(n.lean) + '°', 'gh') + cell('V min', fmtInt(n.vMin), 'gh');
  }
  return `<span class="gh-say">${esc(g.ref.title)}</span>`;
}

// Scala della mappa: più si va forte, più strada davanti. La velocità si smorza (15 s) e la soglia va passata di 5 km/h:
// nel traffico la mappa saltava ogni 17 secondi e quasi sempre si riscaricava (giro vero del 23/12: da 111 salti a 19).
const ZOOM = [16.5, 16, 15.5, 15], OVER = [25, 60, 100];
export function mapScale() {
  let i = 1, v = null, at = 0;
  return (speed, now = performance.now()) => {
    v = v == null ? speed || 0 : v + ((speed || 0) - v) * (1 - Math.exp((at - now) / 15000)); at = now;
    while (i < OVER.length && v > OVER[i] + 5) i++;
    while (i > 0 && v < OVER[i - 1] - 5) i--;
    return ZOOM[i];
  };
}

// Mappa del cruscotto: segue il pilota con la strada davanti verso l'alto (il pilota sta in basso,
// a due terzi, così si vede la forma della strada che arriva). Un tocco passa alla vista d'insieme
// col nord in alto (tutti i compagni, o il punto di un allarme), e dopo 20 s si torna a seguire.
// La rotazione è sul contenitore della mappa, più grande del riquadro così da coprirne gli angoli
// a ogni angolo; la mappa non si trascina (girata, i gesti andrebbero al contrario).
export function roadMap(box) {
  const inner = box.querySelector('.rmap'), label = box.querySelector('#rmode');
  // linee in SVG: la tela di Leaflet si ricrea a ogni spostamento, 7 MB al secondo su un telefono grande, anche da fermi. I blocchi della
  // pagina li faceva altro (il video che ricominciava, js/awake.js), ma più c'è da disegnare più durano: con la tela erano il doppio
  const map = makeMap(inner, { preferCanvas: false, dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, zoomSnap: 0.25, inertia: false });
  map.setView([42.5, 12.5], 6);
  const trail = L.polyline([], { color: '#eceef1', weight: 3, opacity: 0.5, interactive: false }).addTo(map);
  const meIcon = () => L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: '<svg class="rm-me" viewBox="0 0 26 26"><path d="M13 2l9 21-9-5-9 5z"/></svg>' });
  const others = {};
  let ghMk = null, rtAll = null, rtNext = null, rtLine = null, rtI = -1;
  let me = null, meMk = null, rot = 0, hd = 0, z = 16, scale = mapScale(), mode = 'follow', back = null, extra = [], fresh = true;

  const ic = (color, name, stale) => L.divIcon({ className: '', iconSize: [18, 18], iconAnchor: [9, 9],
    html: `<div class="rm-ic${stale ? ' stale' : ''}"><div class="marker-dot" style="background:${color}"></div>${name ? `<div class="rider-label">${esc(name)}</div>` : ''}</div>` });

  function layout() {
    const W = box.clientWidth, H = box.clientHeight;
    if (!W || !H) return;
    if (mode === 'follow') {
      const px = W / 2, py = H * 0.68, R = Math.ceil(Math.hypot(Math.max(px, W - px), Math.max(py, H - py)));
      Object.assign(inner.style, { width: 2 * R + 'px', height: 2 * R + 'px', left: px - R + 'px', top: py - R + 'px' });
    } else Object.assign(inner.style, { width: W + 'px', height: H + 'px', left: '0px', top: '0px' });
    turn(false);
    map.invalidateSize({ pan: false });
    if (mode === 'follow' && me) map.setView(me, z, { animate: false });
    if (mode === 'over') fit();
  }
  // la strada davanti in alto: si gira il contenitore al contrario della direzione; le etichette
  // dei compagni girano di nuovo per restare dritte
  function turn(anim) {
    const a = mode === 'follow' ? rot : 0;
    inner.classList.toggle('anim', anim);
    inner.style.transform = `rotate(${(-a).toFixed(1)}deg)`;
    inner.style.setProperty('--unrot', `${a.toFixed(1)}deg`);
  }
  function fit() {
    const pts = (me ? [me] : []).concat(Object.values(others).map(m => m.getLatLng()), extra);
    if (rtLine && !extra.length) { const b = rtAll.getBounds(); pts.push(b.getSouthWest(), b.getNorthEast()); }
    if (pts.length === 1) map.setView(pts[0], 15, { animate: false });
    else if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.2), { maxZoom: 16, animate: false });
  }
  function setMode(m, pts = []) {
    clearTimeout(back);
    mode = m; extra = pts;
    box.classList.toggle('over', m === 'over');
    label.textContent = m === 'over' ? $t('N↑ Insieme · tocca per seguire') : $t('▲ Avanti');
    layout();
    if (m === 'over') back = setTimeout(() => setMode('follow'), 20000);
  }
  box.addEventListener('click', e => { if (!e.target.closest('a, button')) setMode(mode === 'follow' ? 'over' : 'follow'); });
  const ro = new ResizeObserver(() => layout());
  ro.observe(box);

  return {
    map,
    // posizione del pilota (gradi), direzione (gradi dal nord, null se non nota) e velocità (km/h)
    me(la, lo, heading, speed) {
      const ll = L.latLng(la, lo);
      if (!me || me.distanceTo(ll) > 4) { trail.addLatLng(ll); const p = trail.getLatLngs(); if (p.length > 900) trail.setLatLngs(p.slice(-700)); }
      me = ll;
      if (heading != null && speed > 8) {
        // giro più corto: da 350° a 10° sono 20° a destra, non 340° a sinistra
        rot += ((heading - hd + 540) % 360) - 180; hd = ((heading % 360) + 360) % 360;
      }
      if (!meMk) meMk = L.marker(ll, { icon: meIcon(), zIndexOffset: 1000, interactive: false }).addTo(map);
      else meMk.setLatLng(ll);
      const svg = meMk.getElement()?.firstChild;
      if (svg) svg.style.transform = `rotate(${hd.toFixed(0)}deg)`;
      if (mode !== 'follow') return;
      const zt = scale(speed), zc = zt !== z; z = zt;
      if (fresh) { fresh = false; layout(); }
      else map.setView(ll, z, zc ? { animate: false } : { animate: true, pan: { duration: 0.9, easeLinearity: 1 } });
      turn(true);
    },
    // percorso scelto: tutta la linea in grigio, bianca e spessa quella che arriva (i: vertice raggiunto)
    route(line, i = 0) {
      if (!line) { rtAll?.remove(); rtNext?.remove(); rtAll = rtNext = rtLine = null; return; }
      if (line !== rtLine) {
        rtLine = line; rtI = -1;
        rtAll ||= L.polyline([], { color: '#6c7079', weight: 5, interactive: false }).addTo(map); rtNext ||= L.polyline([], { color: '#eceef1', weight: 7, interactive: false }).addTo(map);
        rtAll.setLatLngs(line); if (!me) map.fitBounds(rtAll.getBounds().pad(0.1), { animate: false });
        rtNext.bringToBack(); rtAll.bringToBack(); trail.setStyle({ color: '#8c919b' });
      }
      if (i !== rtI) { rtI = i; rtNext.setLatLngs(line.slice(i, i + 700)); }
    },
    // fantasma: dov'era l'altro giro allo stesso tempo ([lat, lon] e direzione, null per toglierlo)
    ghost(pos, heading) {
      if (!pos) { ghMk?.remove(); ghMk = null; return; }
      if (!ghMk) ghMk = L.marker(pos, { icon: L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: '<svg class="rm-me gh" viewBox="0 0 26 26"><path d="M13 2l9 21-9-5-9 5z"/></svg>' }), zIndexOffset: 900, interactive: false }).addTo(map);
      else ghMk.setLatLng(pos);
      const svg = ghMk.getElement()?.firstChild;
      if (svg) svg.style.transform = `rotate(${heading.toFixed(0)}deg)`;
    },
    // compagni: [{ id, lat, lon, color, name, stale }]
    others(list) {
      const seen = new Set();
      for (const o of list) {
        seen.add(o.id);
        const key = o.color + '|' + o.name + '|' + !!o.stale;
        if (!others[o.id]) others[o.id] = L.marker([o.lat, o.lon], { icon: ic(o.color, o.name, o.stale), interactive: false }).addTo(map);
        else { others[o.id].setLatLng([o.lat, o.lon]); if (others[o.id]._k !== key) others[o.id].setIcon(ic(o.color, o.name, o.stale)); }
        others[o.id]._k = key;
      }
      for (const id of Object.keys(others)) if (!seen.has(id)) { others[id].remove(); delete others[id]; }
    },
    // vista d'insieme (con eventuali punti in più da inquadrare, per esempio un allarme)
    overview(pts) { setMode('over', pts || []); },
    stop() { clearTimeout(back); ro.disconnect(); map.remove(); },
  };
}
