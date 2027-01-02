const CACHE_NAME = 'hawari-cache-v4.7';
const ASSETS = [
  '/',
  '/index.html',
  '/favicon.png',
  '/manifest.json',
  '/css/all.min.css',
  '/vendor/chartjs/chart.min.js',
  '/vendor/pdfjs/pdf.min.js',
  '/vendor/pdfjs/pdf.worker.min.js',
  '/assets/icons/infection.jpg',
  '/assets/icons/dermatology.jpg',
  '/assets/icons/git.jpg',
  '/assets/icons/videos.jpg',
  '/assets/og-preview.jpg'
];

// Install Event: cache static assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS);
    })
  );
  self.skipWaiting();
});

// Activate Event: clean old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            console.log('[SW] Purging outdated cache:', key);
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// Fetch Event: intercept network requests
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Only manage own origin static assets - never intercept API/proxy or non-GET requests
  if (
    url.origin !== self.location.origin ||
    event.request.method !== 'GET' ||
    url.pathname.startsWith('/supabase-proxy') ||
    url.pathname.startsWith('/api/')
  ) {
    return; // Let browser handle external/API requests directly
  }

  // Network-First with Cache Fallback for maximum reliability
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        // Cache successful GET responses for our own origin
        if (response && response.status === 200) {
          const responseToCache = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return response;
      })
      .catch(() => {
        // Fallback to cache if network is offline
        return caches.match(event.request).then((cached) => cached || Response.error());
      })
  );
});
