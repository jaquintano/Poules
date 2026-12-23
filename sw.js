/*
 * sw.js — "Service worker": el trocito que hace que la app se pueda instalar
 * y funcione sin conexión.
 *
 * Estrategia: PRIMERO INTERNET, y si no hay, lo guardado. Así, cuando se
 * publique una versión nueva de la app, el dispositivo la coge sin tener que
 * borrar nada; y en la sala de armas, sin cobertura, sigue abriendo.
 *
 * IMPORTANTE al publicar cambios: sube el número de CACHE_VERSION.
 */
const CACHE_VERSION = 'poules-v4';

const ASSETS = [
  './',
  'index.html',
  'css/app.css',
  'js/poules.js',
  'js/bracket.js',
  'js/ranking.js',
  'js/db.js',
  'js/app.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then(cache => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  event.respondWith(
    fetch(event.request)
      .then(response => {
        // Guarda una copia fresca para la próxima vez que no haya red.
        const copy = response.clone();
        caches.open(CACHE_VERSION).then(cache => cache.put(event.request, copy)).catch(() => {});
        return response;
      })
      .catch(() => caches.match(event.request).then(hit => hit || caches.match('index.html')))
  );
});
