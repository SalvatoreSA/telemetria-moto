// Strade belle: il catalogo statico (data/strade/, fatto da scripts/strade.mjs) e i conti che servono
// all'app: vicine a un punto, dentro la mappa, giro ad anello, strade percorse da un giro.
import { decodeLine } from './polyline.js';
import { dist, bearing, curves as curvesOf } from './track.js';
import { rideScore } from './score.js';
import { connect } from './roadnet.js';
import { $t } from './i18n.js';

const BASE = 'data/strade/';
export const CATALOG_V = 1;             // cambia quando si rifà il catalogo: i giri si ricontrollano
let idxQ = null;
// Indice: tutte le strade senza la linea, in ordine di bellezza (la prima è la più bella).
export function loadRoads() {
  return idxQ ||= fetch(BASE + 'indice.json').then(r => { if (!r.ok) throw new Error('strade ' + r.status); return r.json(); }).then(j => {
    const list = j.strade.map(a => ({ id: a[0], ref: a[1], pass: a[2], from: a[3], to: a[4], lat: a[5], lon: a[6], km: a[7], curves: a[8], hair: a[9], dkm: a[10], pts: a[11], lo: a[12], hi: a[13], up: a[14], down: a[15], box: [a[16], a[17], a[18], a[19]] }));
    return { list, byId: new Map(list.map(r => [r.id, r])), date: j.data };
  }).catch(e => { idxQ = null; throw e; });
}
const cells = new Map();
const cellOf = r => `${Math.floor(r.lat * 2)}_${Math.floor(r.lon * 2)}`;
function loadCell(k) {
  if (!cells.has(k)) { const q = fetch(BASE + k + '.json').then(r => { if (!r.ok) throw new Error('strade ' + r.status); return r.json(); }); cells.set(k, q); q.catch(() => cells.delete(k)); }
  return cells.get(k);
}
// Linea di una strada: [[lat, lon]…] (resta attaccata alla strada, si decodifica una volta sola).
export async function roadLine(r) { return r.line ||= decodeLine((await loadCell(cellOf(r)))[r.id] || ''); }
export const roadLines = list => Promise.all(list.map(r => roadLine(r).catch(() => null)));

// Nomi da mostrare: il passo se c'è, altrimenti da dove a dove.
export const roadName = r => r.pass || [r.from, r.to].filter(Boolean).join(' – ') || r.ref || $t('Strada senza nome');
export const roadSub = r => [r.ref, r.pass && [r.from, r.to].filter(Boolean).join(' – ')].filter(Boolean).join(' · ');

const hits = (b, c) => b[0] <= c[2] && b[2] >= c[0] && b[1] <= c[3] && b[3] >= c[1];
export const inBox = (list, box) => list.filter(r => hits(r.box, box));
// Distanza in km dal punto all'estremo più vicino (in linea d'aria): dal riquadro si sa solo circa,
// con la linea caricata è quella vera.
export function kmTo(r, lat, lon) {
  if (r.line?.length) { const a = r.line[0], b = r.line[r.line.length - 1]; return Math.min(dist(lat, lon, a[0], a[1]), dist(lat, lon, b[0], b[1])) / 1000; }
  return dist(lat, lon, r.lat, r.lon) / 1000;
}
// Le strade entro km dal punto. sort: 'best' bellezza, 'curves' curve al km, 'near' le più vicine
export function near(list, lat, lon, km, sort = 'best') {
  const out = []; for (const r of list) { const d = dist(lat, lon, r.lat, r.lon) / 1000; if (d <= km + r.km / 2) out.push({ r, d }); }
  if (sort === 'near') out.sort((a, b) => a.d - b.d); else if (sort === 'curves') out.sort((a, b) => b.r.curves / b.r.km - a.r.curves / a.r.km);
  else out.sort((a, b) => b.r.pts - a.r.pts || b.r.curves - a.r.curves);
  return out;
}

// ------------------------------------------------------------------ «Portami a curvare»: giro ad anello
// Mette in fila da una a quattro strade belle partendo e tornando al punto, restando attorno ai km
// chiesti. I collegamenti qui sono stime (linea d'aria × 1,55, la media vista sulle strade vere fra monti e
// pianura): i conti giusti li fa linkLoop con le strade.
export const LINK = 1.55;
export async function loops(list, lat, lon, km, { max = 3 } = {}) {
  const reach = km / 2 / LINK, cand = near(list, lat, lon, reach).slice(0, 60);
  await roadLines(cand.map(c => c.r));
  const N = cand.filter(c => c.r.line?.length > 1).map(c => {
    const a = c.r.line[0], b = c.r.line[c.r.line.length - 1];
    return { r: c.r, e: [a, b], w: c.r.km * (0.35 + c.r.pts / 100) };
  });
  const d = (p, q) => dist(p[0], p[1], q[0], q[1]) / 1000 * LINK, home = [lat, lon];
  // ricerca a fascio: si tengono i percorsi parziali con più strada bella per km di trasferimento
  let beam = [{ at: home, used: [], len: 0, val: 0 }]; const done = [];
  for (let step = 0; step < 4; step++) {
    const next = [];
    for (const s of beam) for (let i = 0; i < N.length; i++) {
      if (s.used.some(u => u.i === i || dist(N[u.i].r.lat, N[u.i].r.lon, N[i].r.lat, N[i].r.lon) < 1500)) continue;
      for (const rev of [0, 1]) {
        const A = N[i].e[rev], B = N[i].e[1 - rev], link = d(s.at, A), len = s.len + link + N[i].r.km, back = d(B, home);
        if (len + back > km * 1.12) continue;
        const t = { at: B, used: [...s.used, { i, rev, link }], len, val: s.val + N[i].w, back };
        next.push(t); if (len + back > km * 0.6) done.push(t);
      }
    }
    next.sort((a, b) => (b.val - b.len * 0.12) - (a.val - a.len * 0.12)); beam = next.slice(0, 80);
  }
  const tot = t => t.len + t.back, good = t => t.val / Math.max(tot(t), km * 0.85);
  done.sort((a, b) => good(b) - good(a));
  const out = [];
  for (const t of done) {
    const ids = new Set(t.used.map(u => u.i));
    if (out.some(o => { const n = o.used.filter(u => ids.has(u.i)).length; return n / Math.min(o.used.length, ids.size) > 0.5; })) continue;   // proposte diverse fra loro
    out.push(t); if (out.length >= max) break;
  }
  return out.map(t => ({ km: Math.round(tot(t)), good: Math.round(t.used.reduce((s, u) => s + N[u.i].r.km, 0)), curves: t.used.reduce((s, u) => s + N[u.i].r.curves, 0), stops: t.used.map(u => ({ r: N[u.i].r, rev: !!u.rev, link: u.link })), back: t.back }));
}
// Punti da dare al navigatore per una strada o un anello: partenza, uno o due punti in mezzo, arrivo.
export function roadPoints(r, rev = false, mid = 1) {
  const L = rev ? r.line.slice().reverse() : r.line, out = [L[0]];
  for (let k = 1; k <= mid; k++) out.push(L[Math.round((L.length - 1) * k / (mid + 1))]);
  return [...out, L[L.length - 1]];
}
const lineOf = s => (s.rev ? s.r.line.slice().reverse() : s.r.line);
const lenOf = L => { let m = 0; for (let i = 1; i < L.length; i++) m += dist(L[i - 1][0], L[i - 1][1], L[i][0], L[i][1]); return m; };
// Anello con i collegamenti sulla strada vera (js/roadnet.js; load carica un riquadro di mappa). Aggiunge
// a l: legs = [{ line, road: indice della tappa oppure null se è un collegamento, est: true se in linea
// d'aria }], km e ore di guida (stima: velocità tipiche per tipo di strada, soste escluse).
export async function linkLoop(l, home, load) {
  const L = l.stops.map(lineOf), pairs = [];
  let at = home; for (const s of L) { pairs.push([at, s[0]]); at = s[s.length - 1]; } pairs.push([at, home]);
  const got = await connect(pairs, load), legs = []; let m = 0, sec = 0;
  pairs.forEach(([a, b], i) => {
    const r = got[i]; if (r) { m += r.m; sec += r.s; legs.push({ line: r.line, road: null }); }
    else { const d = dist(a[0], a[1], b[0], b[1]) * LINK; m += d; sec += d / 13; legs.push({ line: [a, b], road: null, est: true }); }
    if (i < L.length) { const d = l.stops[i].r.km * 1000; m += d; sec += d / 12.5; legs.push({ line: L[i], road: i }); }
  });
  return Object.assign(l, { legs, km: Math.round(m / 1000), hours: sec / 3600, exact: legs.every(q => !q.est) });
}
export const loopLine = l => (l.legs ? l.legs.flatMap(q => q.line) : l.stops.flatMap(lineOf));
// Punti per il navigatore lungo tutto l'anello: ingresso, metà e uscita di ogni strada (al massimo 9), poi casa
export function loopPoints(l, home) {
  const per = l.stops.length > 3 ? 2 : 3, out = [];
  for (const s of l.stops) { const q = lineOf(s); out.push(q[0]); if (per === 3) out.push(q[q.length >> 1]); out.push(q[q.length - 1]); }
  return [...out.slice(0, 9), home];
}
export { lenOf };

// ------------------------------------------------------------------ navigatore
// Indirizzi universali: aprono l'app se c'è, altrimenti il sito. Nessuna informazione sul telefono.
const ll = p => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
export const NAVS = {
  google: { name: 'Google Maps', url: pts => { const m = pts.slice(0, -1); return `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${ll(pts[pts.length - 1])}${m.length ? '&waypoints=' + encodeURIComponent(m.slice(0, 9).map(ll).join('|')) : ''}`; } },
  apple: { name: $t('Mappe di Apple'), url: pts => `https://maps.apple.com/?dirflg=d&daddr=${pts.map(ll).join('+to:')}` },
  waze: { name: 'Waze', only1: true, url: pts => `https://waze.com/ul?navigate=yes&ll=${ll(pts[0])}` },
};

// ------------------------------------------------------------------ strade percorse da un giro
// Una strada del catalogo è «fatta» se la traccia ne copre almeno il 70% nello stesso verso, restando a meno di
// 45 m (andata e ritorno vale una volta). Contano le curve con la corda su quella strada: piega tipica e voto.
// → [{ r, dir, i0, i1: primo e ultimo campione lì sopra, cover, curves, lean, lean_max, score }]
export async function roadsOf(samples, list) {
  if (samples.length < 50) return [];
  let b = [90, 180, -90, -180]; for (const p of samples) { if (p.la < b[0]) b[0] = p.la; if (p.lo < b[1]) b[1] = p.lo; if (p.la > b[2]) b[2] = p.la; if (p.lo > b[3]) b[3] = p.lo; }
  const cand = inBox(list, b).filter(r => { const w = Math.min(r.box[2], b[2]) - Math.max(r.box[0], b[0]), h = Math.min(r.box[3], b[3]) - Math.max(r.box[1], b[1]); return w >= (r.box[2] - r.box[0]) * 0.5 && h >= (r.box[3] - r.box[1]) * 0.5; });
  if (!cand.length) return [];
  await roadLines(cand);
  const kx = 111320 * Math.cos(b[0] * Math.PI / 180), ky = 111320, C = 60, g = new Map(), key = (x, y) => Math.floor(x / C) * 1e6 + Math.floor(y / C);
  samples.forEach((p, i) => { const k = key((p.lo - b[1]) * kx, (p.la - b[0]) * ky); let a = g.get(k); if (!a) g.set(k, a = []); a.push(i); });
  const cv = curvesOf(samples), sc = rideScore(samples, cv), out = [];
  for (const r of cand) {
    if (!r.line?.length) continue;
    // un punto ogni 40 m della strada, e per ognuno il campione più vicino
    const Q = []; for (let i = 1; i < r.line.length; i++) { const [a, c] = [r.line[i - 1], r.line[i]], L = dist(a[0], a[1], c[0], c[1]), m = Math.max(1, Math.round(L / 40)); for (let j = 0; j < m; j++) Q.push([a[0] + (c[0] - a[0]) * j / m, a[1] + (c[1] - a[1]) * j / m, bearing(a[0], a[1], c[0], c[1])]); }
    const on = new Set(); let F = 0, B = 0;
    for (const q of Q) {
      const x = (q[1] - b[1]) * kx, y = (q[0] - b[0]) * ky; let f = false, k = false;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of g.get(key(x + i * C, y + j * C)) || []) {
        if (Math.hypot((samples[s].lo - b[1]) * kx - x, (samples[s].la - b[0]) * ky - y) > 45) continue;
        on.add(s); if (f && k) continue;
        const u = samples[Math.max(0, s - 5)], v = samples[Math.min(samples.length - 1, s + 5)]; if (dist(u.la, u.lo, v.la, v.lo) <= 5) continue;
        const h = Math.abs(((bearing(u.la, u.lo, v.la, v.lo) - q[2] + 540) % 360) - 180); if (h < 60) f = true; else if (h > 120) k = true;
      }
      F += f; B += k;
    }
    if (Math.max(F, B) < Q.length * 0.7) continue;
    let i0 = Infinity, i1 = 0; for (const i of on) { if (i < i0) i0 = i; if (i > i1) i1 = i; }
    const mine = cv.map((c, k) => ({ c, s: sc.list[k] })).filter(x => on.has(x.c.apex)), L = mine.map(x => x.c.lean).sort((p, q) => p - q), V = mine.filter(x => x.s).map(x => x.s.score);
    out.push({ r, dir: F >= B ? 1 : -1, i0, i1, cover: Math.max(F, B) / Q.length, curves: mine.length, lean: L.length ? Math.round(L[L.length >> 1] * 10) / 10 : 0, lean_max: L.length ? Math.round(L[L.length - 1] * 10) / 10 : 0, score: V.length >= 3 ? Math.round(V.reduce((p, q) => p + q, 0) / V.length * 10) / 10 : null });
  }
  return out;
}
