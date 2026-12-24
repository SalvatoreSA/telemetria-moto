// Foto lungo il giro. Sul telefono si rimpiccioliscono (1600 px) e si riscrivono in JPEG: nel file non resta
// niente dei dati nascosti dello scatto (modello del telefono, posizione). Prima però se ne leggono l'ora e,
// se c'è, il punto: servono a mettere la foto dove è stata scattata lungo il giro.
import { dist } from './track.js';
import { $t } from './i18n.js';

const MAX = 1600, BYTES = 1.4e6;
export const PHOTO_MAX = 12;             // per giro (lo controlla anche il database)

// Ora e posizione scritte nel JPEG (Exif): { at: ms, la, lo }, null dove mancano.
export async function shotInfo(file) {
  const out = { at: null, la: null, lo: null };
  try {
    const v = new DataView(await file.slice(0, 262144).arrayBuffer());
    if (v.byteLength < 12 || v.getUint16(0) !== 0xffd8) return out;
    for (let p = 2; p + 10 < v.byteLength;) {
      const mk = v.getUint16(p), len = v.getUint16(p + 2);
      if ((mk & 0xff00) !== 0xff00 || mk === 0xffda) break;
      if (mk === 0xffe1 && v.getUint32(p + 4) === 0x45786966) { exif(v, p + 10, out); break; }
      p += 2 + len;
    }
  } catch { /* dati rovinati o tagliati: come se non ci fossero */ }
  return out;
}
function exif(v, base, out) {
  const le = v.getUint16(base) === 0x4949, u16 = o => v.getUint16(base + o, le), u32 = o => v.getUint32(base + o, le);
  const dir = o => { const m = new Map(), n = u16(o); for (let i = 0; i < Math.min(n, 200); i++) { const e = o + 2 + i * 12; m.set(u16(e), { type: u16(e + 2), n: u32(e + 4), at: e + 8 }); } return m; };
  const str = e => { if (!e) return ''; const o = e.n > 4 ? u32(e.at) : e.at; let s = ''; for (let i = 0; i < Math.min(e.n, 40); i++) { const c = v.getUint8(base + o + i); if (!c) break; s += String.fromCharCode(c); } return s; };
  const rat = e => { if (!e || e.n < 3) return null; const o = u32(e.at), f = i => u32(o + i * 8) / (u32(o + i * 8 + 4) || 1); return f(0) + f(1) / 60 + f(2) / 3600; };
  const d0 = dir(u32(4)), ex = d0.get(0x8769), gps = d0.get(0x8825);
  if (ex) {
    const d = dir(u32(ex.at)), m = str(d.get(0x9003) || d.get(0x9004)).match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/), z = str(d.get(0x9011) || d.get(0x9010));
    // senza fuso scritto vale quello del telefono che la carica
    if (m) { const [, Y, M, D, h, mi, s] = m; out.at = /^[+-]\d\d:\d\d$/.test(z) ? Date.parse(`${Y}-${M}-${D}T${h}:${mi}:${s}${z}`) : new Date(+Y, M - 1, +D, +h, +mi, +s).getTime(); if (!isFinite(out.at)) out.at = null; }
  }
  if (gps) {
    const g = dir(u32(gps.at)), la = rat(g.get(2)), lo = rat(g.get(4));
    if (la != null && lo != null && (la || lo) && la <= 90 && lo <= 180) { out.la = str(g.get(1)).startsWith('S') ? -la : la; out.lo = str(g.get(3)).startsWith('W') ? -lo : lo; }
  }
}
// Campione del giro in cui è stata scattata: conta l'ora (due minuti di margine), poi la posizione (entro 250 m).
export function placeShot(info, samples, t0) {
  const n = samples.length; if (!n) return null;
  if (info.at != null) {
    const t = info.at - t0;
    if (t > -120000 && t < samples[n - 1].t + 120000) { let a = 0, b = n - 1; while (a < b) { const m = (a + b) >> 1; if (samples[m].t < t) a = m + 1; else b = m; } return a; }
  }
  if (info.la != null) {
    let bi = -1, bd = 250; for (let i = 0; i < n; i += 5) { const d = dist(info.la, info.lo, samples[i].la, samples[i].lo); if (d < bd) { bd = d; bi = i; } }
    if (bi >= 0) return bi;
  }
  return null;
}
const load = file => new Promise((ok, ko) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => { URL.revokeObjectURL(u); ok(im); }; im.onerror = () => { URL.revokeObjectURL(u); ko(new Error($t('Questa immagine non si apre.'))); }; im.src = u; });
// → { blob, w, h }
export async function shrink(file) {
  const im = await (self.createImageBitmap ? createImageBitmap(file).catch(() => load(file)) : load(file)), W = im.naturalWidth || im.width, H = im.naturalHeight || im.height;
  if (!W || !H) throw new Error($t('Questa immagine non si apre.'));
  for (let max = MAX, q = 0.84; ; ) {
    const k = Math.min(1, max / Math.max(W, H)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q)); if (!blob) throw new Error($t('Questa immagine non si apre.'));
    if (blob.size <= BYTES || max < 700) { im.close?.(); return { blob, w: c.width, h: c.height }; }
    if (q > 0.7) q -= 0.08; else max *= 0.8;
  }
}
