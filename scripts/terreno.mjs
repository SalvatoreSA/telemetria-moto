// Quote dai riquadri "terrarium" (PNG a 8 bit): lettore PNG minimo, solo per gli script.
import { inflateSync } from 'node:zlib';
export function pngTerrain(buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < buf.length) {
    const n = buf.readUInt32BE(p), t = buf.toString('latin1', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + n);
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; if (d[8] !== 8 || d[12]) throw new Error('PNG non previsto'); }
    else if (t === 'IDAT') idat.push(d); else if (t === 'IEND') break;
    p += 12 + n;
  }
  const bpp = ct === 6 ? 4 : 3, raw = inflateSync(Buffer.concat(idat)), st = w * bpp, o = Buffer.alloc(st * h);
  for (let y = 0, q = 0; y < h; y++) {
    const f = raw[q++];
    for (let x = 0; x < st; x++, q++) {
      const a = x >= bpp ? o[y * st + x - bpp] : 0, b = y ? o[(y - 1) * st + x] : 0, c = x >= bpp && y ? o[(y - 1) * st + x - bpp] : 0;
      let v = raw[q];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const e = a + b - c, pa = Math.abs(e - a), pb = Math.abs(e - b), pc = Math.abs(e - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      o[y * st + x] = v & 255;
    }
  }
  const el = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) el[i] = o[i * bpp] * 256 + o[i * bpp + 1] + o[i * bpp + 2] / 256 - 32768;
  return { w, h, el };
}
