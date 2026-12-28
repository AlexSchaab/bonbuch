// „lokal“ ersetzt scripts/deploy.mjs durch die Version, damit jede Veröffentlichung neu geladen wird.
const CACHE = 'buchhaltung-1.14-2026-12-28-9c556cb';
const VENDOR = 'buchhaltung-vendor-7'; // Texterkennung, bleibt über Versionen hinweg liegen
const SHELL = ['./', 'style.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  ...['main', 'db', 'camera', 'duplicate', 'export', 'format', 'image', 'install', 'ocr', 'parse', 'report', 'screen', 'splash', 'update', 'version', 'year', 'zip'].map((n) => `js/${n}.js`)];

/** Frisch vom Server. Der Browser darf die Antwort nicht selbst aufheben, sonst mischt er nach einem Update alte Dateien unter. */
async function fresh(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) return res;
  const headers = new Headers(res.headers);
  headers.set('cache-control', 'no-store');
  return new Response(res.body, { status: res.status, headers });
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // Andere Apps unter derselben Adresse (github.io) haben eigene Caches, die bleiben unberührt.
    const vendor = await caches.open(VENDOR);
    for (const k of await caches.keys()) {
      if (!k.startsWith('buchhaltung-') || k === CACHE || k === VENDOR) continue;
      const old = await caches.open(k);
      for (const req of await old.keys()) if (req.url.includes('/vendor/')) await vendor.put(req, await old.match(req));
      await caches.delete(k);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('/version.txt')) return; // immer frisch vom Server
  e.respondWith((async () => {
    const isVendor = url.pathname.includes('/vendor/');
    const cache = await caches.open(isVendor ? VENDOR : CACHE);
    // Die Texterkennung ist groß und ändert sich nicht: einmal laden, dann aus dem Cache.
    if (isVendor) {
      const hit = await cache.match(e.request);
      if (hit) return hit;
    }
    try {
      const res = await (isVendor ? fetch(e.request) : fresh(url.href));
      if (res.ok) await cache.put(e.request, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(e.request);
      if (hit) return hit;
      throw err;
    }
  })());
});
