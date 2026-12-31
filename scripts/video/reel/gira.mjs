// Il reel: node scripts/video/reel/gira.mjs v|h [scena…]     gira le scene → <lavoro>/reel/<formato>/<scena>.mp4 (N=browser insieme, 24 al secondo, ES=esposizioni per fotogramma)
//          node scripts/video/reel/gira.mjs prova v|h scena:0.5 …   fotogrammi di prova → <lavoro>/reel/prove/
import { serve, LAVORO } from '../server.mjs'; import { HTML } from '../foto.mjs'; import { SCENE, tempi } from './copione.js'; import path from 'node:path'; import fs from 'node:fs'; import { spawn } from 'node:child_process'; import { createRequire } from 'node:module'; const { chromium } = createRequire(import.meta.url)('playwright');
const A = process.argv.slice(2), prova = A[0] === 'prova' && A.shift(), [f, ...solo] = A, ES = +process.env.ES || (3), N = +process.env.N || 3, FPS = 24, TT = tempi(), DIR = path.join(LAVORO, 'reel', prova ? 'prove' : f); fs.mkdirSync(DIR, { recursive: true });
const pag = HTML.replace('/palco/palco.js', '/palco/reel/palco.js').replace('</head>', '').replace('<link rel="stylesheet" href="palco/palco.css">', '<link rel="stylesheet" href="palco/palco.css"><link rel="stylesheet" href="palco/reel/palco.css">');
const s = await serve(), dove = q => { const [id, u] = q.split(':'), [a, b] = TT.scene[id]; return a + (b - a) * +(u ?? 0.6); };
async function apri() {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined }), p = await b.newPage({ viewport: f === 'v' ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 }, reducedMotion: 'reduce', locale: 'it-IT' });
  // le mappe nell'app hanno 12 s: qui, con più scene insieme e il disegno fatto dal processore, non bastano
  await p.addInitScript(() => { const st = window.setTimeout; window.setTimeout = (f, ms, ...a) => st(f, ms === 12000 ? 80000 : ms, ...a); });
  p.setDefaultTimeout(180000); p.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('ERR', m.text().slice(0, 900)); }); p.on('pageerror', e => console.log('ERR', e.message, (e.stack || '').split('\n')[1])); await p.route('**/reel.html*', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: pag })); await p.goto(`${s.url}/reel.html?f=${f}&n=${ES}`); await p.waitForFunction(() => window.pronto, null, { timeout: 60000 }); return { b, p };
}
const lavori = prova ? [...solo] : SCENE.map(x => x.id).filter(id => !solo.length || solo.includes(id)).sort((a, b) => (TT.scene[b][1] - TT.scene[b][0]) - (TT.scene[a][1] - TT.scene[a][0]));
const rifatte = new Set();      // una scena che non riesce si riprova una volta
await Promise.all(Array.from({ length: Math.min(N, lavori.length) }, async () => {
  while (lavori.length) {
    const q = lavori.shift(), { b, p } = await apri(), t0 = Date.now(); let ff; try {
      if (prova) { const T = dove(q); await p.evaluate(T => disegna(T), T); const t1 = Date.now(); await p.evaluate(T => disegna(T), T); const t2 = Date.now(); await p.screenshot({ path: path.join(DIR, `${f}-${q.replace(':', '-')}.jpg`), type: 'jpeg', quality: 90 }); console.log(q, `pronto in ${t1 - t0} ms, fotogramma ${t2 - t1} ms`); continue; }
      const i0 = Math.round(TT.scene[q][0] * FPS), i1 = Math.round(TT.scene[q][1] * FPS); ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709', path.join(DIR, q + '.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] }); const fine = new Promise((ok, no) => ff.on('close', c => (c ? no(new Error('ffmpeg ' + c)) : ok()))); fine.catch(() => {}); ff.stdin.on('error', () => {});
      for (let i = i0; i < i1; i++) { await p.evaluate(T => disegna(T), Math.max((i + 1e-4) / FPS, TT.scene[q][0] + 1e-4)); const im = await p.screenshot({ type: 'jpeg', quality: 96 }); if (!ff.stdin.write(im)) await new Promise(r => ff.stdin.once('drain', r)); } ff.stdin.end(); await fine; console.log(`${f} ${q}: ${i1 - i0} fotogrammi in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    } catch (e) { console.log(q, 'NO', e.message.split('\n').slice(0, 3).join(' ')); ff?.kill('SIGKILL'); if (!prova && !rifatte.has(q)) { rifatte.add(q); lavori.push(q); } else process.exitCode = 1; } finally { await b.close(); }
  }
})); s.close();
