// Registrazione diagnostica: i dati grezzi di GPS e sensori di movimento, salvati durante il giro
// solo se l'opzione è attiva. Servono per ripassare un giro vero nel simulatore
// (node test/replay.mjs file) e migliorare piega e rilevamento caduta su dati reali.
//
// Formato (v1). Una riga per evento, nell'ordine in cui sono arrivati; tempi in ms da quando è
// partita la registrazione diagnostica (orologio di performance.now, lo stesso del registratore):
//   [0, t, ax, ay, az, lx, ly, lz, rb, rg, ra]   sensori di movimento: accelerazione con gravità,
//                                                senza gravità (null se manca), rotazione in °/s
//   [1, t, lat, lon, acc, speed, heading, alt]   posizione GPS (null dove manca)
//   [2, t, l, s, gx, gy]                         campione del cruscotto (per verificare il ripasso)
//   [3, t, tipo, dati]                           evento: visibilità, errore GPS, allarme…
import { idb } from './idb.js';

export const DIAG_VERSION = 1;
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
  }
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
  }
  fix(p, now) {
    const c = p.coords;
    this.push([1, this.t(now), r(c.latitude, 1e7), r(c.longitude, 1e7), r(c.accuracy, 10), r(c.speed, 100), r(c.heading, 10), r(c.altitude, 10)]);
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

export async function startDiag(info) {
  const d = new DiagLog(info);
  // si tengono solo le ultime registrazioni: i dati grezzi occupano qualche MB all'ora
  try {
    const all = (await idb.allDiagMeta()).sort((a, b) => b.startedAt - a.startedAt);
    for (const m of all.slice(KEEP - 1)) await idb.delDiag(m.id);
  } catch {}
  await d.flush();
  return d;
}

export async function listDiag() {
  try { return (await idb.allDiagMeta()).sort((a, b) => b.startedAt - a.startedAt); } catch { return []; }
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
