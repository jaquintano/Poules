/*
 * poules.js — Motor de la fase de poules.
 *
 * Todo lo que hay aquí son funciones "puras": reciben datos y devuelven datos.
 * No tocan la pantalla ni la base de datos, así que se pueden comprobar solas.
 */
const Poules = (function () {
  'use strict';

  /*
   * Orden oficial de asaltos dentro de una poule (convención FIE).
   * Los números son POSICIONES dentro de la poule (1 = primer tirador de la
   * poule), no identificadores de tirador. Sirve para que nadie tenga que
   * tirar dos asaltos seguidos y para repartir el descanso.
   */
  const BOUT_ORDERS = {
    3: [[1,2],[1,3],[2,3]],
    4: [[1,4],[2,3],[1,3],[2,4],[3,4],[1,2]],
    5: [[1,2],[3,4],[5,1],[2,3],[5,4],[1,3],[2,5],[4,1],[3,5],[4,2]],
    6: [[1,2],[4,5],[2,3],[5,6],[3,1],[6,4],[2,5],[1,4],[5,3],[1,6],[4,2],[3,6],[5,1],[3,4],[6,2]],
    7: [[1,4],[2,5],[3,6],[7,1],[5,4],[2,3],[6,7],[5,1],[4,3],[6,2],[5,7],[3,1],[4,6],[7,2],[3,5],[1,6],[2,4],[7,3],[6,5],[1,2],[4,7]]
  };

  /* Round-robin genérico para tamaños fuera de la tabla oficial (8, 9, ...). */
  function genericOrder(size) {
    const pairs = [];
    for (let i = 1; i <= size; i++) {
      for (let j = i + 1; j <= size; j++) pairs.push([i, j]);
    }
    return pairs;
  }

  function boutOrder(size) {
    return (BOUT_ORDERS[size] || genericOrder(size)).map(p => p.slice());
  }

  /*
   * Reparto de tamaños: dados N tiradores y P poules, devuelve el tamaño de
   * cada poule. Las primeras poules son las más grandes.
   */
  function pouleSizes(n, p) {
    const base = Math.floor(n / p);
    const extra = n % p;
    const sizes = [];
    for (let i = 0; i < p; i++) sizes.push(base + (i < extra ? 1 : 0));
    return sizes;
  }

  /*
   * Sugerencia de número de poules. Ideal 6-7 tiradores por poule, aceptable
   * de 5 a 7. Si con ningún reparto se consigue que TODAS las poules queden
   * dentro de 5-7, se elige el reparto cuya media se acerque más a 6,5.
   */
  /*
   * Se admiten poules de 4 a 9 tiradores. Un club pequeño a veces prefiere
   * una poule larga (menos jornadas, más asaltos por cabeza) y otras veces
   * varias cortas, según el tiempo que haya. Se ofrecen todas las formas
   * posibles dentro de ese margen.
   *
   * Lo que se PREFIERE sigue siendo 6 o 7 por poule: los repartos que más
   * aprovechan ese tamaño se ponen los primeros.
   */
  const MIN_SIZE = 4, MAX_SIZE = 9;
  const IDEAL_MIN = 6, IDEAL_MAX = 7, IDEAL = 6.5;

  /*
   * Cuántos tiradores quedan en poules del tamaño ideal (6 o 7). Es la
   * medida de "cuánto aprovecha" un reparto: cuanto más alto, mejor.
   */
  function idealUse(sizes) {
    return sizes.reduce((acc, s) => acc + (s >= IDEAL_MIN && s <= IDEAL_MAX ? s : 0), 0);
  }

  /* Un reparto es válido si todas sus poules caben en el margen admitido. */
  function validLayout(sizes) {
    return sizes.length > 0 && sizes.every(s => s >= MIN_SIZE && s <= MAX_SIZE);
  }

  /*
   * Ordena los repartos: delante los que más aprovechan las poules de 6 o 7
   * y, a igualdad, los que dejan las poules más cerca de ese tamaño.
   */
  function compareLayouts(a, b) {
    const usoA = idealUse(a.sizes), usoB = idealUse(b.sizes);
    if (usoA !== usoB) return usoB - usoA;
    const devA = Math.abs(a.sizes.reduce((x, y) => x + y, 0) / a.count - IDEAL);
    const devB = Math.abs(b.sizes.reduce((x, y) => x + y, 0) / b.count - IDEAL);
    if (devA !== devB) return devA - devB;
    return a.count - b.count;
  }

  /* El reparto recomendado es, sencillamente, el primero de la lista. */
  function suggestPouleCount(n) {
    const opciones = layoutOptions(n);
    return opciones.length ? opciones[0].count : 1;
  }

  /*
   * Reparto en serpentina. `orderedIds` viene ordenado de mejor a peor según
   * el ranking histórico (o barajado al azar si no hay ranking).
   *
   * Se recorre poule por poule de izquierda a derecha en la primera vuelta,
   * de derecha a izquierda en la segunda, y así sucesivamente, saltando las
   * poules que ya están llenas. Así ninguna poule queda mucho más fuerte.
   */
  function serpentineSlots(sizes) {
    const slots = [];
    const maxSize = Math.max.apply(null, sizes);
    for (let row = 0; row < maxSize; row++) {
      const indexes = sizes.map((_, i) => i).filter(i => sizes[i] > row);
      if (row % 2 === 1) indexes.reverse();
      indexes.forEach(i => slots.push(i));
    }
    return slots;
  }

  /*
   * Todas las formas de repartir n tiradores en poules de 4 a 9, ordenadas
   * de mejor a peor: primero las que más aprovechan las poules de 6 o 7.
   * La primera de la lista es la recomendada.
   */
  function layoutOptions(n) {
    if (n < 2) return [];
    const opciones = [];
    for (let p = 1; p <= n; p++) {
      const sizes = pouleSizes(n, p);
      if (validLayout(sizes)) opciones.push({ count: p, sizes: sizes, suggested: false });
    }
    /* Con muy pocos tiradores puede no caber ningún reparto: una poule y ya. */
    if (!opciones.length) opciones.push({ count: 1, sizes: pouleSizes(n, 1), suggested: false });
    opciones.sort(compareLayouts);
    opciones[0].suggested = true;
    return opciones;
  }

  function distribute(orderedIds, sizes) {
    const groups = sizes.map(() => []);
    const slots = serpentineSlots(sizes);
    orderedIds.forEach((id, i) => {
      const target = slots[i];
      if (target !== undefined) groups[target].push(id);
    });
    return groups;
  }

  function shuffle(ids) {
    const a = ids.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* Crea el objeto poule completo, con todos sus asaltos pendientes. */
  function buildPoule(index, fencerIds) {
    return {
      id: 'P' + (index + 1),
      name: 'Poule ' + (index + 1),
      fencerIds: fencerIds.slice(),
      bouts: boutOrder(fencerIds.length).map(([a, b], i) => ({
        id: 'P' + (index + 1) + '-' + (i + 1),
        aId: fencerIds[a - 1],
        bId: fencerIds[b - 1],
        scoreA: null,
        scoreB: null,
        status: 'pending' // pending | played | void (no disputado)
      }))
    };
  }

  function build(orderedIds, pouleCount) {
    const sizes = pouleSizes(orderedIds.length, pouleCount);
    return distribute(orderedIds, sizes).map((ids, i) => buildPoule(i, ids));
  }

  /*
   * Clasificación de una poule (o de varias juntas).
   * Criterios, de más a menos importante:
   *   1. V/M  — victorias entre asaltos disputados
   *   2. IND  — indicador: tocados dados menos recibidos
   *   3. TD   — tocados dados
   */
  function emptyRow(fencerId) {
    return { fencerId, V: 0, M: 0, TD: 0, TR: 0, ratio: 0, ind: 0, tied: false };
  }

  function statsFor(poules, fencerIds) {
    const rows = new Map();
    fencerIds.forEach(id => rows.set(id, emptyRow(id)));
    poules.forEach(poule => {
      poule.bouts.forEach(bout => {
        if (bout.status !== 'played') return;
        const ra = rows.get(bout.aId), rb = rows.get(bout.bId);
        if (!ra || !rb) return;
        ra.M++; rb.M++;
        ra.TD += bout.scoreA; ra.TR += bout.scoreB;
        rb.TD += bout.scoreB; rb.TR += bout.scoreA;
        if (bout.scoreA > bout.scoreB) ra.V++;
        else if (bout.scoreB > bout.scoreA) rb.V++;
      });
    });
    rows.forEach(r => {
      r.ratio = r.M > 0 ? r.V / r.M : 0;
      r.ind = r.TD - r.TR;
    });
    return rows;
  }

  function compare(a, b) {
    if (b.ratio !== a.ratio) return b.ratio - a.ratio;
    if (b.ind !== a.ind) return b.ind - a.ind;
    return b.TD - a.TD;
  }

  function sameRank(a, b) {
    return a.ratio === b.ratio && a.ind === b.ind && a.TD === b.TD;
  }

  /*
   * Devuelve las filas ordenadas. Las que empatan exactamente en los tres
   * criterios se marcan con `tied: true` para que la app avise al organizador
   * (en un torneo de club se resuelve a mano: sorteo o asalto de desempate).
   */
  function standings(poules, fencerIds) {
    const rows = Array.from(statsFor(poules, fencerIds).values());
    rows.sort(compare);
    rows.forEach((row, i) => {
      const prev = rows[i - 1], next = rows[i + 1];
      row.tied = !!((prev && sameRank(prev, row)) || (next && sameRank(next, row)));
      /* Como en las hojas oficiales: dos empatadas en los tres criterios
         comparten puesto y la siguiente se salta el número (1, 2, 2, 4...).
         La clasificación final hereda estos empates. */
      row.position = (prev && sameRank(prev, row)) ? prev.position : i + 1;
    });
    return rows;
  }

  /* ------------------------------------------------------------------ *
   * Incorporaciones y bajas con la competición ya empezada
   * ------------------------------------------------------------------ */

  /* Siguiente número libre para el identificador de un asalto nuevo. */
  function nextBoutNumber(poule) {
    let max = 0;
    poule.bouts.forEach(b => {
      const m = /-(\d+)$/.exec(b.id);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    return max + 1;
  }

  /*
   * Incorporar tarde a un tirador a una poule ya empezada.
   * Los asaltos ya jugados NO se tocan: solo se añaden los que le faltan
   * contra cada uno de los que ya estaban, y quedan pendientes.
   */
  function addFencerToPoule(poule, fencerId) {
    if (poule.fencerIds.indexOf(fencerId) >= 0) return poule;
    let n = nextBoutNumber(poule);
    const rivals = poule.fencerIds.slice();
    poule.fencerIds.push(fencerId);
    rivals.forEach(rivalId => {
      poule.bouts.push({
        id: poule.id + '-' + (n++),
        aId: fencerId,
        bId: rivalId,
        scoreA: null,
        scoreB: null,
        status: 'pending'
      });
    });
    return poule;
  }

  /* La poule con menos tiradores: la que menos se desequilibra al añadir uno. */
  function emptiestPoule(poules) {
    return poules.reduce((best, p) => (!best || p.fencerIds.length < best.fencerIds.length ? p : best), null);
  }

  /*
   * Retirar a un tirador de la competición.
   *
   * Sus asaltos aún no jugados pasan a "no disputado" (void) y dejan de
   * contar. Los ya jugados se mantienen por defecto, igual que hace la
   * reglamentación con quien no termina una prueba; con keepPlayed a false
   * se borran también.
   */
  function withdraw(poules, fencerId, keepPlayed) {
    poules.forEach(poule => poule.bouts.forEach(b => {
      if (b.aId !== fencerId && b.bId !== fencerId) return;
      if (b.status === 'pending') {
        b.status = 'void';
      } else if (b.status === 'played' && !keepPlayed) {
        b.status = 'void';
        b.scoreA = null;
        b.scoreB = null;
      }
    }));
    return poules;
  }

  /*
   * Deshacer una retirada: los asaltos que quedaron sin disputar vuelven a
   * estar pendientes. Los resultados que se hubieran borrado no se pueden
   * recuperar.
   */
  function reinstate(poules, fencerId) {
    poules.forEach(poule => poule.bouts.forEach(b => {
      if (b.aId !== fencerId && b.bId !== fencerId) return;
      if (b.status === 'void') b.status = 'pending';
    }));
    return poules;
  }

  function pouleOf(poules, fencerId) {
    return poules.find(p => p.fencerIds.indexOf(fencerId) >= 0) || null;
  }

  function isComplete(poules) {
    return poules.every(p => p.bouts.every(b => b.status !== 'pending'));
  }

  function progress(poules) {
    let done = 0, total = 0;
    poules.forEach(p => p.bouts.forEach(b => { total++; if (b.status !== 'pending') done++; }));
    return { done, total };
  }

  return {
    BOUT_ORDERS, boutOrder, pouleSizes, idealUse, suggestPouleCount, layoutOptions, distribute, shuffle,
    build, buildPoule, standings, statsFor, compare, isComplete, progress,
    addFencerToPoule, emptiestPoule, withdraw, reinstate, pouleOf,
    MIN_SIZE, MAX_SIZE, IDEAL_MIN, IDEAL_MAX
  };
})();
