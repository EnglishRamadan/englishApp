// Service worker: keeps the app shell available offline.
// Strategy: network-first for the app's own files (so updates show up on the next load),
// falling back to the cache when offline. API calls to other origins are never cached.
// Bump VERSION on every release so old caches are dropped.
const VERSION = 'coach-v2.16.0';
const SHELL = [
  './', './index.html', './css/app.css', './manifest.webmanifest',
  './js/app.js', './js/providers.js', './js/prompts.js', './js/store.js', './js/srs.js', './js/speech.js', './js/costs.js', './js/curriculum.js', './js/aipm.js', './js/adhkar.js', './js/blobstore.js', './js/visuals.js', './js/sentences.js', './js/news.js', './js/sounds.js', './js/worship.js', './js/qurandata.js',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // API traffic: network only
  // cache: 'no-cache' makes the browser revalidate with the server (ETag) instead of serving its own
  // HTTP cache, so a new release shows up on the next open even when the host sends max-age.
  e.respondWith(
    fetch(req, { cache: 'no-cache' }).then(res => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req).then(cached => cached || caches.match('./index.html')))
  );
});
