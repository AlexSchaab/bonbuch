const CACHE = 'buchhaltung-6';
const SHELL = ['./', 'style.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  ...['main', 'db', 'camera', 'duplicate', 'export', 'format', 'image', 'ocr', 'parse', 'report', 'splash', 'zip'].map((n) => `js/${n}.js`)];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // Andere Apps unter derselben Adresse (github.io) haben eigene Caches, die bleiben unberührt.
    for (const k of await caches.keys()) if (k.startsWith('buchhaltung-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Die Texterkennung ist groß und ändert sich nicht: einmal laden, dann aus dem Cache.
    if (url.pathname.includes('/vendor/')) {
      const hit = await cache.match(e.request);
      if (hit) return hit;
    }
    try {
      const res = await fetch(e.request);
      if (res.ok) await cache.put(e.request, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(e.request);
      if (hit) return hit;
      throw err;
    }
  })());
});
