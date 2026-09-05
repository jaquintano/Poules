/*
 * app.js — La aplicación: pantallas, botones y guardado.
 *
 * El cálculo de verdad (poules, clasificación, cuadro) vive en poules.js y
 * bracket.js. Aquí solo se pinta la pantalla y se guardan los datos.
 */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Estado
   * ------------------------------------------------------------------ */

  // deRound = null significa "seguir automáticamente a la ronda en juego".
  const state = { screen: 'home', tab: 'poules', pouleIndex: 0, deRound: null };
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

  function clubPointsOf(id) {
    const f = fencerById(id);
    return (f && typeof f.points === 'number') ? f.points : 0;
  }

  /*
   * Si algún tirador tiene puntos del ranking del club, se ordena de mejor a
   * peor para poder repartir en serpentina. Si nadie tiene puntos todavía,
   * el reparto es aleatorio.
   */
  function seedOrder(ids) {
    const anyPoints = ids.some(id => clubPointsOf(id) > 0);
    if (!anyPoints) return Poules.shuffle(ids);
    return ids.slice().sort((a, b) => clubPointsOf(b) - clubPointsOf(a));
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

    html += '<div class="card"><h2>Club</h2>' +
      '<button class="wide" data-act="screen-fencers">Tiradores del club (' + fencers.length + ')</button></div>';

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
      fencers.slice().sort((a, b) => a.name.localeCompare(b.name, 'es')).forEach(f => {
        const used = competitions.some(c => c.participantIds.indexOf(f.id) >= 0);
        html += '<li><div class="grow"><strong>' + esc(f.name) + '</strong>' +
          (f.nickname ? '<div class="muted">alias: ' + esc(f.nickname) + '</div>' : '') +
          '</div>' +
          '<button class="ghost small" data-act="edit-fencer" data-id="' + esc(f.id) + '">Editar</button>' +
          (used ? '' : '<button class="ghost small danger" data-act="del-fencer" data-id="' + esc(f.id) + '">Borrar</button>') +
          '</li>';
      });
      html += '</ul>';
      html += '<p class="muted">Solo se pueden borrar los tiradores que no han participado en ninguna competición.</p>';
    }
    html += '</div>';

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

    if (!fencers.length) {
      html += '<div class="empty-state">No hay tiradores en el club todavía. Añádelos aquí arriba.</div>';
    } else {
      html += '<div class="row wrap" style="margin:10px 0">' +
        '<button class="small" data-act="select-all">Marcar todos</button>' +
        '<button class="small" data-act="select-none">Desmarcar todos</button></div>';
      html += '<ul class="list">';
      fencers.slice().sort((a, b) => a.name.localeCompare(b.name, 'es')).forEach(f => {
        const on = draft.participantIds.indexOf(f.id) >= 0;
        html += '<li class="tap-row" data-act="toggle-participant" data-id="' + esc(f.id) + '">' +
          '<input type="checkbox" style="width:22px;height:22px;min-height:0;flex:0 0 auto" ' +
          (on ? 'checked' : '') + ' data-act="toggle-participant" data-id="' + esc(f.id) + '">' +
          '<span class="grow">' + esc(f.name) + '</span></li>';
      });
      html += '</ul>';
    }
    html += '</div>';

    /* --- Ajustes --- */
    html += '<div class="card"><h2>Fase de poules</h2>';
    if (n >= 2) {
      html += '<div class="field"><label for="d-pc">Número de poules</label><select id="d-pc" data-bind="pouleCount">';
      const maxP = Math.max(1, Math.floor(n / 2));
      for (let p = 1; p <= Math.min(maxP, 12); p++) {
        const s = Poules.pouleSizes(n, p);
        html += '<option value="' + p + '"' + (p === chosen ? ' selected' : '') + '>' +
          p + (p === 1 ? ' poule' : ' poules') + ' de [' + s.join(', ') + ']' +
          (p === suggested ? ' — recomendado' : '') + '</option>';
      }
      html += '</select></div>';
      const outOfRange = sizes.some(s => s < Poules.MIN_SIZE || s > Poules.MAX_SIZE);
      if (outOfRange) {
        html += '<p class="notice">Con ' + n + ' tiradores no hay ningún reparto en el que todas las poules tengan entre ' +
          Poules.MIN_SIZE + ' y ' + Poules.MAX_SIZE + ' tiradores. Se muestra el reparto más equilibrado posible.</p>';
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
      '<div class="field inline"><input type="checkbox" id="d-el" data-bind="eliminate"' + (draft.eliminate ? ' checked' : '') + '>' +
      '<label for="d-el">Eliminar tiradores tras las poules</label></div>';
    if (draft.eliminate) {
      const q = qualifiedCount(n, true, draft.eliminatePercent);
      html += '<div class="field"><label for="d-ep">Porcentaje que se elimina</label>' +
        '<input id="d-ep" type="number" min="0" max="80" step="5" data-bind="eliminatePercent" value="' + draft.eliminatePercent + '"></div>';
      if (n >= 2) {
        html += '<p class="notice info">Pasarían a la directa ' + q + ' de ' + n + ' tiradores, en un cuadro de ' +
          Bracket.sizeFor(q) + '.</p>';
      }
    } else if (n >= 2) {
      html += '<p class="notice info">Pasan todos los tiradores a la directa, en un cuadro de ' + Bracket.sizeFor(n) + '.</p>';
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
        deTouches: draft.deTouches
      },
      participantIds: ids,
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
      html += '<div class="tabs">';
      comp.poules.forEach((p, i) => {
        const pp = Poules.progress([p]);
        html += '<button class="' + (state.pouleIndex === i ? 'active' : '') + '" data-act="poule" data-i="' + i + '">' +
          (i + 1) + ' <span class="muted">' + pp.done + '/' + pp.total + '</span></button>';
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
      html += '<div class="bout ' + (played ? '' : 'pending') + '" data-act="poule-bout" ' +
        'data-poule="' + esc(poule.id) + '" data-bout="' + esc(b.id) + '">' +
        '<span class="n">' + (i + 1) + '</span>' +
        '<span class="side ' + (aWin ? 'winner' : '') + (voided ? ' void' : '') + '">' + esc(nameOf(b.aId)) + '</span>' +
        '<span class="score">' + (played ? b.scoreA + ' – ' + b.scoreB : (voided ? '—' : '· – ·')) + '</span>' +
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
        let cls = 'cell pending', txt = '·';
        if (bout.status === 'played') {
          cls = 'cell ' + (mine > theirs ? 'win' : 'loss');
          txt = (mine > theirs ? 'V' : 'D') + mine;
        } else if (bout.status === 'void') { txt = '—'; }
        html += '<td class="' + cls + '" data-act="poule-bout" data-poule="' + esc(poule.id) +
          '" data-bout="' + esc(bout.id) + '">' + txt + '</td>';
      });
      html += '</tr>';
    });
    html += '</tbody></table></div><p class="muted">V5 = victoria por 5 tocados. D3 = derrota marcando 3.</p></div>';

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
        '<td>' + (r.M ? r.ratio.toFixed(3).slice(1) : '—') + '</td>' +
        '<td>' + r.TD + '</td><td>' + r.TR + '</td>' +
        '<td>' + (r.ind > 0 ? '+' : '') + r.ind + '</td></tr>';
    });
    html += '</tbody></table></div><p class="muted">Para el cuadro de directas cuenta la clasificación general ' +
      '(pestaña «Clasificación»), no la de cada poule por separado.</p></div>';

    /* Reorganizar antes de empezar */
    if (comp.poules.length > 1) {
      html += '<div class="card"><h2>Composición de las poules</h2>';
      if (canRearrange) {
        html += '<p class="muted">Puedes mover tiradores de poule mientras no haya ningún resultado guardado.</p>';
        comp.poules.forEach((p, pi) => {
          html += '<h3>' + esc(p.name) + '</h3><ul class="list">';
          p.fencerIds.forEach(id => {
            html += '<li><span class="grow">' + esc(fullNameOf(id)) + '</span>' +
              '<select style="width:auto" data-act="move-fencer" data-id="' + esc(id) + '">';
            comp.poules.forEach((q, qi) => {
              html += '<option value="' + qi + '"' + (qi === pi ? ' selected' : '') + '>' + esc(q.name) + '</option>';
            });
            html += '</select></li>';
          });
          html += '</ul>';
        });
        html += '<button class="wide" data-act="reshuffle">Rehacer el sorteo</button>';
      } else {
        html += '<p class="muted">Ya hay resultados guardados, así que la composición de las poules queda fijada.</p>';
        comp.poules.forEach(p => {
          html += '<h3>' + esc(p.name) + '</h3><p>' + p.fencerIds.map(id => esc(fullNameOf(id))).join(' · ') + '</p>';
        });
      }
      html += '</div>';
    }

    return html;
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
        '<td>' + (r.M ? r.ratio.toFixed(3).slice(1) : '—') + '</td>' +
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
    round.matches.forEach(m => { html += deCard(m, shown); });
    html += '</div>';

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
  function deCard(m, roundIndex) {
    const playable = m.aId && m.bId;
    let cls = 'de-card';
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
        boxes += '<div class="tree-match' +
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

  /* --- Vista: ranking final --- */

  function viewFinal() {
    const ranking = Bracket.finalRanking(comp.bracket, comp.pouleOrder);
    let html = '<div class="card"><h2>Ranking final</h2><div class="table-scroll"><table><thead><tr>' +
      '<th>Puesto</th><th class="name">Tirador</th><th>Eliminado en</th></tr></thead><tbody>';
    ranking.forEach(r => {
      html += '<tr><td>' + r.position + 'º</td><td class="name">' + esc(fullNameOf(r.fencerId)) + '</td>' +
        '<td>' + esc(exitLabel(r)) + '</td></tr>';
    });
    html += '</tbody></table></div>' +
      '<p class="muted">Los dos semifinalistas perdedores quedan empatados en 3ª posición: no hay combate por el tercer puesto.</p>' +
      '</div>';
    return html;
  }

  function exitLabel(r) {
    if (r.position === 1) return 'Campeón';
    if (r.position === 2) return 'Final';
    if (r.position === 3) return 'Semifinales';
    if (comp.qualifiedIds.indexOf(r.fencerId) < 0) return 'Poules';
    const br = comp.bracket;
    for (const round of br.rounds) {
      const m = round.matches.find(x => (x.aId === r.fencerId || x.bId === r.fencerId) && x.status === 'played');
      if (m && m.winnerId !== r.fencerId) return round.name;
    }
    return '—';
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
    const q = qualifiedCount(comp.pouleOrder.length, comp.config.eliminate, comp.config.eliminatePercent);
    comp.qualifiedIds = comp.pouleOrder.slice(0, q);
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
   * Cabecera y navegación
   * ------------------------------------------------------------------ */

  function setHeader(title, sub, showBack) {
    $('#title').innerHTML = esc(title) + '<span class="sub">' + esc(sub || '') + '</span>';
    $('#btn-back').hidden = !showBack;
  }

  function goBack() {
    if (state.screen === 'comp' || state.screen === 'fencers' || state.screen === 'new') {
      if (state.screen === 'new' && draft && draft.participantIds.length &&
        !confirm('Se perderá la competición que estabas creando. ¿Salir?')) return;
      draft = null;
      comp = null;
      state.screen = 'home';
      render();
    }
  }

  function render() {
    window.scrollTo(0, 0);
    if (state.screen === 'home') renderHome();
    else if (state.screen === 'fencers') renderFencers();
    else if (state.screen === 'new') renderNew();
    else if (state.screen === 'comp') renderComp();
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
        if (!f || !confirm('¿Borrar a ' + f.name + ' del club?')) break;
        DB.remove('fencers', f.id).then(() => {
          fencers = fencers.filter(x => x.id !== f.id);
          render();
        });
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
      case 'select-all':
        draft.participantIds = fencers.map(f => f.id);
        draft.pouleCount = null;
        render();
        break;
      case 'select-none':
        draft.participantIds = [];
        draft.pouleCount = null;
        render();
        break;
      case 'create-comp': createCompetition(); break;

      case 'tab': state.tab = node.getAttribute('data-tab'); render(); break;
      case 'poule': state.pouleIndex = parseInt(node.getAttribute('data-i'), 10); render(); break;
      case 'poule-bout': openPouleBout(node.getAttribute('data-poule'), node.getAttribute('data-bout')); break;
      case 'de-match': openDeMatch(node.getAttribute('data-id')); break;
      case 'de-round': state.deRound = parseInt(node.getAttribute('data-r'), 10); render(); break;
      case 'de-round-auto': state.deRound = null; render(); break;
      case 'close-poules': closePoules(); break;
      case 'regen-bracket': regenBracket(); break;
      case 'reshuffle': reshuffle(); break;
    }
  });

  /* Campos del borrador de competición nueva */
  document.addEventListener('change', function (ev) {
    const sel = ev.target.closest('[data-act="move-fencer"]');
    if (sel) {
      moveFencer(sel.getAttribute('data-id'), parseInt(sel.value, 10));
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

  Promise.all([DB.all('fencers'), DB.all('competitions')]).then(function (res) {
    fencers = res[0] || [];
    competitions = res[1] || [];
    render();
  }).catch(function (err) {
    main.innerHTML = '<div class="card"><h2>No se han podido cargar los datos</h2>' +
      '<p class="muted">' + esc(err && err.message) + '</p></div>';
  });

})();
