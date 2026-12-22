// Lettore dei riquadri di mappa vettoriali (formato MVT, schema OpenMapTiles) serviti da OpenFreeMap:
// dati OpenStreetMap, senza chiave e apribili dal browser. Modulo puro: lo usano il replay 3D (forma vera
// della strada) e scripts/strade.mjs (catalogo delle strade belle).
export const TILES = 'https://tiles.openfreemap.org/planet';
export const TILE_CREDIT = 'OpenFreeMap © OpenMapTiles, dati © OpenStreetMap';

const RAD = Math.PI / 180;
export const lonToX = (lon, z) => (lon + 180) / 360 * 2 ** z;
export const latToY = (lat, z) => { const r = lat * RAD; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
export const xToLon = (x, z) => x / 2 ** z * 360 - 180;
export const yToLat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) / RAD;

const td = new TextDecoder();

// bytes: Uint8Array già decompresso; only: elenco dei livelli che servono (gli altri si saltano).
// Restituisce { livello: { extent, feats: [{ type: 1 punti, 2 linee, 3 aree, p: proprietà, g: [[x, y, x, y…], …] }] } }
// con le coordinate intere del riquadro (0…extent, y verso il basso).
export function decodeTile(bytes, only = null) {
  const b = bytes, dv = new DataView(b.buffer, b.byteOffset, b.byteLength), out = {};
  let p = 0;
  const vi = () => { let r = 0, m = 1, c; do { c = b[p++]; r += (c & 127) * m; m *= 128; } while (c >= 128); return r; };
  const zz = n => (n % 2 ? -(n + 1) / 2 : n / 2);
  const skip = w => { if (w === 0) vi(); else if (w === 1) p += 8; else if (w === 2) { const n = vi(); p += n; } else if (w === 5) p += 4; else throw new Error('riquadro non leggibile'); };
  const str = () => { const n = vi(), s = td.decode(b.subarray(p, p + n)); p += n; return s; };
  while (p < b.length) {
    const k = vi();
    if (k !== 26) { skip(k & 7); continue; }            // 26 = campo 3 (livello), lunghezza + dati
    const len = vi(), end = p + len, start = p;
    // il nome può stare ovunque: prima si cerca, così un livello inutile si salta senza leggerlo
    let name = '';
    while (p < end && !name) { const q = vi(); if (q === 10) name = str(); else skip(q & 7); }
    if (only && !only.includes(name)) { p = end; continue; }
    p = start;
    const keys = [], vals = [], raw = [];
    let extent = 4096;
    while (p < end) {
      const q = vi();
      if (q === 18) { const n = vi(); raw.push(p, p + n); p += n; }
      else if (q === 26) keys.push(str());
      else if (q === 34) {
        const n = vi(), e = p + n; let v = null;
        while (p < e) {
          const t = vi();
          if (t === 10) v = str();
          else if (t === 21) { v = dv.getFloat32(p, true); p += 4; }
          else if (t === 25) { v = dv.getFloat64(p, true); p += 8; }
          else if (t === 48) v = zz(vi());
          else if (t === 56) v = !!vi();
          else v = vi();
        }
        vals.push(v);
      } else if (q === 40) extent = vi();
      else skip(q & 7);
    }
    const feats = [];
    for (let i = 0; i < raw.length; i += 2) {
      p = raw[i]; const e = raw[i + 1], f = { type: 0, p: {}, g: [] };
      while (p < e) {
        const q = vi();
        if (q === 18) { const n = vi(), s = p + n; while (p < s) { const a = vi(); f.p[keys[a]] = vals[vi()]; } }
        else if (q === 24) f.type = vi();
        else if (q === 34) {
          const n = vi(), s = p + n; let x = 0, y = 0, cur = null;
          while (p < s) {
            const c = vi(), id = c & 7, m = c >> 3;
            if (id === 7) { if (cur) cur.push(cur[0], cur[1]); continue; }
            for (let j = 0; j < m; j++) {
              x += zz(vi()); y += zz(vi());
              if (id === 1 && (f.type !== 1 || !cur)) f.g.push(cur = [x, y]); else cur.push(x, y);
            }
          }
        } else skip(q & 7);
      }
      feats.push(f);
    }
    out[name] = { extent, feats };
    p = end;
  }
  return out;
}

// Indirizzo dei riquadri: la versione dei dati cambia ogni settimana, si legge una volta per visita.
let urlQ = null;
export function tileUrl(fetcher = fetch) {
  return urlQ ||= fetcher(TILES).then(r => r.json()).then(j => j.tiles[0]).catch(e => { urlQ = null; throw e; });
}
const mem = new Map();
// Riquadro decodificato (gli ultimi 60 restano in memoria). null se il riquadro non c'è.
export function loadTile(z, x, y, only) {
  const k = `${z}/${x}/${y}/${only || ''}`;
  if (mem.has(k)) return mem.get(k);
  const q = tileUrl().then(u => fetch(u.replace('{z}', z).replace('{x}', x).replace('{y}', y)))
    .then(async r => { if (r.status === 404 || r.status === 204) return null; if (!r.ok) throw new Error('mappa ' + r.status); return decodeTile(new Uint8Array(await r.arrayBuffer()), only); });
  mem.set(k, q); q.catch(() => mem.delete(k));
  if (mem.size > 60) mem.delete(mem.keys().next().value);
  return q;
}
