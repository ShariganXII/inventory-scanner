// Bump this whenever you change any app file, so phones pick up the update.
// Keep it in sync with APP_VERSION in app.js: 'inventory-' + APP_VERSION.
const CACHE_VERSION = 'inventory-1.6.1';
// The optional text reader (about 15 MB) lives in its own cache so app updates don't delete it.
const OCR_CACHE = 'inventory-ocr';

const CORE = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
];
const LIB = 'https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    await cache.addAll(CORE);
    try { await cache.add(new Request(LIB, { mode: 'cors' })); } catch (_) { /* retried at runtime */ }
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((k) => k !== CACHE_VERSION && k !== OCR_CACHE).map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  event.respondWith((async () => {
    const cached = await caches.match(req, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const res = await fetch(req);
      const url = new URL(req.url);
      const sameOrigin = url.origin === self.location.origin;
      const fromCdn = url.hostname === 'cdn.jsdelivr.net';
      // Opaque responses come from script loads inside the text reader's worker.
      if ((res.ok || res.type === 'opaque') && (sameOrigin || fromCdn)) {
        const cache = await caches.open(/tesseract/i.test(req.url) ? OCR_CACHE : CACHE_VERSION);
        cache.put(req, res.clone()).catch(() => {});
      }
      return res;
    } catch (err) {
      if (req.mode === 'navigate') {
        const fallback = await caches.match('./index.html');
        if (fallback) return fallback;
      }
      throw err;
    }
  })());
});
