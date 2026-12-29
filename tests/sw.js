/*
 * sw.js (pruebas) — Comprobaciones del service worker.
 *
 * Por qué existe este fichero: el almacén de caché lo COMPARTEN todas las
 * aplicaciones del mismo dominio. En jaquintano.github.io conviven Poules,
 * Pesas, ReaccionEnCadena, Teseo... y una versión de Poules llegó a borrar
 * lo que las demás tenían guardado para funcionar sin conexión, porque al
 * activarse borraba "todas las cachés que no sean la mía".
 *
 * Es un fallo invisible desde dentro de Poules: la app funciona perfectamente
 * mientras rompe las de al lado. Por eso se comprueba aquí y no a ojo.
 *
 * Se carga el sw.js de verdad en un entorno de mentira y se disparan sus
 * eventos, igual que haría el navegador.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* --- El entorno de mentira ------------------------------------------- */

function montarEntorno() {
  class CajaFalsa {
    constructor(nombre) { this.nombre = nombre; this.cosas = new Map(); }
    async addAll(rutas) { rutas.forEach(r => this.cosas.set(String(r), 'contenido de ' + r)); }
    async put(peticion, respuesta) { this.cosas.set(String(peticion && peticion.url || peticion), respuesta); }
    async match(peticion) { return this.cosas.get(String(peticion && peticion.url || peticion)); }
    async keys() { return Array.from(this.cosas.keys()); }
  }

  const almacen = new Map();
  const caches = {
    async open(nombre) {
      if (!almacen.has(nombre)) almacen.set(nombre, new CajaFalsa(nombre));
      return almacen.get(nombre);
    },
    async keys() { return Array.from(almacen.keys()); },
    async delete(nombre) { return almacen.delete(nombre); },
    /* El match global, el que rebusca en TODAS las cajas del dominio. */
    async match(peticion) {
      for (const caja of almacen.values()) {
        const hay = await caja.match(peticion);
        if (hay) return hay;
      }
      return undefined;
    }
  };

  const oyentes = {};
  const self = {
    addEventListener(tipo, fn) { (oyentes[tipo] = oyentes[tipo] || []).push(fn); },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
    location: { origin: 'https://jaquintano.github.io', href: 'https://jaquintano.github.io/Poules/sw.js' },
    registration: { scope: 'https://jaquintano.github.io/Poules/' }
  };

  function Peticion(entrada, opciones) {
    const url = typeof entrada === 'string' ? entrada : entrada.url;
    this.url = new URL(url, self.location.href).href;
    this.method = (typeof entrada === 'object' && entrada.method) || 'GET';
    this.cache = opciones && opciones.cache;
  }

  let redCaida = false;
  const contexto = {
    self, caches, URL, console,
    Request: Peticion,
    Response: function (cuerpo) { this.cuerpo = cuerpo; this.clone = () => this; },
    fetch: async (peticion) => {
      if (redCaida) throw new Error('sin conexión');
      const r = new Peticion(peticion.url || peticion);
      return { ok: true, cuerpo: 'de la red: ' + r.url, clone() { return this; } };
    }
  };
  contexto.self.caches = caches;

  const fuente = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  vm.runInNewContext(fuente, contexto, { filename: 'sw.js' });

  async function disparar(tipo, extra) {
    const esperas = [];
    let respuesta;
    const evento = Object.assign({
      waitUntil: p => esperas.push(p),
      respondWith: p => { respuesta = p; }
    }, extra || {});
    for (const fn of (oyentes[tipo] || [])) fn(evento);
    await Promise.all(esperas);
    return respuesta ? await respuesta : undefined;
  }

  return {
    caches, disparar, almacen,
    Peticion,
    tirarLaRed: () => { redCaida = true; },
    sembrar: async (nombre, url, contenido) => {
      const c = await caches.open(nombre);
      await c.put({ url: new URL(url, self.location.href).href }, contenido);
    }
  };
}

/* --- Las comprobaciones ---------------------------------------------- */

const pruebas = [];
function prueba(nombre, fn) { pruebas.push({ nombre, fn }); }

function igual(actual, esperado, mensaje) {
  const a = JSON.stringify(actual), b = JSON.stringify(esperado);
  if (a !== b) throw new Error((mensaje || 'valores distintos') + ': ' + a + ' en vez de ' + b);
}
function afirmar(condicion, mensaje) {
  if (!condicion) throw new Error(mensaje || 'condición no cumplida');
}

const VECINAS = ['pesas-v7', 'reaccion-en-cadena-v3', 'reaccion-en-cadena-fuentes', 'teseo-v2'];

prueba('Al actualizarse NO borra lo que guardan las demás apps del dominio', async () => {
  const e = montarEntorno();
  for (const n of VECINAS) await e.sembrar(n, '/x-' + n, 'de ' + n);
  await e.disparar('install');
  await e.disparar('activate');

  const quedan = (await e.caches.keys()).sort();
  VECINAS.forEach(n => afirmar(quedan.indexOf(n) >= 0,
    'Poules ha borrado la caché de otra aplicación: ' + n));
});

prueba('Al actualizarse sí borra sus propias versiones viejas', async () => {
  const e = montarEntorno();
  await e.sembrar('poules-v18', '/viejo', 'antiguo');
  await e.sembrar('poules-v19', '/viejo', 'antiguo');
  for (const n of VECINAS) await e.sembrar(n, '/x-' + n, 'de ' + n);

  await e.disparar('install');
  await e.disparar('activate');

  const quedan = (await e.caches.keys()).sort();
  const nuestras = quedan.filter(k => k.indexOf('poules-') === 0);
  igual(nuestras.length, 1, 'debería quedar solo la caché de la versión actual, y quedan: ' + nuestras);
  afirmar(nuestras[0] !== 'poules-v18' && nuestras[0] !== 'poules-v19',
    'se ha quedado una versión vieja: ' + nuestras[0]);
});

prueba('Al instalarse guarda los ficheros de la aplicación', async () => {
  const e = montarEntorno();
  await e.disparar('install');
  const nombre = (await e.caches.keys()).filter(k => k.indexOf('poules-') === 0)[0];
  afirmar(nombre, 'no ha creado ninguna caché propia');
  const dentro = await (await e.caches.open(nombre)).keys();
  afirmar(dentro.length >= 10, 'ha guardado muy pocos ficheros: ' + dentro.length);
  afirmar(dentro.some(u => String(u).indexOf('index.html') >= 0), 'no ha guardado index.html');
});

prueba('Sin conexión no sirve ficheros de otra aplicación del dominio', async () => {
  const e = montarEntorno();
  await e.disparar('install');
  await e.disparar('activate');

  /* Ojo al detalle: hay que pedir algo que Poules NO tenga guardado. Si se
     pide un fichero propio, lo encuentra en su caja por casualidad y la
     comprobación pasaría aunque el código estuviera mal. */
  const ruta = 'https://jaquintano.github.io/Poules/datos-que-no-guardamos.json';
  await e.sembrar('teseo-v2', ruta, 'ESTO ES DE TESEO');

  e.tirarLaRed();
  const respuesta = await e.disparar('fetch', { request: new e.Peticion(ruta) });
  afirmar(respuesta !== 'ESTO ES DE TESEO',
    'Poules ha servido un fichero que pertenece a Teseo');
});

/* --- Lanzador --------------------------------------------------------- */

async function run() {
  const salida = [];
  for (const p of pruebas) {
    try { await p.fn(); salida.push({ name: p.nombre, ok: true }); }
    catch (err) { salida.push({ name: p.nombre, ok: false, error: err.message }); }
  }
  return salida;
}

module.exports = { run, count: () => pruebas.length };
