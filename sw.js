// Offline app shell. Bump VERSION on EVERY change: phones only update when it changes.
const VERSION = 'v5';
const CACHE = `guard-roster-${VERSION}`;
const FILES = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/storage.js', 'js/share.js',
  'js/core/time.js', 'js/core/rng.js', 'js/core/messages.js', 'js/core/split.js',
  'js/core/assign.js', 'js/core/engine.js', 'js/core/fairness.js', 'js/core/dawn.js', 'js/core/linked.js', 'js/core/merge.js', 'js/core/kitchen.js',
  'js/ui/app.js', 'js/ui/dom.js', 'js/ui/roster-view.js', 'js/ui/config-view.js',
  'js/ui/exceptions.js', 'js/ui/result-view.js', 'js/ui/history-view.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Cache only, never refreshed file by file: modules from two versions must not run together
// (a new engine with an old split.js once produced a list with a hole in it).
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE)
      .then((cache) => cache.match(e.request, { ignoreSearch: true }))
      .then((hit) => hit || fetch(e.request)),
  );
});
