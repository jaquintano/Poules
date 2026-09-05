/*
 * ranking.js — Puntos por posición y ranking histórico del club.
 *
 * Igual que poules.js y bracket.js: solo cálculo, sin pantalla ni datos
 * guardados.
 *
 * Idea importante: el ranking del club NO se guarda como un número que se va
 * sumando. Se calcula cada vez a partir de los resultados de las competiciones
 * guardadas. Así, si más adelante corriges un resultado, quitas a un tirador o
 * decides que una competición no cuente, el ranking se pone al día solo, sin
 * tener que "recalcular" nada a mano.
 */
const Ranking = (function () {
  'use strict';

  /*
   * Tabla de puntos por defecto. Cada tramo dice "hasta qué puesto llega" y
   * "cuántos puntos da". El último, con upTo null, es el resto de tiradores.
   *
   * Con esta tabla: 1º 20 · 2º 16 · 3º (los dos semifinalistas) 12 ·
   * 5º-8º 8 · 9º-16º 4 · resto 1.
   */
  const DEFAULT_TABLE = [
    { upTo: 1, points: 20 },
    { upTo: 2, points: 16 },
    { upTo: 4, points: 12 },
    { upTo: 8, points: 8 },
    { upTo: 16, points: 4 },
    { upTo: null, points: 1 }
  ];

  function defaultTable() {
    return DEFAULT_TABLE.map(row => ({ upTo: row.upTo, points: row.points }));
  }

  function pointsFor(table, position) {
    for (let i = 0; i < table.length; i++) {
      if (table[i].upTo === null || position <= table[i].upTo) return table[i].points;
    }
    return 0;
  }

  /* Texto del tramo: "1º", "2º", "3º-4º", "5º-8º", "resto". */
  function rangeLabel(table, i) {
    if (table[i].upTo === null) return 'resto';
    const from = (i === 0 ? 0 : table[i - 1].upTo) + 1;
    return from === table[i].upTo ? from + 'º' : from + 'º-' + table[i].upTo + 'º';
  }

  /*
   * Puntos de una competición: al ranking final (posición de cada tirador) le
   * aplica la tabla. Devuelve la misma lista con el campo `points` añadido.
   */
  function award(finalRanking, table) {
    return finalRanking.map(row => ({
      fencerId: row.fencerId,
      position: row.position,
      points: pointsFor(table, row.position)
    }));
  }

  /*
   * Ranking histórico. Recibe las competiciones que cuentan, cada una como
   * { id, name, date, results: [{ fencerId, position, points }] }.
   */
  function club(scored) {
    const totals = new Map();

    scored.forEach(comp => {
      comp.results.forEach(r => {
        if (!totals.has(r.fencerId)) {
          totals.set(r.fencerId, {
            fencerId: r.fencerId,
            points: 0,
            competitions: 0,
            best: null,
            wins: 0,
            history: []
          });
        }
        const row = totals.get(r.fencerId);
        row.points += r.points;
        row.competitions++;
        if (row.best === null || r.position < row.best) row.best = r.position;
        if (r.position === 1) row.wins++;
        row.history.push({
          competitionId: comp.id,
          name: comp.name,
          date: comp.date,
          position: r.position,
          points: r.points
        });
      });
    });

    const rows = Array.from(totals.values());
    rows.sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (a.best !== b.best) return a.best - b.best;
      return b.wins - a.wins;
    });
    rows.forEach((row, i) => {
      row.position = i + 1;
      row.history.sort((x, y) => (y.date || '').localeCompare(x.date || ''));
    });
    return rows;
  }

  /* Mapa tirador → puntos totales, para sembrar las poules por ranking. */
  function pointsMap(scored) {
    const map = new Map();
    club(scored).forEach(row => map.set(row.fencerId, row.points));
    return map;
  }

  return { DEFAULT_TABLE, defaultTable, pointsFor, rangeLabel, award, club, pointsMap };
})();
