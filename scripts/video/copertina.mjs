// La copertina del video (e l'immagine di quando si manda il link): il telefono sul manubrio con la domanda dell'apertura. node scripts/video/copertina.mjs [secondi] → <lavoro>/fuori/copertina.jpg, 1280×720
import { apri } from './foto.mjs'; import { LAVORO } from './server.mjs'; import path from 'node:path';
const T = +(process.argv[2] || 4.4), { p, chiudi } = await apri('h', { scala: 2 / 3 }); await p.evaluate(T => disegna(T), T);
await p.evaluate(() => { const L = [...document.querySelectorAll('.scn.sopra > *')].filter(e => e.offsetParent !== null || e.style.opacity); for (const e of L) e.style.opacity = 0; const t = L[0]; Object.assign(t.style, { opacity: 1, transform: 'none', left: '72px', top: '64px' }); t.style.setProperty('--ts', '158px'); });
await p.screenshot({ path: path.join(LAVORO, 'fuori/copertina.jpg'), type: 'jpeg', quality: 86 }); await chiudi(); console.log('copertina.jpg');
