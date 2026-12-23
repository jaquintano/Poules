/*
 * engine.js — Comprobaciones del motor de cálculo.
 *
 * No necesita instalar nada. Dos formas de lanzarlas:
 *   - Abriendo tests/index.html en el navegador (sale una lista verde o roja).
 *   - Desde la terminal, en la carpeta del proyecto: node tests/run.js
 *
 * Solo se comprueban poules.js, bracket.js y ranking.js, que son las tres
 * piezas donde viven las reglas de la esgrima. La interfaz no se toca aquí.
 */
const EngineTests = (function () {
  'use strict';

  const tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }

  function assert(condition, message) {
    if (!condition) throw new Error(message || 'condición no cumplida');
  }
  function equal(actual, expected, message) {
    const a = JSON.stringify(actual), b = JSON.stringify(expected);
    if (a !== b) throw new Error((message || 'valores distintos') + ': ' + a + ' en vez de ' + b);
  }

  /* Tiradores de mentira: t1 es el mejor, t15 el peor. */
  function fakeIds(n, prefix) {
    const out = [];
    for (let i = 1; i <= n; i++) out.push((prefix || 't') + i);
    return out;
  }

  /* ------------------------------------------------------------------ *
   * Poules
   * ------------------------------------------------------------------ */

  test('El reparto de poules nunca pierde ni duplica tiradores', () => {
    for (let n = 2; n <= 50; n++) {
      const p = Poules.suggestPouleCount(n);
      const sizes = Poules.pouleSizes(n, p);
      assert(sizes.reduce((a, b) => a + b, 0) === n, 'con ' + n + ' tiradores los tamaños no suman');
      const poules = Poules.build(fakeIds(n), p);
      const todos = [].concat.apply([], poules.map(x => x.fencerIds));
      assert(todos.length === n, 'con ' + n + ' tiradores el reparto pierde gente');
      assert(new Set(todos).size === n, 'con ' + n + ' tiradores alguien sale repetido');
    }
  });

  test('La recomendación se queda dentro del margen admitido', () => {
    [10, 11, 12, 13, 14, 15, 20, 24, 30, 40, 50].forEach(n => {
      const sizes = Poules.pouleSizes(n, Poules.suggestPouleCount(n));
      sizes.forEach(s => assert(s >= Poules.MIN_SIZE && s <= Poules.MAX_SIZE,
        'con ' + n + ' tiradores propone una poule de ' + s));
    });
  });

  test('En cada poule se enfrentan todos contra todos, una sola vez', () => {
    for (let size = 3; size <= 9; size++) {
      const bouts = Poules.boutOrder(size);
      const esperados = size * (size - 1) / 2;
      assert(bouts.length === esperados,
        'poule de ' + size + ': ' + bouts.length + ' asaltos en vez de ' + esperados);
      const vistos = new Set();
      bouts.forEach(par => {
        assert(par[0] !== par[1], 'poule de ' + size + ': alguien contra sí mismo');
        assert(par[0] >= 1 && par[0] <= size && par[1] >= 1 && par[1] <= size,
          'poule de ' + size + ': posición fuera de rango');
        vistos.add(par.slice().sort((a, b) => a - b).join('-'));
      });
      assert(vistos.size === esperados, 'poule de ' + size + ': hay asaltos repetidos');
    }
  });

  test('La serpentina separa a los mejor clasificados', () => {
    const poules = Poules.build(fakeIds(15), 3);
    equal(poules.map(p => p.fencerIds[0]), ['t1', 't2', 't3'],
      'los tres primeros deberían caer en poules distintas');
    equal(poules[2].fencerIds[1], 't4', 'la segunda vuelta debería ir al revés');
  });

  test('La clasificación ordena por V/M, luego indicador, luego tocados dados', () => {
    const poule = Poules.buildPoule(0, ['a', 'b', 'c', 'd']);
    const marcadores = { '1-4': [5, 3], '2-3': [5, 4], '1-3': [5, 1], '2-4': [2, 5], '3-4': [5, 2], '1-2': [4, 5] };
    poule.bouts.forEach((b, i) => {
      const par = Poules.BOUT_ORDERS[4][i].join('-');
      b.scoreA = marcadores[par][0];
      b.scoreB = marcadores[par][1];
      b.status = 'played';
    });
    const filas = Poules.standings([poule], poule.fencerIds);
    equal(filas.reduce((a, r) => a + r.V, 0), 6, 'deberían repartirse 6 victorias');
    equal(filas.reduce((a, r) => a + r.TD, 0), filas.reduce((a, r) => a + r.TR, 0),
      'los tocados dados y recibidos totales deben coincidir');
    for (let i = 1; i < filas.length; i++) {
      assert(Poules.compare(filas[i - 1], filas[i]) <= 0, 'la clasificación no está ordenada');
    }
  });

  test('Los empates exactos en los tres criterios quedan marcados', () => {
    // Empate circular: a gana a b, b gana a c y c gana a a, todos por 5-3.
    // Los tres acaban con 1 victoria de 2, indicador 0 y 8 tocados dados.
    const poule = Poules.buildPoule(0, ['a', 'b', 'c']);
    const gana = { 'a-b': 'a', 'a-c': 'c', 'b-c': 'b' };
    poule.bouts.forEach(b => {
      const ganador = gana[[b.aId, b.bId].sort().join('-')];
      b.scoreA = b.aId === ganador ? 5 : 3;
      b.scoreB = b.bId === ganador ? 5 : 3;
      b.status = 'played';
    });
    const filas = Poules.standings([poule], poule.fencerIds);
    equal(filas.map(r => r.V), [1, 1, 1], 'cada uno debería tener una victoria');
    equal(filas.map(r => r.ind), [0, 0, 0], 'los tres deberían tener indicador 0');
    assert(filas.every(r => r.tied), 'un triple empate debería quedar señalado');
  });

  /* ------------------------------------------------------------------ *
   * Incorporaciones y bajas
   * ------------------------------------------------------------------ */

  test('Incorporar tarde a un tirador no toca los resultados ya jugados', () => {
    const poule = Poules.buildPoule(0, ['a', 'b', 'c', 'd']);
    poule.bouts.forEach(b => { b.scoreA = 5; b.scoreB = 2; b.status = 'played'; });
    const antes = poule.bouts.length;
    Poules.addFencerToPoule(poule, 'e');
    equal(poule.fencerIds.length, 5, 'no se ha añadido a la poule');
    equal(poule.bouts.length, antes + 4, 'deberían añadirse 4 asaltos nuevos');
    equal(poule.bouts.slice(0, antes).filter(b => b.status === 'played').length, antes,
      'se han tocado asaltos que ya estaban jugados');
    equal(poule.bouts.slice(antes).filter(b => b.status === 'pending').length, 4,
      'los asaltos nuevos deberían quedar pendientes');
    equal(new Set(poule.bouts.map(b => b.id)).size, poule.bouts.length,
      'hay identificadores de asalto repetidos');
  });

  test('Al retirarse un tirador, lo jugado se conserva y lo pendiente no cuenta', () => {
    const poule = Poules.buildPoule(0, ['a', 'b', 'c', 'd']);
    poule.bouts[0].scoreA = 5; poule.bouts[0].scoreB = 1; poule.bouts[0].status = 'played';
    poule.bouts[1].scoreA = 5; poule.bouts[1].scoreB = 4; poule.bouts[1].status = 'played';
    const retirado = poule.bouts[0].aId;
    Poules.withdraw([poule], retirado, true);
    const suyos = poule.bouts.filter(b => b.aId === retirado || b.bId === retirado);
    assert(suyos.some(b => b.status === 'played'), 'debería conservar lo ya jugado');
    assert(suyos.every(b => b.status !== 'pending'), 'no debería quedarle nada pendiente');

    const filas = Poules.standings([poule], poule.fencerIds);
    const fila = filas.find(r => r.fencerId === retirado);
    equal(fila.M, 1, 'solo debería contarle el asalto que llegó a jugar');
  });

  test('Retirarse borrando lo jugado deja al tirador sin asaltos disputados', () => {
    const poule = Poules.buildPoule(0, ['a', 'b', 'c', 'd']);
    poule.bouts.forEach(b => { b.scoreA = 5; b.scoreB = 1; b.status = 'played'; });
    Poules.withdraw([poule], 'a', false);
    const filas = Poules.standings([poule], poule.fencerIds);
    equal(filas.find(r => r.fencerId === 'a').M, 0, 'no debería quedarle ningún asalto');
    equal(filas.find(r => r.fencerId === 'b').M, 2, 'a los demás solo debería faltarles el suyo contra él');
  });

  /* ------------------------------------------------------------------ *
   * Cuadro de eliminación directa
   * ------------------------------------------------------------------ */

  test('El cuadro es la siguiente potencia de dos', () => {
    [[1, 2], [2, 2], [3, 4], [5, 8], [9, 16], [17, 32], [33, 64], [50, 64], [64, 64]]
      .forEach(caso => equal(Bracket.sizeFor(caso[0]), caso[1],
        caso[0] + ' clasificados deberían dar un cuadro de ' + caso[1]));
  });

  test('La siembra evita que los mejores se crucen pronto', () => {
    /* Las dos secuencias de abajo están copiadas de los tablones publicados
       del ECC Burgos 2026, para que la colocación no se desvíe de la oficial. */
    equal(Bracket.seedSlots(16),
      [1, 16, 9, 8, 5, 12, 13, 4, 3, 14, 11, 6, 7, 10, 15, 2],
      'la siembra de 16 no coincide con el tablón oficial');
    equal(Bracket.seedSlots(64),
      [1, 64, 33, 32, 17, 48, 49, 16, 9, 56, 41, 24, 25, 40, 57, 8,
       5, 60, 37, 28, 21, 44, 53, 12, 13, 52, 45, 20, 29, 36, 61, 4,
       3, 62, 35, 30, 19, 46, 51, 14, 11, 54, 43, 22, 27, 38, 59, 6,
       7, 58, 39, 26, 23, 42, 55, 10, 15, 50, 47, 18, 31, 34, 63, 2],
      'la siembra de 64 no coincide con el tablón oficial');
    equal(Bracket.seedSlots(8), [1, 8, 5, 4, 3, 6, 7, 2], 'la siembra de 8 no es la oficial');
    [8, 16, 32, 64].forEach(size => {
      const slots = Bracket.seedSlots(size);
      equal(new Set(slots).size, size, 'cuadro de ' + size + ': siembra con huecos repetidos');
      const mitad = size / 2;
      assert(Math.floor(slots.indexOf(1) / mitad) !== Math.floor(slots.indexOf(2) / mitad),
        'cuadro de ' + size + ': el 1 y el 2 caen en la misma mitad');
      const cuarto = size / 4;
      [2, 3, 4].forEach(rival => {
        assert(Math.floor(slots.indexOf(1) / cuarto) !== Math.floor(slots.indexOf(rival) / cuarto),
          'cuadro de ' + size + ': el 1 y el ' + rival + ' se cruzarían antes de semifinales');
      });
    });
  });

  test('El 1 va arriba del todo y el 2 abajo del todo', () => {
    [4, 8, 16, 32, 64].forEach(size => {
      const slots = Bracket.seedSlots(size);
      equal(slots[0], 1, 'cuadro de ' + size + ': el 1 no está arriba del todo');
      equal(slots[size - 1], 2, 'cuadro de ' + size + ': el 2 no está abajo del todo');
      /* Cada pareja de la primera ronda suma el tamaño del cuadro más uno. */
      for (let i = 0; i < size; i += 2) {
        equal(slots[i] + slots[i + 1], size + 1,
          'cuadro de ' + size + ': la pareja de la fila ' + i + ' no es la que toca');
      }
    });
  });

  test('Los cuartos del cuadro se colorean como en los tablones oficiales', () => {
    const br = Bracket.build(fakeIds(16, 'c'));
    /* Primera ronda: 8 combates, dos por cada cuarto. */
    equal(br.rounds[0].matches.map((m, i) => Bracket.quarterOf(br, 0, i)),
      [1, 1, 2, 2, 3, 3, 4, 4], 'los cuartos de la primera ronda no son los esperados');
    /* Cuartos de final: un combate por cuarto. */
    equal(br.rounds[1].matches.map((m, i) => Bracket.quarterOf(br, 1, i)),
      [1, 2, 3, 4], 'los cuartos de final no están uno por color');
    /* De semifinales en adelante los cuartos se juntan: sin color. */
    equal(br.rounds[2].matches.map((m, i) => Bracket.quarterOf(br, 2, i)), [0, 0],
      'las semifinales no deberían llevar color de cuarto');
    equal(Bracket.quarterOf(br, 3, 0), 0, 'la final no debería llevar color de cuarto');
    /* Un cuadro pequeño no se colorea. */
    const chico = Bracket.build(fakeIds(4, 'd'));
    equal(chico.rounds[0].matches.map((m, i) => Bracket.quarterOf(chico, 0, i)), [0, 0],
      'un cuadro de 4 no debería llevar colores');
  });

  test('Un cuadro guardado con la siembra vieja se recoloca al abrirlo', () => {
    const ids = fakeIds(16, 'v');
    const br = Bracket.build(ids);

    /* Simulamos la siembra antigua, la que dejaba la 2 en mitad del tablón. */
    let viejos = [1, 2];
    while (viejos.length < 16) {
      const n = viejos.length * 2, sig = [];
      viejos.forEach(x => { sig.push(x); sig.push(n + 1 - x); });
      viejos = sig;
    }
    const slots = viejos.map(seed => ids[seed - 1]);
    br.rounds[0].matches.forEach((m, i) => { m.aId = slots[i * 2]; m.bId = slots[i * 2 + 1]; });

    const abajoAntes = br.rounds[0].matches[7].bId;
    assert(abajoAntes !== ids[1], 'el montaje de la prueba no reproduce el fallo');

    assert(Bracket.reseed(br), 'debería haber recolocado el cuadro');
    equal(br.rounds[0].matches[0].aId, ids[0], 'la 1 debería quedar arriba del todo');
    equal(br.rounds[0].matches[7].bId, ids[1], 'la 2 debería quedar abajo del todo');

    /* Ya recolocado, no vuelve a tocarlo. */
    assert(!Bracket.reseed(br), 'no debería recolocar un cuadro que ya está bien');
  });

  test('Un cuadro ya empezado no se recoloca', () => {
    const ids = fakeIds(8, 'e');
    const br = Bracket.build(ids);
    Bracket.setResult(br, br.rounds[0].matches[0].id, 15, 10);

    /* Lo desordenamos a propósito: aun así no debe tocarlo, para no mezclar
       los resultados que ya están metidos. */
    br.rounds[0].matches[3].aId = ids[5];
    br.rounds[0].matches[3].bId = ids[4];

    assert(!Bracket.reseed(br), 'no debería recolocar un cuadro con combates jugados');
    equal(br.rounds[0].matches[3].aId, ids[5], 'no debería haber movido a nadie');
    equal(br.rounds[0].matches[0].status, 'played', 'debería conservar el resultado');
  });

  test('Se admiten poules desde 4 tiradores', () => {
    equal(Poules.MIN_SIZE, 4, 'el mínimo por poule debería ser 4');
    const sizes = Poules.pouleSizes(8, 2);
    equal(sizes, [4, 4], 'ocho tiradores en dos poules deberían salir 4 y 4');
    assert(sizes.every(s => s >= Poules.MIN_SIZE), 'cuatro por poule debería valer');
  });

  test('Con 8 tiradores se ofrece elegir entre una poule o dos', () => {
    const o = Poules.layoutOptions(8);
    equal(o.length, 2, 'con 8 deberían salir dos formas de repartir');
    equal(o[0].sizes, [8], 'la primera opción debería ser una poule de 8');
    equal(o[1].sizes, [4, 4], 'la segunda opción debería ser dos poules de 4');
    assert(o.some(x => x.suggested), 'alguna debería venir marcada como recomendada');
  });

  test('Se ofrecen todas las combinaciones de 4 a 9 por poule', () => {
    for (let n = 4; n <= 60; n++) {
      const o = Poules.layoutOptions(n);
      /* Las esperadas: todos los repartos cuyas poules caben en 4..9. */
      const esperadas = [];
      for (let p = 1; p <= n; p++) {
        const sizes = Poules.pouleSizes(n, p);
        if (sizes.every(x => x >= 4 && x <= 9)) esperadas.push(p);
      }
      if (!esperadas.length) continue;
      equal(o.map(x => x.count).slice().sort((a, b) => a - b), esperadas,
        n + ' tiradores: las combinaciones ofrecidas no son todas las de 4 a 9');
      o.forEach(x => equal(x.sizes.reduce((a, b) => a + b, 0), n,
        n + ' tiradores: el reparto no suma el total'));
    }
    /* Con 12 vuelven a ofrecerse las poules de 4, pero detrás. */
    const doce = Poules.layoutOptions(12);
    equal(doce.map(x => x.sizes.join('+')), ['6+6', '4+4+4'],
      'con 12 deberían ofrecerse 2 de 6 y, detrás, 3 de 4');
  });

  test('Delante van las combinaciones que más usan poules de 6 o 7', () => {
    for (let n = 4; n <= 60; n++) {
      const o = Poules.layoutOptions(n);
      for (let i = 1; i < o.length; i++) {
        assert(Poules.idealUse(o[i - 1].sizes) >= Poules.idealUse(o[i].sizes),
          n + ' tiradores: [' + o[i].sizes.join(',') + '] debería ir antes que [' +
          o[i - 1].sizes.join(',') + ']');
      }
    }
    /* Casos concretos: con 15, [8,7] va antes que [5,5,5] porque aprovecha un 7. */
    equal(Poules.layoutOptions(15).map(x => x.sizes.join('+')), ['8+7', '5+5+5'],
      'con 15 debería ir primero 2 de [8,7]');
    equal(Poules.layoutOptions(16)[0].sizes, [6, 5, 5], 'con 16 debería ir primero 3 de [6,5,5]');
  });

  test('Se recomienda siempre un reparto de 6 o 7 cuando existe', () => {
    /* Casos donde el reparto perfecto existe. */
    [[12, [6, 6]], [13, [7, 6]], [14, [7, 7]], [18, [6, 6, 6]], [21, [7, 7, 7]],
     [24, [6, 6, 6, 6]], [28, [7, 7, 7, 7]]].forEach(caso => {
      const rec = Poules.layoutOptions(caso[0]).find(o => o.suggested);
      equal(rec.sizes, caso[1], caso[0] + ' tiradores: la recomendada no es la de 6 o 7');
    });
    /* Siempre que exista un reparto de 6-7, el recomendado debe ser de ese nivel. */
    for (let n = 6; n <= 60; n++) {
      let hayIdeal = false;
      for (let p = 1; p <= n; p++) {
        if (Poules.pouleSizes(n, p).every(s => s >= 6 && s <= 7)) { hayIdeal = true; break; }
      }
      if (!hayIdeal) continue;
      const rec = Poules.layoutOptions(n).find(o => o.suggested);
      assert(rec && rec.sizes.every(s => s >= 6 && s <= 7),
        n + ' tiradores: se recomienda [' + rec.sizes.join(',') + '] habiendo opción de 6 o 7');
    }
  });

  test('No se ofrecen poules fuera del margen de 4 a 9', () => {
    [8, 9, 10, 12, 16, 20, 24, 30, 40, 55].forEach(n => {
      Poules.layoutOptions(n).forEach(o => {
        o.sizes.forEach(s => {
          assert(s >= 4, n + ' tiradores: se ofrece una poule de ' + s + ', demasiado corta');
          assert(s <= 9, n + ' tiradores: se ofrece una poule de ' + s + ', demasiado larga');
        });
      });
    });
  });

  test('Con pocos tiradores sale una sola forma de repartir', () => {
    [4, 5, 6, 7].forEach(n => {
      const o = Poules.layoutOptions(n);
      equal(o.length, 1, n + ' tiradores deberían dar una sola opción');
      equal(o[0].sizes, [n], n + ' tiradores deberían ir en una poule');
    });
  });

  test('Los exentos son solo de la primera ronda', () => {
    const br = Bracket.build(fakeIds(6, 's'));
    equal(br.rounds[0].matches.filter(m => m.status === 'bye').length, 2, 'deberían salir 2 exentos');
    equal(br.rounds[1].matches[0].aId, 's1', 's1 debería llegar a semifinales por su exento');
    br.rounds.slice(1).forEach(round => {
      assert(round.matches.every(m => m.status !== 'bye'),
        'en ' + round.name + ' no puede haber exentos: un hueco vacío es un combate por decidir');
    });
    equal(Bracket.champion(br), null, 'nadie debería ser campeón todavía');
  });

  test('Un cuadro se juega en (clasificados - 1) combates', () => {
    [5, 6, 9, 13, 32, 50].forEach(n => {
      const br = Bracket.build(fakeIds(n, 's'));
      equal(Bracket.progress(br).total, n - 1, 'con ' + n + ' clasificados no salen ' + (n - 1) + ' combates');
      let jugados = 0;
      for (let vuelta = 0; vuelta < 40 && !Bracket.isComplete(br); vuelta++) {
        br.rounds.forEach(round => round.matches.forEach(m => {
          if (m.aId && m.bId && m.status === 'pending') { Bracket.setResult(br, m.id, 15, 10); jugados++; }
        }));
      }
      assert(Bracket.isComplete(br), 'con ' + n + ' clasificados el cuadro no llega a terminar');
      equal(jugados, n - 1, 'con ' + n + ' clasificados se han jugado ' + jugados + ' combates');
    });
  });

  test('Corregir un resultado reabre lo que venía después', () => {
    const br = Bracket.build(fakeIds(4, 's'));
    Bracket.setResult(br, 'R0M0', 15, 10);
    Bracket.setResult(br, 'R0M1', 15, 10);
    Bracket.setResult(br, 'R1M0', 15, 10);
    assert(Bracket.isComplete(br), 'el cuadro debería estar terminado');
    Bracket.setResult(br, 'R0M0', 10, 15);   // se corrige una semifinal
    equal(br.rounds[1].matches[0].status, 'pending', 'la final debería volver a estar pendiente');
    equal(Bracket.champion(br), null, 'ya no debería haber campeón');
  });

  test('No se admite un empate en eliminación directa', () => {
    const br = Bracket.build(fakeIds(4, 's'));
    let fallo = null;
    try { Bracket.setResult(br, 'R0M0', 15, 15); } catch (e) { fallo = e; }
    assert(fallo, 'debería rechazar un combate empatado');
  });

  test('Si un tirador se retira, su rival pasa de ronda', () => {
    const br = Bracket.build(fakeIds(8, 's'));
    Bracket.applyWithdrawal(br, 's1');
    const primero = br.rounds[0].matches.find(m => m.aId === 's8' || m.bId === 's8');
    equal(primero.status, 'walkover', 's8 debería pasar sin combatir');
    equal(primero.winnerId, 's8', 'el que pasa debería ser el rival, no el retirado');
    equal(primero.scoreA, null, 'un pase por retirada no lleva marcador');
    assert(br.rounds[1].matches.some(m => m.aId === 's8' || m.bId === 's8'),
      's8 debería aparecer en la ronda siguiente');
  });

  /* Como en las hojas oficiales: dos empatadas comparten puesto y la
     siguiente se salta el numero (1, 2, 2, 4...). Verificado en la
     clasificacion tras poules del ECC Burgos 2026 publicada en Engarde,
     donde dos tiradoras figuran 2a y la siguiente es 4a. */
  test('Las empatadas comparten puesto y la siguiente se salta el numero', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const poule = Poules.buildPoule(0, ids);
    const marcar = (x, y, sx, sy) => {
      const bout = poule.bouts.find(t =>
        (t.aId === x && t.bId === y) || (t.aId === y && t.bId === x));
      if (bout.aId === x) { bout.scoreA = sx; bout.scoreB = sy; }
      else { bout.scoreA = sy; bout.scoreB = sx; }
      bout.status = 'played';
    };
    /* a, b y c se ganan en circulo por 5-3 y las tres ganan 5-0 a d:
       quedan con identicos V/M, indicador y TD. */
    marcar('a', 'b', 5, 3);
    marcar('b', 'c', 5, 3);
    marcar('c', 'a', 5, 3);
    marcar('a', 'd', 5, 0);
    marcar('b', 'd', 5, 0);
    marcar('c', 'd', 5, 0);

    const filas = Poules.standings([poule], ids);
    equal(filas.map(f => f.position), [1, 1, 1, 4],
      'las tres empatadas deberian compartir el 1er puesto y d quedar 4a');
    equal(filas.slice(0, 3).map(f => f.tied), [true, true, true],
      'las tres deberian venir marcadas como empatadas');
    equal(filas[3].tied, false, 'd no esta empatada con nadie');
  });

  /* ------------------------------------------------------------------ *
   * Ranking final
   * ------------------------------------------------------------------ */

  test('Solo las dos semifinalistas empatan: los cuartos van 5, 6, 7 y 8', () => {
    const clasificados = fakeIds(8, 's');
    const br = Bracket.build(clasificados);
    [0, 1, 2].forEach(r => br.rounds[r].matches.forEach(m => Bracket.setResult(br, m.id, 15, 10)));
    const orden = Bracket.finalRanking(br, clasificados);
    equal(orden.map(r => r.position), [1, 2, 3, 3, 5, 6, 7, 8], 'los puestos no son los esperados');
    assert(!orden.some(r => r.position === 4), 'no debería existir un 4º puesto');
  });

  /* Comprobado contra una competición real de la RFEE publicada en Engarde
     (ECC Burgos 2026, espada femenina): las cuatro eliminadas en cuartos
     salieron 5ª, 6ª, 7ª y 8ª, en el mismo orden que tenían tras las poules
     (puestos 1, 5, 6 y 15), no las cuatro empatadas en el 5º. */
  test('Dentro de una ronda se ordena por el puesto tras las poules', () => {
    const clasificados = fakeIds(8, 's');
    const br = Bracket.build(clasificados);
    [0, 1, 2].forEach(r => br.rounds[r].matches.forEach(m => Bracket.setResult(br, m.id, 15, 10)));

    /* Le damos la vuelta a la clasificación de poules: ahora s8 es la mejor. */
    const puestos = new Map();
    clasificados.forEach((id, i) => puestos.set(id, clasificados.length - i));

    const orden = Bracket.finalRanking(br, clasificados, puestos);
    const cuartos = orden.filter(r => r.position >= 5).sort((a, b) => a.position - b.position);

    /* No importa QUIÉN cae en cuartos (eso depende de la siembra), sino que
       entre ellas se ordenen de mejor a peor puesto de poules. */
    const comoQuedan = cuartos.map(r => puestos.get(r.fencerId));
    equal(comoQuedan, comoQuedan.slice().sort((a, b) => a - b),
      'las eliminadas en cuartos deberían ir por su puesto de poules');
    equal(cuartos.map(r => r.position), [5, 6, 7, 8],
      'las eliminadas en cuartos deberían ocupar los puestos 5 a 8');
  });

  test('Dos empatadas en las poules siguen empatadas en la clasificación final', () => {
    const clasificados = fakeIds(8, 's');
    const br = Bracket.build(clasificados);
    [0, 1, 2].forEach(r => br.rounds[r].matches.forEach(m => Bracket.setResult(br, m.id, 15, 10)));

    /* Las dos primeras eliminadas en cuartos vienen empatadas de las poules. */
    const orden0 = Bracket.finalRanking(br, clasificados);
    const enCuartos = orden0.filter(r => r.position >= 5).map(r => r.fencerId);

    const puestos = new Map();
    clasificados.forEach((id, i) => puestos.set(id, i + 1));
    puestos.set(enCuartos[1], puestos.get(enCuartos[0]));   // empate exacto

    const orden = Bracket.finalRanking(br, clasificados, puestos);
    const pos = id => orden.find(r => r.fencerId === id).position;
    equal(pos(enCuartos[0]), 5, 'la primera de cuartos debería ser 5ª');
    equal(pos(enCuartos[1]), 5, 'la empatada con ella debería ser 5ª también');
    equal(pos(enCuartos[2]), 7, 'la siguiente debería saltar al 7º');
    equal(pos(enCuartos[3]), 8, 'y la última, 8ª');
  });

  test('Los eliminados tras las poules van detrás, por su clasificación', () => {
    const todos = fakeIds(16, 'x');
    const br = Bracket.build(todos.slice(0, 8));
    [0, 1, 2].forEach(r => br.rounds[r].matches.forEach(m => Bracket.setResult(br, m.id, 15, 10)));
    const orden = Bracket.finalRanking(br, todos);
    equal(orden.length, 16, 'deberían aparecer los 16 tiradores');
    equal(orden.find(r => r.fencerId === 'x9').position, 9,
      'el mejor de los no clasificados debería quedar 9º');
    equal(orden.find(r => r.fencerId === 'x16').position, 16, 'el último debería quedar 16º');
  });

  /* ------------------------------------------------------------------ *
   * Puntos y ranking del club
   * ------------------------------------------------------------------ */

  test('La tabla de puntos por defecto reparte lo previsto', () => {
    const tabla = Ranking.defaultTable();
    equal(Ranking.pointsFor(tabla, 1), 20, 'el campeón debería llevarse 20');
    equal(Ranking.pointsFor(tabla, 2), 16, 'el finalista debería llevarse 16');
    equal(Ranking.pointsFor(tabla, 3), 12, 'los semifinalistas deberían llevarse 12');
    equal(Ranking.pointsFor(tabla, 5), 8, 'del 5º al 8º, 8 puntos');
    equal(Ranking.pointsFor(tabla, 8), 8, 'del 5º al 8º, 8 puntos');
    equal(Ranking.pointsFor(tabla, 9), 4, 'del 9º al 16º, 4 puntos');
    equal(Ranking.pointsFor(tabla, 17), 1, 'del 17º en adelante, 1 punto');
    equal(Ranking.pointsFor(tabla, 50), 1, 'del 17º en adelante, 1 punto');
  });

  test('Los tramos de la tabla se describen bien', () => {
    const tabla = Ranking.defaultTable();
    equal(tabla.map((_, i) => Ranking.rangeLabel(tabla, i)),
      ['1º', '2º', '3º-4º', '5º-8º', '9º-16º', 'resto'], 'las etiquetas de los tramos no cuadran');
  });

  test('Los dos terceros reciben los mismos puntos', () => {
    const tabla = Ranking.defaultTable();
    const puntos = Ranking.award([
      { fencerId: 'a', position: 1 }, { fencerId: 'b', position: 2 },
      { fencerId: 'c', position: 3 }, { fencerId: 'd', position: 3 }
    ], tabla);
    equal(puntos.find(p => p.fencerId === 'c').points, puntos.find(p => p.fencerId === 'd').points,
      'los dos terceros deberían empatar también en puntos');
  });

  test('El ranking del club: totales, competiciones jugadas y mejor puesto', () => {
    const tabla = Ranking.defaultTable();
    const comps = [
      { id: 'c1', name: 'Enero', date: '2026-01-10', results: Ranking.award([
        { fencerId: 'a', position: 1 }, { fencerId: 'b', position: 2 }, { fencerId: 'c', position: 3 }], tabla) },
      { id: 'c2', name: 'Febrero', date: '2026-02-10', results: Ranking.award([
        { fencerId: 'b', position: 1 }, { fencerId: 'c', position: 2 }, { fencerId: 'd', position: 3 }], tabla) }
    ];
    const filas = Ranking.club(comps);
    const porId = {};
    filas.forEach(r => { porId[r.fencerId] = r; });

    equal(porId.b.points, 16 + 20, 'b: 2º en enero y 1º en febrero');
    equal(porId.c.points, 12 + 16, 'c: 3º en enero y 2º en febrero');
    equal(porId.a.points, 20, 'a solo jugó una competición');
    equal(porId.a.competitions, 1, 'a debería figurar con una competición');
    equal(porId.b.competitions, 2, 'b debería figurar con dos competiciones');
    equal(porId.b.best, 1, 'el mejor puesto de b es 1º');
    equal(porId.c.best, 2, 'el mejor puesto de c es 2º');
    equal(porId.b.wins, 1, 'b ha ganado una competición');

    equal(filas.map(r => r.fencerId), ['b', 'c', 'a', 'd'], 'el orden del ranking no es por puntos');
    equal(filas.map(r => r.position), [1, 2, 3, 4], 'los puestos del ranking no son correlativos');
    equal(porId.b.history.map(h => h.name), ['Febrero', 'Enero'], 'el historial debería ir de más reciente a más antiguo');
  });

  test('Quitar una competición del cómputo cambia el ranking al momento', () => {
    const tabla = Ranking.defaultTable();
    const enero = { id: 'c1', name: 'Enero', date: '2026-01-10', results: Ranking.award([
      { fencerId: 'a', position: 1 }, { fencerId: 'b', position: 2 }], tabla) };
    const febrero = { id: 'c2', name: 'Febrero', date: '2026-02-10', results: Ranking.award([
      { fencerId: 'b', position: 1 }, { fencerId: 'a', position: 2 }], tabla) };

    equal(Ranking.club([enero, febrero]).map(r => r.points), [36, 36],
      'contando las dos, ambos deberían empatar a 36');
    equal(Ranking.club([enero]).map(r => r.fencerId + ':' + r.points), ['a:20', 'b:16'],
      'contando solo enero manda a');
    equal(Ranking.club([febrero]).map(r => r.fencerId + ':' + r.points), ['b:20', 'a:16'],
      'contando solo febrero manda b');
  });

  /* ------------------------------------------------------------------ *
   * De punta a punta
   * ------------------------------------------------------------------ */

  test('Una competición de 50 tiradores llega entera hasta el ranking', () => {
    const todos = fakeIds(50, 'f');
    const poules = Poules.build(todos, Poules.suggestPouleCount(50));
    poules.forEach(p => p.bouts.forEach((b, i) => {
      b.scoreA = i % 2 ? 5 : (i % 5);
      b.scoreB = i % 2 ? (i % 5) : 5;
      b.status = 'played';
    }));
    const clasificacion = Poules.standings(poules, todos);
    const orden = clasificacion.map(r => r.fencerId);

    const clasificados = orden.slice(0, 32);          // se elimina al resto
    const br = Bracket.build(clasificados);
    equal(br.size, 32, 'con 32 clasificados el cuadro debería ser de 32');
    for (let vuelta = 0; vuelta < 10 && !Bracket.isComplete(br); vuelta++) {
      br.rounds.forEach(round => round.matches.forEach(m => {
        if (m.aId && m.bId && m.status === 'pending') Bracket.setResult(br, m.id, 15, 12);
      }));
    }
    const final = Bracket.finalRanking(br, orden);
    equal(final.length, 50, 'deberían aparecer los 50 tiradores en el ranking final');
    equal(new Set(final.map(r => r.fencerId)).size, 50, 'hay tiradores repetidos en el ranking final');
    equal(final[0].position, 1, 'debería haber un campeón');

    const puntos = Ranking.award(final, Ranking.defaultTable());
    equal(puntos[0].points, 20, 'el campeón debería llevarse 20 puntos');
    equal(puntos.filter(p => p.position === 3).length, 2, 'debería haber dos terceros');
    assert(puntos.every(p => p.points > 0), 'todo el mundo debería puntuar algo');
  });

  function run() {
    return tests.map(t => {
      try { t.fn(); return { name: t.name, ok: true }; }
      catch (e) { return { name: t.name, ok: false, error: e.message }; }
    });
  }

  return { run: run, count: () => tests.length };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = EngineTests;
