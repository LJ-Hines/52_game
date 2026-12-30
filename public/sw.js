/*
 * 52! service worker — minimal offline shell.
 *
 * - Page loads (navigations, index.html): network first, so a new deploy is
 *   picked up on the next visit; the cached copy is only used offline.
 * - Built assets (hashed file names): cache first, filled as they load.
 * - /api/ calls (the online leaderboard) are never cached.
 *
 * Bump CACHE_VERSION whenever you change the SW logic.
 */
const CACHE_VERSION = 'v10';
const CACHE_NAME = `52game-${CACHE_VERSION}`;
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './favicon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)),
      ),
    ),
  );
  self.clients.claim();
});

function putInCache(req, res) {
  if (res.ok && res.type === 'basic') {
    const clone = res.clone();
    caches.open(CACHE_NAME).then((c) => c.put(req, clone));
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  const isPage = req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
  if (isPage) {
    event.respondWith(
      fetch(req)
        .then((res) => putInCache(req, res))
        .catch(() => caches.match(req).then((c) => c || caches.match('./index.html'))),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => cached || fetch(req).then((res) => putInCache(req, res))),
  );
});
