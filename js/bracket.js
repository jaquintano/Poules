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
   * Orden de siembra estándar (el mismo de los cuadros de tenis).
   * Devuelve, para cada hueco del cuadro, qué número de cabeza de serie va.
   * Ejemplo para 8: [1,8,4,5,2,7,3,6] → cruces 1-8, 4-5, 2-7, 3-6.
   * Así el 1 y el 2 solo pueden encontrarse en la final.
   */
  function seedSlots(size) {
    let slots = [1, 2];
    while (slots.length < size) {
      const n = slots.length * 2;
      const next = [];
      slots.forEach(s => { next.push(s); next.push(n + 1 - s); });
      slots = next;
    }
    return slots;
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
  function finalRanking(bracket, pouleOrder) {
    const result = [];
    const seedOf = new Map();
    bracket.seededIds.forEach((id, i) => seedOf.set(id, i + 1));

    const totalRounds = bracket.rounds.length;
    const finalMatch = bracket.rounds[totalRounds - 1].matches[0];
    const winner = finalMatch.winnerId;

    if (winner) {
      result.push({ fencerId: winner, position: 1 });
      const runnerUp = finalMatch.aId === winner ? finalMatch.bId : finalMatch.aId;
      if (runnerUp) result.push({ fencerId: runnerUp, position: 2 });
    }

    // Grupos de perdedores, de la ronda más avanzada hacia atrás.
    let nextPosition = 3;
    for (let r = totalRounds - 2; r >= 0; r--) {
      const losers = [];
      bracket.rounds[r].matches.forEach(m => {
        if (!m.winnerId || (m.status !== 'played' && m.status !== 'walkover')) return;
        const loser = m.aId === m.winnerId ? m.bId : m.aId;
        if (loser) losers.push(loser);
      });
      const groupSize = bracket.rounds[r].matches.length; // huecos teóricos del grupo
      losers.sort((x, y) => (seedOf.get(x) || 999) - (seedOf.get(y) || 999));
      losers.forEach(id => result.push({ fencerId: id, position: nextPosition }));
      nextPosition += groupSize;
    }

    // Tiradores que no pasaron a la directa (o cuyo cuadro no ha terminado).
    const placed = new Set(result.map(r => r.fencerId));
    let position = result.length + 1;
    pouleOrder.forEach(id => {
      if (placed.has(id)) return;
      result.push({ fencerId: id, position: position });
      placed.add(id);
      position++;
    });

    return result;
  }

  return {
    sizeFor, seedSlots, build, recalculate, setResult, setWalkover,
    applyWithdrawal, findMatch, isResolved,
    champion, isComplete, progress, finalRanking, roundName
  };
})();
