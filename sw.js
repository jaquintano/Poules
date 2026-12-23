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
const CACHE_VERSION = 'poules-v19';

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

  /*
   * "Primero la red" no basta por sí solo: fetch() pasa por la caché propia
   * del navegador, que puede devolver un fichero viejo sin preguntar al
   * servidor. Eso hacía que, tras publicar un cambio, el móvil siguiera
   * enseñando la versión anterior.
   *
   * Para los ficheros de la propia aplicación saltamos esa caché con
   * cache: 'reload', así que siempre se pregunta al servidor. Lo de fuera
   * (si algún día lo hubiera) se deja como está.
   */
  const mismoOrigen = new URL(event.request.url).origin === self.location.origin;
  const peticion = mismoOrigen
    ? new Request(event.request, { cache: 'reload' })
    : event.request;

  event.respondWith(
    fetch(peticion)
      .then(response => {
        // Guarda una copia fresca para la próxima vez que no haya red.
        const copy = response.clone();
        caches.open(CACHE_VERSION).then(cache => cache.put(event.request, copy)).catch(() => {});
        return response;
      })
      .catch(() => caches.match(event.request).then(hit => hit || caches.match('index.html')))
  );
});
