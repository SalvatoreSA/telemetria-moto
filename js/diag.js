// Registrazione diagnostica: i dati grezzi di GPS e sensori di movimento, salvati durante il giro
// solo se l'opzione è attiva. Servono per ripassare un giro vero nel simulatore
// (node test/replay.mjs file) e migliorare piega e rilevamento caduta su dati reali.
//
// Formato (v1). Una riga per evento, nell'ordine in cui sono arrivati; tempi in ms da quando è
// partita la registrazione diagnostica (orologio di performance.now, lo stesso del registratore):
//   [0, t, ax, ay, az, lx, ly, lz, rb, rg, ra, iv]   sensori di movimento: accelerazione con gravità,
//                                                senza gravità (null se manca), rotazione in °/s,
//                                                intervallo dichiarato dal browser in ms (v2, solo
//                                                nella prima riga e quando cambia)
//   [1, t, lat, lon, acc, speed, heading, alt, tf]   posizione GPS (null dove manca); tf (v2) = istante
//                                                della misura secondo il browser, stesso orologio di t
//   [2, t, l, s, gx, gy]                         campione del cruscotto (per verificare il ripasso)
//   [3, t, tipo, dati]                           evento: visibilità, errore GPS, allarme…
//                                                ogni minuto 'perf': consumi (vedi DiagLog.perfTick)
import { idb } from './idb.js';

export const DIAG_VERSION = 2;
const KEEP = 6;   // registrazioni tenute sul telefono (le più vecchie si cancellano)
const r = (x, k) => (x == null || !isFinite(x) ? null : Math.round(x * k) / k);

export class DiagLog {
  constructor(info = {}) {
    this.id = info.id || (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()));
    this.p0 = performance.now();
    // p0: l'orologio dei sensori all'avvio (il ripasso riparte dallo stesso istante); la
    // calibrazione è copiata, perché il registratore aggiorna la sua durante il giro
    this.meta = { v: DIAG_VERSION, startedAt: Date.now(), p0: r(this.p0, 100), rows: 0, bytes: 0, ...info,
      id: this.id, cal: info.cal ? JSON.parse(JSON.stringify(info.cal)) : null };
    this.rows = []; this.seq = 0; this.count = [0, 0, 0, 0];
    this.perf = {}; this.perfT = performance.now(); this.long = [0, 0]; this.res = 0;
  }
  // tempo speso in una parte dell'app (sensori, GPS, cruscotto, invii…): numero di volte e ms
  cost(k, ms, bytes) { const p = this.perf[k] || (this.perf[k] = [0, 0, 0]); p[0]++; p[1] += ms; if (bytes) p[2] += bytes; }
  // Consumi, una volta al minuto: per capire dopo il giro cosa pesa sulla batteria.
  //   cpu: { parte: [volte, ms, byte] } · long: compiti lunghi del browser [numero, ms]
  //   net: richieste di rete nel minuto [numero, KB] · bat: livello (0-1) e in carica, dove il
  //   browser lo dice (Chrome sì, Safari no) · mem: MB usati (solo Chrome) · vis: pagina visibile
  perfTick(extra) {
    const now = performance.now(), cpu = {};
    for (const [k, [n, ms, b]] of Object.entries(this.perf)) cpu[k] = b ? [n, r(ms, 10), b] : [n, r(ms, 10)];
    let net = null;
    try {
      const all = performance.getEntriesByType('resource');
      const fresh = all.slice(this.res); this.res = all.length;
      if (all.length > 200) { performance.clearResourceTimings(); this.res = 0; }
      net = [fresh.length, r(fresh.reduce((s, e) => s + (e.transferSize || 0), 0) / 1024, 10)];
    } catch {}
    const m = performance.memory;
    this.event('perf', { s: r((now - this.perfT) / 1000, 10), cpu, long: [this.long[0], r(this.long[1], 1)], net,
      bat: battery.level != null ? [battery.level, battery.charging] : null, mem: m ? r(m.usedJSHeapSize / 1048576, 10) : null,
      vis: typeof document !== 'undefined' ? document.visibilityState : null, ...extra });
    this.perf = {}; this.perfT = now; this.long = [0, 0];
  }
  // misura i compiti lunghi del browser (dove si può) e scrive i consumi ogni minuto
  startPerf() {
    try {
      this._po = new PerformanceObserver(l => { for (const e of l.getEntries()) { this.long[0]++; this.long[1] += e.duration; } });
      this._po.observe({ type: 'longtask', buffered: false });
    } catch {}
    this._pt = setInterval(() => this.perfTick(), 60000);
  }
  stopPerf() { try { this._po?.disconnect(); } catch {} clearInterval(this._pt); this.perfTick({ end: true }); }
  t(now = performance.now()) { return r(now - this.p0, 100); }
  push(row) { this.rows.push(row); this.count[row[0]]++; }
  motion(e, now) {
    const a = e.accelerationIncludingGravity, l = e.acceleration, w = e.rotationRate;
    if (!a || a.x == null) return;
    const hasL = l && l.x != null, hasW = w && w.alpha != null;
    // precisione alta: con valori arrotondati di più il ripasso a volte prende una decisione
    // (per esempio quando impara un verso) un campione prima o dopo dell'originale
    this.push([0, this.t(now), r(a.x, 1e4), r(a.y, 1e4), r(a.z, 1e4),
      hasL ? r(l.x, 1e4) : null, hasL ? r(l.y, 1e4) : null, hasL ? r(l.z, 1e4) : null,
      hasW ? r(w.beta, 1e3) : null, hasW ? r(w.gamma, 1e3) : null, hasW ? r(w.alpha, 1e3) : null]);
    if (isFinite(e.interval) && e.interval !== this.iv) { this.iv = e.interval; this.rows[this.rows.length - 1].push(r(e.interval, 100)); }
  }
  fix(p, now) {
    const c = p.coords;
    const tf = isFinite(p.timestamp) && typeof performance.timeOrigin === 'number' ? r(p.timestamp - performance.timeOrigin - this.p0, 100) : null;
    this.push([1, this.t(now), r(c.latitude, 1e7), r(c.longitude, 1e7), r(c.accuracy, 10), r(c.speed, 100), r(c.heading, 10), r(c.altitude, 10), tf]);
  }
  sample(s, now) { this.push([2, this.t(now), r(s.l, 10), r(s.s, 10), r(s.gx, 100), r(s.gy, 100)]); }
  event(kind, data) { this.push([3, this.t(), kind, data ?? null]); }
  // righe raccolte dall'ultimo salvataggio (e le si toglie dalla memoria)
  take() { const rows = this.rows; this.rows = []; return rows; }

  // salvataggio sul telefono a blocchi, durante il giro
  async flush(extra) {
    const rows = this.take();
    if (rows.length) {
      const json = JSON.stringify(rows);
      this.meta.bytes += json.length; this.meta.rows += rows.length;
      try { await idb.putDiag({ id: this.id, seq: this.seq++, rows }); } catch { this.rows = rows.concat(this.rows); }
    }
    Object.assign(this.meta, extra || {}, { durationMs: Math.round(performance.now() - this.p0), counts: this.count });
    try { await idb.putDiagMeta(this.meta); } catch {}
  }
}

// livello della batteria, dove il browser lo dà (Chrome, Android); su iPhone resta vuoto
const battery = { level: null, charging: null };
try {
  navigator.getBattery?.().then(b => {
    const up = () => { battery.level = b.level; battery.charging = b.charging; };
    up(); b.addEventListener('levelchange', up); b.addEventListener('chargingchange', up);
  }).catch(() => {});
} catch {}

export async function startDiag(info) {
  const d = new DiagLog(info);
  d.meta.device = { screen: [screen.width, screen.height, devicePixelRatio], cores: navigator.hardwareConcurrency || null };
  // si tengono solo le ultime registrazioni: i dati grezzi occupano qualche MB all'ora
  try {
    const all = (await idb.allDiagMeta()).sort((a, b) => b.startedAt - a.startedAt);
    for (const m of all.slice(KEEP - 1)) await idb.delDiag(m.id);
  } catch {}
  await d.flush();
  return d;
}

// owner: solo quelle di chi sta usando l'app (dentro c'è tutta la strada fatta); quelle vecchie non dicono di chi sono
export async function listDiag(owner) {
  try { return (await idb.allDiagMeta()).filter(m => !owner || !m.owner || m.owner === owner).sort((a, b) => b.startedAt - a.startedAt); } catch { return []; }
}
export const deleteDiag = id => idb.delDiag(id);
// collega le registrazioni diagnostiche al giro salvato (anche quelle di una registrazione ripresa)
export async function linkDiag(rideT0, rideId, title) {
  for (const m of await listDiag()) if (m.rideT0 === rideT0) await idb.putDiagMeta({ ...m, rideId, title });
}

// File completo (JSON, compresso con gzip dove il browser lo permette). Costruito a pezzi:
// un giro lungo pesa decine di MB prima della compressione.
export async function diagBlob(id) {
  const meta = (await idb.allDiagMeta()).find(m => m.id === id);
  if (!meta) throw new Error('Registrazione non trovata');
  const chunks = await idb.diagChunks(id);
  const parts = [`{"format":"piega-diag","meta":${JSON.stringify(meta)},"chunks":[`];
  chunks.forEach((c, i) => parts.push((i ? ',' : '') + JSON.stringify(c.rows)));
  parts.push(']}');
  const raw = new Blob(parts, { type: 'application/json' });
  if (typeof CompressionStream === 'undefined') return { blob: raw, gz: false, meta };
  const blob = await new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  return { blob, gz: true, meta };
}
export function diagName(meta, gz) {
  const d = new Date(meta.startedAt), p = n => String(n).padStart(2, '0');
  return `piega-diag-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json${gz ? '.gz' : ''}`;
}
// in base64 a pezzi indipendenti (ognuno si decodifica da solo e i byte si rimettono in fila)
export async function blobToBase64Parts(blob, size = 768 * 1024) {
  const out = [];
  for (let o = 0; o < blob.size; o += size) {
    const buf = new Uint8Array(await blob.slice(o, o + size).arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    out.push(btoa(s));
  }
  return out;
}
