// sw-template.js — the offline service worker. Not bundled: vite.config.js fills in the build's
// file list and a version stamp and writes it out as dist/sw.js (production builds only).
//
//   • install: download the core files the game needs to start (page, initial scripts, styles, the baked map, icons)
//   • the page: network first (so a new deploy shows up), the cached copy when offline
//   • everything else: cache first, and cache lazy chunks (missions, race routes, audio …) on their first fetch
//   • activate: drop the caches of older versions
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__; // relative to this file
const CACHE = `chicago-streets-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('chicago-streets-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./', copy)); }
          return res;
        })
        .catch(() => caches.match('./', { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || caches.match('index.html', { ignoreSearch: true, ignoreVary: true }))),
    );
    return;
  }
  // ignoreVary: the server's "Vary: Origin" would otherwise miss the module script's CORS request
  event.respondWith(
    caches.match(req, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })),
  );
});
