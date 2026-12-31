/* FEDERATI · Registro en vivo para aprendizaje (28-12-2026).
   Núcleo: que el hecho de que una partida suceda la convierta en aprendizaje.
   Cada acción se anota EN EL MOMENTO (sin replay ni reconstrucción) con el
   estado económico y de territorio; al terminar, las decisiones quedan
   etiquetadas con ganador/perdedor y se suben a Supabase (tabla
   hf_learn_rows, ver supabase/hf_learn_rows.sql) para que
   tools/train-loop.mjs --human entrene con ellas.
   La cola vive en localStorage (clave hf_learn_rows_v1): las filas solo se
   borran tras un 201 del servidor; si no hay red o la tabla aún no existe
   (404, SQL sin aplicar), se quedan y se reintenta en la siguiente partida
   o al arrancar. Nunca se pierde una fila ni se duplica una subida.
   No altera el juego: solo observa. */
(function (G) {
  'use strict';
  const HF = G.HF;
  if (!HF || HF.learnLive) return;

  const KEY = 'hf_learn_rows_v1';
  const MAX_ROWS = 20000;
  let rows = [];        // decisiones de la partida en curso
  let gameId = null;

  function economy(g, seat) {
    const f = g.f[seat] || {};
    let terr = 0, cities = 0, towns = 0, units = 0;
    for (const c of g.cells) {
      if (!c) continue;
      if (c.u && c.u.owner === seat) units++;
      if (c.o !== seat) continue;
      terr++;
      if (c.b === HF.B.CIUDAD) cities++;
      else if (c.b === HF.B.PUEBLO) towns++;
    }
    const inc = (HF.income && HF.income(g, f, null)) || {};
    const woodQ = HF.bankQuote ? HF.bankQuote(g, f, 'wood') : null;
    const foodQ = HF.bankQuote ? HF.bankQuote(g, f, 'food') : null;
    return {
      gold: f.gold | 0, food: f.food | 0, wood: f.wood | 0,
      incGold: inc.gold | 0, incFood: inc.food | 0, incWood: inc.wood | 0,
      terr, cities, towns, units,
      bankWoodRate: woodQ ? +woodQ.rate.toFixed(2) : null,
      bankFoodRate: foodQ ? +foodQ.rate.toFixed(2) : null,
      loan: f.loan ? { turns: f.loan.turns, perTurn: f.loan.perTurn } : null
    };
  }

  function record(g, kind, detail) {
    try {
      if (!g || g.isReplay || g.noReplay) return;
      if (!gameId) gameId = 'g' + (g.seed >>> 0) + '-' + Date.now();
      const seat = g.cur;
      const f = g.f[seat] || {};
      rows.push({
        game: gameId, turn: g.turn, seat,
        human: !!f.human, kind, detail: detail || {},
        eco: economy(g, seat)
      });
      if (g.over) finish(g);
    } catch (e) { /* el registro nunca rompe la partida */ }
  }

  function loadQueue() {
    try {
      const q = JSON.parse(G.localStorage.getItem(KEY) || '[]');
      return Array.isArray(q) ? q : [];
    } catch (e) { return []; }
  }
  function saveQueue(q) {
    try { G.localStorage.setItem(KEY, JSON.stringify(q.slice(-MAX_ROWS))); } catch (e) {}
  }

  function finish(g) {
    try {
      const winner = g.over && g.over.winner != null ? g.over.winner : -1;
      for (const r of rows) r.won = winner === -1 ? null : (r.seat === winner);
      saveQueue(loadQueue().concat(rows));
      rows = []; gameId = null;
      // Subida inmediata; si falla, la cola espera a la siguiente partida.
      flush();
    } catch (e) {}
  }

  /* ---------- subida a Supabase (hf_learn_rows) ---------- */
  const CHUNK = 500;
  let flushing = false;

  function toDbRow(r) {
    return {
      game_id: String(r.game || 'sin-id').slice(0, 80),
      player_id: (HF.cloud && HF.cloud.playerId) ? HF.cloud.playerId() : null,
      turn: Math.max(1, Math.min(200, r.turn | 0 || 1)),
      seat: Math.max(0, Math.min(15, r.seat | 0)),
      human: !!r.human,
      kind: r.kind,
      detail: r.detail || {},
      eco: r.eco || {},
      won: r.won === true ? true : r.won === false ? false : null,
      app_version: (HF.CFG && HF.CFG.version) || 'web'
    };
  }

  // Vacía la cola en lotes. Solo borra lo confirmado con 201; ante 404
  // (tabla sin crear), error de red o cualquier fallo, conserva todo y
  // devuelve el estado para poder comprobarlo desde consola.
  async function flush() {
    if (flushing) return { ok: false, busy: true, pending: loadQueue().length };
    if (!HF.cloud || typeof HF.cloud.insertLearnRows !== 'function') {
      return { ok: false, noCloud: true, pending: loadQueue().length };
    }
    flushing = true;
    let uploaded = 0, status = 0;
    try {
      for (;;) {
        const q = loadQueue();
        if (!q.length) break;
        const batch = q.slice(0, CHUNK);
        const r = await HF.cloud.insertLearnRows(batch.map(toDbRow));
        status = r.status || 0;
        if (!r.ok) break;               // 404/red: la cola se queda intacta
        uploaded += batch.length;
        // Borrar solo lo subido; lo que haya entrado mientras tanto se queda.
        saveQueue(loadQueue().slice(batch.length));
      }
    } catch (e) { /* la cola manda: sin confirmar, no se borra nada */ }
    flushing = false;
    return { ok: status === 201 || uploaded > 0, status, uploaded, pending: loadQueue().length };
  }

  function hook(name, kind, detailFn) {
    const orig = HF[name];
    if (typeof orig !== 'function') return;
    HF[name] = function (g) {
      const before = g && g.cur;
      const r = orig.apply(this, arguments);
      if (r && r.ok !== false && g && g.cur === before) {
        record(g, kind, detailFn ? detailFn(arguments, r) : {});
      }
      return r;
    };
  }

  hook('act', 'unit', a => ({ from: a[1], to: a[2], moveKind: a[3] || null }));
  hook('recruit', 'recruit', a => ({ unit: a[1], cell: a[2], tier: a[4] || 1 }));
  hook('build', 'build', a => ({ building: a[1], cell: a[2] }));
  hook('bankExchange', 'bank', (a, r) => ({ target: a[2], qty: a[3], rate: r.rate || null, cost: r.cost || null }));
  hook('bankTrade', 'bank', (a, r) => ({ give: a[2], get: a[3], qtyGiven: a[4], qtyGot: r.getQty != null ? r.getQty : null }));
  hook('loan', 'loan', () => ({}));

  // Decisiones diplomáticas (HF.Diplomacy, cargada antes que learn-live):
  // devuelven {success} en vez de {ok}. La firma del mercado no se anota
  // como decisión del asiento en curso; la decisión fue pedir/ofrecer.
  function hookDip(name, detailFn) {
    const D = HF.Diplomacy;
    if (!D || typeof D[name] !== 'function') return;
    const orig = D[name];
    D[name] = function (g) {
      const before = g && g.cur;
      const r = orig.apply(this, arguments);
      if (r && r.success !== false && g && g.cur === before) {
        record(g, 'diplomacy', detailFn ? detailFn(arguments, r) : { op: name });
      }
      return r;
    };
  }
  hookDip('proposeTreaty', (a, r) => ({ op: 'propose', target: a[2], treatyType: a[3], status: r.status || null }));
  hookDip('respondToTreaty', a => ({ op: 'respond', treatyId: a[1], response: a[3] }));
  hookDip('breakTreaty', a => ({ op: 'break', treatyId: a[1] }));
  hookDip('requestLoan', a => ({ op: 'requestLoan', amount: a[2], maxRate: a[3] }));
  hookDip('offerLoan', a => ({ op: 'offerLoan', maxAmount: a[2], baseRate: a[3] }));

  const origCheckEnd = HF.checkEnd;
  if (typeof origCheckEnd === 'function') {
    HF.checkEnd = function (g) {
      const r = origCheckEnd.apply(this, arguments);
      if (g && g.over && rows.length) finish(g);
      return r;
    };
  }

  HF.learnLive = {
    rows: () => rows.slice(),
    saved: () => loadQueue(),
    pending: () => loadQueue().length,
    flush,
    exportJSON: () => JSON.stringify(HF.learnLive.saved()),
    clear: () => { try { G.localStorage.removeItem(KEY); } catch (e) {} }
  };

  // Filas de partidas anteriores que quedaron en cola (sin red, tabla sin
  // crear…): reintentar al arrancar, cuando cloud.js ya está cargado.
  // learn-live se carga antes que cloud.js, de ahí la espera.
  if (typeof G.setTimeout === 'function') {
    G.setTimeout(() => { try { flush(); } catch (e) {} }, 4000);
  }
})(typeof window !== 'undefined' ? window : globalThis);
