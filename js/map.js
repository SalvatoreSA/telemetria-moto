// Mappe con Leaflet: traccia colorata per velocità, piega o G.
import { CARTO_KEY } from './config.js';
import { $t } from './i18n.js';

// Sfondo: con la chiave di CARTO la sua mappa chiara; senza, OpenStreetMap standard. Tutte e due in
// bianco e nero con un filtro CSS (classe tiles; invertita nel cruscotto, che è nero). Niente "detectRetina" su OpenStreetMap: quadruplicherebbe le tile
// chieste a un servizio gratuito. crossOrigin: le tile arrivano leggibili e il service worker può
// tenerle in cache senza il peso delle risposte "opache".
// target="_blank": nell'app aggiunta alla Home non c'è il tasto Indietro del browser, e un link
// aperto lì dentro farebbe perdere l'app
const OSM = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
export const BASEMAP = CARTO_KEY
  ? { url: `https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(CARTO_KEY)}`, credit: 'OpenStreetMap, CARTO',
      opts: { attribution: OSM + ' &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>', subdomains: 'abcd', maxZoom: 20, detectRetina: true, className: 'tiles' } }
  : { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', credit: 'OpenStreetMap',
      opts: { attribution: OSM, maxZoom: 19, className: 'tiles' } };

let hooked = false;
export function makeMap(el, opts = {}) {
  // un segnaposto che non si può toccare non deve nemmeno prendere il fuoco della tastiera (Leaflet lo dichiara un pulsante)
  // e uscendo dalla pagina subito dopo uno spostamento Leaflet ha ancora un ridisegno in coda, per una tela che non c'è più
  if (!hooked) {
    hooked = true; const { _redraw } = L.Canvas.prototype;
    L.Marker.addInitHook(function () { if (!this.options.interactive) this.options.keyboard = false; });
    L.Canvas.include({ _redraw() { if (this._ctx) _redraw.call(this); } });
  }
  const m = L.map(el, { zoomControl: false, attributionControl: true, preferCanvas: true, ...opts });
  L.tileLayer(BASEMAP.url, { crossOrigin: true, ...BASEMAP.opts }).addTo(m);
  if (m.attributionControl) m.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
  return m;
}

// scala colori: blu → verde → giallo → arancio → rosso
// (toni scuri abbastanza da leggersi sulla mappa chiara; il rosso in cima è quello del massimo)
const STOPS = [[0, [31, 111, 224]], [0.35, [18, 163, 107]], [0.6, [222, 166, 0]], [0.8, [232, 106, 0]], [1, [255, 42, 61]]];
export function colorAt(t) {
  t = Math.max(0, Math.min(1, t));
  for (let i = 1; i < STOPS.length; i++) {
    if (t <= STOPS[i][0]) {
      const [t0, c0] = STOPS[i - 1], [t1, c1] = STOPS[i], k = (t - t0) / (t1 - t0);
      return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * k)).join(',')})`;
    }
  }
  return 'rgb(255,42,61)';
}
// sfumatura CSS con gli stessi colori della traccia, per la legenda
export const GRADIENT = `linear-gradient(90deg, ${STOPS.map(([t, c]) => `rgb(${c.join(',')}) ${t * 100}%`).join(', ')})`;

// Legenda dentro la mappa (in basso a sinistra): che cosa dicono i colori della traccia.
export function legendControl(map) {
  const c = L.control({ position: 'bottomleft' });
  c.onAdd = () => { const d = L.DomUtil.create('div', 'maplegend'); L.DomEvent.disableClickPropagation(d); return d; };
  c.addTo(map);
  return { set(html) { c.getContainer().innerHTML = html; } };
}

export const METRICS = {
  speed: { label: $t('Velocità'), get: p => p.s, unit: 'km/h' },
  lean: { label: $t('Piega'), get: p => Math.abs(p.l), unit: '°' },
  g: { label: 'G', get: p => Math.hypot(p.gx, p.gy), unit: 'G' },
};

// Disegna la traccia a segmenti colorati; restituisce il gruppo di livelli.
export function coloredTrack(map, pts, metric = 'speed', layer) {
  const get = METRICS[metric].get;
  if (layer) layer.clearLayers(); else layer = L.layerGroup().addTo(map);
  if (pts.length < 2) return { layer, min: 0, max: 0 };
  const vals = pts.map(get), sorted = [...vals].sort((a, b) => a - b);
  const min = sorted[Math.floor(sorted.length * 0.02)], max = sorted[Math.floor(sorted.length * 0.98)] || 1;
  const B = 24;
  // tratti senza GPS (galleria: posizione stimata dai sensori, campioni ng): stesso colore, tratteggiati
  let cur = [[pts[0].la, pts[0].lo]], curB = null, curNg = false;
  const flush = b => { if (cur.length > 1) L.polyline(cur, { color: colorAt(b / (B - 1)), weight: 5, opacity: 0.95, interactive: false, ...(curNg ? { dashArray: '2 9', lineCap: 'butt' } : {}) }).addTo(layer); };
  for (let i = 1; i < pts.length; i++) {
    const b = Math.round(((vals[i] - min) / ((max - min) || 1)) * (B - 1));
    const bb = Math.max(0, Math.min(B - 1, b));
    // buco nella registrazione: tratteggio grigio al posto del tratto mancante
    if (pts[i].t != null && pts[i].t - pts[i - 1].t >= 10000) {
      flush(curB);
      L.polyline([[pts[i - 1].la, pts[i - 1].lo], [pts[i].la, pts[i].lo]], { color: '#8a8a92', weight: 3, opacity: 0.9, dashArray: '4 8', interactive: false }).addTo(layer);
      cur = [[pts[i].la, pts[i].lo]]; curB = bb; curNg = !!pts[i].ng;
      continue;
    }
    if (curB === null) curB = bb;
    // il tratto da i-1 a i è stimato se lo è il punto d'arrivo
    const ng = !!pts[i].ng;
    if (ng !== curNg) { flush(curB); cur = [cur[cur.length - 1]]; curNg = ng; }
    cur.push([pts[i].la, pts[i].lo]);
    if (bb !== curB) { flush(curB); cur = [[pts[i].la, pts[i].lo]]; curB = bb; }
  }
  flush(curB);
  return { layer, min, max, blind: pts.some(p => p.ng) };
}

export function dotIcon(color, label) {
  return L.divIcon({ className: '', iconSize: [18, 18], iconAnchor: [9, 9], html: `<div class="rm-ic"><div class="marker-dot" style="background:${color}"></div>${label ? `<div class="rider-label">${label}</div>` : ''}</div>` });
}
// Chi viaggia insieme sta a pochi metri e i nomi si coprirebbero: si impilano, ognuno di fianco al suo punto; vicino al bordo destro
// passano a sinistra. Da chiamare a ogni movimento dei punti e della mappa.
export function spreadLabels(map, marks) {
  const W = map.getSize().x, put = [], all = marks.map(m => [m.getElement()?.querySelector('.rider-label'), map.latLngToContainerPoint(m.getLatLng())]).filter(a => a[0]).sort((a, b) => a[1].y - b[1].y);
  const wide = all.map(([e]) => e._w ||= e.offsetWidth);
  all.forEach(([e, p], i) => {
    const w = wide[i], lf = p.x + 24 + w > W && p.x - 24 - w > 0, x = lf ? p.x - 20 - w : p.x + 20; let y = p.y;
    for (const q of put) if (x < q.x + q.w + 4 && q.x < x + w + 4 && Math.abs(y - q.y) < 24) y = q.y + 24;
    put.push({ x, y, w }); e.classList.toggle('lf', lf); e.style.transform = y > p.y ? `translateY(${Math.round(y - p.y)}px)` : '';
  });
}
// Partenza e arrivo di una traccia: cerchio vuoto e quadrato pieno. In un giro ad anello stanno uno dentro l'altro.
export const endIcon = arrive => L.divIcon({ className: '', iconSize: [18, 18], iconAnchor: [9, 9], html: `<div class="${arrive ? 'marker-end' : 'marker-start'}"></div>` });
export const RIDER_COLORS = ['#1f6fe0', '#e86a00', '#12a36b', '#8b5cf6', '#d6409f', '#0e9bb5', '#b88a00', '#5b6470'];
