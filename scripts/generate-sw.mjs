import { readFileSync, writeFileSync } from 'node:fs';

const html = readFileSync('dist/index.html', 'utf8');
const builtAssets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map((match) => match[1]);
const precache = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/limpiaya-logo.webp',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/images/hero-limpieza.webp',
  ...builtAssets,
];

const source = `const VERSION = 'limpiaya-pwa-v3';
const PRECACHE = ${JSON.stringify(precache, null, 2)};
const STATIC_CACHE = VERSION;
const IMAGE_CACHE = 'limpiaya-images-v3';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('limpiaya-') && key !== STATIC_CACHE && key !== IMAGE_CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then((response) => {
      if (response.ok) caches.open(STATIC_CACHE).then((cache) => cache.put('/index.html', response.clone()));
      return response;
    }).catch(async () => (await caches.match(request)) || (await caches.match('/index.html'))));
    return;
  }

  if (request.destination === 'image') {
    event.respondWith(caches.open(IMAGE_CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      const update = fetch(request).then(async (response) => {
        if (response.ok && response.type === 'basic') {
          await cache.put(request, response.clone());
          const keys = await cache.keys();
          if (keys.length > 60) await cache.delete(keys[0]);
        }
        return response;
      });
      return cached || update.catch(() => Response.error());
    }));
    return;
  }

  event.respondWith(caches.match(request).then((cached) => cached || fetch(request)));
});
`;

writeFileSync('dist/sw.js', source);
