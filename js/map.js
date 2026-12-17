// Mappe con Leaflet: traccia colorata per velocità, piega o G.
import { CARTO_KEY } from './config.js';

// Sfondo: con la chiave di CARTO la sua mappa scura; senza, OpenStreetMap standard scurita con un
// filtro CSS (classe tiles-dark). Niente "detectRetina" su OpenStreetMap: quadruplicherebbe le tile
// chieste a un servizio gratuito. crossOrigin: le tile arrivano leggibili e il service worker può
// tenerle in cache senza il peso delle risposte "opache".
// target="_blank": nell'app aggiunta alla Home non c'è il tasto Indietro del browser, e un link
// aperto lì dentro farebbe perdere l'app
const OSM = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
export const BASEMAP = CARTO_KEY
  ? { url: `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(CARTO_KEY)}`, credit: 'OpenStreetMap, CARTO',
      opts: { attribution: OSM + ' &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>', subdomains: 'abcd', maxZoom: 20, detectRetina: true } }
  : { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', credit: 'OpenStreetMap',
      opts: { attribution: OSM, maxZoom: 19, className: 'tiles-dark' } };

export function makeMap(el, opts = {}) {
  const m = L.map(el, { zoomControl: false, attributionControl: true, preferCanvas: true, ...opts });
  L.tileLayer(BASEMAP.url, { crossOrigin: true, ...BASEMAP.opts }).addTo(m);
  if (m.attributionControl) m.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
  return m;
}

// scala colori: blu → verde → giallo → arancio → rosso
const STOPS = [[0, [79, 180, 255]], [0.35, [111, 224, 160]], [0.6, [255, 214, 74]], [0.8, [255, 140, 40]], [1, [255, 60, 60]]];
export function colorAt(t) {
  t = Math.max(0, Math.min(1, t));
  for (let i = 1; i < STOPS.length; i++) {
    if (t <= STOPS[i][0]) {
      const [t0, c0] = STOPS[i - 1], [t1, c1] = STOPS[i], k = (t - t0) / (t1 - t0);
      return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * k)).join(',')})`;
    }
  }
  return 'rgb(255,60,60)';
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
  speed: { label: 'Velocità', get: p => p.s, unit: 'km/h' },
  lean: { label: 'Piega', get: p => Math.abs(p.l), unit: '°' },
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
  return L.divIcon({
    className: '', iconSize: [18, 18], iconAnchor: [9, 9],
    html: `<div class="marker-dot" style="background:${color}"></div>${label ? `<div class="rider-label" style="position:absolute;left:20px;top:-2px">${label}</div>` : ''}`,
  });
}
export const RIDER_COLORS = ['#ff5a1f', '#4fb4ff', '#b7f34a', '#ffc24a', '#d38cff', '#6fe0a0', '#ff7fa6', '#5cc9d4'];
