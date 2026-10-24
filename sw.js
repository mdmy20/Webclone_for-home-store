// AUREON Service Worker — Caches application shell only.
// Never caches expiring audio stream URLs or external YouTube embeds (Section 14).

const CACHE_NAME = 'aureon-shell-v2';
const SHELL_ASSETS = ['/', '/index.html', '/styles.css', '/app.js', '/manifest.webmanifest'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never cache audio blobs, external media streams, or YouTube API calls
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    req.headers.get('range')
  ) {
    return;
  }

  event.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok && SHELL_ASSETS.includes(url.pathname)) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, clone));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
