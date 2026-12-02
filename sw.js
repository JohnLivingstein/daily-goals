// Offline support: precache the app shell, serve from cache, refresh in the background.
// Bump VERSION when you deploy changes so old caches are cleaned up.
const VERSION = 'v6';
const CACHE = `daily-goals-${VERSION}`;
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/main.js', 'js/version.js', 'js/update.js', 'js/rate.js', 'js/events.js', 'js/store.js', 'js/dates.js', 'js/scoring.js', 'js/cronometer.js', 'js/ui.js', 'js/charts.js',
  'js/views/day.js', 'js/views/history.js', 'js/views/trends.js', 'js/views/settings.js', 'js/views/foods.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache so a new version never precaches stale files.
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('daily-goals-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const isNav = req.mode === 'navigate';
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(isNav ? 'index.html' : req, { ignoreSearch: true });
    // Revalidate with the server (cheap 304 when unchanged) instead of trusting the HTTP cache.
    const network = fetch(isNav ? 'index.html' : req.url, { cache: 'no-cache' }).then((res) => {
      if (res.ok) cache.put(isNav ? 'index.html' : req, res.clone());
      return res;
    }).catch(() => null);
    if (cached) { e.waitUntil(network); return cached; }
    return (await network) || new Response('Offline', { status: 503, statusText: 'Offline' });
  })());
});
