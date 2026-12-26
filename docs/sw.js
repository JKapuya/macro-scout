// Newest version when online, last saved copy when not.
const CACHE = 'scout-1';
const FILES = ['./', 'app.js', 'score.js', 'style.css', 'manifest.webmanifest', 'icon-192.png', 'data/menu.json'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), hit = () => cache.match(e.request, { ignoreSearch: true });
    try {
      const r = await fetch(e.request, { cache: 'no-cache', signal: AbortSignal.timeout(6000) });
      if (r.ok) { await cache.put(e.request, r.clone()); return r; }
      return (await hit()) || r;
    } catch { return (await hit()) || Response.error(); }
  })());
});
