/*
 * db.js — Guardado de datos EN EL PROPIO DISPOSITIVO.
 *
 * Usa IndexedDB, la "base de datos" que todo navegador moderno lleva dentro.
 * Los datos no salen del móvil o la tablet: no hay servidor ni internet.
 *
 * Si IndexedDB no estuviera disponible (pasa, por ejemplo, si se abre el
 * fichero index.html a pelo con doble clic en vez de servirlo), se usa
 * automáticamente localStorage, que es más limitado pero suficiente aquí.
 */
const DB = (function () {
  'use strict';

  const NAME = 'esgrima-poules';
  const VERSION = 1;
  const STORES = ['fencers', 'competitions', 'settings'];

  let dbPromise = null;
  let useFallback = false;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('sin indexedDB'));
      let request;
      try { request = indexedDB.open(NAME, VERSION); }
      catch (e) { return reject(e); }
      request.onupgradeneeded = () => {
        const db = request.result;
        STORES.forEach(name => {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
        });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('base de datos bloqueada'));
    }).catch(err => {
      console.warn('IndexedDB no disponible, se usa localStorage:', err && err.message);
      useFallback = true;
      return null;
    });
    return dbPromise;
  }

  /* --- Plan B: localStorage --- */
  const LS = {
    key: store => 'esgrima:' + store,
    read(store) {
      try { return JSON.parse(localStorage.getItem(LS.key(store))) || {}; }
      catch (e) { return {}; }
    },
    write(store, data) {
      localStorage.setItem(LS.key(store), JSON.stringify(data));
    }
  };

  function all(store) {
    return open().then(db => {
      if (!db || useFallback) return Object.values(LS.read(store));
      return new Promise((resolve, reject) => {
        const t = db.transaction(store, 'readonly');
        const req = t.objectStore(store).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    });
  }

  function get(store, id) {
    return open().then(db => {
      if (!db || useFallback) return LS.read(store)[id] || null;
      return new Promise((resolve, reject) => {
        const t = db.transaction(store, 'readonly');
        const req = t.objectStore(store).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    });
  }

  function put(store, value) {
    return open().then(db => {
      if (!db || useFallback) {
        const data = LS.read(store);
        data[value.id] = value;
        LS.write(store, data);
        return value;
      }
      return new Promise((resolve, reject) => {
        const t = db.transaction(store, 'readwrite');
        t.objectStore(store).put(value);
        t.oncomplete = () => resolve(value);
        t.onerror = () => reject(t.error);
      });
    });
  }

  function remove(store, id) {
    return open().then(db => {
      if (!db || useFallback) {
        const data = LS.read(store);
        delete data[id];
        LS.write(store, data);
        return true;
      }
      return new Promise((resolve, reject) => {
        const t = db.transaction(store, 'readwrite');
        t.objectStore(store).delete(id);
        t.oncomplete = () => resolve(true);
        t.onerror = () => reject(t.error);
      });
    });
  }

  /* Identificador único y corto, suficiente para un solo dispositivo. */
  function newId(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' +
      Math.random().toString(36).slice(2, 7);
  }

  return { open, all, get, put, remove, newId, STORES };
})();
