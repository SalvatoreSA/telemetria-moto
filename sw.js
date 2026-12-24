// Piega service worker: funziona senza rete e riceve le notifiche push.
const CACHE = 'piega-v47';
// tile delle mappe: cache a parte, che resta fra una versione e l'altra. 'piega-tiles' (vecchia) conteneva le tile CARTO
// con la filigrana "API KEY REQUIRED" e viene buttata all'aggiornamento.
const TILES = 'piega-tiles-2';
// Catalogo delle strade belle (data/strade/, 3 MB in 204 file): si tiene quello che si apre, e resta anche dopo un
// aggiornamento dell'app. Se si rifà il catalogo (scripts/strade.mjs) cambia questo nome.
const ROADS = 'piega-strade-1';
// Three.js (vendor/three.module.min.js, 700 kB) non è qui: si scarica al primo replay 3D e poi resta
// in cache come gli altri file del sito.
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'vendor/fonts/archivo.woff2',
  'vendor/leaflet.css', 'vendor/leaflet.js', 'vendor/supabase.js', 'vendor/keepawake.mp4',
  'js/api.js', 'js/app.js', 'js/avvio.js', 'js/awake.js', 'js/bike3d.js', 'js/bikes.js', 'js/body.js', 'js/charts.js', 'js/coach-say.js', 'js/coach.js', 'js/cockpit.js',
  'js/config.js', 'js/diag.js', 'js/garage.js', 'js/ghost.js', 'js/i18n.js', 'js/idb.js', 'js/ink3d.js', 'js/main.js', 'js/map.js', 'js/mvt.js', 'js/path3d.js', 'js/phases.js',
  'js/photos.js', 'js/places.js', 'js/polyline.js', 'js/radio.js', 'js/recap.js', 'js/recorder.js', 'js/replay3d.js',
  'js/rider3d.js', 'js/roadfit.js', 'js/roadnet.js', 'js/roads.js', 'js/route.js', 'js/score.js', 'js/sketch.js', 'js/terrain.js', 'js/theme.js',
  'js/track.js', 'js/tyre.js', 'js/ui.js', 'js/voice-gate.js', 'js/voice.js', 'js/weather.js', 'js/world3d.js',
  'js/views/admin.js', 'js/views/coach.js', 'js/views/diary.js', 'js/views/explore.js', 'js/views/garage.js', 'js/views/groups.js',
  'js/views/home.js', 'js/views/misc.js', 'js/views/record.js', 'js/views/ride-sheets.js', 'js/views/ride.js',
  'js/views/rides.js', 'js/views/road.js', 'js/views/settings.js', 'js/views/start.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
];

// I file dell'app arrivano tutti insieme con una versione nuova (CACHE): presi dalla rete senza la
// cache HTTP, così non si mescolano file vecchi e nuovi.
// I dizionari (js/lang/) no: ognuno ne usa uno, o nessuno. Quello che era nella copia di prima si prende nuovo insieme al resto, così anche
// senza rete la lingua resta quella e non mancano le frasi della versione nuova.
const DICT = /\/js\/lang\/(en|de|fr|es)\.js$/;
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const had = new Set(); for (const k of await caches.keys()) if (/^piega-v\d/.test(k)) for (const r of await (await caches.open(k)).keys()) if (DICT.test(new URL(r.url).pathname)) had.add(r.url);
    await (await caches.open(CACHE)).addAll([...SHELL, ...had].map(u => new Request(u, { cache: 'reload' }))); await self.skipWaiting();
  })());
});
const SHELL_URLS = new Set(SHELL.map(u => new URL(u, self.registration.scope).href));
self.addEventListener('activate', e => {
  // le mappe e le strade già scaricate restano anche dopo un aggiornamento dell'app
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => ![CACHE, TILES, ROADS].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// File dell'app: dalla copia salvata, subito (l'app si apre senza aspettare la rete). La versione
// nuova la porta questo stesso file quando cambia CACHE: si installa in sottofondo e la pagina si
// ricarica da sola appena può (mai durante un giro). Altri file del sito: prima la rete, ma se
// dopo 3,5 s non risponde (campo debole in montagna) la copia salvata.
// Tile delle mappe: la copia salvata se ha meno di 7 giorni (come chiede OpenStreetMap), altrimenti
// la rete; senza rete va bene anche una copia più vecchia. Se ne tengono al massimo MAX_TILES. Vale per la mappa
// disegnata (OpenStreetMap), per quella a linee del replay 3D (OpenFreeMap) e per il rilievo (Mapterhorn, AWS).
const MAX_TILES = 1500, TILE_AGE = 7 * 864e5;
let puts = 0;
async function trimTiles(c) {
  const keys = await c.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_TILES))) await c.delete(k);
}
async function tile(req) {
  const c = await caches.open(TILES);
  const hit = await c.match(req);
  const t = hit ? +hit.headers.get('x-piega-t') : 0;
  if (hit && Date.now() - t < TILE_AGE) return hit;
  try {
    const r = await fetch(req);
    if (r.ok && r.type === 'cors') {
      const body = await r.clone().blob();
      await c.put(req, new Response(body, { headers: { 'content-type': r.headers.get('content-type') || 'image/png', 'x-piega-t': String(Date.now()) } }));
      if (++puts % 100 === 0) trimTiles(c).catch(() => {});
    }
    return r;
  } catch (err) {
    if (hit) return hit;
    throw err;
  }
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) {
    // i video si chiedono "a pezzi": li deve servire direttamente il sito. Quello dello schermo acceso lo legge intero js/awake.js
    if (e.request.headers.has('range') || (u.pathname.endsWith('.mp4') && !SHELL_URLS.has(u.origin + u.pathname))) return;
    if (e.request.mode === 'navigate' || SHELL_URLS.has(u.origin + u.pathname) || DICT.test(u.pathname)) {
      e.respondWith((async () => {
        const c = await caches.open(CACHE);
        const hit = await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
        if (hit) return hit;
        const r = await fetch(e.request);
        if (r.ok && e.request.mode !== 'navigate') c.put(e.request, r.clone()).catch(() => {});
        return r;
      })().catch(async () => (await caches.match(e.request)) || Response.error()));
      return;
    }
    if (u.pathname.includes('/data/strade/')) {
      e.respondWith(caches.open(ROADS).then(async c => {
        const hit = await c.match(e.request); if (hit) return hit;
        const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()).catch(() => {});
        return r;
      }));
      return;
    }
    const net = fetch(e.request).then(r => {
      if (r.ok) { const c = r.clone(); return caches.open(CACHE).then(x => x.put(e.request, c)).then(() => r, () => r); }
      return r;
    });
    e.waitUntil(net.then(() => {}, () => {}));
    e.respondWith((async () => {
      try { return await Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(new Error('lenta')), 3500))]); }
      catch {
        const hit = await caches.match(e.request);
        if (hit) return hit;
        try { return await net; } catch {}
        if (e.request.mode === 'navigate') { const home = await caches.match('./'); if (home) return home; }
        return Response.error();
      }
    })());
    return;
  }
  // l'indirizzo dei riquadri di OpenFreeMap cambia ogni settimana: si chiede sempre, la copia serve senza rete
  if (u.host === 'tiles.openfreemap.org' && u.pathname === '/planet') {
    e.respondWith((async () => {
      const c = await caches.open(TILES);
      try { const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()).catch(() => {}); return r; } catch (err) { const hit = await c.match(e.request); if (hit) return hit; throw err; }
    })());
    return;
  }
  if (/(^|\.)tile\.openstreetmap\.org$|basemaps\.cartocdn\.com$|^tiles\.(openfreemap\.org|mapterhorn\.com)$|^elevation-tiles-prod\.s3\.amazonaws\.com$/.test(u.host)) { e.respondWith(tile(e.request)); return; }
});

self.addEventListener('push', e => {
  let n = {};
  try { n = e.data.json(); } catch { n = { title: 'Piega', body: e.data ? e.data.text() : '' }; }
  const alert = n.kind === 'alert';
  e.waitUntil(self.registration.showNotification(n.title || 'Piega', {
    body: n.body || '', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png',
    data: { url: n.url || '#/notifiche' }, tag: alert ? 'alert-' + (n.url || '') : undefined,
    requireInteraction: alert, vibrate: alert ? [500, 200, 500, 200, 500] : [100],
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = e.notification.data && e.notification.data.url || '#/';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope)) { await c.focus(); c.postMessage({ url }); return; }
    }
    await self.clients.openWindow(self.registration.scope + '?go=' + encodeURIComponent(url));
  })());
});
