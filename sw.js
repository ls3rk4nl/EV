// Service Worker: App-Shell offline (cache-first), OCR-Dateien bei erster Nutzung nachgeladen und gecacht
const VERSION = 'nk-v13';
const SHELL = ['./', 'index.html', 'config.js', 'manifest.webmanifest', 'css/app.css', 'js/app.js', 'js/calc.js', 'js/store.js', 'js/auth.js', 'js/sync.js', 'js/ocr.js', 'js/parse.js', 'js/erinnerungen.js', 'js/mietvertrag.js', 'vendor/msal-browser.min.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // Graph/Login nie cachen
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => {
      const netz = fetch(e.request).then((r) => { if (r.ok) { const k = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, k)); } return r; });
      return hit || netz.catch(() => caches.match('index.html'));
    })
  );
});
