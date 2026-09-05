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

  test('La recomendación busca poules de 5 a 7 tiradores', () => {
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
    equal(Bracket.seedSlots(8), [1, 8, 4, 5, 2, 7, 3, 6], 'la siembra de 8 no es la estándar');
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

  /* ------------------------------------------------------------------ *
   * Ranking final
   * ------------------------------------------------------------------ */

  test('Los dos semifinalistas quedan empatados en 3ª posición', () => {
    const clasificados = fakeIds(8, 's');
    const br = Bracket.build(clasificados);
    [0, 1, 2].forEach(r => br.rounds[r].matches.forEach(m => Bracket.setResult(br, m.id, 15, 10)));
    const orden = Bracket.finalRanking(br, clasificados);
    equal(orden.map(r => r.position), [1, 2, 3, 3, 5, 5, 5, 5], 'los puestos no son los esperados');
    assert(!orden.some(r => r.position === 4), 'no debería existir un 4º puesto');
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
