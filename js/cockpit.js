// Cruscotto di guida: uno solo, uguale da soli, in gruppo e per chi segue il link di un amico.
// In gruppo la mappa mostra anche i compagni; chi segue vede gli stessi numeri del pilota.
import { leanGaugeSVG, setLeanGauge, setLeanMax, follower } from './charts.js';
import { makeMap } from './map.js';
import { esc, fmtKm, fmt2, fmtDur } from './ui.js';

// mode: modo del cruscotto (in alto a sinistra, come il modo di guida); bar: resto della riga in alto;
// acts: pulsanti in fondo
export function cockpitHTML({ mode, bar, acts }) {
  return `
    <div class="bar"><span class="mode">${mode}</span>${bar}</div>
    <div class="dalert" id="dalert" hidden></div>
    <div class="dalert" id="dnote" hidden></div>
    <div class="lean"><div class="mx l"><small>Max sx</small><span id="mxL">0°</span></div>${leanGaugeSVG()}<div class="mx r"><small>Max dx</small><span id="mxR">0°</span></div></div>
    <div class="mid">
      <div class="speed"><small>km/h</small><b id="spd">0</b></div>
      <svg class="gcircle" viewBox="0 0 110 110" aria-hidden="true"><circle cx="55" cy="55" r="50" fill="none" stroke="#3a3d45" stroke-width="3" stroke-dasharray="1.6 3.64"/><circle cx="55" cy="55" r="25" fill="none" stroke="#2a2c32" stroke-width="1.5"/><path d="M5 55h100M55 5v100" stroke="#2a2c32" stroke-width="1"/><text x="104" y="104" text-anchor="end" class="gl">1G</text><circle id="gdot" class="gdot" cx="55" cy="55" r="7" fill="var(--g)"/></svg>
      <div class="info"><div><span>G</span><b id="gnow">0,00</b></div><div><span>G max</span><b id="gmax">0,00</b></div><div><span>V max</span><b id="vmax">0</b></div><div><span>km</span><b id="dst">0,0</b></div></div>
    </div>
    <div class="road" id="road"><div class="rmap"></div><div class="glist" id="glist"></div><span class="rmode" id="rmode">▲ Avanti</span></div>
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
  };
}

// Mappa del cruscotto: segue il pilota con la strada davanti verso l'alto (il pilota sta in basso,
// a due terzi, così si vede la forma della strada che arriva). Un tocco passa alla vista d'insieme
// col nord in alto (tutti i compagni, o il punto di un allarme), e dopo 20 s si torna a seguire.
// La rotazione è sul contenitore della mappa, più grande del riquadro così da coprirne gli angoli
// a ogni angolo; la mappa non si trascina (girata, i gesti andrebbero al contrario).
export function roadMap(box) {
  const inner = box.querySelector('.rmap'), label = box.querySelector('#rmode');
  const map = makeMap(inner, { dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, zoomSnap: 0.25, inertia: false });
  map.setView([42.5, 12.5], 6);
  const trail = L.polyline([], { color: '#eceef1', weight: 3, opacity: 0.5, interactive: false }).addTo(map);
  const meIcon = () => L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: '<svg class="rm-me" viewBox="0 0 26 26"><path d="M13 2l9 21-9-5-9 5z"/></svg>' });
  const others = {};
  let me = null, meMk = null, rot = 0, hd = 0, z = 16, mode = 'follow', back = null, extra = [], fresh = true;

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
    if (pts.length === 1) map.setView(pts[0], 15, { animate: false });
    else if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.2), { maxZoom: 16, animate: false });
  }
  function setMode(m, pts = []) {
    clearTimeout(back);
    mode = m; extra = pts;
    box.classList.toggle('over', m === 'over');
    label.textContent = m === 'over' ? 'N↑ Insieme · tocca per seguire' : '▲ Avanti';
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
      // più si va forte più strada davanti
      const zt = speed < 25 ? 16.5 : speed < 60 ? 16 : speed < 100 ? 15.5 : 15;
      const zc = Math.abs(zt - z) >= 0.5;
      if (zc) z = zt;
      if (fresh) { fresh = false; layout(); }
      else map.setView(ll, z, zc ? { animate: false } : { animate: true, pan: { duration: 0.9, easeLinearity: 1 } });
      turn(true);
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
