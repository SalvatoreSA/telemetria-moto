// Percorso da seguire: una strada bella, un giro ad anello o un giro già fatto (da me o da un altro). Si
// sceglie prima di partire, resta sul telefono finché non lo si toglie, e sul cruscotto è la linea davanti:
// niente indicazioni di svolta, solo quanto manca e, se si esce, da che parte sta.
import { idb } from './idb.js';
import { encodeLine, decodeLine, simplify } from './polyline.js';

const RAD = Math.PI / 180;
// r: { name, kind: 'road' | 'loop' | 'ride', id, line: [[lat, lon]…] }
export async function setRoute(r) {
  const line = simplify(r.line, 2.5);
  const o = { name: r.name, kind: r.kind, id: r.id || null, line: encodeLine(line), km: Math.round(length(line) / 100) / 10, at: Date.now() };
  await idb.setMeta('route', o);
  return o;
}
export async function getRoute() {
  const o = await idb.getMeta('route').catch(() => null);
  // dopo una settimana non è più «il giro di oggi»
  if (!o || Date.now() - o.at > 7 * 864e5) return null;
  return { ...o, line: decodeLine(o.line) };
}
export const clearRoute = () => idb.delMeta('route').catch(() => {});

const frame = line => { const la0 = line[0][0], lo0 = line[0][1], kx = 111320 * Math.cos(la0 * RAD), ky = 110540; return { x: lo => (lo - lo0) * kx, y: la => (la - la0) * ky, la: y => y / ky + la0, lo: x => x / kx + lo0 }; };
function length(line) { const f = frame(line); let m = 0; for (let i = 1; i < line.length; i++) m += Math.hypot(f.x(line[i][1]) - f.x(line[i - 1][1]), f.y(line[i][0]) - f.y(line[i - 1][0])); return m; }

// Dove sono lungo il percorso. Puro: riceve posizione e direzione, risponde con
// { on, off: metri dalla linea, done, left: metri fatti e da fare, to: verso da prendere per tornarci
//   (gradi dal nord), near: [lat, lon] del punto più vicino, i: vertice raggiunto, end: percorso finito }
const IN = 40, OUT = 65;               // si entra sotto i 40 m, si esce oltre i 65: niente andirivieni al limite
export class RouteFollower {
  constructor(line, { kind = 'loop' } = {}) { this.kind = kind; this.set(line); this.on = false; this.flips = 0; }
  set(line) {
    const f = this.f = frame(line), n = line.length; this.line = line; this.X = new Float64Array(n); this.Y = new Float64Array(n); this.cum = new Float64Array(n);
    for (let i = 0; i < n; i++) { this.X[i] = f.x(line[i][1]); this.Y[i] = f.y(line[i][0]); if (i) this.cum[i] = this.cum[i - 1] + Math.hypot(this.X[i] - this.X[i - 1], this.Y[i] - this.Y[i - 1]); }
    this.total = this.cum[n - 1]; this.done = 0; this.begun = false;
  }
  // punto più vicino fra i pezzi i0…i1; con la direzione nota si scartano i pezzi percorsi al contrario
  seek(x, y, i0, i1, hd) {
    let b = null; const { X, Y, cum } = this;
    for (let i = Math.max(0, i0); i < Math.min(i1, X.length - 1); i++) {
      const dx = X[i + 1] - X[i], dy = Y[i + 1] - Y[i], l2 = dx * dx + dy * dy; if (!l2) continue;
      const t = Math.max(0, Math.min(1, ((x - X[i]) * dx + (y - Y[i]) * dy) / l2)), px = X[i] + dx * t, py = Y[i] + dy * t, d = Math.hypot(px - x, py - y);
      let c = d; if (hd != null) { const a = Math.abs(((Math.atan2(dx, dy) / RAD - hd + 540) % 360) - 180); if (a > 100) c += 60; }
      if (!b || c < b.c) b = { c, d, i, at: cum[i] + Math.sqrt(l2) * t, px, py };
    }
    return b;
  }
  find(m) { let a = 0, b = this.cum.length - 1; while (a < b) { const k = (a + b) >> 1; if (this.cum[k] < m) a = k + 1; else b = k; } return a; }
  update(la, lo, heading = null) {
    const x = this.f.x(lo), y = this.f.y(la); let b = null;
    // prima lì attorno (anche se la strada ripassa vicino a sé stessa), poi ovunque
    if (this.begun) b = this.seek(x, y, this.find(this.done - 80) - 1, this.find(this.done + 700) + 1, heading);
    if (!b || b.c > IN) { const g = this.seek(x, y, 0, this.X.length, heading); if (!b || (g.c < b.c - 15 && g.c < IN) || b.d > 400) b = g; }
    // una strada sola si può fare nei due sensi: se la si percorre al contrario si gira la linea
    if (this.kind === 'road' && b.d < IN && b.c > b.d && heading != null) { if (++this.flips >= 4) { this.flips = 0; this.set(this.line.slice().reverse()); return this.update(la, lo, heading); } } else this.flips = 0;
    this.on = b.d < (this.on ? OUT : IN);
    if (this.on) { this.begun = true; this.done = b.at; }
    const left = Math.max(0, this.total - this.done);
    return { on: this.on, begun: this.begun, off: b.d, done: this.done, left, to: (Math.atan2(b.px - x, b.py - y) / RAD + 360) % 360, near: [this.f.la(b.py), this.f.lo(b.px)], i: b.i, end: this.on && left < 60 && this.total > 500 };
  }
}

const xml = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
// GPX per il navigatore della moto (TomTom, Garmin…): traccia più un punto per ogni tappa
export function routeGPX(name, line, stops = []) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Piega" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>${xml(name)}</name></metadata>\n`
    + stops.map(s => `<wpt lat="${s.at[0].toFixed(6)}" lon="${s.at[1].toFixed(6)}"><name>${xml(s.name)}</name></wpt>\n`).join('')
    + `<trk><name>${xml(name)}</name><type>motorcycling</type><trkseg>\n${line.map(p => `<trkpt lat="${p[0].toFixed(6)}" lon="${p[1].toFixed(6)}"></trkpt>`).join('\n')}\n</trkseg></trk>\n</gpx>\n`;
}
