// Gira il video: node scripts/video/gira.mjs h|v [scene…] → <lavoro>/parti/<formato>/<scena>.mp4, una per scena, tre browser insieme (N=3, FPS=30)
import { apri } from './foto.mjs'; import { LAVORO } from './server.mjs'; import { spawn } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path';
const [f, ...solo] = process.argv.slice(2), FPS = +process.env.FPS || 30, N = +process.env.N || 3, OUT = path.join(LAVORO, 'parti', f), D = path.join(LAVORO, 'durate.json'); fs.mkdirSync(OUT, { recursive: true });
const { tempi, SCENE } = await import('./copione.js'), TT = tempi(fs.existsSync(D) ? JSON.parse(fs.readFileSync(D)) : {});
// il casco e il cruscotto si dividono il telefono: stanno nello stesso lavoro
const lavori = []; for (const s of SCENE) { if (solo.length && !solo.includes(s.id)) continue; if (s.id === 'cruscotto' && lavori.at(-1)?.ids.includes('casco')) lavori.at(-1).ids.push('cruscotto'); else lavori.push({ ids: [s.id] }); }
const peso = { cruscotto: 0.4, fantasma: 0.5, voto: 0.4, coach: 0.35, strade: 0.4, anello: 0.4, gruppo: 0.6, altre: 0.35 }; for (const l of lavori) l.w = l.ids.reduce((a, id) => a + (TT.scene[id][1] - TT.scene[id][0]) * (peso[id] || 1), 0); lavori.sort((a, b) => b.w - a.w);
const t0 = Date.now(); let fatti = 0;
async function lavoratore(k) {
  const { p, chiudi } = await apri(f);
  while (lavori.length) for (const id of lavori.shift().ids) {
    const a = Math.round(TT.scene[id][0] * FPS), b = Math.round(TT.scene[id][1] * FPS), file = path.join(OUT, id + '.mp4'), t = Date.now();
    const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '11', '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709', file], { stdio: ['pipe', 'inherit', 'inherit'] }), fine = new Promise((ok, no) => ff.on('close', c => (c ? no(new Error('ffmpeg ' + c)) : ok())));
    for (let i = a; i < b; i++) { await p.evaluate(T => disegna(T), (i + 1e-4) / FPS); const im = await p.screenshot({ type: 'jpeg', quality: 97 }); if (!ff.stdin.write(im)) await new Promise(r => ff.stdin.once('drain', r)); }
    ff.stdin.end(); await fine; fatti += b - a; console.log(`${f} ${id}: ${b - a} fotogrammi, ${((Date.now() - t) / (b - a)).toFixed(0)} ms l'uno (${k})`);
  }
  await chiudi();
}
await Promise.all(Array.from({ length: Math.min(N, lavori.length) }, (_, k) => lavoratore(k))); console.log(`${f}: ${fatti} fotogrammi in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
