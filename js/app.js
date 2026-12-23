/*
 * app.js — La aplicación: pantallas, botones y guardado.
 *
 * El cálculo de verdad (poules, clasificación, cuadro) vive en poules.js y
 * bracket.js. Aquí solo se pinta la pantalla y se guardan los datos.
 */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Versión
   * ------------------------------------------------------------------ *
   * Sube de uno en uno con cada cambio que se publica, y se enseña abajo
   * del todo en la pantalla principal. Sirve para saber qué versión tienes
   * delante en el móvil, que con la caché no siempre es la última.
   *
   * IMPORTANTE al tocar esto: sube también CACHE_VERSION en sw.js al mismo
   * número ('poules-v10'), o el móvil seguirá sirviendo los ficheros viejos.
   */
  const APP_VERSION = 19;
  const APP_VERSION_DATE = '2026-12-23';

  /* ------------------------------------------------------------------ *
   * Estado
   * ------------------------------------------------------------------ */

  // deRound = null significa "seguir automáticamente a la ronda en juego".
  const state = {
    screen: 'home', tab: 'poules', pouleIndex: 0, deRound: null,
    lateAdd: false,       // panel de "llega tarde" abierto
    editPoints: false     // editor de la tabla de puntos abierto
  };
  let fencers = [];        // todos los tiradores del club
  let competitions = [];   // resumen de todas las competiciones
  let comp = null;         // la competición abierta ahora mismo
  let draft = null;        // borrador de "competición nueva"

  const $ = sel => document.querySelector(sel);
  const main = $('#main');
  const bottom = $('#bottom');

  /* ------------------------------------------------------------------ *
   * Utilidades
   * ------------------------------------------------------------------ */

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function fencerById(id) {
    return fencers.find(f => f.id === id) || null;
  }

  /*
   * Los tiradores dados de baja siguen guardados para que las competiciones
   * de antes sigan enseñando su nombre, pero desaparecen de la lista del
   * club, de los participantes elegibles y del ranking.
   */
  function activeFencers() {
    return fencers.filter(f => !f.retired);
  }

  function nameOf(id) {
    const f = fencerById(id);
    if (!f) return '(desconocido)';
    return f.nickname ? f.nickname : f.name;
  }

  function fullNameOf(id) {
    const f = fencerById(id);
    return f ? f.name : '(desconocido)';
  }

  function todayISO() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function formatDate(iso) {
    if (!iso) return '';
    const parts = iso.split('-');
    if (parts.length !== 3) return iso;
    return parts[2] + '/' + parts[1] + '/' + parts[0];
  }

  let toastTimer = null;
  function toast(msg) {
    const old = document.querySelector('.toast');
    if (old) old.remove();
    const div = document.createElement('div');
    div.className = 'toast';
    div.textContent = msg;
    document.body.appendChild(div);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => div.remove(), 2600);
  }

  /* ------------------------------------------------------------------ *
   * Guardado
   * ------------------------------------------------------------------ */

  /* Borra la competición abierta, con un aviso claro de lo que se pierde. */
  function deleteCompetition() {
    closeMenu();
    if (!comp) return;
    const cuenta = comp.countsForRanking !== false && comp.bracket &&
      Bracket.isComplete(comp.bracket);
    if (!confirm('¿Borrar la competición "' + comp.name + '"?\n\n' +
      'Se pierden sus poules, su cuadro y sus resultados. Esto no se puede deshacer.' +
      (cuenta ? '\n\nAdemás, dejará de contar para el ranking del club.' : ''))) return;

    const id = comp.id;
    DB.remove('competitions', id).then(() => {
      competitions = competitions.filter(c => c.id !== id);
      comp = null;
      state.screen = 'home';
      state.tab = 'poules';
      render();
      toast('Competición borrada');
    });
  }

  function saveComp() {
    if (!comp) return Promise.resolve();
    comp.updatedAt = Date.now();
    const i = competitions.findIndex(c => c.id === comp.id);
    if (i >= 0) competitions[i] = comp; else competitions.push(comp);
    return DB.put('competitions', comp);
  }

  function saveFencer(f) {
    const i = fencers.findIndex(x => x.id === f.id);
    if (i >= 0) fencers[i] = f; else fencers.push(f);
    return DB.put('fencers', f);
  }

  /* ------------------------------------------------------------------ *
   * Siembra: orden de los tiradores antes de repartir las poules
   * ------------------------------------------------------------------ */

  function pointsTableOf(c) {
    return (c.config && c.config.pointsTable) || Ranking.defaultTable();
  }

  /*
   * Puesto de cada tirador en la clasificación tras las poules, con los
   * empates compartiendo número. La clasificación final los hereda: dos que
   * empataran en las poules y cayeran en la misma ronda quedan empatadas.
   */
  function poulePositions(c) {
    const map = new Map();
    Poules.standings(c.poules || [], c.participantIds || [])
      .forEach(r => map.set(r.fencerId, r.position));
    return map;
  }

  /* El ranking final de una competición, con los puntos ya aplicados. */
  function competitionResults(c) {
    if (!c.bracket || !Bracket.isComplete(c.bracket)) return null;
    const orden = Bracket.finalRanking(c.bracket, c.pouleOrder, poulePositions(c));
    return Ranking.award(orden, pointsTableOf(c));
  }

  /*
   * Competiciones que cuentan para el ranking del club: las terminadas que el
   * organizador no haya excluido. No se guarda ningún total: se recalcula
   * cada vez, así que corregir un resultado o quitar a alguien de una
   * competición ya puntuada actualiza el ranking solo.
   */
  function scoredCompetitions() {
    /* Quien está de baja no cuenta para el ranking del club. */
    const bajas = fencers.filter(f => f.retired).map(f => f.id);
    return competitions
      .filter(c => c.countsForRanking !== false && c.bracket && Bracket.isComplete(c.bracket))
      .map(c => ({
        id: c.id, name: c.name, date: c.date,
        results: (competitionResults(c) || []).filter(r => bajas.indexOf(r.fencerId) < 0)
      }));
  }

  function clubPointsMap() {
    return Ranking.pointsMap(scoredCompetitions());
  }

  /*
   * Si hay ranking histórico, se ordena de mejor a peor para repartir en
   * serpentina. Si nadie tiene puntos todavía, el reparto es aleatorio. Se
   * baraja antes de ordenar para que los empatados a puntos no caigan
   * siempre en el mismo sitio.
   */
  function seedOrder(ids) {
    const points = clubPointsMap();
    const pts = id => points.get(id) || 0;
    if (!ids.some(id => pts(id) > 0)) return Poules.shuffle(ids);
    return Poules.shuffle(ids).sort((a, b) => pts(b) - pts(a));
  }

  /* ------------------------------------------------------------------ *
   * Pantalla: inicio
   * ------------------------------------------------------------------ */

  function renderHome() {
    setHeader('Poules', 'Competiciones de esgrima', false);

    const list = competitions.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.createdAt - a.createdAt);

    let html = '';
    if (!list.length) {
      html += '<div class="card"><div class="empty-state">Todavía no hay ninguna competición.<br>Empieza creando una.</div></div>';
    } else {
      html += '<div class="card"><h2>Competiciones</h2><ul class="list">';
      list.forEach(c => {
        html += '<li class="tap-row" data-act="open-comp" data-id="' + esc(c.id) + '">' +
          '<div class="grow"><strong>' + esc(c.name) + '</strong>' +
          '<div class="muted">' + esc(formatDate(c.date)) + ' · ' + c.participantIds.length + ' tiradores</div></div>' +
          '<span class="badge ' + (compPhaseClass(c)) + '">' + esc(compPhaseLabel(c)) + '</span>' +
          '</li>';
      });
      html += '</ul></div>';
    }

    const scored = scoredCompetitions();
    html += '<div class="card"><h2>Club</h2>' +
      '<button class="wide" data-act="screen-ranking">Ranking del club' +
      (scored.length ? ' (' + scored.length + (scored.length === 1 ? ' competición)' : ' competiciones)') : '') +
      '</button>' +
      '<button class="wide" style="margin-top:10px" data-act="screen-fencers">Tiradores del club (' +
      fencers.length + ')</button></div>';

    html += '<p class="version">Versión ' + APP_VERSION +
      ' · ' + esc(formatDate(APP_VERSION_DATE)) + '</p>';

    main.innerHTML = html;
    bottom.innerHTML = '<div class="bottom-bar"><button class="primary" data-act="new-comp">Nueva competición</button></div>';
  }

  function compPhaseLabel(c) {
    if (c.bracket && Bracket.isComplete(c.bracket)) return 'Terminada';
    if (c.bracket) return 'Directas';
    const p = Poules.progress(c.poules || []);
    if (p.done === 0) return 'Sin empezar';
    if (p.done >= p.total) return 'Poules completas';
    return 'Poules ' + p.done + '/' + p.total;
  }

  function compPhaseClass(c) {
    if (c.bracket && Bracket.isComplete(c.bracket)) return 'done';
    return '';
  }

  /* ------------------------------------------------------------------ *
   * Pantalla: tiradores del club
   * ------------------------------------------------------------------ */

  function renderFencers() {
    setHeader('Tiradores del club', fencers.length + ' dados de alta', true);

    let html = '<div class="card"><h2>Añadir tirador</h2>' +
      '<div class="row"><input id="new-fencer" class="grow" placeholder="Nombre y apellidos" autocomplete="off">' +
      '<button class="primary" data-act="add-fencer">Añadir</button></div></div>';

    html += '<div class="card"><h2>Listado</h2>';
    if (!fencers.length) {
      html += '<div class="empty-state">Aún no hay tiradores.</div>';
    } else {
      html += '<ul class="list">';
      activeFencers().slice().sort((a, b) => a.name.localeCompare(b.name, 'es')).forEach(f => {
        const used = competitions.some(c => c.participantIds.indexOf(f.id) >= 0);
        html += '<li><div class="grow"><strong>' + esc(f.name) + '</strong>' +
          (f.nickname ? '<div class="muted">alias: ' + esc(f.nickname) + '</div>' : '') +
          '</div>' +
          '<button class="ghost small" data-act="edit-fencer" data-id="' + esc(f.id) + '">Editar</button>' +
          '<button class="ghost small danger" data-act="del-fencer" data-id="' + esc(f.id) + '">' +
          (used ? 'Dar de baja' : 'Borrar') + '</button>' +
          '</li>';
      });
      html += '</ul>';
      html += '<p class="muted">A quien ya ha competido se le da de baja: desaparece de esta lista y ' +
        'del ranking, pero su nombre se conserva en las competiciones ya jugadas. ' +
        'A quien no ha competido nunca se le borra del todo.</p>';
    }
    html += '</div>';

    /* --- Dados de baja, por si hay que recuperar a alguien --- */
    const bajas = fencers.filter(f => f.retired)
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    if (bajas.length) {
      html += '<div class="card"><h2>Dados de baja (' + bajas.length + ')</h2><ul class="list">';
      bajas.forEach(f => {
        html += '<li><div class="grow muted">' + esc(f.name) + '</div>' +
          '<button class="ghost small" data-act="unretire-fencer" data-id="' + esc(f.id) + '">Volver a dar de alta</button>' +
          '</li>';
      });
      html += '</ul></div>';
    }

    main.innerHTML = html;
    bottom.innerHTML = '';
  }

  /* ------------------------------------------------------------------ *
   * Pantalla: nueva competición
   * ------------------------------------------------------------------ */

  function startDraft() {
    draft = {
      name: 'Competición ' + formatDate(todayISO()),
      date: todayISO(),
      participantIds: [],
      pouleCount: null,      // null = usar la sugerencia automática
      pouleTouches: 5,
      pouleMinutes: 3,
      eliminate: false,
      eliminatePercent: 30,
      deTouches: 15
    };
    state.screen = 'new';
    render();
  }

  /* "6, 5 y 5", o solo "4" cuando todas las poules son iguales. */
  function sizesText(sizes) {
    if (sizes.every(s => s === sizes[0])) return String(sizes[0]);
    if (sizes.length === 2) return sizes[0] + ' y ' + sizes[1];
    return sizes.slice(0, -1).join(', ') + ' y ' + sizes[sizes.length - 1];
  }

  /* Cuántos asaltos salen con un reparto, que es lo que marca lo que dura. */
  function pouleBoutsText(sizes) {
    const total = sizes.reduce((acc, s) => acc + (s * (s - 1)) / 2, 0);
    const maxPoule = Math.max.apply(null, sizes);
    return total + (total === 1 ? ' asalto en total' : ' asaltos en total') +
      ', ' + (maxPoule - 1) + ' por tirador';
  }

  function renderNew() {
    setHeader('Nueva competición', 'Paso a paso', true);

    const n = draft.participantIds.length;
    const suggested = n >= 2 ? Poules.suggestPouleCount(n) : 1;
    const chosen = draft.pouleCount || suggested;
    const sizes = n >= 2 ? Poules.pouleSizes(n, Math.min(chosen, n)) : [];

    let html = '';

    html += '<div class="card"><h2>Datos</h2>' +
      '<div class="field"><label for="d-name">Nombre de la competición</label>' +
      '<input id="d-name" data-bind="name" value="' + esc(draft.name) + '"></div>' +
      '<div class="field"><label for="d-date">Fecha</label>' +
      '<input id="d-date" type="date" data-bind="date" value="' + esc(draft.date) + '"></div></div>';

    /* --- Participantes --- */
    html += '<div class="card"><h2>Participantes (' + n + ')</h2>' +
      '<div class="row"><input id="quick-fencer" class="grow" placeholder="Añadir tirador nuevo" autocomplete="off">' +
      '<button class="primary" data-act="quick-add">Añadir</button></div>';

    const elegibles = activeFencers();
    if (!elegibles.length) {
      html += '<div class="empty-state">No hay tiradores en el club todavía. Añádelos aquí arriba.</div>';
    } else {
      html += '<div class="row wrap" style="margin:10px 0">' +
        '<button class="small" data-act="select-all">Marcar todos</button>' +
        '<button class="small" data-act="select-none">Desmarcar todos</button></div>';
      const points = clubPointsMap();
      html += '<ul class="list">';
      elegibles.slice().sort((a, b) => a.name.localeCompare(b.name, 'es')).forEach(f => {
        const on = draft.participantIds.indexOf(f.id) >= 0;
        const pts = points.get(f.id) || 0;
        html += '<li class="tap-row" data-act="toggle-participant" data-id="' + esc(f.id) + '">' +
          '<input type="checkbox" style="width:22px;height:22px;min-height:0;flex:0 0 auto" ' +
          (on ? 'checked' : '') + ' data-act="toggle-participant" data-id="' + esc(f.id) + '">' +
          '<span class="grow">' + esc(f.name) + '</span>' +
          (pts ? '<span class="badge">' + pts + ' pts</span>' : '') + '</li>';
      });
      html += '</ul>';
      if (points.size) {
        html += '<p class="muted">Las poules se repartirán en serpentina según el ranking del club, ' +
          'para que no queden unas mucho más fuertes que otras.</p>';
      } else {
        html += '<p class="muted">Todavía no hay ranking del club, así que el reparto de poules será aleatorio.</p>';
      }
    }
    html += '</div>';

    /* --- Ajustes --- */
    html += '<div class="card"><h2>Fase de poules</h2>';
    if (n >= 2) {
      /*
       * Con 8 tiradores o más casi siempre hay varias formas de repartir
       * (1 de 8, 2 de 4...), así que se preguntan en vez de decidir solas.
       */
      const opciones = Poules.layoutOptions(n);
      if (opciones.length > 1) {
        html += '<p class="ask">¿Cómo quieres repartir las poules?</p><div class="options">';
        opciones.forEach(o => {
          const marcada = o.count === chosen;
          html += '<button class="option' + (marcada ? ' on' : '') + '"' +
            ' data-act="set-poule-count" data-n="' + o.count + '">' +
            '<span class="o-mark">' + (marcada ? '●' : '○') + '</span>' +
            '<span class="o-text"><strong>' +
            o.count + (o.count === 1 ? ' poule de ' : ' poules de ') + sizesText(o.sizes) +
            '</strong>' +
            (o.suggested ? '<span class="o-tag">recomendada</span>' : '') +
            '<span class="o-sub">' + pouleBoutsText(o.sizes) + '</span>' +
            '</span></button>';
        });
        html += '</div>';
      } else {
        html += '<p class="muted">Con ' + n + ' tiradores sale <strong>' +
          opciones[0].count + (opciones[0].count === 1 ? ' poule de ' : ' poules de ') +
          sizesText(opciones[0].sizes) + '</strong>. ' + pouleBoutsText(opciones[0].sizes) + '</p>';
      }

      /* Avisamos solo si el reparto elegido no deja ninguna poule de 6 o 7. */
      if (Poules.idealUse(sizes) === 0) {
        const cortas = sizes.some(s => s < Poules.IDEAL_MIN);
        html += '<p class="notice">Lo ideal son ' + Poules.IDEAL_MIN + ' o ' + Poules.IDEAL_MAX +
          ' tiradores por poule, y este reparto no deja ninguna de ese tamaño. ' +
          (cortas
            ? 'Con poules de ' + Math.min.apply(null, sizes) + ' cada uno tira solo ' +
              (Math.min.apply(null, sizes) - 1) + ' asaltos. '
            : 'Son poules largas: cada uno tira ' + (Math.max.apply(null, sizes) - 1) + ' asaltos. ') +
          'Se puede seguir igualmente.</p>';
      }
    } else {
      html += '<p class="muted">Marca al menos 2 participantes para poder repartir las poules.</p>';
    }
    html += '<div class="row">' +
      '<div class="field grow"><label for="d-pt">Tocados por asalto</label>' +
      '<input id="d-pt" type="number" min="1" max="15" data-bind="pouleTouches" value="' + draft.pouleTouches + '"></div>' +
      '<div class="field grow"><label for="d-pm">Minutos por asalto</label>' +
      '<input id="d-pm" type="number" min="1" max="10" data-bind="pouleMinutes" value="' + draft.pouleMinutes + '"></div>' +
      '</div></div>';

    html += '<div class="card"><h2>Eliminación directa</h2>' +
      '<div class="field"><label for="d-de">Tocados por combate</label><select id="d-de" data-bind="deTouches">' +
      '<option value="15"' + (draft.deTouches === 15 ? ' selected' : '') + '>15 tocados (3 periodos de ' + draft.pouleMinutes + ' min)</option>' +
      '<option value="10"' + (draft.deTouches === 10 ? ' selected' : '') + '>10 tocados (2 periodos de ' + draft.pouleMinutes + ' min)</option>' +
      '</select></div>' +
      '<p class="ask">¿Quién pasa a la directa?</p><div class="options">' +
      '<button class="option' + (draft.eliminate ? '' : ' on') + '" data-act="set-eliminate-draft" data-on="0">' +
      '<span class="o-mark">' + (draft.eliminate ? '○' : '●') + '</span><span class="o-text">' +
      '<strong>Pasan todos</strong>' +
      (n >= 2 ? '<span class="o-sub">Cuadro de ' + Bracket.sizeFor(n) + ' con los ' + n + '</span>' : '') +
      '</span></button>' +
      '<button class="option' + (draft.eliminate ? ' on' : '') + '" data-act="set-eliminate-draft" data-on="1">' +
      '<span class="o-mark">' + (draft.eliminate ? '●' : '○') + '</span><span class="o-text">' +
      '<strong>Eliminar un porcentaje tras las poules</strong>' +
      '<span class="o-sub">Se quedan fuera los últimos de la clasificación</span>' +
      '</span></button></div>';
    if (draft.eliminate) {
      const q = qualifiedCount(n, true, draft.eliminatePercent);
      html += '<div class="field"><label for="d-ep">Porcentaje que se elimina</label>' +
        '<input id="d-ep" type="number" min="0" max="80" step="5" data-bind="eliminatePercent" value="' + draft.eliminatePercent + '"></div>';
      if (n >= 2) {
        html += '<p class="notice info">Pasarían a la directa <strong>' + q + '</strong> de ' + n +
          ' tiradores, en un cuadro de ' + Bracket.sizeFor(q) + '.</p>';
      }
    }
    html += '</div>';

    main.innerHTML = html;

    const ready = n >= 3;
    bottom.innerHTML = '<div class="bottom-bar">' +
      '<button data-act="cancel-new">Cancelar</button>' +
      '<button class="primary" data-act="create-comp"' + (ready ? '' : ' disabled') + '>Crear y sortear poules</button>' +
      '</div>';
  }

  function qualifiedCount(n, eliminate, percent) {
    if (!eliminate) return n;
    return Math.max(2, Math.min(n, Math.round(n * (1 - percent / 100))));
  }

  function createCompetition() {
    const ids = draft.participantIds.slice();
    const pouleCount = Math.min(draft.pouleCount || Poules.suggestPouleCount(ids.length), ids.length);
    comp = {
      id: DB.newId('comp'),
      name: draft.name.trim() || 'Competición sin nombre',
      date: draft.date,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      config: {
        pouleTouches: draft.pouleTouches,
        pouleMinutes: draft.pouleMinutes,
        pouleCount: pouleCount,
        eliminate: draft.eliminate,
        eliminatePercent: draft.eliminatePercent,
        deTouches: draft.deTouches,
        pointsTable: Ranking.defaultTable(),
        keepResultsOnWithdraw: true
      },
      countsForRanking: true,
      participantIds: ids,
      withdrawnIds: [],
      poules: Poules.build(seedOrder(ids), pouleCount),
      pouleOrder: [],
      qualifiedIds: [],
      bracket: null
    };
    saveComp().then(() => {
      draft = null;
      state.screen = 'comp';
      state.tab = 'poules';
      state.pouleIndex = 0;
      state.deRound = null;
      render();
      toast('Competición creada');
    });
  }

  /* ------------------------------------------------------------------ *
   * Pantalla: competición
   * ------------------------------------------------------------------ */

  function renderComp() {
    setHeader(comp.name, formatDate(comp.date) + ' · ' + comp.participantIds.length + ' tiradores', true);
    $('#btn-menu').hidden = false;

    const hasBracket = !!comp.bracket;
    const finished = hasBracket && Bracket.isComplete(comp.bracket);

    let html = '<div class="tabs">' +
      tabButton('poules', 'Poules') +
      tabButton('clasificacion', 'Clasificación') +
      tabButton('directas', 'Directas', !hasBracket) +
      tabButton('final', 'Final', !finished) +
      '</div>';

    if (state.tab === 'poules') html += viewPoules();
    else if (state.tab === 'clasificacion') html += viewStandings();
    else if (state.tab === 'directas') html += viewBracket();
    else html += viewFinal();

    main.innerHTML = html;
    renderCompBottom();
  }

  function tabButton(id, label, disabled) {
    return '<button class="' + (state.tab === id ? 'active' : '') + '"' +
      (disabled ? ' disabled' : '') + ' data-act="tab" data-tab="' + id + '">' + label + '</button>';
  }

  function renderCompBottom() {
    const prog = Poules.progress(comp.poules);
    let html = '';

    if (state.tab === 'poules' || state.tab === 'clasificacion') {
      if (!comp.bracket) {
        const label = prog.done >= prog.total ? 'Cerrar poules y generar cuadro' : 'Generar cuadro (' + prog.done + '/' + prog.total + ')';
        html = '<button class="primary" data-act="close-poules">' + label + '</button>';
      } else {
        html = '<button data-act="regen-bracket">Rehacer el cuadro con la clasificación actual</button>';
      }
    } else if (state.tab === 'directas') {
      if (Bracket.isComplete(comp.bracket)) {
        html = '<button class="primary" data-act="tab" data-tab="final">Ver ranking final</button>';
      } else {
        const p = Bracket.progress(comp.bracket);
        html = '<button disabled>Combates jugados: ' + p.done + '/' + p.total + '</button>';
      }
    }

    bottom.innerHTML = html ? '<div class="bottom-bar">' + html + '</div>' : '';
  }

  /* --- Vista: poules --- */

  function viewPoules() {
    const prog = Poules.progress(comp.poules);
    const canRearrange = prog.done === 0;
    let html = '';

    if (comp.poules.length > 1) {
      /* El nombre entero ("Poule 1") y el contador en líneas separadas: antes
         iban seguidos y "1" + "0/10" se leía de corrido como "10/10". */
      html += '<div class="tabs tabs-poules">';
      comp.poules.forEach((p, i) => {
        const pp = Poules.progress([p]);
        html += '<button class="' + (state.pouleIndex === i ? 'active' : '') + '" data-act="poule" data-i="' + i + '">' +
          '<span class="t-main">' + esc(p.name) + '</span>' +
          '<span class="t-sub muted">' + pp.done + '/' + pp.total + '</span></button>';
      });
      html += '</div>';
    }

    const poule = comp.poules[Math.min(state.pouleIndex, comp.poules.length - 1)];
    if (!poule) return '<div class="card"><div class="empty-state">No hay poules.</div></div>';

    html += '<div class="card"><h2>' + esc(poule.name) + ' — asaltos</h2>' +
      '<p class="muted">A ' + comp.config.pouleTouches + ' tocados / ' + comp.config.pouleMinutes +
      ' min. Toca un asalto para meter el resultado.</p>';

    poule.bouts.forEach((b, i) => {
      const played = b.status === 'played';
      const aWin = played && b.scoreA > b.scoreB;
      const bWin = played && b.scoreB > b.scoreA;
      const voided = b.status === 'void';
      // Un asalto no disputado (por retirada) no se puede rellenar.
      html += '<div class="bout ' + (played ? '' : (voided ? 'voided' : 'pending')) + '"' +
        (voided ? '' : ' data-act="poule-bout" data-poule="' + esc(poule.id) + '" data-bout="' + esc(b.id) + '"') + '>' +
        '<span class="n">' + (i + 1) + '</span>' +
        '<span class="side ' + (aWin ? 'winner' : '') + (voided ? ' void' : '') + '">' + esc(nameOf(b.aId)) + '</span>' +
        '<span class="score">' + (played ? b.scoreA + ' – ' + b.scoreB : (voided ? 'no disp.' : '· – ·')) + '</span>' +
        '<span class="side right ' + (bWin ? 'winner' : '') + (voided ? ' void' : '') + '">' + esc(nameOf(b.bId)) + '</span>' +
        '</div>';
    });
    html += '</div>';

    /* Tabla cruzada */
    html += '<div class="card"><h2>Tabla cruzada</h2><div class="table-scroll"><table class="cross"><thead><tr>' +
      '<th class="name">Tirador</th>';
    poule.fencerIds.forEach((_, i) => { html += '<th>' + (i + 1) + '</th>'; });
    html += '</tr></thead><tbody>';
    poule.fencerIds.forEach((rowId, r) => {
      html += '<tr><td class="name">' + (r + 1) + '. ' + esc(nameOf(rowId)) + '</td>';
      poule.fencerIds.forEach((colId, c) => {
        if (r === c) { html += '<td class="self"></td>'; return; }
        const bout = findBout(poule, rowId, colId);
        if (!bout) { html += '<td></td>'; return; }
        const mine = bout.aId === rowId ? bout.scoreA : bout.scoreB;
        const theirs = bout.aId === rowId ? bout.scoreB : bout.scoreA;
        /* Notación de las hojas de poule: la victoria es "V" a secas si se
           llegó al tope de tocados, y "V3" si se ganó marcando menos (por
           tiempo). La derrota no lleva letra: solo los tocados marcados. */
        let cls = 'cell pending', txt = '·';
        if (bout.status === 'played') {
          if (mine > theirs) {
            cls = 'cell win';
            txt = mine >= comp.config.pouleTouches ? 'V' : 'V' + mine;
          } else {
            cls = 'cell loss';
            txt = String(mine);
          }
        } else if (bout.status === 'void') { cls = 'cell voided'; txt = '—'; }
        html += '<td class="' + cls + '"' +
          (bout.status === 'void' ? '' : ' data-act="poule-bout" data-poule="' + esc(poule.id) +
            '" data-bout="' + esc(bout.id) + '"') + '>' + txt + '</td>';
      });
      html += '</tr>';
    });
    html += '</tbody></table></div><p class="muted">Cada fila son los resultados de esa tiradora. ' +
      'V = victoria. V3 = ganó marcando 3 (se acabó el tiempo). Un número solo = tocados que marcó al perder.</p></div>';

    /* Clasificación de esta poule por separado */
    const pouleRows = Poules.standings([poule], poule.fencerIds);
    html += '<div class="card"><h2>Clasificación de ' + esc(poule.name) + '</h2>' +
      '<div class="table-scroll"><table><thead><tr>' +
      '<th>#</th><th class="name">Tirador</th><th>V</th><th>M</th><th>V/M</th><th>TD</th><th>TR</th><th>Ind.</th>' +
      '</tr></thead><tbody>';
    pouleRows.forEach(r => {
      html += '<tr class="' + (r.tied ? 'tied' : '') + '">' +
        '<td>' + r.position + '</td>' +
        '<td class="name">' + esc(fullNameOf(r.fencerId)) + '</td>' +
        '<td>' + r.V + '</td><td>' + r.M + '</td>' +
        '<td>' + ratioText(r) + '</td>' +
        '<td>' + r.TD + '</td><td>' + r.TR + '</td>' +
        '<td>' + (r.ind > 0 ? '+' : '') + r.ind + '</td></tr>';
    });
    html += '</tbody></table></div><p class="muted">Para el cuadro de directas cuenta la clasificación general ' +
      '(pestaña «Clasificación»), no la de cada poule por separado.</p></div>';

    html += viewFencersCard();
    return html;
  }

  /*
   * Tarjeta de tiradores de la competición: quién está en cada poule, quién
   * se ha retirado, y las incorporaciones tardías.
   */
  function viewFencersCard() {
    const prog = Poules.progress(comp.poules);
    const canRearrange = prog.done === 0;
    const withdrawn = comp.withdrawnIds || [];

    let html = '<div class="card"><h2>Tiradores de la competición</h2>';

    /* --- Incorporación tardía --- */
    if (comp.bracket) {
      html += '<p class="muted">Con el cuadro de directas ya generado no se pueden incorporar tiradores nuevos.</p>';
    } else if (!state.lateAdd) {
      html += '<button class="wide" data-act="late-add-open">Añadir un tirador que llega tarde</button>';
    } else {
      const disponibles = fencers
        .filter(f => comp.participantIds.indexOf(f.id) < 0)
        .sort((a, b) => a.name.localeCompare(b.name, 'es'));
      const destino = Poules.emptiestPoule(comp.poules);

      html += '<div class="notice info">Se añadirá a la poule que elijas. Los asaltos ya jugados no se tocan: ' +
        'solo se le crean los suyos, que quedan pendientes.</div>';
      html += '<div class="field"><label for="late-existing">Tirador ya dado de alta en el club</label>' +
        '<select id="late-existing"><option value="">— elegir —</option>' +
        disponibles.map(f => '<option value="' + esc(f.id) + '">' + esc(f.name) + '</option>').join('') +
        '</select></div>';
      html += '<div class="field"><label for="late-new">…o un tirador nuevo</label>' +
        '<input id="late-new" placeholder="Nombre y apellidos" autocomplete="off"></div>';
      html += '<div class="field"><label for="late-poule">¿A qué poule?</label><select id="late-poule">' +
        comp.poules.map((p, i) => '<option value="' + i + '"' +
          (destino && p.id === destino.id ? ' selected' : '') + '>' + esc(p.name) +
          ' (' + p.fencerIds.length + ' tiradores)</option>').join('') +
        '</select></div>';
      html += '<div class="row"><button class="grow" data-act="late-add-cancel">Cancelar</button>' +
        '<button class="grow primary" data-act="late-add-do">Añadir</button></div>';
    }

    /* --- Listado por poules --- */
    comp.poules.forEach((p, pi) => {
      html += '<h3>' + esc(p.name) + '</h3><ul class="list">';
      if (!p.fencerIds.length) html += '<li><span class="muted">Vacía</span></li>';
      p.fencerIds.forEach(id => {
        const out = withdrawn.indexOf(id) >= 0;
        html += '<li><span class="grow' + (out ? ' muted' : '') + '">' + esc(fullNameOf(id)) + '</span>';
        if (out) {
          html += '<span class="badge out">Retirado</span>';
          if (!comp.bracket) {
            html += '<button class="ghost small" data-act="reinstate" data-id="' + esc(id) + '">Reincorporar</button>';
          }
        } else {
          if (canRearrange && comp.poules.length > 1) {
            html += '<select style="width:auto" data-act="move-fencer" data-id="' + esc(id) + '">' +
              comp.poules.map((q, qi) => '<option value="' + qi + '"' +
                (qi === pi ? ' selected' : '') + '>' + esc(q.name) + '</option>').join('') +
              '</select>';
          }
          html += '<button class="ghost small danger" data-act="withdraw" data-id="' + esc(id) + '">Retirar</button>';
        }
        html += '</li>';
      });
      html += '</ul>';
    });

    /* --- Ajustes de retirada y sorteo --- */
    const keep = comp.config.keepResultsOnWithdraw !== false;
    html += '<div class="field inline" style="margin-top:14px">' +
      '<input type="checkbox" id="keep-results"' + (keep ? ' checked' : '') + ' data-act="toggle-keep">' +
      '<label for="keep-results">Al retirar a alguien, conservar los resultados que ya haya jugado</label></div>';

    if (canRearrange) {
      html += '<button class="wide" data-act="reshuffle">Rehacer el sorteo</button>';
    } else {
      html += '<p class="muted">Ya hay resultados guardados: la composición de las poules queda fijada. ' +
        'Los tiradores que llegan tarde sí se pueden seguir añadiendo.</p>';
    }

    html += '</div>';
    return html;
  }

  /* Como en las hojas de poule: tres decimales y coma decimal ("0,500"). */
  function ratioText(row) {
    if (!row.M) return '—';
    return row.ratio.toFixed(3).replace('.', ',');
  }

  function findBout(poule, id1, id2) {

    return poule.bouts.find(b =>
      (b.aId === id1 && b.bId === id2) || (b.aId === id2 && b.bId === id1)) || null;
  }

  /* --- Vista: clasificación --- */

  function viewStandings() {
    const rows = Poules.standings(comp.poules, comp.participantIds);
    const prog = Poules.progress(comp.poules);
    let html = '';

    if (prog.done < prog.total) {
      html += '<div class="notice">Faltan ' + (prog.total - prog.done) + ' asaltos por jugar. ' +
        'Esta clasificación es provisional.</div>';
    }
    if (rows.some(r => r.tied)) {
      html += '<div class="notice">Hay tiradores empatados en los tres criterios (marcados en amarillo). ' +
        'Decide tú el orden entre ellos: sorteo o asalto de desempate.</div>';
    }

    /*
     * Quién pasa a la directa. Si el cuadro ya está generado, manda la lista
     * real de clasificados; si todavía no, se muestra la previsión según el
     * porcentaje de eliminación configurado.
     */
    const decided = !!comp.bracket;
    const qualifiedSet = decided ? new Set(comp.qualifiedIds) : null;
    const cut = decided
      ? comp.qualifiedIds.length
      : qualifiedCount(rows.length, comp.config.eliminate, comp.config.eliminatePercent);
    const isQualified = r => decided ? qualifiedSet.has(r.fencerId) : r.position <= cut;

    html += '<div class="card"><h2>Clasificación tras las poules</h2><div class="table-scroll"><table><thead><tr>' +
      '<th>#</th><th class="name">Tirador</th><th>Estado</th>' +
      '<th>V</th><th>M</th><th>V/M</th><th>TD</th><th>TR</th><th>Ind.</th>' +
      '</tr></thead><tbody>';
    rows.forEach(r => {
      const ok = isQualified(r);
      html += '<tr class="' + (r.tied ? 'tied' : '') + '">' +
        '<td>' + r.position + '</td>' +
        '<td class="name">' + esc(fullNameOf(r.fencerId)) + '</td>' +
        '<td><span class="badge ' + (ok ? 'ok' : 'out') + '">' + (ok ? 'Clasificado' : 'Eliminado') + '</span></td>' +
        '<td>' + r.V + '</td><td>' + r.M + '</td>' +
        '<td>' + ratioText(r) + '</td>' +
        '<td>' + r.TD + '</td><td>' + r.TR + '</td>' +
        '<td>' + (r.ind > 0 ? '+' : '') + r.ind + '</td>' +
        '</tr>';
    });
    html += '</tbody></table></div>' +
      '<p class="muted">Orden: primero V/M (victorias entre asaltos disputados), ' +
      'luego el indicador (tocados dados menos recibidos) y por último los tocados dados.' +
      (decided
        ? ''
        : (comp.config.eliminate
          ? ' Se eliminará al ' + comp.config.eliminatePercent + '%: pasarían ' + cut + ' de ' + rows.length +
            ' tiradores. La columna «Estado» es una previsión hasta que cierres las poules.'
          : ' No hay eliminación configurada: pasan todos a la directa.')) +
      '</p></div>';

    /*
     * Mientras no se haya generado el cuadro, se puede decidir aquí quién
     * pasa. Antes esto solo estaba al crear la competición, así que si no se
     * marcaba entonces ya no había forma de activarlo.
     */
    if (!comp.bracket) {
      const elim = !!comp.config.eliminate;
      const pct = comp.config.eliminatePercent || 0;
      html += '<div class="card"><h2>Quién pasa a la directa</h2>' +
        '<div class="options">' +
        '<button class="option' + (elim ? '' : ' on') + '" data-act="set-eliminate" data-on="0">' +
        '<span class="o-mark">' + (elim ? '○' : '●') + '</span><span class="o-text">' +
        '<strong>Pasan todos</strong>' +
        '<span class="o-sub">Cuadro de ' + Bracket.sizeFor(rows.length) + ' con los ' + rows.length + '</span>' +
        '</span></button>' +
        '<button class="option' + (elim ? ' on' : '') + '" data-act="set-eliminate" data-on="1">' +
        '<span class="o-mark">' + (elim ? '●' : '○') + '</span><span class="o-text">' +
        '<strong>Eliminar un porcentaje</strong>' +
        '<span class="o-sub">Se quedan fuera los últimos de la clasificación</span>' +
        '</span></button></div>';
      if (elim) {
        const pasan = qualifiedCount(rows.length, true, pct);
        /* Con empates puede haber más gente en puesto de pasar que plazas:
           los puestos se comparten (1, 2, 2, 4...) y el corte cae dentro. */
        const enPuestoDePasar = rows.filter(isQualified).length;
        html += '<div class="field"><label for="c-ep">Porcentaje que se elimina</label>' +
          '<input id="c-ep" type="number" min="0" max="80" step="5" value="' + pct + '"' +
          ' data-act="comp-eliminate-percent"></div>' +
          '<p class="notice info">Pasarían <strong>' + pasan + '</strong> de ' + rows.length +
          ' tiradores, en un cuadro de ' + Bracket.sizeFor(pasan) + '.</p>';
        if (enPuestoDePasar > pasan) {
          html += '<p class="notice">Hay un empate justo en el corte: <strong>' + enPuestoDePasar +
            '</strong> tiradores están en puesto de pasar para ' + pasan + ' plazas. ' +
            'Deshaz el empate (sorteo o asalto de desempate) antes de cerrar las poules, ' +
            'o al cerrarlas se cortará por el orden que se vea en la tabla.</p>';
        }
      }
      html += '</div>';
    }

    if (comp.bracket) {
      html += '<div class="card"><h2>Clasificados para la directa</h2><ol>';
      comp.qualifiedIds.forEach(id => { html += '<li>' + esc(fullNameOf(id)) + '</li>'; });
      html += '</ol>';
      const out = comp.pouleOrder.filter(id => comp.qualifiedIds.indexOf(id) < 0);
      if (out.length) {
        html += '<h3>Eliminados tras las poules</h3><p class="muted">' +
          out.map(id => esc(fullNameOf(id))).join(' · ') + '</p>';
      }
      html += '</div>';
    }

    return html;
  }

  /* --- Vista: cuadro de eliminación directa --- */

  /*
   * "Ronda en juego": la primera que todavía tiene algún combate por
   * resolver. Es la que la app muestra sola, sin que haya que buscarla.
   * Cuando ya está todo jugado, la final.
   */
  function activeRound(br) {
    for (let r = 0; r < br.rounds.length; r++) {
      if (br.rounds[r].matches.some(m => m.status !== 'played' && m.status !== 'bye')) return r;
    }
    return br.rounds.length - 1;
  }

  /* Número de cabeza de serie = puesto en la clasificación tras las poules. */
  function seedOf(id) {
    const i = comp.bracket.seededIds.indexOf(id);
    return i < 0 ? '' : (i + 1);
  }

  function viewBracket() {
    const br = comp.bracket;
    const active = activeRound(br);
    const shown = state.deRound === null
      ? active
      : Math.max(0, Math.min(br.rounds.length - 1, state.deRound));
    const round = br.rounds[shown];

    let html = '<div class="card"><h2>Cuadro de ' + br.size + '</h2>' +
      '<p class="muted">A ' + comp.config.deTouches + ' tocados (' +
      (comp.config.deTouches === 15 ? '3' : '2') + ' periodos de ' + comp.config.pouleMinutes + ' min). ' +
      'El ganador avanza solo al guardar el resultado.</p>';

    /* Navegador de rondas: adelante y atrás a mano */
    html += '<div class="round-nav">' +
      '<button data-act="de-round" data-r="' + (shown - 1) + '"' +
      (shown === 0 ? ' disabled' : '') + ' aria-label="Ronda anterior">&#8249;</button>' +
      '<div class="round-nav-title"><strong>' + esc(round.name) + '</strong>' +
      '<span class="muted">Ronda ' + (shown + 1) + ' de ' + br.rounds.length +
      (shown === active ? ' · en juego' : '') + '</span></div>' +
      '<button data-act="de-round" data-r="' + (shown + 1) + '"' +
      (shown === br.rounds.length - 1 ? ' disabled' : '') + ' aria-label="Ronda siguiente">&#8250;</button>' +
      '</div>';

    if (shown !== active) {
      html += '<button class="wide" data-act="de-round-auto">Volver a la ronda en juego (' +
        esc(br.rounds[active].name) + ')</button>';
    }

    html += '<div class="de-cards">';
    round.matches.forEach((m, i) => { html += deCard(m, shown, Bracket.quarterOf(br, shown, i)); });
    html += '</div>';

    if (Bracket.quarterOf(br, 0, 0)) {
      html += '<div class="q-legend">' +
        '<span><i style="background:var(--q1)"></i>1er cuarto</span>' +
        '<span><i style="background:var(--q2)"></i>2º cuarto</span>' +
        '<span><i style="background:var(--q3)"></i>3er cuarto</span>' +
        '<span><i style="background:var(--q4)"></i>4º cuarto</span>' +
        '</div>';
    }

    const champ = Bracket.champion(br);
    if (champ) {
      html += '<p class="notice info">Campeón: <strong>' + esc(fullNameOf(champ)) + '</strong></p>';
    }
    html += '</div>';

    html += '<div class="card"><h2>Cuadro completo</h2>' +
      '<p class="muted">La ronda que estás viendo arriba aparece resaltada. Se desplaza a los lados.</p>' +
      bracketTree(br, shown) + '</div>';

    return html;
  }

  /* Un combate de la ronda en curso, en grande y fácil de tocar. */
  function deCard(m, roundIndex, quarter) {
    const playable = m.aId && m.bId;
    let cls = 'de-card';
    /* Color del cuarto del cuadro, como en los tablones oficiales. */
    if (quarter) cls += ' q' + quarter;
    if (m.status === 'played') cls += ' played';
    else if (playable) cls += ' playable';
    else cls += ' waiting';

    let html = '<div class="' + cls + '"' +
      (playable ? ' data-act="de-match" data-id="' + esc(m.id) + '"' : '') + '>' +
      deCardSlot(m, 'a', roundIndex) + deCardSlot(m, 'b', roundIndex);

    if (m.status === 'bye') html += '<div class="de-note">Exento: pasa de ronda sin combatir</div>';
    else if (!playable) html += '<div class="de-note">Esperando a que se resuelva la ronda anterior</div>';
    else if (m.status !== 'played') html += '<div class="de-note">Toca para meter el resultado</div>';

    html += '</div>';
    return html;
  }

  function deCardSlot(m, side, roundIndex) {
    const id = side === 'a' ? m.aId : m.bId;
    const score = side === 'a' ? m.scoreA : m.scoreB;
    if (!id) {
      return '<div class="de-slot empty">' + (m.status === 'bye' ? 'exento' : 'por decidir') + '</div>';
    }
    const win = m.winnerId === id;
    // El puesto de la clasificación de poules solo se muestra en el primer cuadro.
    const seed = roundIndex === 0 ? '<span class="seed">' + seedOf(id) + '</span>' : '';
    return '<div class="de-slot' + (win ? ' win' : '') + '">' + seed +
      '<span class="who">' + esc(fullNameOf(id)) + '</span>' +
      '<span class="pts">' + (m.status === 'played' && score !== null ? score : '') + '</span></div>';
  }

  /*
   * El cuadro completo dibujado como árbol.
   *
   * Cada combate se coloca a mano (en píxeles) para que quede centrado
   * justo entre los dos combates de los que sale, que es lo que da la
   * forma de llave típica de los cuadros de eliminación. Las líneas que
   * los unen se dibujan en un SVG por debajo.
   */
  function bracketTree(br, focusRound) {
    const COL = 158;   // ancho de cada ronda
    const GAP = 32;    // hueco entre rondas, por donde pasan las líneas
    const H = 50;      // alto de cada combate
    const VGAP = 10;   // separación vertical en la primera ronda
    const TOP = 24;    // sitio para el nombre de la ronda

    const pitch = H + VGAP;
    const nRounds = br.rounds.length;
    const width = nRounds * COL + (nRounds - 1) * GAP;
    const height = pitch * br.rounds[0].matches.length;

    const left = r => r * (COL + GAP);
    const center = (r, i) => pitch * Math.pow(2, r) * (i + 0.5);

    let paths = '';
    for (let r = 0; r < nRounds - 1; r++) {
      br.rounds[r + 1].matches.forEach((m, i) => {
        const mx = left(r) + COL + GAP / 2;
        const y2 = center(r + 1, i);
        [2 * i, 2 * i + 1].forEach(f => {
          paths += '<path d="M' + (left(r) + COL) + ',' + center(r, f) +
            ' H' + mx + ' V' + y2 + ' H' + left(r + 1) + '"/>';
        });
      });
    }

    let boxes = '';
    br.rounds.forEach((round, r) => {
      boxes += '<div class="tree-label" style="left:' + left(r) + 'px;width:' + COL + 'px">' +
        esc(round.name) + '</div>';
      round.matches.forEach((m, i) => {
        const playable = m.aId && m.bId;
        const q = Bracket.quarterOf(br, r, i);
        boxes += '<div class="tree-match' +
          (q ? ' q' + q : '') +
          (r === focusRound ? ' focus' : '') +
          (playable && m.status !== 'played' ? ' playable' : '') + '"' +
          ' style="left:' + left(r) + 'px;top:' + (center(r, i) - H / 2 + TOP) +
          'px;width:' + COL + 'px;height:' + H + 'px"' +
          (playable ? ' data-act="de-match" data-id="' + esc(m.id) + '"' : '') + '>' +
          treeSlot(m, 'a', r) + treeSlot(m, 'b', r) + '</div>';
      });
    });

    return '<div class="tree-scroll"><div class="tree" style="width:' + width +
      'px;height:' + (height + TOP) + 'px">' +
      '<svg width="' + width + '" height="' + height + '" style="top:' + TOP + 'px">' + paths + '</svg>' +
      boxes + '</div></div>';
  }

  function treeSlot(m, side, r) {
    const id = side === 'a' ? m.aId : m.bId;
    const score = side === 'a' ? m.scoreA : m.scoreB;
    if (!id) {
      return '<div class="ts empty">' + (m.status === 'bye' ? 'exento' : '—') + '</div>';
    }
    const win = m.winnerId === id;
    const seed = r === 0 ? '<em>' + seedOf(id) + '</em>' : '';
    return '<div class="ts' + (win ? ' win' : '') + '">' + seed +
      '<span>' + esc(nameOf(id)) + '</span>' +
      '<b>' + (m.status === 'played' && score !== null ? score : '') + '</b></div>';
  }

  /* --- Vista: ranking final y puntos --- */

  function viewFinal() {
    const table = pointsTableOf(comp);
    const awarded = competitionResults(comp) || [];
    const counts = comp.countsForRanking !== false;

    let html = '<div class="card"><h2>Ranking final</h2><div class="table-scroll"><table><thead><tr>' +
      '<th>Puesto</th><th class="name">Tirador</th><th>Puntos</th><th>Eliminado en</th>' +
      '</tr></thead><tbody>';
    awarded.forEach(r => {
      html += '<tr><td>' + r.position + 'º</td>' +
        '<td class="name">' + esc(fullNameOf(r.fencerId)) + '</td>' +
        '<td><strong>' + r.points + '</strong></td>' +
        '<td>' + esc(exitLabel(r)) + '</td></tr>';
    });
    html += '</tbody></table></div>' +
      '<p class="muted">Los dos semifinalistas perdedores quedan empatados en 3ª posición: no hay ' +
      'combate por el tercer puesto, así que reciben los mismos puntos. A partir de ahí, los ' +
      'eliminados en una misma ronda ocupan puestos seguidos, ordenados por su clasificación ' +
      'tras las poules. Dos que empataran en las poules siguen empatados aquí.</p></div>';

    html += '<div class="card"><h2>Ranking del club</h2>' +
      '<div class="field inline"><input type="checkbox" id="counts-for-ranking"' +
      (counts ? ' checked' : '') + ' data-act="toggle-counts">' +
      '<label for="counts-for-ranking">Esta competición suma al ranking del club</label></div>' +
      '<p class="muted">' + (counts
        ? 'Los puntos de arriba ya están contando en el ranking del club.'
        : 'Esta competición queda fuera del ranking del club.') + '</p>';

    html += '<h3>Tabla de puntos</h3>';
    if (!state.editPoints) {
      html += '<ul class="list">' + table.map((row, i) =>
        '<li><span class="grow">' + esc(Ranking.rangeLabel(table, i)) + '</span>' +
        '<span class="badge">' + row.points + (row.points === 1 ? ' punto' : ' puntos') + '</span></li>'
      ).join('') + '</ul>' +
        '<button class="wide" data-act="points-edit">Cambiar la tabla de puntos</button>';
    } else {
      html += '<p class="muted">Cada tramo llega hasta el puesto que indiques. El último recoge a todos los demás.</p>';
      table.forEach((row, i) => {
        html += '<div class="tier">';
        if (row.upTo === null) {
          html += '<div class="tier-field"><label>Tramo</label>' +
            '<div class="tier-rest">Resto de tiradores</div></div>';
        } else {
          html += '<div class="tier-field"><label for="pt-u' + i + '">Hasta el puesto</label>' +
            '<input id="pt-u' + i + '" type="number" min="1" max="200" data-pt-upto="' + i +
            '" value="' + row.upTo + '"></div>';
        }
        html += '<div class="tier-field"><label for="pt-p' + i + '">Puntos</label>' +
          '<input id="pt-p' + i + '" type="number" min="0" max="999" data-pt-points="' + i +
          '" value="' + row.points + '"></div>';
        html += '<div class="tier-remove">' + (row.upTo === null ? ''
          : '<button class="ghost small danger" data-act="points-remove" data-i="' + i + '">Quitar</button>') +
          '</div>';
        html += '</div>';
      });
      html += '<button class="wide" data-act="points-add">Añadir un tramo</button>' +
        '<div class="row" style="margin-top:10px">' +
        '<button class="grow" data-act="points-reset">Tabla por defecto</button>' +
        '<button class="grow primary" data-act="points-save">Guardar</button></div>';
    }
    html += '</div>';

    return html;
  }

  function exitLabel(r) {
    if ((comp.withdrawnIds || []).indexOf(r.fencerId) >= 0) return 'Retirado';
    if (r.position === 1) return 'Campeón';
    if (r.position === 2) return 'Final';
    if (r.position === 3) return 'Semifinales';
    if (comp.qualifiedIds.indexOf(r.fencerId) < 0) return 'Poules';
    for (const round of comp.bracket.rounds) {
      const m = round.matches.find(x =>
        (x.aId === r.fencerId || x.bId === r.fencerId) &&
        (x.status === 'played' || x.status === 'walkover'));
      if (m && m.winnerId !== r.fencerId) return round.name;
    }
    return '—';
  }

  /* Lee la tabla de puntos tal y como está ahora mismo en el formulario. */
  function readPointsTable() {
    const rows = [];
    document.querySelectorAll('[data-pt-points]').forEach(input => {
      const i = input.getAttribute('data-pt-points');
      const upToInput = document.querySelector('[data-pt-upto="' + i + '"]');
      rows.push({
        upTo: upToInput ? Math.max(1, parseInt(upToInput.value, 10) || 1) : null,
        points: Math.max(0, parseInt(input.value, 10) || 0)
      });
    });
    return normalizePointsTable(rows);
  }

  /* Tramos ordenados, sin topes repetidos y con el "resto" siempre al final. */
  function normalizePointsTable(rows) {
    const rest = rows.filter(r => r.upTo === null).pop() || { upTo: null, points: 0 };
    const finite = rows.filter(r => r.upTo !== null).sort((a, b) => a.upTo - b.upTo);
    const clean = [];
    finite.forEach(r => {
      if (clean.length && clean[clean.length - 1].upTo === r.upTo) clean[clean.length - 1] = r;
      else clean.push(r);
    });
    return clean.concat([rest]);
  }

  function savePointsTable() {
    comp.config.pointsTable = readPointsTable();
    state.editPoints = false;
    saveComp().then(() => { render(); toast('Tabla de puntos guardada'); });
  }

  function addPointsTier() {
    const table = readPointsTable();
    const finite = table.filter(r => r.upTo !== null);
    const last = finite.length ? finite[finite.length - 1] : null;
    table.splice(table.length - 1, 0, {
      upTo: last ? last.upTo * 2 : 1,
      points: last ? Math.max(0, Math.round(last.points / 2)) : 1
    });
    comp.config.pointsTable = normalizePointsTable(table);
    render();
  }

  function removePointsTier(index) {
    const table = readPointsTable();
    if (table.length <= 1) return;
    table.splice(index, 1);
    comp.config.pointsTable = normalizePointsTable(table);
    render();
  }

  /* ------------------------------------------------------------------ *
   * Diálogo de resultado
   * ------------------------------------------------------------------ */

  const dlg = $('#dlg-score');
  let dlgContext = null;

  function openScore(opts) {
    dlgContext = opts;
    $('#score-title').textContent = opts.title;
    $('#score-hint').textContent = opts.hint || '';
    $('#score-name-a').textContent = opts.nameA;
    $('#score-name-b').textContent = opts.nameB;
    $('#score-a').value = opts.a === null || opts.a === undefined ? '' : opts.a;
    $('#score-b').value = opts.b === null || opts.b === undefined ? '' : opts.b;
    $('#score-error').hidden = true;
    $('#score-extra').innerHTML = opts.onClear
      ? '<button type="button" class="danger" id="score-clear">Borrar este resultado</button>' : '';
    dlg.showModal();
    setTimeout(() => $('#score-a').focus(), 50);
  }

  function closeScore() {
    dlg.close();
    dlgContext = null;
  }

  function submitScore() {
    if (!dlgContext) return;
    const a = parseInt($('#score-a').value, 10);
    const b = parseInt($('#score-b').value, 10);
    const err = $('#score-error');
    function fail(msg) { err.textContent = msg; err.hidden = false; }

    if (isNaN(a) || isNaN(b) || a < 0 || b < 0) return fail('Escribe los tocados de los dos tiradores.');
    if (!dlgContext.allowTie && a === b) return fail('No puede haber empate: tiene que haber un ganador del asalto.');
    if (Math.max(a, b) > dlgContext.max) return fail('El máximo son ' + dlgContext.max + ' tocados.');

    const save = dlgContext.onSave;
    closeScore();
    save(a, b);
  }

  /* ------------------------------------------------------------------ *
   * Acciones
   * ------------------------------------------------------------------ */

  function openPouleBout(pouleId, boutId) {
    const poule = comp.poules.find(p => p.id === pouleId);
    const bout = poule && poule.bouts.find(b => b.id === boutId);
    if (!bout) return;
    openScore({
      title: poule.name,
      hint: 'A ' + comp.config.pouleTouches + ' tocados / ' + comp.config.pouleMinutes +
        ' minutos. No se admiten empates: tiene que haber un ganador.',
      nameA: fullNameOf(bout.aId),
      nameB: fullNameOf(bout.bId),
      a: bout.scoreA, b: bout.scoreB,
      max: comp.config.pouleTouches,
      allowTie: false,
      onSave: (a, b) => {
        bout.scoreA = a; bout.scoreB = b; bout.status = 'played';
        saveComp().then(render);
      },
      onClear: bout.status === 'played' ? () => {
        bout.scoreA = null; bout.scoreB = null; bout.status = 'pending';
        saveComp().then(render);
      } : null
    });
  }

  function openDeMatch(matchId) {
    const m = Bracket.findMatch(comp.bracket, matchId);
    if (!m || !m.aId || !m.bId) return;
    openScore({
      title: 'Eliminación directa',
      hint: 'A ' + comp.config.deTouches + ' tocados. Al guardar, el ganador pasa de ronda.',
      nameA: fullNameOf(m.aId),
      nameB: fullNameOf(m.bId),
      a: m.scoreA, b: m.scoreB,
      max: comp.config.deTouches,
      allowTie: false,
      onSave: (a, b) => {
        Bracket.setResult(comp.bracket, matchId, a, b);
        saveComp().then(render);
      },
      onClear: m.status === 'played' ? () => {
        m.scoreA = null; m.scoreB = null; m.status = 'pending'; m.winnerId = null;
        Bracket.recalculate(comp.bracket);
        saveComp().then(render);
      } : null
    });
  }

  function closePoules() {
    const prog = Poules.progress(comp.poules);
    if (prog.done < prog.total) {
      const faltan = prog.total - prog.done;
      if (!confirm('Todavía faltan ' + faltan + ' asaltos por jugar.\n\n' +
        'Si generas el cuadro ahora, la clasificación se calculará solo con lo jugado. ¿Continuar?')) return;
    }
    const rows = Poules.standings(comp.poules, comp.participantIds);
    if (rows.some(r => r.tied)) {
      if (!confirm('Hay tiradores empatados en los tres criterios.\n\n' +
        'La app los ha puesto en un orden cualquiera. Si quieres decidirlo tú, cancela ' +
        'y resuelve el empate antes (sorteo o asalto de desempate). ¿Continuar de todos modos?')) return;
    }
    comp.pouleOrder = rows.map(r => r.fencerId);
    // Quien se ha retirado no puede tirar la directa, aunque conserve sus resultados.
    const withdrawn = comp.withdrawnIds || [];
    const activos = comp.pouleOrder.filter(id => withdrawn.indexOf(id) < 0);
    const q = qualifiedCount(activos.length, comp.config.eliminate, comp.config.eliminatePercent);
    comp.qualifiedIds = activos.slice(0, q);
    comp.bracket = Bracket.build(comp.qualifiedIds);
    saveComp().then(() => {
      state.tab = 'directas';
      state.deRound = null;
      render();
      toast('Cuadro de ' + comp.bracket.size + ' generado');
    });
  }

  function regenBracket() {
    if (!confirm('Se va a rehacer el cuadro con la clasificación actual de poules.\n\n' +
      'Se PERDERÁN todos los resultados de eliminación directa ya introducidos. ¿Seguro?')) return;
    comp.bracket = null;
    closePoules();
  }

  function moveFencer(fencerId, targetIndex) {
    const from = comp.poules.find(p => p.fencerIds.indexOf(fencerId) >= 0);
    const to = comp.poules[targetIndex];
    if (!from || !to || from === to) return;
    from.fencerIds = from.fencerIds.filter(id => id !== fencerId);
    to.fencerIds.push(fencerId);
    comp.poules = comp.poules.map((p, i) => {
      const rebuilt = Poules.buildPoule(i, p.fencerIds);
      rebuilt.name = 'Poule ' + (i + 1);
      return rebuilt;
    });
    saveComp().then(render);
  }

  function reshuffle() {
    if (!confirm('¿Rehacer el sorteo de las poules?')) return;
    comp.poules = Poules.build(seedOrder(comp.participantIds), comp.config.pouleCount);
    saveComp().then(() => { render(); toast('Poules sorteadas de nuevo'); });
  }

  function addFencer(name, andSelect) {
    name = (name || '').trim();
    if (!name) return Promise.resolve(null);
    const exists = fencers.find(f => f.name.toLowerCase() === name.toLowerCase());
    if (exists) {
      toast('Ya existe un tirador con ese nombre');
      return Promise.resolve(exists);
    }
    const f = { id: DB.newId('f'), name: name, nickname: '', notes: '', points: 0, createdAt: Date.now() };
    return saveFencer(f).then(() => {
      if (andSelect && draft) draft.participantIds.push(f.id);
      return f;
    });
  }

  /* ------------------------------------------------------------------ *
   * Pantalla: ranking histórico del club
   * ------------------------------------------------------------------ */

  function renderClubRanking() {
    const scored = scoredCompetitions();
    const rows = Ranking.club(scored);
    setHeader('Ranking del club',
      scored.length ? scored.length + (scored.length === 1 ? ' competición contada' : ' competiciones contadas')
                    : 'Sin competiciones terminadas', true);

    let html = '';

    if (!rows.length) {
      html += '<div class="card"><div class="empty-state">Todavía no hay ninguna competición terminada.' +
        '<br>El ranking aparecerá en cuanto acabes la primera.</div></div>';
    } else {
      html += '<div class="card"><h2>Puntos acumulados</h2><div class="table-scroll"><table><thead><tr>' +
        '<th>#</th><th class="name">Tirador</th><th>Puntos</th><th>Comp.</th><th>Mejor</th><th>Victorias</th>' +
        '</tr></thead><tbody>';
      rows.forEach(r => {
        html += '<tr><td>' + r.position + '</td>' +
          '<td class="name">' + esc(fullNameOf(r.fencerId)) + '</td>' +
          '<td><strong>' + r.points + '</strong></td>' +
          '<td>' + r.competitions + '</td>' +
          '<td>' + r.best + 'º</td>' +
          '<td>' + (r.wins || '—') + '</td></tr>';
      });

      const sinPuntuar = activeFencers()
        .filter(f => !rows.some(r => r.fencerId === f.id))
        .sort((a, b) => a.name.localeCompare(b.name, 'es'));
      sinPuntuar.forEach(f => {
        html += '<tr><td class="muted">—</td><td class="name muted">' + esc(f.name) + '</td>' +
          '<td class="muted">0</td><td class="muted">0</td><td class="muted">—</td><td class="muted">—</td></tr>';
      });
      html += '</tbody></table></div>';
      if (sinPuntuar.length) {
        html += '<p class="muted">Los tiradores del final todavía no han terminado ninguna competición.</p>';
      }
      html += '</div>';

      html += '<div class="card"><h2>Competiciones que suman</h2><ul class="list">';
      scored.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).forEach(c => {
        const campeon = c.results.find(r => r.position === 1);
        html += '<li class="tap-row" data-act="open-comp" data-id="' + esc(c.id) + '">' +
          '<div class="grow"><strong>' + esc(c.name) + '</strong>' +
          '<div class="muted">' + esc(formatDate(c.date)) +
          (campeon ? ' · ganó ' + esc(fullNameOf(campeon.fencerId)) : '') + '</div></div></li>';
      });
      html += '</ul><p class="muted">El ranking no se guarda como un total: se vuelve a sumar cada vez a ' +
        'partir de estas competiciones. Si corriges un resultado, retiras a un tirador o desmarcas una ' +
        'competición en su pestaña «Final», el ranking se pone al día solo.</p></div>';

      const excluidas = competitions.filter(c =>
        c.bracket && Bracket.isComplete(c.bracket) && c.countsForRanking === false);
      if (excluidas.length) {
        html += '<div class="card"><h2>Fuera del ranking</h2><ul class="list">' +
          excluidas.map(c => '<li class="tap-row" data-act="open-comp" data-id="' + esc(c.id) + '">' +
            '<span class="grow">' + esc(c.name) + '</span><span class="badge out">No suma</span></li>').join('') +
          '</ul></div>';
      }
    }

    html += '<div class="card"><h2>Copia de seguridad</h2>' +
      '<p class="muted">Los datos viven solo en este dispositivo. Descarga una copia de vez en cuando ' +
      'para no perder el histórico si cambias de móvil o se borran los datos del navegador.</p>' +
      (canShareBackup()
        ? '<button class="wide primary" data-act="share-backup">Guardar copia en Drive o compartir</button>' +
          '<button class="wide" style="margin-top:10px" data-act="export-backup">Descargar al dispositivo</button>'
        : '<button class="wide primary" data-act="export-backup">Descargar copia de seguridad</button>') +
      '<button class="wide" style="margin-top:10px" data-act="import-backup">Restaurar desde una copia</button>' +
      '<input type="file" id="import-file" accept=".json,.txt,application/json,text/plain" hidden>' +
      '<p class="muted">Al restaurar no se borra nada: se añade lo que falte y se actualiza lo que ' +
      'venga más reciente en la copia. Puedes elegir el fichero desde Google Drive si lo guardaste ' +
      'allí: aparece como origen en el selector del móvil.</p></div>';

    main.innerHTML = html;
    bottom.innerHTML = '';
  }

  /* ------------------------------------------------------------------ *
   * Copia de seguridad
   * ------------------------------------------------------------------ */

  /* Todo el contenido de la copia, en un solo texto JSON.
     Lo comparten la descarga y el menú de compartir. */
  function backupText() {
    return JSON.stringify({
      app: 'poules-esgrima',
      version: 1,
      exportedAt: new Date().toISOString(),
      fencers: fencers,
      competitions: competitions
    }, null, 2);
  }

  function backupName(ext) {
    return 'poules-copia-' + todayISO() + '.' + ext;
  }

  function exportBackup() {
    const blob = new Blob([backupText()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = backupName('json');
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('Copia descargada');
  }

  /*
   * Compartir la copia con el menú del propio móvil: "Guardar en Drive",
   * enviarla por correo, mandarla a otro teléfono...
   *
   * No hace falta cuenta ni permiso de ningún servicio. La aplicación le
   * entrega el fichero al sistema y es el sistema quien lo lleva al Drive
   * de quien esté usando el móvil, con su propia cuenta.
   *
   * Cuidado con la extensión: Chrome solo permite compartir ficheros de una
   * lista cerrada de tipos, y .json NO está en esa lista; .txt con tipo
   * text/plain sí. Por eso la copia se comparte como .txt. El contenido es
   * el mismo JSON de siempre y al restaurar da igual cómo se llame.
   */
  function canShareBackup() {
    if (!navigator.canShare || !navigator.share || typeof File !== 'function') return false;
    try {
      const prueba = new File(['x'], 'poules.txt', { type: 'text/plain' });
      return navigator.canShare({ files: [prueba] });
    } catch (e) {
      return false;
    }
  }

  function shareBackup() {
    if (!canShareBackup()) { exportBackup(); return; }
    const file = new File([backupText()], backupName('txt'), { type: 'text/plain' });
    navigator.share({ files: [file], title: 'Copia de seguridad de Poules' })
      .then(() => toast('Copia enviada'))
      .catch(err => {
        /* El usuario cerró el menú de compartir: no es un error. */
        if (err && err.name === 'AbortError') return;
        alert('No se ha podido compartir la copia. Se descargará al dispositivo ' +
          'para que puedas subirla a mano.');
        exportBackup();
      });
  }

  function importBackup(file) {
    const reader = new FileReader();
    reader.onerror = () => alert('No se ha podido leer el fichero.');
    reader.onload = () => {
      let data = null;
      try { data = JSON.parse(reader.result); } catch (e) { data = null; }
      if (!data || data.app !== 'poules-esgrima' || !Array.isArray(data.fencers)) {
        alert('Ese fichero no es una copia de seguridad de esta aplicación.');
        return;
      }
      const cuantas = (data.competitions || []).length;
      const aviso = 'La copia es del ' + formatDate((data.exportedAt || '').slice(0, 10)) + '.\n\n' +
        'Contiene ' + data.fencers.length + ' tiradores y ' + cuantas +
        (cuantas === 1 ? ' competición.' : ' competiciones.') + '\n\n' +
        'Se añadirá lo que te falte y se actualizará lo que en la copia sea más reciente. ' +
        'No se borra nada de lo que ya tienes. ¿Continuar?';
      if (!confirm(aviso)) return;
      mergeBackup(data).then(n => {
        render();
        alert('Restauración terminada.\n\n' +
          n.fencers + ' tiradores y ' + n.competitions + ' competiciones incorporados o actualizados.');
      });
    };
    reader.readAsText(file);
  }

  function mergeBackup(data) {
    const jobs = [];
    let nf = 0, nc = 0;

    (data.fencers || []).forEach(f => {
      if (!f || !f.id || !f.name) return;
      if (!fencerById(f.id)) { fencers.push(f); jobs.push(DB.put('fencers', f)); nf++; }
    });

    (data.competitions || []).forEach(c => {
      if (!c || !c.id || !Array.isArray(c.participantIds)) return;
      const i = competitions.findIndex(x => x.id === c.id);
      if (i < 0) {
        competitions.push(c);
        jobs.push(DB.put('competitions', c));
        nc++;
      } else if ((c.updatedAt || 0) > (competitions[i].updatedAt || 0)) {
        competitions[i] = c;
        jobs.push(DB.put('competitions', c));
        nc++;
      }
    });

    return Promise.all(jobs).then(() => ({ fencers: nf, competitions: nc }));
  }

  /* ------------------------------------------------------------------ *
   * Incorporaciones y bajas
   * ------------------------------------------------------------------ */

  function lateAdd() {
    const existingId = $('#late-existing').value;
    const newName = $('#late-new').value.trim();
    const pouleIndex = parseInt($('#late-poule').value, 10) || 0;

    if (!existingId && !newName) { toast('Elige un tirador o escribe un nombre'); return; }

    const paso = existingId ? Promise.resolve(fencerById(existingId)) : addFencer(newName);
    paso.then(f => {
      if (!f) return;
      if (comp.participantIds.indexOf(f.id) >= 0) { toast('Ese tirador ya está en la competición'); return; }
      const poule = comp.poules[pouleIndex];
      comp.participantIds.push(f.id);
      Poules.addFencerToPoule(poule, f.id);
      state.lateAdd = false;
      state.pouleIndex = pouleIndex;
      saveComp().then(() => { render(); toast(f.name + ' se incorpora a ' + poule.name); });
    });
  }

  function withdrawFencer(id) {
    const keep = comp.config.keepResultsOnWithdraw !== false;
    const aviso = '¿Retirar a ' + fullNameOf(id) + ' de la competición?\n\n' +
      'Sus asaltos pendientes quedarán como no disputados.\n' +
      (keep ? 'Los que ya ha jugado se mantienen y siguen contando.'
            : 'Los que ya ha jugado también se borrarán.') +
      (comp.bracket ? '\nEn el cuadro de directas, sus rivales pasarán de ronda sin combatir.' : '');
    if (!confirm(aviso)) return;

    Poules.withdraw(comp.poules, id, keep);
    if (comp.bracket) Bracket.applyWithdrawal(comp.bracket, id);
    comp.withdrawnIds = (comp.withdrawnIds || []).filter(x => x !== id).concat([id]);
    saveComp().then(() => { render(); toast(fullNameOf(id) + ' retirado'); });
  }

  /*
   * Deshacer una retirada. Solo mientras no haya cuadro de directas: una vez
   * generado, los pases por retirada ya han movido el cuadro.
   */
  function reinstateFencer(id) {
    if (!confirm('¿Reincorporar a ' + fullNameOf(id) + ' a la competición? ' +
      'Sus asaltos sin disputar volverán a estar pendientes. Los resultados que se ' +
      'hubieran borrado al retirarlo no se pueden recuperar.')) return;
    Poules.reinstate(comp.poules, id);
    comp.withdrawnIds = (comp.withdrawnIds || []).filter(x => x !== id);
    saveComp().then(() => { render(); toast(fullNameOf(id) + ' reincorporado'); });
  }

  /* ------------------------------------------------------------------ *
   * Cabecera y navegación
   * ------------------------------------------------------------------ */

  /* ------------------------------------------------------------------ *
   * Menú de la esquina (⋮)
   * ------------------------------------------------------------------ */

  function closeMenu() {
    $('#menu').hidden = true;
    $('#menu-backdrop').hidden = true;
  }

  function openMenu() {
    const items = [
      { act: 'del-comp', text: 'Borrar esta competición', danger: true }
    ];
    $('#menu').innerHTML = items.map(i =>
      '<button data-act="' + i.act + '"' + (i.danger ? ' class="danger"' : '') + '>' +
      esc(i.text) + '</button>').join('');
    $('#menu').hidden = false;
    $('#menu-backdrop').hidden = false;
  }

  function setHeader(title, sub, showBack) {
    $('#title').innerHTML = esc(title) + '<span class="sub">' + esc(sub || '') + '</span>';
    $('#btn-back').hidden = !showBack;
    /* El menú solo existe donde hay algo que ofrecer; cada pantalla lo enciende. */
    $('#btn-menu').hidden = true;
    closeMenu();
  }

  function goBack() {
    if (state.screen === 'home') return;
    if (state.screen === 'new' && draft && draft.participantIds.length &&
      !confirm('Se perderá la competición que estabas creando. ¿Salir?')) return;
    draft = null;
    comp = null;
    state.screen = 'home';
    state.lateAdd = false;
    state.editPoints = false;
    render();
  }

  /*
   * La pantalla se repinta entera en cada cambio, y eso perdía el sitio donde
   * estabas mirando: marcar una casilla al final de una lista larga te subía
   * de un salto al principio.
   *
   * Ahora solo se sube arriba del todo cuando de verdad cambias de vista
   * (de pantalla, de pestaña, de poule o de ronda del cuadro). Si sigues en
   * la misma, se conserva la posición: marcar participantes, meter un
   * resultado o abrir un panel te deja donde estabas.
   */
  let lastViewKey = '';

  function render() {
    const viewKey = [state.screen, state.tab, state.pouleIndex, state.deRound].join('|');
    const sameView = viewKey === lastViewKey;
    const y = window.scrollY;
    lastViewKey = viewKey;

    if (state.screen === 'home') renderHome();
    else if (state.screen === 'fencers') renderFencers();
    else if (state.screen === 'ranking') renderClubRanking();
    else if (state.screen === 'new') renderNew();
    else if (state.screen === 'comp') renderComp();

    window.scrollTo(0, sameView ? y : 0);
  }

  /* ------------------------------------------------------------------ *
   * Eventos
   * ------------------------------------------------------------------ */

  document.addEventListener('click', function (ev) {
    const stepBtn = ev.target.closest('[data-step]');
    if (stepBtn) {
      const parts = stepBtn.getAttribute('data-step').split(',');
      const input = $('#score-' + parts[0]);
      const value = Math.max(0, (parseInt(input.value, 10) || 0) + parseInt(parts[1], 10));
      input.value = value;
      return;
    }

    if (ev.target.id === 'score-cancel') { closeScore(); return; }
    if (ev.target.id === 'score-save') { submitScore(); return; }
    if (ev.target.id === 'score-clear') {
      const fn = dlgContext && dlgContext.onClear;
      closeScore();
      if (fn) fn();
      return;
    }
    if (ev.target.id === 'btn-back') { goBack(); return; }
    if (ev.target.id === 'btn-menu') {
      if ($('#menu').hidden) openMenu(); else closeMenu();
      return;
    }
    if (ev.target.id === 'menu-backdrop') { closeMenu(); return; }

    const node = ev.target.closest('[data-act]');
    if (!node) return;
    const act = node.getAttribute('data-act');

    switch (act) {
      case 'screen-fencers': state.screen = 'fencers'; render(); break;
      case 'new-comp': startDraft(); break;
      case 'cancel-new': goBack(); break;

      case 'open-comp': {
        const c = competitions.find(x => x.id === node.getAttribute('data-id'));
        if (!c) break;
        comp = c;
        state.screen = 'comp';
        state.tab = c.bracket ? (Bracket.isComplete(c.bracket) ? 'final' : 'directas') : 'poules';
        state.pouleIndex = 0;
        state.deRound = null;
        render();
        break;
      }

      case 'add-fencer': {
        const input = $('#new-fencer');
        addFencer(input.value).then(f => { if (f) { render(); toast('Tirador añadido'); } });
        break;
      }
      case 'quick-add': {
        const input = $('#quick-fencer');
        addFencer(input.value, true).then(f => { if (f) { render(); toast('Añadido a la competición'); } });
        break;
      }
      case 'edit-fencer': {
        const f = fencerById(node.getAttribute('data-id'));
        if (!f) break;
        const name = prompt('Nombre del tirador:', f.name);
        if (name === null) break;
        if (name.trim()) { f.name = name.trim(); saveFencer(f).then(render); }
        break;
      }
      case 'del-fencer': {
        const f = fencerById(node.getAttribute('data-id'));
        if (!f) break;
        const used = competitions.some(c => c.participantIds.indexOf(f.id) >= 0);
        if (used) {
          /* Ha competido: se da de baja para no estropear el histórico. */
          if (!confirm('¿Dar de baja a ' + f.name + '?\n\n' +
            'Desaparecerá de la lista del club y del ranking, y no se podrá ' +
            'elegir para nuevas competiciones.\n\n' +
            'Su nombre se conserva en las competiciones ya jugadas. ' +
            'Puedes volver a darle de alta cuando quieras.')) break;
          f.retired = true;
          DB.put('fencers', f).then(render);
        } else {
          if (!confirm('¿Borrar a ' + f.name + ' del club?\n\n' +
            'No ha participado en ninguna competición, así que se borra del todo. ' +
            'Esto no se puede deshacer.')) break;
          DB.remove('fencers', f.id).then(() => {
            fencers = fencers.filter(x => x.id !== f.id);
            render();
          });
        }
        break;
      }
      case 'unretire-fencer': {
        const f = fencerById(node.getAttribute('data-id'));
        if (!f) break;
        delete f.retired;
        DB.put('fencers', f).then(render);
        break;
      }

      case 'toggle-participant': {
        const id = node.getAttribute('data-id');
        const i = draft.participantIds.indexOf(id);
        if (i >= 0) draft.participantIds.splice(i, 1); else draft.participantIds.push(id);
        draft.pouleCount = null; // vuelve a la sugerencia automática
        render();
        break;
      }
      case 'set-eliminate-draft':
        draft.eliminate = node.getAttribute('data-on') === '1';
        if (draft.eliminate && !draft.eliminatePercent) draft.eliminatePercent = 30;
        render();
        break;
      case 'set-poule-count':
        draft.pouleCount = parseInt(node.getAttribute('data-n'), 10);
        render();
        break;
      case 'select-all':
        draft.participantIds = activeFencers().map(f => f.id);
        draft.pouleCount = null;
        render();
        break;
      case 'select-none':
        draft.participantIds = [];
        draft.pouleCount = null;
        render();
        break;
      case 'create-comp': createCompetition(); break;
      case 'del-comp': deleteCompetition(); break;

      case 'tab': state.tab = node.getAttribute('data-tab'); render(); break;
      case 'poule': state.pouleIndex = parseInt(node.getAttribute('data-i'), 10); render(); break;
      case 'poule-bout': openPouleBout(node.getAttribute('data-poule'), node.getAttribute('data-bout')); break;
      case 'de-match': openDeMatch(node.getAttribute('data-id')); break;
      case 'de-round': state.deRound = parseInt(node.getAttribute('data-r'), 10); render(); break;
      case 'de-round-auto': state.deRound = null; render(); break;

      case 'screen-ranking': state.screen = 'ranking'; render(); break;
      case 'export-backup': exportBackup(); break;
      case 'share-backup': shareBackup(); break;
      case 'import-backup': $('#import-file').click(); break;

      case 'late-add-open': state.lateAdd = true; render(); break;
      case 'late-add-cancel': state.lateAdd = false; render(); break;
      case 'late-add-do': lateAdd(); break;
      case 'withdraw': withdrawFencer(node.getAttribute('data-id')); break;
      case 'reinstate': reinstateFencer(node.getAttribute('data-id')); break;
      case 'set-eliminate': {
        const on = node.getAttribute('data-on') === '1';
        comp.config.eliminate = on;
        if (on && !comp.config.eliminatePercent) comp.config.eliminatePercent = 30;
        saveComp().then(render);
        break;
      }
      case 'toggle-keep':
        comp.config.keepResultsOnWithdraw = comp.config.keepResultsOnWithdraw === false;
        saveComp().then(render);
        break;

      case 'toggle-counts':
        comp.countsForRanking = comp.countsForRanking === false;
        saveComp().then(render);
        break;
      case 'points-edit': state.editPoints = true; render(); break;
      case 'points-save': savePointsTable(); break;
      case 'points-add': addPointsTier(); break;
      case 'points-remove': removePointsTier(parseInt(node.getAttribute('data-i'), 10)); break;
      case 'points-reset':
        comp.config.pointsTable = Ranking.defaultTable();
        render();
        break;
      case 'close-poules': closePoules(); break;
      case 'regen-bracket': regenBracket(); break;
      case 'reshuffle': reshuffle(); break;
    }
  });

  /* Campos del borrador de competición nueva */
  document.addEventListener('change', function (ev) {
    if (ev.target.id === 'import-file') {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (file) importBackup(file);
      return;
    }
    const sel = ev.target.closest('[data-act="move-fencer"]');
    if (sel) {
      moveFencer(sel.getAttribute('data-id'), parseInt(sel.value, 10));
      return;
    }
    if (ev.target.getAttribute && ev.target.getAttribute('data-act') === 'comp-eliminate-percent' && comp) {
      let v = parseInt(ev.target.value, 10);
      if (isNaN(v) || v < 0) v = 0;
      if (v > 80) v = 80;
      comp.config.eliminatePercent = v;
      saveComp().then(render);
      return;
    }
    const bind = ev.target.getAttribute && ev.target.getAttribute('data-bind');
    if (!bind || !draft) return;
    if (ev.target.type === 'checkbox') draft[bind] = ev.target.checked;
    else if (ev.target.type === 'number' || bind === 'pouleCount' || bind === 'deTouches') {
      draft[bind] = parseInt(ev.target.value, 10) || 0;
    } else draft[bind] = ev.target.value;

    // Estos cambian el texto de otras partes de la pantalla: hay que repintar.
    if (['pouleCount', 'eliminate', 'eliminatePercent', 'deTouches', 'pouleMinutes'].indexOf(bind) >= 0) render();
  });

  document.addEventListener('input', function (ev) {
    const bind = ev.target.getAttribute && ev.target.getAttribute('data-bind');
    if (!bind || !draft) return;
    if (bind === 'name' || bind === 'date') draft[bind] = ev.target.value;
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter') return;
    if (ev.target.id === 'new-fencer') { $('[data-act="add-fencer"]').click(); ev.preventDefault(); }
    if (ev.target.id === 'quick-fencer') { $('[data-act="quick-add"]').click(); ev.preventDefault(); }
    if (ev.target.id === 'score-a' || ev.target.id === 'score-b') { submitScore(); ev.preventDefault(); }
  });

  dlg.addEventListener('cancel', function () { dlgContext = null; });

  /* ------------------------------------------------------------------ *
   * Arranque
   * ------------------------------------------------------------------ */

  /* ------------------------------------------------------------------ *
   * Botón "atrás" de Android
   *
   * El atrás NUNCA cierra la aplicación: en mitad de una competición, salir
   * sin querer es lo peor que puede pasar. Para cerrarla se usa el botón de
   * inicio de Android, como con cualquier otra app.
   *
   * Se hace por dos caminos a la vez, porque el primero no está en todos los
   * navegadores y el segundo no siempre basta:
   *
   *  1. Navigation API (Chrome moderno, que es el de Android): permite
   *     CANCELAR el atrás de verdad. Es el camino bueno.
   *
   *  2. Si no la hay, el truco clásico: dejar entradas de historial de sobra
   *     que el atrás va consumiendo. Es frágil, porque Chrome considera
   *     "saltables" las entradas creadas sin que el usuario haya tocado
   *     nada, y pasa por encima de ellas; por eso se reponen en cada toque,
   *     que es cuando sí cuentan.
   * ------------------------------------------------------------------ */

  /* Qué hacer cuando el usuario pulsa atrás: cerrar lo de más arriba. */
  function atenderAtras() {
    if (!$('#menu').hidden) { closeMenu(); return; }
    if (dlg && dlg.open) { closeScore(); return; }
    if (state.screen !== 'home') { goBack(); return; }
    toast('Para cerrar, usa el botón de inicio de Android');
  }

  const SOBRAS = 3;
  let sobras = 0;

  function ponerTrampa() {
    history.pushState({ poules: true }, '');
    sobras++;
  }

  /* En cada toque reponemos las entradas de sobra: creadas durante un gesto
     real, el navegador sí las respeta. */
  function rellenarTrampas() {
    while (sobras < SOBRAS) ponerTrampa();
  }
  ['pointerdown', 'touchstart', 'keydown'].forEach(evento => {
    window.addEventListener(evento, rellenarTrampas, true);
  });

  let cancelaDeVerdad = false;
  if (window.navigation && typeof window.navigation.addEventListener === 'function') {
    window.navigation.addEventListener('navigate', function (ev) {
      if (ev.navigationType !== 'traverse') return;   // solo atrás y adelante
      if (!ev.cancelable) return;                     // no se puede: que siga
      ev.preventDefault();
      cancelaDeVerdad = true;
      atenderAtras();
    });
  }

  /* Red de seguridad: si el atrás no se pudo cancelar, llega hasta aquí. */
  window.addEventListener('popstate', function () {
    if (sobras > 0) sobras--;
    if (!cancelaDeVerdad) ponerTrampa();
    atenderAtras();
  });

  rellenarTrampas();

  Promise.all([DB.all('fencers'), DB.all('competitions')]).then(function (res) {
    fencers = res[0] || [];
    competitions = res[1] || [];

    /*
     * El cuadro de directas se guarda ya montado, así que una competición
     * creada antes de corregir la siembra se quedaría con la colocación
     * vieja (la 2 en mitad del tablón en vez de abajo del todo). Al arrancar
     * recolocamos los cuadros que todavía no han empezado. Los que ya tienen
     * combates jugados no se tocan.
     */
    const recolocadas = competitions.filter(c => c.bracket && Bracket.reseed(c.bracket));
    if (recolocadas.length) {
      Promise.all(recolocadas.map(c => {
        c.updatedAt = Date.now();
        return DB.put('competitions', c);
      })).catch(function () { /* si no se puede guardar, se recoloca otra vez al arrancar */ });
    }

    render();
  }).catch(function (err) {
    main.innerHTML = '<div class="card"><h2>No se han podido cargar los datos</h2>' +
      '<p class="muted">' + esc(err && err.message) + '</p></div>';
  });

})();
