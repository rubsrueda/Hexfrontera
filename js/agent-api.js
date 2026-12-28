/* ============================================================================
   js/agent-api.js — Capa de agente externo para Hexfrontera / Federati
   ----------------------------------------------------------------------------
   PROPUESTA (28-12-2026). No toca el motor: se apoya solo en funciones que ya
   existen (HF.options, HF.recruitScan, HF.buildCells, HF.act, HF.recruit,
   HF.build, HF.hexDist). Cargar DESPUÉS de engine.js, igual que ai.js.

   Qué aporta:
     HF.legalActions(g, seat)  -> Action[]   todo lo que `seat` puede hacer ahora
     HF.observe(g, seat)       -> Observation vista con niebla, solo datos JSON
     HF.applyAction(g, action) -> {ok,...}   ejecuta una acción de legalActions

   Contrato para un agente externo (heurístico, búsqueda o modelo de lenguaje):
     const obs   = HF.observe(g, seat);
     const legal = HF.legalActions(g, seat);
     const a     = agente.chooseAction(obs, legal);
     HF.applyAction(g, a);            // repetir hasta {type:'endTurn'}

   Integración con el flujo actual: HF.endTurn(g, aiPlay) ya acepta una
   función aiPlay(g, seat). Un agente externo se enchufa así:
     const aiPlay = (g, seat) => HF.runAgent(g, seat, miAgente);
   y en tools/ai-benchmark.mjs puede sustituir a la IA interna en un asiento.

   Incluye diplomacia (proponer/responder/romper tratados), mercado de
   préstamos (solicitar/ofrecer), préstamo de capital y banca, envolviendo
   HF.Diplomacy, HF.loan y HF.bankExchange sin tocarlos.

   Limitaciones conocidas:
   - legalActions solo enumera para la facción en turno (g.cur === seat),
     porque HF.options/recruitScan/buildCells leen g.cur. Para planificar
     fuera de turno haría falta parametrizar el motor por facción.
   - La banca se enumera en cantidades fijas (10/25/50) que la capital puede
     pagar; el motor acepta cualquier cantidad vía applyAction directo.
   - La niebla se recalcula por asiento sin mutar g.fogMap (que es de un solo
     asiento, g.mySeat), replicando los radios de HF.updateFog.
   ============================================================================ */
(function (G) {
  'use strict';
  const HF = G.HF;
  if (!HF) throw new Error('agent-api.js: cargar después de engine.js');

  const TERRAIN = ['llano', 'colina', 'montana', 'rio', 'mar'];            // HF.T
  const BUILDING = [null, 'arbol', 'camino', 'campamento', 'pueblo', 'ciudad', 'bastion']; // HF.B
  const UNIT_TYPES = ['INF', 'ENG', 'ARC', 'CAB', 'SIE', 'BAR'];
  const BUILDABLE = [2, 3, 4, 5, 6]; // camino..bastion (HF.B), sin arbol

  /* ------------------------------------------------------------------ */
  /* legalActions: enumeración completa de lo que seat puede hacer      */
  /* ------------------------------------------------------------------ */
  HF.legalActions = function (g, seat) {
    const out = [];
    if (!g || g.over || g.cur !== seat) return out;
    const f = g.f[seat];
    if (!f || !f.alive) return out;

    // 1) Acciones de unidad: HF.options ya calcula destinos y alternativas
    //    (move, atk, fuse, chop, board, raid, fire, trap, takeover, bridge…)
    for (const c of g.cells) {
      if (!c || !c.u || c.u.owner !== seat) continue;
      const opts = HF.options(g, c.i);
      for (const [to, opt] of opts) {
        out.push({ type: 'unit', from: c.i, to, kind: opt.k,
                   ...(opt.ok === false ? { willFail: true } : {}) });
        for (const alt of opt.alt || []) {
          out.push({ type: 'unit', from: c.i, to, kind: alt.k });
        }
      }
    }

    // 2) Reclutamiento: tipo × tier × casilla × provincia que paga
    for (const type of UNIT_TYPES) {
      for (const tier of [1, 2, 3]) {
        const scan = HF.recruitScan(g, type, tier);
        for (const [ci, comps] of scan) {
          for (const comp of comps) {
            out.push({ type: 'recruit', unit: type, tier, cell: ci, comp,
                       cost: HF.recruitCost(g, f, type, tier) });
          }
        }
      }
    }

    // 3) Construcción / mejora de asentamientos y caminos
    for (const b of BUILDABLE) {
      for (const ci of HF.buildCells(g, b)) {
        out.push({ type: 'build', building: b, buildingName: BUILDING[b],
                   cell: ci, cost: HF.buildCost(g, f, b) });
      }
    }

    // 4) Diplomacia: responder propuestas, proponer tratados, romperlos
    const D = HF.Diplomacy;
    if (D) {
      try {
        for (const t of D.getIncomingProposals(g, seat)) {
          out.push({ type: 'treatyRespond', treatyId: t.id, response: 'accept',
                     treatyType: t.type, from: t.proposer });
          out.push({ type: 'treatyRespond', treatyId: t.id, response: 'reject',
                     treatyType: t.type, from: t.proposer });
        }
        for (const other of g.f) {
          if (!other || other.id === seat || !other.alive) continue;
          for (const tt of [HF.TREATY_TYPES.NAP, HF.TREATY_TYPES.TRADE, HF.TREATY_TYPES.TRUCE]) {
            if (!D._hasPendingOrActive || !D._hasPendingOrActive(g, seat, other.id, tt)) {
              out.push({ type: 'treatyPropose', target: other.id, treatyType: tt,
                         terms: tt === HF.TREATY_TYPES.NAP ? { duration: 10 } : { duration: 15 } });
            }
          }
        }
        for (const t of D.getActiveTreaties(g, seat)) {
          // Solo se ofrece romper si el motor lo permite (Pacto Sagrado no se rompe)
          if (t.napTerms && t.napTerms.breakPenalty > 0) {
            out.push({ type: 'treatyBreak', treatyId: t.id, treatyType: t.type,
                       with: t.factions.find(x => x !== seat),
                       penalty: t.napTerms.breakPenalty });
          }
        }
        // Mercado de préstamos entre facciones
        out.push({ type: 'loanRequest', amount: 100, maxRate: 0.10 });
        if ((f.gold || 0) >= 100) out.push({ type: 'loanOffer', maxAmount: 100, baseRate: 0.10 });
      } catch (e) { /* diplomacia no inicializada: el resto sigue válido */ }
    }

    // 5) Capital: préstamo de emergencia y banca (comprar comida/madera con oro)
    const cap = g.cells.find(c => c && c.o === seat && c.cap && c.b === HF.B.CIUDAD);
    if (cap) {
      if (!(f.loan && f.loan.turns > 0)) out.push({ type: 'capitalLoan', cell: cap.i });
      for (const target of ['food', 'wood']) {
        const q = HF.bankQuote && HF.bankQuote(g, f, target);
        if (!q) continue;
        for (const qty of [10, 25, 50]) {
          out.push({ type: 'bank', cell: cap.i, target, qty,
                     cost: Math.round(q.rate * qty * 1000) / 1000 });
        }
      }
    }

    // 6) Cerrar el turno siempre es legal
    out.push({ type: 'endTurn' });
    return out;
  };

  /* ------------------------------------------------------------------ */
  /* applyAction: ejecuta una acción salida de legalActions              */
  /* ------------------------------------------------------------------ */
  HF.applyAction = function (g, a) {
    if (!a || typeof a.type !== 'string') return { ok: false, msg: 'Acción vacía' };
    switch (a.type) {
      case 'unit':    return HF.act(g, a.from, a.to, a.kind);
      case 'recruit': return HF.recruit(g, a.unit, a.cell, a.comp, a.tier);
      case 'build':   return HF.build(g, a.building, a.cell);
      case 'treatyPropose': {
        const r = HF.Diplomacy.proposeTreaty(g, g.cur, a.target, a.treatyType, a.terms || {});
        return { ok: !!r.success, msg: r.message, treaty: r.treaty || null };
      }
      case 'treatyRespond': {
        const r = HF.Diplomacy.respondToTreaty(g, a.treatyId, g.cur, a.response, a.counterTerms);
        return { ok: !!r.success, status: r.status };
      }
      case 'treatyBreak': {
        const r = HF.Diplomacy.breakTreaty(g, a.treatyId, g.cur);
        return { ok: !!(r && (r.success !== false)), msg: r && r.message };
      }
      case 'loanRequest': {
        const r = HF.Diplomacy.requestLoan(g, g.cur, a.amount, a.maxRate, a.purpose, a.targetLender);
        return { ok: !!r.success, msg: r.message, requestId: r.requestId };
      }
      case 'loanOffer': {
        const r = HF.Diplomacy.offerLoan(g, g.cur, a.maxAmount, a.baseRate, a.minCreditScore);
        return { ok: !!r.success, msg: r.message, offerId: r.offerId };
      }
      case 'capitalLoan': return HF.loan(g, a.cell);
      case 'bank':        return HF.bankExchange(g, a.cell, a.target, a.qty);
      case 'endTurn': return { ok: true, endTurn: true }; // lo cierra runAgent/endTurn
      default:        return { ok: false, msg: 'Tipo de acción desconocido: ' + a.type };
    }
  };

  /* ------------------------------------------------------------------ */
  /* observe: vista del asiento con niebla, solo datos JSON              */
  /* ------------------------------------------------------------------ */
  // Radios idénticos a HF.updateFog, pero sin mutar g.fogMap.
  function visibility(g, seat) {
    const vis = new Int8Array(g.cells.length); // 0 oculto, 1 explorado, 2 visible
    if (g.fog === 'NONE') { vis.fill(2); return vis; }
    if (g.fog === 'EXPLORED') vis.fill(1);
    const B = HF.B, T = HF.T;
    for (const c of g.cells) {
      if (!c) continue;
      let r = 0;
      if (c.o === seat) r = 1;
      if (c.u && c.u.owner === seat) r = Math.max(r, 1 + (c.t === T.COLINA ? 1 : 0));
      if (c.o === seat && (c.b === B.CIUDAD || c.b === B.PUEBLO || c.b === B.BASTION)) r = 2;
      if (!r) continue;
      for (const d of g.cells) {
        if (d && HF.hexDist(c, d) <= r) vis[d.i] = 2;
      }
    }
    return vis;
  }

  HF.observe = function (g, seat) {
    const vis = visibility(g, seat);
    const me = g.f[seat];
    const cells = [];
    for (const c of g.cells) {
      if (!c || vis[c.i] === 0) continue;               // oculto: no existe
      const seen = vis[c.i] === 2;
      cells.push({
        i: c.i, q: c.q, r: c.r,
        terrain: TERRAIN[c.t],
        building: BUILDING[c.b || 0],
        owner: c.o,                                      // -1 neutral
        capital: !!c.cap,
        supplied: c.o === seat ? !!c.sup : undefined,    // suministro ajeno: no se revela
        city: c.city || undefined,
        // La unidad solo se revela si la casilla está visible ahora;
        // en terreno explorado se conoce el suelo, no quién lo pisa.
        unit: seen && c.u ? {
          type: c.u.type, tier: c.u.tier, owner: c.u.owner,
          mv: c.u.owner === seat ? c.u.mv : undefined,
          at: c.u.owner === seat ? c.u.at : undefined,
          cargo: c.u.cargo ? { type: c.u.cargo.type, tier: c.u.cargo.tier } : undefined
        } : null
      });
    }
    return {
      turn: g.turn,
      seat,
      over: g.over || null,
      goal: g.goal,
      me: {
        name: me.name, alive: me.alive,
        gold: me.gold, food: me.food, wood: me.wood,
        tags: me.tags
      },
      factions: g.f.map(f => ({ id: f.id, name: f.name, alive: f.alive })),
      diplomacy: (() => {
        const D = HF.Diplomacy; if (!D) return null;
        try {
          const slim = t => ({ id: t.id, type: t.type, factions: t.factions,
                                status: t.status, proposer: t.proposer,
                                expiryTurn: t.expiryTurn });
          return {
            active: D.getActiveTreaties(g, seat).map(slim),
            incoming: D.getIncomingProposals(g, seat).map(slim),
            sent: D.getSentProposals(g, seat).map(slim),
            capitalLoan: me.loan ? { turns: me.loan.turns, perTurn: me.loan.perTurn } : null
          };
        } catch (e) { return null; }
      })(),
      cells
    };
  };

  /* ------------------------------------------------------------------ */
  /* runAgent: juega el turno completo de un asiento con un agente      */
  /* ------------------------------------------------------------------ */
  // agente = { name, chooseAction(obs, legal) -> Action }
  // maxActions protege contra agentes que nunca cierran el turno.
  HF.runAgent = function (g, seat, agente, maxActions) {
    const limit = maxActions || 500;
    let played = 0, faults = 0;
    while (!g.over && g.cur === seat && played < limit) {
      const legal = HF.legalActions(g, seat);
      if (!legal.length) break;
      let a;
      try { a = agente.chooseAction(HF.observe(g, seat), legal); }
      catch (e) { faults++; break; }
      if (!a || a.type === 'endTurn') break;
      const r = HF.applyAction(g, a);
      played++;
      if (!r || !r.ok) {
        // Acción ilegal o fallida: se cuenta y se sigue; si el agente se
        // atasca repitiendo, el límite de acciones corta el turno.
        faults++;
        if (faults > 20) break;
      }
    }
    return { played, faults };
  };

  /* Agente de referencia: aleatorio legal. Sirve para probar el contrato
     y como línea base mínima en el benchmark. */
  HF.randomAgent = function (rng) {
    const rand = rng || Math.random;
    return {
      name: 'random-legal',
      chooseAction(obs, legal) {
        // Sesgo a cerrar: sin él, un agente aleatorio agota siempre el límite.
        if (rand() < 0.05) return { type: 'endTurn' };
        return legal[Math.floor(rand() * legal.length)];
      }
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
