// __BUILD_VERSION__ is replaced at build time by the swVersion Vite plugin
// (hash of the emitted bundle), so every deploy rotates the cache.
const CACHE_NAME = 'japan-trip-__BUILD_VERSION__';
// Only caches with this prefix belong to this app (CacheStorage is shared per origin).
const CACHE_PREFIX = 'japan-trip-';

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
  return NETWORK_ONLY_DOMAINS.some(domain => url.includes(domain)) || isSameOriginBackend(url);
}

// Same-origin hosting (docs/design/FRONTEND-SAME-ORIGIN.md): the API (/api) and Keycloak (/auth)
// share the app's origin, and with base "/" this worker's scope covers them. Their pages and
// responses (login forms with one-time codes, silent check-sso redirects, public API reads) must
// never be answered from, or stored in, this cache. On GitHub Pages the scope is the app folder
// and these paths are out of scope, so nothing changes there.
function isSameOriginBackend(url) {
  try {
    const u = new URL(url);
    return u.origin === new URL(self.location.href).origin && /^\/(?:api|auth)(?:\/|$)/.test(u.pathname);
  } catch (err) {
    return false;
  }
}

// The offline shell: without these the app cannot open offline at all, so a
// failure here fails the install (the previous worker stays in charge).
const CORE_ASSETS = ['./', './index.html', './manifest.json'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      await cache.addAll(CORE_ASSETS);
      // Everything else one by one: cache.addAll is atomic, so a single 404
      // used to leave no offline cache at all (review N7).
      const rest = [...PRECACHE_ASSETS, ...BUILD_ASSETS].filter(url => !CORE_ASSETS.includes(url));
      const results = await Promise.allSettled(rest.map(url => cache.add(url)));
      const failed = rest.filter((_, i) => results[i].status === 'rejected');
      if (failed.length > 0) {
        console.warn(`Precache: ${failed.length} of ${rest.length} optional files failed`, failed);
      }
      // HTML without any of its JS/CSS is not an app (IR-02). When the build lists
      // chunks and not one could be cached, fail the install: the previous worker
      // and its complete cache stay in charge and the browser retries later.
      if (BUILD_ASSETS.length > 0 && BUILD_ASSETS.every(url => failed.includes(url))) {
        throw new Error('Precache: none of the ' + BUILD_ASSETS.length + ' build assets could be cached');
      }
      // Only a worker that installed completely takes over without waiting.
      self.skipWaiting();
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
    // CacheStorage is shared by every app on this origin: only retire our own old versions.
    caches.keys().then(keys =>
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

  // Everything else (hashed, immutable assets): cache-first. ignoreVary: the precache stores
  // these via cache.add(url), a request without an Origin header, while module scripts are
  // requested with one. A host that answers `Vary: Origin` (vite preview, many CDNs) would
  // make every module a cache miss and break the offline shell. Hashed files never vary.
  event.respondWith(
    caches.match(request, { ignoreVary: true }).then(cached => {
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
