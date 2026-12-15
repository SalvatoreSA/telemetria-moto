// Piega service worker: funziona senza rete e riceve le notifiche push.
const CACHE = 'piega-v1';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'vendor/leaflet.css', 'vendor/leaflet.js', 'vendor/supabase.js',
  'js/app.js', 'js/api.js', 'js/config.js', 'js/idb.js', 'js/track.js', 'js/recorder.js', 'js/ui.js', 'js/charts.js', 'js/map.js',
  'js/views/record.js', 'js/views/rides.js', 'js/views/groups.js', 'js/views/misc.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// File dell'app: prima la rete (aggiornamenti subito), se manca la rete la copia salvata.
// Tile delle mappe e font: prima la copia salvata.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) {
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); }
      return r;
    }).catch(() => caches.match(e.request).then(r => r || caches.match('./'))));
    return;
  }
  if (/basemaps\.cartocdn\.com|fonts\.(googleapis|gstatic)\.com/.test(u.host)) {
    e.respondWith(caches.open('piega-tiles').then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok || r.type === 'opaque') c.put(e.request, r.clone());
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
