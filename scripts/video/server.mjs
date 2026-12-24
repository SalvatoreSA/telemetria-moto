// Sito locale del banco di ripresa: i file dell'app, più /palco/ (questa cartella; i tempi stanno nella cartella di lavoro), /pagine/ (schermate dell'app) e
// /scene/ (fotogrammi delle riprese vere). La cartella di lavoro è fuori dal progetto: LAVORO=… o piega-video fra i file temporanei.
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), APP = path.join(HERE, '../..'); export const LAVORO = process.env.LAVORO || path.join(os.tmpdir(), 'piega-video'); fs.mkdirSync(LAVORO, { recursive: true });
const TYPE = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4' };
export const serve = (port = 0) => new Promise(ok => {
  const s = http.createServer((q, r) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'), f = /^\/palco\/\w+\.json$/.test(u) ? path.join(LAVORO, u.slice(7)) : u.startsWith('/palco/') ? path.join(HERE, u.slice(7)) : /^\/(scene|pagine)\//.test(u) ? path.join(LAVORO, u) : path.join(APP, u);
    fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': TYPE[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(b); } });
  }).listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() }));
});
