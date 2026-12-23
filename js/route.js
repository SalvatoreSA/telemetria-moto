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
// La linea di un giro registrato: un punto ogni 6 m almeno, senza le soste
export function rideLine(samples) {
  const out = []; let f = null;
  for (const p of samples) { const l = out[out.length - 1]; if (l) { const d = Math.hypot((p.la - l[0]) * 111000, (p.lo - l[1]) * 111000 * (f ??= Math.cos(p.la * RAD))); if (d < 6) continue; } out.push([p.la, p.lo]); }
  return out;
}
export const clearRoute = () => idb.delMeta('route').catch(() => {});

const frame = line => { const la0 = line[0][0], lo0 = line[0][1], kx = 111320 * Math.cos(la0 * RAD), ky = 110540; return { x: lo => (lo - lo0) * kx, y: la => (la - la0) * ky, la: y => y / ky + la0, lo: x => x / kx + lo0 }; };
function length(line) { const f = frame(line); let m = 0; for (let i = 1; i < line.length; i++) m += Math.hypot(f.x(line[i][1]) - f.x(line[i - 1][1]), f.y(line[i][0]) - f.y(line[i - 1][0])); return m; }

// Dove sono lungo il percorso. Puro: riceve posizione e direzione, risponde con
// { on, begun, off: metri dalla linea (o dalla partenza, se non è ancora cominciato), done, left: metri
//   fatti e da fare, to: verso da prendere per tornarci (gradi dal nord), near: [lat, lon] di quel punto,
//   i: vertice raggiunto, end: percorso finito, fresh: linea girata (si va nell'altro verso) }
const IN = 40, OUT = 65;               // si entra sotto i 40 m, si esce oltre i 65: niente andirivieni al limite
const DONE = 120;                      // metri da fare prima di poter dire «finito»: chi parte dall'altro capo è già all'ultimo punto
export class RouteFollower {
  constructor(line, { kind = 'loop' } = {}) { this.kind = kind; this.on = false; this.flips = 0; this.set(line); }
  set(line) {
    const f = this.f = frame(line), n = line.length; this.line = line; this.X = new Float64Array(n); this.Y = new Float64Array(n); this.cum = new Float64Array(n);
    for (let i = 0; i < n; i++) { this.X[i] = f.x(line[i][1]); this.Y[i] = f.y(line[i][0]); if (i) this.cum[i] = this.cum[i - 1] + Math.hypot(this.X[i] - this.X[i - 1], this.Y[i] - this.Y[i - 1]); }
    this.total = this.cum[n - 1]; this.done = 0; this.begun = false; this.from = Infinity;
  }
  // punto più vicino sul pezzo i, con la direzione nota i pezzi percorsi al contrario valgono 60 m in più
  at(x, y, i, hd) {
    const { X, Y, cum } = this, dx = X[i + 1] - X[i], dy = Y[i + 1] - Y[i], l2 = dx * dx + dy * dy; if (!l2) return null;
    const t = Math.max(0, Math.min(1, ((x - X[i]) * dx + (y - Y[i]) * dy) / l2)), px = X[i] + dx * t, py = Y[i] + dy * t, d = Math.hypot(px - x, py - y);
    const back = hd != null && Math.abs(((Math.atan2(dx, dy) / RAD - hd + 540) % 360) - 180) > 100;
    return { c: d + (back ? 60 : 0), d, i, at: cum[i] + Math.sqrt(l2) * t, px, py };
  }
  // il migliore fra i pezzi i0…i1; first: il primo passaggio buono (un anello parte e finisce nello stesso posto)
  seek(x, y, i0, i1, hd, first = false) {
    let b = null, stop = Infinity;
    for (let i = Math.max(0, i0); i < Math.min(i1, this.X.length - 1); i++) {
      if (this.cum[i] > stop) break;
      const p = this.at(x, y, i, hd); if (!p) continue;
      if (!b || p.c < b.c) { b = p; if (first && p.c < IN && stop === Infinity) stop = p.at + 200; }
    }
    return b;
  }
  find(m) { let a = 0, b = this.cum.length - 1; while (a < b) { const k = (a + b) >> 1; if (this.cum[k] < m) a = k + 1; else b = k; } return a; }
  update(la, lo, heading = null) {
    const x = this.f.x(lo), y = this.f.y(la), n = this.X.length - 1; let b = null, fresh = false;
    // prima lì attorno (anche se la strada ripassa vicino a sé stessa), poi ovunque
    if (this.begun) b = this.seek(x, y, this.find(this.done - 80) - 1, this.find(this.done + 700) + 1, heading);
    if (!b || b.c > IN) { const g = this.seek(x, y, 0, n, heading, !this.begun); if (!b || (g.c < b.c - 15 && g.c < IN) || b.d > 400) b = g; }
    // si va nell'altro verso: una strada sola si gira subito, un percorso lungo solo se si insiste
    if (b.d < IN && b.c > b.d && heading != null) { if (++this.flips >= (this.kind === 'road' ? 4 : 20)) { this.flips = 0; this.set(this.line.slice().reverse()); return { ...this.update(la, lo, heading), fresh: true }; } } else this.flips = 0;
    this.on = b.d < (this.on ? OUT : IN);
    if (this.on) { this.begun = true; this.done = b.at; this.from = Math.min(this.from, b.at); }
    // non ancora cominciato: si punta all'inizio (di una strada, al capo più vicino)
    let { px, py, d } = b;
    if (!this.begun && this.kind !== 'loop') for (const [k, i] of (this.kind === 'ride' ? [0] : [0, n]).entries()) { const e = Math.hypot(this.X[i] - x, this.Y[i] - y); if (!k || e < d) { px = this.X[i]; py = this.Y[i]; d = e; } }
    const left = Math.max(0, this.total - this.done);
    return { on: this.on, begun: this.begun, off: d, done: this.done, left, to: (Math.atan2(px - x, py - y) / RAD + 360) % 360, near: [this.f.la(py), this.f.lo(px)], i: b.i, end: this.on && left < 60 && this.done - this.from > DONE && this.total > 500, fresh };
  }
}

const xml = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
// GPX per il navigatore della moto (TomTom, Garmin…): traccia più un punto per ogni tappa
export function routeGPX(name, line, stops = []) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Piega" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>${xml(name)}</name></metadata>\n`
    + stops.map(s => `<wpt lat="${s.at[0].toFixed(6)}" lon="${s.at[1].toFixed(6)}"><name>${xml(s.name)}</name></wpt>\n`).join('')
    + `<trk><name>${xml(name)}</name><type>motorcycling</type><trkseg>\n${line.map(p => `<trkpt lat="${p[0].toFixed(6)}" lon="${p[1].toFixed(6)}"></trkpt>`).join('\n')}\n</trkseg></trk>\n</gpx>\n`;
}
