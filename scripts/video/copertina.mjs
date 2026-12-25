// La copertina del video (e l'immagine di quando si manda il link): un fotogramma nitido dell'apertura, col telefono sul manubrio. node scripts/video/copertina.mjs [secondi] → <lavoro>/fuori/copertina.jpg, 1280×720
import { apri } from './foto.mjs'; import { LAVORO } from './server.mjs'; import path from 'node:path';
const { p, chiudi } = await apri('h', { scala: 2 / 3 }); await p.evaluate(T => disegna(T), +(process.argv[2] || 4.4)); await p.evaluate(() => document.querySelectorAll('.crd').forEach(e => { e.style.display = 'none'; }));
await p.screenshot({ path: path.join(LAVORO, 'fuori/copertina.jpg'), type: 'jpeg', quality: 86 }); await chiudi(); console.log('copertina.jpg');
