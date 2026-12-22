// Piega service worker: funziona senza rete e riceve le notifiche push.
const CACHE = 'piega-v38';
// tile delle mappe e font: cache separate. 'piega-tiles' (vecchia) conteneva le tile CARTO con la
// filigrana "API KEY REQUIRED" e viene buttata all'aggiornamento.
const TILES = 'piega-tiles-2', FONTS = 'piega-fonts';
// Three.js (vendor/three.module.min.js, 700 kB) non è qui: si scarica al primo replay 3D e poi resta
// in cache come gli altri file del sito.
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'vendor/leaflet.css', 'vendor/leaflet.js', 'vendor/supabase.js',
  'js/app.js', 'js/api.js', 'js/config.js', 'js/idb.js', 'js/diag.js', 'js/track.js', 'js/coach.js', 'js/recorder.js', 'js/ui.js', 'js/charts.js', 'js/map.js',
  'js/cockpit.js', 'js/ghost.js', 'js/score.js', 'js/voice.js', 'js/garage.js', 'js/path3d.js', 'js/replay3d.js', 'js/views/record.js', 'js/views/rides.js', 'js/views/groups.js', 'js/views/misc.js', 'js/views/garage.js', 'js/views/admin.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
];

// I file dell'app arrivano tutti insieme con una versione nuova (CACHE): presi dalla rete senza la
// cache HTTP, così non si mescolano file vecchi e nuovi.
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
const SHELL_URLS = new Set(SHELL.map(u => new URL(u, self.registration.scope).href));
self.addEventListener('activate', e => {
  // le mappe già scaricate restano anche dopo un aggiornamento dell'app
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => ![CACHE, TILES, FONTS].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// File dell'app: dalla copia salvata, subito (l'app si apre senza aspettare la rete). La versione
// nuova la porta questo stesso file quando cambia CACHE: si installa in sottofondo e la pagina si
// ricarica da sola appena può (mai durante un giro). Altri file del sito: prima la rete, ma se
// dopo 3,5 s non risponde (campo debole in montagna) la copia salvata.
// Tile delle mappe: la copia salvata se ha meno di 7 giorni (come chiede OpenStreetMap), altrimenti
// la rete; senza rete va bene anche una copia più vecchia. Se ne tengono al massimo MAX_TILES.
// Font: prima la copia salvata (non cambiano).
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
    // video per tenere acceso lo schermo: richieste "a pezzi" che deve servire direttamente il sito
    if (e.request.headers.has('range') || u.pathname.endsWith('.mp4')) return;
    if (e.request.mode === 'navigate' || SHELL_URLS.has(u.origin + u.pathname)) {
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
  if (/(^|\.)tile\.openstreetmap\.org$|basemaps\.cartocdn\.com$/.test(u.host)) { e.respondWith(tile(e.request)); return; }
  if (/fonts\.(googleapis|gstatic)\.com$/.test(u.host)) {
    e.respondWith(caches.open(FONTS).then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok || r.type === 'opaque') await c.put(e.request, r.clone());
      return r;
    }).catch(() => fetch(e.request)));
  }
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
