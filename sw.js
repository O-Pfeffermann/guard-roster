// Offline app shell. Bump VERSION when the file list changes.
const VERSION = 'v2';
const CACHE = `guard-roster-${VERSION}`;
const FILES = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/storage.js', 'js/share.js',
  'js/core/time.js', 'js/core/rng.js', 'js/core/messages.js', 'js/core/split.js',
  'js/core/assign.js', 'js/core/engine.js', 'js/core/fairness.js', 'js/core/dawn.js', 'js/core/linked.js',
  'js/ui/app.js', 'js/ui/dom.js', 'js/ui/roster-view.js', 'js/ui/config-view.js',
  'js/ui/exceptions.js', 'js/ui/result-view.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Stale-while-revalidate: answer from cache instantly (works offline), refresh the cache in
// the background so the next launch gets updates.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(e.request, { ignoreSearch: true });
      const net = fetch(e.request)
        .then((res) => {
          if (res.ok) cache.put(e.request, res.clone());
          return res;
        })
        .catch(() => hit);
      if (hit) {
        e.waitUntil(net);
        return hit;
      }
      return net;
    }),
  );
});
