/*
 * bracket.js — Motor del cuadro de eliminación directa y del ranking final.
 * Igual que poules.js: solo funciones puras, sin pantalla ni base de datos.
 */
const Bracket = (function () {
  'use strict';

  /*
   * Un combate está resuelto si se ha jugado, si alguien pasó exento, o si
   * el rival se retiró de la competición (walkover: pasa sin combatir).
   */
  function isResolved(match) {
    return match.status === 'played' || match.status === 'bye' || match.status === 'walkover';
  }

  /* Siguiente potencia de dos igual o mayor que n (mínimo 2). */
  function sizeFor(n) {
    let s = 2;
    while (s < n) s *= 2;
    return s;
  }

  /*
   * Colocación de los cabezas de serie en el cuadro, como en los tablones
   * oficiales (deducido de los tablones de 16 y de 64 del ECC Burgos 2026
   * publicados en Engarde, y comprobado contra los dos).
   *
   * La 1 va arriba del todo y la 2 abajo del todo. Se construye doblando el
   * cuadro: cada hueco se parte en dos y se le añade su pareja (la que suma
   * el tamaño del cuadro más uno), pero ALTERNANDO cuál de las dos va arriba.
   * Esa alternancia es lo que manda a la 2 hasta el fondo; sin ella se queda
   * en mitad del cuadro.
   *
   *   2  -> 1, 2
   *   4  -> 1, 4, 3, 2
   *   8  -> 1, 8, 5, 4, 3, 6, 7, 2
   *   16 -> 1, 16, 9, 8, 5, 12, 13, 4, 3, 14, 11, 6, 7, 10, 15, 2
   *
   * Los emparejamientos no cambian (la 1 contra la última, etc.): lo único
   * que cambia es en qué altura del tablón se dibuja cada uno.
   */
  function seedSlots(size) {
    let slots = [1, 2];
    while (slots.length < size) {
      const total = slots.length * 2 + 1;
      const next = [];
      slots.forEach((s, i) => {
        if (i % 2 === 0) { next.push(s); next.push(total - s); }
        else { next.push(total - s); next.push(s); }
      });
      slots = next;
    }
    return slots;
  }

  /*
   * A qué cuarto del cuadro pertenece un combate, para pintarlo del color
   * que usan los tablones oficiales: azul, amarillo, verde y rojo de arriba
   * abajo. Desde semifinales los cuartos se juntan y va en morado.
   * Devuelve 1..4, o 0 cuando ya no hay cuartos que distinguir.
   */
  function quarterOf(bracket, roundIndex, matchIndex) {
    const enLaRonda = bracket.rounds[roundIndex].matches.length;
    if (bracket.size < 8 || enLaRonda < 4) return 0;
    return Math.floor(matchIndex / (enLaRonda / 4)) + 1;
  }

  function roundName(matchesInRound, totalRounds, roundIndex) {
    if (matchesInRound === 1) return 'Final';
    if (matchesInRound === 2) return 'Semifinales';
    if (matchesInRound === 4) return 'Cuartos de final';
    return 'Tabla de ' + (matchesInRound * 2);
  }

  /*
   * Construye el cuadro a partir de los clasificados YA ORDENADOS
   * (el primero de la lista es el cabeza de serie nº 1).
   * Los huecos que sobran son exentos ("byes") y los reciben los mejor
   * clasificados, así que sus rivales de primera ronda no existen y pasan solos.
   */
  /*
   * Vuelve a colocar un cuadro YA GUARDADO con la siembra actual.
   *
   * Hace falta porque el cuadro se guarda montado: una competición creada
   * antes de cambiar la siembra se queda con la colocación vieja para
   * siempre, y en el móvil se seguía viendo la 2 en mitad del tablón.
   *
   * Solo toca cuadros que no han empezado. Si ya hay algún combate jugado
   * no se mueve nada: los resultados van atados a la casilla, y recolocar
   * a media competición los mezclaría. Devuelve true si ha recolocado.
   */
  function reseed(bracket) {
    if (!bracket || !bracket.seededIds || !bracket.rounds) return false;
    const jugado = bracket.rounds.some(r => r.matches.some(m => m.status === 'played'));
    if (jugado) return false;

    const ids = bracket.seededIds;
    const slots = seedSlots(bracket.size).map(seed => (seed <= ids.length ? ids[seed - 1] : null));

    const primera = bracket.rounds[0].matches;
    let cambia = false;
    primera.forEach((m, i) => {
      if (m.aId !== slots[i * 2] || m.bId !== slots[i * 2 + 1]) cambia = true;
    });
    if (!cambia) return false;

    primera.forEach((m, i) => {
      m.aId = slots[i * 2];
      m.bId = slots[i * 2 + 1];
      m.scoreA = null; m.scoreB = null; m.winnerId = null; m.status = 'pending';
    });
    // Las rondas siguientes se rehacen solas a partir de la primera.
    bracket.rounds.slice(1).forEach(r => r.matches.forEach(m => {
      m.aId = null; m.bId = null;
      m.scoreA = null; m.scoreB = null; m.winnerId = null; m.status = 'pending';
    }));
    recalculate(bracket);
    return true;
  }

  function build(seededIds) {
    const n = seededIds.length;
    const size = sizeFor(n);
    const slots = seedSlots(size).map(seed => (seed <= n ? seededIds[seed - 1] : null));

    const rounds = [];
    let matchesInRound = size / 2;
    let roundIndex = 0;
    while (matchesInRound >= 1) {
      const matches = [];
      for (let i = 0; i < matchesInRound; i++) {
        matches.push({
          id: 'R' + roundIndex + 'M' + i,
          round: roundIndex,
          index: i,
          aId: roundIndex === 0 ? slots[i * 2] : null,
          bId: roundIndex === 0 ? slots[i * 2 + 1] : null,
          scoreA: null,
          scoreB: null,
          winnerId: null,
          status: 'pending' // pending | played | bye
        });
      }
      rounds.push({ index: roundIndex, name: roundName(matchesInRound, 0, roundIndex), matches });
      matchesInRound /= 2;
      roundIndex++;
    }

    const bracket = { size, seededIds: seededIds.slice(), rounds };
    recalculate(bracket);
    return bracket;
  }

  /*
   * Recalcula todo el cuadro: propaga ganadores a la ronda siguiente y
   * resuelve automáticamente los exentos. Se llama cada vez que se guarda
   * o se corrige un resultado, así que corregir un resultado antiguo
   * arrastra el cambio hacia adelante sin dejar el cuadro incoherente.
   */
  function recalculate(bracket) {
    bracket.rounds.forEach((round, r) => {
      round.matches.forEach((m, i) => {
        if (r > 0) {
          const prev = bracket.rounds[r - 1].matches;
          const newA = prev[i * 2].winnerId;
          const newB = prev[i * 2 + 1].winnerId;
          // Si cambian los participantes, el resultado guardado ya no vale.
          if (m.aId !== newA || m.bId !== newB) {
            m.scoreA = null; m.scoreB = null; m.status = 'pending';
          }
          m.aId = newA; m.bId = newB;
        }

        /*
         * Exento: hay un tirador y el hueco de enfrente está vacío. Solo
         * cuenta en la PRIMERA ronda, que es donde sobran huecos porque el
         * cuadro es mayor que el número de clasificados. En las rondas
         * siguientes un hueco vacío significa "todavía sin decidir", no
         * un pase gratis.
         */
        if (r === 0 && (m.aId || m.bId) && !(m.aId && m.bId)) {
          m.winnerId = m.aId || m.bId;
          m.status = 'bye';
          m.scoreA = null;
          m.scoreB = null;
          return;
        }
        if (!m.aId || !m.bId) {
          m.winnerId = null;
          m.status = 'pending';
          m.scoreA = null;
          m.scoreB = null;
          return;
        }

        if (m.status === 'bye') m.status = 'pending';

        // Walkover: el ganador está fijado a mano porque el rival se retiró.
        if (m.status === 'walkover') {
          if (m.winnerId !== m.aId && m.winnerId !== m.bId) {
            m.status = 'pending';
            m.winnerId = null;
          }
          return;
        }

        if (m.status === 'played' && m.scoreA !== null && m.scoreB !== null && m.scoreA !== m.scoreB) {
          m.winnerId = m.scoreA > m.scoreB ? m.aId : m.bId;
        } else {
          m.winnerId = null;
          if (m.status === 'played') m.status = 'pending';
        }
      });
    });
    return bracket;
  }

  function setResult(bracket, matchId, scoreA, scoreB) {
    const match = findMatch(bracket, matchId);
    if (!match) throw new Error('Combate no encontrado: ' + matchId);
    if (scoreA === scoreB) throw new Error('En eliminación directa no puede haber empate.');
    match.scoreA = scoreA;
    match.scoreB = scoreB;
    match.status = 'played';
    recalculate(bracket);
    return bracket;
  }

  /*
   * El rival se ha retirado de la competición: el otro pasa de ronda sin
   * combatir y el combate se queda sin marcador.
   */
  function setWalkover(bracket, matchId, winnerId) {
    const match = findMatch(bracket, matchId);
    if (!match) throw new Error('Combate no encontrado: ' + matchId);
    if (winnerId !== match.aId && winnerId !== match.bId) {
      throw new Error('El ganador no está en ese combate.');
    }
    match.scoreA = null;
    match.scoreB = null;
    match.winnerId = winnerId;
    match.status = 'walkover';
    recalculate(bracket);
    return bracket;
  }

  /*
   * Da por resueltos todos los combates pendientes en los que aparezca un
   * tirador retirado: su rival pasa de ronda.
   */
  function applyWithdrawal(bracket, fencerId) {
    for (let pass = 0; pass < bracket.rounds.length; pass++) {
      let changed = false;
      bracket.rounds.forEach(round => round.matches.forEach(m => {
        if (isResolved(m) || !m.aId || !m.bId) return;
        if (m.aId !== fencerId && m.bId !== fencerId) return;
        const rival = m.aId === fencerId ? m.bId : m.aId;
        if (rival === fencerId) return;
        m.scoreA = null;
        m.scoreB = null;
        m.winnerId = rival;
        m.status = 'walkover';
        changed = true;
      }));
      recalculate(bracket);
      if (!changed) break;
    }
    return bracket;
  }

  function findMatch(bracket, matchId) {
    for (const round of bracket.rounds) {
      const m = round.matches.find(x => x.id === matchId);
      if (m) return m;
    }
    return null;
  }

  function champion(bracket) {
    const last = bracket.rounds[bracket.rounds.length - 1];
    return last.matches[0].winnerId;
  }

  function isComplete(bracket) {
    return !!champion(bracket);
  }

  /*
   * En un cuadro de eliminación directa siempre se juegan (clasificados - 1)
   * combates, pase lo que pase con los exentos: cada combate elimina a uno.
   */
  function progress(bracket) {
    let done = 0;
    bracket.rounds.forEach(r => r.matches.forEach(m => {
      if (m.status === 'played' || m.status === 'walkover') done++;
    }));
    return { done, total: Math.max(0, bracket.seededIds.length - 1) };
  }

  /*
   * Ranking final de la competición.
   *
   * - Campeón: 1º. Perdedor de la final: 2º.
   * - Los dos perdedores de semifinales quedan EMPATADOS en 3º (no hay
   *   combate por el tercer puesto), y por tanto con los mismos puntos.
   * - Los perdedores de cada ronda anterior comparten posición de grupo
   *   (5º, 9º, 17º...) y dentro del grupo se ordenan por su cabeza de serie.
   * - Los que no llegaron a la directa van detrás, por orden de la
   *   clasificación de poules.
   *
   * `pouleOrder` es la lista completa de tiradores ordenada tras las poules.
   */
  /*
   * Clasificación final, siguiendo las hojas oficiales (deducido de una
   * competición real de la RFEE publicada en Engarde):
   *
   *  - 1ª la campeona y 2ª la finalista.
   *  - Las dos semifinalistas COMPARTEN el tercer puesto: no hay combate por
   *    el tercero, así que no se desempatan.
   *  - De ahí hacia atrás, las eliminadas en una misma ronda ocupan puestos
   *    CONSECUTIVOS Y DISTINTOS (5, 6, 7, 8...), ordenadas por su puesto en
   *    la clasificación tras las poules.
   *  - Si dos venían empatadas de las poules, siguen empatadas aquí, y la
   *    siguiente se salta el número.
   *  - Detrás, las que no pasaron a la directa, por orden de poules.
   *
   * `poulePos` es opcional: un Map (o un objeto) de id -> puesto tras las
   * poules. Si no se pasa, se usa el orden de `pouleOrder`.
   */
  function finalRanking(bracket, pouleOrder, poulePos) {
    const result = [];

    const posOf = (function () {
      const m = new Map();
      if (poulePos instanceof Map) poulePos.forEach((v, k) => m.set(k, v));
      else if (poulePos) Object.keys(poulePos).forEach(k => m.set(k, poulePos[k]));
      (pouleOrder || []).forEach((id, i) => { if (!m.has(id)) m.set(id, i + 1); });
      return id => (m.has(id) ? m.get(id) : 9999);
    })();

    /* Reparte puestos consecutivos desde el primero libre, respetando los
       empates que las tiradoras ya traían de las poules. */
    function pushGroup(ids) {
      const base = result.length + 1;
      let prevPoule = null, prevPos = null;
      ids.forEach((id, i) => {
        const pp = posOf(id);
        const pos = (prevPoule !== null && pp === prevPoule) ? prevPos : base + i;
        result.push({ fencerId: id, position: pos });
        prevPoule = pp;
        prevPos = pos;
      });
    }

    const totalRounds = bracket.rounds.length;
    const finalMatch = bracket.rounds[totalRounds - 1].matches[0];
    const winner = finalMatch.winnerId;

    if (winner) {
      result.push({ fencerId: winner, position: 1 });
      const runnerUp = finalMatch.aId === winner ? finalMatch.bId : finalMatch.aId;
      if (runnerUp) result.push({ fencerId: runnerUp, position: 2 });
    }

    // Grupos de perdedoras, de la ronda más avanzada hacia atrás.
    for (let r = totalRounds - 2; r >= 0; r--) {
      const losers = [];
      bracket.rounds[r].matches.forEach(m => {
        if (!m.winnerId || (m.status !== 'played' && m.status !== 'walkover')) return;
        const loser = m.aId === m.winnerId ? m.bId : m.aId;
        if (loser) losers.push(loser);
      });
      if (!losers.length) continue;

      losers.sort((x, y) => posOf(x) - posOf(y));

      if (r === totalRounds - 2) {
        // Semifinales: las dos comparten el tercer puesto.
        const pos = result.length + 1;
        losers.forEach(id => result.push({ fencerId: id, position: pos }));
      } else {
        pushGroup(losers);
      }
    }

    // Las que no pasaron a la directa (o si el cuadro no ha terminado).
    const placed = new Set(result.map(r => r.fencerId));
    pushGroup((pouleOrder || []).filter(id => !placed.has(id)));

    return result;
  }

  return {
    sizeFor, seedSlots, quarterOf, build, reseed, recalculate, setResult, setWalkover,
    applyWithdrawal, findMatch, isResolved,
    champion, isComplete, progress, finalRanking, roundName
  };
})();
