/**
 * KONKOUR STUDY LOG · sw.js
 * Service Worker — Full Offline Support
 *
 * Strategy:
 *   - App shell (HTML/CSS/JS) → Cache First
 *   - CDN libraries (Chart.js, jsPDF, Fonts) → Cache First with network fallback
 *   - IndexedDB data is handled natively (always offline)
 */

'use strict';

const CACHE_VERSION  = 'konkour-v1.0.0';
const STATIC_CACHE   = `${CACHE_VERSION}-static`;
const CDN_CACHE      = `${CACHE_VERSION}-cdn`;

/* ── App shell files (served locally) ── */
const APP_SHELL = [
  './',
  './index.html',
  './main.css',
  './main.js',
  './db.js',
  './analysis.js',
  './report.js',
  './manifest.json',
];

/* ── CDN resources (cached on first use) ── */
const CDN_ORIGINS = [
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com',
  'https://cdnjs.cloudflare.com',
];

/* ════════════════════════════════════════
   INSTALL — pre-cache app shell
   ════════════════════════════════════════ */
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
      .catch(err => console.warn('[SW] Install cache error:', err))
  );
});

/* ════════════════════════════════════════
   ACTIVATE — clean up old caches
   ════════════════════════════════════════ */
self.addEventListener('activate', event => {
  const allowedCaches = [STATIC_CACHE, CDN_CACHE];

  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => !allowedCaches.includes(key))
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

/* ════════════════════════════════════════
   FETCH — serve from cache, fallback to network
   ════════════════════════════════════════ */
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);

  /* Only handle GET requests */
  if (request.method !== 'GET') return;

  /* Chrome extension URLs — ignore */
  if (url.protocol === 'chrome-extension:') return;

  /* CDN requests → cache first, network fallback */
  if (CDN_ORIGINS.some(origin => request.url.startsWith(origin))) {
    event.respondWith(cdnStrategy(request));
    return;
  }

  /* Same-origin requests → cache first, network fallback */
  if (url.origin === location.origin) {
    event.respondWith(appShellStrategy(request));
    return;
  }
});

/* ── Cache-first for app shell ── */
async function appShellStrategy(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && response.status === 200) {
      const cache = await caches.open(STATIC_CACHE);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    /* Offline and not cached — return offline fallback */
    const fallback = await caches.match('./index.html');
    return fallback || new Response('Offline', { status: 503 });
  }
}

/* ── Cache-first for CDN resources ── */
async function cdnStrategy(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && response.status === 200) {
      const cache = await caches.open(CDN_CACHE);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    return new Response('CDN resource unavailable offline', { status: 503 });
  }
}
