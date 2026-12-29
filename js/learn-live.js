/* FEDERATI · Registro en vivo para aprendizaje (28-12-2026).
   Núcleo: que el hecho de que una partida suceda la convierta en aprendizaje.
   Cada acción se anota EN EL MOMENTO (sin replay ni reconstrucción) con el
   estado económico y de territorio; al terminar, las decisiones quedan
   etiquetadas con ganador/perdedor y se guardan como filas de entrenamiento
   en localStorage (clave hf_learn_rows_v1), listas para exportar al bucle
   de tools/train-loop.mjs. No altera el juego: solo observa. */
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

  function finish(g) {
    try {
      const winner = g.over && g.over.winner != null ? g.over.winner : -1;
      for (const r of rows) r.won = winner === -1 ? null : (r.seat === winner);
      let saved = [];
      try { saved = JSON.parse(G.localStorage.getItem(KEY) || '[]'); } catch (e) {}
      saved = saved.concat(rows).slice(-MAX_ROWS);
      G.localStorage.setItem(KEY, JSON.stringify(saved));
      rows = []; gameId = null;
    } catch (e) {}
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
    saved: () => { try { return JSON.parse(G.localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } },
    exportJSON: () => JSON.stringify(HF.learnLive.saved()),
    clear: () => { try { G.localStorage.removeItem(KEY); } catch (e) {} }
  };
})(typeof window !== 'undefined' ? window : globalThis);
