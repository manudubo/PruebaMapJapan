// __BUILD_VERSION__ is replaced at build time by the swVersion Vite plugin
// (hash of the emitted bundle), so every deploy rotates the cache.
// Caches this worker owns; activation deletes nothing else (CacheStorage is shared per origin).
const CACHE_PREFIX = 'japan-trip-';
const CACHE_NAME = 'japan-trip-__BUILD_VERSION__'; // must start with CACHE_PREFIX (sw-lifecycle test)

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './tokyo.html',
  './nagoya.html',
  './takayama.html',
  './kyoto.html',
  './osaka.html',
  './naoshima.html',
  './hakone.html',
  './tokyo2.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

// Hashed JS/CSS chunks emitted by the build (stamped by the swVersion Vite plugin).
// Without them the precached HTML renders unstyled and script-less when opened offline
// before its assets were ever fetched.
const BUILD_ASSETS = [] /* __BUILD_ASSETS__ */;

// Never intercepted or cached by the SW. Map tiles are included on purpose: the
// OSM tile policy forbids bulk/offline caching beyond the browser's HTTP cache,
// and opaque cross-origin tile responses would bloat the cache anyway.
const NETWORK_ONLY_DOMAINS = [
  'api.allorigins.win',
  'corsproxy.io',
  'api.open-meteo.com',
  'tile.openstreetmap.org'
];

function isNetworkOnly(url) {
  return NETWORK_ONLY_DOMAINS.some(domain => url.includes(domain));
}

// The offline shell: without these the app cannot open offline at all, so a
// failure here fails the install (the previous worker stays in charge).
// The hashed JS/CSS of the build (BUILD_ASSETS) are part of it: HTML without its scripts and styles is
// not a usable shell, and activating such a worker would retire the previous, working cache (IR-02).
// Pages, icons and the like stay best-effort enrichment.
const CORE_ASSETS = ['./', './index.html', './manifest.json', ...BUILD_ASSETS];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      await cache.addAll(CORE_ASSETS);
      // Everything else one by one: cache.addAll is atomic, so a single 404
      // used to leave no offline cache at all (review N7).
      const rest = PRECACHE_ASSETS.filter(url => !CORE_ASSETS.includes(url));
      const results = await Promise.allSettled(rest.map(url => cache.add(url)));
      const failed = rest.filter((_, i) => results[i].status === 'rejected');
      if (failed.length > 0) {
        console.warn(`Precache: ${failed.length} of ${rest.length} optional files failed`, failed);
      }
    })
  );
});

// One cache entry per page, not per query string: trip.html?tripId=1 and
// ?tripId=2 are the same static HTML (review N7).
function pageCacheKey(url) {
  const u = new URL(url);
  u.search = '';
  u.hash = '';
  return u.href;
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(keys => 
      // Only this app's older caches: CacheStorage is shared by every app on the origin (IR-01).
      Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || isNetworkOnly(request.url)) return;
  // A request that carries credentials (the API's bearer token) is per-user data: never
  // answered from, or stored in, this shared cache (RFC 9111 section 3.5). Today the API
  // is cross-origin so its responses are not 'basic' and would not be stored anyway; this
  // keeps it true if the API is ever served from the app's own origin.
  if (request.headers && request.headers.has('authorization')) return;

  // HTML / navigations: network-first so a redeploy is picked up on the next
  // load; fall back to cache (then the index page) when offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok && response.type === 'basic') {
            const clone = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(pageCacheKey(request.url), clone));
          }
          return response;
        })
        .catch(() =>
          caches.match(pageCacheKey(request.url))
            .then(cached => cached || caches.match('./index.html'))
        )
    );
    return;
  }

  // Everything else (hashed, immutable assets): cache-first.
  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request).then(response => {
        if (response.ok && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, clone));
        }
        return response;
      });
    })
  );
});
