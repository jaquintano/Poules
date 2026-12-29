/*
 * run.js — Lanza las comprobaciones desde la terminal:
 *
 *     node tests/run.js
 *
 * (Desde la carpeta del proyecto, no desde dentro de tests/.)
 *
 * Los ficheros del motor están pensados para el navegador, así que se leen y
 * se ejecutan juntos para que se vean entre ellos.
 *
 * Aparte van las comprobaciones del service worker (tests/sw.js), que
 * necesitan esperas y por eso se lanzan al final.
 */
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const ficheros = ['js/poules.js', 'js/bracket.js', 'js/ranking.js', 'tests/engine.js'];

const codigo = ficheros
  .map(f => fs.readFileSync(path.join(raiz, f), 'utf8'))
  .join('\n;\n');

const resultados = eval(codigo + '\n;EngineTests.run();');

const swTests = require('./sw.js');

swTests.run().then(resultadosSW => {
  const todos = resultados.concat(resultadosSW);

  let fallos = 0;
  todos.forEach(r => {
    if (r.ok) {
      console.log('  OK   ' + r.name);
    } else {
      fallos++;
      console.log('  FALLA ' + r.name);
      console.log('        ' + r.error);
    }
  });

  console.log('');
  console.log(fallos === 0
    ? todos.length + ' comprobaciones, todas correctas.'
    : fallos + ' de ' + todos.length + ' comprobaciones han fallado.');

  process.exit(fallos === 0 ? 0 : 1);
});
