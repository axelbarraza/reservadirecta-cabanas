/* ReservaDirecta Cabañas — Offline-First Service Worker */
const CACHE_NAME = 'rd-cabanas-v4';
const APP_SHELL = [
  './',
  './index.html',
  './css/styles.css',
  './vendor/three.min.js',
  './vendor/OrbitControls.js',
  './js/data_models.js',
  './js/cloud_adapter.js',
  './js/calendar_engine.js',
  './js/auth_manager.js',
  './js/resort_3d.js',
  './js/motion_engine.js',
  './js/booking_flow.js',
  './js/owner_panel.js',
  './js/app.js',
  './manifest.webmanifest',
  './assets/icon.svg',
  './assets/hero_lodge.jpg',
  './assets/cabin_arrayan.jpg',
  './assets/cabin_cipres.jpg',
  './assets/cabin_bosque.jpg',
  './assets/cabin_lago.jpg',
  './assets/cabin_cumbre.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(APP_SHELL).catch(() => Promise.resolve());
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept Supabase REST API or dynamic API calls
  if (url.pathname.includes('/rest/v1/') || url.hostname.includes('supabase.co')) {
    return;
  }

  // Navigation requests: serve network-first with index.html offline fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Same-origin static shell: cache-first + background revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
    return;
  }

  // Cross-origin fonts & curated photos: stale-while-revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && (response.ok || response.type === 'opaque')) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
